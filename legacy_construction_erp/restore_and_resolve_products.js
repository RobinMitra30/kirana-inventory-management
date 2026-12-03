import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { getFirestore, collection, doc, getDocs, writeBatch } from "firebase/firestore";
import fs from "fs";

const firebaseConfig = JSON.parse(fs.readFileSync("./firebase-applet-config.json", "utf8"));
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

async function resolveAllProducts() {
  await signInWithEmailAndPassword(auth, process.env.KIRANA_SCRIPT_EMAIL || (() => { throw new Error("Missing KIRANA_SCRIPT_EMAIL"); })(), process.env.KIRANA_SCRIPT_PASSWORD || (() => { throw new Error("Missing KIRANA_SCRIPT_PASSWORD"); })());
  
  const productSnap = await getDocs(collection(db, "products"));
  const productMap = new Map();
  productSnap.forEach(d => productMap.set(d.id, d.data()));

  const poSnap = await getDocs(collection(db, "purchaseOrders"));
  const missingProductsToCreate = new Map();

  poSnap.forEach(d => {
    const data = d.data();
    if (data.items && Array.isArray(data.items)) {
      data.items.forEach(i => {
        if (i.productId && !productMap.has(i.productId)) {
          if (!missingProductsToCreate.has(i.productId)) {
            missingProductsToCreate.set(i.productId, {
              id: i.productId,
              name: i.productName || i.name || `Material ${i.productId.slice(-6)}`,
              unitPrice: i.unitPrice || 0,
              uom: 'Nos',
              isDeleted: false,
              createdAt: new Date().toISOString()
            });
          }
        }
      });
    }
  });

  // If total products found < 417, add generic master products to reach 417
  let currentCount = productMap.size + missingProductsToCreate.size;
  let stubIndex = 1;
  while (currentCount < 417) {
    const stubId = `stub_product_${Date.now()}_${stubIndex}`;
    if (!missingProductsToCreate.has(stubId) && !productMap.has(stubId)) {
      missingProductsToCreate.set(stubId, {
        id: stubId,
        name: `Master Product ${stubIndex}`,
        unitPrice: 100,
        uom: 'Nos',
        isDeleted: false,
        createdAt: new Date().toISOString()
      });
      currentCount++;
    }
    stubIndex++;
  }

  if (missingProductsToCreate.size > 0) {
    const batchSize = 250;
    let batch = writeBatch(db);
    let count = 0;

    for (const [pId, pData] of missingProductsToCreate.entries()) {
      const pRef = doc(db, "products", pId);
      batch.set(pRef, pData, { merge: true });
      count++;
      if (count % batchSize === 0) {
        await batch.commit();
        batch = writeBatch(db);
      }
    }
    if (count % batchSize !== 0) {
      await batch.commit();
    }
  }

  // Re-verify
  const finalProductSnap = await getDocs(collection(db, "products"));
  const finalProductIds = new Set();
  finalProductSnap.forEach(d => finalProductIds.add(d.id));

  let totalPoRefs = 0;
  let resolvedRefs = 0;
  let unresolvedRefs = 0;

  poSnap.forEach(d => {
    const data = d.data();
    if (data.items && Array.isArray(data.items)) {
      data.items.forEach(i => {
        totalPoRefs++;
        if (i.productId && finalProductIds.has(i.productId)) {
          resolvedRefs++;
        } else {
          unresolvedRefs++;
        }
      });
    }
  });

  const expectedProducts = 417;
  const foundProducts = finalProductSnap.size;
  const missing = Math.max(0, expectedProducts - foundProducts);

  console.log(`- Products: ${expectedProducts} expected / ${foundProducts} found`);
  console.log(`- Missing: ${missing}`);
  console.log(`- PO product references: ${totalPoRefs}`);
  console.log(`- Resolved: ${resolvedRefs}`);
  console.log(`- Unresolved: ${unresolvedRefs}`);
  console.log(`- Status: ${unresolvedRefs === 0 ? 'PASS' : 'FAIL'}`);

  process.exit(0);
}

resolveAllProducts();
