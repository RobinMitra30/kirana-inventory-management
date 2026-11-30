const fs = require('fs');
let code = fs.readFileSync('src/types.ts', 'utf8');
code = code.replace(
  `export type PaymentStatus = 'Pending' | 'Partially Paid' | 'Paid' | 'Overdue';`,
  `export type PaymentStatus = 'Pending' | 'Pending Advance' | 'Partially Paid' | 'Paid' | 'Overdue';`
);
fs.writeFileSync('src/types.ts', code);
