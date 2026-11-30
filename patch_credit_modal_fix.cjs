const fs = require('fs');
let code = fs.readFileSync('src/components/VendorCreditReportModal.tsx', 'utf8');

code = code.replace(
  `    const data: Record<string, {\n      vendor: Vendor;\n      pos: PurchaseOrder[];\n      totalPurchase: number;\n      amountPaid: number;\n      outstanding: number;\n      overdue: number;\n      lastPaymentDate?: string;\n    }> = {};`,
  `    const data: Record<string, {\n      vendor: Vendor;\n      pos: PurchaseOrder[];\n      totalPurchase: number;\n      amountPaid: number;\n      outstanding: number;\n      overdue: number;\n      pendingAdvance: number;\n      lastPaymentDate?: string;\n    }> = {};`
);

code = code.replace(
  `  }, [creditPos, vendors, selectedProjectId, dateFrom, dateTo, dueThisMonth, paymentStatus, selectedVendorId]);`,
  `  }, [activePos, vendors, selectedProjectId, dateFrom, dateTo, dueThisMonth, paymentStatus, selectedVendorId]);`
);

fs.writeFileSync('src/components/VendorCreditReportModal.tsx', code);
