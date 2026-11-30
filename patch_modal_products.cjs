const fs = require('fs');
let code = fs.readFileSync('src/components/VendorCreditReportModal.tsx', 'utf8');

if (!code.includes('ProductService')) {
  code = code.replace(
    `import { ProjectService } from '@/services/store';`,
    `import { ProjectService, ProductService } from '@/services/store';`
  );
}

if (!code.includes('const [products, setProducts] = useState')) {
  code = code.replace(
    `const [projects, setProjects] = useState<Project[]>([]);`,
    `const [projects, setProjects] = useState<Project[]>([]);\n  const [products, setProducts] = useState<any[]>([]);`
  );
}

code = code.replace(
  `  useEffect(() => {
    const unsub = ProjectService.subscribe(setProjects);
    return () => unsub();
  }, []);`,
  `  useEffect(() => {
    const unsub = ProjectService.subscribe(setProjects);
    const unsubProd = ProductService.subscribe(setProducts);
    return () => {
      unsub();
      unsubProd();
    };
  }, []);`
);

// We need to inject products dependency into useMemo and map it.
// Replace: `const matLines = getMaterialOutstandings(po);`
// With mapping logic to grab the real product name

code = code.replace(
  `      // Material Breakdown for this PO
      const matLines = getMaterialOutstandings(po);`,
  `      // Material Breakdown for this PO
      const matLines = getMaterialOutstandings(po).map(ml => {
        const product = products.find(p => p.id === ml.productId);
        if (product && product.name) {
          return { ...ml, materialName: product.name };
        }
        return ml;
      });`
);

// We need to add products to the dependencies array of the useMemo
code = code.replace(
  `  }, [activePos, vendors, selectedProjectId, dateFrom, dateTo, dueThisMonth, paymentStatus, selectedVendorId, materialSearch, showOutstandingOnly]);`,
  `  }, [activePos, vendors, selectedProjectId, dateFrom, dateTo, dueThisMonth, paymentStatus, selectedVendorId, materialSearch, showOutstandingOnly, products]);`
);


// Detail Data useMemo also needs products? Wait, `getMaterialOutstandings(po)` is called there too!
code = code.replace(
  `    const poLedger = vInfo.pos.map(po => {
      const details = calculatePOPaymentDetails(po);
      return { po, details, materialLines: getMaterialOutstandings(po) };
    }).sort((a, b) => new Date(b.po.createdAt).getTime() - new Date(a.po.createdAt).getTime());`,
  `    const poLedger = vInfo.pos.map(po => {
      const details = calculatePOPaymentDetails(po);
      const materialLines = getMaterialOutstandings(po).map(ml => {
        const product = products.find(p => p.id === ml.productId);
        if (product && product.name) {
          return { ...ml, materialName: product.name };
        }
        return ml;
      });
      return { po, details, materialLines };
    }).sort((a, b) => new Date(b.po.createdAt).getTime() - new Date(a.po.createdAt).getTime());`
);

// Add products to the detailData useMemo dependencies
code = code.replace(
  `  }, [viewingVendorId, vendorData, showOutstandingOnly]);`,
  `  }, [viewingVendorId, vendorData, showOutstandingOnly, products]);`
);


fs.writeFileSync('src/components/VendorCreditReportModal.tsx', code);
