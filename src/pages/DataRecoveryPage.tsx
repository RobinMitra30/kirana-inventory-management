import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/lib/auth-context';
import { UserRole } from '@/types';
import { Navigate } from 'react-router-dom';
import { 
  DataProtectionService, 
  DeletedRecordItem, 
  PROTECTED_COLLECTIONS 
} from '@/services/dataProtectionService';
import { EnterpriseAuditLog } from '@/types';
import { toast } from 'sonner';

import { 
  ShieldCheck, 
  RotateCcw, 
  Search, 
  Filter, 
  Clock, 
  Archive, 
  FileText, 
  AlertCircle, 
  CheckCircle2, 
  Loader2, 
  Eye, 
  History, 
  Calendar,
  AlertTriangle,
  RefreshCw,
  SlidersHorizontal,
  ChevronRight,
  Database,
  UserCheck
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { 
  Dialog, 
  DialogContent, 
  DialogDescription, 
  DialogFooter, 
  DialogHeader, 
  DialogTitle 
} from '@/components/ui/dialog';
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from '@/components/ui/select';

export default function DataRecoveryPage() {
  const { profile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [deletedRecords, setDeletedRecords] = useState<DeletedRecordItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<EnterpriseAuditLog[]>([]);
  const [stats, setStats] = useState<{
    totalDeleted: number;
    deletedToday: number;
    deletedThisWeek: number;
    recoveryActions: number;
    lastDeleted: DeletedRecordItem | null;
    lastRestored: EnterpriseAuditLog | null;
  }>({
    totalDeleted: 0,
    deletedToday: 0,
    deletedThisWeek: 0,
    recoveryActions: 0,
    lastDeleted: null,
    lastRestored: null,
  });

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Modals state
  const [selectedForRestore, setSelectedForRestore] = useState<DeletedRecordItem | null>(null);
  const [relatedRecords, setRelatedRecords] = useState<any[]>([]);
  const [checkingRelationships, setCheckingRelationships] = useState(false);
  const [restoreInProgress, setRestoreInProgress] = useState(false);

  const [inspectRecord, setInspectRecord] = useState<DeletedRecordItem | null>(null);

  // Guard: Admin only
  if (profile?.role !== UserRole.ADMIN) {
    return <Navigate to="/" replace />;
  }

  const loadData = async () => {
    setLoading(true);
    try {
      const [records, audits, recoveryStats] = await Promise.all([
        DataProtectionService.getDeletedRecords(),
        DataProtectionService.getAuditHistory(150),
        DataProtectionService.getRecoveryStats(),
      ]);
      setDeletedRecords(records);
      setAuditLogs(audits);
      setStats(recoveryStats);
    } catch (err) {
      console.error('Failed to load data protection center:', err);
      toast.error('Failed to load deleted records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openRestoreModal = async (item: DeletedRecordItem) => {
    setSelectedForRestore(item);
    setCheckingRelationships(true);
    try {
      const rels = await DataProtectionService.checkRelationships(item.collectionId, item.id, item.data);
      setRelatedRecords(rels);
    } catch (e) {
      console.error(e);
      setRelatedRecords([]);
    } finally {
      setCheckingRelationships(false);
    }
  };

  const handleExecuteRestore = async () => {
    if (!selectedForRestore || !profile) return;
    setRestoreInProgress(true);
    try {
      const res = await DataProtectionService.restore(
        selectedForRestore.collectionId,
        selectedForRestore.id,
        {
          uid: profile.uid,
          name: profile.name,
          email: profile.email,
          role: profile.role
        }
      );

      if (res.alreadyActive) {
        toast.info(res.message);
      } else {
        toast.success(res.message);
      }

      setSelectedForRestore(null);
      setRelatedRecords([]);
      await loadData();
    } catch (err: any) {
      console.error('Restore failed:', err);
      toast.error(err.message || 'Failed to restore record.');
    } finally {
      setRestoreInProgress(false);
    }
  };

  const handleRestoreRelated = async (relItem: any) => {
    if (!profile) return;
    try {
      const res = await DataProtectionService.restore(
        relItem.collectionId,
        relItem.id,
        {
          uid: profile.uid,
          name: profile.name,
          email: profile.email,
          role: profile.role
        }
      );
      toast.success(res.message);
      // Refresh relationship status
      if (selectedForRestore) {
        const rels = await DataProtectionService.checkRelationships(selectedForRestore.collectionId, selectedForRestore.id, selectedForRestore.data);
        setRelatedRecords(rels);
      }
      await loadData();
    } catch (err: any) {
      toast.error(err.message || 'Failed to restore related item.');
    }
  };

  // Filtered lists
  const filteredRecords = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return deletedRecords.filter((item) => {
      const matchesSearch = 
        !q ||
        item.id.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.recordType.toLowerCase().includes(q) ||
        item.deletedByName.toLowerCase().includes(q) ||
        item.deleteReason.toLowerCase().includes(q) ||
        item.projectSite.toLowerCase().includes(q) ||
        (item.data.sku && item.data.sku.toLowerCase().includes(q)) ||
        (item.data.poNumber && item.data.poNumber.toLowerCase().includes(q)) ||
        (item.data.prNumber && item.data.prNumber.toLowerCase().includes(q)) ||
        (item.data.grnNumber && item.data.grnNumber.toLowerCase().includes(q));

      const matchesType = typeFilter === 'ALL' || item.collectionId === typeFilter;
      const matchesStatus = statusFilter === 'ALL' || item.status === statusFilter;

      return matchesSearch && matchesType && matchesStatus;
    });
  }, [deletedRecords, searchQuery, typeFilter, statusFilter]);

  const recentlyDeleted = useMemo(() => {
    return [...deletedRecords].sort((a, b) => new Date(b.deletedAt).getTime() - new Date(a.deletedAt).getTime()).slice(0, 10);
  }, [deletedRecords]);

  const recoveryHistoryLogs = useMemo(() => {
    return auditLogs.filter(log => (log.action || '').includes('RESTORE'));
  }, [auditLogs]);

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-full bg-teal-50 border border-teal-200 text-teal-700 text-xs font-bold uppercase tracking-wider flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" /> Enterprise Safety System
            </span>
            <span className="text-xs text-slate-400 font-mono">Protected Mode Active</span>
          </div>
          <h1 className="text-3xl font-black text-slate-900 tracking-tight mt-2">
            Data Recovery Center
          </h1>
          <p className="text-slate-500 font-medium text-sm mt-1">
            Recycle Bin & Instant Disaster Recovery. Permanent data deletion is disabled across all operational records.
          </p>
        </div>
        <Button 
          variant="outline" 
          onClick={loadData} 
          disabled={loading}
          className="rounded-xl font-bold border-slate-200 hover:bg-slate-50 gap-2 h-11 self-start md:self-auto"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-teal-600' : 'text-slate-500'}`} />
          Refresh Database
        </Button>
      </div>

      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 bg-white border border-slate-200/80 rounded-2xl shadow-sm">
          <div className="flex justify-between items-center text-slate-400">
            <span className="text-xs font-bold uppercase tracking-wider">Total in Recycle Bin</span>
            <Archive className="w-4 h-4 text-amber-500" />
          </div>
          <p className="text-3xl font-black text-slate-900 mt-2 font-mono">{stats.totalDeleted}</p>
          <span className="text-[11px] text-slate-400 font-medium mt-1 block">Recoverable documents</span>
        </div>

        <div className="p-5 bg-white border border-slate-200/80 rounded-2xl shadow-sm">
          <div className="flex justify-between items-center text-slate-400">
            <span className="text-xs font-bold uppercase tracking-wider">Deleted Today</span>
            <Clock className="w-4 h-4 text-orange-500" />
          </div>
          <p className="text-3xl font-black text-slate-900 mt-2 font-mono">{stats.deletedToday}</p>
          <span className="text-[11px] text-slate-400 font-medium mt-1 block">Within last 24 hours</span>
        </div>

        <div className="p-5 bg-white border border-slate-200/80 rounded-2xl shadow-sm">
          <div className="flex justify-between items-center text-slate-400">
            <span className="text-xs font-bold uppercase tracking-wider">Deleted This Week</span>
            <Calendar className="w-4 h-4 text-purple-500" />
          </div>
          <p className="text-3xl font-black text-slate-900 mt-2 font-mono">{stats.deletedThisWeek}</p>
          <span className="text-[11px] text-slate-400 font-medium mt-1 block">Last 7 days</span>
        </div>

        <div className="p-5 bg-white border border-slate-200/80 rounded-2xl shadow-sm">
          <div className="flex justify-between items-center text-slate-400">
            <span className="text-xs font-bold uppercase tracking-wider">Total Restores</span>
            <RotateCcw className="w-4 h-4 text-teal-600" />
          </div>
          <p className="text-3xl font-black text-teal-700 mt-2 font-mono">{stats.recoveryActions}</p>
          <span className="text-[11px] text-teal-600 font-medium mt-1 block">Successful recoveries</span>
        </div>
      </div>

      {/* Emergency Recovery Banner */}
      <div className="p-6 bg-gradient-to-r from-slate-900 to-slate-800 text-white rounded-[2rem] shadow-xl relative overflow-hidden">
        <div className="relative z-10 space-y-3">
          <div className="flex items-center gap-2">
            <Badge className="bg-amber-500 hover:bg-amber-600 text-slate-900 font-black uppercase text-[10px] tracking-wider px-2 py-0.5">
              Admin Fast-Track
            </Badge>
            <span className="text-xs font-bold text-slate-300">Emergency Instant Lookup</span>
          </div>
          <h2 className="text-xl font-black tracking-tight">Instant Record Recovery Engine</h2>
          <p className="text-xs text-slate-300 max-w-2xl font-medium">
            Instantly locate any deleted record across all modules by searching PO number, PR number, GRN number, Product name, SKU, Vendor, Project, or Document ID.
          </p>
          <div className="relative max-w-2xl pt-2">
            <Search className="absolute left-4 top-5 w-5 h-5 text-slate-400" />
            <Input 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by PO#, PR#, GRN#, Product Name, SKU, Vendor, Document ID..."
              className="h-13 pl-12 pr-4 bg-slate-800/90 border-slate-700 text-white placeholder:text-slate-400 rounded-2xl font-medium focus-visible:ring-teal-400 text-sm shadow-inner"
            />
          </div>
        </div>
      </div>

      {/* Main Tabs */}
      <Tabs defaultValue="all" className="space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-3">
          <TabsList className="bg-slate-100 p-1 rounded-2xl h-12">
            <TabsTrigger value="recently" className="rounded-xl font-bold text-xs px-4 data-[state=active]:bg-white data-[state=active]:shadow-sm">
              Recently Deleted ({recentlyDeleted.length})
            </TabsTrigger>
            <TabsTrigger value="all" className="rounded-xl font-bold text-xs px-4 data-[state=active]:bg-white data-[state=active]:shadow-sm">
              All Deleted Records ({filteredRecords.length})
            </TabsTrigger>
            <TabsTrigger value="history" className="rounded-xl font-bold text-xs px-4 data-[state=active]:bg-white data-[state=active]:shadow-sm">
              Recovery History ({recoveryHistoryLogs.length})
            </TabsTrigger>
            <TabsTrigger value="audit" className="rounded-xl font-bold text-xs px-4 data-[state=active]:bg-white data-[state=active]:shadow-sm">
              Full Audit Log ({auditLogs.length})
            </TabsTrigger>
          </TabsList>

          <div className="flex items-center gap-3">
            <Select value={typeFilter} onValueChange={setTypeFilter}>
              <SelectTrigger className="h-10 rounded-xl border-slate-200 text-xs font-semibold w-44 bg-white">
                <SelectValue placeholder="Filter by Module" />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                <SelectItem value="ALL">All Modules</SelectItem>
                {PROTECTED_COLLECTIONS.map(col => (
                  <SelectItem key={col.id} value={col.id}>{col.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="h-10 rounded-xl border-slate-200 text-xs font-semibold w-36 bg-white">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                <SelectItem value="ALL">All Statuses</SelectItem>
                <SelectItem value="Deleted">Deleted</SelectItem>
                <SelectItem value="Voided">Voided</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Tab 1: Recently Deleted */}
        <TabsContent value="recently" className="mt-0">
          <DeletedRecordsTable 
            records={recentlyDeleted} 
            loading={loading}
            onView={(item) => setInspectRecord(item)}
            onRestore={(item) => openRestoreModal(item)}
          />
        </TabsContent>

        {/* Tab 2: All Deleted Records */}
        <TabsContent value="all" className="mt-0">
          <DeletedRecordsTable 
            records={filteredRecords} 
            loading={loading}
            onView={(item) => setInspectRecord(item)}
            onRestore={(item) => openRestoreModal(item)}
          />
        </TabsContent>

        {/* Tab 3: Recovery History */}
        <TabsContent value="history" className="mt-0">
          <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Restoration Ledger</span>
              <span className="text-xs font-medium text-slate-400">{recoveryHistoryLogs.length} events recorded</span>
            </div>
            {recoveryHistoryLogs.length === 0 ? (
              <div className="p-12 text-center text-slate-400 font-medium text-sm">
                No recovery actions recorded yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {recoveryHistoryLogs.map((log) => (
                  <div key={log.id} className="p-4 flex items-center justify-between hover:bg-slate-50 transition-colors">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-100 flex items-center justify-center text-teal-600 font-bold shrink-0">
                        <RotateCcw className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-900">{log.action}</span>
                          <Badge variant="outline" className="text-[10px] font-mono text-teal-700 bg-teal-50 border-teal-200">
                            {log.recordType}
                          </Badge>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">{log.details || log.reason}</p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-xs font-bold text-slate-700 block">{log.userName}</span>
                      <span className="text-[11px] text-slate-400 font-mono">
                        {new Date(log.timestamp).toLocaleString()}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </TabsContent>

        {/* Tab 4: Audit Log */}
        <TabsContent value="audit" className="mt-0">
          <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Immutable Enterprise Audit Trail</span>
              <span className="text-xs font-mono text-slate-400">Non-deletable log</span>
            </div>
            {auditLogs.length === 0 ? (
              <div className="p-12 text-center text-slate-400 font-medium text-sm">
                No audit entries found.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-100 font-bold uppercase tracking-wider">
                    <tr>
                      <th className="p-4">Timestamp</th>
                      <th className="p-4">Action</th>
                      <th className="p-4">Record Type</th>
                      <th className="p-4">Record ID</th>
                      <th className="p-4">Authorized By</th>
                      <th className="p-4">Reason / Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700 font-medium">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="p-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          {new Date(log.timestamp).toLocaleString()}
                        </td>
                        <td className="p-4">
                          <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                            (log.action || '').includes('DELETE') ? 'bg-red-50 text-red-700 border border-red-200' :
                            (log.action || '').includes('RESTORE') ? 'bg-teal-50 text-teal-700 border border-teal-200' :
                            'bg-slate-100 text-slate-700'
                          }`}>
                            {log.action}
                          </span>
                        </td>
                        <td className="p-4 font-bold text-slate-900">{log.recordType}</td>
                        <td className="p-4 font-mono text-[11px] text-slate-500">{log.recordId}</td>
                        <td className="p-4">
                          <span className="font-bold text-slate-900 block">{log.userName}</span>
                          <span className="text-[10px] text-slate-400 font-mono">{log.userRole}</span>
                        </td>
                        <td className="p-4 text-slate-600 max-w-xs truncate" title={log.reason || log.details}>
                          {log.reason || log.details || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>

      {/* Instant Restore Confirmation Modal */}
      <Dialog open={!!selectedForRestore} onOpenChange={(open) => { if (!open && !restoreInProgress) setSelectedForRestore(null); }}>
        <DialogContent className="rounded-[2.5rem] p-8 max-w-xl border-none shadow-2xl bg-white">
          <DialogHeader>
            <div className="w-12 h-12 rounded-2xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-600 mb-2">
              <RotateCcw className="w-6 h-6" />
            </div>
            <DialogTitle className="text-2xl font-black text-slate-900 tracking-tight">
              Restore this record?
            </DialogTitle>
            <DialogDescription className="text-slate-500 text-sm font-medium">
              This will restore the record to active status with its exact original document ID preserved. No duplicates will be created.
            </DialogDescription>
          </DialogHeader>

          {selectedForRestore && (
            <div className="space-y-4 my-2">
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2 text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-slate-400 font-medium">Record Type:</span>
                  <Badge variant="outline" className="font-bold bg-white text-slate-800">
                    {selectedForRestore.recordType}
                  </Badge>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400 font-medium">Record ID:</span>
                  <span className="font-mono text-slate-700 font-semibold">{selectedForRestore.id}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400 font-medium">Original Name:</span>
                  <span className="font-bold text-slate-900">{selectedForRestore.name}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400 font-medium">Deleted By:</span>
                  <span className="text-slate-700">{selectedForRestore.deletedByName}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400 font-medium">Deleted Date:</span>
                  <span className="font-mono text-slate-600">
                    {new Date(selectedForRestore.deletedAt).toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between items-start pt-2 border-t border-slate-200">
                  <span className="text-slate-400 font-medium">Delete Reason:</span>
                  <span className="text-slate-800 italic text-right max-w-[280px]">
                    "{selectedForRestore.deleteReason}"
                  </span>
                </div>
              </div>

              {/* Related records analysis */}
              <div className="p-4 border border-slate-200 rounded-2xl space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-teal-600" /> Relationship Integrity
                  </span>
                  {checkingRelationships && (
                    <span className="text-[11px] text-slate-400 flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin" /> Verifying references...
                    </span>
                  )}
                </div>

                {!checkingRelationships && relatedRecords.length === 0 && (
                  <p className="text-xs text-slate-400 font-medium">
                    No orphaned dependencies found. Record can be restored cleanly.
                  </p>
                )}

                {!checkingRelationships && relatedRecords.length > 0 && (
                  <div className="space-y-1.5 mt-2">
                    {relatedRecords.map((rel, idx) => (
                      <div key={idx} className="p-2.5 bg-slate-50 rounded-xl flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-700">{rel.label}</span>
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                            rel.status === 'Deleted' ? 'bg-red-50 text-red-600 border border-red-200' : 'bg-green-50 text-green-700 border border-green-200'
                          }`}>
                            {rel.status}
                          </span>
                          {rel.status === 'Deleted' && (
                            <Button 
                              size="sm" 
                              variant="outline" 
                              className="h-7 text-[10px] rounded-lg font-bold border-teal-200 text-teal-700 hover:bg-teal-50"
                              onClick={() => handleRestoreRelated(rel)}
                            >
                              Restore Related
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setSelectedForRestore(null)}
              disabled={restoreInProgress}
              className="rounded-xl font-bold h-12 px-6"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleExecuteRestore}
              disabled={restoreInProgress}
              className="rounded-xl font-black uppercase tracking-wider h-12 px-8 bg-teal-600 hover:bg-teal-700 text-white shadow-lg shadow-teal-200"
            >
              {restoreInProgress ? (
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
              ) : (
                <RotateCcw className="w-4 h-4 mr-2" />
              )}
              Confirm Restore
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Inspect Full Record Dialog */}
      <Dialog open={!!inspectRecord} onOpenChange={(open) => { if (!open) setInspectRecord(null); }}>
        <DialogContent className="rounded-[2.5rem] p-8 max-w-2xl border-none shadow-2xl bg-white max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="text-xl font-black text-slate-900 tracking-tight flex items-center justify-between">
              <span>Inspect Record: {inspectRecord?.name}</span>
              <Badge variant="outline" className="font-mono text-xs">{inspectRecord?.id}</Badge>
            </DialogTitle>
            <DialogDescription className="text-slate-500 text-xs">
              Raw preserved Firestore payload prior to deletion.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-4 bg-slate-950 text-emerald-400 font-mono text-xs rounded-2xl mt-2 border border-slate-800">
            <pre className="whitespace-pre-wrap leading-relaxed">
              {JSON.stringify(inspectRecord?.data, null, 2)}
            </pre>
          </div>

          <DialogFooter className="pt-4 flex justify-between">
            <Button
              type="button"
              variant="outline"
              onClick={() => setInspectRecord(null)}
              className="rounded-xl font-bold h-10 px-5"
            >
              Close
            </Button>
            {inspectRecord && (
              <Button
                type="button"
                onClick={() => {
                  const target = inspectRecord;
                  setInspectRecord(null);
                  openRestoreModal(target);
                }}
                className="rounded-xl font-bold h-10 px-6 bg-teal-600 hover:bg-teal-700 text-white shadow-md shadow-teal-100"
              >
                <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                Restore This Record
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

interface DeletedRecordsTableProps {
  records: DeletedRecordItem[];
  loading: boolean;
  onView: (item: DeletedRecordItem) => void;
  onRestore: (item: DeletedRecordItem) => void;
}

function DeletedRecordsTable({ records, loading, onView, onRestore }: DeletedRecordsTableProps) {
  if (loading) {
    return (
      <div className="p-16 text-center bg-white border border-slate-200 rounded-3xl shadow-sm">
        <Loader2 className="w-8 h-8 animate-spin text-teal-600 mx-auto mb-3" />
        <p className="text-slate-500 font-medium text-sm">Scanning protected collections for deleted records...</p>
      </div>
    );
  }

  if (records.length === 0) {
    return (
      <div className="p-16 text-center bg-white border border-slate-200 rounded-3xl shadow-sm space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-teal-50 border border-teal-200 text-teal-600 flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-6 h-6" />
        </div>
        <h3 className="text-base font-bold text-slate-900">Recycle Bin is Empty</h3>
        <p className="text-xs text-slate-400 max-w-sm mx-auto font-medium">
          No records matching your search or filters are currently marked as deleted. All business records are intact.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-sm">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500 border-b border-slate-100 font-bold uppercase tracking-wider">
            <tr>
              <th className="p-4">Record Type</th>
              <th className="p-4">Name / Reference</th>
              <th className="p-4">Project / Site</th>
              <th className="p-4">Deleted By</th>
              <th className="p-4">Deleted Date</th>
              <th className="p-4">Delete Reason</th>
              <th className="p-4">Status</th>
              <th className="p-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-700 font-medium">
            {records.map((item) => (
              <tr key={`${item.collectionId}-${item.id}`} className="hover:bg-slate-50 transition-colors">
                <td className="p-4">
                  <Badge variant="outline" className="font-bold text-[11px] bg-white text-slate-800">
                    {item.recordType}
                  </Badge>
                  <span className="block font-mono text-[10px] text-slate-400 mt-1 truncate max-w-[120px]">
                    {item.id}
                  </span>
                </td>
                <td className="p-4">
                  <span className="font-bold text-slate-900 block truncate max-w-[200px]">{item.name}</span>
                  <span className="text-[10px] text-slate-400 font-mono">Collection: {item.collectionId}</span>
                </td>
                <td className="p-4 text-slate-600 truncate max-w-[140px]">
                  {item.projectSite || '—'}
                </td>
                <td className="p-4">
                  <span className="font-bold text-slate-900 block">{item.deletedByName}</span>
                  <span className="text-[10px] font-mono text-slate-400 truncate block max-w-[120px]">{item.deletedBy}</span>
                </td>
                <td className="p-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                  {item.deletedAt ? new Date(item.deletedAt).toLocaleString() : '—'}
                </td>
                <td className="p-4 text-slate-600 max-w-xs truncate" title={item.deleteReason}>
                  <span className="italic text-slate-700 font-normal">"{item.deleteReason}"</span>
                </td>
                <td className="p-4 whitespace-nowrap">
                  <span className={`px-2.5 py-0.5 rounded-full font-bold text-[10px] ${
                    item.status === 'Voided' 
                      ? 'bg-purple-50 text-purple-700 border border-purple-200'
                      : 'bg-red-50 text-red-700 border border-red-200'
                  }`}>
                    {item.status}
                  </span>
                </td>
                <td className="p-4 text-right whitespace-nowrap">
                  <div className="flex items-center justify-end gap-2">
                    <Button 
                      variant="ghost" 
                      size="sm" 
                      onClick={() => onView(item)}
                      className="h-8 rounded-lg font-bold text-slate-600 hover:text-slate-900"
                    >
                      <Eye className="w-3.5 h-3.5 mr-1" />
                      View
                    </Button>
                    <Button 
                      size="sm" 
                      onClick={() => onRestore(item)}
                      className="h-8 rounded-lg font-bold bg-teal-600 hover:bg-teal-700 text-white shadow-sm"
                    >
                      <RotateCcw className="w-3.5 h-3.5 mr-1" />
                      Restore
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
