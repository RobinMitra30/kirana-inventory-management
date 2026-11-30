import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';

export async function writeAuditLog(
  userId: string, 
  action: string, 
  entityId: string, 
  changes?: any,
  userName?: string,
  userEmail?: string,
  userRole?: string
) {
  try {
    // Write to generic audit_logs root collection
    const genericAuditLogRef = collection(db, 'audit_logs');
    await addDoc(genericAuditLogRef, {
      userId,
      userName: userName || 'System User',
      userEmail: userEmail || '',
      userRole: userRole || '',
      action,
      timestamp: serverTimestamp(),
      entityId,
      changes: changes || null
    });

    // Also write to org-specific estimateAuditLogs for backwards compatibility/extra tracking if it is an estimate action
    if (action.startsWith('ESTIMATE_') || ['CREATE', 'UPDATE', 'DELETE'].includes(action)) {
      const orgId = 'demo-org';
      const orgAuditRef = collection(db, 'organizations', orgId, 'estimateAuditLogs');
      await addDoc(orgAuditRef, {
        orgId,
        estimateId: entityId,
        action: action.replace('ESTIMATE_', ''),
        timestamp: serverTimestamp(),
        userId,
        userName: userName || 'System User',
        userEmail: userEmail || '',
        userRole: userRole || '',
        changes: changes || null
      });
    }
  } catch (err) {
    console.error("Failed to write generic audit log:", err);
  }
}
