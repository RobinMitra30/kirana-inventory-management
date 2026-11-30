import { db } from '@/lib/firebase';
import { 
  collection, 
  doc, 
  getDoc, 
  setDoc, 
  getDocs, 
  onSnapshot, 
  updateDoc, 
  addDoc,
  serverTimestamp 
} from 'firebase/firestore';
import { UserRole } from '@/types';

export interface PermissionDefinition {
  key: string;
  name: string;
  module: string;
  description: string;
}

export const ALL_PERMISSIONS: PermissionDefinition[] = [
  // Dashboard
  { key: 'dashboard.view', name: 'View Dashboard', module: 'Dashboard', description: 'View main analytics and dashboard widgets' },
  { key: 'dashboard.export', name: 'Export Dashboard', module: 'Dashboard', description: 'Export dashboard reports' },
  { key: 'dashboard.manage', name: 'Manage Dashboard', module: 'Dashboard', description: 'Configure dashboard widgets' },

  // Projects
  { key: 'projects.view', name: 'View Projects', module: 'Projects', description: 'View project list and details' },
  { key: 'projects.create', name: 'Create Project', module: 'Projects', description: 'Create new construction projects' },
  { key: 'projects.edit', name: 'Edit Project', module: 'Projects', description: 'Edit project details and settings' },
  { key: 'projects.approve', name: 'Approve Project', module: 'Projects', description: 'Approve project budgets and baselines' },
  { key: 'projects.delete', name: 'Archive/Delete Project', module: 'Projects', description: 'Archive or delete projects' },
  { key: 'projects.export', name: 'Export Projects', module: 'Projects', description: 'Export project lists and reports' },
  { key: 'projects.manage', name: 'Manage Projects', module: 'Projects', description: 'Full project administration' },

  // Products & Materials
  { key: 'products.view', name: 'View Products', module: 'Products/Materials', description: 'View product catalog and specifications' },
  { key: 'products.create', name: 'Create Product', module: 'Products/Materials', description: 'Add new items to master catalog' },
  { key: 'products.edit', name: 'Edit Product', module: 'Products/Materials', description: 'Edit catalog items and pricing' },
  { key: 'products.approve', name: 'Approve Product', module: 'Products/Materials', description: 'Approve new catalog additions' },
  { key: 'products.delete', name: 'Delete Product', module: 'Products/Materials', description: 'Remove catalog items' },
  { key: 'products.export', name: 'Export Products', module: 'Products/Materials', description: 'Export catalog data' },
  { key: 'products.manage', name: 'Manage Products', module: 'Products/Materials', description: 'Full catalog administration' },

  // Vendors
  { key: 'vendors.view', name: 'View Vendors', module: 'Vendors', description: 'View vendor directory and profiles' },
  { key: 'vendors.create', name: 'Add Vendor', module: 'Vendors', description: 'Register new vendors' },
  { key: 'vendors.edit', name: 'Edit Vendor', module: 'Vendors', description: 'Update vendor details and terms' },
  { key: 'vendors.approve', name: 'Approve Vendor', module: 'Vendors', description: 'Approve vendor onboarding' },
  { key: 'vendors.deactivate', name: 'Deactivate Vendor', module: 'Vendors', description: 'Deactivate vendor status' },
  { key: 'vendors.delete', name: 'Delete Vendor', module: 'Vendors', description: 'Delete vendor records' },
  { key: 'vendors.ledger', name: 'View Vendor Ledger', module: 'Vendors', description: 'View vendor financial ledger' },
  { key: 'vendors.credit_report', name: 'View Credit Report', module: 'Vendors', description: 'View vendor credit and risk reports' },
  { key: 'vendors.export', name: 'Export Vendors', module: 'Vendors', description: 'Export vendor lists and reports' },
  { key: 'vendors.manage', name: 'Manage Vendors', module: 'Vendors', description: 'Full vendor administration' },

  // Purchase Requisitions (PR)
  { key: 'pr.view', name: 'View PR', module: 'Purchase Requisition', description: 'View material requisitions' },
  { key: 'pr.create', name: 'Raise PR', module: 'Purchase Requisition', description: 'Create new PRs' },
  { key: 'pr.edit', name: 'Edit PR', module: 'Purchase Requisition', description: 'Edit draft PRs' },
  { key: 'pr.cancel', name: 'Cancel PR', module: 'Purchase Requisition', description: 'Cancel requisitions' },
  { key: 'pr.approve', name: 'Approve PR', module: 'Purchase Requisition', description: 'Approve PR workflow' },
  { key: 'pr.convert_to_po', name: 'Convert PR to PO', module: 'Purchase Requisition', description: 'Convert PR into Purchase Order' },
  { key: 'pr.history', name: 'View PR History', module: 'Purchase Requisition', description: 'View audit trail of PRs' },
  { key: 'pr.export', name: 'Export PR', module: 'Purchase Requisition', description: 'Export PR lists' },
  { key: 'pr.delete', name: 'Delete PR', module: 'Purchase Requisition', description: 'Delete PR records' },
  { key: 'pr.manage', name: 'Manage PR', module: 'Purchase Requisition', description: 'Full PR administration' },

  // Purchase Orders (PO)
  { key: 'po.view', name: 'View PO', module: 'Purchase Orders', description: 'View purchase orders' },
  { key: 'po.create', name: 'Create PO', module: 'Purchase Orders', description: 'Issue new POs' },
  { key: 'po.edit', name: 'Edit PO', module: 'Purchase Orders', description: 'Modify PO terms' },
  { key: 'po.approve', name: 'Approve PO', module: 'Purchase Orders', description: 'Approve POs' },
  { key: 'po.reject', name: 'Reject PO', module: 'Purchase Orders', description: 'Reject POs' },
  { key: 'po.cancel', name: 'Cancel PO', module: 'Purchase Orders', description: 'Cancel active POs' },
  { key: 'po.pdf', name: 'Generate PO PDF', module: 'Purchase Orders', description: 'Generate formal PO documents' },
  { key: 'po.export', name: 'Export PO', module: 'Purchase Orders', description: 'Export PO data' },
  { key: 'po.payment_status', name: 'View PO Payment Status', module: 'Purchase Orders', description: 'View payment tracking for POs' },
  { key: 'po.delete', name: 'Delete PO', module: 'Purchase Orders', description: 'Delete PO records' },
  { key: 'po.manage', name: 'Manage PO', module: 'Purchase Orders', description: 'Full PO administration' },

  // GRN
  { key: 'grn.view', name: 'View GRN', module: 'GRN', description: 'View Goods Receipt Notes' },
  { key: 'grn.create', name: 'Create GRN', module: 'GRN', description: 'Create GRN on delivery' },
  { key: 'grn.edit', name: 'Edit GRN', module: 'GRN', description: 'Edit GRN details' },
  { key: 'grn.approve', name: 'Approve GRN', module: 'GRN', description: 'Approve quality & receipt' },
  { key: 'grn.reject', name: 'Reject GRN', module: 'GRN', description: 'Reject damaged/non-spec delivery' },
  { key: 'grn.receive', name: 'Receive Material', module: 'GRN', description: 'Log physical site receipt' },
  { key: 'grn.history', name: 'View GRN History', module: 'GRN', description: 'View GRN audit log' },
  { key: 'grn.export', name: 'Export GRN', module: 'GRN', description: 'Export GRN reports' },
  { key: 'grn.delete', name: 'Delete GRN', module: 'GRN', description: 'Delete GRN records' },
  { key: 'grn.manage', name: 'Manage GRN', module: 'GRN', description: 'Full GRN administration' },

  // Inventory
  { key: 'inventory.dashboard_view', name: 'Inventory Dashboard', module: 'Inventory', description: 'View enterprise inventory metrics' },
  { key: 'inventory.view', name: 'View Site Inventory', module: 'Inventory', description: 'View warehouse and site stock' },
  { key: 'inventory.add_material', name: 'Add Material to Store', module: 'Inventory', description: 'Add stock items' },
  { key: 'inventory.adjust', name: 'Adjust Stock', module: 'Inventory', description: 'Perform stock count adjustments' },
  { key: 'inventory.reserve', name: 'Reserve Stock', module: 'Inventory', description: 'Allocate stock for tasks' },
  { key: 'inventory.release_reservation', name: 'Release Reservation', module: 'Inventory', description: 'Release allocated stock' },
  { key: 'inventory.issue', name: 'Issue Material', module: 'Inventory', description: 'Issue stock from warehouse' },
  { key: 'inventory.transfer', name: 'Transfer to Site', module: 'Inventory', description: 'Transfer between sites/warehouse' },
  { key: 'inventory.consumption', name: 'Record Consumption', module: 'Inventory', description: 'Log material consumption' },
  { key: 'inventory.return', name: 'Record Return', module: 'Inventory', description: 'Process material returns' },
  { key: 'inventory.damaged', name: 'Record Damaged Stock', module: 'Inventory', description: 'Log write-offs and damages' },
  { key: 'inventory.audit_view', name: 'Stock Audit', module: 'Inventory', description: 'View audit logs and movements' },
  { key: 'inventory.export', name: 'Export Inventory', module: 'Inventory', description: 'Export stock reports' },
  { key: 'inventory.manage', name: 'Manage Inventory', module: 'Inventory', description: 'Full inventory administration' },

  // Returns Management
  { key: 'returns.view', name: 'View Returns', module: 'Returns Management', description: 'View return requests' },
  { key: 'returns.create', name: 'Create Return', module: 'Returns Management', description: 'Initiate return' },
  { key: 'returns.edit', name: 'Edit Return', module: 'Returns Management', description: 'Edit return details' },
  { key: 'returns.approve', name: 'Approve Return', module: 'Returns Management', description: 'Approve return/RTV' },
  { key: 'returns.delete', name: 'Delete Return', module: 'Returns Management', description: 'Delete return record' },
  { key: 'returns.export', name: 'Export Returns', module: 'Returns Management', description: 'Export returns report' },
  { key: 'returns.manage', name: 'Manage Returns', module: 'Returns Management', description: 'Full returns administration' },

  // Reservation Management
  { key: 'reservations.view', name: 'View Reservations', module: 'Reservation Management', description: 'View stock reservations' },
  { key: 'reservations.create', name: 'Create Reservation', module: 'Reservation Management', description: 'Reserve stock' },
  { key: 'reservations.edit', name: 'Edit Reservation', module: 'Reservation Management', description: 'Edit reservation' },
  { key: 'reservations.approve', name: 'Approve Reservation', module: 'Reservation Management', description: 'Approve reservation' },
  { key: 'reservations.delete', name: 'Delete Reservation', module: 'Reservation Management', description: 'Delete reservation' },
  { key: 'reservations.export', name: 'Export Reservations', module: 'Reservation Management', description: 'Export reservations' },
  { key: 'reservations.manage', name: 'Manage Reservations', module: 'Reservation Management', description: 'Full reservation administration' },

  // Delivery Challans
  { key: 'delivery_challans.view', name: 'View Delivery Challans', module: 'Delivery Challans', description: 'View challans' },
  { key: 'delivery_challans.create', name: 'Create Delivery Challan', module: 'Delivery Challans', description: 'Issue challan' },
  { key: 'delivery_challans.edit', name: 'Edit Delivery Challan', module: 'Delivery Challans', description: 'Edit challan' },
  { key: 'delivery_challans.approve', name: 'Approve Delivery Challan', module: 'Delivery Challans', description: 'Approve challan' },
  { key: 'delivery_challans.delete', name: 'Delete Delivery Challan', module: 'Delivery Challans', description: 'Delete challan' },
  { key: 'delivery_challans.export', name: 'Export Delivery Challans', module: 'Delivery Challans', description: 'Export challans' },
  { key: 'delivery_challans.manage', name: 'Manage Delivery Challans', module: 'Delivery Challans', description: 'Full delivery challan administration' },

  // Payments
  { key: 'payments.view', name: 'View Payments', module: 'Payment Management', description: 'View payment records' },
  { key: 'payments.create', name: 'Record Payment', module: 'Payment Management', description: 'Log disbursements' },
  { key: 'payments.edit', name: 'Edit Payment', module: 'Payment Management', description: 'Edit payment details' },
  { key: 'payments.approve', name: 'Approve Payment', module: 'Payment Management', description: 'Approve payment' },
  { key: 'payments.cancel', name: 'Cancel Payment', module: 'Payment Management', description: 'Reverse/cancel payment' },
  { key: 'payments.outstanding', name: 'View Outstanding', module: 'Payment Management', description: 'View outstanding amounts' },
  { key: 'payments.credit', name: 'View Vendor Credit', module: 'Payment Management', description: 'View credit utilization' },
  { key: 'payments.history_view', name: 'Payment History', module: 'Payment History', description: 'View chronological payment history' },
  { key: 'payments.export', name: 'Export Payments', module: 'Payment Management', description: 'Export financial reports' },
  { key: 'payments.delete', name: 'Delete Payment', module: 'Payment Management', description: 'Delete payment record' },
  { key: 'payments.manage', name: 'Manage Payments', module: 'Payment Management', description: 'Full payment administration' },

  // Price History
  { key: 'price_history.view', name: 'View Price History', module: 'Price History', description: 'View material price trends' },
  { key: 'price_history.create', name: 'Add Price Record', module: 'Price History', description: 'Log market price' },
  { key: 'price_history.edit', name: 'Edit Price Record', module: 'Price History', description: 'Edit price history' },
  { key: 'price_history.export', name: 'Export Price History', module: 'Price History', description: 'Export price trends' },
  { key: 'price_history.manage', name: 'Manage Price History', module: 'Price History', description: 'Full price history administration' },

  // Reports
  { key: 'reports.view', name: 'View Reports', module: 'Reports', description: 'View analytical reports' },
  { key: 'reports.generate', name: 'Generate Reports', module: 'Reports', description: 'Generate custom reports' },
  { key: 'reports.export_excel', name: 'Export Excel', module: 'Reports', description: 'Export spreadsheets' },
  { key: 'reports.export_pdf', name: 'Export PDF', module: 'Reports', description: 'Export PDF summaries' },
  { key: 'reports.financial', name: 'Financial Reports', module: 'Reports', description: 'View financial analysis' },
  { key: 'reports.inventory', name: 'Inventory Reports', module: 'Reports', description: 'View inventory analysis' },
  { key: 'reports.vendor', name: 'Vendor Reports', module: 'Reports', description: 'View vendor performance reports' },

  // Management Review
  { key: 'management_review.view', name: 'Management Review', module: 'Management Review', description: 'View executive review dashboard' },
  { key: 'management_review.approve', name: 'Approve Review Items', module: 'Management Review', description: 'Sign off on reviews' },
  { key: 'management_review.manage', name: 'Manage Review', module: 'Management Review', description: 'Full management review administration' },

  // Team Management
  { key: 'team.view', name: 'View Team', module: 'Team Management', description: 'View team members' },
  { key: 'team.create', name: 'Add Team Member', module: 'Team Management', description: 'Create user accounts' },
  { key: 'team.edit', name: 'Edit Team Member', module: 'Team Management', description: 'Edit roles and details' },
  { key: 'team.approve', name: 'Approve Team Member', module: 'Team Management', description: 'Approve accounts' },
  { key: 'team.delete', name: 'Delete Team Member', module: 'Team Management', description: 'Remove user accounts' },
  { key: 'team.export', name: 'Export Team', module: 'Team Management', description: 'Export user list' },
  { key: 'team.manage', name: 'Manage Team', module: 'Team Management', description: 'Full user administration' },

  // Access Control
  { key: 'access.view', name: 'View Access Control', module: 'Access Control', description: 'View permissions' },
  { key: 'access.manage', name: 'Manage Access Control', module: 'Access Control', description: 'Configure permission matrix & roles' },

  // Data Recovery & Backup
  { key: 'recovery.manage', name: 'Data Recovery & Backup', module: 'Data Recovery/Backup', description: 'Access backup, recovery, and recycle bin' },
  { key: 'recovery.export', name: 'Export Backups', module: 'Data Recovery/Backup', description: 'Download system backups' },
];

export const DEFAULT_ROLE_PERMISSIONS: Record<string, Record<string, boolean>> = {
  [UserRole.ADMIN]: ALL_PERMISSIONS.reduce((acc, p) => ({ ...acc, [p.key]: true }), {}),
  
  [UserRole.MANAGER]: {
    'dashboard.view': true, 'dashboard.export': true,
    'projects.view': true, 'projects.create': true, 'projects.edit': true, 'projects.approve': true, 'projects.export': true,
    'products.view': true, 'products.create': true, 'products.edit': true, 'products.export': true,
    'vendors.view': true, 'vendors.create': true, 'vendors.edit': true, 'vendors.approve': true, 'vendors.ledger': true, 'vendors.credit_report': true, 'vendors.export': true,
    'pr.view': true, 'pr.create': true, 'pr.edit': true, 'pr.approve': true, 'pr.convert_to_po': true, 'pr.history': true, 'pr.export': true,
    'po.view': true, 'po.create': true, 'po.edit': true, 'po.approve': true, 'po.pdf': true, 'po.export': true, 'po.payment_status': true,
    'grn.view': true, 'grn.approve': true, 'grn.export': true,
    'inventory.dashboard_view': true, 'inventory.view': true, 'inventory.audit_view': true, 'inventory.export': true,
    'returns.view': true, 'returns.approve': true,
    'payments.view': true, 'payments.outstanding': true, 'payments.credit': true, 'payments.export': true,
    'reports.view': true, 'reports.generate': true, 'reports.export_excel': true, 'reports.export_pdf': true, 'reports.financial': true, 'reports.inventory': true, 'reports.vendor': true,
    'management_review.view': true,
    'team.view': true
  },

  [UserRole.ACCOUNTANT]: {
    'dashboard.view': true,
    'vendors.view': true, 'vendors.ledger': true, 'vendors.credit_report': true, 'vendors.export': true,
    'po.view': true, 'po.payment_status': true, 'po.export': true,
    'payments.view': true, 'payments.create': true, 'payments.edit': true, 'payments.approve': true, 'payments.outstanding': true, 'payments.credit': true, 'payments.history_view': true, 'payments.export': true,
    'price_history.view': true, 'price_history.export': true,
    'reports.view': true, 'reports.generate': true, 'reports.export_excel': true, 'reports.export_pdf': true, 'reports.financial': true, 'reports.vendor': true,
    'vendors.credit_report_view': true
  },

  [UserRole.SUPERVISOR]: {
    'dashboard.view': true,
    'projects.view': true,
    'inventory.view': true, 'inventory.add_material': true, 'inventory.issue': true, 'inventory.transfer': true, 'inventory.consumption': true, 'inventory.return': true, 'inventory.damaged': true,
    'pr.view': true, 'pr.create': true, 'pr.edit': true,
    'grn.view': true, 'grn.receive': true,
    'returns.view': true, 'returns.create': true,
    'delivery_challans.view': true, 'delivery_challans.create': true
  },

  [UserRole.PROJECT_MANAGER]: {
    'dashboard.view': true, 'dashboard.export': true,
    'projects.view': true, 'projects.edit': true, 'projects.export': true,
    'products.view': true,
    'vendors.view': true, 'vendors.credit_report': true,
    'pr.view': true, 'pr.create': true, 'pr.edit': true, 'pr.approve': true, 'pr.convert_to_po': true, 'pr.history': true, 'pr.export': true,
    'po.view': true, 'po.export': true, 'po.payment_status': true,
    'grn.view': true, 'grn.approve': true, 'grn.export': true,
    'inventory.view': true, 'inventory.audit_view': true, 'inventory.export': true,
    'returns.view': true, 'returns.approve': true,
    'reports.view': true, 'reports.generate': true, 'reports.export_excel': true, 'reports.export_pdf': true, 'reports.inventory': true,
    'team.view': true
  },

  [UserRole.SITE_SUPERVISOR]: {
    'dashboard.view': true,
    'projects.view': true,
    'inventory.view': true, 'inventory.add_material': true, 'inventory.issue': true, 'inventory.transfer': true, 'inventory.consumption': true, 'inventory.return': true, 'inventory.damaged': true,
    'pr.view': true, 'pr.create': true,
    'grn.view': true, 'grn.receive': true,
    'returns.view': true, 'returns.create': true,
    'delivery_challans.view': true, 'delivery_challans.create': true
  },

  [UserRole.QUALITY_ENGINEER]: {
    'dashboard.view': true,
    'projects.view': true,
    'products.view': true,
    'grn.view': true, 'grn.approve': true, 'grn.reject': true, 'grn.receive': true,
    'inventory.view': true
  },

  [UserRole.STORE_KEEPER]: {
    'dashboard.view': true,
    'products.view': true, 'products.create': true, 'products.edit': true,
    'inventory.dashboard_view': true, 'inventory.view': true, 'inventory.add_material': true, 'inventory.adjust': true, 'inventory.reserve': true, 'inventory.release_reservation': true, 'inventory.issue': true, 'inventory.transfer': true, 'inventory.audit_view': true, 'inventory.export': true,
    'grn.view': true, 'grn.create': true, 'grn.receive': true, 'grn.export': true,
    'returns.view': true, 'returns.create': true, 'returns.approve': true,
    'reservations.view': true, 'reservations.create': true, 'reservations.edit': true, 'reservations.approve': true,
    'delivery_challans.view': true, 'delivery_challans.create': true
  },

  [UserRole.SAFETY_OFFICER]: {
    'dashboard.view': true,
    'projects.view': true,
    'inventory.view': true,
    'reports.view': true
  }
};

export class AccessControlService {
  static subscribeRolePermissions(callback: (rolePerms: Record<string, Record<string, boolean>>) => void) {
    const ref = collection(db, 'rolePermissions');
    return onSnapshot(ref, (snapshot) => {
      const data: Record<string, Record<string, boolean>> = { ...DEFAULT_ROLE_PERMISSIONS };
      snapshot.forEach(docSnap => {
        const d = docSnap.data();
        if (d.roleId && d.permissions) {
          data[d.roleId] = { ...(DEFAULT_ROLE_PERMISSIONS[d.roleId] || {}), ...d.permissions };
        }
      });
      callback(data);
    }, (error) => {
      console.error('Error fetching rolePermissions:', error);
      callback(DEFAULT_ROLE_PERMISSIONS);
    });
  }

  static subscribeUserPermissions(callback: (userPerms: Record<string, { roleId?: string; overrides: Record<string, boolean> }>) => void) {
    const ref = collection(db, 'userPermissions');
    return onSnapshot(ref, (snapshot) => {
      const data: Record<string, { roleId?: string; overrides: Record<string, boolean> }> = {};
      snapshot.forEach(docSnap => {
        const d = docSnap.data();
        if (d.userId || docSnap.id) {
          const uid = d.userId || docSnap.id;
          data[uid] = {
            roleId: d.roleId,
            overrides: d.overrides || {}
          };
        }
      });
      callback(data);
    }, (error) => {
      console.error('Error fetching userPermissions:', error);
      callback({});
    });
  }

  static subscribeAuditLogs(callback: (logs: any[]) => void) {
    const ref = collection(db, 'permissionAuditLogs');
    return onSnapshot(ref, (snapshot) => {
      const logs: any[] = [];
      snapshot.forEach(docSnap => {
        logs.push({ id: docSnap.id, ...docSnap.data() });
      });
      logs.sort((a, b) => {
        const t1 = a.timestamp?.seconds || new Date(a.timestamp || 0).getTime() / 1000;
        const t2 = b.timestamp?.seconds || new Date(b.timestamp || 0).getTime() / 1000;
        return t2 - t1;
      });
      callback(logs);
    }, (error) => {
      console.error('Error fetching permissionAuditLogs:', error);
      callback([]);
    });
  }

  static async saveRolePermissions(roleId: string, permissions: Record<string, boolean>, updatedBy: string) {
    const docRef = doc(db, 'rolePermissions', roleId);
    await setDoc(docRef, {
      roleId,
      permissions,
      updatedAt: new Date().toISOString(),
      updatedBy
    }, { merge: true });

    await addDoc(collection(db, 'permissionAuditLogs'), {
      targetType: 'ROLE',
      targetId: roleId,
      permissionsChanged: permissions,
      changedBy: updatedBy,
      timestamp: serverTimestamp(),
      action: 'UPDATE_ROLE_PERMISSIONS'
    });
  }

  static async saveUserOverrides(userId: string, roleId: string, overrides: Record<string, boolean>, updatedBy: string, comment?: string) {
    const docRef = doc(db, 'userPermissions', userId);
    await setDoc(docRef, {
      userId,
      roleId,
      overrides,
      updatedAt: new Date().toISOString(),
      updatedBy,
      comment: comment || ''
    }, { merge: true });

    await addDoc(collection(db, 'permissionAuditLogs'), {
      targetType: 'USER',
      targetId: userId,
      overridesChanged: overrides,
      changedBy: updatedBy,
      comment: comment || '',
      timestamp: serverTimestamp(),
      action: 'UPDATE_USER_OVERRIDES'
    });
  }
}
