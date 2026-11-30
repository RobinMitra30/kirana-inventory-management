const fs = require('fs');
let code = fs.readFileSync('src/pages/OrdersPage.tsx', 'utf8');

// Use Math.max(0, po.totalAmount - po.amountPaid) or rely on outstandingAmount being cleanly 0.
// Let's replace the strict fallback of (po.outstandingAmount || po.totalAmount || 0) 
// to (po.outstandingAmount ?? po.totalAmount ?? 0)

code = code.replace(
  `po.outstandingAmount || po.totalAmount || 0`,
  `po.outstandingAmount ?? po.totalAmount ?? 0`
);

fs.writeFileSync('src/pages/OrdersPage.tsx', code);
