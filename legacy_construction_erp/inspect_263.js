import fs from 'fs';

const data = JSON.parse(fs.readFileSync('audit_dump_complete.json', 'utf8'));

const { purchaseOrders, grns, purchaseRequisitions, materialPriceHistory } = data;

console.log("Looking for 0BV3kPoSp9Wef9qvi2vR or PO-2026-263:");
const p263 = purchaseOrders.filter(p => p.id === '0BV3kPoSp9Wef9qvi2vR' || p.poNumber === 'PO-2026-263');
console.log("POs found:", JSON.stringify(p263, null, 2));

const g263 = grns.filter(g => g.poNumber === 'PO-2026-263');
console.log("GRNs referencing PO-2026-263:", JSON.stringify(g263.map(g => ({
  id: g.id,
  grnNumber: g.grnNumber,
  poNumber: g.poNumber,
  poId: g.poId,
  vendorName: g.vendorName,
  vendorId: g.vendorId,
  totalAmount: g.totalAmount,
  projectId: g.projectId,
  items: g.items
})), null, 2));
