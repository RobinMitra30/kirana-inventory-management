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

  const auditSnap = await getDocs(collection(db, 'auditLogs'));
  const allLogs = [];
  auditSnap.forEach(d => {
    allLogs.push({ id: d.id, ...d.data() });
  });

  fs.writeFileSync('./all_audit_logs.json', JSON.stringify(allLogs, null, 2));
  console.log(`Wrote ${allLogs.length} audit logs to all_audit_logs.json`);

  // Summarize by action and check for any deleted/moved records
  const byAction = {};
  allLogs.forEach(l => {
    byAction[l.action] = (byAction[l.action] || 0) + 1;
  });
  console.log("Actions count:", byAction);

  // Check if any audit logs contain document snapshots or beforeState / afterState
  const withStates = allLogs.filter(l => l.beforeState || l.afterState || l.records || l.items || l.deletedRecords || l.poData);
  console.log(`Audit logs with beforeState/afterState/items: ${withStates.length}`);
  withStates.forEach(l => {
    console.log(`Log ${l.id} (${l.action}):`, JSON.stringify(l));
  });

  process.exit(0);
}

run();
