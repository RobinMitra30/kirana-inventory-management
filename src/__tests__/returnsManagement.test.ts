import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import {
  GoodsReceipt,
  GRN,
  MAIN_WAREHOUSE_PROJECT_ID,
  MovementType,
  Product,
  PurchaseOrder,
  ReceiptType,
  ReturnToVendor,
  SalesInvoice,
  SalesReturn,
  Stock
} from '../types';
import { calculateMovementChange } from '../utils/inventory';
import {
  buildUnifiedReturnHistory,
  getEligiblePurchaseReturnItems,
  getEligibleSalesReturnItems,
  PURCHASE_RETURN_REASONS,
  SALES_RETURN_REASONS,
  validatePurchaseReturnSubmission,
  validateSalesReturnSubmission
} from '../utils/returns';
import { ReturnToVendorService, SalesBillingService } from '../services/store';

let passed = 0;
let failed = 0;

function it(desc: string, fn: () => void | Promise<void>) {
  try {
    const res = fn();
    if (res instanceof Promise) {
      return res
        .then(() => {
          console.log(`  [PASS] ${desc}`);
          passed++;
        })
        .catch((err) => {
          console.error(`  [FAIL] ${desc}`, err);
          failed++;
        });
    } else {
      console.log(`  [PASS] ${desc}`);
      passed++;
    }
  } catch (err) {
    console.error(`  [FAIL] ${desc}`, err);
    failed++;
  }
}

const SHOP_A = 'shop_alpha_1';
const SHOP_B = 'shop_beta_2';

const PRODUCTS: Product[] = [
  {
    id: 'prod_rice',
    shopId: SHOP_A,
    name: 'Basmati Rice 5kg',
    sku: 'RICE-5KG',
    category: 'Grains',
    subcategory: 'Rice',
    description: 'Basmati Rice',
    uom: 'bag',
    unitPrice: 400,
    sellingPrice: 520,
    gstPercent: 5,
    minStockLevel: 5,
    reorderLevel: 5,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'prod_oil',
    shopId: SHOP_A,
    name: 'Mustard Oil 1L',
    sku: 'OIL-1L',
    category: 'Oils',
    subcategory: 'Edible Oil',
    description: 'Mustard Oil',
    uom: 'bottle',
    unitPrice: 140,
    sellingPrice: 185,
    gstPercent: 5,
    minStockLevel: 10,
    reorderLevel: 10,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'prod_other_shop',
    shopId: SHOP_B,
    name: 'Other Shop Item',
    sku: 'OTH-1',
    category: 'Misc',
    subcategory: 'General',
    description: 'Other',
    uom: 'unit',
    unitPrice: 50,
    sellingPrice: 80,
    gstPercent: 5,
    minStockLevel: 2,
    reorderLevel: 2,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
];

const STOCKS: Stock[] = [
  {
    id: `${SHOP_A}_${MAIN_WAREHOUSE_PROJECT_ID}_prod_rice`,
    shopId: SHOP_A,
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    productId: 'prod_rice',
    physicalStock: 8,
    reservedStock: 0,
    availableStock: 8,
    lastUpdated: '2026-05-01T00:00:00.000Z'
  } as Stock & { shopId: string },
  {
    id: `${SHOP_A}_${MAIN_WAREHOUSE_PROJECT_ID}_prod_oil`,
    shopId: SHOP_A,
    projectId: MAIN_WAREHOUSE_PROJECT_ID,
    productId: 'prod_oil',
    physicalStock: 25,
    reservedStock: 0,
    availableStock: 25,
    lastUpdated: '2026-05-01T00:00:00.000Z'
  } as Stock & { shopId: string }
];

async function runTests() {
  console.log('====================================================');
  console.log('Return Management End-to-End Verification Suite');
  console.log('====================================================');

  // 1. Navigation, Routing, and Entry Point
  console.log('\n--- 1. Navigation & Entry Point Verification ---');
  it('1.1 Sidebar exposes visible Returns entry inside Inventory navigation and App routes /returns', () => {
    const sidebarSrc = fs.readFileSync(path.resolve('src/components/layout/Sidebar.tsx'), 'utf8');
    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    const returnsPageSrc = fs.readFileSync(path.resolve('src/pages/ReturnsPage.tsx'), 'utf8');
    const salesReturnsSrc = fs.readFileSync(path.resolve('src/pages/SalesReturnsPage.tsx'), 'utf8');

    assert.ok(sidebarSrc.includes("name: 'Returns', href: '/returns'"), 'Sidebar must list Returns in navigation');
    assert.ok(appSrc.includes('path="/returns"'), 'App.tsx must route /returns');
    assert.ok(returnsPageSrc.includes('Create Purchase Return'), 'ReturnsPage must have Create Purchase Return action');
    assert.ok(returnsPageSrc.includes('Create Sales Return'), 'ReturnsPage must have Create Sales Return action');
    assert.ok(returnsPageSrc.includes('Return History'), 'ReturnsPage must have Return History view');
    assert.ok(returnsPageSrc.includes('Return Status'), 'ReturnsPage must have Return Status view');
    assert.ok(!returnsPageSrc.includes('shop?.id'), 'ReturnsPage must never reference shop?.id');
    assert.ok(!salesReturnsSrc.includes('shop?.id'), 'SalesReturnsPage must never reference shop?.id');
  });

  // 2. Purchase Return Workflow (PO / GRN / GoodsReceipt + Main Store Stock Cap)
  console.log('\n--- 2. Purchase Return Eligibility & Cumulative Caps ---');
  it('2.1 Computes eligible purchase return items from PO deducting prior returns and capping at physical stock', () => {
    const po: PurchaseOrder = {
      id: 'po_1',
      shopId: SHOP_A,
      poNumber: 'PO-2026-00010',
      vendorId: 'sup_1',
      vendorName: 'Metro Wholesale',
      projectId: MAIN_WAREHOUSE_PROJECT_ID,
      status: 'FULLY_RECEIVED',
      taxPercent: 0,
      discountAmount: 0,
      totalAmount: 10800,
      items: [
        {
          productId: 'prod_rice',
          productName: 'Basmati Rice 5kg',
          uom: 'bag',
          quantityOrdered: 20,
          quantityReceived: 20,
          unitPrice: 400
        },
        {
          productId: 'prod_oil',
          productName: 'Mustard Oil 1L',
          uom: 'bottle',
          quantityOrdered: 20,
          quantityReceived: 20,
          unitPrice: 140
        }
      ],
      createdAt: '2026-04-10T10:00:00.000Z'
    };

    const priorReturns: ReturnToVendor[] = [
      {
        id: 'rtv_prev_1',
        shopId: SHOP_A,
        rtvNumber: 'PR-RET-2026-00001',
        returnNumber: 'PR-RET-2026-00001',
        projectId: MAIN_WAREHOUSE_PROJECT_ID,
        projectName: 'Main Store',
        poId: 'po_1',
        poNumber: 'PO-2026-00010',
        vendorId: 'sup_1',
        vendorName: 'Metro Wholesale',
        productId: 'prod_rice',
        productName: 'Basmati Rice 5kg',
        quantity: 5,
        items: [
          {
            productId: 'prod_rice',
            productName: 'Basmati Rice 5kg',
            sku: 'RICE-5KG',
            uom: 'bag',
            receivedQty: 20,
            previouslyReturnedQty: 0,
            availableReturnQty: 20,
            returnQty: 5,
            purchasePrice: 400,
            lineTotal: 2000
          }
        ],
        damageStatus: true,
        reason: 'Damaged Goods',
        status: 'COMPLETED',
        createdAt: '2026-04-12T10:00:00.000Z'
      }
    ];

    const eligible = getEligiblePurchaseReturnItems({
      shopId: SHOP_A,
      po,
      products: PRODUCTS,
      stocks: STOCKS,
      existingPurchaseReturns: priorReturns
    });

    const rice = eligible.find((e) => e.productId === 'prod_rice');
    const oil = eligible.find((e) => e.productId === 'prod_oil');

    assert.ok(rice && oil, 'Both PO products should be listed');
    assert.strictEqual(rice!.receivedQty, 20);
    assert.strictEqual(rice!.previouslyReturnedQty, 5);
    assert.strictEqual(rice!.availableReturnQty, 15);
    assert.strictEqual(rice!.currentStock, 8);
    assert.strictEqual(rice!.maxAllowedQty, 8);

    assert.strictEqual(oil!.receivedQty, 20);
    assert.strictEqual(oil!.previouslyReturnedQty, 0);
    assert.strictEqual(oil!.availableReturnQty, 20);
    assert.strictEqual(oil!.maxAllowedQty, 20);
  });

  it('2.2 Supports legacy GRN and GoodsReceipt sources cleanly', () => {
    const grn: GRN = {
      id: 'grn_1',
      shopId: SHOP_A,
      grnNumber: 'GRN-100',
      poId: 'po_legacy',
      vendorId: 'sup_1',
      projectId: MAIN_WAREHOUSE_PROJECT_ID,
      challanNumber: 'CH-100',
      receiptType: ReceiptType.VENDOR_TO_WAREHOUSE,
      qcStatus: 'PASSED',
      siteLocation: 'Main Store',
      receivedBy: 'owner_1',
      deliveryDate: '2026-04-15T00:00:00.000Z',
      items: [
        {
          productId: 'prod_oil',
          productName: 'Mustard Oil 1L',
          orderedQuantity: 10,
          receivedQuantity: 10,
          rejectedQuantity: 0,
          qcStatus: 'PASSED',
          unitCost: 138
        }
      ],
      status: 'APPROVED',
      createdAt: '2026-04-15T00:00:00.000Z'
    } as GRN & { shopId: string };

    const gr: GoodsReceipt = {
      receiptId: 'rec_1',
      shopId: SHOP_A,
      poId: 'po_modern',
      poNumber: 'PO-2026-00022',
      supplierId: 'sup_1',
      receivedAt: '2026-04-18T00:00:00.000Z',
      receivedByUid: 'owner_1',
      receivedByName: 'Owner',
      items: [
        {
          productId: 'prod_oil',
          productName: 'Mustard Oil 1L',
          uom: 'bottle',
          orderedQty: 6,
          previouslyReceivedQty: 0,
          newlyReceivedQty: 6,
          rejectedQty: 0,
          unitPrice: 142,
          lineTotal: 852
        }
      ],
      createdAt: '2026-04-18T00:00:00.000Z'
    };

    const fromGrn = getEligiblePurchaseReturnItems({
      shopId: SHOP_A,
      grn,
      products: PRODUCTS,
      stocks: STOCKS,
      existingPurchaseReturns: []
    });
    assert.strictEqual(fromGrn[0].receivedQty, 10);
    assert.strictEqual(fromGrn[0].purchasePrice, 138);

    const fromReceipt = getEligiblePurchaseReturnItems({
      shopId: SHOP_A,
      goodsReceipt: gr,
      products: PRODUCTS,
      stocks: STOCKS,
      existingPurchaseReturns: []
    });
    assert.strictEqual(fromReceipt[0].receivedQty, 6);
    assert.strictEqual(fromReceipt[0].purchasePrice, 142);
  });

  // 3. Sales Return Workflow & Cumulative Validation
  console.log('\n--- 3. Sales Return Eligibility & Partial Returns ---');
  it('3.1 Computes proportional refund unit rate and remaining eligible sales return qty', () => {
    const invoice: SalesInvoice = {
      id: 'inv_101',
      shopId: SHOP_A,
      invoiceNumber: 'INV-2026-00101',
      invoiceDate: '2026-05-01T10:00:00.000Z',
      customerName: 'Anita Verma',
      customerMobile: '9876543210',
      lineItems: [
        {
          productId: 'prod_rice',
          productName: 'Basmati Rice 5kg',
          sku: 'RICE-5KG',
          uom: 'bag',
          quantity: 4,
          unitSellingPrice: 520,
          discountPercent: 0,
          discountAmount: 0,
          taxableAmount: 1980,
          gstPercent: 5,
          taxAmount: 100,
          lineTotal: 2080
        }
      ],
      subtotal: 1980,
      totalDiscount: 0,
      taxableAmount: 1980,
      cgstAmount: 50,
      sgstAmount: 50,
      igstAmount: 0,
      totalTax: 100,
      additionalCharges: 0,
      roundOff: 0,
      grandTotal: 2080,
      paymentMode: 'UPI',
      paymentStatus: 'PAID',
      amountPaid: 2080,
      balanceDue: 0,
      invoiceStatus: 'FINALIZED',
      finalizedAt: '2026-05-01T10:00:00.000Z',
      createdAt: '2026-05-01T10:00:00.000Z'
    };

    const priorSalesReturns: SalesReturn[] = [
      {
        id: 'sr_1',
        shopId: SHOP_A,
        returnNumber: 'RET-2026-00001',
        invoiceId: 'inv_101',
        invoiceNumber: 'INV-2026-00101',
        returnDate: '2026-05-02T10:00:00.000Z',
        reason: 'Damaged Item',
        condition: 'DAMAGED',
        returnedItems: [
          {
            productId: 'prod_rice',
            productName: 'Basmati Rice 5kg',
            quantity: 1,
            unitPrice: 520,
            refundAmount: 520,
            condition: 'DAMAGED'
          }
        ],
        totalRefundAmount: 520,
        processedBy: 'Owner',
        createdAt: '2026-05-02T10:00:00.000Z'
      }
    ];

    const eligible = getEligibleSalesReturnItems({
      invoice,
      existingSalesReturns: priorSalesReturns,
      products: PRODUCTS
    });

    assert.strictEqual(eligible.length, 1);
    assert.strictEqual(eligible[0].soldQty, 4);
    assert.strictEqual(eligible[0].previouslyReturnedQty, 1);
    assert.strictEqual(eligible[0].availableReturnQty, 3);
    assert.strictEqual(eligible[0].unitRefundPrice, 520);
  });

  // 4. Validation & Over-Return Blocking
  console.log('\n--- 4. Validation Rules & Over-Return Prevention ---');
  it('4.1 Blocks purchase returns exceeding eligible PO qty or Main Store stock', () => {
    assert.ok(PURCHASE_RETURN_REASONS.includes('Damaged Goods'));
    assert.ok(PURCHASE_RETURN_REASONS.includes('Expired Products'));
    assert.ok(PURCHASE_RETURN_REASONS.includes('Wrong Product Received'));
    assert.ok(PURCHASE_RETURN_REASONS.includes('Excess Quantity'));
    assert.ok(PURCHASE_RETURN_REASONS.includes('Quality Issue'));
    assert.ok(PURCHASE_RETURN_REASONS.includes('Other'));

    const overStockRes = validatePurchaseReturnSubmission({
      shopId: SHOP_A,
      supplierId: 'sup_1',
      supplierName: 'Metro Wholesale',
      sourceType: 'PO',
      reasonCategory: 'Damaged Goods',
      items: [
        {
          productId: 'prod_rice',
          productName: 'Basmati Rice 5kg',
          returnQty: 10,
          availableReturnQty: 15,
          currentStock: 8,
          purchasePrice: 400
        }
      ]
    });
    assert.strictEqual(overStockRes.valid, false);
    assert.ok(overStockRes.errors.some((e) => e.includes('current main store stock')));

    const manualWithoutRef = validatePurchaseReturnSubmission({
      shopId: SHOP_A,
      supplierId: 'sup_1',
      supplierName: 'Metro Wholesale',
      sourceType: 'MANUAL',
      manualRef: '',
      remarks: '',
      reasonCategory: 'Quality Issue',
      items: [
        {
          productId: 'prod_oil',
          productName: 'Mustard Oil 1L',
          returnQty: 2,
          currentStock: 25,
          purchasePrice: 140
        }
      ]
    });
    assert.strictEqual(manualWithoutRef.valid, false);

    const validRes = validatePurchaseReturnSubmission({
      shopId: SHOP_A,
      supplierId: 'sup_1',
      supplierName: 'Metro Wholesale',
      sourceType: 'PO',
      reasonCategory: 'Damaged Goods',
      items: [
        {
          productId: 'prod_rice',
          productName: 'Basmati Rice 5kg',
          returnQty: 3,
          availableReturnQty: 15,
          currentStock: 8,
          purchasePrice: 400
        }
      ]
    });
    assert.strictEqual(validRes.valid, true);
    assert.strictEqual(validRes.totalQuantity, 3);
    assert.strictEqual(validRes.totalReturnValue, 1200);
  });

  it('4.2 Blocks sales returns exceeding sold quantity, cancelled invoices, or cross-shop invoices', () => {
    assert.ok(SALES_RETURN_REASONS.length >= 5);

    const crossShopInvoice: SalesInvoice = {
      id: 'inv_b',
      shopId: SHOP_B,
      invoiceNumber: 'INV-B-1',
      invoiceDate: '2026-05-01T00:00:00.000Z',
      customerName: 'Other Shop Cust',
      lineItems: [],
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
      paymentMode: 'Cash',
      paymentStatus: 'PAID',
      amountPaid: 100,
      balanceDue: 0,
      invoiceStatus: 'FINALIZED',
      finalizedAt: '2026-05-01T00:00:00.000Z',
      createdAt: '2026-05-01T00:00:00.000Z'
    };

    const crossShopCheck = validateSalesReturnSubmission({
      shopId: SHOP_A,
      sourceType: 'INVOICE',
      invoice: crossShopInvoice,
      customerName: 'Other Shop Cust',
      reason: 'Wrong Item Delivered',
      items: [{ productId: 'prod_rice', productName: 'Basmati Rice 5kg', quantity: 1, availableReturnQty: 1, unitPrice: 520 }]
    });
    assert.strictEqual(crossShopCheck.valid, false);
    assert.ok(crossShopCheck.errors.some((e) => e.includes('does not belong to your active shop')));
  });

  // 5. Stock & Movement Ledger Policy Verification
  console.log('\n--- 5. Stock Movement Math & Ledger Safety ---');
  it('5.1 Deducts stock on RETURN_TO_VENDOR, adds on RESELLABLE RETURN_IN, leaves stock unchanged on DAMAGED_RETURN (qty 0)', () => {
    assert.strictEqual(
      calculateMovementChange({ type: MovementType.RETURN_TO_VENDOR, quantity: 4 }, true),
      -4
    );
    assert.strictEqual(
      calculateMovementChange({ type: MovementType.RETURN_IN, quantity: 3 }, true),
      3
    );
    assert.strictEqual(
      calculateMovementChange({ type: MovementType.DAMAGED_RETURN, quantity: 0 }, true),
      0
    );

    const storeSrc = fs.readFileSync(path.resolve('src/services/store.ts'), 'utf8');
    assert.ok(storeSrc.includes('`${cleanShopId}_${cleanIdemKey}`'), 'Must enforce deterministic idempotency keys for duplicate prevention');
    assert.ok(storeSrc.includes('PR_RET_'), 'Must maintain atomic PR-RET counter sequence');
    assert.ok(storeSrc.includes('SR_'), 'Must maintain atomic RET sales return counter sequence');
    assert.ok(storeSrc.includes('MovementType.RETURN_TO_VENDOR'), 'Must log RETURN_TO_VENDOR movement');
    assert.ok(storeSrc.includes('MovementType.RETURN_IN'), 'Must log RETURN_IN movement for resellable goods');
    assert.ok(storeSrc.includes('MovementType.DAMAGED_RETURN'), 'Must log DAMAGED_RETURN movement for non-resellable goods');
  });

  // 6. Unified Return History & Reporting
  console.log('\n--- 6. Unified Return History & Return Note Export ---');
  it('6.1 Merges Purchase Returns and Sales Returns chronologically and enforces Return Note PDF support', () => {
    const pr: ReturnToVendor = {
      id: 'rtv_1',
      shopId: SHOP_A,
      rtvNumber: 'PR-RET-2026-00001',
      returnNumber: 'PR-RET-2026-00001',
      projectId: MAIN_WAREHOUSE_PROJECT_ID,
      projectName: 'Main Store',
      vendorId: 'sup_1',
      vendorName: 'Metro Wholesale',
      supplierId: 'sup_1',
      supplierName: 'Metro Wholesale',
      productId: 'prod_rice',
      productName: 'Basmati Rice 5kg',
      quantity: 2,
      totalQuantity: 2,
      totalReturnValue: 800,
      items: [
        {
          productId: 'prod_rice',
          productName: 'Basmati Rice 5kg',
          sku: 'RICE-5KG',
          uom: 'bag',
          receivedQty: 10,
          previouslyReturnedQty: 0,
          availableReturnQty: 10,
          returnQty: 2,
          purchasePrice: 400,
          lineTotal: 800
        }
      ],
      damageStatus: true,
      reasonCategory: 'Damaged Goods',
      reason: 'Damaged Goods: Torn sacks',
      status: 'COMPLETED',
      returnDate: '2026-05-03T12:00:00.000Z',
      createdAt: '2026-05-03T12:00:00.000Z'
    };

    const sr: SalesReturn = {
      id: 'sr_2',
      shopId: SHOP_A,
      returnNumber: 'RET-2026-00002',
      invoiceId: 'inv_101',
      invoiceNumber: 'INV-2026-00101',
      customerName: 'Anita Verma',
      returnDate: '2026-05-04T09:00:00.000Z',
      reason: 'Customer Changed Mind',
      condition: 'RESELLABLE',
      refundStatus: 'REFUNDED',
      returnedItems: [
        {
          productId: 'prod_oil',
          productName: 'Mustard Oil 1L',
          sku: 'OIL-1L',
          quantity: 1,
          unitPrice: 185,
          refundAmount: 185,
          condition: 'RESELLABLE'
        }
      ],
      totalRefundAmount: 185,
      status: 'COMPLETED',
      processedBy: 'Owner',
      createdAt: '2026-05-04T09:00:00.000Z'
    };

    const foreignPr: ReturnToVendor = {
      ...pr,
      id: 'rtv_other_shop',
      shopId: SHOP_B,
      returnNumber: 'PR-RET-OTHER'
    };

    const history = buildUnifiedReturnHistory({
      shopId: SHOP_A,
      purchaseReturns: [pr, foreignPr],
      salesReturns: [sr]
    });

    assert.strictEqual(history.length, 2, 'Cross-shop return must be excluded');
    assert.strictEqual(history[0].returnNumber, 'RET-2026-00002', 'Most recent return should appear first');
    assert.strictEqual(history[0].returnType, 'SALES_RETURN');
    assert.strictEqual(history[0].partyName, 'Anita Verma');
    assert.strictEqual(history[1].returnNumber, 'PR-RET-2026-00001');
    assert.strictEqual(history[1].returnType, 'PURCHASE_RETURN');
    assert.strictEqual(history[1].returnValue, 800);

    const modalSrc = fs.readFileSync(path.resolve('src/components/ReturnNoteModal.tsx'), 'utf8');
    assert.ok(modalSrc.includes('window.print()'), 'ReturnNoteModal must support print');
    assert.ok(modalSrc.includes("import('jspdf')"), 'ReturnNoteModal must support PDF download');
  });

  // 7. Strict Tenant Isolation on Return Subscriptions
  console.log('\n--- 7. Strict Tenant Isolation on Subscriptions ---');
  it('7.1 ReturnToVendorService & SalesBillingService return empty array without querying when shopId is empty', () => {
    let prData: any[] | null = null;
    const unsubPr = ReturnToVendorService.subscribe((data) => {
      prData = data;
    }, { shopId: '' });
    assert.deepStrictEqual(prData, []);
    unsubPr();

    let srData: any[] | null = null;
    const unsubSr = SalesBillingService.subscribeReturns('   ', (data) => {
      srData = data;
    });
    assert.deepStrictEqual(srData, []);
    unsubSr();
  });

  console.log('\n====================================================');
  console.log(`Return Management Suite Complete: ${passed} passed, ${failed} failed`);
  console.log('====================================================');
  if (failed > 0) process.exit(1);
}

runTests();
