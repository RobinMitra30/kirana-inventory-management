const fs = require('fs');
let code = fs.readFileSync('src/utils/paymentUtils.ts', 'utf8');
code = code.replace(
  `  let paymentStatus: PaymentStatus = 'Pending';
  
  if (totalPoAmount > 0) {
    if (amountPaid >= totalPoAmount) {
      paymentStatus = 'Paid';
    } else if (amountPaid > 0) {
      paymentStatus = 'Partially Paid';
    }

    if (paymentStatus !== 'Paid' && po.paymentMode === 'Credit' && po.paymentDueDate) {
      const dueDate = new Date(po.paymentDueDate);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (dueDate < today) {
        paymentStatus = 'Overdue';
      }
    }
  }`,
  `  let paymentStatus: PaymentStatus = 'Pending';
  
  if (po.paymentMode === 'Advance') {
    paymentStatus = 'Pending Advance';
  }
  
  if (totalPoAmount > 0) {
    if (amountPaid >= totalPoAmount) {
      paymentStatus = 'Paid';
    } else if (amountPaid > 0) {
      paymentStatus = 'Partially Paid';
    }

    if (paymentStatus !== 'Paid' && po.paymentMode === 'Credit' && po.paymentDueDate) {
      const dueDate = new Date(po.paymentDueDate);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (dueDate < today) {
        paymentStatus = 'Overdue';
      }
    }
  }`
);
fs.writeFileSync('src/utils/paymentUtils.ts', code);
