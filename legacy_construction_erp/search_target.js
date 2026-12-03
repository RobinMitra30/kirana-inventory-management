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

async function run() {
  const cols = ['purchaseOrders', 'grns', 'materialPriceHistory', 'stockMovements', 'stocks', 'products', 'audit_logs', 'payments', 'expenses', 'bills', 'vendors', 'purchaseRequisitions', 'materialRequirements'];
  for (const col of cols) {
    try {
      const snap = await db.collection(col).get();
      snap.forEach(d => {
        const s = JSON.stringify(d.data());
        if (s.includes('80000') || s.includes('80,000') || s.includes('85420')) {
          console.log(`FOUND ${col}/${d.id}:`, s.slice(0, 300));
        }
      });
    } catch (e) {
      console.error(col, e.message);
    }
  }
  process.exit(0);
}
run();
