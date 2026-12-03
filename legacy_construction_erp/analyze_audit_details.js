import fs from 'fs';

const data = JSON.parse(fs.readFileSync('audit_dump_complete.json', 'utf8'));

const {
  purchaseOrders, purchaseRequisitions, grns, virtualWarehouseReceipts,
  materialPriceHistory, auditLogs, audit_logs, vendors, products,
  stocks, stockMovements, projectReturns, systemBackups, projects,
  reservations, materialRequirements
} = data;

console.log('=== VENDOR ANALYSIS ===');
const targetVendorNames = [
  'Om Sai Marbles & Tiles (Wow)',
  'Agrawal paints and hardware',
  'Monu Traders',
  'Shiv and company',
  'Vijay sales',
  'WOW ceramic',
  'Vijay electrical',
  'Vijay POP'
];

targetVendorNames.forEach(vName => {
  const v = vendors.find(x => x.name.toLowerCase() === vName.toLowerCase());
  console.log(`\n--------------------------------------------------`);
  console.log(`VENDOR: ${vName} (ID: ${v ? v.id : 'NOT FOUND'})`);
  
  // 1. POs matching vendorId or vendorName
  const matchingPOs = purchaseOrders.filter(p => 
    p.vendorId === (v ? v.id : '---') || 
    (p.vendorName && p.vendorName.toLowerCase() === vName.toLowerCase())
  );
  console.log(`Active POs (${matchingPOs.length}):`);
  matchingPOs.forEach(p => {
    console.log(`  - DocID: ${p.id} | PONumber: ${p.poNumber} | Status: ${p.status} | PayMode: ${p.paymentMode} | Subtotal: ₹${p.subtotal} | Total: ₹${p.totalAmount} | Project: ${p.projectName} (${p.projectId}) | Created: ${p.createdAt}`);
    console.log(`    Items: ${(p.items || []).map(i => `${i.productName || i.name} (Qty: ${i.quantityOrdered || i.quantity}, Rate: ₹${i.unitPrice}, Total: ₹${i.lineTotal})`).join(', ')}`);
  });

  // 2. GRNs matching vendorId or vendorName
  const matchingGRNs = grns.filter(g => 
    g.vendorId === (v ? v.id : '---') || 
    (g.vendorName && g.vendorName.toLowerCase() === vName.toLowerCase())
  );
  console.log(`Active GRNs (${matchingGRNs.length}):`);
  matchingGRNs.forEach(g => {
    console.log(`  - DocID: ${g.id} | GRNNumber: ${g.grnNumber} | PONumber: ${g.poNumber} | Status: ${g.status} | Total: ₹${g.totalAmount} | Project: ${g.projectId} | Created: ${g.createdAt}`);
    console.log(`    Items: ${(g.items || []).map(i => `${i.productName || i.name} (Delivered: ${i.deliveredQuantity || i.receivedQuantity}, Rate: ₹${i.unitCost}, Total: ₹${i.totalCost})`).join(', ')}`);
  });

  // 3. Material Price History mentions
  const matchingMPH = materialPriceHistory.filter(m => 
    m.vendorId === (v ? v.id : '---') || 
    (m.vendorName && m.vendorName.toLowerCase() === vName.toLowerCase())
  );
  console.log(`Material Price History Entries (${matchingMPH.length}):`);
  matchingMPH.forEach(m => {
    console.log(`  - DocID: ${m.id} | Product: ${m.productName} | PO: ${m.poNumber} | GRN: ${m.grnNumber} | Price: ₹${m.unitPrice} | BaseRate: ₹${m.baseRate} | Date: ${m.purchaseDate || m.createdAt}`);
  });

  // 4. Audit Logs mentions
  const matchingAudits = [...auditLogs, ...audit_logs].filter(a => {
    const str = JSON.stringify(a).toLowerCase();
    return str.includes(vName.toLowerCase()) || (v && str.includes(v.id.toLowerCase()));
  });
  console.log(`Audit Log References (${matchingAudits.length})`);
  matchingAudits.forEach(a => {
    console.log(`  - AuditID: ${a.id} | Action: ${a.action} | Entity: ${a.entityType || a.collectionName} | EntityId: ${a.entityId || a.documentId} | Timestamp: ${a.timestamp || (a.createdAt && a.createdAt._seconds ? new Date(a.createdAt._seconds*1000).toISOString() : a.createdAt)}`);
  });
});
