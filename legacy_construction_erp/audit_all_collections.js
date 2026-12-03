import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import fs from 'fs';

const firebaseConfig = JSON.parse(fs.readFileSync('./firebase-applet-config.json', 'utf8'));
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

async function runAudit() {
  await signInWithEmailAndPassword(auth, process.env.KIRANA_SCRIPT_EMAIL || (() => { throw new Error("Missing KIRANA_SCRIPT_EMAIL"); })(), process.env.KIRANA_SCRIPT_PASSWORD || (() => { throw new Error("Missing KIRANA_SCRIPT_PASSWORD"); })());
  
  const colNames = [
    'purchaseOrders', 'purchaseRequisitions', 'grns', 'virtualWarehouseReceipts',
    'materialPriceHistory', 'auditLogs', 'audit_logs', 'vendors', 'products',
    'stocks', 'stockMovements', 'deliveryChallans', 'projectReturns', 'systemBackups',
    'projects', 'reservations', 'materialRequirements', 'materialRequisitions'
  ];

  const allData = {};

  for (const name of colNames) {
    try {
      const snap = await getDocs(collection(db, name));
      allData[name] = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      console.log(`Loaded ${allData[name].length} docs from ${name}`);
    } catch (e) {
      console.log(`Failed loading ${name}: ${e.message}`);
      allData[name] = [];
    }
  }

  fs.writeFileSync('audit_dump_complete.json', JSON.stringify(allData, null, 2));
  console.log('Complete dump written to audit_dump_complete.json');
  process.exit(0);
}

runAudit().catch(err => {
  console.error(err);
  process.exit(1);
});
