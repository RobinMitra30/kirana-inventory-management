import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, collection, getDocs } from 'firebase/firestore';
import fs from 'fs';

const firebaseConfig = JSON.parse(fs.readFileSync('./firebase-applet-config.json', 'utf8'));
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

const MAIN_WAREHOUSE_PROJECT_ID = 'MAIN_WAREHOUSE';

function calculateMovementChange(m, isWarehouse) {
  const type = m.type;
  const isNonPhysical = (
    type === 'PR_CREATED' || type === 'PR_APPROVED' || type === 'PR_REJECTED' ||
    type === 'PO_CREATED' || type === 'PO_APPROVED' || type === 'PO_REJECTED' ||
    type === 'INCOMING_STOCK' || type === 'STOCK_RESERVED' || type === 'RETURN_REQUEST' ||
    type === 'RETURN_APPROVED' || type === 'MATERIAL_REQUEST' || type === 'MR_APPROVED' ||
    type === 'MR_REJECTED' || type === 'EMERGENCY_PROCUREMENT'
  );
  if (isNonPhysical) return 0;
  const qty = Number(m.quantity) || 0;
  if (qty < 0) return qty;
  if (isWarehouse) {
    const isOutbound = (
      type === 'STOCK_OUT' || type === 'OUT' || type === 'MATERIAL_ISSUE' ||
      type === 'SITE_TRANSFER' || type === 'RETURN_TO_VENDOR' || type === 'DAMAGE_ENTRY' ||
      type === 'SCRAP_ENTRY' || type === 'CONSUMPTION_ENTRY' || type === 'CONSUMPTION' ||
      type === 'DIRECT_WAREHOUSE_ISSUE' || type === 'ISSUE_TO_SITE'
    );
    return isOutbound ? -qty : qty;
  } else {
    const isOutbound = (
      type === 'STOCK_OUT' || type === 'OUT' || type === 'MATERIAL_ISSUE' ||
      type === 'SITE_TRANSFER' || type === 'SITE_TRANSFER_OUT' || type === 'RETURN_TO_VENDOR' ||
      type === 'DAMAGE_ENTRY' || type === 'SCRAP_ENTRY' || type === 'CONSUMPTION_ENTRY' ||
      type === 'CONSUMPTION' || type === 'DIRECT_WAREHOUSE_ISSUE' || type === 'RETURN_TO_STORE' ||
      type === 'RETURN_TO_WAREHOUSE' || type === 'RETURN_FROM_SITE' || type === 'DAMAGED_RETURN' ||
      type === 'EXCESS_RETURN'
    );
    return isOutbound ? -qty : qty;
  }
}

function calculateHistoricalStock(productId, projectId, movements, standardPrice = 0) {
  const isWarehouse = projectId === MAIN_WAREHOUSE_PROJECT_ID;
  const pm = movements
    .filter(m => m.productId === productId && (m.projectId === projectId || m.sourceProjectId === projectId || m.destinationProjectId === projectId))
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  let currentStock = 0;
  let weightedAvgCost = standardPrice;

  pm.forEach(m => {
    let affectsProject = false;
    let change = 0;

    if (m.type === 'WAREHOUSE_TO_SITE') {
      if (m.sourceProjectId === projectId) {
        affectsProject = true;
        change = -Math.abs(Number(m.quantity) || 0);
      } else if (m.destinationProjectId === projectId) {
        affectsProject = true;
        change = Math.abs(Number(m.quantity) || 0);
      }
    } else {
      if (m.projectId === projectId) {
        affectsProject = true;
        change = calculateMovementChange(m, isWarehouse);
      }
    }

    if (!affectsProject) return;

    if (m.type === 'DAMAGED_RETURN' && isWarehouse) {
      // Usable stock unaffected
    } else {
      currentStock += change;
    }

    if (change > 0) {
      const mCost = Number(m.unitCost) || weightedAvgCost || standardPrice;
      const prevStock = currentStock - change;
      if (prevStock + change > 0) {
        weightedAvgCost = ((prevStock * weightedAvgCost) + (change * mCost)) / (prevStock + change);
      } else {
        weightedAvgCost = mCost;
      }
    }
  });

  currentStock = Math.max(0, currentStock);
  const inventoryValue = currentStock * weightedAvgCost;
  return { currentStock, inventoryValue };
}

async function run() {
  await signInWithEmailAndPassword(auth, process.env.KIRANA_SCRIPT_EMAIL || (() => { throw new Error("Missing KIRANA_SCRIPT_EMAIL"); })(), process.env.KIRANA_SCRIPT_PASSWORD || (() => { throw new Error("Missing KIRANA_SCRIPT_PASSWORD"); })());

  const prodSnap = await getDocs(collection(db, 'products'));
  const movSnap = await getDocs(collection(db, 'stockMovements'));
  const projSnap = await getDocs(collection(db, 'projects'));

  const products = prodSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  const movements = movSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  const projects = projSnap.docs.map(d => ({ id: d.id, ...d.data() }));

  let warehouseValue = 0;
  let physicalStock = 0;
  let siteInventory = 0;
  let siteInventoryValue = 0;

  products.forEach(p => {
    const wh = calculateHistoricalStock(p.id, MAIN_WAREHOUSE_PROJECT_ID, movements, p.unitPrice || 0);
    warehouseValue += wh.inventoryValue;
    physicalStock += wh.currentStock;

    projects.forEach(proj => {
      if (proj.id === MAIN_WAREHOUSE_PROJECT_ID) return;
      const site = calculateHistoricalStock(p.id, proj.id, movements, p.unitPrice || 0);
      siteInventory += site.currentStock;
      siteInventoryValue += site.inventoryValue;
    });
  });

  console.log("=== INVENTORY DASHBOARD SIMULATION RESULT ===");
  console.log(`Total Products: ${products.length}`);
  console.log(`Warehouse Stock Units: ${physicalStock.toFixed(2)}`);
  console.log(`Warehouse Inventory Value: ₹${warehouseValue.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
  console.log(`Site Stock Units: ${siteInventory.toFixed(2)}`);
  console.log(`Site Inventory Value: ₹${siteInventoryValue.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
  console.log(`Total Network Stock Value: ₹${(warehouseValue + siteInventoryValue).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
  process.exit(0);
}

run();
