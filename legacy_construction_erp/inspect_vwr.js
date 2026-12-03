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
  
  console.log("=== INSPECTING virtualWarehouseReceipts ===");
  const vSnap = await getDocs(collection(db, 'virtualWarehouseReceipts'));
  console.log(`virtualWarehouseReceipts count: ${vSnap.size}`);
  vSnap.docs.slice(0, 10).forEach((d, idx) => {
    console.log(`\nReceipt #${idx + 1} (ID: ${d.id}):`);
    console.log(JSON.stringify(d.data(), null, 2));
  });

  process.exit(0);
}

run();
