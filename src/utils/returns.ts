import {
  GoodsReceipt,
  GRN,
  MAIN_WAREHOUSE_PROJECT_ID,
  Product,
  PurchaseOrder,
  PurchaseReturnLineItem,
  PurchaseReturnReasonCategory,
  ReturnToVendor,
  SalesInvoice,
  SalesReturn,
  SalesReturnLineItem,
  Stock
} from '../types';
import { safeNum } from '../lib/utils';
import { roundMoney } from './paymentUtils';
import {
  filterTenantScoped,
  matchesShopScope,
  resolveAuthoritativeStockRecord,
  resolveProductIdentity
} from './inventory';

export const PURCHASE_RETURN_REASONS: PurchaseReturnReasonCategory[] = [
  'Damaged Goods',
  'Expired Products',
  'Wrong Product Received',
  'Excess Quantity',
  'Quality Issue',
  'Other'
];

export const SALES_RETURN_REASONS = [
  'Defective / Damaged Item',
  'Expired Product',
  'Wrong Item Delivered',
  'Customer Changed Mind',
  'Quality Issue',
  'Billing Error',
  'Other'
] as const;

export interface EligiblePurchaseReturnItem extends PurchaseReturnLineItem {
  currentStock: number;
  maxAllowedQty: number;
}

export interface EligibleSalesReturnItem {
  productId: string;
  productName: string;
  sku: string;
  uom: string;
  soldQty: number;
  previouslyReturnedQty: number;
  availableReturnQty: number;
  unitRefundPrice: number;
  gstPercent: number;
}

export interface UnifiedReturnHistoryEntry {
  id: string;
  returnNumber: string;
  returnType: 'PURCHASE_RETURN' | 'SALES_RETURN';
  partyName: string;
  partySubtext: string;
  date: string;
  itemCount: number;
  totalQuantity: number;
  itemsSummary: string;
  returnValue: number;
  status: string;
  refundStatus?: string;
  sourceType: 'PO' | 'GRN' | 'INVOICE' | 'MANUAL';
  referenceLabel: string;
  reason: string;
  remarks?: string;
  rawPurchaseReturn?: ReturnToVendor;
  rawSalesReturn?: SalesReturn;
}

function roundQty(n: number): number {
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

export function extractPurchaseReturnLines(rtv: ReturnToVendor): Array<{ productId: string; quantity: number; lineTotal: number }> {
  if (Array.isArray(rtv.items) && rtv.items.length > 0) {
    return rtv.items.map(i => ({
      productId: String(i.productId || '').trim(),
      quantity: Math.max(0, safeNum(i.returnQty)),
      lineTotal: Math.max(0, safeNum(i.lineTotal))
    }));
  }
  return [
    {
      productId: String(rtv.productId || '').trim(),
      quantity: Math.max(0, safeNum(rtv.quantity)),
      lineTotal: Math.max(0, safeNum(rtv.totalReturnValue))
    }
  ];
}

export function getPreviouslyReturnedPurchaseMap(
  existingReturns: ReturnToVendor[],
  shopId: string,
  filter: { poId?: string; poNumber?: string; grnId?: string; grnNumber?: string }
): Map<string, number> {
  const map = new Map<string, number>();
  const scoped = filterTenantScoped(existingReturns as any[], shopId) as ReturnToVendor[];

  const targetPoId = String(filter.poId || '').trim();
  const targetPoNum = String(filter.poNumber || '').trim().toLowerCase();
  const targetGrnId = String(filter.grnId || '').trim();
  const targetGrnNum = String(filter.grnNumber || '').trim().toLowerCase();

  for (const rtv of scoped) {
    if (String(rtv.status || '').toUpperCase() === 'REJECTED') continue;

    const rtvPoId = String(rtv.poId || '').trim();
    const rtvPoNum = String(rtv.poNumber || rtv.poRef || '').trim().toLowerCase();
    const rtvGrnId = String(rtv.grnId || '').trim();
    const rtvGrnNum = String(rtv.grnNumber || rtv.grnRef || '').trim().toLowerCase();

    let matches = false;
    if (targetGrnId || targetGrnNum) {
      if ((targetGrnId && rtvGrnId === targetGrnId) || (targetGrnNum && rtvGrnNum === targetGrnNum)) {
        matches = true;
      } else if (!rtvGrnId && !rtvGrnNum && ((targetPoId && rtvPoId === targetPoId) || (targetPoNum && rtvPoNum === targetPoNum))) {
        // Also count returns booked directly against the parent PO so total returns never exceed PO receipt
        matches = true;
      }
    } else if (targetPoId || targetPoNum) {
      if ((targetPoId && rtvPoId === targetPoId) || (targetPoNum && rtvPoNum === targetPoNum)) {
        matches = true;
      }
    }

    if (!matches) continue;

    for (const line of extractPurchaseReturnLines(rtv)) {
      if (!line.productId || line.quantity <= 0) continue;
      map.set(line.productId, roundQty((map.get(line.productId) || 0) + line.quantity));
    }
  }

  return map;
}

export function getEligiblePurchaseReturnItems(params: {
  shopId: string;
  po?: PurchaseOrder | null;
  grn?: GRN | null;
  goodsReceipt?: GoodsReceipt | null;
  allGoodsReceipts?: GoodsReceipt[];
  allGrns?: GRN[];
  products: Product[];
  stocks: Stock[];
  stockQtyByProductId?: Record<string, number>;
  existingPurchaseReturns: ReturnToVendor[];
}): EligiblePurchaseReturnItem[] {
  const {
    shopId,
    po,
    grn,
    goodsReceipt,
    allGoodsReceipts = [],
    allGrns = [],
    products,
    stocks,
    stockQtyByProductId,
    existingPurchaseReturns
  } = params;

  const scopedProducts = filterTenantScoped(products as any[], shopId) as Product[];
  const scopedStocks = filterTenantScoped(stocks as any[], shopId) as Stock[];

  const getCurrentPhysicalStock = (productId: string): number => {
    if (stockQtyByProductId && productId in stockQtyByProductId) {
      return Math.max(0, safeNum(stockQtyByProductId[productId]));
    }
    const stockRec = resolveAuthoritativeStockRecord(productId, MAIN_WAREHOUSE_PROJECT_ID, scopedStocks, shopId);
    return Math.max(0, safeNum(stockRec?.physicalStock ?? (stockRec as any)?.quantity ?? 0));
  };

  // Determine received line items from GRN / GoodsReceipt / PO
  const receivedByProduct = new Map<string, {
    productId: string;
    productName: string;
    sku: string;
    uom: string;
    receivedQty: number;
    purchasePrice: number;
  }>();

  if (goodsReceipt) {
    for (const item of goodsReceipt.items || []) {
      const qty = Math.max(0, safeNum(item.newlyReceivedQty));
      if (qty <= 0) continue;
      const identity = resolveProductIdentity(item.productId, scopedProducts, {
        productName: item.productName,
        uom: item.uom,
        unitPrice: item.unitPrice
      });
      const existing = receivedByProduct.get(identity.productId);
      const price = safeNum(item.unitPrice) > 0 ? safeNum(item.unitPrice) : identity.unitPrice;
      receivedByProduct.set(identity.productId, {
        productId: identity.productId,
        productName: identity.productName,
        sku: identity.sku,
        uom: identity.uom,
        receivedQty: roundQty((existing?.receivedQty || 0) + qty),
        purchasePrice: roundMoney(price)
      });
    }
  } else if (grn) {
    for (const item of grn.items || []) {
      const qty = Math.max(0, safeNum(item.receivedQuantity));
      if (qty <= 0) continue;
      const identity = resolveProductIdentity(item.productId, scopedProducts, {
        productName: item.productName || item.name,
        sku: item.sku,
        uom: item.uom,
        unitPrice: item.unitCost
      });
      const existing = receivedByProduct.get(identity.productId);
      const price = safeNum(item.unitCost) > 0 ? safeNum(item.unitCost) : identity.unitPrice;
      receivedByProduct.set(identity.productId, {
        productId: identity.productId,
        productName: identity.productName,
        sku: identity.sku,
        uom: identity.uom,
        receivedQty: roundQty((existing?.receivedQty || 0) + qty),
        purchasePrice: roundMoney(price)
      });
    }
  } else if (po) {
    const receiptsForPo = filterTenantScoped(allGoodsReceipts as any[], shopId).filter(
      (r: any) => r.poId === po.id || (po.poNumber && r.poNumber === po.poNumber)
    ) as GoodsReceipt[];
    const grnsForPo = filterTenantScoped(allGrns as any[], shopId).filter(
      (g: any) => g.poId === po.id
    ) as GRN[];

    const receiptQtyByProduct = new Map<string, number>();
    for (const r of receiptsForPo) {
      for (const li of r.items || []) {
        receiptQtyByProduct.set(li.productId, roundQty((receiptQtyByProduct.get(li.productId) || 0) + Math.max(0, safeNum(li.newlyReceivedQty))));
      }
    }
    for (const g of grnsForPo) {
      for (const li of g.items || []) {
        receiptQtyByProduct.set(li.productId, roundQty((receiptQtyByProduct.get(li.productId) || 0) + Math.max(0, safeNum(li.receivedQuantity))));
      }
    }

    const isReceivedStatus = ['PARTIAL_RECEIVED', 'PARTIALLY_RECEIVED', 'FULLY_RECEIVED', 'RECEIVED', 'CLOSED'].includes(
      String(po.status || '').toUpperCase()
    );

    for (const item of po.items || []) {
      const explicitReceived = Math.max(0, safeNum(item.quantityReceived));
      const grnSum = receiptQtyByProduct.get(item.productId) || 0;
      const fallbackOrdered = explicitReceived === 0 && grnSum === 0 && ['FULLY_RECEIVED', 'RECEIVED', 'CLOSED'].includes(String(po.status || '').toUpperCase())
        ? Math.max(0, safeNum(item.quantityOrdered))
        : 0;
      const receivedQty = Math.max(explicitReceived, grnSum, fallbackOrdered);
      if (receivedQty <= 0 && !isReceivedStatus) continue;
      if (receivedQty <= 0) continue;

      const identity = resolveProductIdentity(item.productId, scopedProducts, {
        productName: item.productName || item.name,
        sku: item.sku,
        uom: item.uom,
        unitPrice: item.unitPrice
      });
      const price = safeNum(item.unitPrice) > 0 ? safeNum(item.unitPrice) : identity.unitPrice;
      const existing = receivedByProduct.get(identity.productId);
      receivedByProduct.set(identity.productId, {
        productId: identity.productId,
        productName: identity.productName,
        sku: identity.sku,
        uom: identity.uom,
        receivedQty: roundQty((existing?.receivedQty || 0) + receivedQty),
        purchasePrice: roundMoney(price)
      });
    }
  }

  const prevReturnedMap = getPreviouslyReturnedPurchaseMap(existingPurchaseReturns, shopId, {
    poId: po?.id || goodsReceipt?.poId || grn?.poId,
    poNumber: po?.poNumber || goodsReceipt?.poNumber,
    grnId: goodsReceipt?.receiptId || grn?.id,
    grnNumber: grn?.grnNumber
  });

  const rows: EligiblePurchaseReturnItem[] = [];
  for (const entry of receivedByProduct.values()) {
    const previouslyReturnedQty = prevReturnedMap.get(entry.productId) || 0;
    const availableReturnQty = Math.max(0, roundQty(entry.receivedQty - previouslyReturnedQty));
    const currentStock = getCurrentPhysicalStock(entry.productId);
    const maxAllowedQty = Math.max(0, roundQty(Math.min(availableReturnQty, currentStock)));

    rows.push({
      productId: entry.productId,
      productName: entry.productName,
      sku: entry.sku,
      uom: entry.uom,
      receivedQty: entry.receivedQty,
      previouslyReturnedQty,
      availableReturnQty,
      returnQty: 0,
      purchasePrice: entry.purchasePrice,
      lineTotal: 0,
      currentStock,
      maxAllowedQty
    });
  }

  return rows;
}

export function getEligibleSalesReturnItems(params: {
  invoice: SalesInvoice;
  existingSalesReturns: SalesReturn[];
  products: Product[];
}): EligibleSalesReturnItem[] {
  const { invoice, existingSalesReturns, products } = params;
  const scopedReturns = filterTenantScoped(existingSalesReturns as any[], invoice.shopId) as SalesReturn[];
  const scopedProducts = filterTenantScoped(products as any[], invoice.shopId) as Product[];

  const prevReturnedMap = new Map<string, number>();
  for (const ret of scopedReturns) {
    const st = String(ret.status || '').toUpperCase();
    if (st === 'REJECTED' || st === 'CANCELLED' || st === 'VOIDED') continue;

    const matchesId = invoice.id && ret.invoiceId === invoice.id;
    const matchesNumber =
      invoice.invoiceNumber &&
      ret.invoiceNumber &&
      ret.invoiceNumber.trim().toLowerCase() === invoice.invoiceNumber.trim().toLowerCase();

    if (!matchesId && !matchesNumber) continue;

    for (const item of ret.returnedItems || []) {
      const pid = String(item.productId || '').trim();
      const qty = Math.max(0, safeNum(item.quantity));
      if (!pid || qty <= 0) continue;
      prevReturnedMap.set(pid, roundQty((prevReturnedMap.get(pid) || 0) + qty));
    }
  }

  const soldMerged = new Map<string, {
    productId: string;
    productName: string;
    sku: string;
    uom: string;
    soldQty: number;
    totalLineValue: number;
    gstPercent: number;
  }>();

  for (const li of invoice.lineItems || []) {
    const qty = Math.max(0, safeNum(li.quantity));
    if (qty <= 0) continue;
    const identity = resolveProductIdentity(li.productId, scopedProducts, {
      productName: li.productName,
      sku: li.sku,
      uom: li.uom,
      unitPrice: li.unitSellingPrice
    });
    const lineValue = safeNum(li.lineTotal) > 0 ? safeNum(li.lineTotal) : roundMoney(qty * safeNum(li.unitSellingPrice));
    const existing = soldMerged.get(identity.productId);
    soldMerged.set(identity.productId, {
      productId: identity.productId,
      productName: identity.productName,
      sku: identity.sku || li.sku || '',
      uom: identity.uom || li.uom || 'unit',
      soldQty: roundQty((existing?.soldQty || 0) + qty),
      totalLineValue: roundMoney((existing?.totalLineValue || 0) + lineValue),
      gstPercent: safeNum(li.gstPercent)
    });
  }

  const rows: EligibleSalesReturnItem[] = [];
  for (const entry of soldMerged.values()) {
    const previouslyReturnedQty = prevReturnedMap.get(entry.productId) || 0;
    const availableReturnQty = Math.max(0, roundQty(entry.soldQty - previouslyReturnedQty));
    const unitRefundPrice = entry.soldQty > 0 ? roundMoney(entry.totalLineValue / entry.soldQty) : 0;

    rows.push({
      productId: entry.productId,
      productName: entry.productName,
      sku: entry.sku,
      uom: entry.uom,
      soldQty: entry.soldQty,
      previouslyReturnedQty,
      availableReturnQty,
      unitRefundPrice,
      gstPercent: entry.gstPercent
    });
  }

  return rows;
}

export function validatePurchaseReturnSubmission(params: {
  shopId: string;
  supplierId: string;
  supplierName: string;
  sourceType: 'PO' | 'GRN' | 'MANUAL';
  manualRef?: string;
  reasonCategory: string;
  remarks?: string;
  items: Array<{
    productId: string;
    productName: string;
    returnQty: number;
    availableReturnQty?: number;
    currentStock: number;
    purchasePrice: number;
  }>;
}): { valid: boolean; errors: string[]; totalQuantity: number; totalReturnValue: number } {
  const errors: string[] = [];
  if (!String(params.shopId || '').trim()) {
    errors.push('Active shop ID is required.');
  }
  if (!String(params.supplierId || '').trim() || !String(params.supplierName || '').trim()) {
    errors.push('Please select a valid supplier.');
  }
  if (!String(params.reasonCategory || '').trim()) {
    errors.push('Please select a return reason.');
  }
  if (params.sourceType === 'MANUAL' && !String(params.manualRef || '').trim() && !String(params.remarks || '').trim()) {
    errors.push('Manual supplier returns require a reference note or remarks.');
  }

  const selected = (params.items || []).filter(i => safeNum(i.returnQty) > 0);
  if (selected.length === 0) {
    errors.push('Select at least one product with return quantity greater than 0.');
  }

  let totalQuantity = 0;
  let totalReturnValue = 0;

  for (const item of selected) {
    const qty = safeNum(item.returnQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      errors.push(`${item.productName}: Return quantity must be greater than 0.`);
      continue;
    }
    if (params.sourceType !== 'MANUAL' && item.availableReturnQty !== undefined && qty > item.availableReturnQty) {
      errors.push(`${item.productName}: Cannot return ${qty} — only ${item.availableReturnQty} eligible from received quantity.`);
    }
    if (qty > safeNum(item.currentStock)) {
      errors.push(`${item.productName}: Cannot return ${qty} — current main store stock is only ${item.currentStock}.`);
    }
    totalQuantity = roundQty(totalQuantity + qty);
    totalReturnValue = roundMoney(totalReturnValue + roundMoney(qty * Math.max(0, safeNum(item.purchasePrice))));
  }

  return {
    valid: errors.length === 0,
    errors,
    totalQuantity,
    totalReturnValue
  };
}

export function validateSalesReturnSubmission(params: {
  shopId: string;
  sourceType: 'INVOICE' | 'MANUAL';
  invoice?: SalesInvoice | null;
  customerName: string;
  reason: string;
  items: Array<{
    productId: string;
    productName: string;
    quantity: number;
    availableReturnQty?: number;
    unitPrice: number;
  }>;
}): { valid: boolean; errors: string[]; totalQuantity: number; totalRefundAmount: number } {
  const errors: string[] = [];
  if (!String(params.shopId || '').trim()) {
    errors.push('Active shop ID is required.');
  }
  if (params.sourceType === 'INVOICE') {
    if (!params.invoice) {
      errors.push('Original sales invoice must be selected.');
    } else if (!matchesShopScope(params.invoice.shopId, params.shopId)) {
      errors.push('Selected invoice does not belong to your active shop.');
    } else if (params.invoice.invoiceStatus === 'CANCELLED') {
      errors.push('Cancelled invoices cannot accept sales returns.');
    }
  } else if (!String(params.customerName || '').trim()) {
    errors.push('Customer name is required for manual sales return.');
  }

  if (!String(params.reason || '').trim()) {
    errors.push('Please provide a return reason.');
  }

  const selected = (params.items || []).filter(i => safeNum(i.quantity) > 0);
  if (selected.length === 0) {
    errors.push('Select at least one returned product with quantity greater than 0.');
  }

  let totalQuantity = 0;
  let totalRefundAmount = 0;

  for (const item of selected) {
    const qty = safeNum(item.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      errors.push(`${item.productName}: Return quantity must be greater than 0.`);
      continue;
    }
    if (params.sourceType === 'INVOICE' && item.availableReturnQty !== undefined && qty > item.availableReturnQty) {
      errors.push(`${item.productName}: Return quantity (${qty}) exceeds remaining eligible quantity (${item.availableReturnQty}).`);
    }
    totalQuantity = roundQty(totalQuantity + qty);
    totalRefundAmount = roundMoney(totalRefundAmount + roundMoney(qty * Math.max(0, safeNum(item.unitPrice))));
  }

  return {
    valid: errors.length === 0,
    errors,
    totalQuantity,
    totalRefundAmount
  };
}

export function buildUnifiedReturnHistory(params: {
  shopId: string;
  purchaseReturns: ReturnToVendor[];
  salesReturns: SalesReturn[];
}): UnifiedReturnHistoryEntry[] {
  const { shopId, purchaseReturns, salesReturns } = params;
  const scopedPurchase = filterTenantScoped(purchaseReturns as any[], shopId) as ReturnToVendor[];
  const scopedSales = filterTenantScoped(salesReturns as any[], shopId) as SalesReturn[];

  const entries: UnifiedReturnHistoryEntry[] = [];

  for (const rtv of scopedPurchase) {
    const lines = extractPurchaseReturnLines(rtv);
    const totalQty = safeNum(rtv.totalQuantity) > 0
      ? safeNum(rtv.totalQuantity)
      : lines.reduce((sum, l) => sum + l.quantity, 0);
    const totalVal = safeNum(rtv.totalReturnValue) > 0
      ? roundMoney(safeNum(rtv.totalReturnValue))
      : roundMoney(lines.reduce((sum, l) => sum + l.lineTotal, 0));

    const itemCount = Array.isArray(rtv.items) && rtv.items.length > 0 ? rtv.items.length : 1;
    const firstItemName = Array.isArray(rtv.items) && rtv.items.length > 0
      ? rtv.items[0].productName
      : rtv.productName;
    const itemsSummary = itemCount > 1
      ? `${firstItemName} (+${itemCount - 1} more) · ${totalQty} units`
      : `${firstItemName} · ${totalQty} units`;

    const refParts: string[] = [];
    if (rtv.poNumber || rtv.poRef) refParts.push(`PO: ${rtv.poNumber || rtv.poRef}`);
    if (rtv.grnNumber || rtv.grnRef) refParts.push(`GRN: ${rtv.grnNumber || rtv.grnRef}`);

    entries.push({
      id: rtv.id,
      returnNumber: rtv.returnNumber || rtv.rtvNumber || rtv.id,
      returnType: 'PURCHASE_RETURN',
      partyName: rtv.supplierName || rtv.vendorName || 'Supplier',
      partySubtext: 'Supplier Return',
      date: rtv.returnDate || rtv.createdAt,
      itemCount,
      totalQuantity: totalQty,
      itemsSummary,
      returnValue: totalVal,
      status: String(rtv.status || 'COMPLETED').toUpperCase(),
      sourceType: rtv.sourceType || (rtv.grnId || rtv.grnRef ? 'GRN' : rtv.poId || rtv.poRef ? 'PO' : 'MANUAL'),
      referenceLabel: refParts.length > 0 ? refParts.join(' · ') : 'Manual Return',
      reason: rtv.reasonCategory ? `${rtv.reasonCategory}${rtv.reason && rtv.reason !== rtv.reasonCategory ? `: ${rtv.reason}` : ''}` : rtv.reason,
      remarks: rtv.remarks,
      rawPurchaseReturn: rtv
    });
  }

  for (const sr of scopedSales) {
    const lines = sr.returnedItems || [];
    const totalQty = lines.reduce((sum, i) => sum + Math.max(0, safeNum(i.quantity)), 0);
    const firstItemName = lines[0]?.productName || 'Item';
    const itemsSummary = lines.length > 1
      ? `${firstItemName} (+${lines.length - 1} more) · ${totalQty} units`
      : `${firstItemName} · ${totalQty} units`;

    entries.push({
      id: sr.id,
      returnNumber: sr.returnNumber || sr.id,
      returnType: 'SALES_RETURN',
      partyName: sr.customerName?.trim() || 'Walk-in Customer',
      partySubtext: sr.customerMobile ? sr.customerMobile : 'Customer Return',
      date: sr.returnDate || sr.createdAt,
      itemCount: lines.length,
      totalQuantity: totalQty,
      itemsSummary,
      returnValue: roundMoney(safeNum(sr.totalRefundAmount)),
      status: String(sr.status || 'COMPLETED').toUpperCase(),
      refundStatus: sr.refundStatus || (sr.condition === 'RESELLABLE' ? 'REFUNDED' : 'ADJUSTED'),
      sourceType: sr.sourceType || (sr.invoiceId ? 'INVOICE' : 'MANUAL'),
      referenceLabel: sr.invoiceNumber ? `Inv: ${sr.invoiceNumber}` : 'Manual Return',
      reason: sr.reason,
      remarks: sr.remarks,
      rawSalesReturn: sr
    });
  }

  return entries.sort((a, b) => {
    const tA = new Date(a.date || 0).getTime() || 0;
    const tB = new Date(b.date || 0).getTime() || 0;
    return tB - tA;
  });
}
