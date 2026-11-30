import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import fs from 'fs';

const firebaseConfig = JSON.parse(fs.readFileSync('./firebase-applet-config.json', 'utf8'));
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
// Connecting to (default) database!
const defaultDb = getFirestore(app);

async function run() {
  await signInWithEmailAndPassword(auth, process.env.KIRANA_SCRIPT_EMAIL || (() => { throw new Error("Missing KIRANA_SCRIPT_EMAIL"); })(), process.env.KIRANA_SCRIPT_PASSWORD || (() => { throw new Error("Missing KIRANA_SCRIPT_PASSWORD"); })());

  console.log("=== CHECKING (default) FIRESTORE DATABASE ===");
  try {
    const poSnap = await getDocs(collection(defaultDb, 'purchaseOrders'));
    console.log(`(default) purchaseOrders count: ${poSnap.size}`);
    poSnap.forEach(d => console.log("PO:", d.id, d.data().poNumber));
  } catch (e) {
    console.log("(default) purchaseOrders error:", e.message);
  }

  try {
    const grnSnap = await getDocs(collection(defaultDb, 'grns'));
    console.log(`(default) grns count: ${grnSnap.size}`);
    grnSnap.forEach(d => console.log("GRN:", d.id, d.data().grnNumber));
  } catch (e) {
    console.log("(default) grns error:", e.message);
  }

  process.exit(0);
}

run();
