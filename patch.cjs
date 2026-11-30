const fs = require('fs');
let code = fs.readFileSync('src/pages/VendorsPage.tsx', 'utf8');

// 1. Add imports
code = code.replace(
  `import { calculatePOPaymentDetails } from '@/utils/paymentUtils';`,
  `import { calculatePOPaymentDetails } from '@/utils/paymentUtils';\nimport { useAuth } from '@/contexts/AuthContext';\nimport { UserRole } from '@/types';\nimport { VendorCreditReportModal } from '@/components/VendorCreditReportModal';\nimport { Button } from '@/components/ui/button';`
);

// 2. Add state and auth to component
code = code.replace(
  `export default function VendorsPage() {\n  const [vendors, setVendors] = useState<Vendor[]>([]);\n  const [pos, setPos] = useState<PurchaseOrder[]>([]);`,
  `export default function VendorsPage() {\n  const { profile } = useAuth();\n  const [vendors, setVendors] = useState<Vendor[]>([]);\n  const [pos, setPos] = useState<PurchaseOrder[]>([]);\n  const [isCreditReportOpen, setIsCreditReportOpen] = useState(false);\n  const [defaultCreditVendorId, setDefaultCreditVendorId] = useState<string | undefined>();\n\n  const hasCreditReportAccess = profile?.role === UserRole.ADMIN || profile?.role === UserRole.PROJECT_MANAGER || profile?.role === UserRole.PURCHASE_MANAGER;`
);

// 3. Add openCreditLedger
code = code.replace(
  `  return (\n    <div className="space-y-6">\n      <div className="flex justify-between items-end">`,
  `  const openCreditLedger = (vendorId: string) => {\n    if (!hasCreditReportAccess) return;\n    setDefaultCreditVendorId(vendorId);\n    setIsCreditReportOpen(true);\n  };\n\n  return (\n    <div className="space-y-6">\n      <div className="flex justify-between items-end">`
);

// 4. Add Credit Report Button and Modal
code = code.replace(
  `        <NewVendorDialog />\n      </div>`,
  `        <div className="flex gap-3">\n          {hasCreditReportAccess && (\n            <Button \n              variant="outline" \n              className="bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50"\n              onClick={() => { setDefaultCreditVendorId(undefined); setIsCreditReportOpen(true); }}\n            >\n              <BarChart3 className="w-4 h-4 mr-2" />\n              Credit Report\n            </Button>\n          )}\n          <NewVendorDialog />\n        </div>\n      </div>\n      <VendorCreditReportModal open={isCreditReportOpen} onOpenChange={setIsCreditReportOpen} vendors={vendors} pos={pos} defaultVendorId={defaultCreditVendorId} />`
);

// 5. Update Outstanding to be clickable
code = code.replace(
  `                            <span className="font-mono">₹{vendorOutstandings[vendor.id].toLocaleString()}</span>\n                          </div>`,
  `                            <span className={hasCreditReportAccess ? "font-mono hover:underline cursor-pointer" : "font-mono"} onClick={() => hasCreditReportAccess ? openCreditLedger(vendor.id) : undefined}>₹{vendorOutstandings[vendor.id].toLocaleString()}</span>\n                          </div>`
);

fs.writeFileSync('src/pages/VendorsPage.tsx', code);
