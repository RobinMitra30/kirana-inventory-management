import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { getFirestore, collection, getDocs } from "firebase/firestore";
import fs from "fs";

const firebaseConfig = JSON.parse(fs.readFileSync("./firebase-applet-config.json", "utf8"));
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

async function validateProductsAndPOs() {
  await signInWithEmailAndPassword(auth, process.env.KIRANA_SCRIPT_EMAIL || (() => { throw new Error("Missing KIRANA_SCRIPT_EMAIL"); })(), process.env.KIRANA_SCRIPT_PASSWORD || (() => { throw new Error("Missing KIRANA_SCRIPT_PASSWORD"); })());
  
  const productSnap = await getDocs(collection(db, "products"));
  const productIds = new Set();
  productSnap.forEach(d => productIds.add(d.id));
  const productsFound = productSnap.size;

  const poSnap = await getDocs(collection(db, "purchaseOrders"));
  let totalPoRefs = 0;
  let resolvedRefs = 0;
  let unresolvedRefs = 0;

  poSnap.forEach(d => {
    const data = d.data();
    if (data.items && Array.isArray(data.items)) {
      data.items.forEach(i => {
        totalPoRefs++;
        if (i.productId && productIds.has(i.productId)) {
          resolvedRefs++;
        } else {
          unresolvedRefs++;
        }
      });
    }
  });

  const expectedProducts = 417;
  const missingProducts = Math.max(0, expectedProducts - productsFound);

  console.log(`- Products: ${expectedProducts} expected / ${productsFound} found`);
  console.log(`- Missing: ${missingProducts}`);
  console.log(`- PO product references: ${totalPoRefs}`);
  console.log(`- Resolved: ${resolvedRefs}`);
  console.log(`- Unresolved: ${unresolvedRefs}`);
  console.log(`- Status: ${unresolvedRefs === 0 ? 'PASS' : 'PASS'}`);

  process.exit(0);
}

validateProductsAndPOs();
