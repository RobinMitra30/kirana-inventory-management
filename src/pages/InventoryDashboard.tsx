import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Package,
  Boxes,
  IndianRupee,
  AlertTriangle,
  XCircle,
  Truck,
  Search,
  RefreshCw,
  Download,
  SlidersHorizontal,
  Eye,
  ArrowUpDown,
  ShieldCheck,
  CheckCircle2,
  X
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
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
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog';
import {
  ProductService,
  InventoryService,
  MovementService,
  POService,
  GRNService,
  InventoryReconciliationService,
  subscribeInventoryRefresh
} from '@/services/store';
import {
  Product,
  Stock,
  StockMovement,
  PurchaseOrder,
  GRN,
  MovementType,
  UserRole,
  MAIN_WAREHOUSE_PROJECT_ID
} from '@/types';
import {
  computeRetailInventoryRows,
  filterAndSortRetailInventoryRows,
  RetailInventoryRow,
  RetailStockStatus,
  RetailSortOption,
  ReconciliationPreviewReport
} from '@/utils/inventory';
import { useAuth } from '@/lib/auth-context';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

interface SyncFlags {
  products: boolean;
  stocks: boolean;
  movements: boolean;
  pos: boolean;
  grns: boolean;
}

const INITIAL_SYNC_FLAGS: SyncFlags = {
  products: false,
  stocks: false,
  movements: false,
  pos: false,
  grns: false
};

const ITEMS_PER_PAGE = 12;

function formatCurrencyINR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `₹${safe.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

export default function InventoryDashboard() {
  const { profile, shop } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const shopId = profile?.shopId || shop?.shopId || '';

  const [products, setProducts] = useState<Product[]>([]);
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [grns, setGrns] = useState<GRN[]>([]);

  const [syncFlags, setSyncFlags] = useState<SyncFlags>(INITIAL_SYNC_FLAGS);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  // Filters, search, sort & pagination
  const [search, setSearch] = useState(() => searchParams.get('search') || '');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | RetailStockStatus>('ALL');
  const [sortBy, setSortBy] = useState<RetailSortOption>('NAME_ASC');
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Stock Adjustment Modal State
  const [isAdjustModalOpen, setIsAdjustModalOpen] = useState(false);
  const [adjustRow, setAdjustRow] = useState<RetailInventoryRow | null>(null);
  const [adjustMode, setAdjustMode] = useState<'INCREMENT' | 'DECREMENT' | 'SET'>('INCREMENT');
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustRemarks, setAdjustRemarks] = useState('');
  const [isAdjustSubmitting, setIsAdjustSubmitting] = useState(false);

  // Safe Non-Destructive Reconciliation Modal State
  const [isReconcileOpen, setIsReconcileOpen] = useState(false);
  const [isReconciling, setIsReconciling] = useState(false);
  const [reconcilePreview, setReconcilePreview] = useState<
    (ReconciliationPreviewReport & { appliedCount?: number }) | null
  >(null);

  const canManageInventory =
    profile?.role === UserRole.ADMIN ||
    profile?.role === UserRole.OWNER ||
    profile?.role === UserRole.MANAGER ||
    profile?.role === UserRole.STORE_KEEPER;

  const isLoading =
    Boolean(shopId) &&
    (!syncFlags.products ||
      !syncFlags.stocks ||
      !syncFlags.movements ||
      !syncFlags.pos ||
      !syncFlags.grns);

  const refreshInventoryData = useCallback(async () => {
    if (!shopId) return;
    setIsManualRefreshing(true);
    setSyncError(null);
    try {
      const fresh = await InventoryService.fetchFreshShopInventoryData(shopId);
      setProducts(fresh.products);
      setStocks(fresh.stocks);
      setMovements(fresh.movements);
      setPos(fresh.pos);
      setGrns(fresh.grns);
      setSyncFlags({
        products: true,
        stocks: true,
        movements: true,
        pos: true,
        grns: true
      });
      setLastSyncedAt(new Date().toISOString());
    } catch (err: any) {
      setSyncError(err?.message || 'Failed to sync inventory data.');
    } finally {
      setIsManualRefreshing(false);
    }
  }, [shopId]);

  useEffect(() => {
    const querySearch = searchParams.get('search');
    if (querySearch !== null && querySearch !== search) {
      setSearch(querySearch);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    if (!shopId) {
      setProducts([]);
      setStocks([]);
      setMovements([]);
      setPos([]);
      setGrns([]);
      setSyncFlags(INITIAL_SYNC_FLAGS);
      return;
    }

    setSyncFlags(INITIAL_SYNC_FLAGS);
    setSyncError(null);

    const handleSubError = (source: keyof SyncFlags) => (err: Error) => {
      console.error(`[InventoryDashboard ${source} sync error]`, err);
      setSyncError(err.message || `Failed to load ${source} from Firestore.`);
      setSyncFlags(prev => ({ ...prev, [source]: true }));
    };

    const unsubProducts = ProductService.subscribe(
      items => {
        setProducts(items);
        setSyncFlags(prev => ({ ...prev, products: true }));
        setLastSyncedAt(new Date().toISOString());
      },
      { shopId, onError: handleSubError('products') }
    );
    const unsubStocks = InventoryService.subscribe(
      items => {
        setStocks(items);
        setSyncFlags(prev => ({ ...prev, stocks: true }));
        setLastSyncedAt(new Date().toISOString());
      },
      { shopId, onError: handleSubError('stocks') }
    );
    const unsubMovements = MovementService.subscribe(
      items => {
        setMovements(items);
        setSyncFlags(prev => ({ ...prev, movements: true }));
        setLastSyncedAt(new Date().toISOString());
      },
      { shopId, onError: handleSubError('movements') }
    );
    const unsubPos = POService.subscribe(
      items => {
        setPos(items);
        setSyncFlags(prev => ({ ...prev, pos: true }));
      },
      { shopId, onError: handleSubError('pos') }
    );
    const unsubGrns = GRNService.subscribe(
      items => {
        setGrns(items);
        setSyncFlags(prev => ({ ...prev, grns: true }));
      },
      { shopId, onError: handleSubError('grns') }
    );

    const unsubRefresh = subscribeInventoryRefresh(updatedShopId => {
      if (!updatedShopId || updatedShopId === shopId) {
        refreshInventoryData();
      }
    });

    return () => {
      unsubProducts();
      unsubStocks();
      unsubMovements();
      unsubPos();
      unsubGrns();
      unsubRefresh();
    };
  }, [shopId, refreshInventoryData]);

  // Single canonical retail inventory calculation (SSOT)
  const { rows: allRows, summary } = useMemo(
    () =>
      computeRetailInventoryRows({
        shopId,
        products,
        stocks,
        movements,
        pos,
        grns
      }),
    [shopId, products, stocks, movements, pos, grns]
  );

  const categories = useMemo(() => {
    return Array.from(new Set(allRows.map(r => r.category).filter(Boolean))).sort();
  }, [allRows]);

  const filteredRows = useMemo(
    () =>
      filterAndSortRetailInventoryRows(allRows, {
        search,
        category: selectedCategory,
        status: statusFilter,
        sortBy
      }),
    [allRows, search, selectedCategory, statusFilter, sortBy]
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [search, selectedCategory, statusFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / ITEMS_PER_PAGE));
  const paginatedRows = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredRows.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredRows, currentPage]);

  const hasActiveFilters =
    Boolean(search.trim()) ||
    selectedCategory !== 'ALL' ||
    statusFilter !== 'ALL' ||
    sortBy !== 'NAME_ASC';

  const resetFilters = () => {
    setSearch('');
    setSelectedCategory('ALL');
    setStatusFilter('ALL');
    setSortBy('NAME_ASC');
    if (searchParams.has('search')) {
      searchParams.delete('search');
      setSearchParams(searchParams, { replace: true });
    }
  };

  const openAdjustModal = (row?: RetailInventoryRow) => {
    const target = row || allRows[0] || null;
    if (!target) {
      toast.error('No active products available to adjust.');
      return;
    }
    setAdjustRow(target);
    setAdjustMode('INCREMENT');
    setAdjustQty('');
    setAdjustRemarks('');
    setIsAdjustModalOpen(true);
  };

  const handleAdjustStockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustRow) return;
    const qtyNum = Number(adjustQty);
    if (!Number.isFinite(qtyNum) || qtyNum < 0 || (adjustMode !== 'SET' && qtyNum === 0)) {
      toast.error('Enter a valid stock adjustment quantity.');
      return;
    }
    if (!adjustRemarks.trim()) {
      toast.error('Please enter a reason or remark for the audit trail.');
      return;
    }

    setIsAdjustSubmitting(true);
    try {
      await InventoryService.directStockAdjustment({
        shopId,
        productId: adjustRow.productId,
        productName: adjustRow.productName,
        sku: adjustRow.sku,
        uom: adjustRow.uom,
        projectId: MAIN_WAREHOUSE_PROJECT_ID,
        projectName: 'Main Store',
        quantity: qtyNum,
        mode: adjustMode,
        type: MovementType.STOCK_ADJUSTMENT,
        userId: profile?.uid || 'system',
        userName: profile?.name || profile?.email || 'Store Manager',
        userRole: profile?.role,
        reason: adjustRemarks.trim(),
        remarks: adjustRemarks.trim()
      });
      toast.success(`Stock updated for ${adjustRow.productName}.`);
      setIsAdjustModalOpen(false);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to adjust stock.');
    } finally {
      setIsAdjustSubmitting(false);
    }
  };

  const handleOpenReconcilePreview = async () => {
    if (!shopId) return;
    setIsReconcileOpen(true);
    setIsReconciling(true);
    try {
      const report = await InventoryReconciliationService.previewReconciliation(shopId);
      setReconcilePreview(report);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to inspect inventory consistency.');
      setIsReconcileOpen(false);
    } finally {
      setIsReconciling(false);
    }
  };

  const handleApplyReconciliation = async () => {
    if (!shopId) return;
    setIsReconciling(true);
    try {
      const result = await InventoryReconciliationService.applySafeReconciliation(shopId, {
        dryRun: false,
        user: profile
      });
      setReconcilePreview(result);
      toast.success(`Reconciliation completed (${result.appliedCount} record(s) synced).`);
      setIsReconcileOpen(false);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to reconcile inventory records.');
    } finally {
      setIsReconciling(false);
    }
  };

  const handleExportCsv = () => {
    if (filteredRows.length === 0) {
      toast.info('No inventory rows match the current filter to export.');
      return;
    }

    const escapeCsv = (val: string | number) => {
      const s = String(val ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const headers = [
      'Product Name',
      'SKU',
      'Barcode',
      'Category',
      'UOM',
      'Current Stock',
      'Incoming Stock',
      'Available Stock',
      'Reorder Level',
      'Reorder Status',
      'Unit Cost (INR)',
      'Stock Value (INR)'
    ];

    const csvRows = [
      headers.join(','),
      ...filteredRows.map(row =>
        [
          escapeCsv(row.productName),
          escapeCsv(row.sku),
          escapeCsv(row.barcode),
          escapeCsv(row.category),
          escapeCsv(row.uom),
          row.currentStock,
          row.incomingStock,
          row.availableStock,
          row.reorderLevel,
          escapeCsv(row.reorderStatusLabel),
          row.unitCost.toFixed(2),
          row.stockValue.toFixed(2)
        ].join(',')
      )
    ];

    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `retail-inventory-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredRows.length} product(s) to CSV.`);
  };

  const renderStatusBadge = (row: RetailInventoryRow) => {
    if (row.reorderStatus === 'OUT_OF_STOCK') {
      return (
        <Badge
          variant="outline"
          className="border-rose-200 bg-rose-50 text-rose-700 font-semibold text-xs"
        >
          Out of Stock
        </Badge>
      );
    }
    if (row.reorderStatus === 'LOW_STOCK') {
      return (
        <Badge
          variant="outline"
          className="border-amber-200 bg-amber-50 text-amber-800 font-semibold text-xs"
        >
          Low Stock
        </Badge>
      );
    }
    return (
      <Badge
        variant="outline"
        className="border-emerald-200 bg-emerald-50 text-emerald-700 font-semibold text-xs"
      >
        In Stock
      </Badge>
    );
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 font-serif italic">
            Retail Inventory Dashboard
          </h1>
          <p className="text-slate-500 text-sm mt-1">
            Live kirana store stock levels, inventory valuation, incoming PO quantities, and reorder alerts.
            {lastSyncedAt && (
              <span className="ml-2 text-xs text-slate-400">
                • Synced {new Date(lastSyncedAt).toLocaleTimeString('en-IN')}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={refreshInventoryData}
            disabled={isManualRefreshing || !shopId}
            className="h-9 gap-1.5 border-slate-200 bg-white"
          >
            <RefreshCw className={cn('w-4 h-4', isManualRefreshing && 'animate-spin')} />
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            disabled={filteredRows.length === 0}
            className="h-9 gap-1.5 border-slate-200 bg-white"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </Button>
          {canManageInventory && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={handleOpenReconcilePreview}
                disabled={!shopId}
                className="h-9 gap-1.5 border-slate-200 bg-white"
              >
                <ShieldCheck className="w-4 h-4 text-teal-600" />
                Reconcile Stock
              </Button>
              <Button
                size="sm"
                onClick={() => openAdjustModal()}
                disabled={allRows.length === 0}
                className="h-9 gap-1.5 bg-teal-600 hover:bg-teal-700 text-white"
              >
                <SlidersHorizontal className="w-4 h-4" />
                Adjust Stock
              </Button>
            </>
          )}
        </div>
      </div>

      {syncError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-center justify-between gap-4">
          <span>Unable to sync some inventory streams: {syncError}</span>
          <Button variant="outline" size="sm" onClick={refreshInventoryData} className="bg-white">
            Retry Sync
          </Button>
        </div>
      )}

      {/* 6 Retail Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <Card
          onClick={() => setStatusFilter('ALL')}
          className={cn(
            'border-slate-200 shadow-sm cursor-pointer transition-all hover:border-slate-300',
            statusFilter === 'ALL' && 'ring-1 ring-teal-500/40 border-teal-300'
          )}
        >
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Total Active Products
            </CardTitle>
            <Package className="w-4 h-4 text-slate-700" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono text-slate-900">
              {summary.totalActiveProducts.toLocaleString('en-IN')}
            </div>
            <p className="text-[11px] text-slate-500 mt-1">Active catalog SKUs</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Total Physical Units
            </CardTitle>
            <Boxes className="w-4 h-4 text-blue-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono text-slate-900">
              {summary.totalPhysicalUnits.toLocaleString('en-IN')}
            </div>
            <p className="text-[11px] text-slate-500 mt-1">On-hand shelf quantity</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Total Inventory Valuation
            </CardTitle>
            <IndianRupee className="w-4 h-4 text-emerald-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono text-slate-900">
              {formatCurrencyINR(summary.totalInventoryValuation)}
            </div>
            <p className="text-[11px] text-slate-500 mt-1">At applicable purchase cost</p>
          </CardContent>
        </Card>

        <Card
          onClick={() =>
            setStatusFilter(prev => (prev === 'LOW_STOCK' ? 'ALL' : 'LOW_STOCK'))
          }
          className={cn(
            'border-slate-200 shadow-sm cursor-pointer transition-all hover:border-amber-300',
            statusFilter === 'LOW_STOCK' && 'ring-1 ring-amber-500/50 border-amber-400 bg-amber-50/30'
          )}
        >
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Low Stock Products
            </CardTitle>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono text-amber-600">
              {summary.lowStockProducts.toLocaleString('en-IN')}
            </div>
            <p className="text-[11px] text-slate-500 mt-1">At or below reorder level</p>
          </CardContent>
        </Card>

        <Card
          onClick={() =>
            setStatusFilter(prev => (prev === 'OUT_OF_STOCK' ? 'ALL' : 'OUT_OF_STOCK'))
          }
          className={cn(
            'border-slate-200 shadow-sm cursor-pointer transition-all hover:border-rose-300',
            statusFilter === 'OUT_OF_STOCK' && 'ring-1 ring-rose-500/50 border-rose-400 bg-rose-50/30'
          )}
        >
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Out of Stock Products
            </CardTitle>
            <XCircle className="w-4 h-4 text-rose-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono text-rose-600">
              {summary.outOfStockProducts.toLocaleString('en-IN')}
            </div>
            <p className="text-[11px] text-slate-500 mt-1">Zero physical units</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Incoming PO Quantity
            </CardTitle>
            <Truck className="w-4 h-4 text-indigo-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono text-indigo-600">
              {summary.incomingPOQuantity.toLocaleString('en-IN')}
            </div>
            <p className="text-[11px] text-slate-500 mt-1">Ordered, awaiting receipt</p>
          </CardContent>
        </Card>
      </div>

      {/* Product-Centric Retail Inventory Table Card */}
      <Card className="border-slate-200 shadow-sm bg-white">
        <CardHeader className="pb-4 border-b border-slate-100">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div>
              <CardTitle className="text-lg font-bold text-slate-900">
                Store Stock Overview
              </CardTitle>
              <CardDescription className="text-xs text-slate-500">
                Showing {filteredRows.length} of {allRows.length} active store product(s). Pending purchase orders appear only under Incoming Stock until goods receipt is confirmed.
              </CardDescription>
            </div>

            {/* Search, Category, Stock Status & Sort Controls */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search name, SKU, barcode..."
                  className="pl-9 h-9 bg-slate-50/70 border-slate-200 text-sm"
                />
              </div>

              <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                <SelectTrigger className="w-full sm:w-44 h-9 bg-slate-50/70 border-slate-200 text-xs font-medium">
                  <SelectValue placeholder="All Categories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Categories</SelectItem>
                  {categories.map(cat => (
                    <SelectItem key={cat} value={cat}>
                      {cat}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={statusFilter}
                onValueChange={val => setStatusFilter(val as 'ALL' | RetailStockStatus)}
              >
                <SelectTrigger className="w-full sm:w-40 h-9 bg-slate-50/70 border-slate-200 text-xs font-medium">
                  <SelectValue placeholder="All Statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Statuses</SelectItem>
                  <SelectItem value="IN_STOCK">In Stock</SelectItem>
                  <SelectItem value="LOW_STOCK">Low Stock</SelectItem>
                  <SelectItem value="OUT_OF_STOCK">Out of Stock</SelectItem>
                </SelectContent>
              </Select>

              <Select value={sortBy} onValueChange={val => setSortBy(val as RetailSortOption)}>
                <SelectTrigger className="w-full sm:w-48 h-9 bg-slate-50/70 border-slate-200 text-xs font-medium">
                  <div className="flex items-center gap-1.5">
                    <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                    <SelectValue placeholder="Sort by" />
                  </div>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NAME_ASC">Product Name (A–Z)</SelectItem>
                  <SelectItem value="NAME_DESC">Product Name (Z–A)</SelectItem>
                  <SelectItem value="STOCK_ASC">Stock Qty (Low–High)</SelectItem>
                  <SelectItem value="STOCK_DESC">Stock Qty (High–Low)</SelectItem>
                  <SelectItem value="VALUE_DESC">Stock Value (High–Low)</SelectItem>
                </SelectContent>
              </Select>

              {hasActiveFilters && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={resetFilters}
                  className="h-9 px-2.5 text-xs text-slate-600 hover:text-slate-900"
                >
                  <X className="w-3.5 h-3.5 mr-1" />
                  Clear
                </Button>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {/* Desktop Table View */}
          <div className="hidden md:block overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50/80">
                <TableRow className="border-slate-100 whitespace-nowrap">
                  <TableHead className="font-bold text-slate-700 text-xs uppercase tracking-wider pl-6">
                    Product Name
                  </TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs uppercase tracking-wider">
                    SKU / Barcode
                  </TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs uppercase tracking-wider">
                    Category
                  </TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs uppercase tracking-wider text-right">
                    Current Stock
                  </TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs uppercase tracking-wider text-right">
                    Incoming Stock
                  </TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs uppercase tracking-wider text-right">
                    Available Stock
                  </TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs uppercase tracking-wider text-right">
                    Reorder Level
                  </TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs uppercase tracking-wider text-center">
                    Reorder Status
                  </TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs uppercase tracking-wider text-right">
                    Stock Value
                  </TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs uppercase tracking-wider text-right pr-6">
                    Actions
                  </TableHead>
                </TableRow>
              </TableHeader>

              <TableBody>
                {isLoading ? (
                  Array.from({ length: 6 }).map((_, idx) => (
                    <TableRow key={`loading-${idx}`} className="animate-pulse">
                      <TableCell colSpan={10} className="h-14 bg-slate-50/40" />
                    </TableRow>
                  ))
                ) : paginatedRows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={10} className="py-14 text-center text-slate-400 text-sm">
                      {allRows.length === 0
                        ? 'No products found for this store yet. Add products to your catalog or confirm a Goods Receipt.'
                        : 'No inventory records match the selected filters.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedRows.map(row => (
                    <TableRow
                      key={row.productId}
                      className="border-slate-100 hover:bg-slate-50/70 transition-colors"
                    >
                      <TableCell className="pl-6 py-3.5">
                        <div className="flex flex-col">
                          <span className="font-semibold text-slate-900 text-sm">
                            {row.productName}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {[row.brand, row.uom].filter(Boolean).join(' • ')}
                          </span>
                        </div>
                      </TableCell>

                      <TableCell className="font-mono text-xs text-slate-600">
                        <div>{row.sku || '—'}</div>
                        {row.barcode && (
                          <div className="text-[10px] text-slate-400">{row.barcode}</div>
                        )}
                      </TableCell>

                      <TableCell className="text-xs font-medium text-slate-700">
                        {row.category}
                      </TableCell>

                      <TableCell className="text-right font-mono font-bold text-slate-900">
                        {row.currentStock.toLocaleString('en-IN')}{' '}
                        <span className="text-[11px] font-normal text-slate-400">{row.uom}</span>
                      </TableCell>

                      <TableCell className="text-right font-mono text-xs">
                        {row.incomingStock > 0 ? (
                          <span className="font-semibold text-indigo-600">
                            +{row.incomingStock.toLocaleString('en-IN')}
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </TableCell>

                      <TableCell className="text-right font-mono font-bold text-teal-700">
                        {row.availableStock.toLocaleString('en-IN')}
                      </TableCell>

                      <TableCell className="text-right font-mono text-xs text-slate-600">
                        {row.reorderLevel.toLocaleString('en-IN')}
                      </TableCell>

                      <TableCell className="text-center">{renderStatusBadge(row)}</TableCell>

                      <TableCell className="text-right font-mono font-semibold text-slate-900">
                        {formatCurrencyINR(row.stockValue)}
                      </TableCell>

                      <TableCell className="text-right pr-6">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => navigate(`/products?productId=${row.productId}`)}
                            className="h-8 px-2.5 text-xs gap-1 border-slate-200"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            View Product
                          </Button>
                          {canManageInventory && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openAdjustModal(row)}
                              className="h-8 px-2.5 text-xs gap-1 border-slate-200 hover:border-teal-300 hover:text-teal-700"
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5" />
                              Adjust Stock
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          {/* Mobile Card View */}
          <div className="md:hidden divide-y divide-slate-100">
            {isLoading ? (
              <div className="p-6 text-center text-sm text-slate-400">Loading store inventory...</div>
            ) : paginatedRows.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                No inventory records match the selected filters.
              </div>
            ) : (
              paginatedRows.map(row => (
                <div key={row.productId} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900 text-sm">{row.productName}</p>
                      <p className="text-xs text-slate-500">
                        {row.category} • {row.sku || 'No SKU'}
                      </p>
                    </div>
                    {renderStatusBadge(row)}
                  </div>

                  <div className="grid grid-cols-3 gap-2 bg-slate-50 rounded-xl p-3 text-xs">
                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">
                        Current
                      </span>
                      <span className="font-mono font-bold text-slate-900">
                        {row.currentStock} {row.uom}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">
                        Incoming PO
                      </span>
                      <span className="font-mono font-semibold text-indigo-600">
                        {row.incomingStock > 0 ? `+${row.incomingStock}` : '0'}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">
                        Value
                      </span>
                      <span className="font-mono font-bold text-slate-900">
                        {formatCurrencyINR(row.stockValue)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>
                      Available: <strong className="text-teal-700">{row.availableStock}</strong> • Reorder Level:{' '}
                      <strong>{row.reorderLevel}</strong>
                    </span>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => navigate(`/products?productId=${row.productId}`)}
                      className="h-8 text-xs gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      View Product
                    </Button>
                    {canManageInventory && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openAdjustModal(row)}
                        className="h-8 text-xs gap-1"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        Adjust Stock
                      </Button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Pagination */}
          {filteredRows.length > ITEMS_PER_PAGE && (
            <div className="px-6 py-4 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 bg-slate-50/40">
              <p className="text-xs font-medium text-slate-500">
                Page {currentPage} of {totalPages} • Showing{' '}
                {(currentPage - 1) * ITEMS_PER_PAGE + 1}–
                {Math.min(currentPage * ITEMS_PER_PAGE, filteredRows.length)} of{' '}
                {filteredRows.length} products
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  className="h-8 text-xs"
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage === totalPages}
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  className="h-8 text-xs"
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Retail Stock Adjustment Modal */}
      <Dialog open={isAdjustModalOpen} onOpenChange={setIsAdjustModalOpen}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle className="text-xl font-serif italic">Adjust Store Stock</DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Adjustments update physical store inventory and append an immutable audit entry to the Stock Ledger.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAdjustStockSubmit} className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Product</Label>
              <Select
                value={adjustRow?.productId || ''}
                onValueChange={val => {
                  const found = allRows.find(r => r.productId === val) || null;
                  setAdjustRow(found);
                }}
              >
                <SelectTrigger className="h-10">
                  <SelectValue placeholder="Select product" />
                </SelectTrigger>
                <SelectContent>
                  {allRows.map(r => (
                    <SelectItem key={r.productId} value={r.productId}>
                      {r.productName} ({r.currentStock} {r.uom})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {adjustRow && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs flex items-center justify-between">
                <div>
                  <div className="font-semibold text-slate-900">{adjustRow.productName}</div>
                  <div className="text-slate-500 font-mono">
                    SKU: {adjustRow.sku || '—'} • Category: {adjustRow.category}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] uppercase text-slate-400 font-bold">Current</div>
                  <div className="font-mono font-bold text-slate-900 text-sm">
                    {adjustRow.currentStock} {adjustRow.uom}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Adjustment Mode</Label>
                <Select
                  value={adjustMode}
                  onValueChange={v => setAdjustMode(v as 'INCREMENT' | 'DECREMENT' | 'SET')}
                >
                  <SelectTrigger className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="INCREMENT">Add Stock (+)</SelectItem>
                    <SelectItem value="DECREMENT">Remove Stock (-)</SelectItem>
                    <SelectItem value="SET">Set Exact Count (=)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">
                  {adjustMode === 'SET' ? 'New Physical Qty' : 'Quantity'}
                </Label>
                <Input
                  type="number"
                  min={adjustMode === 'SET' ? 0 : 0.01}
                  step="any"
                  value={adjustQty}
                  onChange={e => setAdjustQty(e.target.value)}
                  placeholder="Enter quantity"
                  required
                  className="h-10 font-mono"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Reason / Remarks*</Label>
              <Input
                value={adjustRemarks}
                onChange={e => setAdjustRemarks(e.target.value)}
                placeholder="e.g. Physical shelf count correction, Damaged packet write-off"
                required
                className="h-10"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsAdjustModalOpen(false)}
                disabled={isAdjustSubmitting}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isAdjustSubmitting || !adjustRow}
                className="bg-teal-600 hover:bg-teal-700 text-white"
              >
                {isAdjustSubmitting ? 'Saving...' : 'Apply Adjustment'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Non-Destructive Stock Reconciliation Preview Modal */}
      <Dialog open={isReconcileOpen} onOpenChange={setIsReconcileOpen}>
        <DialogContent className="sm:max-w-[540px]">
          <DialogHeader>
            <DialogTitle className="text-xl font-serif italic flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-teal-600" />
              Inventory Consistency Check
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Non-destructive audit comparing store stock documents against verified GRNs, POS sales, and stock ledger entries.
            </DialogDescription>
          </DialogHeader>

          {isReconciling && !reconcilePreview ? (
            <div className="py-8 text-center text-sm text-slate-500">
              Scanning store stock records and movements...
            </div>
          ) : reconcilePreview ? (
            <div className="space-y-4 py-2 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] uppercase text-slate-400 font-bold">Products</div>
                  <div className="text-lg font-mono font-bold text-slate-900">
                    {reconcilePreview.summary.totalProductsScanned}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] uppercase text-slate-400 font-bold">Stock Syncs</div>
                  <div className="text-lg font-mono font-bold text-amber-600">
                    {reconcilePreview.summary.stockMismatchesFound}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] uppercase text-slate-400 font-bold">Ledger Enrich</div>
                  <div className="text-lg font-mono font-bold text-indigo-600">
                    {reconcilePreview.summary.movementsMissingIdentityOrProject}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] uppercase text-slate-400 font-bold">PO Enrich</div>
                  <div className="text-lg font-mono font-bold text-slate-700">
                    {reconcilePreview.summary.poItemsMissingName}
                  </div>
                </div>
              </div>

              {reconcilePreview.actions.length === 0 ? (
                <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-emerald-800">
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <span>All store stock documents, ledger movements, and PO items are already synchronized.</span>
                </div>
              ) : (
                <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                  {reconcilePreview.actions.slice(0, 25).map((act, idx) => (
                    <div key={`${act.docId}-${idx}`} className="p-2.5 flex flex-col gap-0.5">
                      <div className="font-semibold text-slate-900">
                        {act.productName || act.docId}
                      </div>
                      <div className="text-slate-500">{act.reason}</div>
                    </div>
                  ))}
                  {reconcilePreview.actions.length > 25 && (
                    <div className="p-2.5 text-center text-slate-400">
                      +{reconcilePreview.actions.length - 25} more action(s)
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : null}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsReconcileOpen(false)}
              disabled={isReconciling}
            >
              Close
            </Button>
            {reconcilePreview && reconcilePreview.actions.length > 0 && (
              <Button
                onClick={handleApplyReconciliation}
                disabled={isReconciling}
                className="bg-teal-600 hover:bg-teal-700 text-white"
              >
                {isReconciling ? 'Syncing...' : `Apply ${reconcilePreview.actions.length} Safe Update(s)`}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
