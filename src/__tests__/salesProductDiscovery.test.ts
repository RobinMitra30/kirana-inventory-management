import { strict as assert } from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyResolvedProductToSalesRows,
  evaluateDiscoveredProductStatus,
  findPossibleProductDuplicates,
  processSalesRowsWithDiscovery,
  refreshSalesRowsAgainstCatalog,
  toCatalogProductPayload,
  validateDiscoveredProductDraft,
  SalesColumnMapping
} from '../utils/salesProductDiscovery';
import { DiscoveryBatchWriteOp, DiscoveryCatalogAdapter, ProductService } from '../services/store';
import { MovementType, Product } from '../types';

console.log('====================================================');
console.log('Starting Auto Product Discovery & Catalog Creation QA');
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

function createInMemoryDiscoveryAdapter(initialProducts: Product[] = []): {
  adapter: DiscoveryCatalogAdapter;
  writes: DiscoveryBatchWriteOp[];
  products: Product[];
} {
  const products = [...initialProducts];
  const writes: DiscoveryBatchWriteOp[] = [];
  let seq = 1;

  return {
    products,
    writes,
    adapter: {
      listShopProducts: async (shopId: string) =>
        products.filter((p) => p.shopId === shopId && !p.isDeleted),
      generateDocId: (col) => `${col}_doc_${seq++}`,
      commitBatch: async (ops) => {
        writes.push(...ops);
        for (const op of ops) {
          if (op.collectionName === 'products') {
            products.push(op.data as Product);
          }
        }
      }
    }
  };
}

const existingCatalog: Product[] = [
  {
    id: 'prod_existing_1',
    shopId: 'shop_alpha',
    sku: 'MILK-AMUL-1L',
    name: 'Amul Gold Milk 1L',
    category: 'Dairy Products',
    subcategory: 'Milk',
    uom: 'Packet',
    minStockLevel: 10,
    description: 'Fresh milk',
    unitPrice: 66,
    purchasePrice: 60,
    sellingPrice: 66,
    barcode: '8901262010011',
    status: 'ACTIVE',
    isActive: true
  },
  {
    id: 'prod_other_shop',
    shopId: 'shop_beta',
    sku: 'NEW-OATS-73',
    name: 'Maggi Oats Noodles 73g',
    category: 'Snacks',
    subcategory: 'Noodles',
    uom: 'Packet',
    minStockLevel: 5,
    description: 'Other shop item',
    unitPrice: 28,
    purchasePrice: 22,
    sellingPrice: 28,
    status: 'ACTIVE',
    isActive: true
  }
];

const defaultMapping: SalesColumnMapping = {
  productCol: 'Product Name',
  skuCol: 'SKU',
  productNameCol: 'Product Name',
  categoryCol: 'Category',
  unitCol: 'Unit',
  priceCol: 'Selling Price',
  purchasePriceCol: 'Purchase Price',
  qtyCol: 'Quantity Sold',
  dateCol: 'Sale Date',
  amountCol: ''
};

async function runSuite() {
  await test('1. Matches existing products by SKU first, then normalized name, and classifies unknown items as NEW_PRODUCT', () => {
    const rows = [
      {
        SKU: 'milk-amul-1l',
        'Product Name': 'Any Display Name',
        Category: 'Dairy Products',
        Unit: 'Packet',
        'Selling Price': 66,
        'Quantity Sold': 4,
        'Sale Date': '2026-12-01'
      },
      {
        SKU: '',
        'Product Name': '  amul   gold milk  1l ',
        Category: 'Dairy Products',
        Unit: 'Packet',
        'Selling Price': 66,
        'Quantity Sold': 2,
        'Sale Date': '2026-12-01'
      },
      {
        SKU: 'NEW-OATS-73',
        'Product Name': 'Maggi Oats Noodles 73g',
        Category: 'Snacks and Packaged Foods',
        Unit: 'Packet',
        'Selling Price': 28,
        'Purchase Price': 22,
        'Quantity Sold': 6,
        'Sale Date': '2026-12-01'
      },
      {
        SKU: 'new-oats-73',
        'Product Name': 'Maggi Oats Noodles 73g',
        Category: 'Snacks and Packaged Foods',
        Unit: 'Packet',
        'Selling Price': 28,
        'Quantity Sold': 9,
        'Sale Date': '2026-12-02'
      }
    ];

    const result = processSalesRowsWithDiscovery(rows, defaultMapping, existingCatalog, 'shop_alpha');

    // First 2 rows matched shop_alpha's existing product via SKU then normalized name
    assert.equal(result.parsedRows[0].matchStatus, 'MATCHED');
    assert.equal(result.parsedRows[0].matchedProduct?.id, 'prod_existing_1');
    assert.equal(result.parsedRows[1].matchStatus, 'MATCHED');
    assert.equal(result.parsedRows[1].matchedProduct?.id, 'prod_existing_1');

    // Rows 3 & 4 do NOT collide with shop_beta's product and group into 1 NEW_PRODUCT candidate
    assert.equal(result.parsedRows[2].matchStatus, 'NEW_PRODUCT');
    assert.equal(result.parsedRows[3].matchStatus, 'NEW_PRODUCT');
    assert.equal(result.discoveredProducts.length, 1);

    const candidate = result.discoveredProducts[0];
    assert.equal(candidate.sku, 'NEW-OATS-73');
    assert.equal(candidate.name, 'Maggi Oats Noodles 73g');
    assert.equal(candidate.salesRecordCount, 2);
    assert.equal(candidate.totalQuantitySold, 15);
    assert.equal(candidate.openingStock, 0); // NEVER derived from quantitySold (15)
    assert.equal(candidate.status, 'READY');
  });

  await test('2. Missing mandatory fields keep status NEEDS_DETAILS and never invent fake prices/category/unit', () => {
    const rows = [
      {
        SKU: 'NEW-CHAI-250',
        'Product Name': 'Assam Gold Tea 250g',
        Category: '',
        Unit: '',
        'Selling Price': '',
        'Purchase Price': '',
        'Quantity Sold': 12,
        'Sale Date': '2026-12-03'
      }
    ];

    const result = processSalesRowsWithDiscovery(rows, defaultMapping, existingCatalog, 'shop_alpha');
    assert.equal(result.discoveredProducts.length, 1);

    const candidate = result.discoveredProducts[0];
    assert.equal(candidate.status, 'NEEDS_DETAILS');
    assert.equal(candidate.category, '');
    assert.equal(candidate.unit, '');
    assert.equal(candidate.purchasePrice, null);
    assert.equal(candidate.sellingPrice, null);
    assert.equal(candidate.openingStock, 0);
    assert.deepEqual(candidate.missingFields, [
      'Category',
      'Unit',
      'Purchase Price',
      'Selling Price'
    ]);

    const validation = validateDiscoveredProductDraft(candidate, existingCatalog, 'shop_alpha');
    assert.equal(validation.isValid, false);
  });

  await test('3. Duplicate prevention detects exact SKU, exact normalized name, and similar product names within tenant only', () => {
    const exactSkuMatches = findPossibleProductDuplicates(
      { sku: ' milk-amul-1l ', name: 'Different Name' },
      existingCatalog,
      'shop_alpha'
    );
    assert.equal(exactSkuMatches.length, 1);
    assert.equal(exactSkuMatches[0].reason, 'SKU_EXACT');
    assert.equal(exactSkuMatches[0].isHardBlock, true);

    const exactNameMatches = findPossibleProductDuplicates(
      { sku: 'OTHER-SKU', name: '  AMUL GOLD   MILK 1L ' },
      existingCatalog,
      'shop_alpha'
    );
    assert.equal(exactNameMatches.length, 1);
    assert.equal(exactNameMatches[0].reason, 'NAME_EXACT');
    assert.equal(exactNameMatches[0].isHardBlock, true);

    const similarMatches = findPossibleProductDuplicates(
      { sku: 'OTHER-SKU', name: 'Amul Gold Milk 1 L' },
      existingCatalog,
      'shop_alpha'
    );
    assert.equal(similarMatches.length, 1);
    assert.equal(similarMatches[0].reason, 'NAME_SIMILAR');
    assert.equal(similarMatches[0].isHardBlock, false);

    // Cross-tenant isolation: shop_beta's NEW-OATS-73 does not trigger duplicate for shop_alpha
    const crossTenantMatches = findPossibleProductDuplicates(
      { sku: 'NEW-OATS-73', name: 'Maggi Oats Noodles 73g' },
      existingCatalog,
      'shop_alpha'
    );
    assert.equal(crossTenantMatches.length, 0);
  });

  await test('4. ProductService.createDiscoveredProducts creates catalog product with openingStock=0 without writing stock or adding sold qty', async () => {
    const { adapter, writes, products } = createInMemoryDiscoveryAdapter(existingCatalog);

    const rows = [
      {
        SKU: 'NEW-OATS-73',
        'Product Name': 'Maggi Oats Noodles 73g',
        Category: 'Snacks and Packaged Foods',
        Unit: 'Packet',
        'Selling Price': 28,
        'Purchase Price': 22,
        'Quantity Sold': 11,
        'Sale Date': '2026-12-03'
      }
    ];
    const { parsedRows, discoveredProducts } = processSalesRowsWithDiscovery(
      rows,
      defaultMapping,
      existingCatalog,
      'shop_alpha'
    );
    const candidate = discoveredProducts[0];

    const res = await ProductService.createDiscoveredProducts(
      [
        {
          groupKey: candidate.groupKey,
          product: toCatalogProductPayload(candidate, 'shop_alpha'),
          openingStock: 0
        }
      ],
      {
        shopId: 'shop_alpha',
        user: { uid: 'owner_1', name: 'Shop Owner' },
        adapter
      }
    );

    assert.equal(res.created.length, 1);
    assert.equal(res.duplicateConflicts.length, 0);
    assert.equal(res.failed.length, 0);

    const createdProd = res.created[0].product;
    assert.equal(createdProd.shopId, 'shop_alpha');
    assert.equal(createdProd.sku, 'NEW-OATS-73');
    assert.equal(createdProd.openingStock, 0);

    // Must write products + auditLogEvents ONLY (NO stocks, NO stockMovements for openingStock=0)
    assert.equal(writes.filter((w) => w.collectionName === 'products').length, 1);
    assert.equal(writes.filter((w) => w.collectionName === 'auditLogEvents').length, 1);
    assert.equal(writes.filter((w) => w.collectionName === 'stocks').length, 0);
    assert.equal(writes.filter((w) => w.collectionName === 'stockMovements').length, 0);

    // Sales rows automatically relink when refreshed against updated catalog
    const relinked = refreshSalesRowsAgainstCatalog(parsedRows, products, 'shop_alpha');
    assert.equal(relinked[0].matchStatus, 'MATCHED');
    assert.equal(relinked[0].matchedProduct?.id, createdProd.id);
    assert.equal(relinked[0].errors.length, 0);
  });

  await test('5. Explicit openingStock > 0 writes canonical stock + OPENING_STOCK movement; retries block duplicates', async () => {
    const { adapter, writes } = createInMemoryDiscoveryAdapter(existingCatalog);

    const payload = {
      shopId: 'shop_alpha',
      sku: 'RICE-SONA-5KG',
      name: 'Sona Masoori Rice 5kg',
      category: 'Grocery',
      subcategory: 'Rice & Grains',
      uom: 'Packet',
      purchasePrice: 290,
      sellingPrice: 340,
      unitPrice: 340,
      minStockLevel: 5,
      openingStock: 12,
      description: '5kg bag'
    };

    const firstRun = await ProductService.createDiscoveredProducts(
      [{ groupKey: 'sku:rice-sona-5kg', product: payload, openingStock: 12 }],
      { shopId: 'shop_alpha', user: { uid: 'owner_1', name: 'Owner' }, adapter }
    );
    assert.equal(firstRun.created.length, 1);

    const stockWrite = writes.find((w) => w.collectionName === 'stocks');
    const movementWrite = writes.find((w) => w.collectionName === 'stockMovements');
    assert.ok(stockWrite);
    assert.equal(stockWrite.data.physicalStock, 12);
    assert.equal(stockWrite.data.availableStock, 12);
    assert.ok(movementWrite);
    assert.equal(movementWrite.data.type, MovementType.OPENING_STOCK);
    assert.equal(movementWrite.data.quantity, 12);

    // Retry / duplicate creation attempt MUST be blocked cleanly
    const retryRun = await ProductService.createDiscoveredProducts(
      [{ groupKey: 'sku:rice-sona-5kg', product: payload, openingStock: 12 }],
      { shopId: 'shop_alpha', user: { uid: 'owner_1', name: 'Owner' }, adapter }
    );
    assert.equal(retryRun.created.length, 0);
    assert.equal(retryRun.duplicateConflicts.length, 1);
    assert.equal(retryRun.duplicateConflicts[0].existingProduct.id, firstRun.created[0].product.id);
  });

  await test('6. Ignoring a product excludes its rows from valid imports without discarding other valid rows', () => {
    const rows = [
      {
        SKU: 'MILK-AMUL-1L',
        'Product Name': 'Amul Gold Milk 1L',
        Category: 'Dairy Products',
        Unit: 'Packet',
        'Selling Price': 66,
        'Quantity Sold': 5,
        'Sale Date': '2026-12-03'
      },
      {
        SKU: 'IGN-ITEM-1',
        'Product Name': 'Ignored Trial Item',
        Category: '',
        Unit: '',
        'Selling Price': '',
        'Quantity Sold': 3,
        'Sale Date': '2026-12-03'
      }
    ];

    const { parsedRows, discoveredProducts } = processSalesRowsWithDiscovery(
      rows,
      defaultMapping,
      existingCatalog,
      'shop_alpha'
    );

    const afterIgnore = applyResolvedProductToSalesRows(
      parsedRows,
      discoveredProducts[0].groupKey,
      null,
      'IGNORE'
    );

    const validRows = afterIgnore.filter((r) => r.errors.length === 0 && r.matchedProduct !== null);
    const invalidRows = afterIgnore.filter((r) => r.errors.length > 0 || r.matchedProduct === null);
    assert.equal(validRows.length, 1);
    assert.equal(invalidRows.length, 1);
    assert.equal(invalidRows[0].matchStatus, 'UNMATCHED');

    // Preserving ignored groups during catalog refresh keeps ignored row unmatched
    const refreshed = refreshSalesRowsAgainstCatalog(
      afterIgnore,
      existingCatalog,
      'shop_alpha',
      new Set([discoveredProducts[0].groupKey])
    );
    assert.equal(refreshed[1].matchStatus, 'UNMATCHED');

    // Verify evaluateDiscoveredProductStatus leaves IGNORED intact
    const ignoredCandidate = evaluateDiscoveredProductStatus(
      { ...discoveredProducts[0], status: 'IGNORED' },
      existingCatalog,
      'shop_alpha'
    );
    assert.equal(ignoredCandidate.status, 'IGNORED');
  });

  await test('7. Tenant isolation rejects empty or cross-tenant shopId in createDiscoveredProducts', async () => {
    const { adapter } = createInMemoryDiscoveryAdapter(existingCatalog);

    await assert.rejects(
      () =>
        ProductService.createDiscoveredProducts(
          [
            {
              groupKey: 'g1',
              product: {
                shopId: '',
                sku: 'X-1',
                name: 'Item X',
                category: 'Grocery',
                subcategory: 'General',
                uom: 'Piece',
                minStockLevel: 5,
                description: '',
                unitPrice: 10,
                purchasePrice: 8,
                sellingPrice: 10
              }
            }
          ],
          { shopId: '', adapter }
        ),
      /Shop ID is required/
    );

    const crossTenantRes = await ProductService.createDiscoveredProducts(
      [
        {
          groupKey: 'g_cross',
          product: {
            shopId: 'shop_beta',
            sku: 'CROSS-1',
            name: 'Cross Tenant Item',
            category: 'Grocery',
            subcategory: 'General',
            uom: 'Piece',
            minStockLevel: 5,
            description: '',
            unitPrice: 20,
            purchasePrice: 15,
            sellingPrice: 20
          }
        }
      ],
      { shopId: 'shop_alpha', adapter }
    );
    assert.equal(crossTenantRes.created.length, 0);
    assert.equal(crossTenantRes.failed.length, 1);
    assert.match(crossTenantRes.failed[0].error, /Cross-tenant product rejected/);
  });

  await test('8. SalesImportPage uses discovery workflow and preserves spreadsheet security invariants', () => {
    const salesPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/SalesImportPage.tsx'),
      'utf8'
    );
    assert.ok(salesPageSrc.includes('New Products Detected'));
    assert.ok(salesPageSrc.includes('Create New Products & Continue'));
    assert.ok(salesPageSrc.includes('Create All New Products'));
    assert.ok(salesPageSrc.includes('validateSpreadsheetFile'));
    assert.ok(salesPageSrc.includes('parseSpreadsheetWithWorkerTimeout'));
    assert.equal(salesPageSrc.includes('.txt'), false);
    assert.equal(salesPageSrc.includes('fileRawText'), false);
  });

  console.log('====================================================');
  console.log(`Auto Discovery QA Summary: Passed=${passed}, Failed=${failed}`);
  console.log('====================================================');
  if (failed > 0) {
    process.exit(1);
  }
}

runSuite();
