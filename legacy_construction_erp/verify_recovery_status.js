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

  const cols = ['products', 'purchaseOrders', 'grns', 'stockMovements', 'stocks', 'purchaseRequisitions', 'materialRequirements', 'projects', 'vendors'];
  console.log("=== FIRESTORE COLLECTION AUDIT ===");
  for (const c of cols) {
    const snap = await getDocs(collection(db, c));
    console.log(`Collection '${c}': ${snap.size} active documents.`);
  }

  // Check PO approval info
  const poSnap = await getDocs(collection(db, 'purchaseOrders'));
  let legacyCount = 0;
  let missingApproverCount = 0;
  poSnap.forEach(d => {
    const data = d.data();
    if (!data.approvedByName || data.approvedByName === 'Legacy PO') {
      legacyCount++;
    }
    if (!data.approvedBy) {
      missingApproverCount++;
    }
  });
  console.log(`\nPO Approval Audit: ${legacyCount} legacy POs, ${missingApproverCount} missing approver IDs out of ${poSnap.size} POs.`);

  // Check products in catalog
  const prodSnap = await getDocs(collection(db, 'products'));
  const activeProds = prodSnap.docs.filter(d => !d.data().isDeleted);
  console.log(`Products Catalog Audit: ${activeProds.length} active products ready for display.`);

  process.exit(0);
}

run();
