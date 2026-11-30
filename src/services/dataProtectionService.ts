import { db } from '@/lib/firebase';
import { 
  collection, 
  doc, 
  getDoc, 
  getDocs, 
  updateDoc, 
  addDoc, 
  query, 
  where, 
  orderBy, 
  limit, 
  Timestamp 
} from 'firebase/firestore';
import { UserRole, EnterpriseAuditLog } from '@/types';

export interface ProtectedCollectionConfig {
  id: string;
  name: string;
  typeLabel: string;
  nameField: string | ((data: any) => string);
  projectField?: string | ((data: any) => string);
  isOperational?: boolean; // PR, PO, GRN, StockMovement, Challan, Payment
}

export const PROTECTED_COLLECTIONS: ProtectedCollectionConfig[] = [
  {
    id: 'products',
    name: 'Products & Materials',
    typeLabel: 'Product',
    nameField: (d) => d.name || d.sku || 'Unnamed Product',
    isOperational: false,
  },
  {
    id: 'purchaseRequisitions',
    name: 'Purchase Requisitions',
    typeLabel: 'Purchase Requisition',
    nameField: (d) => d.prNumber || d.requisitionNumber || 'PR',
    projectField: (d) => d.projectName || d.projectId || '',
    isOperational: true,
  },
  {
    id: 'purchaseOrders',
    name: 'Purchase Orders',
    typeLabel: 'Purchase Order',
    nameField: (d) => d.poNumber || 'PO',
    projectField: (d) => d.projectName || d.projectId || '',
    isOperational: true,
  },
  {
    id: 'grns',
    name: 'Goods Received Notes (GRN)',
    typeLabel: 'GRN',
    nameField: (d) => d.grnNumber || 'GRN',
    projectField: (d) => d.projectName || d.projectId || '',
    isOperational: true,
  },
  {
    id: 'deliveryChallans',
    name: 'Delivery Challans',
    typeLabel: 'Delivery Challan',
    nameField: (d) => d.dcNumber || 'DC',
    projectField: (d) => d.projectName || d.projectId || '',
    isOperational: true,
  },
  {
    id: 'stocks',
    name: 'Inventory Stock',
    typeLabel: 'Stock Record',
    nameField: (d) => d.productName || d.sku || 'Stock Item',
    projectField: (d) => d.projectName || d.projectId || 'Main Warehouse',
    isOperational: false,
  },
  {
    id: 'stockMovements',
    name: 'Stock Movements',
    typeLabel: 'Stock Movement',
    nameField: (d) => `${d.movementType || 'Movement'} - ${d.productName || d.productId}`,
    projectField: (d) => d.projectName || d.projectId || '',
    isOperational: true,
  },
  {
    id: 'vendors',
    name: 'Vendors',
    typeLabel: 'Vendor',
    nameField: (d) => d.name || d.companyName || 'Vendor',
    isOperational: false,
  },
  {
    id: 'projects',
    name: 'Projects',
    typeLabel: 'Project',
    nameField: (d) => d.name || 'Project',
    isOperational: false,
  },
  {
    id: 'projectReturns',
    name: 'Project Returns',
    typeLabel: 'Project Return',
    nameField: (d) => d.returnNumber || 'Return',
    projectField: (d) => d.projectName || d.projectId || '',
    isOperational: true,
  },
  {
    id: 'returnsToStore',
    name: 'Returns to Store',
    typeLabel: 'Return to Store',
    nameField: (d) => d.returnNumber || 'Return to Store',
    projectField: (d) => d.projectName || d.projectId || '',
    isOperational: true,
  },
  {
    id: 'returnsToVendor',
    name: 'Returns to Vendor',
    typeLabel: 'Return to Vendor',
    nameField: (d) => d.returnNumber || 'Return to Vendor',
    projectField: (d) => d.projectName || d.projectId || '',
    isOperational: true,
  },
  {
    id: 'materialPriceHistory',
    name: 'Material Price History',
    typeLabel: 'Price History',
    nameField: (d) => d.materialName || d.productName || 'Price Record',
    isOperational: false,
  },
  {
    id: 'reservations',
    name: 'Material Reservations',
    typeLabel: 'Reservation',
    nameField: (d) => d.reservationNumber || d.materialName || 'Reservation',
    projectField: (d) => d.projectName || d.projectId || '',
    isOperational: true,
  },
  {
    id: 'projectIssues',
    name: 'Project Issues',
    typeLabel: 'Issue',
    nameField: (d) => d.title || 'Issue',
    projectField: (d) => d.projectName || d.projectId || '',
    isOperational: false,
  },
  {
    id: 'dailyReports',
    name: 'Daily Progress Reports (DPR)',
    typeLabel: 'Daily Report',
    nameField: (d) => d.reportNumber || d.date || 'Daily Report',
    projectField: (d) => d.projectName || d.projectId || '',
    isOperational: false,
  },
  {
    id: 'siteTasks',
    name: 'Site Tasks',
    typeLabel: 'Task',
    nameField: (d) => d.title || 'Task',
    projectField: (d) => d.projectName || d.projectId || '',
    isOperational: false,
  },
];

export interface DeletedRecordItem {
  id: string;
  collectionId: string;
  collectionName: string;
  recordType: string;
  name: string;
  projectSite: string;
  deletedAt: string;
  deletedBy: string;
  deletedByName: string;
  deleteReason: string;
  isVoided?: boolean;
  status: 'Deleted' | 'Voided';
  data: any;
}

export const DataProtectionService = {
  /**
   * Permissions Check
   */
  canDelete: (role?: UserRole, collectionId?: string, record?: any): { allowed: boolean; reason?: string } => {
    if (!role) return { allowed: false, reason: 'Authentication required' };
    
    // Supervisors cannot delete protected business records
    if (role === UserRole.SITE_SUPERVISOR) {
      return { 
        allowed: false, 
        reason: 'Site Supervisors do not have permission to delete or move business records to the Recycle Bin.' 
      };
    }

    // Operational transactions (approved/issued PO, GRN, movements) cannot be deleted; must be voided/cancelled
    const colConfig = PROTECTED_COLLECTIONS.find(c => c.id === collectionId);
    if (colConfig?.isOperational && record) {
      const status = (record.status || '').toUpperCase();
      if (['APPROVED', 'ISSUED', 'COMPLETED', 'RECEIVED', 'PARTIALLY_RECEIVED', 'VERIFIED'].includes(status)) {
        return {
          allowed: false,
          reason: `${colConfig.typeLabel} has entered operational workflow (${status}) and cannot be deleted. You may Void / Cancel it instead.`
        };
      }
    }

    // Managers can delete draft items or items within their scope, Admins have full soft delete permission
    return { allowed: true };
  },

  canRestore: (role?: UserRole): boolean => {
    return role === UserRole.ADMIN;
  },

  /**
   * Centralized Soft Delete
   * NEVER calls deleteDoc. Always preserves original ID and timestamps.
   */
  softDelete: async (
    collectionId: string,
    id: string,
    reason: string,
    user: { uid: string; name?: string; email?: string; role?: UserRole },
    options?: { recordName?: string; projectId?: string }
  ) => {
    if (!id) throw new Error('Record ID is required for deletion');
    if (!reason || !reason.trim()) throw new Error('A reason is mandatory to move a record to the Recycle Bin.');

    const docRef = doc(db, collectionId, id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      throw new Error(`Record ${id} in ${collectionId} does not exist.`);
    }

    const currentData = snap.data();
    if (currentData.isDeleted) {
      return { success: true, message: 'Record is already in Recycle Bin.' };
    }

    const colConfig = PROTECTED_COLLECTIONS.find(c => c.id === collectionId);
    const typeLabel = colConfig?.typeLabel || collectionId;
    const now = new Date().toISOString();

    // 1. Soft delete update
    const updatePayload = {
      isDeleted: true,
      deletedAt: now,
      deletedBy: user.uid,
      deletedByName: user.name || user.email || 'Authorized User',
      deleteReason: reason.trim(),
      originalCollection: collectionId,
      originalDocumentId: id,
    };

    await updateDoc(docRef, updatePayload);

    // 2. Write Immutable Audit Log
    const auditEntry: EnterpriseAuditLog = {
      timestamp: Timestamp.now(),
      userId: user.uid,
      userName: user.name || user.email || 'User',
      userRole: user.role || 'USER',
      action: `${typeLabel.toUpperCase().replace(/\s+/g, '_')}_DELETED`,
      recordType: typeLabel,
      recordId: id,
      projectId: options?.projectId || currentData.projectId || '',
      reason: reason.trim(),
      details: `Moved ${typeLabel} (${options?.recordName || currentData.name || currentData.poNumber || currentData.prNumber || id}) to Recycle Bin.`,
      beforeState: { isDeleted: false, status: currentData.status },
      afterState: { isDeleted: true, deleteReason: reason.trim() },
    };

    try {
      await addDoc(collection(db, 'auditLogs'), auditEntry);
    } catch (auditErr) {
      console.warn('Audit log write warning:', auditErr);
    }

    return { 
      success: true, 
      id, 
      message: `${typeLabel} moved to Recycle Bin safely.` 
    };
  },

  /**
   * Centralized Instant Restore
   * Reverts isDeleted = false, never creates duplicate, keeps ID.
   */
  restore: async (
    collectionId: string,
    id: string,
    user: { uid: string; name?: string; email?: string; role?: UserRole }
  ) => {
    if (!id) throw new Error('Record ID is required for restore');

    const docRef = doc(db, collectionId, id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      throw new Error(`Record ${id} does not exist in collection ${collectionId}`);
    }

    const currentData = snap.data();

    // Idempotency Check: if already active, do not duplicate or fail
    if (currentData.isDeleted === false || currentData.isDeleted === undefined) {
      return { 
        success: true, 
        alreadyActive: true, 
        message: 'Record is already active in the system.' 
      };
    }

    const colConfig = PROTECTED_COLLECTIONS.find(c => c.id === collectionId);
    const typeLabel = colConfig?.typeLabel || collectionId;

    // Restore document in-place
    await updateDoc(docRef, {
      isDeleted: false,
      restoredAt: new Date().toISOString(),
      restoredBy: user.uid,
      restoredByName: user.name || user.email || 'Admin',
    });

    // Write Audit Log
    const auditEntry: EnterpriseAuditLog = {
      timestamp: Timestamp.now(),
      userId: user.uid,
      userName: user.name || user.email || 'Admin',
      userRole: user.role || UserRole.ADMIN,
      action: `${typeLabel.toUpperCase().replace(/\s+/g, '_')}_RESTORED`,
      recordType: typeLabel,
      recordId: id,
      projectId: currentData.projectId || '',
      reason: 'Admin Instant Restore',
      details: `Restored ${typeLabel} (${currentData.name || currentData.poNumber || currentData.prNumber || id}) from Recycle Bin to active status.`,
      beforeState: { isDeleted: true, deleteReason: currentData.deleteReason },
      afterState: { isDeleted: false },
    };

    try {
      await addDoc(collection(db, 'auditLogs'), auditEntry);
    } catch (auditErr) {
      console.warn('Audit log write warning:', auditErr);
    }

    // Check related records
    const related = await DataProtectionService.checkRelationships(collectionId, id, currentData);

    return {
      success: true,
      alreadyActive: false,
      message: `${typeLabel} restored successfully. Original ID maintained.`,
      related
    };
  },

  /**
   * Void/Cancel an operational transaction record
   */
  voidTransaction: async (
    collectionId: string,
    id: string,
    reason: string,
    user: { uid: string; name?: string; email?: string; role?: UserRole }
  ) => {
    if (!reason || !reason.trim()) throw new Error('Cancellation reason is mandatory.');

    const docRef = doc(db, collectionId, id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error(`Record ${id} not found.`);

    const currentData = snap.data();
    const colConfig = PROTECTED_COLLECTIONS.find(c => c.id === collectionId);
    const typeLabel = colConfig?.typeLabel || collectionId;
    const now = new Date().toISOString();

    const cancellationHistory = Array.isArray(currentData.cancellationHistory) 
      ? [...currentData.cancellationHistory] 
      : [];

    cancellationHistory.push({
      cancelledAt: now,
      cancelledBy: user.uid,
      cancelledByName: user.name || user.email || 'User',
      reason: reason.trim(),
    });

    await updateDoc(docRef, {
      status: 'CANCELLED',
      isVoided: true,
      voidedAt: now,
      voidedBy: user.uid,
      voidedByName: user.name || user.email || 'User',
      voidReason: reason.trim(),
      cancellationHistory,
    });

    // Write Audit Log
    const auditEntry: EnterpriseAuditLog = {
      timestamp: Timestamp.now(),
      userId: user.uid,
      userName: user.name || user.email || 'User',
      userRole: user.role || 'USER',
      action: `${typeLabel.toUpperCase().replace(/\s+/g, '_')}_VOIDED`,
      recordType: typeLabel,
      recordId: id,
      projectId: currentData.projectId || '',
      reason: reason.trim(),
      details: `Voided/Cancelled ${typeLabel} (${currentData.poNumber || currentData.prNumber || currentData.grnNumber || id}).`,
      beforeState: { status: currentData.status, isVoided: false },
      afterState: { status: 'CANCELLED', isVoided: true, voidReason: reason.trim() },
    };

    try {
      await addDoc(collection(db, 'auditLogs'), auditEntry);
    } catch (auditErr) {
      console.warn('Audit log write warning:', auditErr);
    }

    return { success: true, message: `${typeLabel} voided/cancelled successfully.` };
  },

  /**
   * Fetch all soft-deleted records across all protected collections
   */
  getDeletedRecords: async (): Promise<DeletedRecordItem[]> => {
    const results: DeletedRecordItem[] = [];

    for (const colConfig of PROTECTED_COLLECTIONS) {
      try {
        const snap = await getDocs(collection(db, colConfig.id));
        snap.forEach(d => {
          const data = d.data();
          if (data.isDeleted === true) {
            const name = typeof colConfig.nameField === 'function' 
              ? colConfig.nameField(data) 
              : data[colConfig.nameField] || d.id;
            
            const projectSite = typeof colConfig.projectField === 'function'
              ? colConfig.projectField(data)
              : colConfig.projectField ? (data[colConfig.projectField] || '') : '';

            results.push({
              id: d.id,
              collectionId: colConfig.id,
              collectionName: colConfig.name,
              recordType: colConfig.typeLabel,
              name,
              projectSite,
              deletedAt: data.deletedAt || data.updatedAt || '',
              deletedBy: data.deletedBy || '',
              deletedByName: data.deletedByName || 'Unknown',
              deleteReason: data.deleteReason || 'No reason provided',
              isVoided: data.isVoided || false,
              status: data.isVoided ? 'Voided' : 'Deleted',
              data,
            });
          }
        });
      } catch (err) {
        console.warn(`Error scanning collection ${colConfig.id} for deleted records:`, err);
      }
    }

    // Sort by deletedAt desc
    return results.sort((a, b) => {
      const tA = new Date(a.deletedAt || 0).getTime();
      const tB = new Date(b.deletedAt || 0).getTime();
      return tB - tA;
    });
  },

  /**
   * Check relationship integrity of a record to identify related deleted items
   */
  checkRelationships: async (collectionId: string, id: string, data: any) => {
    const relatedInfo: { label: string; id: string; status: 'Active' | 'Deleted' | 'Not Found'; collectionId: string }[] = [];

    try {
      if (collectionId === 'purchaseOrders') {
        // Check PR
        if (data.requisitionId || data.prId) {
          const prId = data.requisitionId || data.prId;
          const prSnap = await getDoc(doc(db, 'purchaseRequisitions', prId));
          if (prSnap.exists()) {
            relatedInfo.push({
              label: `PR (${prSnap.data().prNumber || prId})`,
              id: prId,
              status: prSnap.data().isDeleted ? 'Deleted' : 'Active',
              collectionId: 'purchaseRequisitions'
            });
          }
        }
        // Check Vendor
        if (data.vendorId) {
          const vSnap = await getDoc(doc(db, 'vendors', data.vendorId));
          if (vSnap.exists()) {
            relatedInfo.push({
              label: `Vendor (${vSnap.data().name || data.vendorId})`,
              id: data.vendorId,
              status: vSnap.data().isDeleted ? 'Deleted' : 'Active',
              collectionId: 'vendors'
            });
          }
        }
        // Check Project
        if (data.projectId) {
          const pSnap = await getDoc(doc(db, 'projects', data.projectId));
          if (pSnap.exists()) {
            relatedInfo.push({
              label: `Project (${pSnap.data().name || data.projectId})`,
              id: data.projectId,
              status: pSnap.data().isDeleted ? 'Deleted' : 'Active',
              collectionId: 'projects'
            });
          }
        }
        // Check GRNs referencing this PO
        const grnSnap = await getDocs(query(collection(db, 'grns'), where('poId', '==', id)));
        grnSnap.forEach(d => {
          relatedInfo.push({
            label: `GRN (${d.data().grnNumber || d.id})`,
            id: d.id,
            status: d.data().isDeleted ? 'Deleted' : 'Active',
            collectionId: 'grns'
          });
        });
      } else if (collectionId === 'products') {
        // Check if any POs reference this product
        const poSnap = await getDocs(collection(db, 'purchaseOrders'));
        let poCount = 0;
        let deletedPoCount = 0;
        poSnap.forEach(d => {
          const items = d.data().items || [];
          if (items.some((i: any) => i.productId === id)) {
            poCount++;
            if (d.data().isDeleted) deletedPoCount++;
          }
        });
        if (poCount > 0) {
          relatedInfo.push({
            label: `Referenced in ${poCount} Purchase Order(s)`,
            id,
            status: deletedPoCount === poCount ? 'Deleted' : 'Active',
            collectionId: 'purchaseOrders'
          });
        }
      }
    } catch (e) {
      console.warn('Relationship check error:', e);
    }

    return relatedInfo;
  },

  /**
   * Fetch immutable audit logs
   */
  getAuditHistory: async (maxCount = 100): Promise<EnterpriseAuditLog[]> => {
    try {
      const snap = await getDocs(query(collection(db, 'auditLogs'), orderBy('timestamp', 'desc'), limit(maxCount)));
      return snap.docs.map(d => ({
        id: d.id,
        ...d.data(),
        timestamp: d.data().timestamp?.toDate ? d.data().timestamp.toDate().toISOString() : d.data().timestamp
      } as EnterpriseAuditLog));
    } catch (e) {
      // Fallback without ordering if index is building
      const snap = await getDocs(collection(db, 'auditLogs'));
      const list = snap.docs.map(d => ({
        id: d.id,
        ...d.data(),
        timestamp: d.data().timestamp?.toDate ? d.data().timestamp.toDate().toISOString() : d.data().timestamp
      } as EnterpriseAuditLog));
      return list.sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()).slice(0, maxCount);
    }
  },

  /**
   * Stats for Data Recovery Dashboard
   */
  getRecoveryStats: async () => {
    const deletedList = await DataProtectionService.getDeletedRecords();
    const auditList = await DataProtectionService.getAuditHistory(200);

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfWeek = startOfToday - 7 * 24 * 60 * 60 * 1000;

    let deletedToday = 0;
    let deletedThisWeek = 0;
    let recoveryActions = 0;

    deletedList.forEach(item => {
      const t = new Date(item.deletedAt).getTime();
      if (t >= startOfToday) deletedToday++;
      if (t >= startOfWeek) deletedThisWeek++;
    });

    auditList.forEach(entry => {
      if ((entry.action || '').includes('RESTORE')) {
        recoveryActions++;
      }
    });

    const lastDeleted = deletedList[0] || null;
    const lastRestored = auditList.find(a => (a.action || '').includes('RESTORE')) || null;

    return {
      totalDeleted: deletedList.length,
      deletedToday,
      deletedThisWeek,
      recoveryActions,
      failedRecoveries: 0,
      lastDeleted,
      lastRestored,
    };
  }
};
