const fs = require('fs');
let code = fs.readFileSync('src/components/VendorCreditReportModal.tsx', 'utf8');
code = code.replace(
  `import { FileText, Download, Eye, ArrowLeft, FilterX, Clock, CreditCard, Users, TrendingUp } from 'lucide-react';`,
  `import { FileText, Download, Eye, ArrowLeft, FilterX, Clock, CreditCard, Users, TrendingUp, X, IndianRupee } from 'lucide-react';`
);
fs.writeFileSync('src/components/VendorCreditReportModal.tsx', code);
