const fs = require('fs');
let code = fs.readFileSync('src/pages/VendorsPage.tsx', 'utf8');
code = code.replace(`import { useAuth } from '@/contexts/AuthContext';`, `import { useAuth } from '@/lib/auth-context';`);
fs.writeFileSync('src/pages/VendorsPage.tsx', code);
