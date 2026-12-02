import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { Supplier, SupplierProductMapping, Product } from '../types';
import { SupplierService } from '../services/store';
import {
  assertAuthorizedMappingAccess,
  getSupplierMappingSummary,
  isSupplierActive
} from '../services/reorderEngine';
import { filterTenantScoped } from '../utils/inventory';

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
        .catch(err => {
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

const SHOP_A = 'shop_shree_1';
const SHOP_B = 'shop_other_2';

const PRODUCTS: Product[] = [
  {
    id: 'prod_atta',
    shopId: SHOP_A,
    sku: 'ATTA-10',
    name: 'Whole Wheat Atta 10kg',
    category: 'Staples',
    subcategory: 'Flour',
    uom: 'bag',
    minStockLevel: 5,
    description: 'Flour bag',
    unitPrice: 360,
    purchasePrice: 360
  }
];

const SUPPLIERS: Supplier[] = [
  {
    supplierId: 'sup_shree',
    docId: 'doc_shree_firestore',
    shopId: SHOP_A,
    supplierName: 'Shree Agency',
    phone: '9876543210',
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    supplierId: 'sup_balaji',
    docId: 'sup_balaji',
    shopId: SHOP_A,
    supplierName: 'Balaji Traders',
    phone: '9811112222',
    isActive: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z'
  },
  {
    supplierId: 'sup_other',
    shopId: SHOP_B,
    supplierName: 'Foreign Supplier',
    phone: '9000000000',
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
];

const MAPPINGS: SupplierProductMapping[] = [
  {
    mappingId: 'map_shree_1',
    shopId: SHOP_A,
    supplierId: 'sup_shree',
    productId: 'prod_atta',
    purchasePrice: 360,
    packSize: 1,
    minimumOrderQuantity: 5,
    leadTimeDays: 2,
    isPreferred: true,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
];

async function runTests() {
  console.log('====================================================');
  console.log('Supplier Deactivate / Activate Lifecycle QA Suite');
  console.log('====================================================');

  it('1. SuppliersPage replaces blocked window.confirm with AlertDialog confirmation and supports Activate/Deactivate with loading guards', () => {
    const pageSrc = fs.readFileSync(path.resolve('src/pages/SuppliersPage.tsx'), 'utf8');

    assert.ok(pageSrc.includes('AlertDialog'), 'SuppliersPage must use AlertDialog confirmation modal');
    assert.ok(!pageSrc.includes("confirm('Are you sure you want to deactivate this supplier"), 'Blocked native confirm() must be removed from supplier deactivation');
    assert.ok(pageSrc.includes('Are you sure you want to deactivate ${pendingStatusAction?.supplier.supplierName}?'), 'Must display supplier-specific deactivation confirmation text');
    assert.ok(pageSrc.includes('requestSupplierStatusChange(selectedSupplierForDetails, false)'), 'Deactivate button must trigger confirmation for deactivation');
    assert.ok(pageSrc.includes('requestSupplierStatusChange(selectedSupplierForDetails, true)'), 'Activate button must trigger confirmation for reactivation');
    assert.ok(pageSrc.includes('disabled={isUpdatingSupplierStatus}'), 'Buttons must disable while Firestore update executes');
    assert.ok(pageSrc.includes('!shop?.id') || !pageSrc.includes('(shop as any)?.id'), 'SuppliersPage must read shop?.shopId cleanly');
  });

  it('2. SupplierService enforces docId fallback resolution, tenant scope, duplicate protection, and non-destructive updateDoc', () => {
    const storeSrc = fs.readFileSync(path.resolve('src/services/store.ts'), 'utf8');
    assert.ok(storeSrc.includes('resolveSupplierDocumentSnapshot'), 'Must resolve supplier document by docId or scoped supplierId');
    assert.ok(storeSrc.includes("where('supplierId', '==', cleanSupplierId)"), 'Must support fallback lookup when Firestore docId differs from supplierId');
    assert.ok(storeSrc.includes('if (currentlyActive === isActive)'), 'Must prevent duplicate status updates cleanly');
    assert.ok(storeSrc.includes('isActive,\n        updatedAt: now,\n        updatedBy: actorId'), 'Must update canonical isActive field in place');
    assert.ok(storeSrc.includes('Cross-shop access denied: supplier belongs to another shop.'), 'Must block cross-shop supplier status changes');
  });

  it('3. SupplierService.subscribe returns empty list synchronously for empty or whitespace shopId', () => {
    let emitted: Supplier[] | null = null;
    const unsub = SupplierService.subscribe('   ', (list) => {
      emitted = list;
    });
    assert.deepStrictEqual(emitted, []);
    unsub();
  });

  it('4. Deactivating Shree Agency moves it from ACTIVE to INACTIVE, keeps it in ALL, and preserves mapped products', () => {
    const scoped = filterTenantScoped(SUPPLIERS as any[], SHOP_A) as Supplier[];
    assert.strictEqual(scoped.length, 2, 'Cross-shop supplier must be excluded');

    // Before deactivation
    assert.deepStrictEqual(
      scoped.filter(isSupplierActive).map(s => s.supplierName),
      ['Shree Agency']
    );
    assert.deepStrictEqual(
      scoped.filter(s => !isSupplierActive(s)).map(s => s.supplierName),
      ['Balaji Traders']
    );

    // Simulate Firestore update: isActive: false
    const afterDeactivate = scoped.map(s =>
      s.supplierId === 'sup_shree' ? { ...s, isActive: false } : s
    );
    assert.deepStrictEqual(
      afterDeactivate.filter(isSupplierActive).map(s => s.supplierName),
      [],
      'Shree Agency must leave ACTIVE filter'
    );
    assert.deepStrictEqual(
      afterDeactivate.filter(s => !isSupplierActive(s)).map(s => s.supplierName),
      ['Shree Agency', 'Balaji Traders'],
      'Shree Agency must appear in INACTIVE filter'
    );
    assert.strictEqual(afterDeactivate.length, 2, 'Shree Agency must remain visible under ALL');

    // Product mappings preserved intact on inactive supplier (listed under inactiveMappings until reactivated)
    const inactiveShree = afterDeactivate.find(s => s.supplierId === 'sup_shree')!;
    const summary = getSupplierMappingSummary(inactiveShree, MAPPINGS, PRODUCTS);
    assert.strictEqual(summary.explicitMappings.length, 0, 'Deactivated supplier mappings must not be active for reorder');
    assert.strictEqual(summary.inactiveMappings.length, 1, 'Existing mapped products must remain preserved in inactiveMappings');

    // Simulate reactivation: isActive: true
    const afterActivate = afterDeactivate.map(s =>
      s.supplierId === 'sup_shree' ? { ...s, isActive: true } : s
    );
    assert.deepStrictEqual(
      afterActivate.filter(isSupplierActive).map(s => s.supplierName),
      ['Shree Agency'],
      'Reactivated Shree Agency must return to ACTIVE filter'
    );
    const activeSummary = getSupplierMappingSummary(afterActivate.find(s => s.supplierId === 'sup_shree')!, MAPPINGS, PRODUCTS);
    assert.strictEqual(activeSummary.explicitMappings.length, 1, 'Reactivated supplier mappings must restore immediately');
  });

  it('5. Enforces role and shop authorization for supplier status updates', () => {
    assert.throws(
      () => assertAuthorizedMappingAccess(SHOP_A, { uid: 'u1', role: 'STAFF', shopId: SHOP_A }),
      /Owners or Managers/
    );
    assert.throws(
      () => assertAuthorizedMappingAccess(SHOP_A, { uid: 'u2', role: 'OWNER', shopId: SHOP_B }),
      /Cross-shop access denied/
    );
    assert.doesNotThrow(() =>
      assertAuthorizedMappingAccess(SHOP_A, { uid: 'u3', role: 'OWNER', shopId: SHOP_A })
    );
  });

  console.log('\n====================================================');
  console.log(`Supplier Status Lifecycle Suite Complete: ${passed} passed, ${failed} failed`);
  console.log('====================================================');
  if (failed > 0) process.exit(1);
}

runTests();
