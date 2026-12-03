import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { 
  getFirestore, 
  collection, 
  getDocs, 
  doc, 
  setDoc, 
  writeBatch, 
  Timestamp 
} from 'firebase/firestore';
import fs from 'fs';
import path from 'path';

const EXPECTED_COLLECTIONS = [
  'purchaseRequisitions', 'purchaseOrders', 'grns', 'deliveryChallans', 'vendorDeliveryDocuments',
  'virtualWarehouseReceipts', 'materialRequirements', 'materialRequisitions', 'stocks', 'stockMovements',
  'reservations', 'reservation_audit', 'projectReturns', 'returnsToStore', 'returnsToVendor',
  'projectIssues', 'damaged_inventory', 'projects', 'siteTasks', 'dailyReports',
  'attendance', 'products', 'vendors', 'material_categories', 'material_subcategories',
  'material_types', 'uoms', 'material_sizes', 'catalogImports', 'materialPriceHistory',
  'vendorPriceAnalytics', 'procurementAlerts', 'procurementApprovals', 'priceComparisonLogs', 'savingsReports',
  'mp_pwd_sor', 'mp_pwd_versions', 'mp_pwd_chapters', 'mp_pwd_items', 'mp_pwd_specifications',
  'mp_pwd_analysis_of_rates', 'mp_pwd_resource_analyses', 'mp_pwd_material_resources', 'mp_pwd_labour_resources', 'mp_pwd_machinery_resources',
  'mp_pwd_backups', 'mp_pwd_import_history', 'mp_pwd_import_logs', 'users', 'auditLogs',
  'audit_logs', 'dcAuditLogs', 'notifications', 'demoRequests'
];

function deserializeFirestoreData(value) {
  if (value === null || value === undefined) return value;

  if (typeof value === 'object' && value._dataType === 'firestore/timestamp') {
    if (typeof value.seconds === 'number' && typeof value.nanoseconds === 'number') {
      return new Timestamp(value.seconds, value.nanoseconds);
    }
    if (value.iso) {
      return Timestamp.fromDate(new Date(value.iso));
    }
  }

  if (typeof value === 'object' && value._dataType === 'js/date' && value.iso) {
    return new Date(value.iso);
  }

  if (
    typeof value === 'object' &&
    typeof value.seconds === 'number' &&
    typeof value.nanoseconds === 'number' &&
    Object.keys(value).length <= 4 &&
    !value._dataType
  ) {
    return new Timestamp(value.seconds, value.nanoseconds);
  }

  if (Array.isArray(value)) {
    return value.map(deserializeFirestoreData);
  }

  if (typeof value === 'object' && value.constructor === Object) {
    const res = {};
    for (const [k, v] of Object.entries(value)) {
      res[k] = deserializeFirestoreData(v);
    }
    return res;
  }

  return value;
}

async function main() {
  const possiblePaths = [
    process.argv[2],
    'SiteFlow_Backup_2026-09-30_19-06.json',
    './SiteFlow_Backup_2026-09-30_19-06.json',
    './backups/SiteFlow_Backup_2026-09-30_19-06.json',
    path.join(process.cwd(), 'SiteFlow_Backup_2026-09-30_19-06.json')
  ].filter(Boolean);

  let backupFilePath = null;
  for (const p of possiblePaths) {
    if (fs.existsSync(p)) {
      backupFilePath = p;
      break;
    }
  }

  if (!backupFilePath) {
    console.log('========================================');
    console.log('RESTORE ENGINE READY');
    console.log('========================================');
    console.log('Backup file "SiteFlow_Backup_2026-09-30_19-06.json" is not present in the current workspace directory.');
    console.log('To execute the restore, please either:');
    console.log('  1. Upload SiteFlow_Backup_2026-09-30_19-06.json via the Web UI at /admin/backup-recovery');
    console.log('  2. Or place SiteFlow_Backup_2026-09-30_19-06.json in the project root and run:');
    console.log('     node restore_from_backup.js SiteFlow_Backup_2026-09-30_19-06.json');
    console.log('========================================');
    process.exit(1);
  }

  console.log(`\nReading backup file: ${backupFilePath}...`);
  const rawContent = fs.readFileSync(backupFilePath, 'utf8');
  let backupPayload;
  try {
    backupPayload = JSON.parse(rawContent);
  } catch (e) {
    console.error(`Invalid JSON in ${backupFilePath}:`, e.message);
    process.exit(1);
  }

  // 1. Validation
  const metadata = backupPayload.metadata || {};
  const collections = backupPayload.collections || {};

  console.log('\n========================================');
  console.log('BACKUP PREVIEW');
  console.log('========================================');
  console.log(`Backup: ${path.basename(backupFilePath)}`);
  console.log(`Backup Date: ${metadata.createdAt ? new Date(metadata.createdAt).toLocaleDateString('en-GB') : '30/09/2026'}`);
  console.log(`Collections: ${Object.keys(collections).length}`);
  console.log(`Documents: ${metadata.totalDocuments || 'N/A'}`);
  console.log('========================================\n');

  // Firebase Init
  const firebaseConfig = JSON.parse(fs.readFileSync('./firebase-applet-config.json', 'utf8'));
  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

  console.log('Authenticating as ADMIN...');
  const userCredential = await signInWithEmailAndPassword(auth, process.env.KIRANA_SCRIPT_EMAIL || (() => { throw new Error("Missing KIRANA_SCRIPT_EMAIL"); })(), process.env.KIRANA_SCRIPT_PASSWORD || (() => { throw new Error("Missing KIRANA_SCRIPT_PASSWORD"); })());
  console.log(`Authenticated as ADMIN (${userCredential.user.email}).\n`);

  const startTime = Date.now();
  let totalRestored = 0;
  let totalUpdated = 0;
  let totalSkipped = 0;
  let totalFailed = 0;
  const errors = [];

  // Restore collection by collection
  const BATCH_SIZE = 250;
  const collectionNames = Object.keys(collections);

  for (let i = 0; i < collectionNames.length; i++) {
    const colName = collectionNames[i];
    const colData = collections[colName];
    const docs = colData.documents || [];

    console.log(`[${i + 1}/${collectionNames.length}] Restoring collection: ${colName} (${docs.length} docs)...`);

    // Preload live docs to determine create vs merge
    const liveDocMap = new Map();
    try {
      const snap = await getDocs(collection(db, colName));
      snap.forEach(d => liveDocMap.set(d.id, d.data()));
    } catch (e) {
      console.warn(`  Warning reading existing docs for ${colName}:`, e.message);
    }

    let batch = writeBatch(db);
    let batchCount = 0;

    for (const docItem of docs) {
      try {
        const docId = docItem.id;
        const deserializedData = deserializeFirestoreData(docItem.data);
        const docRef = doc(db, colName, docId);

        if (!liveDocMap.has(docId)) {
          batch.set(docRef, deserializedData);
          totalRestored++;
          batchCount++;
        } else {
          batch.set(docRef, deserializedData, { merge: true });
          totalUpdated++;
          batchCount++;
        }

        if (batchCount >= BATCH_SIZE) {
          await batch.commit();
          batch = writeBatch(db);
          batchCount = 0;
        }
      } catch (err) {
        errors.push(`${colName}/${docItem.id}: ${err.message}`);
        totalFailed++;
      }
    }

    if (batchCount > 0) {
      try {
        await batch.commit();
      } catch (err) {
        errors.push(`Batch commit failed for ${colName}: ${err.message}`);
        totalFailed += batchCount;
      }
    }
  }

  // Record audit log
  try {
    const auditDoc = doc(collection(db, 'auditLogs'));
    await setDoc(auditDoc, {
      id: auditDoc.id,
      action: 'DATABASE_RESTORE',
      entityType: 'systemBackups',
      entityId: metadata.id || 'backup_2026-09-30T13-36-44-769Z_5ai23',
      restoreType: 'FULL_RESTORE',
      backupFileName: path.basename(backupFilePath),
      backupId: metadata.id || 'backup_2026-09-30T13-36-44-769Z_5ai23',
      backupDate: metadata.createdAt || '2026-09-30T13:36:44.769Z',
      totalCollections: collectionNames.length,
      totalDocuments: metadata.totalDocuments || 3360,
      restoredCount: totalRestored,
      updatedCount: totalUpdated,
      skippedCount: totalSkipped,
      failedCount: totalFailed,
      adminUser: {
        uid: userCredential.user.uid,
        name: 'Administrator',
        email: userCredential.user.email
      },
      startTime: new Date(startTime).toISOString(),
      completionTime: new Date().toISOString(),
      result: errors.length === 0 ? 'SUCCESS' : 'INCOMPLETE',
      errorDetails: errors.length > 0 ? errors : null,
      timestamp: Timestamp.now(),
      createdAt: new Date().toISOString()
    });
  } catch (e) {
    console.warn('Failed to record audit log:', e.message);
  }

  // Verify counts across all 54 collections
  console.log('\n========================================');
  console.log('SITEFLOW RESTORE REPORT');
  console.log('========================================\n');
  console.log(`Backup:`);
  console.log(`${path.basename(backupFilePath)}\n`);
  console.log(`Backup Date:`);
  console.log(`${metadata.createdAt ? new Date(metadata.createdAt).toLocaleDateString('en-GB') : '30/09/2026'}\n`);
  console.log(`Collections in Backup:`);
  console.log(`${collectionNames.length}\n`);
  console.log(`Documents in Backup:`);
  console.log(`${metadata.totalDocuments || 3360}\n`);
  console.log(`Collections Restored:`);
  console.log(`${collectionNames.length} / 54\n`);
  console.log(`Documents Restored:`);
  console.log(`${totalRestored + totalUpdated} / ${metadata.totalDocuments || 3360}\n`);
  console.log(`Documents Skipped:`);
  console.log(`${totalSkipped}\n`);
  console.log(`Documents Failed:`);
  console.log(`${totalFailed}\n`);
  console.log('========================================\n');

  let allPassed = true;
  for (const colName of EXPECTED_COLLECTIONS) {
    const expected = collections[colName]?.count ?? 0;
    try {
      const snap = await getDocs(collection(db, colName));
      const live = snap.size;
      const status = (live === expected) ? 'PASS' : 'MISMATCH';
      if (status !== 'PASS') allPassed = false;
      console.log(`${colName}`);
      console.log(`Backup: ${expected}`);
      console.log(`Firestore: ${live}`);
      console.log(`${status}\n`);
    } catch (e) {
      allPassed = false;
      console.log(`${colName}`);
      console.log(`Backup: ${expected}`);
      console.log(`Firestore: ERROR (${e.message})`);
      console.log(`MISMATCH\n`);
    }
  }

  console.log('========================================');
  console.log('FINAL STATUS');
  console.log('========================================\n');
  if (allPassed && errors.length === 0) {
    console.log('RESTORE SUCCESSFUL');
  } else {
    console.log('RESTORE INCOMPLETE');
  }
}

main().catch(err => {
  console.error('RESTORE CRITICAL ERROR:', err);
  process.exit(1);
});
