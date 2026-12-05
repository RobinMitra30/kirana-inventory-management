import { strict as assert } from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildImportRowErrors,
  computeSalesAnalytics,
  normalizeImportHistory
} from '../utils/salesAnalytics';
import { processSalesRowsWithDiscovery, SalesColumnMapping } from '../utils/salesProductDiscovery';
import { SalesImportPersistenceAdapter, SalesImportService } from '../services/store';
import {
  Product,
  SalesImport,
  SalesInvoice,
  SalesRecord,
  SalesReturn
} from '../types';

console.log('====================================================');
console.log('Starting Sales Importer <-> Sales & Billing QA Suite');
console.log('====================================================');

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    console.log(`  [PASS] ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`  [FAIL] ${name}`);
    console.error(`         ${err?.stack || err?.message || err}`);
    failed++;
  }
}

const shopAProducts: Product[] = [
  {
    id: 'p_milk',
    shopId: 'shop_alpha',
    sku: 'MILK-1L',
    name: 'Amul Gold Milk 1L',
    category: 'Dairy',
    subcategory: 'Milk',
    uom: 'Packet',
    minStockLevel: 10,
    description: '',
    unitPrice: 66,
    purchasePrice: 60,
    sellingPrice: 66,
    status: 'ACTIVE',
    isActive: true
  },
  {
    id: 'p_rice',
    shopId: 'shop_alpha',
    sku: 'RICE-5KG',
    name: 'Sona Masoori Rice 5kg',
    category: 'Grains',
    subcategory: 'Rice',
    uom: 'Bag',
    minStockLevel: 5,
    description: '',
    unitPrice: 340,
    purchasePrice: 290,
    sellingPrice: 340,
    status: 'ACTIVE',
    isActive: true
  },
  {
    id: 'p_spice',
    shopId: 'shop_alpha',
    sku: 'SPICE-100G',
    name: 'Kashmiri Chilli 100g',
    category: 'Spices',
    subcategory: 'Powder',
    uom: 'Pack',
    minStockLevel: 8,
    description: '',
    unitPrice: 95,
    purchasePrice: 70,
    sellingPrice: 95,
    status: 'ACTIVE',
    isActive: true
  },
  {
    id: 'p_beta_only',
    shopId: 'shop_beta',
    sku: 'BETA-1',
    name: 'Other Shop Item',
    category: 'Snacks',
    subcategory: 'General',
    uom: 'Pack',
    minStockLevel: 5,
    description: '',
    unitPrice: 500,
    purchasePrice: 400,
    sellingPrice: 500,
    status: 'ACTIVE',
    isActive: true
  }
];

const sampleInvoices: SalesInvoice[] = [
  {
    id: 'inv_1',
    shopId: 'shop_alpha',
    invoiceNumber: 'INV-2026-00001',
    invoiceDate: '2026-12-01T10:00:00.000Z',
    paymentMode: 'UPI',
    paymentStatus: 'PAID',
    invoiceStatus: 'FINALIZED',
    lineItems: [
      {
        productId: 'p_milk',
        productName: 'Amul Gold Milk 1L',
        sku: 'MILK-1L',
        uom: 'Packet',
        quantity: 3,
        unitSellingPrice: 66,
        discountPercent: 0,
        discountAmount: 0,
        gstPercent: 0,
        taxableAmount: 198,
        taxAmount: 0,
        lineTotal: 198
      }
    ],
    subtotal: 198,
    totalDiscount: 0,
    taxableAmount: 198,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 0,
    totalTax: 0,
    additionalCharges: 0,
    roundOff: 0,
    grandTotal: 198,
    amountPaid: 198,
    balanceDue: 0,
    createdAt: '2026-12-01T10:00:00.000Z',
    finalizedAt: '2026-12-01T10:00:00.000Z'
  },
  {
    id: 'inv_cancelled',
    shopId: 'shop_alpha',
    invoiceNumber: 'INV-2026-00002',
    invoiceDate: '2026-12-01T12:00:00.000Z',
    paymentMode: 'Cash',
    paymentStatus: 'UNPAID',
    invoiceStatus: 'CANCELLED',
    lineItems: [
      {
        productId: 'p_rice',
        productName: 'Sona Masoori Rice 5kg',
        sku: 'RICE-5KG',
        uom: 'Bag',
        quantity: 2,
        unitSellingPrice: 340,
        discountPercent: 0,
        discountAmount: 0,
        gstPercent: 0,
        taxableAmount: 680,
        taxAmount: 0,
        lineTotal: 680
      }
    ],
    subtotal: 680,
    totalDiscount: 0,
    taxableAmount: 680,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 0,
    totalTax: 0,
    additionalCharges: 0,
    roundOff: 0,
    grandTotal: 680,
    amountPaid: 0,
    balanceDue: 680,
    createdAt: '2026-12-01T12:00:00.000Z',
    finalizedAt: '2026-12-01T12:00:00.000Z'
  },
  {
    id: 'inv_beta',
    shopId: 'shop_beta',
    invoiceNumber: 'INV-BETA-00001',
    invoiceDate: '2026-12-01T11:00:00.000Z',
    paymentMode: 'Cash',
    paymentStatus: 'PAID',
    invoiceStatus: 'FINALIZED',
    lineItems: [
      {
        productId: 'p_beta_only',
        productName: 'Other Shop Item',
        sku: 'BETA-1',
        uom: 'Pack',
        quantity: 10,
        unitSellingPrice: 500,
        discountPercent: 0,
        discountAmount: 0,
        gstPercent: 0,
        taxableAmount: 5000,
        taxAmount: 0,
        lineTotal: 5000
      }
    ],
    subtotal: 5000,
    totalDiscount: 0,
    taxableAmount: 5000,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 0,
    totalTax: 0,
    additionalCharges: 0,
    roundOff: 0,
    grandTotal: 5000,
    amountPaid: 5000,
    balanceDue: 0,
    createdAt: '2026-12-01T11:00:00.000Z',
    finalizedAt: '2026-12-01T11:00:00.000Z'
  }
];

const sampleReturns: SalesReturn[] = [
  {
    id: 'ret_1',
    shopId: 'shop_alpha',
    invoiceId: 'inv_1',
    invoiceNumber: 'INV-2026-00001',
    returnDate: '2026-12-01T14:00:00.000Z',
    reason: 'Opened pack',
    condition: 'RESELLABLE',
    status: 'COMPLETED',
    returnedItems: [
      {
        productId: 'p_milk',
        productName: 'Amul Gold Milk 1L',
        quantity: 1,
        unitPrice: 66,
        refundAmount: 66,
        condition: 'RESELLABLE'
      }
    ],
    totalRefundAmount: 66,
    processedBy: 'owner_1',
    createdAt: '2026-12-01T14:00:00.000Z'
  }
];

const sampleImports: SalesImport[] = [
  {
    importId: 'imp_applied_1',
    shopId: 'shop_alpha',
    fileName: 'nov_dec_sales.xlsx',
    fileHash: 'hash_nov_dec_1',
    fileType: 'xlsx',
    periodStart: '2026-11-30',
    periodEnd: '2026-12-08',
    totalRows: 5,
    validRows: 3,
    invalidRows: 2,
    failedRows: 1,
    skippedRows: 1,
    unmatchedRows: 1,
    duplicateRows: 0,
    status: 'APPLIED',
    rowErrors: [
      {
        rowNumber: 4,
        sourceData: { identifier: 'BAD-SKU', sku: 'BAD-SKU', quantity: 2, saleDate: '2026-12-02' },
        errorType: 'UNMATCHED_PRODUCT',
        errorMessage: 'Product not found in catalog',
        resolutionStatus: 'UNRESOLVED'
      },
      {
        rowNumber: 5,
        sourceData: { identifier: 'IGNORED-1', sku: 'IGNORED-1', quantity: 1, saleDate: '2026-12-02' },
        errorType: 'SKIPPED_IGNORED',
        errorMessage: 'Product was marked "Ignore for Now" during import review',
        resolutionStatus: 'IGNORED'
      }
    ],
    createdBy: 'owner_1',
    createdAt: '2026-12-09T09:00:00.000Z',
    appliedAt: '2026-12-09T09:00:00.000Z'
  },
  {
    importId: 'imp_failed_ignore',
    shopId: 'shop_alpha',
    fileName: 'failed_upload.csv',
    fileHash: 'hash_fail_1',
    fileType: 'csv',
    periodStart: '2026-12-01',
    periodEnd: '2026-12-01',
    totalRows: 1,
    validRows: 0,
    invalidRows: 1,
    unmatchedRows: 1,
    duplicateRows: 0,
    status: 'FAILED',
    createdBy: 'owner_1',
    createdAt: '2026-12-09T10:00:00.000Z'
  },
  {
    importId: 'imp_beta',
    shopId: 'shop_beta',
    fileName: 'beta_sales.csv',
    fileHash: 'hash_beta_1',
    fileType: 'csv',
    periodStart: '2026-12-01',
    periodEnd: '2026-12-01',
    totalRows: 1,
    validRows: 1,
    invalidRows: 0,
    unmatchedRows: 0,
    duplicateRows: 0,
    status: 'APPLIED',
    createdBy: 'beta_owner',
    createdAt: '2026-12-09T11:00:00.000Z',
    appliedAt: '2026-12-09T11:00:00.000Z'
  }
];

const sampleSalesRecords: SalesRecord[] = [
  {
    salesRecordId: 'sr_1',
    shopId: 'shop_alpha',
    importId: 'imp_applied_1',
    productId: 'p_rice',
    productName: 'Sona Masoori Rice 5kg',
    sku: 'RICE-5KG',
    quantitySold: 4,
    unit: 'Bag',
    unitSellingPrice: 340,
    totalSalesAmount: 1360,
    saleDate: '2026-11-30',
    sourceRowNumber: 1,
    createdAt: '2026-12-09T09:00:00.000Z',
    createdBy: 'owner_1'
  },
  {
    salesRecordId: 'sr_2',
    shopId: 'shop_alpha',
    importId: 'imp_applied_1',
    productId: 'p_milk',
    productName: 'Amul Gold Milk 1L',
    sku: 'MILK-1L',
    quantitySold: 5,
    unit: 'Packet',
    unitSellingPrice: 66,
    totalSalesAmount: 0, // Verify legacy zero totalSalesAmount falls back cleanly to qty * unitSellingPrice
    saleDate: '2026-12-02',
    sourceRowNumber: 2,
    createdAt: '2026-12-09T09:00:00.000Z',
    createdBy: 'owner_1'
  },
  {
    salesRecordId: 'sr_3',
    shopId: 'shop_alpha',
    importId: 'imp_applied_1',
    productId: 'p_rice',
    productName: 'Sona Masoori Rice 5kg',
    sku: 'RICE-5KG',
    quantitySold: 1,
    unit: 'Bag',
    unitSellingPrice: 340,
    totalSalesAmount: 340,
    saleDate: '2026-12-08',
    sourceRowNumber: 3,
    createdAt: '2026-12-09T09:00:00.000Z',
    createdBy: 'owner_1'
  },
  // Linked POS invoice duplicate record must NOT be double counted
  {
    salesRecordId: 'sr_overlap',
    shopId: 'shop_alpha',
    importId: 'imp_applied_1',
    productId: 'p_milk',
    productName: 'Amul Gold Milk 1L',
    sku: 'MILK-1L',
    quantitySold: 3,
    unit: 'Packet',
    unitSellingPrice: 66,
    totalSalesAmount: 198,
    saleDate: '2026-12-01',
    sourceRowNumber: 99,
    createdAt: '2026-12-09T09:00:00.000Z',
    createdBy: 'owner_1',
    invoiceId: 'inv_1'
  } as SalesRecord & { invoiceId?: string },
  // Record belonging to FAILED import must be excluded
  {
    salesRecordId: 'sr_failed_import',
    shopId: 'shop_alpha',
    importId: 'imp_failed_ignore',
    productId: 'p_spice',
    productName: 'Kashmiri Chilli 100g',
    sku: 'SPICE-100G',
    quantitySold: 10,
    unit: 'Pack',
    unitSellingPrice: 95,
    totalSalesAmount: 950,
    saleDate: '2026-12-01',
    sourceRowNumber: 1,
    createdAt: '2026-12-09T10:00:00.000Z',
    createdBy: 'owner_1'
  },
  // Cross-tenant beta record must be isolated out
  {
    salesRecordId: 'sr_beta',
    shopId: 'shop_beta',
    importId: 'imp_beta',
    productId: 'p_beta_only',
    productName: 'Other Shop Item',
    sku: 'BETA-1',
    quantitySold: 20,
    unit: 'Pack',
    unitSellingPrice: 500,
    totalSalesAmount: 10000,
    saleDate: '2026-12-01',
    sourceRowNumber: 1,
    createdAt: '2026-12-09T11:00:00.000Z',
    createdBy: 'beta_owner'
  }
];

async function runSuite() {
  await test('1. Combines POS invoice revenue (net of returns) and imported sales revenue accurately without double counting or tenant leaks', () => {
    const result = computeSalesAnalytics({
      shopId: 'shop_alpha',
      products: shopAProducts,
      salesInvoices: sampleInvoices,
      salesReturns: sampleReturns,
      salesRecords: sampleSalesRecords,
      salesImports: sampleImports
    });

    // POS: inv_1 had 3*66=198 minus ret_1 1*66=66 => 132 revenue, 2 units, 1 POS invoice
    assert.equal(result.overview.posRevenue, 132);
    assert.equal(result.overview.posUnitsSold, 2);
    assert.equal(result.overview.posTransactionCount, 1);

    // Imported: sr_1 (4*340=1360) + sr_2 (5*66=330) + sr_3 (1*340=340) = 2030 revenue, 10 units, 3 records
    // (sr_overlap skipped due to invoiceId='inv_1', sr_failed_import skipped due to FAILED import, sr_beta excluded by shopId)
    assert.equal(result.overview.importedRevenue, 2030);
    assert.equal(result.overview.importedUnitsSold, 10);
    assert.equal(result.overview.importedRecordCount, 3);

    // Combined totals
    assert.equal(result.overview.totalRevenue, 2162);
    assert.equal(result.overview.totalUnitsSold, 12);

    // ATV is strictly supported using POS transactions only (132 / 1 = 132), NOT dividing by imported rows
    assert.equal(result.overview.isAverageTransactionValueSupported, true);
    assert.equal(result.overview.averageTransactionValue, 132);
  });

  await test('2. Suppresses Average Transaction Value when only imported sales records exist', () => {
    const result = computeSalesAnalytics({
      shopId: 'shop_alpha',
      products: shopAProducts,
      salesInvoices: [],
      salesReturns: [],
      salesRecords: sampleSalesRecords,
      salesImports: sampleImports
    });

    assert.equal(result.overview.posTransactionCount, 0);
    assert.equal(result.overview.importedRecordCount, 4); // sr_overlap is counted when no POS invoice exists
    assert.equal(result.overview.isAverageTransactionValueSupported, false);
    assert.equal(result.overview.averageTransactionValue, null);
  });

  await test('3. Supports Daily, Weekly, and Monthly trend granularity and Date Range / Source filters', () => {
    const full = computeSalesAnalytics({
      shopId: 'shop_alpha',
      products: shopAProducts,
      salesInvoices: sampleInvoices,
      salesReturns: sampleReturns,
      salesRecords: sampleSalesRecords,
      salesImports: sampleImports
    });

    // Daily buckets: 2026-11-30, 2026-12-01, 2026-12-02, 2026-12-08
    assert.deepEqual(
      full.trends.daily.map((d) => d.bucketKey),
      ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-08']
    );

    // Weekly buckets (Monday-anchored): 2026-11-30..12-06 is week 2026-11-30; 2026-12-08 falls in week 2026-12-07
    assert.deepEqual(
      full.trends.weekly.map((w) => w.bucketKey),
      ['2026-11-30', '2026-12-07']
    );
    assert.equal(full.trends.weekly[0].totalRevenue, 1360 + 132 + 330);
    assert.equal(full.trends.weekly[1].totalRevenue, 340);

    // Monthly buckets: 2026-11 and 2026-12
    assert.deepEqual(
      full.trends.monthly.map((m) => m.bucketKey),
      ['2026-11', '2026-12']
    );
    assert.equal(full.trends.monthly[0].totalRevenue, 1360);
    assert.equal(full.trends.monthly[1].totalRevenue, 802);

    // Date range filter: 2026-12-01 to 2026-12-05 excludes 11-30 and 12-08
    const decemberWindow = computeSalesAnalytics({
      shopId: 'shop_alpha',
      products: shopAProducts,
      salesInvoices: sampleInvoices,
      salesReturns: sampleReturns,
      salesRecords: sampleSalesRecords,
      salesImports: sampleImports,
      startDate: '2026-12-01',
      endDate: '2026-12-05'
    });
    assert.equal(decemberWindow.overview.totalRevenue, 132 + 330);
    assert.equal(decemberWindow.overview.totalUnitsSold, 2 + 5);

    // Source filter: SALES_IMPORT only excludes POS invoice
    const importOnly = computeSalesAnalytics({
      shopId: 'shop_alpha',
      products: shopAProducts,
      salesInvoices: sampleInvoices,
      salesReturns: sampleReturns,
      salesRecords: sampleSalesRecords,
      salesImports: sampleImports,
      sourceFilter: 'SALES_IMPORT'
    });
    assert.equal(importOnly.overview.posRevenue, 0);
    // Counted invoice IDs still track finalized inv_1 so sr_overlap doesn't fabricate double counting
    assert.equal(importOnly.overview.importedRevenue, 2030);
    assert.equal(importOnly.overview.isAverageTransactionValueSupported, false);
  });

  await test('4. Computes Product-wise Sales Reports with Top-Selling and Low-Selling rankings', () => {
    const result = computeSalesAnalytics({
      shopId: 'shop_alpha',
      products: shopAProducts,
      salesInvoices: sampleInvoices,
      salesReturns: sampleReturns,
      salesRecords: sampleSalesRecords,
      salesImports: sampleImports
    });

    // Top selling #1 should be Rice (5 bags, ₹1700 across 2 import records)
    assert.equal(result.topSellingProducts[0].productId, 'p_rice');
    assert.equal(result.topSellingProducts[0].quantitySold, 5);
    assert.equal(result.topSellingProducts[0].totalRevenue, 1700);
    assert.equal(result.topSellingProducts[0].salesRecordCount, 2);

    // Milk: 2 POS + 5 Imported = 7 units, ₹132 + ₹330 = ₹462 across 2 records
    const milkRow = result.productReports.find((p) => p.productId === 'p_milk');
    assert.ok(milkRow);
    assert.equal(milkRow.quantitySold, 7);
    assert.equal(milkRow.totalRevenue, 462);
    assert.equal(milkRow.salesRecordCount, 2);

    // Low selling #1 should be Kashmiri Chilli (0 sold in shop_alpha after ignoring FAILED import)
    assert.equal(result.lowSellingProducts[0].productId, 'p_spice');
    assert.equal(result.lowSellingProducts[0].quantitySold, 0);
    assert.equal(result.lowSellingProducts[0].totalRevenue, 0);

    // Cross-tenant product must not appear
    assert.equal(
      result.productReports.some((p) => p.productId === 'p_beta_only'),
      false
    );
  });

  await test('5. Captures failed/skipped rowErrors and prevents duplicate SHA-256 fileHash re-imports', async () => {
    const mapping: SalesColumnMapping = {
      productCol: 'Product Name',
      skuCol: 'SKU',
      productNameCol: 'Product Name',
      qtyCol: 'Quantity Sold',
      dateCol: 'Sale Date',
      priceCol: 'Selling Price',
      amountCol: ''
    };

    const rawRows = [
      {
        SKU: 'MILK-1L',
        'Product Name': 'Amul Gold Milk 1L',
        'Quantity Sold': 2,
        'Sale Date': '2026-12-03',
        'Selling Price': 66
      },
      {
        SKU: 'NEW-IGN',
        'Product Name': 'Ignored Snack',
        'Quantity Sold': 4,
        'Sale Date': '2026-12-03',
        'Selling Price': 20
      },
      {
        SKU: 'MILK-1L',
        'Product Name': 'Amul Gold Milk 1L',
        'Quantity Sold': -3,
        'Sale Date': 'bad-date',
        'Selling Price': 66
      }
    ];

    const { parsedRows, discoveredProducts } = processSalesRowsWithDiscovery(
      rawRows,
      mapping,
      shopAProducts,
      'shop_alpha'
    );
    const ignoredSet = new Set(discoveredProducts.map((d) => d.groupKey));
    const { rowErrors, failedRows, skippedRows } = buildImportRowErrors(parsedRows, ignoredSet);

    assert.equal(skippedRows, 1);
    assert.equal(failedRows, 1);
    assert.equal(rowErrors.length, 2);
    assert.equal(rowErrors[0].errorType, 'SKIPPED_IGNORED');
    assert.equal(rowErrors[1].errorType, 'VALIDATION_ERROR');

    // Duplicate SHA-256 protection & cross-tenant rejection via SalesImportService.applyImport adapter
    const appliedHashes = new Set<string>();
    const storedImports: SalesImport[] = [];
    const storedRecords: SalesRecord[] = [];
    const adapter: SalesImportPersistenceAdapter = {
      hasAppliedImportWithHash: async (sid, hash) => appliedHashes.has(`${sid}::${hash}`),
      persistImportAndRecords: async (imp, recs) => {
        const importId = `imp_${storedImports.length + 1}`;
        appliedHashes.add(`${imp.shopId}::${imp.fileHash}`);
        storedImports.push({ ...imp, importId });
        recs.forEach((r, idx) =>
          storedRecords.push({ ...r, importId, salesRecordId: `sr_${idx + 1}` })
        );
        return importId;
      }
    };

    const payload: SalesImport = {
      importId: '',
      shopId: 'shop_alpha',
      fileName: 'dec_sales.csv',
      fileHash: 'sha256_unique_file_1',
      fileType: 'csv',
      periodStart: '2026-12-03',
      periodEnd: '2026-12-03',
      totalRows: 3,
      validRows: 1,
      invalidRows: 2,
      failedRows,
      skippedRows,
      unmatchedRows: 1,
      duplicateRows: 0,
      rowErrors,
      status: 'PREVIEW',
      createdBy: 'owner_1',
      createdAt: new Date().toISOString()
    };

    const validRecs: SalesRecord[] = [
      {
        salesRecordId: '',
        shopId: 'shop_alpha',
        importId: '',
        productId: 'p_milk',
        productName: 'Amul Gold Milk 1L',
        sku: 'MILK-1L',
        quantitySold: 2,
        unit: 'Packet',
        unitSellingPrice: 66,
        totalSalesAmount: 0,
        saleDate: '2026-12-03',
        sourceRowNumber: 1,
        createdAt: '',
        createdBy: 'owner_1'
      }
    ];

    const newImportId = await SalesImportService.applyImport(
      'shop_alpha',
      payload,
      validRecs,
      { uid: 'owner_1' },
      { adapter }
    );
    assert.equal(newImportId, 'imp_1');
    assert.equal(storedRecords[0].totalSalesAmount, 132);

    // Normalized import history reflects persisted counts and row errors
    const history = normalizeImportHistory(storedImports, 'shop_alpha');
    assert.equal(history.length, 1);
    assert.equal(history[0].failedRows, 1);
    assert.equal(history[0].skippedOrDuplicateRows, 1);
    assert.equal(history[0].rowErrors.length, 2);

    // Duplicate re-import with identical SHA-256 hash MUST be rejected
    await assert.rejects(
      () =>
        SalesImportService.applyImport(
          'shop_alpha',
          payload,
          validRecs,
          { uid: 'owner_1' },
          { adapter }
        ),
      /Duplicate import prevented/
    );

    // Cross-tenant record mismatch MUST be rejected
    await assert.rejects(
      () =>
        SalesImportService.applyImport(
          'shop_alpha',
          { ...payload, fileHash: 'sha256_other' },
          [{ ...validRecs[0], shopId: 'shop_beta' }],
          { uid: 'owner_1' },
          { adapter }
        ),
      /Cross-tenant sales record rejected/
    );
  });

  await test('6. Sales & Billing UI pages integrate imported sales without fabricating POS invoices', () => {
    const reportsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/SalesReportsPage.tsx'),
      'utf8'
    );
    const historySrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/SalesHistoryPage.tsx'),
      'utf8'
    );
    const importSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/SalesImportPage.tsx'),
      'utf8'
    );
    const dashSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/Dashboard.tsx'),
      'utf8'
    );

    assert.ok(reportsSrc.includes('SalesImportService.subscribeSalesRecords'));
    assert.ok(reportsSrc.includes('SalesImportService.subscribeImports'));
    assert.ok(reportsSrc.includes('computeSalesAnalytics'));
    assert.ok(reportsSrc.includes('SalesImportHistoryPanel'));

    assert.ok(historySrc.includes('SalesImportService.subscribeSalesRecords'));
    assert.ok(historySrc.includes('IMPORTED_RECORDS'));
    assert.ok(historySrc.includes('SalesImportHistoryPanel'));

    assert.ok(importSrc.includes('buildImportRowErrors'));
    assert.ok(importSrc.includes('SalesImportHistoryPanel'));
    assert.equal(importSrc.includes('finalizeInvoice'), false);

    assert.ok(dashSrc.includes('computeSalesAnalytics'));
  });

  console.log('====================================================');
  console.log(`Sales Billing Integration QA Summary: Passed=${passed}, Failed=${failed}`);
  console.log('====================================================');
  if (failed > 0) {
    process.exit(1);
  }
}

runSuite();
