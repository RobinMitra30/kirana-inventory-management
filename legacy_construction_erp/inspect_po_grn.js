import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import fs from 'fs';

const firebaseConfig = JSON.parse(fs.readFileSync('./firebase-applet-config.json', 'utf8'));
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

const email = process.env.KIRANA_SCRIPT_EMAIL; if (!email) throw new Error("Missing KIRANA_SCRIPT_EMAIL environment variable");
const password = process.env.KIRANA_SCRIPT_PASSWORD; if (!password) throw new Error("Missing KIRANA_SCRIPT_PASSWORD environment variable");

async function inspect() {
  try {
    try {
      await signInWithEmailAndPassword(auth, email, password);
      console.log("Signed in successfully.");
    } catch (e) {
      await createUserWithEmailAndPassword(auth, email, password);
      console.log("Created user and signed in.");
    }

    console.log("\n=== 1. FETCHING ALL PURCHASE ORDERS ===");
    const poSnap = await getDocs(collection(db, 'purchaseOrders'));
    console.log(`Total documents found in 'purchaseOrders': ${poSnap.size}`);
    const pos = [];
    poSnap.forEach(d => {
      pos.push({ id: d.id, ...d.data() });
    });

    pos.forEach((po, idx) => {
      console.log(`\nPO #${idx + 1}:`);
      console.log(`  ID: ${po.id}`);
      console.log(`  poNumber: ${po.poNumber}`);
      console.log(`  status: ${po.status}`);
      console.log(`  isDeleted: ${po.isDeleted}`);
      console.log(`  deletedAt: ${po.deletedAt}`);
      console.log(`  deleteReason: ${po.deleteReason}`);
      console.log(`  archived: ${po.archived}`);
      console.log(`  hidden: ${po.hidden}`);
      console.log(`  active: ${po.active}`);
      console.log(`  vendorId: ${po.vendorId}, vendorName: ${po.vendorName}`);
      console.log(`  projectId: ${po.projectId}, projectName: ${po.projectName}`);
      console.log(`  totalAmount: ${po.totalAmount}`);
      console.log(`  items count: ${po.items?.length || 0}`);
      console.log(`  paymentHistory count: ${po.paymentHistory?.length || 0}`);
      console.log(`  approvalHistory count: ${po.approvalHistory?.length || 0}`);
      console.log(`  all keys: ${Object.keys(po).join(', ')}`);
    });

    console.log("\n=== 2. FETCHING ALL GRNs ===");
    const grnSnap = await getDocs(collection(db, 'grns'));
    console.log(`Total documents found in 'grns': ${grnSnap.size}`);
    const grns = [];
    grnSnap.forEach(d => {
      grns.push({ id: d.id, ...d.data() });
    });

    grns.forEach((grn, idx) => {
      console.log(`\nGRN #${idx + 1}:`);
      console.log(`  ID: ${grn.id}`);
      console.log(`  grnNumber: ${grn.grnNumber}`);
      console.log(`  status: ${grn.status}`);
      console.log(`  isDeleted: ${grn.isDeleted}`);
      console.log(`  deletedAt: ${grn.deletedAt}`);
      console.log(`  deleteReason: ${grn.deleteReason}`);
      console.log(`  archived: ${grn.archived}`);
      console.log(`  hidden: ${grn.hidden}`);
      console.log(`  active: ${grn.active}`);
      console.log(`  poId: ${grn.poId}, poNumber: ${grn.poNumber}`);
      console.log(`  vendorId: ${grn.vendorId}, vendorName: ${grn.vendorName}`);
      console.log(`  projectId: ${grn.projectId}, projectName: ${grn.projectName}`);
      console.log(`  items count: ${grn.items?.length || 0}`);
      console.log(`  all keys: ${Object.keys(grn).join(', ')}`);
    });

  } catch (err) {
    console.error("Inspection error:", err);
  }
}

inspect();
