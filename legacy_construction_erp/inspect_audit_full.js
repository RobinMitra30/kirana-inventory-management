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
  
  const snap = await getDocs(collection(db, 'auditLogs'));
  console.log(`Total audit logs: ${snap.size}`);

  const actions = new Map();
  const productMentions = [];
  const poApprovals = [];
  const allLogs = [];

  snap.forEach(d => {
    const data = { id: d.id, ...d.data() };
    allLogs.push(data);
    actions.set(data.action, (actions.get(data.action) || 0) + 1);

    const str = JSON.stringify(data);
    if (str.includes('PRODUCT') || str.includes('Product') || str.includes('material') || str.includes('Material')) {
      productMentions.push(data);
    }

    if (data.action && (data.action.includes('PO') || data.action.includes('APPROV') || data.action.includes('ORDER'))) {
      poApprovals.push(data);
    }
  });

  console.log("Actions breakdown:", Object.fromEntries(actions));
  console.log(`Product mentions in audit logs: ${productMentions.length}`);
  console.log(`PO / Approval logs in audit logs: ${poApprovals.length}`);

  fs.writeFileSync('all_audit_logs_full.json', JSON.stringify(allLogs, null, 2));
  fs.writeFileSync('product_audit_mentions.json', JSON.stringify(productMentions.slice(0, 30), null, 2));
  fs.writeFileSync('po_approvals_audit.json', JSON.stringify(poApprovals, null, 2));

  process.exit(0);
}

run();
