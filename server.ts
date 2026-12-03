import "dotenv/config";
import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import cors from "cors";
import admin from "firebase-admin";
import { getFirestore as getAdminFirestore } from "firebase-admin/firestore";
import { GoogleGenAI } from "@google/genai";
import { computeRetailInventoryRows } from "./src/utils/inventory";
import { ReorderCalculationEngine } from "./src/services/reorderEngine";
import {
  Product,
  Stock,
  StockMovement,
  PurchaseOrder,
  GRN,
  Supplier,
  SupplierProductMapping,
  SalesRecord,
  SalesInvoice,
  SalesReturn
} from "./src/types";
import { loadConfig } from "./src/server/config/env";
import {
  authorizePasswordResetRequest,
  isAllowedCorsOrigin,
  isValidPublicWebUrl,
  resolveSafeBackupPath,
  validateManagedUserCreateRequest
} from "./server/security/securityHelpers";

// Load and validate configuration on startup (fail-fast)
const config = loadConfig();

import { olostepService } from "./server/services/olostepService";
if (config.olostepApiKey) {
  olostepService.setApiKey(config.olostepApiKey);
}

// Secondary client SDK fallback for read/lookup helpers when Admin SDK credentials are absent
import { initializeApp, getApps } from "firebase/app";
import { getFirestore, doc, setDoc, getDocs, updateDoc, collection, query, where, addDoc } from "firebase/firestore";
import fs from "fs";

let firebaseConfig: any;
try {
  const configPath = path.join(process.cwd(), "firebase-applet-config.json");
  if (fs.existsSync(configPath)) {
    firebaseConfig = JSON.parse(fs.readFileSync(configPath, "utf-8"));
  } else {
    console.error("Firebase config file not found at", configPath);
  }
} catch (error) {
  console.error("Failed to read or parse firebase config", error);
}

// Secondary app for Firestore client-mode fallback
const adminApp = (firebaseConfig && !getApps().length) ? initializeApp(firebaseConfig) : (getApps().length ? getApps()[0] : null);
const adminDb = (adminApp && firebaseConfig) ? getFirestore(adminApp, firebaseConfig.firestoreDatabaseId) : null;
const BACKUPS_DIR = path.resolve(process.cwd(), "backups");

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
});

const initializeAdminSdk = () => {
  if (admin.apps.length > 0) return true;
  
  const projectId = config.firebaseProjectId;
  const clientEmail = config.firebaseClientEmail;
  const privateKey = config.firebasePrivateKey;

  if (projectId && clientEmail && privateKey) {
    try {
      admin.initializeApp({
        credential: admin.credential.cert({
          projectId,
          clientEmail,
          privateKey,
        }),
      });
      console.log("Firebase Admin SDK initialized successfully.");
      return true;
    } catch (e) {
      console.error("Firebase Admin initialization error:", e);
      return false;
    }
  }
  return false;
};

const getConfiguredFirestore = () => {
  return getAdminFirestore(admin.app(), firebaseConfig?.firestoreDatabaseId || "(default)");
};

async function startServer() {
  const app = express();
  const PORT = config.port;

  const configuredOrigins = String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  app.use(cors({
    origin: (origin, callback) => {
      if (isAllowedCorsOrigin(origin, configuredOrigins)) {
        callback(null, true);
      } else {
        callback(new Error('Origin not allowed by CORS policy'));
      }
    },
    credentials: true
  }));
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ extended: true, limit: "50mb" }));

  const verifyPlatformAdmin = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: "Unauthorized: Missing or invalid token" });
    }

    const token = authHeader.split('Bearer ')[1];
    const isAdminReady = initializeAdminSdk();

    if (!isAdminReady) {
      return res.status(503).json({ error: "Server-side Firebase Admin SDK not configured. Provide Firebase service account credentials in .env." });
    }

    try {
      const decodedToken = await admin.auth().verifyIdToken(token);
      const dbRef = getConfiguredFirestore();
      const userDoc = await dbRef.collection('users').doc(decodedToken.uid).get();
      if (userDoc.exists) {
        const userData = userDoc.data();
        const isActive = String(userData?.status || 'ACTIVE').toUpperCase() === 'ACTIVE';
        if (isActive && userData?.role === 'ADMIN') {
          (req as any).user = { uid: decodedToken.uid, ...userData };
          return next();
        }
      }
      return res.status(403).json({ error: "Forbidden: Platform ADMIN privileges required." });
    } catch (err: any) {
      console.error("Token verification failed:", err);
      return res.status(401).json({ error: "Unauthorized: Invalid token" });
    }
  };

  const verifyOwnerOrPlatformAdmin = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: "Unauthorized: Missing or invalid token" });
    }

    const token = authHeader.split('Bearer ')[1];
    const isAdminReady = initializeAdminSdk();

    if (!isAdminReady) {
      return res.status(503).json({ error: "Server-side Firebase Admin SDK not configured. Provide Firebase service account credentials in .env." });
    }

    try {
      const decodedToken = await admin.auth().verifyIdToken(token);
      const dbRef = getConfiguredFirestore();
      const userDoc = await dbRef.collection('users').doc(decodedToken.uid).get();
      if (userDoc.exists) {
        const userData = userDoc.data();
        const isActive = String(userData?.status || 'ACTIVE').toUpperCase() === 'ACTIVE';
        const role = String(userData?.role || '').toUpperCase();
        if (isActive && (role === 'ADMIN' || role === 'OWNER')) {
          (req as any).user = { uid: decodedToken.uid, ...userData };
          return next();
        }
      }
      return res.status(403).json({ error: "Forbidden: Active Shop Owner or Platform Admin privileges required." });
    } catch (err: any) {
      console.error("Token verification failed:", err);
      return res.status(401).json({ error: "Unauthorized: Invalid token" });
    }
  };

  // Upload or receive backup file directly (path-confined to BACKUPS_DIR)
  app.post("/api/admin/upload-backup", verifyPlatformAdmin, (req, res) => {
    try {
      const payload = req.body;
      if (!payload || !payload.collections) {
        return res.status(400).json({ error: "Invalid backup JSON structure. Missing collections." });
      }
      const safePath = resolveSafeBackupPath(BACKUPS_DIR, req.query.filename);
      if ('error' in safePath) {
        return res.status(400).json({ error: safePath.error });
      }
      fs.mkdirSync(BACKUPS_DIR, { recursive: true });
      fs.writeFileSync(safePath.filePath, JSON.stringify(payload, null, 2), "utf8");
      console.log(`[Server] Saved backup file: ${safePath.fileName}`);
      return res.status(200).json({
        message: "Backup file saved successfully",
        fileName: safePath.fileName,
        collections: Object.keys(payload.collections).length,
        totalDocuments: payload.metadata?.totalDocuments || 0
      });
    } catch (e: any) {
      console.error("[Server] Error saving backup file:", e);
      return res.status(500).json({ error: "Failed to save backup file." });
    }
  });

  // Check if backup file is present on disk (path-confined to BACKUPS_DIR)
  app.get("/api/admin/backup-file-status", verifyPlatformAdmin, (req, res) => {
    const safePath = resolveSafeBackupPath(BACKUPS_DIR, req.query.filename);
    if ('error' in safePath) {
      return res.status(400).json({ error: safePath.error });
    }
    if (fs.existsSync(safePath.filePath)) {
      try {
        const stat = fs.statSync(safePath.filePath);
        return res.json({
          exists: true,
          fileName: safePath.fileName,
          sizeBytes: stat.size,
          modifiedAt: stat.mtime
        });
      } catch (e: any) {
        return res.status(500).json({ exists: false, error: "Failed to inspect backup file." });
      }
    } else {
      return res.json({ exists: false, fileName: safePath.fileName });
    }
  });

  // Get backup file content from disk (path-confined to BACKUPS_DIR)
  app.get("/api/admin/get-backup-file", verifyPlatformAdmin, (req, res) => {
    const safePath = resolveSafeBackupPath(BACKUPS_DIR, req.query.filename);
    if ('error' in safePath) {
      return res.status(400).json({ error: safePath.error });
    }
    if (!fs.existsSync(safePath.filePath)) {
      return res.status(404).json({ error: `Backup file ${safePath.fileName} not found on server.` });
    }
    try {
      const content = fs.readFileSync(safePath.filePath, "utf8");
      const parsed = JSON.parse(content);
      return res.json(parsed);
    } catch (e: any) {
      return res.status(500).json({ error: `Failed to read backup file ${safePath.fileName}.` });
    }
  });

  // Backend endpoint to provision shop team members / users via Firebase Admin SDK
  app.post("/api/admin/users", verifyOwnerOrPlatformAdmin, async (req, res) => {
    const actor = (req as any).user;
    const validatedResult = validateManagedUserCreateRequest({ actor, body: req.body || {} });

    if ('error' in validatedResult) {
      return res.status(validatedResult.status).json({ error: validatedResult.error });
    }

    const validated = validatedResult.data;
    const dbRef = getConfiguredFirestore();
    let createdAuthUid: string | null = null;

    try {
      const userRecord = await admin.auth().createUser({
        email: validated.email,
        password: validated.password,
        displayName: validated.name,
        disabled: validated.status === 'INACTIVE'
      });
      createdAuthUid = userRecord.uid;

      const now = new Date().toISOString();
      const batch = dbRef.batch();
      const userDocRef = dbRef.collection("users").doc(userRecord.uid);
      batch.set(userDocRef, {
        uid: userRecord.uid,
        name: validated.name,
        email: validated.email,
        username: validated.sanitizedUsername,
        role: validated.role,
        shopId: validated.shopId,
        assignedProjects: validated.assignedProjects,
        status: validated.status,
        createdBy: actor.uid,
        createdAt: now,
        updatedAt: now
      });

      if (validated.shopId) {
        const membershipRef = dbRef.collection("shopMemberships").doc(`${validated.shopId}_${userRecord.uid}`);
        batch.set(membershipRef, {
          shopId: validated.shopId,
          uid: userRecord.uid,
          role: validated.role,
          status: validated.status,
          createdAt: now,
          updatedAt: now
        });
      }

      const auditRef = dbRef.collection("audit_logs").doc();
      batch.set(auditRef, {
        action: 'USER_CREATED',
        shopId: validated.shopId,
        adminUid: actor.uid,
        targetUid: userRecord.uid,
        assignedRole: validated.role,
        timestamp: now
      });

      await batch.commit();

      return res.status(201).json({
        message: "User created successfully",
        uid: userRecord.uid,
        email: validated.email,
        shopId: validated.shopId,
        role: validated.role
      });
    } catch (error: any) {
      if (createdAuthUid) {
        await admin.auth().deleteUser(createdAuthUid).catch(() => {});
      }
      if (error?.code === 'auth/email-already-exists' || error?.code === 'auth/email-already-in-use') {
        console.warn("Manual user creation skipped: Username already exists.");
        return res.status(400).json({ error: "Username already exists. Please choose a different username." });
      }
      console.error("Error creating user via Admin SDK:", error);
      return res.status(500).json({ error: "Failed to create team member." });
    }
  });

  app.post("/api/admin/users/:uid/reset-password", verifyOwnerOrPlatformAdmin, async (req, res) => {
    const targetUid = String(req.params.uid || '').trim();
    const actor = (req as any).user;

    if (!targetUid) {
      return res.status(400).json({ error: "Target user UID is required." });
    }

    try {
      const dbRef = getConfiguredFirestore();
      const targetDoc = await dbRef.collection('users').doc(targetUid).get();
      const targetData = targetDoc.exists ? (targetDoc.data() as Record<string, any>) : null;

      const authz = authorizePasswordResetRequest(actor, targetData, req.body?.password);
      if ('error' in authz) {
        return res.status(authz.status).json({ error: authz.error });
      }

      await admin.auth().updateUser(targetUid, { password: authz.password });

      await dbRef.collection('audit_logs').add({
        action: 'PASSWORD_RESET',
        shopId: targetData?.shopId || '',
        adminUid: actor.uid,
        targetUid,
        timestamp: new Date().toISOString()
      });

      return res.status(200).json({ message: "Password updated successfully via Admin SDK and audit logged." });
    } catch (err: any) {
      console.error("Failed to update user password with Admin SDK:", err);
      return res.status(500).json({ error: "Failed to reset user password." });
    }
  });

  // App version extraction
  let appVersion = "1.0.0";
  try {
    const pkgPath = path.join(process.cwd(), "package.json");
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf-8"));
      if (pkg.version) appVersion = pkg.version;
    }
  } catch (e) {
    // ignore
  }

  // Liveness check endpoint
  app.get("/api/health/live", (_req, res) => {
    return res.status(200).json({
      status: "alive",
      service: "KiranaReorderAgent",
      version: appVersion,
      timestamp: new Date().toISOString()
    });
  });

  // Readiness check endpoint
  app.get("/api/health/ready", async (_req, res) => {
    const timestamp = new Date().toISOString();
    const isProd = process.env.NODE_ENV === "production";

    if (admin.apps.length === 0) {
      if (isProd) {
        return res.status(503).json({
          status: "not_ready",
          service: "KiranaReorderAgent",
          checks: { firebase: "unavailable" },
          timestamp
        });
      } else {
        return res.status(200).json({
          status: "ready",
          service: "KiranaReorderAgent",
          checks: { firebase: "ok_client_mode" },
          timestamp
        });
      }
    }

    try {
      const checkPromise = getConfiguredFirestore().listCollections();
      const timeoutPromise = new Promise((_, reject) => 
        setTimeout(() => reject(new Error("Firebase readiness timeout")), 2500)
      );

      await Promise.race([checkPromise, timeoutPromise]);

      return res.status(200).json({
        status: "ready",
        service: "KiranaReorderAgent",
        checks: { firebase: "ok" },
        timestamp
      });
    } catch (err: any) {
      return res.status(503).json({
        status: "not_ready",
        service: "KiranaReorderAgent",
        checks: { firebase: "unavailable" },
        timestamp
      });
    }
  });

  // Legacy health check endpoint
  app.get("/api/health", (_req, res) => {
    return res.status(200).json({
      status: "ok",
      service: "KiranaReorderAgent",
      version: appVersion,
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV || "development"
    });
  });

  // Decode Firestore REST Value into plain JS
  const decodeFirestoreValue = (val: any): any => {
    if (!val || typeof val !== 'object') return val;
    if ('stringValue' in val) return val.stringValue;
    if ('integerValue' in val) return Number(val.integerValue);
    if ('doubleValue' in val) return Number(val.doubleValue);
    if ('booleanValue' in val) return Boolean(val.booleanValue);
    if ('nullValue' in val) return null;
    if ('timestampValue' in val) return val.timestampValue;
    if ('referenceValue' in val) return val.referenceValue;
    if ('arrayValue' in val) {
      return Array.isArray(val.arrayValue?.values)
        ? val.arrayValue.values.map(decodeFirestoreValue)
        : [];
    }
    if ('mapValue' in val) {
      const obj: Record<string, any> = {};
      const fields = val.mapValue?.fields || {};
      for (const [k, v] of Object.entries(fields)) {
        obj[k] = decodeFirestoreValue(v);
      }
      return obj;
    }
    return null;
  };

  const decodeFirestoreDoc = (docObj: any): Record<string, any> | null => {
    if (!docObj?.name) return null;
    const id = String(docObj.name).split('/').pop() || '';
    const out: Record<string, any> = { id };
    const fields = docObj.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  };

  const verifyFirebaseIdToken = async (
    idToken: string
  ): Promise<{ uid: string; email?: string }> => {
    if (initializeAdminSdk()) {
      const decoded = await admin.auth().verifyIdToken(idToken);
      return { uid: decoded.uid, email: decoded.email };
    }
    if (!firebaseConfig?.apiKey) {
      throw new Error("Firebase API key is not configured on the server.");
    }
    const verifyRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      }
    );
    const verifyData: any = await verifyRes.json().catch(() => ({}));
    if (!verifyRes.ok || !Array.isArray(verifyData?.users) || !verifyData.users[0]?.localId) {
      throw new Error(verifyData?.error?.message || "Invalid or expired Firebase ID token");
    }
    return {
      uid: String(verifyData.users[0].localId),
      email: verifyData.users[0].email,
    };
  };

  const queryShopCollectionRest = async (
    idToken: string,
    collectionId: string,
    shopId: string,
    limitCount: number = 250
  ): Promise<any[]> => {
    if (!firebaseConfig?.projectId || !firebaseConfig?.firestoreDatabaseId) {
      return [];
    }
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents:runQuery`;
    const resp = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          where: {
            fieldFilter: {
              field: { fieldPath: "shopId" },
              op: "EQUAL",
              value: { stringValue: shopId },
            },
          },
          limit: limitCount,
        },
      }),
    });
    if (!resp.ok) {
      return [];
    }
    const rows: any = await resp.json().catch(() => []);
    if (!Array.isArray(rows)) return [];
    return rows
      .map((entry: any) => decodeFirestoreDoc(entry?.document))
      .filter((d): d is Record<string, any> => Boolean(d));
  };

  const getUserDocRest = async (idToken: string, uid: string): Promise<Record<string, any> | null> => {
    if (!firebaseConfig?.projectId || !firebaseConfig?.firestoreDatabaseId) {
      return null;
    }
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents/users/${encodeURIComponent(uid)}`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!resp.ok) return null;
    const rawDoc = await resp.json().catch(() => null);
    return decodeFirestoreDoc(rawDoc);
  };

  // AI Assistant grounded inventory intelligence endpoint
  app.post("/api/ai/assistant", async (req, res) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: "Unauthorized: Missing or invalid token" });
    }
    const token = authHeader.split('Bearer ')[1];

    try {
      let verifiedUser: { uid: string; email?: string };
      try {
        verifiedUser = await verifyFirebaseIdToken(token);
      } catch (authErr: any) {
        return res.status(401).json({ error: authErr?.message || "Unauthorized: Invalid token" });
      }

      const useAdminFirestore = initializeAdminSdk();
      const dbRef = useAdminFirestore
        ? getAdminFirestore(admin.app(), firebaseConfig?.firestoreDatabaseId || "(default)")
        : null;

      let userData: Record<string, any> | null = null;
      if (dbRef) {
        const userDoc = await dbRef.collection('users').doc(verifiedUser.uid).get();
        userData = userDoc.exists ? (userDoc.data() as Record<string, any>) : null;
      } else {
        userData = await getUserDocRest(token, verifiedUser.uid);
      }

      if (!userData) {
        return res.status(403).json({ error: "Forbidden: User profile not found" });
      }

      if (String(userData.status || 'ACTIVE').toUpperCase() !== 'ACTIVE') {
        return res.status(403).json({ error: "Forbidden: Account is deactivated" });
      }

      const shopId = userData.shopId;
      if (!shopId) {
        return res.status(400).json({ error: "Bad Request: User is not associated with any shop" });
      }

      const { message } = req.body || {};
      if (!message || typeof message !== 'string' || !message.trim()) {
        return res.status(400).json({ error: "Missing message parameter" });
      }

      if (!config.geminiApiKey) {
        return res.status(503).json({
          error: "AI Assistant is currently unavailable because GEMINI_API_KEY is not configured in Secrets.",
          isUnavailable: true
        });
      }

      // Gather shop data from the configured database (via Admin SDK or user-scoped Firestore REST API)
      let products: Product[] = [];
      let stocks: Stock[] = [];
      let movements: StockMovement[] = [];
      let purchaseOrders: PurchaseOrder[] = [];
      let grns: GRN[] = [];
      let suppliers: Supplier[] = [];
      let supplierMappings: SupplierProductMapping[] = [];
      let salesRecords: SalesRecord[] = [];
      let salesInvoices: SalesInvoice[] = [];
      let salesReturns: SalesReturn[] = [];

      if (dbRef) {
        const [
          productsSnap,
          stocksSnap,
          movementsSnap,
          ordersSnap,
          grnsSnap,
          suppliersSnap,
          mappingsSnap,
          salesSnap,
          invoicesSnap,
          returnsSnap
        ] = await Promise.all([
          dbRef.collection('products').where('shopId', '==', shopId).get(),
          dbRef.collection('stocks').where('shopId', '==', shopId).get(),
          dbRef.collection('stockMovements').where('shopId', '==', shopId).limit(500).get(),
          dbRef.collection('purchaseOrders').where('shopId', '==', shopId).get(),
          dbRef.collection('grns').where('shopId', '==', shopId).get(),
          dbRef.collection('suppliers').where('shopId', '==', shopId).get(),
          dbRef.collection('supplierProductMappings').where('shopId', '==', shopId).get(),
          dbRef.collection('salesRecords').where('shopId', '==', shopId).limit(300).get(),
          dbRef.collection('salesInvoices').where('shopId', '==', shopId).limit(300).get(),
          dbRef.collection('salesReturns').where('shopId', '==', shopId).limit(300).get()
        ]);
        products = productsSnap.docs.map(d => ({ id: d.id, ...d.data() } as Product));
        stocks = stocksSnap.docs.map(d => ({ id: d.id, ...d.data() } as Stock));
        movements = movementsSnap.docs.map(d => ({ id: d.id, ...d.data() } as StockMovement));
        purchaseOrders = ordersSnap.docs.map(d => ({ id: d.id, ...d.data() } as PurchaseOrder));
        grns = grnsSnap.docs.map(d => ({ id: d.id, ...d.data() } as GRN));
        suppliers = suppliersSnap.docs.map(d => ({ supplierId: d.id, ...d.data() } as Supplier));
        supplierMappings = mappingsSnap.docs.map(d => ({ mappingId: d.id, ...d.data() } as SupplierProductMapping));
        salesRecords = salesSnap.docs.map(d => ({ id: d.id, ...d.data() } as unknown as SalesRecord));
        salesInvoices = invoicesSnap.docs.map(d => ({ id: d.id, ...d.data() } as SalesInvoice));
        salesReturns = returnsSnap.docs.map(d => ({ id: d.id, ...d.data() } as SalesReturn));
      } else {
        const [
          pDocs,
          sDocs,
          mDocs,
          poDocs,
          grnDocs,
          supDocs,
          mapDocs,
          srDocs,
          invDocs,
          retDocs
        ] = await Promise.all([
          queryShopCollectionRest(token, 'products', shopId, 300),
          queryShopCollectionRest(token, 'stocks', shopId, 300),
          queryShopCollectionRest(token, 'stockMovements', shopId, 500),
          queryShopCollectionRest(token, 'purchaseOrders', shopId, 150),
          queryShopCollectionRest(token, 'grns', shopId, 150),
          queryShopCollectionRest(token, 'suppliers', shopId, 150),
          queryShopCollectionRest(token, 'supplierProductMappings', shopId, 300),
          queryShopCollectionRest(token, 'salesRecords', shopId, 300),
          queryShopCollectionRest(token, 'salesInvoices', shopId, 300),
          queryShopCollectionRest(token, 'salesReturns', shopId, 300)
        ]);
        products = pDocs as Product[];
        stocks = sDocs as Stock[];
        movements = mDocs as StockMovement[];
        purchaseOrders = poDocs as PurchaseOrder[];
        grns = grnDocs as GRN[];
        suppliers = supDocs as Supplier[];
        supplierMappings = mapDocs as SupplierProductMapping[];
        salesRecords = srDocs as SalesRecord[];
        salesInvoices = invDocs as SalesInvoice[];
        salesReturns = retDocs as SalesReturn[];
      }

      // Compute canonical retail inventory summary & per-product rows (SSOT parity with Inventory Dashboard & POS)
      const { rows: inventoryRows, summary: inventorySummary } = computeRetailInventoryRows({
        shopId,
        products,
        stocks,
        movements,
        pos: purchaseOrders,
        grns
      });

      // Compute deterministic live reorder recommendations including finalized POS sales & active supplier mapping
      const liveRecommendations = ReorderCalculationEngine.calculateRecommendations(
        products,
        stocks,
        salesRecords,
        supplierMappings,
        suppliers,
        purchaseOrders,
        15,
        shopId,
        movements,
        grns,
        { salesInvoices, salesReturns }
      );

      const finalizedInvoices = salesInvoices.filter(
        inv => !(inv as any).isDeleted && String(inv.invoiceStatus || '').toUpperCase() === 'FINALIZED'
      );

      const shopContext = {
        inventorySummary,
        products: inventoryRows.slice(0, 80).map(r => ({
          id: r.productId,
          name: r.productName,
          sku: r.sku,
          category: r.category,
          uom: r.uom,
          currentStock: r.currentStock,
          incomingStock: r.incomingStock,
          availableStock: r.availableStock,
          reorderLevel: r.reorderLevel,
          reorderStatus: r.reorderStatusLabel,
          stockValue: r.stockValue,
          sellingPrice: r.sellingPrice
        })),
        lowAndOutOfStockProducts: inventoryRows
          .filter(r => r.reorderStatus !== 'IN_STOCK')
          .slice(0, 40)
          .map(r => ({
            name: r.productName,
            sku: r.sku,
            currentStock: r.currentStock,
            incomingStock: r.incomingStock,
            reorderLevel: r.reorderLevel,
            status: r.reorderStatusLabel
          })),
        reorderSummary: {
          needsReorderCount: liveRecommendations.filter(r => r.status === 'NEEDS_REORDER').length,
          atRiskCount: liveRecommendations.filter(r => r.status === 'AT_RISK').length,
          sufficientStockCount: liveRecommendations.filter(r => r.status === 'SUFFICIENT_STOCK').length,
          insufficientSalesDataCount: liveRecommendations.filter(r => r.status === 'INSUFFICIENT_SALES_DATA').length
        },
        recommendations: liveRecommendations
          .filter(r => r.status === 'NEEDS_REORDER' || r.status === 'AT_RISK')
          .slice(0, 50),
        purchaseOrders: purchaseOrders.slice(0, 30).map(po => ({
          poNumber: po.poNumber,
          status: po.status,
          vendorName: po.vendorName,
          totalAmount: po.totalAmount,
          createdAt: po.createdAt,
          itemsCount: po.items?.length || 0
        })),
        recentSalesSummary: {
          salesRecordsCount: salesRecords.length,
          posInvoicesCount: finalizedInvoices.length,
          recentInvoicesTotal: finalizedInvoices.reduce((sum, inv) => sum + (Number(inv.grandTotal) || 0), 0),
          recentSalesSample: salesRecords.slice(0, 25)
        }
      };

      const ai = new GoogleGenAI({
        apiKey: config.geminiApiKey,
        httpOptions: {
          headers: { 'User-Agent': 'aistudio-build' }
        }
      });

      const systemInstruction = `You are KiranaReorderAgent AI, a retail inventory and supply chain assistant for grocery shop owners.
You provide clear, factual, data-grounded answers about inventory, stock levels, reorder recommendations, sales velocity, and purchase orders.
CRITICAL RULES:
1. You are an explanation and conversational layer only. You NEVER calculate stock, ADS, or reorder quantities independently. All figures come from the deterministic shop context below.
2. You can NEVER modify, create, approve, or reject purchase orders, update inventory, change products, or trigger supplier actions. If asked to perform an action, explain that it must be done through the relevant application workflow.
3. Every factual answer must be grounded in the provided shop data context. Do not invent sales, stock figures, prices, or suppliers.
4. If data is insufficient or unavailable, explicitly state so.
Here is the current authorized shop data context:
${JSON.stringify(shopContext, null, 2)}`;

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: message.trim(),
        config: {
          systemInstruction,
        }
      });

      return res.json({
        reply: response.text || "I'm sorry, I couldn't generate a response based on your shop data.",
        groundingSummary: {
          productsCount: inventorySummary.totalActiveProducts,
          recommendationsCount: liveRecommendations.filter(
            r => r.status === 'NEEDS_REORDER' || r.status === 'AT_RISK'
          ).length,
          activeOrdersCount: purchaseOrders.filter(
            po => !['FULLY_RECEIVED', 'RECEIVED', 'CANCELLED', 'CLOSED', 'REJECTED'].includes(po.status)
          ).length
        }
      });

    } catch (err: any) {
      console.error("AI Assistant error:", err);
      const msg = String(err?.message || "");
      if (msg.includes("API_KEY") || err?.status === 403 || err?.status === 400) {
        return res.status(503).json({
          error: "Gemini API key is missing or unauthorized. Please check Settings > Secrets."
        });
      }
      if (err?.status === 429) {
        return res.status(429).json({
          error: "AI Assistant rate limit reached. Please wait a moment and try again."
        });
      }
      return res.status(500).json({ error: msg || "Internal server error during AI generation" });
    }
  });

  // Shop User Authentication Middleware for Kirana Operations
  const verifyShopUser = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: "Unauthorized: Missing or invalid token" });
    }

    const token = authHeader.split('Bearer ')[1];
    try {
      let verifiedUser: { uid: string; email?: string };
      try {
        verifiedUser = await verifyFirebaseIdToken(token);
      } catch (authErr: any) {
        return res.status(401).json({ error: authErr?.message || "Unauthorized: Invalid token" });
      }

      const useAdminFirestore = initializeAdminSdk();
      const dbRef = useAdminFirestore
        ? getAdminFirestore(admin.app(), firebaseConfig?.firestoreDatabaseId || "(default)")
        : null;

      let userData: Record<string, any> | null = null;
      if (dbRef) {
        const userDoc = await dbRef.collection('users').doc(verifiedUser.uid).get();
        userData = userDoc.exists ? (userDoc.data() as Record<string, any>) : null;
      } else {
        userData = await getUserDocRest(token, verifiedUser.uid);
      }

      if (!userData) {
        return res.status(403).json({ error: "Forbidden: User profile not found" });
      }

      if (String(userData.status || 'ACTIVE').toUpperCase() !== 'ACTIVE') {
        return res.status(403).json({ error: "Forbidden: Account is deactivated" });
      }

      const shopId = userData.shopId;
      if (!shopId) {
        return res.status(400).json({ error: "Bad Request: User is not associated with any shop" });
      }

      (req as any).user = {
        uid: verifiedUser.uid,
        email: verifiedUser.email,
        shopId,
        role: userData.role || 'STAFF',
        name: userData.name || userData.username || verifiedUser.email || 'User'
      };
      return next();
    } catch (err: any) {
      console.error("verifyShopUser error:", err);
      return res.status(500).json({ error: "Internal authentication error" });
    }
  };

  // Olostep Supplier Intelligence endpoints
  app.get("/api/supplier-intelligence/status", (_req, res) => {
    return res.status(200).json({
      isConfigured: olostepService.isConfigured(),
      service: "Olostep Live Web Data",
      endpoints: ["/v1/answers", "/v1/searches", "/v1/scrapes"]
    });
  });

  app.post("/api/supplier-intelligence/research", verifyShopUser, async (req, res) => {
    try {
      const user = (req as any).user;
      const { productId, productName, brand, sku, category, uom, packSize, location, forceFresh } = req.body || {};

      if (!productName || typeof productName !== 'string' || !productName.trim()) {
        return res.status(400).json({ error: "Product name is required for supplier research." });
      }

      const result = await olostepService.researchSuppliers({
        shopId: user.shopId,
        productId: productId ? String(productId).trim() : undefined,
        productName: productName.trim(),
        brand: brand ? String(brand).trim() : undefined,
        sku: sku ? String(sku).trim() : undefined,
        category: category ? String(category).trim() : undefined,
        uom: uom ? String(uom).trim() : undefined,
        packSize: typeof packSize === 'number' ? packSize : (packSize ? parseInt(String(packSize), 10) : undefined),
        location: location ? String(location).trim() : undefined,
        forceFresh: Boolean(forceFresh)
      });

      return res.status(200).json(result);
    } catch (err: any) {
      console.error("Supplier research endpoint error:", err);
      return res.status(500).json({ error: err?.message || "Internal error during supplier research" });
    }
  });

  app.post("/api/supplier-intelligence/scrape", verifyShopUser, async (req, res) => {
    try {
      const user = (req as any).user;
      const { url } = req.body || {};
      if (!url || typeof url !== 'string') {
        return res.status(400).json({ error: "Source URL is required." });
      }
      if (!isValidPublicWebUrl(url)) {
        return res.status(400).json({ error: "Invalid or restricted URL. Only public HTTP/HTTPS URLs are permitted." });
      }

      const result = await olostepService.scrapeSourceUrl(url, user.shopId);
      return res.status(200).json(result);
    } catch (err: any) {
      console.error("Scrape endpoint error:", err);
      return res.status(500).json({ error: "Internal error during source inspection" });
    }
  });

  app.get("/api/supplier-intelligence/trace", verifyShopUser, (req, res) => {
    const user = (req as any).user;
    const traces = olostepService.getRecentTraces(user.shopId);
    return res.status(200).json({ traces });
  });

  app.post("/api/supplier-intelligence/approve-mapping", verifyShopUser, async (req, res) => {
    try {
      const user = (req as any).user;
      const payload = req.body;

      if (!payload || !payload.productId) {
        return res.status(400).json({ error: "Invalid approval payload. Product ID is required." });
      }

      // Strict role check: Owner or Manager only
      const role = String(user.role || '').toUpperCase();
      if (role !== 'OWNER' && role !== 'MANAGER' && role !== 'ADMIN') {
        return res.status(403).json({ error: "Forbidden: Only Shop Owners and Managers can approve supplier mappings." });
      }

      // Enforce tenant isolation
      if (payload.shopId && payload.shopId !== user.shopId) {
        return res.status(403).json({ error: `Cross-shop access denied: user belongs to shop ${user.shopId}` });
      }
      payload.shopId = user.shopId;

      const useAdminFirestore = initializeAdminSdk();
      const dbRef = useAdminFirestore
        ? getAdminFirestore(admin.app(), firebaseConfig?.firestoreDatabaseId || "(default)")
        : null;

      // Deterministic DB services adapter
      const dbServices = {
        findSupplierByNameOrPhone: async (shopId: string, name: string, phone: string): Promise<Supplier | null> => {
          if (dbRef) {
            const nameSnap = await dbRef.collection('suppliers')
              .where('shopId', '==', shopId)
              .where('supplierName', '==', name.trim())
              .get();
            if (!nameSnap.empty) {
              const d = nameSnap.docs[0];
              return { supplierId: d.id, ...d.data() } as Supplier;
            }
            const phoneSnap = await dbRef.collection('suppliers')
              .where('shopId', '==', shopId)
              .where('phone', '==', phone.trim())
              .get();
            if (!phoneSnap.empty) {
              const d = phoneSnap.docs[0];
              return { supplierId: d.id, ...d.data() } as Supplier;
            }
          } else if (adminDb) {
            const nameQ = query(
              collection(adminDb, 'suppliers'),
              where('shopId', '==', shopId),
              where('supplierName', '==', name.trim())
            );
            const nameSnap = await getDocs(nameQ);
            if (!nameSnap.empty) {
              const d = nameSnap.docs[0];
              return { supplierId: d.id, ...d.data() } as Supplier;
            }
            const phoneQ = query(
              collection(adminDb, 'suppliers'),
              where('shopId', '==', shopId),
              where('phone', '==', phone.trim())
            );
            const phoneSnap = await getDocs(phoneQ);
            if (!phoneSnap.empty) {
              const d = phoneSnap.docs[0];
              return { supplierId: d.id, ...d.data() } as Supplier;
            }
          }
          return null;
        },

        createSupplier: async (shopId: string, data: any, actor: any): Promise<string> => {
          const now = new Date().toISOString();
          if (dbRef) {
            const docRef = dbRef.collection('suppliers').doc();
            await docRef.set({
              ...data,
              supplierId: docRef.id,
              shopId,
              isActive: true,
              createdAt: now,
              updatedAt: now,
              createdBy: actor.uid,
              updatedBy: actor.uid
            });
            return docRef.id;
          } else if (adminDb) {
            const colRef = collection(adminDb, 'suppliers');
            const newDoc = doc(colRef);
            await setDoc(newDoc, {
              ...data,
              supplierId: newDoc.id,
              shopId,
              isActive: true,
              createdAt: now,
              updatedAt: now,
              createdBy: actor.uid,
              updatedBy: actor.uid
            });
            return newDoc.id;
          }
          return `mock_sup_${Date.now()}`;
        },

        findActiveMapping: async (shopId: string, supplierId: string, productId: string): Promise<SupplierProductMapping | null> => {
          if (dbRef) {
            const snap = await dbRef.collection('supplierProductMappings')
              .where('shopId', '==', shopId)
              .where('supplierId', '==', supplierId)
              .where('productId', '==', productId)
              .where('isActive', '==', true)
              .get();
            if (!snap.empty) {
              const d = snap.docs[0];
              return { mappingId: d.id, ...d.data() } as SupplierProductMapping;
            }
          } else if (adminDb) {
            const q = query(
              collection(adminDb, 'supplierProductMappings'),
              where('shopId', '==', shopId),
              where('supplierId', '==', supplierId),
              where('productId', '==', productId),
              where('isActive', '==', true)
            );
            const snap = await getDocs(q);
            if (!snap.empty) {
              const d = snap.docs[0];
              return { mappingId: d.id, ...d.data() } as SupplierProductMapping;
            }
          }
          return null;
        },

        addMapping: async (shopId: string, data: any, actor: any): Promise<{ mappingId: string }> => {
          const now = new Date().toISOString();
          if (data.isPreferred) {
            if (dbRef) {
              const prefSnap = await dbRef.collection('supplierProductMappings')
                .where('shopId', '==', shopId)
                .where('productId', '==', data.productId)
                .where('isPreferred', '==', true)
                .get();
              for (const d of prefSnap.docs) {
                await d.ref.update({ isPreferred: false, updatedAt: now, updatedBy: actor.uid });
              }
            } else if (adminDb) {
              const prefQ = query(
                collection(adminDb, 'supplierProductMappings'),
                where('shopId', '==', shopId),
                where('productId', '==', data.productId),
                where('isPreferred', '==', true)
              );
              const prefSnap = await getDocs(prefQ);
              for (const d of prefSnap.docs) {
                await updateDoc(d.ref, { isPreferred: false, updatedAt: now, updatedBy: actor.uid });
              }
            }
          }

          if (dbRef) {
            const mapRef = dbRef.collection('supplierProductMappings').doc();
            await mapRef.set({
              ...data,
              mappingId: mapRef.id,
              shopId,
              createdAt: now,
              updatedAt: now,
              createdBy: actor.uid,
              createdByName: actor.name || actor.email || 'Manager/Owner',
              updatedBy: actor.uid,
              updatedByName: actor.name || actor.email || 'Manager/Owner'
            });
            return { mappingId: mapRef.id };
          } else if (adminDb) {
            const mapRef = doc(collection(adminDb, 'supplierProductMappings'));
            await setDoc(mapRef, {
              ...data,
              mappingId: mapRef.id,
              shopId,
              createdAt: now,
              updatedAt: now,
              createdBy: actor.uid,
              createdByName: actor.name || actor.email || 'Manager/Owner',
              updatedBy: actor.uid,
              updatedByName: actor.name || actor.email || 'Manager/Owner'
            });
            return { mappingId: mapRef.id };
          }

          return { mappingId: `map_${Date.now()}` };
        },

        logAudit: async (shopId: string, action: string, targetType: string, targetId: string, details: string, actor: any, metadata?: any): Promise<void> => {
          const auditPayload = {
            shopId,
            action,
            recordType: targetType,
            recordId: targetId,
            details,
            userId: actor.uid,
            userName: actor.name || actor.email || 'User',
            userRole: actor.role || 'OWNER',
            metadata: metadata || {},
            timestamp: new Date().toISOString()
          };
          if (dbRef) {
            await dbRef.collection('audit_logs').add(auditPayload);
          } else if (adminDb) {
            await addDoc(collection(adminDb, 'audit_logs'), auditPayload);
          }
        }
      };

      const result = await olostepService.approveSupplierMapping(payload, user, dbServices);
      return res.status(200).json(result);
    } catch (err: any) {
      console.error("Approve mapping error:", err);
      const status = err?.message?.includes('Unauthorized') || err?.message?.includes('Forbidden') ? 403 : 400;
      return res.status(status).json({ error: err?.message || "Failed to approve supplier mapping" });
    }
  });

  // Ensure unmatched /api/* routes always return JSON instead of SPA HTML
  app.all("/api/*", (_req, res) => {
    return res.status(404).json({ error: "API endpoint not found" });
  });

  // Ensure API errors (e.g., malformed JSON body) always return JSON rather than Express HTML error pages
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith("/api/")) {
      const status = typeof err?.status === "number" ? err.status : 500;
      return res.status(status).json({ error: err?.message || "Unexpected server error" });
    }
    return next(err);
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });

  let isShuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`Received ${signal}. Starting graceful shutdown...`);

    server.close(async () => {
      console.log("HTTP server closed.");
      try {
        if (admin.apps.length > 0) {
          await Promise.all(admin.apps.map(app => app.delete()));
          console.log("Firebase Admin apps closed.");
        }
      } catch (err) {
        console.error("Error closing Firebase Admin apps:", err);
      }
      console.log("Graceful shutdown complete.");
      process.exit(0);
    });

    setTimeout(() => {
      console.error("Could not close connections in time, forcefully shutting down");
      process.exit(1);
    }, 10000);
  };

  process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
  process.on("SIGINT", () => gracefulShutdown("SIGINT"));
}

startServer();
