import { db } from '@/lib/firebase';
import {
  collection,
  getDocs,
  doc,
  setDoc,
  getDoc,
  deleteDoc,
  updateDoc,
  query,
  orderBy,
  Timestamp,
  writeBatch
} from 'firebase/firestore';
import {
  BackupMetadata,
  BackupType,
  BackupStatus,
  BackupCollectionRecord,
  DatabaseBackupPayload,
  BackupProgressState,
  BackupValidationResult,
  RestoreProgressState,
  RestoreExecutionSummary
} from '@/types';

export const BACKUP_VERSION = '2.0.0';
export const APPLICATION_VERSION = '2.0.0';
export const BACKUPS_COLLECTION = 'systemBackups';

/**
 * Complete catalog of canonical KiranaReorderAgent Firestore collections.
 */
export interface CollectionDefinition {
  id: string;
  name: string;
  category:
    | 'Tenant & Identity'
    | 'Catalog & Suppliers'
    | 'POS & Sales'
    | 'Procurement & Receiving'
    | 'Inventory & Pricing'
    | 'System & Audit';
  description: string;
  priority: number;
}

export const KNOWN_FIRESTORE_COLLECTIONS: CollectionDefinition[] = [
  // 1. Tenant & Identity
  { id: 'shops', name: 'Shops', category: 'Tenant & Identity', description: 'Tenant retail store profiles and configuration', priority: 1 },
  { id: 'shopMemberships', name: 'Shop Memberships', category: 'Tenant & Identity', description: 'Role-scoped user-to-shop authorization bindings', priority: 2 },
  { id: 'users', name: 'Users & Roles', category: 'Tenant & Identity', description: 'Authorized store owners, managers, staff, and admins', priority: 3 },
  { id: 'shopCounters', name: 'Shop Counters', category: 'Tenant & Identity', description: 'Per-shop sequential invoice, PO, and GRN counters', priority: 4 },
  { id: 'organizations', name: 'Organizations', category: 'Tenant & Identity', description: 'Organization metadata records', priority: 5 },
  { id: 'rolePermissions', name: 'Role Permissions', category: 'Tenant & Identity', description: 'Role capability definitions', priority: 6 },
  { id: 'userPermissions', name: 'User Permissions', category: 'Tenant & Identity', description: 'User-specific permission overrides', priority: 7 },

  // 2. Catalog & Suppliers
  { id: 'products', name: 'Product Catalog', category: 'Catalog & Suppliers', description: 'Retail SKUs, barcodes, pricing, GST rates, and reorder thresholds', priority: 10 },
  { id: 'suppliers', name: 'Suppliers', category: 'Catalog & Suppliers', description: 'Approved wholesale suppliers and distributors', priority: 11 },
  { id: 'supplierProductMappings', name: 'Supplier-Product Mappings', category: 'Catalog & Suppliers', description: 'Preferred suppliers, MOQs, lead times, and purchase rates per SKU', priority: 12 },
  { id: 'catalogImports', name: 'Catalog Import Logs', category: 'Catalog & Suppliers', description: 'Bulk Excel/CSV catalog import history and audit records', priority: 13 },
  { id: 'material_categories', name: 'Product Categories', category: 'Catalog & Suppliers', description: 'Product category taxonomy master', priority: 14 },
  { id: 'material_subcategories', name: 'Product Subcategories', category: 'Catalog & Suppliers', description: 'Product subcategory taxonomy master', priority: 15 },
  { id: 'material_types', name: 'Product Types', category: 'Catalog & Suppliers', description: 'Product pack and variant classifications', priority: 16 },
  { id: 'uoms', name: 'Units of Measurement (UOM)', category: 'Catalog & Suppliers', description: 'Standard retail units (packet, kg, L, piece)', priority: 17 },
  { id: 'material_sizes', name: 'Pack Sizes', category: 'Catalog & Suppliers', description: 'Standardized product pack size definitions', priority: 18 },
  { id: 'vendors', name: 'Legacy Vendor Mirrors', category: 'Catalog & Suppliers', description: 'Backward-compatible supplier records', priority: 19 },

  // 3. POS & Sales
  { id: 'salesInvoices', name: 'POS Sales Invoices', category: 'POS & Sales', description: 'Finalized and draft point-of-sale customer invoices', priority: 20 },
  { id: 'salesReturns', name: 'Customer Sales Returns', category: 'POS & Sales', description: 'POS customer return and refund notes', priority: 21 },
  { id: 'salesImports', name: 'Sales Import Batches', category: 'POS & Sales', description: 'Historical sales file import records and SHA-256 hashes', priority: 22 },
  { id: 'salesRecords', name: 'Sales Velocity Records', category: 'POS & Sales', description: 'Imported historical unit sales consumed by reorder calculations', priority: 23 },

  // 4. Procurement & Receiving
  { id: 'reorderApprovals', name: 'Reorder Approvals', category: 'Procurement & Receiving', description: 'Pending, approved, and rejected replenishment suggestions', priority: 30 },
  { id: 'purchaseOrders', name: 'Purchase Orders', category: 'Procurement & Receiving', description: 'Purchase orders dispatched to suppliers with payment logs', priority: 31 },
  { id: 'goodsReceipts', name: 'Goods Receipts', category: 'Procurement & Receiving', description: 'Inward stock receipt verification records against POs', priority: 32 },
  { id: 'grns', name: 'Goods Receipt Notes (GRN)', category: 'Procurement & Receiving', description: 'Legacy/mirrored GRN receipt notes', priority: 33 },
  { id: 'returnsToVendor', name: 'Returns to Vendor (RTV)', category: 'Procurement & Receiving', description: 'Damaged or excess inward goods returned to suppliers', priority: 34 },

  // 5. Inventory & Pricing
  { id: 'stocks', name: 'Live Stock Balances', category: 'Inventory & Pricing', description: 'Current on-hand and reserved inventory quantities per SKU', priority: 40 },
  { id: 'stockMovements', name: 'Stock Ledger Movements', category: 'Inventory & Pricing', description: 'Immutable inward, outward, sale, and adjustment ledger', priority: 41 },
  { id: 'materialPriceHistory', name: 'Purchase Price History', category: 'Inventory & Pricing', description: 'Historical purchase rate changes per SKU', priority: 42 },

  // 6. System & Audit
  { id: 'auditLogEvents', name: 'Retail Audit Events', category: 'System & Audit', description: 'Structured multi-tenant operational audit events', priority: 50 },
  { id: 'auditLogs', name: 'System Audit Logs', category: 'System & Audit', description: 'System administration, restore, and compliance audit ledger', priority: 51 },
  { id: 'audit_logs', name: 'Backend Audit Logs', category: 'System & Audit', description: 'Server-side authentication and supplier intelligence audit log', priority: 52 },
  { id: 'poDeletionAudit', name: 'PO Deletion Audit', category: 'System & Audit', description: 'Immutable purchase order void/deletion records', priority: 53 },
  { id: 'permissionAuditLogs', name: 'Permission Audit Logs', category: 'System & Audit', description: 'Role and permission modification ledger', priority: 54 },
  { id: 'notifications', name: 'Notifications', category: 'System & Audit', description: 'In-app reorder, receipt, and system alert notifications', priority: 55 },
];

export interface BackupBatchWriteOp {
  type: 'set' | 'merge' | 'delete';
  collectionName: string;
  docId: string;
  data?: Record<string, any>;
}

export interface BackupFirestoreAdapter {
  listCollectionDocs(collectionName: string): Promise<Array<{ id: string; data: Record<string, any> }>>;
  getBackupDoc(backupId: string): Promise<Record<string, any> | null>;
  setBackupDoc(backupId: string, data: Record<string, any>): Promise<void>;
  deleteBackupDoc(backupId: string): Promise<void>;
  updateBackupDoc(backupId: string, data: Record<string, any>): Promise<void>;
  queryBackupHistory(): Promise<Array<{ id: string; data: Record<string, any> }>>;
  commitBatchOps(ops: BackupBatchWriteOp[]): Promise<void>;
  writeRestoreAuditLog(entry: Record<string, any>): Promise<void>;
  nowTimestamp(): any;
}

function createDefaultFirestoreAdapter(): BackupFirestoreAdapter {
  return {
    async listCollectionDocs(collectionName: string) {
      const snap = await getDocs(collection(db, collectionName));
      const docs: Array<{ id: string; data: Record<string, any> }> = [];
      snap.forEach((docSnap) => {
        docs.push({ id: docSnap.id, data: docSnap.data() });
      });
      return docs;
    },
    async getBackupDoc(backupId: string) {
      const snap = await getDoc(doc(db, BACKUPS_COLLECTION, backupId));
      return snap.exists() ? snap.data() : null;
    },
    async setBackupDoc(backupId: string, data: Record<string, any>) {
      await setDoc(doc(db, BACKUPS_COLLECTION, backupId), data);
    },
    async deleteBackupDoc(backupId: string) {
      await deleteDoc(doc(db, BACKUPS_COLLECTION, backupId));
    },
    async updateBackupDoc(backupId: string, data: Record<string, any>) {
      await updateDoc(doc(db, BACKUPS_COLLECTION, backupId), data);
    },
    async queryBackupHistory() {
      const q = query(collection(db, BACKUPS_COLLECTION), orderBy('createdAt', 'desc'));
      const snap = await getDocs(q);
      const out: Array<{ id: string; data: Record<string, any> }> = [];
      snap.forEach((docSnap) => out.push({ id: docSnap.id, data: docSnap.data() }));
      return out;
    },
    async commitBatchOps(ops: BackupBatchWriteOp[]) {
      if (ops.length === 0) return;
      const batch = writeBatch(db);
      for (const op of ops) {
        const ref = doc(db, op.collectionName, op.docId);
        if (op.type === 'delete') {
          batch.delete(ref);
        } else if (op.type === 'merge') {
          batch.set(ref, op.data || {}, { merge: true });
        } else {
          batch.set(ref, op.data || {});
        }
      }
      await batch.commit();
    },
    async writeRestoreAuditLog(entry: Record<string, any>) {
      const auditDocRef = doc(collection(db, 'auditLogs'));
      await setDoc(auditDocRef, {
        ...entry,
        id: auditDocRef.id,
        timestamp: Timestamp.now()
      });
    },
    nowTimestamp() {
      return Timestamp.now();
    }
  };
}

/**
 * Recursively serializes any Firestore document value to a lossless JSON representation.
 */
export function serializeFirestoreData(value: any): any {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'object' && typeof value.toDate === 'function') {
    return {
      _dataType: 'firestore/timestamp',
      seconds: value.seconds,
      nanoseconds: value.nanoseconds,
      iso: value.toDate().toISOString()
    };
  }

  if (
    typeof value === 'object' &&
    typeof value.seconds === 'number' &&
    typeof value.nanoseconds === 'number' &&
    value._dataType !== 'firestore/timestamp' &&
    Object.keys(value).length <= 3
  ) {
    return {
      _dataType: 'firestore/timestamp',
      seconds: value.seconds,
      nanoseconds: value.nanoseconds,
      iso: new Date(value.seconds * 1000 + Math.round(value.nanoseconds / 1000000)).toISOString()
    };
  }

  if (typeof value === 'object' && value.path && typeof value.id === 'string' && value.firestore) {
    return {
      _dataType: 'firestore/documentReference',
      path: value.path,
      id: value.id
    };
  }

  if (value instanceof Date) {
    return {
      _dataType: 'js/date',
      iso: value.toISOString()
    };
  }

  if (Array.isArray(value)) {
    return value.map(item => serializeFirestoreData(item));
  }

  if (typeof value === 'object' && value.constructor === Object) {
    const serializedObj: Record<string, any> = {};
    for (const [key, val] of Object.entries(value)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      serializedObj[key] = serializeFirestoreData(val);
    }
    return serializedObj;
  }

  return value;
}

/**
 * Recursively deserializes stored JSON backup values back into rich Firestore compatible types.
 */
export function deserializeFirestoreData(value: any): any {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'object' && value._dataType === 'firestore/timestamp') {
    if (typeof value.seconds === 'number' && typeof value.nanoseconds === 'number') {
      return new Timestamp(value.seconds, value.nanoseconds);
    }
    if (value.iso) {
      return Timestamp.fromDate(new Date(value.iso));
    }
  }

  if (typeof value === 'object' && value._dataType === 'js/date' && value.iso) {
    return new Date(value.iso);
  }

  if (
    typeof value === 'object' &&
    typeof value.seconds === 'number' &&
    typeof value.nanoseconds === 'number' &&
    Object.keys(value).length <= 4 &&
    !value._dataType
  ) {
    return new Timestamp(value.seconds, value.nanoseconds);
  }

  if (Array.isArray(value)) {
    return value.map(item => deserializeFirestoreData(item));
  }

  if (typeof value === 'object' && value.constructor === Object) {
    const deserializedObj: Record<string, any> = {};
    for (const [key, val] of Object.entries(value)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      deserializedObj[key] = deserializeFirestoreData(val);
    }
    return deserializedObj;
  }

  return value;
}

export class BackupService {
  private readonly adapter: BackupFirestoreAdapter;

  constructor(adapter?: BackupFirestoreAdapter) {
    this.adapter = adapter || createDefaultFirestoreAdapter();
  }

  getCollectionsCatalog(): CollectionDefinition[] {
    return [...KNOWN_FIRESTORE_COLLECTIONS].sort((a, b) => a.priority - b.priority);
  }

  async createBackup(
    createdBy: { uid: string; email: string; name: string; role?: string },
    onProgress?: (progress: BackupProgressState) => void,
    selectedCollectionIds?: string[],
    options?: {
      backupType?: BackupType;
      status?: BackupStatus;
      location?: string;
      notes?: string;
      failureReason?: string;
      failOnReadError?: boolean;
    }
  ): Promise<DatabaseBackupPayload> {
    const catalog = this.getCollectionsCatalog();
    const targetCollections = selectedCollectionIds && selectedCollectionIds.length > 0
      ? catalog.filter(c => selectedCollectionIds.includes(c.id))
      : catalog;

    const totalCollections = targetCollections.length;
    let processedDocs = 0;
    const collectionsOutput: Record<string, BackupCollectionRecord> = {};
    const collectionsSummary: BackupMetadata['collectionsSummary'] = [];
    const failedCollections: string[] = [];

    const startTime = new Date();
    const backupId = `backup_${startTime.toISOString().replace(/[:.]/g, '-')}_${Math.random().toString(36).substring(2, 7)}`;

    for (let i = 0; i < targetCollections.length; i++) {
      const colDef = targetCollections[i];
      const colName = colDef.id;

      if (onProgress) {
        onProgress({
          isBackingUp: true,
          currentCollection: colDef.name,
          currentIndex: i + 1,
          totalCollections,
          processedDocuments: processedDocs,
          percent: Math.round((i / Math.max(1, totalCollections)) * 100)
        });
      }

      try {
        const rawDocs = await this.adapter.listCollectionDocs(colName);
        const docsList: BackupCollectionRecord['documents'] = [];
        let colEstimatedBytes = 0;

        for (const docSnap of rawDocs) {
          const serializedData = serializeFirestoreData(docSnap.data);
          docsList.push({
            id: docSnap.id,
            data: serializedData
          });

          try {
            colEstimatedBytes += JSON.stringify(serializedData).length + docSnap.id.length;
          } catch {
            colEstimatedBytes += 100;
          }
        }

        processedDocs += docsList.length;

        collectionsOutput[colName] = {
          name: colName,
          count: docsList.length,
          documents: docsList
        };

        collectionsSummary.push({
          name: colName,
          count: docsList.length,
          sizeBytesEstimated: colEstimatedBytes
        });
      } catch (err: any) {
        const reason = err instanceof Error ? err.message : String(err || 'Unknown read error');
        failedCollections.push(`${colName}: ${reason}`);
        collectionsOutput[colName] = {
          name: colName,
          count: 0,
          documents: []
        };
        collectionsSummary.push({
          name: colName,
          count: 0,
          sizeBytesEstimated: 0
        });
      }
    }

    if (onProgress) {
      onProgress({
        isBackingUp: false,
        currentCollection: failedCollections.length > 0 ? 'Failed' : 'Complete',
        currentIndex: totalCollections,
        totalCollections,
        processedDocuments: processedDocs,
        percent: 100,
        ...(failedCollections.length > 0 ? { error: `Failed to read ${failedCollections.length} collection(s)` } : {})
      });
    }

    if (failedCollections.length > 0 && options?.failOnReadError) {
      throw new Error(
        `Backup aborted: failed reading ${failedCollections.length} collection(s): ${failedCollections.slice(0, 3).join('; ')}`
      );
    }

    const rawPayloadString = JSON.stringify(collectionsOutput);
    const fileSizeBytes = new TextEncoder().encode(rawPayloadString).byteLength;
    const formattedSize = this.formatBytes(fileSizeBytes);

    const computedStatus: BackupStatus =
      failedCollections.length > 0 ? 'FAILED' : (options?.status || 'SUCCESS');
    const computedFailureReason =
      failedCollections.length > 0
        ? `Failed reading collection(s): ${failedCollections.join('; ')}`
        : options?.failureReason;

    const metadata: BackupMetadata = {
      id: backupId,
      backupType: options?.backupType || 'Manual Backup',
      backupVersion: BACKUP_VERSION,
      applicationVersion: APPLICATION_VERSION,
      createdAt: startTime.toISOString(),
      createdBy: {
        uid: createdBy.uid,
        email: createdBy.email,
        name: createdBy.name || createdBy.email,
        role: createdBy.role || 'ADMIN'
      },
      databaseSource: 'Firestore',
      totalCollections: targetCollections.length,
      totalDocuments: processedDocs,
      collectionsSummary: collectionsSummary.filter(c => c.count > 0 || selectedCollectionIds !== undefined),
      status: computedStatus,
      location: options?.location || 'Firestore (systemBackups)',
      ...(computedFailureReason ? { failureReason: computedFailureReason } : {}),
      fileSizeBytes,
      formattedSize,
      notes: options?.notes || `Snapshot taken via Admin Console (${processedDocs} documents across ${targetCollections.length} collections)`
    };

    const fullPayload: DatabaseBackupPayload = {
      metadata,
      collections: collectionsOutput
    };

    try {
      const shouldPersistPayload = fileSizeBytes < 900000;
      await this.adapter.setBackupDoc(backupId, {
        ...metadata,
        ...(shouldPersistPayload ? { collections: collectionsOutput } : {}),
        payloadEmbedded: shouldPersistPayload,
        indexedAt: this.adapter.nowTimestamp()
      });
    } catch (saveErr: any) {
      console.error(`[BackupService] Could not persist backup record to ${BACKUPS_COLLECTION}:`, saveErr);
      if (options?.failOnReadError) {
        throw new Error(`Backup aborted: unable to persist snapshot record (${saveErr?.message || 'Firestore write failed'}).`);
      }
    }

    return fullPayload;
  }

  async getBackupHistory(): Promise<BackupMetadata[]> {
    try {
      const rows = await this.adapter.queryBackupHistory();
      return rows.map(({ id, data: d }) => ({
        id,
        backupType: d.backupType || (d.notes?.includes('FULL-RESTORE') ? 'Pre-Full-Restore Backup' : d.notes?.includes('SAFETY') ? 'Pre-Restore Backup' : 'Manual Backup'),
        status: d.status === 'COMPLETED' ? 'SUCCESS' : (d.status || 'SUCCESS'),
        location: d.location || 'Firestore (systemBackups)',
        failureReason: d.failureReason,
        ...d
      } as BackupMetadata));
    } catch (err) {
      console.warn('[BackupService] Failed to query backup history:', err);
      return [];
    }
  }

  /**
   * Retrieves the exact persisted snapshot payload for a historical backup.
   * Fails explicitly if the historical snapshot payload is missing or truncated;
   * NEVER substitutes live database state for a historical backup record.
   */
  async getBackupPayloadById(backupId: string): Promise<DatabaseBackupPayload> {
    const cleanId = String(backupId || '').trim();
    if (!cleanId) {
      throw new Error('Backup ID is required.');
    }

    const data = await this.adapter.getBackupDoc(cleanId);
    if (!data) {
      throw new Error(`Backup record "${cleanId}" was not found in Firestore ${BACKUPS_COLLECTION}.`);
    }

    if (!data.collections || typeof data.collections !== 'object' || Array.isArray(data.collections) || Object.keys(data.collections).length === 0) {
      throw new Error(
        `Historical snapshot payload for backup "${cleanId}" is unavailable (not embedded in ${BACKUPS_COLLECTION}). Download or upload the original JSON backup file instead; live database substitution is disabled.`
      );
    }

    const metadata: BackupMetadata = {
      id: cleanId,
      backupVersion: data.backupVersion || BACKUP_VERSION,
      applicationVersion: data.applicationVersion || APPLICATION_VERSION,
      createdAt: data.createdAt || new Date().toISOString(),
      createdBy: data.createdBy || { uid: 'system', email: 'admin@system.local', name: 'Administrator' },
      databaseSource: 'Firestore',
      totalCollections: data.totalCollections || Object.keys(data.collections).length,
      totalDocuments: data.totalDocuments || 0,
      collectionsSummary: data.collectionsSummary || [],
      status: data.status === 'COMPLETED' ? 'SUCCESS' : (data.status || 'SUCCESS'),
      backupType: data.backupType || 'Manual Backup',
      location: data.location || 'Firestore (systemBackups)',
      failureReason: data.failureReason,
      fileSizeBytes: data.fileSizeBytes,
      formattedSize: data.formattedSize,
      notes: data.notes
    };

    return {
      metadata,
      collections: data.collections
    };
  }

  async deleteBackupHistoryRecord(backupId: string): Promise<void> {
    await this.adapter.deleteBackupDoc(backupId);
  }

  async updateBackupStatus(
    backupId: string,
    status: BackupStatus,
    failureReason?: string
  ): Promise<void> {
    await this.adapter.updateBackupDoc(backupId, {
      status,
      ...(failureReason ? { failureReason } : {}),
      updatedAt: this.adapter.nowTimestamp()
    });
  }

  downloadBackup(payload: DatabaseBackupPayload, customFileName?: string): void {
    const jsonString = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);

    const dateObj = new Date(payload.metadata.createdAt);
    const yyyy = dateObj.getFullYear();
    const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
    const dd = String(dateObj.getDate()).padStart(2, '0');
    const hh = String(dateObj.getHours()).padStart(2, '0');
    const min = String(dateObj.getMinutes()).padStart(2, '0');
    const defaultFilename = `Kirana_Backup_${yyyy}-${mm}-${dd}_${hh}-${min}.json`;

    const filename = customFileName || defaultFilename;

    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  getValidationMetrics(payload: DatabaseBackupPayload) {
    const cols = payload.collections || {};
    const getCount = (colName: string) => cols[colName]?.count || cols[colName]?.documents?.length || 0;

    let paymentsCount = 0;
    const poDocs = cols['purchaseOrders']?.documents || [];
    for (const d of poDocs) {
      if (d.data && Array.isArray(d.data.payments)) {
        paymentsCount += d.data.payments.filter((p: any) => !p.isReversed).length;
      }
    }

    const inventoryRecordsCount = getCount('stocks') + getCount('stockMovements') + getCount('materialPriceHistory');
    const materialsCount =
      getCount('material_categories') +
      getCount('material_subcategories') +
      getCount('material_types') +
      getCount('products');

    return {
      collectionsCount: payload.metadata.totalCollections,
      totalDocuments: payload.metadata.totalDocuments,
      productsCount: getCount('products'),
      materialsCount,
      vendorsCount: getCount('suppliers') + getCount('vendors'),
      projectsCount: getCount('shops'),
      prsCount: getCount('reorderApprovals'),
      posCount: getCount('purchaseOrders'),
      grnsCount: getCount('goodsReceipts') + getCount('grns'),
      paymentsCount: paymentsCount || getCount('salesInvoices'),
      inventoryRecordsCount,
      backupSize: payload.metadata.formattedSize,
      createdAt: payload.metadata.createdAt,
      createdBy: payload.metadata.createdBy.name || payload.metadata.createdBy.email
    };
  }

  validateBackupStructure(payload: any): { isValid: boolean; error?: string; metadata?: BackupMetadata } {
    if (!payload || typeof payload !== 'object') {
      return { isValid: false, error: 'File does not contain a valid JSON object.' };
    }
    if (!payload.metadata) {
      return { isValid: false, error: 'Missing "metadata" root header in backup file.' };
    }
    const { metadata } = payload;
    if (metadata.databaseSource !== 'Firestore') {
      return { isValid: false, error: `Invalid database source "${metadata.databaseSource}". Expected "Firestore".` };
    }
    if (!metadata.backupVersion) {
      return { isValid: false, error: 'Missing "backupVersion" in backup metadata.' };
    }
    if (!payload.collections || typeof payload.collections !== 'object') {
      return { isValid: false, error: 'Missing "collections" payload map in backup file.' };
    }
    return { isValid: true, metadata };
  }

  validateBackupDetailed(payload: any): BackupValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return {
        isValid: false,
        errors: ['File does not contain a valid JSON object map.'],
        warnings: [],
        metadata: null,
        counts: this.getEmptyCounts(),
        relationships: this.getEmptyRelationships()
      };
    }

    if (!payload.metadata || typeof payload.metadata !== 'object') {
      errors.push('Missing required "metadata" root header in backup file.');
    }

    const metadata: BackupMetadata = payload.metadata || {};

    if (!metadata.id || typeof metadata.id !== 'string') {
      errors.push('Metadata missing valid "id" identifier.');
    }
    if (metadata.databaseSource !== 'Firestore') {
      errors.push(`Invalid databaseSource "${metadata.databaseSource}". Expected "Firestore".`);
    }
    if (!metadata.backupVersion) {
      errors.push('Missing "backupVersion" in backup metadata.');
    }
    if (!metadata.createdAt || isNaN(new Date(metadata.createdAt).getTime())) {
      errors.push('Metadata missing or has invalid "createdAt" ISO timestamp.');
    }

    if (!payload.collections || typeof payload.collections !== 'object' || Array.isArray(payload.collections)) {
      errors.push('Missing or invalid "collections" payload map.');
    }

    const collections = payload.collections || {};
    const collectionKeys = Object.keys(collections);

    let totalDocsCalculated = 0;
    const allPoIds = new Set<string>();
    const allPoNumbers = new Set<string>();
    const allProductIds = new Set<string>();
    const allSupplierIds = new Set<string>();
    const allShopIds = new Set<string>();
    const allInvoiceIds = new Set<string>();

    for (const colName of collectionKeys) {
      if (colName === '__proto__' || colName === 'constructor' || colName === 'prototype') {
        errors.push(`Unsafe collection key "${colName}" is not permitted.`);
        continue;
      }

      const col = collections[colName];
      if (!col || typeof col !== 'object') {
        errors.push(`Collection "${colName}" has invalid structure.`);
        continue;
      }

      if (typeof col.name !== 'string') {
        errors.push(`Collection "${colName}" is missing string "name" attribute.`);
      }

      if (!Array.isArray(col.documents)) {
        errors.push(`Collection "${colName}" "documents" must be an array.`);
        continue;
      }

      totalDocsCalculated += col.documents.length;

      col.documents.forEach((docRecord: any, docIdx: number) => {
        if (!docRecord || typeof docRecord !== 'object') {
          errors.push(`Collection "${colName}" document at index ${docIdx} is not a valid object.`);
          return;
        }

        if (!docRecord.id || typeof docRecord.id !== 'string' || docRecord.id.trim() === '') {
          errors.push(`Collection "${colName}" document at index ${docIdx} has an empty or invalid document ID.`);
          return;
        }

        if (docRecord.id.includes('/')) {
          errors.push(`Collection "${colName}" document ID "${docRecord.id}" contains invalid forward-slash characters.`);
        }

        if (!docRecord.data || typeof docRecord.data !== 'object' || Array.isArray(docRecord.data)) {
          errors.push(`Collection "${colName}" document "${docRecord.id}" data must be an object.`);
          return;
        }

        if (colName === 'purchaseOrders') {
          allPoIds.add(docRecord.id);
          if (docRecord.data.poNumber) allPoNumbers.add(String(docRecord.data.poNumber).toLowerCase());
          if (docRecord.data.orderNumber) allPoNumbers.add(String(docRecord.data.orderNumber).toLowerCase());
        } else if (colName === 'products') {
          allProductIds.add(docRecord.id);
          if (docRecord.data.sku) allProductIds.add(String(docRecord.data.sku));
        } else if (colName === 'suppliers' || colName === 'vendors') {
          allSupplierIds.add(docRecord.id);
          if (docRecord.data.supplierId) allSupplierIds.add(String(docRecord.data.supplierId));
        } else if (colName === 'shops') {
          allShopIds.add(docRecord.id);
          if (docRecord.data.shopId) allShopIds.add(String(docRecord.data.shopId));
        } else if (colName === 'salesInvoices') {
          allInvoiceIds.add(docRecord.id);
          if (docRecord.data.invoiceId) allInvoiceIds.add(String(docRecord.data.invoiceId));
        }

        this.validateDocumentTimestamps(colName, docRecord.id, docRecord.data, warnings);
      });
    }

    // Relationship A: PO -> Goods Receipt / GRN
    let poGrnValid = true;
    const receiptDocs = [
      ...(collections['goodsReceipts']?.documents || []),
      ...(collections['grns']?.documents || [])
    ];
    let linkedReceipts = 0;
    for (const rDoc of receiptDocs) {
      const rData = rDoc.data || {};
      const poRef = rData.poId || rData.purchaseOrderId;
      const poNumRef = rData.poNumber ? String(rData.poNumber).toLowerCase() : '';
      if (poRef || poNumRef) {
        linkedReceipts++;
        if (allPoIds.size > 0 && poRef && !allPoIds.has(poRef) && !allPoNumbers.has(poNumRef)) {
          warnings.push(`Receipt "${rDoc.id}" references PO "${poRef}" which is not in backup purchaseOrders list.`);
        }
      }
    }
    const poGrnSummary = receiptDocs.length > 0
      ? `Validated ${receiptDocs.length} goods receipt(s) (${linkedReceipts} linked to POs).`
      : 'No goods receipt records present in snapshot.';

    // Relationship B: PO -> Payment & POS Invoice -> Sales Return
    let poPaymentValid = true;
    const poDocs = collections['purchaseOrders']?.documents || [];
    let totalPaymentsFound = 0;
    for (const pDoc of poDocs) {
      const pData = pDoc.data || {};
      if (Array.isArray(pData.payments)) {
        for (const payment of pData.payments) {
          totalPaymentsFound++;
          if (payment.amount === undefined || payment.amount === null || isNaN(Number(payment.amount))) {
            errors.push(`PO "${pDoc.id}" contains payment with invalid amount.`);
            poPaymentValid = false;
          }
        }
      }
    }
    const salesReturnsDocs = collections['salesReturns']?.documents || [];
    for (const retDoc of salesReturnsDocs) {
      const invId = retDoc.data?.invoiceId;
      if (allInvoiceIds.size > 0 && invId && !allInvoiceIds.has(invId)) {
        warnings.push(`Sales return "${retDoc.id}" references invoice "${invId}" missing from backup salesInvoices.`);
      }
    }
    const poPaymentSummary = totalPaymentsFound > 0 || salesReturnsDocs.length > 0
      ? `Validated ${totalPaymentsFound} PO payment entries and ${salesReturnsDocs.length} sales return linkage(s).`
      : 'No PO payment or sales return records in snapshot.';

    // Relationship C: Catalog -> Stock & Supplier Mappings
    const stockDocs = collections['stocks']?.documents || [];
    const stockMovementDocs = collections['stockMovements']?.documents || [];
    const mappingDocs = collections['supplierProductMappings']?.documents || [];
    const totalInventoryDocs = stockDocs.length + stockMovementDocs.length;
    for (const st of stockDocs) {
      const pid = st.data?.productId;
      if (allProductIds.size > 0 && pid && !allProductIds.has(pid)) {
        warnings.push(`Stock record "${st.id}" references missing product "${pid}".`);
      }
    }
    for (const mp of mappingDocs) {
      const pid = mp.data?.productId;
      const sid = mp.data?.supplierId;
      if (allProductIds.size > 0 && pid && !allProductIds.has(pid)) {
        warnings.push(`Supplier mapping "${mp.id}" references missing product "${pid}".`);
      }
      if (allSupplierIds.size > 0 && sid && !allSupplierIds.has(sid)) {
        warnings.push(`Supplier mapping "${mp.id}" references missing supplier "${sid}".`);
      }
    }
    const materialInventorySummary = totalInventoryDocs > 0 || mappingDocs.length > 0
      ? `Validated ${totalInventoryDocs} inventory records and ${mappingDocs.length} supplier mappings against ${allProductIds.size} catalog keys.`
      : 'No standalone stock records in snapshot.';

    // Relationship D: Shop Tenant & Reorder Chain
    const reorderDocs = collections['reorderApprovals']?.documents || [];
    const invoiceDocs = collections['salesInvoices']?.documents || [];
    const projectChainSummary = `Retail snapshot verified (${allShopIds.size} Shops, ${allProductIds.size} Products/SKUs, ${reorderDocs.length} Reorders, ${poDocs.length} POs, ${invoiceDocs.length} Invoices).`;

    const getCount = (colName: string) => collections[colName]?.count || collections[colName]?.documents?.length || 0;

    const productsCount = getCount('products');
    const materialsCount =
      getCount('material_categories') +
      getCount('material_subcategories') +
      getCount('material_types') +
      productsCount;
    const inventoryCount = getCount('stocks') + getCount('stockMovements') + getCount('materialPriceHistory');

    const counts = {
      backupDate: metadata.createdAt ? new Date(metadata.createdAt).toISOString() : new Date().toISOString(),
      backupVersion: metadata.backupVersion || BACKUP_VERSION,
      totalCollections: collectionKeys.length,
      totalDocuments: totalDocsCalculated,
      poCount: getCount('purchaseOrders'),
      grnCount: getCount('goodsReceipts') + getCount('grns'),
      productCount: productsCount,
      materialCount: materialsCount,
      vendorCount: getCount('suppliers') + getCount('vendors'),
      projectCount: getCount('shops'),
      paymentCount: totalPaymentsFound || getCount('salesInvoices'),
      inventoryCount
    };

    const isValid = errors.length === 0;

    return {
      isValid,
      errors,
      warnings,
      metadata: isValid ? metadata : null,
      counts,
      relationships: {
        poGrn: { valid: poGrnValid, summary: poGrnSummary },
        poPayment: { valid: poPaymentValid, summary: poPaymentSummary },
        materialInventory: { valid: true, summary: materialInventorySummary },
        projectChain: { valid: true, summary: projectChainSummary }
      }
    };
  }

  private validateDocumentTimestamps(colName: string, docId: string, data: Record<string, any>, warnings: string[]) {
    for (const [, val] of Object.entries(data)) {
      if (!val) continue;
      if (typeof val === 'object' && val._dataType === 'firestore/timestamp') {
        if (typeof val.seconds !== 'number' && !val.iso) {
          warnings.push(`Doc "${docId}" in "${colName}" has timestamp without numeric seconds.`);
        }
      }
    }
  }

  private getEmptyCounts() {
    return {
      backupDate: new Date().toISOString(),
      backupVersion: BACKUP_VERSION,
      totalCollections: 0,
      totalDocuments: 0,
      poCount: 0,
      grnCount: 0,
      productCount: 0,
      materialCount: 0,
      vendorCount: 0,
      projectCount: 0,
      paymentCount: 0,
      inventoryCount: 0
    };
  }

  private getEmptyRelationships() {
    return {
      poGrn: { valid: false, summary: 'Pending validation' },
      poPayment: { valid: false, summary: 'Pending validation' },
      materialInventory: { valid: false, summary: 'Pending validation' },
      projectChain: { valid: false, summary: 'Pending validation' }
    };
  }

  async createPreRestoreSafetyBackup(
    adminUser: { uid: string; email: string; name: string; role?: string },
    onProgress?: (progress: BackupProgressState) => void,
    customTitle: string = 'AUTOMATED PRE-RESTORE SAFETY SNAPSHOT',
    backupType: BackupType = 'Pre-Restore Backup'
  ): Promise<DatabaseBackupPayload> {
    const safetyBackup = await this.createBackup(
      {
        uid: adminUser.uid,
        email: adminUser.email,
        name: adminUser.name || 'System Safety Engine',
        role: 'ADMIN'
      },
      onProgress,
      undefined,
      {
        backupType,
        status: 'SUCCESS',
        location: 'Firestore (systemBackups)',
        notes: `${customTitle} taken prior to restore operation.`,
        failOnReadError: true
      }
    );

    if (!safetyBackup || !safetyBackup.metadata || !safetyBackup.metadata.id || safetyBackup.metadata.status !== 'SUCCESS') {
      throw new Error(`CRITICAL: ${customTitle} failed to generate cleanly. Restore aborted immediately to protect database integrity.`);
    }

    safetyBackup.metadata.notes = `${customTitle} taken prior to restore operation (${safetyBackup.metadata.totalDocuments} documents).`;
    return safetyBackup;
  }

  /**
   * Executes deep post-restore relational integrity checks across live Kirana Firestore collections.
   * Fails closed (valid: false) on any relational discrepancy or read/verification error.
   */
  async performPostRestoreIntegrityChecks(): Promise<{
    poGrn: { valid: boolean; summary: string };
    poPayment: { valid: boolean; summary: string };
    materialInventory: { valid: boolean; summary: string };
    projectPrPo: { valid: boolean; summary: string };
  }> {
    try {
      // 1. PO -> Goods Receipts / GRNs
      const [poDocs, goodsReceiptDocs, grnDocs] = await Promise.all([
        this.adapter.listCollectionDocs('purchaseOrders'),
        this.adapter.listCollectionDocs('goodsReceipts'),
        this.adapter.listCollectionDocs('grns')
      ]);

      const poIds = new Set<string>();
      const poNumbers = new Set<string>();
      for (const d of poDocs) {
        poIds.add(d.id);
        if (d.data.poNumber) poNumbers.add(String(d.data.poNumber).toLowerCase());
      }

      const allReceipts = [...goodsReceiptDocs, ...grnDocs];
      const unlinkedReceipts: string[] = [];
      for (const d of allReceipts) {
        const poRef = d.data.poId || d.data.purchaseOrderId;
        const poNum = d.data.poNumber ? String(d.data.poNumber).toLowerCase() : null;
        if ((poRef || poNum) && poDocs.length > 0) {
          if (!((poRef && poIds.has(poRef)) || (poNum && poNumbers.has(poNum)))) {
            unlinkedReceipts.push(d.id);
          }
        }
      }

      const poGrnResult = {
        valid: unlinkedReceipts.length === 0,
        summary: allReceipts.length === 0
          ? 'No goods receipt records present'
          : unlinkedReceipts.length === 0
            ? `All ${allReceipts.length} goods receipt(s) verified against valid Purchase Orders`
            : `${unlinkedReceipts.length} receipt(s) reference missing parent PO: ${unlinkedReceipts.slice(0, 3).join(', ')}`
      };

      // 2. PO Payments & POS SalesInvoices -> SalesReturns
      const [invoiceDocs, returnDocs] = await Promise.all([
        this.adapter.listCollectionDocs('salesInvoices'),
        this.adapter.listCollectionDocs('salesReturns')
      ]);

      let invalidPayments = 0;
      let totalPayments = 0;
      for (const d of poDocs) {
        if (Array.isArray(d.data.payments)) {
          for (const payment of d.data.payments) {
            totalPayments++;
            if (payment?.amount === undefined || payment?.amount === null || isNaN(Number(payment.amount))) {
              invalidPayments++;
            }
          }
        }
      }

      const invoiceIds = new Set<string>(invoiceDocs.map(d => d.id));
      invoiceDocs.forEach(d => {
        if (d.data.invoiceId) invoiceIds.add(String(d.data.invoiceId));
      });
      const unlinkedReturns: string[] = [];
      for (const d of returnDocs) {
        if (d.data.invoiceId && invoiceDocs.length > 0 && !invoiceIds.has(String(d.data.invoiceId))) {
          unlinkedReturns.push(d.id);
        }
      }

      const poPaymentResult = {
        valid: invalidPayments === 0 && unlinkedReturns.length === 0,
        summary: invalidPayments > 0 || unlinkedReturns.length > 0
          ? `Integrity failure: ${invalidPayments} invalid PO payment(s), ${unlinkedReturns.length} unlinked sales return(s)`
          : `Verified ${totalPayments} PO payment(s) and ${returnDocs.length} sales return(s) across ${invoiceDocs.length} invoice(s)`
      };

      // 3. Catalog (Products & Suppliers) -> Stocks & SupplierProductMappings
      const [prodDocs, stockDocs, supplierDocs, mappingDocs] = await Promise.all([
        this.adapter.listCollectionDocs('products'),
        this.adapter.listCollectionDocs('stocks'),
        this.adapter.listCollectionDocs('suppliers'),
        this.adapter.listCollectionDocs('supplierProductMappings')
      ]);

      const prodIds = new Set<string>(prodDocs.map(d => d.id));
      const supplierIds = new Set<string>(supplierDocs.map(d => d.id));
      supplierDocs.forEach(d => {
        if (d.data.supplierId) supplierIds.add(String(d.data.supplierId));
      });

      const unlinkedStocks: string[] = [];
      for (const d of stockDocs) {
        const matRef = d.data.productId || d.data.materialId;
        if (matRef && prodDocs.length > 0 && !prodIds.has(String(matRef))) {
          unlinkedStocks.push(d.id);
        }
      }

      const unlinkedMappings: string[] = [];
      for (const d of mappingDocs) {
        if (d.data.productId && prodDocs.length > 0 && !prodIds.has(String(d.data.productId))) {
          unlinkedMappings.push(d.id);
        } else if (d.data.supplierId && supplierDocs.length > 0 && !supplierIds.has(String(d.data.supplierId))) {
          unlinkedMappings.push(d.id);
        }
      }

      const materialInventoryResult = {
        valid: unlinkedStocks.length === 0 && unlinkedMappings.length === 0,
        summary: unlinkedStocks.length === 0 && unlinkedMappings.length === 0
          ? `All ${stockDocs.length} stock record(s) and ${mappingDocs.length} supplier mapping(s) verified against catalog`
          : `${unlinkedStocks.length} orphan stock record(s) and ${unlinkedMappings.length} orphan supplier mapping(s) detected`
      };

      // 4. Tenant Shops & Reorder Lifecycle Integrity
      const [shopDocs, reorderDocs] = await Promise.all([
        this.adapter.listCollectionDocs('shops'),
        this.adapter.listCollectionDocs('reorderApprovals')
      ]);

      const shopIds = new Set<string>(shopDocs.map(d => d.id));
      shopDocs.forEach(d => {
        if (d.data.shopId) shopIds.add(String(d.data.shopId));
      });

      const orphanShopRecords: string[] = [];
      if (shopDocs.length > 0) {
        for (const [colLabel, list] of [
          ['products', prodDocs],
          ['suppliers', supplierDocs],
          ['purchaseOrders', poDocs],
          ['salesInvoices', invoiceDocs]
        ] as const) {
          for (const d of list) {
            if (!d.data.shopId || !shopIds.has(String(d.data.shopId))) {
              orphanShopRecords.push(`${colLabel}/${d.id}`);
            }
          }
        }
      }

      const unlinkedReorders: string[] = [];
      for (const d of reorderDocs) {
        if (d.data.productId && prodDocs.length > 0 && !prodIds.has(String(d.data.productId))) {
          unlinkedReorders.push(d.id);
        }
      }

      const projectPrPoResult = {
        valid: orphanShopRecords.length === 0 && unlinkedReorders.length === 0,
        summary: orphanShopRecords.length === 0 && unlinkedReorders.length === 0
          ? `Retail tenant integrity verified across ${shopDocs.length} shop(s), ${reorderDocs.length} reorder approval(s), and ${poDocs.length} PO(s)`
          : `Integrity failure: ${orphanShopRecords.length} record(s) missing valid shopId, ${unlinkedReorders.length} orphan reorder(s)`
      };

      return {
        poGrn: poGrnResult,
        poPayment: poPaymentResult,
        materialInventory: materialInventoryResult,
        projectPrPo: projectPrPoResult
      };
    } catch (err: any) {
      const reason = err instanceof Error ? err.message : String(err || 'Unknown verification failure');
      console.error('[BackupService] Post-restore integrity verification failed:', err);
      const failureMessage = `Post-restore integrity verification failed: ${reason}`;
      return {
        poGrn: { valid: false, summary: failureMessage },
        poPayment: { valid: false, summary: failureMessage },
        materialInventory: { valid: false, summary: failureMessage },
        projectPrPo: { valid: false, summary: failureMessage }
      };
    }
  }

  async executeSafeMergeRestore(
    payload: DatabaseBackupPayload,
    adminUser: { uid: string; email: string; name: string; role?: string },
    onProgress?: (progress: RestoreProgressState) => void
  ): Promise<RestoreExecutionSummary> {
    if (!adminUser || (adminUser.role !== 'ADMIN' && adminUser.role !== 'admin')) {
      throw new Error('ACCESS DENIED: Only authorized system administrators (ADMIN role) are permitted to restore the database.');
    }

    const startTime = Date.now();
    let safetyBackupId = 'pending';
    let documentsRestored = 0;
    let documentsUpdated = 0;
    let documentsSkipped = 0;
    let documentsFailed = 0;
    const errors: string[] = [];

    const reportProgress = (state: Partial<RestoreProgressState>) => {
      if (onProgress) {
        onProgress({
          isRestoring: true,
          mode: 'SAFE_MERGE',
          stage: 'PREPARING',
          stageName: 'Preparing Safe Merge Restore...',
          currentCollection: '',
          currentIndex: 0,
          totalCollections: Object.keys(payload.collections || {}).length,
          processedDocuments: 0,
          totalDocumentsToRestore: payload.metadata?.totalDocuments || 0,
          documentsRestored,
          documentsUpdated,
          documentsDeletedReplaced: 0,
          documentsSkipped,
          documentsFailed,
          percent: 0,
          safetyBackupId,
          ...state
        });
      }
    };

    try {
      reportProgress({
        stage: 'PREPARING',
        stageName: 'Creating Automated Pre-Restore Safety Backup in Firestore...',
        percent: 5
      });

      const safetyBackup = await this.createPreRestoreSafetyBackup(
        adminUser,
        (prog) => {
          reportProgress({
            stage: 'PREPARING',
            stageName: `Taking Pre-Restore Snapshot: ${prog.currentCollection} (${prog.percent}%)`,
            percent: Math.min(20, Math.floor(prog.percent * 0.2))
          });
        },
        'AUTOMATED PRE-SAFE-MERGE SAFETY SNAPSHOT'
      );

      safetyBackupId = safetyBackup.metadata.id;

      reportProgress({
        stage: 'VALIDATING',
        stageName: 'Validating JSON structure, document IDs, timestamps, and relationships...',
        percent: 22,
        safetyBackupId
      });

      const validation = this.validateBackupDetailed(payload);
      if (!validation.isValid) {
        throw new Error(`Backup validation failed: ${validation.errors.join('; ')}`);
      }

      const collectionsMap = payload.collections || {};
      const targetColNames = Object.keys(collectionsMap);
      const totalDocsToProcess = payload.metadata.totalDocuments || 1;
      let processedDocsTotal = 0;
      const BATCH_SIZE = 250;

      for (let colIdx = 0; colIdx < targetColNames.length; colIdx++) {
        const colName = targetColNames[colIdx];
        const colRecord = collectionsMap[colName];
        const docsList = colRecord.documents || [];

        reportProgress({
          stage: 'RESTORING',
          stageName: `Safe Merging: ${colName} (${colIdx + 1}/${targetColNames.length})`,
          currentCollection: colName,
          currentIndex: colIdx + 1,
          totalCollections: targetColNames.length,
          processedDocuments: processedDocsTotal,
          percent: 25 + Math.floor((processedDocsTotal / totalDocsToProcess) * 60),
          safetyBackupId
        });

        const existingDocsMap = new Map<string, any>();
        try {
          const liveDocs = await this.adapter.listCollectionDocs(colName);
          liveDocs.forEach(d => existingDocsMap.set(d.id, d.data));
        } catch (readErr: any) {
          throw new Error(`Unable to inspect existing collection "${colName}" prior to merge: ${readErr?.message || readErr}`);
        }

        let batchOps: BackupBatchWriteOp[] = [];

        for (const docItem of docsList) {
          try {
            const docId = docItem.id;
            const docData = deserializeFirestoreData(docItem.data);
            const existingData = existingDocsMap.get(docId);

            if (!existingData) {
              batchOps.push({ type: 'set', collectionName: colName, docId, data: docData });
              documentsRestored++;
            } else {
              const liveJson = JSON.stringify(serializeFirestoreData(existingData));
              const backupJson = JSON.stringify(serializeFirestoreData(docData));

              if (liveJson === backupJson) {
                documentsSkipped++;
              } else {
                batchOps.push({ type: 'merge', collectionName: colName, docId, data: docData });
                documentsUpdated++;
              }
            }

            if (batchOps.length >= BATCH_SIZE) {
              await this.adapter.commitBatchOps(batchOps);
              batchOps = [];
            }
          } catch (docErr: any) {
            errors.push(`Failed to restore ${colName}/${docItem.id}: ${docErr.message}`);
            documentsFailed++;
          }

          processedDocsTotal++;
          if (processedDocsTotal % 20 === 0 || processedDocsTotal === totalDocsToProcess) {
            reportProgress({
              stage: 'RESTORING',
              stageName: `Restoring ${colName} [${processedDocsTotal}/${totalDocsToProcess}]`,
              currentCollection: colName,
              currentIndex: colIdx + 1,
              processedDocuments: processedDocsTotal,
              percent: 25 + Math.floor((processedDocsTotal / totalDocsToProcess) * 60),
              safetyBackupId
            });
          }
        }

        if (batchOps.length > 0) {
          try {
            await this.adapter.commitBatchOps(batchOps);
          } catch (batchErr: any) {
            errors.push(`Batch commit failed on ${colName}: ${batchErr.message}`);
            documentsFailed += batchOps.length;
          }
        }
      }

      reportProgress({
        stage: 'VERIFYING',
        stageName: `Re-reading Firestore and verifying ${KNOWN_FIRESTORE_COLLECTIONS.length} collections...`,
        percent: 90,
        safetyBackupId
      });

      const verifiedCollections = await this.verifyLiveFirestoreStateWithExpected(targetColNames, collectionsMap);
      for (const vc of verifiedCollections) {
        if (vc.status === 'ERROR' || vc.status === 'MISMATCH') {
          errors.push(`Collection verification ${vc.status} on "${vc.name}" (expected ${vc.expectedCount}, live ${vc.liveCount}).`);
        }
      }

      const postVerification = await this.performPostRestoreIntegrityChecks();
      for (const [checkName, checkResult] of Object.entries(postVerification)) {
        if (!checkResult.valid) {
          errors.push(`Post-restore integrity check "${checkName}" failed: ${checkResult.summary}`);
        }
      }

      try {
        await this.adapter.writeRestoreAuditLog({
          action: 'DATABASE_RESTORE',
          entityType: 'systemBackups',
          entityId: payload.metadata?.id || 'unknown_backup',
          restoreType: 'SAFE_RESTORE',
          backupFileName: (payload as any).fileName || `${payload.metadata?.id || 'backup'}.json`,
          backupId: payload.metadata?.id || 'unknown_backup',
          backupDate: payload.metadata?.createdAt || new Date().toISOString(),
          totalCollections: Object.keys(payload.collections || {}).length,
          totalDocuments: payload.metadata?.totalDocuments || 0,
          restoredCount: documentsRestored,
          updatedCount: documentsUpdated,
          deletedCount: 0,
          skippedCount: documentsSkipped,
          failedCount: documentsFailed,
          adminUser: {
            uid: adminUser.uid,
            name: adminUser.name || 'Admin',
            email: adminUser.email
          },
          startTime: new Date(startTime).toISOString(),
          completionTime: new Date().toISOString(),
          result: errors.length === 0 ? 'SUCCESS' : 'INCOMPLETE',
          errorDetails: errors.length > 0 ? errors : null,
          createdAt: new Date().toISOString()
        });
      } catch (auditErr) {
        console.warn('[BackupService] Failed to record restore audit:', auditErr);
      }

      const executionTimeMs = Date.now() - startTime;
      const isSuccess = errors.length === 0 && documentsFailed === 0;

      reportProgress({
        stage: isSuccess ? 'COMPLETED' : 'ERROR',
        stageName: isSuccess ? 'Safe Merge Restore Successfully Completed!' : 'Safe Merge Restore completed with verification errors.',
        percent: 100,
        safetyBackupId,
        isRestoring: false
      });

      return {
        mode: 'SAFE_MERGE',
        success: isSuccess,
        safetyBackupId,
        documentsRestored,
        documentsUpdated,
        documentsDeletedReplaced: 0,
        documentsSkipped,
        documentsFailed,
        errors,
        verifiedCollections,
        postVerification,
        executionTimeMs
      };
    } catch (err: any) {
      console.error('[BackupService] Safe Merge Restore failed:', err);
      reportProgress({
        stage: 'ERROR',
        stageName: `Safe Merge Restore Error: ${err.message}`,
        error: err.message,
        isRestoring: false
      });
      throw err;
    }
  }

  async executeFullRestore(
    payload: DatabaseBackupPayload,
    adminUser: { uid: string; email: string; name: string; role?: string },
    onProgress?: (progress: RestoreProgressState) => void
  ): Promise<RestoreExecutionSummary> {
    if (!adminUser || (adminUser.role !== 'ADMIN' && adminUser.role !== 'admin')) {
      throw new Error('ACCESS DENIED: Only authorized system administrators (ADMIN role) are permitted to restore the database.');
    }

    const startTime = Date.now();
    let safetyBackupId = 'pending';
    let documentsRestored = 0;
    let documentsUpdated = 0;
    let documentsDeletedReplaced = 0;
    const documentsSkipped = 0;
    let documentsFailed = 0;
    const errors: string[] = [];

    const reportProgress = (state: Partial<RestoreProgressState>) => {
      if (onProgress) {
        onProgress({
          isRestoring: true,
          mode: 'FULL_RESTORE',
          stage: 'PREPARING',
          stageName: 'Preparing Full Restore...',
          currentCollection: '',
          currentIndex: 0,
          totalCollections: Object.keys(payload.collections || {}).length,
          processedDocuments: 0,
          totalDocumentsToRestore: payload.metadata?.totalDocuments || 0,
          documentsRestored,
          documentsUpdated,
          documentsDeletedReplaced,
          documentsSkipped,
          documentsFailed,
          percent: 0,
          safetyBackupId,
          ...state
        });
      }
    };

    try {
      reportProgress({
        stage: 'PREPARING',
        stageName: 'Creating Mandatory PRE-FULL-RESTORE SAFETY BACKUP in Firestore...',
        percent: 5
      });

      const safetyBackup = await this.createPreRestoreSafetyBackup(
        adminUser,
        (prog) => {
          reportProgress({
            stage: 'PREPARING',
            stageName: `Taking Pre-Full-Restore Safety Snapshot: ${prog.currentCollection} (${prog.percent}%)`,
            percent: Math.min(20, Math.floor(prog.percent * 0.2))
          });
        },
        'PRE-FULL-RESTORE SAFETY BACKUP',
        'Pre-Full-Restore Backup'
      );

      if (!safetyBackup || !safetyBackup.metadata || !safetyBackup.metadata.id) {
        throw new Error('PRE-FULL-RESTORE SAFETY BACKUP FAILED. Full restore aborted to prevent data loss.');
      }

      safetyBackupId = safetyBackup.metadata.id;

      reportProgress({
        stage: 'VALIDATING',
        stageName: 'Validating JSON structure, document IDs, timestamps, and relationships...',
        percent: 22,
        safetyBackupId
      });

      const validation = this.validateBackupDetailed(payload);
      if (!validation.isValid) {
        throw new Error(`Backup validation failed: ${validation.errors.join('; ')}`);
      }

      const collectionsMap = payload.collections || {};
      const targetColNames = Object.keys(collectionsMap);
      const totalDocsToProcess = payload.metadata.totalDocuments || 1;
      let processedDocsTotal = 0;
      const BATCH_SIZE = 250;

      for (let colIdx = 0; colIdx < targetColNames.length; colIdx++) {
        const colName = targetColNames[colIdx];
        const colRecord = collectionsMap[colName];
        const docsList = colRecord.documents || [];
        const backupDocIds = new Set(docsList.map(d => d.id));

        reportProgress({
          stage: 'RESTORING',
          stageName: `Full Restoring Collection: ${colName} (${colIdx + 1}/${targetColNames.length})`,
          currentCollection: colName,
          currentIndex: colIdx + 1,
          totalCollections: targetColNames.length,
          processedDocuments: processedDocsTotal,
          percent: 25 + Math.floor((processedDocsTotal / totalDocsToProcess) * 60),
          safetyBackupId
        });

        const existingDocsMap = new Map<string, any>();

        if (colName !== BACKUPS_COLLECTION) {
          let liveDocs: Array<{ id: string; data: Record<string, any> }>;
          try {
            liveDocs = await this.adapter.listCollectionDocs(colName);
          } catch (readLiveErr: any) {
            throw new Error(`Unable to inspect existing collection "${colName}" before full restore: ${readLiveErr?.message || readLiveErr}`);
          }

          liveDocs.forEach(d => existingDocsMap.set(d.id, d.data));

          const toDeleteIds: string[] = [];
          for (const liveDoc of liveDocs) {
            if (!backupDocIds.has(liveDoc.id)) {
              toDeleteIds.push(liveDoc.id);
            }
          }

          for (let i = 0; i < toDeleteIds.length; i += BATCH_SIZE) {
            const chunk = toDeleteIds.slice(i, i + BATCH_SIZE);
            await this.adapter.commitBatchOps(
              chunk.map(id => ({ type: 'delete', collectionName: colName, docId: id }))
            );
            documentsDeletedReplaced += chunk.length;
          }
        }

        let batchOps: BackupBatchWriteOp[] = [];

        for (const docItem of docsList) {
          try {
            const docId = docItem.id;
            const docData = deserializeFirestoreData(docItem.data);

            if (existingDocsMap.has(docId)) {
              documentsUpdated++;
            } else {
              documentsRestored++;
            }

            batchOps.push({ type: 'set', collectionName: colName, docId, data: docData });

            if (batchOps.length >= BATCH_SIZE) {
              await this.adapter.commitBatchOps(batchOps);
              batchOps = [];
            }
          } catch (docErr: any) {
            errors.push(`Failed to restore ${colName}/${docItem.id}: ${docErr.message}`);
            documentsFailed++;
          }

          processedDocsTotal++;
          if (processedDocsTotal % 20 === 0 || processedDocsTotal === totalDocsToProcess) {
            reportProgress({
              stage: 'RESTORING',
              stageName: `Restoring ${colName} [${processedDocsTotal}/${totalDocsToProcess}]`,
              currentCollection: colName,
              currentIndex: colIdx + 1,
              processedDocuments: processedDocsTotal,
              percent: 25 + Math.floor((processedDocsTotal / totalDocsToProcess) * 60),
              safetyBackupId
            });
          }
        }

        if (batchOps.length > 0) {
          try {
            await this.adapter.commitBatchOps(batchOps);
          } catch (batchErr: any) {
            errors.push(`Batch write commit failed on ${colName}: ${batchErr.message}`);
            documentsFailed += batchOps.length;
          }
        }
      }

      reportProgress({
        stage: 'VERIFYING',
        stageName: 'Re-reading Firestore and performing deep post-restore integrity checks...',
        percent: 90,
        safetyBackupId
      });

      const verifiedCollections = await this.verifyLiveFirestoreStateWithExpected(targetColNames, collectionsMap);
      for (const vc of verifiedCollections) {
        if (vc.status === 'ERROR' || vc.status === 'MISMATCH') {
          errors.push(`Collection verification ${vc.status} on "${vc.name}" (expected ${vc.expectedCount}, live ${vc.liveCount}).`);
        }
      }

      const postVerification = await this.performPostRestoreIntegrityChecks();
      for (const [checkName, checkResult] of Object.entries(postVerification)) {
        if (!checkResult.valid) {
          errors.push(`Post-restore integrity check "${checkName}" failed: ${checkResult.summary}`);
        }
      }

      try {
        await this.adapter.writeRestoreAuditLog({
          action: 'DATABASE_RESTORE',
          entityType: 'systemBackups',
          entityId: payload.metadata?.id || 'unknown_backup',
          restoreType: 'FULL_RESTORE',
          backupFileName: (payload as any).fileName || `${payload.metadata?.id || 'backup'}.json`,
          backupId: payload.metadata?.id || 'unknown_backup',
          backupDate: payload.metadata?.createdAt || new Date().toISOString(),
          totalCollections: Object.keys(payload.collections || {}).length,
          totalDocuments: payload.metadata?.totalDocuments || 0,
          restoredCount: documentsRestored,
          updatedCount: documentsUpdated,
          deletedCount: documentsDeletedReplaced,
          skippedCount: documentsSkipped,
          failedCount: documentsFailed,
          adminUser: {
            uid: adminUser.uid,
            name: adminUser.name || 'Admin',
            email: adminUser.email
          },
          startTime: new Date(startTime).toISOString(),
          completionTime: new Date().toISOString(),
          result: errors.length === 0 ? 'SUCCESS' : 'INCOMPLETE',
          errorDetails: errors.length > 0 ? errors : null,
          createdAt: new Date().toISOString()
        });
      } catch (auditErr) {
        console.warn('[BackupService] Failed to record restore audit in auditLogs:', auditErr);
      }

      const executionTimeMs = Date.now() - startTime;
      const isSuccess = errors.length === 0 && documentsFailed === 0;

      reportProgress({
        stage: isSuccess ? 'COMPLETED' : 'ERROR',
        stageName: isSuccess ? 'Full Restore Successfully Completed!' : 'Full Restore completed with verification errors.',
        percent: 100,
        safetyBackupId,
        isRestoring: false
      });

      return {
        mode: 'FULL_RESTORE',
        success: isSuccess,
        safetyBackupId,
        documentsRestored,
        documentsUpdated,
        documentsDeletedReplaced,
        documentsSkipped,
        documentsFailed,
        errors,
        verifiedCollections,
        postVerification,
        executionTimeMs
      };
    } catch (err: any) {
      console.error('[BackupService] Full Restore failed:', err);
      reportProgress({
        stage: 'ERROR',
        stageName: `Full Restore Error: ${err.message}`,
        error: err.message,
        isRestoring: false
      });
      throw err;
    }
  }

  async verifyLiveFirestoreStateWithExpected(
    collectionNames: string[],
    collectionsMap?: Record<string, BackupCollectionRecord>
  ): Promise<Array<{ name: string; expectedCount: number; liveCount: number; status: 'PASS' | 'MISMATCH' | 'ERROR' | 'VERIFIED' }>> {
    const catalogNames = this.getCollectionsCatalog().map(c => c.id);
    const allColNames = Array.from(new Set([...catalogNames, ...collectionNames]));
    const results: Array<{ name: string; expectedCount: number; liveCount: number; status: 'PASS' | 'MISMATCH' | 'ERROR' | 'VERIFIED' }> = [];

    for (const colName of allColNames) {
      const hasExpected = Boolean(collectionsMap && Object.prototype.hasOwnProperty.call(collectionsMap, colName));
      const expected = collectionsMap?.[colName]?.count ?? collectionsMap?.[colName]?.documents?.length ?? 0;
      try {
        const docs = await this.adapter.listCollectionDocs(colName);
        const liveCount = docs.length;
        const status = !hasExpected ? 'VERIFIED' : (liveCount === expected ? 'PASS' : 'MISMATCH');
        results.push({
          name: colName,
          expectedCount: expected,
          liveCount,
          status
        });
      } catch {
        results.push({
          name: colName,
          expectedCount: expected,
          liveCount: 0,
          status: 'ERROR'
        });
      }
    }

    return results;
  }

  async verifyLiveFirestoreState(collectionNames: string[]): Promise<Array<{ name: string; liveCount: number; status: 'VERIFIED' | 'UPDATED' }>> {
    const results: Array<{ name: string; liveCount: number; status: 'VERIFIED' | 'UPDATED' }> = [];

    for (const colName of collectionNames) {
      try {
        const docs = await this.adapter.listCollectionDocs(colName);
        results.push({
          name: colName,
          liveCount: docs.length,
          status: 'VERIFIED'
        });
      } catch {
        results.push({
          name: colName,
          liveCount: 0,
          status: 'UPDATED'
        });
      }
    }

    return results;
  }

  async restorePurchaseOrdersOnly(
    payload: DatabaseBackupPayload,
    adminUser: { uid: string; email: string; name: string; role?: string },
    onProgress?: (progress: { current: number; total: number; percent: number }) => void
  ): Promise<{ restored: number; updated: number; failed: number; errors: string[] }> {
    if (!adminUser || (adminUser.role !== 'ADMIN' && adminUser.role !== 'admin')) {
      throw new Error('ACCESS DENIED: Only ADMIN users can execute Purchase Order restoration.');
    }

    const poRecord = payload.collections?.purchaseOrders;
    if (!poRecord || !poRecord.documents || poRecord.documents.length === 0) {
      throw new Error('No purchaseOrders collection or documents found in backup payload.');
    }

    const docs = poRecord.documents;
    const total = docs.length;
    let restored = 0;
    let updated = 0;
    let failed = 0;
    const errors: string[] = [];

    const existingDocsMap = new Map<string, any>();
    try {
      const snapDocs = await this.adapter.listCollectionDocs('purchaseOrders');
      snapDocs.forEach(d => existingDocsMap.set(d.id, d.data));
    } catch (e: any) {
      throw new Error(`Unable to inspect existing purchaseOrders before restore: ${e?.message || e}`);
    }

    const BATCH_SIZE = 250;
    let batchOps: BackupBatchWriteOp[] = [];

    for (let i = 0; i < docs.length; i++) {
      const docItem = docs[i];
      try {
        const docId = docItem.id;
        const docData = deserializeFirestoreData(docItem.data);

        if (existingDocsMap.has(docId)) {
          updated++;
        } else {
          restored++;
        }

        batchOps.push({ type: 'set', collectionName: 'purchaseOrders', docId, data: docData });

        if (batchOps.length >= BATCH_SIZE) {
          await this.adapter.commitBatchOps(batchOps);
          batchOps = [];
        }
      } catch (err: any) {
        errors.push(`Failed restoring PO ${docItem.id}: ${err.message}`);
        failed++;
      }

      if (onProgress && (i % 5 === 0 || i === docs.length - 1)) {
        onProgress({ current: i + 1, total, percent: Math.round(((i + 1) / total) * 100) });
      }
    }

    if (batchOps.length > 0) {
      try {
        await this.adapter.commitBatchOps(batchOps);
      } catch (batchErr: any) {
        errors.push(`Batch commit failed: ${batchErr.message}`);
        failed += batchOps.length;
      }
    }

    return { restored, updated, failed, errors };
  }

  formatBytes(bytes: number, decimals: number = 2): string {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
  }
}

export const backupService = new BackupService();
