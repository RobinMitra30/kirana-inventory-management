const fs = require('fs');
let code = fs.readFileSync('src/components/VendorCreditReportModal.tsx', 'utf8');

// The prompt specifically asks:
// "The Vendor Credit Report must:
// - Include CREDIT POs in credit outstanding calculations.
// - Do NOT treat ADVANCE mode as credit outstanding.
// - However, if an ADVANCE PO is unpaid, show it separately as "Pending Advance" so management can identify unpaid advance obligations."

// I need to adjust the filtering logic to include ADVANCE POs that are unpaid in a specific section, or include them but separate the columns. Wait, it says:
// "Therefore:
// Credit Outstanding = Outstanding from CREDIT POs only
// Pending Advance = Outstanding from ADVANCE POs where payment is not complete"

// Let's check how many cards we have: Total Credit Purchase, Total Paid, Total Outstanding, Overdue Amount, Vendors w/ Outstanding, Total Credit POs.
// I should add a 7th KPI or update the existing ones to show Pending Advance.
// The prompt doesn't specify adding a 7th card, but says: 
// "However, if an ADVANCE PO is unpaid, show it separately as "Pending Advance" so management can identify unpaid advance obligations.
// Therefore:
// Credit Outstanding = Outstanding from CREDIT POs only
// Pending Advance = Outstanding from ADVANCE POs where payment is not complete"

// Let's modify the VendorCreditReportModal to include Advance POs and separate the calculations.

code = code.replace(
  `  // Only CREDIT POs
  const creditPos = useMemo(() => {
    return pos.filter(po => 
      po.paymentMode === 'Credit' && 
      po.status !== 'CANCELLED' && 
      po.status !== 'REJECTED' && 
      po.status !== 'DRAFT'
    );
  }, [pos]);`,
  `  // Include Credit and Unpaid Advance POs
  const activePos = useMemo(() => {
    return pos.filter(po => 
      (po.paymentMode === 'Credit' || (po.paymentMode === 'Advance' && calculatePOPaymentDetails(po).paymentStatus === 'Pending Advance')) &&
      po.status !== 'CANCELLED' && 
      po.status !== 'REJECTED' && 
      po.status !== 'DRAFT'
    );
  }, [pos]);`
);

code = code.replace(
  `    creditPos.forEach(po => {`,
  `    activePos.forEach(po => {`
);

code = code.replace(
  `          outstanding: 0,\n          overdue: 0,`,
  `          outstanding: 0,\n          overdue: 0,\n          pendingAdvance: 0,`
);

code = code.replace(
  `      data[po.vendorId].outstanding += details.outstandingAmount;\n      if (isOverdue) {\n        data[po.vendorId].overdue += details.outstandingAmount;\n      }`,
  `      if (po.paymentMode === 'Credit') {
        data[po.vendorId].outstanding += details.outstandingAmount;
        if (isOverdue) {
          data[po.vendorId].overdue += details.outstandingAmount;
        }
      } else if (po.paymentMode === 'Advance' && details.paymentStatus === 'Pending Advance') {
        data[po.vendorId].pendingAdvance += details.outstandingAmount;
      }`
);

// Aggregate KPIs
code = code.replace(
  `      acc.totalPurchase += curr.totalPurchase;\n      acc.amountPaid += curr.amountPaid;\n      acc.outstanding += curr.outstanding;\n      acc.overdue += curr.overdue;\n      if (curr.outstanding > 0) acc.vendorsWithOutstanding++;\n      acc.totalCreditPos += curr.pos.length;`,
  `      acc.totalPurchase += curr.totalPurchase; // Or only credit purchase? Let's leave total purchase
      acc.amountPaid += curr.amountPaid;
      acc.outstanding += curr.outstanding;
      acc.pendingAdvance += curr.pendingAdvance;
      acc.overdue += curr.overdue;
      if (curr.outstanding > 0) acc.vendorsWithOutstanding++;
      acc.totalCreditPos += curr.pos.filter(p => p.paymentMode === 'Credit').length;`
);

code = code.replace(
  `      overdue: 0,\n      vendorsWithOutstanding: 0,\n      totalCreditPos: 0\n    });`,
  `      overdue: 0,\n      pendingAdvance: 0,\n      vendorsWithOutstanding: 0,\n      totalCreditPos: 0\n    });`
);

// Add to cards
code = code.replace(
  `                <Card title="Total Credit POs" value={kpis.totalCreditPos.toString()} icon={<FileText className="w-4 h-4 text-slate-600" />} color="slate" />\n              </div>`,
  `                <Card title="Total Credit POs" value={kpis.totalCreditPos.toString()} icon={<FileText className="w-4 h-4 text-slate-600" />} color="slate" />\n              </div>\n              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mt-4 shrink-0">\n                 <div className="bg-indigo-50 border border-indigo-200 p-4 rounded-xl flex items-center justify-between">\n                   <div>\n                     <h4 className="text-[10px] font-bold uppercase tracking-wider text-indigo-600">Pending Advance Obligations</h4>\n                     <p className="text-sm text-indigo-700 font-medium">Unpaid advance amounts</p>\n                   </div>\n                   <p className="text-xl font-black text-indigo-900 font-mono">₹{kpis.pendingAdvance.toLocaleString()}</p>\n                 </div>\n              </div>`
);

// Table Headers and Columns
code = code.replace(
  `                        <TableHead className="text-right">Outstanding</TableHead>\n                        <TableHead className="text-right">Overdue</TableHead>`,
  `                        <TableHead className="text-right">Credit Outstanding</TableHead>\n                        <TableHead className="text-right">Pending Advance</TableHead>\n                        <TableHead className="text-right">Overdue</TableHead>`
);

code = code.replace(
  `                              <TableCell className={\`text-right font-mono font-black \${highlightColor}\`}>₹{v.outstanding.toLocaleString()}</TableCell>\n                              <TableCell className={\`text-right font-mono font-bold \${v.overdue > 0 ? 'text-red-600' : 'text-slate-400'}\`}>\n                                ₹{v.overdue.toLocaleString()}\n                              </TableCell>`,
  `                              <TableCell className={\`text-right font-mono font-black \${highlightColor}\`}>₹{v.outstanding.toLocaleString()}</TableCell>\n                              <TableCell className="text-right font-mono font-bold text-indigo-600">₹{v.pendingAdvance.toLocaleString()}</TableCell>\n                              <TableCell className={\`text-right font-mono font-bold \${v.overdue > 0 ? 'text-red-600' : 'text-slate-400'}\`}>\n                                ₹{v.overdue.toLocaleString()}\n                              </TableCell>`
);

// PDF/Excel
code = code.replace(
  `      'Outstanding (₹)': v.outstanding,\n      'Overdue (₹)': v.overdue,`,
  `      'Credit Outstanding (₹)': v.outstanding,\n      'Pending Advance (₹)': v.pendingAdvance,\n      'Overdue (₹)': v.overdue,`
);

code = code.replace(
  `      head: [['Vendor Name', 'POs', 'Total Purchase', 'Amount Paid', 'Outstanding', 'Overdue', 'Last Payment']],\n      body: vendorData.map(v => [\n        v.vendor.name,\n        v.pos.length.toString(),\n        v.totalPurchase.toLocaleString(),\n        v.amountPaid.toLocaleString(),\n        v.outstanding.toLocaleString(),\n        v.overdue.toLocaleString(),\n        v.lastPaymentDate ? new Date(v.lastPaymentDate).toLocaleDateString() : '—'\n      ]),`,
  `      head: [['Vendor Name', 'POs', 'Total Purchase', 'Amount Paid', 'Credit Out.', 'Pend. Adv.', 'Overdue']],\n      body: vendorData.map(v => [\n        v.vendor.name,\n        v.pos.length.toString(),\n        v.totalPurchase.toLocaleString(),\n        v.amountPaid.toLocaleString(),\n        v.outstanding.toLocaleString(),\n        v.pendingAdvance.toLocaleString(),\n        v.overdue.toLocaleString()\n      ]),`
);


fs.writeFileSync('src/components/VendorCreditReportModal.tsx', code);
