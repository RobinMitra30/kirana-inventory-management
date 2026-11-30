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

  const mrSnap = await getDocs(collection(db, 'materialRequirements'));
  const mrItems = new Map();
  mrSnap.forEach(d => {
    const data = d.data();
    (data.items || []).forEach(item => {
      if (item.productId) {
        mrItems.set(item.productId, {
          productId: item.productId,
          productName: item.productName,
          category: item.category,
          uom: item.uom,
          sku: item.sku,
          brand: item.brand,
          unitPrice: item.estimatedUnitPrice || item.unitPrice
        });
      }
    });
  });

  console.log(`Found ${mrItems.size} items in materialRequirements!`);
  fs.writeFileSync('mr_items.json', JSON.stringify(Array.from(mrItems.values()), null, 2));
  process.exit(0);
}

run();
