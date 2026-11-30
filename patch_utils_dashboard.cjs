const fs = require('fs');
let code = fs.readFileSync('src/pages/Dashboard.tsx', 'utf8');

// 1. Ensure Advance unpaid POs are not double-counted or correctly handled for PO Payable
// Look at Dashboard.tsx

code = code.replace(
  `const paymentDetails = calculatePOPaymentDetails(curr);\n    return acc + paymentDetails.outstandingAmount;`,
  `const paymentDetails = calculatePOPaymentDetails(curr);\n    // Only sum outstanding amounts where payment mode is Credit, \n    // or Advance if we want to show unpaid advances. The prompt says:\n    // "PO Payable / Outstanding PO Balance must be calculated from actual outstanding payment balances.\n    // Outstanding = PO Grand Total - Sum(Valid Payment Transactions)"\n    // So the utils fix handles it by returning outstandingAmount accurately for both.\n    return acc + paymentDetails.outstandingAmount;`
);

fs.writeFileSync('src/pages/Dashboard.tsx', code);
