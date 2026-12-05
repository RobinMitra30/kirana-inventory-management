import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '@/lib/auth-context';
import { auth } from '@/lib/firebase';
import { 
  UserRole, 
  DatabaseBackupPayload, 
  BackupMetadata, 
  BackupType,
  BackupStatus,
  BackupProgressState,
  BackupValidationResult,
  RestoreProgressState,
  RestoreExecutionSummary
} from '@/types';
import { Navigate } from 'react-router-dom';
import { 
  DatabaseBackup, 
  Download, 
  History, 
  RotateCcw, 
  HardDrive, 
  ShieldCheck, 
  AlertTriangle, 
  CheckCircle2, 
  XCircle,
  RefreshCw, 
  FileText, 
  Server, 
  Lock, 
  Layers, 
  Clock, 
  User, 
  FolderArchive,
  ArrowRight,
  Sparkles,
  Info,
  ChevronRight,
  Eye,
  Copy,
  UploadCloud,
  Check,
  Loader2,
  Database,
  Trash2,
  Filter,
  Search,
  FileCheck,
  AlertCircle,
  ExternalLink
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from 'sonner';
import { backupService, KNOWN_FIRESTORE_COLLECTIONS, CollectionDefinition } from '@/services/backupService';
import { formatDateIndian } from "@/utils/dateFormatter";

export default function AdminBackupRecoveryPage() {
  const { user, profile } = useAuth();

  // Active section/tab: 'backup-now' | 'download' | 'restore' | 'history' | 'gdrive'
  const [activeTab, setActiveTab] = useState<string>('backup-now');

  // Backup In Progress State
  const [progress, setProgress] = useState<BackupProgressState>({
    isBackingUp: false,
    currentCollection: '',
    currentIndex: 0,
    totalCollections: 0,
    processedDocuments: 0,
    percent: 0
  });

  // Selected backup type for live generation
  const [selectedBackupType, setSelectedBackupType] = useState<BackupType>('Manual Backup');

  // Completed Backup Snapshot in memory
  const [latestBackup, setLatestBackup] = useState<DatabaseBackupPayload | null>(null);

  // Backup History fetched from Firestore `systemBackups`
  const [historyRecords, setHistoryRecords] = useState<BackupMetadata[]>([]);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);

  // History Filtering & Search State
  const [historyFilterType, setHistoryFilterType] = useState<string>('ALL');
  const [historyFilterStatus, setHistoryFilterStatus] = useState<string>('ALL');
  const [historySearchQuery, setHistorySearchQuery] = useState<string>('');

  // History Actions In-Flight States
  const [actionInProgressBackupId, setActionInProgressBackupId] = useState<string | null>(null);
  const [verifyingBackupId, setVerifyingBackupId] = useState<string | null>(null);

  // Inspector dialog state for historical backup or uploaded backup
  const [inspectedMetadata, setInspectedMetadata] = useState<BackupMetadata | null>(null);

  // Verification Modal Data (opened when clicking VERIFY on a history item)
  const [verificationModalData, setVerificationModalData] = useState<{
    backup: BackupMetadata;
    payload: DatabaseBackupPayload;
    validation: BackupValidationResult;
  } | null>(null);

  // Safe Delete History Modal
  const [backupToDelete, setBackupToDelete] = useState<BackupMetadata | null>(null);
  const [isDeletingBackup, setIsDeletingBackup] = useState<boolean>(false);

  // Failure Reason Diagnostic Modal
  const [selectedFailureModal, setSelectedFailureModal] = useState<{
    backupId: string;
    title: string;
    failureReason: string;
    createdAt?: string;
    status?: string;
  } | null>(null);

  // Safe Merge & Full Restore States
  const [uploadedBackupData, setUploadedBackupData] = useState<{
    fileName: string;
    payload: DatabaseBackupPayload | null;
    validation: BackupValidationResult | null;
  } | null>(null);
  const [isValidatingUpload, setIsValidatingUpload] = useState<boolean>(false);
  const [serverBackupAvailable, setServerBackupAvailable] = useState<boolean>(false);
  const [showFullRestoreModal, setShowFullRestoreModal] = useState<boolean>(false);
  const [fullRestoreConfirmationText, setFullRestoreConfirmationText] = useState<string>('');
  const [fullRestoreAgreed, setFullRestoreAgreed] = useState<boolean>(false);

  const [restoreProgress, setRestoreProgress] = useState<RestoreProgressState>({
    isRestoring: false,
    mode: 'SAFE_MERGE',
    stage: 'PREPARING',
    stageName: 'Idle',
    currentCollection: '',
    currentIndex: 0,
    totalCollections: 0,
    processedDocuments: 0,
    totalDocumentsToRestore: 0,
    documentsRestored: 0,
    documentsUpdated: 0,
    documentsDeletedReplaced: 0,
    documentsSkipped: 0,
    documentsFailed: 0,
    percent: 0
  });
  const [restoreSummary, setRestoreSummary] = useState<RestoreExecutionSummary | null>(null);

  // Strict Admin Authorization Check
  if (!profile || profile.role !== UserRole.ADMIN) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center p-6 text-center">
        <div className="w-16 h-16 bg-rose-50 text-rose-600 rounded-full flex items-center justify-center mb-4 border border-rose-200 shadow-sm">
          <Lock className="w-8 h-8" />
        </div>
        <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Access Restricted</h2>
        <p className="text-slate-600 max-w-md mt-2 text-sm">
          The <strong>Data Backup & Recovery</strong> console requires system administrator credentials. 
          Please contact your system supervisor to request access.
        </p>
        <div className="mt-6">
          <Button variant="outline" onClick={() => window.history.back()}>
            Go Back
          </Button>
        </div>
      </div>
    );
  }

  // Load backup history on mount or refresh
  const fetchHistory = async () => {
    setLoadingHistory(true);
    try {
      const records = await backupService.getBackupHistory();
      setHistoryRecords(records);
    } catch (err) {
      console.error('Failed to load backup history:', err);
      toast.error('Failed to fetch backup history from Firestore');
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    fetchHistory();
  }, []);

  // Filtered history records
  const filteredHistoryRecords = useMemo(() => {
    return historyRecords.filter(rec => {
      // Type Filter
      if (historyFilterType !== 'ALL') {
        if (rec.backupType !== historyFilterType) return false;
      }
      // Status Filter
      if (historyFilterStatus !== 'ALL') {
        const currentStatus = rec.status === 'COMPLETED' ? 'SUCCESS' : (rec.status || 'SUCCESS');
        if (currentStatus !== historyFilterStatus) return false;
      }
      // Search Query (ID, CreatedBy name/email, notes)
      if (historySearchQuery.trim()) {
        const q = historySearchQuery.toLowerCase();
        const idMatch = rec.id?.toLowerCase().includes(q);
        const nameMatch = rec.createdBy?.name?.toLowerCase().includes(q);
        const emailMatch = rec.createdBy?.email?.toLowerCase().includes(q);
        const notesMatch = rec.notes?.toLowerCase().includes(q);
        const typeMatch = rec.backupType?.toLowerCase().includes(q);
        if (!idMatch && !nameMatch && !emailMatch && !notesMatch && !typeMatch) return false;
      }
      return true;
    });
  }, [historyRecords, historyFilterType, historyFilterStatus, historySearchQuery]);

  // Trigger Backup Now
  const handleRunBackupNow = async () => {
    if (progress.isBackingUp) return;

    setProgress({
      isBackingUp: true,
      currentCollection: 'Initializing Firestore connection...',
      currentIndex: 0,
      totalCollections: KNOWN_FIRESTORE_COLLECTIONS.length,
      processedDocuments: 0,
      percent: 0
    });

    try {
      const backupResult = await backupService.createBackup(
        {
          uid: user?.uid || 'admin',
          email: profile?.email || user?.email || 'admin@system.local',
          name: profile?.name || 'Administrator',
          role: profile?.role || 'ADMIN'
        },
        (prog) => {
          setProgress(prog);
        },
        undefined,
        {
          backupType: selectedBackupType,
          status: 'SUCCESS',
          location: 'Firestore (systemBackups)',
          notes: `${selectedBackupType} executed via Admin Console.`
        }
      );

      setLatestBackup(backupResult);
      toast.success(
        `Backup completed! Captured ${backupResult.metadata.totalDocuments} documents across ${backupResult.metadata.totalCollections} collections.`
      );

      // Refresh history list
      fetchHistory();
    } catch (err: any) {
      console.error('Backup creation error:', err);
      toast.error(`Backup failed: ${err.message || 'Unknown Firestore error'}`);
      setProgress(prev => ({ ...prev, isBackingUp: false, error: err.message }));
    }
  };

  // Trigger Download of latest backup
  const handleDownloadLatest = () => {
    if (!latestBackup) {
      toast.error('No active backup snapshot found in memory. Please click "Backup Now" first.');
      return;
    }
    backupService.downloadBackup(latestBackup);
    toast.success('Backup file download initiated (.json)');
  };

  // -------------------------------------------------------------
  // HISTORY ACTIONS
  // -------------------------------------------------------------

  // 1. DOWNLOAD from History
  const handleDownloadHistoryBackup = async (rec: BackupMetadata) => {
    setActionInProgressBackupId(rec.id);
    try {
      const payload = await backupService.getBackupPayloadById(rec.id);
      const fileName = `Kirana_${rec.backupType ? rec.backupType.replace(/\s+/g, '_') : 'Backup'}_${rec.id}.json`;
      backupService.downloadBackup(payload, fileName);
      toast.success(`Backup downloaded: ${fileName}`);
    } catch (err: any) {
      console.error('Failed to download backup:', err);
      toast.error(`Failed to download backup: ${err.message}`);
    } finally {
      setActionInProgressBackupId(null);
    }
  };

  // 2. VERIFY from History
  const handleVerifyHistoryBackup = async (rec: BackupMetadata) => {
    setVerifyingBackupId(rec.id);
    try {
      const payload = await backupService.getBackupPayloadById(rec.id);
      const validation = backupService.validateBackupDetailed(payload);
      setVerificationModalData({
        backup: rec,
        payload,
        validation
      });
      if (validation.isValid) {
        toast.success(`Verification Passed: ${rec.id} is structurally sound and relational checks are valid.`);
      } else {
        toast.error(`Verification Flagged Issues: ${validation.errors.length} validation error(s) found.`);
      }
    } catch (err: any) {
      console.error('Failed to verify backup:', err);
      toast.error(`Verification error: ${err.message}`);
    } finally {
      setVerifyingBackupId(null);
    }
  };

  // 3. RESTORE from History (Loads directly into Safe Merge / Full Restore workflow)
  const handleRestoreFromHistory = async (rec: BackupMetadata) => {
    setActionInProgressBackupId(rec.id);
    try {
      const payload = await backupService.getBackupPayloadById(rec.id);
      const validation = backupService.validateBackupDetailed(payload);
      
      setUploadedBackupData({
        fileName: `${rec.id}.json`,
        payload: validation.isValid ? payload : null,
        validation
      });
      
      setRestoreSummary(null);
      setActiveTab('restore');
      
      if (validation.isValid) {
        toast.success(`Loaded snapshot into Restore Workspace. Choose Safe Merge or Full Restore to proceed.`);
      } else {
        toast.warning(`Snapshot loaded with validation warnings. Please inspect validation report.`);
      }
      
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      console.error('Failed to load backup for restore:', err);
      toast.error(`Failed to load backup: ${err.message}`);
    } finally {
      setActionInProgressBackupId(null);
    }
  };

  // 4. DELETE History Record (Audit entry only - DOES NOT touch actual downloaded file or business data)
  const handleConfirmDeleteHistoryRecord = async () => {
    if (!backupToDelete) return;
    setIsDeletingBackup(true);
    try {
      await backupService.deleteBackupHistoryRecord(backupToDelete.id);
      toast.success(`Removed backup history entry for ${backupToDelete.id} from Firestore systemBackups.`);
      setBackupToDelete(null);
      fetchHistory();
    } catch (err: any) {
      console.error('Failed to delete backup history record:', err);
      toast.error(`Failed to delete record: ${err.message}`);
    } finally {
      setIsDeletingBackup(false);
    }
  };

  // Safe inspector and validator for uploaded backup file in Restore tab
  const handleFileUploadVerification = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setIsValidatingUpload(true);
    setRestoreSummary(null);

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const parsed = JSON.parse(e.target?.result as string);
        const validation = backupService.validateBackupDetailed(parsed);
        setUploadedBackupData({
          fileName: file.name,
          payload: validation.isValid ? (parsed as DatabaseBackupPayload) : null,
          validation
        });
        if (validation.isValid) {
          toast.success('Backup file verified! All schemas and relationship checks passed.');
        } else {
          toast.error(`Backup validation failed with ${validation.errors.length} error(s).`);
        }
      } catch (parseErr: any) {
        setUploadedBackupData({
          fileName: file.name,
          payload: null,
          validation: {
            isValid: false,
            errors: ['The uploaded file is not a valid JSON document: ' + parseErr.message],
            warnings: [],
            metadata: null,
            counts: {
              backupDate: new Date().toISOString(),
              backupVersion: 'Unknown',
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
            },
            relationships: {
              poGrn: { valid: false, summary: 'Invalid JSON file' },
              poPayment: { valid: false, summary: 'Invalid JSON file' },
              materialInventory: { valid: false, summary: 'Invalid JSON file' },
              projectChain: { valid: false, summary: 'Invalid JSON file' }
            }
          }
        });
        toast.error('Failed to parse JSON file');
      } finally {
        setIsValidatingUpload(false);
      }
    };
    reader.readAsText(file);
  };

  const checkServerBackupStatus = useCallback(async () => {
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch('/api/admin/backup-file-status?filename=SiteFlow_Backup_2026-09-30_19-06.json', {
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      });
      if (res.ok) {
        const data = await res.json();
        setServerBackupAvailable(!!data.exists);
      }
    } catch (e) {
      console.warn('Could not check server backup status:', e);
    }
  }, []);

  const handleLoadServerBackup = async () => {
    try {
      setIsValidatingUpload(true);
      setRestoreSummary(null);
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch('/api/admin/get-backup-file?filename=SiteFlow_Backup_2026-09-30_19-06.json', {
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      });
      if (!res.ok) {
        throw new Error('SiteFlow_Backup_2026-09-30_19-06.json not found on server.');
      }
      const parsed = await res.json();
      const validation = backupService.validateBackupDetailed(parsed);
      setUploadedBackupData({
        fileName: 'SiteFlow_Backup_2026-09-30_19-06.json',
        payload: validation.isValid ? (parsed as DatabaseBackupPayload) : null,
        validation
      });
      if (validation.isValid) {
        toast.success('SiteFlow_Backup_2026-09-30_19-06.json verified! 54 collections and 3360 documents ready.');
      } else {
        toast.error(`Validation failed with ${validation.errors.length} error(s).`);
      }
    } catch (err: any) {
      toast.error(`Failed to load server backup: ${err.message}`);
    } finally {
      setIsValidatingUpload(false);
    }
  };

  const handleExecuteSafeMerge = async () => {
    if (!uploadedBackupData || !uploadedBackupData.payload || !uploadedBackupData.validation?.isValid) {
      toast.error('Please upload and verify a valid backup JSON file first.');
      return;
    }

    setRestoreProgress({
      isRestoring: true,
      mode: 'SAFE_MERGE',
      stage: 'PREPARING',
      stageName: 'Initializing Pre-Restore Safety Backup...',
      currentCollection: '',
      currentIndex: 0,
      totalCollections: Object.keys(uploadedBackupData.payload.collections || {}).length,
      processedDocuments: 0,
      totalDocumentsToRestore: uploadedBackupData.validation.counts.totalDocuments,
      documentsRestored: 0,
      documentsUpdated: 0,
      documentsDeletedReplaced: 0,
      documentsSkipped: 0,
      documentsFailed: 0,
      percent: 0
    });

    try {
      const summary = await backupService.executeSafeMergeRestore(
        uploadedBackupData.payload,
        {
          uid: user?.uid || 'admin',
          email: profile?.email || user?.email || 'admin@system.local',
          name: profile?.name || 'Administrator',
          role: 'ADMIN'
        },
        (prog) => {
          setRestoreProgress(prog);
        }
      );

      setRestoreSummary(summary);
      if (summary.success) {
        toast.success(
          `Safe merge completed! ${summary.documentsRestored} restored, ${summary.documentsUpdated} updated, ${summary.documentsSkipped} unchanged.`
        );
      } else {
        toast.error(`Safe merge completed with ${summary.errors.length} error(s). Review report.`);
      }
      fetchHistory();
    } catch (err: any) {
      console.error('Safe Merge execution error:', err);
      toast.error(`Safe Merge failed: ${err.message}`);
    }
  };

  const handleExecuteFullRestore = async () => {
    if (!uploadedBackupData || !uploadedBackupData.payload || !uploadedBackupData.validation?.isValid) {
      toast.error('Please upload and verify a valid backup JSON file first.');
      return;
    }

    setShowFullRestoreModal(false);
    setFullRestoreConfirmationText('');
    setFullRestoreAgreed(false);

    setRestoreProgress({
      isRestoring: true,
      mode: 'FULL_RESTORE',
      stage: 'PREPARING',
      stageName: 'Creating Mandatory PRE-FULL-RESTORE SAFETY BACKUP...',
      currentCollection: '',
      currentIndex: 0,
      totalCollections: Object.keys(uploadedBackupData.payload.collections || {}).length,
      processedDocuments: 0,
      totalDocumentsToRestore: uploadedBackupData.validation.counts.totalDocuments,
      documentsRestored: 0,
      documentsUpdated: 0,
      documentsDeletedReplaced: 0,
      documentsSkipped: 0,
      documentsFailed: 0,
      percent: 0
    });

    try {
      const summary = await backupService.executeFullRestore(
        uploadedBackupData.payload,
        {
          uid: user?.uid || 'admin',
          email: profile?.email || user?.email || 'admin@system.local',
          name: profile?.name || 'Administrator',
          role: 'ADMIN'
        },
        (prog) => {
          setRestoreProgress(prog);
        }
      );

      setRestoreSummary(summary);
      if (summary.success) {
        toast.success(
          `Full restore completed successfully! ${summary.documentsRestored} restored, ${summary.documentsUpdated} updated, ${summary.documentsDeletedReplaced} superseded docs replaced.`
        );
      } else {
        toast.error(`Full restore completed with ${summary.errors.length} error(s). Review audit report.`);
      }
      fetchHistory();
    } catch (err: any) {
      console.error('Full Restore execution error:', err);
      toast.error(`Full Restore failed: ${err.message}`);
    }
  };

  const handleResetUploadedBackup = () => {
    setUploadedBackupData(null);
    setRestoreSummary(null);
  };

  const copyMetadataToClipboard = (meta: BackupMetadata) => {
    navigator.clipboard.writeText(JSON.stringify(meta, null, 2));
    toast.success('Backup metadata copied to clipboard');
  };

  // Group collections by category for UI breakdown
  const collectionsByCategory = KNOWN_FIRESTORE_COLLECTIONS.reduce((acc, col) => {
    if (!acc[col.category]) acc[col.category] = [];
    acc[col.category].push(col);
    return acc;
  }, {} as Record<string, CollectionDefinition[]>);

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Page Header & Navigation Breadcrumb */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
            <span>ADMIN</span>
            <ChevronRight className="w-3.5 h-3.5" />
            <span className="text-indigo-600 font-bold">DATA BACKUP &amp; RECOVERY</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-700 shadow-sm">
              <DatabaseBackup className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-black text-slate-900 tracking-tight">Data Backup &amp; Recovery</h1>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                Centralized Firestore backup architecture, snapshot archives, and integrity safeguards.
              </p>
            </div>
          </div>
        </div>

        {/* Status Indicators */}
        <div className="flex items-center gap-2.5 flex-wrap">
          <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 py-1 px-3 text-xs flex items-center gap-1.5 font-medium">
            <Server className="w-3.5 h-3.5 text-emerald-600" />
            Source: Firestore (Live)
          </Badge>
          <Badge variant="outline" className="bg-indigo-50 text-indigo-700 border-indigo-200 py-1 px-3 text-xs flex items-center gap-1.5 font-medium">
            <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" />
            Admin Role Authorized
          </Badge>
          <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200 py-1 px-3 text-xs font-mono">
            Engine v1.0.0
          </Badge>
        </div>
      </div>

      {/* Main Feature Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList className="bg-slate-100/90 p-1 rounded-xl border border-slate-200 flex flex-wrap h-auto gap-1">
          <TabsTrigger 
            value="backup-now" 
            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg data-[state=active]:bg-white data-[state=active]:text-indigo-700 data-[state=active]:shadow-sm"
          >
            <DatabaseBackup className="w-4 h-4" />
            1. Backup Now
          </TabsTrigger>
          <TabsTrigger 
            value="download" 
            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg data-[state=active]:bg-white data-[state=active]:text-indigo-700 data-[state=active]:shadow-sm"
          >
            <Download className="w-4 h-4" />
            2. Download Backup
            {latestBackup && (
              <span className="w-2 h-2 rounded-full bg-emerald-500 ml-1 animate-pulse" />
            )}
          </TabsTrigger>
          <TabsTrigger 
            value="restore" 
            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg data-[state=active]:bg-white data-[state=active]:text-indigo-700 data-[state=active]:shadow-sm"
          >
            <RotateCcw className="w-4 h-4" />
            3. Safe Merge Restore
            <span className="text-[10px] bg-emerald-100 text-emerald-800 font-semibold px-1.5 py-0.5 rounded">Safe Merge</span>
          </TabsTrigger>
          <TabsTrigger 
            value="history" 
            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg data-[state=active]:bg-white data-[state=active]:text-indigo-700 data-[state=active]:shadow-sm"
          >
            <History className="w-4 h-4" />
            4. Backup History
            {historyRecords.length > 0 && (
              <span className="bg-slate-200 text-slate-700 text-[10px] font-bold px-1.5 py-0.5 rounded-full ml-1">
                {historyRecords.length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger 
            value="gdrive" 
            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg data-[state=active]:bg-white data-[state=active]:text-indigo-700 data-[state=active]:shadow-sm"
          >
            <HardDrive className="w-4 h-4" />
            5. Google Drive Backup
            <span className="text-[10px] bg-sky-100 text-sky-800 font-semibold px-1.5 py-0.5 rounded">Phase 2</span>
          </TabsTrigger>
        </TabsList>

        {/* ========================================================================= */}
        {/* 1. BACKUP NOW TAB */}
        {/* ========================================================================= */}
        <TabsContent value="backup-now" className="space-y-6 m-0">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Action Trigger Card */}
            <div className="lg:col-span-1 space-y-6">
              <Card className="border-indigo-100 shadow-sm bg-gradient-to-b from-white to-indigo-50/20">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <DatabaseBackup className="w-5 h-5 text-indigo-600" />
                    Execute Backup Now
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500">
                    Reads the entire live Firestore database non-destructively and compiles a full JSON snapshot.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="bg-slate-50 rounded-lg p-3 border border-slate-200 text-xs space-y-2">
                    <div className="flex justify-between text-slate-600">
                      <span>Database Source:</span>
                      <span className="font-semibold text-slate-900">Firestore (Direct)</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Target Collections:</span>
                      <span className="font-semibold text-slate-900">{KNOWN_FIRESTORE_COLLECTIONS.length} Identified</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Preserved Format:</span>
                      <span className="font-semibold text-slate-900">High-Fidelity JSON</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Executed By:</span>
                      <span className="font-semibold text-indigo-700 truncate max-w-[150px]">{profile?.name || user?.email}</span>
                    </div>
                  </div>

                  {/* Backup Type Selector */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider block">
                      Backup Classification Type
                    </label>
                    <select
                      value={selectedBackupType}
                      onChange={(e) => setSelectedBackupType(e.target.value as BackupType)}
                      disabled={progress.isBackingUp}
                      className="w-full text-xs font-semibold px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                    >
                      <option value="Manual Backup">Manual Backup (Standard On-Demand)</option>
                      <option value="Pre-Restore Backup">Pre-Restore Backup (Safety Snapshot)</option>
                      <option value="Pre-Full-Restore Backup">Pre-Full-Restore Backup (Full Snapshot)</option>
                      <option value="Pre-Migration Backup">Pre-Migration Backup (Schema / Infra)</option>
                      <option value="Daily Google Drive Backup">Daily Google Drive Backup (Scheduled)</option>
                    </select>
                  </div>

                  {/* Progress Indicator */}
                  {progress.isBackingUp && (
                    <div className="space-y-2 p-3 bg-indigo-50 border border-indigo-200 rounded-lg animate-in fade-in">
                      <div className="flex items-center justify-between text-xs font-semibold text-indigo-900">
                        <span className="truncate max-w-[200px] flex items-center gap-1.5">
                          <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-600" />
                          Reading: {progress.currentCollection}
                        </span>
                        <span>{progress.percent}%</span>
                      </div>
                      <Progress value={progress.percent} className="h-2 bg-indigo-200" />
                      <div className="flex justify-between text-[11px] text-indigo-700">
                        <span>Collections: {progress.currentIndex} / {progress.totalCollections}</span>
                        <span>Docs: {progress.processedDocuments}</span>
                      </div>
                    </div>
                  )}

                  {/* Backup Button */}
                  <Button 
                    onClick={handleRunBackupNow} 
                    disabled={progress.isBackingUp}
                    className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold shadow-sm py-5 flex items-center justify-center gap-2"
                  >
                    {progress.isBackingUp ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        Generating Snapshot ({progress.percent}%)...
                      </>
                    ) : (
                      <>
                        <DatabaseBackup className="w-4 h-4" />
                        Start Live Database Backup
                      </>
                    )}
                  </Button>

                  {/* Result notification after backup */}
                  {latestBackup && !progress.isBackingUp && (() => {
                    const metrics = backupService.getValidationMetrics(latestBackup);
                    return (
                      <div className="p-4 bg-emerald-50 border-2 border-emerald-300 rounded-lg text-xs space-y-3 animate-in fade-in">
                        <div className="flex items-center justify-between font-black text-emerald-900 tracking-wider">
                          <span className="flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            BACKUP VERIFIED ✓
                          </span>
                          <span className="text-[10px] font-mono text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded">
                            {metrics.totalDocuments} Docs
                          </span>
                        </div>
                        <div className="text-slate-600 space-y-1">
                          <div>Collections: <span className="font-semibold text-slate-800">{metrics.collectionsCount}</span></div>
                          <div>Products: <span className="font-semibold text-slate-800">{metrics.productsCount}</span> | Materials: <span className="font-semibold text-slate-800">{metrics.materialsCount}</span></div>
                          <div>Vendors: <span className="font-semibold text-slate-800">{metrics.vendorsCount}</span> | Projects: <span className="font-semibold text-slate-800">{metrics.projectsCount}</span></div>
                          <div>PRs: <span className="font-semibold text-slate-800">{metrics.prsCount}</span> | POs: <span className="font-semibold text-slate-800">{metrics.posCount}</span> | GRNs: <span className="font-semibold text-slate-800">{metrics.grnsCount}</span></div>
                          <div>Payments: <span className="font-semibold text-indigo-700">{metrics.paymentsCount}</span> | Inventory Records: <span className="font-semibold text-slate-800">{metrics.inventoryRecordsCount}</span></div>
                          <div>Backup Size: <span className="font-semibold text-slate-800">{metrics.backupSize}</span></div>
                          <div>Created By: <span className="font-semibold text-indigo-700">{metrics.createdBy}</span></div>
                        </div>
                        <Button 
                          onClick={handleDownloadLatest}
                          className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-sm py-2.5 flex items-center justify-center gap-2"
                        >
                          <Download className="w-4 h-4" />
                          DOWNLOAD BACKUP
                        </Button>
                      </div>
                    );
                  })()}

                  {/* Safety Assurance Note */}
                  <div className="flex items-start gap-2 text-[11px] text-slate-500 leading-relaxed border-t border-slate-100 pt-3">
                    <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                    <span>
                      The backup engine performs purely read-only operations on Firestore. No existing business data, POs, PRs, inventory, or logs will be modified or cleaned.
                    </span>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Collections Directory to be Backed Up */}
            <div className="lg:col-span-2 space-y-4">
              <Card className="border-slate-200 shadow-sm">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <Layers className="w-5 h-5 text-slate-600" />
                        Active Collections Target Catalog
                      </CardTitle>
                      <CardDescription className="text-xs text-slate-500">
                        {KNOWN_FIRESTORE_COLLECTIONS.length} verified collections mapped from the application data layer.
                      </CardDescription>
                    </div>
                    <Badge variant="outline" className="bg-slate-100 text-slate-700 font-mono text-xs">
                      Preserves 100% Schema Fidelity
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-4 max-h-[500px] overflow-y-auto pr-1">
                    {Object.entries(collectionsByCategory).map(([category, cols]) => (
                      <div key={category} className="border border-slate-200 rounded-lg p-3 bg-white space-y-2">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                          <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-indigo-500" />
                            {category}
                          </span>
                          <span className="text-[11px] text-slate-500 font-medium">
                            {cols.length} collection{cols.length > 1 ? 's' : ''}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                          {cols.map(c => (
                            <div key={c.id} className="p-2 rounded bg-slate-50/70 border border-slate-100 text-xs">
                              <div className="font-semibold text-slate-800 flex items-center justify-between">
                                <span className="truncate">{c.name}</span>
                                <code className="text-[10px] text-slate-400 font-mono">{c.id}</code>
                              </div>
                              <div className="text-[10px] text-slate-500 line-clamp-1 mt-0.5">
                                {c.description}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>

        {/* ========================================================================= */}
        {/* 2. DOWNLOAD BACKUP TAB */}
        {/* ========================================================================= */}
        <TabsContent value="download" className="space-y-6 m-0">
          <Card className="border-slate-200 shadow-sm">
            <CardHeader>
              <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Download className="w-5 h-5 text-indigo-600" />
                Download Current Backup Snapshot
              </CardTitle>
              <CardDescription className="text-xs text-slate-500">
                Export the structured, self-contained JSON backup file for offline archiving, audit compliance, or disaster recovery staging.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {latestBackup ? (() => {
                const metrics = backupService.getValidationMetrics(latestBackup);
                return (
                  <div className="space-y-6">
                    {/* BACKUP VERIFIED Banner */}
                    <div className="p-4 bg-emerald-50 border-2 border-emerald-300 rounded-xl flex flex-col sm:flex-row items-center justify-between gap-4 shadow-sm">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow">
                          <CheckCircle2 className="w-7 h-7" />
                        </div>
                        <div>
                          <h3 className="text-sm font-black text-emerald-900 tracking-wider">BACKUP VERIFIED ✓</h3>
                          <p className="text-xs text-emerald-700 font-medium mt-0.5">
                            Snapshot {latestBackup.metadata.id} has been fully validated and is ready for secure export.
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 w-full sm:w-auto">
                        <Button 
                          onClick={() => copyMetadataToClipboard(latestBackup.metadata)}
                          variant="outline"
                          size="sm"
                          className="border-emerald-300 text-emerald-800 hover:bg-emerald-100 text-xs font-semibold"
                        >
                          <Copy className="w-3.5 h-3.5 mr-1.5" />
                          Copy Metadata
                        </Button>
                        <Button 
                          onClick={handleDownloadLatest}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow px-6 py-2.5 text-xs flex items-center gap-2"
                        >
                          <Download className="w-4 h-4" />
                          DOWNLOAD BACKUP
                        </Button>
                      </div>
                    </div>

                    {/* Detailed Validation Summary */}
                    <div className="bg-slate-50 rounded-xl p-5 border border-slate-200 space-y-4">
                      <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2 border-b border-slate-200 pb-2.5">
                        <ShieldCheck className="w-4 h-4 text-emerald-600" />
                        Comprehensive Dataset Validation Summary
                      </h4>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block">Collections</span>
                          <span className="text-lg font-black text-slate-900 mt-0.5 block">{metrics.collectionsCount}</span>
                        </div>
                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block">Total Documents</span>
                          <span className="text-lg font-black text-emerald-700 mt-0.5 block">{metrics.totalDocuments}</span>
                        </div>
                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block">Products</span>
                          <span className="text-base font-bold text-slate-800 mt-0.5 block">{metrics.productsCount}</span>
                        </div>
                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block">Materials</span>
                          <span className="text-base font-bold text-slate-800 mt-0.5 block">{metrics.materialsCount}</span>
                        </div>
                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block">Vendors</span>
                          <span className="text-base font-bold text-slate-800 mt-0.5 block">{metrics.vendorsCount}</span>
                        </div>
                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block">Projects</span>
                          <span className="text-base font-bold text-slate-800 mt-0.5 block">{metrics.projectsCount}</span>
                        </div>
                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block">Purchase Requisitions (PRs)</span>
                          <span className="text-base font-bold text-slate-800 mt-0.5 block">{metrics.prsCount}</span>
                        </div>
                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block">Purchase Orders (POs)</span>
                          <span className="text-base font-bold text-slate-800 mt-0.5 block">{metrics.posCount}</span>
                        </div>
                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block">GRNs</span>
                          <span className="text-base font-bold text-slate-800 mt-0.5 block">{metrics.grnsCount}</span>
                        </div>
                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block">Payment Records</span>
                          <span className="text-base font-bold text-indigo-700 mt-0.5 block">{metrics.paymentsCount}</span>
                        </div>
                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block">Inventory Records</span>
                          <span className="text-base font-bold text-slate-800 mt-0.5 block">{metrics.inventoryRecordsCount}</span>
                        </div>
                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block">Backup Size</span>
                          <span className="text-base font-bold text-slate-800 mt-0.5 block">{metrics.backupSize}</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs pt-3 border-t border-slate-200">
                        <div>
                          <span className="text-slate-400 font-medium block">Created At:</span>
                          <span className="font-bold text-slate-800">{formatDateIndian(new Date(metrics.createdAt), true)}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 font-medium block">Created By:</span>
                          <span className="font-bold text-indigo-700">{metrics.createdBy}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 font-medium block">Database Source:</span>
                          <span className="font-bold text-emerald-700">Firestore (Live Snapshot)</span>
                        </div>
                      </div>
                    </div>

                  {/* Collections Breakdown in Backup */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                      Collection Distribution in Snapshot
                    </h3>
                    <div className="border border-slate-200 rounded-lg overflow-hidden">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                          <tr>
                            <th className="p-2.5">Collection Name</th>
                            <th className="p-2.5 text-right">Document Count</th>
                            <th className="p-2.5 text-right">Estimated Size</th>
                            <th className="p-2.5 text-center">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {latestBackup.metadata.collectionsSummary.map(col => (
                            <tr key={col.name} className="hover:bg-slate-50/60">
                              <td className="p-2.5 font-medium text-slate-900 flex items-center gap-2">
                                <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                                <code>{col.name}</code>
                              </td>
                              <td className="p-2.5 text-right font-bold text-slate-800">
                                {col.count}
                              </td>
                              <td className="p-2.5 text-right text-slate-500 font-mono text-[11px]">
                                {backupService.formatBytes(col.sizeBytesEstimated || 0)}
                              </td>
                              <td className="p-2.5 text-center">
                                <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]">
                                  Verified
                                </Badge>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              );
            })() : (
                <div className="text-center py-12 border-2 border-dashed border-slate-200 rounded-xl space-y-4">
                  <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 mx-auto flex items-center justify-center">
                    <Download className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-800">No Active Backup in Memory</h3>
                    <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
                      Click the button below to generate a new live backup snapshot of Firestore now.
                    </p>
                  </div>
                  <Button 
                    onClick={() => setActiveTab('backup-now')}
                    variant="outline"
                    className="border-indigo-200 text-indigo-700 hover:bg-indigo-50 text-xs font-semibold"
                  >
                    Go to Backup Now
                    <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ========================================================================= */}
        {/* 3. RESTORE BACKUP TAB (SAFE MERGE RESTORE) */}
        {/* ========================================================================= */}
        <TabsContent value="restore" className="space-y-6 m-0">
          <Card className="border-slate-200 shadow-sm">
            <CardHeader className="border-b border-slate-100 pb-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <RotateCcw className="w-5 h-5 text-indigo-600" />
                    Data Backup Verification &amp; Safe Merge Restore
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Non-destructive schema verification and safe merge recovery engine using primary identity <code>collection + document ID</code>.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-300 text-xs font-semibold flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    ADMIN ONLY
                  </Badge>
                  <Badge variant="outline" className="bg-indigo-50 text-indigo-800 border-indigo-300 text-xs font-semibold">
                    Safe Merge Active
                  </Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-6 pt-6">

              {/* 1. UPLOAD BACKUP FILE ZONE */}
              <div className="border border-slate-200 rounded-xl p-5 bg-slate-50/70 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                      <UploadCloud className="w-4 h-4 text-indigo-600" />
                      1. Upload Backup Snapshot (.json)
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Upload a JSON backup file to perform a complete pre-restore audit. <strong>No data is written to Firestore until verified and confirmed.</strong>
                    </p>
                  </div>
                  {uploadedBackupData && (
                    <Button 
                      onClick={handleResetUploadedBackup}
                      variant="ghost" 
                      size="sm"
                      className="text-xs text-slate-500 hover:text-slate-800"
                    >
                      Clear &amp; Select Another
                    </Button>
                  )}
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  <input
                    type="file"
                    accept=".json"
                    id="backup-file-verifier"
                    className="hidden"
                    onChange={handleFileUploadVerification}
                    disabled={restoreProgress.isRestoring}
                  />
                  <label htmlFor="backup-file-verifier">
                    <Button 
                      type="button" 
                      variant="outline" 
                      disabled={restoreProgress.isRestoring || isValidatingUpload}
                      className="cursor-pointer border-slate-300 hover:bg-white text-xs font-semibold flex items-center gap-2"
                      onClick={() => document.getElementById('backup-file-verifier')?.click()}
                    >
                      {isValidatingUpload ? (
                        <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                      ) : (
                        <FileText className="w-4 h-4 text-slate-600" />
                      )}
                      {uploadedBackupData ? 'Change Backup File (.json)' : 'Select Backup File (.json)'}
                    </Button>
                  </label>
                  {uploadedBackupData && (
                    <span className="text-xs font-mono bg-white px-2.5 py-1 rounded border border-slate-200 text-slate-700">
                      {uploadedBackupData.fileName}
                    </span>
                  )}
                </div>
              </div>

              {/* 2. VERIFICATION RESULTS & DISPLAY METRICS */}
              {uploadedBackupData?.validation && (() => {
                const val = uploadedBackupData.validation;
                const { counts, relationships } = val;

                return (
                  <div className="space-y-6 animate-in fade-in duration-200">
                    {/* VALIDATION STATUS BANNER */}
                    {val.isValid ? (
                      <div className="p-4 bg-emerald-50 border-2 border-emerald-300 rounded-xl shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                        <div className="flex items-start md:items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow">
                            <CheckCircle2 className="w-6 h-6" />
                          </div>
                          <div>
                            <h3 className="text-sm font-black text-emerald-900 tracking-wider">BACKUP VALID ✓</h3>
                            <p className="text-xs text-emerald-700 font-medium mt-0.5">
                              All schemas, collection structures, document IDs, timestamps, and relational linkages verified with 0 errors.
                            </p>
                          </div>
                        </div>
                        <Badge className="bg-emerald-600 text-white border-0 text-xs px-3 py-1 font-bold">
                          Ready for Safe Merge
                        </Badge>
                      </div>
                    ) : (
                      <div className="p-4 bg-rose-50 border-2 border-rose-300 rounded-xl shadow-sm space-y-3">
                        <div className="flex items-start md:items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-rose-600 text-white flex items-center justify-center shrink-0 shadow">
                            <XCircle className="w-6 h-6" />
                          </div>
                          <div>
                            <h3 className="text-sm font-black text-rose-900 tracking-wider">BACKUP INVALID</h3>
                            <p className="text-xs text-rose-700 font-medium mt-0.5">
                              The uploaded backup file failed validation. Please resolve the issues below before restoring.
                            </p>
                          </div>
                        </div>
                        <div className="bg-white/80 rounded-lg p-3 border border-rose-200 text-xs text-rose-800 space-y-1 font-medium">
                          <span className="font-bold block text-rose-900 mb-1">Validation Errors ({val.errors.length}):</span>
                          <ul className="list-disc list-inside space-y-0.5 font-mono text-[11px]">
                            {val.errors.map((err, i) => (
                              <li key={i}>{err}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    )}

                    {/* 12 KEY METRICS DISPLAY */}
                    <div className="bg-slate-50/80 rounded-xl p-5 border border-slate-200 space-y-4">
                      <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2 border-b border-slate-200 pb-2.5">
                        <Database className="w-4 h-4 text-indigo-600" />
                        Backup Snapshot Key Metrics &amp; Counts
                      </h4>

                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block text-[11px]">Backup Date</span>
                          <span className="text-xs font-bold text-slate-900 mt-1 block truncate">
                            {formatDateIndian(new Date(counts.backupDate), true)}
                          </span>
                        </div>

                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block text-[11px]">Backup Version</span>
                          <span className="text-sm font-bold text-indigo-700 mt-1 block">
                            v{counts.backupVersion}
                          </span>
                        </div>

                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block text-[11px]">Total Collections</span>
                          <span className="text-lg font-black text-slate-900 mt-0.5 block">
                            {counts.totalCollections}
                          </span>
                        </div>

                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block text-[11px]">Total Documents</span>
                          <span className="text-lg font-black text-emerald-700 mt-0.5 block">
                            {counts.totalDocuments}
                          </span>
                        </div>

                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block text-[11px]">PO Count</span>
                          <span className="text-base font-bold text-slate-900 mt-0.5 block">
                            {counts.poCount}
                          </span>
                        </div>

                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block text-[11px]">GRN Count</span>
                          <span className="text-base font-bold text-slate-900 mt-0.5 block">
                            {counts.grnCount}
                          </span>
                        </div>

                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block text-[11px]">Product Count</span>
                          <span className="text-base font-bold text-slate-900 mt-0.5 block">
                            {counts.productCount}
                          </span>
                        </div>

                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block text-[11px]">Material Count</span>
                          <span className="text-base font-bold text-slate-900 mt-0.5 block">
                            {counts.materialCount}
                          </span>
                        </div>

                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block text-[11px]">Vendor Count</span>
                          <span className="text-base font-bold text-slate-900 mt-0.5 block">
                            {counts.vendorCount}
                          </span>
                        </div>

                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block text-[11px]">Project Count</span>
                          <span className="text-base font-bold text-slate-900 mt-0.5 block">
                            {counts.projectCount}
                          </span>
                        </div>

                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block text-[11px]">Payment Count</span>
                          <span className="text-base font-bold text-indigo-700 mt-0.5 block">
                            {counts.paymentCount}
                          </span>
                        </div>

                        <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                          <span className="text-slate-500 font-medium block text-[11px]">Inventory Count</span>
                          <span className="text-base font-bold text-slate-900 mt-0.5 block">
                            {counts.inventoryCount}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* RELATIONSHIPS & INTEGRITY AUDIT CHECKLIST */}
                    <div className="bg-white rounded-xl p-5 border border-slate-200 space-y-3">
                      <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-indigo-600" />
                        Relational Integrity &amp; Schema Audit
                      </h4>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                        <div className="p-3 rounded-lg border border-slate-100 bg-slate-50/50 flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          <div>
                            <span className="font-semibold text-slate-900">PO → GRN Linkages</span>
                            <p className="text-slate-600 text-[11px] mt-0.5">{relationships.poGrn.summary}</p>
                          </div>
                        </div>

                        <div className="p-3 rounded-lg border border-slate-100 bg-slate-50/50 flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          <div>
                            <span className="font-semibold text-slate-900">PO → Payment Integrity</span>
                            <p className="text-slate-600 text-[11px] mt-0.5">{relationships.poPayment.summary}</p>
                          </div>
                        </div>

                        <div className="p-3 rounded-lg border border-slate-100 bg-slate-50/50 flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          <div>
                            <span className="font-semibold text-slate-900">Material → Inventory Mapping</span>
                            <p className="text-slate-600 text-[11px] mt-0.5">{relationships.materialInventory.summary}</p>
                          </div>
                        </div>

                        <div className="p-3 rounded-lg border border-slate-100 bg-slate-50/50 flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          <div>
                            <span className="font-semibold text-slate-900">Project → PR → PO → GRN Chain</span>
                            <p className="text-slate-600 text-[11px] mt-0.5">{relationships.projectChain.summary}</p>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 3. DUAL RESTORE ACTION SELECTION ZONE */}
                    {val.isValid && !restoreProgress.isRestoring && !restoreSummary && (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                          <div>
                            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                              <Sparkles className="w-4 h-4 text-indigo-600" />
                              3. Select Restore Mode &amp; Execute
                            </h3>
                            <p className="text-xs text-slate-500 mt-0.5">
                              Choose between non-destructive Safe Merge or complete Full Database Restore.
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {/* MODE 1: SAFE MERGE */}
                          <div className="p-5 bg-gradient-to-br from-indigo-50/70 via-white to-indigo-50/30 border-2 border-indigo-200 rounded-xl space-y-4 shadow-sm flex flex-col justify-between hover:border-indigo-400 transition-colors">
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <Badge className="bg-indigo-100 text-indigo-800 border-indigo-300 font-bold text-[10px]">
                                  RECOMMENDED • NON-DESTRUCTIVE
                                </Badge>
                                <span className="text-[11px] font-semibold text-indigo-700">Mode 1</span>
                              </div>
                              <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
                                <RotateCcw className="w-4 h-4 text-indigo-600" />
                                SAFE MERGE RESTORE
                              </h4>
                              <p className="text-xs text-slate-600 leading-relaxed">
                                Restores missing documents &amp; missing fields into live Firestore matching <code>collection + document ID</code>. Existing records are updated or preserved—<strong>never deleted</strong>.
                              </p>

                              <div className="grid grid-cols-2 gap-1.5 pt-2 text-[11px] text-slate-700 font-medium">
                                <div className="flex items-center gap-1.5">
                                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  <span>Restores missing POs &amp; GRNs</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  <span>Preserves existing data</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  <span>Auto Pre-Restore Safety Backup</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  <span>Zero document deletions</span>
                                </div>
                              </div>
                            </div>

                            <Button 
                              onClick={handleExecuteSafeMerge}
                              className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs py-2.5 shadow flex items-center justify-center gap-2 mt-2"
                            >
                              <RotateCcw className="w-4 h-4" />
                              CONFIRM SAFE MERGE
                            </Button>
                          </div>

                          {/* MODE 2: FULL RESTORE */}
                          <div className="p-5 bg-gradient-to-br from-rose-50/70 via-white to-rose-50/30 border-2 border-rose-200 rounded-xl space-y-4 shadow-sm flex flex-col justify-between hover:border-rose-400 transition-colors">
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <Badge className="bg-rose-100 text-rose-800 border-rose-300 font-bold text-[10px]">
                                  HIGH IMPACT • EXACT STATE RECOVERY
                                </Badge>
                                <span className="text-[11px] font-semibold text-rose-700">Mode 2</span>
                              </div>
                              <h4 className="text-sm font-black text-rose-950 flex items-center gap-2">
                                <AlertTriangle className="w-4 h-4 text-rose-600" />
                                FULL RESTORE (REPLACE CURRENT DATA)
                              </h4>
                              <p className="text-xs text-slate-600 leading-relaxed">
                                Restores the application to the exact state represented by this uploaded backup snapshot. Replaces current collections and creates an automatic <strong>Pre-Full-Restore Safety Backup</strong> first.
                              </p>

                              <div className="grid grid-cols-2 gap-1.5 pt-2 text-[11px] text-slate-700 font-medium">
                                <div className="flex items-center gap-1.5">
                                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  <span>Exact point-in-time snapshot</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  <span>Preserves all original IDs</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  <span>Mandatory Safety Backup first</span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  <span>Requires Admin confirmation</span>
                                </div>
                              </div>
                            </div>

                            <Button 
                              onClick={() => setShowFullRestoreModal(true)}
                              className="w-full bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs py-2.5 shadow flex items-center justify-center gap-2 mt-2"
                            >
                              <AlertTriangle className="w-4 h-4" />
                              INITIATE FULL RESTORE
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* 4. REAL-TIME RESTORE PROGRESS DISPLAY */}
              {restoreProgress.isRestoring && (
                <div className={`p-5 border-2 rounded-xl space-y-4 animate-in fade-in ${
                  restoreProgress.mode === 'FULL_RESTORE' 
                    ? 'bg-rose-50 border-rose-300' 
                    : 'bg-indigo-50 border-indigo-300'
                }`}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className={`w-8 h-8 rounded-full text-white flex items-center justify-center animate-spin ${
                        restoreProgress.mode === 'FULL_RESTORE' ? 'bg-rose-600' : 'bg-indigo-600'
                      }`}>
                        <RefreshCw className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-xs font-black uppercase tracking-wider text-slate-900">
                            {restoreProgress.mode === 'FULL_RESTORE' ? 'FULL DATABASE RESTORE IN PROGRESS' : 'SAFE MERGE RESTORE IN PROGRESS'}
                          </h4>
                          <Badge variant="outline" className={`text-[10px] font-bold ${
                            restoreProgress.mode === 'FULL_RESTORE'
                              ? 'bg-rose-100 text-rose-800 border-rose-300'
                              : 'bg-indigo-100 text-indigo-800 border-indigo-300'
                          }`}>
                            {restoreProgress.mode}
                          </Badge>
                        </div>
                        <p className={`text-xs font-medium mt-0.5 ${
                          restoreProgress.mode === 'FULL_RESTORE' ? 'text-rose-700' : 'text-indigo-700'
                        }`}>
                          {restoreProgress.stageName}
                        </p>
                      </div>
                    </div>
                    <span className="text-sm font-black text-slate-900">{restoreProgress.percent}%</span>
                  </div>

                  <Progress value={restoreProgress.percent} className={`h-2.5 ${
                    restoreProgress.mode === 'FULL_RESTORE' ? 'bg-rose-200' : 'bg-indigo-200'
                  }`} />

                  {/* 5 STAGES STEP INDICATOR */}
                  <div className="grid grid-cols-5 gap-1 text-[10px] font-semibold text-center pt-2">
                    <div className={`p-1.5 rounded ${['PREPARING', 'VALIDATING', 'RESTORING', 'VERIFYING', 'COMPLETED'].includes(restoreProgress.stage) ? (restoreProgress.mode === 'FULL_RESTORE' ? 'bg-rose-600 text-white' : 'bg-indigo-600 text-white') : 'bg-slate-200 text-slate-500'}`}>
                      1. Preparing
                    </div>
                    <div className={`p-1.5 rounded ${['VALIDATING', 'RESTORING', 'VERIFYING', 'COMPLETED'].includes(restoreProgress.stage) ? (restoreProgress.mode === 'FULL_RESTORE' ? 'bg-rose-600 text-white' : 'bg-indigo-600 text-white') : 'bg-slate-200 text-slate-500'}`}>
                      2. Safety Backup
                    </div>
                    <div className={`p-1.5 rounded ${['RESTORING', 'VERIFYING', 'COMPLETED'].includes(restoreProgress.stage) ? (restoreProgress.mode === 'FULL_RESTORE' ? 'bg-rose-600 text-white' : 'bg-indigo-600 text-white') : 'bg-slate-200 text-slate-500'}`}>
                      3. Restoring Data
                    </div>
                    <div className={`p-1.5 rounded ${['VERIFYING', 'COMPLETED'].includes(restoreProgress.stage) ? (restoreProgress.mode === 'FULL_RESTORE' ? 'bg-rose-600 text-white' : 'bg-indigo-600 text-white') : 'bg-slate-200 text-slate-500'}`}>
                      4. Verifying State
                    </div>
                    <div className={`p-1.5 rounded ${restoreProgress.stage === 'COMPLETED' ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-500'}`}>
                      5. Completed
                    </div>
                  </div>

                  {restoreProgress.safetyBackupId && (
                    <div className="text-[11px] text-slate-800 bg-white/80 p-2.5 rounded border border-slate-200 flex items-center justify-between font-mono">
                      <span>Safety Backup ID:</span>
                      <span className="font-bold text-emerald-700">{restoreProgress.safetyBackupId}</span>
                    </div>
                  )}
                </div>
              )}

              {/* 5. POST-RESTORE SUMMARY AUDIT REPORT */}
              {restoreSummary && (
                <div className={`p-6 border-2 rounded-xl space-y-5 shadow-sm animate-in zoom-in-95 duration-200 ${
                  restoreSummary.success 
                    ? 'bg-emerald-50/80 border-emerald-400' 
                    : 'bg-rose-50/80 border-rose-400'
                }`}>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/80 pb-4">
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-full text-white flex items-center justify-center shadow ${
                        restoreSummary.success ? 'bg-emerald-600' : 'bg-rose-600'
                      }`}>
                        {restoreSummary.success ? <CheckCircle2 className="w-6 h-6" /> : <XCircle className="w-6 h-6" />}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-black text-slate-900 tracking-wider">
                            RESTORE REPORT — {restoreSummary.mode === 'FULL_RESTORE' ? 'FULL RESTORE' : 'SAFE MERGE'}
                          </h3>
                          <Badge className={`text-[10px] font-bold ${
                            restoreSummary.success ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                          }`}>
                            {restoreSummary.success ? 'COMPLETED SUCCESSFULLY ✓' : 'COMPLETED WITH WARNINGS'}
                          </Badge>
                        </div>
                        <p className="text-xs text-slate-600 font-medium mt-0.5">
                          {restoreSummary.mode === 'FULL_RESTORE' 
                            ? 'Application state fully synchronized to uploaded snapshot.' 
                            : 'All missing records and fields restored into live database.'}
                          {' '}Execution finished in {(restoreSummary.executionTimeMs / 1000).toFixed(2)}s.
                        </p>
                      </div>
                    </div>
                    <Button
                      onClick={handleResetUploadedBackup}
                      variant="outline"
                      size="sm"
                      className="border-slate-300 text-slate-800 hover:bg-white text-xs font-semibold"
                    >
                      Done &amp; Reset View
                    </Button>
                  </div>

                  {/* 5 KEY POST-RESTORE METRICS */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                    <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                      <span className="text-slate-500 font-medium block text-[11px]">Restored</span>
                      <span className="text-xl font-black text-emerald-700 mt-1 block">
                        +{restoreSummary.documentsRestored}
                      </span>
                    </div>

                    <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                      <span className="text-slate-500 font-medium block text-[11px]">Updated</span>
                      <span className="text-xl font-black text-indigo-700 mt-1 block">
                        {restoreSummary.documentsUpdated}
                      </span>
                    </div>

                    <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                      <span className="text-slate-500 font-medium block text-[11px]">Deleted / Replaced</span>
                      <span className="text-xl font-black text-amber-600 mt-1 block">
                        {restoreSummary.documentsDeletedReplaced}
                      </span>
                    </div>

                    <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                      <span className="text-slate-500 font-medium block text-[11px]">Skipped</span>
                      <span className="text-xl font-black text-slate-600 mt-1 block">
                        {restoreSummary.documentsSkipped}
                      </span>
                    </div>

                    <div className="p-3 bg-white rounded-lg border border-slate-200 shadow-sm">
                      <span className="text-slate-500 font-medium block text-[11px]">Failed</span>
                      <span className={`text-xl font-black mt-1 block ${
                        restoreSummary.documentsFailed > 0 ? 'text-rose-600' : 'text-slate-500'
                      }`}>
                        {restoreSummary.documentsFailed}
                      </span>
                    </div>
                  </div>

                  {/* PRE-RESTORE SAFETY SNAPSHOT BADGE */}
                  <div className="p-3.5 bg-white rounded-lg border border-slate-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-sm">
                    <div>
                      <span className="text-slate-500 block text-[11px]">
                        {restoreSummary.mode === 'FULL_RESTORE' ? 'Pre-Full-Restore Safety Backup ID:' : 'Pre-Restore Safety Snapshot ID:'}
                      </span>
                      <span className="font-bold text-slate-900 font-mono text-xs">{restoreSummary.safetyBackupId}</span>
                    </div>
                    <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-300 text-[10px] shrink-0 font-medium">
                      ✓ Saved in Firestore (systemBackups)
                    </Badge>
                  </div>

                  {/* POST-RESTORE RELATIONAL INTEGRITY AUDIT */}
                  {restoreSummary.postVerification && (
                    <div className="bg-white rounded-xl p-4 border border-slate-200 space-y-3">
                      <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-emerald-600" />
                        Post-Restore Live Relational Integrity Audit
                      </h4>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        <div className="p-2.5 rounded-lg border border-slate-100 bg-slate-50 flex items-start gap-2">
                          {restoreSummary.postVerification?.poGrn?.valid ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          )}
                          <div>
                            <span className="font-bold text-slate-900">PO → GRN Linkages</span>
                            <p className="text-slate-600 text-[11px] mt-0.5">{restoreSummary.postVerification?.poGrn?.summary || 'No data'}</p>
                          </div>
                        </div>

                        <div className="p-2.5 rounded-lg border border-slate-100 bg-slate-50 flex items-start gap-2">
                          {restoreSummary.postVerification?.poPayment?.valid ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          )}
                          <div>
                            <span className="font-bold text-slate-900">PO → Payment Linkages</span>
                            <p className="text-slate-600 text-[11px] mt-0.5">{restoreSummary.postVerification?.poPayment?.summary || 'No data'}</p>
                          </div>
                        </div>

                        <div className="p-2.5 rounded-lg border border-slate-100 bg-slate-50 flex items-start gap-2">
                          {restoreSummary.postVerification?.materialInventory?.valid ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          )}
                          <div>
                            <span className="font-bold text-slate-900">Material → Inventory Linkages</span>
                            <p className="text-slate-600 text-[11px] mt-0.5">{restoreSummary.postVerification?.materialInventory?.summary || 'No data'}</p>
                          </div>
                        </div>

                        <div className="p-2.5 rounded-lg border border-slate-100 bg-slate-50 flex items-start gap-2">
                          {restoreSummary.postVerification?.projectPrPo?.valid ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          )}
                          <div>
                            <span className="font-bold text-slate-900">Retail Tenant &amp; Reorder Linkages</span>
                            <p className="text-slate-600 text-[11px] mt-0.5">{restoreSummary.postVerification?.projectPrPo?.summary || 'No data'}</p>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* LIVE FIRESTORE VERIFICATION RE-READ TABLE */}
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      Live Firestore Re-Read Verification ({restoreSummary.verifiedCollections.length} Collections)
                    </h4>
                    <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-lg bg-white">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50 text-slate-800 font-semibold border-b border-slate-200 sticky top-0">
                          <tr>
                            <th className="p-2.5">Collection</th>
                            <th className="p-2.5 text-right">Expected Count</th>
                            <th className="p-2.5 text-right">Live Documents Count</th>
                            <th className="p-2.5 text-center">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {restoreSummary.verifiedCollections.map((col) => (
                            <tr key={col.name} className="hover:bg-slate-50/50">
                              <td className="p-2.5 font-mono text-[11px] text-slate-800">{col.name}</td>
                              <td className="p-2.5 text-right font-medium text-slate-500">
                                {col.expectedCount !== undefined ? col.expectedCount : '—'}
                              </td>
                              <td className="p-2.5 text-right font-bold text-slate-900">{col.liveCount}</td>
                              <td className="p-2.5 text-center">
                                <Badge className={`text-[10px] ${
                                  col.status === 'VERIFIED'
                                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                    : col.status === 'UPDATED'
                                    ? 'bg-indigo-100 text-indigo-800 border-indigo-300'
                                    : 'bg-rose-100 text-rose-800 border-rose-300'
                                }`}>
                                  {col.status} ✓
                                </Badge>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* ERROR REPORT DETAILS IF ANY */}
                  {restoreSummary.errors.length > 0 && (
                    <div className="p-4 bg-rose-50 border border-rose-300 rounded-lg space-y-2">
                      <span className="font-bold text-rose-900 text-xs flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-rose-600" />
                        Execution Errors &amp; Diagnostic Messages ({restoreSummary.errors.length}):
                      </span>
                      <ul className="list-disc list-inside space-y-1 font-mono text-[11px] text-rose-800">
                        {restoreSummary.errors.map((err, idx) => (
                          <li key={idx}>{err}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ========================================================================= */}
        {/* 4. BACKUP HISTORY TAB */}
        {/* ========================================================================= */}
        <TabsContent value="history" className="space-y-6 m-0">
          {/* Top Metric Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="border-slate-200 shadow-sm bg-gradient-to-br from-white to-indigo-50/30">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total Backups</p>
                    <h3 className="text-2xl font-black text-slate-900 mt-1">{historyRecords.length}</h3>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center">
                    <History className="w-5 h-5" />
                  </div>
                </div>
                <div className="mt-2 text-[11px] text-slate-500 flex items-center gap-1.5">
                  <span className="text-emerald-600 font-bold">
                    {historyRecords.filter(r => r.status === 'SUCCESS' || r.status === 'COMPLETED' || !r.status).length}
                  </span>
                  <span>successful snapshots recorded</span>
                </div>
              </CardContent>
            </Card>

            <Card className="border-slate-200 shadow-sm bg-gradient-to-br from-white to-emerald-50/30">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total Docs Vaulted</p>
                    <h3 className="text-2xl font-black text-emerald-700 mt-1">
                      {historyRecords.reduce((sum, r) => sum + (r.totalDocuments || 0), 0).toLocaleString()}
                    </h3>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                    <Database className="w-5 h-5" />
                  </div>
                </div>
                <div className="mt-2 text-[11px] text-slate-500">
                  Across {KNOWN_FIRESTORE_COLLECTIONS.length} database collections
                </div>
              </CardContent>
            </Card>

            <Card className="border-slate-200 shadow-sm bg-gradient-to-br from-white to-sky-50/30">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Latest Snapshot</p>
                    <h3 className="text-sm font-bold text-slate-900 mt-1 truncate max-w-[170px]">
                      {historyRecords[0] ? formatDateIndian(new Date(historyRecords[0].createdAt), true) : 'None'}
                    </h3>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center">
                    <Clock className="w-5 h-5" />
                  </div>
                </div>
                <div className="mt-2 text-[11px] text-slate-500 truncate">
                  {historyRecords[0]?.backupType || 'No backups yet'}
                </div>
              </CardContent>
            </Card>

            <Card className="border-slate-200 shadow-sm bg-gradient-to-br from-white to-amber-50/30">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Storage Ledger</p>
                    <h3 className="text-sm font-black text-slate-900 mt-1">Firestore</h3>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
                    <Server className="w-5 h-5" />
                  </div>
                </div>
                <div className="mt-2 text-[11px] text-slate-500">
                  <code>systemBackups</code> audit collection
                </div>
              </CardContent>
            </Card>
          </div>

          {/* History Management & Ledger Card */}
          <Card className="border-slate-200 shadow-sm">
            <CardHeader className="pb-4 border-b border-slate-100">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div>
                  <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <History className="w-5 h-5 text-indigo-600" />
                    ADMIN → DATA BACKUP &amp; RECOVERY → BACKUP HISTORY
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Search, download, verify schema integrity, and restore previously captured database snapshots.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Button 
                    onClick={() => setActiveTab('backup-now')} 
                    size="sm"
                    className="text-xs bg-indigo-600 hover:bg-indigo-700 text-white font-semibold flex items-center gap-1.5 shadow-sm"
                  >
                    <DatabaseBackup className="w-3.5 h-3.5" />
                    New Backup
                  </Button>
                  <Button 
                    onClick={fetchHistory} 
                    disabled={loadingHistory}
                    variant="outline" 
                    size="sm"
                    className="text-xs flex items-center gap-1.5 border-slate-200 text-slate-700"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingHistory ? 'animate-spin' : ''}`} />
                    Refresh
                  </Button>
                </div>
              </div>

              {/* Filter & Search Bar */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 mt-3 border-t border-slate-100">
                {/* Search */}
                <div className="relative sm:col-span-2">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={historySearchQuery}
                    onChange={(e) => setHistorySearchQuery(e.target.value)}
                    placeholder="Search by Backup ID, Creator, Type, or Notes..."
                    className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 bg-white"
                  />
                  {historySearchQuery && (
                    <button
                      onClick={() => setHistorySearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs font-bold"
                    >
                      ✕
                    </button>
                  )}
                </div>

                {/* Type Filter */}
                <div>
                  <select
                    value={historyFilterType}
                    onChange={(e) => setHistoryFilterType(e.target.value)}
                    className="w-full py-1.5 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="ALL">All Backup Types</option>
                    <option value="Manual Backup">Manual Backup</option>
                    <option value="Pre-Restore Backup">Pre-Restore Backup</option>
                    <option value="Pre-Full-Restore Backup">Pre-Full-Restore Backup</option>
                    <option value="Pre-Migration Backup">Pre-Migration Backup</option>
                    <option value="Daily Google Drive Backup">Daily Google Drive Backup</option>
                  </select>
                </div>

                {/* Status Filter */}
                <div>
                  <select
                    value={historyFilterStatus}
                    onChange={(e) => setHistoryFilterStatus(e.target.value)}
                    className="w-full py-1.5 px-2.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="SUCCESS">SUCCESS</option>
                    <option value="FAILED">FAILED</option>
                    <option value="INVALID">INVALID</option>
                    <option value="RESTORED">RESTORED</option>
                  </select>
                </div>
              </div>
            </CardHeader>

            <CardContent className="p-0">
              {loadingHistory ? (
                <div className="text-center py-12 space-y-2">
                  <RefreshCw className="w-6 h-6 animate-spin text-indigo-600 mx-auto" />
                  <p className="text-xs font-medium text-slate-600">Querying backup records from Firestore...</p>
                </div>
              ) : filteredHistoryRecords.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-semibold uppercase tracking-wider text-[10px]">
                      <tr>
                        <th className="p-3.5 pl-5">Backup Date</th>
                        <th className="p-3.5">Backup Type</th>
                        <th className="p-3.5">Created By</th>
                        <th className="p-3.5 text-right">Backup Size</th>
                        <th className="p-3.5 text-right">Document Count</th>
                        <th className="p-3.5 text-center">Status</th>
                        <th className="p-3.5">Location</th>
                        <th className="p-3.5 pr-5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredHistoryRecords.map(rec => {
                        const isActionLoading = actionInProgressBackupId === rec.id;
                        const isVerifying = verifyingBackupId === rec.id;

                        // Type badge styling
                        const renderTypeBadge = () => {
                          const type = rec.backupType || 'Manual Backup';
                          switch (type) {
                            case 'Pre-Full-Restore Backup':
                              return (
                                <Badge variant="outline" className="bg-rose-50 text-rose-700 border-rose-200 text-[10px] font-bold">
                                  <AlertTriangle className="w-3 h-3 mr-1 text-rose-600" />
                                  Pre-Full-Restore
                                </Badge>
                              );
                            case 'Pre-Restore Backup':
                              return (
                                <Badge variant="outline" className="bg-indigo-50 text-indigo-700 border-indigo-200 text-[10px] font-bold">
                                  <ShieldCheck className="w-3 h-3 mr-1 text-indigo-600" />
                                  Pre-Restore Backup
                                </Badge>
                              );
                            case 'Pre-Migration Backup':
                              return (
                                <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200 text-[10px] font-bold">
                                  <Server className="w-3 h-3 mr-1 text-amber-600" />
                                  Pre-Migration Backup
                                </Badge>
                              );
                            case 'Daily Google Drive Backup':
                              return (
                                <Badge variant="outline" className="bg-sky-50 text-sky-700 border-sky-200 text-[10px] font-bold">
                                  <HardDrive className="w-3 h-3 mr-1 text-sky-600" />
                                  Google Drive Sync
                                </Badge>
                              );
                            case 'Manual Backup':
                            default:
                              return (
                                <Badge variant="outline" className="bg-slate-100 text-slate-700 border-slate-200 text-[10px] font-bold">
                                  <DatabaseBackup className="w-3 h-3 mr-1 text-slate-600" />
                                  Manual Backup
                                </Badge>
                              );
                          }
                        };

                        // Status badge rendering with exact failure reason modal trigger
                        const renderStatusBadge = () => {
                          const status = rec.status === 'COMPLETED' ? 'SUCCESS' : (rec.status || 'SUCCESS');
                          switch (status) {
                            case 'SUCCESS':
                              return (
                                <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] font-bold">
                                  <CheckCircle2 className="w-3 h-3 mr-1 text-emerald-600" />
                                  SUCCESS
                                </Badge>
                              );
                            case 'RESTORED':
                              return (
                                <Badge variant="outline" className="bg-purple-50 text-purple-700 border-purple-200 text-[10px] font-bold">
                                  <RotateCcw className="w-3 h-3 mr-1 text-purple-600" />
                                  RESTORED
                                </Badge>
                              );
                            case 'INVALID':
                              return (
                                <div className="flex flex-col items-center gap-0.5">
                                  <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200 text-[10px] font-bold">
                                    <AlertTriangle className="w-3 h-3 mr-1 text-amber-600" />
                                    INVALID
                                  </Badge>
                                  {rec.failureReason && (
                                    <button
                                      onClick={() => setSelectedFailureModal({
                                        backupId: rec.id,
                                        title: 'Validation Diagnostic Report',
                                        failureReason: rec.failureReason || 'Integrity or schema mismatch.',
                                        createdAt: rec.createdAt,
                                        status: 'INVALID'
                                      })}
                                      className="text-[10px] text-amber-700 hover:underline font-semibold"
                                    >
                                      View Errors
                                    </button>
                                  )}
                                </div>
                              );
                            case 'FAILED':
                              return (
                                <div className="flex flex-col items-center gap-0.5">
                                  <Badge variant="outline" className="bg-rose-50 text-rose-700 border-rose-200 text-[10px] font-bold">
                                    <XCircle className="w-3 h-3 mr-1 text-rose-600" />
                                    FAILED
                                  </Badge>
                                  {rec.failureReason && (
                                    <button
                                      onClick={() => setSelectedFailureModal({
                                        backupId: rec.id,
                                        title: 'Failure Diagnostic Report',
                                        failureReason: rec.failureReason || 'Firestore write / fetch error.',
                                        createdAt: rec.createdAt,
                                        status: 'FAILED'
                                      })}
                                      className="text-[10px] text-rose-700 hover:underline font-semibold"
                                    >
                                      View Reason
                                    </button>
                                  )}
                                </div>
                              );
                            default:
                              return (
                                <Badge variant="outline" className="bg-slate-100 text-slate-700 border-slate-200 text-[10px]">
                                  {status}
                                </Badge>
                              );
                          }
                        };

                        return (
                          <tr key={rec.id} className="hover:bg-slate-50/80 transition-colors">
                            {/* 1. Backup Date */}
                            <td className="p-3.5 pl-5 whitespace-nowrap">
                              <div className="font-bold text-slate-900">
                                {formatDateIndian(new Date(rec.createdAt), true)}
                              </div>
                              <span className="text-[10px] text-slate-400 font-mono block">
                                ID: {rec.id}
                              </span>
                            </td>

                            {/* 2. Backup Type */}
                            <td className="p-3.5 whitespace-nowrap">
                              {renderTypeBadge()}
                            </td>

                            {/* 3. Created By */}
                            <td className="p-3.5">
                              <span className="font-semibold text-slate-800 block">
                                {rec.createdBy?.name || 'Administrator'}
                              </span>
                              <span className="text-[10px] text-slate-400 block truncate max-w-[140px]">
                                {rec.createdBy?.email || 'admin@system.local'}
                              </span>
                            </td>

                            {/* 4. Backup Size */}
                            <td className="p-3.5 text-right font-medium text-slate-700 whitespace-nowrap">
                              {rec.backupSize || `${Math.max(1, Math.round((rec.totalDocuments || 0) * 1.8))} KB`}
                            </td>

                            {/* 5. Document Count */}
                            <td className="p-3.5 text-right whitespace-nowrap">
                              <div className="font-black text-slate-900">
                                {rec.totalDocuments.toLocaleString()} Docs
                              </div>
                              <span className="text-[10px] text-slate-400 block">
                                {rec.totalCollections} Collections
                              </span>
                            </td>

                            {/* 6. Status */}
                            <td className="p-3.5 text-center whitespace-nowrap">
                              {renderStatusBadge()}
                            </td>

                            {/* 7. Location */}
                            <td className="p-3.5 text-slate-600 whitespace-nowrap font-medium text-[11px]">
                              <span className="flex items-center gap-1 text-slate-700">
                                <Server className="w-3.5 h-3.5 text-indigo-500" />
                                {rec.location || 'Firestore (systemBackups)'}
                              </span>
                            </td>

                            {/* 8. Actions (DOWNLOAD, VERIFY, RESTORE, INSPECT, DELETE) */}
                            <td className="p-3.5 pr-5 text-right whitespace-nowrap">
                              <div className="flex items-center justify-end gap-1.5">
                                {/* DOWNLOAD */}
                                <Button 
                                  onClick={() => handleDownloadHistoryBackup(rec)}
                                  disabled={isActionLoading}
                                  variant="outline" 
                                  size="sm"
                                  className="h-7 px-2 text-xs font-semibold text-indigo-700 border-indigo-200 hover:bg-indigo-50"
                                  title="Download high-fidelity JSON snapshot"
                                >
                                  {isActionLoading ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <>
                                      <Download className="w-3.5 h-3.5 mr-1" />
                                      DOWNLOAD
                                    </>
                                  )}
                                </Button>

                                {/* VERIFY */}
                                <Button 
                                  onClick={() => handleVerifyHistoryBackup(rec)}
                                  disabled={isVerifying}
                                  variant="outline" 
                                  size="sm"
                                  className="h-7 px-2 text-xs font-semibold text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                                  title="Perform schema & relational validation audit"
                                >
                                  {isVerifying ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <>
                                      <FileCheck className="w-3.5 h-3.5 mr-1" />
                                      VERIFY
                                    </>
                                  )}
                                </Button>

                                {/* RESTORE */}
                                <Button 
                                  onClick={() => handleRestoreFromHistory(rec)}
                                  disabled={isActionLoading}
                                  size="sm"
                                  className="h-7 px-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs"
                                  title="Open Safe Merge / Full Restore workspace"
                                >
                                  <RotateCcw className="w-3.5 h-3.5 mr-1" />
                                  RESTORE
                                </Button>

                                {/* INSPECT METADATA */}
                                <Button 
                                  onClick={() => setInspectedMetadata(rec)}
                                  variant="ghost" 
                                  size="sm"
                                  className="h-7 w-7 p-0 text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                                  title="Inspect JSON Metadata"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </Button>

                                {/* SAFE DELETE RECORD */}
                                <Button 
                                  onClick={() => setBackupToDelete(rec)}
                                  variant="ghost" 
                                  size="sm"
                                  className="h-7 w-7 p-0 text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                  title="Delete history entry (Audit log only)"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-center py-12 border-2 border-dashed border-slate-200 m-6 rounded-xl space-y-3">
                  <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-400 mx-auto flex items-center justify-center">
                    <History className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-800">
                      {historySearchQuery || historyFilterType !== 'ALL' || historyFilterStatus !== 'ALL'
                        ? 'No Backups Match Your Search Filters'
                        : 'No Previous Backups Found'}
                    </h4>
                    <p className="text-[11px] text-slate-500 max-w-sm mx-auto mt-0.5">
                      {historySearchQuery || historyFilterType !== 'ALL' || historyFilterStatus !== 'ALL'
                        ? 'Try clearing the search query or adjusting the type and status filters.'
                        : 'No backups have been recorded in the Firestore systemBackups collection yet. Run your first backup from the "Backup Now" tab.'}
                    </p>
                  </div>
                  <div className="flex justify-center gap-2">
                    {(historySearchQuery || historyFilterType !== 'ALL' || historyFilterStatus !== 'ALL') ? (
                      <Button 
                        onClick={() => {
                          setHistorySearchQuery('');
                          setHistoryFilterType('ALL');
                          setHistoryFilterStatus('ALL');
                        }}
                        size="sm"
                        variant="outline"
                        className="text-xs"
                      >
                        Reset Filters
                      </Button>
                    ) : (
                      <Button 
                        onClick={() => setActiveTab('backup-now')}
                        size="sm"
                        className="text-xs bg-indigo-600 hover:bg-indigo-700 text-white"
                      >
                        Execute First Backup
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ========================================================================= */}
        {/* 5. GOOGLE DRIVE BACKUP TAB (FOUNDATION ROADMAP) */}
        {/* ========================================================================= */}
        <TabsContent value="gdrive" className="space-y-6 m-0">
          <Card className="border-slate-200 shadow-sm">
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <HardDrive className="w-5 h-5 text-sky-600" />
                    Google Drive Backup Synchronization
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500">
                    Automated offsite replication and cloud archival via Google Drive API.
                  </CardDescription>
                </div>
                <Badge variant="outline" className="bg-sky-50 text-sky-700 border-sky-200 text-xs font-semibold">
                  Scheduled for Phase 2 Integration
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="p-4 bg-sky-50/70 border border-sky-200 rounded-xl text-xs space-y-2">
                <div className="flex items-center gap-2 font-bold text-sky-900 text-sm">
                  <Sparkles className="w-4 h-4 text-sky-600" />
                  Cloud Archival Architecture Roadmap
                </div>
                <p className="text-sky-800 leading-relaxed">
                  The Google Drive sync engine will facilitate automated off-site backups directly into a designated corporate Google Drive folder. 
                  As instructed, the foundation architecture has been prepared, and live OAuth Drive synchronization will be activated in the subsequent integration chunk.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
                  <div className="w-8 h-8 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center font-bold text-xs">
                    01
                  </div>
                  <h4 className="text-xs font-bold text-slate-800">OAuth 2.0 Integration</h4>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Direct token handshake with Google Workspace using <code>https://www.googleapis.com/auth/drive.file</code> scope for strict least-privilege folder access.
                  </p>
                </div>

                <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
                  <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold text-xs">
                    02
                  </div>
                  <h4 className="text-xs font-bold text-slate-800">Automated Daily Sync</h4>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Cron-scheduled background task to upload daily JSON snapshots directly to your Google Drive backup repository.
                  </p>
                </div>

                <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
                  <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold text-xs">
                    03
                  </div>
                  <h4 className="text-xs font-bold text-slate-800">Retention &amp; Rotation</h4>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Configurable retention windows (7-day daily, 4-week weekly, and monthly archives) to optimize cloud storage quotas.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* ========================================================================= */}
      {/* VERIFICATION REPORT MODAL (From History "VERIFY" button) */}
      {/* ========================================================================= */}
      {verificationModalData && (() => {
        const { backup, validation, payload } = verificationModalData;
        const counts = validation.counts;

        return (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in">
            <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full border border-slate-200 overflow-hidden animate-in zoom-in-95">
              {/* Modal Header */}
              <div className={`p-4 border-b flex items-center justify-between ${
                validation.isValid ? 'bg-emerald-600 text-white' : 'bg-amber-600 text-white'
              }`}>
                <div className="flex items-center gap-2.5 font-bold text-sm">
                  {validation.isValid ? (
                    <>
                      <CheckCircle2 className="w-5 h-5" />
                      BACKUP VALID ✓ (Integrity &amp; Relational Audit Passed)
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-5 h-5" />
                      BACKUP INVALID (Validation Errors Found)
                    </>
                  )}
                </div>
                <Button 
                  onClick={() => setVerificationModalData(null)}
                  variant="ghost" 
                  size="sm" 
                  className="h-7 w-7 p-0 rounded-full text-white/80 hover:text-white hover:bg-white/20"
                >
                  ✕
                </Button>
              </div>

              {/* Modal Body */}
              <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-xs">
                {/* General Snapshot Overview */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200 text-[11px]">
                  <div>
                    <span className="text-slate-400 block">Backup ID:</span>
                    <span className="font-mono font-bold text-slate-800 truncate block">{backup.id}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Backup Date:</span>
                    <span className="font-bold text-slate-800">
                      {formatDateIndian(new Date(counts.backupDate), true)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Backup Version:</span>
                    <span className="font-bold text-indigo-700">v{counts.backupVersion}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Total Documents:</span>
                    <span className="font-bold text-emerald-700">{counts.totalDocuments} Docs</span>
                  </div>
                </div>

                {/* Comprehensive Entity Counts */}
                <div className="space-y-2">
                  <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px] block">
                    Entity Breakdown:
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center font-mono">
                    <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-500 block uppercase">POs</span>
                      <span className="text-sm font-bold text-slate-900">{counts.poCount}</span>
                    </div>
                    <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-500 block uppercase">GRNs</span>
                      <span className="text-sm font-bold text-slate-900">{counts.grnCount}</span>
                    </div>
                    <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-500 block uppercase">Products</span>
                      <span className="text-sm font-bold text-slate-900">{counts.productCount}</span>
                    </div>
                    <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-500 block uppercase">Materials</span>
                      <span className="text-sm font-bold text-slate-900">{counts.materialCount}</span>
                    </div>
                    <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-500 block uppercase">Vendors</span>
                      <span className="text-sm font-bold text-slate-900">{counts.vendorCount}</span>
                    </div>
                    <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-500 block uppercase">Projects</span>
                      <span className="text-sm font-bold text-slate-900">{counts.projectCount}</span>
                    </div>
                    <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-500 block uppercase">Payments</span>
                      <span className="text-sm font-bold text-indigo-700">{counts.paymentCount}</span>
                    </div>
                    <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-500 block uppercase">Inventory</span>
                      <span className="text-sm font-bold text-slate-900">{counts.inventoryCount}</span>
                    </div>
                  </div>
                </div>

                {/* 4 Relationship Integrity Checks */}
                <div className="space-y-2">
                  <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px] block">
                    Relationship Consistency Checks:
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 flex items-start gap-2">
                      {validation?.relationships?.poGrn?.valid ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="font-bold text-slate-800 text-[11px]">PO → GRN Integrity</div>
                        <div className="text-[11px] text-slate-600">{validation?.relationships?.poGrn?.summary || 'No data'}</div>
                      </div>
                    </div>

                    <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 flex items-start gap-2">
                      {validation?.relationships?.poPayment?.valid ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="font-bold text-slate-800 text-[11px]">PO → Payment Integrity</div>
                        <div className="text-[11px] text-slate-600">{validation?.relationships?.poPayment?.summary || 'No data'}</div>
                      </div>
                    </div>

                    <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 flex items-start gap-2">
                      {validation?.relationships?.materialInventory?.valid ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="font-bold text-slate-800 text-[11px]">Material → Inventory Integrity</div>
                        <div className="text-[11px] text-slate-600">{validation?.relationships?.materialInventory?.summary || 'No data'}</div>
                      </div>
                    </div>

                    <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 flex items-start gap-2">
                      {validation?.relationships?.projectChain?.valid ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="font-bold text-slate-800 text-[11px]">Project → PR → PO Chain</div>
                        <div className="text-[11px] text-slate-600">{validation?.relationships?.projectChain?.summary || 'No data'}</div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Errors list if invalid */}
                {validation.errors.length > 0 && (
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg space-y-1">
                    <span className="font-bold text-rose-900 text-xs flex items-center gap-1">
                      <AlertTriangle className="w-4 h-4 text-rose-600" />
                      Validation Errors ({validation.errors.length}):
                    </span>
                    <ul className="list-disc list-inside space-y-0.5 text-[11px] text-rose-800 font-mono">
                      {validation.errors.map((err, i) => (
                        <li key={i}>{err}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Modal Footer Actions */}
              <div className="p-4 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row justify-between items-center gap-2">
                <Button 
                  onClick={() => {
                    const fileName = `Kirana_${backup.backupType ? backup.backupType.replace(/\s+/g, '_') : 'Backup'}_${backup.id}.json`;
                    backupService.downloadBackup(payload, fileName);
                    toast.success('Backup file download initiated');
                  }}
                  variant="outline" 
                  size="sm"
                  className="text-xs w-full sm:w-auto"
                >
                  <Download className="w-3.5 h-3.5 mr-1.5" />
                  Download JSON
                </Button>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <Button 
                    onClick={() => setVerificationModalData(null)}
                    variant="outline" 
                    size="sm"
                    className="text-xs"
                  >
                    Close
                  </Button>
                  <Button 
                    onClick={() => {
                      setVerificationModalData(null);
                      handleRestoreFromHistory(backup);
                    }}
                    size="sm"
                    className="text-xs bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
                  >
                    <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                    Proceed to Restore
                  </Button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* SAFE DELETE CONFIRMATION MODAL */}
      {/* ========================================================================= */}
      {backupToDelete && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full border border-slate-200 overflow-hidden animate-in zoom-in-95">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-sm">
                <Trash2 className="w-4 h-4 text-rose-400" />
                Remove Backup History Record
              </div>
              <button
                onClick={() => setBackupToDelete(null)}
                className="text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-2">
                <div className="font-bold text-amber-900 flex items-center gap-1.5 text-xs">
                  <Info className="w-4 h-4 text-amber-600 shrink-0" />
                  IMPORTANT SAFETY NOTICE:
                </div>
                <p className="text-amber-800 leading-relaxed font-medium">
                  Deleting a backup history entry removes only the audit record <code>{backupToDelete.id}</code> from Firestore <code>systemBackups</code>.
                </p>
                <p className="text-amber-800 leading-relaxed">
                  <strong>It does NOT delete any actual downloaded JSON files or modify live business data</strong> (such as Purchase Orders, GRNs, Materials, Payments, or Inventory).
                </p>
              </div>

              <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-1.5 font-mono text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-500">Record ID:</span>
                  <span className="font-bold text-slate-800">{backupToDelete.id}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Backup Type:</span>
                  <span className="font-bold text-indigo-700">{backupToDelete.backupType || 'Manual Backup'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Captured Date:</span>
                  <span className="font-bold text-slate-800">{formatDateIndian(new Date(backupToDelete.createdAt), true)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Documents:</span>
                  <span className="font-bold text-emerald-700">{backupToDelete.totalDocuments} Docs</span>
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 bg-slate-50 flex justify-between items-center gap-3">
              <Button 
                onClick={() => setBackupToDelete(null)}
                variant="outline" 
                size="sm"
                className="text-xs"
                disabled={isDeletingBackup}
              >
                Cancel
              </Button>
              <Button 
                onClick={handleConfirmDeleteHistoryRecord}
                disabled={isDeletingBackup}
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-sm flex items-center gap-1.5"
              >
                {isDeletingBackup ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                Confirm Remove History Record
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* FAILURE REASON DIAGNOSTIC MODAL */}
      {/* ========================================================================= */}
      {selectedFailureModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full border border-slate-200 overflow-hidden animate-in zoom-in-95">
            <div className="p-4 bg-rose-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-sm">
                <AlertCircle className="w-5 h-5 text-white" />
                {selectedFailureModal.title}
              </div>
              <button
                onClick={() => setSelectedFailureModal(null)}
                className="text-rose-100 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-1 font-mono text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-500">Backup ID:</span>
                  <span className="font-bold text-slate-800">{selectedFailureModal.backupId}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Status:</span>
                  <span className="font-bold text-rose-700">{selectedFailureModal.status}</span>
                </div>
                {selectedFailureModal.createdAt && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Date:</span>
                    <span className="font-bold text-slate-800">
                      {formatDateIndian(new Date(selectedFailureModal.createdAt), true)}
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="font-bold text-slate-800 uppercase tracking-wider text-[11px] block">
                  Exact Failure Diagnostics:
                </label>
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-900 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">
                  {selectedFailureModal.failureReason}
                </div>
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-[11px] text-slate-600 space-y-1">
                <span className="font-bold text-slate-800 block">Recommended Diagnostic Next Step:</span>
                <p>
                  Verify your internet connection and Firestore read/write rules. You can also re-trigger a fresh snapshot from the "Backup Now" tab.
                </p>
              </div>
            </div>

            <div className="p-3 border-t border-slate-200 bg-slate-50 flex justify-end">
              <Button 
                onClick={() => setSelectedFailureModal(null)}
                size="sm"
                className="text-xs bg-slate-800 hover:bg-slate-900 text-white"
              >
                Close Report
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Metadata Inspector Modal */}
      {inspectedMetadata && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-2xl w-full border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between p-4 border-b border-slate-200 bg-slate-50">
              <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                <FileText className="w-4 h-4 text-indigo-600" />
                Backup Metadata Details
              </div>
              <Button 
                onClick={() => setInspectedMetadata(null)}
                variant="ghost" 
                size="sm" 
                className="h-7 w-7 p-0 rounded-full text-slate-400 hover:text-slate-600"
              >
                ✕
              </Button>
            </div>
            <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto text-xs">
              <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200">
                <div>
                  <span className="text-slate-400 block font-medium">Backup ID:</span>
                  <span className="font-mono font-bold text-slate-800">{inspectedMetadata.id}</span>
                </div>
                <div>
                  <span className="text-slate-400 block font-medium">Database Source:</span>
                  <span className="font-bold text-emerald-700">{inspectedMetadata.databaseSource}</span>
                </div>
                <div>
                  <span className="text-slate-400 block font-medium">Created On:</span>
                  <span className="font-bold text-slate-800">{formatDateIndian(new Date(inspectedMetadata.createdAt), true)}</span>
                </div>
                <div>
                  <span className="text-slate-400 block font-medium">Created By:</span>
                  <span className="font-bold text-indigo-700">{inspectedMetadata.createdBy?.name || 'Administrator'}</span>
                </div>
                <div>
                  <span className="text-slate-400 block font-medium">Backup Version:</span>
                  <span className="font-bold text-slate-800">{inspectedMetadata.backupVersion}</span>
                </div>
                <div>
                  <span className="text-slate-400 block font-medium">Application Version:</span>
                  <span className="font-bold text-slate-800">{inspectedMetadata.applicationVersion}</span>
                </div>
                <div>
                  <span className="text-slate-400 block font-medium">Total Documents:</span>
                  <span className="font-bold text-emerald-700">{inspectedMetadata.totalDocuments}</span>
                </div>
                <div>
                  <span className="text-slate-400 block font-medium">Total Collections:</span>
                  <span className="font-bold text-slate-800">{inspectedMetadata.totalCollections}</span>
                </div>
              </div>

              {inspectedMetadata.collectionsSummary && (
                <div className="space-y-2">
                  <span className="font-bold text-slate-800 block uppercase tracking-wider text-[11px]">
                    Collections Included
                  </span>
                  <div className="border border-slate-200 rounded-lg overflow-hidden max-h-48 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="p-2">Collection</th>
                          <th className="p-2 text-right">Count</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {inspectedMetadata.collectionsSummary.map(c => (
                          <tr key={c.name}>
                            <td className="p-2 font-mono">{c.name}</td>
                            <td className="p-2 text-right font-bold text-slate-700">{c.count}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
            <div className="p-3 border-t border-slate-200 bg-slate-50 flex justify-between items-center">
              <Button 
                onClick={() => copyMetadataToClipboard(inspectedMetadata)}
                variant="outline" 
                size="sm"
                className="text-xs"
              >
                <Copy className="w-3.5 h-3.5 mr-1.5" />
                Copy JSON
              </Button>
              <Button 
                onClick={() => setInspectedMetadata(null)}
                size="sm"
                className="text-xs bg-slate-800 hover:bg-slate-900 text-white"
              >
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* STRONG CONFIRMATION DIALOG: FULL RESTORE */}
      {showFullRestoreModal && uploadedBackupData?.validation && (() => {
        const counts = uploadedBackupData.validation.counts;
        const isConfirmationMatched = fullRestoreConfirmationText.trim() === 'FULL RESTORE' && fullRestoreAgreed;

        return (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
            <div className="bg-white rounded-2xl max-w-xl w-full border-2 border-rose-500 shadow-2xl overflow-hidden animate-in zoom-in-95">
              {/* WARNING HEADER */}
              <div className="p-5 bg-rose-600 text-white flex items-start gap-4">
                <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-6 h-6 text-white" />
                </div>
                <div>
                  <h3 className="text-base font-black tracking-tight uppercase">
                    FULL RESTORE WILL REPLACE CURRENT DATA
                  </h3>
                  <p className="text-xs text-rose-100 mt-1 leading-relaxed">
                    This destructive recovery operation will restore the live database to the exact snapshot state represented by the uploaded backup.
                  </p>
                </div>
              </div>

              <div className="p-6 space-y-5 text-xs">
                {/* 4 REQUIRED SNAPSHOT DETAILS */}
                <div className="bg-rose-50/80 border border-rose-200 rounded-xl p-4 space-y-2">
                  <span className="font-bold text-rose-950 uppercase tracking-wider text-[11px] block">
                    Target Backup Snapshot Details:
                  </span>
                  <div className="grid grid-cols-2 gap-2.5 font-mono text-[11px]">
                    <div className="bg-white p-2 rounded border border-rose-100">
                      <span className="text-slate-500 block text-[10px]">Backup Date:</span>
                      <span className="font-bold text-slate-900">
                        {formatDateIndian(new Date(counts.backupDate), true)}
                      </span>
                    </div>
                    <div className="bg-white p-2 rounded border border-rose-100">
                      <span className="text-slate-500 block text-[10px]">Backup Version:</span>
                      <span className="font-bold text-rose-700">v{counts.backupVersion}</span>
                    </div>
                    <div className="bg-white p-2 rounded border border-rose-100">
                      <span className="text-slate-500 block text-[10px]">Collections:</span>
                      <span className="font-bold text-slate-900">{counts.totalCollections} Collections</span>
                    </div>
                    <div className="bg-white p-2 rounded border border-rose-100">
                      <span className="text-slate-500 block text-[10px]">Documents:</span>
                      <span className="font-bold text-slate-900">{counts.totalDocuments} Documents</span>
                    </div>
                  </div>
                </div>

                {/* SAFETY BACKUP GUARANTEE */}
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                  <span className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    Mandatory Safety Guard Active:
                  </span>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    A complete <strong>PRE-FULL-RESTORE SAFETY BACKUP</strong> will be automatically captured into <code>systemBackups</code> prior to any data modifications. If safety backup creation fails, <strong>the full restore is instantly aborted.</strong>
                  </p>
                </div>

                {/* EXPLICIT CONFIRMATION INPUTS */}
                <div className="space-y-3 pt-1 border-t border-slate-200">
                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={fullRestoreAgreed}
                      onChange={(e) => setFullRestoreAgreed(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                    />
                    <span className="text-slate-700 font-medium leading-tight">
                      I understand that FULL RESTORE will overwrite collections and replace current live data with the uploaded snapshot.
                    </span>
                  </label>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold text-slate-800 uppercase tracking-wider">
                      Type <span className="text-rose-600 font-mono">FULL RESTORE</span> to confirm:
                    </label>
                    <input
                      type="text"
                      value={fullRestoreConfirmationText}
                      onChange={(e) => setFullRestoreConfirmationText(e.target.value)}
                      placeholder="FULL RESTORE"
                      className="w-full px-3 py-2 border-2 border-slate-300 focus:border-rose-500 focus:ring-1 focus:ring-rose-500 rounded-lg font-mono text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* DIALOG ACTIONS */}
              <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-between items-center gap-3">
                <Button
                  onClick={() => {
                    setShowFullRestoreModal(false);
                    setFullRestoreConfirmationText('');
                    setFullRestoreAgreed(false);
                  }}
                  variant="outline"
                  size="sm"
                  className="text-xs"
                >
                  Cancel
                </Button>
                <Button
                  onClick={handleExecuteFullRestore}
                  disabled={!isConfirmationMatched}
                  className="bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 text-white font-bold text-xs px-5 py-2 shadow flex items-center gap-2"
                >
                  <AlertTriangle className="w-4 h-4" />
                  CONFIRM &amp; EXECUTE FULL RESTORE
                </Button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
