const fs = require('fs');
let code = fs.readFileSync('src/pages/OrdersPage.tsx', 'utf8');

// The logic in paymentUtils correctly sets 'Pending Advance' 
// Let's make sure OrdersPage renders 'Pending Advance' with a specific color.

code = code.replace(
  `                        po.paymentStatus === 'Paid' ? "bg-emerald-50 text-emerald-700 border-emerald-200" :\n                        po.paymentStatus === 'Overdue' ? "bg-rose-50 text-rose-700 border-rose-200" :\n                        po.paymentStatus === 'Partially Paid' ? "bg-amber-50 text-amber-700 border-amber-200" :\n                        "bg-slate-50 text-slate-600 border-slate-200"`,
  `                        po.paymentStatus === 'Paid' ? "bg-emerald-50 text-emerald-700 border-emerald-200" :\n                        po.paymentStatus === 'Overdue' ? "bg-rose-50 text-rose-700 border-rose-200" :\n                        po.paymentStatus === 'Partially Paid' ? "bg-amber-50 text-amber-700 border-amber-200" :\n                        po.paymentStatus === 'Pending Advance' ? "bg-indigo-50 text-indigo-700 border-indigo-200" :\n                        "bg-slate-50 text-slate-600 border-slate-200"`
);

code = code.replace(
  `                        po.paymentStatus === 'Paid' ? "bg-emerald-50 text-emerald-700 border-emerald-200" :\n                        po.paymentStatus === 'Overdue' ? "bg-rose-50 text-rose-700 border-rose-200" :\n                        po.paymentStatus === 'Partially Paid' ? "bg-amber-50 text-amber-700 border-amber-200" :\n                        "bg-slate-50 text-slate-600 border-slate-200"`,
  `                        po.paymentStatus === 'Paid' ? "bg-emerald-50 text-emerald-700 border-emerald-200" :\n                        po.paymentStatus === 'Overdue' ? "bg-rose-50 text-rose-700 border-rose-200" :\n                        po.paymentStatus === 'Partially Paid' ? "bg-amber-50 text-amber-700 border-amber-200" :\n                        po.paymentStatus === 'Pending Advance' ? "bg-indigo-50 text-indigo-700 border-indigo-200" :\n                        "bg-slate-50 text-slate-600 border-slate-200"`
);

code = code.replace(
  `                        activePo.paymentStatus === 'Paid' ? "bg-emerald-50 text-emerald-700 border-emerald-200" :\n                        activePo.paymentStatus === 'Overdue' ? "bg-rose-50 text-rose-700 border-rose-200" :\n                        activePo.paymentStatus === 'Partially Paid' ? "bg-amber-50 text-amber-700 border-amber-200" :\n                        "bg-slate-50 text-slate-600 border-slate-200"`,
  `                        activePo.paymentStatus === 'Paid' ? "bg-emerald-50 text-emerald-700 border-emerald-200" :\n                        activePo.paymentStatus === 'Overdue' ? "bg-rose-50 text-rose-700 border-rose-200" :\n                        activePo.paymentStatus === 'Partially Paid' ? "bg-amber-50 text-amber-700 border-amber-200" :\n                        activePo.paymentStatus === 'Pending Advance' ? "bg-indigo-50 text-indigo-700 border-indigo-200" :\n                        "bg-slate-50 text-slate-600 border-slate-200"`
);


fs.writeFileSync('src/pages/OrdersPage.tsx', code);
