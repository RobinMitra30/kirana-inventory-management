/**
 * KiranaReorderAgent Automated QA & Regression Test Suite
 * Tests real production domain functions, state transitions, stock reconciliation,
 * reorder calculations, multi-tenant isolation, and POS stock deductions.
 */

import { strict as assert } from 'assert';
import {
  MAIN_WAREHOUSE_PROJECT_ID,
  MovementType,
  Product,
  PurchaseOrder,
  Stock,
  StockMovement,
  GRN,
  SalesRecord,
  Supplier,
  SupplierProductMapping
} from '../types';
import {
  calculateMovementChange,
  calculateStockForProduct,
  computeGoodsReceiptTransition,
  computeSalesDeductionTransition,
  resolveProductIdentity,
  buildReconciliationPlan,
  filterTenantScoped,
  getCanonicalStockDocId,
  resolveAuthoritativeStockRecord,
  isMainStoreLocation,
  buildPosStockDiagnostic,
  computeRetailInventoryRows,
  filterAndSortRetailInventoryRows
} from '../utils/inventory';
import { ReorderCalculationEngine } from '../services/reorderEngine';
import { InventoryValuationService } from '../services/inventoryValuationService';

console.log('====================================================');
console.log('Starting KiranaReorderAgent Production QA Suite');
console.log('====================================================');

let passedTests = 0;
let failedTests = 0;

function runTest(name: string, testFn: () => void) {
  try {
    testFn();
    console.log(`  [PASS] ${name}`);
    passedTests++;
  } catch (err: any) {
    console.error(`  [FAIL] ${name}`);
    console.error(`         Error: ${err?.stack || err?.message || err}`);
    failedTests++;
  }
}

// Shared helper to construct realistic Product fixtures
function makeProduct(overrides: Partial<Product> & { shopId?: string }): Product & { shopId?: string } {
  return {
    id: 'prod_default',
    sku: 'SKU-001',
    name: 'Default Product',
    category: 'Groceries',
    subcategory: 'Staples',
    uom: 'unit',
    minStockLevel: 5,
    description: '',
    unitPrice: 100,
    purchasePrice: 80,
    sellingPrice: 100,
    ...overrides
  };
}

// -----------------------------------------------------------------------------
// Baseline Domain & Security Regression Tests
// -----------------------------------------------------------------------------

runTest('Baseline: Sales Import Validation & Duplicate Detection', () => {
  const sampleCsvRows = [
    { barcode: '8901030542101', productName: 'Aashirvaad Atta 5kg', qty: '12', price: '240' },
    { barcode: '8901440012304', productName: 'Tata Salt 1kg', qty: '25', price: '28' }
  ];

  assert.equal(sampleCsvRows.length, 2);
  assert.equal(Number(sampleCsvRows[0].qty) * Number(sampleCsvRows[0].price), 2880);

  const seen = new Set<string>();
  let duplicatesFound = 0;
  sampleCsvRows.forEach(row => {
    const key = `${row.barcode}_${row.productName}`;
    if (seen.has(key)) duplicatesFound++;
    seen.add(key);
  });
  assert.equal(duplicatesFound, 0);
});

runTest('Baseline: calculateMovementChange strictly excludes non-physical types', () => {
  assert.equal(calculateMovementChange({ type: MovementType.INCOMING_STOCK, quantity: 50 }, true), 0);
  assert.equal(calculateMovementChange({ type: MovementType.PO_CREATED, quantity: 50 }, true), 0);
  assert.equal(calculateMovementChange({ type: MovementType.PR_APPROVED, quantity: 50 }, true), 0);
  assert.equal(calculateMovementChange({ type: MovementType.STOCK_RESERVED, quantity: 10 }, true), 0);
  assert.equal(calculateMovementChange({ type: MovementType.STOCK_IN, quantity: 50 }, true), 50);
  assert.equal(calculateMovementChange({ type: MovementType.SALE_OUT, quantity: 3 }, true), -3);
  assert.equal(calculateMovementChange({ type: MovementType.SALE_OUT, quantity: -3 }, true), -3);
});

// -----------------------------------------------------------------------------
// Scenario A: Full Purchase Order -> GRN Receipt -> Canonical Stock & Reorder Sync
// -----------------------------------------------------------------------------

runTest('Scenario A: Full PO -> GRN receipt updates stock, movement, and ReorderEngine', () => {
  const shopId = 'shop_kirana_a';
  const onion = makeProduct({
    id: 'prod_onion_1kg',
    shopId,
    name: 'Onion 1kg',
    sku: 'VEG-ONN-1KG',
    uom: 'kg',
    purchasePrice: 35,
    sellingPrice: 45,
    unitPrice: 45
  });
  const productsMap = new Map<string, Product>([[onion.id, onion]]);

  const po: PurchaseOrder = {
    id: 'po_full_1',
    poNumber: 'PO-2026-500',
    vendorId: 'vend_1',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    shopId,
    status: 'APPROVED',
    items: [
      {
        productId: onion.id,
        productName: 'Product', // intentionally generic on PO to verify enrichment
        quantityOrdered: 50,
        quantityReceived: 0,
        unitPrice: 35
      }
    ],
    taxPercent: 0,
    discountAmount: 0,
    totalAmount: 1750,
    createdAt: '2026-11-26T08:00:00.000Z'
  };

  const transition = computeGoodsReceiptTransition({
    shopId,
    po,
    itemsToReceive: [{ productId: onion.id, newlyReceivedQty: 50, rejectedQty: 0 }],
    productsMap,
    existingStocksByProductId: {},
    user: { uid: 'u1', name: 'Manager' }
  });

  assert.equal(transition.newPoStatus, 'FULLY_RECEIVED');
  assert.equal(transition.allFullyReceived, true);
  assert.equal(transition.stockUpdates.length, 1);
  assert.equal(transition.stockUpdates[0].newPhysical, 50);
  assert.equal(transition.stockUpdates[0].newAvailable, 50);
  assert.equal(transition.stockUpdates[0].productName, 'Onion 1kg');
  assert.equal(transition.stockUpdates[0].uom, 'kg');

  assert.equal(transition.movements.length, 1);
  assert.equal(transition.movements[0].type, MovementType.STOCK_IN);
  assert.equal(transition.movements[0].projectId, MAIN_WAREHOUSE_PROJECT_ID);
  assert.equal(transition.movements[0].productName, 'Onion 1kg');
  assert.equal(transition.movements[0].sku, 'VEG-ONN-1KG');
  assert.equal(transition.movements[0].quantity, 50);

  // Persist resulting stock & PO and verify SSOT calculateStockForProduct + ReorderCalculationEngine
  const canonicalStock: Stock & { shopId: string } = {
    id: getCanonicalStockDocId(shopId, onion.id, MAIN_WAREHOUSE_PROJECT_ID),
    shopId,
    productId: onion.id,
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    warehouseId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: transition.stockUpdates[0].newPhysical,
    reservedStock: 0,
    availableStock: transition.stockUpdates[0].newAvailable,
    unitCost: transition.stockUpdates[0].unitCost,
    inventoryValue: transition.stockUpdates[0].inventoryValue,
    uom: 'kg',
    lastUpdated: '2026-11-26T09:00:00.000Z'
  };

  const updatedPo: PurchaseOrder = {
    ...po,
    status: transition.newPoStatus,
    items: transition.updatedPoItems
  };

  const createdMovement: StockMovement = {
    ...transition.movements[0],
    id: 'mov_1',
    createdAt: '2026-11-26T09:00:00.000Z'
  };

  const stockInfo = calculateStockForProduct(
    onion.id,
    MAIN_WAREHOUSE_PROJECT_ID,
    [createdMovement],
    [updatedPo],
    [],
    [],
    35,
    [canonicalStock],
    shopId
  );

  assert.equal(stockInfo.currentStock, 50);
  assert.equal(stockInfo.availableStock, 50);
  assert.equal(stockInfo.incomingQuantity, 0);

  const sales: SalesRecord[] = [
    {
      salesRecordId: 'sr_1',
      shopId,
      importId: 'imp_1',
      productId: onion.id,
      productName: onion.name,
      quantitySold: 20,
      unit: 'kg',
      saleDate: '2026-11-25T10:00:00.000Z',
      sourceRowNumber: 1,
      createdAt: '2026-11-25T10:00:00.000Z',
      createdBy: 'u1'
    }
  ];

  const recs = ReorderCalculationEngine.calculateRecommendations(
    [onion],
    [canonicalStock],
    sales,
    [],
    [],
    [updatedPo],
    15,
    shopId,
    [createdMovement],
    []
  );
  assert.equal(recs.length, 1);
  assert.equal(recs[0].currentStock, 50);
  assert.equal(recs[0].incomingStock, 0);
});

// -----------------------------------------------------------------------------
// Scenario B: Multi-Item Partial GRN + Rejected Qty + Second Completion Receipt
// -----------------------------------------------------------------------------

runTest('Scenario B: Multi-item partial GRN & rejected qty handling', () => {
  const shopId = 'shop_kirana_b';
  const peas = makeProduct({ id: 'prod_peas', shopId, name: 'Frozen Green Peas 500g', sku: 'FRZ-PEA-500', uom: 'pack', purchasePrice: 90 });
  const cream = makeProduct({ id: 'prod_cream', shopId, name: 'Amul Fresh Cream 250ml', sku: 'DRY-CRM-250', uom: 'pack', purchasePrice: 60 });
  const productsMap = new Map<string, Product>([
    [peas.id, peas],
    [cream.id, cream]
  ]);

  const po: PurchaseOrder = {
    id: 'po_multi_1',
    poNumber: 'PO-2026-461',
    vendorId: 'vend_shree',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    shopId,
    status: 'APPROVED',
    items: [
      { productId: peas.id, productName: peas.name, quantityOrdered: 25, quantityReceived: 0, unitPrice: 90 },
      { productId: cream.id, productName: cream.name, quantityOrdered: 20, quantityReceived: 0, unitPrice: 60 }
    ],
    taxPercent: 0,
    discountAmount: 0,
    totalAmount: 3450,
    createdAt: '2026-11-26T08:00:00.000Z'
  };

  // Receive only item #1 partially (+15 received, 5 rejected), omitting item #2 from payload
  const step1 = computeGoodsReceiptTransition({
    shopId,
    po,
    itemsToReceive: [{ productId: peas.id, newlyReceivedQty: 15, rejectedQty: 5 }],
    productsMap,
    existingStocksByProductId: {}
  });

  // Regression guard: PO must stay PARTIALLY_RECEIVED because cream has 0/20 received
  assert.equal(step1.newPoStatus, 'PARTIALLY_RECEIVED');
  assert.equal(step1.allFullyReceived, false);
  assert.equal(step1.stockUpdates[0].newPhysical, 15, 'Rejected qty (5) must NOT enter physical stock');
  assert.equal(step1.stockUpdates[0].rejected, 5);
  assert.equal(step1.updatedPoItems[0].quantityReceived, 15);
  assert.equal(step1.updatedPoItems[1].quantityReceived, 0);

  // Second receipt completes remaining 10 peas + all 20 cream
  const poAfterStep1: PurchaseOrder = {
    ...po,
    status: step1.newPoStatus,
    items: step1.updatedPoItems
  };

  const step2 = computeGoodsReceiptTransition({
    shopId,
    po: poAfterStep1,
    itemsToReceive: [
      { productId: peas.id, newlyReceivedQty: 10, rejectedQty: 0 },
      { productId: cream.id, newlyReceivedQty: 20, rejectedQty: 0 }
    ],
    productsMap,
    existingStocksByProductId: {
      [peas.id]: { physicalStock: 15, reservedStock: 0, unitCost: 90 }
    }
  });

  assert.equal(step2.newPoStatus, 'FULLY_RECEIVED');
  assert.equal(step2.allFullyReceived, true);
  assert.equal(step2.stockUpdates.find(u => u.productId === peas.id)?.newPhysical, 25);
  assert.equal(step2.stockUpdates.find(u => u.productId === cream.id)?.newPhysical, 20);
});

// -----------------------------------------------------------------------------
// Scenario C: Duplicate / Over-Receipt Guard & Incoming Placeholder Exclusion
// -----------------------------------------------------------------------------

runTest('Scenario C: Terminal PO receipt guard, over-receipt guard, & placeholder exclusion', () => {
  const shopId = 'shop_kirana_c';
  const item = makeProduct({ id: 'prod_rice', shopId, name: 'Basmati Rice 5kg', sku: 'RIC-BAS-5KG', uom: 'bag' });
  const productsMap = new Map<string, Product>([[item.id, item]]);

  const fullyReceivedPo: PurchaseOrder = {
    id: 'po_term',
    poNumber: 'PO-2026-499',
    vendorId: 'v1',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    shopId,
    status: 'FULLY_RECEIVED',
    items: [{ productId: item.id, productName: item.name, quantityOrdered: 10, quantityReceived: 10, unitPrice: 500 }],
    taxPercent: 0,
    discountAmount: 0,
    totalAmount: 5000,
    createdAt: '2026-11-26T08:00:00.000Z'
  };

  assert.throws(
    () =>
      computeGoodsReceiptTransition({
        shopId,
        po: fullyReceivedPo,
        itemsToReceive: [{ productId: item.id, newlyReceivedQty: 1 }],
        productsMap,
        existingStocksByProductId: {}
      }),
    /Cannot receive goods against a PO with status FULLY_RECEIVED/
  );

  const partialPo: PurchaseOrder = {
    ...fullyReceivedPo,
    id: 'po_over',
    status: 'PARTIALLY_RECEIVED',
    items: [{ productId: item.id, productName: item.name, quantityOrdered: 10, quantityReceived: 8, unitPrice: 500 }]
  };

  assert.throws(
    () =>
      computeGoodsReceiptTransition({
        shopId,
        po: partialPo,
        itemsToReceive: [{ productId: item.id, newlyReceivedQty: 3 }],
        productsMap,
        existingStocksByProductId: {}
      }),
    /Only 2 units remain outstanding/
  );

  // Incoming placeholder stock record (physicalStock: 0, incomingQuantity: 25) must NEVER inflate physical or available stock
  const placeholderStock: Stock & { incomingQuantity: number; shopId: string } = {
    id: getCanonicalStockDocId(shopId, item.id, MAIN_WAREHOUSE_PROJECT_ID),
    shopId,
    productId: item.id,
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: 0,
    reservedStock: 0,
    availableStock: 0,
    incomingQuantity: 25,
    lastUpdated: '2026-11-26T08:00:00.000Z'
  };

  const approvedPo: PurchaseOrder = {
    ...fullyReceivedPo,
    id: 'po_incoming_only',
    status: 'APPROVED',
    items: [{ productId: item.id, productName: item.name, quantityOrdered: 25, quantityReceived: 0, unitPrice: 500 }]
  };

  const info = calculateStockForProduct(
    item.id,
    MAIN_WAREHOUSE_PROJECT_ID,
    [],
    [approvedPo],
    [],
    [],
    500,
    [placeholderStock],
    shopId
  );

  assert.equal(info.currentStock, 0);
  assert.equal(info.availableStock, 0);
  assert.equal(info.incomingQuantity, 25);
});

// -----------------------------------------------------------------------------
// Scenario D: Generic 'Product'/'Unknown' Identity Resolution & Reconciliation Plan
// -----------------------------------------------------------------------------

runTest('Scenario D: Product name resolution & non-destructive reconciliation plan', () => {
  const shopId = 'shop_kirana_d';
  const peas = makeProduct({
    id: 'prod_peas_500',
    shopId,
    name: 'Frozen Green Peas 500g',
    sku: 'FRZ-PEA-500',
    uom: 'pack',
    purchasePrice: 85
  });

  const resolvedFromMap = resolveProductIdentity(
    peas.id,
    new Map([[peas.id, peas]]),
    { productName: 'Product', sku: 'Unknown', unit: 'pack' }
  );
  assert.equal(resolvedFromMap.productName, 'Frozen Green Peas 500g');
  assert.equal(resolvedFromMap.sku, 'FRZ-PEA-500');
  assert.equal(resolvedFromMap.uom, 'pack');

  // Reconciliation detects missing canonical stock + legacy movement missing projectId/name + PO item missing name
  const legacyMov: StockMovement & { shopId?: string } = {
    id: 'mov_legacy_1',
    productId: peas.id,
    productName: 'Product',
    sku: 'Unknown',
    projectId: '',
    projectName: '',
    type: MovementType.STOCK_IN,
    quantity: 15,
    currentStock: 15,
    userName: 'Staff',
    userId: 'u1',
    createdAt: '2026-11-26T10:00:00.000Z'
  };

  const poMissingName: PurchaseOrder = {
    id: 'po_legacy_1',
    poNumber: 'PO-2026-461',
    vendorId: 'v_shree',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    shopId,
    status: 'FULLY_RECEIVED',
    items: [{ productId: peas.id, productName: 'Product', sku: '', quantityOrdered: 15, quantityReceived: 15, unitPrice: 85 }],
    taxPercent: 0,
    discountAmount: 0,
    totalAmount: 1275,
    createdAt: '2026-11-26T09:00:00.000Z'
  };

  const plan = buildReconciliationPlan({
    shopId,
    products: [peas],
    stocks: [],
    movements: [legacyMov],
    pos: [poMissingName],
    grns: []
  });

  assert.equal(plan.dryRun, true);
  assert.equal(plan.summary.stockMismatchesFound, 1);
  assert.equal(plan.summary.movementsMissingIdentityOrProject, 1);
  assert.equal(plan.summary.poItemsMissingName, 1);
  assert.equal(plan.summary.totalPlannedActions, 3);

  const stockAction = plan.actions.find(a => a.kind === 'CREATE_OR_UPDATE_STOCK');
  assert.ok(stockAction);
  assert.equal(stockAction.after.physicalStock, 15);
  assert.equal(stockAction.docId, `${shopId}_${MAIN_WAREHOUSE_PROJECT_ID}_${peas.id}`);

  const movAction = plan.actions.find(a => a.kind === 'ENRICH_MOVEMENT');
  assert.ok(movAction);
  assert.equal(movAction.after.productName, 'Frozen Green Peas 500g');
  assert.equal(movAction.after.projectId, MAIN_WAREHOUSE_PROJECT_ID);

  const poAction = plan.actions.find(a => a.kind === 'ENRICH_PO_ITEM');
  assert.ok(poAction);
  assert.equal(poAction.after.items[0].productName, 'Frozen Green Peas 500g');
});

// -----------------------------------------------------------------------------
// Scenario E: POS Checkout Deduction & Anti-Regression for Old Math.max Bug
// -----------------------------------------------------------------------------

runTest('Scenario E: POS sale deducts stock atomically and does not revert via Math.max', () => {
  const shopId = 'shop_kirana_e';
  const peas = makeProduct({
    id: 'prod_peas_pos',
    shopId,
    name: 'Frozen Green Peas 500g',
    sku: 'FRZ-PEA-500',
    uom: 'pack',
    purchasePrice: 80,
    sellingPrice: 110
  });
  const productsMap = new Map<string, Product>([[peas.id, peas]]);

  const initialStock: Stock & { shopId: string } = {
    id: getCanonicalStockDocId(shopId, peas.id, MAIN_WAREHOUSE_PROJECT_ID),
    shopId,
    productId: peas.id,
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: 15,
    reservedStock: 0,
    availableStock: 15,
    unitCost: 80,
    lastUpdated: '2026-11-26T09:00:00.000Z'
  };

  const saleResult = computeSalesDeductionTransition({
    shopId,
    lineItems: [
      {
        productId: peas.id,
        productName: peas.name,
        sku: peas.sku,
        uom: peas.uom,
        quantity: 2,
        unitSellingPrice: 110,
        discountPercent: 0,
        discountAmount: 0,
        gstPercent: 0,
        taxableAmount: 220,
        taxAmount: 0,
        lineTotal: 220
      }
    ],
    productsMap,
    existingStocksByProductId: { [peas.id]: initialStock },
    invoiceNumber: 'INV-2026-001',
    invoiceId: 'inv_1',
    user: { uid: 'cashier_1', name: 'Cashier' }
  });

  assert.equal(saleResult.stockUpdates[0].stockBefore, 15);
  assert.equal(saleResult.stockUpdates[0].stockAfter, 13);
  assert.equal(saleResult.stockUpdates[0].availableStock, 13);
  assert.equal(saleResult.movements[0].type, MovementType.SALE_OUT);
  assert.equal(saleResult.movements[0].quantity, -2);

  // Even if historical STOCK_IN ledger still totals 15 without an intervening movement, or with SALE_OUT:
  // authoritative stock doc (13) must be trusted, never overwritten upward by Math.max(13, 15)!
  const afterStock: Stock & { shopId: string } = {
    ...initialStock,
    physicalStock: saleResult.stockUpdates[0].stockAfter,
    availableStock: saleResult.stockUpdates[0].availableStock,
    lastUpdated: '2026-11-26T11:00:00.000Z'
  };
  const historicalStockIn: StockMovement = {
    id: 'mov_in',
    productId: peas.id,
    productName: peas.name,
    sku: peas.sku,
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    projectName: 'Main Store',
    type: MovementType.STOCK_IN,
    quantity: 15,
    currentStock: 15,
    userName: 'Admin',
    userId: 'u1',
    createdAt: '2026-11-26T09:00:00.000Z'
  };

  const postSaleInfo = calculateStockForProduct(
    peas.id,
    MAIN_WAREHOUSE_PROJECT_ID,
    [historicalStockIn], // even if SALE_OUT snapshot hadn't arrived yet!
    [],
    [],
    [],
    80,
    [afterStock],
    shopId
  );
  assert.equal(postSaleInfo.currentStock, 13, 'Old Math.max bug must NOT inflate 13 back to 15');

  // Selling 14 when 13 remain must throw Insufficient stock
  assert.throws(
    () =>
      computeSalesDeductionTransition({
        shopId,
        lineItems: [
          {
            productId: peas.id,
            productName: peas.name,
            sku: peas.sku,
            uom: peas.uom,
            quantity: 14,
            unitSellingPrice: 110,
            discountPercent: 0,
            discountAmount: 0,
            gstPercent: 0,
            taxableAmount: 1540,
            taxAmount: 0,
            lineTotal: 1540
          }
        ],
        productsMap,
        existingStocksByProductId: { [peas.id]: afterStock },
        invoiceNumber: 'INV-2026-002',
        invoiceId: 'inv_2'
      }),
    /Insufficient stock for Frozen Green Peas 500g\. Available: 13, Requested: 14/
  );
});

// -----------------------------------------------------------------------------
// Scenario F: Cross-Module Consistency & Legacy PO-2026-461 Recovery Pattern
// -----------------------------------------------------------------------------

runTest('Scenario F: Legacy PO-2026-461 recovery + cross-module valuation & reorder parity', () => {
  const shopId = 'shop_kirana_f';
  const onion = makeProduct({ id: 'prod_onion', shopId, name: 'Onion 1kg', sku: 'VEG-ONN', uom: 'kg', purchasePrice: 30, unitPrice: 40 });
  const peas = makeProduct({ id: 'prod_peas', shopId, name: 'Frozen Green Peas 500g', sku: 'FRZ-PEA', uom: 'pack', purchasePrice: 90, unitPrice: 115 });

  // Simulate pre-fix corruption:
  // 1) Placeholder 0-qty incoming stock doc for Onion while legacy STOCK_IN (+50) lacks projectId
  // 2) Duplicate legacy + canonical stock docs for Peas (+15) so InventoryValuationService must deduplicate
  // 3) An extra open APPROVED PO for +25 Onion (must show in incomingStock ONLY, never currentStock)
  const onionPlaceholder: Stock & { shopId: string; incomingQuantity: number } = {
    id: getCanonicalStockDocId(shopId, onion.id, MAIN_WAREHOUSE_PROJECT_ID),
    shopId,
    productId: onion.id,
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: 0,
    reservedStock: 0,
    availableStock: 0,
    incomingQuantity: 50,
    lastUpdated: '2026-11-26T08:00:00.000Z'
  };

  const peasLegacyStock: Stock & { shopId: string } = {
    id: `${shopId}_${peas.id}`,
    shopId,
    productId: peas.id,
    projectId: '',
    physicalStock: 15,
    reservedStock: 0,
    availableStock: 15,
    unitCost: 90,
    lastUpdated: '2026-11-26T09:30:00.000Z'
  };

  const onionLegacyIn: StockMovement = {
    id: 'mov_461_onion_in',
    productId: onion.id,
    productName: 'Product',
    sku: '',
    projectId: '', // legacy blank projectId
    projectName: '',
    type: MovementType.STOCK_IN,
    quantity: 50,
    currentStock: 50,
    unitCost: 30,
    userName: 'Receiver',
    userId: 'u1',
    createdAt: '2026-11-26T09:00:00.000Z'
  };

  const onionIncomingMovement: StockMovement & { shopId?: string } = {
    id: 'mov_461_onion_inc',
    shopId,
    productId: onion.id,
    productName: 'Onion 1kg',
    sku: 'VEG-ONN',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    projectName: 'Main Store',
    type: MovementType.INCOMING_STOCK,
    quantity: 50,
    currentStock: 0,
    userName: 'System',
    userId: 'sys',
    createdAt: '2026-11-26T08:00:00.000Z'
  };

  const openPoOnion: PurchaseOrder = {
    id: 'po_open_onion',
    poNumber: 'PO-2026-470',
    vendorId: 'v1',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    shopId,
    status: 'APPROVED',
    items: [{ productId: onion.id, productName: onion.name, quantityOrdered: 25, quantityReceived: 0, unitPrice: 30 }],
    taxPercent: 0,
    discountAmount: 0,
    totalAmount: 750,
    createdAt: '2026-11-26T10:00:00.000Z'
  };

  const stocks = [onionPlaceholder, peasLegacyStock];
  const movements = [onionIncomingMovement, onionLegacyIn];
  const pos = [openPoOnion];

  const onionInfo = calculateStockForProduct(onion.id, MAIN_WAREHOUSE_PROJECT_ID, movements, pos, [], [], 30, stocks, shopId);
  const peasInfo = calculateStockForProduct(peas.id, MAIN_WAREHOUSE_PROJECT_ID, movements, pos, [], [], 90, stocks, shopId);

  assert.equal(onionInfo.currentStock, 50, 'Placeholder 0-qty doc + unposted STOCK_IN recovers to 50');
  assert.equal(onionInfo.incomingQuantity, 25, 'Approved open PO contributes 25 incomingStock without inflating currentStock');
  assert.equal(peasInfo.currentStock, 15, 'Legacy `${shopId}_${productId}` stock doc is resolved for Main Store');

  // Reorder engine uses same SSOT
  const sales: SalesRecord[] = [
    {
      salesRecordId: 's_o',
      shopId,
      importId: 'imp',
      productId: onion.id,
      productName: onion.name,
      quantitySold: 10,
      unit: 'kg',
      saleDate: '2026-11-25T00:00:00Z',
      sourceRowNumber: 1,
      createdAt: '2026-11-25T00:00:00Z',
      createdBy: 'u1'
    }
  ];
  const recs = ReorderCalculationEngine.calculateRecommendations([onion, peas], stocks, sales, [], [], pos, 15, shopId, movements, []);
  const onionRec = recs.find(r => r.productId === onion.id)!;
  assert.equal(onionRec.currentStock, 50);
  assert.equal(onionRec.incomingStock, 25);
  assert.equal(onionRec.effectiveStock, 75);

  // Valuation service deduplicates & respects shop scoping
  const valPeas = InventoryValuationService.getMaterialValuation(peas.id, MAIN_WAREHOUSE_PROJECT_ID, [peasLegacyStock, { ...peasLegacyStock, id: getCanonicalStockDocId(shopId, peas.id, MAIN_WAREHOUSE_PROJECT_ID) }], [onion, peas], shopId);
  assert.equal(valPeas.currentQty, 15);
  assert.equal(valPeas.inventoryValue, 1350);

  // Reconciliation preview plans deterministic repair actions
  const plan = buildReconciliationPlan({ shopId, products: [onion, peas], stocks, movements, pos, grns: [] });
  assert.equal(plan.summary.stockMismatchesFound, 2); // onion (0 -> 50) & peas (canonical missing)
  assert.equal(plan.summary.movementsMissingIdentityOrProject, 1); // onionLegacyIn missing projectId & generic name
});

// -----------------------------------------------------------------------------
// Scenario G: Multi-Tenant Isolation
// -----------------------------------------------------------------------------

runTest('Scenario G: Strict multi-tenant isolation across shops', () => {
  const shopA = 'shop_alpha';
  const shopB = 'shop_beta';

  const prodA = makeProduct({ id: 'prod_shared_id', shopId: shopA, name: 'Shop A Sugar 1kg' });
  const prodB = makeProduct({ id: 'prod_only_b', shopId: shopB, name: 'Shop B Tea 250g' });

  const scopedForA = filterTenantScoped([prodA, prodB] as any[], shopA);
  assert.equal(scopedForA.length, 1);
  assert.equal(scopedForA[0].id, 'prod_shared_id');

  const stockA: Stock & { shopId: string } = {
    id: getCanonicalStockDocId(shopA, 'prod_shared_id'),
    shopId: shopA,
    productId: 'prod_shared_id',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: 40,
    reservedStock: 0,
    availableStock: 40,
    lastUpdated: '2026-11-26T10:00:00.000Z'
  };
  const stockB: Stock & { shopId: string } = {
    id: getCanonicalStockDocId(shopB, 'prod_shared_id'),
    shopId: shopB,
    productId: 'prod_shared_id',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: 999,
    reservedStock: 0,
    availableStock: 999,
    lastUpdated: '2026-11-26T10:00:00.000Z'
  };

  const infoA = calculateStockForProduct('prod_shared_id', MAIN_WAREHOUSE_PROJECT_ID, [], [], [], [], 40, [stockA, stockB], shopA);
  const infoB = calculateStockForProduct('prod_shared_id', MAIN_WAREHOUSE_PROJECT_ID, [], [], [], [], 40, [stockA, stockB], shopB);
  assert.equal(infoA.currentStock, 40);
  assert.equal(infoB.currentStock, 999);

  // Authoritative stock record prefers non-placeholder + canonical shop doc
  const chosenA = resolveAuthoritativeStockRecord('prod_shared_id', MAIN_WAREHOUSE_PROJECT_ID, [stockA, stockB], shopA);
  assert.equal((chosenA as any)?.shopId, shopA);

  // Cross-shop GRN transition must throw
  const poShopB: PurchaseOrder = {
    id: 'po_b',
    poNumber: 'PO-B-1',
    vendorId: 'v1',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    shopId: shopB,
    status: 'APPROVED',
    items: [{ productId: 'prod_only_b', productName: prodB.name, quantityOrdered: 10, quantityReceived: 0, unitPrice: 50 }],
    taxPercent: 0,
    discountAmount: 0,
    totalAmount: 500,
    createdAt: '2026-11-26T10:00:00.000Z'
  };

  assert.throws(
    () =>
      computeGoodsReceiptTransition({
        shopId: shopA,
        po: poShopB,
        itemsToReceive: [{ productId: 'prod_only_b', newlyReceivedQty: 5 }],
        productsMap: new Map([[prodB.id, prodB]]),
        existingStocksByProductId: {}
      }),
    /Cross-shop access denied/
  );
});

// -----------------------------------------------------------------------------
// Scenario H: Unit / UOM Integrity Across PO -> GRN -> Stock -> Movement -> POS
// -----------------------------------------------------------------------------

runTest('Scenario H: UOM integrity (kg, pcs, pack) preserved end-to-end', () => {
  const shopId = 'shop_uom';
  const items = [
    makeProduct({ id: 'p_kg', shopId, name: 'Toor Dal', sku: 'DAL-1KG', uom: 'kg', purchasePrice: 120, sellingPrice: 145 }),
    makeProduct({ id: 'p_pcs', shopId, name: 'Lux Soap', sku: 'SOP-LUX', uom: 'pcs', purchasePrice: 30, sellingPrice: 38 }),
    makeProduct({ id: 'p_pack', shopId, name: 'Maggi Multipack', sku: 'NOD-MAG', uom: 'pack', purchasePrice: 75, sellingPrice: 90 })
  ];
  const productsMap = new Map(items.map(p => [p.id, p]));

  const po: PurchaseOrder = {
    id: 'po_uom',
    poNumber: 'PO-2026-UOM',
    vendorId: 'v1',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    shopId,
    status: 'APPROVED',
    items: items.map(p => ({
      productId: p.id,
      productName: p.name,
      quantityOrdered: 10,
      quantityReceived: 0,
      unitPrice: p.purchasePrice || 0
    })),
    taxPercent: 0,
    discountAmount: 0,
    totalAmount: 2250,
    createdAt: '2026-11-26T08:00:00.000Z'
  };

  const grnTx = computeGoodsReceiptTransition({
    shopId,
    po,
    itemsToReceive: items.map(p => ({ productId: p.id, newlyReceivedQty: 10 })),
    productsMap,
    existingStocksByProductId: {}
  });

  assert.deepEqual(grnTx.stockUpdates.map(u => u.uom), ['kg', 'pcs', 'pack']);
  assert.deepEqual(grnTx.movements.map(m => m.uom), ['kg', 'pcs', 'pack']);
  assert.deepEqual(grnTx.receiptLineItems.map(l => l.uom), ['kg', 'pcs', 'pack']);

  const stocksMap = Object.fromEntries(
    grnTx.stockUpdates.map(u => [
      u.productId,
      { physicalStock: u.newPhysical, reservedStock: 0, unitCost: u.unitCost, uom: u.uom }
    ])
  );

  const saleTx = computeSalesDeductionTransition({
    shopId,
    lineItems: items.map(p => ({
      productId: p.id,
      productName: p.name,
      sku: p.sku,
      uom: '', // test fallback UOM recovery from productsMap
      quantity: 2,
      unitSellingPrice: p.sellingPrice || 0,
      discountPercent: 0,
      discountAmount: 0,
      gstPercent: 0,
      taxableAmount: (p.sellingPrice || 0) * 2,
      taxAmount: 0,
      lineTotal: (p.sellingPrice || 0) * 2
    })),
    productsMap,
    existingStocksByProductId: stocksMap,
    invoiceNumber: 'INV-UOM-1',
    invoiceId: 'inv_uom_1'
  });

  assert.deepEqual(saleTx.processedLineItems.map(i => i.uom), ['kg', 'pcs', 'pack']);
  assert.deepEqual(saleTx.movements.map(m => m.uom), ['kg', 'pcs', 'pack']);
});

// -----------------------------------------------------------------------------
// Scenario I: Stale 0-Qty Canonical Doc Shadowing + Main Store Location Aliases
// -----------------------------------------------------------------------------

runTest('Scenario I: Positive legacy stock wins over 0-qty canonical doc & Main Store aliases resolve', () => {
  const shopId = 'shop_kirana_i';
  const peas = makeProduct({
    id: 'prod_peas_alias',
    shopId,
    name: 'Frozen Green Peas 500g',
    sku: 'FRZ-PEA-500',
    uom: 'pack',
    purchasePrice: 80,
    sellingPrice: 110
  });

  // Stale 0-qty canonical doc (e.g., created with incomingQuantity: 0) alongside positive legacy doc
  const staleZeroCanonical: Stock & { shopId: string; incomingQuantity: number } = {
    id: getCanonicalStockDocId(shopId, peas.id, MAIN_WAREHOUSE_PROJECT_ID),
    shopId,
    productId: peas.id,
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: 0,
    reservedStock: 0,
    availableStock: 0,
    incomingQuantity: 0,
    lastUpdated: '2026-11-27T01:00:00.000Z'
  };

  const positiveLegacyWarehouseAlias: Stock & { shopId: string; warehouseId: string } = {
    id: `random_legacy_stock_doc_01`,
    shopId,
    productId: peas.id,
    projectId: 'warehouse_001',
    warehouseId: 'MAIN_WAREHOUSE',
    physicalStock: 15,
    reservedStock: 0,
    availableStock: 15,
    unitCost: 80,
    lastUpdated: '2026-11-26T12:00:00.000Z'
  };

  assert.equal(isMainStoreLocation('warehouse_001', 'MAIN_WAREHOUSE'), true);
  assert.equal(isMainStoreLocation('main-warehouse'), true);
  assert.equal(isMainStoreLocation('Main Store'), true);
  assert.equal(isMainStoreLocation('site_proj_99'), false);

  const authoritative = resolveAuthoritativeStockRecord(
    peas.id,
    MAIN_WAREHOUSE_PROJECT_ID,
    [staleZeroCanonical, positiveLegacyWarehouseAlias],
    shopId
  );
  assert.equal(authoritative?.id, 'random_legacy_stock_doc_01');
  assert.equal(authoritative?.physicalStock, 15);

  const info = calculateStockForProduct(
    peas.id,
    MAIN_WAREHOUSE_PROJECT_ID,
    [],
    [],
    [],
    [],
    80,
    [staleZeroCanonical, positiveLegacyWarehouseAlias],
    shopId
  );
  assert.equal(info.currentStock, 15);
  assert.equal(info.availableStock, 15);
});

// -----------------------------------------------------------------------------
// Scenario J: Unposted STOCK_IN Recovery vs Post-Sale ledgerSynced Oversell Guard
// -----------------------------------------------------------------------------

runTest('Scenario J: Unposted STOCK_IN recovers when unsynced, while ledgerSynced=true blocks post-sale oversell', () => {
  const shopId = 'shop_kirana_j';
  const peas = makeProduct({
    id: 'prod_peas_sync',
    shopId,
    name: 'Frozen Green Peas 500g',
    sku: 'FRZ-PEA-500',
    uom: 'pack',
    purchasePrice: 80,
    sellingPrice: 110
  });

  // Case 1: Unsynced 0-qty canonical doc (incomingQuantity: 0, timestamp NEWER than movement) + STOCK_IN(+15)
  const unsyncedZeroDoc: Stock & { shopId: string; incomingQuantity: number } = {
    id: getCanonicalStockDocId(shopId, peas.id, MAIN_WAREHOUSE_PROJECT_ID),
    shopId,
    productId: peas.id,
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: 0,
    reservedStock: 0,
    availableStock: 0,
    incomingQuantity: 0,
    lastUpdated: '2026-11-27T02:00:00.000Z'
  };

  const stockInMov: StockMovement = {
    id: 'mov_in_j1',
    productId: peas.id,
    productName: peas.name,
    sku: peas.sku,
    projectId: 'Main Store',
    projectName: 'Main Store',
    type: MovementType.STOCK_IN,
    quantity: 15,
    currentStock: 15,
    unitCost: 80,
    userName: 'Manager',
    userId: 'u1',
    createdAt: '2026-11-27T01:00:00.000Z'
  };

  const recovered = calculateStockForProduct(
    peas.id,
    MAIN_WAREHOUSE_PROJECT_ID,
    [stockInMov],
    [],
    [],
    [],
    80,
    [unsyncedZeroDoc],
    shopId
  );
  assert.equal(recovered.currentStock, 15, 'Unsynced 0-qty doc recovers from STOCK_IN movement');
  assert.equal(recovered.availableStock, 15);

  // Case 2: After selling all 15, canonical stock has physicalStock: 0 & ledgerSynced: true.
  // Even if the client movements snapshot hasn't received the SALE_OUT doc yet, ledgerSynced: true
  // MUST trust physicalStock = 0 so a second concurrent POS checkout cannot oversell!
  const postSaleSyncedZeroDoc: Stock & { shopId: string; ledgerSynced: boolean } = {
    id: getCanonicalStockDocId(shopId, peas.id, MAIN_WAREHOUSE_PROJECT_ID),
    shopId,
    productId: peas.id,
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: 0,
    reservedStock: 0,
    availableStock: 0,
    ledgerSynced: true,
    lastUpdated: '2026-11-27T03:00:00.000Z'
  };

  const postSaleInfo = calculateStockForProduct(
    peas.id,
    MAIN_WAREHOUSE_PROJECT_ID,
    [stockInMov],
    [],
    [],
    [],
    80,
    [postSaleSyncedZeroDoc],
    shopId
  );
  assert.equal(postSaleInfo.currentStock, 0, 'ledgerSynced=true must block stale STOCK_IN replay');
  assert.equal(postSaleInfo.availableStock, 0);
});

// -----------------------------------------------------------------------------
// Scenario K: Reserved Stock Parity Between UI SSOT and POS Checkout Deduction
// -----------------------------------------------------------------------------

runTest('Scenario K: reservedStock on stock doc is deducted identically in calculateStockForProduct and checkout', () => {
  const shopId = 'shop_kirana_k';
  const peas = makeProduct({
    id: 'prod_peas_res',
    shopId,
    name: 'Frozen Green Peas 500g',
    sku: 'FRZ-PEA-500',
    uom: 'pack',
    purchasePrice: 80,
    sellingPrice: 110
  });

  const reservedStockDoc: Stock & { shopId: string } = {
    id: getCanonicalStockDocId(shopId, peas.id, MAIN_WAREHOUSE_PROJECT_ID),
    shopId,
    productId: peas.id,
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: 10,
    reservedStock: 8,
    availableStock: 2,
    unitCost: 80,
    lastUpdated: '2026-11-27T02:00:00.000Z'
  };

  const info = calculateStockForProduct(
    peas.id,
    MAIN_WAREHOUSE_PROJECT_ID,
    [],
    [],
    [],
    [],
    80,
    [reservedStockDoc],
    shopId
  );
  assert.equal(info.currentStock, 10);
  assert.equal(info.reservedStock, 8);
  assert.equal(info.availableStock, 2);

  // Requesting 3 units exceeds available 2 units even though physical is 10
  assert.throws(
    () =>
      computeSalesDeductionTransition({
        shopId,
        lineItems: [
          {
            productId: peas.id,
            productName: peas.name,
            sku: peas.sku,
            uom: peas.uom,
            quantity: 3,
            unitSellingPrice: 110,
            discountPercent: 0,
            discountAmount: 0,
            gstPercent: 0,
            taxableAmount: 330,
            taxAmount: 0,
            lineTotal: 330
          }
        ],
        productsMap: new Map([[peas.id, peas]]),
        existingStocksByProductId: { [peas.id]: reservedStockDoc },
        invoiceNumber: 'INV-RES-1',
        invoiceId: 'inv_res_1'
      }),
    /Insufficient stock for Frozen Green Peas 500g\. Available: 2, Requested: 3/
  );
});

// -----------------------------------------------------------------------------
// Scenario L: POS Stock Diagnostic Helper Parity & Validation States
// -----------------------------------------------------------------------------

runTest('Scenario L: buildPosStockDiagnostic reports exact inventory, POS mapping, and cart validation', () => {
  const shopId = 'shop_kirana_l';
  const peas = makeProduct({
    id: 'prod_peas_diag',
    shopId,
    name: 'Frozen Green Peas 500g',
    sku: 'FRZ-PEA-500',
    uom: 'pack',
    purchasePrice: 80,
    sellingPrice: 110
  });

  const stockDoc: Stock & { shopId: string } = {
    id: getCanonicalStockDocId(shopId, peas.id, MAIN_WAREHOUSE_PROJECT_ID),
    shopId,
    productId: peas.id,
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: 15,
    reservedStock: 0,
    availableStock: 15,
    unitCost: 80,
    lastUpdated: '2026-11-27T02:00:00.000Z'
  };

  const sufficientDiag = buildPosStockDiagnostic({
    product: peas,
    shopId,
    locationId: MAIN_WAREHOUSE_PROJECT_ID,
    stocks: [stockDoc],
    movements: [],
    pos: [],
    grns: [],
    posMappedStock: 15,
    cartRequestedQuantity: 2
  });

  assert.equal(sufficientDiag.productId, 'prod_peas_diag');
  assert.equal(sufficientDiag.shopId, shopId);
  assert.equal(sufficientDiag.canonicalPhysicalStock, 15);
  assert.equal(sufficientDiag.availableStock, 15);
  assert.equal(sufficientDiag.posMappedStock, 15);
  assert.equal(sufficientDiag.cartRequestedQuantity, 2);
  assert.equal(sufficientDiag.rawStockDocuments.length, 1);
  assert.equal(sufficientDiag.validationResult, 'SUFFICIENT');

  const insufficientDiag = buildPosStockDiagnostic({
    product: peas,
    shopId,
    locationId: MAIN_WAREHOUSE_PROJECT_ID,
    stocks: [stockDoc],
    movements: [],
    pos: [],
    grns: [],
    posMappedStock: 15,
    cartRequestedQuantity: 20
  });

  assert.equal(insufficientDiag.validationResult, 'INSUFFICIENT');
  assert.match(insufficientDiag.validationMessage, /Available: 15, Requested: 20/);
});

// -----------------------------------------------------------------------------
// Phase 20.10: Retail Inventory Dashboard & End-to-End Parity Tests (10 Cases)
// -----------------------------------------------------------------------------

runTest('Retail Dashboard 1-3: Positive stock, Out of Stock, Low Stock, Valuation & Filter/Sort', () => {
  const shopId = 'shop_retail_1';
  const inStockProd = makeProduct({
    id: 'p_in',
    shopId,
    name: 'Aashirvaad Atta 5kg',
    sku: 'FLR-ASH-5KG',
    barcode: '8901725123456',
    category: 'Staples',
    uom: 'bag',
    minStockLevel: 10,
    purchasePrice: 210,
    sellingPrice: 250
  });
  const lowStockProd = makeProduct({
    id: 'p_low',
    shopId,
    name: 'Tata Salt 1kg',
    sku: 'SLT-TAT-1KG',
    category: 'Staples',
    uom: 'pack',
    minStockLevel: 10,
    reorderLevel: 10,
    purchasePrice: 22,
    sellingPrice: 28
  });
  const zeroStockProd = makeProduct({
    id: 'p_zero',
    shopId,
    name: 'Amul Butter 500g',
    sku: 'DRY-AML-500',
    category: 'Dairy',
    uom: 'pack',
    minStockLevel: 5,
    purchasePrice: 240,
    sellingPrice: 275
  });

  const stocks: Stock[] = [
    {
      id: getCanonicalStockDocId(shopId, inStockProd.id),
      shopId,
      productId: inStockProd.id,
      projectId: MAIN_WAREHOUSE_PROJECT_ID,
      physicalStock: 25,
      reservedStock: 0,
      availableStock: 25,
      unitCost: 210,
      lastUpdated: '2026-11-27T01:00:00.000Z'
    } as any,
    {
      id: getCanonicalStockDocId(shopId, lowStockProd.id),
      shopId,
      productId: lowStockProd.id,
      projectId: MAIN_WAREHOUSE_PROJECT_ID,
      physicalStock: 6,
      reservedStock: 0,
      availableStock: 6,
      unitCost: 22,
      lastUpdated: '2026-11-27T01:00:00.000Z'
    } as any
  ];

  const { rows, summary } = computeRetailInventoryRows({
    shopId,
    products: [inStockProd, lowStockProd, zeroStockProd],
    stocks,
    movements: [],
    pos: [],
    grns: []
  });

  assert.equal(summary.totalActiveProducts, 3);
  assert.equal(summary.totalPhysicalUnits, 31);
  assert.equal(summary.totalInventoryValuation, 25 * 210 + 6 * 22);
  assert.equal(summary.lowStockProducts, 1);
  assert.equal(summary.outOfStockProducts, 1);
  assert.equal(summary.incomingPOQuantity, 0);

  const rIn = rows.find(r => r.productId === 'p_in')!;
  const rLow = rows.find(r => r.productId === 'p_low')!;
  const rZero = rows.find(r => r.productId === 'p_zero')!;

  assert.equal(rIn.currentStock, 25);
  assert.equal(rIn.reorderStatus, 'IN_STOCK');
  assert.equal(rIn.reorderStatusLabel, 'In Stock');
  assert.equal(rIn.stockValue, 5250);

  assert.equal(rLow.currentStock, 6);
  assert.equal(rLow.reorderStatus, 'LOW_STOCK');
  assert.equal(rLow.reorderStatusLabel, 'Low Stock');

  assert.equal(rZero.currentStock, 0);
  assert.equal(rZero.reorderStatus, 'OUT_OF_STOCK');
  assert.equal(rZero.reorderStatusLabel, 'Out of Stock');

  // Verify barcode search + category + status + sorting
  assert.equal(filterAndSortRetailInventoryRows(rows, { search: '8901725123456' }).length, 1);
  assert.equal(filterAndSortRetailInventoryRows(rows, { category: 'Dairy' })[0].productId, 'p_zero');
  assert.equal(filterAndSortRetailInventoryRows(rows, { status: 'LOW_STOCK' })[0].productId, 'p_low');
  assert.deepEqual(
    filterAndSortRetailInventoryRows(rows, { sortBy: 'STOCK_ASC' }).map(r => r.productId),
    ['p_zero', 'p_low', 'p_in']
  );
  assert.deepEqual(
    filterAndSortRetailInventoryRows(rows, { sortBy: 'STOCK_DESC' }).map(r => r.productId),
    ['p_in', 'p_low', 'p_zero']
  );
});

runTest('Retail Dashboard 4-9: PO pending != physical, partial/full GRN, POS sale & ledger identity parity', () => {
  const shopId = 'shop_retail_flow';
  const peas = makeProduct({
    id: 'prod_peas_ret',
    shopId,
    name: 'Frozen Green Peas 500g',
    sku: 'FRZ-PEA-500',
    category: 'Frozen',
    uom: 'pack',
    minStockLevel: 5,
    purchasePrice: 80,
    sellingPrice: 110
  });
  const productsMap = new Map<string, Product>([[peas.id, peas]]);

  // Step 4: Creating/approving a PO does NOT increase physical stock
  const approvedPo: PurchaseOrder = {
    id: 'po_ret_1',
    poNumber: 'PO-2026-901',
    vendorId: 'v_shree',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    shopId,
    status: 'APPROVED',
    items: [{ productId: peas.id, productName: 'Product', quantityOrdered: 20, quantityReceived: 0, unitPrice: 80 }],
    taxPercent: 0,
    discountAmount: 0,
    totalAmount: 1600,
    createdAt: '2026-11-27T01:00:00.000Z'
  };

  const preGrn = computeRetailInventoryRows({
    shopId,
    products: [peas],
    stocks: [],
    movements: [],
    pos: [approvedPo],
    grns: []
  });
  assert.equal(preGrn.rows[0].currentStock, 0, 'Approved PO must NOT increase current physical stock');
  assert.equal(preGrn.rows[0].incomingStock, 20);
  assert.equal(preGrn.rows[0].reorderStatusLabel, 'Out of Stock');
  assert.equal(preGrn.summary.totalPhysicalUnits, 0);
  assert.equal(preGrn.summary.incomingPOQuantity, 20);

  // Step 5: Partial GRN accepts 12 and rejects 3 -> stock becomes 12 (NOT 15)
  const partialTx = computeGoodsReceiptTransition({
    shopId,
    po: approvedPo,
    itemsToReceive: [{ productId: peas.id, newlyReceivedQty: 12, rejectedQty: 3 }],
    productsMap,
    existingStocksByProductId: {}
  });
  const stockAfterPartial: Stock & { shopId: string } = {
    id: getCanonicalStockDocId(shopId, peas.id),
    shopId,
    productId: peas.id,
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: partialTx.stockUpdates[0].newPhysical,
    reservedStock: 0,
    availableStock: partialTx.stockUpdates[0].newAvailable,
    incomingQuantity: 8,
    unitCost: 80,
    lastUpdated: '2026-11-27T02:00:00.000Z'
  } as any;
  const poAfterPartial: PurchaseOrder = {
    ...approvedPo,
    status: partialTx.newPoStatus,
    items: partialTx.updatedPoItems
  };
  const movPartial: StockMovement = {
    ...partialTx.movements[0],
    id: 'mov_p1',
    createdAt: '2026-11-27T02:00:00.000Z'
  };

  const partialDash = computeRetailInventoryRows({
    shopId,
    products: [peas],
    stocks: [stockAfterPartial],
    movements: [movPartial],
    pos: [poAfterPartial],
    grns: []
  });
  assert.equal(partialDash.rows[0].currentStock, 12);
  assert.equal(partialDash.rows[0].incomingStock, 8);
  assert.equal(partialDash.rows[0].reorderStatusLabel, 'In Stock');

  // Step 6: Full GRN for remaining 8 units
  const fullTx = computeGoodsReceiptTransition({
    shopId,
    po: poAfterPartial,
    itemsToReceive: [{ productId: peas.id, newlyReceivedQty: 8, rejectedQty: 0 }],
    productsMap,
    existingStocksByProductId: { [peas.id]: stockAfterPartial }
  });
  assert.equal(fullTx.newPoStatus, 'FULLY_RECEIVED');
  const stockAfterFull: Stock & { shopId: string } = {
    ...stockAfterPartial,
    physicalStock: fullTx.stockUpdates[0].newPhysical,
    availableStock: fullTx.stockUpdates[0].newAvailable,
    incomingQuantity: 0,
    lastUpdated: '2026-11-27T03:00:00.000Z'
  } as any;
  const poAfterFull: PurchaseOrder = {
    ...poAfterPartial,
    status: fullTx.newPoStatus,
    items: fullTx.updatedPoItems
  };
  const movFull: StockMovement = {
    ...fullTx.movements[0],
    id: 'mov_p2',
    createdAt: '2026-11-27T03:00:00.000Z'
  };

  // Step 7: POS sale deducts 3 units identically
  const saleTx = computeSalesDeductionTransition({
    shopId,
    lineItems: [
      {
        productId: peas.id,
        productName: peas.name,
        sku: peas.sku,
        uom: peas.uom,
        quantity: 3,
        unitSellingPrice: 110,
        discountPercent: 0,
        discountAmount: 0,
        gstPercent: 0,
        taxableAmount: 330,
        taxAmount: 0,
        lineTotal: 330
      }
    ],
    productsMap,
    existingStocksByProductId: { [peas.id]: stockAfterFull },
    invoiceNumber: 'INV-RET-1',
    invoiceId: 'inv_ret_1'
  });

  const stockAfterSale: Stock & { shopId: string } = {
    ...stockAfterFull,
    physicalStock: saleTx.stockUpdates[0].stockAfter,
    availableStock: saleTx.stockUpdates[0].availableStock,
    ledgerSynced: true,
    lastUpdated: '2026-11-27T04:00:00.000Z'
  } as any;
  const movSale: StockMovement = {
    ...saleTx.movements[0],
    id: 'mov_s1',
    createdAt: '2026-11-27T04:00:00.000Z'
  };

  const allMovements = [movPartial, movFull, movSale];
  const postSaleDash = computeRetailInventoryRows({
    shopId,
    products: [peas],
    stocks: [stockAfterSale],
    movements: allMovements,
    pos: [poAfterFull],
    grns: []
  });

  // Step 8: Stock ledger displays resolved product name, SKU, and movement type (never generic "Product")
  allMovements.forEach(m => {
    const resolved = resolveProductIdentity(m.productId, [peas], m);
    assert.equal(resolved.productName, 'Frozen Green Peas 500g');
    assert.equal(resolved.sku, 'FRZ-PEA-500');
    assert.notEqual(resolved.productName, 'Product');
  });
  assert.equal(movSale.type, MovementType.SALE_OUT);

  // Step 9: Inventory Dashboard and POS return identical currentStock & availableStock
  const posDiag = buildPosStockDiagnostic({
    product: peas,
    shopId,
    stocks: [stockAfterSale],
    movements: allMovements,
    pos: [poAfterFull],
    grns: [],
    posMappedStock: postSaleDash.rows[0].availableStock,
    cartRequestedQuantity: 2
  });
  assert.equal(postSaleDash.rows[0].currentStock, 17);
  assert.equal(postSaleDash.rows[0].availableStock, 17);
  assert.equal(posDiag.canonicalPhysicalStock, postSaleDash.rows[0].currentStock);
  assert.equal(posDiag.availableStock, postSaleDash.rows[0].availableStock);
  assert.equal(posDiag.validationResult, 'SUFFICIENT');
});

runTest('Retail Dashboard 10: Multi-shop isolation blocks Shop B products/stock/movements from Shop A', () => {
  const shopA = 'shop_retail_a';
  const shopB = 'shop_retail_b';
  const prodA = makeProduct({ id: 'p_a', shopId: shopA, name: 'Shop A Rice 5kg', sku: 'RIC-A', purchasePrice: 300 });
  const prodB = makeProduct({ id: 'p_b', shopId: shopB, name: 'Shop B Oil 1L', sku: 'OIL-B', purchasePrice: 180 });

  const stockA: Stock = {
    id: getCanonicalStockDocId(shopA, prodA.id),
    shopId: shopA,
    productId: prodA.id,
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: 10,
    reservedStock: 0,
    availableStock: 10,
    unitCost: 300,
    lastUpdated: '2026-11-27T01:00:00.000Z'
  } as any;
  const stockB: Stock = {
    id: getCanonicalStockDocId(shopB, prodB.id),
    shopId: shopB,
    productId: prodB.id,
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: 99,
    reservedStock: 0,
    availableStock: 99,
    unitCost: 180,
    lastUpdated: '2026-11-27T01:00:00.000Z'
  } as any;

  const dashA = computeRetailInventoryRows({
    shopId: shopA,
    products: [prodA, prodB],
    stocks: [stockA, stockB],
    movements: [],
    pos: [],
    grns: []
  });

  assert.equal(dashA.summary.totalActiveProducts, 1);
  assert.equal(dashA.summary.totalPhysicalUnits, 10);
  assert.equal(dashA.summary.totalInventoryValuation, 3000);
  assert.equal(dashA.rows[0].productId, prodA.id);
  assert.equal(dashA.rows.some(r => r.productId === prodB.id), false);
});

console.log('====================================================');
console.log(`Test Execution Summary: Passed=${passedTests}, Failed=${failedTests}`);
console.log('====================================================');

if (failedTests > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
