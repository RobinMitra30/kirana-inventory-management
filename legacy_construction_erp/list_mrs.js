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

async function listAllMRs() {
  const snap = await db.collection('materialRequirements').get();
  console.log('Total MRs:', snap.size);
  snap.forEach(d => {
    const data = d.data();
    console.log(
      (data.mrNumber || d.id).padEnd(14),
      '| Proj:', (data.projectName || data.projectId || '').padEnd(20),
      '| Date:', (data.createdAt || '').slice(0, 10),
      '| Items:', (data.items || []).map(i => `${i.productName || i.name} (${i.quantityRequested || i.procurementQuantity})`).join(', ')
    );
  });
  process.exit(0);
}
listAllMRs();
