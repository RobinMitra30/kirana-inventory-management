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

  const orgs = await getDocs(collection(db, 'organizations'));
  console.log(`organizations count: ${orgs.size}`);
  for (const org of orgs.docs) {
    console.log(`Org ID: ${org.id}`, org.data());
    for (const sub of ['purchaseOrders', 'grns', 'orders', 'pos', 'estimates']) {
      try {
        const s = await getDocs(collection(db, `organizations/${org.id}/${sub}`));
        console.log(`  subcollection ${sub}: ${s.size} docs`);
      } catch (e) {
        console.log(`  subcollection ${sub}: error ${e.message}`);
      }
    }
  }

  process.exit(0);
}

run();
