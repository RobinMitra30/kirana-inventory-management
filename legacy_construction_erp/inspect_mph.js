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
  
  console.log("=== INSPECTING materialPriceHistory ===");
  const mphSnap = await getDocs(collection(db, 'materialPriceHistory'));
  console.log(`materialPriceHistory count: ${mphSnap.size}`);
  mphSnap.docs.slice(0, 5).forEach((d, idx) => {
    console.log(`\nPrice History #${idx + 1}:`);
    console.log(JSON.stringify(d.data(), null, 2));
  });

  process.exit(0);
}

run();
