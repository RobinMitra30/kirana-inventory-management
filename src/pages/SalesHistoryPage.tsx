import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Download,
  Eye,
  FileSpreadsheet,
  Printer,
  Receipt,
  Search
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ProductService, SalesBillingService, SalesImportService } from '@/services/store';
import { Product, SalesImport, SalesInvoice, SalesRecord } from '@/types';
import { useAuth } from '@/lib/auth-context';
import { toast } from 'sonner';
import { formatDateIndian } from '@/utils/dateFormatter';
import { resolveImportedRecordRevenue } from '@/utils/salesAnalytics';
import { SalesImportHistoryPanel } from '@/components/SalesImportHistoryPanel';

type HistoryTab = 'POS_INVOICES' | 'IMPORTED_RECORDS' | 'IMPORT_BATCHES';

export default function SalesHistoryPage() {
  const navigate = useNavigate();
  const { profile, shop } = useAuth();
  const shopId = shop?.shopId || (shop as any)?.id || profile?.shopId || '';

  const [activeTab, setActiveTab] = useState<HistoryTab>('POS_INVOICES');
  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);
  const [salesRecords, setSalesRecords] = useState<SalesRecord[]>([]);
  const [salesImports, setSalesImports] = useState<SalesImport[]>([]);
  const [products, setProducts] = useState<Product[]>([]);

  const [searchNumber, setSearchNumber] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [importedSearch, setImportedSearch] = useState('');
  const [selectedImportId, setSelectedImportId] = useState('ALL');

  const [selectedInvoice, setSelectedInvoice] = useState<SalesInvoice | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);

  useEffect(() => {
    if (!shopId) {
      setInvoices([]);
      setSalesRecords([]);
      setSalesImports([]);
      setProducts([]);
      return;
    }
    const unsubInv = SalesBillingService.subscribeInvoices(shopId, setInvoices);
    const unsubRec = SalesImportService.subscribeSalesRecords(shopId, setSalesRecords);
    const unsubImp = SalesImportService.subscribeImports(shopId, setSalesImports);
    const unsubProd = ProductService.subscribe(setProducts, { shopId });
    return () => {
      unsubInv();
      unsubRec();
      unsubImp();
      unsubProd();
    };
  }, [shopId]);

  const catalogById = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => map.set(p.id, p));
    return map;
  }, [products]);

  const importNameById = useMemo(() => {
    const map = new Map<string, string>();
    salesImports.forEach((imp) => {
      const id = imp.importId || (imp as any).id;
      if (id) map.set(id, imp.fileName);
    });
    return map;
  }, [salesImports]);

  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      const matchesStatus =
        filterStatus === 'ALL' ||
        inv.paymentStatus === filterStatus ||
        inv.invoiceStatus === filterStatus;
      const matchesSearch =
        !searchNumber ||
        inv.invoiceNumber.toLowerCase().includes(searchNumber.toLowerCase()) ||
        (inv.customerName &&
          inv.customerName.toLowerCase().includes(searchNumber.toLowerCase()));
      return matchesStatus && matchesSearch;
    });
  }, [invoices, filterStatus, searchNumber]);

  const filteredImportedRecords = useMemo(() => {
    const q = importedSearch.trim().toLowerCase();
    return [...salesRecords]
      .filter((rec) => {
        if (selectedImportId !== 'ALL' && rec.importId !== selectedImportId) return false;
        if (!q) return true;
        return (
          (rec.productName || '').toLowerCase().includes(q) ||
          (rec.sku || '').toLowerCase().includes(q) ||
          (importNameById.get(rec.importId) || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) =>
        String(b.saleDate || b.createdAt || '').localeCompare(
          String(a.saleDate || a.createdAt || '')
        )
      );
  }, [salesRecords, importedSearch, selectedImportId, importNameById]);

  const downloadPDF = async (inv: SalesInvoice) => {
    try {
      const { downloadPosInvoicePdf } = await import('@/utils/posInvoicePdf');
      await downloadPosInvoicePdf(inv, shop);
      toast.success('Invoice PDF downloaded successfully');
    } catch (err: any) {
      console.error('PDF download error:', err);
      toast.error(err?.message || 'Failed to generate invoice PDF.');
    }
  };

  const printPDF = async (inv: SalesInvoice) => {
    try {
      const { printPosInvoicePdf } = await import('@/utils/posInvoicePdf');
      await printPosInvoicePdf(inv, shop);
    } catch (err: any) {
      console.error('PDF print error:', err);
      toast.error(err?.message || 'Failed to print invoice PDF.');
    }
  };

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Sales & Bills History
          </h1>
          <p className="text-slate-500 text-sm mt-1">
            Inspect POS customer invoices separately from imported historical sales records and import batches.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate('/billing/reports')}
            className="h-9 rounded-xl text-xs font-semibold whitespace-nowrap"
          >
            Sales Reports
          </Button>
          <Button
            type="button"
            onClick={() => navigate('/inventory/sales-import')}
            className="h-9 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold gap-1.5 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Import Sales
          </Button>
        </div>
      </div>

      {/* Source Separation Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1">
        <button
          type="button"
          onClick={() => setActiveTab('POS_INVOICES')}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
            activeTab === 'POS_INVOICES'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Receipt className="w-3.5 h-3.5" />
          POS Invoices ({invoices.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('IMPORTED_RECORDS')}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
            activeTab === 'IMPORTED_RECORDS'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <FileSpreadsheet className="w-3.5 h-3.5" />
          Imported Sales Records ({salesRecords.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('IMPORT_BATCHES')}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
            activeTab === 'IMPORT_BATCHES'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Import History ({salesImports.length})
        </button>
      </div>

      {/* Tab 1: POS Invoices */}
      {activeTab === 'POS_INVOICES' && (
        <Card className="border-slate-200 shadow-xs">
          <CardHeader className="pb-3">
            <div className="flex flex-col sm:flex-row justify-between items-center gap-4">
              <div className="relative w-full sm:w-[320px]">
                <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                <Input
                  placeholder="Search by invoice number or customer..."
                  value={searchNumber}
                  onChange={(e) => setSearchNumber(e.target.value)}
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
                      No POS sales invoices found. Generate bills from the Billing / POS screen.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredInvoices.map((inv) => (
                    <TableRow key={inv.id}>
                      <TableCell className="font-mono font-bold text-slate-900">
                        {inv.invoiceNumber}
                      </TableCell>
                      <TableCell className="text-slate-600 text-xs">
                        {formatDateIndian(inv.invoiceDate)}
                      </TableCell>
                      <TableCell className="text-slate-800 font-medium">
                        {inv.customerName || 'Walk-in'}
                      </TableCell>
                      <TableCell className="text-slate-600">
                        {inv.lineItems?.length || 0} items
                      </TableCell>
                      <TableCell className="font-mono font-bold text-orange-600 tabular-nums">
                        ₹{inv.grandTotal.toFixed(2)}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={inv.paymentStatus === 'PAID' ? 'default' : 'secondary'}
                          className="text-[10px]"
                        >
                          {inv.paymentStatus} ({inv.paymentMode})
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={inv.invoiceStatus === 'FINALIZED' ? 'outline' : 'destructive'}
                          className="text-[10px]"
                        >
                          {inv.invoiceStatus}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right space-x-2">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 gap-1"
                          onClick={() => {
                            setSelectedInvoice(inv);
                            setIsDetailOpen(true);
                          }}
                        >
                          <Eye className="w-3.5 h-3.5" /> Details
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 gap-1"
                          onClick={() => printPDF(inv)}
                        >
                          <Printer className="w-3.5 h-3.5" /> Print
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 gap-1"
                          onClick={() => downloadPDF(inv)}
                        >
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
      )}

      {/* Tab 2: Imported Sales Records (distinct from POS invoices) */}
      {activeTab === 'IMPORTED_RECORDS' && (
        <Card className="border-slate-200 shadow-xs">
          <CardHeader className="pb-3">
            <div className="flex flex-col sm:flex-row justify-between items-center gap-4">
              <div className="relative w-full sm:w-[320px]">
                <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                <Input
                  placeholder="Search imported product, SKU, or file..."
                  value={importedSearch}
                  onChange={(e) => setImportedSearch(e.target.value)}
                  className="pl-9 h-9"
                />
              </div>
              <Select value={selectedImportId} onValueChange={setSelectedImportId}>
                <SelectTrigger className="w-full sm:w-[240px] h-9">
                  <SelectValue placeholder="All Import Batches" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Import Batches</SelectItem>
                  {salesImports.map((imp) => (
                    <SelectItem key={imp.importId} value={imp.importId}>
                      {imp.fileName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead className="text-xs font-semibold text-slate-700">Sale Date</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Product Name</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">SKU</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Source</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700">Import File</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 text-right">Qty Sold</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 text-right">Unit Price</TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 text-right">Total Revenue</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredImportedRecords.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center py-8 text-xs text-slate-400">
                        No imported sales records found. Upload a file via Sales Data Import.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredImportedRecords.slice(0, 200).map((rec) => {
                      const rev = resolveImportedRecordRevenue(rec, catalogById);
                      const unitPrice =
                        Number(rec.unitSellingPrice) > 0
                          ? Number(rec.unitSellingPrice)
                          : rec.quantitySold > 0
                            ? rev / rec.quantitySold
                            : 0;
                      return (
                        <TableRow key={rec.salesRecordId}>
                          <TableCell className="font-mono text-xs text-slate-600 tabular-nums">
                            {formatDateIndian(rec.saleDate)}
                          </TableCell>
                          <TableCell className="text-xs font-semibold text-slate-900">
                            {rec.productName}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-slate-600">
                            {rec.sku || '—'}
                          </TableCell>
                          <TableCell className="text-xs font-medium text-amber-700">
                            Imported Record
                          </TableCell>
                          <TableCell className="text-xs text-slate-600 truncate max-w-[180px]">
                            {importNameById.get(rec.importId) || rec.importId}
                          </TableCell>
                          <TableCell className="font-mono text-xs font-semibold text-slate-900 text-right tabular-nums">
                            {rec.quantitySold} {rec.unit}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-slate-600 text-right tabular-nums">
                            ₹{unitPrice.toFixed(2)}
                          </TableCell>
                          <TableCell className="font-mono text-xs font-semibold text-slate-900 text-right tabular-nums">
                            ₹{rev.toFixed(2)}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Tab 3: Sales Import History */}
      {activeTab === 'IMPORT_BATCHES' && (
        <SalesImportHistoryPanel imports={salesImports} shopId={shopId} />
      )}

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
                  <p className="font-semibold text-slate-800">
                    {formatDateIndian(selectedInvoice.invoiceDate)}
                  </p>
                </div>
                <div>
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Customer</span>
                  <p className="font-semibold text-slate-800">
                    {selectedInvoice.customerName} ({selectedInvoice.customerMobile || 'N/A'})
                  </p>
                </div>
                <div>
                  <span className="text-slate-400 font-bold uppercase text-[10px]">Cashier</span>
                  <p className="font-semibold text-slate-800">{selectedInvoice.cashierName}</p>
                </div>
              </div>

              <div className="space-y-3">
                <h4 className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                  Bill Line Items & Inventory Deduction Traceability
                </h4>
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
                            {item.productName}{' '}
                            <span className="text-slate-400 font-mono text-[10px]">
                              ({item.sku})
                            </span>
                          </TableCell>
                          <TableCell className="font-mono font-bold text-orange-600">
                            {item.quantity} {item.uom}
                          </TableCell>
                          <TableCell className="font-mono text-slate-600">
                            {item.stockBefore ?? 'N/A'}
                          </TableCell>
                          <TableCell className="font-mono font-bold text-slate-800">
                            {item.stockAfter ?? 'N/A'}
                          </TableCell>
                          <TableCell className="font-mono text-[10px] text-slate-500">
                            {item.movementId ? `${item.movementId.substring(0, 8)}...` : 'N/A'}
                          </TableCell>
                          <TableCell className="text-right font-mono font-bold text-slate-900">
                            ₹{item.lineTotal.toFixed(2)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>

              <div className="flex flex-wrap justify-between items-center gap-4 pt-3 border-t border-slate-200">
                <div className="space-y-1 text-slate-600">
                  <p>
                    Payment Mode:{' '}
                    <strong className="text-slate-900">{selectedInvoice.paymentMode}</strong>
                  </p>
                  <p>
                    Payment Status:{' '}
                    <strong className="text-slate-900">{selectedInvoice.paymentStatus}</strong>
                  </p>
                  <div className="flex items-center gap-2 pt-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1"
                      onClick={() => printPDF(selectedInvoice)}
                    >
                      <Printer className="w-3.5 h-3.5" /> Print Invoice
                    </Button>
                    <Button
                      size="sm"
                      className="h-8 gap-1 bg-emerald-600 hover:bg-emerald-700"
                      onClick={() => downloadPDF(selectedInvoice)}
                    >
                      <Download className="w-3.5 h-3.5" /> Download PDF
                    </Button>
                  </div>
                </div>
                <div className="text-right space-y-1">
                  <p>Subtotal: ₹{selectedInvoice.subtotal.toFixed(2)}</p>
                  <p>GST Total: ₹{selectedInvoice.totalTax.toFixed(2)}</p>
                  <p className="text-base font-bold text-orange-600 font-mono">
                    Grand Total: ₹{selectedInvoice.grandTotal.toFixed(2)}
                  </p>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
