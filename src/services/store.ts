import { 
  collection, 
  query, 
  onSnapshot, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  doc, 
  getDoc,
  setDoc,
  where,
  getDocs,
  runTransaction,
  serverTimestamp,
  writeBatch,
  arrayUnion,
  documentId
} from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { handleFirestoreError } from '../lib/error-handler';
import { cleanObject, safeNum } from '../lib/utils';
import { roundMoney } from '../utils/paymentUtils';
import {
  calculateMovementChange,
  calculateStockForProduct,
  filterTenantScoped,
  getCanonicalStockDocId,
  getCandidateStockDocIds,
  isActiveCatalogProduct,
  matchesShopScope,
  resolveProductIdentity,
  resolveAuthoritativeStockRecord,
  computeGoodsReceiptTransition,
  computeSalesDeductionTransition,
  buildReconciliationPlan,
  ReconciliationPreviewReport
} from '../utils/inventory';
import { OperationType, Product, Project, Vendor, Stock, PurchaseOrder, POApprovalEvent, GRN, GRNLineItem, StockMovement, MovementType, UserProfile, UserRole, ReturnToStore, ReturnToVendor, ProjectReturn, ProjectIssue, MAIN_WAREHOUSE_PROJECT_ID, MDMCategory, MDMSubcategory, MDMMaterialType, MDMUOM, MDMSize, DCStatus, DeliveryChallan, VendorDeliveryDocument, PaymentRecord, VirtualWarehouseReceipt, PODeletionAudit, Supplier, SupplierProductMapping, SalesImport, SalesRecord, ImportRowError, ReorderApprovalRecord, GoodsReceipt, GoodsReceiptLineItem, AuditLogEvent, ShopNotification, SalesInvoice, SalesReturn, SalesInvoiceLineItem } from '../types';
import {
  assertAuthorizedMappingAccess,
  validateAndNormalizeMappingInput,
  hasDuplicateActiveMapping,
  partitionApprovalsForSupplierPOs,
  isSupplierActive,
  isMappingActive,
  groupReorderApprovalsBySupplier
} from './reorderEngine';
import { planProductImportBatches } from '../utils/bulkProductImport';
import {
  extractPurchaseReturnLines,
  getEligiblePurchaseReturnItems,
  getEligibleSalesReturnItems
} from '../utils/returns';
import {
  findPossibleProductDuplicates,
  normalizeProductName,
  normalizeSku
} from '../utils/salesProductDiscovery';

export { calculateMovementChange };

export interface DiscoveryBatchWriteOp {
  collectionName: 'products' | 'stocks' | 'stockMovements' | 'auditLogEvents';
  docId: string;
  data: Record<string, any>;
}

export interface DiscoveryCatalogAdapter {
  listShopProducts: (shopId: string) => Promise<Product[]>;
  generateDocId: (collectionName: 'products' | 'stocks' | 'stockMovements' | 'auditLogEvents') => string;
  commitBatch: (ops: DiscoveryBatchWriteOp[]) => Promise<void>;
}

const inFlightDiscoveryKeys = new Set<string>();

export interface SubscriptionOptions {
  shopId?: string;
  onError?: (err: Error) => void;
}

const inventoryRefreshListeners = new Set<(shopId?: string) => void>();

export function subscribeInventoryRefresh(listener: (shopId?: string) => void): () => void {
  inventoryRefreshListeners.add(listener);
  return () => {
    inventoryRefreshListeners.delete(listener);
  };
}

export function notifyInventoryUpdated(shopId?: string): void {
  inventoryRefreshListeners.forEach(fn => {
    try {
      fn(shopId);
    } catch {
      // ignore listener errors
    }
  });
}

function isPermissionDeniedError(err: any): boolean {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return code.includes('permission-denied') || msg.includes('missing or insufficient permissions') || msg.includes('permission_denied');
}

export function subscribeCollectionWithShopFallback<T extends { id: string }>(
  colName: string,
  mapFilter: (docs: T[]) => T[],
  callback: (items: T[]) => void,
  options?: SubscriptionOptions
): () => void {
  const cleanShopId = options?.shopId?.trim();
  if (!cleanShopId) {
    // Strictly wait for an authenticated shopId before starting a subscription.
    // Return early and remain unsubscribed while shopId is unavailable.
    // Never attempt an unrestricted root collection listener.
    callback([]);
    return () => {};
  }

  let activeUnsub: (() => void) | null = null;
  let disposed = false;

  const q = query(collection(db, colName), where('shopId', '==', cleanShopId));

  activeUnsub = onSnapshot(
    q,
    (snapshot) => {
      if (disposed) return;
      const mapped = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as T));
      callback(mapFilter(mapped));
    },
    (err) => {
      if (disposed) return;
      if (options?.onError) {
        options.onError(err instanceof Error ? err : new Error(String(err)));
      } else {
        handleFirestoreError(err, OperationType.LIST, colName);
      }
    }
  );

  return () => {
    disposed = true;
    if (activeUnsub) {
      try {
        activeUnsub();
      } catch {
        // ignore listener cleanup error
      }
    }
  };
}

export async function fetchCollectionWithShopFallback<T extends { id: string }>(
  colName: string,
  shopId?: string,
  productIdsChunk?: string[]
): Promise<T[]> {
  const cleanShopId = shopId?.trim();
  if (!cleanShopId) {
    return [];
  }

  const constraints: any[] = [where('shopId', '==', cleanShopId)];
  if (productIdsChunk && productIdsChunk.length > 0) {
    constraints.push(where('productId', 'in', productIdsChunk));
  }

  try {
    const snap = await getDocs(query(collection(db, colName), ...constraints));
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as T));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colName);
    throw err;
  }
}

async function logMovement(transaction: any, params: any, product?: Product, project?: Project) {
  const movementRef = doc(collection(db, 'stockMovements'));
  const identity = resolveProductIdentity(
    params.productId,
    product ? [product] : [],
    {
      productName: params.productName,
      materialName: params.materialName,
      sku: params.sku,
      uom: params.uom
    }
  );
  transaction.set(movementRef, cleanObject({
    id: movementRef.id,
    shopId: params.shopId,
    productId: params.productId,
    materialId: (params as any).materialId || params.productId,
    productName: identity.productName,
    materialName: (params as any).materialName || identity.productName,
    uom: identity.uom || product?.uom || (product as any)?.unit || '',
    size: product?.size || '',
    sku: identity.sku || product?.sku || 'UNKNOWN',
    projectId: params.projectId || MAIN_WAREHOUSE_PROJECT_ID,
    warehouseId: (params as any).warehouseId || params.projectId || MAIN_WAREHOUSE_PROJECT_ID,
    projectName: project?.name || params.projectName || (params.projectId === MAIN_WAREHOUSE_PROJECT_ID ? 'Main Store' : 'Main Store'),
    type: params.type,
    quantity: params.quantity,
    currentStock: params.currentStock,
    previousQuantity: (params as any).previousQuantity,
    adjustmentQuantity: (params as any).adjustmentQuantity,
    newQuantity: (params as any).newQuantity,
    adjustmentType: (params as any).adjustmentType || params.type,
    reason: (params as any).reason || params.remarks,
    totalValueImpact: (params as any).totalValueImpact,
    performedBy: (params as any).performedBy || params.userName,
    userId: params.userId,
    userName: params.userName,
    referenceId: params.referenceId,
    referenceType: params.referenceType,
    referenceNumber: params.referenceNumber,
    unitCost: params.unitCost,
    vendor: params.vendor,
    invoiceNumber: params.invoiceNumber,
    invoiceDate: params.invoiceDate,
    sourceProjectId: params.sourceProjectId,
    sourceProjectName: params.sourceProjectName,
    destinationProjectId: params.destinationProjectId,
    destinationProjectName: params.destinationProjectName,
    remarks: params.remarks,
    location: params.location,
    department: params.department,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }));
}

export const ProductService = {
  subscribe: (callback: (products: Product[]) => void, options?: SubscriptionOptions) => {
    return subscribeCollectionWithShopFallback<Product>(
      'products',
      (items) => items.filter((p: any) => !p.isDeleted),
      callback,
      options
    );
  },
  subscribeAll: (callback: (products: Product[]) => void, options?: SubscriptionOptions) => {
    return ProductService.subscribe(callback, options);
  },
  getProductById: async (id: string): Promise<Product | null> => {
    try {
      const snap = await getDoc(doc(db, 'products', id));
      if (snap.exists()) {
        return { id: snap.id, ...snap.data() } as Product;
      }
      return null;
    } catch {
      return null;
    }
  },
  add: async (product: Omit<Product, 'id'>) => {
    const cleanShopId = String(product.shopId || '').trim();
    if (!cleanShopId) {
      throw new Error('Shop ID is required to add a product.');
    }
    try {
      const now = new Date().toISOString();
      const docRef = await addDoc(collection(db, 'products'), cleanObject({
        ...product,
        shopId: cleanShopId,
        status: product.status || 'ACTIVE',
        isActive: product.isActive !== false,
        createdAt: now,
        updatedAt: now
      }));
      return docRef.id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'products');
      throw err;
    }
  },
  batchAdd: async (
    products: Omit<Product, 'id'>[],
    options?: {
      shopId?: string;
      user?: { uid?: string; name?: string };
      importBatchId?: string;
    }
  ): Promise<{
    insertedCount: number;
    skippedDuplicateCount: number;
    failedItems: Array<{ product: Omit<Product, 'id'>; error: string }>;
    insertedProductIds: string[];
  }> => {
    if (!Array.isArray(products) || products.length === 0) {
      return {
        insertedCount: 0,
        skippedDuplicateCount: 0,
        failedItems: [],
        insertedProductIds: []
      };
    }

    if (products.length > 1000) {
      throw new Error('Bulk product import exceeds maximum batch limit of 1,000 products per upload.');
    }

    const cleanShopId = String(options?.shopId || products[0]?.shopId || '').trim();
    if (!cleanShopId) {
      throw new Error('Shop ID is required for bulk product import.');
    }

    try {
      // Idempotency & no-overwrite check against existing active products in this shop ONLY
      const existingSnap = await getDocs(
        query(collection(db, 'products'), where('shopId', '==', cleanShopId))
      );

      const existingNames = new Set<string>();
      const existingSkus = new Set<string>();
      const existingBarcodes = new Set<string>();

      existingSnap.forEach((docSnap) => {
        const data = docSnap.data() as Partial<Product>;
        if (data.isDeleted) return;
        const nameKey = String(data.name || '').trim().toLowerCase();
        const skuKey = String(data.sku || '').trim().toLowerCase();
        const barcodeKey = String(data.barcode || '').trim().toLowerCase();
        if (nameKey) existingNames.add(nameKey);
        if (skuKey) existingSkus.add(skuKey);
        if (barcodeKey) existingBarcodes.add(barcodeKey);
      });

      const failedItems: Array<{ product: Omit<Product, 'id'>; error: string }> = [];
      const candidates: Array<{ product: Omit<Product, 'id'> & { shopId: string }; openingStock: number }> = [];
      let skippedDuplicateCount = 0;

      for (const rawProduct of products) {
        const itemShopId = String(rawProduct.shopId || cleanShopId).trim();
        if (itemShopId !== cleanShopId) {
          failedItems.push({
            product: rawProduct,
            error: `Cross-tenant product rejected (${itemShopId} !== ${cleanShopId})`
          });
          continue;
        }

        const nameKey = String(rawProduct.name || '').trim().toLowerCase();
        const skuKey = String(rawProduct.sku || '').trim().toLowerCase();
        const barcodeKey = String(rawProduct.barcode || '').trim().toLowerCase();

        if (
          (nameKey && existingNames.has(nameKey)) ||
          (skuKey && existingSkus.has(skuKey)) ||
          (barcodeKey && existingBarcodes.has(barcodeKey))
        ) {
          skippedDuplicateCount++;
          continue;
        }

        if (nameKey) existingNames.add(nameKey);
        if (skuKey) existingSkus.add(skuKey);
        if (barcodeKey) existingBarcodes.add(barcodeKey);

        const openingStock = Math.max(0, safeNum(rawProduct.openingStock));
        candidates.push({
          product: {
            ...rawProduct,
            shopId: cleanShopId,
            openingStock,
            status: rawProduct.status || 'ACTIVE',
            isActive: rawProduct.isActive !== false
          },
          openingStock
        });
      }

      const chunks = planProductImportBatches(candidates, 400);
      const insertedProductIds: string[] = [];
      let insertedCount = 0;

      for (const chunk of chunks) {
        const batch = writeBatch(db);
        const now = new Date().toISOString();
        const chunkIds: string[] = [];

        for (const { product, openingStock } of chunk) {
          const productRef = doc(collection(db, 'products'));
          chunkIds.push(productRef.id);

          batch.set(
            productRef,
            cleanObject({
              ...product,
              shopId: cleanShopId,
              status: product.status || 'ACTIVE',
              isActive: product.isActive !== false,
              ...(options?.importBatchId ? { importBatchId: options.importBatchId } : {}),
              createdAt: now,
              updatedAt: now
            })
          );

          if (openingStock > 0) {
            const unitCost = roundMoney(safeNum(product.purchasePrice ?? product.unitPrice ?? 0));
            const stockDocId = getCanonicalStockDocId(cleanShopId, productRef.id, MAIN_WAREHOUSE_PROJECT_ID);
            const stockRef = doc(db, 'stocks', stockDocId);

            batch.set(
              stockRef,
              cleanObject({
                shopId: cleanShopId,
                projectId: MAIN_WAREHOUSE_PROJECT_ID,
                warehouseId: MAIN_WAREHOUSE_PROJECT_ID,
                productId: productRef.id,
                productName: product.name,
                sku: product.sku,
                uom: product.uom || 'Each',
                physicalStock: openingStock,
                quantity: openingStock,
                availableStock: openingStock,
                reservedStock: 0,
                unitCost,
                inventoryValue: roundMoney(openingStock * unitCost),
                ledgerSynced: true,
                lastUpdated: now,
                updatedAt: now
              })
            );

            const movementRef = doc(collection(db, 'stockMovements'));
            batch.set(
              movementRef,
              cleanObject({
                shopId: cleanShopId,
                productId: productRef.id,
                materialId: productRef.id,
                productName: product.name,
                materialName: product.name,
                sku: product.sku,
                uom: product.uom || 'Each',
                projectId: MAIN_WAREHOUSE_PROJECT_ID,
                warehouseId: MAIN_WAREHOUSE_PROJECT_ID,
                projectName: 'Main Store',
                type: MovementType.OPENING_STOCK,
                quantity: openingStock,
                currentStock: openingStock,
                unitCost,
                referenceType: 'BULK_IMPORT',
                referenceId: options?.importBatchId || 'BULK_IMPORT',
                remarks: `Opening stock initialized via bulk import (${openingStock} ${product.uom || 'units'})`,
                userId: options?.user?.uid || 'system',
                userName: options?.user?.name || 'System User',
                createdAt: now,
                updatedAt: now
              })
            );
          }
        }

        try {
          await batch.commit();
          insertedCount += chunk.length;
          insertedProductIds.push(...chunkIds);
        } catch (chunkErr: any) {
          handleFirestoreError(chunkErr, OperationType.CREATE, 'products');
          const reason = chunkErr?.message || 'Firestore batch write failed';
          for (const { product } of chunk) {
            failedItems.push({ product, error: reason });
          }
        }
      }

      if (insertedCount > 0) {
        notifyInventoryUpdated(cleanShopId);
      }

      return {
        insertedCount,
        skippedDuplicateCount,
        failedItems,
        insertedProductIds
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'products');
      throw err;
    }
  },
  createDiscoveredProducts: async (
    items: Array<{
      groupKey: string;
      product: Omit<Product, 'id'>;
      openingStock?: number;
      allowSimilarCreate?: boolean;
    }>,
    options: {
      shopId: string;
      user?: { uid?: string; name?: string; email?: string };
      adapter?: DiscoveryCatalogAdapter;
    }
  ): Promise<{
    created: Array<{ groupKey: string; product: Product }>;
    duplicateConflicts: Array<{
      groupKey: string;
      reason: string;
      existingProduct: Product;
    }>;
    failed: Array<{ groupKey: string; error: string }>;
  }> => {
    const cleanShopId = String(options?.shopId || '').trim();
    if (!cleanShopId) {
      throw new Error('Shop ID is required to create discovered products.');
    }
    if (!Array.isArray(items) || items.length === 0) {
      return { created: [], duplicateConflicts: [], failed: [] };
    }

    const adapter: DiscoveryCatalogAdapter = options?.adapter || {
      listShopProducts: async (targetShopId: string) => {
        const snap = await getDocs(
          query(collection(db, 'products'), where('shopId', '==', targetShopId))
        );
        return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Product));
      },
      generateDocId: (colName) => doc(collection(db, colName)).id,
      commitBatch: async (ops) => {
        for (let i = 0; i < ops.length; i += 400) {
          const chunk = ops.slice(i, i + 400);
          const batch = writeBatch(db);
          for (const op of chunk) {
            batch.set(doc(db, op.collectionName, op.docId), cleanObject(op.data));
          }
          await batch.commit();
        }
      }
    };

    const lockedKeys: string[] = [];
    const itemsToProcess: typeof items = [];
    const failed: Array<{ groupKey: string; error: string }> = [];

    for (const item of items) {
      const skuKey = normalizeSku(item.product.sku);
      const nameKey = normalizeProductName(item.product.name);
      const lockKey = `${cleanShopId}::${skuKey || nameKey || item.groupKey}`;
      if (inFlightDiscoveryKeys.has(lockKey)) {
        failed.push({
          groupKey: item.groupKey,
          error: 'Product creation is already in progress for this item.'
        });
        continue;
      }
      inFlightDiscoveryKeys.add(lockKey);
      lockedKeys.push(lockKey);
      itemsToProcess.push(item);
    }

    try {
      const existingProducts = await adapter.listShopProducts(cleanShopId);
      const workingCatalog: Product[] = existingProducts.filter((p) => !p.isDeleted);

      const created: Array<{ groupKey: string; product: Product }> = [];
      const duplicateConflicts: Array<{
        groupKey: string;
        reason: string;
        existingProduct: Product;
      }> = [];
      const batchOps: DiscoveryBatchWriteOp[] = [];
      const now = new Date().toISOString();
      const actorUid = options?.user?.uid || auth.currentUser?.uid || 'system';
      const actorName = options?.user?.name || options?.user?.email || 'Store User';

      for (const item of itemsToProcess) {
        const itemShopId = String(item.product.shopId || cleanShopId).trim();
        if (itemShopId !== cleanShopId) {
          failed.push({
            groupKey: item.groupKey,
            error: `Cross-tenant product rejected (${itemShopId} !== ${cleanShopId})`
          });
          continue;
        }

        const cleanSku = String(item.product.sku || '').trim();
        const cleanName = String(item.product.name || '').trim();
        const cleanCategory = String(item.product.category || '').trim();
        const cleanUom = String(item.product.uom || '').trim();
        const purchasePrice = Number(item.product.purchasePrice);
        const sellingPrice = Number(item.product.sellingPrice ?? item.product.unitPrice);

        if (!cleanSku || !cleanName || !cleanCategory || !cleanUom) {
          failed.push({
            groupKey: item.groupKey,
            error: 'SKU, Product Name, Category, and Unit are mandatory.'
          });
          continue;
        }

        if (!Number.isFinite(purchasePrice) || purchasePrice < 0 || !Number.isFinite(sellingPrice) || sellingPrice <= 0) {
          failed.push({
            groupKey: item.groupKey,
            error: 'Valid Purchase Price and Selling Price are mandatory.'
          });
          continue;
        }

        const duplicates = findPossibleProductDuplicates(
          {
            sku: cleanSku,
            name: cleanName,
            barcode: item.product.barcode
          },
          workingCatalog,
          cleanShopId
        );

        const blockingMatch =
          duplicates.find((d) => d.isHardBlock) ||
          (!item.allowSimilarCreate ? duplicates[0] : undefined);

        if (blockingMatch) {
          duplicateConflicts.push({
            groupKey: item.groupKey,
            reason: blockingMatch.label,
            existingProduct: blockingMatch.product
          });
          continue;
        }

        const openingStock = Math.max(0, safeNum(item.openingStock ?? item.product.openingStock ?? 0));
        const minStockLevel = Math.max(0, safeNum(item.product.minStockLevel ?? 5));
        const productId = adapter.generateDocId('products');

        const productData: Product = {
          ...item.product,
          id: productId,
          shopId: cleanShopId,
          sku: cleanSku,
          name: cleanName,
          category: cleanCategory,
          subcategory: String(item.product.subcategory || '').trim() || 'General',
          uom: cleanUom,
          purchasePrice: roundMoney(purchasePrice),
          sellingPrice: roundMoney(sellingPrice),
          unitPrice: roundMoney(sellingPrice),
          minStockLevel,
          reorderLevel: minStockLevel,
          openingStock,
          description:
            String(item.product.description || '').trim() ||
            `Created via Sales Import product discovery (${cleanSku})`,
          status: 'ACTIVE',
          isActive: true,
          createdAt: now,
          updatedAt: now
        };

        batchOps.push({
          collectionName: 'products',
          docId: productId,
          data: {
            ...productData,
            createdBy: actorUid
          }
        });

        // Opening stock defaults to 0; only initialize stocks & ledger when user explicitly enters > 0
        if (openingStock > 0) {
          const unitCost = roundMoney(purchasePrice);
          const stockDocId = getCanonicalStockDocId(cleanShopId, productId, MAIN_WAREHOUSE_PROJECT_ID);

          batchOps.push({
            collectionName: 'stocks',
            docId: stockDocId,
            data: {
              shopId: cleanShopId,
              projectId: MAIN_WAREHOUSE_PROJECT_ID,
              warehouseId: MAIN_WAREHOUSE_PROJECT_ID,
              productId,
              productName: cleanName,
              sku: cleanSku,
              uom: cleanUom,
              physicalStock: openingStock,
              quantity: openingStock,
              availableStock: openingStock,
              reservedStock: 0,
              unitCost,
              inventoryValue: roundMoney(openingStock * unitCost),
              ledgerSynced: true,
              lastUpdated: now,
              updatedAt: now
            }
          });

          const movementId = adapter.generateDocId('stockMovements');
          batchOps.push({
            collectionName: 'stockMovements',
            docId: movementId,
            data: {
              id: movementId,
              shopId: cleanShopId,
              productId,
              materialId: productId,
              productName: cleanName,
              materialName: cleanName,
              sku: cleanSku,
              uom: cleanUom,
              projectId: MAIN_WAREHOUSE_PROJECT_ID,
              warehouseId: MAIN_WAREHOUSE_PROJECT_ID,
              projectName: 'Main Store',
              type: MovementType.OPENING_STOCK,
              quantity: openingStock,
              currentStock: openingStock,
              unitCost,
              referenceType: 'SALES_IMPORT_PRODUCT_DISCOVERY',
              referenceId: productId,
              remarks: `Opening stock initialized during Sales Import product creation (${openingStock} ${cleanUom})`,
              userId: actorUid,
              userName: actorName,
              createdAt: now,
              updatedAt: now
            }
          });
        }

        const auditId = adapter.generateDocId('auditLogEvents');
        batchOps.push({
          collectionName: 'auditLogEvents',
          docId: auditId,
          data: {
            eventId: auditId,
            shopId: cleanShopId,
            eventType: 'PRODUCT_CREATED',
            entityType: 'Product',
            entityId: productId,
            description: `Created product "${cleanName}" (${cleanSku}) via Sales Import auto-discovery`,
            performedBy: actorUid,
            performedByName: actorName,
            timestamp: now,
            metadata: {
              source: 'SALES_IMPORT_AUTO_DISCOVERY',
              sku: cleanSku,
              category: cleanCategory,
              uom: cleanUom,
              purchasePrice: roundMoney(purchasePrice),
              sellingPrice: roundMoney(sellingPrice),
              openingStock
            }
          }
        });

        workingCatalog.push(productData);
        created.push({ groupKey: item.groupKey, product: productData });
      }

      if (batchOps.length > 0) {
        await adapter.commitBatch(batchOps);
        if (!options?.adapter) {
          notifyInventoryUpdated(cleanShopId);
        }
      }

      return { created, duplicateConflicts, failed };
    } catch (err) {
      if (!options?.adapter) {
        handleFirestoreError(err, OperationType.CREATE, 'products');
      }
      throw err;
    } finally {
      for (const lockKey of lockedKeys) {
        inFlightDiscoveryKeys.delete(lockKey);
      }
    }
  },
  update: async (id: string, product: Partial<Product>) => {
    try {
      const { shopId: _ignoredShopId, ...safeProduct } = product as any;
      await updateDoc(doc(db, 'products', id), cleanObject({
        ...safeProduct,
        updatedAt: new Date().toISOString()
      }));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `products/${id}`);
    }
  },
  delete: async (id: string, reason = 'Moved to Recycle Bin', user?: any) => {
    try {
      // ENTERPRISE DATA PROTECTION: NEVER physically delete. Always soft-delete with original ID preserved.
      await updateDoc(doc(db, 'products', id), {
        isDeleted: true,
        deletedAt: new Date().toISOString(),
        deletedBy: user?.uid || 'user',
        deletedByName: user?.name || user?.email || 'User',
        deleteReason: reason,
        originalCollection: 'products',
        originalDocumentId: id,
      });

      try {
        await addDoc(collection(db, 'auditLogs'), cleanObject({
          timestamp: new Date().toISOString(),
          shopId: user?.shopId || '',
          userId: user?.uid || 'user',
          userName: user?.name || 'User',
          action: 'PRODUCT_DELETED',
          recordType: 'Product',
          recordId: id,
          reason,
          details: `Product ${id} moved to Recycle Bin.`
        }));
      } catch (_) {}
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `products/${id}`);
    }
  },
  batchDelete: async (ids: string[], reason = 'Batch moved to Recycle Bin', user?: any) => {
    try {
      // ENTERPRISE DATA PROTECTION: Safe soft-delete
      const batch = writeBatch(db);
      ids.forEach(id => {
        batch.update(doc(db, 'products', id), {
          isDeleted: true,
          deletedAt: new Date().toISOString(),
          deletedBy: user?.uid || 'user',
          deletedByName: user?.name || user?.email || 'User',
          deleteReason: reason,
          originalCollection: 'products',
          originalDocumentId: id,
        });
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'products/batch');
    }
  }
};

export const POService = {
  subscribe: (callback: (orders: PurchaseOrder[]) => void, options?: SubscriptionOptions) => {
    return subscribeCollectionWithShopFallback<PurchaseOrder>(
      'purchaseOrders',
      (items) => items.filter((o: any) => !o.isDeleted),
      callback,
      options
    );
  },
  add: async (po: Omit<PurchaseOrder, 'id'>) => {
    try {
      const docRef = await addDoc(collection(db, 'purchaseOrders'), cleanObject({
        ...po,
        createdAt: new Date().toISOString()
      }));
      return docRef.id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'purchaseOrders');
      return null;
    }
  },
  update: async (id: string, updates: Partial<PurchaseOrder>) => {
    try {
      const { shopId: _ignoredShopId, ...safeUpdates } = updates as any;
      await updateDoc(doc(db, 'purchaseOrders', id), cleanObject({
        ...safeUpdates,
        updatedAt: new Date().toISOString()
      }));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'purchaseOrders');
      throw err;
    }
  },
  updateStatus: async (
    po: PurchaseOrder, 
    status: PurchaseOrder['status'], 
    additionalUpdates: any = {}, 
    approverInfo?: { userId: string; userName: string; remarks?: string; stage?: string; action?: string }
  ) => {
    try {
      const batch = writeBatch(db);
      const poRef = doc(db, 'purchaseOrders', po.id!);
      
      let approvalData: Partial<PurchaseOrder> = {};

      if (status === 'APPROVED') {
        const approverUserId = approverInfo?.userId || auth.currentUser?.uid;
        const approverName = approverInfo?.userName || auth.currentUser?.displayName || 'Authorized Approver';

        if (!approverUserId) {
          throw new Error('Authentication required: A valid authenticated user is required to approve a Purchase Order.');
        }

        const approvedAt = new Date().toISOString();
        const approvalStage = approverInfo?.stage || (po.status === 'PRICE_VERIFICATION_REQUIRED' ? 'Price Verification Approval' : 'Purchase Order Approval');
        const approvalAction = approverInfo?.action || (additionalUpdates?.priceVerification ? 'Price Override & Approved' : 'Approved');
        const approvalRemarks = approverInfo?.remarks || additionalUpdates?.priceVerification?.reason || '';

        const newApprovalEvent: POApprovalEvent = {
          stage: approvalStage,
          approverName,
          approverUserId,
          date: approvedAt,
          action: approvalAction,
          ...(approvalRemarks ? { remarks: approvalRemarks } : {})
        };

        const existingHistory = Array.isArray(po.approvalHistory) ? po.approvalHistory : [];

        approvalData = {
          approvedByUserId: approverUserId,
          approvedByName: approverName,
          approvedAt: approvedAt,
          approvalHistory: [...existingHistory, newApprovalEvent]
        };
      } else if (status === 'REJECTED') {
        const rejectUserId = approverInfo?.userId || auth.currentUser?.uid;
        const rejectUserName = approverInfo?.userName || auth.currentUser?.displayName || 'Authorized Reviewer';
        const rejectDate = new Date().toISOString();

        if (rejectUserId) {
          const rejectEvent: POApprovalEvent = {
            stage: approverInfo?.stage || 'Purchase Order Review',
            approverName: rejectUserName,
            approverUserId: rejectUserId,
            date: rejectDate,
            action: 'Rejected',
            ...(approverInfo?.remarks ? { remarks: approverInfo.remarks } : {})
          };
          const existingHistory = Array.isArray(po.approvalHistory) ? po.approvalHistory : [];
          approvalData = {
            approvalHistory: [...existingHistory, rejectEvent]
          };
        }
      }

      batch.update(poRef, cleanObject({
        status,
        updatedAt: new Date().toISOString(),
        ...approvalData,
        ...additionalUpdates
      }));

      if (status === 'APPROVED') {
        const approverName = approvalData.approvedByName || approverInfo?.userName || auth.currentUser?.displayName || 'Authorized Approver';
        const approverUserId = approvalData.approvedByUserId || approverInfo?.userId || auth.currentUser?.uid || 'system';
        const poShopId = po.shopId || '';
        const productIds = Array.from(new Set(po.items.map(i => i.productId).filter(Boolean)));
        
        // Fetch existing stocks for Main Warehouse (scoped to this shop where applicable)
        const stockSnapshots = await Promise.all(
          Array.from({ length: Math.ceil(productIds.length / 10) }, (_, i) =>
            getDocs(query(
              collection(db, 'stocks'),
              where('productId', 'in', productIds.slice(i * 10, i * 10 + 10))
            ))
          )
        );

        const allMatchingStocks: Stock[] = [];
        stockSnapshots.forEach(snap => {
          snap.forEach(d => {
            allMatchingStocks.push({ id: d.id, ...d.data() } as Stock);
          });
        });

        // Fetch products details for full-featured stock movement records
        const productSnapshots = await Promise.all(
          Array.from({ length: Math.ceil(productIds.length / 10) }, (_, i) =>
            getDocs(query(
              collection(db, 'products'),
              where('__name__', 'in', productIds.slice(i * 10, i * 10 + 10))
            ))
          )
        );
        const productsDict: Record<string, Product> = {};
        productSnapshots.forEach(snap => {
          snap.forEach(d => {
            productsDict[d.id] = { id: d.id, ...d.data() } as Product;
          });
        });

        const nowIso = new Date().toISOString();

        for (const item of po.items) {
          const identity = resolveProductIdentity(item.productId, productsDict, item);
          const authoritative = resolveAuthoritativeStockRecord(
            item.productId,
            MAIN_WAREHOUSE_PROJECT_ID,
            allMatchingStocks,
            poShopId
          );
          const canonicalStockId = getCanonicalStockDocId(poShopId, item.productId, MAIN_WAREHOUSE_PROJECT_ID);
          const stockRef = doc(db, 'stocks', authoritative?.id || canonicalStockId);
          const currentPhysical = authoritative
            ? safeNum(authoritative.physicalStock ?? (authoritative as any).quantity ?? 0)
            : 0;
          const currentIncoming = authoritative ? safeNum((authoritative as any).incomingQuantity ?? 0) : 0;

          batch.set(stockRef, cleanObject({
            id: stockRef.id,
            shopId: poShopId || (authoritative as any)?.shopId || '',
            projectId: MAIN_WAREHOUSE_PROJECT_ID,
            warehouseId: MAIN_WAREHOUSE_PROJECT_ID,
            productId: item.productId,
            productName: identity.productName,
            sku: identity.sku,
            uom: identity.uom,
            quantity: currentPhysical,
            physicalStock: currentPhysical,
            reservedStock: authoritative ? safeNum(authoritative.reservedStock ?? 0) : 0,
            availableStock: authoritative
              ? Math.max(0, currentPhysical - safeNum(authoritative.reservedStock ?? 0))
              : 0,
            incomingQuantity: currentIncoming + safeNum(item.quantityOrdered),
            lastUpdated: nowIso,
            updatedAt: nowIso
          }), { merge: true });

          // Log non-physical INCOMING_STOCK ledger entry (never inflates physicalStock)
          const movementRef = doc(collection(db, 'stockMovements'));
          batch.set(movementRef, cleanObject({
            id: movementRef.id,
            shopId: poShopId,
            productId: item.productId,
            productName: identity.productName,
            materialName: identity.productName,
            size: identity.product?.size || '',
            sku: identity.sku || 'N/A',
            uom: identity.uom,
            projectId: MAIN_WAREHOUSE_PROJECT_ID,
            warehouseId: MAIN_WAREHOUSE_PROJECT_ID,
            projectName: 'Main Store',
            type: MovementType.INCOMING_STOCK,
            quantity: item.quantityOrdered,
            currentStock: currentPhysical,
            userName: approverName,
            userId: approverUserId,
            referenceId: po.id,
            referenceType: 'PURCHASE_ORDER',
            referenceNumber: po.poNumber,
            remarks: `PO #${po.poNumber || po.id} approved by ${approverName}. Incoming stock expected at Main Store.`,
            createdAt: nowIso,
            updatedAt: nowIso
          }));
        }
      }

      await batch.commit();
    } catch (err: any) {
      handleFirestoreError(err, OperationType.UPDATE, `purchaseOrders/${po.id}`);
      throw err;
    }
  },
  recordPayment: async (
    poId: string, 
    payment: Omit<PaymentRecord, 'id' | 'recordedAt'> & { recordedByName?: string; recordedByUserId?: string }
  ) => {
    try {
      const currentUser = auth.currentUser;
      if (!currentUser) throw new Error('Authentication required to record a payment');
      
      const poRef = doc(db, 'purchaseOrders', poId);
      const poSnap = await getDoc(poRef);
      if (!poSnap.exists()) {
        throw new Error('Purchase Order not found');
      }

      const poData = poSnap.data() as PurchaseOrder;
      const validPayments = (poData.payments || []).filter(p => !p.isReversed);
      const amountPaid = roundMoney(validPayments.reduce((sum, p) => sum + roundMoney(p.amount), 0));
      const totalPoAmount = roundMoney(poData.grandTotal || poData.totalAmount || 0);
      const currentOutstanding = roundMoney(Math.max(0, totalPoAmount - amountPaid));

      if (currentOutstanding <= 0) {
        throw new Error('This Purchase Order is already fully paid.');
      }

      const paymentAmount = roundMoney(payment.amount);
      if (paymentAmount > currentOutstanding) {
        throw new Error('Payment cannot exceed outstanding amount.');
      }

      const newPayment: PaymentRecord = {
        id: crypto.randomUUID(),
        amount: paymentAmount,
        paymentDate: payment.paymentDate,
        paymentMethod: payment.paymentMethod,
        referenceNumber: payment.referenceNumber || '',
        remarks: payment.remarks || '',
        recordedByUserId: payment.recordedByUserId || currentUser.uid,
        recordedByName: payment.recordedByName || currentUser.displayName || currentUser.email || 'Authorized User',
        recordedAt: new Date().toISOString()
      };

      await updateDoc(poRef, {
        payments: arrayUnion(newPayment),
        updatedAt: new Date().toISOString()
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'purchaseOrders');
      throw err;
    }
  },
  reversePayment: async (poId: string, paymentId: string, po: PurchaseOrder, reason: string) => {
    try {
      const currentUser = auth.currentUser;
      if (!currentUser) throw new Error('Authentication required to reverse a payment');

      const poRef = doc(db, 'purchaseOrders', poId);
      const payments = po.payments || [];
      const updatedPayments = payments.map(p => {
        if (p.id === paymentId) {
          return {
            ...p,
            isReversed: true,
            reversalReason: reason,
            reversedByUserId: currentUser.uid,
            reversedByName: currentUser.displayName || 'Unknown User',
            reversedAt: new Date().toISOString()
          };
        }
        return p;
      });

      await updateDoc(poRef, {
        payments: updatedPayments,
        updatedAt: new Date().toISOString()
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'purchaseOrders');
      throw err;
    }
  },
  deletePO: async (poId: string, reason: string, user: { uid: string; name: string; role: string }) => {
    try {
      // 1. Dependency Check
      const grnQuery = query(collection(db, 'grns'), where('poId', '==', poId));
      const dcQuery = query(collection(db, 'deliveryChallans'), where('poId', '==', poId));
      const smQuery = query(collection(db, 'stockMovements'), where('referenceId', '==', poId));
      
      const [grnSnap, dcSnap, smSnap] = await Promise.all([
        getDocs(grnQuery),
        getDocs(dcQuery),
        getDocs(smQuery)
      ]);

      const hasDependencies = !grnSnap.empty || !dcSnap.empty || !smSnap.empty;

      const poRef = doc(db, 'purchaseOrders', poId);
      const poSnap = await getDoc(poRef);
      if (!poSnap.exists()) throw new Error('Purchase Order not found');
      const poData = poSnap.data() as PurchaseOrder;

      const auditRef = doc(collection(db, 'poDeletionAudit'));
      const auditData: PODeletionAudit = {
        id: auditRef.id,
        poId,
        poNumber: poData.poNumber,
        vendorId: poData.vendorId,
        projectId: poData.projectId,
        totalAmount: poData.grandTotal || poData.totalAmount || 0,
        status: poData.status,
        deletedBy: user.uid,
        deletedByName: user.name,
        deletedAt: new Date().toISOString(),
        reason,
        action: hasDependencies ? 'VOIDED' : 'DELETED',
        dependencies: {
          grnCount: grnSnap.size,
          dcCount: dcSnap.size,
          smCount: smSnap.size
        }
      };

      const batch = writeBatch(db);
      batch.set(auditRef, cleanObject(auditData));

      if (hasDependencies) {
        // VOID the PO
        batch.update(poRef, cleanObject({
          status: 'VOIDED',
          isVoided: true,
          voidedAt: new Date().toISOString(),
          voidedBy: user.uid,
          voidedByName: user.name,
          voidReason: reason,
          updatedAt: new Date().toISOString()
        }));
      } else {
        // Soft DELETE the PO
        batch.update(poRef, cleanObject({
          isDeleted: true,
          deletedAt: new Date().toISOString(),
          deletedBy: user.uid,
          deletedByName: user.name,
          deleteReason: reason,
          updatedAt: new Date().toISOString()
        }));
      }

      await batch.commit();
    } catch (err: any) {
      handleFirestoreError(err, OperationType.DELETE, `purchaseOrders/${poId}`);
      throw err;
    }
  }
};



export const ProjectService = {
  subscribe: (callback: (projects: Project[]) => void) => {
    return onSnapshot(collection(db, 'projects'), (snapshot) => {
      const active = snapshot.docs
        .map(d => ({ id: d.id, ...d.data() } as Project))
        .filter((p: any) => !p.isDeleted);
      callback(active);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'projects'));
  },
  subscribeRoleAware: (profile: UserProfile | null | undefined, callback: (projects: Project[]) => void) => {
    if (!profile) {
      callback([]);
      return () => {};
    }

    if (profile.role === UserRole.ADMIN || profile.role === UserRole.MANAGER) {
      return onSnapshot(collection(db, 'projects'), (snapshot) => {
        const active = snapshot.docs
          .map(d => ({ id: d.id, ...d.data() } as Project))
          .filter((p: any) => !p.isDeleted);
        callback(active);
      }, (err) => handleFirestoreError(err, OperationType.LIST, 'projects'));
    }
    
    if (profile.role === UserRole.PROJECT_MANAGER) {
      const qManager = query(collection(db, 'projects'), where('managerId', '==', profile.uid));
      // PM might also be explicitly assigned to other projects (optional safeguard)
      const assigned = profile.assignedProjects || [];
      if (assigned.length > 0) {
        let allProjectsMap = new Map();
        
        const chunks = [];
        for (let i = 0; i < assigned.length; i += 10) {
          chunks.push(assigned.slice(i, i + 10));
        }
        
        const unsubs: (() => void)[] = [];
        
        const unsubManager = onSnapshot(qManager, (snapshot) => {
          snapshot.docs.forEach(d => {
            const p = { id: d.id, ...d.data() } as Project;
            if (!(p as any).isDeleted) allProjectsMap.set(d.id, p);
          });
          callback(Array.from(allProjectsMap.values()));
        });
        unsubs.push(unsubManager);
        
        chunks.forEach(chunk => {
           const qAssigned = query(collection(db, 'projects'), where(documentId(), 'in', chunk));
           const unsubAssigned = onSnapshot(qAssigned, (snapshot) => {
             snapshot.docs.forEach(d => {
               const p = { id: d.id, ...d.data() } as Project;
               if (!(p as any).isDeleted) allProjectsMap.set(d.id, p);
             });
             callback(Array.from(allProjectsMap.values()));
           });
           unsubs.push(unsubAssigned);
        });
        
        return () => unsubs.forEach(u => u());
      } else {
        return onSnapshot(qManager, (snapshot) => {
          const active = snapshot.docs
            .map(d => ({ id: d.id, ...d.data() } as Project))
            .filter((p: any) => !p.isDeleted);
          callback(active);
        }, (err) => handleFirestoreError(err, OperationType.LIST, 'projects'));
      }
    }

    if (profile.role === UserRole.STORE_KEEPER) {
      // "Can view only active projects that require warehouse operations." - we can filter by status ACTIVE/PLANNING.
      const q = query(collection(db, 'projects'), where('status', 'in', ['ACTIVE', 'PLANNING']));
      return onSnapshot(q, (snapshot) => {
        const active = snapshot.docs
          .map(d => ({ id: d.id, ...d.data() } as Project))
          .filter((p: any) => !p.isDeleted);
        callback(active);
      }, (err) => handleFirestoreError(err, OperationType.LIST, 'projects'));
    }

    // SITE_SUPERVISOR, QUALITY_ENGINEER, ACCOUNTANT ... use assigned projects ONLY.
    const assigned = profile.assignedProjects || [];
    if (assigned.length === 0) {
      callback([]);
      return () => {};
    }

    if (assigned.length <= 10) {
       const q = query(collection(db, 'projects'), where(documentId(), 'in', assigned));
       return onSnapshot(q, (snapshot) => {
         const active = snapshot.docs
           .map(d => ({ id: d.id, ...d.data() } as Project))
           .filter((p: any) => !p.isDeleted);
         callback(active);
       }, (err) => handleFirestoreError(err, OperationType.LIST, 'projects'));
    } else {
       const unsubs: (() => void)[] = [];
       const chunks = [];
       for (let i = 0; i < assigned.length; i += 10) {
         chunks.push(assigned.slice(i, i + 10));
       }
       const allProjectsMap = new Map();
       
       chunks.forEach(chunk => {
         const q = query(collection(db, 'projects'), where(documentId(), 'in', chunk));
         const unsub = onSnapshot(q, (snapshot) => {
            snapshot.docs.forEach(d => {
              const p = { id: d.id, ...d.data() } as Project;
              if (!(p as any).isDeleted) allProjectsMap.set(d.id, p);
            });
            callback(Array.from(allProjectsMap.values()));
         }, (err) => handleFirestoreError(err, OperationType.LIST, 'projects'));
         unsubs.push(unsub);
       });
       return () => unsubs.forEach(u => u());
    }
  },
  delete: async (projectId: string, reason = 'Moved to Recycle Bin', user?: any) => {
    try {
      // ENTERPRISE DATA PROTECTION: Soft delete
      await updateDoc(doc(db, 'projects', projectId), {
        isDeleted: true,
        deletedAt: new Date().toISOString(),
        deletedBy: user?.uid || 'user',
        deletedByName: user?.name || user?.email || 'User',
        deleteReason: reason,
        originalCollection: 'projects',
        originalDocumentId: projectId,
      });

      try {
        await addDoc(collection(db, 'auditLogs'), {
          timestamp: new Date().toISOString(),
          userId: user?.uid || 'user',
          userName: user?.name || 'User',
          action: 'PROJECT_DELETED',
          recordType: 'Project',
          recordId: projectId,
          reason,
          details: `Project ${projectId} moved to Recycle Bin.`
        });
      } catch (_) {}
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `projects/${projectId}`);
      throw err;
    }
  },
  add: async (project: Omit<Project, 'id'>) => {
    try {
      const docRef = await addDoc(collection(db, 'projects'), cleanObject(project));
      return docRef.id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'projects');
      throw err;
    }
  },
  update: async (projectId: string, updates: Partial<Project>) => {
    try {
      const docRef = doc(db, 'projects', projectId);
      await updateDoc(docRef, cleanObject(updates));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `projects/${projectId}`);
      throw err;
    }
  },
  assignManager: async (projectId: string, managerId: string, managerName: string, assignedByUid: string, assignedByName: string) => {
    try {
      const docRef = doc(db, 'projects', projectId);
      await updateDoc(docRef, cleanObject({
        managerId,
        managerName
      }));
      
      const auditRef = doc(collection(db, 'auditLogs'));
      await setDoc(auditRef, cleanObject({
        id: auditRef.id,
        type: 'PROJECT_MANAGER_ASSIGNMENT',
        projectId,
        newManagerId: managerId,
        newManagerName: managerName,
        assignedBy: assignedByUid,
        assignedByName: assignedByName,
        createdAt: new Date().toISOString()
      }));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `projects/${projectId}/assignManager`);
      throw err;
    }
  }
};

export const VendorService = {
  subscribe: (callback: (vendors: Vendor[]) => void) => {
    return onSnapshot(collection(db, 'vendors'), (snapshot) => {
      const active = snapshot.docs
        .map(d => ({ id: d.id, ...d.data() } as Vendor))
        .filter((v: any) => !v.isDeleted);
      callback(active);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'vendors'));
  },
  delete: async (vendorId: string, reason = 'Moved to Recycle Bin', user?: any) => {
    try {
      await updateDoc(doc(db, 'vendors', vendorId), {
        isDeleted: true,
        deletedAt: new Date().toISOString(),
        deletedBy: user?.uid || 'user',
        deletedByName: user?.name || user?.email || 'User',
        deleteReason: reason,
        originalCollection: 'vendors',
        originalDocumentId: vendorId,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `vendors/${vendorId}`);
    }
  },
  add: async (vendor: Omit<Vendor, 'id'>) => {
    try {
      const docRef = await addDoc(collection(db, 'vendors'), cleanObject({
        ...vendor,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }));
      return docRef.id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'vendors');
      throw err;
    }
  },
  update: async (vendorId: string, updates: Partial<Vendor>) => {
    try {
      const docRef = doc(db, 'vendors', vendorId);
      await updateDoc(docRef, cleanObject({
        ...updates,
        updatedAt: new Date().toISOString()
      }));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `vendors/${vendorId}`);
      throw err;
    }
  }
};

export const MaterialPriceHistoryService = {
  subscribe: (callback: (records: any[]) => void) => {
    return onSnapshot(collection(db, 'materialPriceHistory'), (snapshot) => {
      const active = snapshot.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter((r: any) => !r.isDeleted);
      callback(active);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'materialPriceHistory'));
  },
  getLatestPrice: async (materialId: string) => {
    try {
      const q = query(
        collection(db, 'materialPriceHistory'), 
        where('materialId', '==', materialId)
      );
      const snapshot = await getDocs(q);
      const records = snapshot.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter((r: any) => !r.isDeleted);
      records.sort((a: any, b: any) => new Date(b.purchaseDate).getTime() - new Date(a.purchaseDate).getTime());
      return records.length > 0 ? records[0] : null;
    } catch (err) {
      console.error("Error fetching latest price", err);
      return null;
    }
  },
  getMaterialStats: async (materialId: string) => {
    try {
      const q = query(collection(db, 'materialPriceHistory'), where('materialId', '==', materialId));
      const snapshot = await getDocs(q);
      const records = snapshot.docs
        .map(d => ({ id: d.id, ...d.data() }) as any)
        .filter((r: any) => !r.isDeleted);
      if (records.length === 0) return null;
      
      records.sort((a: any, b: any) => new Date(b.purchaseDate).getTime() - new Date(a.purchaseDate).getTime());
      
      const lastPrice = records[0].unitPrice;
      const lowestPrice = Math.min(...records.map((r: any) => r.unitPrice));
      const averagePrice = records.reduce((acc: number, r: any) => acc + r.unitPrice * r.quantity, 0) / 
                           records.reduce((acc: number, r: any) => acc + r.quantity, 0);

      return {
        lastPrice,
        lowestPrice,
        averagePrice,
        lastPurchaseDate: records[0].purchaseDate
      };
    } catch (err) {
      console.error("Error fetching stats", err);
      return null;
    }
  },
  getAll: async () => {
    try {
      const snapshot = await getDocs(collection(db, 'materialPriceHistory'));
      return snapshot.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter((r: any) => !r.isDeleted);
    } catch (err) {
      console.error("Error fetching all price history", err);
      return [];
    }
  },
  add: async (record: Omit<any, 'id'>) => {
    try {
      const docRef = await addDoc(collection(db, 'materialPriceHistory'), cleanObject(record));
      return docRef.id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'materialPriceHistory');
      throw err;
    }
  }
};

export const GRNService = {
  subscribe: (callback: (grns: GRN[]) => void, options?: SubscriptionOptions) => {
    return subscribeCollectionWithShopFallback<GRN>(
      'grns',
      (items) => items.filter((g: any) => !g.isDeleted),
      callback,
      options
    );
  },
  create: async (grn: Omit<GRN, 'id'>) => {
    // 1. Validate GRN Identification
    const grnNumber = (grn.grnNumber || '').trim();
    if (!grnNumber) {
      const err: any = new Error('GRN ID is required.');
      err.code = 'INVALID_GRN_ID';
      throw err;
    }

    // 2. Strict Duplicate Protection (Part 11)
    const grnsRef = collection(db, 'grns');
    const qDup = query(grnsRef, where('grnNumber', '==', grnNumber));
    const dupSnap = await getDocs(qDup);
    if (!dupSnap.empty) {
      const err: any = new Error('GRN ID already exists. Please use a unique GRN ID.');
      err.code = 'DUPLICATE_GRN_ID';
      throw err;
    }

    // 3. Validate Material Line Items & Quantities (Part 12)
    if (!grn.items || grn.items.length === 0) {
      const err: any = new Error('At least one material item is required to create a Goods Receipt Note.');
      err.code = 'EMPTY_ITEMS';
      throw err;
    }

    for (const item of grn.items) {
      if (!item.productId) {
        const err: any = new Error('Material reference (productId) is missing on an item.');
        err.code = 'INVALID_PRODUCT_ID';
        throw err;
      }
      const recQty = Number(item.receivedQuantity);
      if (isNaN(recQty) || !isFinite(recQty) || recQty <= 0) {
        const err: any = new Error(`Received quantity (${item.receivedQuantity}) for ${item.name || item.productId} must be a valid positive number.`);
        err.code = 'INVALID_QUANTITY';
        throw err;
      }
    }

    // 4. Validate PO Reference and Check Remaining Quantities (Part 2 & Part 11)
    let poDoc: PurchaseOrder | null = null;
    let poRef = null;
    if (grn.poId && grn.poId !== 'MANUAL') {
      poRef = doc(db, 'purchaseOrders', grn.poId);
      const poSnap = await getDoc(poRef);
      if (!poSnap.exists()) {
        const err: any = new Error(`Purchase Order reference '${grn.poId}' not found in database.`);
        err.code = 'PO_NOT_FOUND';
        throw err;
      }
      poDoc = poSnap.data() as PurchaseOrder;

      // Check PO items remaining quantities
      for (const item of grn.items) {
        const poItem = poDoc.items?.find(pi => pi.productId === item.productId || (item.sku && pi.sku === item.sku));
        if (poItem) {
          const ordered = Number(poItem.quantityOrdered) || 0;
          const previouslyReceived = Number(poItem.quantityReceived) || 0;
          const remaining = Math.max(0, ordered - previouslyReceived);
          const currentRec = Number(item.receivedQuantity) || 0;

          if (remaining <= 0) {
            const err: any = new Error(`Cannot receive material: This PO quantity for '${item.name || poItem.productName || item.productId}' has already been received in full.`);
            err.code = 'PO_ALREADY_FULFILLED';
            throw err;
          }
          if (currentRec > remaining) {
            const err: any = new Error(`Received quantity (${currentRec}) exceeds remaining PO quantity (${remaining}) for '${item.name || poItem.productName || item.productId}'.`);
            err.code = 'EXCEEDS_REMAINING_QTY';
            throw err;
          }
        }
      }
    }

    // 5. Fetch Project & Vendor contexts
    let projectDoc: Project | null = null;
    if (grn.projectId) {
      try {
        const pSnap = await getDoc(doc(db, 'projects', grn.projectId));
        if (pSnap.exists()) projectDoc = pSnap.data() as Project;
      } catch {}
    }

    let vendorDoc: Vendor | null = null;
    if (grn.vendorId) {
      try {
        const vSnap = await getDoc(doc(db, 'vendors', grn.vendorId));
        if (vSnap.exists()) vendorDoc = vSnap.data() as Vendor;
      } catch {}
    }

    // 6. ATOMIC WRITE (Part 10 - Transaction/Batch Strategy)
    // Either all writes succeed, or none are committed.
    const batch = writeBatch(db);
    const grnDocRef = doc(collection(db, 'grns'));
    const grnId = grnDocRef.id;

    const isDirectSiteDelivery = grn.projectId !== MAIN_WAREHOUSE_PROJECT_ID;
    const totalReceivedQty = grn.items.reduce((sum, i) => sum + (Number(i.receivedQuantity) || 0), 0);
    const primaryUom = grn.items[0]?.uom || 'Units';
    const deliveryDate = grn.deliveryDate || grn.createdAt || new Date().toISOString().split('T')[0];

    // Build Traceable Inventory Flow (Part 6)
    const inventoryFlow = {
      grnStage: {
        status: 'RECEIVED',
        quantity: totalReceivedQty,
        uom: primaryUom,
        date: deliveryDate,
        user: grn.receivedBy || 'System',
        referenceId: grnNumber
      },
      virtualReceiptStage: {
        status: 'RECEIVED',
        quantity: totalReceivedQty,
        uom: primaryUom,
        date: deliveryDate,
        user: grn.receivedBy || 'System',
        referenceId: `VR-${grnNumber}`
      },
      warehouseIssueStage: {
        status: grn.status === 'APPROVED' ? 'COMPLETED' : 'PENDING',
        quantity: totalReceivedQty,
        uom: primaryUom,
        date: deliveryDate,
        user: grn.receivedBy || 'Store Keeper',
        referenceId: `WH-ISS-${grnNumber}`
      },
      siteInventoryStage: {
        status: grn.status === 'APPROVED' ? 'IN_STOCK' : 'PENDING',
        quantity: totalReceivedQty,
        uom: primaryUom,
        date: deliveryDate,
        user: projectDoc?.name || grn.siteLocation || 'Site Team',
        referenceId: `SITE-${grnNumber}`
      }
    };

    // Sanitize items with zero undefined values
    const sanitizedItems: GRNLineItem[] = grn.items.map(i => ({
      productId: i.productId,
      productName: i.name || (i as any).productName || i.productId,
      name: i.name || (i as any).productName || i.productId,
      sku: i.sku || i.productId,
      orderedQuantity: Number(i.orderedQuantity) || 0,
      receivedQuantity: Number(i.receivedQuantity) || 0,
      rejectedQuantity: Number(i.rejectedQuantity) || 0,
      remainingQuantity: Number(i.remainingQuantity) || 0,
      previouslyReceivedQuantity: Number(i.previouslyReceivedQuantity) || 0,
      deliveredQuantity: Number(i.deliveredQuantity) || 0,
      uom: i.uom || 'Units',
      qcStatus: i.qcStatus || 'PASSED',
      unitCost: Number((i as any).unitCost) || 0,
      remarks: i.remarks || ''
    }));

    const newGrnData = cleanObject({
      ...grn,
      id: grnId,
      grnNumber,
      items: sanitizedItems,
      deliveryDate,
      inventoryFlow,
      virtualReceiptId: `VR-${grnNumber}`,
      createdAt: grn.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });

    batch.set(grnDocRef, newGrnData);

    // If Direct Site Delivery: SSOT Virtual Warehouse Workflow (Part 4, 5, 8, 9)
    if (isDirectSiteDelivery) {
      for (let idx = 0; idx < sanitizedItems.length; idx++) {
        const item = sanitizedItems[idx];
        const unitCost = Number(item.unitCost) || 0;
        const totalValue = item.receivedQuantity * unitCost;

        // A. Store Virtual Warehouse Receipt (Part 5)
        const vrDocRef = doc(collection(db, 'virtualWarehouseReceipts'));
        const vrData: VirtualWarehouseReceipt = {
          id: vrDocRef.id,
          receiptType: 'VIRTUAL',
          sourceType: 'GRN',
          sourceId: grnId,
          grnNumber,
          poId: grn.poId || 'MANUAL',
          poNumber: poDoc?.poNumber || grn.poId,
          projectId: grn.projectId,
          projectName: projectDoc?.name || grn.siteLocation || 'Site Project',
          siteId: grn.projectId,
          siteName: projectDoc?.name || grn.siteLocation || 'Site Project',
          productId: item.productId,
          productName: item.name || item.productName || item.productId,
          sku: item.sku || item.productId,
          quantity: item.receivedQuantity,
          uom: item.uom || 'Units',
          unitCost,
          totalValue,
          receivedBy: grn.receivedBy || 'System',
          receivedAt: deliveryDate,
          deliveryDate,
          vendorId: grn.vendorId || '',
          vendorName: vendorDoc?.name || 'Vendor',
          status: 'RECEIVED',
          issueReferenceId: `WH-ISS-${grnNumber}`,
          createdAt: new Date().toISOString()
        };
        batch.set(vrDocRef, cleanObject(vrData));

        // B. Traceable Movement Chain (Part 9)
        // MOV-1: Type: VIRTUAL_WAREHOUSE_RECEIPT (Main Warehouse ledger, +qty)
        const mov1Ref = doc(collection(db, 'stockMovements'));
        const mov1Id = `MOV-${grnNumber}-01-${idx + 1}`;
        batch.set(mov1Ref, cleanObject({
          id: mov1Ref.id,
          productId: item.productId,
          productName: item.name || item.productName || item.productId,
          sku: item.sku || item.productId,
          projectId: MAIN_WAREHOUSE_PROJECT_ID,
          projectName: 'Main Warehouse',
          type: MovementType.VIRTUAL_WAREHOUSE_RECEIPT,
          quantity: item.receivedQuantity,
          currentStock: item.receivedQuantity,
          uom: item.uom,
          unitCost,
          userName: grn.receivedBy || 'System',
          userId: grn.receivedBy || 'system',
          referenceId: grnId,
          referenceType: 'GRN',
          referenceNumber: grnNumber,
          sourceProjectId: grn.vendorId || 'VENDOR',
          sourceProjectName: vendorDoc?.name || 'Vendor',
          destinationProjectId: MAIN_WAREHOUSE_PROJECT_ID,
          destinationProjectName: 'Main Warehouse',
          location: 'Main Warehouse (Virtual SSOT)',
          remarks: `SSOT Rule Active: Virtual Main Warehouse Receipt against GRN ${grnNumber} (PO: ${poDoc?.poNumber || grn.poId}).`,
          createdAt: new Date().toISOString()
        }));

        // MOV-2: Type: WAREHOUSE_TO_SITE (Main Warehouse issue to site, -qty)
        // Note Part 8: Prevents double counting by netting warehouse available back to 0.
        const mov2Ref = doc(collection(db, 'stockMovements'));
        batch.set(mov2Ref, cleanObject({
          id: mov2Ref.id,
          productId: item.productId,
          productName: item.name || item.productName || item.productId,
          sku: item.sku || item.productId,
          projectId: MAIN_WAREHOUSE_PROJECT_ID,
          projectName: 'Main Warehouse',
          type: MovementType.WAREHOUSE_TO_SITE,
          quantity: -item.receivedQuantity,
          currentStock: 0,
          uom: item.uom,
          unitCost,
          userName: grn.receivedBy || 'System',
          userId: grn.receivedBy || 'system',
          referenceId: mov1Ref.id,
          referenceType: 'VIRTUAL_RECEIPT',
          referenceNumber: `WH-ISS-${grnNumber}`,
          sourceProjectId: MAIN_WAREHOUSE_PROJECT_ID,
          sourceProjectName: 'Main Warehouse',
          destinationProjectId: grn.projectId,
          destinationProjectName: projectDoc?.name || grn.siteLocation || 'Project Site',
          location: 'Main Warehouse (Issue to Site)',
          remarks: `SSOT Virtual Warehouse Issue to ${projectDoc?.name || 'Site'} against GRN ${grnNumber}. Previous Movement: ${mov1Id}.`,
          createdAt: new Date().toISOString()
        }));

        // MOV-3: Type: SITE_RECEIPT (Site inventory receipt, +qty)
        const mov3Ref = doc(collection(db, 'stockMovements'));
        batch.set(mov3Ref, cleanObject({
          id: mov3Ref.id,
          productId: item.productId,
          productName: item.name || item.productName || item.productId,
          sku: item.sku || item.productId,
          projectId: grn.projectId,
          projectName: projectDoc?.name || grn.siteLocation || 'Project Site',
          type: MovementType.SITE_RECEIPT,
          quantity: item.receivedQuantity,
          currentStock: item.receivedQuantity,
          uom: item.uom,
          unitCost,
          userName: grn.receivedBy || 'System',
          userId: grn.receivedBy || 'system',
          referenceId: mov2Ref.id,
          referenceType: 'WAREHOUSE_TO_SITE',
          referenceNumber: `SITE-${grnNumber}`,
          sourceProjectId: MAIN_WAREHOUSE_PROJECT_ID,
          sourceProjectName: 'Main Warehouse',
          destinationProjectId: grn.projectId,
          destinationProjectName: projectDoc?.name || grn.siteLocation || 'Project Site',
          location: grn.siteLocation || 'Project Site',
          remarks: `SSOT Site Receipt from Main Warehouse issue against GRN ${grnNumber}. Previous Movement: ${mov2Ref.id}.`,
          createdAt: new Date().toISOString()
        }));
      }
    }

    try {
      await batch.commit();
      return { grnId, grnNumber };
    } catch (commitErr: any) {
      console.error('Batch commit failed during GRN creation:', commitErr);
      handleFirestoreError(commitErr, OperationType.CREATE, 'grns');
      throw commitErr;
    }
  },
  updateStatus: async (id: string, status: 'APPROVED' | 'REJECTED' | 'PENDING_APPROVAL') => {
    try {
      await updateDoc(doc(db, 'grns', id), {
        status,
        updatedAt: new Date().toISOString()
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `grns/${id}`);
    }
  },
  createSiteGRN: async (siteGrnData: {
    grnNumber: string;
    dcId: string;
    dcNumber: string;
    projectId: string;
    poId?: string;
    vendorId?: string;
    siteLocation?: string;
    receivedBy: string;
    remarks?: string;
    items: Array<{
      productId: string;
      productName?: string;
      dispatchQuantity: number;
      receivedQuantity: number;
      rejectedQuantity: number;
      uom?: string;
      batch?: string;
      unitCost?: number;
      qcStatus: 'PASSED' | 'FAILED';
      remarks?: string;
    }>;
  }) => {
    try {
      // 1. Strict Duplicate GRN check (No duplicate GRN allowed)
      const grnsRef = collection(db, 'grns');
      const qDcId = query(grnsRef, where('dcId', '==', siteGrnData.dcId));
      const dcIdSnap = await getDocs(qDcId);
      if (!dcIdSnap.empty) {
        throw new Error(`A Goods Receipt Note has already been created for Delivery Challan #${siteGrnData.dcNumber}. Duplicate GRNs are not allowed.`);
      }

      const qChallanNum = query(grnsRef, where('challanNumber', '==', siteGrnData.dcNumber));
      const challanNumSnap = await getDocs(qChallanNum);
      if (!challanNumSnap.empty) {
        throw new Error(`A Goods Receipt Note has already been created for Delivery Challan #${siteGrnData.dcNumber}. Duplicate GRNs are not allowed.`);
      }

      // 2. Fetch linked Delivery Challan
      const dcRef = doc(db, 'deliveryChallans', siteGrnData.dcId);
      const dcSnap = await getDoc(dcRef);
      const dcData = dcSnap.exists() ? (dcSnap.data() as DeliveryChallan) : null;

      // Detect discrepancies
      const discrepanciesDetected: string[] = [];
      const processedItems: GRNLineItem[] = siteGrnData.items.map(item => {
        let varianceType: 'NONE' | 'SHORT_SUPPLY' | 'TRANSIT_DAMAGE' | 'EXCESS_QUANTITY' = 'NONE';
        
        if (item.receivedQuantity < item.dispatchQuantity) {
          varianceType = 'SHORT_SUPPLY';
          if (!discrepanciesDetected.includes('SHORT_SUPPLY')) discrepanciesDetected.push('SHORT_SUPPLY');
        } else if (item.receivedQuantity > item.dispatchQuantity) {
          varianceType = 'EXCESS_QUANTITY';
          if (!discrepanciesDetected.includes('EXCESS_QUANTITY')) discrepanciesDetected.push('EXCESS_QUANTITY');
        }

        if (item.rejectedQuantity > 0 || item.qcStatus === 'FAILED') {
          if (!discrepanciesDetected.includes('TRANSIT_DAMAGE')) discrepanciesDetected.push('TRANSIT_DAMAGE');
        }

        return {
          productId: item.productId,
          productName: item.productName || item.productId,
          orderedQuantity: item.dispatchQuantity,
          dispatchQuantity: item.dispatchQuantity,
          receivedQuantity: item.receivedQuantity,
          rejectedQuantity: item.rejectedQuantity,
          uom: item.uom || 'Units',
          batch: item.batch || siteGrnData.dcNumber,
          unitCost: item.unitCost || 0,
          qcStatus: item.qcStatus,
          varianceType,
          remarks: item.remarks
        };
      });

      // 3. Save Site GRN Document
      const newGrn: Omit<GRN, 'id'> = {
        grnNumber: siteGrnData.grnNumber,
        poId: siteGrnData.poId || dcData?.poId || 'MANUAL',
        dcId: siteGrnData.dcId,
        dcNumber: siteGrnData.dcNumber,
        projectId: siteGrnData.projectId,
        vendorId: siteGrnData.vendorId || dcData?.vendorId || '',
        challanNumber: siteGrnData.dcNumber,
        receiptType: 'DIRECT_SITE_DELIVERY' as any,
        items: processedItems,
        qcStatus: discrepanciesDetected.includes('TRANSIT_DAMAGE') ? 'PARTIAL' : 'PASSED',
        status: 'APPROVED',
        receivedBy: siteGrnData.receivedBy,
        siteLocation: siteGrnData.siteLocation || dcData?.destination || 'Project Site',
        createdAt: new Date().toISOString(),
        isSiteGRN: true,
        discrepanciesDetected,
        remarks: siteGrnData.remarks || `Site GRN against Delivery Challan #${siteGrnData.dcNumber}`
      };

      const docRef = await addDoc(collection(db, 'grns'), cleanObject(newGrn));
      const grnId = docRef.id;

      // 4. Update Warehouse In-Transit Quantity & Increase Site Inventory for each received item
      for (const item of processedItems) {
        // A. Reduce In-Transit Qty on Warehouse Stock
        const sourceProjId = dcData?.source || MAIN_WAREHOUSE_PROJECT_ID;
        const whStockId = `${sourceProjId}_${item.productId}`;
        const whStockRef = doc(db, 'stocks', whStockId);
        const whStockSnap = await getDoc(whStockRef);

        if (whStockSnap.exists()) {
          const whData = whStockSnap.data();
          const currInTransit = whData.inTransitQty || 0;
          const reduceQty = item.dispatchQuantity || item.receivedQuantity || 0;
          const newInTransit = Math.max(0, currInTransit - reduceQty);

          await setDoc(whStockRef, cleanObject({
            inTransitQty: newInTransit,
            lastUpdated: new Date().toISOString()
          }), { merge: true });
        }

        // B. Increase Site Stock & Update Material Valuation
        if (item.receivedQuantity > 0) {
          const siteStockId = `${siteGrnData.projectId}_${item.productId}`;
          const stockRef = doc(db, 'stocks', siteStockId);
          const stockSnap = await getDoc(stockRef);

          const currentQty = stockSnap.exists() ? (stockSnap.data().quantity || 0) : 0;
          const newQty = currentQty + item.receivedQuantity;
          const unitCost = item.unitCost || (stockSnap.exists() ? stockSnap.data().unitCost : 0) || (whStockSnap.exists() ? whStockSnap.data().unitCost : 0) || 0;
          const inventoryValue = newQty * unitCost;

          await setDoc(stockRef, cleanObject({
            id: siteStockId,
            productId: item.productId,
            projectId: siteGrnData.projectId,
            quantity: newQty,
            physicalStock: newQty,
            availableStock: newQty,
            unitCost,
            inventoryValue,
            uom: item.uom,
            lastUpdated: new Date().toISOString()
          }), { merge: true });

          // C. Update Inventory Ledger & Material History
          await addDoc(collection(db, 'stockMovements'), cleanObject({
            productId: item.productId,
            productName: item.productName,
            projectId: siteGrnData.projectId,
            type: MovementType.GRN_ENTRY,
            quantity: item.receivedQuantity,
            rejectedQuantity: item.rejectedQuantity,
            currentStock: newQty,
            unitCost,
            inventoryValue,
            batch: item.batch,
            userId: siteGrnData.receivedBy,
            userName: siteGrnData.receivedBy,
            referenceId: grnId,
            referenceType: 'GRN',
            referenceNumber: siteGrnData.grnNumber,
            challanNumber: siteGrnData.dcNumber,
            location: siteGrnData.siteLocation || 'Project Site',
            remarks: `Site GRN Receipt (DC #${siteGrnData.dcNumber}). In-Transit reduced by ${item.dispatchQuantity}. Received: ${item.receivedQuantity}, Rejected: ${item.rejectedQuantity}. Variance: ${item.varianceType}`,
            createdAt: new Date().toISOString()
          }));
        }
      }

      // 6. Update Delivery Challan Status
      if (dcSnap.exists()) {
        await updateDoc(dcRef, cleanObject({
          status: DCStatus.DELIVERED,
          grnId,
          grnNumber: siteGrnData.grnNumber,
          updatedAt: new Date().toISOString()
        }));
      }

      return grnId;
    } catch (err: any) {
      handleFirestoreError(err, OperationType.CREATE, 'grns');
      throw err;
    }
  }
};

export const MovementService = {
  subscribe: (callback: (movements: StockMovement[]) => void, options?: SubscriptionOptions) => {
    return subscribeCollectionWithShopFallback<StockMovement>(
      'stockMovements',
      (items) => items.filter((m: any) => !m.isDeleted),
      callback,
      options
    );
  }
};

export const VirtualWarehouseReceiptService = {
  subscribe: (callback: (receipts: VirtualWarehouseReceipt[]) => void) => {
    return onSnapshot(collection(db, 'virtualWarehouseReceipts'), (snapshot) => {
      const active = snapshot.docs
        .map(d => ({ id: d.id, ...d.data() } as VirtualWarehouseReceipt))
        .filter((r: any) => !(r as any).isDeleted);
      callback(active);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'virtualWarehouseReceipts'));
  },
  getByGRNId: async (grnId: string): Promise<VirtualWarehouseReceipt[]> => {
    try {
      const q = query(collection(db, 'virtualWarehouseReceipts'), where('sourceId', '==', grnId));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() } as VirtualWarehouseReceipt));
    } catch {
      return [];
    }
  },
  getByPOId: async (poId: string): Promise<VirtualWarehouseReceipt[]> => {
    try {
      const q = query(collection(db, 'virtualWarehouseReceipts'), where('poId', '==', poId));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() } as VirtualWarehouseReceipt));
    } catch {
      return [];
    }
  }
};

export const UserService = {
  subscribe: (
    callback: (users: UserProfile[]) => void,
    options?: { shopId?: string; isPlatformAdmin?: boolean }
  ) => {
    if (options?.isPlatformAdmin) {
      return onSnapshot(collection(db, 'users'), (snapshot) => {
        callback(snapshot.docs.map(d => ({ ...d.data() } as UserProfile)));
      }, (err) => handleFirestoreError(err, OperationType.LIST, 'users'));
    }

    const cleanShopId = String(options?.shopId || '').trim();
    if (!cleanShopId) {
      callback([]);
      return () => {};
    }

    const q = query(collection(db, 'users'), where('shopId', '==', cleanShopId));
    return onSnapshot(q, (snapshot) => {
      callback(snapshot.docs.map(d => ({ ...d.data() } as UserProfile)));
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'users'));
  },
  updateRole: async (uid: string, role: UserRole) => {
    try {
      await updateDoc(doc(db, 'users', uid), {
        role,
        updatedAt: new Date().toISOString()
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
      throw err;
    }
  },
  updateStatus: async (uid: string, status: 'ACTIVE' | 'INACTIVE') => {
    try {
      await updateDoc(doc(db, 'users', uid), {
        status,
        updatedAt: new Date().toISOString()
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
      throw err;
    }
  },
  updateAssignedProjects: async (uid: string, projectIds: string[]) => {
    try {
      await updateDoc(doc(db, 'users', uid), { assignedProjects: projectIds });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
    }
  },
  createProfile: async (profile: UserProfile) => {
    try {
      await setDoc(doc(db, 'users', profile.uid), cleanObject(profile));
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${profile.uid}`);
    }
  }
};

export const CatalogImportService = {
  subscribe: (callback: (imports: any[]) => void, options?: SubscriptionOptions) => {
    return subscribeCollectionWithShopFallback<any>(
      'catalogImports',
      (items) => items,
      callback,
      options
    );
  },
  add: async (importLog: any) => {
    try {
      const cleanShopId = String(importLog?.shopId || '').trim();
      const docRef = await addDoc(collection(db, 'catalogImports'), cleanObject({
        ...importLog,
        ...(cleanShopId ? { shopId: cleanShopId } : {}),
        createdAt: new Date().toISOString()
      }));
      return docRef.id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'catalogImports');
      throw err;
    }
  }
};

export const InventoryService = {

  calculateDynamicStock: async (productId: string, projectId: string): Promise<number> => {
    const q = query(collection(db, 'stockMovements'), 
      where('productId', '==', productId),
      where('projectId', '==', projectId)
    );
    const snap = await getDocs(q);
    let physicalStock = 0;
    const isWarehouse = projectId === MAIN_WAREHOUSE_PROJECT_ID;
    snap.forEach(d => {
       const m = d.data();
       const change = calculateMovementChange(m as any, isWarehouse);
       if (m.type !== 'DAMAGED_RETURN' || !isWarehouse) {
           physicalStock += change;
       }
    });
    return Math.max(0, physicalStock);
  },

  calculateReservedStock: async (productId: string, projectId: string): Promise<number> => {
    const q = query(collection(db, 'reservations'),
      where('projectId', '==', projectId)
    );
    const snap = await getDocs(q);
    let reserved = 0;
    snap.forEach(d => {
       const r = d.data();
       if (r.status === 'APPROVED' || r.status === 'Allocated') {
          if (r.items) {
             const item = r.items.find(i => i.productId === productId);
             if (item) reserved += (item.quantityRequested || item.quantity || 0);
          } else if (r.productId === productId) {
             reserved += (r.quantity || 0);
          }
       }
    });
    return reserved;
  },

  subscribe: (callback: (stocks: Stock[]) => void, options?: SubscriptionOptions) => {
    return subscribeCollectionWithShopFallback<Stock>(
      'stocks',
      (items) => items.filter((s: any) => !s.isDeleted),
      callback,
      options
    );
  },

  fetchFreshShopInventoryData: async (shopId: string) => {
    const [products, stocks, movements, pos, grns] = await Promise.all([
      fetchCollectionWithShopFallback<Product>('products', shopId),
      fetchCollectionWithShopFallback<Stock>('stocks', shopId),
      fetchCollectionWithShopFallback<StockMovement>('stockMovements', shopId),
      fetchCollectionWithShopFallback<PurchaseOrder>('purchaseOrders', shopId),
      fetchCollectionWithShopFallback<GRN>('grns', shopId)
    ]);
    return {
      products: filterTenantScoped(products as any[], shopId) as Product[],
      stocks: filterTenantScoped(stocks as any[], shopId) as Stock[],
      movements: filterTenantScoped(movements as any[], shopId) as StockMovement[],
      pos: filterTenantScoped(pos as any[], shopId) as PurchaseOrder[],
      grns: filterTenantScoped(grns as any[], shopId) as GRN[]
    };
  },

  // CORE: GRN Approval Transaction
  approveGRN: async (grnId: string, approvedBy: string) => {
    try {
      const result = await runTransaction(db, async (transaction) => {
        // --- READ PHASE ---
        const grnRef = doc(db, 'grns', grnId);
        const grnSnap = await transaction.get(grnRef);
        
        if (!grnSnap.exists()) throw new Error("GRN does not exist");
        const grn = grnSnap.data() as GRN;
        if (grn.status === 'APPROVED') return;

        let po: PurchaseOrder | null = null;
        let poRef = null;
        if (grn.poId && grn.poId !== 'MANUAL') {
          poRef = doc(db, 'purchaseOrders', grn.poId);
          const poSnap = await transaction.get(poRef);
          if (poSnap.exists()) {
            po = poSnap.data() as PurchaseOrder;
          }
        }

        let vendor = null;
        if (grn.vendorId) {
          const vendorSnap = await transaction.get(doc(db, 'vendors', grn.vendorId));
          vendor = vendorSnap.exists() ? vendorSnap.data() as Vendor : null;
        }

        // Collect all stock snapshots before any writes
        const stockData = [];
        for (const item of grn.items) {
          const whStockId = `${MAIN_WAREHOUSE_PROJECT_ID}_${item.productId}`;
          const whStockRef = doc(db, 'stocks', whStockId);
          const whStockSnap = await transaction.get(whStockRef);

          let siteStockRef = null;
          let siteStockSnap = null;
          let siteStockId = null;

          if (grn.projectId !== MAIN_WAREHOUSE_PROJECT_ID) {
            siteStockId = `${grn.projectId}_${item.productId}`;
            siteStockRef = doc(db, 'stocks', siteStockId);
            siteStockSnap = await transaction.get(siteStockRef);
          }

          const productSnap = await transaction.get(doc(db, 'products', item.productId));

          stockData.push({
            item,
            whStockRef,
            whStockSnap,
            whStockId,
            siteStockRef,
            siteStockSnap,
            siteStockId,
            productSnap
          });
        }

        const projectSnap = await transaction.get(doc(db, 'projects', grn.projectId));
        const whProjectSnap = await transaction.get(doc(db, 'projects', MAIN_WAREHOUSE_PROJECT_ID));
        const userProfileSnap = await transaction.get(doc(db, 'users', approvedBy));
        const userProfile = userProfileSnap.exists() ? userProfileSnap.data() as UserProfile : null;

        // --- WRITE PHASE ---
        transaction.update(grnRef, { 
          status: 'APPROVED', 
          approvedBy, 
          updatedAt: serverTimestamp() 
        });

        const updatedPoItems = po ? [...(po.items || [])] : [];

        for (const data of stockData) {
          const { item, whStockRef, whStockSnap, whStockId, siteStockRef, siteStockSnap, siteStockId, productSnap } = data;
          const receivedQty = Number(item.receivedQuantity) || 0;
          if (receivedQty <= 0) continue;

          const product = productSnap.exists() ? productSnap.data() as Product : undefined;
          const project = projectSnap.exists() ? projectSnap.data() as Project : undefined;
          const whProject = whProjectSnap.exists() ? whProjectSnap.data() as Project : undefined;

          // Update PO item received quantity
          if (po) {
            const poItemIdx = updatedPoItems.findIndex(i => i.productId === item.productId);
            if (poItemIdx > -1) {
              updatedPoItems[poItemIdx].quantityReceived = (updatedPoItems[poItemIdx].quantityReceived || 0) + receivedQty;
            }
          }

          // --- SYNCHRONIZATION FLOW DETERMINATION ---
          const isInternalTransfer = ['WAREHOUSE_TRANSFER', 'MAIN_WAREHOUSE_TO_SITE', 'SITE_TO_SITE_TRANSFER', 'SITE_RETURN_TO_WAREHOUSE'].includes(grn.receiptType);

          // Calculate current unit price
          let unitPrice = 0;
          let poItem = null;
          if (po && po.items) {
            poItem = po.items.find(pi => pi.productId === item.productId);
            if (poItem) {
              unitPrice = poItem.unitPrice || 0;
            }
          }
          if (!unitPrice && product) {
            unitPrice = product.unitPrice || 0;
          }

          if (!isInternalTransfer) {
            // ==========================================
            // CASE 1 & 2: EXTERNAL PROCUREMENT FROM VENDOR
            // ==========================================
            if (grn.projectId !== MAIN_WAREHOUSE_PROJECT_ID) {
              // ==========================================
              // CASE 1: Vendor delivery directly to a Site (e.g. DIRECT_SITE_DELIVERY, PURCHASE_ORDER, etc.)
              // ==========================================
              
              // 1. Calculate Warehouse Stock Before (Virtual Receipt)
              let whQtyBefore = whStockSnap.exists() ? (whStockSnap.data()?.quantity || 0) : 0;
              let whIncomingBefore = whStockSnap.exists() ? (whStockSnap.data()?.incomingQuantity || 0) : 0;
              const prevWhUnitCost = whStockSnap.exists() ? (whStockSnap.data()?.unitCost || product?.unitPrice || 0) : (product?.unitPrice || 0);

              const whQtyAfterReceipt = whQtyBefore + receivedQty;
              const whIncomingAfterReceipt = Math.max(0, whIncomingBefore - receivedQty);

              // Calculate Weighted Avg Cost at Main Warehouse
              let newWhUnitCost = prevWhUnitCost;
              if (whQtyAfterReceipt > 0) {
                newWhUnitCost = ((whQtyBefore * prevWhUnitCost) + (receivedQty * unitPrice)) / whQtyAfterReceipt;
              }

              // 2. Set Warehouse Stock (Virtual Receipt)
              transaction.set(whStockRef, {
                id: whStockId,
                productId: item.productId,
                projectId: MAIN_WAREHOUSE_PROJECT_ID,
                quantity: whQtyAfterReceipt,
                physicalStock: whQtyAfterReceipt,
                incomingQuantity: whIncomingAfterReceipt,
                unitCost: newWhUnitCost,
                inventoryValue: whQtyAfterReceipt * newWhUnitCost,
                uom: product?.uom || (product as any)?.unit || '',
                lastUpdated: new Date().toISOString()
              }, { merge: true });

              // Log PURCHASE_RECEIPT movement at Main Warehouse
              await logMovement(transaction, {
                productId: item.productId,
                projectId: MAIN_WAREHOUSE_PROJECT_ID,
                type: MovementType.PURCHASE_RECEIPT,
                quantity: receivedQty,
                currentStock: whQtyAfterReceipt,
                unitCost: unitPrice,
                userId: approvedBy,
                userName: userProfile?.name || 'System',
                referenceId: grnId,
                referenceType: 'GRN',
                referenceNumber: grn.grnNumber,
                sourceProjectName: vendor?.name || 'Vendor',
                destinationProjectId: MAIN_WAREHOUSE_PROJECT_ID,
                destinationProjectName: 'Main Warehouse',
                location: 'Main Warehouse (Virtual Receipt)',
                remarks: `Virtual warehouse receipt for direct site procurement.`
              }, product, whProject);

              // 3. Deduct from Warehouse Stock (Virtual Issue to Site)
              const whQtyAfterIssue = whQtyAfterReceipt - receivedQty;
              const whReserved = whStockSnap.exists() ? (whStockSnap.data()?.reservedStock || 0) : 0;
              
              transaction.set(whStockRef, {
                quantity: whQtyAfterIssue,
                physicalStock: whQtyAfterIssue,
                availableStock: Math.max(0, whQtyAfterIssue - whReserved),
                inventoryValue: whQtyAfterIssue * newWhUnitCost,
                lastUpdated: new Date().toISOString()
              }, { merge: true });

              // Log ISSUE_TO_SITE movement at Main Warehouse
              await logMovement(transaction, {
                productId: item.productId,
                projectId: MAIN_WAREHOUSE_PROJECT_ID,
                type: MovementType.ISSUE_TO_SITE,
                quantity: -receivedQty,
                currentStock: whQtyAfterIssue,
                unitCost: newWhUnitCost,
                userId: approvedBy,
                userName: userProfile?.name || 'System',
                referenceId: grnId,
                referenceType: 'GRN',
                referenceNumber: grn.grnNumber,
                sourceProjectId: MAIN_WAREHOUSE_PROJECT_ID,
                sourceProjectName: 'Main Warehouse',
                destinationProjectId: grn.projectId,
                destinationProjectName: project?.name,
                remarks: `Direct Site Issue (Virtual Transfer)`
              }, product, whProject);

              // 4. Add to Site Stock
              let siteQtyBefore = siteStockSnap?.exists() ? (siteStockSnap.data()?.quantity || 0) : 0;
              let siteUnitCostBefore = siteStockSnap?.exists() ? (siteStockSnap.data()?.unitCost || product?.unitPrice || 0) : (product?.unitPrice || 0);
              const siteQtyAfter = siteQtyBefore + receivedQty;
              
              let siteUnitCostAfter = siteUnitCostBefore;
              if (siteQtyAfter > 0) {
                siteUnitCostAfter = ((siteQtyBefore * siteUnitCostBefore) + (receivedQty * newWhUnitCost)) / siteQtyAfter;
              }

              const reservedStock = siteStockSnap?.exists() ? (siteStockSnap.data()?.reservedStock || siteStockSnap.data()?.reservedQuantity || 0) : 0;
              const availableStock = Math.max(0, siteQtyAfter - reservedStock);

              transaction.set(siteStockRef!, {
                id: siteStockId!,
                productId: item.productId,
                projectId: grn.projectId,
                quantity: siteQtyAfter,
                physicalStock: siteQtyAfter,
                availableStock: availableStock,
                reservedStock: reservedStock,
                reservedQuantity: reservedStock,
                unitCost: siteUnitCostAfter,
                inventoryValue: siteQtyAfter * siteUnitCostAfter,
                uom: product?.uom || (product as any)?.unit || '',
                lastUpdated: new Date().toISOString()
              }, { merge: true });

              // Log ISSUE_TO_SITE movement at Site (Receipt at Site)
              await logMovement(transaction, {
                productId: item.productId,
                projectId: grn.projectId,
                type: MovementType.ISSUE_TO_SITE,
                quantity: receivedQty,
                currentStock: siteQtyAfter,
                unitCost: newWhUnitCost,
                userId: approvedBy,
                userName: userProfile?.name || 'System',
                referenceId: grnId,
                referenceType: 'GRN',
                referenceNumber: grn.grnNumber,
                sourceProjectId: MAIN_WAREHOUSE_PROJECT_ID,
                sourceProjectName: 'Main Warehouse',
                remarks: 'Stock In via Warehouse Virtual Issue'
              }, product, project);

            } else {
              // ==========================================
              // CASE 2: Vendor delivery directly to Main Warehouse (e.g. VENDOR_TO_WAREHOUSE)
              // ==========================================
              let whQtyBefore = whStockSnap.exists() ? (whStockSnap.data()?.quantity || 0) : 0;
              let whIncomingBefore = whStockSnap.exists() ? (whStockSnap.data()?.incomingQuantity || 0) : 0;
              const prevWhUnitCost = whStockSnap.exists() ? (whStockSnap.data()?.unitCost || product?.unitPrice || 0) : (product?.unitPrice || 0);

              const whQtyAfterReceipt = whQtyBefore + receivedQty;
              const whIncomingAfterReceipt = Math.max(0, whIncomingBefore - receivedQty);

              let newWhUnitCost = prevWhUnitCost;
              if (whQtyAfterReceipt > 0) {
                newWhUnitCost = ((whQtyBefore * prevWhUnitCost) + (receivedQty * unitPrice)) / whQtyAfterReceipt;
              }

              transaction.set(whStockRef, {
                id: whStockId,
                productId: item.productId,
                projectId: MAIN_WAREHOUSE_PROJECT_ID,
                quantity: whQtyAfterReceipt,
                physicalStock: whQtyAfterReceipt,
                availableStock: Math.max(0, whQtyAfterReceipt - (whStockSnap.exists() ? (whStockSnap.data()?.reservedStock || 0) : 0)),
                incomingQuantity: whIncomingAfterReceipt,
                unitCost: newWhUnitCost,
                inventoryValue: whQtyAfterReceipt * newWhUnitCost,
                uom: product?.uom || (product as any)?.unit || '',
                lastUpdated: new Date().toISOString()
              }, { merge: true });

              // Log PURCHASE_RECEIPT movement at Main Warehouse
              await logMovement(transaction, {
                productId: item.productId,
                projectId: MAIN_WAREHOUSE_PROJECT_ID,
                type: MovementType.PURCHASE_RECEIPT,
                quantity: receivedQty,
                currentStock: whQtyAfterReceipt,
                unitCost: unitPrice,
                userId: approvedBy,
                userName: userProfile?.name || 'System',
                referenceId: grnId,
                referenceType: 'GRN',
                referenceNumber: grn.grnNumber,
                sourceProjectName: vendor?.name || 'Vendor',
                destinationProjectId: MAIN_WAREHOUSE_PROJECT_ID,
                destinationProjectName: 'Main Warehouse',
                remarks: `Warehouse receipt from vendor.`
              }, product, whProject);
            }
          } else {
            // ==========================================
            // INTERNAL TRANSFERS (WAREHOUSE_TRANSFER, MAIN_WAREHOUSE_TO_SITE, SITE_TO_SITE_TRANSFER, SITE_RETURN_TO_WAREHOUSE)
            // ==========================================
            if (grn.projectId !== MAIN_WAREHOUSE_PROJECT_ID) {
              // ==========================================
              // CASE 3: Transfer to a Project Site
              // ==========================================
              let whQtyBefore = whStockSnap.exists() ? (Number(whStockSnap.data()?.quantity) || 0) : 0;
              let whUnitCost = whStockSnap.exists() ? (Number(whStockSnap.data()?.unitCost) || product?.unitPrice || 0) : (product?.unitPrice || 0);

              // Safe subtraction of warehouse stock to avoid throwing errors during site receipt
              const whQtyAfter = Math.max(0, whQtyBefore - receivedQty);
              transaction.set(whStockRef, {
                id: whStockId,
                productId: item.productId,
                projectId: MAIN_WAREHOUSE_PROJECT_ID,
                quantity: whQtyAfter,
                physicalStock: whQtyAfter,
                availableStock: Math.max(0, whQtyAfter - (whStockSnap.exists() ? (Number(whStockSnap.data()?.reservedStock || whStockSnap.data()?.reservedQuantity) || 0) : 0)),
                unitCost: whUnitCost,
                inventoryValue: whQtyAfter * whUnitCost,
                uom: product?.uom || (product as any)?.unit || '',
                lastUpdated: new Date().toISOString()
              }, { merge: true });

              // Log ISSUE_TO_SITE from Warehouse
              await logMovement(transaction, {
                productId: item.productId,
                projectId: MAIN_WAREHOUSE_PROJECT_ID,
                type: MovementType.ISSUE_TO_SITE,
                quantity: -receivedQty,
                currentStock: whQtyAfter,
                unitCost: whUnitCost,
                userId: approvedBy,
                userName: userProfile?.name || 'System',
                referenceId: grnId,
                referenceType: 'GRN',
                referenceNumber: grn.grnNumber,
                remarks: `Stock Transfer to ${project?.name || 'Site'}`
              }, product, whProject);

              // Add to Site Stock
              let siteQtyBefore = siteStockSnap?.exists() ? (Number(siteStockSnap.data()?.quantity) || 0) : 0;
              let siteUnitCostBefore = siteStockSnap?.exists() ? (Number(siteStockSnap.data()?.unitCost) || product?.unitPrice || 0) : (product?.unitPrice || 0);
              const siteQtyAfter = siteQtyBefore + receivedQty;
              
              let siteUnitCostAfter = siteUnitCostBefore;
              if (siteQtyAfter > 0) {
                siteUnitCostAfter = ((siteQtyBefore * siteUnitCostBefore) + (receivedQty * whUnitCost)) / siteQtyAfter;
              }

              const reservedStock = siteStockSnap?.exists() ? (Number(siteStockSnap.data()?.reservedStock || siteStockSnap.data()?.reservedQuantity) || 0) : 0;
              const availableStock = Math.max(0, siteQtyAfter - reservedStock);

              transaction.set(siteStockRef!, {
                id: siteStockId!,
                productId: item.productId,
                projectId: grn.projectId,
                quantity: siteQtyAfter,
                physicalStock: siteQtyAfter,
                availableStock: availableStock,
                reservedStock: reservedStock,
                reservedQuantity: reservedStock,
                unitCost: siteUnitCostAfter,
                inventoryValue: siteQtyAfter * siteUnitCostAfter,
                uom: product?.uom || (product as any)?.unit || '',
                lastUpdated: new Date().toISOString()
              }, { merge: true });

              // Log ISSUE_TO_SITE to Site (Receipt at Site)
              await logMovement(transaction, {
                productId: item.productId,
                projectId: grn.projectId,
                type: MovementType.ISSUE_TO_SITE,
                quantity: receivedQty,
                currentStock: siteQtyAfter,
                unitCost: whUnitCost,
                userId: approvedBy,
                userName: userProfile?.name || 'System',
                referenceId: grnId,
                referenceType: 'GRN',
                referenceNumber: grn.grnNumber,
                sourceProjectId: MAIN_WAREHOUSE_PROJECT_ID,
                sourceProjectName: 'Main Warehouse',
                remarks: `Materials received from warehouse`
              }, product, project);

            } else {
              // ==========================================
              // CASE 4: Transfer to Warehouse (e.g. SITE_RETURN_TO_WAREHOUSE)
              // ==========================================
              let whQtyBefore = whStockSnap.exists() ? (whStockSnap.data()?.quantity || 0) : 0;
              const prevWhUnitCost = whStockSnap.exists() ? (whStockSnap.data()?.unitCost || product?.unitPrice || 0) : (product?.unitPrice || 0);

              const whQtyAfterReceipt = whQtyBefore + receivedQty;
              transaction.set(whStockRef, {
                id: whStockId,
                productId: item.productId,
                projectId: MAIN_WAREHOUSE_PROJECT_ID,
                quantity: whQtyAfterReceipt,
                physicalStock: whQtyAfterReceipt,
                availableStock: Math.max(0, whQtyAfterReceipt - (whStockSnap.exists() ? (whStockSnap.data()?.reservedStock || 0) : 0)),
                unitCost: prevWhUnitCost,
                inventoryValue: whQtyAfterReceipt * prevWhUnitCost,
                uom: product?.uom || (product as any)?.unit || '',
                lastUpdated: new Date().toISOString()
              }, { merge: true });

              // Log RETURN_TO_STORE movement at Main Warehouse
              await logMovement(transaction, {
                productId: item.productId,
                projectId: MAIN_WAREHOUSE_PROJECT_ID,
                type: MovementType.RETURN_TO_STORE,
                quantity: receivedQty,
                currentStock: whQtyAfterReceipt,
                unitCost: prevWhUnitCost,
                userId: approvedBy,
                userName: userProfile?.name || 'System',
                referenceId: grnId,
                referenceType: 'GRN',
                referenceNumber: grn.grnNumber,
                destinationProjectId: MAIN_WAREHOUSE_PROJECT_ID,
                destinationProjectName: 'Main Warehouse',
                remarks: `Materials returned to warehouse`
              }, product, whProject);
            }
          }
        }

        // Update the PO with new quantities and check if fully completed
        if (po && poRef) {
          const allItemsReceived = updatedPoItems.every(i => (i.quantityReceived || 0) >= i.quantityOrdered);
          transaction.update(poRef, {
            items: updatedPoItems,
            status: allItemsReceived ? 'RECEIVED' : 'PARTIAL_RECEIVED',
            updatedAt: serverTimestamp()
          });
        }

        const projectData = projectSnap.exists() ? projectSnap.data() as Project : null;

        // Calculate GRN total value, update project spent cache, and log Material Price History
        let grnValue = 0;
        const warningMessages: string[] = [];

        for (const data of stockData) {
          const { item, productSnap } = data;
          let unitPrice = 0;
          let poItem = null;

          if (po && po.items) {
            poItem = po.items.find(pi => pi.productId === item.productId);
            if (poItem) {
              unitPrice = poItem.unitPrice || 0;
            }
          }
          if (!unitPrice && productSnap.exists()) {
            const product = productSnap.data() as Product;
            unitPrice = product.unitPrice || 0;
          }

          const itemTotal = (item.receivedQuantity || 0) * unitPrice;
          grnValue += itemTotal;

          // Check for No Unit Price validation
          if (!unitPrice || unitPrice <= 0) {
            const productLabel = productSnap.exists() ? (productSnap.data() as Product).name : item.productId;
            warningMessages.push(`Skipping price history for "${productLabel}" - No unit price assigned in Purchase Order.`);
            continue;
          }

          // Record Material Price History if PO exists and is approved, and received quantity is positive
          if (po && po.status !== 'DRAFT' && po.status !== 'PENDING' && po.status !== 'CANCELLED' && item.receivedQuantity > 0) {
             const product = productSnap.exists() ? productSnap.data() as Product : undefined;
             
             // Calculate additional fields required: GST, Discount, Freight, Landed Cost, Final Unit Cost
             const qty = item.receivedQuantity || 0;
             const lineSubtotal = qty * unitPrice;
             
             const gstPercent = poItem?.gstPercent || po?.taxPercent || 18;
             const gst = lineSubtotal * (gstPercent / 100);
             
             const discountPercent = poItem?.discountPercent || 0;
             const discount = poItem?.discountAmount || (discountPercent ? lineSubtotal * (discountPercent / 100) : 0);
             
             const freight = poItem?.freightCharge || 0;
             const other = poItem?.otherCharges || 0;
             
             const landedCost = lineSubtotal + gst + freight + other - discount;
             const finalUnitCost = qty > 0 ? landedCost / qty : unitPrice;

             // Use deterministic ID of `${grnId}_${item.productId}` to prevent duplicates if processed multiple times
             const historyRef = doc(db, 'materialPriceHistory', `${grnId}_${item.productId}`);
             
             transaction.set(historyRef, cleanObject({
               id: historyRef.id,
               materialId: item.productId,
               materialName: product ? product.name : 'Unknown Material',
               sku: product ? (product.sku || '') : '',
               category: product ? (product.category || 'General') : 'General',
               vendorId: grn.vendorId || '',
               vendorName: vendor ? vendor.name : (['WAREHOUSE_TRANSFER', 'MAIN_WAREHOUSE_TO_SITE', 'SITE_TO_SITE_TRANSFER', 'SITE_RETURN_TO_WAREHOUSE'].includes(grn.receiptType) ? 'Internal Transfer' : 'Unknown Vendor'),
               projectId: grn.projectId,
               projectName: projectData ? projectData.name : 'Unknown Project',
               project: projectData ? projectData.name : 'Unknown Project',
               poNumber: po.poNumber || '',
               poId: po.id,
               grnNumber: grn.grnNumber || '',
               grnId: grn.id,
               quantityPurchased: qty,
               quantity: qty,
               unitPrice: unitPrice,
               gst: gst,
               discount: discount,
               freight: freight,
               landedCost: landedCost,
               finalUnitCost: finalUnitCost,
               purchaseDate: new Date().toISOString(),
               purchaseTimestamp: Date.now(),
               currency: poItem?.currency || po?.items?.[0]?.currency || 'INR',
               buyer: 'System',
               createdBy: approvedBy,
               status: 'APPROVED',
               createdAt: new Date().toISOString()
             }));
          }
        }

        const prevSpent = (projectData as any)?.spent || 0;
        const newSpent = prevSpent + grnValue;

        if (projectSnap.exists() && grnValue > 0) {
          transaction.update(doc(db, 'projects', grn.projectId), {
            spent: newSpent,
            updatedAt: serverTimestamp()
          });

          // Write Financial Audit Trail
          const auditRef = doc(collection(db, 'auditLogs'));
          transaction.set(auditRef, {
            id: auditRef.id,
            type: 'FINANCIAL_AUDIT',
            projectId: grn.projectId,
            projectName: projectData?.name || 'Unknown',
            transactionType: 'GRN_APPROVED',
            grnNumber: grn.grnNumber || grnId,
            returnNumber: null,
            prevSpentAmount: prevSpent,
            newSpentAmount: newSpent,
            diffAmount: grnValue,
            userId: approvedBy,
            userName: userProfile?.name || 'System',
            notes: `Approved GRN ${grn.grnNumber || grnId} of total value ₹${grnValue.toLocaleString()}`,
            timestamp: new Date().toISOString()
          });
        }

        // Update GRN totalAmount in database for SSOT consistency
        transaction.update(grnRef, {
          totalAmount: grnValue,
          updatedAt: serverTimestamp()
        });

        return { warnings: warningMessages };
      });
      return result;
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `grns/${grnId}/approve`);
    }
  },
  
  directStockAdjustment: async (params: {
    shopId?: string,
    productId: string,
    productName?: string,
    sku?: string,
    uom?: string,
    projectId: string,
    projectName?: string,
    quantity: number, // Delta or New depending on mode
    mode: 'INCREMENT' | 'DECREMENT' | 'SET',
    type: MovementType,
    userId: string,
    userName: string,
    userRole?: string,
    reason?: string,
    remarks: string,
    referenceNumber?: string,
    unitCost?: number,
    vendor?: string,
    invoiceNumber?: string,
    invoiceDate?: string,
    previousQuantity?: number,
    newQuantity?: number,
    currentStock?: number
  }) => {
    try {
      await runTransaction(db, async (transaction) => {
        const candidateIds = getCandidateStockDocIds(params.shopId, params.productId, params.projectId);
        const candidateRefs = candidateIds.map(id => doc(db, 'stocks', id));
        const candidateSnaps = await Promise.all(candidateRefs.map(r => transaction.get(r)));

        const productSnap = await transaction.get(doc(db, 'products', params.productId));
        const projectSnap = await transaction.get(doc(db, 'projects', params.projectId));

        if (!productSnap.exists()) throw new Error('Product not found');
        const product = { id: productSnap.id, ...productSnap.data() } as Product;
        const identity = resolveProductIdentity(params.productId, [product], {
          productName: params.productName,
          sku: params.sku,
          uom: params.uom
        });

        const existingStocks: Stock[] = [];
        const existingRefsToSync: Array<{ id: string; ref: any }> = [];
        candidateSnaps.forEach((snap, idx) => {
          if (snap.exists()) {
            const data = snap.data() as any;
            if (matchesShopScope(data.shopId, params.shopId)) {
              existingStocks.push({ id: snap.id, ...data } as Stock);
              existingRefsToSync.push({ id: snap.id, ref: candidateRefs[idx] });
            }
          }
        });

        const currentStockData = resolveAuthoritativeStockRecord(
          params.productId,
          params.projectId,
          existingStocks,
          params.shopId
        );

        const canonicalStockId = getCanonicalStockDocId(params.shopId, params.productId, params.projectId);
        const canonicalStockRef = doc(db, 'stocks', canonicalStockId);

        const currentQty = currentStockData
          ? safeNum(currentStockData.physicalStock ?? (currentStockData as any).quantity ?? 0)
          : 0;
        const currentReserved = currentStockData ? safeNum(currentStockData.reservedStock ?? 0) : 0;
        let newQty = 0;
        let adjustmentAmount = 0;

        if (params.mode === 'SET') {
          newQty = params.quantity;
          adjustmentAmount = newQty - currentQty;
        } else if (params.mode === 'INCREMENT') {
          newQty = currentQty + params.quantity;
          adjustmentAmount = params.quantity;
        } else if (params.mode === 'DECREMENT') {
          newQty = currentQty - params.quantity;
          adjustmentAmount = -params.quantity;
        }

        if (newQty < 0) {
          throw new Error(`Insufficient stock. Current: ${currentQty}, Adjustment: ${adjustmentAmount}`);
        }

        const currentUnitCost = currentStockData?.unitCost || product.purchasePrice || product.unitPrice || 0;
        let newUnitCost = currentUnitCost;

        if (params.mode === 'INCREMENT' && adjustmentAmount > 0) {
          const addedCost = params.unitCost || product.purchasePrice || product.unitPrice || 0;
          if (currentQty + adjustmentAmount > 0) {
            newUnitCost = ((currentQty * currentUnitCost) + (adjustmentAmount * addedCost)) / (currentQty + adjustmentAmount);
          } else {
            newUnitCost = addedCost;
          }
        }

        const nowIso = new Date().toISOString();
        const availableStock = Math.max(0, newQty - currentReserved);
        const baseStockPayload = {
          shopId: params.shopId || (currentStockData as any)?.shopId || '',
          productId: params.productId,
          productName: identity.productName,
          sku: identity.sku,
          projectId: params.projectId,
          warehouseId: params.projectId,
          physicalStock: newQty,
          quantity: newQty,
          reservedStock: currentReserved,
          availableStock,
          unitCost: newUnitCost,
          inventoryValue: newQty * newUnitCost,
          uom: identity.uom,
          ledgerSynced: true,
          lastUpdated: nowIso,
          updatedAt: nowIso
        };

        // 1. Write canonical stock doc and synchronize any existing legacy stock docs
        transaction.set(canonicalStockRef, cleanObject({ id: canonicalStockId, ...baseStockPayload }), { merge: true });
        for (const legacy of existingRefsToSync) {
          if (legacy.id !== canonicalStockId) {
            transaction.set(legacy.ref, cleanObject({ id: legacy.id, ...baseStockPayload }), { merge: true });
          }
        }

        // 2. Log Movement
        await logMovement(transaction, {
          shopId: params.shopId || '',
          productId: params.productId,
          productName: identity.productName,
          materialId: params.productId,
          materialName: identity.productName,
          sku: identity.sku,
          uom: identity.uom,
          projectId: params.projectId,
          projectName: params.projectName || (params.projectId === MAIN_WAREHOUSE_PROJECT_ID ? 'Main Store' : undefined),
          warehouseId: params.projectId,
          type: params.type,
          quantity: adjustmentAmount,
          currentStock: newQty,
          previousQuantity: currentQty,
          adjustmentQuantity: adjustmentAmount,
          newQuantity: newQty,
          adjustmentType: params.type,
          reason: params.reason || params.remarks,
          totalValueImpact: Math.abs(adjustmentAmount) * newUnitCost,
          performedBy: params.userName,
          userId: params.userId,
          userName: params.userName,
          remarks: params.remarks,
          referenceNumber: params.referenceNumber,
          unitCost: newUnitCost,
          vendor: params.vendor,
          invoiceNumber: params.invoiceNumber,
          invoiceDate: params.invoiceDate
        }, product, projectSnap.exists() ? projectSnap.data() as Project : undefined);

        // 3. Audit Log
        const auditRef = doc(collection(db, 'auditLogs'));
        transaction.set(auditRef, cleanObject({
          id: auditRef.id,
          shopId: params.shopId || '',
          type: 'STOCK_ADJUSTMENT',
          action: params.type,
          productId: params.productId,
          productName: identity.productName,
          size: product.size || '',
          sku: identity.sku,
          projectId: params.projectId,
          oldQuantity: currentQty,
          newQuantity: newQty,
          adjustment: adjustmentAmount,
          userId: params.userId,
          userName: params.userName,
          userRole: params.userRole,
          remarks: params.remarks,
          timestamp: nowIso
        }));
      });
      notifyInventoryUpdated(params.shopId);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `inventory/adjust/${params.productId}`);
      throw err;
    }
  },

  adjustStock: async (params: {
    shopId?: string,
    productId: string,
    productName?: string,
    sku?: string,
    uom?: string,
    projectId: string,
    projectName?: string,
    newQuantity: number,
    userId: string,
    userName: string,
    remarks: string,
    [key: string]: any
  }) => {
    const qtyDeltaOrNew = params.quantity !== undefined && params.type !== undefined
      ? Number(params.quantity)
      : params.newQuantity;
    const isDeltaAdjustment = params.quantity !== undefined && params.newQuantity !== undefined && params.quantity !== params.newQuantity;
    return InventoryService.directStockAdjustment({
      ...params,
      quantity: isDeltaAdjustment ? Math.abs(Number(params.quantity)) : params.newQuantity,
      mode: isDeltaAdjustment
        ? (Number(params.quantity) >= 0 ? 'INCREMENT' : 'DECREMENT')
        : 'SET',
      type: params.type || MovementType.STOCK_ADJUSTMENT
    });
  },

  addExistingStock: async (params: {
    productId: string,
    projectId: string,
    quantity: number,
    userId: string,
    userName: string,
    userRole: string,
    remarks: string,
    unitCost?: number,
    sourceReason: string
  }) => {
    if (params.userRole !== 'ADMIN' && params.userRole !== 'MANAGER') {
      throw new Error("Access Denied: Only ADMIN or MANAGER roles are authorized to perform this operation.");
    }
    const formattedRemarks = `Source: ${params.sourceReason}. Remarks: ${params.remarks || 'No remarks provided.'}`;
    return InventoryService.directStockAdjustment({
      productId: params.productId,
      projectId: params.projectId,
      quantity: params.quantity,
      mode: 'INCREMENT',
      type: MovementType.OPENING_STOCK,
      userId: params.userId,
      userName: params.userName,
      userRole: params.userRole,
      remarks: formattedRemarks,
      unitCost: params.unitCost || 0,
      vendor: 'Opening Stock Entry'
    });
  },

  repairNegativeStocks: async () => {
    console.log("STARTING FULL INVENTORY RECONCILIATION...");
    const movementsSnap = await getDocs(collection(db, 'stockMovements'));
    const stocksSnap = await getDocs(collection(db, 'stocks'));
    const reservationsSnap = await getDocs(collection(db, 'reservations'));
    
    const movements = movementsSnap.docs.map(d => d.data());
    const reservations = reservationsSnap.docs.map(d => d.data());
    const currentStocks = stocksSnap.docs.map(d => ({ id: d.id, ...d.data() } as any));

    const computedStocks: Record<string, { productId: string, projectId: string, physicalStock: number, damaged: number }> = {};

    // 1. Calculate from movements
    movements.forEach(m => {
      const stockId = `${m.projectId}_${m.productId}`;
      if (!computedStocks[stockId]) {
        computedStocks[stockId] = {
           productId: m.productId,
           projectId: m.projectId,
           physicalStock: 0,
           damaged: 0
        };
      }
      
      const isWarehouse = m.projectId === MAIN_WAREHOUSE_PROJECT_ID || m.department === 'WAREHOUSE';
      const change = calculateMovementChange(m as any, isWarehouse);
      
      if (m.type === 'DAMAGE_ENTRY' || m.type === 'DAMAGED_RETURN' || m.type === 'SCRAP_ENTRY') {
         computedStocks[stockId].damaged += Math.abs(m.quantity || 0);
      }
      
      if (m.type === 'DAMAGED_RETURN' && isWarehouse) {
         // DAMAGED_RETURN does not affect warehouse physical usable stock
      } else {
         computedStocks[stockId].physicalStock += change;
      }
    });

    // 2. Calculate reservations
    const reservedMap = {};
    reservations.forEach(r => {
      if (r.status === 'APPROVED' || r.status === 'Allocated') { // Depending on the statuses used
         const stockId = `${r.projectId}_${r.productId || r.items?.[0]?.productId}`; // Handle schema
         
         if (r.items) {
           r.items.forEach(item => {
             const sId = `${r.projectId}_${item.productId}`;
             reservedMap[sId] = (reservedMap[sId] || 0) + (item.quantityRequested || item.quantity || 0);
           });
         } else if (r.quantity) {
           reservedMap[stockId] = (reservedMap[stockId] || 0) + r.quantity;
         }
      }
    });

    let report = "INVENTORY AUDIT REPORT\n=====================\n";
    let hasMismatch = false;

    const batch = writeBatch(db);
    let count = 0;

    for (const [stockId, calc] of Object.entries(computedStocks)) {
       const existing = currentStocks.find(s => s.id === stockId);
       const storedPhysical = existing ? (existing.physicalStock ?? existing.quantity ?? 0) : 0;
       
       const physicalStockClamped = Math.max(0, calc.physicalStock);
       const reserved = reservedMap[stockId] || 0;
       const available = Math.max(0, physicalStockClamped - reserved);

       if (physicalStockClamped !== storedPhysical) {
          hasMismatch = true;
          report += `Mismatch for ${stockId}: Expected ${physicalStockClamped}, Stored ${storedPhysical}. Diff: ${physicalStockClamped - storedPhysical}\n`;
       }

       const stockRef = doc(db, 'stocks', stockId);
       batch.set(stockRef, {
         id: stockId,
         productId: calc.productId,
         projectId: calc.projectId,
         physicalStock: physicalStockClamped,
         quantity: physicalStockClamped,
         reservedStock: reserved,
         reservedQuantity: reserved,
         availableStock: available,
         lastUpdated: new Date().toISOString()
       }, { merge: true });
       count++;
    }

    if (count > 0) {
      await batch.commit();
    }

    report += `\nReconciliation complete. Updated ${count} stock records.\n`;
    console.log(report);
    alert("Reconciliation Complete. Check console for report.");
  },

  issueStock: async (params: { 
    productId: string, 
    fromProjectId: string,
    toProjectId: string,
    issueQuantity: number, 
    userId: string, 
    userName: string,
    remarks: string,
    department?: string
  }) => {
    try {
      await runTransaction(db, async (transaction) => {
        // --- READ PHASE ---
        // From Stock (Warehouse)
        const fromStockId = `${params.fromProjectId}_${params.productId}`;
        const fromStockRef = doc(db, 'stocks', fromStockId);
        const fromStockSnap = await transaction.get(fromStockRef);
        
        // To Stock (Project)
        const toStockId = `${params.toProjectId}_${params.productId}`;
        const toStockRef = doc(db, 'stocks', toStockId);
        const toStockSnap = await transaction.get(toStockRef);

        const productSnap = await transaction.get(doc(db, 'products', params.productId));
        const fromProjectSnap = await transaction.get(doc(db, 'projects', params.fromProjectId));
        const toProjectSnap = await transaction.get(doc(db, 'projects', params.toProjectId));

        // --- WRITE PHASE ---
        if (!fromStockSnap.exists()) throw new Error("Warehouse Stock not found");
        const fromStockData = fromStockSnap.data();
        const fromQty = fromStockData.quantity || 0;
        const currentUnitCost = fromStockData.unitCost || productSnap.data()?.unitPrice || 0;
        
        if (fromQty < params.issueQuantity) throw new Error("Insufficient warehouse stock");

        const toQty = toStockSnap.exists() ? (toStockSnap.data().quantity || 0) : 0;
        const toUnitCostBefore = toStockSnap.exists() ? (toStockSnap.data().unitCost || productSnap.data()?.unitPrice || 0) : (productSnap.data()?.unitPrice || 0);

        const product = productSnap.data() as Product;
        const uom = product?.uom || (product as any)?.unit || '';

        // 1. Update from record
        const currentReserved = fromStockData.reservedQuantity || 0;
        const newFromQty = fromQty - params.issueQuantity;
        transaction.update(fromStockRef, {
          quantity: newFromQty,
          physicalStock: newFromQty,
          reservedQuantity: Math.max(0, currentReserved - params.issueQuantity),
          availableStock: Math.max(0, newFromQty - Math.max(0, currentReserved - params.issueQuantity)),
          inventoryValue: newFromQty * currentUnitCost,
          uom,
          lastUpdated: new Date().toISOString()
        });

        // 2. Update to record
        const newToQty = toQty + params.issueQuantity;
        let newToUnitCost = toUnitCostBefore;
        if (newToQty > 0) {
           newToUnitCost = ((toQty * toUnitCostBefore) + (params.issueQuantity * currentUnitCost)) / newToQty;
        }

        if (toStockSnap.exists()) {
          transaction.update(toStockRef, {
            quantity: newToQty,
            physicalStock: newToQty,
            unitCost: newToUnitCost,
            inventoryValue: newToQty * newToUnitCost,
            uom,
            lastUpdated: new Date().toISOString()
          });
        } else {
          transaction.set(toStockRef, {
            id: toStockId,
            productId: params.productId,
            projectId: params.toProjectId,
            quantity: newToQty,
            physicalStock: newToQty,
            reservedStock: 0,
            availableStock: newToQty,
            unitCost: newToUnitCost,
            inventoryValue: newToQty * newToUnitCost,
            uom,
            lastUpdated: new Date().toISOString()
          });
        }

        // 3. Log movements
        const fromProject = fromProjectSnap.exists() ? fromProjectSnap.data() as Project : undefined;
        const toProject = toProjectSnap.exists() ? toProjectSnap.data() as Project : undefined;

        await logMovement(transaction, {
          productId: params.productId,
          projectId: params.fromProjectId,
          type: MovementType.MATERIAL_ISSUE,
          quantity: -params.issueQuantity,
          currentStock: newFromQty,
          unitCost: currentUnitCost,
          userId: params.userId,
          userName: params.userName,
          remarks: params.remarks,
          department: params.department
        }, product, fromProject);
        
        await logMovement(transaction, {
          productId: params.productId,
          projectId: params.toProjectId,
          type: MovementType.STOCK_IN,
          quantity: params.issueQuantity,
          currentStock: newToQty,
          unitCost: currentUnitCost,
          userId: params.userId,
          userName: params.userName,
          remarks: 'Received from Warehouse',
          department: params.department
        }, product, toProject);
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stocks/${params.fromProjectId}_${params.productId}/transfer`);
      throw err;
    }
  }
};

export const ProjectReturnService = {
  subscribe: (callback: (returns: ProjectReturn[]) => void) => {
    return onSnapshot(collection(db, 'projectReturns'), (snapshot) => {
      callback(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as ProjectReturn)));
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'projectReturns'));
  },
  create: async (ret: Omit<ProjectReturn, 'id' | 'createdAt' | 'updatedAt'>) => {
    try {
      await addDoc(collection(db, 'projectReturns'), cleanObject({
        ...ret,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }));
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'projectReturns');
    }
  },
  updateStatus: async (id: string, status: ProjectReturn['status'], userId: string, userName: string, notes?: string, approvedQuantity?: number) => {
    try {
      const returnRef = doc(db, 'projectReturns', id);
      const updates: any = { 
        status, 
        updatedAt: new Date().toISOString() 
      };
      
      if (status === 'WAREHOUSE_REVIEW') {
        updates.reviewerId = userId;
        updates.reviewerName = userName;
      }

      if (approvedQuantity !== undefined) {
        updates.approvedQuantity = approvedQuantity;
      }

      if (notes) {
        updates.reviewRemarks = notes;
      }

      updates.history = arrayUnion(cleanObject({
        status,
        userId,
        userName,
        timestamp: new Date().toISOString(),
        notes
      }));

      await updateDoc(returnRef, updates);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `projectReturns/${id}`);
    }
  },
  processReturnToWarehouse: async (returnId: string, warehouseUserId: string, warehouseUserName: string) => {
    try {
      await runTransaction(db, async (transaction) => {
        const returnRef = doc(db, 'projectReturns', returnId);
        const returnSnap = await transaction.get(returnRef);
        if (!returnSnap.exists()) throw new Error("Return document not found");
        const ret = returnSnap.data() as ProjectReturn;
        
        if (ret.status !== 'APPROVED') throw new Error("Return must be approved before processing");

        const qtyToReturn = ret.approvedQuantity || ret.returnQuantity;

        // 1. Project Stock (Source) - READ
        const projectStockId = `${ret.projectId}_${ret.productId}`;
        const projectStockRef = doc(db, 'stocks', projectStockId);
        const projectStockSnap = await transaction.get(projectStockRef);
        
        if (!projectStockSnap.exists()) throw new Error("Project Stock not found");
        const projectQty = projectStockSnap.data()?.quantity || 0;
        if (projectQty < qtyToReturn) throw new Error("Insufficient project stock for return");

        // 2. Warehouse Stock (Destination) - READ
        const warehouseStockId = `${MAIN_WAREHOUSE_PROJECT_ID}_${ret.productId}`;
        const warehouseStockRef = doc(db, 'stocks', warehouseStockId);
        const warehouseStockSnap = await transaction.get(warehouseStockRef);
        const warehouseQty = warehouseStockSnap.exists() ? (warehouseStockSnap.data()?.quantity || 0) : 0;
        
        // 3. Get Metadata for Logging - READ
        const productSnap = await transaction.get(doc(db, 'products', ret.productId));
        const projectSnap = await transaction.get(doc(db, 'projects', ret.projectId));
        const warehouseSnap = await transaction.get(doc(db, 'projects', MAIN_WAREHOUSE_PROJECT_ID));
        
        const product = productSnap.exists() ? productSnap.data() as Product : undefined;
        const project = projectSnap.exists() ? projectSnap.data() as Project : undefined;
        const warehouse = warehouseSnap.exists() ? warehouseSnap.data() as Project : undefined;

        // Update Project Return Status
        transaction.update(returnRef, {
          status: 'RETURNED',
          updatedAt: new Date().toISOString(),
          history: arrayUnion(cleanObject({
            status: 'RETURNED',
            userId: warehouseUserId,
            userName: warehouseUserName,
            timestamp: new Date().toISOString(),
            notes: 'Physical return processed to Warehouse'
          }))
        });

        // Update Project Stock (Quantity, PhysicalStock, AvailableStock)
        const newProjectQty = Math.max(0, projectQty - qtyToReturn);
        const currentReserved = Number(projectStockSnap.data()?.reservedStock || projectStockSnap.data()?.reservedQuantity || 0);
        const newAvailable = Math.max(0, newProjectQty - currentReserved);
        
        transaction.update(projectStockRef, { 
          quantity: newProjectQty,
          physicalStock: newProjectQty,
          availableStock: newAvailable,
          lastUpdated: new Date().toISOString()
        });

        const isDamaged = ret.returnType === 'DAMAGED_MATERIAL';
        let newWarehouseQty = warehouseQty;

        if (isDamaged) {
          // Add to damaged_inventory collection instead of warehouse stock
          const damagedRef = doc(collection(db, 'damaged_inventory'));
          transaction.set(damagedRef, {
            id: damagedRef.id,
            materialId: ret.productId,
            materialName: product?.name || ret.productId,
            warehouseId: MAIN_WAREHOUSE_PROJECT_ID,
            projectId: ret.projectId,
            damagedQuantity: qtyToReturn,
            estimatedValue: qtyToReturn * (product?.unitPrice || 0),
            reason: ret.remarks || 'Returned as damaged',
            returnReference: ret.returnNumber,
            date: new Date().toISOString(),
            approvedBy: warehouseUserName
          });
        } else {
          // Update Warehouse Stock for non-damaged items
          newWarehouseQty = warehouseQty + qtyToReturn;
          transaction.set(warehouseStockRef, {
            id: warehouseStockId,
            productId: ret.productId,
            projectId: MAIN_WAREHOUSE_PROJECT_ID,
            quantity: newWarehouseQty,
            lastUpdated: new Date().toISOString()
          }, { merge: true });
        }

        // Log Movements
        let returnMovementType = MovementType.RETURN_TO_WAREHOUSE;
        if (isDamaged) returnMovementType = MovementType.DAMAGED_RETURN;
        if (ret.returnType === 'EXCESS_MATERIAL') returnMovementType = MovementType.EXCESS_RETURN;

        // Deduct from Site
        await logMovement(transaction, {
          productId: ret.productId,
          projectId: ret.projectId,
          type: returnMovementType,
          quantity: -qtyToReturn,
          currentStock: newProjectQty,
          userId: warehouseUserId,
          userName: warehouseUserName,
          referenceId: returnId,
          referenceType: 'RETURN',
          referenceNumber: ret.returnNumber,
          sourceProjectId: ret.projectId,
          sourceProjectName: project?.name,
          destinationProjectId: MAIN_WAREHOUSE_PROJECT_ID,
          destinationProjectName: 'Main Warehouse',
          remarks: `Return to Warehouse: ${ret.returnType}`
        }, product, project);

        if (!isDamaged) {
          // Add to Warehouse
          await logMovement(transaction, {
            productId: ret.productId,
            projectId: MAIN_WAREHOUSE_PROJECT_ID,
            type: returnMovementType,
            quantity: qtyToReturn,
            currentStock: newWarehouseQty,
            userId: warehouseUserId,
            userName: warehouseUserName,
            referenceId: returnId,
            referenceType: 'RETURN',
            referenceNumber: ret.returnNumber,
            sourceProjectId: ret.projectId,
            sourceProjectName: project?.name,
            destinationProjectId: MAIN_WAREHOUSE_PROJECT_ID,
            destinationProjectName: 'Main Warehouse',
            remarks: `Returned from Site: ${project?.name || ret.projectId}`
          }, product, warehouse);
        } else {
          // Log damaged receipt into warehouse context without changing currentStock
          await logMovement(transaction, {
            productId: ret.productId,
            projectId: MAIN_WAREHOUSE_PROJECT_ID,
            type: MovementType.DAMAGED_RETURN,
            quantity: 0,
            currentStock: newWarehouseQty,
            userId: warehouseUserId,
            userName: warehouseUserName,
            referenceId: returnId,
            referenceType: 'RETURN',
            referenceNumber: ret.returnNumber,
            sourceProjectId: ret.projectId,
            sourceProjectName: project?.name,
            destinationProjectId: MAIN_WAREHOUSE_PROJECT_ID,
            destinationProjectName: 'Main Warehouse',
            remarks: `Received as Damaged Inventory from Site: ${project?.name || ret.projectId}`
          }, product, warehouse);
        }

        // Deduct returned material credit and write financial audit log
        const itemValue = qtyToReturn * (product?.unitPrice || 0);
        const prevSpent = (project as any)?.spent || 0;
        const newSpent = Math.max(0, prevSpent - itemValue);

        if (projectSnap.exists() && itemValue > 0) {
          transaction.update(projectSnap.ref, {
            spent: newSpent,
            updatedAt: new Date().toISOString()
          });

          // Write Financial Audit Trail
          const auditRef = doc(collection(db, 'auditLogs'));
          transaction.set(auditRef, {
            id: auditRef.id,
            type: 'FINANCIAL_AUDIT',
            projectId: ret.projectId,
            projectName: project?.name || 'Unknown',
            transactionType: 'RETURN_PROCESSED',
            grnNumber: null,
            returnNumber: ret.returnNumber || returnId,
            prevSpentAmount: prevSpent,
            newSpentAmount: newSpent,
            diffAmount: itemValue,
            userId: warehouseUserId,
            userName: warehouseUserName,
            notes: `Processed return to warehouse: Deducted ${qtyToReturn} of product (Value: ₹${itemValue.toLocaleString()})`,
            timestamp: new Date().toISOString()
          });
        }
      });
    } catch (err: any) {
      console.error('Process Return Error:', err);
      throw err;
    }
  }
};

export const ReturnToStoreService = {
  subscribe: (callback: (returns: ReturnToStore[]) => void) => {
    return onSnapshot(collection(db, 'returnsToStore'), (snapshot) => {
      const active = snapshot.docs
        .map(d => ({ id: d.id, ...d.data() } as ReturnToStore))
        .filter((r: any) => !r.isDeleted);
      callback(active);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'returnsToStore'));
  },
  create: async (ret: Omit<ReturnToStore, 'id'>) => {
    try {
      await addDoc(collection(db, 'returnsToStore'), cleanObject({
        ...ret,
        createdAt: new Date().toISOString()
      }));
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'returnsToStore');
    }
  },
  approve: async (returnId: string, approvedBy: string, userName: string) => {
    try {
      await runTransaction(db, async (transaction) => {
        const returnRef = doc(db, 'returnsToStore', returnId);
        const returnSnap = await transaction.get(returnRef);
        if (!returnSnap.exists()) throw new Error("Return document not found");
        const ret = returnSnap.data() as ReturnToStore;
        if (ret.status !== 'PENDING') return;

        // 1. Project Stock (Source) - READ
        const projectStockId = `${ret.projectId}_${ret.productId}`;
        const projectStockRef = doc(db, 'stocks', projectStockId);
        const projectStockSnap = await transaction.get(projectStockRef);
        
        if (!projectStockSnap.exists()) throw new Error("Project Stock not found");
        const projectQty = projectStockSnap.data().quantity || 0;
        if (projectQty < ret.quantity) throw new Error("Insufficient project stock for return");

        // 2. Warehouse Stock (Destination) - READ
        const warehouseStockId = `${MAIN_WAREHOUSE_PROJECT_ID}_${ret.productId}`;
        const warehouseStockRef = doc(db, 'stocks', warehouseStockId);
        const warehouseStockSnap = await transaction.get(warehouseStockRef);
        const warehouseQty = warehouseStockSnap.exists() ? (warehouseStockSnap.data().quantity || 0) : 0;
        
        // 5. Get Metadata for Logging - READ
        const productSnap = await transaction.get(doc(db, 'products', ret.productId));
        const projectSnap = await transaction.get(doc(db, 'projects', ret.projectId));
        const warehouseSnap = await transaction.get(doc(db, 'projects', MAIN_WAREHOUSE_PROJECT_ID));
        
        const product = productSnap.exists() ? productSnap.data() as Product : undefined;
        const project = projectSnap.exists() ? projectSnap.data() as Project : undefined;
        const warehouse = warehouseSnap.exists() ? warehouseSnap.data() as Project : undefined;

        // 3. Update Stocks - WRITE
        transaction.update(projectStockRef, { 
          quantity: projectQty - ret.quantity, 
          lastUpdated: new Date().toISOString() 
        });

        if (warehouseStockSnap.exists()) {
          transaction.update(warehouseStockRef, { 
            quantity: warehouseQty + ret.quantity, 
            lastUpdated: new Date().toISOString() 
          });
        } else {
          transaction.set(warehouseStockRef, {
            id: warehouseStockId,
            productId: ret.productId,
            projectId: MAIN_WAREHOUSE_PROJECT_ID,
            quantity: ret.quantity,
            lastUpdated: new Date().toISOString()
          });
        }

        // 4. Update Return Status - WRITE
        transaction.update(returnRef, { status: 'APPROVED', approvedBy });

        // Log deduction from project - WRITE
        await logMovement(transaction, {
          productId: ret.productId,
          projectId: ret.projectId,
          type: MovementType.RETURN_TO_STORE,
          quantity: -ret.quantity,
          currentStock: projectQty - ret.quantity,
          userId: approvedBy,
          userName: userName,
          referenceId: returnId,
          referenceType: 'RETURN_TO_STORE',
          referenceNumber: ret.returnNumber,
          remarks: ret.reason,
          department: ret.department
        }, product, project);

        // Log addition to warehouse - WRITE
        await logMovement(transaction, {
          productId: ret.productId,
          projectId: MAIN_WAREHOUSE_PROJECT_ID,
          type: MovementType.RETURN_TO_STORE,
          quantity: ret.quantity,
          currentStock: warehouseQty + ret.quantity,
          userId: approvedBy,
          userName: userName,
          referenceId: returnId,
          referenceType: 'RETURN_TO_STORE',
          referenceNumber: ret.returnNumber,
          remarks: `Received return from project ${project?.name || 'Unknown'}`,
          department: 'WAREHOUSE'
        }, product, warehouse);
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `returnsToStore/${returnId}/approve`);
      throw err;
    }
  }
};

export const ReturnToVendorService = {
  subscribe: (callback: (returns: ReturnToVendor[]) => void, options?: SubscriptionOptions) => {
    return subscribeCollectionWithShopFallback<ReturnToVendor>(
      'returnsToVendor',
      (items) =>
        items
          .filter((r: any) => !r.isDeleted)
          .sort((a, b) => (new Date(b.returnDate || b.createdAt || 0).getTime() || 0) - (new Date(a.returnDate || a.createdAt || 0).getTime() || 0)),
      callback,
      options
    );
  },
  create: async (ret: Omit<ReturnToVendor, 'id'>) => {
    const cleanShopId = String(ret.shopId || '').trim();
    if (!cleanShopId) {
      throw new Error('Shop ID is required to create a purchase return.');
    }
    try {
      await addDoc(collection(db, 'returnsToVendor'), cleanObject({
        ...ret,
        shopId: cleanShopId,
        createdAt: new Date().toISOString()
      }));
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'returnsToVendor');
      throw err;
    }
  },
  processPurchaseReturn: async (
    payload: {
      shopId: string;
      supplierId: string;
      supplierName: string;
      sourceType: 'PO' | 'GRN' | 'MANUAL';
      poId?: string;
      poNumber?: string;
      grnId?: string;
      grnNumber?: string;
      manualRef?: string;
      returnDate?: string;
      reasonCategory: ReturnToVendor['reasonCategory'];
      reason: string;
      remarks?: string;
      damageStatus?: boolean;
      items: Array<{
        productId: string;
        productName: string;
        sku?: string;
        uom?: string;
        receivedQty: number;
        previouslyReturnedQty: number;
        availableReturnQty: number;
        returnQty: number;
        purchasePrice: number;
      }>;
      idempotencyKey?: string;
    },
    user?: any
  ): Promise<ReturnToVendor> => {
    const cleanShopId = String(payload.shopId || '').trim();
    if (!cleanShopId) throw new Error('Shop ID is required to process a purchase return.');
    if (!payload.supplierId?.trim() || !payload.supplierName?.trim()) {
      throw new Error('Supplier is required for a purchase return.');
    }

    const selectedItems = (payload.items || []).filter((i) => safeNum(i.returnQty) > 0);
    if (selectedItems.length === 0) {
      throw new Error('Select at least one product with a return quantity greater than 0.');
    }

    const year = new Date().getFullYear();
    const cleanIdemKey = payload.idempotencyKey?.trim();
    const rtvRef = cleanIdemKey
      ? doc(db, 'returnsToVendor', `${cleanShopId}_${cleanIdemKey}`)
      : doc(collection(db, 'returnsToVendor'));
    const counterRef = doc(db, 'shopCounters', `${cleanShopId}_PR_RET_${year}`);
    const now = new Date().toISOString();
    const returnDate = payload.returnDate || now;

    // Pre-fetch existing returns & stocks strictly scoped by shopId for cumulative cap & stock discovery
    const uniqueProductIds = Array.from(new Set(selectedItems.map((i) => i.productId).filter(Boolean)));
    const pidChunks: string[][] = [];
    for (let i = 0; i < uniqueProductIds.length; i += 10) {
      pidChunks.push(uniqueProductIds.slice(i, i + 10));
    }

    let initialSeedCount = 1;
    const [existingRtvs, discoveredStockBatches, preCounterSnap, scopedPos, scopedGoodsReceipts, scopedGrns] = await Promise.all([
      fetchCollectionWithShopFallback<ReturnToVendor>('returnsToVendor', cleanShopId).catch(() => [] as ReturnToVendor[]),
      Promise.all(pidChunks.map((c) => fetchCollectionWithShopFallback<Stock>('stocks', cleanShopId, c).catch(() => [] as Stock[]))),
      getDoc(counterRef).catch(() => null),
      payload.poId ? fetchCollectionWithShopFallback<PurchaseOrder>('purchaseOrders', cleanShopId).catch(() => [] as PurchaseOrder[]) : Promise.resolve([] as PurchaseOrder[]),
      fetchCollectionWithShopFallback<GoodsReceipt & { id: string }>('goodsReceipts', cleanShopId).catch(() => [] as Array<GoodsReceipt & { id: string }>),
      fetchCollectionWithShopFallback<GRN>('grns', cleanShopId).catch(() => [] as GRN[])
    ]);

    if (preCounterSnap && preCounterSnap.exists()) {
      initialSeedCount = (safeNum(preCounterSnap.data()?.currentCount ?? preCounterSnap.data()?.count) || 0) + 1;
    } else {
      initialSeedCount = (existingRtvs.length || 0) + 1;
    }

    const discoveredStockIdsByProduct: Record<string, string[]> = {};
    discoveredStockBatches.flat().forEach((s) => {
      if ((s as any).isDeleted || !s.productId || !matchesShopScope((s as any).shopId, cleanShopId)) return;
      if (!discoveredStockIdsByProduct[s.productId]) discoveredStockIdsByProduct[s.productId] = [];
      discoveredStockIdsByProduct[s.productId].push(s.id);
    });

    try {
      const completedReturn = await runTransaction(db, async (transaction) => {
        // --- READ PHASE ---
        if (cleanIdemKey) {
          const existingSnap = await transaction.get(rtvRef);
          if (existingSnap.exists()) {
            return existingSnap.data() as ReturnToVendor;
          }
        }

        const counterSnap = await transaction.get(counterRef);
        const nextCount = counterSnap.exists()
          ? (safeNum(counterSnap.data()?.currentCount ?? counterSnap.data()?.count) || 0) + 1
          : initialSeedCount;
        const returnNumber = `PR-RET-${year}-${String(nextCount).padStart(5, '0')}`;

        const poRef = payload.poId ? doc(db, 'purchaseOrders', payload.poId) : null;
        const poSnap = poRef ? await transaction.get(poRef) : null;
        const grnRefDoc = payload.grnId
          ? doc(db, payload.sourceType === 'GRN' && scopedGoodsReceipts.some(g => g.receiptId === payload.grnId) ? 'goodsReceipts' : 'grns', payload.grnId)
          : null;
        const grnSnap = grnRefDoc ? await transaction.get(grnRefDoc) : null;

        if (payload.poId && poSnap?.exists() && !matchesShopScope(poSnap.data()?.shopId, cleanShopId)) {
          throw new Error('Selected Purchase Order does not belong to the active shop.');
        }
        if (payload.grnId && grnSnap?.exists() && !matchesShopScope(grnSnap.data()?.shopId, cleanShopId)) {
          throw new Error('Selected GRN does not belong to the active shop.');
        }

        const productsMap: Record<string, Product> = {};
        const stockReadsByProduct: Record<string, { refs: any[]; snaps: any[] }> = {};

        for (const pid of uniqueProductIds) {
          const pSnap = await transaction.get(doc(db, 'products', pid));
          if (pSnap.exists()) {
            productsMap[pid] = { id: pSnap.id, ...pSnap.data() } as Product;
          }
          const candidateIds = Array.from(new Set([
            ...getCandidateStockDocIds(cleanShopId, pid, MAIN_WAREHOUSE_PROJECT_ID),
            ...(discoveredStockIdsByProduct[pid] || [])
          ]));
          const refs = candidateIds.map((id) => doc(db, 'stocks', id));
          const snaps = await Promise.all(refs.map((r) => transaction.get(r)));
          stockReadsByProduct[pid] = { refs, snaps };
        }

        // Verify cumulative PO / GRN return caps if linked
        if (payload.sourceType !== 'MANUAL' && (payload.poId || payload.grnId)) {
          const linkedPo = poSnap?.exists()
            ? ({ id: poSnap.id, ...poSnap.data() } as PurchaseOrder)
            : scopedPos.find((p) => p.id === payload.poId);
          const linkedGoodsReceipt =
            payload.sourceType === 'GRN' && grnSnap?.exists() && 'newlyReceivedQty' in ((grnSnap.data() as any)?.items?.[0] || {})
              ? ({ receiptId: grnSnap.id, ...grnSnap.data() } as GoodsReceipt)
              : scopedGoodsReceipts.find((g) => g.receiptId === payload.grnId) || null;
          const linkedGrn =
            !linkedGoodsReceipt && grnSnap?.exists()
              ? ({ id: grnSnap.id, ...grnSnap.data() } as GRN)
              : scopedGrns.find((g) => g.id === payload.grnId) || null;

          const eligibleLines = getEligiblePurchaseReturnItems({
            shopId: cleanShopId,
            po: linkedPo || null,
            grn: linkedGrn,
            goodsReceipt: linkedGoodsReceipt,
            allGoodsReceipts: scopedGoodsReceipts,
            allGrns: scopedGrns,
            products: Object.values(productsMap),
            stocks: [],
            existingPurchaseReturns: existingRtvs
          });

          const eligibleByPid = new Map(eligibleLines.map((l) => [l.productId, l]));
          for (const item of selectedItems) {
            const elig = eligibleByPid.get(item.productId);
            if (!elig) {
              throw new Error(`${item.productName} was not found as a received item on the selected document.`);
            }
            if (safeNum(item.returnQty) > elig.availableReturnQty) {
              throw new Error(
                `${item.productName}: Requested return quantity (${item.returnQty}) exceeds available returnable quantity (${elig.availableReturnQty}).`
              );
            }
          }
        }

        // --- WRITE PHASE ---
        const normalizedLines: NonNullable<ReturnToVendor['items']> = [];
        let totalQuantity = 0;
        let totalReturnValue = 0;

        for (const item of selectedItems) {
          const returnQty = safeNum(item.returnQty);
          const product = productsMap[item.productId];
          const identity = resolveProductIdentity(item.productId, product ? [product] : [], {
            productName: item.productName,
            sku: item.sku,
            uom: item.uom,
            unitPrice: item.purchasePrice
          });

          const { refs, snaps } = stockReadsByProduct[item.productId];
          const matchedStocks: Stock[] = [];
          const matchedRefs: Array<{ id: string; ref: any }> = [];
          snaps.forEach((snap: any, idx: number) => {
            if (snap.exists() && matchesShopScope(snap.data()?.shopId, cleanShopId)) {
              matchedStocks.push({ id: snap.id, ...snap.data() } as Stock);
              matchedRefs.push({ id: snap.id, ref: refs[idx] });
            }
          });

          const existingStock = resolveAuthoritativeStockRecord(
            item.productId,
            MAIN_WAREHOUSE_PROJECT_ID,
            matchedStocks,
            cleanShopId
          );
          const currentQty = existingStock
            ? safeNum(existingStock.physicalStock ?? (existingStock as any).quantity ?? 0)
            : 0;
          const currentReserved = existingStock ? safeNum(existingStock.reservedStock ?? 0) : 0;

          if (currentQty < returnQty) {
            throw new Error(
              `Insufficient main store stock for ${identity.productName}: available ${currentQty}, cannot return ${returnQty}.`
            );
          }

          const newQty = Math.max(0, Math.round((currentQty - returnQty + Number.EPSILON) * 1000) / 1000);
          const unitCost = roundMoney(safeNum(item.purchasePrice || identity.unitPrice || existingStock?.unitCost || 0));
          const canonicalId = getCanonicalStockDocId(cleanShopId, item.productId, MAIN_WAREHOUSE_PROJECT_ID);
          const canonicalRef = doc(db, 'stocks', canonicalId);

          const stockPayload = cleanObject({
            shopId: cleanShopId,
            projectId: MAIN_WAREHOUSE_PROJECT_ID,
            warehouseId: MAIN_WAREHOUSE_PROJECT_ID,
            productId: item.productId,
            productName: identity.productName,
            sku: identity.sku,
            uom: identity.uom,
            quantity: newQty,
            physicalStock: newQty,
            reservedStock: currentReserved,
            availableStock: Math.max(0, newQty - currentReserved),
            unitCost,
            inventoryValue: roundMoney(newQty * unitCost),
            ledgerSynced: true,
            lastUpdated: now,
            updatedAt: now
          });

          transaction.set(canonicalRef, { id: canonicalId, ...stockPayload }, { merge: true });
          for (const legacy of matchedRefs) {
            if (legacy.id !== canonicalId) {
              transaction.set(legacy.ref, { id: legacy.id, ...stockPayload }, { merge: true });
            }
          }

          const movementRef = doc(collection(db, 'stockMovements'));
          transaction.set(
            movementRef,
            cleanObject({
              id: movementRef.id,
              shopId: cleanShopId,
              productId: item.productId,
              materialId: item.productId,
              productName: identity.productName,
              materialName: identity.productName,
              sku: identity.sku || 'UNKNOWN',
              uom: identity.uom,
              projectId: MAIN_WAREHOUSE_PROJECT_ID,
              warehouseId: MAIN_WAREHOUSE_PROJECT_ID,
              projectName: 'Main Store',
              type: MovementType.RETURN_TO_VENDOR,
              quantity: -returnQty,
              previousQuantity: currentQty,
              newQuantity: newQty,
              currentStock: newQty,
              unitCost,
              vendor: payload.supplierName,
              referenceId: rtvRef.id,
              referenceType: 'RETURN_TO_VENDOR',
              referenceNumber: returnNumber,
              remarks: `Purchase Return (${returnNumber}) to ${payload.supplierName}${payload.poNumber ? ` against PO ${payload.poNumber}` : ''}${payload.grnNumber ? ` / GRN ${payload.grnNumber}` : ''} — Reason: ${payload.reason}`,
              userId: user?.uid || 'system',
              userName: user?.name || user?.email || 'Staff',
              createdAt: now,
              updatedAt: now
            })
          );

          const lineTotal = roundMoney(returnQty * unitCost);
          totalQuantity += returnQty;
          totalReturnValue = roundMoney(totalReturnValue + lineTotal);

          normalizedLines.push({
            productId: item.productId,
            productName: identity.productName,
            sku: identity.sku,
            uom: identity.uom,
            receivedQty: safeNum(item.receivedQty),
            previouslyReturnedQty: safeNum(item.previouslyReturnedQty),
            availableReturnQty: safeNum(item.availableReturnQty),
            returnQty,
            purchasePrice: unitCost,
            lineTotal
          });
        }

        const primaryLine = normalizedLines[0];
        const summaryName =
          normalizedLines.length > 1
            ? `${primaryLine.productName} (+${normalizedLines.length - 1} more)`
            : primaryLine.productName;

        const finalDoc: ReturnToVendor = {
          id: rtvRef.id,
          shopId: cleanShopId,
          rtvNumber: returnNumber,
          returnNumber,
          vendorId: payload.supplierId,
          vendorName: payload.supplierName,
          supplierId: payload.supplierId,
          supplierName: payload.supplierName,
          productId: primaryLine.productId,
          productName: summaryName,
          sku: primaryLine.sku,
          quantity: totalQuantity,
          projectId: MAIN_WAREHOUSE_PROJECT_ID,
          projectName: 'Main Store',
          reason: payload.reason,
          reasonCategory: payload.reasonCategory,
          remarks: payload.remarks || payload.manualRef || '',
          damageStatus: Boolean(payload.damageStatus || payload.reasonCategory === 'Damaged Goods' || payload.reasonCategory === 'Expired Products'),
          sourceType: payload.sourceType,
          poId: payload.poId,
          poNumber: payload.poNumber,
          grnId: payload.grnId,
          grnNumber: payload.grnNumber,
          poRef: payload.poNumber || payload.manualRef || '',
          grnRef: payload.grnNumber || '',
          returnDate,
          items: normalizedLines,
          totalQuantity,
          totalReturnValue,
          status: 'COMPLETED',
          approvedBy: user?.uid || 'system',
          approvedByName: user?.name || user?.email || 'Owner/Manager',
          createdBy: user?.uid || 'system',
          createdByName: user?.name || user?.email || 'Owner/Manager',
          idempotencyKey: cleanIdemKey,
          createdAt: now,
          completedAt: now
        };

        transaction.set(counterRef, {
          shopId: cleanShopId,
          prefix: 'PR-RET',
          year,
          currentCount: nextCount,
          updatedAt: now
        }, { merge: true });

        transaction.set(rtvRef, cleanObject(finalDoc));
        return finalDoc;
      });

      notifyInventoryUpdated(cleanShopId);

      await AuditService.logEvent(
        cleanShopId,
        'PURCHASE_RETURN_CREATED',
        'ReturnToVendor',
        completedReturn.id,
        `Processed Purchase Return ${completedReturn.returnNumber} to "${payload.supplierName}" (${completedReturn.totalQuantity} units, Value ₹${(completedReturn.totalReturnValue || 0).toFixed(2)})`,
        user,
        {
          returnNumber: completedReturn.returnNumber,
          poNumber: payload.poNumber,
          grnNumber: payload.grnNumber,
          sourceType: payload.sourceType,
          itemCount: completedReturn.items?.length || 1
        }
      ).catch(() => {});

      return completedReturn;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'returnsToVendor');
      throw err;
    }
  },
  approve: async (rtvId: string, approvedBy: string, userName: string) => {
    try {
      await runTransaction(db, async (transaction) => {
        const rtvRef = doc(db, 'returnsToVendor', rtvId);
        const rtvSnap = await transaction.get(rtvRef);
        if (!rtvSnap.exists()) throw new Error("RTV document not found");
        const rtv = rtvSnap.data() as ReturnToVendor;
        if (rtv.status !== 'PENDING') return;

        const cleanShopId = String(rtv.shopId || '').trim();
        const lines = extractPurchaseReturnLines(rtv);

        for (const line of lines) {
          const candidateIds = getCandidateStockDocIds(cleanShopId, line.productId, rtv.projectId || MAIN_WAREHOUSE_PROJECT_ID);
          const refs = candidateIds.map((id) => doc(db, 'stocks', id));
          const snaps = await Promise.all(refs.map((r) => transaction.get(r)));

          const matchedStocks: Stock[] = [];
          snaps.forEach((s) => {
            if (s.exists() && matchesShopScope(s.data()?.shopId, cleanShopId)) {
              matchedStocks.push({ id: s.id, ...s.data() } as Stock);
            }
          });
          const existingStock = resolveAuthoritativeStockRecord(
            line.productId,
            rtv.projectId || MAIN_WAREHOUSE_PROJECT_ID,
            matchedStocks,
            cleanShopId
          );
          if (!existingStock) throw new Error("Stock not found for return");
          const currentQty = safeNum(existingStock.physicalStock ?? (existingStock as any).quantity ?? 0);
          if (currentQty < line.quantity) throw new Error("Insufficient stock for vendor return");

          const newQty = currentQty - line.quantity;
          const canonicalId = getCanonicalStockDocId(cleanShopId, line.productId, rtv.projectId || MAIN_WAREHOUSE_PROJECT_ID);
          transaction.set(doc(db, 'stocks', canonicalId), cleanObject({
            shopId: cleanShopId || undefined,
            projectId: rtv.projectId || MAIN_WAREHOUSE_PROJECT_ID,
            productId: line.productId,
            quantity: newQty,
            physicalStock: newQty,
            availableStock: newQty,
            lastUpdated: new Date().toISOString()
          }), { merge: true });

          const productSnap = await transaction.get(doc(db, 'products', line.productId));
          const product = productSnap.exists() ? productSnap.data() as Product : undefined;

          await logMovement(transaction, {
            shopId: cleanShopId || undefined,
            productId: line.productId,
            projectId: rtv.projectId || MAIN_WAREHOUSE_PROJECT_ID,
            type: MovementType.RETURN_TO_VENDOR,
            quantity: -line.quantity,
            currentStock: newQty,
            userId: approvedBy,
            userName: userName,
            referenceId: rtvId,
            referenceType: 'RETURN_TO_VENDOR',
            referenceNumber: rtv.rtvNumber,
            remarks: rtv.reason
          }, product);
        }

        transaction.update(rtvRef, { status: 'APPROVED', approvedBy, approvedByName: userName, completedAt: new Date().toISOString() });
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `returnsToVendor/${rtvId}/approve`);
      throw err;
    }
  }
};

export const IssueService = {
  subscribe: (callback: (issues: ProjectIssue[]) => void) => {
    return onSnapshot(collection(db, 'projectIssues'), (snapshot) => {
      const active = snapshot.docs
        .map(d => ({ id: d.id, ...d.data() } as ProjectIssue))
        .filter((i: any) => !i.isDeleted);
      callback(active);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'projectIssues'));
  },
  add: async (issue: Omit<ProjectIssue, 'id'>) => {
    try {
      await addDoc(collection(db, 'projectIssues'), cleanObject({
        ...issue,
        createdAt: new Date().toISOString()
      }));
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'projectIssues');
    }
  },
  updateStatus: async (id: string, status: ProjectIssue['status'], resolutionNotes?: string) => {
    try {
      const updates: Partial<ProjectIssue> = { status };
      if (status === 'RESOLVED') {
        updates.resolvedAt = new Date().toISOString();
      }
      if (resolutionNotes !== undefined) {
        updates.resolutionNotes = resolutionNotes;
      }
      await updateDoc(doc(db, 'projectIssues', id), updates);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `projectIssues/${id}`);
    }
  },
  update: async (id: string, issue: Partial<ProjectIssue>) => {
    try {
      await updateDoc(doc(db, 'projectIssues', id), cleanObject(issue));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `projectIssues/${id}`);
    }
  },
  delete: async (id: string, reason = 'Moved to Recycle Bin', user?: any) => {
    try {
      // ENTERPRISE DATA PROTECTION: Soft delete
      await updateDoc(doc(db, 'projectIssues', id), {
        isDeleted: true,
        deletedAt: new Date().toISOString(),
        deletedBy: user?.uid || 'user',
        deletedByName: user?.name || user?.email || 'User',
        deleteReason: reason,
        originalCollection: 'projectIssues',
        originalDocumentId: id,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `projectIssues/${id}`);
    }
  }
};

export const MDMService = {
  subscribeCategories: (callback: (categories: MDMCategory[]) => void) => {
    return onSnapshot(collection(db, 'material_categories'), (snapshot) => {
      callback(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as MDMCategory)));
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'material_categories'));
  },
  addCategory: async (name: string) => {
    try {
      const q = query(collection(db, 'material_categories'), where('name', '==', name));
      const snap = await getDocs(q);
      if (!snap.empty) return snap.docs[0].id;
      const docRef = await addDoc(collection(db, 'material_categories'), cleanObject({ name }));
      return docRef.id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'material_categories');
      throw err;
    }
  },

  subscribeSubcategories: (callback: (subcategories: MDMSubcategory[]) => void) => {
    return onSnapshot(collection(db, 'material_subcategories'), (snapshot) => {
      callback(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as MDMSubcategory)));
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'material_subcategories'));
  },
  addSubcategory: async (name: string, categoryId: string, categoryName: string) => {
    try {
      const q = query(collection(db, 'material_subcategories'), 
        where('name', '==', name), 
        where('categoryId', '==', categoryId)
      );
      const snap = await getDocs(q);
      if (!snap.empty) return snap.docs[0].id;
      const docRef = await addDoc(collection(db, 'material_subcategories'), cleanObject({
        name,
        categoryId,
        categoryName
      }));
      return docRef.id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'material_subcategories');
      throw err;
    }
  },

  subscribeMaterialTypes: (callback: (materialTypes: MDMMaterialType[]) => void) => {
    return onSnapshot(collection(db, 'material_types'), (snapshot) => {
      callback(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as MDMMaterialType)));
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'material_types'));
  },
  addMaterialType: async (name: string, subcategoryId: string, subcategoryName: string) => {
    try {
      const q = query(collection(db, 'material_types'), 
        where('name', '==', name), 
        where('subcategoryId', '==', subcategoryId)
      );
      const snap = await getDocs(q);
      if (!snap.empty) return snap.docs[0].id;
      const docRef = await addDoc(collection(db, 'material_types'), cleanObject({
        name,
        subcategoryId,
        subcategoryName
      }));
      return docRef.id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'material_types');
      throw err;
    }
  },

  subscribeUOMs: (callback: (uoms: MDMUOM[]) => void) => {
    return onSnapshot(collection(db, 'uoms'), (snapshot) => {
      callback(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as MDMUOM)));
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'uoms'));
  },
  addUOM: async (name: string) => {
    try {
      const q = query(collection(db, 'uoms'), where('name', '==', name));
      const snap = await getDocs(q);
      if (!snap.empty) return snap.docs[0].id;
      const docRef = await addDoc(collection(db, 'uoms'), cleanObject({ name }));
      return docRef.id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'uoms');
      throw err;
    }
  },

  subscribeSizes: (callback: (sizes: MDMSize[]) => void) => {
    return onSnapshot(collection(db, 'material_sizes'), (snapshot) => {
      callback(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as MDMSize)));
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'material_sizes'));
  },
  addSize: async (name: string, subcategoryId: string, subcategoryName: string) => {
    try {
      const q = query(collection(db, 'material_sizes'), 
        where('name', '==', name), 
        where('subcategoryId', '==', subcategoryId)
      );
      const snap = await getDocs(q);
      if (!snap.empty) return snap.docs[0].id;
      const docRef = await addDoc(collection(db, 'material_sizes'), cleanObject({
        name,
        subcategoryId,
        subcategoryName
      }));
      return docRef.id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'material_sizes');
      throw err;
    }
  }
};

export const VendorDocumentService = {
  subscribe: (callback: (docs: VendorDeliveryDocument[]) => void) => {
    return onSnapshot(collection(db, 'vendorDeliveryDocuments'), (snapshot) => {
      const active = snapshot.docs
        .map(d => ({ id: d.id, ...d.data() } as VendorDeliveryDocument))
        .filter((v: any) => !v.isDeleted);
      callback(active);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'vendorDeliveryDocuments'));
  },
  add: async (docData: Omit<VendorDeliveryDocument, 'id'>) => {
    try {
      const docRef = await addDoc(collection(db, 'vendorDeliveryDocuments'), cleanObject({
        ...docData,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }));
      return docRef.id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'vendorDeliveryDocuments');
      throw err;
    }
  },
  update: async (id: string, updates: Partial<VendorDeliveryDocument>) => {
    try {
      await updateDoc(doc(db, 'vendorDeliveryDocuments', id), cleanObject({
        ...updates,
        updatedAt: new Date().toISOString()
      }));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `vendorDeliveryDocuments/${id}`);
      throw err;
    }
  },
  delete: async (id: string, reason = 'Moved to Recycle Bin', user?: any) => {
    try {
      // ENTERPRISE DATA PROTECTION: Soft delete
      await updateDoc(doc(db, 'vendorDeliveryDocuments', id), {
        isDeleted: true,
        deletedAt: new Date().toISOString(),
        deletedBy: user?.uid || 'user',
        deletedByName: user?.name || user?.email || 'User',
        deleteReason: reason,
        originalCollection: 'vendorDeliveryDocuments',
        originalDocumentId: id,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `vendorDeliveryDocuments/${id}`);
      throw err;
    }
  }
};

async function resolveSupplierDocumentSnapshot(
  supplierId: string,
  shopId?: string,
  docId?: string
) {
  const cleanSupplierId = String(supplierId || '').trim();
  const cleanDocId = String(docId || '').trim();
  const cleanShopId = String(shopId || '').trim();

  const candidateIds = Array.from(new Set([cleanDocId, cleanSupplierId].filter(Boolean)));
  for (const id of candidateIds) {
    const ref = doc(db, 'suppliers', id);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap;
    }
  }

  if (cleanShopId && cleanSupplierId) {
    const q = query(
      collection(db, 'suppliers'),
      where('shopId', '==', cleanShopId),
      where('supplierId', '==', cleanSupplierId)
    );
    const qSnap = await getDocs(q);
    if (!qSnap.empty) {
      return qSnap.docs[0];
    }
  }

  throw new Error('Supplier not found.');
}

export const SupplierService = {
  subscribe: (shopId: string, callback: (suppliers: Supplier[]) => void) => {
    const cleanShopId = String(shopId || '').trim();
    if (!cleanShopId) {
      callback([]);
      return () => {};
    }
    const q = query(collection(db, 'suppliers'), where('shopId', '==', cleanShopId));
    return onSnapshot(q, (snapshot) => {
      const list = snapshot.docs.map(d => {
        const data = d.data() as Supplier;
        return { ...data, supplierId: data.supplierId || d.id, docId: d.id };
      });
      callback(list);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'suppliers'));
  },
  add: async (shopId: string, data: Omit<Supplier, 'supplierId' | 'shopId' | 'createdAt' | 'updatedAt'>, user?: any) => {
    assertAuthorizedMappingAccess(shopId, user);
    if (!data.supplierName || !data.supplierName.trim()) throw new Error("Supplier name is mandatory.");
    if (!data.phone || !data.phone.trim()) throw new Error("Phone number is mandatory.");
    if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) throw new Error("Invalid email format.");

    const now = new Date().toISOString();
    const actorId = user?.uid || auth.currentUser?.uid || 'system';
    const docRef = doc(collection(db, 'suppliers'));
    const payload = cleanObject({
      ...data,
      supplierId: docRef.id,
      shopId,
      supplierName: data.supplierName.trim(),
      phone: data.phone.trim(),
      isActive: true,
      createdAt: now,
      updatedAt: now,
      createdBy: actorId,
      updatedBy: actorId
    });

    await setDoc(docRef, payload);
    await AuditService.logEvent(
      shopId,
      'SUPPLIER_CREATED',
      'Supplier',
      docRef.id,
      `Created supplier "${payload.supplierName}"`,
      user,
      { phone: payload.phone }
    );
    return docRef.id;
  },
  update: async (supplierId: string, data: Partial<Supplier>, user?: any, shopId?: string, docId?: string) => {
    const snap = await resolveSupplierDocumentSnapshot(supplierId, shopId || user?.shopId, docId);
    const existing = snap.data() as Supplier;
    if (shopId && !matchesShopScope(existing.shopId, shopId)) {
      throw new Error('Cross-shop access denied: supplier belongs to another shop.');
    }
    assertAuthorizedMappingAccess(existing.shopId, user);

    if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
      throw new Error("Invalid email format.");
    }

    const { shopId: _ignoredShopId, supplierId: _ignoredSupId, docId: _ignoredDocId, ...safeData } = data as any;
    const now = new Date().toISOString();
    const payload = cleanObject({
      ...safeData,
      ...(safeData.supplierName !== undefined ? { supplierName: String(safeData.supplierName).trim() } : {}),
      ...(safeData.phone !== undefined ? { phone: String(safeData.phone).trim() } : {}),
      updatedAt: now,
      updatedBy: user?.uid || auth.currentUser?.uid || 'system'
    });
    await updateDoc(snap.ref, payload);
    await AuditService.logEvent(
      existing.shopId,
      'SUPPLIER_UPDATED',
      'Supplier',
      existing.supplierId || snap.id,
      `Updated supplier "${payload.supplierName || existing.supplierName}"`,
      user
    );
  },
  setStatus: async (
    supplierId: string,
    isActive: boolean,
    user?: any,
    shopId?: string,
    docId?: string
  ): Promise<{
    supplierId: string;
    docId: string;
    isActive: boolean;
    changed: boolean;
    supplier: Supplier;
  }> => {
    const snap = await resolveSupplierDocumentSnapshot(supplierId, shopId || user?.shopId, docId);
    const existing = snap.data() as Supplier;
    if (shopId && !matchesShopScope(existing.shopId, shopId)) {
      throw new Error('Cross-shop access denied: supplier belongs to another shop.');
    }
    assertAuthorizedMappingAccess(existing.shopId, user);

    const currentlyActive = existing.isActive !== false;
    const resolvedSupplierId = existing.supplierId || snap.id;
    if (currentlyActive === isActive) {
      return {
        supplierId: resolvedSupplierId,
        docId: snap.id,
        isActive: currentlyActive,
        changed: false,
        supplier: { ...existing, supplierId: resolvedSupplierId, docId: snap.id }
      };
    }

    const now = new Date().toISOString();
    const actorId = user?.uid || auth.currentUser?.uid || 'system';
    try {
      await updateDoc(snap.ref, {
        isActive,
        updatedAt: now,
        updatedBy: actorId
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `suppliers/${snap.id}`);
      throw err;
    }

    await AuditService.logEvent(
      existing.shopId,
      isActive ? 'SUPPLIER_ACTIVATED' : 'SUPPLIER_DEACTIVATED',
      'Supplier',
      resolvedSupplierId,
      `${isActive ? 'Activated' : 'Deactivated'} supplier "${existing.supplierName}"`,
      user
    );

    return {
      supplierId: resolvedSupplierId,
      docId: snap.id,
      isActive,
      changed: true,
      supplier: {
        ...existing,
        supplierId: resolvedSupplierId,
        docId: snap.id,
        isActive,
        updatedAt: now,
        updatedBy: actorId
      }
    };
  },
  deactivate: async (supplierId: string, user?: any, shopId?: string, docId?: string) => {
    return SupplierService.setStatus(supplierId, false, user, shopId, docId);
  },
  activate: async (supplierId: string, user?: any, shopId?: string, docId?: string) => {
    return SupplierService.setStatus(supplierId, true, user, shopId, docId);
  }
};

export const SupplierMappingService = {
  subscribeForShop: (shopId: string, callback: (mappings: SupplierProductMapping[]) => void) => {
    if (!shopId) {
      callback([]);
      return () => {};
    }
    const q = query(collection(db, 'supplierProductMappings'), where('shopId', '==', shopId));
    return onSnapshot(q, (snapshot) => {
      const list = snapshot.docs.map(d => {
        const data = d.data() as SupplierProductMapping;
        return { ...data, mappingId: data.mappingId || d.id };
      });
      callback(list);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'supplierProductMappings'));
  },
  addMapping: async (shopId: string, data: Omit<SupplierProductMapping, 'mappingId' | 'shopId' | 'createdAt' | 'updatedAt'>, user?: any) => {
    assertAuthorizedMappingAccess(shopId, user);
    const normalized = validateAndNormalizeMappingInput(data);

    const now = new Date().toISOString();
    const actorId = user?.uid || auth.currentUser?.uid || 'system';
    const actorName = user?.name || user?.email || 'Manager/Owner';

    const result = await runTransaction(db, async (transaction) => {
      const supplierSnap = await transaction.get(doc(db, 'suppliers', normalized.supplierId));
      if (!supplierSnap.exists()) {
        throw new Error("Supplier not found.");
      }
      const supplierData = supplierSnap.data() as Supplier;
      if (supplierData.shopId !== shopId) {
        throw new Error("Cross-shop access denied: supplier belongs to another shop.");
      }
      if (!isSupplierActive(supplierData)) {
        throw new Error("Cannot map products to an inactive supplier.");
      }

      const productSnap = await transaction.get(doc(db, 'products', normalized.productId));
      if (!productSnap.exists()) {
        throw new Error("Product not found in catalog.");
      }
      const productData = { id: productSnap.id, ...productSnap.data() } as Product & { shopId?: string };
      if (productData.shopId && productData.shopId !== shopId) {
        throw new Error("Cross-shop access denied: product belongs to another shop.");
      }
      if (!isActiveCatalogProduct(productData)) {
        throw new Error("Cannot map an inactive or deleted product.");
      }

      const dupQ = query(
        collection(db, 'supplierProductMappings'),
        where('shopId', '==', shopId),
        where('supplierId', '==', normalized.supplierId),
        where('productId', '==', normalized.productId)
      );
      const existingSnap = await getDocs(dupQ);
      const existingDocs = existingSnap.docs.map(d => ({ ...(d.data() as SupplierProductMapping), mappingId: d.id }));
      if (normalized.isActive && hasDuplicateActiveMapping(existingDocs, shopId, normalized.supplierId, normalized.productId)) {
        throw new Error("An active mapping for this supplier and product already exists.");
      }

      let otherPreferredIds: string[] = [];
      if (normalized.isPreferred) {
        const prefQ = query(
          collection(db, 'supplierProductMappings'),
          where('shopId', '==', shopId),
          where('productId', '==', normalized.productId),
          where('isPreferred', '==', true)
        );
        const prefSnap = await getDocs(prefQ);
        otherPreferredIds = prefSnap.docs.map(d => d.id);
      }

      otherPreferredIds.forEach(docId => {
        transaction.update(doc(db, 'supplierProductMappings', docId), {
          isPreferred: false,
          updatedAt: now,
          updatedBy: actorId,
          updatedByName: actorName
        });
      });

      const mappingRef = doc(collection(db, 'supplierProductMappings'));
      transaction.set(mappingRef, cleanObject({
        ...normalized,
        mappingId: mappingRef.id,
        shopId,
        createdAt: now,
        updatedAt: now,
        createdBy: actorId,
        createdByName: actorName,
        updatedBy: actorId,
        updatedByName: actorName
      }));

      return {
        mappingId: mappingRef.id,
        supplierName: supplierData.supplierName,
        productName: productData.name
      };
    });

    await AuditService.logEvent(
      shopId,
      'SUPPLIER_MAPPING_CREATED',
      'SupplierProductMapping',
      result.mappingId,
      `Mapped "${result.productName}" to supplier "${result.supplierName}"${normalized.isPreferred ? ' (Preferred)' : ''}`,
      user,
      {
        supplierId: normalized.supplierId,
        productId: normalized.productId,
        packSize: normalized.packSize,
        purchasePrice: normalized.purchasePrice,
        minimumOrderQuantity: normalized.minimumOrderQuantity,
        leadTimeDays: normalized.leadTimeDays,
        isPreferred: normalized.isPreferred
      }
    );

    return result.mappingId;
  },
  updateMapping: async (mappingId: string, productId: string, shopId: string, data: Partial<SupplierProductMapping>, user?: any) => {
    assertAuthorizedMappingAccess(shopId, user);

    const now = new Date().toISOString();
    const actorId = user?.uid || auth.currentUser?.uid || 'system';
    const actorName = user?.name || user?.email || 'Manager/Owner';

    const outcome = await runTransaction(db, async (transaction) => {
      const mappingRef = doc(db, 'supplierProductMappings', mappingId);
      const mappingSnap = await transaction.get(mappingRef);
      if (!mappingSnap.exists()) {
        throw new Error("Supplier mapping not found.");
      }
      const existing = { ...(mappingSnap.data() as SupplierProductMapping), mappingId: mappingSnap.id };
      if (existing.shopId !== shopId) {
        throw new Error("Cross-shop access denied for supplier mapping.");
      }

      const nextIsActive = data.isActive !== undefined ? data.isActive : isMappingActive(existing);
      if (data.isPreferred === true && nextIsActive === false) {
        throw new Error("Cannot mark an inactive supplier mapping as preferred.");
      }

      const normalized = validateAndNormalizeMappingInput({
        supplierId: existing.supplierId,
        productId: existing.productId || productId,
        supplierProductCode: data.supplierProductCode !== undefined ? data.supplierProductCode : existing.supplierProductCode,
        purchasePrice: data.purchasePrice !== undefined ? data.purchasePrice : existing.purchasePrice,
        packSize: data.packSize !== undefined ? data.packSize : existing.packSize,
        minimumOrderQuantity: data.minimumOrderQuantity !== undefined ? data.minimumOrderQuantity : existing.minimumOrderQuantity,
        leadTimeDays: data.leadTimeDays !== undefined ? data.leadTimeDays : existing.leadTimeDays,
        isActive: nextIsActive,
        isPreferred: data.isPreferred !== undefined ? data.isPreferred : (nextIsActive ? existing.isPreferred : false)
      });

      const supplierSnap = await transaction.get(doc(db, 'suppliers', normalized.supplierId));
      if (!supplierSnap.exists() || (supplierSnap.data() as Supplier).shopId !== shopId) {
        throw new Error("Cross-shop access denied or supplier not found.");
      }
      if (normalized.isActive && !isSupplierActive(supplierSnap.data() as Supplier)) {
        throw new Error("Cannot activate mapping for an inactive supplier.");
      }

      if (normalized.isActive) {
        const dupQ = query(
          collection(db, 'supplierProductMappings'),
          where('shopId', '==', shopId),
          where('supplierId', '==', normalized.supplierId),
          where('productId', '==', normalized.productId)
        );
        const dupSnap = await getDocs(dupQ);
        const dupDocs = dupSnap.docs.map(d => ({ ...(d.data() as SupplierProductMapping), mappingId: d.id }));
        if (hasDuplicateActiveMapping(dupDocs, shopId, normalized.supplierId, normalized.productId, mappingId)) {
          throw new Error("An active mapping for this supplier and product already exists.");
        }
      }

      let otherPreferredIds: string[] = [];
      if (normalized.isPreferred) {
        const prefQ = query(
          collection(db, 'supplierProductMappings'),
          where('shopId', '==', shopId),
          where('productId', '==', normalized.productId),
          where('isPreferred', '==', true)
        );
        const prefSnap = await getDocs(prefQ);
        otherPreferredIds = prefSnap.docs.filter(d => d.id !== mappingId).map(d => d.id);
      }

      otherPreferredIds.forEach(docId => {
        transaction.update(doc(db, 'supplierProductMappings', docId), {
          isPreferred: false,
          updatedAt: now,
          updatedBy: actorId,
          updatedByName: actorName
        });
      });

      transaction.update(mappingRef, cleanObject({
        ...normalized,
        updatedAt: now,
        updatedBy: actorId,
        updatedByName: actorName
      }));

      return {
        existing,
        normalized,
        supplierName: (supplierSnap.data() as Supplier).supplierName
      };
    });

    const preferredChanged = outcome.normalized.isPreferred !== Boolean(outcome.existing.isPreferred);
    await AuditService.logEvent(
      shopId,
      preferredChanged ? 'PREFERRED_SUPPLIER_UPDATED' : 'SUPPLIER_MAPPING_UPDATED',
      'SupplierProductMapping',
      mappingId,
      `Updated mapping for product ${outcome.normalized.productId} with supplier "${outcome.supplierName}"${outcome.normalized.isPreferred ? ' (Preferred)' : ''}`,
      user,
      {
        supplierId: outcome.normalized.supplierId,
        productId: outcome.normalized.productId,
        isPreferred: outcome.normalized.isPreferred,
        isActive: outcome.normalized.isActive,
        purchasePrice: outcome.normalized.purchasePrice,
        packSize: outcome.normalized.packSize,
        minimumOrderQuantity: outcome.normalized.minimumOrderQuantity,
        leadTimeDays: outcome.normalized.leadTimeDays
      }
    );
  },
  deactivateMapping: async (mappingId: string, user?: any, shopId?: string) => {
    const ref = doc(db, 'supplierProductMappings', mappingId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      throw new Error("Supplier mapping not found.");
    }
    const existing = snap.data() as SupplierProductMapping;
    if (shopId && existing.shopId !== shopId) {
      throw new Error("Cross-shop access denied for supplier mapping.");
    }
    assertAuthorizedMappingAccess(existing.shopId, user);

    const now = new Date().toISOString();
    const actorId = user?.uid || auth.currentUser?.uid || 'system';
    const actorName = user?.name || user?.email || 'Manager/Owner';

    await updateDoc(ref, {
      isActive: false,
      isPreferred: false,
      updatedAt: now,
      updatedBy: actorId,
      updatedByName: actorName
    });

    await AuditService.logEvent(
      existing.shopId,
      'SUPPLIER_MAPPING_DEACTIVATED',
      'SupplierProductMapping',
      mappingId,
      `Deactivated supplier mapping for product ${existing.productId} and supplier ${existing.supplierId}`,
      user,
      { supplierId: existing.supplierId, productId: existing.productId }
    );
  }
};

export const ReorderEngineService = {
  getReorderEngineData: async (shopId: string) => {
    if (!shopId) return { products: [], suppliers: [], mappings: [] };
    const [prodSnap, suppSnap, mapSnap] = await Promise.all([
      getDocs(query(collection(db, 'products'), where('shopId', '==', shopId))),
      getDocs(query(collection(db, 'suppliers'), where('shopId', '==', shopId))),
      getDocs(query(collection(db, 'supplierProductMappings'), where('shopId', '==', shopId)))
    ]);

    const products = prodSnap.docs.map(d => ({ id: d.id, ...d.data() } as any));
    const suppliers = suppSnap.docs.map(d => ({ supplierId: d.id, ...d.data() } as Supplier));
    const mappings = mapSnap.docs.map(d => ({ mappingId: d.id, ...d.data() } as SupplierProductMapping));

    return { products, suppliers, mappings };
  }
};

export interface SalesImportPersistenceAdapter {
  hasAppliedImportWithHash: (shopId: string, fileHash: string) => Promise<boolean>;
  persistImportAndRecords: (
    importDoc: SalesImport,
    records: SalesRecord[]
  ) => Promise<string>;
}

export const SalesImportService = {
  subscribeImports: (shopId: string, callback: (imports: SalesImport[]) => void) => {
    const cleanShopId = shopId?.trim();
    if (!cleanShopId) {
      callback([]);
      return () => {};
    }
    const q = query(collection(db, 'salesImports'), where('shopId', '==', cleanShopId));
    return onSnapshot(q, (snapshot) => {
      const list = snapshot.docs.map(d => ({ importId: d.id, ...d.data() } as SalesImport));
      callback(
        list.sort(
          (a, b) =>
            (new Date(b.appliedAt || b.createdAt || 0).getTime() || 0) -
            (new Date(a.appliedAt || a.createdAt || 0).getTime() || 0)
        )
      );
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'salesImports'));
  },
  subscribeSalesRecords: (shopId: string, callback: (records: SalesRecord[]) => void) => {
    const cleanShopId = shopId?.trim();
    if (!cleanShopId) {
      callback([]);
      return () => {};
    }
    const q = query(collection(db, 'salesRecords'), where('shopId', '==', cleanShopId));
    return onSnapshot(q, (snapshot) => {
      const list = snapshot.docs.map(d => ({ salesRecordId: d.id, ...d.data() } as SalesRecord));
      callback(list);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'salesRecords'));
  },
  calculateFileHash: async (text: string): Promise<string> => {
    const msgBuffer = new TextEncoder().encode(text);
    const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  },
  calculateBufferHash: async (buffer: ArrayBuffer): Promise<string> => {
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  },
  applyImport: async (
    shopId: string,
    importPayload: SalesImport,
    validRecords: SalesRecord[],
    user?: any,
    options?: { adapter?: SalesImportPersistenceAdapter }
  ) => {
    const cleanShopId = String(shopId || '').trim();
    if (!cleanShopId) throw new Error("Shop ID is required.");
    if (importPayload.shopId && String(importPayload.shopId).trim() !== cleanShopId) {
      throw new Error("Cross-tenant sales import rejected: import shopId mismatch.");
    }
    if (!Array.isArray(validRecords) || validRecords.length === 0) {
      throw new Error("No valid sales records to import.");
    }
    if (validRecords.length > 1000) {
      throw new Error("Sales import exceeds maximum batch limit of 1,000 records per upload.");
    }
    const crossTenantRecord = validRecords.find(
      (r) => r.shopId && String(r.shopId).trim() !== cleanShopId
    );
    if (crossTenantRecord) {
      throw new Error("Cross-tenant sales record rejected: record shopId mismatch.");
    }

    const adapter = options?.adapter;
    const isDuplicateHash = adapter
      ? await adapter.hasAppliedImportWithHash(cleanShopId, importPayload.fileHash)
      : await (async () => {
          const existingQ = query(
            collection(db, 'salesImports'),
            where('shopId', '==', cleanShopId),
            where('fileHash', '==', importPayload.fileHash),
            where('status', '==', 'APPLIED')
          );
          const existingSnap = await getDocs(existingQ);
          return !existingSnap.empty;
        })();

    if (isDuplicateHash) {
      throw new Error("This exact sales file has already been applied. Duplicate import prevented.");
    }

    const now = new Date().toISOString();
    const boundedRowErrors = Array.isArray(importPayload.rowErrors)
      ? importPayload.rowErrors.slice(0, 150)
      : [];

    const actorUid = user?.uid || auth.currentUser?.uid || importPayload.createdBy || 'system';
    const normalizedRecordsSeed = validRecords.map((record) => {
      const qty = Math.max(0, Number(record.quantitySold) || 0);
      const unitSellingPrice = Math.max(0, Number(record.unitSellingPrice) || 0);
      const rawTotal = Number(record.totalSalesAmount);
      const totalSalesAmount =
        Number.isFinite(rawTotal) && rawTotal > 0
          ? Number(rawTotal.toFixed(2))
          : Number((qty * unitSellingPrice).toFixed(2));
      return {
        ...record,
        shopId: cleanShopId,
        quantitySold: qty,
        unitSellingPrice,
        totalSalesAmount,
        createdAt: now,
        createdBy: actorUid
      };
    });

    if (adapter) {
      const importDoc: SalesImport = {
        ...importPayload,
        importId: importPayload.importId || '',
        shopId: cleanShopId,
        rowErrors: boundedRowErrors,
        status: 'APPLIED',
        appliedAt: now,
        createdBy: actorUid
      };
      return await adapter.persistImportAndRecords(importDoc, normalizedRecordsSeed);
    }

    const importRef = doc(collection(db, 'salesImports'));
    const importId = importRef.id;

    const finalImportDoc: SalesImport = {
      ...importPayload,
      importId,
      shopId: cleanShopId,
      rowErrors: boundedRowErrors,
      status: 'APPLIED',
      appliedAt: now,
      createdBy: actorUid
    };

    const chunks: SalesRecord[][] = [];
    for (let i = 0; i < normalizedRecordsSeed.length; i += 400) {
      chunks.push(normalizedRecordsSeed.slice(i, i + 400));
    }

    await setDoc(importRef, cleanObject(finalImportDoc));

    for (const chunk of chunks) {
      const batch = writeBatch(db);
      for (const record of chunk) {
        const recordRef = doc(collection(db, 'salesRecords'));
        batch.set(recordRef, cleanObject({
          ...record,
          salesRecordId: recordRef.id,
          shopId: cleanShopId,
          importId,
          createdAt: now,
          createdBy: actorUid
        }));
      }
      await batch.commit();
    }

    return importId;
  },
  getSalesAggregations: async (shopId: string, productId?: string, startDate?: string, endDate?: string) => {
    if (!shopId) return { totalQty: 0, dailySales: {}, daysCovered: 0, firstSale: null, lastSale: null };
    let q = query(collection(db, 'salesRecords'), where('shopId', '==', shopId));
    if (productId) {
      q = query(collection(db, 'salesRecords'), where('shopId', '==', shopId), where('productId', '==', productId));
    }
    const snap = await getDocs(q);
    const records = snap.docs.map(d => d.data() as SalesRecord);

    let totalQty = 0;
    const dailySales: Record<string, number> = {};
    const datesSet = new Set<string>();
    let firstSale: string | null = null;
    let lastSale: string | null = null;

    records.forEach(r => {
      const dateStr = r.saleDate ? r.saleDate.substring(0, 10) : '';
      if (!dateStr) return;

      if (startDate && dateStr < startDate) return;
      if (endDate && dateStr > endDate) return;

      const qty = Number(r.quantitySold) || 0;
      totalQty += qty;
      dailySales[dateStr] = (dailySales[dateStr] || 0) + qty;
      datesSet.add(dateStr);

      if (!firstSale || dateStr < firstSale) firstSale = dateStr;
      if (!lastSale || dateStr > lastSale) lastSale = dateStr;
    });

    return {
      totalQty,
      dailySales,
      daysCovered: datesSet.size,
      firstSale,
      lastSale
    };
  }
};

export const ReorderApprovalService = {
  subscribe: (shopId: string, callback: (records: ReorderApprovalRecord[]) => void) => {
    if (!shopId) {
      callback([]);
      return () => {};
    }
    const q = query(collection(db, 'reorderApprovals'), where('shopId', '==', shopId));
    return onSnapshot(q, (snapshot) => {
      const list = snapshot.docs.map(d => ({ ...d.data(), approvalId: (d.data() as any).approvalId || d.id } as ReorderApprovalRecord));
      callback(list);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'reorderApprovals'));
  },
  createRecord: async (shopId: string, data: Omit<ReorderApprovalRecord, 'approvalId' | 'shopId' | 'createdAt'>, user?: any) => {
    assertAuthorizedMappingAccess(shopId, user);
    if (!data.productId || !data.supplierId) {
      throw new Error("A product and an active preferred supplier are required.");
    }
    const now = new Date().toISOString();
    const docRef = await addDoc(collection(db, 'reorderApprovals'), cleanObject({
      ...data,
      shopId,
      status: 'PENDING_APPROVAL',
      createdAt: now,
      createdBy: user?.uid || auth.currentUser?.uid || 'system'
    }));
    return docRef.id;
  },
  approve: async (approvalId: string, user?: any) => {
    const ref = doc(db, 'reorderApprovals', approvalId);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error("Approval record not found.");
    const existing = snap.data() as ReorderApprovalRecord;
    assertAuthorizedMappingAccess(existing.shopId, user);

    const now = new Date().toISOString();
    await updateDoc(ref, {
      status: 'APPROVED',
      approvedBy: user?.uid || auth.currentUser?.uid || 'system',
      approvedByName: user?.name || user?.email || 'Manager/Owner',
      approvedAt: now
    });
  },
  reject: async (approvalId: string, reason: string, user?: any) => {
    if (!reason || !reason.trim()) throw new Error("Rejection reason is mandatory.");
    const ref = doc(db, 'reorderApprovals', approvalId);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error("Approval record not found.");
    const existing = snap.data() as ReorderApprovalRecord;
    assertAuthorizedMappingAccess(existing.shopId, user);

    const now = new Date().toISOString();
    await updateDoc(ref, {
      status: 'REJECTED',
      rejectedReason: reason.trim(),
      approvedBy: user?.uid || auth.currentUser?.uid || 'system',
      approvedByName: user?.name || user?.email || 'Manager/Owner',
      approvedAt: now
    });
  },
  approveAndCreatePOsDetailed: async (
    shopId: string,
    approvalIds: string[],
    allApprovals: ReorderApprovalRecord[],
    user?: any
  ): Promise<{
    poIds: string[];
    createdPOs: Array<{
      id: string;
      poNumber: string;
      supplierId: string;
      supplierName: string;
      items: Array<{ name: string; qty: number }>;
    }>;
    excluded: Array<{
      approvalId: string;
      productId: string;
      productName: string;
      reason: string;
    }>;
  }> => {
    assertAuthorizedMappingAccess(shopId, user);
    if (!approvalIds || approvalIds.length === 0) throw new Error("No approvals selected.");

    const [liveProducts, supSnap, mapSnap] = await Promise.all([
      fetchCollectionWithShopFallback<Product>('products', shopId).catch(() => [] as Product[]),
      getDocs(query(collection(db, 'suppliers'), where('shopId', '==', shopId))),
      getDocs(query(collection(db, 'supplierProductMappings'), where('shopId', '==', shopId)))
    ]);

    const liveSuppliers = supSnap.docs.map(d => ({ ...(d.data() as Supplier), supplierId: (d.data() as Supplier).supplierId || d.id }));
    const liveMappings = mapSnap.docs.map(d => ({ ...(d.data() as SupplierProductMapping), mappingId: (d.data() as SupplierProductMapping).mappingId || d.id }));

    const { groupedBySupplier, excluded } = partitionApprovalsForSupplierPOs(approvalIds, allApprovals, {
      shopId,
      suppliers: liveSuppliers.length > 0 ? liveSuppliers : undefined,
      mappings: liveMappings.length > 0 ? liveMappings : undefined,
      products: liveProducts.length > 0 ? liveProducts : undefined
    });

    const groupEntries = Object.values(groupedBySupplier);
    if (groupEntries.length === 0) {
      const reason = excluded[0]?.reason || "No eligible approved/pending recommendations with an active preferred supplier.";
      throw new Error(reason);
    }

    const now = new Date().toISOString();
    const createdPOIds: string[] = [];
    const createdPOs: Array<{
      id: string;
      poNumber: string;
      supplierId: string;
      supplierName: string;
      items: Array<{ name: string; qty: number }>;
    }> = [];

    await runTransaction(db, async (transaction) => {
      const targetApprovals = groupEntries.flatMap(g => g.approvals);
      const uniqueProductIds = Array.from(new Set(targetApprovals.map(a => a.productId).filter(Boolean)));
      const productSnaps = await Promise.all(
        uniqueProductIds.map(pid => transaction.get(doc(db, 'products', pid)))
      );
      const productsMap: Record<string, Product> = {};
      productSnaps.forEach(snap => {
        if (snap.exists()) {
          productsMap[snap.id] = { id: snap.id, ...snap.data() } as Product;
        }
      });

      for (const group of groupEntries) {
        const poNumber = `PO-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
        const lineItems = group.approvals.map(app => {
          const identity = resolveProductIdentity(app.productId, productsMap, {
            productName: app.productName,
            unitPrice: app.purchasePrice
          });
          return {
            productId: app.productId,
            productName: identity.productName,
            sku: identity.sku,
            quantityOrdered: app.recommendedQty,
            quantityReceived: 0,
            unitPrice: app.purchasePrice,
            lineTotal: app.estimatedCost,
            uom: identity.uom
          };
        });

        const totalAmount = lineItems.reduce((sum, item) => sum + item.lineTotal, 0);

        const poRef = doc(collection(db, 'purchaseOrders'));
        transaction.set(poRef, cleanObject({
          id: poRef.id,
          poNumber,
          poDate: now,
          shopId,
          projectId: MAIN_WAREHOUSE_PROJECT_ID,
          vendorId: group.supplierId,
          vendorName: group.supplierName,
          status: 'DRAFT',
          items: lineItems,
          subtotal: totalAmount,
          taxPercent: 0,
          gstAmount: 0,
          discountAmount: 0,
          totalAmount,
          grandTotal: totalAmount,
          paymentMode: 'Credit',
          paymentStatus: 'Pending',
          amountPaid: 0,
          outstandingAmount: totalAmount,
          createdAt: now
        }));

        createdPOIds.push(poRef.id);
        createdPOs.push({
          id: poRef.id,
          poNumber,
          supplierId: group.supplierId,
          supplierName: group.supplierName,
          items: lineItems.map(li => ({ name: li.productName, qty: li.quantityOrdered }))
        });

        group.approvals.forEach(app => {
          transaction.update(doc(db, 'reorderApprovals', app.approvalId), {
            status: 'ORDER_CREATED',
            poId: poRef.id,
            poNumber,
            supplierId: group.supplierId,
            supplierName: group.supplierName,
            approvedBy: app.approvedBy || user?.uid || auth.currentUser?.uid || 'system',
            approvedByName: app.approvedByName || user?.name || user?.email || 'Manager/Owner',
            approvedAt: app.approvedAt || now
          });
        });
      }
    });

    await Promise.all(
      createdPOs.map(po =>
        AuditService.logEvent(
          shopId,
          'PURCHASE_ORDER_CREATED',
          'PurchaseOrder',
          po.id,
          `Created draft supplier PO ${po.poNumber} for "${po.supplierName}" with ${po.items.length} item(s)`,
          user,
          { supplierId: po.supplierId, itemCount: po.items.length }
        )
      )
    );

    return { poIds: createdPOIds, createdPOs, excluded };
  },
  approveAndCreatePOs: async (shopId: string, approvalIds: string[], allApprovals: ReorderApprovalRecord[], user?: any) => {
    const result = await ReorderApprovalService.approveAndCreatePOsDetailed(shopId, approvalIds, allApprovals, user);
    return result.poIds;
  }
};

export const GoodsReceiptService = {
  subscribe: (shopId: string, callback: (receipts: GoodsReceipt[]) => void) => {
    const cleanShopId = String(shopId || '').trim();
    if (!cleanShopId) {
      callback([]);
      return () => {};
    }
    const q = query(collection(db, 'goodsReceipts'), where('shopId', '==', cleanShopId));
    return onSnapshot(q, (snapshot) => {
      const list = snapshot.docs.map(d => ({ receiptId: d.id, ...d.data() } as GoodsReceipt));
      callback(list);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'goodsReceipts'));
  },
  receiveGoods: async (
    shopId: string,
    poId: string,
    itemsToReceive: Array<{ productId: string; newlyReceivedQty: number; rejectedQty: number }>,
    receivingNotes: string,
    user?: any,
    idempotencyKey?: string
  ) => {
    if (!shopId) throw new Error("Shop ID is required.");
    if (!poId) throw new Error("Purchase Order ID is required.");

    const now = new Date().toISOString();

    const txResult = await runTransaction(db, async (transaction) => {
      // --- READ PHASE ---
      const cleanIdemKey = idempotencyKey?.trim();
      const deterministicReceiptRef = cleanIdemKey
        ? doc(db, 'goodsReceipts', `${shopId}_${poId}_${cleanIdemKey}`)
        : doc(collection(db, 'goodsReceipts'));

      if (cleanIdemKey) {
        const existingReceiptSnap = await transaction.get(deterministicReceiptRef);
        if (existingReceiptSnap.exists()) {
          const existingData = existingReceiptSnap.data() as any;
          return {
            receiptId: existingReceiptSnap.id,
            poNumber: existingData.poNumber || '',
            poStatus: existingData.poStatus || 'PARTIALLY_RECEIVED',
            allFullyReceived: existingData.poStatus === 'FULLY_RECEIVED',
            idempotentHit: true
          };
        }
      }

      const poRef = doc(db, 'purchaseOrders', poId);
      const poSnap = await transaction.get(poRef);
      if (!poSnap.exists()) {
        throw new Error("Purchase Order not found.");
      }
      const poData = { id: poSnap.id, ...poSnap.data() } as PurchaseOrder;
      if (poData.shopId && poData.shopId !== shopId) {
        throw new Error("Cross-shop access denied.");
      }

      // Fetch ALL PO line items' catalog products in transaction read phase for canonical naming/SKU/UOM
      const allPoProductIds = Array.from(new Set((poData.items || []).map(i => i.productId).filter(Boolean)));
      const productSnaps = await Promise.all(
        allPoProductIds.map(pid => transaction.get(doc(db, 'products', pid)))
      );
      const productsMap: Record<string, Product> = {};
      productSnaps.forEach(snap => {
        if (snap.exists()) {
          productsMap[snap.id] = { id: snap.id, ...snap.data() } as Product;
        }
      });

      // Fetch candidate stock documents (canonical + legacy keys) for items being received
      const receiveProductIds = Array.from(new Set(itemsToReceive.map(i => i.productId).filter(Boolean)));
      const existingStocksByProductId: Record<string, Stock | undefined> = {};
      const legacyRefsByProductId: Record<string, Array<{ id: string; ref: any }>> = {};

      for (const pid of receiveProductIds) {
        const candidateIds = getCandidateStockDocIds(shopId, pid, MAIN_WAREHOUSE_PROJECT_ID);
        const refs = candidateIds.map(id => doc(db, 'stocks', id));
        const snaps = await Promise.all(refs.map(r => transaction.get(r)));

        const matchedStocks: Stock[] = [];
        const matchedRefs: Array<{ id: string; ref: any }> = [];
        snaps.forEach((snap, idx) => {
          if (snap.exists()) {
            const data = snap.data() as any;
            if (matchesShopScope(data.shopId, shopId)) {
              matchedStocks.push({ id: snap.id, ...data } as Stock);
              matchedRefs.push({ id: snap.id, ref: refs[idx] });
            }
          }
        });

        existingStocksByProductId[pid] = resolveAuthoritativeStockRecord(
          pid,
          MAIN_WAREHOUSE_PROJECT_ID,
          matchedStocks,
          shopId
        );
        legacyRefsByProductId[pid] = matchedRefs;
      }

      // Pure deterministic transition (validates quantities, resolves names, computes ALL-items PO completion)
      const transition = computeGoodsReceiptTransition({
        shopId,
        po: poData,
        itemsToReceive,
        productsMap,
        existingStocksByProductId,
        receivingNotes,
        user
      });

      // --- WRITE PHASE ---
      for (const stockUpdate of transition.stockUpdates) {
        const canonicalId = getCanonicalStockDocId(shopId, stockUpdate.productId, MAIN_WAREHOUSE_PROJECT_ID);
        const canonicalRef = doc(db, 'stocks', canonicalId);

        const stockPayload = cleanObject({
          shopId,
          projectId: MAIN_WAREHOUSE_PROJECT_ID,
          warehouseId: MAIN_WAREHOUSE_PROJECT_ID,
          productId: stockUpdate.productId,
          productName: stockUpdate.productName,
          sku: stockUpdate.sku,
          uom: stockUpdate.uom,
          physicalStock: stockUpdate.newPhysical,
          quantity: stockUpdate.newPhysical,
          availableStock: stockUpdate.newAvailable,
          reservedStock: stockUpdate.newReserved,
          incomingQuantity: stockUpdate.newIncoming,
          unitCost: stockUpdate.unitCost,
          inventoryValue: stockUpdate.inventoryValue,
          ledgerSynced: true,
          lastUpdated: now,
          updatedAt: now
        });

        transaction.set(canonicalRef, { id: canonicalId, ...stockPayload }, { merge: true });

        // Synchronize any existing legacy stock docs so no stale 0 or old balance persists
        const existingRefs = legacyRefsByProductId[stockUpdate.productId] || [];
        for (const legacy of existingRefs) {
          if (legacy.id !== canonicalId) {
            transaction.set(legacy.ref, { id: legacy.id, ...stockPayload }, { merge: true });
          }
        }
      }

      for (const movement of transition.movements) {
        const movementRef = doc(collection(db, 'stockMovements'));
        transaction.set(movementRef, cleanObject({
          id: movementRef.id,
          ...movement,
          materialId: movement.productId,
          materialName: movement.productName,
          warehouseId: MAIN_WAREHOUSE_PROJECT_ID,
          createdAt: now,
          updatedAt: now
        }));
      }

      transaction.update(poRef, cleanObject({
        items: transition.updatedPoItems,
        status: transition.newPoStatus,
        updatedAt: now
      }));

      transaction.set(deterministicReceiptRef, cleanObject({
        receiptId: deterministicReceiptRef.id,
        shopId,
        poId,
        poNumber: poData.poNumber,
        poStatus: transition.newPoStatus,
        supplierId: poData.vendorId,
        items: transition.receiptLineItems,
        receivingNotes: receivingNotes?.trim() || '',
        receivedByUid: user?.uid || auth.currentUser?.uid || 'system',
        receivedByName: user?.name || user?.email || 'System User',
        receivedAt: now,
        createdAt: now
      }));

      // Write audit log inside the same atomic transaction
      const auditRef = doc(collection(db, 'auditLogEvents'));
      transaction.set(auditRef, cleanObject({
        eventId: auditRef.id,
        shopId,
        eventType: transition.allFullyReceived ? 'FULL_DELIVERY' : 'PARTIAL_DELIVERY',
        entityType: 'PURCHASE_ORDER',
        entityId: poId,
        description: `Goods received against PO ${poData.poNumber}. Status: ${transition.allFullyReceived ? 'Fully Received' : 'Partially Received'}`,
        performedBy: user?.uid || auth.currentUser?.uid || 'system',
        performedByName: user?.name || user?.email || 'System User',
        timestamp: now,
        metadata: {
          receiptId: deterministicReceiptRef.id,
          poStatus: transition.newPoStatus,
          itemsReceived: transition.stockUpdates.map(s => ({ productId: s.productId, qty: s.newlyReceived }))
        }
      }));

      return {
        receiptId: deterministicReceiptRef.id,
        poNumber: poData.poNumber,
        poStatus: transition.newPoStatus,
        allFullyReceived: transition.allFullyReceived,
        idempotentHit: false
      };
    });

    // Dispatch notifications strictly outside the transaction to avoid duplicate alerts on retries
    if (!txResult.idempotentHit) {
      notifyInventoryUpdated(shopId);
      try {
        await NotificationService.notifyShopUsers(
          shopId,
          txResult.allFullyReceived ? 'Purchase Order Fully Received' : 'Partial Delivery Recorded',
          `PO ${txResult.poNumber} has been ${txResult.allFullyReceived ? 'fully received into stock' : 'partially received'}.`,
          'SUCCESS',
          'PURCHASE_ORDER',
          poId
        );
      } catch (notifErr) {
        console.warn('Non-blocking notification dispatch warning after GRN:', notifErr);
      }
    }

    return txResult;
  }
};

export const AuditService = {
  subscribe: (shopId: string, callback: (events: AuditLogEvent[]) => void) => {
    const q = shopId ? query(collection(db, 'auditLogEvents'), where('shopId', '==', shopId)) : collection(db, 'auditLogEvents');
    return onSnapshot(q, (snapshot) => {
      const list = snapshot.docs.map(d => ({ eventId: d.id, ...d.data() } as AuditLogEvent));
      list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
      callback(list);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'auditLogEvents'));
  },
  logEvent: async (
    shopId: string,
    eventType: string,
    entityType: string,
    entityId: string,
    description: string,
    user?: any,
    metadata?: any
  ) => {
    if (!shopId) return;
    try {
      const now = new Date().toISOString();
      const eventRef = doc(collection(db, 'auditLogEvents'));
      await setDoc(eventRef, cleanObject({
        eventId: eventRef.id,
        shopId,
        eventType,
        entityType,
        entityId,
        description,
        performedBy: user?.uid || auth.currentUser?.uid || 'system',
        performedByName: user?.name || user?.email || 'System User',
        timestamp: now,
        metadata: metadata || {}
      }));
    } catch (err) {
      console.error("Failed to write audit log event:", err);
    }
  }
};

export const NotificationService = {
  subscribe: (userId: string, callback: (notifications: ShopNotification[]) => void) => {
    if (!userId) {
      callback([]);
      return () => {};
    }
    const q = query(collection(db, 'notifications'), where('userId', '==', userId));
    return onSnapshot(q, (snapshot) => {
      const list = snapshot.docs.map(d => ({ notificationId: d.id, ...d.data() } as ShopNotification));
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      callback(list);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'notifications'));
  },
  notifyShopUsers: async (
    shopId: string,
    title: string,
    message: string,
    type: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR' = 'INFO',
    entityType?: string,
    entityId?: string
  ) => {
    if (!shopId) return;
    try {
      const usersQuery = query(collection(db, 'users'), where('shopId', '==', shopId));
      const usersSnap = await getDocs(usersQuery);
      const now = new Date().toISOString();

      const batch = writeBatch(db);
      usersSnap.forEach(userDoc => {
        const uData = userDoc.data();
        const notifRef = doc(collection(db, 'notifications'));
        batch.set(notifRef, cleanObject({
          notificationId: notifRef.id,
          shopId,
          userId: uData.uid,
          title,
          message,
          type,
          entityType: entityType || '',
          entityId: entityId || '',
          read: false,
          createdAt: now
        }));
      });
      await batch.commit();
    } catch (err) {
      console.error("Failed to dispatch shop notifications:", err);
    }
  },
  markAsRead: async (notificationId: string) => {
    try {
      await updateDoc(doc(db, 'notifications', notificationId), { read: true });
    } catch (err) {
      console.error("Failed to mark notification as read:", err);
    }
  },
  markAllAsRead: async (userId: string) => {
    try {
      const q = query(collection(db, 'notifications'), where('userId', '==', userId), where('read', '==', false));
      const snap = await getDocs(q);
      const batch = writeBatch(db);
      snap.forEach(d => {
        batch.update(d.ref, { read: true });
      });
      await batch.commit();
    } catch (err) {
      console.error("Failed to mark all notifications as read:", err);
    }
  }
};





export const SalesBillingService = {
  subscribeInvoices: (shopId: string, callback: (invoices: SalesInvoice[]) => void) => {
    const cleanShopId = shopId?.trim();
    if (!cleanShopId) {
      callback([]);
      return () => {};
    }
    const q = query(collection(db, 'salesInvoices'), where('shopId', '==', cleanShopId));
    return onSnapshot(q, (snapshot) => {
      const list = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as SalesInvoice));
      callback(list.sort((a, b) => (new Date(b.createdAt || b.invoiceDate || 0).getTime() || 0) - (new Date(a.createdAt || a.invoiceDate || 0).getTime() || 0)));
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'salesInvoices'));
  },

  subscribeReturns: (shopId: string, callback: (returns: SalesReturn[]) => void) => {
    const cleanShopId = shopId?.trim();
    if (!cleanShopId) {
      callback([]);
      return () => {};
    }
    const q = query(collection(db, 'salesReturns'), where('shopId', '==', cleanShopId));
    return onSnapshot(q, (snapshot) => {
      const list = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as SalesReturn));
      callback(list.sort((a, b) => (new Date(b.createdAt || b.returnDate || 0).getTime() || 0) - (new Date(a.createdAt || a.returnDate || 0).getTime() || 0)));
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'salesReturns'));
  },

  generateInvoiceNumber: async (shopId: string): Promise<string> => {
    if (!shopId) return `INV-${new Date().getFullYear()}-00001`;
    const cleanShopId = shopId.trim();
    const year = new Date().getFullYear();
    const counterRef = doc(db, 'shopCounters', `${cleanShopId}_INV_${year}`);
    try {
      const snap = await getDoc(counterRef);
      if (snap.exists()) {
        const count = (safeNum(snap.data()?.currentCount ?? snap.data()?.count) || 0) + 1;
        return `INV-${year}-${String(count).padStart(5, '0')}`;
      }
      const invSnap = await getDocs(query(collection(db, 'salesInvoices'), where('shopId', '==', cleanShopId)));
      const count = (invSnap.size || 0) + 1;
      return `INV-${year}-${String(count).padStart(5, '0')}`;
    } catch {
      return `INV-${year}-00001`;
    }
  },

  finalizeInvoice: async (invoiceData: Omit<SalesInvoice, 'id' | 'invoiceNumber' | 'createdAt' | 'finalizedAt'>, user: any): Promise<SalesInvoice> => {
    const cleanShopId = invoiceData.shopId?.trim();
    if (!cleanShopId) throw new Error("Shop ID is required for billing.");
    const shopId = cleanShopId;

    const year = new Date().getFullYear();
    const cleanIdemKey = invoiceData.idempotencyKey?.trim();
    const invoiceRef = cleanIdemKey
      ? doc(db, 'salesInvoices', `${cleanShopId}_${cleanIdemKey}`)
      : doc(collection(db, 'salesInvoices'));
    const counterRef = doc(db, 'shopCounters', `${cleanShopId}_INV_${year}`);
    const now = new Date().toISOString();

    let initialSeedCount = 1;
    try {
      const preCounterSnap = await getDoc(counterRef);
      if (preCounterSnap.exists()) {
        initialSeedCount = (safeNum(preCounterSnap.data()?.currentCount ?? preCounterSnap.data()?.count) || 0) + 1;
      } else {
        const invSnap = await getDocs(query(collection(db, 'salesInvoices'), where('shopId', '==', cleanShopId)));
        initialSeedCount = (invSnap.size || 0) + 1;
      }
    } catch {
      initialSeedCount = 1;
    }

    const uniqueProductIds = Array.from(new Set(invoiceData.lineItems.map(i => i.productId).filter(Boolean)));
    const chunks: string[][] = [];
    for (let i = 0; i < uniqueProductIds.length; i += 10) {
      chunks.push(uniqueProductIds.slice(i, i + 10));
    }

    // Pre-discover any legacy/random-ID stock docs and movements for cart products so
    // POS checkout evaluates the EXACT same authoritative stock sources as Inventory UI,
    // while locking every candidate + discovered stock ref inside runTransaction.
    const [discoveredStockBatches, discoveredMovementBatches, preTxPos, preTxGrns] = await Promise.all([
      Promise.all(chunks.map(chunk => fetchCollectionWithShopFallback<Stock>('stocks', shopId, chunk).catch(() => [] as Stock[]))),
      Promise.all(chunks.map(chunk => fetchCollectionWithShopFallback<StockMovement>('stockMovements', shopId, chunk).catch(() => [] as StockMovement[]))),
      fetchCollectionWithShopFallback<PurchaseOrder>('purchaseOrders', shopId).catch(() => [] as PurchaseOrder[]),
      fetchCollectionWithShopFallback<GRN>('grns', shopId).catch(() => [] as GRN[])
    ]);

    const discoveredStockIdsByProduct: Record<string, string[]> = {};
    discoveredStockBatches.flat().forEach(s => {
      if ((s as any).isDeleted || !s.productId || !matchesShopScope((s as any).shopId, shopId)) return;
      if (!discoveredStockIdsByProduct[s.productId]) discoveredStockIdsByProduct[s.productId] = [];
      discoveredStockIdsByProduct[s.productId].push(s.id);
    });
    const scopedMovements = filterTenantScoped(discoveredMovementBatches.flat() as any[], shopId) as StockMovement[];
    const scopedPos = filterTenantScoped(preTxPos as any[], shopId) as PurchaseOrder[];
    const scopedGrns = filterTenantScoped(preTxGrns as any[], shopId) as GRN[];

    const finalized = await runTransaction(db, async (transaction) => {
      // --- READ PHASE ---
      if (cleanIdemKey) {
        const existingInvSnap = await transaction.get(invoiceRef);
        if (existingInvSnap.exists()) {
          return existingInvSnap.data() as SalesInvoice;
        }
      }

      // Read atomic sequence counter for this shop & financial year inside transaction
      const counterSnap = await transaction.get(counterRef);
      let nextCount = 1;
      if (counterSnap.exists()) {
        nextCount = (safeNum(counterSnap.data()?.currentCount ?? counterSnap.data()?.count) || 0) + 1;
      } else {
        nextCount = initialSeedCount;
      }
      const invoiceNumber = `INV-${year}-${String(nextCount).padStart(5, '0')}`;

      const productsMap: Record<string, Product> = {};
      const existingStocksByProductId: Record<string, Partial<Stock> & { incomingQuantity?: number } | undefined> = {};
      const legacyRefsByProductId: Record<string, Array<{ id: string; ref: any }>> = {};

      for (const pid of uniqueProductIds) {
        const productSnap = await transaction.get(doc(db, 'products', pid));
        if (productSnap.exists()) {
          productsMap[pid] = { id: productSnap.id, ...productSnap.data() } as Product;
        }

        const candidateIds = Array.from(new Set([
          ...getCandidateStockDocIds(shopId, pid, MAIN_WAREHOUSE_PROJECT_ID),
          ...(discoveredStockIdsByProduct[pid] || [])
        ]));
        const refs = candidateIds.map(id => doc(db, 'stocks', id));
        const snaps = await Promise.all(refs.map(r => transaction.get(r)));

        const matchedStocks: Stock[] = [];
        const matchedRefs: Array<{ id: string; ref: any }> = [];
        snaps.forEach((snap, idx) => {
          if (snap.exists()) {
            const data = snap.data() as any;
            if (!data.isDeleted && matchesShopScope(data.shopId, shopId)) {
              matchedStocks.push({ id: snap.id, ...data } as Stock);
              matchedRefs.push({ id: snap.id, ref: refs[idx] });
            }
          }
        });

        if (!productSnap.exists() && matchedStocks.length === 0) {
          const itemLabel = invoiceData.lineItems.find(i => i.productId === pid)?.productName || pid;
          throw new Error(`Product ${itemLabel} not found.`);
        }

        const prod = productsMap[pid];
        const stockInfo = calculateStockForProduct(
          pid,
          MAIN_WAREHOUSE_PROJECT_ID,
          scopedMovements,
          scopedPos,
          scopedGrns,
          [],
          prod?.purchasePrice || prod?.unitPrice || 0,
          matchedStocks,
          shopId
        );

        existingStocksByProductId[pid] = {
          id: getCanonicalStockDocId(shopId, pid, MAIN_WAREHOUSE_PROJECT_ID),
          productId: pid,
          projectId: MAIN_WAREHOUSE_PROJECT_ID,
          physicalStock: stockInfo.currentStock,
          reservedStock: stockInfo.reservedStock,
          availableStock: stockInfo.availableStock,
          incomingQuantity: stockInfo.incomingQuantity,
          unitCost: stockInfo.unitCost
        };
        legacyRefsByProductId[pid] = matchedRefs;
      }

      // Deterministic validation & deduction calculation using unified SSOT stock state
      const transition = computeSalesDeductionTransition({
        shopId,
        lineItems: invoiceData.lineItems,
        productsMap,
        existingStocksByProductId,
        invoiceNumber,
        invoiceId: invoiceRef.id,
        user
      });

      // --- WRITE PHASE ---
      const movementIdByProduct = new Map<string, string>();
      for (const movement of transition.movements) {
        const movementRef = doc(collection(db, 'stockMovements'));
        movementIdByProduct.set(movement.productId, movementRef.id);
        transaction.set(movementRef, cleanObject({
          id: movementRef.id,
          ...movement,
          materialId: movement.productId,
          materialName: movement.productName,
          warehouseId: MAIN_WAREHOUSE_PROJECT_ID,
          createdAt: now,
          updatedAt: now
        }));
      }

      for (const stockUpdate of transition.stockUpdates) {
        const canonicalId = getCanonicalStockDocId(shopId, stockUpdate.productId, MAIN_WAREHOUSE_PROJECT_ID);
        const canonicalRef = doc(db, 'stocks', canonicalId);
        const incomingQty = existingStocksByProductId[stockUpdate.productId]?.incomingQuantity ?? 0;
        const stockPayload = cleanObject({
          shopId,
          projectId: MAIN_WAREHOUSE_PROJECT_ID,
          warehouseId: MAIN_WAREHOUSE_PROJECT_ID,
          productId: stockUpdate.productId,
          productName: stockUpdate.productName,
          sku: stockUpdate.sku,
          uom: stockUpdate.uom,
          quantity: stockUpdate.stockAfter,
          physicalStock: stockUpdate.stockAfter,
          reservedStock: stockUpdate.reservedStock,
          availableStock: stockUpdate.availableStock,
          incomingQuantity: incomingQty,
          unitCost: stockUpdate.unitCost,
          inventoryValue: stockUpdate.inventoryValue,
          ledgerSynced: true,
          lastUpdated: now,
          updatedAt: now
        });

        transaction.set(canonicalRef, { id: canonicalId, ...stockPayload }, { merge: true });
        for (const legacy of (legacyRefsByProductId[stockUpdate.productId] || [])) {
          if (legacy.id !== canonicalId) {
            transaction.set(legacy.ref, { id: legacy.id, ...stockPayload }, { merge: true });
          }
        }
      }

      const processedLineItems: SalesInvoiceLineItem[] = transition.processedLineItems.map(li => ({
        ...li,
        movementId: movementIdByProduct.get(li.productId) || li.movementId
      }));

      const finalInvoice: SalesInvoice = {
        id: invoiceRef.id,
        shopId: cleanShopId,
        invoiceNumber,
        invoiceDate: invoiceData.invoiceDate || now,
        customerName: invoiceData.customerName || 'Walk-in Customer',
        customerMobile: invoiceData.customerMobile || '',
        customerAddress: invoiceData.customerAddress || '',
        cashierId: user?.uid || 'system',
        cashierName: user?.name || user?.email || 'Cashier',
        paymentMode: invoiceData.paymentMode,
        paymentStatus: invoiceData.paymentStatus,
        invoiceStatus: 'FINALIZED',
        lineItems: processedLineItems,
        subtotal: invoiceData.subtotal,
        totalDiscount: invoiceData.totalDiscount,
        taxableAmount: invoiceData.taxableAmount,
        cgstAmount: invoiceData.cgstAmount,
        sgstAmount: invoiceData.sgstAmount,
        igstAmount: invoiceData.igstAmount,
        totalTax: invoiceData.totalTax,
        additionalCharges: invoiceData.additionalCharges,
        roundOff: invoiceData.roundOff,
        grandTotal: invoiceData.grandTotal,
        amountPaid: invoiceData.amountPaid,
        balanceDue: invoiceData.balanceDue,
        ...(cleanIdemKey ? { idempotencyKey: cleanIdemKey } : {}),
        createdAt: now,
        finalizedAt: now
      };

      // Atomically persist sequence counter alongside invoice
      transaction.set(counterRef, {
        id: counterRef.id,
        shopId: cleanShopId,
        sequenceType: 'INVOICE',
        year,
        currentCount: nextCount,
        lastInvoiceNumber: invoiceNumber,
        updatedAt: now
      }, { merge: true });

      transaction.set(invoiceRef, cleanObject(finalInvoice));

      // Audit Log
      const auditRef = doc(collection(db, 'auditLogs'));
      transaction.set(auditRef, cleanObject({
        id: auditRef.id,
        shopId,
        action: 'SALES_INVOICE_CREATED',
        entityType: 'SalesInvoice',
        entityId: invoiceRef.id,
        description: `Generated Invoice ${invoiceNumber} for ₹${invoiceData.grandTotal}`,
        performedBy: user?.uid || 'system',
        performedByName: user?.name || user?.email || 'Cashier',
        timestamp: now
      }));

      return finalInvoice;
    });

    notifyInventoryUpdated(shopId);
    return finalized;
  },

  processReturn: async (returnPayload: Omit<SalesReturn, 'id' | 'createdAt'>, user: any): Promise<SalesReturn> => {
    const cleanShopId = String(returnPayload.shopId || '').trim();
    if (!cleanShopId) throw new Error('Shop ID is required to process a sales return.');
    const sourceType: 'INVOICE' | 'MANUAL' = returnPayload.sourceType || (returnPayload.invoiceId ? 'INVOICE' : 'MANUAL');

    const selectedItems = (returnPayload.returnedItems || []).filter((i) => safeNum(i.quantity) > 0);
    if (selectedItems.length === 0) {
      throw new Error('Select at least one returned product with quantity greater than 0.');
    }

    const year = new Date().getFullYear();
    const cleanIdemKey = returnPayload.idempotencyKey?.trim();
    const returnRef = cleanIdemKey
      ? doc(db, 'salesReturns', `${cleanShopId}_${cleanIdemKey}`)
      : doc(collection(db, 'salesReturns'));
    const counterRef = doc(db, 'shopCounters', `${cleanShopId}_SR_${year}`);
    const now = new Date().toISOString();

    const uniqueProductIds = Array.from(new Set(selectedItems.map((i) => i.productId).filter(Boolean)));
    const pidChunks: string[][] = [];
    for (let i = 0; i < uniqueProductIds.length; i += 10) {
      pidChunks.push(uniqueProductIds.slice(i, i + 10));
    }

    const [existingReturns, discoveredStockBatches, preCounterSnap] = await Promise.all([
      fetchCollectionWithShopFallback<SalesReturn>('salesReturns', cleanShopId).catch(() => [] as SalesReturn[]),
      Promise.all(pidChunks.map((c) => fetchCollectionWithShopFallback<Stock>('stocks', cleanShopId, c).catch(() => [] as Stock[]))),
      getDoc(counterRef).catch(() => null)
    ]);

    const initialSeedCount =
      preCounterSnap && preCounterSnap.exists()
        ? (safeNum(preCounterSnap.data()?.currentCount ?? preCounterSnap.data()?.count) || 0) + 1
        : (existingReturns.length || 0) + 1;

    const discoveredStockIdsByProduct: Record<string, string[]> = {};
    discoveredStockBatches.flat().forEach((s) => {
      if ((s as any).isDeleted || !s.productId || !matchesShopScope((s as any).shopId, cleanShopId)) return;
      if (!discoveredStockIdsByProduct[s.productId]) discoveredStockIdsByProduct[s.productId] = [];
      discoveredStockIdsByProduct[s.productId].push(s.id);
    });

    const processedReturn = await runTransaction(db, async (transaction) => {
      // --- READ PHASE ---
      if (cleanIdemKey) {
        const existingRetSnap = await transaction.get(returnRef);
        if (existingRetSnap.exists()) {
          return existingRetSnap.data() as SalesReturn;
        }
      }

      const counterSnap = await transaction.get(counterRef);
      const nextCount = counterSnap.exists()
        ? (safeNum(counterSnap.data()?.currentCount ?? counterSnap.data()?.count) || 0) + 1
        : initialSeedCount;
      const returnNumber = `RET-${year}-${String(nextCount).padStart(5, '0')}`;

      let invoice: SalesInvoice | null = null;
      if (sourceType === 'INVOICE') {
        if (!returnPayload.invoiceId) {
          throw new Error('Original invoice ID is required.');
        }
        const invoiceRef = doc(db, 'salesInvoices', returnPayload.invoiceId);
        const invoiceSnap = await transaction.get(invoiceRef);
        if (!invoiceSnap.exists()) {
          throw new Error('Original invoice not found.');
        }
        invoice = { id: invoiceSnap.id, ...invoiceSnap.data() } as SalesInvoice;
        if (!matchesShopScope(invoice.shopId, cleanShopId)) {
          throw new Error('Original invoice belongs to another shop.');
        }
        if (invoice.invoiceStatus === 'CANCELLED') {
          throw new Error('Cancelled invoices cannot accept sales returns.');
        }
      }

      const productsMap: Record<string, Product> = {};
      const stockReadsByProduct: Record<string, { refs: any[]; snaps: any[] }> = {};

      for (const pid of uniqueProductIds) {
        const productSnap = await transaction.get(doc(db, 'products', pid));
        if (productSnap.exists()) {
          productsMap[pid] = { id: productSnap.id, ...productSnap.data() } as Product;
        }
        const candidateIds = Array.from(new Set([
          ...getCandidateStockDocIds(cleanShopId, pid, MAIN_WAREHOUSE_PROJECT_ID),
          ...(discoveredStockIdsByProduct[pid] || [])
        ]));
        const refs = candidateIds.map((id) => doc(db, 'stocks', id));
        const snaps = await Promise.all(refs.map((r) => transaction.get(r)));
        stockReadsByProduct[pid] = { refs, snaps };
      }

      // Enforce cumulative sold-minus-returned cap when linked to an invoice
      if (invoice) {
        const eligible = getEligibleSalesReturnItems({
          invoice,
          existingSalesReturns: existingReturns,
          products: Object.values(productsMap)
        });
        const eligibleByPid = new Map(eligible.map((e) => [e.productId, e]));
        for (const item of selectedItems) {
          const elig = eligibleByPid.get(item.productId);
          if (!elig) {
            throw new Error(`${item.productName} is not a sold line item on invoice ${invoice.invoiceNumber}.`);
          }
          if (safeNum(item.quantity) > elig.availableReturnQty) {
            throw new Error(
              `${item.productName}: Cannot return ${item.quantity} — only ${elig.availableReturnQty} unit(s) remain eligible on invoice ${invoice.invoiceNumber}.`
            );
          }
        }
      }

      // --- WRITE PHASE ---
      let totalRefundAmount = 0;
      const normalizedReturnedItems: SalesReturn['returnedItems'] = [];

      for (const item of selectedItems) {
        const returnQty = safeNum(item.quantity);
        const unitPrice = roundMoney(safeNum(item.unitPrice));
        const refundAmount = roundMoney(safeNum(item.refundAmount) > 0 ? safeNum(item.refundAmount) : returnQty * unitPrice);
        totalRefundAmount = roundMoney(totalRefundAmount + refundAmount);

        const product = productsMap[item.productId];
        const identity = resolveProductIdentity(item.productId, product ? [product] : [], {
          productName: item.productName,
          sku: item.sku,
          uom: item.uom,
          unitPrice
        });

        const { refs, snaps } = stockReadsByProduct[item.productId];
        const matchedStocks: Stock[] = [];
        const matchedRefs: Array<{ id: string; ref: any }> = [];
        snaps.forEach((snap: any, idx: number) => {
          if (snap.exists() && matchesShopScope(snap.data()?.shopId, cleanShopId)) {
            matchedStocks.push({ id: snap.id, ...snap.data() } as Stock);
            matchedRefs.push({ id: snap.id, ref: refs[idx] });
          }
        });

        const existingStock = resolveAuthoritativeStockRecord(
          item.productId,
          MAIN_WAREHOUSE_PROJECT_ID,
          matchedStocks,
          cleanShopId
        );
        const currentQty = existingStock
          ? safeNum(existingStock.physicalStock ?? (existingStock as any).quantity ?? 0)
          : 0;
        const currentReserved = existingStock ? safeNum(existingStock.reservedStock ?? 0) : 0;

        if (item.condition === 'RESELLABLE') {
          const newQty = Math.round((currentQty + returnQty + Number.EPSILON) * 1000) / 1000;
          const canonicalId = getCanonicalStockDocId(cleanShopId, item.productId, MAIN_WAREHOUSE_PROJECT_ID);
          const canonicalRef = doc(db, 'stocks', canonicalId);

          const stockPayload = cleanObject({
            shopId: cleanShopId,
            projectId: MAIN_WAREHOUSE_PROJECT_ID,
            warehouseId: MAIN_WAREHOUSE_PROJECT_ID,
            productId: item.productId,
            productName: identity.productName,
            sku: identity.sku,
            uom: identity.uom,
            quantity: newQty,
            physicalStock: newQty,
            reservedStock: currentReserved,
            availableStock: Math.max(0, newQty - currentReserved),
            lastUpdated: now,
            updatedAt: now
          });

          transaction.set(canonicalRef, { id: canonicalId, ...stockPayload }, { merge: true });
          for (const legacy of matchedRefs) {
            if (legacy.id !== canonicalId) {
              transaction.set(legacy.ref, { id: legacy.id, ...stockPayload }, { merge: true });
            }
          }

          const movementRef = doc(collection(db, 'stockMovements'));
          transaction.set(
            movementRef,
            cleanObject({
              id: movementRef.id,
              shopId: cleanShopId,
              productId: item.productId,
              materialId: item.productId,
              productName: identity.productName,
              materialName: identity.productName,
              sku: identity.sku || 'UNKNOWN',
              uom: identity.uom,
              projectId: MAIN_WAREHOUSE_PROJECT_ID,
              warehouseId: MAIN_WAREHOUSE_PROJECT_ID,
              projectName: 'Main Store',
              type: MovementType.RETURN_IN,
              quantity: returnQty,
              previousQuantity: currentQty,
              newQuantity: newQty,
              currentStock: newQty,
              reason: `Sales Return (${returnNumber}) — ${invoice ? `Invoice ${invoice.invoiceNumber}` : `Manual Return`}`,
              referenceType: 'SALES_RETURN',
              referenceId: returnRef.id,
              referenceNumber: returnNumber,
              unitCost: unitPrice,
              userId: user?.uid || 'system',
              userName: user?.name || user?.email || 'Staff',
              createdAt: now,
              updatedAt: now
            })
          );
        } else {
          // Non-resellable (DAMAGED / OTHER): keep physical sellable stock unchanged while recording an auditable ledger entry
          const movementRef = doc(collection(db, 'stockMovements'));
          transaction.set(
            movementRef,
            cleanObject({
              id: movementRef.id,
              shopId: cleanShopId,
              productId: item.productId,
              materialId: item.productId,
              productName: identity.productName,
              materialName: identity.productName,
              sku: identity.sku || 'UNKNOWN',
              uom: identity.uom,
              projectId: MAIN_WAREHOUSE_PROJECT_ID,
              warehouseId: MAIN_WAREHOUSE_PROJECT_ID,
              projectName: 'Main Store',
              type: MovementType.DAMAGED_RETURN,
              quantity: 0,
              previousQuantity: currentQty,
              newQuantity: currentQty,
              currentStock: currentQty,
              reason: `Sales Return (${returnNumber}, ${item.condition}: ${returnQty} ${identity.uom} not restocked) — ${invoice ? `Invoice ${invoice.invoiceNumber}` : 'Manual Return'}`,
              referenceType: 'SALES_RETURN',
              referenceId: returnRef.id,
              referenceNumber: returnNumber,
              unitCost: unitPrice,
              userId: user?.uid || 'system',
              userName: user?.name || user?.email || 'Staff',
              createdAt: now,
              updatedAt: now
            })
          );
        }

        normalizedReturnedItems.push({
          ...item,
          productName: identity.productName,
          sku: identity.sku || item.sku,
          uom: identity.uom || item.uom,
          quantity: returnQty,
          unitPrice,
          refundAmount
        });
      }

      const finalReturn: SalesReturn = {
        id: returnRef.id,
        shopId: cleanShopId,
        returnNumber,
        sourceType,
        invoiceId: invoice ? invoice.id : (returnPayload.invoiceId || ''),
        invoiceNumber: invoice ? invoice.invoiceNumber : (returnPayload.invoiceNumber || ''),
        customerName: returnPayload.customerName || invoice?.customerName || 'Walk-in Customer',
        customerMobile: returnPayload.customerMobile || invoice?.customerMobile || '',
        returnDate: returnPayload.returnDate || now,
        reason: returnPayload.reason,
        reasonCategory: returnPayload.reasonCategory || returnPayload.reason,
        remarks: returnPayload.remarks || '',
        condition: returnPayload.condition,
        returnedItems: normalizedReturnedItems,
        totalRefundAmount: returnPayload.totalRefundAmount > 0 ? roundMoney(returnPayload.totalRefundAmount) : totalRefundAmount,
        status: 'COMPLETED',
        refundStatus: returnPayload.refundStatus || (returnPayload.refundMode === 'Credit Note' ? 'CREDIT_NOTE' : 'REFUNDED'),
        refundMode: returnPayload.refundMode || 'Cash',
        idempotencyKey: cleanIdemKey,
        processedBy: user?.name || user?.email || returnPayload.processedBy || 'Staff',
        processedByUid: user?.uid || returnPayload.processedByUid || 'system',
        createdAt: now
      };

      transaction.set(counterRef, {
        shopId: cleanShopId,
        prefix: 'RET',
        year,
        currentCount: nextCount,
        updatedAt: now
      }, { merge: true });

      transaction.set(returnRef, cleanObject(finalReturn));
      return finalReturn;
    });

    notifyInventoryUpdated(cleanShopId);

    await AuditService.logEvent(
      cleanShopId,
      'SALES_RETURN_CREATED',
      'SalesReturn',
      processedReturn.id,
      `Processed Sales Return ${processedReturn.returnNumber} (${processedReturn.invoiceNumber ? `Inv ${processedReturn.invoiceNumber}` : 'Manual'}, Refund ₹${processedReturn.totalRefundAmount.toFixed(2)})`,
      user,
      {
        returnNumber: processedReturn.returnNumber,
        invoiceNumber: processedReturn.invoiceNumber,
        sourceType: processedReturn.sourceType,
        refundStatus: processedReturn.refundStatus
      }
    ).catch(() => {});

    return processedReturn;
  },

  cancelInvoice: async (invoiceId: string, reason: string, user: any): Promise<void> => {
    const now = new Date().toISOString();
    return await runTransaction(db, async (transaction) => {
      const invoiceRef = doc(db, 'salesInvoices', invoiceId);
      const invoiceSnap = await transaction.get(invoiceRef);
      if (!invoiceSnap.exists()) throw new Error("Invoice not found.");
      const invoice = invoiceSnap.data() as SalesInvoice;

      if (invoice.invoiceStatus === 'CANCELLED') {
        throw new Error("Invoice is already cancelled.");
      }

      const reads = await Promise.all(
        invoice.lineItems.map(async item => {
          const candidateIds = getCandidateStockDocIds(invoice.shopId, item.productId, MAIN_WAREHOUSE_PROJECT_ID);
          const refs = candidateIds.map(id => doc(db, 'stocks', id));
          const snaps = await Promise.all(refs.map(r => transaction.get(r)));
          const productSnap = await transaction.get(doc(db, 'products', item.productId));
          return { item, refs, snaps, productSnap };
        })
      );

      for (const { item, refs, snaps, productSnap } of reads) {
        const product = productSnap.exists() ? ({ id: productSnap.id, ...productSnap.data() } as Product) : undefined;
        const identity = resolveProductIdentity(item.productId, product ? [product] : [], item);

        const matchedStocks: Stock[] = [];
        const matchedRefs: Array<{ id: string; ref: any }> = [];
        snaps.forEach((snap, idx) => {
          if (snap.exists() && matchesShopScope(snap.data()?.shopId, invoice.shopId)) {
            matchedStocks.push({ id: snap.id, ...snap.data() } as Stock);
            matchedRefs.push({ id: snap.id, ref: refs[idx] });
          }
        });

        const existingStock = resolveAuthoritativeStockRecord(item.productId, MAIN_WAREHOUSE_PROJECT_ID, matchedStocks, invoice.shopId);
        const currentQty = existingStock ? safeNum(existingStock.physicalStock ?? (existingStock as any).quantity ?? 0) : 0;
        const currentReserved = existingStock ? safeNum(existingStock.reservedStock ?? 0) : 0;
        const newQty = currentQty + safeNum(item.quantity);
        const canonicalId = getCanonicalStockDocId(invoice.shopId, item.productId, MAIN_WAREHOUSE_PROJECT_ID);
        const canonicalRef = doc(db, 'stocks', canonicalId);

        const stockPayload = cleanObject({
          shopId: invoice.shopId,
          projectId: MAIN_WAREHOUSE_PROJECT_ID,
          warehouseId: MAIN_WAREHOUSE_PROJECT_ID,
          productId: item.productId,
          productName: identity.productName,
          sku: identity.sku,
          uom: identity.uom,
          quantity: newQty,
          physicalStock: newQty,
          reservedStock: currentReserved,
          availableStock: Math.max(0, newQty - currentReserved),
          lastUpdated: now,
          updatedAt: now
        });

        transaction.set(canonicalRef, { id: canonicalId, ...stockPayload }, { merge: true });
        for (const legacy of matchedRefs) {
          if (legacy.id !== canonicalId) {
            transaction.set(legacy.ref, { id: legacy.id, ...stockPayload }, { merge: true });
          }
        }

        const movementRef = doc(collection(db, 'stockMovements'));
        transaction.set(movementRef, cleanObject({
          id: movementRef.id,
          shopId: invoice.shopId,
          productId: item.productId,
          productName: identity.productName,
          sku: identity.sku || 'UNKNOWN',
          uom: identity.uom,
          projectId: MAIN_WAREHOUSE_PROJECT_ID,
          projectName: 'Main Store',
          type: 'STOCK_IN',
          quantity: item.quantity,
          previousQuantity: currentQty,
          newQuantity: newQty,
          currentStock: newQty,
          reason: `Compensating stock restoration for cancelled invoice ${invoice.invoiceNumber}. Reason: ${reason}`,
          referenceType: 'SALES_INVOICE_CANCELLED',
          referenceId: invoiceId,
          referenceNumber: invoice.invoiceNumber,
          unitCost: item.unitSellingPrice,
          userId: user?.uid || 'system',
          userName: user?.name || 'Manager',
          createdAt: now,
          updatedAt: now
        }));
      }

      transaction.update(invoiceRef, {
        invoiceStatus: 'CANCELLED',
        cancelledAt: now,
        cancellationReason: reason
      });
    });
  }
};

export const InventoryReconciliationService = {
  /**
   * Non-destructive read-only preview of mismatched stock docs, unposted receipts,
   * missing projectId, and stale/generic productName entries for a shop.
   */
  previewReconciliation: async (shopId: string): Promise<ReconciliationPreviewReport> => {
    const [products, stocks, movements, pos, grns] = await Promise.all([
      fetchCollectionWithShopFallback<Product>('products', shopId),
      fetchCollectionWithShopFallback<Stock>('stocks', shopId),
      fetchCollectionWithShopFallback<StockMovement>('stockMovements', shopId),
      fetchCollectionWithShopFallback<PurchaseOrder>('purchaseOrders', shopId),
      fetchCollectionWithShopFallback<GRN>('grns', shopId)
    ]);

    return buildReconciliationPlan({
      shopId,
      products,
      stocks,
      movements,
      pos,
      grns
    });
  },

  /**
   * Safe, idempotent reconciliation utility. Defaults to dryRun=true (no writes).
   * Never deletes historical records or resets positive stock to zero.
   */
  applySafeReconciliation: async (
    shopId: string,
    options: { dryRun?: boolean; user?: any } = {}
  ): Promise<ReconciliationPreviewReport & { appliedCount: number }> => {
    const dryRun = options.dryRun !== false;
    const plan = await InventoryReconciliationService.previewReconciliation(shopId);

    if (dryRun || plan.actions.length === 0) {
      return { ...plan, dryRun, appliedCount: 0 };
    }

    const now = new Date().toISOString();
    const CHUNK_SIZE = 400;
    let appliedCount = 0;

    for (let i = 0; i < plan.actions.length; i += CHUNK_SIZE) {
      const chunk = plan.actions.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);

      for (const action of chunk) {
        const ref = doc(db, action.collection, action.docId);
        if (action.kind === 'CREATE_OR_UPDATE_STOCK') {
          batch.set(ref, cleanObject({ ...action.after, ledgerSynced: true, lastUpdated: now, updatedAt: now }), { merge: true });
        } else {
          batch.update(ref, cleanObject({ ...action.after, updatedAt: now }));
        }
        appliedCount++;
      }

      await batch.commit();
    }

    await AuditService.logEvent(
      shopId,
      'INVENTORY_RECONCILIATION',
      'INVENTORY',
      shopId,
      `Applied non-destructive stock reconciliation (${appliedCount} record update(s)).`,
      options.user,
      plan.summary
    );

    notifyInventoryUpdated(shopId);

    return {
      ...plan,
      dryRun: false,
      appliedCount
    };
  }
};
