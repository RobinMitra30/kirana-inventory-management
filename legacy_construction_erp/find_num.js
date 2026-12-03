import { Firestore } from '@google-cloud/firestore';
import fs from 'fs';

const firebaseConfig = JSON.parse(fs.readFileSync('./firebase-applet-config.json', 'utf8'));
const db = new Firestore({
  projectId: process.env.FIREBASE_PROJECT_ID,
  databaseId: firebaseConfig.firestoreDatabaseId,
  credentials: {
    client_email: process.env.FIREBASE_CLIENT_EMAIL,
    private_key: (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
  }
});

async function find4800Num() {
  const collections = ['purchaseOrders', 'grns', 'materialPriceHistory', 'stockMovements', 'stocks', 'payments', 'expenses', 'bills', 'purchaseRequisitions', 'materialRequirements', 'vendors'];
  for (const c of collections) {
    try {
      const snap = await db.collection(c).get();
      snap.forEach(d => {
        const data = d.data();
        const jsonStr = JSON.stringify(data);
        if (jsonStr.includes('4800') || jsonStr.includes('80000') || jsonStr.includes('85420')) {
          console.log(`Match in ${c}/${d.id}:`, jsonStr.slice(0, 200));
        }
      });
    } catch(e) {}
  }
  process.exit(0);
}
find4800Num();
