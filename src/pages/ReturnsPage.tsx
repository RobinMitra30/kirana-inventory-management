import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ClipboardList,
  Eye,
  FilterX,
  Plus,
  RotateCcw,
  Search
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/lib/auth-context';
import {
  GoodsReceipt,
  GRN,
  Product,
  PurchaseOrder,
  ReturnToVendor,
  SalesInvoice,
  SalesReturn,
  Stock,
  StockMovement,
  Supplier,
  UserRole
} from '@/types';
import {
  GoodsReceiptService,
  GRNService,
  InventoryService,
  MovementService,
  POService,
  ProductService,
  ReturnToVendorService,
  SalesBillingService,
  SupplierService
} from '@/services/store';
import { buildUnifiedReturnHistory, UnifiedReturnHistoryEntry } from '@/utils/returns';
import { formatDateIndian } from '@/utils/dateFormatter';
import { formatInvoiceCurrency } from '@/utils/posInvoicePdf';
import { PurchaseReturnWizard } from '@/components/PurchaseReturnWizard';
import { SalesReturnWizard } from '@/components/SalesReturnWizard';
import { ReturnNoteModal } from '@/components/ReturnNoteModal';
import { toast } from 'sonner';

export type ReturnsTabMode = 'history' | 'purchase' | 'sales' | 'status';

interface ReturnsPageProps {
  initialTab?: ReturnsTabMode;
  initialAction?: 'create-purchase' | 'create-sales' | null;
}

function getStatusBadgeClasses(status: string): string {
  const s = String(status || '').toUpperCase();
  if (s === 'COMPLETED' || s === 'APPROVED' || s === 'REFUNDED') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (s === 'PENDING' || s === 'CREDIT_NOTE' || s === 'ADJUSTED') {
    return 'bg-amber-50 text-amber-700 border-amber-200';
  }
  if (s === 'REJECTED' || s === 'CANCELLED') {
    return 'bg-red-50 text-red-700 border-red-200';
  }
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

export default function ReturnsPage({ initialTab = 'history', initialAction = null }: ReturnsPageProps) {
  const { user, profile, shop, loading: authLoading } = useAuth();
  const shopId = profile?.shopId || shop?.shopId || '';

  const [activeTab, setActiveTab] = useState<ReturnsTabMode>(initialTab);
  const [wizardMode, setWizardMode] = useState<'none' | 'purchase' | 'sales'>(
    initialAction === 'create-purchase' ? 'purchase' : initialAction === 'create-sales' ? 'sales' : 'none'
  );

  // Tenant-scoped state
  const [purchaseReturns, setPurchaseReturns] = useState<ReturnToVendor[]>([]);
  const [salesReturns, setSalesReturns] = useState<SalesReturn[]>([]);
  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [grns, setGrns] = useState<GRN[]>([]);
  const [goodsReceipts, setGoodsReceipts] = useState<GoodsReceipt[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);

  // History filters
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'PURCHASE_RETURN' | 'SALES_RETURN'>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [partyFilter, setPartyFilter] = useState<string>('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Modal state
  const [selectedEntry, setSelectedEntry] = useState<UnifiedReturnHistoryEntry | null>(null);
  const [noteModalOpen, setNoteModalOpen] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (authLoading) return;
    if (!shopId) {
      setPurchaseReturns([]);
      setSalesReturns([]);
      setInvoices([]);
      setSuppliers([]);
      setPurchaseOrders([]);
      setGrns([]);
      setGoodsReceipts([]);
      setProducts([]);
      setStocks([]);
      setMovements([]);
      return;
    }

    let isActive = true;
    const unsubPR = ReturnToVendorService.subscribe(
      (items) => { if (isActive) setPurchaseReturns(items); },
      { shopId }
    );
    const unsubSR = SalesBillingService.subscribeReturns(shopId, (items) => {
      if (isActive) setSalesReturns(items);
    });
    const unsubInv = SalesBillingService.subscribeInvoices(shopId, (items) => {
      if (isActive) setInvoices(items);
    });
    const unsubSup = SupplierService.subscribe(shopId, (items) => {
      if (isActive) setSuppliers(items);
    });
    const unsubPO = POService.subscribe(
      (items) => { if (isActive) setPurchaseOrders(items); },
      { shopId }
    );
    const unsubGRN = GRNService.subscribe(
      (items) => { if (isActive) setGrns(items); },
      { shopId }
    );
    const unsubReceipts = GoodsReceiptService.subscribe(shopId, (items) => {
      if (isActive) setGoodsReceipts(items);
    });
    const unsubProducts = ProductService.subscribe(
      (items) => { if (isActive) setProducts(items); },
      { shopId }
    );
    const unsubStocks = InventoryService.subscribe(
      (items) => { if (isActive) setStocks(items); },
      { shopId }
    );
    const unsubMovements = MovementService.subscribe(
      (items) => { if (isActive) setMovements(items); },
      { shopId }
    );

    return () => {
      isActive = false;
      unsubPR();
      unsubSR();
      unsubInv();
      unsubSup();
      unsubPO();
      unsubGRN();
      unsubReceipts();
      unsubProducts();
      unsubStocks();
      unsubMovements();
    };
  }, [authLoading, shopId]);

  const unifiedHistory = useMemo(
    () =>
      buildUnifiedReturnHistory({
        shopId,
        purchaseReturns,
        salesReturns
      }),
    [shopId, purchaseReturns, salesReturns]
  );

  const partyOptions = useMemo(() => {
    const names = new Set<string>();
    unifiedHistory.forEach((e) => {
      if (e.partyName) names.add(e.partyName);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [unifiedHistory]);

  const filteredHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const effectiveType =
      activeTab === 'purchase'
        ? 'PURCHASE_RETURN'
        : activeTab === 'sales'
          ? 'SALES_RETURN'
          : typeFilter;

    return unifiedHistory.filter((entry) => {
      if (effectiveType !== 'ALL' && entry.returnType !== effectiveType) return false;
      if (statusFilter !== 'ALL' && entry.status !== statusFilter) return false;
      if (partyFilter !== 'ALL' && entry.partyName !== partyFilter) return false;

      if (startDate) {
        const entryDay = new Date(entry.date || 0).toISOString().slice(0, 10);
        if (entryDay < startDate) return false;
      }
      if (endDate) {
        const entryDay = new Date(entry.date || 0).toISOString().slice(0, 10);
        if (entryDay > endDate) return false;
      }

      if (q) {
        const haystack = [
          entry.returnNumber,
          entry.partyName,
          entry.referenceLabel,
          entry.itemsSummary,
          entry.reason
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [unifiedHistory, activeTab, typeFilter, statusFilter, partyFilter, startDate, endDate, searchQuery]);

  const summary = useMemo(() => {
    const purchaseEntries = unifiedHistory.filter((e) => e.returnType === 'PURCHASE_RETURN');
    const salesEntries = unifiedHistory.filter((e) => e.returnType === 'SALES_RETURN');
    const completedCount = unifiedHistory.filter((e) => e.status === 'COMPLETED' || e.status === 'APPROVED').length;
    const pendingCount = unifiedHistory.filter((e) => e.status === 'PENDING').length;
    const rejectedCount = unifiedHistory.filter((e) => e.status === 'REJECTED').length;

    const purchaseValue = purchaseEntries.reduce((sum, e) => sum + e.returnValue, 0);
    const salesValue = salesEntries.reduce((sum, e) => sum + e.returnValue, 0);
    const purchaseUnits = purchaseEntries.reduce((sum, e) => sum + e.totalQuantity, 0);
    const salesUnits = salesEntries.reduce((sum, e) => sum + e.totalQuantity, 0);

    return {
      totalCount: unifiedHistory.length,
      purchaseCount: purchaseEntries.length,
      salesCount: salesEntries.length,
      completedCount,
      pendingCount,
      rejectedCount,
      purchaseValue,
      salesValue,
      purchaseUnits,
      salesUnits
    };
  }, [unifiedHistory]);

  const canApproveLegacy =
    profile?.role === UserRole.ADMIN ||
    profile?.role === UserRole.OWNER ||
    profile?.role === UserRole.MANAGER;

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    typeFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    partyFilter !== 'ALL' ||
    Boolean(startDate) ||
    Boolean(endDate);

  const resetFilters = () => {
    setSearchQuery('');
    setTypeFilter('ALL');
    setStatusFilter('ALL');
    setPartyFilter('ALL');
    setStartDate('');
    setEndDate('');
  };

  const handlePurchaseReturnCreated = (created: ReturnToVendor) => {
    setWizardMode('none');
    setActiveTab('purchase');
    const built = buildUnifiedReturnHistory({
      shopId,
      purchaseReturns: [created],
      salesReturns: []
    })[0];
    if (built) {
      setSelectedEntry(built);
      setNoteModalOpen(true);
    }
  };

  const handleSalesReturnCreated = (created: SalesReturn) => {
    setWizardMode('none');
    setActiveTab('sales');
    const built = buildUnifiedReturnHistory({
      shopId,
      purchaseReturns: [],
      salesReturns: [created]
    })[0];
    if (built) {
      setSelectedEntry(built);
      setNoteModalOpen(true);
    }
  };

  const handleApproveLegacyPending = async (rtvId: string) => {
    try {
      await ReturnToVendorService.approve(rtvId, user?.name || user?.email || 'Manager', shopId);
      toast.success('Pending purchase return approved & stock deducted.');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to approve pending return.');
    }
  };

  const userPayload = useMemo(
    () => ({
      uid: user?.uid || profile?.uid || 'system',
      name: profile?.name || user?.displayName || profile?.email || 'Staff',
      email: profile?.email || user?.email || ''
    }),
    [user, profile]
  );

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Returns Management
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Process supplier Purchase Returns and customer Sales Returns with automated stock ledger reconciliation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Button
            type="button"
            variant={wizardMode === 'purchase' ? 'default' : 'outline'}
            onClick={() => setWizardMode('purchase')}
            className={
              wizardMode === 'purchase'
                ? 'bg-slate-900 hover:bg-slate-800 text-white gap-2 whitespace-nowrap shrink-0'
                : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-900 gap-2 whitespace-nowrap shrink-0'
            }
          >
            <ArrowUpRight className="w-4 h-4" /> Create Purchase Return
          </Button>
          <Button
            type="button"
            onClick={() => setWizardMode('sales')}
            className="bg-teal-700 hover:bg-teal-800 text-white gap-2 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" /> Create Sales Return
          </Button>
        </div>
      </div>

      {/* Active Creation Wizard */}
      {wizardMode === 'purchase' && (
        <PurchaseReturnWizard
          shopId={shopId}
          user={userPayload}
          suppliers={suppliers}
          vendors={[]}
          purchaseOrders={purchaseOrders}
          goodsReceipts={goodsReceipts}
          grns={grns}
          products={products}
          stocks={stocks}
          movements={movements}
          existingPurchaseReturns={purchaseReturns}
          onComplete={handlePurchaseReturnCreated}
          onCancel={() => setWizardMode('none')}
        />
      )}

      {wizardMode === 'sales' && (
        <SalesReturnWizard
          shopId={shopId}
          user={userPayload}
          invoices={invoices}
          products={products}
          existingSalesReturns={salesReturns}
          onComplete={handleSalesReturnCreated}
          onCancel={() => setWizardMode('none')}
        />
      )}

      {/* Main Hub Overview (visible when no wizard is open) */}
      {wizardMode === 'none' && (
        <>
          {/* 4-Card Summary Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-slate-500">Total Returns</p>
              <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{summary.totalCount}</p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {summary.purchaseCount} Purchase · {summary.salesCount} Sales
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-slate-500">Purchase Return Value</p>
              <p className="text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
                {formatInvoiceCurrency(summary.purchaseValue)}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {summary.purchaseUnits} units sent to suppliers
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-slate-500">Sales Refund Value</p>
              <p className="text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
                {formatInvoiceCurrency(summary.salesValue)}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {summary.salesUnits} units returned by customers
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-slate-500">Return Status</p>
              <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{summary.completedCount}</p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                Completed · {summary.pendingCount} Pending
              </p>
            </div>
          </div>

          {/* Section Tabs */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 pb-4">
              <Tabs value={activeTab} onValueChange={(val) => setActiveTab(val as ReturnsTabMode)}>
                <TabsList className="bg-slate-100 p-1">
                  <TabsTrigger value="history" className="text-xs sm:text-sm">
                    Return History ({summary.totalCount})
                  </TabsTrigger>
                  <TabsTrigger value="purchase" className="text-xs sm:text-sm">
                    Purchase Returns ({summary.purchaseCount})
                  </TabsTrigger>
                  <TabsTrigger value="sales" className="text-xs sm:text-sm">
                    Sales Returns ({summary.salesCount})
                  </TabsTrigger>
                  <TabsTrigger value="status" className="text-xs sm:text-sm">
                    Return Status
                  </TabsTrigger>
                </TabsList>
              </Tabs>

              {activeTab === 'purchase' && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setWizardMode('purchase')}
                  className="bg-slate-900 hover:bg-slate-800 text-white gap-1.5 whitespace-nowrap shrink-0"
                >
                  <ArrowUpRight className="w-4 h-4" /> New Purchase Return
                </Button>
              )}
              {activeTab === 'sales' && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setWizardMode('sales')}
                  className="bg-teal-700 hover:bg-teal-800 text-white gap-1.5 whitespace-nowrap shrink-0"
                >
                  <ArrowDownLeft className="w-4 h-4" /> New Sales Return
                </Button>
              )}
            </div>

            {activeTab === 'status' ? (
              <div className="space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/70">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-600">Completed / Approved</span>
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    </div>
                    <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">{summary.completedCount}</p>
                    <p className="text-xs text-slate-500 mt-1">Stock & ledger movements reconciled</p>
                  </div>

                  <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/70">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-600">Pending Approval</span>
                      <RotateCcw className="w-4 h-4 text-amber-600" />
                    </div>
                    <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">{summary.pendingCount}</p>
                    <p className="text-xs text-slate-500 mt-1">Legacy returns awaiting approval</p>
                  </div>

                  <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/70">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-600">Rejected / Cancelled</span>
                      <ClipboardList className="w-4 h-4 text-slate-500" />
                    </div>
                    <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">{summary.rejectedCount}</p>
                    <p className="text-xs text-slate-500 mt-1">No inventory impact</p>
                  </div>
                </div>

                {summary.pendingCount > 0 && (
                  <div className="border border-amber-200 rounded-lg overflow-hidden">
                    <div className="bg-amber-50 px-4 py-2.5 border-b border-amber-200 flex items-center justify-between">
                      <p className="text-xs font-semibold text-amber-900">Pending Purchase Returns</p>
                    </div>
                    <Table>
                      <TableHeader className="bg-slate-50">
                        <TableRow>
                          <TableHead>Return ID</TableHead>
                          <TableHead>Supplier</TableHead>
                          <TableHead>Items</TableHead>
                          <TableHead>Reason</TableHead>
                          <TableHead className="text-right">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {unifiedHistory
                          .filter((e) => e.status === 'PENDING' && e.returnType === 'PURCHASE_RETURN')
                          .map((entry) => (
                            <TableRow key={entry.id}>
                              <TableCell className="font-mono text-xs font-semibold">{entry.returnNumber}</TableCell>
                              <TableCell className="text-xs">{entry.partyName}</TableCell>
                              <TableCell className="text-xs">{entry.itemsSummary}</TableCell>
                              <TableCell className="text-xs text-slate-600">{entry.reason}</TableCell>
                              <TableCell className="text-right space-x-2">
                                {canApproveLegacy && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => handleApproveLegacyPending(entry.id)}
                                    className="h-7 text-xs bg-slate-900 hover:bg-slate-800 text-white"
                                  >
                                    Approve & Deduct Stock
                                  </Button>
                                )}
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => {
                                    setSelectedEntry(entry);
                                    setNoteModalOpen(true);
                                  }}
                                  className="h-7 text-xs"
                                >
                                  View
                                </Button>
                              </TableCell>
                            </TableRow>
                          ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* Filters Toolbar */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
                  <div className="lg:col-span-3 space-y-1">
                    <Label className="text-xs text-slate-600">Search Returns</Label>
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <Input
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Return ID, party, ref #, item..."
                        className="pl-9 h-9"
                      />
                    </div>
                  </div>

                  {activeTab === 'history' && (
                    <div className="lg:col-span-2 space-y-1">
                      <Label className="text-xs text-slate-600">Return Type</Label>
                      <Select value={typeFilter} onValueChange={(v: any) => setTypeFilter(v)}>
                        <SelectTrigger className="h-9">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ALL">All Types</SelectItem>
                          <SelectItem value="PURCHASE_RETURN">Purchase Return</SelectItem>
                          <SelectItem value="SALES_RETURN">Sales Return</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  <div className="lg:col-span-2 space-y-1">
                    <Label className="text-xs text-slate-600">Supplier / Customer</Label>
                    <Select value={partyFilter} onValueChange={setPartyFilter}>
                      <SelectTrigger className="h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">All Parties</SelectItem>
                        {partyOptions.map((name) => (
                          <SelectItem key={name} value={name}>
                            {name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="lg:col-span-2 space-y-1">
                    <Label className="text-xs text-slate-600">Status</Label>
                    <Select value={statusFilter} onValueChange={setStatusFilter}>
                      <SelectTrigger className="h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">All Statuses</SelectItem>
                        <SelectItem value="COMPLETED">Completed</SelectItem>
                        <SelectItem value="APPROVED">Approved</SelectItem>
                        <SelectItem value="PENDING">Pending</SelectItem>
                        <SelectItem value="REJECTED">Rejected</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="lg:col-span-3 flex items-end gap-2">
                    <div className="flex-1 space-y-1">
                      <Label className="text-xs text-slate-600">From</Label>
                      <Input
                        type="date"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                        className="h-9 text-xs"
                      />
                    </div>
                    <div className="flex-1 space-y-1">
                      <Label className="text-xs text-slate-600">To</Label>
                      <Input
                        type="date"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        className="h-9 text-xs"
                      />
                    </div>
                    {hasActiveFilters && (
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={resetFilters}
                        title="Clear filters"
                        className="h-9 w-9 shrink-0"
                      >
                        <FilterX className="w-4 h-4" />
                      </Button>
                    )}
                  </div>
                </div>

                {/* Return History Table */}
                {filteredHistory.length === 0 ? (
                  <div className="border border-dashed border-slate-300 rounded-xl p-10 text-center space-y-3">
                    <RotateCcw className="w-9 h-9 text-slate-400 mx-auto" />
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-slate-900">
                        {hasActiveFilters
                          ? 'No return records match your current filters'
                          : activeTab === 'purchase'
                            ? 'No purchase returns recorded yet'
                            : activeTab === 'sales'
                              ? 'No sales returns recorded yet'
                              : 'No returns recorded yet'}
                      </p>
                      <p className="text-xs text-slate-500 max-w-md mx-auto">
                        {hasActiveFilters
                          ? 'Clear filters to view all recorded returns.'
                          : 'Use Purchase Returns to send damaged or excess goods back to suppliers, or Sales Returns to process customer refunds and restocks.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      {hasActiveFilters ? (
                        <Button type="button" variant="outline" size="sm" onClick={resetFilters}>
                          Clear Filters
                        </Button>
                      ) : (
                        <>
                          {(activeTab === 'history' || activeTab === 'purchase') && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setWizardMode('purchase')}
                              className="gap-1.5"
                            >
                              <ArrowUpRight className="w-4 h-4" /> Create Purchase Return
                            </Button>
                          )}
                          {(activeTab === 'history' || activeTab === 'sales') && (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => setWizardMode('sales')}
                              className="bg-teal-700 hover:bg-teal-800 text-white gap-1.5"
                            >
                              <Plus className="w-4 h-4" /> Create Sales Return
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-lg overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-slate-50">
                        <TableRow>
                          <TableHead>Return ID</TableHead>
                          <TableHead>Return Type</TableHead>
                          <TableHead>Supplier / Customer</TableHead>
                          <TableHead>Date</TableHead>
                          <TableHead>Items</TableHead>
                          <TableHead className="text-right">Return Value</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="text-right">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredHistory.map((entry) => (
                          <TableRow key={`${entry.returnType}_${entry.id}`} className="hover:bg-slate-50/70">
                            <TableCell className="font-mono font-semibold text-xs text-slate-900 whitespace-nowrap">
                              {entry.returnNumber}
                            </TableCell>
                            <TableCell className="text-xs whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-medium ${
                                  entry.returnType === 'PURCHASE_RETURN'
                                    ? 'bg-slate-100 text-slate-800 border-slate-200'
                                    : 'bg-teal-50 text-teal-800 border-teal-200'
                                }`}
                              >
                                {entry.returnType === 'PURCHASE_RETURN' ? 'Purchase Return' : 'Sales Return'}
                              </span>
                            </TableCell>
                            <TableCell className="text-xs">
                              <div className="font-medium text-slate-900">{entry.partyName}</div>
                              <div className="text-[11px] text-slate-500">{entry.referenceLabel}</div>
                            </TableCell>
                            <TableCell className="text-xs text-slate-600 tabular-nums whitespace-nowrap">
                              {formatDateIndian(entry.date)}
                            </TableCell>
                            <TableCell className="text-xs text-slate-700 max-w-[220px] truncate">
                              {entry.itemsSummary}
                            </TableCell>
                            <TableCell className="text-right font-mono font-semibold tabular-nums text-xs text-slate-900 whitespace-nowrap">
                              {formatInvoiceCurrency(entry.returnValue)}
                            </TableCell>
                            <TableCell className="text-xs whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-medium ${getStatusBadgeClasses(
                                  entry.status
                                )}`}
                              >
                                {entry.status}
                              </span>
                            </TableCell>
                            <TableCell className="text-right whitespace-nowrap">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setSelectedEntry(entry);
                                  setNoteModalOpen(true);
                                }}
                                className="h-7 px-2.5 text-xs gap-1.5"
                              >
                                <Eye className="w-3.5 h-3.5" /> View Note
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}

      {/* Return Details & Print / PDF Modal */}
      <ReturnNoteModal
        entry={selectedEntry}
        shop={shop}
        open={noteModalOpen}
        onOpenChange={setNoteModalOpen}
      />
    </div>
  );
}
