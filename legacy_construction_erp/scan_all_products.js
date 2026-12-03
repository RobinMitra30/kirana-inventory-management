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

  const productsMap = new Map();

  // 1. From materialPriceHistory
  const mphSnap = await getDocs(collection(db, 'materialPriceHistory'));
  mphSnap.forEach(d => {
    const data = d.data();
    const pId = data.materialId || data.productId;
    if (pId) {
      if (!productsMap.has(pId)) productsMap.set(pId, { id: pId, sources: [] });
      const p = productsMap.get(pId);
      p.sources.push('materialPriceHistory');
      if (data.materialName && !p.name) p.name = data.materialName;
      if (data.productName && !p.name) p.name = data.productName;
      if (data.sku && !p.sku) p.sku = data.sku;
      if (data.finalUnitCost && !p.unitPrice) p.unitPrice = data.finalUnitCost;
      if (data.unitPrice && !p.unitPrice) p.unitPrice = data.unitPrice;
      if (data.category && !p.category) p.category = data.category;
      if (data.subcategory && !p.subcategory) p.subcategory = data.subcategory;
      if (data.brand && !p.brand) p.brand = data.brand;
    }
  });

  // 2. From virtualWarehouseReceipts
  const vwrSnap = await getDocs(collection(db, 'virtualWarehouseReceipts'));
  vwrSnap.forEach(d => {
    const data = d.data();
    const pId = data.productId;
    if (pId) {
      if (!productsMap.has(pId)) productsMap.set(pId, { id: pId, sources: [] });
      const p = productsMap.get(pId);
      p.sources.push('virtualWarehouseReceipts');
      if (data.productName && !p.name) p.name = data.productName;
      if (data.sku && !p.sku) p.sku = data.sku;
      if (data.uom && !p.uom) p.uom = data.uom;
      if (data.unitCost && !p.unitPrice) p.unitPrice = data.unitCost;
    }
  });

  // 3. From purchaseOrders
  const poSnap = await getDocs(collection(db, 'purchaseOrders'));
  poSnap.forEach(d => {
    const data = d.data();
    (data.items || []).forEach(item => {
      const pId = item.productId;
      if (pId) {
        if (!productsMap.has(pId)) productsMap.set(pId, { id: pId, sources: [] });
        const p = productsMap.get(pId);
        p.sources.push('purchaseOrders');
        if (item.productName && !p.name) p.name = item.productName;
        if (item.uom && !p.uom) p.uom = item.uom;
        if (item.unitPrice && !p.unitPrice) p.unitPrice = item.unitPrice;
        if (item.brand && !p.brand) p.brand = item.brand;
      }
    });
  });

  // 4. From grns
  const grnSnap = await getDocs(collection(db, 'grns'));
  grnSnap.forEach(d => {
    const data = d.data();
    (data.items || []).forEach(item => {
      const pId = item.productId;
      if (pId) {
        if (!productsMap.has(pId)) productsMap.set(pId, { id: pId, sources: [] });
        const p = productsMap.get(pId);
        p.sources.push('grns');
        if (item.productName && !p.name) p.name = item.productName;
        if (item.name && !p.name) p.name = item.name;
        if (item.sku && !p.sku) p.sku = item.sku;
        if (item.uom && !p.uom) p.uom = item.uom;
        if (item.unitCost && !p.unitPrice) p.unitPrice = item.unitCost;
      }
    });
  });

  // 5. From materialRequirements
  const mrSnap = await getDocs(collection(db, 'materialRequirements'));
  mrSnap.forEach(d => {
    const data = d.data();
    (data.items || []).forEach(item => {
      const pId = item.productId;
      if (pId) {
        if (!productsMap.has(pId)) productsMap.set(pId, { id: pId, sources: [] });
        const p = productsMap.get(pId);
        p.sources.push('materialRequirements');
        if (item.productName && !p.name) p.name = item.productName;
        if (item.uom && !p.uom) p.uom = item.uom;
      }
    });
  });

  // 6. From reservations
  const resSnap = await getDocs(collection(db, 'reservations'));
  resSnap.forEach(d => {
    const data = d.data();
    const pId = data.materialId || data.productId;
    if (pId) {
      if (!productsMap.has(pId)) productsMap.set(pId, { id: pId, sources: [] });
      const p = productsMap.get(pId);
      p.sources.push('reservations');
      if (data.materialName && !p.name) p.name = data.materialName;
      if (data.productName && !p.name) p.name = data.productName;
      if (data.uom && !p.uom) p.uom = data.uom;
      if (data.brand && !p.brand) p.brand = data.brand;
    }
  });

  console.log(`TOTAL UNIQUE PRODUCTS/MATERIALS FOUND: ${productsMap.size}`);
  const list = Array.from(productsMap.values());
  for (const p of list.slice(0, 15)) {
    console.log(`Product [${p.id}]: name="${p.name}", sku="${p.sku}", uom="${p.uom}", unitPrice=${p.unitPrice}, sources=${Array.from(new Set(p.sources)).join(', ')}`);
  }

  fs.writeFileSync('all_recoverable_products.json', JSON.stringify(list, null, 2));
  process.exit(0);
}

run();
