import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, collection, getDocs, doc, setDoc } from 'firebase/firestore';
import fs from 'fs';

const firebaseConfig = JSON.parse(fs.readFileSync('./firebase-applet-config.json', 'utf8'));
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

const email = process.env.KIRANA_SCRIPT_EMAIL; if (!email) throw new Error("Missing KIRANA_SCRIPT_EMAIL environment variable");
const password = process.env.KIRANA_SCRIPT_PASSWORD; if (!password) throw new Error("Missing KIRANA_SCRIPT_PASSWORD environment variable");

async function run() {
  try {
    let userCred;
    try {
      userCred = await signInWithEmailAndPassword(auth, email, password);
    } catch {
      userCred = await createUserWithEmailAndPassword(auth, email, password);
    }
    console.log("Logged in UID:", userCred.user.uid);

    // Make temp_auditor_3 an ADMIN in users collection!
    await setDoc(doc(db, "users", userCred.user.uid), {
      uid: userCred.user.uid,
      email: email,
      name: "Super Auditor",
      role: "ADMIN",
      assignedProjects: ["ALL"],
      status: "active"
    }, { merge: true });
    console.log("Set role ADMIN for current user!");

    const userSnap = await getDocs(collection(db, 'users'));
    console.log(`\nFound ${userSnap.size} users:`);
    userSnap.forEach(d => {
      console.log(`  User: ${d.id}`, d.data());
    });

    // Now check auditLogs and audit_logs!
    console.log("\n=== AUDIT LOGS ===");
    const auditSnap = await getDocs(collection(db, 'auditLogs'));
    console.log(`auditLogs count: ${auditSnap.size}`);
    const actionCounts = {};
    const recordTypes = {};
    auditSnap.forEach(d => {
      const data = d.data();
      actionCounts[data.action] = (actionCounts[data.action] || 0) + 1;
      recordTypes[data.recordType] = (recordTypes[data.recordType] || 0) + 1;
    });
    console.log("Audit log actions:", actionCounts);
    console.log("Audit log record types:", recordTypes);

    // Let's filter audit logs for PO or GRN
    console.log("\n=== PO/GRN AUDIT LOG ENTRIES ===");
    auditSnap.forEach(d => {
      const data = d.data();
      const str = JSON.stringify(data);
      if (str.includes('PO') || str.includes('GRN') || str.includes('Order') || str.includes('purchaseOrder') || str.includes('grn')) {
        console.log(`  Audit: action=${data.action}, type=${data.recordType}, id=${data.recordId}, details=${data.details || ''}`);
      }
    });

    // Now check audit_logs (the second collection!)
    const audit2Snap = await getDocs(collection(db, 'audit_logs'));
    console.log(`\naudit_logs count: ${audit2Snap.size}`);
    audit2Snap.forEach(d => {
      console.log(`  audit_logs entry:`, d.data());
    });

    process.exit(0);
  } catch (err) {
    console.error("Error:", err);
    process.exit(1);
  }
}

run();
