import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export const safeNum = (v: any): number => Number.isFinite(Number(v)) ? Number(v) : 0;

export type StockStatus = 'NO_STOCK' | 'LOW_STOCK' | 'IN_STOCK';

export function getStockStatus(currentStock: number, minStockLevel: number): StockStatus {
  if (currentStock <= 0) return 'NO_STOCK';
  if (currentStock < minStockLevel) return 'LOW_STOCK';
  return 'IN_STOCK';
}

export function getStockStatusColor(status: StockStatus): string {
  switch (status) {
    case 'NO_STOCK': return 'bg-red-100 text-red-800';
    case 'LOW_STOCK': return 'bg-yellow-100 text-yellow-800';
    case 'IN_STOCK': return 'bg-green-100 text-green-800';
    default: return 'bg-slate-100 text-slate-800';
  }
}

export function calculateMRStatusInfo(
  mr: { status?: string; items?: Array<{ quantityRequested?: number; warehouseStock?: number; quantityAvailable?: number; warehouseFulfillmentQuantity?: number; procurementQuantity?: number }>; issuedAt?: string },
  linkedPr?: any,
  linkedPo?: any,
  linkedDc?: any,
  linkedGrn?: any
): { status: string; badgeLabel: string; badgeClass: string } {
  const items = mr?.items || [];
  const totalRequired = items.reduce((sum, i) => sum + (i.quantityRequested || 0), 0);
  const whFulfilled = items.reduce((sum, i) => {
    const whStock = i.warehouseStock !== undefined ? i.warehouseStock : (i.quantityAvailable || 0);
    const fulfillment = i.warehouseFulfillmentQuantity !== undefined ? i.warehouseFulfillmentQuantity : Math.min(whStock, i.quantityRequested || 0);
    return sum + fulfillment;
  }, 0);
  const procurementQty = items.reduce((sum, i) => {
    const whStock = i.warehouseStock !== undefined ? i.warehouseStock : (i.quantityAvailable || 0);
    const fulfillment = i.warehouseFulfillmentQuantity !== undefined ? i.warehouseFulfillmentQuantity : Math.min(whStock, i.quantityRequested || 0);
    const procurement = i.procurementQuantity !== undefined ? i.procurementQuantity : Math.max(0, (i.quantityRequested || 0) - fulfillment);
    return sum + procurement;
  }, 0);

  const isIssuedActually = mr?.status === 'ISSUED' || (linkedDc && (linkedDc.dcType === 'INTERNAL' || linkedDc.dcType === 'internal')) || mr?.issuedAt;

  if (mr?.status === 'REJECTED') {
    return { status: 'REJECTED', badgeLabel: 'Rejected', badgeClass: 'bg-red-50 text-red-700 border-red-200' };
  }

  // 8. Site GRN Completed -> Completed (Green)
  if (linkedGrn && (linkedGrn.status === 'COMPLETED' || linkedGrn.status === 'APPROVED')) {
    return { status: 'COMPLETED', badgeLabel: 'Completed', badgeClass: 'bg-green-50 text-green-700 border-green-200' };
  }

  // 3. Delivery Challan / Vendor Dispatch Exists -> Vendor Dispatch (Purple)
  if (linkedDc && (linkedDc.status === 'APPROVED' || linkedDc.status === 'DELIVERED' || linkedDc.status === 'Dispatched' || linkedDc.dcType === 'VENDOR' || linkedDc.dcType === 'vendor')) {
    return { status: 'VENDOR DISPATCH', badgeLabel: 'Vendor Dispatch', badgeClass: 'bg-purple-50 text-purple-700 border-purple-200' };
  }

  // 2. Purchase Order Exists -> PO Created (Blue)
  if (linkedPo || (linkedPr && linkedPr.status === 'CONVERTED_TO_PO')) {
    return { status: 'PO CREATED', badgeLabel: 'PO Created', badgeClass: 'bg-blue-50 text-blue-700 border-blue-200' };
  }

  // 1. Warehouse Fulfilment = 0 AND Procurement Quantity > 0 AND No Purchase Order -> Waiting for Procurement (Orange)
  if (whFulfilled === 0 && procurementQty > 0 && !linkedPo) {
    return { status: 'WAITING FOR PROCUREMENT', badgeLabel: 'Waiting for Procurement', badgeClass: 'bg-orange-50 text-orange-700 border-orange-200' };
  }

  // 6. Warehouse Issue Quantity = Required Quantity -> Issued (Green)
  if (totalRequired > 0 && whFulfilled === totalRequired && isIssuedActually) {
    return { status: 'ISSUED', badgeLabel: 'Issued', badgeClass: 'bg-green-50 text-green-700 border-green-200' };
  }

  // 7. Warehouse Issue Quantity > 0 AND Warehouse Issue Quantity < Required Quantity -> Partially Issued (Teal)
  if (whFulfilled > 0 && whFulfilled < totalRequired) {
    return { status: 'PARTIALLY ISSUED', badgeLabel: 'Partially Issued', badgeClass: 'bg-teal-50 text-teal-700 border-teal-200' };
  }

  // 4. GRN Created but Warehouse Stock not Updated -> GRN Pending (Yellow)
  if (linkedGrn && linkedGrn.status === 'PENDING') {
    return { status: 'GRN PENDING', badgeLabel: 'GRN Pending', badgeClass: 'bg-yellow-50 text-yellow-700 border-yellow-200' };
  }

  // 5. Warehouse Inventory Updated after GRN -> Ready for Issue (Indigo)
  if (whFulfilled > 0 && whFulfilled === totalRequired && !isIssuedActually) {
    return { status: 'READY FOR ISSUE', badgeLabel: 'Ready for Issue', badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
  }

  if (mr?.status === 'APPROVED') {
    return { status: 'APPROVED', badgeLabel: 'Approved', badgeClass: 'bg-green-50 text-green-700 border-green-200' };
  }

  return { status: 'PENDING', badgeLabel: 'Pending', badgeClass: 'bg-blue-50 text-blue-700 border-blue-200' };
}

export function cleanObject<T>(obj: T): T {
  if (obj === undefined || obj === null) {
    return obj;
  }
  if (typeof obj === 'number') {
    if (isNaN(obj) || !isFinite(obj)) return 0 as any;
    return obj;
  }
  if (typeof obj !== 'object') {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj
      .filter(item => item !== undefined)
      .map(item => cleanObject(item)) as any;
  }
  const result: any = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      result[key] = cleanObject(value);
    }
  }
  return result;
}

export function formatMaterialName(name: string | undefined): string {
  if (!name) return 'Product not found';
  
  if (/^[a-zA-Z0-9_-]{10,30}$/.test(name)) {
    return 'Product not found';
  }
  
  // Replace dashes, underscores, and multiple spaces with a single space
  let formatted = name.replace(/[-_]/g, ' ').replace(/\s+/g, ' ').trim();
  
  // Common acronyms to preserve as uppercase
  const commonAcronyms = ['PVC', 'GI', 'LED', 'COB', 'MCB', 'MCCB', 'RCCB', 'ACB', 'MCC', 'LAN', 'CAT6', 'UPS', 'OPC', 'PPC', 'HSN', 'UOM', 'PO', 'GRN', 'XYZ'];
  
  formatted = formatted
    .split(' ')
    .map(word => {
      if (!word) return '';
      const upperWord = word.toUpperCase();
      if (commonAcronyms.includes(upperWord)) {
        return upperWord;
      }
      
      // Keep "1.5mm", "10mm", "0.75mm", "50kg" formatted nicely (lowercase or mixed is fine, let's keep word as-is or capitalize)
      if (/^\d+(\.\d+)?[a-zA-Z]+$/.test(word)) {
        return word;
      }
      
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');

  return formatted;
}

