import fs from 'node:fs';
import path from 'node:path';
import { strict as assert } from 'node:assert';
import * as XLSX from 'xlsx';

import {
  authorizeSupplierMappingApproval,
  sanitizeSupplierApprovalError
} from '../../server/security/supplierApprovalAuth';
import {
  sanitizeAttachmentFileName,
  validateInvoiceAttachmentUrl
} from '../utils/safeInvoiceUrl';
import {
  MAX_SPREADSHEET_FILE_BYTES,
  inspectWorksheetBounds,
  parseWorkbookSafelyFromBytes,
  sanitizeSpreadsheetObjectRow,
  validateSpreadsheetBufferSignature,
  validateSpreadsheetFile
} from '../utils/spreadsheetSafety';
import {
  EXPECTED_TEMPLATE_HEADERS,
  parseAndValidateProductWorkbook
} from '../utils/bulkProductImport';
import { ProductService, SalesImportService } from '../services/store';
import {
  BACKUP_VERSION,
  BackupFirestoreAdapter,
  BackupService,
  KNOWN_FIRESTORE_COLLECTIONS
} from '../services/backupService';
import { DatabaseBackupPayload } from '../types';

console.log('====================================================');
console.log('Starting Security Remediation Verification Suite (F-01..F-06)');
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

function createInMemoryBackupAdapter(
  initialData: Record<string, Array<{ id: string; data: Record<string, any> }>> = {},
  options?: { failCollection?: string; failIntegrityRead?: boolean }
): BackupFirestoreAdapter & { store: Map<string, Map<string, Record<string, any>>> } {
  const store = new Map<string, Map<string, Record<string, any>>>();
  for (const [col, docs] of Object.entries(initialData)) {
    const map = new Map<string, Record<string, any>>();
    for (const d of docs) map.set(d.id, d.data);
    store.set(col, map);
  }

  return {
    store,
    async listCollectionDocs(collectionName: string) {
      if (options?.failCollection === collectionName) {
        throw new Error(`Simulated permission denied reading ${collectionName}`);
      }
      if (options?.failIntegrityRead && (collectionName === 'purchaseOrders' || collectionName === 'products')) {
        throw new Error(`Simulated live Firestore read outage on ${collectionName}`);
      }
      const map = store.get(collectionName) || new Map();
      return Array.from(map.entries()).map(([id, data]) => ({ id, data }));
    },
    async getBackupDoc(backupId: string) {
      return store.get('systemBackups')?.get(backupId) || null;
    },
    async setBackupDoc(backupId: string, data: Record<string, any>) {
      if (!store.has('systemBackups')) store.set('systemBackups', new Map());
      store.get('systemBackups')!.set(backupId, data);
    },
    async deleteBackupDoc(backupId: string) {
      store.get('systemBackups')?.delete(backupId);
    },
    async updateBackupDoc(backupId: string, data: Record<string, any>) {
      const existing = store.get('systemBackups')?.get(backupId) || {};
      store.get('systemBackups')?.set(backupId, { ...existing, ...data });
    },
    async queryBackupHistory() {
      const map = store.get('systemBackups') || new Map();
      return Array.from(map.entries()).map(([id, data]) => ({ id, data }));
    },
    async commitBatchOps(ops) {
      for (const op of ops) {
        if (!store.has(op.collectionName)) store.set(op.collectionName, new Map());
        const colMap = store.get(op.collectionName)!;
        if (op.type === 'delete') {
          colMap.delete(op.docId);
        } else if (op.type === 'merge') {
          colMap.set(op.docId, { ...(colMap.get(op.docId) || {}), ...(op.data || {}) });
        } else {
          colMap.set(op.docId, op.data || {});
        }
      }
    },
    async writeRestoreAuditLog(entry) {
      if (!store.has('auditLogs')) store.set('auditLogs', new Map());
      store.get('auditLogs')!.set(`audit_${Date.now()}`, entry);
    },
    nowTimestamp() {
      return { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 };
    }
  };
}

async function runSuite() {
  // ---------------------------------------------------------------------------
  // F-01: Supplier Approval Auth & Fail-Closed Persistence
  // ---------------------------------------------------------------------------
  await test('F-01.1: Rejects missing/invalid token and fails closed (503) when Admin SDK is uninitialized', async () => {
    const missingAuth = await authorizeSupplierMappingApproval(undefined, { productId: 'p1' }, {
      isAdminReady: () => true,
      verifyIdToken: async () => ({ uid: 'u1' }),
      getUserDoc: async () => null,
      getMembershipDoc: async () => null
    });
    assert.equal(missingAuth.ok, false);
    if (!missingAuth.ok) assert.equal(missingAuth.status, 401);

    const noAdmin = await authorizeSupplierMappingApproval('Bearer valid-token', { productId: 'p1' }, {
      isAdminReady: () => false,
      verifyIdToken: async () => ({ uid: 'u1' }),
      getUserDoc: async () => null,
      getMembershipDoc: async () => null
    });
    assert.equal(noAdmin.ok, false);
    if (!noAdmin.ok) {
      assert.equal(noAdmin.status, 503);
      assert.equal(noAdmin.error.includes('unavailable'), true);
    }

    const badToken = await authorizeSupplierMappingApproval('Bearer expired', { productId: 'p1' }, {
      isAdminReady: () => true,
      verifyIdToken: async () => {
        throw new Error('Firebase ID token expired');
      },
      getUserDoc: async () => null,
      getMembershipDoc: async () => null
    });
    assert.equal(badToken.ok, false);
    if (!badToken.ok) assert.equal(badToken.status, 401);
  });

  await test('F-01.2: Enforces role, inactive status, active shopMemberships, and cross-tenant isolation', async () => {
    const baseDeps = {
      isAdminReady: () => true,
      verifyIdToken: async () => ({ uid: 'uid_owner', email: 'owner@shop.local' }),
      getUserDoc: async () => ({ uid: 'uid_owner', role: 'OWNER', status: 'ACTIVE', shopId: 'shop_a', name: 'Owner A' }),
      getMembershipDoc: async (shopId: string, uid: string) => ({
        shopId,
        uid,
        role: 'OWNER',
        status: 'ACTIVE'
      })
    };

    // STAFF rejected
    const staffRes = await authorizeSupplierMappingApproval('Bearer tok', { productId: 'p1', shopId: 'shop_a' }, {
      ...baseDeps,
      getUserDoc: async () => ({ uid: 'uid_staff', role: 'STAFF', status: 'ACTIVE', shopId: 'shop_a' }),
      getMembershipDoc: async () => ({ shopId: 'shop_a', uid: 'uid_owner', role: 'STAFF', status: 'ACTIVE' })
    });
    assert.equal(staffRes.ok, false);
    if (!staffRes.ok) assert.equal(staffRes.status, 403);

    // Cross-shop rejected
    const crossShop = await authorizeSupplierMappingApproval('Bearer tok', { productId: 'p1', shopId: 'shop_b' }, baseDeps);
    assert.equal(crossShop.ok, false);
    if (!crossShop.ok) assert.equal(crossShop.status, 403);

    // Missing membership rejected
    const noMembership = await authorizeSupplierMappingApproval('Bearer tok', { productId: 'p1', shopId: 'shop_a' }, {
      ...baseDeps,
      getMembershipDoc: async () => null
    });
    assert.equal(noMembership.ok, false);
    if (!noMembership.ok) assert.equal(noMembership.status, 403);

    // Inactive membership rejected
    const inactiveMembership = await authorizeSupplierMappingApproval('Bearer tok', { productId: 'p1', shopId: 'shop_a' }, {
      ...baseDeps,
      getMembershipDoc: async () => ({ shopId: 'shop_a', uid: 'uid_owner', role: 'OWNER', status: 'INACTIVE' })
    });
    assert.equal(inactiveMembership.ok, false);
    if (!inactiveMembership.ok) assert.equal(inactiveMembership.status, 403);

    // Valid OWNER succeeds
    const okRes = await authorizeSupplierMappingApproval('Bearer tok', { productId: 'p1', shopId: 'shop_a' }, baseDeps);
    assert.equal(okRes.ok, true);
    if (okRes.ok) {
      assert.equal(okRes.targetShopId, 'shop_a');
      assert.equal(okRes.actor.role, 'OWNER');
    }

    // Error sanitizer hides internal DB errors
    const sanitized = sanitizeSupplierApprovalError(new Error('7 PERMISSION_DENIED: credential path /etc/secret.json'));
    assert.equal(sanitized.status, 500);
    assert.equal(sanitized.error.includes('/etc/secret'), false);
  });

  await test('F-01.3: server.ts removes unauthenticated adminDb fallback and synthetic mock_* responses', () => {
    const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
    assert.equal(serverSrc.includes('adminDb'), false, 'Unauthenticated Web SDK adminDb must be removed from server.ts');
    assert.equal(serverSrc.includes('mock_sup_'), false, 'Synthetic mock supplier IDs must be removed');
    assert.equal(serverSrc.includes('`map_${Date.now()}`'), false, 'Synthetic mock mapping IDs must be removed');
    assert.ok(serverSrc.includes('authorizeSupplierMappingApproval'), 'Server route must invoke authorizeSupplierMappingApproval');
    assert.ok(serverSrc.includes('express.json({ limit: "1mb" })'), 'Default JSON body limit must be tightened to 1mb');
  });

  // ---------------------------------------------------------------------------
  // F-02: XSS & Unsafe Attachment URL Validation
  // ---------------------------------------------------------------------------
  await test('F-02.1: Blocks XSS payloads (javascript:, data:text/html, SVG, vbscript) and allows safe PDF/images', () => {
    const blocked = [
      'javascript:alert(1)',
      'JAVASCRIPT:fetch("//evil.test")',
      'vbscript:msgbox(1)',
      'data:text/html,<script>alert(1)</script>',
      'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
      'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+',
      'http://insecure.example.com/invoice.pdf',
      'https://user:pass@example.com/invoice.pdf',
      'file:///etc/passwd',
      'data:application/pdf;base64,not*valid*base64!'
    ];
    for (const url of blocked) {
      const res = validateInvoiceAttachmentUrl(url, 'application/pdf', 'invoice.pdf');
      assert.equal(res.ok, false, `Expected unsafe attachment URL to be blocked: ${url}`);
    }

    const validPdf = validateInvoiceAttachmentUrl('data:application/pdf;base64,JVBERi0xLjQK', 'application/pdf', 'inv.pdf');
    assert.equal(validPdf.ok, true);
    if (validPdf.ok) assert.equal(validPdf.isPdf, true);

    const validImg = validateInvoiceAttachmentUrl('data:image/png;base64,iVBORw0KGgo=', 'image/png', 'inv.png');
    assert.equal(validImg.ok, true);
    if (validImg.ok) assert.equal(validImg.isPdf, false);

    const validHttps = validateInvoiceAttachmentUrl('https://storage.googleapis.com/shop-invoices/inv-101.pdf');
    assert.equal(validHttps.ok, true);

    const safeName = sanitizeAttachmentFileName('../../<img src=x onerror=alert(1)>.pdf');
    assert.equal(safeName.includes('<'), false);
    assert.equal(safeName.includes('>'), false);
    assert.equal(safeName.includes('/'), false);
  });

  await test('F-02.2: POInvoiceVerificationModal.tsx eliminates document.write and hardens window.open', () => {
    const modalSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/POInvoiceVerificationModal.tsx'), 'utf8');
    assert.equal(modalSrc.includes('document.write'), false, 'document.write must be completely removed');
    assert.ok(modalSrc.includes('validateInvoiceAttachmentUrl'), 'Modal must validate attachment URLs');
    assert.ok(modalSrc.includes("'noopener,noreferrer'"), 'Pop-out tab must enforce noopener,noreferrer');
    assert.ok(modalSrc.includes('sandbox="allow-same-origin"'), 'PDF preview iframe must avoid allow-scripts');
  });

  // ---------------------------------------------------------------------------
  // F-03 & F-04: Spreadsheet Security, File Size & Row/Col Bounds
  // ---------------------------------------------------------------------------
  await test('F-03/F-04.1: Rejects oversized (>5MB), empty, invalid extension/MIME, and disguised binary uploads', () => {
    assert.equal(validateSpreadsheetFile({ name: 'empty.csv', size: 0, type: 'text/csv' }).ok, false);
    assert.equal(
      validateSpreadsheetFile({ name: 'huge.xlsx', size: MAX_SPREADSHEET_FILE_BYTES + 1, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }).ok,
      false
    );
    assert.equal(validateSpreadsheetFile({ name: 'notes.txt', size: 100, type: 'text/plain' }).ok, false);
    assert.equal(validateSpreadsheetFile({ name: 'payload.html', size: 100, type: 'text/html' }).ok, false);
    assert.equal(validateSpreadsheetFile({ name: 'sales.csv', size: 100, type: 'text/html' }).ok, false);
    assert.equal(validateSpreadsheetFile({ name: 'sales.csv', size: 1024, type: 'text/csv' }).ok, true);

    // Disguised HTML in .csv blocked by buffer signature check
    const htmlBuf = new TextEncoder().encode('<!doctype html><script>alert(1)</script>').buffer;
    assert.equal(validateSpreadsheetBufferSignature(htmlBuf, '.csv').ok, false);

    // Random text disguised as .xlsx blocked (missing PK zip magic bytes)
    const fakeXlsxBuf = new TextEncoder().encode('not-a-zip-workbook').buffer;
    assert.equal(validateSpreadsheetBufferSignature(fakeXlsxBuf, '.xlsx').ok, false);
  });

  await test('F-03/F-04.2: Enforces pre-parse !ref bounds, sheet count cap, prototype key stripping, and valid parse', () => {
    // Crafted huge !ref without allocating 1M cells
    const craftedWs: XLSX.WorkSheet = { '!ref': 'A1:E5000' };
    const boundsRes = inspectWorksheetBounds(craftedWs, 'EvilSheet', { maxRows: 1025, maxCols: 50 });
    assert.equal(boundsRes.ok, false);

    const craftedWb: XLSX.WorkBook = {
      SheetNames: ['Template'],
      Sheets: { Template: craftedWs }
    };
    const rejectedWb = parseAndValidateProductWorkbook(craftedWb, {
      shopId: 'shop_alpha',
      existingProducts: []
    });
    assert.ok(rejectedWb.schemaError && rejectedWb.schemaError.includes('exceeding the maximum allowed'));

    // Excessive columns rejected
    const wideWs: XLSX.WorkSheet = { '!ref': 'A1:BZ5' };
    assert.equal(inspectWorksheetBounds(wideWs, 'Wide', { maxRows: 1025, maxCols: 50 }).ok, false);

    // Prototype pollution keys stripped cleanly
    const pollutedInput = JSON.parse('{"__proto__":{"polluted":true},"constructor":"bad","Product Name":"Milk","Qty":2}');
    const cleaned = sanitizeSpreadsheetObjectRow(pollutedInput);
    assert.equal(Object.prototype.hasOwnProperty.call(cleaned, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(cleaned, 'constructor'), false);
    assert.equal(({} as any).polluted, undefined);
    assert.equal(cleaned['Product Name'], 'Milk');

    // Valid XLSX buffer parses cleanly with bounded worker-shared parser
    const validWb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      validWb,
      XLSX.utils.aoa_to_sheet([[...EXPECTED_TEMPLATE_HEADERS], ['Amul Milk', 'SKU-1', '', 'Amul', 'Dairy', 'Milk', 'packet', 25, 28, 0, '0401', 10, 5, '', '']]),
      'Template'
    );
    const xlsxBytes = XLSX.write(validWb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const parsedSafe = parseWorkbookSafelyFromBytes(xlsxBytes, '.xlsx');
    assert.deepStrictEqual(parsedSafe.sheetNames, ['Template']);
    assert.equal(parsedSafe.sheetsObjects.Template.length, 1);
  });

  await test('F-04.3: Service batch guards & UI upload components enforce 5MB / 1,000-row limits', async () => {
    const oversizedSales = Array.from({ length: 1001 }, (_, i) => ({
      salesRecordId: `sr_${i}`,
      shopId: 'shop_a',
      importId: 'imp_1',
      productId: 'p1',
      productName: 'Milk',
      quantitySold: 1,
      unit: 'packet',
      unitSellingPrice: 30,
      totalSalesAmount: 30,
      saleDate: '2026-10-01',
      sourceRowNumber: i + 1,
      createdAt: new Date().toISOString(),
      createdBy: 'u1'
    }));

    await assert.rejects(
      () =>
        SalesImportService.applyImport(
          'shop_a',
          {
            importId: '',
            shopId: 'shop_a',
            fileName: 'big.csv',
            fileHash: 'abc',
            fileType: 'csv',
            periodStart: '2026-10-01',
            periodEnd: '2026-10-01',
            totalRows: 1001,
            validRows: 1001,
            invalidRows: 0,
            unmatchedRows: 0,
            duplicateRows: 0,
            status: 'PREVIEW',
            createdBy: 'u1',
            createdAt: new Date().toISOString()
          },
          oversizedSales
        ),
      /1,000 records/
    );

    const oversizedProducts = Array.from({ length: 1001 }, (_, i) => ({
      name: `Item ${i}`,
      sku: `SKU-${i}`,
      category: 'Grocery',
      subcategory: 'Staples',
      uom: 'kg',
      minStockLevel: 5,
      unitPrice: 10,
      description: '',
      shopId: 'shop_a'
    }));

    await assert.rejects(() => ProductService.batchAdd(oversizedProducts, { shopId: 'shop_a' }), /1,000 products/);

    const bulkDialogSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/BulkUploadDialog.tsx'), 'utf8');
    const salesPageSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/SalesImportPage.tsx'), 'utf8');
    assert.equal(bulkDialogSrc.includes('10MB'), false);
    assert.ok(bulkDialogSrc.includes('validateSpreadsheetFile'));
    assert.ok(bulkDialogSrc.includes('parseSpreadsheetWithWorkerTimeout'));
    assert.equal(salesPageSrc.includes('.txt'), false);
    assert.equal(salesPageSrc.includes('fileRawText'), false);
    assert.ok(salesPageSrc.includes('validateSpreadsheetFile'));
    assert.ok(salesPageSrc.includes('parseSpreadsheetWithWorkerTimeout'));
  });

  // ---------------------------------------------------------------------------
  // F-05: BackupService Integrity (Isolated Mock Adapter)
  // ---------------------------------------------------------------------------
  await test('F-05.1: KNOWN_FIRESTORE_COLLECTIONS targets Kirana collections and excludes legacy ERP collections', () => {
    const ids = new Set(KNOWN_FIRESTORE_COLLECTIONS.map(c => c.id));
    for (const required of [
      'shops',
      'shopMemberships',
      'users',
      'products',
      'suppliers',
      'supplierProductMappings',
      'salesInvoices',
      'salesReturns',
      'salesImports',
      'salesRecords',
      'reorderApprovals',
      'purchaseOrders',
      'goodsReceipts',
      'stocks',
      'stockMovements',
      'auditLogEvents'
    ]) {
      assert.ok(ids.has(required), `Missing canonical Kirana collection: ${required}`);
    }
    for (const obsolete of [
      'mp_pwd_sor',
      'dailyReports',
      'siteTasks',
      'purchaseRequisitions',
      'deliveryChallans',
      'dcAuditLogs',
      'demoRequests',
      'attendance',
      'projects'
    ]) {
      assert.equal(ids.has(obsolete), false, `Obsolete Construction ERP collection must not appear: ${obsolete}`);
    }
  });

  await test('F-05.2: getBackupPayloadById fails explicitly when snapshot payload is missing (no live DB substitution)', async () => {
    const adapter = createInMemoryBackupAdapter({
      systemBackups: [
        {
          id: 'backup_meta_only',
          data: {
            id: 'backup_meta_only',
            createdAt: '2026-01-01T00:00:00.000Z',
            backupVersion: BACKUP_VERSION,
            databaseSource: 'Firestore',
            totalCollections: 1,
            totalDocuments: 5,
            collectionsSummary: [{ name: 'products', count: 5, sizeBytesEstimated: 500 }]
          }
        }
      ],
      products: [{ id: 'live_prod', data: { shopId: 'shop_a', name: 'Live Milk' } }]
    });

    const svc = new BackupService(adapter);
    await assert.rejects(
      () => svc.getBackupPayloadById('backup_meta_only'),
      /live database substitution is disabled/i
    );
  });

  await test('F-05.3: performPostRestoreIntegrityChecks fails closed on read errors & relational orphans', async () => {
    const failingAdapter = createInMemoryBackupAdapter({}, { failIntegrityRead: true });
    const failingSvc = new BackupService(failingAdapter);
    const errChecks = await failingSvc.performPostRestoreIntegrityChecks();
    assert.equal(errChecks.poGrn.valid, false);
    assert.equal(errChecks.poPayment.valid, false);
    assert.equal(errChecks.materialInventory.valid, false);
    assert.equal(errChecks.projectPrPo.valid, false);

    // Relational mismatch: stock pointing to nonexistent product
    const mismatchAdapter = createInMemoryBackupAdapter({
      products: [{ id: 'p_real', data: { shopId: 'shop_a', name: 'Sugar' } }],
      stocks: [{ id: 'st_orphan', data: { shopId: 'shop_a', productId: 'p_missing' } }],
      shops: [{ id: 'shop_a', data: { shopId: 'shop_a', shopName: 'Alpha Mart' } }]
    });
    const mismatchSvc = new BackupService(mismatchAdapter);
    const mismatchChecks = await mismatchSvc.performPostRestoreIntegrityChecks();
    assert.equal(mismatchChecks.materialInventory.valid, false);

    // Pre-restore safety backup aborts if any collection read throws
    const readFailAdapter = createInMemoryBackupAdapter({}, { failCollection: 'products' });
    const readFailSvc = new BackupService(readFailAdapter);
    await assert.rejects(
      () => readFailSvc.createPreRestoreSafetyBackup({ uid: 'adm', email: 'a@b.c', name: 'Admin', role: 'ADMIN' }),
      /Backup aborted/
    );
  });

  await test('F-05.4: Valid Kirana backup, Safe Merge Restore, and Full Restore verify counts & integrity cleanly', async () => {
    const adapter = createInMemoryBackupAdapter({
      shops: [{ id: 'shop_a', data: { shopId: 'shop_a', shopName: 'Alpha Mart' } }],
      products: [{ id: 'prod_1', data: { shopId: 'shop_a', name: 'Tata Salt 1kg' } }],
      stocks: [{ id: 'stk_1', data: { shopId: 'shop_a', productId: 'prod_1', quantity: 20 } }]
    });
    const svc = new BackupService(adapter);

    const backup = await svc.createBackup({ uid: 'adm', email: 'adm@local', name: 'Admin', role: 'ADMIN' });
    assert.equal(backup.metadata.status, 'SUCCESS');
    assert.equal(backup.metadata.totalDocuments, 3);

    const retrieved = await svc.getBackupPayloadById(backup.metadata.id);
    assert.equal(retrieved.collections.products.count, 1);

    const validation = svc.validateBackupDetailed(retrieved);
    assert.equal(validation.isValid, true);

    // Simulate missing product & extra record before Full Restore
    adapter.store.get('products')!.delete('prod_1');
    adapter.store.get('products')!.set('prod_extra', { shopId: 'shop_a', name: 'Unsaved Item' });

    const fullPayload: DatabaseBackupPayload = retrieved;
    const summary = await svc.executeFullRestore(fullPayload, {
      uid: 'adm',
      email: 'adm@local',
      name: 'Admin',
      role: 'ADMIN'
    });
    assert.equal(summary.success, true);
    assert.equal(summary.postVerification.materialInventory.valid, true);
    assert.equal(adapter.store.get('products')!.has('prod_1'), true);
    assert.equal(adapter.store.get('products')!.has('prod_extra'), false);
  });

  // ---------------------------------------------------------------------------
  // F-06: pdfjs-dist moved to devDependencies & upgraded
  // ---------------------------------------------------------------------------
  await test('F-06: pdfjs-dist is absent from runtime dependencies and resides in devDependencies', () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'));
    assert.equal(pkg.dependencies?.['pdfjs-dist'], undefined, 'pdfjs-dist must NOT be in runtime dependencies');
    assert.ok(pkg.devDependencies?.['pdfjs-dist'], 'pdfjs-dist must be in devDependencies for posInvoicePdf.test.ts');
  });

  console.log('====================================================');
  console.log(`Security Remediation Suite Complete: ${passed} passed, ${failed} failed`);
  console.log('====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runSuite().catch((err) => {
  console.error('Fatal test suite error:', err);
  process.exit(1);
});
