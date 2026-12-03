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

async function run() {
  try {
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch {
      await createUserWithEmailAndPassword(auth, email, password);
    }
    console.log("Logged in.");

    const candidateCollections = [
      'purchaseOrders',
      'purchase_orders',
      'purchaseorders',
      'orders',
      'pos',
      'PurchaseOrders',
      'grns',
      'grn',
      'goodsReceivedNotes',
      'goods_received_notes',
      'goodsReceiptNotes',
      'GRNs',
      'auditLogs',
      'audit_logs',
      'deletedRecords',
      'deleted_records',
      'recycleBin',
      'recycle_bin',
      'trash',
      'archive',
      'archives',
      'archived',
      'purchaseRequisitions',
      'materialRequisitions',
      'stockMovements',
      'stocks',
      'products',
      'projects',
      'vendors',
      'deliveryChallans',
      'virtualWarehouseReceipts',
      'vendorDeliveryDocuments',
      'materialRequirements'
    ];

    console.log("Scanning candidate collections...");
    for (const colName of candidateCollections) {
      try {
        const snap = await getDocs(collection(db, colName));
        if (snap.size > 0) {
          console.log(`[FOUND] Collection "${colName}": ${snap.size} documents`);
        } else {
          // console.log(`Collection "${colName}": 0 documents`);
        }
      } catch (err) {
        console.log(`Error checking "${colName}":`, err.message);
      }
    }

    // Check projects and vendors for subcollections
    const projSnap = await getDocs(collection(db, 'projects'));
    console.log(`\nChecking projects (${projSnap.size} projects)...`);
    for (const pDoc of projSnap.docs) {
      for (const sub of ['purchaseOrders', 'grns', 'orders', 'pos']) {
        try {
          const sSnap = await getDocs(collection(db, `projects/${pDoc.id}/${sub}`));
          if (sSnap.size > 0) {
            console.log(`[FOUND] Subcollection "projects/${pDoc.id}/${sub}": ${sSnap.size} docs`);
          }
        } catch (e) {}
      }
    }

    // Inspect audit logs
    try {
      const auditSnap = await getDocs(collection(db, 'auditLogs'));
      console.log(`\nauditLogs size: ${auditSnap.size}`);
      auditSnap.docs.slice(0, 10).forEach(d => {
        console.log("  Audit:", JSON.stringify(d.data()));
      });
    } catch (e) {}

    // Inspect stockMovements
    try {
      const smSnap = await getDocs(collection(db, 'stockMovements'));
      console.log(`\nstockMovements size: ${smSnap.size}`);
      const poSm = smSnap.docs.filter(d => {
        const data = d.data();
        return data.referenceType === 'PO' || data.referenceType === 'GRN' || (data.referenceNumber && (data.referenceNumber.startsWith('PO') || data.referenceNumber.startsWith('GRN')));
      });
      console.log(`stockMovements with PO/GRN reference: ${poSm.length}`);
      poSm.forEach(d => {
        console.log("  SM with PO/GRN:", JSON.stringify(d.data()));
      });
    } catch (e) {}

    // Inspect vendors
    try {
      const vendorSnap = await getDocs(collection(db, 'vendors'));
      console.log(`\nvendors size: ${vendorSnap.size}`);
      vendorSnap.docs.forEach(d => {
        const data = d.data();
        console.log(`  Vendor ${d.id}: ${data.name || data.companyName}, poCount: ${data.purchaseOrdersCount || data.poCount || 0}`);
      });
    } catch (e) {}

    // Inspect purchaseRequisitions
    try {
      const prSnap = await getDocs(collection(db, 'purchaseRequisitions'));
      console.log(`\npurchaseRequisitions size: ${prSnap.size}`);
      prSnap.docs.forEach(d => {
        const data = d.data();
        if (data.poId || data.poNumber || data.status === 'ORDERED' || data.status === 'PO_CREATED') {
          console.log(`  PR ${d.id} has PO ref: poId=${data.poId}, poNumber=${data.poNumber}, status=${data.status}`);
        }
      });
    } catch (e) {}

    process.exit(0);
  } catch (err) {
    console.error("Run error:", err);
    process.exit(1);
  }
}

run();
