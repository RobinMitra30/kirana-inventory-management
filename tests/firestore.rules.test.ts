/**
 * Firebase Security Rules Emulator Test Suite for KiranaReorderAgent
 *
 * Verifies against the local Firebase Firestore Emulator (never touches production):
 *   1. Authentication & Tenant Isolation
 *      - Unauthenticated requests denied across collections
 *      - Cross-shop reads/writes denied (products, suppliers, POs, invoices, stocks, shops)
 *      - Cross-tenant /users and /shopMemberships enumeration blocked
 *      - Missing/empty shopId and unknown collection writes blocked
 *   2. Privilege Escalation Protection
 *      - Self role elevation (to ADMIN or OWNER) blocked
 *      - Self shopId hijacking blocked
 *      - Arbitrary fake OWNER shopMemberships creation & cross-user overwrite blocked
 *      - Owner assigning ADMIN role blocked; already-onboarded owner creating second shop blocked
 *      - Forging /users doc without valid atomic shop batch blocked
 *   3. Role-Based Access Control (RBAC)
 *      - OWNER & MANAGER allowed master/procurement writes in own shop
 *      - OWNER allowed team role/status management (STAFF <-> MANAGER, ACTIVE <-> INACTIVE); MANAGER denied
 *      - STAFF allowed POS & stock operations, denied procurement/master writes
 *      - INACTIVE user denied protected reads and writes
 *   4. Data Integrity & Immutability
 *      - Audit logs (auditLogs, audit_logs, auditLogEvents) are strictly append-only (create ok, update/delete denied)
 *      - Physical deletes (deleteDoc) denied across operational & master collections
 *      - Notifications restricted to recipient user and read-status-only updates
 *   5. Legitimate Workflows
 *      - Atomic shop onboarding batch (shops + users + shopMemberships) succeeds
 *      - POS checkout batch (salesInvoices + stocks + stockMovements + shopCounters) succeeds
 *      - Soft-delete (isDeleted: true) & PO/GRN/supplier management succeed for authorized roles
 *
 * Run locally:
 *   npx firebase emulators:exec --only firestore "npx tsx tests/firestore.rules.test.ts"
 */

import fs from 'fs';
import path from 'path';
import { strict as assert } from 'assert';
// @ts-ignore — optional emulator dependency; tests/ is excluded from tsconfig.json
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  query,
  where,
  writeBatch,
  setLogLevel,
} from 'firebase/firestore';

async function main() {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const appletConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const appletConfig = JSON.parse(fs.readFileSync(appletConfigPath, 'utf8'));

  // Suppress expected PERMISSION_DENIED gRPC console noise during assertFails checks
  setLogLevel('silent');

  // Use offline demo-* emulator project ID so production Firebase is never contacted
  const emulatorProjectId = 'demo-kirana-security-test';
  const testEnv = await initializeTestEnvironment({
    projectId: emulatorProjectId,
    firestore: {
      rules: fs.readFileSync(rulesPath, 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });

  console.log('====================================================================');
  console.log('KiranaReorderAgent — Firestore Emulator Security Verification Suite');
  console.log(`Emulator Project ID : ${emulatorProjectId} (offline local emulator only)`);
  console.log(`Configured App DB ID: ${appletConfig.firestoreDatabaseId}`);
  console.log(`Rules File          : ${rulesPath}`);
  console.log('====================================================================');

  let passed = 0;
  let failed = 0;

  async function runCase(label: string, fn: () => Promise<void>) {
    try {
      await fn();
      console.log(`  [PASS] ${label}`);
      passed++;
    } catch (err: any) {
      console.error(`  [FAIL] ${label}`);
      console.error(`         ${err?.stack || err?.message || err}`);
      failed++;
    }
  }

  try {
    // Seed baseline multi-tenant fixtures bypassing rules
    await testEnv.withSecurityRulesDisabled(async (ctx: any) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'shops', 'shop_a'), {
        shopId: 'shop_a',
        shopName: 'Shop A Kirana',
        ownerUid: 'owner_a',
        status: 'ACTIVE',
      });
      await setDoc(doc(db, 'shops', 'shop_b'), {
        shopId: 'shop_b',
        shopName: 'Shop B Kirana',
        ownerUid: 'owner_b',
        status: 'ACTIVE',
      });
      await setDoc(doc(db, 'users', 'owner_a'), {
        uid: 'owner_a',
        shopId: 'shop_a',
        role: 'OWNER',
        status: 'ACTIVE',
        name: 'Owner A',
      });
      await setDoc(doc(db, 'users', 'manager_a'), {
        uid: 'manager_a',
        shopId: 'shop_a',
        role: 'MANAGER',
        status: 'ACTIVE',
        name: 'Manager A',
      });
      await setDoc(doc(db, 'users', 'staff_a'), {
        uid: 'staff_a',
        shopId: 'shop_a',
        role: 'STAFF',
        status: 'ACTIVE',
        name: 'Staff A',
      });
      await setDoc(doc(db, 'users', 'inactive_a'), {
        uid: 'inactive_a',
        shopId: 'shop_a',
        role: 'STAFF',
        status: 'INACTIVE',
        name: 'Inactive Staff A',
      });
      await setDoc(doc(db, 'users', 'owner_b'), {
        uid: 'owner_b',
        shopId: 'shop_b',
        role: 'OWNER',
        status: 'ACTIVE',
        name: 'Owner B',
      });
      await setDoc(doc(db, 'products', 'prod_a1'), {
        shopId: 'shop_a',
        name: 'Sugar 1kg',
        status: 'ACTIVE',
        isDeleted: false,
      });
      await setDoc(doc(db, 'suppliers', 'sup_a1'), {
        supplierId: 'sup_a1',
        shopId: 'shop_a',
        supplierName: 'Shree Agency',
        isActive: true,
      });
      await setDoc(doc(db, 'purchaseOrders', 'po_a1'), {
        poId: 'po_a1',
        shopId: 'shop_a',
        status: 'DRAFT',
      });
      await setDoc(doc(db, 'stocks', 'stock_a1'), {
        shopId: 'shop_a',
        productId: 'prod_a1',
        currentStock: 50,
      });
      await setDoc(doc(db, 'shopCounters', 'shop_a_invoice'), {
        shopId: 'shop_a',
        seq: 1,
      });
      await setDoc(doc(db, 'salesInvoices', 'inv_seed_a1'), {
        shopId: 'shop_a',
        invoiceNumber: 'INV-0001',
        grandTotal: 100,
      });
      await setDoc(doc(db, 'auditLogs', 'audit_seed_a1'), {
        shopId: 'shop_a',
        action: 'SEED_EVENT',
      });
      await setDoc(doc(db, 'audit_logs', 'audit_us_seed_a1'), {
        shopId: 'shop_a',
        action: 'SEED_EVENT',
      });
      await setDoc(doc(db, 'auditLogEvents', 'audit_ev_seed_a1'), {
        shopId: 'shop_a',
        action: 'SEED_EVENT',
      });
      await setDoc(doc(db, 'notifications', 'notif_staff_a'), {
        shopId: 'shop_a',
        userId: 'staff_a',
        read: false,
        message: 'Shift started',
      });
      await setDoc(doc(db, 'shopMemberships', 'shop_b_owner_b'), {
        shopId: 'shop_b',
        uid: 'owner_b',
        role: 'OWNER',
        status: 'ACTIVE',
      });
    });

    const ownerACtx = testEnv.authenticatedContext('owner_a');
    const managerACtx = testEnv.authenticatedContext('manager_a');
    const staffACtx = testEnv.authenticatedContext('staff_a');
    const inactiveACtx = testEnv.authenticatedContext('inactive_a');
    const ownerBCtx = testEnv.authenticatedContext('owner_b');
    const onboardCtx = testEnv.authenticatedContext('new_user_c');
    const unauthCtx = testEnv.unauthenticatedContext();

    // -------------------------------------------------------------------------
    // 1. Authentication & Tenant Isolation
    // -------------------------------------------------------------------------
    await runCase('1.1 Unauthenticated reads and writes are denied across collections', async () => {
      await assertFails(getDoc(doc(unauthCtx.firestore(), 'products', 'prod_a1')));
      await assertFails(getDoc(doc(unauthCtx.firestore(), 'suppliers', 'sup_a1')));
      await assertFails(getDoc(doc(unauthCtx.firestore(), 'shops', 'shop_a')));
      await assertFails(getDoc(doc(unauthCtx.firestore(), 'users', 'owner_a')));
      await assertFails(
        setDoc(doc(unauthCtx.firestore(), 'products', 'unauth_prod'), {
          shopId: 'shop_a',
          name: 'Unauth Item',
        })
      );
      await assertFails(
        setDoc(doc(unauthCtx.firestore(), 'salesInvoices', 'unauth_inv'), {
          shopId: 'shop_a',
          grandTotal: 10,
        })
      );
    });

    await runCase('1.2 Cross-tenant reads and writes are denied across shops', async () => {
      await assertFails(getDoc(doc(ownerBCtx.firestore(), 'products', 'prod_a1')));
      await assertFails(getDoc(doc(ownerBCtx.firestore(), 'suppliers', 'sup_a1')));
      await assertFails(getDoc(doc(ownerBCtx.firestore(), 'purchaseOrders', 'po_a1')));
      await assertFails(getDoc(doc(ownerBCtx.firestore(), 'salesInvoices', 'inv_seed_a1')));
      await assertFails(getDoc(doc(ownerBCtx.firestore(), 'shops', 'shop_a')));
      await assertFails(
        updateDoc(doc(ownerBCtx.firestore(), 'products', 'prod_a1'), { name: 'Tampered' })
      );
      await assertFails(
        setDoc(doc(ownerBCtx.firestore(), 'products', 'cross_prod'), {
          shopId: 'shop_a',
          name: 'Injected Cross-Shop Product',
        })
      );
      await assertFails(
        getDocs(query(collection(ownerBCtx.firestore(), 'products'), where('shopId', '==', 'shop_a')))
      );
    });

    await runCase('1.3 Cross-tenant /users and /shopMemberships enumeration is blocked', async () => {
      await assertFails(getDocs(collection(ownerBCtx.firestore(), 'users')));
      await assertFails(getDocs(collection(ownerBCtx.firestore(), 'shopMemberships')));
      await assertFails(getDoc(doc(ownerBCtx.firestore(), 'users', 'staff_a')));
      await assertFails(getDoc(doc(ownerACtx.firestore(), 'shopMemberships', 'shop_b_owner_b')));
      await assertFails(
        getDocs(query(collection(ownerBCtx.firestore(), 'users'), where('shopId', '==', 'shop_a')))
      );
      await assertFails(
        getDocs(query(collection(ownerBCtx.firestore(), 'shopMemberships'), where('shopId', '==', 'shop_a')))
      );
      await assertSucceeds(getDoc(doc(ownerBCtx.firestore(), 'shopMemberships', 'shop_b_owner_b')));
      await assertSucceeds(
        getDocs(query(collection(ownerACtx.firestore(), 'users'), where('shopId', '==', 'shop_a')))
      );
    });

    await runCase('1.4 Missing/empty shopId documents and unknown collections are rejected', async () => {
      await assertFails(
        setDoc(doc(ownerACtx.firestore(), 'products', 'orphan_prod'), {
          name: 'Orphan Item',
        })
      );
      await assertFails(
        setDoc(doc(ownerACtx.firestore(), 'products', 'empty_shop_prod'), {
          shopId: '',
          name: 'Empty Shop Item',
        })
      );
      await assertFails(
        setDoc(doc(ownerACtx.firestore(), 'salesInvoices', 'empty_shop_inv'), {
          shopId: '',
          grandTotal: 100,
        })
      );
      await assertFails(
        setDoc(doc(ownerACtx.firestore(), 'arbitraryCollection', 'junk'), {
          shopId: 'shop_a',
          foo: 'bar',
        })
      );
    });

    // -------------------------------------------------------------------------
    // 2. Privilege Escalation Protection
    // -------------------------------------------------------------------------
    await runCase('2.1 Self privilege escalation (role -> ADMIN or OWNER) is blocked', async () => {
      await assertFails(updateDoc(doc(ownerACtx.firestore(), 'users', 'owner_a'), { role: 'ADMIN' }));
      await assertFails(updateDoc(doc(managerACtx.firestore(), 'users', 'manager_a'), { role: 'OWNER' }));
      await assertFails(updateDoc(doc(staffACtx.firestore(), 'users', 'staff_a'), { role: 'OWNER' }));
      await assertFails(updateDoc(doc(staffACtx.firestore(), 'users', 'staff_a'), { role: 'ADMIN' }));
    });

    await runCase('2.2 Self shopId hijacking is blocked while safe profile name update works', async () => {
      await assertFails(updateDoc(doc(ownerACtx.firestore(), 'users', 'owner_a'), { shopId: 'shop_b' }));
      await assertFails(updateDoc(doc(staffACtx.firestore(), 'users', 'staff_a'), { shopId: 'shop_b' }));
      await assertSucceeds(
        updateDoc(doc(staffACtx.firestore(), 'users', 'staff_a'), {
          name: 'Staff A Updated',
          updatedAt: new Date().toISOString(),
        })
      );
    });

    await runCase('2.3 Fake OWNER shopMemberships creation & cross-user overwrite blocked', async () => {
      await assertFails(
        setDoc(doc(ownerACtx.firestore(), 'shopMemberships', 'shop_b_owner_a'), {
          shopId: 'shop_b',
          uid: 'owner_a',
          role: 'OWNER',
          status: 'ACTIVE',
        })
      );
      await assertFails(
        setDoc(doc(staffACtx.firestore(), 'shopMemberships', 'shop_a_staff_a'), {
          shopId: 'shop_a',
          uid: 'staff_a',
          role: 'OWNER',
          status: 'ACTIVE',
        })
      );
      await assertFails(
        updateDoc(doc(ownerACtx.firestore(), 'shopMemberships', 'shop_b_owner_b'), {
          uid: 'owner_a',
        })
      );
    });

    await runCase('2.4 Owner cannot assign ADMIN role or spin up a second unauthorized shop', async () => {
      await assertFails(
        updateDoc(doc(ownerACtx.firestore(), 'users', 'staff_a'), {
          role: 'ADMIN',
          updatedAt: new Date().toISOString(),
        })
      );
      await assertFails(
        setDoc(doc(ownerACtx.firestore(), 'shops', 'shop_rogue'), {
          shopId: 'shop_rogue',
          shopName: 'Second Rogue Shop',
          ownerUid: 'owner_a',
          status: 'ACTIVE',
        })
      );
    });

    await runCase('2.5 Forging /users document without atomic /shops onboarding batch is blocked', async () => {
      await assertFails(
        setDoc(doc(onboardCtx.firestore(), 'users', 'new_user_c'), {
          uid: 'new_user_c',
          shopId: 'shop_a',
          role: 'ADMIN',
          status: 'ACTIVE',
        })
      );
      await assertFails(
        setDoc(doc(onboardCtx.firestore(), 'users', 'new_user_c'), {
          uid: 'new_user_c',
          shopId: 'shop_a',
          role: 'OWNER',
          status: 'ACTIVE',
        })
      );
    });

    // -------------------------------------------------------------------------
    // 3. Role-Based Permissions (OWNER, MANAGER, STAFF, INACTIVE)
    // -------------------------------------------------------------------------
    await runCase('3.1 OWNER and MANAGER can create/update master & procurement records in own shop', async () => {
      await assertSucceeds(
        setDoc(doc(ownerACtx.firestore(), 'suppliers', 'sup_owner'), {
          supplierId: 'sup_owner',
          shopId: 'shop_a',
          supplierName: 'Authorized Owner Supplier',
        })
      );
      await assertSucceeds(
        setDoc(doc(managerACtx.firestore(), 'suppliers', 'sup_manager'), {
          supplierId: 'sup_manager',
          shopId: 'shop_a',
          supplierName: 'Authorized Manager Supplier',
        })
      );
      await assertSucceeds(
        setDoc(doc(managerACtx.firestore(), 'purchaseOrders', 'po_mgr_1'), {
          poId: 'po_mgr_1',
          shopId: 'shop_a',
          status: 'ORDERED',
        })
      );
      await assertSucceeds(
        setDoc(doc(managerACtx.firestore(), 'grns', 'grn_mgr_1'), {
          grnId: 'grn_mgr_1',
          shopId: 'shop_a',
          poId: 'po_mgr_1',
        })
      );
      await assertSucceeds(
        updateDoc(doc(managerACtx.firestore(), 'products', 'prod_a1'), {
          name: 'Sugar 1kg Premium',
        })
      );
    });

    await runCase('3.2 OWNER can manage team role/status in own shop; MANAGER cannot', async () => {
      await assertFails(
        updateDoc(doc(managerACtx.firestore(), 'users', 'staff_a'), {
          role: 'MANAGER',
          updatedAt: new Date().toISOString(),
        })
      );
      await assertFails(
        updateDoc(doc(managerACtx.firestore(), 'shops', 'shop_a'), {
          shopName: 'Hijacked Shop Name',
        })
      );
      await assertSucceeds(
        updateDoc(doc(ownerACtx.firestore(), 'users', 'staff_a'), {
          role: 'MANAGER',
          status: 'ACTIVE',
          updatedAt: new Date().toISOString(),
        })
      );
      // Restore staff_a back to STAFF for subsequent STAFF RBAC assertions
      await assertSucceeds(
        updateDoc(doc(ownerACtx.firestore(), 'users', 'staff_a'), {
          role: 'STAFF',
          status: 'ACTIVE',
          updatedAt: new Date().toISOString(),
        })
      );
    });

    await runCase('3.3 STAFF allowed POS & stock ops in own shop, denied procurement & master writes', async () => {
      // Allowed reads & POS/stock writes
      await assertSucceeds(
        getDocs(query(collection(staffACtx.firestore(), 'products'), where('shopId', '==', 'shop_a')))
      );
      await assertSucceeds(
        setDoc(doc(staffACtx.firestore(), 'salesInvoices', 'inv_a1'), {
          shopId: 'shop_a',
          invoiceNumber: 'INV-001',
          grandTotal: 150,
        })
      );
      await assertSucceeds(
        setDoc(doc(staffACtx.firestore(), 'salesReturns', 'sr_a1'), {
          shopId: 'shop_a',
          invoiceId: 'inv_a1',
        })
      );
      await assertSucceeds(
        updateDoc(doc(staffACtx.firestore(), 'stocks', 'stock_a1'), {
          currentStock: 48,
        })
      );

      // Denied master/procurement writes
      await assertFails(
        setDoc(doc(staffACtx.firestore(), 'suppliers', 'sup_staff'), {
          supplierId: 'sup_staff',
          shopId: 'shop_a',
          supplierName: 'Unauthorized Supplier',
        })
      );
      await assertFails(
        setDoc(doc(staffACtx.firestore(), 'products', 'prod_staff'), {
          shopId: 'shop_a',
          name: 'Unauthorized Product',
        })
      );
      await assertFails(
        setDoc(doc(staffACtx.firestore(), 'purchaseOrders', 'po_staff'), {
          poId: 'po_staff',
          shopId: 'shop_a',
          status: 'DRAFT',
        })
      );
      await assertFails(
        setDoc(doc(staffACtx.firestore(), 'grns', 'grn_staff'), {
          grnId: 'grn_staff',
          shopId: 'shop_a',
        })
      );
      await assertFails(
        setDoc(doc(staffACtx.firestore(), 'reorderApprovals', 'ra_staff'), {
          shopId: 'shop_a',
          status: 'APPROVED',
        })
      );
    });

    await runCase('3.4 INACTIVE user is denied protected reads, writes, and profile updates', async () => {
      await assertFails(getDoc(doc(inactiveACtx.firestore(), 'products', 'prod_a1')));
      await assertFails(getDoc(doc(inactiveACtx.firestore(), 'suppliers', 'sup_a1')));
      await assertFails(getDoc(doc(inactiveACtx.firestore(), 'auditLogs', 'audit_seed_a1')));
      await assertFails(
        getDocs(query(collection(inactiveACtx.firestore(), 'users'), where('shopId', '==', 'shop_a')))
      );
      await assertFails(
        setDoc(doc(inactiveACtx.firestore(), 'salesInvoices', 'inv_inactive'), {
          shopId: 'shop_a',
          grandTotal: 99,
        })
      );
      await assertFails(
        updateDoc(doc(inactiveACtx.firestore(), 'users', 'inactive_a'), {
          name: 'Reactivated Myself',
        })
      );
    });

    // -------------------------------------------------------------------------
    // 4. Data Integrity & Append-Only Audit Logs
    // -------------------------------------------------------------------------
    await runCase('4.1 Audit logs (auditLogs, audit_logs, auditLogEvents) are strictly append-only', async () => {
      for (const colName of ['auditLogs', 'audit_logs', 'auditLogEvents'] as const) {
        const createdId = `ev_${colName}_1`;
        await assertSucceeds(
          setDoc(doc(staffACtx.firestore(), colName, createdId), {
            shopId: 'shop_a',
            action: 'POS_CHECKOUT',
          })
        );
        await assertFails(
          setDoc(doc(ownerBCtx.firestore(), colName, `cross_${colName}`), {
            shopId: 'shop_a',
            action: 'SPOOFED_EVENT',
          })
        );
        await assertFails(
          updateDoc(doc(ownerACtx.firestore(), colName, createdId), {
            action: 'TAMPERED',
          })
        );
        await assertFails(deleteDoc(doc(ownerACtx.firestore(), colName, createdId)));
      }
    });

    await runCase('4.2 Physical deletes are denied across operational & master collections', async () => {
      await assertFails(deleteDoc(doc(ownerACtx.firestore(), 'products', 'prod_a1')));
      await assertFails(deleteDoc(doc(ownerACtx.firestore(), 'suppliers', 'sup_a1')));
      await assertFails(deleteDoc(doc(ownerACtx.firestore(), 'purchaseOrders', 'po_a1')));
      await assertFails(deleteDoc(doc(ownerACtx.firestore(), 'salesInvoices', 'inv_seed_a1')));
      await assertFails(deleteDoc(doc(ownerACtx.firestore(), 'stocks', 'stock_a1')));
      await assertFails(deleteDoc(doc(ownerACtx.firestore(), 'users', 'staff_a')));
      await assertFails(deleteDoc(doc(ownerACtx.firestore(), 'shops', 'shop_a')));
      await assertFails(deleteDoc(doc(ownerBCtx.firestore(), 'shopMemberships', 'shop_b_owner_b')));
    });

    await runCase('4.3 Soft-delete update succeeds for OWNER while cross-shop updates fail', async () => {
      await assertSucceeds(
        updateDoc(doc(ownerACtx.firestore(), 'products', 'prod_a1'), {
          isDeleted: true,
          status: 'INACTIVE',
        })
      );
      await assertFails(
        updateDoc(doc(ownerBCtx.firestore(), 'products', 'prod_a1'), {
          isDeleted: false,
        })
      );
    });

    await runCase('4.4 Notifications enforce recipient isolation and read-only field updates', async () => {
      await assertSucceeds(getDoc(doc(staffACtx.firestore(), 'notifications', 'notif_staff_a')));
      await assertFails(getDoc(doc(ownerBCtx.firestore(), 'notifications', 'notif_staff_a')));
      await assertSucceeds(
        updateDoc(doc(staffACtx.firestore(), 'notifications', 'notif_staff_a'), { read: true })
      );
      await assertFails(
        updateDoc(doc(staffACtx.firestore(), 'notifications', 'notif_staff_a'), {
          message: 'Tampered body',
        })
      );
      await assertFails(deleteDoc(doc(ownerACtx.firestore(), 'notifications', 'notif_staff_a')));
    });

    // -------------------------------------------------------------------------
    // 5. Legitimate Workflows
    // -------------------------------------------------------------------------
    await runCase('5.1 Legitimate atomic shop onboarding batch (shops + users + shopMemberships)', async () => {
      const onboardBatch = writeBatch(onboardCtx.firestore());
      onboardBatch.set(doc(onboardCtx.firestore(), 'shops', 'shop_c'), {
        shopId: 'shop_c',
        shopName: 'Shop C Kirana',
        ownerUid: 'new_user_c',
        status: 'ACTIVE',
      });
      onboardBatch.set(doc(onboardCtx.firestore(), 'users', 'new_user_c'), {
        uid: 'new_user_c',
        shopId: 'shop_c',
        role: 'OWNER',
        status: 'ACTIVE',
      });
      onboardBatch.set(doc(onboardCtx.firestore(), 'shopMemberships', 'shop_c_new_user_c'), {
        shopId: 'shop_c',
        uid: 'new_user_c',
        role: 'OWNER',
        status: 'ACTIVE',
      });
      await assertSucceeds(onboardBatch.commit());
    });

    await runCase('5.2 Legitimate atomic POS checkout batch succeeds for STAFF in own shop', async () => {
      const posBatch = writeBatch(staffACtx.firestore());
      posBatch.set(doc(staffACtx.firestore(), 'salesInvoices', 'inv_batch_a2'), {
        shopId: 'shop_a',
        invoiceNumber: 'INV-0002',
        grandTotal: 250,
      });
      posBatch.update(doc(staffACtx.firestore(), 'stocks', 'stock_a1'), {
        currentStock: 43,
      });
      posBatch.set(doc(staffACtx.firestore(), 'stockMovements', 'mov_a2'), {
        shopId: 'shop_a',
        productId: 'prod_a1',
        delta: -5,
      });
      posBatch.update(doc(staffACtx.firestore(), 'shopCounters', 'shop_a_invoice'), {
        seq: 2,
      });
      await assertSucceeds(posBatch.commit());
    });

    console.log('====================================================================');
    console.log(`Firestore Rules Emulator Suite Complete: ${passed} passed, ${failed} failed`);
    console.log('====================================================================');

    assert.equal(failed, 0, `${failed} security rule test case(s) failed`);
  } finally {
    await testEnv.cleanup();
  }
}

main().catch((err) => {
  console.error('[FAIL] Firestore rules emulator test failed:', err);
  process.exit(1);
});
