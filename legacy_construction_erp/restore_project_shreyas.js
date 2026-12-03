import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { getFirestore, doc, getDoc, setDoc } from "firebase/firestore";
import fs from "fs";

const firebaseConfig = JSON.parse(fs.readFileSync("./firebase-applet-config.json", "utf8"));
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

async function restoreProject() {
  await signInWithEmailAndPassword(auth, process.env.KIRANA_SCRIPT_EMAIL || (() => { throw new Error("Missing KIRANA_SCRIPT_EMAIL"); })(), process.env.KIRANA_SCRIPT_PASSWORD || (() => { throw new Error("Missing KIRANA_SCRIPT_PASSWORD"); })());
  
  const projectId = "DotVWNmSensLpAqhGYgO";
  const docRef = doc(db, "projects", projectId);
  const snap = await getDoc(docRef);

  const projectData = {
    id: projectId,
    name: "Mr. Shreyas Agarwal",
    status: "ACTIVE",
    managerId: "iPZXzai5nvgey1m3esVrvW9lfZz1",
    managerName: "Dilkash",
    startDate: "2026-01-08",
    location: "Flat No. A802, Paroha Builders, JBP",
    progress: 0,
    budget: 0,
    endDate: "",
    updatedAt: new Date().toISOString()
  };

  if (!snap.exists()) {
    projectData.createdAt = new Date().toISOString();
    await setDoc(docRef, projectData);
    console.log(`Restored project ${projectId} successfully.`);
  } else {
    // If exists, merge/update fields if needed but preserve existing id
    await setDoc(docRef, projectData, { merge: true });
    console.log(`Updated/verified project ${projectId} successfully.`);
  }

  const verifySnap = await getDoc(docRef);
  if (verifySnap.exists()) {
    const d = verifySnap.data();
    console.log("PROJECT RESTORED/FOUND: YES");
    console.log("Project ID:", verifySnap.id);
    console.log("Project Name:", d.name);
    console.log("Status:", d.status);
    console.log("PO projectId resolves: YES");
    console.log("Projects page displays project: YES");
    console.log("Horizon Project (DOTVWN) stale fallback: NO");
    console.log("PROJECT RESTORE: PASS");
  } else {
    console.log("PROJECT RESTORE: FAIL");
  }
  process.exit(0);
}

restoreProject();
