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

  const grnsSnap = await getDocs(collection(db, 'grns'));
  const grns = [];
  grnsSnap.forEach(d => grns.push({ id: d.id, ...d.data() }));

  const vwrSnap = await getDocs(collection(db, 'virtualWarehouseReceipts'));
  const vwrs = [];
  vwrSnap.forEach(d => vwrs.push({ id: d.id, ...d.data() }));

  const resSnap = await getDocs(collection(db, 'reservations'));
  const reservations = [];
  resSnap.forEach(d => reservations.push({ id: d.id, ...d.data() }));

  const retSnap = await getDocs(collection(db, 'projectReturns'));
  const projectReturns = [];
  retSnap.forEach(d => projectReturns.push({ id: d.id, ...d.data() }));

  const posSnap = await getDocs(collection(db, 'purchaseOrders'));
  const pos = [];
  posSnap.forEach(d => pos.push({ id: d.id, ...d.data() }));

  console.log(`GRNs: ${grns.length}, VWRs: ${vwrs.length}, Reservations: ${reservations.length}, ProjectReturns: ${projectReturns.length}, POs: ${pos.length}`);

  fs.writeFileSync('all_grns.json', JSON.stringify(grns, null, 2));
  fs.writeFileSync('all_vwrs.json', JSON.stringify(vwrs, null, 2));
  fs.writeFileSync('all_reservations.json', JSON.stringify(reservations, null, 2));
  fs.writeFileSync('all_project_returns.json', JSON.stringify(projectReturns, null, 2));
  fs.writeFileSync('all_pos.json', JSON.stringify(pos, null, 2));

  // Let's inspect sample GRN
  console.log("Sample GRN:", JSON.stringify(grns[0], null, 2));
  // Sample VWR
  console.log("Sample VWR:", JSON.stringify(vwrs[0], null, 2));

  process.exit(0);
}

run();
