import React, { useState, useEffect, useMemo } from 'react';
import { auth } from '@/lib/firebase';
import { 
  Users as UsersIcon, 
  UserPlus, 
  Shield, 
  Mail, 
  Calendar, 
  MoreVertical, 
  CheckCircle2, 
  XCircle,
  Search,
  Filter,
  UserCheck,
  Lock,
  Store,
  ShieldAlert
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { 
  DropdownMenu, 
  DropdownMenuContent, 
  DropdownMenuItem, 
  DropdownMenuTrigger,
  DropdownMenuSeparator
} from '@/components/ui/dropdown-menu';
import { 
  Dialog, 
  DialogContent, 
  DialogDescription, 
  DialogFooter, 
  DialogHeader, 
  DialogTitle, 
  DialogTrigger 
} from '@/components/ui/dialog';
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from '@/components/ui/select';
import { UserService } from '@/services/store';
import { UserProfile, UserRole } from '@/types';
import { useAuth } from '@/lib/auth-context';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Switch } from '@/components/ui/switch';
import { formatDateIndian } from "@/utils/dateFormatter";

export default function UsersPage() {
  const { profile: currentUserProfile, shop } = useAuth();
  const shopId = currentUserProfile?.shopId || shop?.shopId || '';
  const isOwnerOrAdmin = currentUserProfile?.role === UserRole.OWNER || currentUserProfile?.role === UserRole.ADMIN;

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [isLoading, setIsLoading] = useState(true);

  // For User Creation Dialog
  const [isAddUserOpen, setIsAddUserOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  
  // For Reset Password
  const [isResetPasswordOpen, setIsResetPasswordOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [selectedUserForReset, setSelectedUserForReset] = useState<string | null>(null);

  const [newUserInfo, setNewUserInfo] = useState({
    name: '',
    username: '',
    password: '',
    role: UserRole.STAFF,
    status: 'active'
  });

  const isPlatformAdmin = currentUserProfile?.role === UserRole.ADMIN;

  useEffect(() => {
    if (!isOwnerOrAdmin) {
      setUsers([]);
      setIsLoading(false);
      return;
    }
    const unsubUsers = UserService.subscribe(
      data => {
        setUsers(data);
        setIsLoading(false);
      },
      { shopId, isPlatformAdmin }
    );
    return () => {
      unsubUsers();
    };
  }, [shopId, isPlatformAdmin, isOwnerOrAdmin]);

  // Tenant isolation: filter users strictly by current shopId unless platform ADMIN
  const tenantUsers = useMemo(() => {
    if (isPlatformAdmin) return users;
    return users.filter(u => Boolean(u.shopId) && u.shopId === shopId);
  }, [users, shopId, isPlatformAdmin]);

  const handleUpdateRole = async (targetUser: UserProfile, newRole: UserRole) => {
    if (!isPlatformAdmin && targetUser.role === UserRole.ADMIN) {
      toast.error('Cannot modify a Platform Admin account.');
      return;
    }
    try {
      await UserService.updateRole(targetUser.uid, newRole);
      toast.success(`Shop membership role updated to ${newRole}`);
    } catch (error) {
      toast.error('Failed to update shop role');
    }
  };

  const handleToggleStatus = async (targetUser: UserProfile) => {
    if (targetUser.uid === currentUserProfile?.uid) {
      toast.error('You cannot deactivate your own active session account.');
      return;
    }
    if (!isPlatformAdmin && targetUser.role === UserRole.ADMIN) {
      toast.error('Cannot modify a Platform Admin account.');
      return;
    }
    const currentStatus = String((targetUser as any).status || 'ACTIVE').toUpperCase();
    const newStatus: 'ACTIVE' | 'INACTIVE' = currentStatus === 'INACTIVE' ? 'ACTIVE' : 'INACTIVE';
    try {
      await UserService.updateStatus(targetUser.uid, newStatus);
      toast.success(`User status updated to ${newStatus}`);
    } catch (error) {
      toast.error('Failed to update user status');
    }
  };

  const handleCreateUser = async () => {
    if (!newUserInfo.name || !newUserInfo.username || !newUserInfo.password) {
      toast.error("Please fill in all required fields");
      return;
    }
    if (newUserInfo.password.length < 8) {
      toast.error("Password must be at least 8 characters long");
      return;
    }

    setIsCreating(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      const response = await fetch('/api/admin/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          name: newUserInfo.name,
          username: newUserInfo.username,
          password: newUserInfo.password,
          role: newUserInfo.role,
          shopId: shopId,
          status: newUserInfo.status
        })
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || "Failed to create user");
      }

      toast.success("Shop team member created successfully!");
      setIsAddUserOpen(false);
      setNewUserInfo({
        name: '',
        username: '',
        password: '',
        role: UserRole.STAFF,
        status: 'active'
      });
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setIsCreating(false);
    }
  };

  const handleResetPasswordSubmit = async () => {
    if (!selectedUserForReset || !newPassword) return;
    if (newPassword.length < 8) {
      toast.error("New password must be at least 8 characters long");
      return;
    }
    
    setIsCreating(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      const response = await fetch(`/api/admin/users/${selectedUserForReset}/reset-password`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ password: newPassword }),
      });
      
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Failed to reset password");
      }
      
      toast.success("Password reset successfully.");
      setIsResetPasswordOpen(false);
      setNewPassword('');
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setIsCreating(false);
    }
  };

  const filteredUsers = tenantUsers.filter(u => {
    const matchesSearch = u.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
                         (u.email || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
                         ((u as any).username || '').toLowerCase().includes(searchTerm.toLowerCase());
    const matchesRole = roleFilter === 'ALL' || u.role === roleFilter;
    return matchesSearch && matchesRole;
  });

  const getRoleBadgeColor = (role: UserRole) => {
    switch (role) {
      case UserRole.ADMIN: return 'bg-purple-100 text-purple-800 border-purple-200';
      case UserRole.OWNER: return 'bg-teal-100 text-teal-800 border-teal-200';
      case UserRole.MANAGER: return 'bg-blue-100 text-blue-800 border-blue-200';
      case UserRole.STAFF: return 'bg-slate-100 text-slate-800 border-slate-200';
      default: return 'bg-slate-100 text-slate-800 border-slate-200';
    }
  };

  if (!isOwnerOrAdmin) {
    return (
      <div className="max-w-3xl mx-auto p-12 text-center space-y-4">
        <div className="w-16 h-16 bg-rose-50 text-rose-600 rounded-3xl mx-auto flex items-center justify-center border border-rose-100">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h1 className="text-2xl font-bold text-slate-900">Access Restricted</h1>
        <p className="text-slate-500 text-sm max-w-md mx-auto">
          User Management is restricted to Store Owners and Administrators. Staff and standard members cannot access team configuration.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-7xl mx-auto p-4 md:p-8 animate-in fade-in duration-500 font-sans">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 font-serif italic">
            Retail User Management
          </h1>
          <p className="text-slate-500 mt-1 text-sm">
            Manage shop team members, retail roles, account status, and operational access rights for {shop?.shopName || 'Store'}.
          </p>
        </div>
        
        <Dialog open={isAddUserOpen} onOpenChange={setIsAddUserOpen}>
          <DialogTrigger render={
            <Button className="bg-teal-600 hover:bg-teal-700 text-white shadow-md rounded-xl h-11 px-5 font-bold gap-2">
              <UserPlus className="w-4 h-4" /> Add Team Member
            </Button>
          } />
          <DialogContent className="sm:max-w-[440px] rounded-3xl">
            <DialogHeader>
              <DialogTitle className="text-xl font-bold text-slate-900">Add New Shop Member</DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Create secure login credentials and assign a retail role for your store team.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-3">
              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500">Full Name*</label>
                <Input 
                  placeholder="e.g. Ramesh Kumar" 
                  value={newUserInfo.name}
                  onChange={e => setNewUserInfo({ ...newUserInfo, name: e.target.value })}
                  className="rounded-xl h-11"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500">Username / Login ID*</label>
                <Input 
                  placeholder="e.g. ramesh_cashier" 
                  value={newUserInfo.username}
                  onChange={e => setNewUserInfo({ ...newUserInfo, username: e.target.value })}
                  className="rounded-xl h-11"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500">Secure Password*</label>
                <Input 
                  placeholder="e.g. StorePass@123" 
                  type="text"
                  value={newUserInfo.password}
                  onChange={e => setNewUserInfo({ ...newUserInfo, password: e.target.value })}
                  className="rounded-xl h-11 font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500">Shop Membership Role*</label>
                <Select 
                  value={newUserInfo.role} 
                  onValueChange={(val: UserRole) => setNewUserInfo({ ...newUserInfo, role: val })}
                >
                  <SelectTrigger className="rounded-xl h-11">
                    <SelectValue placeholder="Select a retail role" />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl">
                    <SelectItem value={UserRole.OWNER}>Owner (Full Store Control)</SelectItem>
                    <SelectItem value={UserRole.MANAGER}>Manager (Operations & Approvals)</SelectItem>
                    <SelectItem value={UserRole.STAFF}>Staff (POS & Sales Operations)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center justify-between border-t border-slate-100 pt-4 mt-1">
                <div>
                  <span className="text-xs font-bold text-slate-900 block">Account Status</span>
                  <span className="text-[11px] text-slate-500">Active members can sign in</span>
                </div>
                <Switch 
                  checked={newUserInfo.status === 'active'}
                  onCheckedChange={(checked) => setNewUserInfo({...newUserInfo, status: checked ? 'active' : 'inactive'})}
                />
              </div>
            </div>
            <DialogFooter className="pt-2">
              <Button variant="outline" onClick={() => setIsAddUserOpen(false)} disabled={isCreating} className="rounded-xl">Cancel</Button>
              <Button onClick={handleCreateUser} disabled={isCreating} className="bg-teal-600 hover:bg-teal-700 text-white rounded-xl font-bold">
                {isCreating ? "Creating..." : "Create Member"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <Card className="border-slate-200 shadow-sm rounded-3xl overflow-hidden bg-white">
        <CardHeader className="bg-slate-50/60 border-b border-slate-100 p-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <Input 
                placeholder="Search team members by name or login ID..." 
                className="pl-10 bg-white rounded-2xl h-11 border-slate-200"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
              />
            </div>
            <div className="flex items-center gap-2">
              <Filter className="w-4 h-4 text-slate-400 hidden md:block" />
              <Select value={roleFilter} onValueChange={setRoleFilter}>
                <SelectTrigger className="w-[180px] bg-white rounded-2xl h-11 border-slate-200">
                  <SelectValue placeholder="Filter by Role" />
                </SelectTrigger>
                <SelectContent className="rounded-2xl">
                  <SelectItem value="ALL">All Roles</SelectItem>
                  <SelectItem value={UserRole.OWNER}>Owner</SelectItem>
                  <SelectItem value={UserRole.MANAGER}>Manager</SelectItem>
                  <SelectItem value={UserRole.STAFF}>Staff</SelectItem>
                  {isPlatformAdmin && <SelectItem value={UserRole.ADMIN}>Platform Admin</SelectItem>}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto w-full">
            <div className="hidden md:block min-w-[800px]">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/30">
                    <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">User Name</th>
                    <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Email / Login ID</th>
                    <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Shop Role</th>
                    <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Status</th>
                    <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Date Added</th>
                    <th className="px-6 py-4 text-right pr-6">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {isLoading ? (
                    Array.from({ length: 3 }).map((_, i) => (
                      <tr key={i} className="animate-pulse">
                        <td colSpan={6} className="px-6 py-8 h-16 bg-slate-50/10"></td>
                      </tr>
                    ))
                  ) : filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-12 text-center text-slate-400 italic">
                        No team members found matching your search.
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((user) => (
                      <tr key={user.uid} className="hover:bg-slate-50/50 transition-colors group">
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-2xl bg-teal-50 text-teal-700 flex items-center justify-center font-bold border border-teal-100 shadow-xs">
                              {user.name?.charAt(0) || '?'}
                            </div>
                            <div>
                              <div className="font-bold text-slate-900 flex items-center gap-2">
                                {user.name}
                                {user.uid === currentUserProfile?.uid && (
                                  <Badge variant="outline" className="text-[10px] py-0 h-4 bg-teal-50 text-teal-700 border-teal-200">You</Badge>
                                )}
                              </div>
                              <div className="text-xs text-slate-400 font-mono">
                                ID: {user.uid.slice(-6)}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4 font-mono text-xs text-slate-600">
                          {user.email || (user as any).username ? `@${(user as any).username || user.email?.split('@')[0]}` : '—'}
                        </td>
                        <td className="px-6 py-4">
                          <Badge variant="outline" className={cn("px-2.5 py-1 rounded-lg font-bold text-[10px] uppercase tracking-wide", getRoleBadgeColor(user.role))}>
                            {user.role}
                          </Badge>
                        </td>
                        <td className="px-6 py-4">
                          {(() => {
                            const isInactive = String((user as any).status || 'ACTIVE').toUpperCase() === 'INACTIVE';
                            return (
                              <div className={cn("inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold", isInactive ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700')}>
                                {isInactive ? <XCircle className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                                {isInactive ? 'Inactive' : 'Active'}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="px-6 py-4">
                          <div className="text-xs text-slate-500 flex items-center gap-1 font-mono">
                            <Calendar className="w-3.5 h-3.5 text-slate-400" />
                            {user.createdAt ? formatDateIndian(new Date(user.createdAt)) : 'N/A'}
                          </div>
                        </td>
                        <td className="px-6 py-4 text-right pr-6">
                          <DropdownMenu>
                            <DropdownMenuTrigger render={
                              <Button variant="ghost" size="icon" className="h-8 w-8 text-slate-400 hover:text-slate-900 rounded-full">
                                <MoreVertical className="w-4 h-4" />
                              </Button>
                            } />
                            <DropdownMenuContent align="end" className="w-48 rounded-2xl">
                              <DropdownMenuItem className="text-[10px] font-bold text-slate-400 uppercase tracking-widest pointer-events-none px-3 py-1.5">
                                Assign Retail Role
                              </DropdownMenuItem>
                              <DropdownMenuItem 
                                onClick={() => handleUpdateRole(user, UserRole.OWNER)}
                                className={cn("text-xs font-semibold", user.role === UserRole.OWNER && "bg-teal-50 text-teal-700")}
                              >
                                <Shield className="w-3.5 h-3.5 mr-2 text-teal-600" /> Owner
                              </DropdownMenuItem>
                              <DropdownMenuItem 
                                onClick={() => handleUpdateRole(user, UserRole.MANAGER)}
                                className={cn("text-xs font-semibold", user.role === UserRole.MANAGER && "bg-blue-50 text-blue-700")}
                              >
                                <Shield className="w-3.5 h-3.5 mr-2 text-blue-600" /> Manager
                              </DropdownMenuItem>
                              <DropdownMenuItem 
                                onClick={() => handleUpdateRole(user, UserRole.STAFF)}
                                className={cn("text-xs font-semibold", user.role === UserRole.STAFF && "bg-slate-50 text-slate-700")}
                              >
                                <Shield className="w-3.5 h-3.5 mr-2 text-slate-600" /> Staff
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem 
                                className="text-xs font-semibold text-teal-700 focus:text-teal-700"
                                onClick={() => {
                                  setSelectedUserForReset(user.uid);
                                  setIsResetPasswordOpen(true);
                                }}
                              >
                                <Lock className="w-3.5 h-3.5 mr-2" /> Reset Password
                              </DropdownMenuItem>
                              <DropdownMenuItem 
                                onClick={() => handleToggleStatus(user)}
                                className="text-xs font-semibold text-rose-700 focus:text-rose-700"
                              >
                                <XCircle className="w-3.5 h-3.5 mr-2" />
                                {String((user as any).status || 'ACTIVE').toUpperCase() === 'INACTIVE' ? 'Activate Account' : 'Deactivate Account'}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile View */}
            <div className="md:hidden flex flex-col divide-y divide-slate-100">
               {isLoading ? (
                 <div className="p-8 text-center text-slate-500 italic text-sm">Loading team...</div>
               ) : filteredUsers.length === 0 ? (
                 <div className="p-8 text-center text-slate-500 italic text-sm">No team members found matching your search.</div>
               ) : filteredUsers.map((user) => (
                 <div key={user.uid} className="p-4 flex flex-col gap-3 group hover:bg-slate-50/50 transition-colors">
                    <div className="flex justify-between items-start">
                       <div className="flex items-center gap-3">
                         <div className="w-10 h-10 rounded-2xl bg-teal-50 text-teal-700 flex items-center justify-center font-bold border border-teal-100">
                           {user.name?.charAt(0) || '?'}
                         </div>
                         <div className="flex flex-col">
                           <span className="font-bold text-slate-900 text-sm leading-none">
                              {user.name} 
                              {user.uid === currentUserProfile?.uid && (
                                <Badge variant="outline" className="text-[10px] py-0 h-4 bg-teal-50 text-teal-700 border-teal-200 ml-1.5">You</Badge>
                              )}
                           </span>
                           <span className="text-xs text-slate-400 font-mono mt-1">@{(user as any).username || user.email?.split('@')[0] || 'member'}</span>
                         </div>
                       </div>
                       
                        <DropdownMenu>
                          <DropdownMenuTrigger render={
                            <Button variant="ghost" size="icon" className="h-8 w-8 -mr-2 -mt-1 text-slate-400 hover:text-slate-900 rounded-full">
                              <MoreVertical className="w-4 h-4" />
                            </Button>
                          } />
                          <DropdownMenuContent align="end" className="w-48 rounded-2xl">
                            <DropdownMenuItem className="text-[10px] font-bold text-slate-400 uppercase tracking-widest pointer-events-none px-3 py-1.5">
                              Assign Retail Role
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleUpdateRole(user, UserRole.OWNER)} className="text-xs font-semibold">Owner</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleUpdateRole(user, UserRole.MANAGER)} className="text-xs font-semibold">Manager</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleUpdateRole(user, UserRole.STAFF)} className="text-xs font-semibold">Staff</DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem 
                              className="text-xs font-semibold text-teal-700"
                              onClick={() => {
                                setSelectedUserForReset(user.uid);
                                setIsResetPasswordOpen(true);
                              }}
                            >
                              Reset Password
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleToggleStatus(user)} className="text-xs font-semibold text-rose-700">
                              {String((user as any).status || 'ACTIVE').toUpperCase() === 'INACTIVE' ? 'Activate Account' : 'Deactivate Account'}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                    
                    <div className="flex justify-between items-center bg-slate-50/80 p-2.5 rounded-xl border border-slate-100">
                       <Badge variant="outline" className={cn("px-2 py-0.5 rounded-lg font-bold text-[10px] uppercase", getRoleBadgeColor(user.role))}>
                         {user.role}
                       </Badge>
                       {(() => {
                         const isInactive = String((user as any).status || 'ACTIVE').toUpperCase() === 'INACTIVE';
                         return (
                           <div className={cn("flex items-center gap-1.5 text-xs font-bold", isInactive ? 'text-rose-600' : 'text-emerald-600')}>
                             {isInactive ? <XCircle className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                             {isInactive ? 'Inactive' : 'Active'}
                           </div>
                         );
                       })()}
                    </div>
                    
                    <div className="flex justify-between items-center text-xs text-slate-400 font-mono pt-1">
                       <span>Added: {user.createdAt ? formatDateIndian(new Date(user.createdAt)) : 'N/A'}</span>
                    </div>
                 </div>
               ))}
            </div>
          </div>
        </CardContent>
      </Card>
      
      {/* Reset Password Modal */}
      <Dialog open={isResetPasswordOpen} onOpenChange={setIsResetPasswordOpen}>
        <DialogContent className="sm:max-w-[420px] rounded-3xl">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-slate-900">Reset Member Password</DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Enter a secure new password for this team member.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-3">
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500">New Password</label>
              <Input 
                placeholder="e.g. NewStorePass@123" 
                type="text"
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                className="rounded-xl h-11 font-mono"
              />
            </div>
          </div>
          <DialogFooter className="pt-2">
            <Button variant="outline" onClick={() => setIsResetPasswordOpen(false)} className="rounded-xl">Cancel</Button>
            <Button 
              className="bg-teal-600 hover:bg-teal-700 text-white rounded-xl font-bold" 
              onClick={handleResetPasswordSubmit}
              disabled={!newPassword || isCreating}
            >
              {isCreating ? 'Resetting...' : 'Update Password'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Retail Role Matrix & Information Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="bg-slate-900 border-none text-white shadow-xl rounded-3xl overflow-hidden">
          <CardHeader className="p-6">
            <div className="w-10 h-10 bg-teal-500/20 rounded-2xl flex items-center justify-center mb-2">
              <Shield className="w-5 h-5 text-teal-400" />
            </div>
            <CardTitle className="text-lg font-bold">Retail Role Matrix</CardTitle>
            <CardDescription className="text-slate-400 text-xs">
              Understand permissions across store roles.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-xs p-6 pt-0">
            <div className="border-l-2 border-teal-400 pl-4 py-1 space-y-0.5">
              <p className="font-bold text-teal-400 uppercase tracking-wide">Owner</p>
              <p className="text-slate-300">Full shop access. Manage products, inventory, suppliers, orders, sales, settings, and team memberships.</p>
            </div>
            <div className="border-l-2 border-blue-400 pl-4 py-1 space-y-0.5">
              <p className="font-bold text-blue-400 uppercase tracking-wide">Manager</p>
              <p className="text-slate-300">Manage daily retail operations, suppliers, purchase orders, receiving, inventory adjustments, and operational reports.</p>
            </div>
            <div className="border-l-2 border-slate-400 pl-4 py-1 space-y-0.5">
              <p className="font-bold text-slate-300 uppercase tracking-wide">Staff</p>
              <p className="text-slate-300">Restricted to POS billing, sales history, and viewing product catalog/stock levels. No management or settings access.</p>
            </div>
          </CardContent>
        </Card>
        
        <div className="md:col-span-2">
          <Card className="h-full border-dashed border-2 border-slate-200 bg-white/50 backdrop-blur-md rounded-3xl">
            <CardContent className="flex flex-col items-center justify-center h-full py-12 text-center px-8 space-y-3">
              <div className="w-16 h-16 bg-teal-50 rounded-2xl shadow-xs flex items-center justify-center border border-teal-100">
                <Store className="w-8 h-8 text-teal-600" />
              </div>
              <h3 className="text-xl font-bold text-slate-900">Secure Store Membership Control</h3>
              <p className="text-slate-500 max-w-md text-sm leading-relaxed">
                Team member accounts are strictly isolated to your kirana store tenant. Members authenticate securely and only interact with authorized retail modules according to their assigned role.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
