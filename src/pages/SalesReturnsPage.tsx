import React, { useState, useEffect } from 'react';
import { 
  RotateCcw, 
  Ban, 
  Search, 
  CheckCircle2, 
  AlertTriangle, 
  Receipt,
  PackageCheck
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SalesBillingService } from '@/services/store';
import { SalesInvoice, SalesReturn } from '@/types';
import { useAuth } from '@/lib/auth-context';
import { toast } from 'sonner';
import { formatDateIndian } from "@/utils/dateFormatter";

export default function SalesReturnsPage() {
  const { profile, shop } = useAuth();
  const shopId = shop?.id || profile?.shopId || '';

  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);
  const [returns, setReturns] = useState<SalesReturn[]>([]);
  const [searchInvNumber, setSearchInvNumber] = useState('');
  const [foundInvoice, setFoundInvoice] = useState<SalesInvoice | null>(null);
  const [returnReason, setReturnReason] = useState('');
  const [returnCondition, setReturnCondition] = useState<'RESELLABLE' | 'DAMAGED' | 'OTHER'>('RESELLABLE');
  const [cancelReason, setCancelReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!shopId) return;
    const unsubInv = SalesBillingService.subscribeInvoices(shopId, setInvoices);
    const unsubRet = SalesBillingService.subscribeReturns(shopId, setReturns);
    return () => {
      unsubInv();
      unsubRet();
    };
  }, [shopId]);

  const handleSearchInvoice = () => {
    const inv = invoices.find(i => i.invoiceNumber.toLowerCase() === searchInvNumber.trim().toLowerCase());
    if (inv) {
      setFoundInvoice(inv);
      toast.success(`Found invoice ${inv.invoiceNumber}`);
    } else {
      setFoundInvoice(null);
      toast.error("Invoice not found.");
    }
  };

  const handleProcessReturn = async () => {
    if (!foundInvoice) return;
    if (!returnReason.trim()) {
      toast.error("Please provide a return reason.");
      return;
    }

    setIsSubmitting(true);
    try {
      const returnPayload = {
        shopId,
        invoiceId: foundInvoice.id,
        invoiceNumber: foundInvoice.invoiceNumber,
        returnDate: new Date().toISOString(),
        reason: returnReason.trim(),
        condition: returnCondition,
        returnedItems: foundInvoice.lineItems.map(item => ({
          productId: item.productId,
          productName: item.productName,
          quantity: item.quantity,
          unitPrice: item.unitSellingPrice,
          refundAmount: item.lineTotal,
          condition: returnCondition
        })),
        totalRefundAmount: foundInvoice.grandTotal,
        processedBy: profile?.name || profile?.email || 'Staff'
      };

      await SalesBillingService.processReturn(returnPayload, profile);
      toast.success("Sales return processed successfully & stock restored (if resellable)!");
      setFoundInvoice(null);
      setReturnReason('');
    } catch (err: any) {
      console.error("Return error:", err);
      toast.error(err.message || "Failed to process return.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelInvoice = async (invoiceId: string, invNum: string) => {
    if (!cancelReason.trim()) {
      toast.error("Please provide a cancellation reason.");
      return;
    }
    if (!window.confirm(`Are you sure you want to cancel invoice ${invNum}? This will restore inventory stock.`)) {
      return;
    }

    try {
      await SalesBillingService.cancelInvoice(invoiceId, cancelReason.trim(), profile);
      toast.success(`Invoice ${invNum} cancelled successfully & stock restored.`);
      setCancelReason('');
    } catch (err: any) {
      console.error("Cancel error:", err);
      toast.error(err.message || "Failed to cancel invoice.");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 font-serif italic">Sales Returns & Cancellations</h1>
        <p className="text-slate-500 text-sm">Process product returns and execute compensating stock restorations for cancelled bills.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Process Return Card */}
        <div className="lg:col-span-7 space-y-4">
          <Card className="border-slate-200 shadow-sm">
            <CardHeader>
              <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-orange-600" /> Process Sales Return
              </CardTitle>
              <CardDescription>Search original invoice number to initiate return and stock restock.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex gap-2">
                <Input 
                  placeholder="Enter Invoice # (e.g. INV-2026-00001)"
                  value={searchInvNumber}
                  onChange={e => setSearchInvNumber(e.target.value)}
                  className="h-9 font-mono"
                />
                <Button onClick={handleSearchInvoice} className="bg-slate-900 hover:bg-slate-800 h-9 gap-1.5">
                  <Search className="w-4 h-4" /> Search
                </Button>
              </div>

              {foundInvoice && (
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-4">
                  <div className="flex justify-between items-center">
                    <div>
                      <h4 className="font-bold text-slate-900">Invoice: {foundInvoice.invoiceNumber}</h4>
                      <p className="text-xs text-slate-500">Date: {formatDateIndian(foundInvoice.invoiceDate)} • Customer: {foundInvoice.customerName}</p>
                    </div>
                    <Badge variant="outline">₹{foundInvoice.grandTotal.toFixed(2)}</Badge>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-xs font-bold uppercase text-slate-600">Return Reason</Label>
                    <Input placeholder="e.g. Defective item / Customer change of mind" value={returnReason} onChange={e => setReturnReason(e.target.value)} className="h-9" />
                  </div>

                  <div className="space-y-2">
                    <Label className="text-xs font-bold uppercase text-slate-600">Item Condition / Disposition</Label>
                    <Select value={returnCondition} onValueChange={(val: any) => setReturnCondition(val)}>
                      <SelectTrigger className="h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="RESELLABLE">Resellable (Restock to Inventory)</SelectItem>
                        <SelectItem value="DAMAGED">Damaged (Do Not Restock)</SelectItem>
                        <SelectItem value="OTHER">Other</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <Button onClick={handleProcessReturn} disabled={isSubmitting} className="w-full bg-orange-600 hover:bg-orange-700 h-10 font-bold gap-2">
                    <PackageCheck className="w-4 h-4" /> Confirm Return & Restock
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Recent Returns List */}
        <div className="lg:col-span-5 space-y-4">
          <Card className="border-slate-200 shadow-sm">
            <CardHeader>
              <CardTitle className="text-base font-bold text-slate-900">Recorded Returns</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3 max-h-[350px] overflow-y-auto">
                {returns.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-6">No sales returns recorded.</p>
                ) : (
                  returns.map(ret => (
                    <div key={ret.id} className="p-3 bg-slate-50 rounded-xl border border-slate-100 space-y-1">
                      <div className="flex justify-between items-center">
                        <span className="font-mono font-bold text-xs text-slate-900">{ret.returnNumber}</span>
                        <Badge variant="secondary" className="text-[10px]">{ret.condition}</Badge>
                      </div>
                      <p className="text-xs text-slate-600">Inv: {ret.invoiceNumber} • Refund: ₹{ret.totalRefundAmount.toFixed(2)}</p>
                      <p className="text-[11px] text-slate-500 italic">Reason: {ret.reason}</p>
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
