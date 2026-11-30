import React, { useState, useEffect } from 'react';
import { 
  Shield, 
  Users, 
  Search, 
  Filter, 
  Check, 
  X, 
  Save, 
  RotateCcw, 
  Copy, 
  CheckSquare, 
  Square, 
  AlertCircle, 
  Sliders, 
  History, 
  Layers, 
  Lock, 
  Unlock, 
  UserCheck, 
  ArrowRight,
  Info
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from '@/components/ui/select';
import { 
  Dialog, 
  DialogContent, 
  DialogDescription, 
  DialogFooter, 
  DialogHeader, 
  DialogTitle, 
  DialogTrigger 
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { UserService } from '@/services/store';
import { AccessControlService, ALL_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS, PermissionDefinition } from '@/services/accessControlService';
import { UserProfile, UserRole } from '@/types';
import { useAuth } from '@/lib/auth-context';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { formatDateIndian } from "@/utils/dateFormatter";

const ACCESS_CONTROL_ACTIONS = ['View', 'Create', 'Edit', 'Approve', 'Delete', 'Export', 'Manage'];

// Map action suffix to common keys
function getPermissionKeyForAction(moduleName: string, action: string): string {
  const modLower = moduleName.toLowerCase().replace(/[^a-z0-9]/g, '_');
  const actLower = action.toLowerCase();
  
  // Custom mappings for special module naming in ALL_PERMISSIONS
  if (moduleName === 'Dashboard') {
    if (actLower === 'view') return 'dashboard.view';
    if (actLower === 'export') return 'dashboard.export';
    if (actLower === 'manage') return 'dashboard.manage';
  }
  if (moduleName === 'Projects') {
    if (actLower === 'view') return 'projects.view';
    if (actLower === 'create') return 'projects.create';
    if (actLower === 'edit') return 'projects.edit';
    if (actLower === 'approve') return 'projects.approve';
    if (actLower === 'delete') return 'projects.delete';
    if (actLower === 'export') return 'projects.export';
    if (actLower === 'manage') return 'projects.manage';
  }
  if (moduleName === 'Products/Materials') {
    if (actLower === 'view') return 'products.view';
    if (actLower === 'create') return 'products.create';
    if (actLower === 'edit') return 'products.edit';
    if (actLower === 'approve') return 'products.approve';
    if (actLower === 'delete') return 'products.delete';
    if (actLower === 'export') return 'products.export';
    if (actLower === 'manage') return 'products.manage';
  }
  if (moduleName === 'Vendors') {
    if (actLower === 'view') return 'vendors.view';
    if (actLower === 'create') return 'vendors.create';
    if (actLower === 'edit') return 'vendors.edit';
    if (actLower === 'approve') return 'vendors.approve';
    if (actLower === 'delete') return 'vendors.delete';
    if (actLower === 'export') return 'vendors.export';
    if (actLower === 'manage') return 'vendors.manage';
  }
  if (moduleName === 'Purchase Requisition') {
    if (actLower === 'view') return 'pr.view';
    if (actLower === 'create') return 'pr.create';
    if (actLower === 'edit') return 'pr.edit';
    if (actLower === 'approve') return 'pr.approve';
    if (actLower === 'delete') return 'pr.delete';
    if (actLower === 'export') return 'pr.export';
    if (actLower === 'manage') return 'pr.manage';
  }
  if (moduleName === 'Purchase Orders') {
    if (actLower === 'view') return 'po.view';
    if (actLower === 'create') return 'po.create';
    if (actLower === 'edit') return 'po.edit';
    if (actLower === 'approve') return 'po.approve';
    if (actLower === 'delete') return 'po.delete';
    if (actLower === 'export') return 'po.export';
    if (actLower === 'manage') return 'po.manage';
  }
  if (moduleName === 'GRN') {
    if (actLower === 'view') return 'grn.view';
    if (actLower === 'create') return 'grn.create';
    if (actLower === 'edit') return 'grn.edit';
    if (actLower === 'approve') return 'grn.approve';
    if (actLower === 'delete') return 'grn.delete';
    if (actLower === 'export') return 'grn.export';
    if (actLower === 'manage') return 'grn.manage';
  }
  if (moduleName === 'Inventory') {
    if (actLower === 'view') return 'inventory.view';
    if (actLower === 'create') return 'inventory.add_material';
    if (actLower === 'edit') return 'inventory.adjust';
    if (actLower === 'approve') return 'inventory.reserve';
    if (actLower === 'delete') return 'inventory.damaged';
    if (actLower === 'export') return 'inventory.export';
    if (actLower === 'manage') return 'inventory.manage';
  }
  if (moduleName === 'Payment Management') {
    if (actLower === 'view') return 'payments.view';
    if (actLower === 'create') return 'payments.create';
    if (actLower === 'edit') return 'payments.edit';
    if (actLower === 'approve') return 'payments.approve';
    if (actLower === 'delete') return 'payments.delete';
    if (actLower === 'export') return 'payments.export';
    if (actLower === 'manage') return 'payments.manage';
  }
  if (moduleName === 'Reports') {
    if (actLower === 'view') return 'reports.view';
    if (actLower === 'create') return 'reports.generate';
    if (actLower === 'export') return 'reports.export_excel';
    if (actLower === 'manage') return 'reports.generate';
  }
  if (moduleName === 'Team Management') {
    if (actLower === 'view') return 'team.view';
    if (actLower === 'create') return 'team.create';
    if (actLower === 'edit') return 'team.edit';
    if (actLower === 'approve') return 'team.approve';
    if (actLower === 'delete') return 'team.delete';
    if (actLower === 'export') return 'team.export';
    if (actLower === 'manage') return 'team.manage';
  }
  if (moduleName === 'Access Control') {
    if (actLower === 'view') return 'access.view';
    if (actLower === 'manage') return 'access.manage';
  }
  if (moduleName === 'Data Recovery/Backup') {
    if (actLower === 'view') return 'recovery.manage';
    if (actLower === 'manage') return 'recovery.manage';
    if (actLower === 'export') return 'recovery.export';
  }

  // Fallback
  return `${modLower}.${actLower}`;
}

export default function UserAccessManagementPage() {
  const { profile: currentUserProfile } = useAuth();
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [rolePermissions, setRolePermissions] = useState<Record<string, Record<string, boolean>>>(DEFAULT_ROLE_PERMISSIONS);
  const [userPermissions, setUserPermissions] = useState<Record<string, { roleId?: string; overrides: Record<string, boolean> }>>({});
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  // Selection state
  const [selectedType, setSelectedType] = useState<'USER' | 'ROLE'>('USER');
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [selectedRole, setSelectedRole] = useState<UserRole | null>(null);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [permissionSearch, setPermissionSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState<string>('ALL');

  // Working copy of permissions for the currently selected entity
  const [workingPermissions, setWorkingPermissions] = useState<Record<string, boolean>>({});
  const [workingRoleOverrides, setWorkingRoleOverrides] = useState<Record<string, boolean>>({});
  const [changeComment, setChangeComment] = useState('');
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Copy/Compare dialogs
  const [isCopyOpen, setIsCopyOpen] = useState(false);
  const [copySourceId, setCopySourceId] = useState('');
  const [isCompareOpen, setIsCompareOpen] = useState(false);
  const [compareUserId1, setCompareUserId1] = useState('');
  const [compareUserId2, setCompareUserId2] = useState('');

  useEffect(() => {
    const unsubUsers = UserService.subscribe(data => {
      setUsers(data);
      if (data.length > 0 && !selectedUserId && selectedType === 'USER') {
        setSelectedUserId(data[0].uid);
      }
    });

    const unsubRoles = AccessControlService.subscribeRolePermissions(setRolePermissions);
    const unsubUserPerms = AccessControlService.subscribeUserPermissions(setUserPermissions);
    const unsubAudit = AccessControlService.subscribeAuditLogs(setAuditLogs);

    return () => {
      unsubUsers();
      unsubRoles();
      unsubUserPerms();
      unsubAudit();
    };
  }, []);

  // Whenever selection changes, update working permissions
  useEffect(() => {
    if (selectedType === 'USER' && selectedUserId) {
      const u = users.find(x => x.uid === selectedUserId);
      const userRole = u?.role || UserRole.SITE_SUPERVISOR;
      const roleDefPerms = rolePermissions[userRole] || DEFAULT_ROLE_PERMISSIONS[userRole] || {};
      const uPermRecord = userPermissions[selectedUserId] || { overrides: {} };
      
      // Combine role defaults + user overrides
      const combined: Record<string, boolean> = { ...roleDefPerms };
      Object.entries(uPermRecord.overrides || {}).forEach(([key, val]) => {
        combined[key] = val as boolean;
      });
      setWorkingPermissions(combined);
      setWorkingRoleOverrides((uPermRecord.overrides || {}) as Record<string, boolean>);
    } else if (selectedType === 'ROLE' && selectedRole) {
      const roleDefPerms = rolePermissions[selectedRole] || DEFAULT_ROLE_PERMISSIONS[selectedRole] || {};
      setWorkingPermissions({ ...roleDefPerms });
      setWorkingRoleOverrides({});
    }
  }, [selectedType, selectedUserId, selectedRole, users, rolePermissions, userPermissions]);

  if (currentUserProfile?.role !== UserRole.ADMIN) {
    return (
      <div className="flex flex-col items-center justify-center h-[70vh] space-y-4">
        <div className="w-16 h-16 bg-red-100 rounded-2xl flex items-center justify-center text-red-600">
          <Lock className="w-8 h-8" />
        </div>
        <h1 className="text-2xl font-bold text-slate-900">Access Denied</h1>
        <p className="text-slate-500 text-sm text-center max-w-md">
          Only authorized ADMIN users can access the User Access Management & Permission Matrix module.
        </p>
      </div>
    );
  }

  const selectedUser = users.find(u => u.uid === selectedUserId);

  // Group permissions by module
  const modulesList = Array.from(new Set(ALL_PERMISSIONS.map(p => p.module)));
  const filteredModules = modulesList.filter(m => moduleFilter === 'ALL' || m === moduleFilter);

  const handlePermissionToggle = (permissionKey: string, value: boolean) => {
    setWorkingPermissions(prev => ({ ...prev, [permissionKey]: value }));
    if (selectedType === 'USER') {
      setWorkingRoleOverrides(prev => ({ ...prev, [permissionKey]: value }));
    }
  };

  const handleEnableAll = (enable: boolean) => {
    const updated: Record<string, boolean> = {};
    ALL_PERMISSIONS.forEach(p => {
      updated[p.key] = enable;
    });
    setWorkingPermissions(updated);
    if (selectedType === 'USER') {
      setWorkingRoleOverrides(updated);
    }
  };

  const handleEnableModule = (moduleName: string, enable: boolean) => {
    const updated = { ...workingPermissions };
    const overridesUpdated = { ...workingRoleOverrides };
    ALL_PERMISSIONS.filter(p => p.module === moduleName).forEach(p => {
      updated[p.key] = enable;
      if (selectedType === 'USER') {
        overridesUpdated[p.key] = enable;
      }
    });
    setWorkingPermissions(updated);
    if (selectedType === 'USER') {
      setWorkingRoleOverrides(overridesUpdated);
    }
  };

  const handleResetToDefaults = () => {
    if (selectedType === 'ROLE' && selectedRole) {
      const defs = DEFAULT_ROLE_PERMISSIONS[selectedRole] || {};
      setWorkingPermissions({ ...defs });
      toast.success(`Reset role ${selectedRole} to system defaults`);
    } else if (selectedType === 'USER' && selectedUser) {
      const defs = rolePermissions[selectedUser.role] || DEFAULT_ROLE_PERMISSIONS[selectedUser.role] || {};
      setWorkingPermissions({ ...defs });
      setWorkingRoleOverrides({});
      toast.success(`Reset ${selectedUser.name} to role (${selectedUser.role}) defaults`);
    }
  };

  const handleSaveChanges = async () => {
    setIsSaving(true);
    try {
      const adminName = currentUserProfile?.name || 'Admin';
      if (selectedType === 'ROLE' && selectedRole) {
        await AccessControlService.saveRolePermissions(selectedRole, workingPermissions, adminName);
        toast.success(`Permissions for role ${selectedRole} updated successfully!`);
      } else if (selectedType === 'USER' && selectedUserId && selectedUser) {
        await AccessControlService.saveUserOverrides(selectedUserId, selectedUser.role, workingRoleOverrides, adminName, changeComment);
        toast.success(`Overrides for ${selectedUser.name} saved successfully!`);
      }
      setIsConfirmOpen(false);
      setChangeComment('');
    } catch (err: any) {
      toast.error('Failed to save permissions: ' + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const filteredUsersList = users.filter(u => {
    const matchesSearch = u.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          (u.email || '').toLowerCase().includes(searchTerm.toLowerCase());
    const matchesRole = roleFilter === 'ALL' || u.role === roleFilter;
    return matchesSearch && matchesRole;
  });

  // Calculate stats
  const totalPermsCount = ALL_PERMISSIONS.length;
  const grantedCount = Object.values(workingPermissions).filter(Boolean).length;
  const deniedCount = totalPermsCount - grantedCount;

  return (
    <div className="space-y-6 max-w-[1600px] mx-auto p-4 md:p-8 animate-in fade-in duration-500">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b pb-6">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-teal-600 rounded-xl shadow-md flex items-center justify-center text-white">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-3xl font-bold tracking-tight text-slate-900">User Access Management & Permission Matrix</h1>
              <p className="text-slate-500 text-sm mt-0.5">Manage granular role permissions and individual user access overrides securely in Firestore.</p>
            </div>
          </div>
        </div>
        
        <div className="flex items-center gap-3">
          <Button 
            variant="outline" 
            onClick={() => setIsCompareOpen(true)}
            className="border-slate-300 text-slate-700 hover:bg-slate-50 gap-2 text-xs font-medium"
          >
            <Users className="w-4 h-4 text-teal-600" /> Compare Users
          </Button>
          <Button 
            variant="outline" 
            onClick={() => setIsCopyOpen(true)}
            className="border-slate-300 text-slate-700 hover:bg-slate-50 gap-2 text-xs font-medium"
          >
            <Copy className="w-4 h-4 text-teal-600" /> Copy Permissions
          </Button>
          <Button 
            onClick={() => setIsConfirmOpen(true)}
            className="bg-teal-600 hover:bg-teal-700 text-white shadow-md gap-2 text-xs font-semibold"
          >
            <Save className="w-4 h-4" /> Save Changes
          </Button>
        </div>
      </div>

      <Tabs defaultValue="matrix" className="space-y-6">
        <TabsList className="bg-slate-100/80 p-1 border border-slate-200">
          <TabsTrigger value="matrix" className="gap-2 text-xs font-semibold data-[state=active]:bg-white data-[state=active]:text-teal-700 data-[state=active]:shadow-sm">
            <Sliders className="w-3.5 h-3.5" /> Access Matrix & Overrides
          </TabsTrigger>
          <TabsTrigger value="audit" className="gap-2 text-xs font-semibold data-[state=active]:bg-white data-[state=active]:text-teal-700 data-[state=active]:shadow-sm">
            <History className="w-3.5 h-3.5" /> Permission Audit Logs ({auditLogs.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="matrix" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            
            {/* LEFT SIDE PANEL: Users & Roles */}
            <Card className="lg:col-span-4 border-slate-200 shadow-sm bg-white/90 backdrop-blur-md">
              <CardHeader className="pb-3 border-b border-slate-100">
                <div className="flex justify-between items-center">
                  <CardTitle className="text-base font-bold text-slate-900">Users & Roles Directory</CardTitle>
                  <div className="flex bg-slate-100 p-0.5 rounded-lg text-xs font-medium">
                    <button 
                      onClick={() => { setSelectedType('USER'); if (users[0]) setSelectedUserId(users[0].uid); }}
                      className={cn("px-3 py-1 rounded-md transition-all", selectedType === 'USER' ? "bg-white text-teal-700 shadow-sm font-bold" : "text-slate-600")}
                    >
                      Users
                    </button>
                    <button 
                      onClick={() => { setSelectedType('ROLE'); setSelectedRole(UserRole.ADMIN); }}
                      className={cn("px-3 py-1 rounded-md transition-all", selectedType === 'ROLE' ? "bg-white text-teal-700 shadow-sm font-bold" : "text-slate-600")}
                    >
                      Roles
                    </button>
                  </div>
                </div>
                <div className="mt-3 space-y-2">
                  <div className="relative">
                    <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                    <Input 
                      placeholder="Search users or roles..." 
                      value={searchTerm}
                      onChange={e => setSearchTerm(e.target.value)}
                      className="pl-9 text-xs h-9 bg-slate-50/50"
                    />
                  </div>
                  {selectedType === 'USER' && (
                    <Select value={roleFilter} onValueChange={setRoleFilter}>
                      <SelectTrigger className="text-xs h-9 bg-slate-50/50">
                        <SelectValue placeholder="Filter by Role" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">All Roles</SelectItem>
                        {Object.values(UserRole).map(r => (
                          <SelectItem key={r} value={r}>{r}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              </CardHeader>
              <CardContent className="p-0 max-h-[650px] overflow-y-auto divide-y divide-slate-100">
                {selectedType === 'USER' ? (
                  filteredUsersList.length === 0 ? (
                    <div className="p-8 text-center text-slate-400 text-xs">No users found matching filters.</div>
                  ) : (
                    filteredUsersList.map(user => {
                      const isSelected = selectedUserId === user.uid;
                      const initials = user.name ? user.name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() : 'U';
                      return (
                        <div 
                          key={user.uid}
                          onClick={() => { setSelectedUserId(user.uid); }}
                          className={cn(
                            "p-3.5 flex items-center gap-3 cursor-pointer transition-all hover:bg-slate-50",
                            isSelected ? "bg-teal-50/80 border-l-4 border-teal-600" : ""
                          )}
                        >
                          <div className={cn("w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs shadow-inner", isSelected ? "bg-teal-600 text-white" : "bg-slate-200 text-slate-700")}>
                            {initials}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">{user.name}</p>
                            <p className="text-[11px] text-slate-500 truncate">{user.email || 'No email'}</p>
                          </div>
                          <div className="text-right">
                            <Badge variant="outline" className="text-[9px] font-mono py-0 px-1.5 bg-slate-50 text-slate-700 border-slate-200">
                              {user.role}
                            </Badge>
                          </div>
                        </div>
                      );
                    })
                  )
                ) : (
                  Object.values(UserRole).map(role => {
                    const isSelected = selectedRole === role;
                    return (
                      <div 
                        key={role}
                        onClick={() => setSelectedRole(role)}
                        className={cn(
                          "p-4 flex items-center gap-3 cursor-pointer transition-all hover:bg-slate-50",
                          isSelected ? "bg-teal-50/80 border-l-4 border-teal-600" : ""
                        )}
                      >
                        <div className={cn("w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs shadow-inner", isSelected ? "bg-teal-600 text-white" : "bg-teal-100 text-teal-800")}>
                          {role.substring(0, 2)}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-slate-900">{role}</p>
                          <p className="text-[11px] text-slate-500">Role template permissions</p>
                        </div>
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>

            {/* RIGHT SIDE PANEL: Permission Matrix */}
            <Card className="lg:col-span-8 border-slate-200 shadow-sm bg-white/90 backdrop-blur-md">
              <CardHeader className="pb-4 border-b border-slate-100 space-y-4">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
                  <div>
                    <CardTitle className="text-lg font-bold text-slate-900 flex items-center gap-2">
                      {selectedType === 'USER' ? (
                        <>
                          <span>User: {selectedUser?.name || 'Select a user'}</span>
                          <Badge className="bg-teal-100 text-teal-800 text-xs font-mono ml-2">{selectedUser?.role}</Badge>
                        </>
                      ) : (
                        <>
                          <span>Role Template: {selectedRole}</span>
                        </>
                      )}
                    </CardTitle>
                    <CardDescription className="text-xs mt-1">
                      {selectedType === 'USER' 
                        ? 'Configuring effective permissions with individual user overrides over role defaults.' 
                        : 'Configuring default role permission matrix template.'}
                    </CardDescription>
                  </div>

                  {/* Summary Stats Badges */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="bg-slate-100 px-3 py-1 rounded-lg text-xs font-medium text-slate-700">
                      Total: <span className="font-bold text-slate-900">{totalPermsCount}</span>
                    </div>
                    <div className="bg-emerald-50 px-3 py-1 rounded-lg text-xs font-medium text-emerald-700 border border-emerald-200">
                      Granted: <span className="font-bold">{grantedCount}</span>
                    </div>
                    <div className="bg-rose-50 px-3 py-1 rounded-lg text-xs font-medium text-rose-700 border border-rose-200">
                      Denied: <span className="font-bold">{deniedCount}</span>
                    </div>
                  </div>
                </div>

                {/* Quick Action Bar & Filters */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Button variant="outline" size="sm" onClick={() => handleEnableAll(true)} className="h-8 text-xs bg-slate-50 hover:bg-slate-100">
                      Enable All
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => handleEnableAll(false)} className="h-8 text-xs bg-slate-50 hover:bg-slate-100">
                      Disable All
                    </Button>
                    <Button variant="outline" size="sm" onClick={handleResetToDefaults} className="h-8 text-xs bg-slate-50 hover:bg-slate-100 gap-1.5 text-teal-700">
                      <RotateCcw className="w-3.5 h-3.5" /> Reset Defaults
                    </Button>
                  </div>

                  <div className="flex items-center gap-2">
                    <Select value={moduleFilter} onValueChange={setModuleFilter}>
                      <SelectTrigger className="w-[160px] h-8 text-xs bg-slate-50">
                        <SelectValue placeholder="Filter Module" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">All Modules</SelectItem>
                        {modulesList.map(m => (
                          <SelectItem key={m} value={m}>{m}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <div className="relative w-[180px]">
                      <Search className="absolute left-2.5 top-2 w-3.5 h-3.5 text-slate-400" />
                      <Input 
                        placeholder="Search perms..."
                        value={permissionSearch}
                        onChange={e => setPermissionSearch(e.target.value)}
                        className="pl-8 h-8 text-xs bg-slate-50"
                      />
                    </div>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="p-6 max-h-[600px] overflow-y-auto space-y-6">
                {filteredModules.map(moduleName => {
                  const modulePerms = ALL_PERMISSIONS.filter(p => {
                    const matchesModule = p.module === moduleName;
                    const matchesSearch = p.name.toLowerCase().includes(permissionSearch.toLowerCase()) || 
                                          p.key.toLowerCase().includes(permissionSearch.toLowerCase());
                    return matchesModule && matchesSearch;
                  });

                  if (modulePerms.length === 0) return null;

                  return (
                    <div key={moduleName} className="border border-slate-200 rounded-xl overflow-hidden shadow-sm bg-white">
                      <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex justify-between items-center">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2">
                          <Layers className="w-3.5 h-3.5 text-teal-600" /> {moduleName}
                        </h3>
                        <div className="flex items-center gap-2">
                          <button 
                            onClick={() => handleEnableModule(moduleName, true)}
                            className="text-[10px] text-teal-700 hover:underline font-semibold"
                          >
                            Enable Module
                          </button>
                          <span className="text-slate-300">|</span>
                          <button 
                            onClick={() => handleEnableModule(moduleName, false)}
                            className="text-[10px] text-rose-600 hover:underline font-semibold"
                          >
                            Disable Module
                          </button>
                        </div>
                      </div>

                      <div className="divide-y divide-slate-100">
                        {modulePerms.map(perm => {
                          const isChecked = !!workingPermissions[perm.key];
                          const isOverride = selectedType === 'USER' && workingRoleOverrides[perm.key] !== undefined;

                          return (
                            <div key={perm.key} className="px-4 py-3 flex items-center justify-between hover:bg-slate-50/80 transition-colors">
                              <div className="pr-4">
                                <p className="text-xs font-bold text-slate-900 flex items-center gap-2">
                                  {perm.name}
                                  {isOverride && (
                                    <span className="text-[9px] font-mono bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-md">
                                      Overridden
                                    </span>
                                  )}
                                </p>
                                <p className="text-[11px] text-slate-500 mt-0.5">{perm.description} <span className="font-mono text-[10px] text-slate-400">({perm.key})</span></p>
                              </div>
                              <div className="flex items-center gap-3">
                                <Switch 
                                  checked={isChecked}
                                  onCheckedChange={(val) => handlePermissionToggle(perm.key, val)}
                                  className="data-[state=checked]:bg-teal-600"
                                />
                                <span className={cn("text-[11px] font-semibold w-12 text-center", isChecked ? "text-teal-700" : "text-slate-400")}>
                                  {isChecked ? 'Granted' : 'Denied'}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>

          </div>
        </TabsContent>

        <TabsContent value="audit" className="space-y-6">
          <Card className="border-slate-200 shadow-sm bg-white/90">
            <CardHeader className="pb-3 border-b border-slate-100">
              <CardTitle className="text-base font-bold text-slate-900">Permission Change Audit Trail</CardTitle>
              <CardDescription className="text-xs">Chronological record of all permission matrix updates and user overrides.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600 border-b border-slate-200 font-mono text-[11px]">
                      <th className="p-3">Timestamp</th>
                      <th className="p-3">Target Type & ID</th>
                      <th className="p-3">Action</th>
                      <th className="p-3">Changed By</th>
                      <th className="p-3">Reason / Comment</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditLogs.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-8 text-center text-slate-400 text-xs">No permission audit logs recorded yet.</td>
                      </tr>
                    ) : (
                      auditLogs.map((log, idx) => {
                        const dateStr = log.timestamp?.seconds 
                          ? formatDateIndian(new Date(log.timestamp.seconds * 1000), true) 
                          : 'Just now';
                        return (
                          <tr key={log.id || idx} className="hover:bg-slate-50/50">
                            <td className="p-3 font-mono text-[11px] text-slate-500">{dateStr}</td>
                            <td className="p-3 font-medium text-slate-900">
                              <Badge variant="outline" className="text-[10px] mr-2 font-mono">{log.targetType}</Badge>
                              {log.targetId}
                            </td>
                            <td className="p-3 font-semibold text-teal-700">{log.action}</td>
                            <td className="p-3 text-slate-700">{log.changedBy}</td>
                            <td className="p-3 text-slate-500 italic">{log.comment || 'No reason provided'}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Confirmation Dialog on Save */}
      <Dialog open={isConfirmOpen} onOpenChange={setIsConfirmOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-teal-600" /> Confirm Permission Changes
            </DialogTitle>
            <DialogDescription className="text-xs">
              You are about to update permission assignments for <span className="font-bold text-slate-900">{selectedType === 'USER' ? selectedUser?.name : selectedRole}</span>. This will take effect immediately across the application.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Reason or Audit Comment (Optional)</label>
              <Textarea 
                placeholder="e.g., Granted PO creation rights as approved by project director..."
                value={changeComment}
                onChange={e => setChangeComment(e.target.value)}
                className="text-xs"
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setIsConfirmOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={handleSaveChanges} disabled={isSaving} className="bg-teal-600 hover:bg-teal-700 text-white">
              {isSaving ? 'Saving...' : 'Confirm & Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Compare Modal */}
      <Dialog open={isCompareOpen} onOpenChange={setIsCompareOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Compare Two Users' Access</DialogTitle>
            <DialogDescription className="text-xs">Select two users to compare their effective permission profiles side-by-side.</DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-4 py-2">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">User 1</label>
              <Select value={compareUserId1} onValueChange={setCompareUserId1}>
                <SelectTrigger className="text-xs">
                  <SelectValue placeholder="Select first user" />
                </SelectTrigger>
                <SelectContent>
                  {users.map(u => (
                    <SelectItem key={u.uid} value={u.uid}>{u.name} ({u.role})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">User 2</label>
              <Select value={compareUserId2} onValueChange={setCompareUserId2}>
                <SelectTrigger className="text-xs">
                  <SelectValue placeholder="Select second user" />
                </SelectTrigger>
                <SelectContent>
                  {users.map(u => (
                    <SelectItem key={u.uid} value={u.uid}>{u.name} ({u.role})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {compareUserId1 && compareUserId2 && (
            <div className="max-h-[300px] overflow-y-auto border rounded-lg p-3 space-y-2 mt-4 bg-slate-50 text-xs">
              <p className="font-bold text-slate-900 border-b pb-2">Permission Differences:</p>
              {ALL_PERMISSIONS.map(p => {
                const u1Obj = users.find(x => x.uid === compareUserId1);
                const u2Obj = users.find(x => x.uid === compareUserId2);
                const u1RolePerms = rolePermissions[u1Obj?.role || UserRole.SITE_SUPERVISOR] || {};
                const u1Overrides = userPermissions[compareUserId1]?.overrides || {};
                const u1Has = u1Overrides[p.key] !== undefined ? u1Overrides[p.key] : !!u1RolePerms[p.key];

                const u2RolePerms = rolePermissions[u2Obj?.role || UserRole.SITE_SUPERVISOR] || {};
                const u2Overrides = userPermissions[compareUserId2]?.overrides || {};
                const u2Has = u2Overrides[p.key] !== undefined ? u2Overrides[p.key] : !!u2RolePerms[p.key];

                if (u1Has === u2Has) return null;

                return (
                  <div key={p.key} className="flex justify-between items-center py-1 border-b border-slate-200">
                    <span className="font-medium text-slate-800">{p.name}</span>
                    <div className="flex gap-4 font-mono text-[11px]">
                      <span className={u1Has ? "text-emerald-700 font-bold" : "text-rose-600"}>{u1Obj?.name}: {u1Has ? 'Granted' : 'Denied'}</span>
                      <span className={u2Has ? "text-emerald-700 font-bold" : "text-rose-600"}>{u2Obj?.name}: {u2Has ? 'Granted' : 'Denied'}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setIsCompareOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Copy Permissions Modal */}
      <Dialog open={isCopyOpen} onOpenChange={setIsCopyOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Copy Permissions</DialogTitle>
            <DialogDescription className="text-xs">Copy permissions and overrides from another user to the currently selected user/role.</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Source User</label>
              <Select value={copySourceId} onValueChange={setCopySourceId}>
                <SelectTrigger className="text-xs">
                  <SelectValue placeholder="Select source user" />
                </SelectTrigger>
                <SelectContent>
                  {users.filter(u => u.uid !== selectedUserId).map(u => (
                    <SelectItem key={u.uid} value={u.uid}>{u.name} ({u.role})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setIsCopyOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={() => {
              if (!copySourceId) return;
              const sourceUser = users.find(u => u.uid === copySourceId);
              if (!sourceUser) return;
              const sourceRolePerms = rolePermissions[sourceUser.role] || DEFAULT_ROLE_PERMISSIONS[sourceUser.role] || {};
              const sourceOverrides = userPermissions[copySourceId]?.overrides || {};
              const sourceCombined = { ...sourceRolePerms, ...sourceOverrides };
              setWorkingPermissions(sourceCombined);
              if (selectedType === 'USER') {
                setWorkingRoleOverrides(sourceOverrides as Record<string, boolean>);
              }
              toast.success(`Copied permissions from ${sourceUser.name}`);
              setIsCopyOpen(false);
            }} className="bg-teal-600 hover:bg-teal-700 text-white">Apply Copy</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  );
}
