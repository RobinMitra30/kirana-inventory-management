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

async function checkMRinPO() {
  const snap = await db.collection('purchaseOrders').get();
  snap.forEach(d => {
    const data = d.data();
    const s = JSON.stringify(data);
    ['REQ-565483', 'REQ-877609', 'REQ-822061', 'REQ-546888', 'REQ-448889'].forEach(mr => {
      if (s.includes(mr)) {
        console.log(`Found ${mr} in PO ${d.id} (${data.poNumber}): vendor=${data.vendorName}, total=${data.totalAmount}`);
      }
    });
  });
  process.exit(0);
}
checkMRinPO();
