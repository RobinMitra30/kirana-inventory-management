import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import fs from 'fs';

const firebaseConfig = JSON.parse(fs.readFileSync('./firebase-applet-config.json', 'utf8'));
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

async function run() {
  await signInWithEmailAndPassword(auth, "temp_auditor_3@system.local", "TemporaryPassword123!");
  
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
