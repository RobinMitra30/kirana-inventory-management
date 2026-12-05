import {
  Product,
  StockMovement,
  PurchaseOrder,
  GRN,
  Reservation,
  MovementType,
  MAIN_WAREHOUSE_PROJECT_ID,
  Stock,
  GoodsReceiptLineItem,
  SalesInvoiceLineItem
} from '../types.js';
import { safeNum } from '../lib/utils.js';

export interface StockInfo {
  currentStock: number;
  reservedStock: number;
  availableStock: number;
  incomingQuantity: number;
  pendingPO: number;
  pendingGRN: number;
  issuedStock: number;
  consumedStock: number;
  returnedStock: number;
  damagedStock: number;
  unitCost: number;
  inventoryValue: number;
}

export interface ResolvedProductIdentity {
  productId: string;
  productName: string;
  sku: string;
  uom: string;
  unitPrice: number;
  product?: Product;
}

const GENERIC_PRODUCT_NAMES = new Set([
  '',
  'product',
  'unknown',
  'unknown product',
  'unknown material',
  'unnamed product',
  'n/a',
  'na'
]);

const OPEN_INCOMING_PO_STATUSES = new Set([
  'DRAFT',
  'PENDING',
  'PRICE_VERIFICATION_REQUIRED',
  'APPROVED',
  'SHIPPED',
  'PARTIAL_RECEIVED',
  'PARTIALLY_RECEIVED'
]);

const TERMINAL_RECEIVING_PO_STATUSES = new Set([
  'FULLY_RECEIVED',
  'RECEIVED',
  'CLOSED',
  'CANCELLED',
  'VOIDED',
  'REJECTED'
]);

export function isGenericProductName(name?: string | null): boolean {
  if (!name || typeof name !== 'string') return true;
  return GENERIC_PRODUCT_NAMES.has(name.trim().toLowerCase());
}

export function getCanonicalStockDocId(
  shopId: string | undefined,
  productId: string,
  projectId: string = MAIN_WAREHOUSE_PROJECT_ID
): string {
  const cleanShopId = shopId?.trim();
  const cleanProjectId = projectId?.trim() || MAIN_WAREHOUSE_PROJECT_ID;
  return cleanShopId
    ? `${cleanShopId}_${cleanProjectId}_${productId}`
    : `${cleanProjectId}_${productId}`;
}

export function getCandidateStockDocIds(
  shopId: string | undefined,
  productId: string,
  projectId: string = MAIN_WAREHOUSE_PROJECT_ID
): string[] {
  const cleanShopId = shopId?.trim();
  const cleanProjectId = projectId?.trim() || MAIN_WAREHOUSE_PROJECT_ID;
  const ids: string[] = [];
  if (cleanShopId) {
    ids.push(`${cleanShopId}_${cleanProjectId}_${productId}`);
    if (cleanProjectId === MAIN_WAREHOUSE_PROJECT_ID) {
      ids.push(`${cleanShopId}_${productId}`);
    }
  }
  ids.push(`${cleanProjectId}_${productId}`);
  return Array.from(new Set(ids));
}

export function matchesShopScope(
  recordShopId: string | undefined | null,
  targetShopId: string | undefined | null
): boolean {
  const target = targetShopId?.trim();
  if (!target) return true;
  const rec = recordShopId?.trim();
  // Allow current shop's records or legacy unscoped records without shopId
  return !rec || rec === target;
}

export function filterTenantScoped<T extends { shopId?: string; isDeleted?: boolean }>(
  records: T[],
  shopId?: string
): T[] {
  return (records || []).filter(r => !r.isDeleted && matchesShopScope(r.shopId, shopId));
}

export function resolveProductIdentity(
  productId: string,
  productsSource?: Product[] | Record<string, Product> | Map<string, Product>,
  fallback?: {
    productName?: string;
    name?: string;
    materialName?: string;
    sku?: string;
    uom?: string;
    unit?: string;
    unitPrice?: number;
  }
): ResolvedProductIdentity {
  let product: Product | undefined;

  if (productsSource instanceof Map) {
    product = productsSource.get(productId);
    if (!product && fallback?.sku) {
      for (const p of productsSource.values()) {
        if (p.sku && p.sku.toLowerCase() === fallback.sku.toLowerCase()) {
          product = p;
          break;
        }
      }
    }
  } else if (Array.isArray(productsSource)) {
    product = productsSource.find(p => p.id === productId);
    if (!product && fallback?.sku) {
      product = productsSource.find(
        p => p.sku && p.sku.toLowerCase() === fallback.sku!.toLowerCase()
      );
    }
  } else if (productsSource && typeof productsSource === 'object') {
    product = productsSource[productId];
  }

  const candidateNames = [
    product?.name,
    fallback?.productName,
    fallback?.name,
    fallback?.materialName
  ];

  const resolvedName =
    candidateNames.find(n => !isGenericProductName(n))?.trim() || 'Unknown Product';

  const resolvedSku =
    (product?.sku && product.sku.trim() && product.sku.trim().toLowerCase() !== 'unknown'
      ? product.sku.trim()
      : '') ||
    (fallback?.sku && fallback.sku.trim() && fallback.sku.trim().toLowerCase() !== 'unknown'
      ? fallback.sku.trim()
      : '');

  const resolvedUom =
    (product?.uom && product.uom.trim()) ||
    ((product as any)?.unit && String((product as any).unit).trim()) ||
    (fallback?.uom && fallback.uom.trim()) ||
    (fallback?.unit && fallback.unit.trim()) ||
    'unit';

  const resolvedPrice =
    safeNum(product?.purchasePrice ?? product?.unitPrice ?? fallback?.unitPrice ?? 0);

  return {
    productId: product?.id || productId,
    productName: resolvedName,
    sku: resolvedSku,
    uom: resolvedUom,
    unitPrice: resolvedPrice,
    product
  };
}

export function calculateMovementChange(
  m: { type: string; quantity: number },
  isWarehouse: boolean
): number {
  const type = m.type;

  // Non-physical (planning, procurement, virtual) movement types must NEVER affect physical stock
  const isNonPhysical =
    type === 'PR_CREATED' ||
    type === 'PR_APPROVED' ||
    type === 'PR_REJECTED' ||
    type === 'PO_CREATED' ||
    type === 'PO_APPROVED' ||
    type === 'PO_REJECTED' ||
    type === 'INCOMING_STOCK' ||
    type === 'STOCK_RESERVED' ||
    type === 'RETURN_REQUEST' ||
    type === 'RETURN_APPROVED' ||
    type === 'MATERIAL_REQUEST' ||
    type === 'MR_APPROVED' ||
    type === 'MR_REJECTED' ||
    type === 'EMERGENCY_PROCUREMENT';

  if (isNonPhysical) {
    return 0;
  }

  if (
    type === 'STOCK_ADJUSTMENT' ||
    type === 'MANUAL_ADJUSTMENT' ||
    type === 'CORRECTION' ||
    type === 'ADD' ||
    type === 'REMOVE'
  ) {
    return Number(m.quantity) || 0;
  }

  const qty = Number(m.quantity) || 0;
  if (qty < 0) {
    return qty;
  }

  if (isWarehouse) {
    const isOutbound =
      type === 'STOCK_OUT' ||
      type === 'OUT' ||
      type === 'MATERIAL_ISSUE' ||
      type === 'SITE_TRANSFER' ||
      type === 'RETURN_TO_VENDOR' ||
      type === 'DAMAGE_ENTRY' ||
      type === 'SCRAP_ENTRY' ||
      type === 'CONSUMPTION_ENTRY' ||
      type === 'CONSUMPTION' ||
      type === 'DIRECT_WAREHOUSE_ISSUE' ||
      type === 'ISSUE_TO_SITE' ||
      type === 'SALE_OUT';
    return isOutbound ? -qty : qty;
  } else {
    const isOutbound =
      type === 'STOCK_OUT' ||
      type === 'OUT' ||
      type === 'MATERIAL_ISSUE' ||
      type === 'SITE_TRANSFER' ||
      type === 'SITE_TRANSFER_OUT' ||
      type === 'RETURN_TO_VENDOR' ||
      type === 'DAMAGE_ENTRY' ||
      type === 'SCRAP_ENTRY' ||
      type === 'CONSUMPTION_ENTRY' ||
      type === 'CONSUMPTION' ||
      type === 'DIRECT_WAREHOUSE_ISSUE' ||
      type === 'RETURN_TO_STORE' ||
      type === 'RETURN_TO_WAREHOUSE' ||
      type === 'RETURN_FROM_SITE' ||
      type === 'DAMAGED_RETURN' ||
      type === 'EXCESS_RETURN';
    return isOutbound ? -qty : qty;
  }
}

const MAIN_STORE_ALIASES = new Set([
  'main_warehouse',
  'main-warehouse',
  'warehouse_001',
  'main warehouse',
  'main store',
  'store-01'
]);

export function isMainStoreLocation(
  projectId?: string | null,
  warehouseId?: string | null
): boolean {
  const pid = (projectId || '').trim().toLowerCase();
  const wid = (warehouseId || '').trim().toLowerCase();
  if (pid) return MAIN_STORE_ALIASES.has(pid);
  if (wid) return MAIN_STORE_ALIASES.has(wid);
  return true;
}

export function isIncomingPlaceholderStock(
  stock: Partial<Stock> & { incomingQuantity?: number; quantity?: number }
): boolean {
  const phys = safeNum(stock.physicalStock ?? stock.quantity ?? 0);
  const inc = safeNum(stock.incomingQuantity ?? 0);
  return phys === 0 && inc > 0;
}

export function resolveAuthoritativeStockRecord(
  productId: string,
  projectId: string,
  stocks: Stock[] = [],
  shopId?: string
): Stock | undefined {
  const isWarehouse = projectId === MAIN_WAREHOUSE_PROJECT_ID || isMainStoreLocation(projectId);
  const candidates = (stocks || []).filter(s => {
    if ((s as any).isDeleted) return false;
    if (s.productId !== productId) return false;
    if (!matchesShopScope((s as any).shopId, shopId)) return false;

    if (s.projectId === projectId) return true;
    if (isWarehouse && isMainStoreLocation(s.projectId, (s as any).warehouseId)) return true;
    return false;
  });

  if (candidates.length === 0) return undefined;
  if (candidates.length === 1) return candidates[0];

  const canonicalId = getCanonicalStockDocId(shopId, productId, projectId);
  const legacyShopId = shopId ? `${shopId}_${productId}` : '';
  const legacyWhId = `${projectId}_${productId}`;

  const scoreCandidate = (s: Stock & { shopId?: string; updatedAt?: string }): number => {
    let score = 0;
    const phys = safeNum(s.physicalStock ?? (s as any).quantity ?? 0);
    // Positive physical stock always beats stale 0-qty docs when duplicate keys exist
    if (phys > 0) score += 20000;
    // Non-placeholder stocks beat pure incomingQuantity placeholders
    if (!isIncomingPlaceholderStock(s as any)) score += 5000;
    if (s.id === canonicalId) score += 1000;
    if (shopId && s.shopId === shopId) score += 500;
    if (s.projectId === projectId) score += 200;
    if (legacyShopId && s.id === legacyShopId) score += 150;
    if (s.id === legacyWhId) score += 100;
    return score;
  };

  return [...candidates].sort((a, b) => {
    const diff = scoreCandidate(b as any) - scoreCandidate(a as any);
    if (diff !== 0) return diff;
    const tA = new Date((a as any).updatedAt || a.lastUpdated || 0).getTime() || 0;
    const tB = new Date((b as any).updatedAt || b.lastUpdated || 0).getTime() || 0;
    return tB - tA;
  })[0];
}

export interface PrecomputedStockLookups {
  stocksByProductId?: Map<string, Stock[]>;
  movementsByProductId?: Map<string, StockMovement[]>;
  pendingPOByProductId?: Map<string, number>;
  pendingGRNByProductId?: Map<string, number>;
  reservationsByProductId?: Map<string, Reservation[]>;
}

export function buildStockCalculationIndex(
  movements: StockMovement[] = [],
  pos: PurchaseOrder[] = [],
  grns: GRN[] = [],
  stocks: Stock[] = [],
  reservations: Reservation[] = [],
  shopId?: string,
  projectId: string = MAIN_WAREHOUSE_PROJECT_ID,
  maxMs?: number
): PrecomputedStockLookups {
  const isWarehouse = projectId === MAIN_WAREHOUSE_PROJECT_ID || isMainStoreLocation(projectId);

  // 1. Pre-group stocks by productId
  const stocksByProductId = new Map<string, Stock[]>();
  const scopedStocks = filterTenantScoped(stocks as any[] || [], shopId) as Stock[];
  for (let i = 0; i < scopedStocks.length; i++) {
    const s = scopedStocks[i];
    const pid = s.productId;
    if (!pid) continue;
    let list = stocksByProductId.get(pid);
    if (!list) {
      list = [];
      stocksByProductId.set(pid, list);
    }
    list.push(s);
  }

  // 2. Pre-group movements by productId
  const movementsByProductId = new Map<string, StockMovement[]>();
  const scopedMovements = filterTenantScoped(movements as any[] || [], shopId) as StockMovement[];
  for (let i = 0; i < scopedMovements.length; i++) {
    const m = scopedMovements[i];
    const pid = m.productId;
    if (!pid) continue;
    if (maxMs !== undefined) {
      const t = new Date(m.createdAt).getTime();
      if (!isNaN(t) && t > maxMs) continue;
    }
    const mProjectId = (isWarehouse && isMainStoreLocation(m.projectId, (m as any).warehouseId)) ? projectId : m.projectId;
    const affectsProject =
      mProjectId === projectId ||
      m.sourceProjectId === projectId ||
      m.destinationProjectId === projectId;

    if (!isWarehouse && m.type !== MovementType.WAREHOUSE_TO_SITE && isMainStoreLocation(mProjectId)) {
      continue;
    }
    if (!affectsProject) continue;

    let list = movementsByProductId.get(pid);
    if (!list) {
      list = [];
      movementsByProductId.set(pid, list);
    }
    list.push(m);
  }

  // Pre-sort movements for each product once
  movementsByProductId.forEach(list => {
    list.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  });

  // 3. Pre-aggregate pending PO quantities per product
  const pendingPOByProductId = new Map<string, number>();
  const scopedPOs = filterTenantScoped(pos as any[] || [], shopId) as PurchaseOrder[];
  for (let i = 0; i < scopedPOs.length; i++) {
    const po = scopedPOs[i];
    const poMatchesLoc =
      po.projectId === projectId ||
      (isWarehouse && isMainStoreLocation(po.projectId, (po as any).warehouseId));
    if (!poMatchesLoc) continue;
    if (maxMs !== undefined && new Date(po.createdAt).getTime() > maxMs) continue;
    if (!OPEN_INCOMING_PO_STATUSES.has(po.status)) continue;

    const items = po.items;
    if (!items) continue;
    for (let j = 0; j < items.length; j++) {
      const item = items[j];
      const pid = item.productId;
      if (!pid) continue;
      const net = Math.max(0, safeNum(item.quantityOrdered) - safeNum(item.quantityReceived));
      if (net > 0) {
        pendingPOByProductId.set(pid, (pendingPOByProductId.get(pid) || 0) + net);
      }
    }
  }

  // 4. Pre-aggregate pending GRN quantities per product
  const pendingGRNByProductId = new Map<string, number>();
  const scopedGRNs = filterTenantScoped(grns as any[] || [], shopId) as GRN[];
  for (let i = 0; i < scopedGRNs.length; i++) {
    const g = scopedGRNs[i];
    const grnMatchesLoc =
      g.projectId === projectId ||
      (isWarehouse && isMainStoreLocation(g.projectId, (g as any).warehouseId));
    if (!grnMatchesLoc) continue;
    if (maxMs !== undefined && new Date(g.createdAt).getTime() > maxMs) continue;
    if (g.status !== 'DRAFT' && g.status !== 'PENDING_APPROVAL') continue;

    const items = g.items;
    if (!items) continue;
    for (let j = 0; j < items.length; j++) {
      const item = items[j];
      const pid = item.productId;
      if (!pid) continue;
      const rec = safeNum(item.receivedQuantity);
      if (rec > 0) {
        pendingGRNByProductId.set(pid, (pendingGRNByProductId.get(pid) || 0) + rec);
      }
    }
  }

  // 5. Pre-group reservations
  const reservationsByProductId = new Map<string, Reservation[]>();
  const scopedReservations = filterTenantScoped(reservations as any[] || [], shopId) as Reservation[];
  for (let i = 0; i < scopedReservations.length; i++) {
    const r = scopedReservations[i];
    const pid = r.materialId;
    if (!pid) continue;
    if (r.projectId !== projectId && !(isWarehouse && isMainStoreLocation(r.projectId))) continue;
    if (maxMs !== undefined && new Date(r.reservedAt).getTime() > maxMs) continue;
    if (r.status !== 'Reserved' && r.status !== 'Partially Reserved' && r.status !== 'Pending') continue;

    let list = reservationsByProductId.get(pid);
    if (!list) {
      list = [];
      reservationsByProductId.set(pid, list);
    }
    list.push(r);
  }

  return {
    stocksByProductId,
    movementsByProductId,
    pendingPOByProductId,
    pendingGRNByProductId,
    reservationsByProductId
  };
}

export function calculateStockForProduct(
  productId: string,
  projectId: string,
  movements: StockMovement[],
  pos: PurchaseOrder[],
  grns: GRN[],
  reservations: Reservation[],
  standardPrice: number = 0,
  stocks?: Stock[],
  shopId?: string,
  options?: { minTimestampMs?: number; maxTimestampMs?: number; precomputed?: PrecomputedStockLookups }
): StockInfo {
  const isWarehouse = projectId === MAIN_WAREHOUSE_PROJECT_ID || isMainStoreLocation(projectId);
  const maxMs = options?.maxTimestampMs;
  const minMs = options?.minTimestampMs;

  const scopedStocks = options?.precomputed?.stocksByProductId
    ? (options.precomputed.stocksByProductId.get(productId) || [])
    : (filterTenantScoped(stocks as any[] || [], shopId) as Stock[]);
  const stockRecord = resolveAuthoritativeStockRecord(productId, projectId, scopedStocks, shopId);
  const authoritativeStock = stockRecord
    ? safeNum(stockRecord.physicalStock ?? (stockRecord as any).quantity ?? 0)
    : null;
  const authoritativeUnitCost = stockRecord ? safeNum(stockRecord.unitCost) : 0;

  const normalizeMovementProject = (m: StockMovement): string | undefined => {
    if (isWarehouse && isMainStoreLocation(m.projectId, (m as any).warehouseId)) {
      return projectId;
    }
    return m.projectId;
  };

  const pm = options?.precomputed?.movementsByProductId
    ? (options.precomputed.movementsByProductId.get(productId) || [])
    : (filterTenantScoped(movements as any[] || [], shopId) as StockMovement[])
        .filter(m => {
          if (m.productId !== productId) return false;
          if (maxMs !== undefined) {
            const t = new Date(m.createdAt).getTime();
            if (!isNaN(t) && t > maxMs) return false;
          }
          const mProjectId = normalizeMovementProject(m);
          const affectsProject =
            mProjectId === projectId ||
            m.sourceProjectId === projectId ||
            m.destinationProjectId === projectId;

          if (!isWarehouse && m.type !== MovementType.WAREHOUSE_TO_SITE && isMainStoreLocation(mProjectId)) {
            return false;
          }
          return affectsProject;
        })
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  let ledgerStock = 0;
  let issuedStock = 0;
  let consumedStock = 0;
  let returnedStock = 0;
  let damagedStock = 0;
  let weightedAvgCost = authoritativeUnitCost > 0 ? authoritativeUnitCost : safeNum(standardPrice);

  pm.forEach(m => {
    const mTime = new Date(m.createdAt).getTime();
    const inPeriod =
      (minMs === undefined || isNaN(mTime) || mTime >= minMs) &&
      (maxMs === undefined || isNaN(mTime) || mTime <= maxMs);

    const mProjectId = normalizeMovementProject(m);
    let affectsProject = false;
    let change = 0;

    if (m.type === MovementType.WAREHOUSE_TO_SITE) {
      if (m.sourceProjectId === projectId) {
        affectsProject = true;
        change = -Math.abs(safeNum(m.quantity));
      } else if (m.destinationProjectId === projectId) {
        affectsProject = true;
        change = Math.abs(safeNum(m.quantity));
      }
    } else if (mProjectId === projectId) {
      affectsProject = true;
      change = calculateMovementChange(m, isWarehouse);
    }

    if (!affectsProject) return;

    if (!(m.type === MovementType.DAMAGED_RETURN && isWarehouse)) {
      ledgerStock += change;
    }

    const prevStock = ledgerStock - change;
    if (change > 0) {
      const mCost = safeNum(m.unitCost) || weightedAvgCost || standardPrice;
      if (ledgerStock > 0) {
        weightedAvgCost = ((Math.max(0, prevStock) * weightedAvgCost) + (change * mCost)) / ledgerStock;
      } else {
        weightedAvgCost = mCost;
      }
    }

    if (inPeriod) {
      if (
        m.type === 'OUT' ||
        m.type === MovementType.STOCK_OUT ||
        m.type === MovementType.SALE_OUT ||
        m.type === MovementType.MATERIAL_ISSUE ||
        m.type === MovementType.SITE_TRANSFER ||
        m.type === MovementType.ISSUE_TO_SITE ||
        m.type === 'DIRECT_WAREHOUSE_ISSUE' ||
        (m.type === MovementType.WAREHOUSE_TO_SITE && m.sourceProjectId === projectId)
      ) {
        issuedStock += Math.abs(safeNum(m.quantity));
      }

      if (m.type === MovementType.CONSUMPTION || m.type === MovementType.CONSUMPTION_ENTRY) {
        consumedStock += Math.abs(safeNum(m.quantity));
      }

      if (
        m.type === MovementType.RETURN_TO_STORE ||
        m.type === MovementType.RETURN_TO_WAREHOUSE ||
        m.type === MovementType.EXCESS_RETURN ||
        m.type === MovementType.RETURN_FROM_SITE ||
        m.type === MovementType.RETURN_IN
      ) {
        returnedStock += Math.abs(safeNum(m.quantity));
      }

      if (
        m.type === MovementType.DAMAGE_ENTRY ||
        m.type === MovementType.DAMAGED_RETURN ||
        m.type === MovementType.SCRAP_ENTRY
      ) {
        damagedStock += Math.abs(safeNum(m.quantity));
      }
    }
  });

  ledgerStock = Math.max(0, ledgerStock);

  // Authoritative single-source stock resolution (NO Math.max band-aid).
  // Trust authoritative stock doc when present and non-placeholder;
  // fallback to ledger ONLY when no stock doc exists or when stock doc is a stale 0-qty
  // unsynced/placeholder doc while unposted physical inflows exist.
  let currentStock = 0;
  if (maxMs !== undefined) {
    currentStock = ledgerStock;
  } else if (stockRecord === undefined || authoritativeStock === null) {
    currentStock = ledgerStock;
  } else if (authoritativeStock === 0 && ledgerStock > 0) {
    const stockTime = new Date((stockRecord as any).updatedAt || stockRecord.lastUpdated || 0).getTime() || 0;
    const isLedgerSynced = Boolean((stockRecord as any).ledgerSynced);
    const hasNewerInflow = pm.some(m => {
      const ch = calculateMovementChange(m, isWarehouse);
      if (ch <= 0) return false;
      const mTime = new Date(m.createdAt).getTime() || 0;
      return mTime > stockTime;
    });
    const hasExplicitZeroingMovement = pm.some(m => {
      const ch = calculateMovementChange(m, isWarehouse);
      const nq = (m as any).newQuantity ?? m.currentStock;
      return ch < 0 && nq === 0;
    });
    const shouldRecoverFromLedger =
      isIncomingPlaceholderStock(stockRecord as any) ||
      hasNewerInflow ||
      (!isLedgerSynced && !hasExplicitZeroingMovement);
    currentStock = shouldRecoverFromLedger ? ledgerStock : authoritativeStock;
  } else {
    currentStock = Math.max(0, authoritativeStock);
  }

  const finalUnitCost = authoritativeUnitCost > 0 ? authoritativeUnitCost : (weightedAvgCost || standardPrice);
  const inventoryValue = safeNum(currentStock * finalUnitCost);

  // Reserved Stock (reconcile reservation collection + stock doc field)
  const projReservations = options?.precomputed?.reservationsByProductId
    ? (options.precomputed.reservationsByProductId.get(productId) || [])
    : (filterTenantScoped(reservations as any[] || [], shopId) as Reservation[]).filter(r => {
        if (r.materialId !== productId) return false;
        if (r.projectId !== projectId && !(isWarehouse && isMainStoreLocation(r.projectId))) return false;
        if (maxMs !== undefined && new Date(r.reservedAt).getTime() > maxMs) return false;
        return r.status === 'Reserved' || r.status === 'Partially Reserved' || r.status === 'Pending';
      });
  const docReserved = stockRecord ? safeNum(stockRecord.reservedStock ?? (stockRecord as any).reservedQuantity ?? 0) : 0;
  const projReserved = projReservations.reduce((acc, r) => acc + safeNum(r.reservedQty), 0);
  const reservedStock = Math.max(docReserved, projReserved);

  // Available physical stock (never inflated by incoming PO stock)
  const availableStock = Math.max(0, currentStock - reservedStock);

  // Pending PO Qty (strictly reported as incomingQuantity, never added to currentStock)
  let pendingPOQty = 0;
  if (options?.precomputed?.pendingPOByProductId) {
    pendingPOQty = options.precomputed.pendingPOByProductId.get(productId) || 0;
  } else {
    const scopedPOs = filterTenantScoped(pos as any[] || [], shopId) as PurchaseOrder[];
    const pendingPOs = scopedPOs.filter(po => {
      const poMatchesLoc =
        po.projectId === projectId ||
        (isWarehouse && isMainStoreLocation(po.projectId, (po as any).warehouseId));
      if (!poMatchesLoc) return false;
      if (maxMs !== undefined && new Date(po.createdAt).getTime() > maxMs) return false;
      return OPEN_INCOMING_PO_STATUSES.has(po.status);
    });

    pendingPOs.forEach(po => {
      const item = po.items?.find(i => i.productId === productId);
      if (item) {
        pendingPOQty += Math.max(0, safeNum(item.quantityOrdered) - safeNum(item.quantityReceived));
      }
    });
  }

  // Pending GRN
  let pendingGRNQty = 0;
  if (options?.precomputed?.pendingGRNByProductId) {
    pendingGRNQty = options.precomputed.pendingGRNByProductId.get(productId) || 0;
  } else {
    const scopedGRNs = filterTenantScoped(grns as any[] || [], shopId) as GRN[];
    const pendingGRNs = scopedGRNs.filter(g => {
      const grnMatchesLoc =
        g.projectId === projectId ||
        (isWarehouse && isMainStoreLocation(g.projectId, (g as any).warehouseId));
      if (!grnMatchesLoc) return false;
      if (maxMs !== undefined && new Date(g.createdAt).getTime() > maxMs) return false;
      return g.status === 'DRAFT' || g.status === 'PENDING_APPROVAL';
    });

    pendingGRNs.forEach(g => {
      const item = g.items?.find(i => i.productId === productId);
      if (item) {
        pendingGRNQty += safeNum(item.receivedQuantity);
      }
    });
  }

  return {
    currentStock,
    reservedStock,
    availableStock,
    incomingQuantity: safeNum(pendingPOQty + pendingGRNQty),
    pendingPO: safeNum(pendingPOQty),
    pendingGRN: safeNum(pendingGRNQty),
    issuedStock,
    consumedStock,
    returnedStock,
    damagedStock,
    unitCost: safeNum(finalUnitCost),
    inventoryValue
  };
}

// ==========================================
// PURE DOMAIN STATE TRANSITION HELPERS
// Shared by Firestore transactions & automated tests
// ==========================================

export interface GoodsReceiptInputItem {
  productId: string;
  newlyReceivedQty: number;
  rejectedQty?: number;
}

export interface GoodsReceiptTransitionResult {
  updatedPoItems: PurchaseOrder['items'];
  newPoStatus: 'PARTIALLY_RECEIVED' | 'FULLY_RECEIVED';
  allFullyReceived: boolean;
  receiptLineItems: GoodsReceiptLineItem[];
  stockUpdates: Array<{
    productId: string;
    productName: string;
    sku: string;
    uom: string;
    previousPhysical: number;
    newlyReceived: number;
    rejected: number;
    newPhysical: number;
    newAvailable: number;
    newReserved: number;
    newIncoming: number;
    unitCost: number;
    inventoryValue: number;
  }>;
  movements: Array<Omit<StockMovement, 'id' | 'createdAt'> & { shopId: string; previousQuantity: number; newQuantity: number }>;
}

export function computeGoodsReceiptTransition(params: {
  shopId: string;
  po: PurchaseOrder;
  itemsToReceive: GoodsReceiptInputItem[];
  productsMap: Record<string, Product> | Map<string, Product>;
  existingStocksByProductId: Record<string, Partial<Stock> & { incomingQuantity?: number; quantity?: number } | undefined>;
  receivingNotes?: string;
  user?: { uid?: string; name?: string; email?: string };
}): GoodsReceiptTransitionResult {
  const { shopId, po, itemsToReceive, productsMap, existingStocksByProductId, receivingNotes, user } = params;

  if (!shopId) throw new Error('Shop ID is required.');
  if (po.shopId && po.shopId !== shopId) {
    throw new Error('Cross-shop access denied.');
  }
  if (TERMINAL_RECEIVING_PO_STATUSES.has(po.status)) {
    throw new Error(`Cannot receive goods against a PO with status ${po.status}.`);
  }

  const updatedPoItems = [...(po.items || [])];
  const receiptLineItems: GoodsReceiptLineItem[] = [];
  const stockUpdates: GoodsReceiptTransitionResult['stockUpdates'] = [];
  const movements: GoodsReceiptTransitionResult['movements'] = [];

  for (const receiveReq of itemsToReceive) {
    const itemIndex = updatedPoItems.findIndex(i => i.productId === receiveReq.productId);
    if (itemIndex === -1) continue;

    const item = updatedPoItems[itemIndex];
    const ordered = safeNum(item.quantityOrdered);
    const previouslyReceived = safeNum(item.quantityReceived);
    const outstanding = Math.max(0, ordered - previouslyReceived);

    const newlyReceived = safeNum(receiveReq.newlyReceivedQty);
    const rejected = safeNum(receiveReq.rejectedQty);

    if (newlyReceived < 0 || rejected < 0) {
      throw new Error('Received or rejected quantities cannot be negative.');
    }

    const identity = resolveProductIdentity(item.productId, productsMap, item);

    if (newlyReceived > outstanding) {
      throw new Error(
        `Cannot receive ${newlyReceived} units for ${identity.productName}. Only ${outstanding} units remain outstanding.`
      );
    }

    const newTotalReceived = previouslyReceived + newlyReceived;
    updatedPoItems[itemIndex] = {
      ...item,
      productName: identity.productName,
      sku: identity.sku || item.sku || '',
      uom: identity.uom || item.uom || 'unit',
      quantityReceived: newTotalReceived
    };

    const unitPrice = safeNum(item.unitPrice) || identity.unitPrice;
    receiptLineItems.push({
      productId: item.productId,
      productName: identity.productName,
      orderedQty: ordered,
      previouslyReceivedQty: previouslyReceived,
      newlyReceivedQty: newlyReceived,
      rejectedQty: rejected,
      unitPrice,
      lineTotal: newlyReceived * unitPrice,
      uom: identity.uom
    });

    if (newlyReceived > 0) {
      const existingStock = existingStocksByProductId[item.productId];
      const prevPhysical = existingStock
        ? safeNum(existingStock.physicalStock ?? existingStock.quantity ?? 0)
        : 0;
      const prevReserved = existingStock ? safeNum(existingStock.reservedStock ?? 0) : 0;
      const prevIncoming = existingStock ? safeNum(existingStock.incomingQuantity ?? 0) : 0;
      const prevCost = existingStock ? safeNum(existingStock.unitCost) : 0;

      const newPhysical = prevPhysical + newlyReceived;
      const newReserved = prevReserved;
      const newAvailable = Math.max(0, newPhysical - newReserved);
      const newIncoming = Math.max(0, prevIncoming - newlyReceived);
      const effectiveCost =
        unitPrice > 0 && newPhysical > 0 && prevCost > 0
          ? ((prevPhysical * prevCost) + (newlyReceived * unitPrice)) / newPhysical
          : unitPrice > 0
          ? unitPrice
          : prevCost;

      stockUpdates.push({
        productId: item.productId,
        productName: identity.productName,
        sku: identity.sku,
        uom: identity.uom,
        previousPhysical: prevPhysical,
        newlyReceived,
        rejected,
        newPhysical,
        newAvailable,
        newReserved,
        newIncoming,
        unitCost: effectiveCost,
        inventoryValue: newPhysical * effectiveCost
      });

      movements.push({
        shopId,
        productId: item.productId,
        productName: identity.productName,
        sku: identity.sku || 'UNKNOWN',
        uom: identity.uom,
        projectId: MAIN_WAREHOUSE_PROJECT_ID,
        projectName: 'Main Store',
        type: MovementType.STOCK_IN,
        quantity: newlyReceived,
        previousQuantity: prevPhysical,
        newQuantity: newPhysical,
        currentStock: newPhysical,
        referenceId: po.id,
        referenceType: 'PURCHASE_ORDER',
        referenceNumber: po.poNumber,
        unitCost: unitPrice,
        vendor: po.vendorId,
        remarks: `Goods received against PO ${po.poNumber}${receivingNotes ? ' - ' + receivingNotes : ''}${rejected > 0 ? ` (Rejected: ${rejected})` : ''}`,
        userId: user?.uid || 'system',
        userName: user?.name || user?.email || 'System User'
      });
    }
  }

  // Evaluate completion across ALL line items on the PO (even unreceived items omitted from payload)
  const allFullyReceived =
    updatedPoItems.length > 0 &&
    updatedPoItems.every(i => safeNum(i.quantityReceived) >= safeNum(i.quantityOrdered));

  return {
    updatedPoItems,
    newPoStatus: allFullyReceived ? 'FULLY_RECEIVED' : 'PARTIALLY_RECEIVED',
    allFullyReceived,
    receiptLineItems,
    stockUpdates,
    movements
  };
}

export interface SalesDeductionTransitionResult {
  processedLineItems: SalesInvoiceLineItem[];
  stockUpdates: Array<{
    productId: string;
    productName: string;
    sku: string;
    uom: string;
    stockBefore: number;
    stockAfter: number;
    reservedStock: number;
    availableStock: number;
    unitCost: number;
    inventoryValue: number;
  }>;
  movements: Array<Omit<StockMovement, 'id' | 'createdAt'> & { shopId: string; previousQuantity: number; newQuantity: number; reason: string }>;
}

export function computeSalesDeductionTransition(params: {
  shopId: string;
  lineItems: SalesInvoiceLineItem[];
  productsMap: Record<string, Product> | Map<string, Product>;
  existingStocksByProductId: Record<string, Partial<Stock> & { quantity?: number } | undefined>;
  invoiceNumber: string;
  invoiceId: string;
  user?: { uid?: string; name?: string; email?: string };
}): SalesDeductionTransitionResult {
  const { shopId, lineItems, productsMap, existingStocksByProductId, invoiceNumber, invoiceId, user } = params;

  if (!shopId) throw new Error('Shop ID is required for billing.');
  if (!lineItems || lineItems.length === 0) {
    throw new Error('At least one line item is required for billing.');
  }

  // Track cumulative requested qty if same product appears on multiple lines
  const runningPhysicalByProduct: Record<string, number> = {};
  const processedLineItems: SalesInvoiceLineItem[] = [];
  const stockUpdatesMap = new Map<string, SalesDeductionTransitionResult['stockUpdates'][number]>();
  const movements: SalesDeductionTransitionResult['movements'] = [];

  for (const item of lineItems) {
    const qty = safeNum(item.quantity);
    if (qty <= 0) {
      throw new Error(`Invalid sale quantity for ${item.productName || item.productId}.`);
    }

    const identity = resolveProductIdentity(item.productId, productsMap, item);
    const existingStock = existingStocksByProductId[item.productId];
    const basePhysical =
      runningPhysicalByProduct[item.productId] !== undefined
        ? runningPhysicalByProduct[item.productId]
        : existingStock
        ? safeNum(existingStock.physicalStock ?? existingStock.quantity ?? 0)
        : 0;
    const reservedStock = existingStock ? safeNum(existingStock.reservedStock ?? 0) : 0;
    const availableBefore = Math.max(0, basePhysical - reservedStock);

    if (availableBefore < qty) {
      throw new Error(
        `Insufficient stock for ${identity.productName}. Available: ${availableBefore}, Requested: ${qty}`
      );
    }

    const stockAfter = basePhysical - qty;
    runningPhysicalByProduct[item.productId] = stockAfter;

    const unitCost = existingStock ? safeNum(existingStock.unitCost ?? identity.unitPrice) : identity.unitPrice;

    stockUpdatesMap.set(item.productId, {
      productId: item.productId,
      productName: identity.productName,
      sku: identity.sku,
      uom: identity.uom,
      stockBefore: basePhysical,
      stockAfter,
      reservedStock,
      availableStock: Math.max(0, stockAfter - reservedStock),
      unitCost,
      inventoryValue: stockAfter * unitCost
    });

    movements.push({
      shopId,
      productId: item.productId,
      productName: identity.productName,
      sku: identity.sku || 'UNKNOWN',
      uom: identity.uom,
      projectId: MAIN_WAREHOUSE_PROJECT_ID,
      projectName: 'Main Store',
      type: MovementType.SALE_OUT,
      quantity: -Math.abs(qty),
      previousQuantity: basePhysical,
      newQuantity: stockAfter,
      currentStock: stockAfter,
      reason: `Sold via Invoice ${invoiceNumber}`,
      referenceType: 'SALES_INVOICE',
      referenceId: invoiceId,
      referenceNumber: invoiceNumber,
      unitCost: item.unitSellingPrice,
      userId: user?.uid || 'system',
      userName: user?.name || user?.email || 'Cashier'
    });

    processedLineItems.push({
      ...item,
      productName: identity.productName,
      sku: identity.sku || item.sku || 'SKU-GEN',
      uom: identity.uom || item.uom || 'unit',
      stockBefore: basePhysical,
      stockAfter
    });
  }

  return {
    processedLineItems,
    stockUpdates: Array.from(stockUpdatesMap.values()),
    movements
  };
}

// ==========================================
// NON-DESTRUCTIVE RECONCILIATION PLANNER
// ==========================================

export interface ReconciliationActionItem {
  kind: 'CREATE_OR_UPDATE_STOCK' | 'ENRICH_MOVEMENT' | 'ENRICH_PO_ITEM';
  collection: 'stocks' | 'stockMovements' | 'purchaseOrders';
  docId: string;
  productId?: string;
  productName?: string;
  reason: string;
  before: Record<string, any>;
  after: Record<string, any>;
}

export interface ReconciliationPreviewReport {
  shopId: string;
  generatedAt: string;
  dryRun: boolean;
  summary: {
    totalProductsScanned: number;
    stockMismatchesFound: number;
    movementsMissingIdentityOrProject: number;
    poItemsMissingName: number;
    totalPlannedActions: number;
  };
  actions: ReconciliationActionItem[];
}

export function buildReconciliationPlan(params: {
  shopId: string;
  products: Product[];
  stocks: Stock[];
  movements: StockMovement[];
  pos: PurchaseOrder[];
  grns: GRN[];
}): ReconciliationPreviewReport {
  const { shopId, products, stocks, movements, pos, grns } = params;
  const scopedProducts = filterTenantScoped(products as any[], shopId) as Product[];
  const scopedStocks = filterTenantScoped(stocks as any[], shopId) as Stock[];
  const scopedMovements = filterTenantScoped(movements as any[], shopId) as StockMovement[];
  const scopedPos = filterTenantScoped(pos as any[], shopId) as PurchaseOrder[];
  const scopedGrns = filterTenantScoped(grns as any[], shopId) as GRN[];

  const productsMap = new Map<string, Product>();
  scopedProducts.forEach(p => productsMap.set(p.id, p));

  const actions: ReconciliationActionItem[] = [];
  let stockMismatchesFound = 0;
  let movementsMissingIdentityOrProject = 0;
  let poItemsMissingName = 0;

  // 1. Detect unposted or mis-keyed stocks against canonical calculation
  for (const product of scopedProducts) {
    const info = calculateStockForProduct(
      product.id,
      MAIN_WAREHOUSE_PROJECT_ID,
      scopedMovements,
      scopedPos,
      scopedGrns,
      [],
      product.purchasePrice || product.unitPrice || 0,
      scopedStocks,
      shopId
    );

    const canonicalId = getCanonicalStockDocId(shopId, product.id, MAIN_WAREHOUSE_PROJECT_ID);
    const canonicalDoc = scopedStocks.find(s => s.id === canonicalId);
    const anyDoc = resolveAuthoritativeStockRecord(product.id, MAIN_WAREHOUSE_PROJECT_ID, scopedStocks, shopId);
    const storedQty = anyDoc ? safeNum(anyDoc.physicalStock ?? (anyDoc as any).quantity ?? 0) : null;

    const needsCanonicalWrite =
      (!canonicalDoc && (info.currentStock > 0 || anyDoc !== undefined)) ||
      (canonicalDoc !== undefined && safeNum(canonicalDoc.physicalStock ?? (canonicalDoc as any).quantity ?? 0) !== info.currentStock);

    if (needsCanonicalWrite) {
      stockMismatchesFound++;
      actions.push({
        kind: 'CREATE_OR_UPDATE_STOCK',
        collection: 'stocks',
        docId: canonicalId,
        productId: product.id,
        productName: product.name,
        reason: !canonicalDoc
          ? `Canonical stock document missing (existing stored qty: ${storedQty ?? 'none'}, reconciled stock: ${info.currentStock})`
          : `Stock mismatch: stored ${safeNum(canonicalDoc.physicalStock ?? (canonicalDoc as any).quantity)}, reconciled ${info.currentStock}`,
        before: canonicalDoc
          ? { physicalStock: canonicalDoc.physicalStock ?? (canonicalDoc as any).quantity, projectId: canonicalDoc.projectId }
          : { exists: false, legacyDocId: anyDoc?.id, legacyQty: storedQty },
        after: {
          id: canonicalId,
          shopId,
          projectId: MAIN_WAREHOUSE_PROJECT_ID,
          warehouseId: MAIN_WAREHOUSE_PROJECT_ID,
          productId: product.id,
          productName: product.name,
          sku: product.sku || '',
          uom: product.uom || (product as any).unit || 'unit',
          physicalStock: info.currentStock,
          quantity: info.currentStock,
          reservedStock: info.reservedStock,
          availableStock: info.availableStock,
          incomingQuantity: info.incomingQuantity,
          unitCost: info.unitCost,
          inventoryValue: info.inventoryValue
        }
      });
    }
  }

  // 2. Detect stockMovements missing projectId, shopId, or canonical productName/sku
  for (const m of scopedMovements) {
    const prod = productsMap.get(m.productId);
    const identity = resolveProductIdentity(m.productId, productsMap, m);
    const missingProject = !m.projectId;
    const genericName = prod && (isGenericProductName(m.productName) || m.productName !== prod.name);
    const missingSku = prod && (!m.sku || m.sku === 'Unknown') && Boolean(prod.sku);
    const missingShop = Boolean(shopId) && !(m as any).shopId;

    if (missingProject || genericName || missingSku || missingShop) {
      movementsMissingIdentityOrProject++;
      actions.push({
        kind: 'ENRICH_MOVEMENT',
        collection: 'stockMovements',
        docId: m.id,
        productId: m.productId,
        productName: identity.productName,
        reason: [
          missingProject ? 'missing projectId' : null,
          genericName ? `stale productName "${m.productName || ''}"` : null,
          missingSku ? 'missing sku' : null,
          missingShop ? 'missing shopId' : null
        ]
          .filter(Boolean)
          .join(', '),
        before: {
          shopId: (m as any).shopId || null,
          projectId: m.projectId || null,
          productName: m.productName || null,
          sku: m.sku || null
        },
        after: {
          ...(missingShop ? { shopId } : {}),
          ...(missingProject ? { projectId: MAIN_WAREHOUSE_PROJECT_ID, projectName: 'Main Store' } : {}),
          ...(genericName ? { productName: identity.productName, materialName: identity.productName } : {}),
          ...(missingSku ? { sku: identity.sku } : {})
        }
      });
    }
  }

  // 3. Detect PO items missing productName / sku
  for (const po of scopedPos) {
    const hasMissingItemName = (po.items || []).some(i => {
      const prod = productsMap.get(i.productId);
      return prod && (isGenericProductName(i.productName) || (!i.sku && Boolean(prod.sku)));
    });
    if (hasMissingItemName) {
      poItemsMissingName++;
      actions.push({
        kind: 'ENRICH_PO_ITEM',
        collection: 'purchaseOrders',
        docId: po.id,
        reason: `PO ${po.poNumber || po.id} has line items missing productName or sku`,
        before: {
          items: (po.items || []).map(i => ({ productId: i.productId, productName: i.productName, sku: i.sku }))
        },
        after: {
          items: (po.items || []).map(i => {
            const identity = resolveProductIdentity(i.productId, productsMap, i);
            return {
              ...i,
              productName: identity.productName,
              sku: identity.sku || i.sku || '',
              uom: identity.uom || i.uom || 'unit'
            };
          })
        }
      });
    }
  }

  return {
    shopId,
    generatedAt: new Date().toISOString(),
    dryRun: true,
    summary: {
      totalProductsScanned: scopedProducts.length,
      stockMismatchesFound,
      movementsMissingIdentityOrProject,
      poItemsMissingName,
      totalPlannedActions: actions.length
    },
    actions
  };
}

// ==========================================
// DEV-ONLY POS STOCK DIAGNOSTIC HELPER
// ==========================================

export interface PosStockDiagnostic {
  productName: string;
  productId: string;
  uom: string;
  shopId: string;
  stockLocation: string;
  canonicalStockDocId: string;
  rawStockDocuments: Array<{
    docId: string;
    shopId?: string;
    projectId?: string;
    physicalStock?: number;
    quantity?: number;
    reservedStock?: number;
    availableStock?: number;
    incomingQuantity?: number;
    ledgerSynced?: boolean;
    lastUpdated?: string;
  }>;
  canonicalPhysicalStock: number;
  reservedStock: number;
  availableStock: number;
  incomingQuantity: number;
  posMappedStock: number;
  cartRequestedQuantity: number;
  validationResult: 'SUFFICIENT' | 'INSUFFICIENT' | 'NO_CART_REQUEST';
  validationMessage: string;
}

export function buildPosStockDiagnostic(params: {
  product: Product;
  shopId: string;
  locationId?: string;
  stocks: Stock[];
  movements: StockMovement[];
  pos: PurchaseOrder[];
  grns: GRN[];
  reservations?: Reservation[];
  posMappedStock: number;
  cartRequestedQuantity: number;
}): PosStockDiagnostic {
  const {
    product,
    shopId,
    locationId = MAIN_WAREHOUSE_PROJECT_ID,
    stocks,
    movements,
    pos,
    grns,
    reservations = [],
    posMappedStock,
    cartRequestedQuantity
  } = params;

  const isWarehouse = locationId === MAIN_WAREHOUSE_PROJECT_ID || isMainStoreLocation(locationId);
  const scopedStocks = filterTenantScoped(stocks as any[], shopId) as Stock[];
  const matchingDocs = scopedStocks.filter(s => {
    if (s.productId !== product.id) return false;
    if (s.projectId === locationId) return true;
    return isWarehouse && isMainStoreLocation(s.projectId, (s as any).warehouseId);
  });

  const stockInfo = calculateStockForProduct(
    product.id,
    locationId,
    movements,
    pos,
    grns,
    reservations,
    product.sellingPrice || product.unitPrice || 0,
    stocks,
    shopId
  );

  let validationResult: PosStockDiagnostic['validationResult'] = 'NO_CART_REQUEST';
  let validationMessage = `Available: ${stockInfo.availableStock} ${product.uom || 'unit'} (not currently in cart)`;
  if (cartRequestedQuantity > 0) {
    if (stockInfo.availableStock >= cartRequestedQuantity) {
      validationResult = 'SUFFICIENT';
      validationMessage = `OK: Available ${stockInfo.availableStock} >= Requested ${cartRequestedQuantity}`;
    } else {
      validationResult = 'INSUFFICIENT';
      validationMessage = `Insufficient stock for ${product.name}. Available: ${stockInfo.availableStock}, Requested: ${cartRequestedQuantity}`;
    }
  }

  return {
    productName: product.name,
    productId: product.id,
    uom: product.uom || (product as any).unit || 'unit',
    shopId,
    stockLocation: locationId,
    canonicalStockDocId: getCanonicalStockDocId(shopId, product.id, locationId),
    rawStockDocuments: matchingDocs.map(d => ({
      docId: d.id,
      shopId: (d as any).shopId,
      projectId: d.projectId,
      physicalStock: d.physicalStock,
      quantity: (d as any).quantity,
      reservedStock: d.reservedStock,
      availableStock: d.availableStock,
      incomingQuantity: (d as any).incomingQuantity,
      ledgerSynced: (d as any).ledgerSynced,
      lastUpdated: d.lastUpdated
    })),
    canonicalPhysicalStock: stockInfo.currentStock,
    reservedStock: stockInfo.reservedStock,
    availableStock: stockInfo.availableStock,
    incomingQuantity: stockInfo.incomingQuantity,
    posMappedStock,
    cartRequestedQuantity,
    validationResult,
    validationMessage
  };
}

// ==========================================
// RETAIL INVENTORY DASHBOARD AGGREGATION (SSOT)
// ==========================================

export type RetailStockStatus = 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';

export type RetailSortOption =
  | 'NAME_ASC'
  | 'NAME_DESC'
  | 'STOCK_ASC'
  | 'STOCK_DESC'
  | 'VALUE_DESC';

export interface RetailInventoryRow {
  productId: string;
  productName: string;
  sku: string;
  barcode: string;
  category: string;
  brand: string;
  uom: string;
  currentStock: number;
  incomingStock: number;
  availableStock: number;
  reservedStock: number;
  reorderLevel: number;
  minStockLevel: number;
  reorderStatus: RetailStockStatus;
  reorderStatusLabel: 'In Stock' | 'Low Stock' | 'Out of Stock';
  unitCost: number;
  sellingPrice: number;
  stockValue: number;
  product: Product;
}

export interface RetailDashboardSummary {
  totalActiveProducts: number;
  totalPhysicalUnits: number;
  totalInventoryValuation: number;
  lowStockProducts: number;
  outOfStockProducts: number;
  incomingPOQuantity: number;
}

export function isActiveCatalogProduct(product: Product): boolean {
  if (!product || (product as any).isDeleted) return false;
  const normalizedStatus = product.status ? String(product.status).trim().toUpperCase() : '';
  return (
    normalizedStatus !== 'INACTIVE' &&
    normalizedStatus !== 'ARCHIVED' &&
    normalizedStatus !== 'DISCONTINUED' &&
    normalizedStatus !== 'DELETED'
  );
}

export function getRetailReorderThreshold(product: Product): number {
  const parseThreshold = (raw: unknown): number | null => {
    if (raw === undefined || raw === null) return null;
    if (typeof raw === 'string' && raw.trim() === '') return null;
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) return null;
    return num;
  };

  const explicitReorder = parseThreshold(product.reorderLevel);
  if (explicitReorder !== null) {
    return explicitReorder;
  }
  const explicitMin = parseThreshold(product.minStockLevel);
  if (explicitMin !== null) {
    return explicitMin;
  }
  return 10;
}

export function getRetailReorderStatus(
  currentStock: number,
  reorderThreshold: number
): { status: RetailStockStatus; label: 'In Stock' | 'Low Stock' | 'Out of Stock' } {
  if (currentStock <= 0) {
    return { status: 'OUT_OF_STOCK', label: 'Out of Stock' };
  }
  if (currentStock <= reorderThreshold) {
    return { status: 'LOW_STOCK', label: 'Low Stock' };
  }
  return { status: 'IN_STOCK', label: 'In Stock' };
}

export function computeRetailInventoryRows(params: {
  shopId: string;
  products: Product[];
  stocks: Stock[];
  movements: StockMovement[];
  pos: PurchaseOrder[];
  grns: GRN[];
  reservations?: Reservation[];
}): { rows: RetailInventoryRow[]; summary: RetailDashboardSummary } {
  const { shopId, products, stocks, movements, pos, grns, reservations = [] } = params;

  const scopedProducts = (filterTenantScoped(products as any[], shopId) as Product[]).filter(
    isActiveCatalogProduct
  );

  let totalPhysicalUnits = 0;
  let totalInventoryValuation = 0;
  let lowStockProducts = 0;
  let outOfStockProducts = 0;
  let incomingPOQuantity = 0;

  const precomputed = buildStockCalculationIndex(
    movements,
    pos,
    grns,
    stocks,
    reservations,
    shopId,
    MAIN_WAREHOUSE_PROJECT_ID
  );

  const rows: RetailInventoryRow[] = scopedProducts.map(product => {
    const unitCostFallback = safeNum(product.purchasePrice ?? product.unitPrice ?? 0);
    const stockInfo = calculateStockForProduct(
      product.id,
      MAIN_WAREHOUSE_PROJECT_ID,
      movements,
      pos,
      grns,
      reservations,
      unitCostFallback,
      stocks,
      shopId,
      { precomputed }
    );

    const identity = resolveProductIdentity(product.id, [product], {
      productName: product.name,
      sku: product.sku,
      uom: product.uom || (product as any).unit,
      unitPrice: unitCostFallback
    });

    const reorderLevel = getRetailReorderThreshold(product);
    const minStockLevel = safeNum(product.minStockLevel ?? reorderLevel);
    const { status, label } = getRetailReorderStatus(stockInfo.currentStock, reorderLevel);

    const stockValue = safeNum(stockInfo.inventoryValue);

    totalPhysicalUnits += stockInfo.currentStock;
    totalInventoryValuation += stockValue;
    incomingPOQuantity += stockInfo.incomingQuantity;
    if (status === 'LOW_STOCK') lowStockProducts++;
    if (status === 'OUT_OF_STOCK') outOfStockProducts++;

    return {
      productId: product.id,
      productName: identity.productName,
      sku: identity.sku || '',
      barcode: (product.barcode || '').trim(),
      category: (product.category || 'Uncategorized').trim(),
      brand: (product.brand || '').trim(),
      uom: identity.uom,
      currentStock: stockInfo.currentStock,
      incomingStock: stockInfo.incomingQuantity,
      availableStock: stockInfo.availableStock,
      reservedStock: stockInfo.reservedStock,
      reorderLevel,
      minStockLevel,
      reorderStatus: status,
      reorderStatusLabel: label,
      unitCost: stockInfo.unitCost,
      sellingPrice: safeNum(product.sellingPrice ?? product.unitPrice ?? 0),
      stockValue,
      product
    };
  });

  return {
    rows,
    summary: {
      totalActiveProducts: rows.length,
      totalPhysicalUnits,
      totalInventoryValuation,
      lowStockProducts,
      outOfStockProducts,
      incomingPOQuantity
    }
  };
}

export function filterAndSortRetailInventoryRows(
  rows: RetailInventoryRow[],
  filters: {
    search?: string;
    category?: string;
    status?: 'ALL' | RetailStockStatus;
    sortBy?: RetailSortOption;
  }
): RetailInventoryRow[] {
  const q = (filters.search || '').trim().toLowerCase();
  const category = filters.category || 'ALL';
  const status = filters.status || 'ALL';
  const sortBy = filters.sortBy || 'NAME_ASC';

  const filtered = rows.filter(row => {
    if (category !== 'ALL' && row.category !== category) return false;
    if (status !== 'ALL' && row.reorderStatus !== status) return false;
    if (!q) return true;
    return (
      row.productName.toLowerCase().includes(q) ||
      row.sku.toLowerCase().includes(q) ||
      row.barcode.toLowerCase().includes(q) ||
      row.category.toLowerCase().includes(q) ||
      row.brand.toLowerCase().includes(q)
    );
  });

  return [...filtered].sort((a, b) => {
    switch (sortBy) {
      case 'NAME_DESC':
        return b.productName.localeCompare(a.productName);
      case 'STOCK_ASC':
        return a.currentStock - b.currentStock || a.productName.localeCompare(b.productName);
      case 'STOCK_DESC':
        return b.currentStock - a.currentStock || a.productName.localeCompare(b.productName);
      case 'VALUE_DESC':
        return b.stockValue - a.stockValue || a.productName.localeCompare(b.productName);
      case 'NAME_ASC':
      default:
        return a.productName.localeCompare(b.productName);
    }
  });
}

