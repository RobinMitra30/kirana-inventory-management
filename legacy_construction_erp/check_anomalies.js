import fs from 'fs';

const data = JSON.parse(fs.readFileSync('audit_dump_complete.json', 'utf8'));

const {
  purchaseOrders, purchaseRequisitions, grns, virtualWarehouseReceipts,
  materialPriceHistory, auditLogs, audit_logs, vendors, products,
  stocks, stockMovements, deliveryChallans, projectReturns, systemBackups,
  projects, reservations, materialRequirements
} = data;

console.log("=== COMPREHENSIVE SYSTEM-WIDE AUDIT ===");

// 1. Check all collections for soft-deleted docs
let deletedTotal = 0;
for (const [colName, docs] of Object.entries(data)) {
  if (Array.isArray(docs)) {
    const del = docs.filter(d => d.isDeleted === true);
    if (del.length > 0) {
      console.log(`[DELETED DOCS] ${colName}: ${del.length} deleted documents found.`);
      deletedTotal += del.length;
    }
  }
}
if (deletedTotal === 0) {
  console.log("No soft-deleted (`isDeleted: true`) documents found across any collection.");
}

// 2. Check for duplicate PO numbers
const poNumCounts = {};
purchaseOrders.forEach(p => {
  poNumCounts[p.poNumber] = (poNumCounts[p.poNumber] || 0) + 1;
});
const dupPOs = Object.entries(poNumCounts).filter(([_, c]) => c > 1);
console.log(`Duplicate PO Numbers in purchaseOrders: ${dupPOs.length > 0 ? JSON.stringify(dupPOs) : 'None'}`);

// 3. Check for duplicate GRN numbers
const grnNumCounts = {};
grns.forEach(g => {
  grnNumCounts[g.grnNumber] = (grnNumCounts[g.grnNumber] || 0) + 1;
});
const dupGRNs = Object.entries(grnNumCounts).filter(([_, c]) => c > 1);
console.log(`Duplicate GRN Numbers in grns: ${dupGRNs.length > 0 ? JSON.stringify(dupGRNs) : 'None'}`);

// 4. Check for PO amount mismatches (subtotal vs item sum vs grandTotal)
console.log("\n--- Checking Financial Arithmetic in Purchase Orders ---");
purchaseOrders.forEach(p => {
  const itemSum = (p.items || []).reduce((sum, i) => sum + (i.lineTotal !== undefined ? i.lineTotal : (i.unitPrice * (i.quantityOrdered || i.quantity || 0))), 0);
  const diff = Math.abs(itemSum - (p.subtotal || p.totalAmount || 0));
  if (diff > 0.05) {
    console.log(`[MISMATCH] PO ${p.poNumber} (${p.id}): Item Sum = ₹${itemSum.toFixed(2)}, Subtotal = ₹${p.subtotal}, Total = ₹${p.totalAmount}`);
  }
});

// 5. Check for GRN amount mismatches
console.log("\n--- Checking Financial Arithmetic in GRNs ---");
grns.forEach(g => {
  const itemSum = (g.items || []).reduce((sum, i) => sum + (i.totalCost !== undefined ? i.totalCost : (i.unitCost * (i.receivedQuantity || i.deliveredQuantity || 0))), 0);
  const diff = Math.abs(itemSum - (g.totalAmount || 0));
  if (diff > 0.05) {
    console.log(`[MISMATCH] GRN ${g.grnNumber} (${g.id}): Item Sum = ₹${itemSum.toFixed(2)}, GRN Total = ₹${g.totalAmount}`);
  }
});

// 6. Check for orphaned references (e.g. invalid vendorId or projectId)
console.log("\n--- Checking Foreign Key Integrity ---");
const vendorIdSet = new Set(vendors.map(v => v.id));
const projectIdSet = new Set(projects.map(p => p.id));
const productIdSet = new Set(products.map(p => p.id));

let orphanedVendorsInPOs = 0;
purchaseOrders.forEach(p => {
  if (p.vendorId && !vendorIdSet.has(p.vendorId)) {
    console.log(`[ORPHAN VENDOR] PO ${p.poNumber} references non-existent vendorId: ${p.vendorId}`);
    orphanedVendorsInPOs++;
  }
  if (p.projectId && !projectIdSet.has(p.projectId)) {
    console.log(`[ORPHAN PROJECT] PO ${p.poNumber} references non-existent projectId: ${p.projectId}`);
  }
});
if (orphanedVendorsInPOs === 0) console.log("All PO vendor IDs map to valid vendor records.");
