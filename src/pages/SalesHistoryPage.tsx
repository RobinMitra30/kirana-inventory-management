import React, { useState, useEffect, useMemo } from 'react';
import { 
  FileText, 
  Search, 
  Download, 
  Eye, 
  ArrowRight, 
  CheckCircle2, 
  Clock, 
  Ban, 
  Calendar,
  Layers,
  Printer
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { SalesBillingService } from '@/services/store';
import { SalesInvoice } from '@/types';
import { useAuth } from '@/lib/auth-context';
import { toast } from 'sonner';
import { formatDateIndian } from "@/utils/dateFormatter";

export default function SalesHistoryPage() {
  const { profile, shop } = useAuth();
  const shopId = shop?.shopId || (shop as any)?.id || profile?.shopId || '';

  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);
  const [searchNumber, setSearchNumber] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [selectedInvoice, setSelectedInvoice] = useState<SalesInvoice | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);

  useEffect(() => {
    if (!shopId) return;
    const unsub = SalesBillingService.subscribeInvoices(shopId, setInvoices);
    return () => unsub();
  }, [shopId]);

  const filteredInvoices = useMemo(() => {
    return invoices.filter(inv => {
      const matchesStatus = filterStatus === 'ALL' || inv.paymentStatus === filterStatus || inv.invoiceStatus === filterStatus;
      const matchesSearch = !searchNumber || inv.invoiceNumber.toLowerCase().includes(searchNumber.toLowerCase()) || (inv.customerName && inv.customerName.toLowerCase().includes(searchNumber.toLowerCase()));
      return matchesStatus && matchesSearch;
    });
  }, [invoices, filterStatus, searchNumber]);

  const downloadPDF = async (inv: SalesInvoice) => {
    try {
      const { downloadPosInvoicePdf } = await import('@/utils/posInvoicePdf');
      await downloadPosInvoicePdf(inv, shop);
      toast.success("Invoice PDF downloaded successfully");
    } catch (err: any) {
      console.error("PDF download error:", err);
      toast.error(err?.message || "Failed to generate invoice PDF.");
    }
  };

  const printPDF = async (inv: SalesInvoice) => {
    try {
      const { printPosInvoicePdf } = await import('@/utils/posInvoicePdf');
      await printPosInvoicePdf(inv, shop);
    } catch (err: any) {
      console.error("PDF print error:", err);
      toast.error(err?.message || "Failed to print invoice PDF.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 font-serif italic">Sales & Bills History</h1>
          <p className="text-slate-500 text-sm">Inspect finalized invoices and track bidirectional inventory deduction audit trails.</p>
        </div>
      </div>

      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row justify-between items-center gap-4">
            <div className="relative w-full sm:w-[320px]">
              <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
              <Input 
                placeholder="Search by invoice number or customer..." 
                value={searchNumber}
                onChange={e => setSearchNumber(e.target.value)}
                className="pl-9 h-9"
              />
            </div>
            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger className="w-full sm:w-[180px] h-9">
                <SelectValue placeholder="All Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Status</SelectItem>
                <SelectItem value="PAID">Paid</SelectItem>
                <SelectItem value="UNPAID">Unpaid / Credit</SelectItem>
                <SelectItem value="FINALIZED">Finalized</SelectItem>
                <SelectItem value="CANCELLED">Cancelled</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Invoice #</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Items</TableHead>
                <TableHead>Grand Total</TableHead>
                <TableHead>Payment</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredInvoices.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-8 text-slate-400">
                    No sales invoices found. Generate bills from the Billing / POS screen.
                  </TableCell>
                </TableRow>
              ) : (
                filteredInvoices.map(inv => (
                  <TableRow key={inv.id}>
                    <TableCell className="font-mono font-bold text-slate-900">{inv.invoiceNumber}</TableCell>
                    <TableCell className="text-slate-600 text-xs">{formatDateIndian(inv.invoiceDate)}</TableCell>
                    <TableCell className="text-slate-800 font-medium">{inv.customerName || 'Walk-in'}</TableCell>
                    <TableCell className="text-slate-600">{inv.lineItems?.length || 0} items</TableCell>
                    <TableCell className="font-mono font-bold text-orange-600">₹{inv.grandTotal.toFixed(2)}</TableCell>
                    <TableCell>
                      <Badge variant={inv.paymentStatus === 'PAID' ? 'default' : 'secondary'} className="text-[10px]">
                        {inv.paymentStatus} ({inv.paymentMode})
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={inv.invoiceStatus === 'FINALIZED' ? 'outline' : 'destructive'} className="text-[10px]">
                        {inv.invoiceStatus}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right space-x-2">
                      <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => { setSelectedInvoice(inv); setIsDetailOpen(true); }}>
                        <Eye className="w-3.5 h-3.5" /> Details
                      </Button>
                      <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => printPDF(inv)}>
                        <Printer className="w-3.5 h-3.5" /> Print
                      </Button>
                      <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => downloadPDF(inv)}>
                        <Download className="w-3.5 h-3.5" /> PDF
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Invoice Detail Modal with Inventory Traceability */}
      <Dialog open={isDetailOpen} onOpenChange={setIsDetailOpen}>
        <DialogContent className="sm:max-w-[750px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-xl font-serif italic flex items-center justify-between">
              <span>Invoice Details — {selectedInvoice?.invoiceNumber}</span>
              <Badge variant="outline">{selectedInvoice?.invoiceStatus}</Badge>
            </DialogTitle>
          </DialogHeader>

          {selectedInvoice && (
            <div className="space-y-6 py-2 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 p-3 bg-slate-50 rounded-xl border border-slate-100">
                <div>
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Date</span>
                  <p className="font-semibold text-slate-800">{formatDateIndian(selectedInvoice.invoiceDate)}</p>
                </div>
                <div>
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Customer</span>
                  <p className="font-semibold text-slate-800">{selectedInvoice.customerName} ({selectedInvoice.customerMobile || 'N/A'})</p>
                </div>
                <div>
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Cashier</span>
                  <p className="font-semibold text-slate-800">{selectedInvoice.cashierName}</p>
                </div>
              </div>

              {/* Line Items & Inventory Deduction Traceability */}
              <div className="space-y-3">
                <h4 className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">Bill Line Items & Inventory Deduction Traceability</h4>
                <div className="border rounded-xl overflow-hidden">
                  <Table>
                    <TableHeader className="bg-slate-50">
                      <TableRow>
                        <TableHead>Product</TableHead>
                        <TableHead>Sold Qty</TableHead>
                        <TableHead>Stock Before</TableHead>
                        <TableHead>Stock After</TableHead>
                        <TableHead>Movement ID</TableHead>
                        <TableHead className="text-right">Total</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {selectedInvoice.lineItems.map((item, idx) => (
                        <TableRow key={idx}>
                          <TableCell className="font-semibold text-slate-900">
                            {item.productName} <span className="text-slate-400 font-mono text-[10px]">({item.sku})</span>
                          </TableCell>
                          <TableCell className="font-mono font-bold text-orange-600">{item.quantity} {item.uom}</TableCell>
                          <TableCell className="font-mono text-slate-600">{item.stockBefore ?? 'N/A'}</TableCell>
                          <TableCell className="font-mono font-bold text-slate-800">{item.stockAfter ?? 'N/A'}</TableCell>
                          <TableCell className="font-mono text-[10px] text-slate-500">{item.movementId ? item.movementId.substring(0, 8) + '...' : 'N/A'}</TableCell>
                          <TableCell className="text-right font-mono font-bold text-slate-900">₹{item.lineTotal.toFixed(2)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>

              <div className="flex flex-wrap justify-between items-center gap-4 pt-3 border-t border-slate-200">
                <div className="space-y-1 text-slate-600">
                  <p>Payment Mode: <strong className="text-slate-900">{selectedInvoice.paymentMode}</strong></p>
                  <p>Payment Status: <strong className="text-slate-900">{selectedInvoice.paymentStatus}</strong></p>
                  <div className="flex items-center gap-2 pt-2">
                    <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => printPDF(selectedInvoice)}>
                      <Printer className="w-3.5 h-3.5" /> Print Invoice
                    </Button>
                    <Button size="sm" className="h-8 gap-1 bg-emerald-600 hover:bg-emerald-700" onClick={() => downloadPDF(selectedInvoice)}>
                      <Download className="w-3.5 h-3.5" /> Download PDF
                    </Button>
                  </div>
                </div>
                <div className="text-right space-y-1">
                  <p>Subtotal: ₹{selectedInvoice.subtotal.toFixed(2)}</p>
                  <p>GST Total: ₹{selectedInvoice.totalTax.toFixed(2)}</p>
                  <p className="text-base font-bold text-orange-600 font-mono">Grand Total: ₹{selectedInvoice.grandTotal.toFixed(2)}</p>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
