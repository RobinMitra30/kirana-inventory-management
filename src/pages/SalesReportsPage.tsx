import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  FileSpreadsheet,
  IndianRupee,
  Layers,
  Package,
  Receipt,
  RotateCcw,
  Search,
  TrendingUp
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
import { ProductService, SalesBillingService, SalesImportService } from '@/services/store';
import { Product, SalesImport, SalesInvoice, SalesRecord, SalesReturn } from '@/types';
import { useAuth } from '@/lib/auth-context';
import {
  SalesSourceFilter,
  SalesTrendGranularity,
  computeSalesAnalytics
} from '@/utils/salesAnalytics';
import { SalesImportHistoryPanel } from '@/components/SalesImportHistoryPanel';

type DatePreset = 'ALL' | 'TODAY' | '7D' | '30D' | 'THIS_MONTH' | '90D' | 'CUSTOM';

function toIsoDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getPresetDates(preset: DatePreset): { startDate: string; endDate: string } {
  const now = new Date();
  const todayStr = toIsoDate(now);

  switch (preset) {
    case 'TODAY':
      return { startDate: todayStr, endDate: todayStr };
    case '7D': {
      const start = new Date(now);
      start.setDate(start.getDate() - 6);
      return { startDate: toIsoDate(start), endDate: todayStr };
    }
    case '30D': {
      const start = new Date(now);
      start.setDate(start.getDate() - 29);
      return { startDate: toIsoDate(start), endDate: todayStr };
    }
    case 'THIS_MONTH': {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return { startDate: toIsoDate(start), endDate: todayStr };
    }
    case '90D': {
      const start = new Date(now);
      start.setDate(start.getDate() - 89);
      return { startDate: toIsoDate(start), endDate: todayStr };
    }
    case 'ALL':
    default:
      return { startDate: '', endDate: '' };
  }
}

export default function SalesReportsPage() {
  const navigate = useNavigate();
  const { profile, shop } = useAuth();
  const shopId = profile?.shopId || shop?.shopId || '';

  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);
  const [returns, setReturns] = useState<SalesReturn[]>([]);
  const [salesRecords, setSalesRecords] = useState<SalesRecord[]>([]);
  const [salesImports, setSalesImports] = useState<SalesImport[]>([]);
  const [products, setProducts] = useState<Product[]>([]);

  const [datePreset, setDatePreset] = useState<DatePreset>('ALL');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [sourceFilter, setSourceFilter] = useState<SalesSourceFilter>('ALL');
  const [trendGranularity, setTrendGranularity] = useState<SalesTrendGranularity>('DAILY');
  const [productSearch, setProductSearch] = useState<string>('');

  useEffect(() => {
    if (!shopId) {
      setInvoices([]);
      setReturns([]);
      setSalesRecords([]);
      setSalesImports([]);
      setProducts([]);
      return;
    }

    const unsubInvoices = SalesBillingService.subscribeInvoices(shopId, setInvoices);
    const unsubReturns = SalesBillingService.subscribeReturns(shopId, setReturns);
    const unsubRecords = SalesImportService.subscribeSalesRecords(shopId, setSalesRecords);
    const unsubImports = SalesImportService.subscribeImports(shopId, setSalesImports);
    const unsubProducts = ProductService.subscribe(setProducts, { shopId });

    return () => {
      unsubInvoices();
      unsubReturns();
      unsubRecords();
      unsubImports();
      unsubProducts();
    };
  }, [shopId]);

  const handlePresetChange = (value: DatePreset) => {
    setDatePreset(value);
    if (value === 'CUSTOM') return;
    const range = getPresetDates(value);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
  };

  const handleResetFilters = () => {
    setDatePreset('ALL');
    setStartDate('');
    setEndDate('');
    setSourceFilter('ALL');
    setProductSearch('');
  };

  const analytics = useMemo(
    () =>
      computeSalesAnalytics({
        shopId,
        products,
        salesInvoices: invoices,
        salesReturns: returns,
        salesRecords,
        salesImports,
        startDate,
        endDate,
        sourceFilter
      }),
    [shopId, products, invoices, returns, salesRecords, salesImports, startDate, endDate, sourceFilter]
  );

  const activeTrendSeries = useMemo(() => {
    if (trendGranularity === 'WEEKLY') return analytics.trends.weekly;
    if (trendGranularity === 'MONTHLY') return analytics.trends.monthly;
    return analytics.trends.daily;
  }, [analytics.trends, trendGranularity]);

  const filteredProductReports = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return analytics.productReports;
    return analytics.productReports.filter(
      (p) =>
        p.productName.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [analytics.productReports, productSearch]);

  const { overview } = analytics;

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Sales Reports & Analytics
          </h1>
          <p className="text-slate-500 text-sm mt-1">
            Unified revenue, unit velocity, product performance, and import audit history across POS billing and imported sales data.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate('/billing/history')}
            className="h-9 rounded-xl text-xs font-semibold gap-1.5 whitespace-nowrap"
          >
            <Receipt className="w-3.5 h-3.5" />
            Bills & Imported Records
          </Button>
          <Button
            type="button"
            onClick={() => navigate('/inventory/sales-import')}
            className="h-9 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-semibold gap-1.5 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Import Sales Data
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <Card className="border-slate-200 shadow-xs">
        <CardContent className="p-4 flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider flex items-center gap-1">
              <Calendar className="w-3 h-3" /> Period
            </label>
            <Select value={datePreset} onValueChange={(v) => handlePresetChange(v as DatePreset)}>
              <SelectTrigger className="w-[150px] h-9 text-xs bg-white">
                <SelectValue placeholder="All Time" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Time</SelectItem>
                <SelectItem value="TODAY">Today</SelectItem>
                <SelectItem value="7D">Last 7 Days</SelectItem>
                <SelectItem value="30D">Last 30 Days</SelectItem>
                <SelectItem value="THIS_MONTH">This Month</SelectItem>
                <SelectItem value="90D">Last 90 Days</SelectItem>
                <SelectItem value="CUSTOM">Custom Range</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider block">
              Start Date
            </label>
            <Input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setDatePreset('CUSTOM');
              }}
              className="h-9 w-[150px] text-xs bg-white"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider block">
              End Date
            </label>
            <Input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setDatePreset('CUSTOM');
              }}
              className="h-9 w-[150px] text-xs bg-white"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider flex items-center gap-1">
              <Layers className="w-3 h-3" /> Source
            </label>
            <Select
              value={sourceFilter}
              onValueChange={(v) => setSourceFilter(v as SalesSourceFilter)}
            >
              <SelectTrigger className="w-[175px] h-9 text-xs bg-white">
                <SelectValue placeholder="All Sources" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Sources (POS + Import)</SelectItem>
                <SelectItem value="POS_INVOICE">POS Billing Only</SelectItem>
                <SelectItem value="SALES_IMPORT">Imported Sales Only</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {(datePreset !== 'ALL' || startDate || endDate || sourceFilter !== 'ALL' || productSearch) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleResetFilters}
              className="h-9 text-xs text-slate-600 hover:text-slate-900 gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </Button>
          )}
        </CardContent>
      </Card>

      {/* Sales Overview KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-slate-200 shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Total Sales Revenue
            </CardTitle>
            <IndianRupee className="w-4 h-4 text-teal-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              ₹{overview.totalRevenue.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              POS: ₹{overview.posRevenue.toFixed(2)} · Import: ₹{overview.importedRevenue.toFixed(2)}
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Total Units Sold
            </CardTitle>
            <Package className="w-4 h-4 text-orange-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {overview.totalUnitsSold.toLocaleString()}
            </div>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              POS: {overview.posUnitsSold.toLocaleString()} · Import: {overview.importedUnitsSold.toLocaleString()}
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Sales Transactions & Records
            </CardTitle>
            <Receipt className="w-4 h-4 text-slate-700" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {overview.posTransactionCount} POS
              <span className="text-sm font-normal text-slate-500 ml-2">
                / {overview.importedRecordCount} Imported
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              {overview.posTransactionCount} POS invoice{overview.posTransactionCount === 1 ? '' : 's'} ·{' '}
              {overview.importedRecordCount} imported row{overview.importedRecordCount === 1 ? '' : 's'}
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Avg. Transaction Value
            </CardTitle>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {overview.isAverageTransactionValueSupported && overview.averageTransactionValue !== null
                ? `₹${overview.averageTransactionValue.toLocaleString('en-IN', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                  })}`
                : 'N/A'}
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              {overview.averageTransactionValueNote}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Daily, Weekly & Monthly Sales Trends */}
      <Card className="border-slate-200 shadow-xs">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <CardTitle className="text-base font-bold text-slate-900">
              Sales Revenue & Volume Trends
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Compare finalized POS invoice revenue against imported sales records by period.
            </CardDescription>
          </div>
          <div className="inline-flex items-center rounded-xl border border-slate-200 p-1 bg-slate-50 shrink-0">
            {(['DAILY', 'WEEKLY', 'MONTHLY'] as SalesTrendGranularity[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setTrendGranularity(mode)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  trendGranularity === mode
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {mode === 'DAILY' ? 'Daily' : mode === 'WEEKLY' ? 'Weekly' : 'Monthly'}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="pt-6 space-y-6">
          {activeTrendSeries.length === 0 ? (
            <div className="text-center py-12 text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
              No sales data found for the selected period and source filters.
            </div>
          ) : (
            <>
              <div className="h-[280px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={activeTrendSeries}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="label" fontSize={11} axisLine={false} tickLine={false} />
                    <YAxis
                      fontSize={11}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `₹${Number(v).toLocaleString()}`}
                    />
                    <Tooltip
                      formatter={(val: any, name: any) => [
                        `₹${Number(val || 0).toLocaleString('en-IN', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2
                        })}`,
                        String(name)
                      ]}
                      contentStyle={{
                        borderRadius: '0.75rem',
                        border: '1px solid #e2e8f0',
                        fontSize: '12px'
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    {sourceFilter !== 'SALES_IMPORT' && (
                      <Bar
                        name="POS Billing Revenue"
                        dataKey="posRevenue"
                        stackId="rev"
                        fill="#0d9488"
                        radius={[0, 0, 0, 0]}
                      />
                    )}
                    {sourceFilter !== 'POS_INVOICE' && (
                      <Bar
                        name="Imported Sales Revenue"
                        dataKey="importedRevenue"
                        stackId="rev"
                        fill="#f59e0b"
                        radius={[4, 4, 0, 0]}
                      />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <Table>
                  <TableHeader className="bg-slate-50">
                    <TableRow>
                      <TableHead className="text-xs font-semibold text-slate-700">Period</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">POS Revenue</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Imported Revenue</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Total Revenue</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Units Sold</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">POS Bills / Import Rows</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activeTrendSeries.map((pt) => (
                      <TableRow key={pt.bucketKey}>
                        <TableCell className="text-xs font-semibold text-slate-900">
                          {pt.label}
                        </TableCell>
                        <TableCell className="font-mono text-xs tabular-nums text-right text-slate-700">
                          ₹{pt.posRevenue.toFixed(2)}
                        </TableCell>
                        <TableCell className="font-mono text-xs tabular-nums text-right text-slate-700">
                          ₹{pt.importedRevenue.toFixed(2)}
                        </TableCell>
                        <TableCell className="font-mono text-xs tabular-nums text-right font-semibold text-slate-900">
                          ₹{pt.totalRevenue.toFixed(2)}
                        </TableCell>
                        <TableCell className="font-mono text-xs tabular-nums text-right text-slate-800">
                          {pt.totalUnits.toLocaleString()}
                        </TableCell>
                        <TableCell className="font-mono text-xs tabular-nums text-right text-slate-600">
                          {pt.posTransactions} POS · {pt.importedRecords} Imported
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Top-Selling & Low-Selling Highlights */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="border-slate-200 shadow-xs">
          <CardHeader className="pb-3 border-b border-slate-100">
            <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <ArrowUpRight className="w-4 h-4 text-emerald-600" />
              Top-Selling Products
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Highest-revenue items across finalized POS invoices and imported sales records.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            {analytics.topSellingProducts.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                No product sales recorded in the selected window.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {analytics.topSellingProducts.map((item) => (
                  <div
                    key={item.productId}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {item.productName}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500">
                        {item.sku} · {item.salesRecordCount} record{item.salesRecordCount === 1 ? '' : 's'}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-bold font-mono tabular-nums text-slate-900">
                        ₹{item.totalRevenue.toFixed(2)}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-emerald-700">
                        {item.quantitySold} {item.uom}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-xs">
          <CardHeader className="pb-3 border-b border-slate-100">
            <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <ArrowDownRight className="w-4 h-4 text-amber-600" />
              Low-Selling & Slow-Moving Products
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Active catalog items with lowest unit movement in the selected period.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            {analytics.lowSellingProducts.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                No active catalog products available for comparison.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {analytics.lowSellingProducts.map((item) => (
                  <div
                    key={item.productId}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {item.productName}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500">
                        {item.sku} · {item.salesRecordCount} record{item.salesRecordCount === 1 ? '' : 's'}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-bold font-mono tabular-nums text-slate-900">
                        ₹{item.totalRevenue.toFixed(2)}
                      </p>
                      <p
                        className={`text-[11px] font-mono tabular-nums ${
                          item.quantitySold === 0 ? 'text-amber-700 font-semibold' : 'text-slate-600'
                        }`}
                      >
                        {item.quantitySold} {item.uom}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Product-wise Sales Reports Table */}
      <Card className="border-slate-200 shadow-xs">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <CardTitle className="text-base font-bold text-slate-900">
              Product-wise Sales Reports
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Complete SKU-level breakdown of quantities sold, sales revenue, and record counts.
            </CardDescription>
          </div>
          <div className="relative w-full sm:w-[260px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <Input
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              placeholder="Search product or SKU..."
              className="pl-9 h-9 text-xs"
            />
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead className="text-xs font-semibold text-slate-700">Product Name</TableHead>
                  <TableHead className="text-xs font-semibold text-slate-700">SKU</TableHead>
                  <TableHead className="text-xs font-semibold text-slate-700">Category</TableHead>
                  <TableHead className="text-xs font-semibold text-slate-700 text-right">Qty Sold</TableHead>
                  <TableHead className="text-xs font-semibold text-slate-700 text-right">POS / Import Qty</TableHead>
                  <TableHead className="text-xs font-semibold text-slate-700 text-right">Sales Records</TableHead>
                  <TableHead className="text-xs font-semibold text-slate-700 text-right">Sales Revenue</TableHead>
                  <TableHead className="text-xs font-semibold text-slate-700 text-right">Share</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredProductReports.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center py-8 text-xs text-slate-500">
                      No matching products or sales records found.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredProductReports.map((row) => (
                    <TableRow key={row.productId}>
                      <TableCell className="text-xs font-semibold text-slate-900">
                        {row.productName}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-600">{row.sku}</TableCell>
                      <TableCell className="text-xs text-slate-600">{row.category}</TableCell>
                      <TableCell className="font-mono text-xs font-semibold text-slate-900 text-right tabular-nums">
                        {row.quantitySold.toLocaleString()} {row.uom}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-500 text-right tabular-nums">
                        {row.posQuantitySold} / {row.importedQuantitySold}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-700 text-right tabular-nums">
                        {row.salesRecordCount}
                      </TableCell>
                      <TableCell className="font-mono text-xs font-semibold text-slate-900 text-right tabular-nums">
                        ₹{row.totalRevenue.toFixed(2)}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-500 text-right tabular-nums">
                        {row.revenueSharePct.toFixed(1)}%
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Sales Import History & Error Inspection */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Sales Import History</h2>
            <p className="text-xs text-slate-500">
              Audit all uploaded sales files, row outcomes, and inspect failed or skipped row errors.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => navigate('/inventory/sales-import')}
            className="h-8 text-xs font-semibold gap-1.5 whitespace-nowrap self-start sm:self-auto"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Upload New Sales File
          </Button>
        </div>

        <SalesImportHistoryPanel imports={salesImports} shopId={shopId} />
      </div>
    </div>
  );
}
