import {
  Product,
  Stock,
  SalesRecord,
  SalesInvoice,
  SalesReturn,
  SupplierProductMapping,
  Supplier,
  PurchaseOrder,
  StockMovement,
  GRN,
  ReorderApprovalRecord,
  MAIN_WAREHOUSE_PROJECT_ID
} from '../types.js';
import {
  calculateStockForProduct,
  buildStockCalculationIndex,
  filterTenantScoped,
  isActiveCatalogProduct,
  getRetailReorderThreshold
} from '../utils/inventory.js';

export interface ReorderCalculationOptions {
  salesInvoices?: SalesInvoice[];
  salesReturns?: SalesReturn[];
  startDate?: string;
  endDate?: string;
  observationWindowDays?: number;
}

export interface ReorderRecommendation {
  productId: string;
  productName: string;
  sku: string;
  category: string;
  currentStock: number;
  incomingStock: number;
  effectiveStock: number;
  reorderThreshold: number;
  safetyStock: number;
  leadTimeDemand: number;
  reorderPoint: number;
  totalSold: number;
  importedSold: number;
  posSold: number;
  validSalesDays: number;
  observationWindowDays: number;
  hasSalesHistory: boolean;
  ads: number; // Average Daily Sales over observationWindowDays
  targetCoverageDays: number;
  targetStock: number;
  rawNeeded: number;
  packSize: number;
  moq: number;
  leadTimeDays: number;
  purchasePrice: number;
  recommendedQty: number;
  estimatedCost: number;
  preferredSupplier: {
    supplierId: string;
    supplierName: string;
    phone: string;
  } | null;
  mappingSource: 'EXPLICIT_MAPPING' | 'CATALOG_MATCH' | 'NONE';
  supplierProductCode?: string;
  mappedSupplierCount: number;
  purchaseCostConfigured: boolean;
  moqConfigured: boolean;
  leadTimeConfigured: boolean;
  status: 'NEEDS_REORDER' | 'AT_RISK' | 'SUFFICIENT_STOCK' | 'INSUFFICIENT_SALES_DATA';
  explanation: string;
}

export function formatAdsDisplay(ads: number): string {
  if (!Number.isFinite(ads) || ads <= 0) return '0.00';
  if (ads < 0.005) return ads.toFixed(3);
  return ads.toFixed(2);
}

const EXCLUDED_RETURN_STATUSES = new Set([
  'PENDING',
  'DRAFT',
  'REJECTED',
  'CANCELLED',
  'VOIDED'
]);

export function normalizeSupplierName(name?: string | null): string {
  if (!name) return '';
  return String(name).trim().toLowerCase().replace(/\s+/g, ' ');
}

export function isSupplierActive(supplier?: Partial<Supplier> | null): boolean {
  if (!supplier || (supplier as any).isDeleted) return false;
  return supplier.isActive !== false;
}

export function isMappingActive(mapping?: Partial<SupplierProductMapping> | null): boolean {
  if (!mapping || (mapping as any).isDeleted) return false;
  return mapping.isActive !== false;
}

function getSupplierIdValue(supplier: Partial<Supplier>): string {
  return String(supplier.supplierId || (supplier as any).id || '').trim();
}

export function extractDateKey(rawDate?: unknown): string {
  if (rawDate === undefined || rawDate === null || rawDate === '') return '';

  // Support Firestore Timestamp instances ({ toDate }) and serialized timestamps ({ seconds })
  if (typeof rawDate === 'object') {
    const obj = rawDate as any;
    if (typeof obj.toDate === 'function') {
      const d = obj.toDate();
      if (d instanceof Date && !Number.isNaN(d.getTime())) {
        return d.toISOString().substring(0, 10);
      }
      return '';
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      const d = new Date(obj.seconds * 1000);
      return Number.isNaN(d.getTime()) ? '' : d.toISOString().substring(0, 10);
    }
    if (rawDate instanceof Date) {
      return Number.isNaN(rawDate.getTime()) ? '' : rawDate.toISOString().substring(0, 10);
    }
    return '';
  }

  if (typeof rawDate === 'number') {
    if (!Number.isFinite(rawDate)) return '';
    const d = new Date(rawDate);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString().substring(0, 10);
  }

  const trimmed = String(rawDate).trim();
  if (!trimmed) return '';

  // ISO YYYY-MM-DD (validate actual calendar date)
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() === year &&
      check.getUTCMonth() === month - 1 &&
      check.getUTCDate() === day
    ) {
      return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    }
    return '';
  }

  // DD/MM/YYYY or DD-MM-YYYY (common in Indian exports)
  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() === year &&
      check.getUTCMonth() === month - 1 &&
      check.getUTCDate() === day
    ) {
      return check.toISOString().substring(0, 10);
    }
    return '';
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString().substring(0, 10);
}

export function diffCalendarDaysInclusive(startKey: string, endKey: string): number {
  if (!startKey || !endKey) return 0;
  const s = Date.parse(`${startKey}T00:00:00.000Z`);
  const e = Date.parse(`${endKey}T00:00:00.000Z`);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return 0;
  return Math.floor((e - s) / 86400000) + 1;
}

function isWithinDateRange(dateKey: string, startKey: string, endKey: string): boolean {
  if (!dateKey) return false;
  if (startKey && dateKey < startKey) return false;
  if (endKey && dateKey > endKey) return false;
  return true;
}

function parseNonNegativeFinite(raw: unknown): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'string' && raw.trim() === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

function parsePositiveFinite(raw: unknown): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'string' && raw.trim() === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num;
}

const AUTHORIZED_MAPPING_ROLES = new Set(['OWNER', 'MANAGER', 'ADMIN']);

export function isAuthorizedMappingManager(
  user?: { role?: string; shopId?: string } | null,
  targetShopId?: string
): boolean {
  const role = String(user?.role || '').trim().toUpperCase();
  if (!AUTHORIZED_MAPPING_ROLES.has(role)) return false;
  if (role === 'ADMIN') return true;
  const cleanTarget = String(targetShopId || '').trim();
  const userShop = String(user?.shopId || '').trim();
  if (cleanTarget && userShop && userShop !== cleanTarget) return false;
  return true;
}

export function assertAuthorizedMappingAccess(
  shopId: string,
  user?: { uid?: string; role?: string; shopId?: string } | null
): void {
  const cleanShop = String(shopId || '').trim();
  if (!cleanShop) {
    throw new Error('Shop ID is required.');
  }
  const role = String(user?.role || '').trim().toUpperCase();
  if (!AUTHORIZED_MAPPING_ROLES.has(role)) {
    throw new Error('Only authorized Owners or Managers can manage supplier-product mappings.');
  }
  const userShop = String(user?.shopId || '').trim();
  if (role !== 'ADMIN' && userShop && userShop !== cleanShop) {
    throw new Error('Cross-shop access denied: user does not belong to this shop.');
  }
}

export interface MappingValidationInput {
  supplierId: string;
  productId: string;
  supplierProductCode?: string | null;
  purchasePrice?: number | string | null;
  packSize?: number | string | null;
  minimumOrderQuantity?: number | string | null;
  leadTimeDays?: number | string | null;
  isPreferred?: boolean;
  isActive?: boolean;
}

export interface NormalizedMappingPayload {
  supplierId: string;
  productId: string;
  supplierProductCode: string;
  purchasePrice: number | null;
  packSize: number;
  minimumOrderQuantity: number | null;
  leadTimeDays: number | null;
  isPreferred: boolean;
  isActive: boolean;
}

export function validateAndNormalizeMappingInput(input: MappingValidationInput): NormalizedMappingPayload {
  const supplierId = String(input.supplierId || '').trim();
  const productId = String(input.productId || '').trim();
  if (!supplierId || !productId) {
    throw new Error('Supplier and Product are required.');
  }

  const packRaw = input.packSize;
  const packNum = packRaw === undefined || packRaw === null || String(packRaw).trim() === '' ? NaN : Number(packRaw);
  if (!Number.isFinite(packNum) || packNum <= 0) {
    throw new Error('Pack size must be greater than zero.');
  }

  let purchasePrice: number | null = null;
  if (input.purchasePrice !== undefined && input.purchasePrice !== null && String(input.purchasePrice).trim() !== '') {
    const pNum = Number(input.purchasePrice);
    if (!Number.isFinite(pNum) || pNum < 0) {
      throw new Error('Purchase cost cannot be negative.');
    }
    purchasePrice = pNum > 0 ? pNum : null;
  }

  let minimumOrderQuantity: number | null = null;
  if (
    input.minimumOrderQuantity !== undefined &&
    input.minimumOrderQuantity !== null &&
    String(input.minimumOrderQuantity).trim() !== ''
  ) {
    const moqNum = Number(input.minimumOrderQuantity);
    if (!Number.isFinite(moqNum) || moqNum < 0) {
      throw new Error('MOQ cannot be negative.');
    }
    minimumOrderQuantity = moqNum;
  }

  let leadTimeDays: number | null = null;
  if (input.leadTimeDays !== undefined && input.leadTimeDays !== null && String(input.leadTimeDays).trim() !== '') {
    const leadNum = Number(input.leadTimeDays);
    if (!Number.isFinite(leadNum) || leadNum < 0) {
      throw new Error('Lead time cannot be negative.');
    }
    leadTimeDays = leadNum;
  }

  const isActive = input.isActive !== false;
  const isPreferred = isActive ? Boolean(input.isPreferred) : false;

  return {
    supplierId,
    productId,
    supplierProductCode: String(input.supplierProductCode || '').trim(),
    purchasePrice,
    packSize: packNum,
    minimumOrderQuantity,
    leadTimeDays,
    isPreferred,
    isActive
  };
}

export function hasDuplicateActiveMapping(
  mappings: SupplierProductMapping[],
  shopId: string,
  supplierId: string,
  productId: string,
  excludeMappingId?: string
): boolean {
  return (mappings || []).some(
    m =>
      m.shopId === shopId &&
      m.supplierId === supplierId &&
      m.productId === productId &&
      isMappingActive(m) &&
      (!excludeMappingId || m.mappingId !== excludeMappingId)
  );
}

export function applySupplierMappingInMemory(
  existingMappings: SupplierProductMapping[],
  shopId: string,
  input: MappingValidationInput,
  user?: { uid?: string; role?: string; shopId?: string } | null,
  options?: {
    suppliers?: Supplier[];
    products?: Product[];
    mappingId?: string;
    now?: string;
  }
): { mapping: SupplierProductMapping; nextMappings: SupplierProductMapping[] } {
  assertAuthorizedMappingAccess(shopId, user);
  const normalized = validateAndNormalizeMappingInput(input);

  if (options?.suppliers) {
    const sup = options.suppliers.find(s => getSupplierIdValue(s) === normalized.supplierId);
    if (!sup || sup.shopId !== shopId) {
      throw new Error('Cross-shop access denied or supplier not found in this shop.');
    }
    if (!isSupplierActive(sup)) {
      throw new Error('Cannot map products to an inactive supplier.');
    }
  }

  if (options?.products) {
    const prod = options.products.find(p => p.id === normalized.productId);
    if (!prod || ((prod as any).shopId && (prod as any).shopId !== shopId)) {
      throw new Error('Cross-shop access denied or product not found in this shop.');
    }
    if (!isActiveCatalogProduct(prod)) {
      throw new Error('Cannot map an inactive or deleted product.');
    }
  }

  const targetMappingId = options?.mappingId;
  const existingTarget = targetMappingId
    ? existingMappings.find(m => m.mappingId === targetMappingId)
    : undefined;

  if (targetMappingId && existingTarget && existingTarget.shopId !== shopId) {
    throw new Error('Cross-shop access denied for supplier mapping.');
  }

  if (
    normalized.isActive &&
    hasDuplicateActiveMapping(
      existingMappings,
      shopId,
      normalized.supplierId,
      normalized.productId,
      targetMappingId
    )
  ) {
    throw new Error('An active mapping for this supplier and product already exists.');
  }

  const now = options?.now || new Date().toISOString();
  const actorId = user?.uid || 'system';

  const savedMapping: SupplierProductMapping = {
    ...(existingTarget || {}),
    mappingId: targetMappingId || `map_${normalized.supplierId}_${normalized.productId}_${Date.now()}`,
    shopId,
    supplierId: normalized.supplierId,
    productId: normalized.productId,
    supplierProductCode: normalized.supplierProductCode,
    purchasePrice: normalized.purchasePrice,
    packSize: normalized.packSize,
    minimumOrderQuantity: normalized.minimumOrderQuantity,
    leadTimeDays: normalized.leadTimeDays,
    isPreferred: normalized.isPreferred,
    isActive: normalized.isActive,
    createdAt: existingTarget?.createdAt || now,
    updatedAt: now,
    createdBy: existingTarget?.createdBy || actorId,
    updatedBy: actorId
  };

  const withoutTarget = existingMappings.filter(m => m.mappingId !== savedMapping.mappingId);
  const adjusted = withoutTarget.map(m => {
    if (
      savedMapping.isPreferred &&
      m.shopId === shopId &&
      m.productId === savedMapping.productId &&
      m.isPreferred
    ) {
      return { ...m, isPreferred: false, updatedAt: now, updatedBy: actorId };
    }
    return m;
  });

  return {
    mapping: savedMapping,
    nextMappings: [...adjusted, savedMapping]
  };
}

export interface PrecomputedSupplierLookups {
  supplierById: Map<string, Supplier>;
  supplierByNormName: Map<string, Supplier>;
  activeMappingsByProductId: Map<string, SupplierProductMapping[]>;
}

export function buildSupplierProductIndex(
  scopedMappings: SupplierProductMapping[] = [],
  scopedSuppliers: Supplier[] = [],
  shopId?: string
): PrecomputedSupplierLookups {
  const tenantSuppliers = shopId
    ? (filterTenantScoped(scopedSuppliers as any[], shopId) as Supplier[])
    : scopedSuppliers;
  const tenantMappings = shopId
    ? (filterTenantScoped(scopedMappings as any[], shopId) as SupplierProductMapping[])
    : scopedMappings;

  const activeSuppliers = tenantSuppliers.filter(isSupplierActive);
  const supplierById = new Map<string, Supplier>();
  const supplierByNormName = new Map<string, Supplier>();

  activeSuppliers.forEach(s => {
    const sid = getSupplierIdValue(s);
    if (sid) supplierById.set(sid, s);
    const norm = normalizeSupplierName(s.supplierName);
    if (norm && !supplierByNormName.has(norm)) {
      supplierByNormName.set(norm, s);
    }
  });

  const activeMappingsByProductId = new Map<string, SupplierProductMapping[]>();
  tenantMappings.forEach(m => {
    if (!isMappingActive(m)) return;
    const pid = m.productId;
    if (!pid) return;
    let list = activeMappingsByProductId.get(pid);
    if (!list) {
      list = [];
      activeMappingsByProductId.set(pid, list);
    }
    list.push(m);
  });

  return {
    supplierById,
    supplierByNormName,
    activeMappingsByProductId
  };
}

export function resolveProductSupplier(
  product: Product,
  scopedMappings: SupplierProductMapping[],
  scopedSuppliers: Supplier[],
  precomputed?: PrecomputedSupplierLookups
): {
  preferredSupplier: ReorderRecommendation['preferredSupplier'];
  preferredMapping: SupplierProductMapping | null;
  packSize: number;
  moq: number;
  leadTimeDays: number;
  purchasePrice: number;
  mappingSource: ReorderRecommendation['mappingSource'];
  supplierProductCode: string;
  mappedSupplierCount: number;
  purchaseCostConfigured: boolean;
  moqConfigured: boolean;
  leadTimeConfigured: boolean;
} {
  let supplierById: Map<string, Supplier>;
  let supplierByNormName: Map<string, Supplier>;
  let productMappings: SupplierProductMapping[];

  if (precomputed) {
    supplierById = precomputed.supplierById;
    supplierByNormName = precomputed.supplierByNormName;
    productMappings = precomputed.activeMappingsByProductId.get(product.id) || [];
  } else {
    const productShopId = String((product as any).shopId || '').trim() || undefined;
    const tenantSuppliers = productShopId
      ? (filterTenantScoped(scopedSuppliers as any[], productShopId) as Supplier[])
      : scopedSuppliers;
    const tenantMappings = productShopId
      ? (filterTenantScoped(scopedMappings as any[], productShopId) as SupplierProductMapping[])
      : scopedMappings;

    const activeSuppliers = tenantSuppliers.filter(isSupplierActive);
    supplierById = new Map<string, Supplier>();
    supplierByNormName = new Map<string, Supplier>();

    activeSuppliers.forEach(s => {
      const sid = getSupplierIdValue(s);
      if (sid) supplierById.set(sid, s);
      const norm = normalizeSupplierName(s.supplierName);
      if (norm && !supplierByNormName.has(norm)) {
        supplierByNormName.set(norm, s);
      }
    });

    productMappings = tenantMappings.filter(
      m => m.productId === product.id && isMappingActive(m)
    );
  }

  const catalogPurchasePrice = parsePositiveFinite(product.purchasePrice);
  const catalogUnitPrice = parsePositiveFinite(product.unitPrice);
  const basePurchasePrice = catalogPurchasePrice ?? catalogUnitPrice ?? 0;

  const productLeadTimeRaw = parseNonNegativeFinite(
    (product as any).leadTimeDays ?? (product as any).leadTime
  );
  const productLeadTime = productLeadTimeRaw ?? 0;

  // 1. Authoritative active SupplierProductMapping linked to an active supplier
  const mappingsWithActiveSupplier = productMappings.filter(m =>
    supplierById.has(String(m.supplierId || '').trim())
  );
  const mappedSupplierCount = mappingsWithActiveSupplier.length;
  // Require explicit isPreferred === true; do not silently pick an arbitrary supplier when none is preferred
  const preferredMapping =
    mappingsWithActiveSupplier.find(m => m.isPreferred === true) || null;

  if (preferredMapping) {
    const sup = supplierById.get(String(preferredMapping.supplierId || '').trim())!;
    const packSize = Number(preferredMapping.packSize) > 0 ? Number(preferredMapping.packSize) : 1;
    const mappingMoq = parseNonNegativeFinite(preferredMapping.minimumOrderQuantity);
    const moq = mappingMoq ?? 0;
    const mappingLeadTime = parseNonNegativeFinite(preferredMapping.leadTimeDays);
    const leadTimeDays = mappingLeadTime ?? productLeadTime;
    const mappingPrice = parsePositiveFinite(preferredMapping.purchasePrice);
    const purchasePrice = mappingPrice ?? basePurchasePrice;

    return {
      preferredSupplier: {
        supplierId: getSupplierIdValue(sup),
        supplierName: sup.supplierName,
        phone: sup.phone || ''
      },
      preferredMapping,
      packSize,
      moq,
      leadTimeDays,
      purchasePrice,
      mappingSource: 'EXPLICIT_MAPPING',
      supplierProductCode: String(preferredMapping.supplierProductCode || '').trim(),
      mappedSupplierCount,
      purchaseCostConfigured: mappingPrice !== null || catalogPurchasePrice !== null,
      moqConfigured: mappingMoq !== null,
      leadTimeConfigured: mappingLeadTime !== null || productLeadTimeRaw !== null
    };
  }

  // 2. Deterministic fallback: ONLY when no explicit active mappings exist, check catalog supplier link
  if (mappedSupplierCount === 0) {
    const explicitSupId = String(
      (product as any).preferredSupplierId || (product as any).supplierId || ''
    ).trim();
    let matchedSupplier = explicitSupId ? supplierById.get(explicitSupId) : undefined;

    if (!matchedSupplier) {
      const normProdSupplier = normalizeSupplierName(product.supplierName);
      if (normProdSupplier) {
        matchedSupplier = supplierByNormName.get(normProdSupplier);
      }
    }

    if (matchedSupplier) {
      return {
        preferredSupplier: {
          supplierId: getSupplierIdValue(matchedSupplier),
          supplierName: matchedSupplier.supplierName,
          phone: matchedSupplier.phone || ''
        },
        preferredMapping: null,
        packSize: 1,
        moq: 0,
        leadTimeDays: productLeadTime,
        purchasePrice: basePurchasePrice,
        mappingSource: 'CATALOG_MATCH',
        supplierProductCode: String(product.sku || '').trim(),
        mappedSupplierCount: 0,
        purchaseCostConfigured: catalogPurchasePrice !== null,
        moqConfigured: false,
        leadTimeConfigured: productLeadTimeRaw !== null
      };
    }
  }

  return {
    preferredSupplier: null,
    preferredMapping: null,
    packSize: 1,
    moq: 0,
    leadTimeDays: productLeadTime,
    purchasePrice: basePurchasePrice,
    mappingSource: 'NONE',
    supplierProductCode: '',
    mappedSupplierCount,
    purchaseCostConfigured: catalogPurchasePrice !== null,
    moqConfigured: false,
    leadTimeConfigured: productLeadTimeRaw !== null
  };
}

export function getSupplierMappingSummary(
  supplier: Supplier,
  mappings: SupplierProductMapping[],
  products: Product[] = []
): {
  explicitMappings: SupplierProductMapping[];
  inactiveMappings: SupplierProductMapping[];
  catalogMatchedProducts: Product[];
  preferredCount: number;
  totalMappedCount: number;
} {
  const sid = getSupplierIdValue(supplier);
  const supplierShopId = String(supplier.shopId || '').trim() || undefined;
  const normSupName = normalizeSupplierName(supplier.supplierName);

  const scopedMappings = supplierShopId
    ? (filterTenantScoped(mappings as any[], supplierShopId) as SupplierProductMapping[])
    : mappings;
  const scopedProducts = supplierShopId
    ? (filterTenantScoped(products as any[], supplierShopId) as Product[])
    : products;

  const activeProducts = scopedProducts.filter(isActiveCatalogProduct);
  const activeProductIds = new Set(activeProducts.map(p => p.id));

  const supplierScopedMappings = scopedMappings.filter(m => {
    if (String(m.supplierId || '').trim() !== sid) return false;
    if (products.length > 0 && !activeProductIds.has(m.productId)) return false;
    return true;
  });

  if (!isSupplierActive(supplier)) {
    return {
      explicitMappings: [],
      inactiveMappings: supplierScopedMappings,
      catalogMatchedProducts: [],
      preferredCount: 0,
      totalMappedCount: 0
    };
  }

  const explicitMappings = supplierScopedMappings.filter(isMappingActive);
  const inactiveMappings = supplierScopedMappings.filter(m => !isMappingActive(m));
  const explicitlyMappedProductIds = new Set(explicitMappings.map(m => m.productId));

  const catalogMatchedProducts = activeProducts.filter(p => {
    if (explicitlyMappedProductIds.has(p.id)) return false;
    const prodSupId = String((p as any).preferredSupplierId || (p as any).supplierId || '').trim();
    if (prodSupId && prodSupId === sid) return true;
    const normProdSupName = normalizeSupplierName(p.supplierName);
    return Boolean(normSupName && normProdSupName && normProdSupName === normSupName);
  });

  return {
    explicitMappings,
    inactiveMappings,
    catalogMatchedProducts,
    preferredCount: explicitMappings.filter(m => m.isPreferred).length,
    totalMappedCount: explicitMappings.length + catalogMatchedProducts.length
  };
}

export function groupReorderApprovalsBySupplier(
  approvalIds: string[],
  allApprovals: ReorderApprovalRecord[]
): Record<string, ReorderApprovalRecord[]> {
  const idSet = new Set(approvalIds);
  const targetApprovals = allApprovals.filter(
    a =>
      idSet.has(a.approvalId) &&
      (a.status === 'APPROVED' || a.status === 'PENDING_APPROVAL')
  );

  const supplierGroups: Record<string, ReorderApprovalRecord[]> = {};
  targetApprovals.forEach(app => {
    if (!app.supplierId) return;
    if (!supplierGroups[app.supplierId]) {
      supplierGroups[app.supplierId] = [];
    }
    supplierGroups[app.supplierId].push(app);
  });

  return supplierGroups;
}

export interface PartitionedSupplierPOGroup {
  supplierId: string;
  supplierName: string;
  approvals: ReorderApprovalRecord[];
  totalEstimatedCost: number;
}

export interface PartitionedExcludedApproval {
  approvalId: string;
  productId: string;
  productName: string;
  reason: string;
}

export function partitionApprovalsForSupplierPOs(
  approvalIds: string[],
  allApprovals: ReorderApprovalRecord[],
  options: {
    shopId?: string;
    suppliers?: Supplier[];
    mappings?: SupplierProductMapping[];
    products?: Product[];
  } = {}
): {
  groupedBySupplier: Record<string, PartitionedSupplierPOGroup>;
  excluded: PartitionedExcludedApproval[];
} {
  const idSet = new Set(approvalIds);
  const groupedBySupplier: Record<string, PartitionedSupplierPOGroup> = {};
  const excluded: PartitionedExcludedApproval[] = [];

  const activeSupplierById = new Map<string, Supplier>();
  if (options.suppliers) {
    const tenantSups = options.shopId
      ? (filterTenantScoped(options.suppliers as any[], options.shopId) as Supplier[])
      : options.suppliers;
    tenantSups.filter(isSupplierActive).forEach(s => {
      const sid = getSupplierIdValue(s);
      if (sid) activeSupplierById.set(sid, s);
    });
  }

  const productById = new Map<string, Product>();
  if (options.products) {
    const tenantProds = options.shopId
      ? (filterTenantScoped(options.products as any[], options.shopId) as Product[])
      : options.products;
    tenantProds.filter(isActiveCatalogProduct).forEach(p => {
      productById.set(p.id, p);
    });
  }

  const selectedApprovals = (allApprovals || []).filter(a => idSet.has(a.approvalId));

  for (const app of selectedApprovals) {
    if (options.shopId && app.shopId && app.shopId !== options.shopId) {
      excluded.push({
        approvalId: app.approvalId,
        productId: app.productId,
        productName: app.productName,
        reason: 'Cross-shop approval record excluded.'
      });
      continue;
    }

    if (app.status !== 'APPROVED' && app.status !== 'PENDING_APPROVAL') {
      excluded.push({
        approvalId: app.approvalId,
        productId: app.productId,
        productName: app.productName,
        reason: `Approval status "${app.status}" is not eligible for PO creation.`
      });
      continue;
    }

    let resolvedSupplierId = String(app.supplierId || '').trim();
    let resolvedSupplierName = String(app.supplierName || '').trim();

    if (!resolvedSupplierId) {
      excluded.push({
        approvalId: app.approvalId,
        productId: app.productId,
        productName: app.productName,
        reason: 'No preferred supplier assigned to this product.'
      });
      continue;
    }

    if (options.suppliers && !activeSupplierById.has(resolvedSupplierId)) {
      excluded.push({
        approvalId: app.approvalId,
        productId: app.productId,
        productName: app.productName,
        reason: 'Assigned supplier is inactive or missing from this shop.'
      });
      continue;
    }

    if (options.mappings && options.suppliers && options.products) {
      const prod = productById.get(app.productId);
      if (!prod) {
        excluded.push({
          approvalId: app.approvalId,
          productId: app.productId,
          productName: app.productName,
          reason: 'Product is inactive or not found in catalog.'
        });
        continue;
      }
      const resolved = resolveProductSupplier(prod, options.mappings, options.suppliers);
      if (!resolved.preferredSupplier) {
        excluded.push({
          approvalId: app.approvalId,
          productId: app.productId,
          productName: app.productName,
          reason: 'Product currently has no active preferred supplier mapping.'
        });
        continue;
      }
      resolvedSupplierId = resolved.preferredSupplier.supplierId;
      resolvedSupplierName = resolved.preferredSupplier.supplierName;
    } else if (options.suppliers) {
      const sup = activeSupplierById.get(resolvedSupplierId);
      if (sup) resolvedSupplierName = sup.supplierName;
    }

    if (!groupedBySupplier[resolvedSupplierId]) {
      groupedBySupplier[resolvedSupplierId] = {
        supplierId: resolvedSupplierId,
        supplierName: resolvedSupplierName || 'Preferred Supplier',
        approvals: [],
        totalEstimatedCost: 0
      };
    }

    groupedBySupplier[resolvedSupplierId].approvals.push(app);
    groupedBySupplier[resolvedSupplierId].totalEstimatedCost += Number(app.estimatedCost) || 0;
  }

  return { groupedBySupplier, excluded };
}

export const ReorderCalculationEngine = {
  calculateRecommendations: (
    products: Product[],
    stocks: Stock[],
    salesRecords: SalesRecord[],
    mappings: SupplierProductMapping[],
    suppliers: Supplier[],
    purchaseOrders: PurchaseOrder[],
    targetCoverageDays: number = 15,
    shopId?: string,
    movements: StockMovement[] = [],
    grns: GRN[] = [],
    options: ReorderCalculationOptions = {}
  ): ReorderRecommendation[] => {
    const safeTargetCoverageDays =
      Number.isFinite(Number(targetCoverageDays)) && Number(targetCoverageDays) > 0
        ? Number(targetCoverageDays)
        : 15;

    const scopedProducts = (filterTenantScoped(products as any[], shopId) as Product[]).filter(
      isActiveCatalogProduct
    );
    const scopedSales = filterTenantScoped(salesRecords as any[], shopId) as SalesRecord[];
    const scopedMappings = filterTenantScoped(mappings as any[], shopId) as SupplierProductMapping[];
    const scopedSuppliers = filterTenantScoped(suppliers as any[], shopId) as Supplier[];
    const scopedPOs = filterTenantScoped(purchaseOrders as any[], shopId) as PurchaseOrder[];
    const scopedInvoices = filterTenantScoped((options.salesInvoices || []) as any[], shopId) as SalesInvoice[];
    const scopedReturns = filterTenantScoped((options.salesReturns || []) as any[], shopId) as SalesReturn[];

    // Build deterministic product lookup maps (id -> sku -> barcode) for active catalog products
    const activeProductIds = new Set<string>();
    const skuCount = new Map<string, number>();
    const productBySku = new Map<string, string>();
    const barcodeCount = new Map<string, number>();
    const productByBarcode = new Map<string, string>();

    scopedProducts.forEach(p => {
      activeProductIds.add(p.id);
      const skuKey = String(p.sku || '').trim().toLowerCase();
      if (skuKey) {
        skuCount.set(skuKey, (skuCount.get(skuKey) || 0) + 1);
        productBySku.set(skuKey, p.id);
      }
      const bcKey = String(p.barcode || '').trim().toLowerCase();
      if (bcKey) {
        barcodeCount.set(bcKey, (barcodeCount.get(bcKey) || 0) + 1);
        productByBarcode.set(bcKey, p.id);
      }
    });

    const resolveCatalogProductId = (
      rawProductId?: string | null,
      rawSku?: string | null,
      rawBarcode?: string | null
    ): string | null => {
      const pid = String(rawProductId || '').trim();
      if (pid && activeProductIds.has(pid)) return pid;

      const skuKey = String(rawSku || '').trim().toLowerCase();
      if (skuKey && skuCount.get(skuKey) === 1) {
        return productBySku.get(skuKey) || null;
      }

      const bcKey = String(rawBarcode || '').trim().toLowerCase();
      if (bcKey && barcodeCount.get(bcKey) === 1) {
        return productByBarcode.get(bcKey) || null;
      }

      return null;
    };

    const startKey = extractDateKey(options.startDate);
    const endKey = extractDateKey(options.endDate);

    // 1. Pre-aggregate VALID / APPROVED sales returns by invoiceId::productId & invoiceNumber::productId
    const seenReturnIds = new Set<string>();
    const returnedByInvoiceIdProduct = new Map<string, number>();
    const returnedByInvoiceNumProduct = new Map<string, number>();

    scopedReturns.forEach(ret => {
      if ((ret as any).isDeleted) return;
      const returnStatus = String((ret as any).status || (ret as any).approvalStatus || '')
        .trim()
        .toUpperCase();
      if (returnStatus && EXCLUDED_RETURN_STATUSES.has(returnStatus)) return;

      const dedupeKey = String(ret.id || (ret as any).returnId || ret.returnNumber || '').trim();
      if (dedupeKey) {
        if (seenReturnIds.has(dedupeKey)) return;
        seenReturnIds.add(dedupeKey);
      }

      const retInvoiceId = String(ret.invoiceId || '').trim();
      const retInvoiceNum = String(ret.invoiceNumber || '').trim().toLowerCase();
      if (!retInvoiceId && !retInvoiceNum) return;

      const returnedItems = ret.returnedItems || (ret as any).items || [];
      returnedItems.forEach((item: any) => {
        const productId = resolveCatalogProductId(item?.productId, item?.sku, item?.barcode);
        if (!productId) return;
        const qty = Number(item?.quantity ?? item?.qty);
        if (!Number.isFinite(qty) || qty <= 0) return;

        if (retInvoiceId) {
          const key = `${retInvoiceId}::${productId}`;
          returnedByInvoiceIdProduct.set(key, (returnedByInvoiceIdProduct.get(key) || 0) + qty);
        }
        if (retInvoiceNum) {
          const numKey = `${retInvoiceNum}::${productId}`;
          returnedByInvoiceNumProduct.set(numKey, (returnedByInvoiceNumProduct.get(numKey) || 0) + qty);
        }
      });
    });

    // Track shop-wide earliest & latest valid sales dates for ALL-time observation window
    let earliestShopSaleKey = '';
    let latestShopSaleKey = '';
    const recordShopSaleDate = (dateKey: string) => {
      if (!earliestShopSaleKey || dateKey < earliestShopSaleKey) earliestShopSaleKey = dateKey;
      if (!latestShopSaleKey || dateKey > latestShopSaleKey) latestShopSaleKey = dateKey;
    };

    const saleDatesByProduct = new Map<string, Set<string>>();
    const addProductSaleDate = (productId: string, dateKey: string) => {
      if (!saleDatesByProduct.has(productId)) {
        saleDatesByProduct.set(productId, new Set<string>());
      }
      saleDatesByProduct.get(productId)!.add(dateKey);
      recordShopSaleDate(dateKey);
    };

    // 2. Pre-aggregate FINALIZED POS invoices (NEVER reading SALE_OUT stockMovements, POs, or GRNs)
    const posSoldByProduct = new Map<string, number>();
    const seenInvoiceKeys = new Set<string>();
    const countedInvoiceIds = new Set<string>();
    const countedInvoiceNumbers = new Set<string>();

    scopedInvoices.forEach(inv => {
      if ((inv as any).isDeleted) return;
      if (String(inv.invoiceStatus || '').trim().toUpperCase() !== 'FINALIZED') return;

      const invId = String(inv.id || '').trim();
      const invIdem = String(inv.idempotencyKey || '').trim();
      const invNum = String(inv.invoiceNumber || '').trim().toLowerCase();

      if (
        (invId && seenInvoiceKeys.has(`id:${invId}`)) ||
        (invIdem && seenInvoiceKeys.has(`idem:${invIdem}`)) ||
        (invNum && seenInvoiceKeys.has(`num:${invNum}`))
      ) {
        return;
      }
      if (invId) {
        seenInvoiceKeys.add(`id:${invId}`);
        countedInvoiceIds.add(invId);
      }
      if (invIdem) seenInvoiceKeys.add(`idem:${invIdem}`);
      if (invNum) {
        seenInvoiceKeys.add(`num:${invNum}`);
        countedInvoiceNumbers.add(invNum);
      }

      const dateKey = extractDateKey(inv.invoiceDate || inv.finalizedAt || inv.createdAt);
      if (!dateKey) return;
      if (!isWithinDateRange(dateKey, startKey, endKey)) return;

      const rawItems = inv.lineItems || (inv as any).items || [];
      const invoiceLineQtyByProduct = new Map<string, number>();
      rawItems.forEach((item: any) => {
        const productId = resolveCatalogProductId(item?.productId, item?.sku, item?.barcode);
        if (!productId) return;
        const qty = Number(item?.quantity ?? item?.qty);
        if (!Number.isFinite(qty) || qty <= 0) return;
        invoiceLineQtyByProduct.set(
          productId,
          (invoiceLineQtyByProduct.get(productId) || 0) + qty
        );
      });

      invoiceLineQtyByProduct.forEach((grossQty, productId) => {
        const returnedQty =
          (invId ? returnedByInvoiceIdProduct.get(`${invId}::${productId}`) : undefined) ??
          (invNum ? returnedByInvoiceNumProduct.get(`${invNum}::${productId}`) : undefined) ??
          0;
        const netQty = Math.max(0, grossQty - returnedQty);
        if (netQty <= 0) return;

        posSoldByProduct.set(productId, (posSoldByProduct.get(productId) || 0) + netQty);
        addProductSaleDate(productId, dateKey);
      });
    });

    // 3. Pre-aggregate imported CSV/Excel sales (deduplicated & protected against invoice overlap)
    const importedSoldByProduct = new Map<string, number>();
    const seenSalesRecordIds = new Set<string>();

    scopedSales.forEach(rec => {
      if ((rec as any).isDeleted) return;

      const recId = String(rec.salesRecordId || (rec as any).id || '').trim();
      if (recId) {
        if (seenSalesRecordIds.has(recId)) return;
        seenSalesRecordIds.add(recId);
      }

      // Prevent double-counting if an imported salesRecord links to a finalized POS invoice
      const linkedInvId = String((rec as any).invoiceId || '').trim();
      const linkedInvNum = String((rec as any).invoiceNumber || '').trim().toLowerCase();
      if (
        (linkedInvId && countedInvoiceIds.has(linkedInvId)) ||
        (linkedInvNum && countedInvoiceNumbers.has(linkedInvNum))
      ) {
        return;
      }

      const productId = resolveCatalogProductId(rec.productId, rec.sku, rec.barcode);
      if (!productId) return;

      const dateKey = extractDateKey(rec.saleDate || rec.createdAt);
      if (!dateKey) return;
      if (!isWithinDateRange(dateKey, startKey, endKey)) return;

      const qty = Number(rec.quantitySold);
      if (!Number.isFinite(qty) || qty <= 0) return;

      importedSoldByProduct.set(productId, (importedSoldByProduct.get(productId) || 0) + qty);
      addProductSaleDate(productId, dateKey);
    });

    // 4. Determine deterministic ADS observation window (in calendar days)
    let observationWindowDays = 0;
    const explicitWindow = Number(options.observationWindowDays);
    if (Number.isFinite(explicitWindow) && explicitWindow > 0) {
      observationWindowDays = Math.max(1, Math.floor(explicitWindow));
    } else if (startKey && endKey && endKey >= startKey) {
      observationWindowDays = diffCalendarDaysInclusive(startKey, endKey);
    } else if (earliestShopSaleKey && latestShopSaleKey) {
      const effectiveStart = startKey && startKey > earliestShopSaleKey ? startKey : earliestShopSaleKey;
      const effectiveEnd = endKey && endKey > latestShopSaleKey ? endKey : latestShopSaleKey;
      observationWindowDays = Math.max(1, diffCalendarDaysInclusive(effectiveStart, effectiveEnd));
    }

    const stockIndex = buildStockCalculationIndex(
      movements,
      scopedPOs,
      grns,
      stocks,
      [],
      shopId,
      MAIN_WAREHOUSE_PROJECT_ID
    );
    const supplierIndex = buildSupplierProductIndex(scopedMappings, scopedSuppliers, shopId);

    return scopedProducts.map(product => {
      // 1 & 2. Canonical Current Stock & Incoming Stock calculation (single source of truth)
      const stockInfo = calculateStockForProduct(
        product.id,
        MAIN_WAREHOUSE_PROJECT_ID,
        movements,
        scopedPOs,
        grns,
        [],
        product.purchasePrice || product.unitPrice || 0,
        stocks,
        shopId,
        { precomputed: stockIndex }
      );
      const currentStock = stockInfo.currentStock;
      const incomingStock = stockInfo.incomingQuantity;
      const effectiveStock = currentStock + incomingStock;
      const reorderThreshold = getRetailReorderThreshold(product);
      const safetyStock = parseNonNegativeFinite((product as any).safetyStock) ?? 0;

      // 3. Supplier Mapping Lookup (Explicit mapping first, then catalog supplier match)
      const {
        preferredSupplier,
        packSize,
        moq,
        leadTimeDays,
        purchasePrice,
        mappingSource,
        supplierProductCode,
        mappedSupplierCount,
        purchaseCostConfigured,
        moqConfigured,
        leadTimeConfigured
      } = resolveProductSupplier(product, scopedMappings, scopedSuppliers, supplierIndex);

      // 4. Sales History & ADS calculation (CSV salesRecords + net FINALIZED POS salesInvoices)
      const importedSold = importedSoldByProduct.get(product.id) || 0;
      const posSold = posSoldByProduct.get(product.id) || 0;
      const totalSold = importedSold + posSold;
      const validSalesDays = saleDatesByProduct.get(product.id)?.size || 0;

      const hasSalesHistory = validSalesDays > 0 && totalSold > 0 && observationWindowDays > 0;
      const ads = hasSalesHistory ? totalSold / observationWindowDays : 0;

      const leadTimeDemand = hasSalesHistory ? Math.ceil(ads * leadTimeDays) : 0;
      const velocityTarget = hasSalesHistory
        ? Math.ceil(ads * (safeTargetCoverageDays + leadTimeDays)) + safetyStock
        : 0;

      // Never fabricate velocity or lead-time demand when ADS is 0
      const thresholdTarget = reorderThreshold + safetyStock;
      const targetStock = Math.max(velocityTarget, thresholdTarget);
      const reorderPoint = thresholdTarget + leadTimeDemand;
      const rawNeeded = Math.max(0, targetStock - effectiveStock);

      // 5. Pack size & MOQ adjustment
      let recommendedQty = 0;
      if (rawNeeded > 0) {
        const packMultiple = Math.ceil(rawNeeded / packSize);
        recommendedQty = packMultiple * packSize;
        if (moq > 0 && recommendedQty < moq) {
          const moqMultiple = Math.ceil(moq / packSize);
          recommendedQty = moqMultiple * packSize;
        }
      }

      const estimatedCost = recommendedQty * purchasePrice;

      // 6. Status determination
      let status: ReorderRecommendation['status'];
      if (rawNeeded > 0) {
        status = effectiveStock <= reorderPoint ? 'NEEDS_REORDER' : 'AT_RISK';
      } else if (!hasSalesHistory) {
        status =
          incomingStock > 0 && currentStock <= reorderThreshold && effectiveStock >= reorderThreshold
            ? 'SUFFICIENT_STOCK'
            : 'INSUFFICIENT_SALES_DATA';
      } else {
        status = 'SUFFICIENT_STOCK';
      }

      // 7. Human-readable deterministic explanation
      const supplierNote = preferredSupplier
        ? `from ${preferredSupplier.supplierName}`
        : mappedSupplierCount > 0
          ? `(mapped to ${mappedSupplierCount} supplier(s), but no preferred supplier selected — excluded from PO grouping)`
          : `(No Preferred Supplier mapped — excluded from PO grouping)`;

      let explanation: string;
      if (rawNeeded > 0 && hasSalesHistory) {
        const leadPart = leadTimeDays > 0 ? ` + ${leadTimeDays}d supplier lead time` : '';
        const safetyPart = safetyStock > 0 ? ` + safety stock ${safetyStock}` : '';
        explanation = `Effective stock (${effectiveStock}) is below target stock (${targetStock}, max of ${safeTargetCoverageDays}-day coverage${leadPart}${safetyPart} = ${velocityTarget} and threshold ${thresholdTarget}) based on ADS ${formatAdsDisplay(ads)} units/day (${totalSold} sold over ${observationWindowDays}-day window, ${validSalesDays} active sale day(s)). Recommended reorder: ${recommendedQty} units (pack size ${packSize}, MOQ ${moqConfigured ? moq : 'Not set'}) ${supplierNote}.`;
      } else if (rawNeeded > 0 && !hasSalesHistory) {
        explanation = `Effective stock (${effectiveStock}) is below reorder threshold (${thresholdTarget}) with no recorded POS/import sales velocity (ADS: 0.00/day). Recommended reorder: ${recommendedQty} units (pack size ${packSize}, MOQ ${moqConfigured ? moq : 'Not set'}) to restore stock to ${targetStock} ${supplierNote}.`;
      } else if (!hasSalesHistory) {
        if (currentStock <= 0 && reorderThreshold === 0) {
          explanation = `Physical stock is 0 with reorder level 0 and no POS/import sales history (ADS: 0.00/day). Configure a reorder level or record sales before generating a reorder quantity.`;
        } else if (incomingStock > 0 && currentStock <= reorderThreshold) {
          explanation = `Current stock (${currentStock}) is low, but incoming PO stock (+${incomingStock}) brings effective stock (${effectiveStock}) to reorder threshold (${thresholdTarget}). No sales history recorded yet (ADS: 0.00/day).`;
        } else {
          explanation = `Effective stock (${effectiveStock}) meets reorder threshold (${thresholdTarget}); no POS or imported sales history available yet (ADS: 0.00/day).`;
        }
      } else {
        explanation = `Effective stock (${effectiveStock}) meets or exceeds target stock (${targetStock}) based on ADS (${formatAdsDisplay(ads)} units/day over ${observationWindowDays}-day window). No replenishment needed at this time.`;
      }

      return {
        productId: product.id,
        productName: product.name,
        sku: product.sku || '',
        category: product.category || 'General',
        currentStock,
        incomingStock,
        effectiveStock,
        reorderThreshold,
        safetyStock,
        leadTimeDemand,
        reorderPoint,
        totalSold,
        importedSold,
        posSold,
        validSalesDays,
        observationWindowDays,
        hasSalesHistory,
        ads,
        targetCoverageDays: safeTargetCoverageDays,
        targetStock,
        rawNeeded,
        packSize,
        moq,
        leadTimeDays,
        purchasePrice,
        recommendedQty,
        estimatedCost,
        preferredSupplier,
        mappingSource,
        supplierProductCode,
        mappedSupplierCount,
        purchaseCostConfigured,
        moqConfigured,
        leadTimeConfigured,
        status,
        explanation
      };
    });
  }
};
