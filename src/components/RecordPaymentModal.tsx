import React, { useState, useEffect } from 'react';
import { PurchaseOrder } from '@/types';
import { POService } from '@/services/store';
import { useAuth } from '@/lib/auth-context';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { calculatePOPaymentDetails, roundMoney } from '@/utils/paymentUtils';
import { CreditCard, AlertCircle, Loader2 } from 'lucide-react';

interface RecordPaymentModalProps {
  po: PurchaseOrder;
  vendorName?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

export function RecordPaymentModal({ po, vendorName, open, onOpenChange, onSuccess }: RecordPaymentModalProps) {
  const { profile, user } = useAuth();
  const { outstandingAmount, amountPaid: alreadyPaid, totalPoAmount } = calculatePOPaymentDetails(po);
  const roundedOutstanding = roundMoney(outstandingAmount);
  
  const [amountPaid, setAmountPaid] = useState<string>('');
  const [paymentDate, setPaymentDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [paymentMethod, setPaymentMethod] = useState<string>('Bank Transfer');
  const [referenceNumber, setReferenceNumber] = useState<string>('');
  const [remarks, setRemarks] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setAmountPaid(roundedOutstanding > 0 ? roundedOutstanding.toFixed(2) : '');
      setPaymentDate(new Date().toISOString().split('T')[0]);
      setPaymentMethod('Bank Transfer');
      setReferenceNumber('');
      setRemarks('');
      setError(null);
      setIsSubmitting(false);
    }
  }, [open, po.id, roundedOutstanding]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = Number(amountPaid);
    
    if (isNaN(parsed) || parsed <= 0) {
      setError('Please enter a valid positive payment amount.');
      return;
    }
    
    const amount = roundMoney(parsed);
    
    if (amount > roundedOutstanding) {
      setError('Payment cannot exceed outstanding amount.');
      return;
    }

    if (!paymentDate) {
      setError('Payment date is required.');
      return;
    }

    if (!paymentMethod) {
      setError('Payment method is required.');
      return;
    }

    try {
      setIsSubmitting(true);
      const recordedByName = profile?.name || user?.displayName || profile?.email || user?.email || 'Authorized User';
      const recordedByUserId = profile?.uid || user?.uid || '';

      await POService.recordPayment(po.id, {
        amount,
        paymentDate,
        paymentMethod: paymentMethod as any,
        referenceNumber: referenceNumber.trim() || undefined,
        remarks: remarks.trim() || undefined,
        recordedByName,
        recordedByUserId
      });

      onOpenChange(false);
      onSuccess?.();
    } catch (err: any) {
      setError(err.message || 'Failed to record payment');
    } finally {
      setIsSubmitting(false);
    }
  };

  const poDisplayNum = po.poNumber || `PO #${po.id.slice(-6).toUpperCase()}`;

  return (
    <Dialog open={open} onOpenChange={(val) => !isSubmitting && onOpenChange(val)}>
      <DialogContent className="sm:max-w-[480px] p-6 rounded-2xl">
        <DialogHeader className="pb-2 border-b border-slate-100">
          <div className="flex items-center gap-2 text-slate-800">
            <div className="p-2 bg-orange-100 text-orange-600 rounded-lg">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold">Record Vendor Payment</DialogTitle>
              <DialogDescription className="text-xs text-slate-500 mt-0.5">
                Record an accounting transaction against {poDisplayNum}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          {error && (
            <div className="flex items-start gap-2 text-rose-700 bg-rose-50 p-3 text-xs rounded-xl border border-rose-200 font-medium leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}
          
          {/* Read-only Financial Particulars */}
          <div className="bg-slate-50/80 p-3.5 rounded-xl border border-slate-200/80 space-y-2.5">
            <div className="grid grid-cols-2 gap-2 text-xs border-b border-slate-200/60 pb-2">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400 block">PO Number</span>
                <span className="font-mono font-bold text-slate-800">{poDisplayNum}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Vendor</span>
                <span className="font-semibold text-slate-800 truncate block">{vendorName || 'Selected Vendor'}</span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-0.5">
              <div>
                <p className="text-[10px] uppercase font-bold text-slate-400">PO Total</p>
                <p className="font-mono font-bold text-slate-800 text-sm">₹{totalPoAmount.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase font-bold text-slate-400">Already Paid</p>
                <p className="font-mono font-bold text-emerald-600 text-sm">₹{alreadyPaid.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase font-bold text-slate-400">Outstanding</p>
                <p className="font-mono font-bold text-orange-600 text-sm">₹{outstandingAmount.toLocaleString()}</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-slate-700">Payment Amount (₹) *</Label>
              <Input 
                type="number" 
                step="0.01" 
                min="0.01"
                max={roundedOutstanding} 
                value={amountPaid} 
                onChange={(e) => setAmountPaid(e.target.value)} 
                className="font-mono font-bold text-slate-900 h-9"
                placeholder="0.00"
                required 
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-slate-700">Payment Date *</Label>
              <Input 
                type="date" 
                value={paymentDate} 
                onChange={(e) => setPaymentDate(e.target.value)} 
                className="h-9 font-medium"
                required 
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-slate-700">Payment Method *</Label>
              <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                <SelectTrigger className="h-9 font-medium">
                  <SelectValue placeholder="Select Method" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                  <SelectItem value="UPI">UPI</SelectItem>
                  <SelectItem value="Cheque">Cheque</SelectItem>
                  <SelectItem value="Cash">Cash</SelectItem>
                  <SelectItem value="Other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-slate-700">Reference / Txn ID</Label>
              <Input 
                value={referenceNumber} 
                onChange={(e) => setReferenceNumber(e.target.value)} 
                placeholder="e.g. TXN98765 / Cheque #..." 
                className="h-9 font-mono text-xs"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-bold text-slate-700">Remarks (Optional)</Label>
            <Input 
              value={remarks} 
              onChange={(e) => setRemarks(e.target.value)} 
              placeholder="e.g. Advance installment, final invoice settlement..." 
              className="h-9 text-xs"
            />
          </div>

          <DialogFooter className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
            <Button 
              type="button" 
              variant="outline" 
              onClick={() => onOpenChange(false)} 
              disabled={isSubmitting}
              className="h-9 px-4 text-xs font-semibold"
            >
              Cancel
            </Button>
            <Button 
              type="submit" 
              disabled={isSubmitting || roundedOutstanding <= 0}
              className="h-9 px-5 text-xs font-bold bg-orange-600 hover:bg-orange-700 text-white gap-1.5"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {isSubmitting ? 'Recording Payment...' : 'Record Payment'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

