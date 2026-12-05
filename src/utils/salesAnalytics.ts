import {
  ImportRowError,
  Product,
  SalesImport,
  SalesInvoice,
  SalesRecord,
  SalesReturn
} from '../types.js';
import { filterTenantScoped, isActiveCatalogProduct } from './inventory.js';
import { ParsedSalesImportRow } from './salesProductDiscovery.js';

export type SalesSourceFilter = 'ALL' | 'POS_INVOICE' | 'SALES_IMPORT';
export type SalesTrendGranularity = 'DAILY' | 'WEEKLY' | 'MONTHLY';

export interface SalesAnalyticsInput {
  shopId: string;
  products?: Product[];
  salesInvoices?: SalesInvoice[];
  salesReturns?: SalesReturn[];
  salesRecords?: SalesRecord[];
  salesImports?: SalesImport[];
  startDate?: string;
  endDate?: string;
  sourceFilter?: SalesSourceFilter;
}

export interface SalesOverviewMetrics {
  totalRevenue: number;
  posRevenue: number;
  importedRevenue: number;
  totalUnitsSold: number;
  posUnitsSold: number;
  importedUnitsSold: number;
  totalTaxCollected: number;
  posTransactionCount: number;
  importedRecordCount: number;
  totalTransactions: number | null;
  isTransactionCountExact: boolean;
  averageTransactionValue: number | null;
  isAverageTransactionValueSupported: boolean;
  averageTransactionValueNote: string;
}

export interface SalesTrendPoint {
  bucketKey: string;
  label: string;
  posRevenue: number;
  importedRevenue: number;
  totalRevenue: number;
  posUnits: number;
  importedUnits: number;
  totalUnits: number;
  posTransactions: number;
  importedRecords: number;
}

export interface ProductSalesReportRow {
  productId: string;
  productName: string;
  sku: string;
  category: string;
  uom: string;
  quantitySold: number;
  posQuantitySold: number;
  importedQuantitySold: number;
  totalRevenue: number;
  posRevenue: number;
  importedRevenue: number;
  salesRecordCount: number;
  posLineCount: number;
  importRecordCount: number;
  revenueSharePct: number;
}

export interface NormalizedImportHistoryRow {
  importId: string;
  fileName: string;
  importedAt: string;
  periodStart: string;
  periodEnd: string;
  totalRows: number;
  successfulRows: number;
  failedRows: number;
  skippedRows: number;
  duplicateRows: number;
  skippedOrDuplicateRows: number;
  status: SalesImport['status'];
  rowErrors: ImportRowError[];
}

export interface SalesAnalyticsSummary {
  overview: SalesOverviewMetrics;
  trends: {
    daily: SalesTrendPoint[];
    weekly: SalesTrendPoint[];
    monthly: SalesTrendPoint[];
  };
  productReports: ProductSalesReportRow[];
  topSellingProducts: ProductSalesReportRow[];
  lowSellingProducts: ProductSalesReportRow[];
  filteredInvoices: SalesInvoice[];
  filteredImportedRecords: SalesRecord[];
  importHistory: NormalizedImportHistoryRow[];
}

const EXCLUDED_RETURN_STATUSES = new Set([
  'PENDING',
  'DRAFT',
  'REJECTED',
  'CANCELLED',
  'VOIDED'
]);

const MONTH_NAMES_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
];

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export function extractAnalyticsDateKey(rawDate?: unknown): string {
  if (rawDate === undefined || rawDate === null || rawDate === '') return '';

  if (typeof rawDate === 'object') {
    const obj = rawDate as any;
    if (typeof obj.toDate === 'function') {
      const d = obj.toDate();
      return d instanceof Date && !Number.isNaN(d.getTime())
        ? d.toISOString().substring(0, 10)
        : '';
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
    if (rawDate >= 20000 && rawDate <= 80000) {
      const d = new Date(Math.round((rawDate - 25569) * 86400 * 1000));
      return Number.isNaN(d.getTime()) ? '' : d.toISOString().substring(0, 10);
    }
    const d = new Date(rawDate);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString().substring(0, 10);
  }

  const trimmed = String(rawDate).trim();
  if (!trimmed) return '';

  if (/^\d{5}(\.\d+)?$/.test(trimmed)) {
    const serial = Number(trimmed);
    if (serial >= 20000 && serial <= 80000) {
      const d = new Date(Math.round((serial - 25569) * 86400 * 1000));
      return Number.isNaN(d.getTime()) ? '' : d.toISOString().substring(0, 10);
    }
  }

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

function isWithinDateBounds(dateKey: string, startKey: string, endKey: string): boolean {
  if (!dateKey) return false;
  if (startKey && dateKey < startKey) return false;
  if (endKey && dateKey > endKey) return false;
  return true;
}

function formatDayLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  return `${String(d).padStart(2, '0')} ${MONTH_NAMES_SHORT[m - 1] || m}`;
}

function getMondayWeekStartKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayOfWeek = dt.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  dt.setUTCDate(dt.getUTCDate() + diffToMonday);
  return dt.toISOString().substring(0, 10);
}

function formatWeekLabel(weekStartKey: string): string {
  return `Wk ${formatDayLabel(weekStartKey)}`;
}

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  return `${MONTH_NAMES_SHORT[m - 1] || m} ${y}`;
}

export function resolveImportedRecordRevenue(
  record: SalesRecord,
  catalogById?: Map<string, Product>
): number {
  const explicitTotal = Number(record.totalSalesAmount);
  if (Number.isFinite(explicitTotal) && explicitTotal > 0) {
    return round2(explicitTotal);
  }
  const qty = Number(record.quantitySold);
  if (!Number.isFinite(qty) || qty <= 0) return 0;

  const recordPrice = Number(record.unitSellingPrice);
  if (Number.isFinite(recordPrice) && recordPrice > 0) {
    return round2(qty * recordPrice);
  }

  const prod = catalogById?.get(String(record.productId || '').trim());
  const fallbackPrice = Number(prod?.sellingPrice ?? prod?.unitPrice ?? 0);
  if (Number.isFinite(fallbackPrice) && fallbackPrice > 0) {
    return round2(qty * fallbackPrice);
  }

  return 0;
}

export function buildImportRowErrors(
  parsedRows: ParsedSalesImportRow[],
  ignoredGroupKeys: Set<string> = new Set(),
  maxEntries: number = 150
): {
  rowErrors: ImportRowError[];
  failedRows: number;
  skippedRows: number;
} {
  const rowErrors: ImportRowError[] = [];
  let failedRows = 0;
  let skippedRows = 0;

  for (const row of parsedRows) {
    const isValidRow = row.errors.length === 0 && row.matchedProduct !== null;
    if (isValidRow) continue;

    const isIgnored = Boolean(
      row.discoveryGroupKey && ignoredGroupKeys.has(row.discoveryGroupKey)
    );

    if (isIgnored) {
      skippedRows++;
    } else {
      failedRows++;
    }

    if (rowErrors.length >= maxEntries) continue;

    let errorType = 'VALIDATION_ERROR';
    let errorMessage = row.errors.join('; ') || 'Invalid or unmatched row';
    let resolutionStatus = 'UNRESOLVED';

    if (isIgnored) {
      errorType = 'SKIPPED_IGNORED';
      errorMessage = 'Product was marked "Ignore for Now" during import review';
      resolutionStatus = 'IGNORED';
    } else if (row.matchStatus === 'NEW_PRODUCT') {
      errorType = 'NEW_PRODUCT_UNRESOLVED';
    } else if (row.matchStatus === 'AMBIGUOUS') {
      errorType = 'AMBIGUOUS_MATCH';
    } else if (row.matchStatus === 'UNMATCHED') {
      errorType = 'UNMATCHED_PRODUCT';
    }

    rowErrors.push({
      rowNumber: row.rowNumber,
      sourceData: {
        identifier: String(row.productIdentifier || '').slice(0, 120),
        sku: String(row.extractedSku || '').slice(0, 64),
        quantity: row.quantity,
        saleDate: String(row.saleDate || '').slice(0, 40)
      },
      errorType,
      errorMessage,
      resolutionStatus
    });
  }

  return { rowErrors, failedRows, skippedRows };
}

export function normalizeImportHistory(
  salesImports: SalesImport[],
  shopId: string
): NormalizedImportHistoryRow[] {
  const cleanShopId = String(shopId || '').trim();
  if (!cleanShopId) return [];

  const scoped = filterTenantScoped(salesImports as any[], cleanShopId) as SalesImport[];

  return [...scoped]
    .sort(
      (a, b) =>
        (new Date(b.appliedAt || b.createdAt || 0).getTime() || 0) -
        (new Date(a.appliedAt || a.createdAt || 0).getTime() || 0)
    )
    .map((imp) => {
      const totalRows = Math.max(0, Number(imp.totalRows) || 0);
      const successfulRows = Math.max(0, Number(imp.validRows) || 0);
      const duplicateRows = Math.max(0, Number(imp.duplicateRows) || 0);
      const explicitSkipped = Number(imp.skippedRows);
      const rowErrors = Array.isArray(imp.rowErrors) ? imp.rowErrors : [];
      const ignoredFromErrors = rowErrors.filter(
        (e) => e.errorType === 'SKIPPED_IGNORED' || e.resolutionStatus === 'IGNORED'
      ).length;
      const skippedRows = Number.isFinite(explicitSkipped)
        ? Math.max(0, explicitSkipped)
        : ignoredFromErrors;

      const explicitFailed = Number(imp.failedRows);
      const fallbackInvalid = Math.max(0, Number(imp.invalidRows) || 0);
      const failedRows = Number.isFinite(explicitFailed)
        ? Math.max(0, explicitFailed)
        : Math.max(0, fallbackInvalid - skippedRows);

      const skippedOrDuplicateRows = duplicateRows + skippedRows;

      return {
        importId: imp.importId || (imp as any).id || '',
        fileName: imp.fileName || 'Unnamed import',
        importedAt: imp.appliedAt || imp.createdAt || '',
        periodStart: imp.periodStart || '',
        periodEnd: imp.periodEnd || '',
        totalRows,
        successfulRows,
        failedRows,
        skippedRows,
        duplicateRows,
        skippedOrDuplicateRows,
        status: imp.status || 'APPLIED',
        rowErrors
      };
    });
}

export function computeSalesAnalytics(input: SalesAnalyticsInput): SalesAnalyticsSummary {
  const cleanShopId = String(input.shopId || '').trim();
  const sourceFilter: SalesSourceFilter = input.sourceFilter || 'ALL';
  const startKey = extractAnalyticsDateKey(input.startDate);
  const endKey = extractAnalyticsDateKey(input.endDate);

  if (!cleanShopId) {
    return {
      overview: {
        totalRevenue: 0,
        posRevenue: 0,
        importedRevenue: 0,
        totalUnitsSold: 0,
        posUnitsSold: 0,
        importedUnitsSold: 0,
        totalTaxCollected: 0,
        posTransactionCount: 0,
        importedRecordCount: 0,
        totalTransactions: 0,
        isTransactionCountExact: true,
        averageTransactionValue: null,
        isAverageTransactionValueSupported: false,
        averageTransactionValueNote: 'No active shop selected.'
      },
      trends: { daily: [], weekly: [], monthly: [] },
      productReports: [],
      topSellingProducts: [],
      lowSellingProducts: [],
      filteredInvoices: [],
      filteredImportedRecords: [],
      importHistory: []
    };
  }

  const scopedProducts = filterTenantScoped((input.products || []) as any[], cleanShopId) as Product[];
  const scopedInvoices = filterTenantScoped((input.salesInvoices || []) as any[], cleanShopId) as SalesInvoice[];
  const scopedReturns = filterTenantScoped((input.salesReturns || []) as any[], cleanShopId) as SalesReturn[];
  const scopedRecords = filterTenantScoped((input.salesRecords || []) as any[], cleanShopId) as SalesRecord[];
  const scopedImports = filterTenantScoped((input.salesImports || []) as any[], cleanShopId) as SalesImport[];

  const catalogById = new Map<string, Product>();
  const catalogBySku = new Map<string, Product>();
  scopedProducts.forEach((p) => {
    if ((p as any).isDeleted) return;
    catalogById.set(p.id, p);
    const skuKey = String(p.sku || '').trim().toLowerCase();
    if (skuKey && !catalogBySku.has(skuKey)) {
      catalogBySku.set(skuKey, p);
    }
  });

  // Track import batch statuses when available so FAILED/PREVIEW imports don't pollute analytics
  const importStatusById = new Map<string, SalesImport['status']>();
  scopedImports.forEach((imp) => {
    const id = String(imp.importId || (imp as any).id || '').trim();
    if (id) importStatusById.set(id, imp.status);
  });

  // 1. Pre-aggregate approved/completed POS sales returns to net against finalized invoices
  const seenReturnKeys = new Set<string>();
  const returnedQtyByInvIdProd = new Map<string, number>();
  const returnedQtyByInvNumProd = new Map<string, number>();
  const returnedRefundByInvIdProd = new Map<string, number>();
  const returnedRefundByInvNumProd = new Map<string, number>();
  const returnedTotalByInvId = new Map<string, number>();
  const returnedTotalByInvNum = new Map<string, number>();

  scopedReturns.forEach((ret) => {
    if ((ret as any).isDeleted) return;
    const status = String(ret.status || (ret as any).approvalStatus || '')
      .trim()
      .toUpperCase();
    if (status && EXCLUDED_RETURN_STATUSES.has(status)) return;

    const dedupeKey = String(ret.id || (ret as any).returnId || ret.returnNumber || '').trim();
    if (dedupeKey) {
      if (seenReturnKeys.has(dedupeKey)) return;
      seenReturnKeys.add(dedupeKey);
    }

    const invId = String(ret.invoiceId || '').trim();
    const invNum = String(ret.invoiceNumber || '').trim().toLowerCase();
    if (!invId && !invNum) return;

    let itemRefundSum = 0;
    const items = ret.returnedItems || (ret as any).items || [];
    items.forEach((item: any) => {
      const pid = String(item?.productId || '').trim();
      const qty = Math.max(0, Number(item?.quantity ?? item?.qty) || 0);
      const refund = Math.max(0, Number(item?.refundAmount) || 0);
      itemRefundSum += refund;
      if (!pid) return;

      if (invId) {
        const k = `${invId}::${pid}`;
        returnedQtyByInvIdProd.set(k, (returnedQtyByInvIdProd.get(k) || 0) + qty);
        returnedRefundByInvIdProd.set(k, (returnedRefundByInvIdProd.get(k) || 0) + refund);
      }
      if (invNum) {
        const k = `${invNum}::${pid}`;
        returnedQtyByInvNumProd.set(k, (returnedQtyByInvNumProd.get(k) || 0) + qty);
        returnedRefundByInvNumProd.set(k, (returnedRefundByInvNumProd.get(k) || 0) + refund);
      }
    });

    const totalRefund = Math.max(0, Number(ret.totalRefundAmount) || itemRefundSum);
    if (invId) {
      returnedTotalByInvId.set(invId, (returnedTotalByInvId.get(invId) || 0) + totalRefund);
    }
    if (invNum) {
      returnedTotalByInvNum.set(invNum, (returnedTotalByInvNum.get(invNum) || 0) + totalRefund);
    }
  });

  // Accumulators
  const dailyMap = new Map<string, SalesTrendPoint>();
  const weeklyMap = new Map<string, SalesTrendPoint>();
  const monthlyMap = new Map<string, SalesTrendPoint>();
  const productMap = new Map<string, ProductSalesReportRow>();

  const ensureTrendBucket = (
    map: Map<string, SalesTrendPoint>,
    bucketKey: string,
    label: string
  ): SalesTrendPoint => {
    let bucket = map.get(bucketKey);
    if (!bucket) {
      bucket = {
        bucketKey,
        label,
        posRevenue: 0,
        importedRevenue: 0,
        totalRevenue: 0,
        posUnits: 0,
        importedUnits: 0,
        totalUnits: 0,
        posTransactions: 0,
        importedRecords: 0
      };
      map.set(bucketKey, bucket);
    }
    return bucket;
  };

  const ensureProductRow = (
    productId: string,
    fallbackName: string,
    fallbackSku?: string,
    fallbackUom?: string
  ): ProductSalesReportRow => {
    const prod = catalogById.get(productId);
    const existing = productMap.get(productId);
    if (existing) return existing;

    const row: ProductSalesReportRow = {
      productId,
      productName: prod?.name || fallbackName || 'Unknown Product',
      sku: prod?.sku || fallbackSku || 'N/A',
      category: prod?.category || 'General',
      uom: prod?.uom || fallbackUom || 'Unit',
      quantitySold: 0,
      posQuantitySold: 0,
      importedQuantitySold: 0,
      totalRevenue: 0,
      posRevenue: 0,
      importedRevenue: 0,
      salesRecordCount: 0,
      posLineCount: 0,
      importRecordCount: 0,
      revenueSharePct: 0
    };
    productMap.set(productId, row);
    return row;
  };

  // Seed active catalog products with zero sales so Low-Selling ranking highlights slow/zero movers too
  scopedProducts.forEach((prod) => {
    if (!isActiveCatalogProduct(prod)) return;
    ensureProductRow(prod.id, prod.name, prod.sku, prod.uom);
  });

  // 2. Process Finalized POS Invoices (always track counted IDs/numbers to guard against overlap)
  const seenInvoiceKeys = new Set<string>();
  const countedInvoiceIds = new Set<string>();
  const countedInvoiceNumbers = new Set<string>();

  const filteredInvoices: SalesInvoice[] = [];
  let posRevenue = 0;
  let posUnitsSold = 0;
  let totalTaxCollected = 0;
  let posTransactionCount = 0;

  scopedInvoices.forEach((inv) => {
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

    if (sourceFilter === 'SALES_IMPORT') return;

    const dateKey = extractAnalyticsDateKey(inv.invoiceDate || inv.finalizedAt || inv.createdAt);
    if (!isWithinDateBounds(dateKey, startKey, endKey)) return;

    const grossTotal = Math.max(0, Number(inv.grandTotal) || 0);
    const returnedTotal =
      (invId ? returnedTotalByInvId.get(invId) : undefined) ??
      (invNum ? returnedTotalByInvNum.get(invNum) : undefined) ??
      0;
    const netInvoiceRevenue = round2(Math.max(0, grossTotal - returnedTotal));
    const returnRatio = grossTotal > 0 ? netInvoiceRevenue / grossTotal : 1;

    let invUnits = 0;
    const lineItems = inv.lineItems || (inv as any).items || [];
    lineItems.forEach((item: any) => {
      const grossQty = Math.max(0, Number(item?.quantity ?? item?.qty) || 0);
      if (grossQty <= 0) return;

      const rawPid = String(item?.productId || '').trim();
      const matchedBySku = !rawPid && item?.sku ? catalogBySku.get(String(item.sku).trim().toLowerCase()) : undefined;
      const productId = rawPid || matchedBySku?.id || `sku:${String(item?.sku || item?.productName || 'unknown')}`;

      const retQty =
        (invId ? returnedQtyByInvIdProd.get(`${invId}::${productId}`) : undefined) ??
        (invNum ? returnedQtyByInvNumProd.get(`${invNum}::${productId}`) : undefined) ??
        0;
      const netQty = Math.max(0, grossQty - retQty);

      const grossLineRev = Math.max(0, Number(item?.lineTotal) || 0);
      const retLineRev =
        (invId ? returnedRefundByInvIdProd.get(`${invId}::${productId}`) : undefined) ??
        (invNum ? returnedRefundByInvNumProd.get(`${invNum}::${productId}`) : undefined) ??
        0;
      const netLineRev = round2(Math.max(0, grossLineRev - retLineRev));

      invUnits += netQty;

      const pRow = ensureProductRow(productId, item?.productName, item?.sku, item?.uom);
      pRow.posQuantitySold += netQty;
      pRow.quantitySold += netQty;
      pRow.posRevenue = round2(pRow.posRevenue + netLineRev);
      pRow.totalRevenue = round2(pRow.totalRevenue + netLineRev);
      pRow.posLineCount += 1;
      pRow.salesRecordCount += 1;
    });

    filteredInvoices.push(inv);
    posRevenue = round2(posRevenue + netInvoiceRevenue);
    posUnitsSold += invUnits;
    totalTaxCollected = round2(totalTaxCollected + Math.max(0, Number(inv.totalTax) || 0) * returnRatio);
    posTransactionCount += 1;

    // Trends
    const dBucket = ensureTrendBucket(dailyMap, dateKey, formatDayLabel(dateKey));
    dBucket.posRevenue = round2(dBucket.posRevenue + netInvoiceRevenue);
    dBucket.totalRevenue = round2(dBucket.totalRevenue + netInvoiceRevenue);
    dBucket.posUnits += invUnits;
    dBucket.totalUnits += invUnits;
    dBucket.posTransactions += 1;

    const weekKey = getMondayWeekStartKey(dateKey);
    const wBucket = ensureTrendBucket(weeklyMap, weekKey, formatWeekLabel(weekKey));
    wBucket.posRevenue = round2(wBucket.posRevenue + netInvoiceRevenue);
    wBucket.totalRevenue = round2(wBucket.totalRevenue + netInvoiceRevenue);
    wBucket.posUnits += invUnits;
    wBucket.totalUnits += invUnits;
    wBucket.posTransactions += 1;

    const monthKey = dateKey.substring(0, 7);
    const mBucket = ensureTrendBucket(monthlyMap, monthKey, formatMonthLabel(monthKey));
    mBucket.posRevenue = round2(mBucket.posRevenue + netInvoiceRevenue);
    mBucket.totalRevenue = round2(mBucket.totalRevenue + netInvoiceRevenue);
    mBucket.posUnits += invUnits;
    mBucket.totalUnits += invUnits;
    mBucket.posTransactions += 1;
  });

  // 3. Process Imported Sales Records (never fabricate invoices; never double-count linked invoices)
  const seenSalesRecordIds = new Set<string>();
  const filteredImportedRecords: SalesRecord[] = [];
  let importedRevenue = 0;
  let importedUnitsSold = 0;
  let importedRecordCount = 0;

  if (sourceFilter !== 'POS_INVOICE') {
    scopedRecords.forEach((rec) => {
      if ((rec as any).isDeleted) return;

      const recId = String(rec.salesRecordId || (rec as any).id || '').trim();
      if (recId) {
        if (seenSalesRecordIds.has(recId)) return;
        seenSalesRecordIds.add(recId);
      }

      if (rec.importId && importStatusById.has(rec.importId)) {
        if (importStatusById.get(rec.importId) !== 'APPLIED') return;
      }

      // Guard against double-counting if an imported record references an already-counted POS invoice
      const linkedInvId = String((rec as any).invoiceId || '').trim();
      const linkedInvNum = String((rec as any).invoiceNumber || '').trim().toLowerCase();
      if (
        (linkedInvId && countedInvoiceIds.has(linkedInvId)) ||
        (linkedInvNum && countedInvoiceNumbers.has(linkedInvNum))
      ) {
        return;
      }

      const dateKey = extractAnalyticsDateKey(rec.saleDate || rec.createdAt);
      if (!isWithinDateBounds(dateKey, startKey, endKey)) return;

      const qty = Math.max(0, Number(rec.quantitySold) || 0);
      if (qty <= 0) return;

      const rev = resolveImportedRecordRevenue(rec, catalogById);

      const rawPid = String(rec.productId || '').trim();
      const skuFallback = rec.sku ? catalogBySku.get(String(rec.sku).trim().toLowerCase()) : undefined;
      const productId = rawPid || skuFallback?.id || `sku:${String(rec.sku || rec.productName || 'unknown')}`;

      filteredImportedRecords.push(rec);
      importedRevenue = round2(importedRevenue + rev);
      importedUnitsSold += qty;
      importedRecordCount += 1;

      const pRow = ensureProductRow(productId, rec.productName, rec.sku, rec.unit);
      pRow.importedQuantitySold += qty;
      pRow.quantitySold += qty;
      pRow.importedRevenue = round2(pRow.importedRevenue + rev);
      pRow.totalRevenue = round2(pRow.totalRevenue + rev);
      pRow.importRecordCount += 1;
      pRow.salesRecordCount += 1;

      const dBucket = ensureTrendBucket(dailyMap, dateKey, formatDayLabel(dateKey));
      dBucket.importedRevenue = round2(dBucket.importedRevenue + rev);
      dBucket.totalRevenue = round2(dBucket.totalRevenue + rev);
      dBucket.importedUnits += qty;
      dBucket.totalUnits += qty;
      dBucket.importedRecords += 1;

      const weekKey = getMondayWeekStartKey(dateKey);
      const wBucket = ensureTrendBucket(weeklyMap, weekKey, formatWeekLabel(weekKey));
      wBucket.importedRevenue = round2(wBucket.importedRevenue + rev);
      wBucket.totalRevenue = round2(wBucket.totalRevenue + rev);
      wBucket.importedUnits += qty;
      wBucket.totalUnits += qty;
      wBucket.importedRecords += 1;

      const monthKey = dateKey.substring(0, 7);
      const mBucket = ensureTrendBucket(monthlyMap, monthKey, formatMonthLabel(monthKey));
      mBucket.importedRevenue = round2(mBucket.importedRevenue + rev);
      mBucket.totalRevenue = round2(mBucket.totalRevenue + rev);
      mBucket.importedUnits += qty;
      mBucket.totalUnits += qty;
      mBucket.importedRecords += 1;
    });
  }

  const totalRevenue = round2(posRevenue + importedRevenue);
  const totalUnitsSold = posUnitsSold + importedUnitsSold;

  // Transaction & Average Transaction Value semantics:
  // POS invoices represent checkout transactions with grandTotal; imported rows may represent
  // daily/product aggregates without transaction IDs. Therefore ATV is strictly computed only
  // when POS invoice transactions exist in the active scope.
  const isAverageTransactionValueSupported =
    sourceFilter !== 'SALES_IMPORT' && posTransactionCount > 0;
  const averageTransactionValue = isAverageTransactionValueSupported
    ? round2(posRevenue / posTransactionCount)
    : null;

  let averageTransactionValueNote = '';
  if (isAverageTransactionValueSupported) {
    averageTransactionValueNote =
      importedRecordCount > 0
        ? `Based on ${posTransactionCount} POS invoice${posTransactionCount === 1 ? '' : 's'} (imported rows excluded)`
        : `Across ${posTransactionCount} finalized POS bill${posTransactionCount === 1 ? '' : 's'}`;
  } else if (importedRecordCount > 0) {
    averageTransactionValueNote =
      'Not supported for imported sales rows without transaction IDs';
  } else {
    averageTransactionValueNote = 'Requires at least 1 finalized POS transaction';
  }

  const productReports = Array.from(productMap.values())
    .map((row) => ({
      ...row,
      revenueSharePct: totalRevenue > 0 ? round2((row.totalRevenue / totalRevenue) * 100) : 0
    }))
    .sort((a, b) => {
      if (b.totalRevenue !== a.totalRevenue) return b.totalRevenue - a.totalRevenue;
      if (b.quantitySold !== a.quantitySold) return b.quantitySold - a.quantitySold;
      return a.productName.localeCompare(b.productName);
    });

  const soldProducts = productReports.filter((p) => p.quantitySold > 0 || p.totalRevenue > 0);
  const topSellingProducts = soldProducts.slice(0, 5);

  const lowSellingProducts = [...productReports]
    .sort((a, b) => {
      if (a.quantitySold !== b.quantitySold) return a.quantitySold - b.quantitySold;
      if (a.totalRevenue !== b.totalRevenue) return a.totalRevenue - b.totalRevenue;
      return a.productName.localeCompare(b.productName);
    })
    .slice(0, 5);

  const sortBuckets = (map: Map<string, SalesTrendPoint>) =>
    Array.from(map.values()).sort((a, b) => a.bucketKey.localeCompare(b.bucketKey));

  const totalTransactions =
    sourceFilter === 'POS_INVOICE'
      ? posTransactionCount
      : sourceFilter === 'SALES_IMPORT'
        ? null
        : posTransactionCount > 0 && importedRecordCount === 0
          ? posTransactionCount
          : posTransactionCount;

  return {
    overview: {
      totalRevenue,
      posRevenue,
      importedRevenue,
      totalUnitsSold,
      posUnitsSold,
      importedUnitsSold,
      totalTaxCollected,
      posTransactionCount,
      importedRecordCount,
      totalTransactions,
      isTransactionCountExact: importedRecordCount === 0,
      averageTransactionValue,
      isAverageTransactionValueSupported,
      averageTransactionValueNote
    },
    trends: {
      daily: sortBuckets(dailyMap),
      weekly: sortBuckets(weeklyMap),
      monthly: sortBuckets(monthlyMap)
    },
    productReports,
    topSellingProducts,
    lowSellingProducts,
    filteredInvoices,
    filteredImportedRecords,
    importHistory: normalizeImportHistory(scopedImports, cleanShopId)
  };
}
