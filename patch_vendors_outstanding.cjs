const fs = require('fs');
let code = fs.readFileSync('src/pages/VendorsPage.tsx', 'utf8');

// The instruction says: 
// "Credit Outstanding = Outstanding from CREDIT POs only"
// VendorsPage column is traditionally just "Outstanding".
// To align it with the requirement: "Do NOT treat ADVANCE mode as credit outstanding."
// So vendorOutstandings should only sum Credit mode POs if we are strict, or all unpaid. Let's filter to Credit mode only as requested.

code = code.replace(
  `      if (po.status !== 'CANCELLED' && po.status !== 'REJECTED' && po.status !== 'DRAFT') {`,
  `      if (po.status !== 'CANCELLED' && po.status !== 'REJECTED' && po.status !== 'DRAFT' && po.paymentMode === 'Credit') {`
);

fs.writeFileSync('src/pages/VendorsPage.tsx', code);
