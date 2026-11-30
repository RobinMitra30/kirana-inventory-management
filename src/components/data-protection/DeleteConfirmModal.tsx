import React, { useState } from 'react';
import { 
  Dialog, 
  DialogContent, 
  DialogDescription, 
  DialogFooter, 
  DialogHeader, 
  DialogTitle 
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { AlertTriangle, Archive, Loader2, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth-context';
import { DataProtectionService } from '@/services/dataProtectionService';

interface DeleteConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  onDeleted?: () => void;
  collectionId: string;
  recordId: string;
  recordName: string;
  recordType?: string;
  projectId?: string;
  recordData?: any;
}

export function DeleteConfirmModal({
  isOpen,
  onClose,
  onSuccess,
  onDeleted,
  collectionId,
  recordId,
  recordName,
  recordType = 'Record',
  projectId,
  recordData
}: DeleteConfirmModalProps) {
  const { profile } = useAuth();
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);

  const permissionCheck = DataProtectionService.canDelete(profile?.role, collectionId, recordData);

  const handleConfirm = async () => {
    if (!profile) {
      toast.error('You must be logged in to perform this action.');
      return;
    }

    if (!permissionCheck.allowed) {
      toast.error(permissionCheck.reason || 'You do not have permission to delete this record.');
      return;
    }

    if (!reason.trim()) {
      toast.error('Please provide a reason for moving this record to the Recycle Bin.');
      return;
    }

    setLoading(true);
    try {
      await DataProtectionService.softDelete(
        collectionId,
        recordId,
        reason.trim(),
        {
          uid: profile.uid,
          name: profile.name,
          email: profile.email,
          role: profile.role
        },
        {
          recordName,
          projectId
        }
      );

      toast.success(`${recordType} moved to Recycle Bin safely.`);
      setReason('');
      onClose();
      if (onSuccess) onSuccess();
      if (onDeleted) onDeleted();
    } catch (err: any) {
      console.error('Delete error:', err);
      toast.error(err.message || 'Failed to move record to Recycle Bin.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open && !loading) onClose(); }}>
      <DialogContent className="rounded-[2rem] p-6 max-w-lg border border-slate-200 shadow-2xl bg-white">
        <DialogHeader>
          <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 mb-3">
            <Archive className="w-6 h-6" />
          </div>
          <DialogTitle className="text-xl font-black text-slate-900 tracking-tight">
            Move to Recycle Bin
          </DialogTitle>
          <DialogDescription className="text-slate-500 text-sm font-medium">
            This record will be safely removed from active views and workflows. It can be restored at any time by an Administrator.
          </DialogDescription>
        </DialogHeader>

        {!permissionCheck.allowed ? (
          <div className="p-4 bg-red-50 border border-red-200 rounded-2xl flex items-start gap-3 my-2">
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-bold text-red-900 uppercase tracking-wide">Action Restricted</p>
              <p className="text-xs text-red-700 mt-1 font-medium leading-relaxed">
                {permissionCheck.reason}
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-4 my-2">
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-1.5 text-xs font-medium">
              <div className="flex justify-between items-center">
                <span className="text-slate-400">Target Type:</span>
                <span className="font-bold text-slate-900">{recordType}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-400">Target Item:</span>
                <span className="font-bold text-slate-900 truncate max-w-[280px]">{recordName}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-400">Document ID:</span>
                <span className="font-mono text-slate-600 text-[11px]">{recordId}</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="delete-reason" className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Reason for Removal <span className="text-red-500">*</span>
              </Label>
              <Textarea
                id="delete-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Duplicate entry created by mistake, superseded by new requisition..."
                className="resize-none rounded-xl border-slate-200 text-sm h-24 focus-visible:ring-amber-500"
              />
              <p className="text-[11px] text-slate-400 font-medium flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-teal-600 inline" />
                This reason will be recorded in the enterprise audit log.
              </p>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2 pt-2">
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            disabled={loading}
            className="rounded-xl font-bold h-11 px-5"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleConfirm}
            disabled={loading || !permissionCheck.allowed || !reason.trim()}
            className="rounded-xl font-bold h-11 px-6 bg-amber-600 hover:bg-amber-700 text-white shadow-lg shadow-amber-100"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Archive className="w-4 h-4 mr-2" />}
            Move to Recycle Bin
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
