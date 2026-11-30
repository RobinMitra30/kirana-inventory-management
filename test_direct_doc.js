import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, doc, getDoc, collection, getDocs } from 'firebase/firestore';
import fs from 'fs';

const firebaseConfig = JSON.parse(fs.readFileSync('./firebase-applet-config.json', 'utf8'));
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

async function run() {
  await signInWithEmailAndPassword(auth, process.env.KIRANA_SCRIPT_EMAIL || (() => { throw new Error("Missing KIRANA_SCRIPT_EMAIL"); })(), process.env.KIRANA_SCRIPT_PASSWORD || (() => { throw new Error("Missing KIRANA_SCRIPT_PASSWORD"); })());
  
  // Test direct getDoc on the known IDs
  const grnId = "qbAULSztrgWkjRoGKmmz";
  const poId = "9Jt9GLI6Ko6YWuE4cdXL";

  console.log(`Checking doc 'grns/${grnId}'...`);
  const grnSnap = await getDoc(doc(db, 'grns', grnId));
  console.log(`grn exists: ${grnSnap.exists()}`);
  if (grnSnap.exists()) {
    console.log("GRN data:", grnSnap.data());
  }

  console.log(`Checking doc 'purchaseOrders/${poId}'...`);
  const poSnap = await getDoc(doc(db, 'purchaseOrders', poId));
  console.log(`po exists: ${poSnap.exists()}`);
  if (poSnap.exists()) {
    console.log("PO data:", poSnap.data());
  }

  process.exit(0);
}

run();
