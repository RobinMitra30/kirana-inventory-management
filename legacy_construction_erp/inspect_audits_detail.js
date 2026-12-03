import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import fs from 'fs';

const firebaseConfig = JSON.parse(fs.readFileSync('./firebase-applet-config.json', 'utf8'));
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

async function run() {
  await signInWithEmailAndPassword(auth, process.env.KIRANA_SCRIPT_EMAIL || (() => { throw new Error("Missing KIRANA_SCRIPT_EMAIL"); })(), process.env.KIRANA_SCRIPT_PASSWORD || (() => { throw new Error("Missing KIRANA_SCRIPT_PASSWORD"); })());

  const auditSnap = await getDocs(collection(db, 'auditLogs'));
  console.log(`Scanning ${auditSnap.size} audit logs...`);
  
  auditSnap.forEach(d => {
    const data = d.data();
    if (['PRICE_VERIFICATION_APPROVED', 'FULL_PROCUREMENT_CREATED', 'MANUAL_DELETE_ALL', 'RESTORE_DELETED_PRODUCTS'].includes(data.action) ||
        (data.details && (data.details.includes('PO') || data.details.includes('GRN') || data.details.includes('Order'))) ||
        (data.action && (data.action.includes('PO') || data.action.includes('GRN') || data.action.includes('ORDER')))) {
      console.log(`\nLog ID: ${d.id}`);
      console.log(`  action: ${data.action}`);
      console.log(`  recordType: ${data.recordType}`);
      console.log(`  recordId: ${data.recordId}`);
      console.log(`  projectId: ${data.projectId}`);
      console.log(`  details: ${data.details}`);
      console.log(`  metadata:`, JSON.stringify(data.metadata || data.details || data.changes || data));
    }
  });

  process.exit(0);
}

run();
