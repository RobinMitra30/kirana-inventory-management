/**
 * Automated Pre-Submission Security Verification Suite — KiranaReorderAgent
 *
 * Verifies:
 *   1. Firestore Rules static security invariants & least-privilege structure
 *   2. Server path traversal confinement (backup upload/status/download)
 *   3. Server CORS origin allowlist validation
 *   4. SSRF private/loopback/metadata IP URL blocking
 *   5. Tenant-scoped user creation & password reset authorization
 *   6. Client/server regression checks (no elevateToAdmin, no simulated reset 200 OK)
 */

import fs from 'fs';
import path from 'path';
import { strict as assert } from 'assert';
import {
  authorizePasswordResetRequest,
  isAllowedCorsOrigin,
  isValidPublicWebUrl,
  resolveSafeBackupPath,
  validateManagedUserCreateRequest,
} from '../../server/security/securityHelpers';
import { isValidWebSourceUrl } from '../../server/services/olostepService';

console.log('====================================================');
console.log('Starting KiranaReorderAgent Security Audit Test Suite');
console.log('====================================================');

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`  [FAIL] ${name}`);
    console.error(`         ${err?.stack || err?.message || err}`);
    failed++;
  }
}

// 1. Firestore Rules static security invariants
test('1. Firestore Rules: Eliminated generic wildcard & empty-shopId bypass, added explicit default-deny', () => {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.equal(rules.includes('match /{collection}/{documentId}'), false, 'Wildcard collection matcher must be removed');
  assert.equal(rules.includes("!resource.data.keys().hasAll(['shopId'])"), false, 'Missing shopId bypass must be removed');
  assert.equal(rules.includes("resource.data.shopId == ''"), false, 'Empty shopId bypass must be removed');
  assert.ok(rules.includes('match /{document=**}'), 'Default deny catch-all must be present');
  assert.ok(rules.includes('allow read, write: if false;'), 'Default deny catch-all must deny read and write');
  assert.ok(rules.includes("affectedKeys().hasOnly(['name', 'updatedAt'])"), 'Self-update must be strictly constrained to non-privilege fields');
  assert.ok(rules.includes('getAfter(/databases/$(database)/documents/shops/$(incoming().shopId))'), 'Onboarding user create must validate atomic shop batch');
  assert.ok(rules.includes("allow read, write: if isPlatformAdmin();"), 'Platform admin collections must be admin-only');
});

// 2. Firebase project ID and database ID unchanged
test('2. Firebase Config Integrity: Project ID and Database ID preserved', () => {
  const cfg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8'));
  assert.equal(cfg.projectId, 'gen-lang-client-0883711283');
  assert.equal(cfg.firestoreDatabaseId, 'ai-studio-kiranainventorym-e93a6e3b-4cfa-4afe-8808-08136ddd2ca0');
});

// 3. Path traversal confinement for backup endpoints
test('3. Path Traversal Prevention: Blocks ../, absolute paths, and non-JSON filenames', () => {
  const backupsDir = path.resolve(process.cwd(), 'backups');

  const valid = resolveSafeBackupPath(backupsDir, 'Kirana_Backup_2026.json');
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.ok(valid.filePath.startsWith(backupsDir + path.sep));
  }

  assert.equal(resolveSafeBackupPath(backupsDir, '../../.env').ok, false);
  assert.equal(resolveSafeBackupPath(backupsDir, '../server.ts').ok, false);
  assert.equal(resolveSafeBackupPath(backupsDir, '/etc/passwd').ok, false);
  assert.equal(resolveSafeBackupPath(backupsDir, 'subdir/backup.json').ok, false);
  assert.equal(resolveSafeBackupPath(backupsDir, 'evil.sh').ok, false);
  assert.equal(resolveSafeBackupPath(backupsDir, 'bad\0.json').ok, false);
});

// 4. CORS allowlist
test('4. CORS Origin Validation: Allows expected origins and blocks untrusted external origins', () => {
  assert.equal(isAllowedCorsOrigin(undefined), true);
  assert.equal(isAllowedCorsOrigin('http://localhost:3000'), true);
  assert.equal(isAllowedCorsOrigin('https://aistudio.google.com'), true);
  assert.equal(isAllowedCorsOrigin('https://demo-app-123.run.app'), true);
  assert.equal(
    isAllowedCorsOrigin(
      'https://kirana-inventory-management-psi.vercel.app',
      [],
      'kirana-inventory-management-psi.vercel.app'
    ),
    true
  );
  assert.equal(
    isAllowedCorsOrigin(
      'https://evil-app.vercel.app',
      [],
      'kirana-inventory-management-psi.vercel.app'
    ),
    false
  );
  assert.equal(isAllowedCorsOrigin('https://evil-phishing.example.com'), false);
  assert.equal(isAllowedCorsOrigin('http://evil.com:3000'), false);
});

// 5. SSRF protection in URL validator & Olostep service
test('5. SSRF Guard: Blocks localhost, loopback, RFC1918, cloud metadata, and internal hostnames', () => {
  assert.equal(isValidPublicWebUrl('https://www.indiamart.com/supplier/123'), true);
  assert.equal(isValidWebSourceUrl('http://udaan.com/product/123'), true);

  const blockedUrls = [
    'http://127.0.0.1:3000/api/health',
    'http://localhost:8080/admin',
    'http://169.254.169.254/latest/meta-data/',
    'http://metadata.google.internal/computeMetadata/v1/',
    'http://10.0.0.1/internal',
    'http://192.168.1.50/router',
    'http://172.16.5.4/metrics',
    'http://0.0.0.0:3000',
    'http://[::1]:3000/',
    'http://[::ffff:127.0.0.1]/',
    'http://service.internal/secret',
    'http://2130706433/',
    'https://user:pass@indiamart.com/',
    'file:///etc/passwd',
  ];
  for (const url of blockedUrls) {
    assert.equal(isValidPublicWebUrl(url), false, `Expected SSRF URL to be blocked: ${url}`);
    assert.equal(isValidWebSourceUrl(url), false, `Expected olostepService to block URL: ${url}`);
  }
});

// 6. Managed user creation authorization (tenant & role bounds)
test('6. User Provisioning AuthZ: Enforces tenant lock, blocks Owner->ADMIN escalation & weak passwords', () => {
  // STAFF cannot create users
  const staffAttempt = validateManagedUserCreateRequest({
    actor: { uid: 'u_staff', role: 'STAFF', shopId: 'shop_a' },
    body: { username: 'cashier2', password: 'StrongPassword1', name: 'Cashier Two', role: 'STAFF' },
  });
  assert.equal(staffAttempt.ok, false);

  // OWNER cannot assign ADMIN role
  const ownerAdminAttempt = validateManagedUserCreateRequest({
    actor: { uid: 'u_owner_a', role: 'OWNER', shopId: 'shop_a' },
    body: { username: 'rogue_admin', password: 'StrongPassword1', name: 'Rogue', role: 'ADMIN' },
  });
  assert.equal(ownerAdminAttempt.ok, false);

  // OWNER cannot provision into another shop
  const crossShopAttempt = validateManagedUserCreateRequest({
    actor: { uid: 'u_owner_a', role: 'OWNER', shopId: 'shop_a' },
    body: { username: 'staff_b', password: 'StrongPassword1', name: 'Cross Shop', role: 'STAFF', shopId: 'shop_b' },
  });
  assert.equal(crossShopAttempt.ok, false);

  // Weak password rejected
  const weakPwd = validateManagedUserCreateRequest({
    actor: { uid: 'u_owner_a', role: 'OWNER', shopId: 'shop_a' },
    body: { username: 'staff_a2', password: '123', name: 'Staff Two', role: 'STAFF', shopId: 'shop_a' },
  });
  assert.equal(weakPwd.ok, false);

  // Valid OWNER provisioning succeeds scoped to shop_a
  const validOwnerCreate = validateManagedUserCreateRequest({
    actor: { uid: 'u_owner_a', role: 'OWNER', shopId: 'shop_a' },
    body: { username: 'Ramesh_Cashier', password: 'StorePass@123', name: 'Ramesh', role: 'STAFF', shopId: 'shop_a' },
  });
  assert.equal(validOwnerCreate.ok, true);
  if (validOwnerCreate.ok) {
    assert.equal(validOwnerCreate.data.shopId, 'shop_a');
    assert.equal(validOwnerCreate.data.email, 'ramesh_cashier@system.local');
    assert.equal(validOwnerCreate.data.role, 'STAFF');
  }
});

// 7. Password reset authorization
test('7. Password Reset AuthZ: Blocks cross-tenant resets, Owner resetting ADMIN, and weak passwords', () => {
  // Cross-tenant blocked
  const crossShopReset = authorizePasswordResetRequest(
    { uid: 'u_owner_a', role: 'OWNER', shopId: 'shop_a' },
    { role: 'STAFF', shopId: 'shop_b' },
    'NewStorePass@123'
  );
  assert.equal(crossShopReset.ok, false);

  // Owner cannot reset Platform Admin password even if matching shopId
  const adminTargetReset = authorizePasswordResetRequest(
    { uid: 'u_owner_a', role: 'OWNER', shopId: 'shop_a' },
    { role: 'ADMIN', shopId: 'shop_a' },
    'NewStorePass@123'
  );
  assert.equal(adminTargetReset.ok, false);

  // Same-shop Owner resetting Staff succeeds
  const validReset = authorizePasswordResetRequest(
    { uid: 'u_owner_a', role: 'OWNER', shopId: 'shop_a' },
    { role: 'STAFF', shopId: 'shop_a' },
    'NewStorePass@123'
  );
  assert.equal(validReset.ok, true);
});

// 8. Codebase regression checks
test('8. Codebase Regressions: Removed elevateToAdmin, fake reset-password 200 OK, and wildcard CORS', () => {
  const adminPage = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/AdminPage.tsx'), 'utf8');
  const serverCode = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  const storeCode = fs.readFileSync(path.resolve(process.cwd(), 'src/services/store.ts'), 'utf8');

  assert.equal(adminPage.includes('elevateToAdmin'), false, 'Dead elevateToAdmin backdoor must be removed');
  assert.equal(serverCode.includes('Password reset simulated successfully'), false, 'Simulated 200 OK reset-password fallback must be removed');
  assert.equal(serverCode.includes('app.use(cors())'), false, 'Wildcard cors() middleware must be removed');
  assert.ok(serverCode.includes('getConfiguredFirestore()'), 'Server routes must use configured Firestore database ID');
  assert.ok(storeCode.includes("where('shopId', '==', cleanShopId)"), 'UserService.subscribe must scope queries to shopId');
});

console.log('====================================================');
console.log(`Security Audit Suite Complete: ${passed} passed, ${failed} failed`);
console.log('====================================================');
if (failed > 0) {
  process.exit(1);
}
