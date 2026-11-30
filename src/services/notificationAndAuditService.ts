import { collection, addDoc, getDocs, query, where, onSnapshot } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { DCAuditRecord, UserRole, UserProfile } from '@/types';
import { cleanObject } from '@/lib/utils';

export const DeliveryChallanAuditService = {
  // Subscribe to DC Audit Logs
  subscribe: (callback: (records: DCAuditRecord[]) => void) => {
    return onSnapshot(collection(db, 'dcAuditLogs'), (snap) => {
      const records = snap.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as DCAuditRecord[];
      // Sort newest first
      records.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
      callback(records);
    });
  },

  // Log a complete Audit Record
  logAudit: async (audit: DCAuditRecord) => {
    try {
      await addDoc(collection(db, 'dcAuditLogs'), cleanObject({
        ...audit,
        timestamp: audit.timestamp || new Date().toISOString()
      }));
    } catch (err) {
      console.error('Failed to write DC Audit Log:', err);
    }
  },

  // Dispatch Logistics Notifications to Warehouse, Project Manager, Site Engineer, Admin
  dispatchNotifications: async (params: {
    dcNumber: string;
    title: string;
    message: string;
    projectId?: string;
    performedBy?: string;
    targetRoles?: Array<'WAREHOUSE' | 'PROJECT_MANAGER' | 'SITE_ENGINEER' | 'ADMIN'>;
  }) => {
    try {
      const { dcNumber, title, message, targetRoles } = params;
      const rolesToQuery: UserRole[] = [];

      // Default to all 4 roles if not provided
      const selectedTargetRoles = targetRoles || ['WAREHOUSE', 'PROJECT_MANAGER', 'SITE_ENGINEER', 'ADMIN'];

      if (selectedTargetRoles.includes('ADMIN')) {
        rolesToQuery.push(UserRole.ADMIN);
      }
      if (selectedTargetRoles.includes('PROJECT_MANAGER')) {
        rolesToQuery.push(UserRole.PROJECT_MANAGER);
      }
      if (selectedTargetRoles.includes('SITE_ENGINEER')) {
        rolesToQuery.push(UserRole.SITE_SUPERVISOR);
        rolesToQuery.push(UserRole.QUALITY_ENGINEER);
      }
      if (selectedTargetRoles.includes('WAREHOUSE')) {
        rolesToQuery.push(UserRole.STORE_KEEPER);
        rolesToQuery.push(UserRole.PROCUREMENT_MANAGER);
      }

      // Fetch users from Firestore
      const usersSnap = await getDocs(collection(db, 'users'));
      const targetUsers = usersSnap.docs.map(doc => doc.data() as UserProfile).filter(u => {
        if (!u.role) return false;
        return rolesToQuery.includes(u.role as UserRole) || selectedTargetRoles.some(r => u.role.toString().includes(r));
      });

      const notificationPromises = targetUsers.map(user => {
        return addDoc(collection(db, 'notifications'), cleanObject({
          userId: user.uid,
          title: `[Logistics Alert] ${title}`,
          message: `${message} (DC: #${dcNumber})`,
          dcNumber,
          read: false,
          createdAt: new Date().toISOString()
        }));
      });

      await Promise.all(notificationPromises);
    } catch (err) {
      console.error('Failed to dispatch logistics notifications:', err);
    }
  }
};
