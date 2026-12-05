import React, { useState, useEffect } from 'react';
import { 
  Package, 
  ShoppingCart, 
  Truck, 
  AlertTriangle, 
  TrendingUp, 
  ArrowRight, 
  Store, 
  Sparkles,
  ShieldCheck,
  Plus,
  RefreshCw,
  IndianRupee
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/auth-context';
import { Product, PurchaseOrder, Stock, Supplier, StockMovement, GRN, SalesInvoice, SalesRecord, SalesReturn, SalesImport, MAIN_WAREHOUSE_PROJECT_ID } from '@/types';
import { ProductService, POService, InventoryService, SupplierService, MovementService, GRNService, SalesBillingService, SalesImportService } from '@/services/store';
import { calculateStockForProduct, filterTenantScoped } from '@/utils/inventory';
import { computeSalesAnalytics } from '@/utils/salesAnalytics';
import { formatDateIndian } from "@/utils/dateFormatter";

export default function Dashboard() {
  const navigate = useNavigate();
  const { profile, shop, user, loading: authLoading } = useAuth();
  const shopId = profile?.shopId || shop?.shopId || '';

  const [products, setProducts] = useState<Product[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [grns, setGrns] = useState<GRN[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [salesInvoices, setSalesInvoices] = useState<SalesInvoice[]>([]);
  const [salesReturns, setSalesReturns] = useState<SalesReturn[]>([]);
  const [salesRecords, setSalesRecords] = useState<SalesRecord[]>([]);
  const [salesImports, setSalesImports] = useState<SalesImport[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) {
      setLoading(true);
      return;
    }
    if (!shopId) {
      setProducts([]);
      setPurchaseOrders([]);
      setStocks([]);
      setMovements([]);
      setGrns([]);
      setSuppliers([]);
      setSalesInvoices([]);
      setSalesReturns([]);
      setSalesRecords([]);
      setSalesImports([]);
      setLoading(false);
      return;
    }

    let isActive = true;
    const unsubProducts = ProductService.subscribe(
      (items) => { if (isActive) setProducts(items); },
      { shopId }
    );
    const unsubPOs = POService.subscribe(
      (items) => { if (isActive) setPurchaseOrders(items); },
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
    const unsubGrns = GRNService.subscribe(
      (items) => { if (isActive) setGrns(items); },
      { shopId }
    );
    const unsubSuppliers = SupplierService.subscribe(shopId, (items) => {
      if (isActive) setSuppliers(items);
    });
    const unsubInvoices = SalesBillingService.subscribeInvoices(shopId, (items) => {
      if (isActive) setSalesInvoices(items);
    });
    const unsubReturns = SalesBillingService.subscribeReturns(shopId, (items) => {
      if (isActive) setSalesReturns(items);
    });
    const unsubSalesRecords = SalesImportService.subscribeSalesRecords(shopId, (items) => {
      if (isActive) setSalesRecords(items);
    });
    const unsubSalesImports = SalesImportService.subscribeImports(shopId, (items) => {
      if (isActive) setSalesImports(items);
    });

    const timer = setTimeout(() => {
      if (isActive) setLoading(false);
    }, 300);

    return () => {
      isActive = false;
      unsubProducts();
      unsubPOs();
      unsubStocks();
      unsubMovements();
      unsubGrns();
      unsubSuppliers();
      unsubInvoices();
      unsubReturns();
      unsubSalesRecords();
      unsubSalesImports();
      clearTimeout(timer);
    };
  }, [authLoading, shopId]);


  if (loading) {
    return (
      <div className="flex justify-center items-center h-[60vh]">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-teal-600"></div>
        <span className="ml-3 text-slate-500 font-medium">Loading store dashboard...</span>
      </div>
    );
  }

  const scopedProducts = filterTenantScoped(products as any[], shopId) as Product[];
  const scopedPOs = filterTenantScoped(purchaseOrders as any[], shopId) as PurchaseOrder[];

  const stockByProductId = new Map<string, number>();
  scopedProducts.forEach(p => {
    const info = calculateStockForProduct(
      p.id,
      MAIN_WAREHOUSE_PROJECT_ID,
      movements,
      scopedPOs,
      grns,
      [],
      p.purchasePrice || p.unitPrice || 0,
      stocks,
      shopId
    );
    stockByProductId.set(p.id, info.currentStock);
  });

  const totalProducts = scopedProducts.length;
  const totalStockQty = Array.from(stockByProductId.values()).reduce((sum, q) => sum + q, 0);
  const activeOrders = scopedPOs.filter(po =>
    ['DRAFT', 'PENDING', 'PRICE_VERIFICATION_REQUIRED', 'APPROVED', 'SHIPPED', 'PARTIAL_RECEIVED', 'PARTIALLY_RECEIVED'].includes(po.status)
  ).length;
  const totalVendors = suppliers.length;

  // Low stock calculation using authoritative stock resolution
  const lowStockProducts = scopedProducts.filter(p => {
    const qty = stockByProductId.get(p.id) || 0;
    return qty <= (p.minStockLevel || 5);
  });

  const recentOrders = [...scopedPOs].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 5);
  const salesOverview = computeSalesAnalytics({
    shopId,
    products: scopedProducts,
    salesInvoices,
    salesReturns,
    salesRecords,
    salesImports
  }).overview;

  return (
    <div className="space-y-6 sm:space-y-8 pb-12 antialiased">
      {/* 1. Welcome Section */}
      <div className="bg-gradient-to-r from-teal-600 to-teal-700 rounded-3xl p-6 sm:p-8 text-white shadow-xl shadow-teal-900/10 flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 bg-white/20 backdrop-blur-md px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider">
            <Store className="w-3.5 h-3.5" />
            {shop?.shopName || 'Retail Kirana Shop'}
          </div>
          <h1 className="text-2xl sm:text-3xl md:text-4xl font-extrabold tracking-tight">
            Welcome back, {profile?.name || user?.displayName || 'Merchant'}!
          </h1>
          <p className="text-teal-100 text-sm max-w-xl">
            AI-Assisted Inventory Replenishment & Stock Monitoring is active for your shop. Track low-stock items, purchase orders, and supplier replenishment below.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button 
            onClick={() => navigate('/products')}
            className="bg-white text-teal-900 hover:bg-teal-50 font-bold rounded-2xl h-11 px-5 shadow-md transition-all gap-2"
          >
            <Plus className="w-4 h-4" />
            Add Product
          </Button>
          <Button 
            onClick={() => navigate('/orders')}
            className="bg-teal-800/60 hover:bg-teal-800 text-white border border-teal-500/30 font-bold rounded-2xl h-11 px-5 transition-all gap-2"
          >
            <ShoppingCart className="w-4 h-4" />
            New Purchase Order
          </Button>
        </div>
      </div>

      {/* 2. Inventory & Sales Overview Area (Cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 sm:gap-5">
        <Card 
          onClick={() => navigate('/billing/reports')}
          className="rounded-3xl border-none shadow-xl shadow-teal-950/2 bg-white/60 backdrop-blur-md hover:scale-[1.02] transition-all cursor-pointer group"
        >
          <CardContent className="p-6 flex flex-col justify-between h-36">
            <div className="flex justify-between items-start">
              <p className="text-xs uppercase tracking-wider text-slate-500 font-bold">Total Sales</p>
              <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold group-hover:bg-emerald-600 group-hover:text-white transition-colors">
                <IndianRupee className="w-5 h-5" />
              </div>
            </div>
            <div>
              <h3 className="text-2xl font-black text-slate-900 font-mono tabular-nums">
                ₹{salesOverview.totalRevenue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </h3>
              <p className="text-[11px] text-slate-500 font-medium mt-0.5 tabular-nums">
                {salesOverview.totalUnitsSold.toLocaleString()} units ({salesOverview.posTransactionCount} POS · {salesOverview.importedRecordCount} Imported)
              </p>
            </div>
          </CardContent>
        </Card>

        <Card 
          onClick={() => navigate('/products')}
          className="rounded-3xl border-none shadow-xl shadow-teal-950/2 bg-white/60 backdrop-blur-md hover:scale-[1.02] transition-all cursor-pointer group"
        >
          <CardContent className="p-6 flex flex-col justify-between h-36">
            <div className="flex justify-between items-start">
              <p className="text-xs uppercase tracking-wider text-slate-500 font-bold">Catalog Products</p>
              <div className="w-10 h-10 rounded-2xl bg-teal-50 text-teal-600 flex items-center justify-center font-bold group-hover:bg-teal-600 group-hover:text-white transition-colors">
                <Package className="w-5 h-5" />
              </div>
            </div>
            <div>
              <h3 className="text-3xl font-black text-slate-900 font-mono">{totalProducts}</h3>
              <p className="text-[11px] text-slate-500 font-medium mt-0.5">Active retail SKUs</p>
            </div>
          </CardContent>
        </Card>

        <Card 
          onClick={() => navigate('/inventory/control')}
          className="rounded-3xl border-none shadow-xl shadow-teal-950/2 bg-white/60 backdrop-blur-md hover:scale-[1.02] transition-all cursor-pointer group"
        >
          <CardContent className="p-6 flex flex-col justify-between h-36">
            <div className="flex justify-between items-start">
              <p className="text-xs uppercase tracking-wider text-slate-500 font-bold">Total Stock Units</p>
              <div className="w-10 h-10 rounded-2xl bg-teal-50 text-teal-600 flex items-center justify-center font-bold group-hover:bg-teal-600 group-hover:text-white transition-colors">
                <TrendingUp className="w-5 h-5" />
              </div>
            </div>
            <div>
              <h3 className="text-3xl font-black text-slate-900 font-mono">{totalStockQty.toLocaleString()}</h3>
              <p className="text-[11px] text-slate-500 font-medium mt-0.5">Units in store inventory</p>
            </div>
          </CardContent>
        </Card>

        <Card 
          onClick={() => navigate('/orders')}
          className="rounded-3xl border-none shadow-xl shadow-teal-950/2 bg-white/60 backdrop-blur-md hover:scale-[1.02] transition-all cursor-pointer group"
        >
          <CardContent className="p-6 flex flex-col justify-between h-36">
            <div className="flex justify-between items-start">
              <p className="text-xs uppercase tracking-wider text-slate-500 font-bold">Active Orders</p>
              <div className="w-10 h-10 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold group-hover:bg-amber-600 group-hover:text-white transition-colors">
                <ShoppingCart className="w-5 h-5" />
              </div>
            </div>
            <div>
              <h3 className="text-3xl font-black text-slate-900 font-mono">{activeOrders}</h3>
              <p className="text-[11px] text-amber-600 font-semibold mt-0.5">Pending replenishment</p>
            </div>
          </CardContent>
        </Card>

        <Card 
          onClick={() => navigate('/vendors')}
          className="rounded-3xl border-none shadow-xl shadow-teal-950/2 bg-white/60 backdrop-blur-md hover:scale-[1.02] transition-all cursor-pointer group"
        >
          <CardContent className="p-6 flex flex-col justify-between h-36">
            <div className="flex justify-between items-start">
              <p className="text-xs uppercase tracking-wider text-slate-500 font-bold">Suppliers</p>
              <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold group-hover:bg-blue-600 group-hover:text-white transition-colors">
                <Truck className="w-5 h-5" />
              </div>
            </div>
            <div>
              <h3 className="text-3xl font-black text-slate-900 font-mono">{totalVendors}</h3>
              <p className="text-[11px] text-blue-600 font-semibold mt-0.5">Registered vendors</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 3. Low-Stock Products Section */}
      <Card className="rounded-3xl border-none shadow-xl shadow-teal-950/2 bg-white/60 backdrop-blur-md p-6 sm:p-8">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">Low-Stock Alert</h2>
              <p className="text-xs text-slate-500 font-medium">Products at or below safety stock thresholds</p>
            </div>
          </div>
          <Button 
            variant="outline" 
            onClick={() => navigate('/products')}
            className="rounded-full text-xs font-bold border-slate-200"
          >
            View All Products
          </Button>
        </div>

        {lowStockProducts.length === 0 ? (
          <div className="text-center py-10 bg-white/40 rounded-2xl border border-dashed border-slate-200">
            <ShieldCheck className="w-10 h-10 text-emerald-500 mx-auto mb-2 opacity-80" />
            <p className="text-sm font-bold text-slate-800">All Stock Levels Healthy</p>
            <p className="text-xs text-slate-500 mt-1">No products currently require immediate reordering.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-500 font-bold">
                  <th className="pb-3 pl-3">Product Name</th>
                  <th className="pb-3">SKU / Category</th>
                  <th className="pb-3">Current Stock</th>
                  <th className="pb-3">Min Level</th>
                  <th className="pb-3 text-right pr-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lowStockProducts.slice(0, 5).map(product => {
                  const qty = stockByProductId.get(product.id) || 0;
                  return (
                    <tr key={product.id} className="hover:bg-white/40 transition-colors">
                      <td className="py-3.5 pl-3 font-bold text-slate-900">{product.name}</td>
                      <td className="py-3.5 text-slate-600 font-mono text-xs">{product.sku} ({product.category})</td>
                      <td className="py-3.5 font-bold font-mono text-red-600">{qty} {product.uom || 'Units'}</td>
                      <td className="py-3.5 font-mono text-slate-600">{product.minStockLevel || 5}</td>
                      <td className="py-3.5 text-right pr-3">
                        <Button 
                          onClick={() => navigate('/orders')}
                          size="sm" 
                          className="bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold h-8 px-3"
                        >
                          Reorder
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Grid: Recent Purchase Orders & Supplier Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 4. Recent Purchase Orders */}
        <Card className="rounded-3xl border-none shadow-xl shadow-teal-950/2 bg-white/60 backdrop-blur-md p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
                <ShoppingCart className="w-5 h-5 text-teal-600" />
                Recent Purchase Orders
              </h2>
              <Button 
                variant="ghost" 
                onClick={() => navigate('/orders')}
                className="text-xs font-bold text-teal-700 hover:bg-teal-50 rounded-full"
              >
                View All <ArrowRight className="w-3.5 h-3.5 ml-1" />
              </Button>
            </div>

            {recentOrders.length === 0 ? (
              <div className="text-center py-8 text-slate-500 text-xs font-medium bg-white/40 rounded-2xl">
                No purchase orders created yet.
              </div>
            ) : (
              <div className="space-y-3">
                {recentOrders.map(po => (
                  <div key={po.id} className="flex items-center justify-between p-4 bg-white/50 rounded-2xl border border-white/60 shadow-xs">
                    <div>
                      <p className="text-xs font-bold text-slate-900 font-mono">{po.poNumber}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">{formatDateIndian(po.createdAt, true)}</p>
                    </div>
                    <div className="text-right">
                      <span className={`inline-flex px-2.5 py-1 rounded-full text-[10px] font-bold ${
                        po.status === 'APPROVED' ? 'bg-emerald-100 text-emerald-700' :
                        (po.status === 'RECEIVED' || po.status === 'FULLY_RECEIVED') ? 'bg-blue-100 text-blue-700' :
                        (po.status === 'PARTIAL_RECEIVED' || po.status === 'PARTIALLY_RECEIVED') ? 'bg-teal-100 text-teal-700' :
                        'bg-amber-100 text-amber-800'
                      }`}>
                        {po.status}
                      </span>
                      <p className="text-xs font-bold font-mono text-slate-900 mt-1">₹{(po.totalAmount || 0).toLocaleString()}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>

        {/* 5. Supplier Overview */}
        <Card className="rounded-3xl border-none shadow-xl shadow-teal-950/2 bg-white/60 backdrop-blur-md p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
                <Truck className="w-5 h-5 text-teal-600" />
                Supplier Directory
              </h2>
              <Button 
                variant="ghost" 
                onClick={() => navigate('/vendors')}
                className="text-xs font-bold text-teal-700 hover:bg-teal-50 rounded-full"
              >
                Manage <ArrowRight className="w-3.5 h-3.5 ml-1" />
              </Button>
            </div>

            {suppliers.length === 0 ? (
              <div className="text-center py-8 text-slate-500 text-xs font-medium bg-white/40 rounded-2xl">
                No suppliers registered yet.
              </div>
            ) : (
              <div className="space-y-3">
                {suppliers.slice(0, 4).map(s => (
                  <div key={s.supplierId} className="flex items-center justify-between p-4 bg-white/50 rounded-2xl border border-white/60 shadow-xs">
                    <div>
                      <p className="text-xs font-bold text-slate-900">{s.supplierName}</p>
                      <p className="text-[11px] text-slate-500">{s.phone || s.email || 'No contact info'}</p>
                    </div>
                    <span className="inline-flex px-2.5 py-1 rounded-full text-[10px] font-bold bg-teal-50 text-teal-700 border border-teal-200/50">
                      {s.isActive ? 'ACTIVE' : 'INACTIVE'}
                    </span>
                  </div>
                ))}
              </div>
            )}

          </div>
        </Card>
      </div>

      {/* 6. Replenishment Activity Section (Reserved for Upcoming Reorder Engine) */}
      <Card className="rounded-3xl border-none shadow-xl shadow-teal-950/2 bg-gradient-to-br from-white/80 via-teal-50/30 to-white/60 backdrop-blur-md p-6 sm:p-8 border border-teal-500/20">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-teal-600 text-white flex items-center justify-center shadow-lg shadow-teal-600/25">
              <Sparkles className="w-6 h-6" />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 bg-teal-100 text-teal-800 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider mb-1">
                AI Replenishment Engine
              </div>
              <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">Smart Reorder Recommendations</h3>
              <p className="text-xs text-slate-600 mt-0.5">Automated stock prediction, sales velocity analysis, and vendor PO generation are reserved here.</p>
            </div>
          </div>
          <Button 
            onClick={() => navigate('/reorder-recommendations')}
            className="bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-2xl h-11 px-6 shadow-md shadow-teal-600/20 text-xs gap-2"
          >
            <Sparkles className="w-4 h-4" />
            View Recommendations
          </Button>
        </div>
      </Card>
    </div>
  );
}
