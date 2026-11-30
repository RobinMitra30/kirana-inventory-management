import fs from 'fs';

const data = JSON.parse(fs.readFileSync('audit_dump_complete.json', 'utf8'));

const {
  purchaseOrders, purchaseRequisitions, grns, virtualWarehouseReceipts,
  materialPriceHistory, auditLogs, audit_logs, vendors, products,
  stocks, stockMovements, projectReturns, systemBackups, projects,
  reservations, materialRequirements
} = data;

console.log('Total POs in DB:', purchaseOrders.length);
console.log('Total GRNs in DB:', grns.length);
console.log('Total PRs in DB:', purchaseRequisitions.length);
console.log('Total VWRs in DB:', virtualWarehouseReceipts.length);
console.log('Total MPH in DB:', materialPriceHistory.length);
console.log('Total AuditLogs in DB:', auditLogs.length + audit_logs.length);

// Check all PO numbers referenced anywhere
const poNumbersInPOs = new Set(purchaseOrders.map(p => p.poNumber));
const poNumbersInGRNs = new Set(grns.map(g => g.poNumber).filter(Boolean));
const poNumbersInMPH = new Set(materialPriceHistory.map(m => m.poNumber).filter(Boolean));

console.log('\n--- PO Numbers in GRNs but NOT in purchaseOrders ---');
poNumbersInGRNs.forEach(poNum => {
  if (!poNumbersInPOs.has(poNum)) {
    const matchingGrns = grns.filter(g => g.poNumber === poNum);
    console.log(`PO Number: ${poNum} | In GRNs:`, matchingGrns.map(g => `${g.grnNumber} (Vendor: ${g.vendorName}, Total: ₹${g.totalAmount})`));
  }
});

console.log('\n--- PO Numbers in MPH but NOT in purchaseOrders ---');
poNumbersInMPH.forEach(poNum => {
  if (!poNumbersInPOs.has(poNum)) {
    const matchingMph = materialPriceHistory.filter(m => m.poNumber === poNum);
    console.log(`PO Number: ${poNum} | In MPH count: ${matchingMph.length}`);
  }
});

console.log('\n--- Detailed List of all 35 Purchase Orders in DB ---');
purchaseOrders.sort((a, b) => (a.poNumber || '').localeCompare(b.poNumber || '')).forEach(p => {
  const v = vendors.find(x => x.id === p.vendorId);
  console.log(`${(p.poNumber || 'NO_PO').padEnd(14)} | DocID: ${p.id.padEnd(24)} | Vendor: ${(v ? v.name : (p.vendorName || 'UNKNOWN')).padEnd(30)} | Status: ${(p.status || '').padEnd(10)} | PayMode: ${(p.paymentMode || '').padEnd(8)} | Subtotal: ₹${String(p.subtotal).padEnd(8)} | Total: ₹${String(p.totalAmount).padEnd(8)} | Project: ${p.projectName || p.projectId}`);
});

console.log('\n--- Detailed List of all 39 GRNs in DB ---');
grns.sort((a, b) => (a.grnNumber || '').localeCompare(b.grnNumber || '')).forEach(g => {
  console.log(`${(g.grnNumber || 'NO_GRN').padEnd(16)} | DocID: ${g.id.padEnd(24)} | PO: ${(g.poNumber || 'NO_PO').padEnd(14)} | Vendor: ${(g.vendorName || 'UNKNOWN').padEnd(30)} | Status: ${(g.status || '').padEnd(10)} | Total: ₹${String(g.totalAmount).padEnd(8)} | Project: ${g.projectId}`);
});
