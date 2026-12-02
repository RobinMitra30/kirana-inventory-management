import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import {
  EXPECTED_TEMPLATE_HEADERS,
  buildSampleTemplateWorkbook,
  parseAndValidateProductWorkbook,
  parseStrictNonNegativeNumber,
  planProductImportBatches,
  selectProductImportSheet
} from '../utils/bulkProductImport';
import {
  ProductService,
  CatalogImportService,
  GoodsReceiptService,
  subscribeCollectionWithShopFallback
} from '../services/store';
import { Product, Supplier } from '../types';

let passed = 0;
let failed = 0;

async function it(desc: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    console.log(`  [PASS] ${desc}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${desc}`, err);
    failed++;
  }
}

function build100ProductDemoWorkbook(): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  // Put "Read Me" FIRST to verify parser ignores instruction sheets even when SheetNames[0] is Read Me
  const readMeRows = [
    ['KiranaReorderAgent Bulk Product Template Instructions'],
    ['Step 1', 'Go to Template tab'],
    ['Step 2', 'Fill product details without modifying column names']
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(readMeRows), 'Read Me');

  // Put a banner row + blank row before header on "Template" to test header auto-detection
  const rows: (string | number)[][] = [
    ['Kirana Retail 100 Products Catalog Import'],
    [],
    [...EXPECTED_TEMPLATE_HEADERS]
  ];

  const categories = ['Dairy', 'Grocery', 'Beverages', 'Snacks', 'Personal Care'];
  for (let i = 1; i <= 100; i++) {
    const isZeroGst = i % 5 === 0;
    const isZeroMinStock = i === 7;
    const isZeroOpening = i % 10 === 0;
    rows.push([
      `Kirana Demo Product ${i}`,
      `KIR-${String(i).padStart(3, '0')}`,
      `890100000${String(i).padStart(4, '0')}`,
      i % 2 === 0 ? 'Amul' : 'Tata',
      categories[(i - 1) % categories.length],
      'Retail Pack',
      i % 3 === 0 ? 'kg' : 'packet',
      i === 1 ? '₹58.00' : 40 + (i % 50),
      i === 1 ? '₹64.00' : 48 + (i % 55),
      isZeroGst ? 0 : (i % 2 === 0 ? 5 : 12),
      '0401',
      isZeroOpening ? 0 : 15 + (i % 30),
      isZeroMinStock ? 0 : 5,
      i <= 50 ? 'Amul Distributor' : 'Unregistered Local Vendor',
      `Standard retail pack #${i}`
    ]);
  }

  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Template');
  return wb;
}

async function runTests() {
  console.log('====================================================');
  console.log('Starting Material Restoration & Bulk Import QA Suite');
  console.log('====================================================');

  await it('1. Multi-sheet workbook selects "Template" over "Read Me" even with banner row', () => {
    const wb = build100ProductDemoWorkbook();
    const selected = selectProductImportSheet(wb);
    assert.strictEqual(selected.sheetName, 'Template');
    assert.ok(selected.headerMatch);
    assert.strictEqual(selected.headerMatch.headerRowIndex, 2);
  });

  await it('2. Parses all 100 kirana products accurately, preserving explicit 0 GST & Minimum Stock & formatted INR prices', () => {
    const wb = build100ProductDemoWorkbook();
    const suppliers: Supplier[] = [
      {
        supplierId: 'sup-amul',
        shopId: 'shop_alpha',
        supplierName: 'Amul Distributor',
        phone: '9999999999',
        isActive: true
      } as Supplier
    ];

    const result = parseAndValidateProductWorkbook(wb, {
      shopId: 'shop_alpha',
      existingProducts: [],
      suppliers
    });

    assert.strictEqual(result.schemaError, undefined);
    assert.strictEqual(result.sheetName, 'Template');
    assert.strictEqual(result.headerRowNumber, 3);
    assert.strictEqual(result.totalDataRows, 100);
    assert.strictEqual(result.rowErrors.length, 0);
    assert.strictEqual(result.validRows.length, 100);

    // Row 1 (#4 in Excel): formatted INR values + active supplier link
    const first = result.validRows[0];
    assert.strictEqual(first.rowNumber, 4);
    assert.strictEqual(first.product.shopId, 'shop_alpha');
    assert.strictEqual(first.product.purchasePrice, 58);
    assert.strictEqual(first.product.sellingPrice, 64);
    assert.strictEqual(first.product.supplierId, 'sup-amul');
    assert.strictEqual(first.product.preferredSupplierId, 'sup-amul');
    assert.strictEqual(first.supplierMatchStatus, 'MATCHED');

    // Explicit 0% GST preserved (row 5)
    const fifth = result.validRows[4];
    assert.strictEqual(fifth.product.gstPercent, 0);

    // Explicit 0 Minimum Stock preserved (row 7)
    const seventh = result.validRows[6];
    assert.strictEqual(seventh.product.minStockLevel, 0);
    assert.strictEqual(seventh.product.reorderLevel, 0);

    // Unmatched supplier flagged cleanly without creating phantom suppliers
    assert.strictEqual(result.unmatchedSuppliers.length, 1);
    assert.strictEqual(result.unmatchedSuppliers[0].supplierName, 'Unregistered Local Vendor');
    assert.strictEqual(result.unmatchedSuppliers[0].rowNumbers.length, 50);
  });

  await it('3. Strict numeric parser preserves explicit 0, parses %, rejects invalid & negative inputs', () => {
    assert.deepStrictEqual(parseStrictNonNegativeNumber(0, 'GST Rate'), { provided: true, value: 0 });
    assert.deepStrictEqual(parseStrictNonNegativeNumber('0%', 'GST Rate', { allowPercentSuffix: true }), {
      provided: true,
      value: 0
    });
    assert.deepStrictEqual(parseStrictNonNegativeNumber('₹1,250.50', 'Purchase Price'), {
      provided: true,
      value: 1250.5
    });
    assert.strictEqual(parseStrictNonNegativeNumber(-5, 'Opening Stock').error?.includes('negative'), true);
    assert.strictEqual(parseStrictNonNegativeNumber('abc', 'Purchase Price').error?.includes('not a valid number'), true);
  });

  await it('4. Duplicate Name, SKU, and Barcode (catalog + in-file) rejected cleanly; cross-shop products do NOT collide', () => {
    const wb = XLSX.utils.book_new();
    const rows = [
      [...EXPECTED_TEMPLATE_HEADERS],
      ['Existing Name Item', 'SKU-NEW-1', 'BAR-NEW-1', 'Amul', 'Dairy', 'Milk', 'packet', 50, 60, 5, '0401', 10, 5, '', ''],
      ['Unique Name 2', 'SKU-EXIST', 'BAR-NEW-2', 'Amul', 'Dairy', 'Milk', 'packet', 50, 60, 5, '0401', 10, 5, '', ''],
      ['Unique Name 3', 'SKU-NEW-3', 'BAR-EXIST', 'Amul', 'Dairy', 'Milk', 'packet', 50, 60, 5, '0401', 10, 5, '', ''],
      ['Unique Name 4', 'SKU-NEW-4', 'BAR-NEW-4', 'Amul', 'Dairy', 'Milk', 'packet', -10, 60, 5, '0401', 10, 5, '', ''],
      // Shop B product values should NOT fail when importing for shop_alpha
      ['Shop B Exclusive Product', 'SKU-SHOP-B', 'BAR-SHOP-B', 'Amul', 'Dairy', 'Milk', 'packet', 50, 60, 5, '0401', 20, 5, '', ''],
      // In-file duplicate SKU
      ['Unique Name 6', 'SKU-SHOP-B', 'BAR-NEW-6', 'Amul', 'Dairy', 'Milk', 'packet', 50, 60, 5, '0401', 10, 5, '', '']
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Template');

    const existingProducts: Product[] = [
      {
        id: 'p1',
        shopId: 'shop_alpha',
        name: 'Existing Name Item',
        sku: 'SKU-EXIST',
        barcode: 'BAR-EXIST',
        category: 'Dairy',
        subcategory: 'Milk',
        uom: 'packet',
        minStockLevel: 5,
        unitPrice: 60,
        description: ''
      },
      {
        id: 'p_other',
        shopId: 'shop_beta',
        name: 'Shop B Exclusive Product',
        sku: 'SKU-SHOP-B',
        barcode: 'BAR-SHOP-B',
        category: 'Dairy',
        subcategory: 'Milk',
        uom: 'packet',
        minStockLevel: 5,
        unitPrice: 60,
        description: ''
      }
    ];

    const res = parseAndValidateProductWorkbook(wb, {
      shopId: 'shop_alpha',
      existingProducts
    });

    assert.strictEqual(res.validRows.length, 1);
    assert.strictEqual(res.validRows[0].product.name, 'Shop B Exclusive Product');
    assert.strictEqual(res.rowErrors.length, 5);
    assert.ok(res.rowErrors[0].errors.some((e) => e.includes('Duplicate Product Name')));
    assert.ok(res.rowErrors[1].errors.some((e) => e.includes('Duplicate SKU Code')));
    assert.ok(res.rowErrors[2].errors.some((e) => e.includes('Duplicate Barcode')));
    assert.ok(res.rowErrors[3].errors.some((e) => e.includes('cannot be negative')));
    assert.ok(res.rowErrors[4].errors.some((e) => e.includes('Duplicate SKU Code in file')));
  });

  await it('5. Sample template generator builds "Template" + "Read Me" and round-trips cleanly with 0 errors', () => {
    const wb = buildSampleTemplateWorkbook();
    assert.deepStrictEqual(wb.SheetNames, ['Template', 'Read Me']);

    const res = parseAndValidateProductWorkbook(wb, {
      shopId: 'shop_alpha',
      existingProducts: []
    });
    assert.strictEqual(res.schemaError, undefined);
    assert.strictEqual(res.rowErrors.length, 0);
    assert.strictEqual(res.validRows.length, 5);
    assert.strictEqual(res.validRows[2].product.gstPercent, 0); // Atta 0% GST preserved
  });

  await it('6. planProductImportBatches keeps every Firestore commit <= 400 operations', () => {
    const rows = Array.from({ length: 210 }, (_, idx) => ({
      id: idx,
      openingStock: idx % 2 === 0 ? 10 : 0 // 3 ops vs 1 op -> avg 2 ops/row -> 420 ops total
    }));
    const batches = planProductImportBatches(rows, 400);
    assert.strictEqual(batches.length, 2);
    for (const batch of batches) {
      const ops = batch.reduce((sum, r) => sum + (r.openingStock > 0 ? 3 : 1), 0);
      assert.ok(ops <= 400, `Batch exceeded 400 ops (${ops})`);
    }
    assert.strictEqual(batches.flat().length, 210);
  });

  await it('7. ProductService.add and ProductService.batchAdd reject empty shopId before any DB write', async () => {
    await assert.rejects(
      () =>
        ProductService.add({
          name: 'Test',
          sku: 'TEST-1',
          category: 'Dairy',
          subcategory: 'Milk',
          uom: 'packet',
          minStockLevel: 5,
          unitPrice: 10,
          description: '',
          shopId: ''
        }),
      /Shop ID is required/
    );

    await assert.rejects(
      () =>
        ProductService.batchAdd([
          {
            name: 'Test',
            sku: 'TEST-1',
            category: 'Dairy',
            subcategory: 'Milk',
            uom: 'packet',
            minStockLevel: 5,
            unitPrice: 10,
            description: '',
            shopId: ''
          }
        ]),
      /Shop ID is required/
    );
  });

  await it('8. Tenant-scoped subscription guards return [] synchronously when shopId is empty', () => {
    let items: any[] | null = null;
    const unsub1 = subscribeCollectionWithShopFallback('products', (x) => x, (d) => (items = d), { shopId: '' });
    assert.deepStrictEqual(items, []);
    unsub1();

    let grnItems: any[] | null = null;
    const unsub2 = GoodsReceiptService.subscribe('', (d) => (grnItems = d));
    assert.deepStrictEqual(grnItems, []);
    unsub2();

    let importHistory: any[] | null = null;
    const unsub3 = CatalogImportService.subscribe((d) => (importHistory = d), { shopId: '' });
    assert.deepStrictEqual(importHistory, []);
    unsub3();
  });

  await it('9. Static UI verification: core pages pass shopId to subscriptions and BulkUploadDialog has no error-bypass button', () => {
    const pagesToCheck = [
      'src/pages/Dashboard.tsx',
      'src/pages/InventoryPage.tsx',
      'src/pages/OrdersPage.tsx',
      'src/pages/ReportsPage.tsx',
      'src/pages/VendorsPage.tsx',
      'src/pages/SalesImportPage.tsx',
      'src/pages/ProductsPage.tsx'
    ];

    const servicePattern = /\b(ProductService|POService|InventoryService|MovementService|GRNService|CatalogImportService)\.subscribe\(/g;
    const extractBalancedArgs = (source: string, openParenIdx: number): string => {
      let depth = 0;
      for (let i = openParenIdx; i < source.length; i++) {
        if (source[i] === '(') depth++;
        else if (source[i] === ')') {
          depth--;
          if (depth === 0) return source.slice(openParenIdx + 1, i);
        }
      }
      return '';
    };

    for (const relPath of pagesToCheck) {
      const content = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
      const matches = [...content.matchAll(servicePattern)];
      assert.ok(matches.length > 0, `${relPath} should contain at least one scoped subscription`);
      for (const m of matches) {
        const openIdx = (m.index || 0) + m[0].length - 1;
        const args = extractBalancedArgs(content, openIdx);
        assert.ok(
          args.includes('shopId'),
          `${relPath} calls ${m[1]}.subscribe(...) without passing shopId: ${args}`
        );
      }
    }

    const salesReturns = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/SalesReturnsPage.tsx'), 'utf8');
    const salesReports = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/SalesReportsPage.tsx'), 'utf8');
    assert.ok(!salesReturns.includes('shop?.id'), 'SalesReturnsPage should not read non-existent shop?.id');
    assert.ok(!salesReports.includes('shop?.id'), 'SalesReportsPage should not read non-existent shop?.id');

    const bulkDialog = fs.readFileSync(path.resolve(process.cwd(), 'src/components/BulkUploadDialog.tsx'), 'utf8');
    assert.ok(!bulkDialog.includes('Clear All Errors'), 'Dangerous Clear All Errors bypass button must remain removed');
  });

  console.log('\n====================================================');
  console.log(`Material Restoration & Bulk Import QA Complete: ${passed} passed, ${failed} failed`);
  console.log('====================================================');
  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal test harness error:', err);
  process.exit(1);
});
