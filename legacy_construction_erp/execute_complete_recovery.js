import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, doc, writeBatch } from 'firebase/firestore';
import fs from 'fs';

const firebaseConfig = JSON.parse(fs.readFileSync('./firebase-applet-config.json', 'utf8'));
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

async function commitInBatches(collectionName, items) {
  console.log(`\n=== Writing ${items.length} documents to '${collectionName}' ===`);
  const BATCH_SIZE = 250;
  let totalCommitted = 0;

  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    const chunk = items.slice(i, i + BATCH_SIZE);
    const batch = writeBatch(db);

    chunk.forEach(item => {
      const docRef = doc(db, collectionName, item.id);
      batch.set(docRef, item, { merge: true });
    });

    await batch.commit();
    totalCommitted += chunk.length;
    console.log(`  Committed ${totalCommitted}/${items.length} to '${collectionName}'`);
  }
  console.log(`Finished '${collectionName}'.`);
}

async function run() {
  console.log("Signing in with admin credentials...");
  await signInWithEmailAndPassword(auth, process.env.KIRANA_SCRIPT_EMAIL || (() => { throw new Error("Missing KIRANA_SCRIPT_EMAIL"); })(), process.env.KIRANA_SCRIPT_PASSWORD || (() => { throw new Error("Missing KIRANA_SCRIPT_PASSWORD"); })());
  console.log("Authenticated as ADMIN successfully.\n");

  const products = JSON.parse(fs.readFileSync('final_products_to_restore.json', 'utf8'));
  const pos = JSON.parse(fs.readFileSync('final_pos_to_update.json', 'utf8'));
  const grns = JSON.parse(fs.readFileSync('final_grns_to_update.json', 'utf8'));
  const movements = JSON.parse(fs.readFileSync('final_movements_to_create.json', 'utf8'));
  const stocks = JSON.parse(fs.readFileSync('final_stocks_to_update.json', 'utf8'));
  const prs = JSON.parse(fs.readFileSync('final_prs_to_restore.json', 'utf8'));

  // 1. Restore Products
  await commitInBatches('products', products);

  // 2. Update Purchase Orders
  await commitInBatches('purchaseOrders', pos);

  // 3. Update GRNs
  await commitInBatches('grns', grns);

  // 4. Create Stock Movements
  await commitInBatches('stockMovements', movements);

  // 5. Update Stocks
  await commitInBatches('stocks', stocks);

  // 6. Restore Purchase Requisitions
  await commitInBatches('purchaseRequisitions', prs);

  console.log("\n==============================================");
  console.log("ALL RESTORATIONS COMPLETED SUCCESSFULLY!");
  console.log("==============================================");
  process.exit(0);
}

run().catch(err => {
  console.error("FATAL ERROR DURING RECOVERY:", err);
  process.exit(1);
});
