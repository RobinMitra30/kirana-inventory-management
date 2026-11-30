const fs = require('fs');
let code = fs.readFileSync('src/components/VendorCreditReportModal.tsx', 'utf8');

code = code.replace(
  `import { FileText, Download, Eye, ArrowLeft, FilterX, Clock, CreditCard, Users, TrendingUp, X, IndianRupee, ChevronDown, ChevronRight, Box } from 'lucide-react';`,
  `import { FileText, Download, Eye, ArrowLeft, FilterX, Clock, CreditCard, Users, TrendingUp, X, IndianRupee, ChevronDown, ChevronRight, ChevronUp, Box } from 'lucide-react';`
);

fs.writeFileSync('src/components/VendorCreditReportModal.tsx', code);
