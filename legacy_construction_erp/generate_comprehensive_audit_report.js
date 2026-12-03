import fs from 'fs';

const data = JSON.parse(fs.readFileSync('audit_dump_complete.json', 'utf8'));

const {
  purchaseOrders, purchaseRequisitions, grns, virtualWarehouseReceipts,
  materialPriceHistory, auditLogs, audit_logs, vendors, products,
  stocks, stockMovements, projectReturns, systemBackups, projects,
  reservations, materialRequirements
} = data;

// Also load backups if any exist
let backupPOs = [];
try {
  const backupFiles = fs.readdirSync('backups');
  backupFiles.forEach(file => {
    if (file.endsWith('.json')) {
      const content = JSON.parse(fs.readFileSync(`backups/${file}`, 'utf8'));
      console.log(`Loaded backup file: ${file}`);
    }
  });
} catch (e) {}

// Let's create a lookup helper
const vendorMap = new Map(vendors.map(v => [v.id, v]));
const projectMap = new Map(projects.map(p => [p.id, p]));
const productMap = new Map(products.map(p => [p.id, p]));

console.log("\n=======================================================");
console.log("DETAILED AUDIT OF THE 5 TARGET VENDORS & ASSOCIATED POS");
console.log("=======================================================\n");

const targetVendors = [
  { name: 'Om Sai Marbles & Tiles (Wow)', altNames: ['WOW ceramic'] },
  { name: 'Agrawal paints and hardware', altNames: [] },
  { name: 'Monu Traders', altNames: [] },
  { name: 'Shiv and company', altNames: [] },
  { name: 'Vijay sales', altNames: ['Vijay electrical', 'Vijay POP'] }
];

targetVendors.forEach(tv => {
  console.log(`\n=======================================================`);
  console.log(`TARGET VENDOR: ${tv.name}`);
  console.log(`Aliases/Associated: ${tv.altNames.join(', ') || 'None'}`);
  console.log(`=======================================================`);

  // Find all vendor doc IDs matching
  const matchingVendorDocs = vendors.filter(v => 
    v.name.toLowerCase() === tv.name.toLowerCase() || 
    tv.altNames.some(alt => alt.toLowerCase() === v.name.toLowerCase())
  );
  console.log(`Vendor Document IDs:`, matchingVendorDocs.map(v => `${v.id} (${v.name})`));

  const vendorIds = new Set(matchingVendorDocs.map(v => v.id));

  // Find POs
  const relatedPOs = purchaseOrders.filter(po => 
    vendorIds.has(po.vendorId) ||
    po.vendorName?.toLowerCase() === tv.name.toLowerCase() ||
    tv.altNames.some(alt => alt.toLowerCase() === po.vendorName?.toLowerCase())
  );

  console.log(`\n--- Purchase Orders Found (${relatedPOs.length}) ---`);
  relatedPOs.forEach(po => {
    const vDoc = vendorMap.get(po.vendorId);
    const pDoc = projectMap.get(po.projectId);
    console.log(JSON.stringify({
      firestoreDocId: po.id,
      poNumber: po.poNumber,
      status: po.status,
      vendor: {
        id: po.vendorId,
        name: vDoc ? vDoc.name : po.vendorName,
      },
      project: {
        id: po.projectId,
        name: pDoc ? pDoc.name : (po.projectName || 'Unknown')
      },
      financials: {
        subtotal: po.subtotal,
        gstAmount: po.gstAmount,
        gstPercent: po.gstPercent,
        freightAmount: po.freightAmount,
        otherCharges: po.otherCharges,
        discountAmount: po.discountAmount,
        grandTotal: po.grandTotal,
        totalAmount: po.totalAmount,
        basePoAmount: po.basePoAmount
      },
      payment: {
        mode: po.paymentMode,
        status: po.paymentStatus,
        amountPaid: po.amountPaid,
        outstandingAmount: po.outstandingAmount
      },
      approval: {
        approvedBy: po.approvedBy,
        approvedByName: po.approvedByName,
        approvedAt: po.approvedAt,
        history: po.approvalHistory
      },
      createdAt: po.createdAt,
      updatedAt: po.updatedAt,
      isDeleted: po.isDeleted,
      restoredBy: po.restoredBy,
      items: po.items
    }, null, 2));
  });

  // Find GRNs
  const relatedGRNs = grns.filter(grn => 
    vendorIds.has(grn.vendorId) ||
    grn.vendorName?.toLowerCase() === tv.name.toLowerCase() ||
    tv.altNames.some(alt => alt.toLowerCase() === grn.vendorName?.toLowerCase())
  );

  console.log(`\n--- GRNs Found (${relatedGRNs.length}) ---`);
  relatedGRNs.forEach(grn => {
    console.log(JSON.stringify({
      firestoreDocId: grn.id,
      grnNumber: grn.grnNumber,
      poNumber: grn.poNumber,
      poId: grn.poId,
      status: grn.status,
      vendor: {
        id: grn.vendorId,
        name: grn.vendorName
      },
      projectId: grn.projectId,
      totalAmount: grn.totalAmount,
      createdAt: grn.createdAt,
      items: grn.items
    }, null, 2));
  });

  // Find MPH
  const relatedMPH = materialPriceHistory.filter(mph => 
    vendorIds.has(mph.vendorId) ||
    mph.vendorName?.toLowerCase() === tv.name.toLowerCase() ||
    tv.altNames.some(alt => alt.toLowerCase() === mph.vendorName?.toLowerCase())
  );
  console.log(`\n--- Material Price History Entries (${relatedMPH.length}) ---`);
  relatedMPH.forEach(m => {
    console.log(`  - Doc: ${m.id} | Product: ${m.productName} | PO: ${m.poNumber} | GRN: ${m.grnNumber} | UnitPrice: ₹${m.unitPrice} | BaseRate: ₹${m.baseRate} | Vendor: ${m.vendorName} (${m.vendorId})`);
  });
});
