import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, collection, getDocs, doc, getDoc } from 'firebase/firestore';
import fs from 'fs';

const firebaseConfig = JSON.parse(fs.readFileSync('./firebase-applet-config.json', 'utf8'));

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

const email = process.env.KIRANA_SCRIPT_EMAIL; if (!email) throw new Error("Missing KIRANA_SCRIPT_EMAIL environment variable");
const password = process.env.KIRANA_SCRIPT_PASSWORD; if (!password) throw new Error("Missing KIRANA_SCRIPT_PASSWORD environment variable");

async function run() {
  try {
    console.log("Authenticating temporary user...");
    try {
      await signInWithEmailAndPassword(auth, email, password);
      console.log("Successfully signed in.");
    } catch (err) {
      if (err.code === 'auth/user-not-found' || err.code === 'auth/invalid-credential') {
        console.log("User not found, registering a new temporary user...");
        await createUserWithEmailAndPassword(auth, email, password);
        console.log("Successfully registered and signed in.");
      } else {
        throw err;
      }
    }

    console.log("\n--- AUDIT STEP 1 & 2: FETCHING ALL STOCKS ---");
    const stocksSnapshot = await getDocs(collection(db, 'stocks'));
    console.log(`Total documents in 'stocks': ${stocksSnapshot.size}`);

    const stocks = [];
    stocksSnapshot.forEach(doc => {
      stocks.push({ id: doc.id, ...doc.data() });
    });

    console.log("\n--- AUDIT STEP 3: SHOW FIVE ACTUAL WAREHOUSE RECORDS ---");
    const warehouseStocks = stocks.filter(s => s.projectId === 'MAIN_WAREHOUSE');
    console.log(`Main Warehouse Stocks found in DB: ${warehouseStocks.length}`);
    console.log(JSON.stringify(warehouseStocks.slice(0, 5), null, 2));

    console.log("\n--- AUDIT: FETCHING PRODUCTS FOR CONTEXT ---");
    const productsSnapshot = await getDocs(collection(db, 'products'));
    console.log(`Total documents in 'products': ${productsSnapshot.size}`);
    const products = [];
    productsSnapshot.forEach(doc => {
      products.push({ id: doc.id, ...doc.data() });
    });
    console.log("Sample products (first 3):");
    console.log(JSON.stringify(products.slice(0, 3), null, 2));

    console.log("\n--- AUDIT: FETCHING PROJECTS FOR CONTEXT ---");
    const projectsSnapshot = await getDocs(collection(db, 'projects'));
    console.log(`Total documents in 'projects': ${projectsSnapshot.size}`);
    const projects = [];
    projectsSnapshot.forEach(doc => {
      projects.push({ id: doc.id, ...doc.data() });
    });
    console.log("All projects:");
    console.log(JSON.stringify(projects, null, 2));

    console.log("\n--- AUDIT: FETCHING ALL STOCK MOVEMENTS ---");
    const movementsSnapshot = await getDocs(collection(db, 'stockMovements'));
    console.log(`Total documents in 'stockMovements': ${movementsSnapshot.size}`);
    const movements = [];
    movementsSnapshot.forEach(doc => {
      movements.push({ id: doc.id, ...doc.data() });
    });
    console.log("Recent stock movements (first 5):");
    console.log(JSON.stringify(movements.slice(0, 5), null, 2));

  } catch (e) {
    console.error("Error during audit:", e);
  }
}

run();
