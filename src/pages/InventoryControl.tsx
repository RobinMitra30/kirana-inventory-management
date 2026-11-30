import React, { useState, useEffect, useMemo } from 'react';
import { 
  Package, 
  AlertTriangle, 
  TrendingUp, 
  TrendingDown, 
  Plus, 
  Search, 
  LayoutGrid, 
  List, 
  DollarSign, 
  History, 
  ShieldCheck,
  Boxes,
  ArrowUpRight,
  ArrowDownRight,
  CheckCircle2,
  RefreshCw
} from 'lucide-react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { 
  InventoryService, 
  ProductService, 
  MovementService,
  POService,
  GRNService
} from '@/services/store';
import { Stock, Product, StockMovement, PurchaseOrder, GRN, MovementType, MAIN_WAREHOUSE_PROJECT_ID } from '@/types';
import { cn, getStockStatus, safeNum } from '@/lib/utils';
import { calculateStockForProduct, filterTenantScoped, getRetailReorderThreshold } from '@/utils/inventory';
import { useAuth } from '@/lib/auth-context';
import { toast } from 'sonner';
import { formatDateIndian } from "@/utils/dateFormatter";

export default function InventoryControl() {
  const { profile, shop } = useAuth();
  const shopId = profile?.shopId || shop?.shopId || '';

  const [stocks, setStocks] = useState<Stock[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [grns, setGrns] = useState<GRN[]>([]);

  const [viewMode, setViewMode] = useState<'GRID' | 'TABLE'>('TABLE');
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  // Stock Adjustment Modal State
  const [isAdjustModalOpen, setIsAdjustModalOpen] = useState(false);
  const [selectedProductForAdjust, setSelectedProductForAdjust] = useState<Product | null>(null);
  const [adjustType, setAdjustType] = useState<MovementType>(MovementType.STOCK_ADJUSTMENT);
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, selectedCategory]);

  useEffect(() => {
    if (!shopId) return;
    const unsubStocks = InventoryService.subscribe(setStocks, { shopId });
    const unsubProducts = ProductService.subscribe(setProducts, { shopId });
    const unsubMovements = MovementService.subscribe((data) => {
      setMovements(data.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
    }, { shopId });
    const unsubPos = POService.subscribe(setPos, { shopId });
    const unsubGrns = GRNService.subscribe(setGrns, { shopId });

    return () => {
      unsubStocks();
      unsubProducts();
      unsubMovements();
      unsubPos();
      unsubGrns();
    };
  }, [shopId]);

  const scopedProducts = useMemo(
    () => filterTenantScoped(products as any[], shopId) as Product[],
    [products, shopId]
  );

  const categories = useMemo(() => {
    return Array.from(new Set(scopedProducts.map(p => p.category))).sort();
  }, [scopedProducts]);

  // Compute live stock metrics per product using unified SSOT
  const computedProductStocks = useMemo(() => {
    return scopedProducts.map(product => {
      const unitCostFallback = product.purchasePrice || product.unitPrice || 0;
      const stockInfo = calculateStockForProduct(
        product.id,
        MAIN_WAREHOUSE_PROJECT_ID,
        movements,
        pos,
        grns,
        [],
        unitCostFallback,
        stocks,
        shopId
      );

      const minStock = product.minStockLevel ?? 10;
      const reorderLevel = getRetailReorderThreshold(product);
      const physical = stockInfo.currentStock;
      const incoming = stockInfo.incomingQuantity;
      const available = stockInfo.availableStock;
      const valuation = stockInfo.inventoryValue || physical * unitCostFallback;

      let status: 'NORMAL' | 'LOW' | 'OUT' = 'NORMAL';
      if (physical <= 0) status = 'OUT';
      else if (physical <= reorderLevel) status = 'LOW';

      return {
        product,
        physicalStock: physical,
        incomingQuantity: incoming,
        availableStock: available,
        valuation,
        minStock,
        reorderLevel,
        status
      };
    });
  }, [scopedProducts, movements, pos, grns, stocks, shopId]);

  // Summary Metrics
  const metrics = useMemo(() => {
    let totalProducts = scopedProducts.length;
    let totalUnits = 0;
    let totalValuation = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let incomingUnits = 0;

    computedProductStocks.forEach(item => {
      totalUnits += item.physicalStock;
      totalValuation += item.valuation;
      incomingUnits += item.incomingQuantity;
      if (item.status === 'LOW') lowStockCount++;
      if (item.status === 'OUT') outOfStockCount++;
    });

    return {
      totalProducts,
      totalUnits,
      totalValuation,
      lowStockCount,
      outOfStockCount,
      incomingUnits
    };
  }, [scopedProducts, computedProductStocks]);

  const filteredItems = useMemo(() => {
    return computedProductStocks.filter(item => {
      const matchesCat = selectedCategory === 'ALL' || item.product.category === selectedCategory;
      const q = search.toLowerCase();
      const matchesSearch = !search || 
        item.product.name.toLowerCase().includes(q) || 
        (item.product.sku && item.product.sku.toLowerCase().includes(q)) ||
        (item.product.barcode && item.product.barcode.toLowerCase().includes(q)) ||
        (item.product.brand && item.product.brand.toLowerCase().includes(q));
      return matchesCat && matchesSearch;
    });
  }, [computedProductStocks, selectedCategory, search]);

  const paginatedItems = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredItems.slice(start, start + itemsPerPage);
  }, [filteredItems, currentPage, itemsPerPage]);

  const totalPages = Math.ceil(filteredItems.length / itemsPerPage);

  const handleStockAdjustment = async () => {
    if (!selectedProductForAdjust) return;
    const qty = parseFloat(adjustQty);
    if (isNaN(qty) || qty === 0) {
      toast.error("Please enter a valid non-zero adjustment quantity.");
      return;
    }
    if (!adjustReason.trim()) {
      toast.error("Please provide a reason for stock adjustment.");
      return;
    }

    setIsSubmitting(true);
    try {
      const currentPhysical = stockMapGet(selectedProductForAdjust.id);
      const newPhysical = Math.max(0, currentPhysical + qty);

      await InventoryService.adjustStock({
        shopId,
        productId: selectedProductForAdjust.id,
        productName: selectedProductForAdjust.name,
        sku: selectedProductForAdjust.sku,
        uom: selectedProductForAdjust.uom || selectedProductForAdjust.unit || 'unit',
        projectId: MAIN_WAREHOUSE_PROJECT_ID,
        projectName: 'Main Store',
        type: adjustType,
        quantity: qty,
        previousQuantity: currentPhysical,
        newQuantity: newPhysical,
        currentStock: newPhysical,
        reason: adjustReason.trim(),
        remarks: adjustReason.trim(),
        userId: profile?.uid || 'system',
        userName: profile?.name || profile?.email || 'Store Manager'
      });

      toast.success("Stock adjusted successfully & immutable ledger movement recorded.");
      setIsAdjustModalOpen(false);
      setSelectedProductForAdjust(null);
      setAdjustQty('');
      setAdjustReason('');
    } catch (err: any) {
      console.error("Adjustment error:", err);
      toast.error(err.message || "Failed to adjust stock.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const stockMapGet = (productId: string) => {
    const found = computedProductStocks.find(i => i.product.id === productId);
    return found ? found.physicalStock : 0;
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 font-serif italic">Retail Stock Management</h1>
          <p className="text-slate-500 text-sm">Operational inventory control, valuation, stock adjustments, and incoming purchase orders.</p>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold uppercase text-slate-500">Active Products</CardTitle>
            <Package className="w-4 h-4 text-slate-700" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono text-slate-900">{metrics.totalProducts}</div>
            <p className="text-[11px] text-slate-500 mt-1">Catalog items</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold uppercase text-slate-500">Total Units</CardTitle>
            <Boxes className="w-4 h-4 text-blue-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono text-slate-900">{metrics.totalUnits}</div>
            <p className="text-[11px] text-slate-500 mt-1">Physical units in stock</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold uppercase text-slate-500">Inventory Valuation</CardTitle>
            <DollarSign className="w-4 h-4 text-emerald-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono text-slate-900">₹{metrics.totalValuation.toLocaleString()}</div>
            <p className="text-[11px] text-slate-500 mt-1">At purchase/unit cost</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold uppercase text-slate-500">Low Stock</CardTitle>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono text-amber-600">{metrics.lowStockCount}</div>
            <p className="text-[11px] text-slate-500 mt-1">Needs reordering</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold uppercase text-slate-500">Out of Stock</CardTitle>
            <TrendingDown className="w-4 h-4 text-rose-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono text-rose-600">{metrics.outOfStockCount}</div>
            <p className="text-[11px] text-slate-500 mt-1">Zero physical inventory</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold uppercase text-slate-500">Incoming PO Stock</CardTitle>
            <TrendingUp className="w-4 h-4 text-indigo-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono text-indigo-600">{metrics.incomingUnits}</div>
            <p className="text-[11px] text-slate-500 mt-1">Pending from suppliers</p>
          </CardContent>
        </Card>
      </div>

      {/* Main Stock Table Card */}
      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row justify-between items-center gap-4">
            <div className="flex items-center gap-3 w-full sm:w-auto flex-1">
              <div className="relative w-full sm:w-[320px]">
                <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                <Input 
                  placeholder="Search products by name, SKU or barcode..." 
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  className="pl-9 h-9"
                />
              </div>
              <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                <SelectTrigger className="w-[180px] h-9">
                  <SelectValue placeholder="All Categories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Categories</SelectItem>
                  {categories.map(cat => <SelectItem key={cat} value={cat}>{cat}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product Name</TableHead>
                <TableHead>SKU / Barcode</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Physical Stock</TableHead>
                <TableHead>Incoming PO</TableHead>
                <TableHead>Available</TableHead>
                <TableHead>Min / Reorder</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Valuation</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedItems.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="text-center py-8 text-slate-400">
                    No matching products or stock records found.
                  </TableCell>
                </TableRow>
              ) : (
                paginatedItems.map(item => (
                  <TableRow key={item.product.id}>
                    <TableCell>
                      <div>
                        <p className="font-semibold text-slate-900">{item.product.name}</p>
                        <p className="text-[10px] text-slate-500 uppercase font-mono">{item.product.brand || 'No Brand'}</p>
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-slate-600">
                      {item.product.sku}
                      {item.product.barcode && <span className="block text-[10px] text-slate-400">{item.product.barcode}</span>}
                    </TableCell>
                    <TableCell className="text-slate-700 text-xs">{item.product.category}</TableCell>
                    <TableCell className="font-mono font-bold text-slate-900">{item.physicalStock} <span className="text-xs font-normal text-slate-500">{item.product.uom || 'unit'}</span></TableCell>
                    <TableCell className="font-mono text-indigo-600 font-semibold">{item.incomingQuantity > 0 ? `+${item.incomingQuantity}` : '-'}</TableCell>
                    <TableCell className="font-mono font-bold text-emerald-600">{item.availableStock}</TableCell>
                    <TableCell className="font-mono text-xs text-slate-600">{item.minStock} / {item.reorderLevel}</TableCell>
                    <TableCell>
                      {item.status === 'OUT' && <Badge variant="destructive" className="text-[10px]">Out of Stock</Badge>}
                      {item.status === 'LOW' && <Badge variant="secondary" className="text-[10px] bg-amber-100 text-amber-800 border-amber-200">Low Stock</Badge>}
                      {item.status === 'NORMAL' && <Badge variant="outline" className="text-[10px] text-emerald-700 border-emerald-200 bg-emerald-50">Normal</Badge>}
                    </TableCell>
                    <TableCell className="font-mono font-bold text-slate-900">₹{item.valuation.toLocaleString()}</TableCell>
                    <TableCell className="text-right space-x-2">
                      <Button 
                        size="sm" 
                        variant="outline" 
                        className="h-8 text-xs gap-1"
                        onClick={() => {
                          setSelectedProductForAdjust(item.product);
                          setAdjustType(MovementType.STOCK_ADJUSTMENT);
                          setAdjustQty('');
                          setAdjustReason('');
                          setIsAdjustModalOpen(true);
                        }}
                      >
                        Adjust
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex justify-between items-center pt-4 border-t border-slate-100 mt-4 text-xs text-slate-500">
              <span>Showing page {currentPage} of {totalPages}</span>
              <div className="space-x-2">
                <Button 
                  variant="outline" 
                  size="sm" 
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button 
                  variant="outline" 
                  size="sm" 
                  disabled={currentPage === totalPages}
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Stock Adjustment Modal */}
      <Dialog open={isAdjustModalOpen} onOpenChange={setIsAdjustModalOpen}>
        <DialogContent className="sm:max-w-[450px]">
          <DialogHeader>
            <DialogTitle className="text-xl font-serif italic">Stock Adjustment / Correction</DialogTitle>
          </DialogHeader>
          {selectedProductForAdjust && (
            <div className="space-y-4 py-2 text-xs">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 space-y-1">
                <h4 className="font-bold text-slate-900">{selectedProductForAdjust.name}</h4>
                <p className="text-slate-500 font-mono">SKU: {selectedProductForAdjust.sku} • Current Stock: <strong className="text-slate-900">{stockMapGet(selectedProductForAdjust.id)} {selectedProductForAdjust.uom || 'unit'}</strong></p>
              </div>

              <div className="space-y-2">
                <Label className="font-bold uppercase text-slate-600">Adjustment Type</Label>
                <Select value={adjustType} onValueChange={(val: any) => setAdjustType(val)}>
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={MovementType.STOCK_ADJUSTMENT}>General Stock Adjustment (+/-)</SelectItem>
                    <SelectItem value={MovementType.DAMAGE_ENTRY}>Damage / Spoilage Out (-)</SelectItem>
                    <SelectItem value={MovementType.PHYSICAL_VERIFICATION}>Physical Verification Count</SelectItem>
                    <SelectItem value={MovementType.OPENING_STOCK}>Opening Stock Addition (+)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label className="font-bold uppercase text-slate-600">Quantity Delta (+/-)</Label>
                <Input 
                  type="number" 
                  step="any"
                  placeholder="e.g. +10 or -2" 
                  value={adjustQty} 
                  onChange={e => setAdjustQty(e.target.value)} 
                  className="h-9 font-mono"
                />
                <p className="text-[10px] text-slate-500">Positive number adds stock; negative number subtracts stock.</p>
              </div>

              <div className="space-y-2">
                <Label className="font-bold uppercase text-slate-600">Reason / Remarks</Label>
                <Input 
                  placeholder="e.g. Monthly stock audit count discrepancy / Damaged box" 
                  value={adjustReason} 
                  onChange={e => setAdjustReason(e.target.value)} 
                  className="h-9"
                />
              </div>

              <DialogFooter className="pt-2">
                <Button variant="outline" onClick={() => setIsAdjustModalOpen(false)}>Cancel</Button>
                <Button onClick={handleStockAdjustment} disabled={isSubmitting} className="bg-orange-600 hover:bg-orange-700 font-bold gap-2">
                  <RefreshCw className="w-3.5 h-3.5" /> {isSubmitting ? 'Recording...' : 'Commit Adjustment'}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
