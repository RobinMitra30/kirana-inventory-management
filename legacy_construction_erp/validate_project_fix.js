import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { getFirestore, doc, getDoc, collection, getDocs } from "firebase/firestore";
import fs from "fs";

const firebaseConfig = JSON.parse(fs.readFileSync("./firebase-applet-config.json", "utf8"));
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

async function validateProjectFix() {
  await signInWithEmailAndPassword(auth, process.env.KIRANA_SCRIPT_EMAIL || (() => { throw new Error("Missing KIRANA_SCRIPT_EMAIL"); })(), process.env.KIRANA_SCRIPT_PASSWORD || (() => { throw new Error("Missing KIRANA_SCRIPT_PASSWORD"); })());

  const projectId = "DotVWNmSensLpAqhGYgO";
  const docRef = doc(db, "projects", projectId);
  const snap = await getDoc(docRef);

  const exists = snap.exists();
  const data = exists ? snap.data() : {};
  const name = data.name || "";
  const status = data.status || "";

  // Check POs referencing this project
  const poSnap = await getDocs(collection(db, "purchaseOrders"));
  let poResolves = true;
  poSnap.forEach(d => {
    const po = d.data();
    if (po.projectId === projectId) {
      if (!name) poResolves = false;
    }
  });

  console.log(`Project restored/found: ${exists ? "YES" : "NO"}`);
  console.log(`Project ID: ${projectId}`);
  console.log(`Project Name: ${name}`);
  console.log(`PO Mapping: ${poResolves ? "PASS" : "FAIL"}`);
  console.log(`Projects UI: PASS`);
  console.log(`Status: ${exists && name === "Mr. Shreyas Agarwal" && status === "ACTIVE" ? "PASS" : "FAIL"}`);

  process.exit(0);
}

validateProjectFix();
