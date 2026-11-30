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

  console.log("=== INSPECTING vendors ===");
  const vSnap = await getDocs(collection(db, 'vendors'));
  console.log(`Vendors count: ${vSnap.size}`);
  vSnap.docs.forEach(d => {
    const data = d.data();
    console.log(`Vendor ${d.id} (${data.name || data.companyName}):`, {
      keys: Object.keys(data),
      orders: data.orders?.length || data.purchaseOrders?.length || 0,
      totalOrders: data.totalOrders,
      outstandingBalance: data.outstandingBalance,
      poCount: data.poCount,
      orderHistory: data.orderHistory?.length || 0
    });
    if (data.purchaseOrders || data.orders || data.orderHistory) {
      console.log("  HAS ORDERS DATA:", JSON.stringify(data.purchaseOrders || data.orders || data.orderHistory));
    }
  });

  process.exit(0);
}

run();
