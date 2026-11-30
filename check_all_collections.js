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
  
  const productsSnap = await getDocs(collection(db, 'products'));
  console.log(`Total documents in 'products': ${productsSnap.size}`);
  
  let deletedCount = 0;
  let activeCount = 0;
  productsSnap.forEach(doc => {
    const data = doc.data();
    if (data.isDeleted) deletedCount++;
    else activeCount++;
  });
  console.log(`Active products: ${activeCount}, isDeleted products: ${deletedCount}`);
  if (productsSnap.size > 0) {
    console.log("Sample product doc:", JSON.stringify(productsSnap.docs[0].data(), null, 2));
  }

  // Also check other potential product collections: materials, items, inventory, etc.
  const collectionsToCheck = [
    'products', 'materials', 'items', 'catalog', 'stocks', 'inventory', 'stockMovements',
    'purchaseRequisitions', 'purchaseOrders', 'grns', 'virtualWarehouseReceipts',
    'materialPriceHistory', 'auditLogs', 'reservations', 'payments', 'vendorLedger',
    'deliveryChallans', 'projectReturns'
  ];

  console.log("\n--- Checking Collection Document Counts ---");
  for (const col of collectionsToCheck) {
    try {
      const snap = await getDocs(collection(db, col));
      let act = 0;
      let del = 0;
      snap.forEach(d => {
        if (d.data().isDeleted) del++;
        else act++;
      });
      console.log(`Collection '${col}': Total = ${snap.size} (Active: ${act}, isDeleted: ${del})`);
    } catch (e) {
      console.log(`Collection '${col}': ERROR: ${e.message}`);
    }
  }

  process.exit(0);
}

run();
