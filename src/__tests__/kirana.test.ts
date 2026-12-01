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
  SalesInvoice,
  SalesReturn,
  ReorderApprovalRecord,
  Supplier,
  SupplierProductMapping,
  Vendor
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
import {
  ReorderCalculationEngine,
  resolveProductSupplier,
  getSupplierMappingSummary,
  groupReorderApprovalsBySupplier,
  partitionApprovalsForSupplierPOs,
  applySupplierMappingInMemory,
  hasDuplicateActiveMapping,
  formatAdsDisplay,
  assertAuthorizedMappingAccess
} from '../services/reorderEngine';
import {
  mergeVendorsAndSuppliers,
  resolveVendorOrSupplier
} from '../utils/displayHelpers';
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

// =========================================================================
// PRIORITY 1: REORDER ENGINE — DETERMINISTIC ZERO/LOW-STOCK THRESHOLD REORDER
// =========================================================================

runTest('Reorder Priority 1A: Zero-stock and low-stock products with no sales trigger NEEDS_REORDER without fabricating ADS', () => {
  const shopId = 'shop_p1';
  const zeroProd = makeProduct({
    id: 'p_zero',
    shopId,
    name: 'Toor Dal 1kg',
    sku: 'DAL-1KG',
    minStockLevel: 10,
    reorderLevel: 10,
    purchasePrice: 140
  });
  const lowProd = makeProduct({
    id: 'p_low',
    shopId,
    name: 'Mustard Oil 1L',
    sku: 'OIL-1L',
    minStockLevel: 10,
    reorderLevel: 10,
    purchasePrice: 165
  });
  const okProd = makeProduct({
    id: 'p_ok',
    shopId,
    name: 'Salt 1kg',
    sku: 'SALT-1KG',
    minStockLevel: 10,
    reorderLevel: 10,
    purchasePrice: 24
  });

  const stocks: Stock[] = [
    { id: getCanonicalStockDocId(shopId, 'p_zero'), shopId, productId: 'p_zero', projectId: MAIN_WAREHOUSE_PROJECT_ID, physicalStock: 0, reservedStock: 0, availableStock: 0, unitCost: 140, lastUpdated: '2026-11-28T00:00:00.000Z' } as any,
    { id: getCanonicalStockDocId(shopId, 'p_low'), shopId, productId: 'p_low', projectId: MAIN_WAREHOUSE_PROJECT_ID, physicalStock: 4, reservedStock: 0, availableStock: 4, unitCost: 165, lastUpdated: '2026-11-28T00:00:00.000Z' } as any,
    { id: getCanonicalStockDocId(shopId, 'p_ok'), shopId, productId: 'p_ok', projectId: MAIN_WAREHOUSE_PROJECT_ID, physicalStock: 12, reservedStock: 0, availableStock: 12, unitCost: 24, lastUpdated: '2026-11-28T00:00:00.000Z' } as any
  ];

  const recs = ReorderCalculationEngine.calculateRecommendations(
    [zeroProd, lowProd, okProd],
    stocks,
    [],
    [],
    [],
    [],
    15,
    shopId,
    [],
    [],
    { salesInvoices: [], salesReturns: [] }
  );

  const zeroRec = recs.find(r => r.productId === 'p_zero')!;
  assert.equal(zeroRec.ads, 0);
  assert.equal(zeroRec.totalSold, 0);
  assert.equal(zeroRec.validSalesDays, 0);
  assert.equal(zeroRec.reorderThreshold, 10);
  assert.equal(zeroRec.targetStock, 10);
  assert.equal(zeroRec.rawNeeded, 10);
  assert.equal(zeroRec.recommendedQty, 10);
  assert.equal(zeroRec.estimatedCost, 1400);
  assert.equal(zeroRec.status, 'NEEDS_REORDER');

  const lowRec = recs.find(r => r.productId === 'p_low')!;
  assert.equal(lowRec.ads, 0);
  assert.equal(lowRec.rawNeeded, 6);
  assert.equal(lowRec.recommendedQty, 6);
  assert.equal(lowRec.status, 'NEEDS_REORDER');

  const okRec = recs.find(r => r.productId === 'p_ok')!;
  assert.equal(okRec.rawNeeded, 0);
  assert.equal(okRec.recommendedQty, 0);
  assert.equal(okRec.status, 'INSUFFICIENT_SALES_DATA');
});

runTest('Reorder Priority 1B: Pack size & MOQ apply to threshold reorder; incoming PO stock suppresses duplicate reorder; inactive/deleted excluded', () => {
  const shopId = 'shop_p1b';
  const sup: Supplier = {
    supplierId: 'sup_1',
    shopId,
    supplierName: 'Metro Wholesale',
    phone: '9876543210',
    isActive: true,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z'
  };
  const prodPackMoq = makeProduct({
    id: 'p_pack',
    shopId,
    name: 'Biscuit Pack',
    sku: 'BIS-1',
    reorderLevel: 10,
    purchasePrice: 20
  });
  const prodIncoming = makeProduct({
    id: 'p_inc',
    shopId,
    name: 'Sugar 5kg',
    sku: 'SUG-5',
    reorderLevel: 10,
    purchasePrice: 220
  });
  const prodInactive = makeProduct({
    id: 'p_inact',
    shopId,
    name: 'Old Tea',
    sku: 'OLD-1',
    status: 'INACTIVE' as any,
    reorderLevel: 10
  });
  const prodDeleted = {
    ...makeProduct({ id: 'p_del', shopId, name: 'Deleted Item', sku: 'DEL-1', reorderLevel: 10 }),
    isDeleted: true
  } as any;

  const mapping: SupplierProductMapping = {
    mappingId: 'map_1',
    shopId,
    supplierId: 'sup_1',
    productId: 'p_pack',
    purchasePrice: 18,
    packSize: 6,
    minimumOrderQuantity: 12,
    leadTimeDays: 2,
    isPreferred: true,
    isActive: true,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z'
  };

  const openPo: PurchaseOrder = {
    id: 'po_inc',
    shopId,
    poNumber: 'PO-INC-1',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    vendorId: 'sup_1',
    status: 'APPROVED',
    items: [{ productId: 'p_inc', quantityOrdered: 12, quantityReceived: 0, unitPrice: 220, gstPercent: 0, discountPercent: 0 }],
    totalAmount: 2640,
    taxPercent: 0,
    discountAmount: 0,
    freightAmount: 0,
    otherCharges: 0,
    createdAt: '2026-11-28T00:00:00.000Z'
  };

  const stocks: Stock[] = [
    { id: getCanonicalStockDocId(shopId, 'p_pack'), shopId, productId: 'p_pack', projectId: MAIN_WAREHOUSE_PROJECT_ID, physicalStock: 2, reservedStock: 0, availableStock: 2, unitCost: 18, lastUpdated: '2026-11-28T00:00:00.000Z' } as any,
    { id: getCanonicalStockDocId(shopId, 'p_inc'), shopId, productId: 'p_inc', projectId: MAIN_WAREHOUSE_PROJECT_ID, physicalStock: 0, reservedStock: 0, availableStock: 0, unitCost: 220, lastUpdated: '2026-11-28T00:00:00.000Z' } as any
  ];

  const recs = ReorderCalculationEngine.calculateRecommendations(
    [prodPackMoq, prodIncoming, prodInactive, prodDeleted],
    stocks,
    [],
    [mapping],
    [sup],
    [openPo],
    15,
    shopId
  );

  assert.equal(recs.length, 2);
  const packRec = recs.find(r => r.productId === 'p_pack')!;
  // rawNeeded = 10 - 2 = 8 -> packMultiple = ceil(8/6)*6 = 12, moq = 12 => recommendedQty = 12
  assert.equal(packRec.rawNeeded, 8);
  assert.equal(packRec.recommendedQty, 12);
  assert.equal(packRec.purchasePrice, 18);
  assert.equal(packRec.estimatedCost, 216);
  assert.equal(packRec.status, 'NEEDS_REORDER');

  const incRec = recs.find(r => r.productId === 'p_inc')!;
  assert.equal(incRec.currentStock, 0);
  assert.equal(incRec.incomingStock, 12);
  assert.equal(incRec.effectiveStock, 12);
  assert.equal(incRec.rawNeeded, 0);
  assert.equal(incRec.recommendedQty, 0);
  assert.equal(incRec.status, 'SUFFICIENT_STOCK');
});

// =========================================================================
// PRIORITY 2: POS SALES INTEGRATION — NO LEDGER DOUBLE COUNTING & RETURNS/DATE RULES
// =========================================================================

runTest('Reorder Priority 2A: Finalized POS invoices drive ADS & never double-count SALE_OUT stock movements', () => {
  const shopId = 'shop_p2';
  const prod = makeProduct({
    id: 'p_atta',
    shopId,
    name: 'Ashirvaad Atta 5kg',
    sku: 'ATT-5',
    reorderLevel: 10,
    purchasePrice: 240,
    unitPrice: 280
  });

  // Initial opening 50, minus 20 via SALE_OUT movements corresponding to 2 finalized invoices (6 + 14) => stock = 30
  const movements: StockMovement[] = [
    { id: 'm_open', shopId, productId: 'p_atta', projectId: MAIN_WAREHOUSE_PROJECT_ID, type: MovementType.OPENING_STOCK, quantity: 50, referenceId: 'init', createdAt: '2026-11-01T00:00:00.000Z', unitPrice: 240 } as any,
    { id: 'm_sale1', shopId, productId: 'p_atta', projectId: MAIN_WAREHOUSE_PROJECT_ID, type: MovementType.SALE_OUT, quantity: -6, referenceId: 'inv_1', createdAt: '2026-11-20T10:00:00.000Z' } as any,
    { id: 'm_sale2', shopId, productId: 'p_atta', projectId: MAIN_WAREHOUSE_PROJECT_ID, type: MovementType.SALE_OUT, quantity: -14, referenceId: 'inv_2', createdAt: '2026-11-22T12:00:00.000Z' } as any
  ];

  const stock: Stock = {
    id: getCanonicalStockDocId(shopId, 'p_atta'),
    shopId,
    productId: 'p_atta',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: 30,
    reservedStock: 0,
    availableStock: 30,
    unitCost: 240,
    lastUpdated: '2026-11-22T12:00:00.000Z'
  } as any;

  const makeInv = (id: string, date: string, status: SalesInvoice['invoiceStatus'], qty: number): SalesInvoice => ({
    id,
    shopId,
    invoiceNumber: `INV-${id}`,
    invoiceDate: date,
    paymentMode: 'Cash',
    paymentStatus: 'PAID',
    invoiceStatus: status,
    lineItems: [{
      productId: 'p_atta',
      productName: 'Ashirvaad Atta 5kg',
      sku: 'ATT-5',
      uom: 'Bag',
      quantity: qty,
      unitSellingPrice: 280,
      discountPercent: 0,
      discountAmount: 0,
      gstPercent: 0,
      taxableAmount: qty * 280,
      taxAmount: 0,
      lineTotal: qty * 280
    }],
    subtotal: qty * 280,
    totalDiscount: 0,
    taxableAmount: qty * 280,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 0,
    totalTax: 0,
    additionalCharges: 0,
    roundOff: 0,
    grandTotal: qty * 280,
    amountPaid: qty * 280,
    balanceDue: 0,
    createdAt: `${date}T10:00:00.000Z`,
    finalizedAt: `${date}T10:00:00.000Z`
  });

  const invoices: SalesInvoice[] = [
    makeInv('inv_1', '2026-11-20', 'FINALIZED', 6),
    makeInv('inv_2', '2026-11-22', 'FINALIZED', 14),
    makeInv('inv_cancel', '2026-11-23', 'CANCELLED', 50),
    makeInv('inv_ret_status', '2026-11-24', 'RETURNED', 30)
  ];

  const recs = ReorderCalculationEngine.calculateRecommendations(
    [prod],
    [stock],
    [],
    [],
    [],
    [],
    15,
    shopId,
    movements,
    [],
    { salesInvoices: invoices, salesReturns: [] }
  );

  const rec = recs[0];
  assert.equal(rec.currentStock, 30);
  // Only the two FINALIZED invoices (6 + 14 = 20) count; SALE_OUT movements are NOT double counted; CANCELLED/RETURNED ignored
  assert.equal(rec.posSold, 20);
  assert.equal(rec.importedSold, 0);
  assert.equal(rec.totalSold, 20);
  assert.equal(rec.validSalesDays, 2);
  assert.equal(rec.observationWindowDays, 3);
  assert.equal(rec.hasSalesHistory, true);
  assert.ok(Math.abs(rec.ads - 20 / 3) < 1e-9);
  // targetStock = max(ceil((20/3) * 15), 10) = 100; rawNeeded = 100 - 30 = 70
  assert.equal(rec.targetStock, 100);
  assert.equal(rec.rawNeeded, 70);
  assert.equal(rec.recommendedQty, 70);
  assert.equal(rec.status, 'AT_RISK');
});

runTest('Reorder Priority 2B: Sales returns deduct returned quantity and date-range + CSV merge respect boundaries', () => {
  const shopId = 'shop_p2b';
  const prod = makeProduct({
    id: 'p_rice',
    shopId,
    name: 'Basmati Rice 1kg',
    sku: 'RIC-1',
    reorderLevel: 10,
    purchasePrice: 90
  });
  const stock: Stock = {
    id: getCanonicalStockDocId(shopId, 'p_rice'),
    shopId,
    productId: 'p_rice',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: 5,
    reservedStock: 0,
    availableStock: 5,
    unitCost: 90,
    lastUpdated: '2026-11-28T00:00:00.000Z'
  } as any;

  const salesRecords: SalesRecord[] = [
    {
      salesRecordId: 'sr_old',
      shopId,
      importId: 'imp_1',
      productId: 'p_rice',
      productName: 'Basmati Rice 1kg',
      quantitySold: 40,
      unit: 'Kg',
      saleDate: '2026-09-01', // outside [2026-11-01, 2026-11-30]
      sourceRowNumber: 1,
      createdAt: '2026-09-01T00:00:00.000Z',
      createdBy: 'u1'
    },
    {
      salesRecordId: 'sr_nov',
      shopId,
      importId: 'imp_2',
      productId: 'p_rice',
      productName: 'Basmati Rice 1kg',
      quantitySold: 5,
      unit: 'Kg',
      saleDate: '2026-11-20', // same date as invoice inv_in -> shares distinct day
      sourceRowNumber: 2,
      createdAt: '2026-11-20T00:00:00.000Z',
      createdBy: 'u1'
    }
  ];

  const makeInv = (id: string, date: string, qty: number): SalesInvoice => ({
    id,
    shopId,
    invoiceNumber: id,
    invoiceDate: date,
    paymentMode: 'UPI',
    paymentStatus: 'PAID',
    invoiceStatus: 'FINALIZED',
    lineItems: [{
      productId: 'p_rice',
      productName: 'Basmati Rice 1kg',
      sku: 'RIC-1',
      uom: 'Kg',
      quantity: qty,
      unitSellingPrice: 120,
      discountPercent: 0,
      discountAmount: 0,
      gstPercent: 0,
      taxableAmount: qty * 120,
      taxAmount: 0,
      lineTotal: qty * 120
    }],
    subtotal: qty * 120,
    totalDiscount: 0,
    taxableAmount: qty * 120,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 0,
    totalTax: 0,
    additionalCharges: 0,
    roundOff: 0,
    grandTotal: qty * 120,
    amountPaid: qty * 120,
    balanceDue: 0,
    createdAt: `${date}T11:00:00.000Z`,
    finalizedAt: `${date}T11:00:00.000Z`
  });

  const invoices: SalesInvoice[] = [
    makeInv('inv_out', '2026-08-15', 100), // outside range
    makeInv('inv_in', '2026-11-20', 10),  // 10 sold, minus 3 returned = 7 net
    makeInv('inv_in2', '2026-11-25', 8)   // 8 sold on distinct date
  ];

  const returns: SalesReturn[] = [{
    id: 'ret_1',
    shopId,
    invoiceId: 'inv_in',
    invoiceNumber: 'inv_in',
    returnDate: '2026-11-21',
    reason: 'Customer return',
    condition: 'RESELLABLE',
    returnedItems: [{ productId: 'p_rice', productName: 'Basmati Rice 1kg', quantity: 3, unitPrice: 120, refundAmount: 360, condition: 'RESELLABLE' }],
    totalRefundAmount: 360,
    processedBy: 'u1',
    createdAt: '2026-11-21T00:00:00.000Z'
  }];

  const recs = ReorderCalculationEngine.calculateRecommendations(
    [prod],
    [stock],
    salesRecords,
    [],
    [],
    [],
    15,
    shopId,
    [],
    [],
    {
      salesInvoices: invoices,
      salesReturns: returns,
      startDate: '2026-11-01',
      endDate: '2026-11-30'
    }
  );

  const rec = recs[0];
  assert.equal(rec.importedSold, 5);
  assert.equal(rec.posSold, 15); // (10 - 3) + 8 = 15
  assert.equal(rec.totalSold, 20);
  // Distinct dates in window: 2026-11-20 (CSV + POS) & 2026-11-25 => 2 days over 30-day calendar window
  assert.equal(rec.validSalesDays, 2);
  assert.equal(rec.observationWindowDays, 30);
  assert.ok(Math.abs(rec.ads - 20 / 30) < 1e-9);
  assert.equal(rec.status, 'NEEDS_REORDER');
});

// =========================================================================
// PRIORITY 3: SUPPLIER MAPPING, CATALOG FALLBACK & PO VENDOR RESOLUTION
// =========================================================================

runTest('Reorder Priority 3A: Explicit mapping vs catalog match fallback & getSupplierMappingSummary accuracy', () => {
  const shopId = 'shop_p3';
  const activeSupplier: Supplier = {
    supplierId: 'sup_patel',
    shopId,
    supplierName: 'Patel Kirana Distributors',
    phone: '9988776655',
    isActive: true,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z'
  };
  const inactiveSupplier: Supplier = {
    supplierId: 'sup_old',
    shopId,
    supplierName: 'Closed Agency',
    phone: '9000000000',
    isActive: false,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z'
  };

  const pExplicit = makeProduct({ id: 'p_exp', shopId, name: 'Ghee 1L', sku: 'GH-1', purchasePrice: 520 });
  const pCatalogName = makeProduct({ id: 'p_cat_name', shopId, name: 'Jeera 500g', sku: 'JR-500', supplierName: '  patel kirana distributors ', purchasePrice: 180 });
  const pCatalogId = makeProduct({ id: 'p_cat_id', shopId, name: 'Haldi 500g', sku: 'HL-500', supplierId: 'sup_patel', purchasePrice: 95 });
  const pInactiveMapped = makeProduct({ id: 'p_inact_sup', shopId, name: 'Soap 100g', sku: 'SP-1', supplierId: 'sup_old', purchasePrice: 35 });

  // Mapping where isActive is undefined (legacy doc) should still be treated as active; isActive: false should be ignored
  const mappings: SupplierProductMapping[] = [
    {
      mappingId: 'map_exp',
      shopId,
      supplierId: 'sup_patel',
      productId: 'p_exp',
      purchasePrice: 500,
      packSize: 4,
      minimumOrderQuantity: 8,
      leadTimeDays: 3,
      isPreferred: true,
      isActive: undefined as any,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z'
    },
    {
      mappingId: 'map_disabled',
      shopId,
      supplierId: 'sup_patel',
      productId: 'p_cat_name',
      purchasePrice: 150,
      packSize: 10,
      minimumOrderQuantity: 10,
      leadTimeDays: 5,
      isPreferred: true,
      isActive: false,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z'
    }
  ];

  const resExplicit = resolveProductSupplier(pExplicit, mappings, [activeSupplier, inactiveSupplier]);
  assert.equal(resExplicit.mappingSource, 'EXPLICIT_MAPPING');
  assert.equal(resExplicit.preferredSupplier?.supplierId, 'sup_patel');
  assert.equal(resExplicit.packSize, 4);
  assert.equal(resExplicit.moq, 8);
  assert.equal(resExplicit.purchasePrice, 500);

  const resCatName = resolveProductSupplier(pCatalogName, mappings, [activeSupplier, inactiveSupplier]);
  assert.equal(resCatName.mappingSource, 'CATALOG_MATCH');
  assert.equal(resCatName.preferredSupplier?.supplierId, 'sup_patel');
  assert.equal(resCatName.purchasePrice, 180);

  const resCatId = resolveProductSupplier(pCatalogId, mappings, [activeSupplier, inactiveSupplier]);
  assert.equal(resCatId.mappingSource, 'CATALOG_MATCH');
  assert.equal(resCatId.preferredSupplier?.supplierId, 'sup_patel');

  const resInactive = resolveProductSupplier(pInactiveMapped, mappings, [activeSupplier, inactiveSupplier]);
  assert.equal(resInactive.mappingSource, 'NONE');
  assert.equal(resInactive.preferredSupplier, null);

  const summary = getSupplierMappingSummary(
    activeSupplier,
    mappings,
    [pExplicit, pCatalogName, pCatalogId, pInactiveMapped]
  );
  assert.equal(summary.explicitMappings.length, 1);
  assert.equal(summary.catalogMatchedProducts.length, 2);
  assert.equal(summary.totalMappedCount, 3);
});

runTest('Reorder Priority 3B: Approval grouping accepts APPROVED & PENDING_APPROVAL and vendor resolver displays Supplier names', () => {
  const approvals: ReorderApprovalRecord[] = [
    {
      approvalId: 'app_1',
      shopId: 'shop_p3',
      productId: 'p1',
      productName: 'Dal 1kg',
      supplierId: 'sup_patel',
      supplierName: 'Patel Kirana Distributors',
      recommendedQty: 10,
      purchasePrice: 140,
      estimatedCost: 1400,
      status: 'APPROVED',
      createdAt: '2026-11-28T00:00:00.000Z',
      createdBy: 'u1'
    },
    {
      approvalId: 'app_2',
      shopId: 'shop_p3',
      productId: 'p2',
      productName: 'Oil 1L',
      supplierId: 'sup_patel',
      supplierName: 'Patel Kirana Distributors',
      recommendedQty: 12,
      purchasePrice: 160,
      estimatedCost: 1920,
      status: 'PENDING_APPROVAL',
      createdAt: '2026-11-28T00:00:00.000Z',
      createdBy: 'u1'
    },
    {
      approvalId: 'app_rej',
      shopId: 'shop_p3',
      productId: 'p3',
      productName: 'Rejected Item',
      supplierId: 'sup_patel',
      supplierName: 'Patel Kirana Distributors',
      recommendedQty: 5,
      purchasePrice: 50,
      estimatedCost: 250,
      status: 'REJECTED',
      createdAt: '2026-11-28T00:00:00.000Z',
      createdBy: 'u1'
    }
  ];

  const grouped = groupReorderApprovalsBySupplier(['app_1', 'app_2', 'app_rej'], approvals);
  assert.equal(Object.keys(grouped).length, 1);
  assert.equal(grouped['sup_patel'].length, 2);
  assert.equal(grouped['sup_patel'].some(a => a.approvalId === 'app_rej'), false);

  const vendors: Vendor[] = [{
    id: 'vend_legacy',
    name: 'Legacy Vendor',
    contactPerson: 'Raj',
    email: 'raj@example.com',
    phone: '9111111111',
    address: 'Mumbai',
    categories: [],
    rating: 4,
    status: 'ACTIVE'
  }];
  const suppliers: Supplier[] = [{
    supplierId: 'sup_patel',
    shopId: 'shop_p3',
    supplierName: 'Patel Kirana Distributors',
    phone: '9988776655',
    gstNumber: '27ABCDE1234F1Z5',
    isActive: true,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z'
  }];

  const merged = mergeVendorsAndSuppliers(vendors, suppliers);
  assert.equal(merged.length, 2);
  const resolvedSup = resolveVendorOrSupplier('sup_patel', merged, suppliers);
  assert.equal(resolvedSup?.name, 'Patel Kirana Distributors');
  assert.equal(resolvedSup?.phone, '9988776655');

  const resolvedFallback = resolveVendorOrSupplier('sup_missing', vendors, [], 'Fallback Wholesale');
  assert.equal(resolvedFallback?.name, 'Fallback Wholesale');
});

// =========================================================================
// PHASE 3 REGRESSION SUITE: REORDER ENGINE & POS SALES VELOCITY INTEGRATION
// =========================================================================

runTest('Phase 3 (1 & 2): Zero-stock & below-threshold items (including blank reorderLevel fallback) trigger NEEDS_REORDER while dashboard keeps Out-of-Stock vs Low-Stock distinct', () => {
  const shopId = 'shop_ph3_thresh';
  const pZeroBlank = makeProduct({
    id: 'p_zero_blank',
    shopId,
    name: 'Chana Dal 1kg',
    sku: 'CD-1',
    reorderLevel: '' as any, // blank string must NOT coerce to 0
    minStockLevel: 10,
    purchasePrice: 95
  });
  const pBelow = makeProduct({
    id: 'p_below',
    shopId,
    name: 'Moong Dal 1kg',
    sku: 'MD-1',
    reorderLevel: 10,
    minStockLevel: 5,
    purchasePrice: 110
  });

  const stocks: Stock[] = [
    { id: getCanonicalStockDocId(shopId, 'p_zero_blank'), shopId, productId: 'p_zero_blank', projectId: MAIN_WAREHOUSE_PROJECT_ID, physicalStock: 0, reservedStock: 0, availableStock: 0, unitCost: 95, lastUpdated: '2026-11-28T00:00:00.000Z' } as any,
    { id: getCanonicalStockDocId(shopId, 'p_below'), shopId, productId: 'p_below', projectId: MAIN_WAREHOUSE_PROJECT_ID, physicalStock: 4, reservedStock: 0, availableStock: 4, unitCost: 110, lastUpdated: '2026-11-28T00:00:00.000Z' } as any
  ];

  // Confirm InventoryDashboard row computation keeps OUT_OF_STOCK separate from LOW_STOCK
  const dash = computeRetailInventoryRows({
    products: [pZeroBlank, pBelow],
    stocks,
    shopId,
    movements: [],
    pos: [],
    grns: []
  });
  assert.equal(dash.summary.outOfStockProducts, 1);
  assert.equal(dash.summary.lowStockProducts, 1);

  const recs = ReorderCalculationEngine.calculateRecommendations(
    [pZeroBlank, pBelow],
    stocks,
    [],
    [],
    [],
    [],
    15,
    shopId
  );

  const rZero = recs.find(r => r.productId === 'p_zero_blank')!;
  assert.equal(rZero.reorderThreshold, 10);
  assert.equal(rZero.recommendedQty, 10);
  assert.equal(rZero.status, 'NEEDS_REORDER');
  assert.equal(rZero.ads, 0);
  assert.equal(rZero.leadTimeDays, 0); // unmapped must not fabricate lead time

  const rBelow = recs.find(r => r.productId === 'p_below')!;
  assert.equal(rBelow.reorderThreshold, 10);
  assert.equal(rBelow.rawNeeded, 6);
  assert.equal(rBelow.recommendedQty, 6);
  assert.equal(rBelow.status, 'NEEDS_REORDER');
});

runTest('Phase 3 (3 & 7): Sufficient stock with sales vs Insufficient sales data without sales history', () => {
  const shopId = 'shop_ph3_status';
  const pSufficient = makeProduct({ id: 'p_suff', shopId, name: 'Tata Salt', sku: 'SALT-1', reorderLevel: 10, purchasePrice: 24 });
  const pNoSales = makeProduct({ id: 'p_nosales', shopId, name: 'Black Pepper', sku: 'PEP-1', reorderLevel: 10, purchasePrice: 300 });
  const pNoThreshZero = makeProduct({ id: 'p_nothresh', shopId, name: 'New Item', sku: 'NEW-1', reorderLevel: 0, minStockLevel: 0, purchasePrice: 50 });

  const stocks: Stock[] = [
    { id: getCanonicalStockDocId(shopId, 'p_suff'), shopId, productId: 'p_suff', projectId: MAIN_WAREHOUSE_PROJECT_ID, physicalStock: 100, reservedStock: 0, availableStock: 100, unitCost: 24, lastUpdated: '2026-11-28T00:00:00.000Z' } as any,
    { id: getCanonicalStockDocId(shopId, 'p_nosales'), shopId, productId: 'p_nosales', projectId: MAIN_WAREHOUSE_PROJECT_ID, physicalStock: 25, reservedStock: 0, availableStock: 25, unitCost: 300, lastUpdated: '2026-11-28T00:00:00.000Z' } as any,
    { id: getCanonicalStockDocId(shopId, 'p_nothresh'), shopId, productId: 'p_nothresh', projectId: MAIN_WAREHOUSE_PROJECT_ID, physicalStock: 0, reservedStock: 0, availableStock: 0, unitCost: 50, lastUpdated: '2026-11-28T00:00:00.000Z' } as any
  ];

  const invoice: SalesInvoice = {
    id: 'inv_suff',
    shopId,
    invoiceNumber: 'INV-S1',
    invoiceDate: '2026-11-15',
    paymentMode: 'Cash',
    paymentStatus: 'PAID',
    invoiceStatus: 'FINALIZED',
    lineItems: [{
      productId: 'p_suff',
      productName: 'Tata Salt',
      sku: 'SALT-1',
      uom: 'Kg',
      quantity: 30,
      unitSellingPrice: 28,
      discountPercent: 0,
      discountAmount: 0,
      gstPercent: 0,
      taxableAmount: 840,
      taxAmount: 0,
      lineTotal: 840
    }],
    subtotal: 840,
    totalDiscount: 0,
    taxableAmount: 840,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 0,
    totalTax: 0,
    additionalCharges: 0,
    roundOff: 0,
    grandTotal: 840,
    amountPaid: 840,
    balanceDue: 0,
    createdAt: '2026-11-15T00:00:00.000Z',
    finalizedAt: '2026-11-15T00:00:00.000Z'
  };

  const recs = ReorderCalculationEngine.calculateRecommendations(
    [pSufficient, pNoSales, pNoThreshZero],
    stocks,
    [],
    [],
    [],
    [],
    15,
    shopId,
    [],
    [],
    { salesInvoices: [invoice], observationWindowDays: 30 }
  );

  const rSuff = recs.find(r => r.productId === 'p_suff')!;
  assert.equal(rSuff.hasSalesHistory, true);
  assert.equal(rSuff.ads, 1); // 30 / 30
  assert.equal(rSuff.targetStock, 15);
  assert.equal(rSuff.recommendedQty, 0);
  assert.equal(rSuff.status, 'SUFFICIENT_STOCK');

  const rNoSales = recs.find(r => r.productId === 'p_nosales')!;
  assert.equal(rNoSales.hasSalesHistory, false);
  assert.equal(rNoSales.ads, 0);
  assert.equal(rNoSales.leadTimeDemand, 0);
  assert.equal(rNoSales.recommendedQty, 0);
  assert.equal(rNoSales.status, 'INSUFFICIENT_SALES_DATA');

  const rNoThresh = recs.find(r => r.productId === 'p_nothresh')!;
  assert.equal(rNoThresh.hasSalesHistory, false);
  assert.equal(rNoThresh.ads, 0);
  assert.equal(rNoThresh.recommendedQty, 0);
  assert.equal(rNoThresh.status, 'INSUFFICIENT_SALES_DATA');
});

runTest('Phase 3 (4, 5 & 6): Finalized POS (Timestamp/SKU fallback) drives ADS; DRAFT/CANCELLED/VOIDED/RETURNED excluded; only valid Returns deduct net sales', () => {
  const shopId = 'shop_ph3_pos';
  const prod = makeProduct({ id: 'p_tea', shopId, name: 'Assam Tea 500g', sku: 'TEA-500', reorderLevel: 5, purchasePrice: 180 });
  const stock: Stock = {
    id: getCanonicalStockDocId(shopId, 'p_tea'),
    shopId,
    productId: 'p_tea',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: 10,
    reservedStock: 0,
    availableStock: 10,
    unitCost: 180,
    lastUpdated: '2026-11-28T00:00:00.000Z'
  } as any;

  const makeInv = (
    id: string,
    invoiceDate: any,
    invoiceStatus: any,
    qty: number,
    productId = 'p_tea'
  ): SalesInvoice => ({
    id,
    shopId,
    invoiceNumber: `INV-${id}`,
    invoiceDate,
    paymentMode: 'Cash',
    paymentStatus: 'PAID',
    invoiceStatus,
    lineItems: [{
      productId,
      productName: 'Assam Tea 500g',
      sku: 'TEA-500',
      uom: 'Pack',
      quantity: qty,
      unitSellingPrice: 220,
      discountPercent: 0,
      discountAmount: 0,
      gstPercent: 0,
      taxableAmount: qty * 220,
      taxAmount: 0,
      lineTotal: qty * 220
    }],
    subtotal: qty * 220,
    totalDiscount: 0,
    taxableAmount: qty * 220,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 0,
    totalTax: 0,
    additionalCharges: 0,
    roundOff: 0,
    grandTotal: qty * 220,
    amountPaid: qty * 220,
    balanceDue: 0,
    createdAt: '2026-11-20T00:00:00.000Z',
    finalizedAt: '2026-11-20T00:00:00.000Z'
  });

  const invoices: SalesInvoice[] = [
    // Valid finalized invoice with serialized Firestore timestamp and SKU-only product match
    makeInv('f1', { seconds: Math.floor(Date.parse('2026-11-10T10:00:00.000Z') / 1000) }, 'FINALIZED', 20, ''),
    // Valid finalized invoice with DD/MM/YYYY date
    makeInv('f2', '20/11/2026', 'FINALIZED', 15, 'p_tea'),
    // Excluded invoice statuses
    makeInv('d1', '2026-11-12', 'DRAFT', 50),
    makeInv('c1', '2026-11-13', 'CANCELLED', 60),
    makeInv('v1', '2026-11-14', 'VOIDED', 70),
    makeInv('r1', '2026-11-15', 'RETURNED', 80)
  ];

  const returns: SalesReturn[] = [
    {
      id: 'ret_valid',
      shopId,
      invoiceId: 'f2',
      invoiceNumber: 'INV-f2',
      returnDate: '2026-11-21',
      reason: 'Damaged seal',
      condition: 'RESELLABLE',
      returnedItems: [{ productId: 'p_tea', productName: 'Assam Tea 500g', quantity: 5, unitPrice: 220, refundAmount: 1100, condition: 'RESELLABLE' }],
      totalRefundAmount: 1100,
      processedBy: 'u1',
      createdAt: '2026-11-21T00:00:00.000Z'
    },
    {
      id: 'ret_rejected',
      shopId,
      invoiceId: 'f1',
      invoiceNumber: 'INV-f1',
      returnDate: '2026-11-21',
      reason: 'Invalid claim',
      condition: 'RESELLABLE',
      status: 'REJECTED',
      returnedItems: [{ productId: 'p_tea', productName: 'Assam Tea 500g', quantity: 10, unitPrice: 220, refundAmount: 2200, condition: 'RESELLABLE' }],
      totalRefundAmount: 2200,
      processedBy: 'u1',
      createdAt: '2026-11-21T00:00:00.000Z'
    } as any,
    {
      id: 'ret_pending',
      shopId,
      invoiceId: 'f1',
      invoiceNumber: 'INV-f1',
      returnDate: '2026-11-21',
      reason: 'Awaiting manager',
      condition: 'RESELLABLE',
      status: 'PENDING',
      returnedItems: [{ productId: 'p_tea', productName: 'Assam Tea 500g', quantity: 8, unitPrice: 220, refundAmount: 1760, condition: 'RESELLABLE' }],
      totalRefundAmount: 1760,
      processedBy: 'u1',
      createdAt: '2026-11-21T00:00:00.000Z'
    } as any
  ];

  const recs = ReorderCalculationEngine.calculateRecommendations(
    [prod],
    [stock],
    [],
    [],
    [],
    [],
    15,
    shopId,
    [],
    [],
    { salesInvoices: invoices, salesReturns: returns, observationWindowDays: 30 }
  );

  const rec = recs[0];
  // 20 (f1, unreturned because ret_rejected/ret_pending excluded) + (15 - 5) (f2 minus ret_valid) = 30
  assert.equal(rec.posSold, 30);
  assert.equal(rec.totalSold, 30);
  assert.equal(rec.observationWindowDays, 30);
  assert.equal(rec.ads, 1);
  assert.equal(rec.targetStock, 15);
  assert.equal(rec.recommendedQty, 5);
});

runTest('Phase 3 (8 & 9): Duplicate sales source protection (invoices, CSV overlap, SALE_OUT, PO/GRN) & incoming PO stock behavior', () => {
  const shopId = 'shop_ph3_dedupe';
  const prod = makeProduct({ id: 'p_oil', shopId, name: 'Sunflower Oil 1L', sku: 'OIL-1', reorderLevel: 10, purchasePrice: 130 });
  const prodIncZero = makeProduct({ id: 'p_inc_zero', shopId, name: 'Zero With PO', sku: 'ZPO-1', reorderLevel: 10, purchasePrice: 90 });

  const stocks: Stock[] = [
    { id: getCanonicalStockDocId(shopId, 'p_oil'), shopId, productId: 'p_oil', projectId: MAIN_WAREHOUSE_PROJECT_ID, physicalStock: 20, reservedStock: 0, availableStock: 20, unitCost: 130, lastUpdated: '2026-11-28T00:00:00.000Z' } as any,
    { id: getCanonicalStockDocId(shopId, 'p_inc_zero'), shopId, productId: 'p_inc_zero', projectId: MAIN_WAREHOUSE_PROJECT_ID, physicalStock: 0, reservedStock: 0, availableStock: 0, unitCost: 90, lastUpdated: '2026-11-28T00:00:00.000Z' } as any
  ];

  const movements: StockMovement[] = [
    { id: 'm1', shopId, productId: 'p_oil', projectId: MAIN_WAREHOUSE_PROJECT_ID, type: MovementType.SALE_OUT, quantity: -100, referenceId: 'inv_dup', createdAt: '2026-11-20T00:00:00.000Z' } as any,
    { id: 'm2', shopId, productId: 'p_oil', projectId: MAIN_WAREHOUSE_PROJECT_ID, type: MovementType.STOCK_OUT, quantity: -50, referenceId: 'other', createdAt: '2026-11-21T00:00:00.000Z' } as any
  ];

  const po: PurchaseOrder = {
    id: 'po_1',
    shopId,
    poNumber: 'PO-001',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    vendorId: 'sup_1',
    status: 'APPROVED',
    items: [
      { productId: 'p_oil', quantityOrdered: 25, quantityReceived: 0, unitPrice: 130, gstPercent: 0, discountPercent: 0 },
      { productId: 'p_inc_zero', quantityOrdered: 15, quantityReceived: 0, unitPrice: 90, gstPercent: 0, discountPercent: 0 }
    ],
    totalAmount: 4600,
    taxPercent: 0,
    discountAmount: 0,
    freightAmount: 0,
    otherCharges: 0,
    createdAt: '2026-11-25T00:00:00.000Z'
  };

  const grns: GRN[] = [{
    id: 'grn_1',
    shopId,
    grnNumber: 'GRN-001',
    poId: 'po_1',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    items: [{ productId: 'p_oil', quantityReceived: 5, unitPrice: 130 }],
    receivedDate: '2026-11-26',
    receivedBy: 'u1',
    createdAt: '2026-11-26T00:00:00.000Z'
  } as any];

  const dupInvoice = (id: string, invoiceNumber: string): SalesInvoice => ({
    id,
    shopId,
    invoiceNumber,
    idempotencyKey: 'idem_key_1',
    invoiceDate: '2026-11-20',
    paymentMode: 'Cash',
    paymentStatus: 'PAID',
    invoiceStatus: 'FINALIZED',
    lineItems: [{
      productId: 'p_oil',
      productName: 'Sunflower Oil 1L',
      sku: 'OIL-1',
      uom: 'L',
      quantity: 12,
      unitSellingPrice: 150,
      discountPercent: 0,
      discountAmount: 0,
      gstPercent: 0,
      taxableAmount: 1800,
      taxAmount: 0,
      lineTotal: 1800
    }],
    subtotal: 1800,
    totalDiscount: 0,
    taxableAmount: 1800,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 0,
    totalTax: 0,
    additionalCharges: 0,
    roundOff: 0,
    grandTotal: 1800,
    amountPaid: 1800,
    balanceDue: 0,
    createdAt: '2026-11-20T00:00:00.000Z',
    finalizedAt: '2026-11-20T00:00:00.000Z'
  });

  const salesRecords: SalesRecord[] = [
    { salesRecordId: 'sr_1', shopId, importId: 'imp_1', productId: 'p_oil', productName: 'Sunflower Oil 1L', quantitySold: 6, unit: 'L', saleDate: '2026-11-22', sourceRowNumber: 1, createdAt: '2026-11-22T00:00:00.000Z', createdBy: 'u1' },
    // Duplicate salesRecordId should be ignored
    { salesRecordId: 'sr_1', shopId, importId: 'imp_1', productId: 'p_oil', productName: 'Sunflower Oil 1L', quantitySold: 6, unit: 'L', saleDate: '2026-11-22', sourceRowNumber: 1, createdAt: '2026-11-22T00:00:00.000Z', createdBy: 'u1' },
    // Imported record linked to same invoice should be ignored
    { salesRecordId: 'sr_inv', shopId, importId: 'imp_1', productId: 'p_oil', productName: 'Sunflower Oil 1L', quantitySold: 12, unit: 'L', saleDate: '2026-11-20', invoiceNumber: 'INV-DUP-1', sourceRowNumber: 2, createdAt: '2026-11-20T00:00:00.000Z', createdBy: 'u1' } as any
  ];

  const recs = ReorderCalculationEngine.calculateRecommendations(
    [prod, prodIncZero],
    stocks,
    salesRecords,
    [],
    [],
    [po],
    15,
    shopId,
    movements,
    grns,
    {
      salesInvoices: [dupInvoice('inv_a', 'INV-DUP-1'), dupInvoice('inv_b', 'INV-DUP-2')],
      observationWindowDays: 30
    }
  );

  const rOil = recs.find(r => r.productId === 'p_oil')!;
  assert.equal(rOil.posSold, 12);
  assert.equal(rOil.importedSold, 6);
  assert.equal(rOil.totalSold, 18); // PO/GRN/SALE_OUT/STOCK_OUT/dup invoice/dup salesRecord NOT double counted

  const rIncZero = recs.find(r => r.productId === 'p_inc_zero')!;
  assert.equal(rIncZero.currentStock, 0);
  assert.equal(rIncZero.incomingStock, 15);
  assert.equal(rIncZero.effectiveStock, 15);
  assert.equal(rIncZero.recommendedQty, 0);
  assert.equal(rIncZero.status, 'SUFFICIENT_STOCK');
});

runTest('Phase 3 (10): Cross-shop sales, returns, mappings, and stock isolation', () => {
  const shopA = 'shop_A_iso';
  const shopB = 'shop_B_iso';

  const prodA = makeProduct({ id: 'p_shared_like', shopId: shopA, name: 'Rava 1kg', sku: 'RAV-1', reorderLevel: 10, purchasePrice: 50 });
  const prodB = makeProduct({ id: 'p_b_only', shopId: shopB, name: 'Rava 1kg B', sku: 'RAV-1', reorderLevel: 10, purchasePrice: 50 });

  const stocks: Stock[] = [
    { id: getCanonicalStockDocId(shopA, 'p_shared_like'), shopId: shopA, productId: 'p_shared_like', projectId: MAIN_WAREHOUSE_PROJECT_ID, physicalStock: 5, reservedStock: 0, availableStock: 5, unitCost: 50, lastUpdated: '2026-11-28T00:00:00.000Z' } as any,
    { id: getCanonicalStockDocId(shopB, 'p_shared_like'), shopId: shopB, productId: 'p_shared_like', projectId: MAIN_WAREHOUSE_PROJECT_ID, physicalStock: 500, reservedStock: 0, availableStock: 500, unitCost: 50, lastUpdated: '2026-11-28T00:00:00.000Z' } as any
  ];

  const shopBInvoice: SalesInvoice = {
    id: 'inv_shop_b',
    shopId: shopB,
    invoiceNumber: 'INV-B1',
    invoiceDate: '2026-11-20',
    paymentMode: 'Cash',
    paymentStatus: 'PAID',
    invoiceStatus: 'FINALIZED',
    lineItems: [{
      productId: 'p_shared_like',
      productName: 'Rava 1kg',
      sku: 'RAV-1',
      uom: 'Kg',
      quantity: 300,
      unitSellingPrice: 60,
      discountPercent: 0,
      discountAmount: 0,
      gstPercent: 0,
      taxableAmount: 18000,
      taxAmount: 0,
      lineTotal: 18000
    }],
    subtotal: 18000,
    totalDiscount: 0,
    taxableAmount: 18000,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 0,
    totalTax: 0,
    additionalCharges: 0,
    roundOff: 0,
    grandTotal: 18000,
    amountPaid: 18000,
    balanceDue: 0,
    createdAt: '2026-11-20T00:00:00.000Z',
    finalizedAt: '2026-11-20T00:00:00.000Z'
  };

  const shopBSalesRecord: SalesRecord = {
    salesRecordId: 'sr_b',
    shopId: shopB,
    importId: 'imp_b',
    productId: 'p_shared_like',
    productName: 'Rava 1kg',
    quantitySold: 200,
    unit: 'Kg',
    saleDate: '2026-11-20',
    sourceRowNumber: 1,
    createdAt: '2026-11-20T00:00:00.000Z',
    createdBy: 'u_b'
  };

  const recsA = ReorderCalculationEngine.calculateRecommendations(
    [prodA, prodB],
    stocks,
    [shopBSalesRecord],
    [],
    [],
    [],
    15,
    shopA,
    [],
    [],
    { salesInvoices: [shopBInvoice], observationWindowDays: 30 }
  );

  assert.equal(recsA.length, 1);
  assert.equal(recsA[0].productId, 'p_shared_like');
  assert.equal(recsA[0].currentStock, 5);
  assert.equal(recsA[0].totalSold, 0);
  assert.equal(recsA[0].ads, 0);
  assert.equal(recsA[0].recommendedQty, 5); // solely from Shop A's threshold 10 - 5
});

runTest('Phase 3 (11): Full replenishment formula integrates ADS, observationWindowDays, targetCoverageDays, leadTimeDays, safetyStock, packSize, and MOQ', () => {
  const shopId = 'shop_ph3_formula';
  const sup: Supplier = {
    supplierId: 'sup_formula',
    shopId,
    supplierName: 'Deccan Agro',
    phone: '9999988888',
    isActive: true,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z'
  };
  const prod = makeProduct({
    id: 'p_formula',
    shopId,
    name: 'Poha 1kg',
    sku: 'POH-1',
    reorderLevel: 10,
    safetyStock: 6,
    purchasePrice: 60
  } as any);

  const mapping: SupplierProductMapping = {
    mappingId: 'map_formula',
    shopId,
    supplierId: 'sup_formula',
    productId: 'p_formula',
    purchasePrice: 55,
    packSize: 10,
    minimumOrderQuantity: 60,
    leadTimeDays: 5,
    isPreferred: true,
    isActive: true,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z'
  };

  const stock: Stock = {
    id: getCanonicalStockDocId(shopId, 'p_formula'),
    shopId,
    productId: 'p_formula',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: 10,
    reservedStock: 0,
    availableStock: 10,
    unitCost: 55,
    lastUpdated: '2026-11-28T00:00:00.000Z'
  } as any;

  const openPo: PurchaseOrder = {
    id: 'po_form',
    shopId,
    poNumber: 'PO-F1',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    vendorId: 'sup_formula',
    status: 'APPROVED',
    items: [{ productId: 'p_formula', quantityOrdered: 5, quantityReceived: 0, unitPrice: 55, gstPercent: 0, discountPercent: 0 }],
    totalAmount: 275,
    taxPercent: 0,
    discountAmount: 0,
    freightAmount: 0,
    otherCharges: 0,
    createdAt: '2026-11-25T00:00:00.000Z'
  };

  const invoice: SalesInvoice = {
    id: 'inv_form',
    shopId,
    invoiceNumber: 'INV-F1',
    invoiceDate: '2026-11-20',
    paymentMode: 'UPI',
    paymentStatus: 'PAID',
    invoiceStatus: 'FINALIZED',
    lineItems: [{
      productId: 'p_formula',
      productName: 'Poha 1kg',
      sku: 'POH-1',
      uom: 'Kg',
      quantity: 60,
      unitSellingPrice: 75,
      discountPercent: 0,
      discountAmount: 0,
      gstPercent: 0,
      taxableAmount: 4500,
      taxAmount: 0,
      lineTotal: 4500
    }],
    subtotal: 4500,
    totalDiscount: 0,
    taxableAmount: 4500,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 0,
    totalTax: 0,
    additionalCharges: 0,
    roundOff: 0,
    grandTotal: 4500,
    amountPaid: 4500,
    balanceDue: 0,
    createdAt: '2026-11-20T00:00:00.000Z',
    finalizedAt: '2026-11-20T00:00:00.000Z'
  };

  // ADS = 60 / 30 = 2/day
  // leadTimeDays = 5 => leadTimeDemand = ceil(2 * 5) = 10
  // safetyStock = 6, reorderThreshold = 10 => thresholdTarget = 16, reorderPoint = 16 + 10 = 26
  // targetCoverageDays = 15 => velocityTarget = ceil(2 * (15 + 5)) + 6 = 46 => targetStock = max(46, 16) = 46
  // effectiveStock = 10 + 5 = 15 <= reorderPoint (26) => status = NEEDS_REORDER
  // rawNeeded = 46 - 15 = 31 => packSize 10 -> 40, MOQ 60 -> 60
  const recs = ReorderCalculationEngine.calculateRecommendations(
    [prod],
    [stock],
    [],
    [mapping],
    [sup],
    [openPo],
    15,
    shopId,
    [],
    [],
    { salesInvoices: [invoice], observationWindowDays: 30 }
  );

  const rec = recs[0];
  assert.equal(rec.ads, 2);
  assert.equal(rec.leadTimeDays, 5);
  assert.equal(rec.leadTimeDemand, 10);
  assert.equal(rec.safetyStock, 6);
  assert.equal(rec.reorderPoint, 26);
  assert.equal(rec.targetStock, 46);
  assert.equal(rec.effectiveStock, 15);
  assert.equal(rec.rawNeeded, 31);
  assert.equal(rec.recommendedQty, 60);
  assert.equal(rec.estimatedCost, 60 * 55);
  assert.equal(rec.status, 'NEEDS_REORDER');
});

// =========================================================================
// PHASE 4 REGRESSION SUITE: SUPPLIER-PRODUCT MAPPING & REORDER INTEGRATION
// =========================================================================

runTest('Phase 4 (1): Creating valid supplier-product mapping with and without optional attributes', () => {
  const shopId = 'shop_ph4_create';
  const owner = { uid: 'u_owner', role: 'OWNER', shopId };
  const sup: Supplier = {
    supplierId: 'sup_shree',
    shopId,
    supplierName: 'Shree Agency',
    phone: '9876543210',
    isActive: true,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z'
  };
  const prodFull = makeProduct({ id: 'p_full', shopId, name: 'Tata Salt 1kg', sku: 'SALT-1', purchasePrice: 22 });
  const prodMin = makeProduct({ id: 'p_min', shopId, name: 'Loose Rice', sku: 'RICE-L', purchasePrice: undefined as any, unitPrice: 60 });

  const step1 = applySupplierMappingInMemory(
    [],
    shopId,
    {
      supplierId: 'sup_shree',
      productId: 'p_full',
      supplierProductCode: 'SA-SALT-1',
      purchasePrice: 21.5,
      packSize: 10,
      minimumOrderQuantity: 20,
      leadTimeDays: 3,
      isPreferred: true
    },
    owner,
    { suppliers: [sup], products: [prodFull, prodMin], mappingId: 'map_full', now: '2026-12-01T00:00:00.000Z' }
  );

  assert.equal(step1.mapping.purchasePrice, 21.5);
  assert.equal(step1.mapping.packSize, 10);
  assert.equal(step1.mapping.minimumOrderQuantity, 20);
  assert.equal(step1.mapping.leadTimeDays, 3);
  assert.equal(step1.mapping.isPreferred, true);
  assert.equal(step1.mapping.isActive, true);

  const step2 = applySupplierMappingInMemory(
    step1.nextMappings,
    shopId,
    {
      supplierId: 'sup_shree',
      productId: 'p_min',
      packSize: 1,
      purchasePrice: '',
      minimumOrderQuantity: '',
      leadTimeDays: '',
      isPreferred: true
    },
    owner,
    { suppliers: [sup], products: [prodFull, prodMin], mappingId: 'map_min', now: '2026-12-01T00:00:00.000Z' }
  );

  assert.equal(step2.mapping.purchasePrice, null);
  assert.equal(step2.mapping.minimumOrderQuantity, null);
  assert.equal(step2.mapping.leadTimeDays, null);
  assert.equal(step2.nextMappings.length, 2);

  const summary = getSupplierMappingSummary(sup, step2.nextMappings, [prodFull, prodMin]);
  assert.equal(summary.totalMappedCount, 2);
  assert.equal(summary.preferredCount, 2);
});

runTest('Phase 4 (2): Duplicate active mapping prevention allows inactive coexistence and clean reactivation', () => {
  const shopId = 'shop_ph4_dup';
  const manager = { uid: 'u_mgr', role: 'MANAGER', shopId };
  const sup: Supplier = {
    supplierId: 'sup_1',
    shopId,
    supplierName: 'Shree Agency',
    phone: '9876543210',
    isActive: true,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z'
  };
  const prod = makeProduct({ id: 'p_1', shopId, name: 'Dal 1kg', sku: 'DAL-1' });

  const { nextMappings } = applySupplierMappingInMemory(
    [],
    shopId,
    { supplierId: 'sup_1', productId: 'p_1', packSize: 5, purchasePrice: 110, isPreferred: true },
    manager,
    { suppliers: [sup], products: [prod], mappingId: 'map_a' }
  );

  assert.equal(hasDuplicateActiveMapping(nextMappings, shopId, 'sup_1', 'p_1'), true);
  assert.throws(
    () =>
      applySupplierMappingInMemory(
        nextMappings,
        shopId,
        { supplierId: 'sup_1', productId: 'p_1', packSize: 10, purchasePrice: 108 },
        manager,
        { suppliers: [sup], products: [prod], mappingId: 'map_b' }
      ),
    /An active mapping for this supplier and product already exists/
  );

  // Deactivate map_a -> another active mapping can now be created cleanly
  const deactivated = nextMappings.map(m => ({ ...m, isActive: false, isPreferred: false }));
  const recreated = applySupplierMappingInMemory(
    deactivated,
    shopId,
    { supplierId: 'sup_1', productId: 'p_1', packSize: 10, purchasePrice: 108, isPreferred: true },
    manager,
    { suppliers: [sup], products: [prod], mappingId: 'map_c' }
  );
  assert.equal(recreated.mapping.isActive, true);
  assert.equal(recreated.mapping.mappingId, 'map_c');
});

runTest('Phase 4 (3): Cross-shop access denial and unauthorized STAFF role denial', () => {
  const shopA = 'shop_ph4_A';
  const shopB = 'shop_ph4_B';
  const ownerA = { uid: 'u_owner_a', role: 'OWNER', shopId: shopA };
  const staffA = { uid: 'u_staff_a', role: 'STAFF', shopId: shopA };

  const supB: Supplier = {
    supplierId: 'sup_b',
    shopId: shopB,
    supplierName: 'Beta Wholesale',
    phone: '9000000001',
    isActive: true,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z'
  };
  const prodA = makeProduct({ id: 'p_a', shopId: shopA, name: 'Ghee 500ml', sku: 'GH-500' });

  assert.throws(
    () => assertAuthorizedMappingAccess(shopA, staffA),
    /Only authorized Owners or Managers/
  );

  assert.throws(
    () =>
      applySupplierMappingInMemory(
        [],
        shopA,
        { supplierId: 'sup_b', productId: 'p_a', packSize: 1 },
        ownerA,
        { suppliers: [supB], products: [prodA] }
      ),
    /Cross-shop access denied/
  );

  assert.throws(
    () =>
      applySupplierMappingInMemory(
        [],
        shopB,
        { supplierId: 'sup_b', productId: 'p_a', packSize: 1 },
        ownerA,
        { suppliers: [supB], products: [prodA] }
      ),
    /Cross-shop access denied/
  );
});

runTest('Phase 4 (4): Multiple suppliers per product allowed while enforcing single preferred supplier per product and shop', () => {
  const shopA = 'shop_ph4_pref_A';
  const shopB = 'shop_ph4_pref_B';
  const ownerA = { uid: 'u_a', role: 'OWNER', shopId: shopA };
  const ownerB = { uid: 'u_b', role: 'OWNER', shopId: shopB };

  const sup1: Supplier = { supplierId: 'sup_1', shopId: shopA, supplierName: 'Shree Agency', phone: '9111', isActive: true, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' };
  const sup2: Supplier = { supplierId: 'sup_2', shopId: shopA, supplierName: 'Metro Traders', phone: '9222', isActive: true, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' };
  const supB: Supplier = { supplierId: 'sup_b', shopId: shopB, supplierName: 'Other Shop Agency', phone: '9333', isActive: true, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' };

  const prodA = makeProduct({ id: 'prod_common', shopId: shopA, name: 'Sugar 1kg', sku: 'SUG-1' });
  const prodB = makeProduct({ id: 'prod_common', shopId: shopB, name: 'Sugar 1kg B', sku: 'SUG-1' });

  let allMappings: SupplierProductMapping[] = [];

  // Map Shop B's product first as preferred
  allMappings = applySupplierMappingInMemory(
    allMappings,
    shopB,
    { supplierId: 'sup_b', productId: 'prod_common', packSize: 1, purchasePrice: 44, isPreferred: true },
    ownerB,
    { suppliers: [supB], products: [prodB], mappingId: 'map_b1' }
  ).nextMappings;

  // Map Shop A supplier 1 as preferred
  allMappings = applySupplierMappingInMemory(
    allMappings,
    shopA,
    { supplierId: 'sup_1', productId: 'prod_common', packSize: 1, purchasePrice: 42, isPreferred: true },
    ownerA,
    { suppliers: [sup1, sup2], products: [prodA], mappingId: 'map_a1' }
  ).nextMappings;

  // Map Shop A supplier 2 as preferred -> clears map_a1.isPreferred, leaves map_b1.isPreferred intact
  allMappings = applySupplierMappingInMemory(
    allMappings,
    shopA,
    { supplierId: 'sup_2', productId: 'prod_common', packSize: 5, purchasePrice: 40, isPreferred: true },
    ownerA,
    { suppliers: [sup1, sup2], products: [prodA], mappingId: 'map_a2' }
  ).nextMappings;

  const shopAPreferred = allMappings.filter(m => m.shopId === shopA && m.productId === 'prod_common' && m.isPreferred);
  assert.equal(shopAPreferred.length, 1);
  assert.equal(shopAPreferred[0].supplierId, 'sup_2');

  const shopBPreferred = allMappings.filter(m => m.shopId === shopB && m.productId === 'prod_common' && m.isPreferred);
  assert.equal(shopBPreferred.length, 1);
  assert.equal(shopBPreferred[0].supplierId, 'sup_b');

  // If Shop A has 2 active mappings and NEITHER is preferred, resolveProductSupplier must NOT pick an arbitrary supplier
  const noPreferredMappings = allMappings.map(m => (m.shopId === shopA ? { ...m, isPreferred: false } : m));
  const resolvedNoPref = resolveProductSupplier(prodA, noPreferredMappings, [sup1, sup2]);
  assert.equal(resolvedNoPref.mappedSupplierCount, 2);
  assert.equal(resolvedNoPref.preferredSupplier, null);
  assert.equal(resolvedNoPref.mappingSource, 'NONE');
});

runTest('Phase 4 (5): Missing MOQ, purchase cost, and lead time are not fabricated in mapping or reorder output', () => {
  const shopId = 'shop_ph4_missing';
  const sup: Supplier = { supplierId: 'sup_1', shopId, supplierName: 'Shree Agency', phone: '9111', isActive: true, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' };
  const prod = makeProduct({
    id: 'p_missing',
    shopId,
    name: 'Elaichi 100g',
    sku: 'ELA-100',
    reorderLevel: 10,
    purchasePrice: undefined as any,
    unitPrice: 250
  });
  const stock: Stock = {
    id: getCanonicalStockDocId(shopId, 'p_missing'),
    shopId,
    productId: 'p_missing',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: 0,
    reservedStock: 0,
    availableStock: 0,
    lastUpdated: '2026-12-01T00:00:00.000Z'
  } as any;

  const { mapping } = applySupplierMappingInMemory(
    [],
    shopId,
    {
      supplierId: 'sup_1',
      productId: 'p_missing',
      packSize: 2,
      purchasePrice: null,
      minimumOrderQuantity: null,
      leadTimeDays: null,
      isPreferred: true
    },
    { uid: 'u1', role: 'OWNER', shopId },
    { suppliers: [sup], products: [prod], mappingId: 'map_missing' }
  );

  const recs = ReorderCalculationEngine.calculateRecommendations(
    [prod],
    [stock],
    [],
    [mapping],
    [sup],
    [],
    15,
    shopId
  );

  const rec = recs[0];
  assert.equal(rec.preferredSupplier?.supplierId, 'sup_1');
  assert.equal(rec.purchaseCostConfigured, false);
  assert.equal(rec.moqConfigured, false);
  assert.equal(rec.leadTimeConfigured, false);
  assert.equal(rec.moq, 0);
  assert.equal(rec.leadTimeDays, 0);
  assert.equal(rec.packSize, 2);
  assert.equal(rec.recommendedQty, 10);
});

runTest('Phase 4 (6): Deactivated supplier and deactivated mapping are excluded from summary, resolution, and reorder', () => {
  const shopId = 'shop_ph4_deact';
  const inactiveSup: Supplier = {
    supplierId: 'sup_inact',
    shopId,
    supplierName: 'Deactivated Agency',
    phone: '9000',
    isActive: false,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z'
  };
  const activeSup: Supplier = {
    supplierId: 'sup_act',
    shopId,
    supplierName: 'Active Agency',
    phone: '9111',
    isActive: true,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z'
  };
  const prod = makeProduct({ id: 'p_deact', shopId, name: 'Besan 1kg', sku: 'BES-1', reorderLevel: 10, purchasePrice: 80 });
  const stock: Stock = {
    id: getCanonicalStockDocId(shopId, 'p_deact'),
    shopId,
    productId: 'p_deact',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: 2,
    reservedStock: 0,
    availableStock: 2,
    lastUpdated: '2026-12-01T00:00:00.000Z'
  } as any;

  const mappings: SupplierProductMapping[] = [
    {
      mappingId: 'm_inact_sup',
      shopId,
      supplierId: 'sup_inact',
      productId: 'p_deact',
      purchasePrice: 70,
      packSize: 1,
      minimumOrderQuantity: 5,
      leadTimeDays: 2,
      isPreferred: true,
      isActive: true,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z'
    },
    {
      mappingId: 'm_deact_map',
      shopId,
      supplierId: 'sup_act',
      productId: 'p_deact',
      purchasePrice: 75,
      packSize: 1,
      minimumOrderQuantity: 5,
      leadTimeDays: 2,
      isPreferred: true,
      isActive: false,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z'
    }
  ];

  const inactiveSupSummary = getSupplierMappingSummary(inactiveSup, mappings, [prod]);
  assert.equal(inactiveSupSummary.totalMappedCount, 0);

  const activeSupSummary = getSupplierMappingSummary(activeSup, mappings, [prod]);
  assert.equal(activeSupSummary.explicitMappings.length, 0);
  assert.equal(activeSupSummary.inactiveMappings.length, 1);

  const recs = ReorderCalculationEngine.calculateRecommendations(
    [prod],
    [stock],
    [],
    mappings,
    [inactiveSup, activeSup],
    [],
    15,
    shopId
  );
  assert.equal(recs[0].preferredSupplier, null);
  assert.equal(recs[0].mappingSource, 'NONE');
  assert.equal(recs[0].recommendedQty, 8);
});

runTest('Phase 4 (7 & 8): Supplier-wise PO grouping partitions eligible preferred suppliers and excludes unmapped/inactive/cross-shop with reasons', () => {
  const shopId = 'shop_ph4_po';
  const sup1: Supplier = { supplierId: 'sup_1', shopId, supplierName: 'Shree Agency', phone: '9111', isActive: true, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' };
  const sup2: Supplier = { supplierId: 'sup_2', shopId, supplierName: 'Metro Traders', phone: '9222', isActive: true, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' };
  const supDead: Supplier = { supplierId: 'sup_dead', shopId, supplierName: 'Closed Agency', phone: '9333', isActive: false, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' };

  const p1 = makeProduct({ id: 'p1', shopId, name: 'Atta 5kg', sku: 'AT-5', reorderLevel: 10, purchasePrice: 200 });
  const p2 = makeProduct({ id: 'p2', shopId, name: 'Salt 1kg', sku: 'SL-1', reorderLevel: 10, purchasePrice: 20 });
  const p3 = makeProduct({ id: 'p3', shopId, name: 'Oil 1L', sku: 'OL-1', reorderLevel: 10, purchasePrice: 130 });
  const pUnmapped = makeProduct({ id: 'p4', shopId, name: 'Unmapped Item', sku: 'UN-1', reorderLevel: 10, purchasePrice: 50 });

  const mappings: SupplierProductMapping[] = [
    { mappingId: 'm1', shopId, supplierId: 'sup_1', productId: 'p1', purchasePrice: 200, packSize: 1, minimumOrderQuantity: null, leadTimeDays: null, isPreferred: true, isActive: true, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' },
    { mappingId: 'm2', shopId, supplierId: 'sup_1', productId: 'p2', purchasePrice: 20, packSize: 1, minimumOrderQuantity: null, leadTimeDays: null, isPreferred: true, isActive: true, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' },
    { mappingId: 'm3', shopId, supplierId: 'sup_2', productId: 'p3', purchasePrice: 130, packSize: 1, minimumOrderQuantity: null, leadTimeDays: null, isPreferred: true, isActive: true, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' }
  ];

  // Reorder engine keeps unmapped item visible with NEEDS_REORDER while preferredSupplier is null
  const recs = ReorderCalculationEngine.calculateRecommendations(
    [p1, p2, p3, pUnmapped],
    [],
    [],
    mappings,
    [sup1, sup2, supDead],
    [],
    15,
    shopId
  );
  const unmappedRec = recs.find(r => r.productId === 'p4')!;
  assert.equal(unmappedRec.status, 'NEEDS_REORDER');
  assert.equal(unmappedRec.preferredSupplier, null);
  assert.match(unmappedRec.explanation, /excluded from PO grouping/i);

  const approvals: ReorderApprovalRecord[] = [
    { approvalId: 'a1', shopId, productId: 'p1', productName: 'Atta 5kg', supplierId: 'sup_1', supplierName: 'Shree Agency', recommendedQty: 10, purchasePrice: 200, estimatedCost: 2000, status: 'APPROVED', createdAt: '2026-12-01T00:00:00.000Z', createdBy: 'u1' },
    { approvalId: 'a2', shopId, productId: 'p2', productName: 'Salt 1kg', supplierId: 'sup_1', supplierName: 'Shree Agency', recommendedQty: 10, purchasePrice: 20, estimatedCost: 200, status: 'PENDING_APPROVAL', createdAt: '2026-12-01T00:00:00.000Z', createdBy: 'u1' },
    { approvalId: 'a3', shopId, productId: 'p3', productName: 'Oil 1L', supplierId: 'sup_2', supplierName: 'Metro Traders', recommendedQty: 10, purchasePrice: 130, estimatedCost: 1300, status: 'APPROVED', createdAt: '2026-12-01T00:00:00.000Z', createdBy: 'u1' },
    { approvalId: 'a_unmapped', shopId, productId: 'p4', productName: 'Unmapped Item', supplierId: '', supplierName: '', recommendedQty: 10, purchasePrice: 50, estimatedCost: 500, status: 'APPROVED', createdAt: '2026-12-01T00:00:00.000Z', createdBy: 'u1' },
    { approvalId: 'a_dead', shopId, productId: 'p1', productName: 'Atta 5kg', supplierId: 'sup_dead', supplierName: 'Closed Agency', recommendedQty: 5, purchasePrice: 200, estimatedCost: 1000, status: 'APPROVED', createdAt: '2026-12-01T00:00:00.000Z', createdBy: 'u1' }
  ];

  const partitioned = partitionApprovalsForSupplierPOs(
    approvals.map(a => a.approvalId),
    approvals,
    { shopId, suppliers: [sup1, sup2, supDead], mappings, products: [p1, p2, p3, pUnmapped] }
  );

  assert.equal(Object.keys(partitioned.groupedBySupplier).length, 2);
  assert.equal(partitioned.groupedBySupplier['sup_1'].approvals.length, 2);
  assert.equal(partitioned.groupedBySupplier['sup_1'].totalEstimatedCost, 2200);
  assert.equal(partitioned.groupedBySupplier['sup_2'].approvals.length, 1);
  assert.equal(partitioned.excluded.length, 2);
  assert.ok(partitioned.excluded.some(e => e.approvalId === 'a_unmapped'));
  assert.ok(partitioned.excluded.some(e => e.approvalId === 'a_dead'));
});

runTest('Phase 4 (9): ADS display precision shows small non-zero velocities clearly (>= 2 decimals)', () => {
  assert.equal(formatAdsDisplay(1 / 30), '0.03');
  assert.equal(formatAdsDisplay(1 / 90), '0.01');
  assert.equal(formatAdsDisplay(1 / 300), '0.003');
  assert.equal(formatAdsDisplay(0), '0.00');
  assert.equal(formatAdsDisplay(2.5), '2.50');

  const shopId = 'shop_ph4_ads';
  const prod = makeProduct({ id: 'p_slow', shopId, name: 'Cloves 50g', sku: 'CLV-50', reorderLevel: 10, purchasePrice: 80 });
  const stock: Stock = {
    id: getCanonicalStockDocId(shopId, 'p_slow'),
    shopId,
    productId: 'p_slow',
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    physicalStock: 3,
    reservedStock: 0,
    availableStock: 3,
    lastUpdated: '2026-12-01T00:00:00.000Z'
  } as any;
  const inv: SalesInvoice = {
    id: 'inv_slow',
    shopId,
    invoiceNumber: 'INV-SLOW-1',
    invoiceDate: '2026-11-20',
    paymentMode: 'Cash',
    paymentStatus: 'PAID',
    invoiceStatus: 'FINALIZED',
    lineItems: [{
      productId: 'p_slow',
      productName: 'Cloves 50g',
      sku: 'CLV-50',
      uom: 'Pack',
      quantity: 1,
      unitSellingPrice: 100,
      discountPercent: 0,
      discountAmount: 0,
      gstPercent: 0,
      taxableAmount: 100,
      taxAmount: 0,
      lineTotal: 100
    }],
    subtotal: 100,
    totalDiscount: 0,
    taxableAmount: 100,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 0,
    totalTax: 0,
    additionalCharges: 0,
    roundOff: 0,
    grandTotal: 100,
    amountPaid: 100,
    balanceDue: 0,
    createdAt: '2026-11-20T00:00:00.000Z',
    finalizedAt: '2026-11-20T00:00:00.000Z'
  };

  const recs = ReorderCalculationEngine.calculateRecommendations(
    [prod],
    [stock],
    [],
    [],
    [],
    [],
    15,
    shopId,
    [],
    [],
    { salesInvoices: [inv], observationWindowDays: 30 }
  );

  assert.equal(formatAdsDisplay(recs[0].ads), '0.03');
  assert.match(recs[0].explanation, /ADS 0\.03 units\/day/);
});

console.log('====================================================');
console.log(`Test Execution Summary: Passed=${passedTests}, Failed=${failedTests}`);
console.log('====================================================');

if (failedTests > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
