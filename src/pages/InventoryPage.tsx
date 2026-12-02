import React, { useState, useEffect, useMemo } from 'react';
import { 
  InventoryService, 
  ProductService, 
  ProjectService,
  MovementService,
  POService,
  GRNService
} from '@/services/store';
import { Stock, Product, Project, MAIN_WAREHOUSE_PROJECT_ID, isWarehouseProject, StockMovement, PurchaseOrder, GRN, Reservation } from '@/types';
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Search, Package, AlertTriangle, ArrowUpRight, Settings2 } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { UserRole } from '@/types';
import { cn, safeNum } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogTrigger,
  DialogFooter
} from '@/components/ui/dialog';
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { calculateStockForProduct, filterTenantScoped, resolveAuthoritativeStockRecord } from '@/utils/inventory';
import { formatDateIndian } from "@/utils/dateFormatter";

export default function InventoryPage() {
  const { profile, user, shop, loading: authLoading } = useAuth();
  const shopId = profile?.shopId || shop?.shopId || '';
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [grns, setGrns] = useState<GRN[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [search, setSearch] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 8;

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [search, selectedProjectId, selectedCategory]);

  // Filter projects based on user role and ensure only warehouses are displayed
  const filteredProjects = (profile?.role === UserRole.SITE_SUPERVISOR 
    ? projects.filter(p => profile.assignedProjects.includes(p.id)) 
    : projects).filter(isWarehouseProject);

  // Get unique categories
  const categories = Array.from(new Set(products.map(p => p.category))).sort();

  const [isAdjusting, setIsAdjusting] = useState(false);
  const [isIssuing, setIsIssuing] = useState(false);
  const [selectedStock, setSelectedStock] = useState<any>(null);
  const [newQuantity, setNewQuantity] = useState<string>('');
  const [issueQuantity, setIssueQuantity] = useState<string>('');
  const [remarks, setRemarks] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (authLoading || !shopId) {
      if (!authLoading && !shopId) {
        setStocks([]);
        setProducts([]);
        setProjects([]);
        setMovements([]);
        setPos([]);
        setGrns([]);
        setReservations([]);
      }
      return;
    }

    let isActive = true;
    const unsubStock = InventoryService.subscribe((items) => { if (isActive) setStocks(items); }, { shopId });
    const unsubProduct = ProductService.subscribe((items) => { if (isActive) setProducts(items); }, { shopId });
    const unsubProject = ProjectService.subscribeRoleAware(profile, (data) => {
      if (isActive) {
        setProjects(data);
        setProjectsLoaded(true);
      }
    });
    const unsubMovements = MovementService.subscribe((items) => { if (isActive) setMovements(items); }, { shopId });
    const unsubPos = POService.subscribe((items) => { if (isActive) setPos(items); }, { shopId });
    const unsubGrns = GRNService.subscribe((items) => { if (isActive) setGrns(items); }, { shopId });
    setReservations([]);

    return () => { 
      isActive = false;
      unsubStock(); 
      unsubProduct(); 
      unsubProject(); 
      unsubMovements();
      unsubPos();
      unsubGrns();
    };
  }, [authLoading, shopId, profile]);

  const getProductDisplayName = (productId?: string | null, product?: Product): string => {
    if (product?.name) return product.name;
    if (!productId || typeof productId !== 'string') return 'Unspecified Item';
    const defaultMappings: Record<string, string> = {
      'pMUUAjtOuJ8BjHiHoBgY': 'OPC Cement 53 Grade',
    };
    if (defaultMappings[productId]) return defaultMappings[productId];
    if (/^[a-zA-Z0-9]{18,22}$/.test(productId)) {
      return `Unspecified Item (${productId.substring(0, 6)})`;
    }
    return productId;
  };

  const getWarehouseDisplayName = (projectId: string, project?: Project): string => {
    if (project?.name) return project.name;
    if (projectId === MAIN_WAREHOUSE_PROJECT_ID) return 'Main Warehouse';
    return projectId;
  };

  const computedStocks = useMemo(() => {
    const scopedStocks = filterTenantScoped(stocks as any[], shopId) as Stock[];
    const seenKeys = new Set<string>();
    const dedupedStocks: Stock[] = [];

    for (const stock of scopedStocks) {
      const projId = stock.projectId || MAIN_WAREHOUSE_PROJECT_ID;
      const key = `${stock.productId}::${projId}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      const authStock = resolveAuthoritativeStockRecord(stock.productId, projId, scopedStocks, shopId);
      if (authStock) dedupedStocks.push(authStock);
    }

    return dedupedStocks.map(stock => {
      const projId = stock.projectId || MAIN_WAREHOUSE_PROJECT_ID;
      const product = products.find(p => p.id === stock.productId);
      const stockInfo = calculateStockForProduct(
        stock.productId,
        projId,
        movements,
        pos,
        grns,
        reservations,
        product?.purchasePrice || product?.unitPrice || 0,
        stocks,
        shopId
      );
      return {
        ...stock,
        projectId: projId,
        quantity: stockInfo.currentStock,
        valuation: stockInfo.inventoryValue,
      };
    });
  }, [stocks, products, movements, pos, grns, reservations, shopId]);

  const enrichedStocks = useMemo(() => {
    const isManager = profile?.role !== UserRole.ADMIN && profile?.role !== UserRole.MANAGER;
    const authorizedProjectIds = new Set(projects.map(p => p.id));
    
    return computedStocks.map(stock => ({
      ...stock,
      quantity: Math.max(0, stock.quantity || 0),
      product: products.find(p => p.id === stock.productId),
      project: projects.find(p => p.id === stock.projectId)
    })).filter(s => {
      // Role-based access control
      if (isManager && !authorizedProjectIds.has(s.projectId) && s.projectId !== MAIN_WAREHOUSE_PROJECT_ID) {
        return false;
      }

      const projectObj = s.project || { id: s.projectId, name: s.projectId === MAIN_WAREHOUSE_PROJECT_ID ? 'Main Warehouse' : s.projectId };
      if (!isWarehouseProject(projectObj)) {
        return false;
      }

      const displayName = getProductDisplayName(s.productId, s.product);
      const productName = displayName.toLowerCase();
      const searchTerm = search.toLowerCase();

      const matchesSearch = search === '' || productName.includes(searchTerm);
      const matchesProject = selectedProjectId === 'all' || s.projectId === selectedProjectId;
      const matchesCategory = selectedCategory === 'all' || (s.product?.category || (s.productId === 'pMUUAjtOuJ8BjHiHoBgY' ? 'Cement' : 'Other')) === selectedCategory;
      return matchesSearch && matchesProject && matchesCategory;
    });
  }, [computedStocks, products, projects, search, selectedProjectId, selectedCategory]);

  const totalValueOnSite = useMemo(() => {
    return enrichedStocks.reduce((acc, stock) => acc + safeNum(stock.valuation), 0);
  }, [enrichedStocks]);

  const totalPages = Math.ceil(enrichedStocks.length / itemsPerPage);
  const paginatedStocks = enrichedStocks.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const getPageNumbers = () => {
    const pages = [];
    const maxVisible = 5;
    if (totalPages <= maxVisible) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (currentPage > 3) {
        pages.push('ellipsis1');
      }
      const start = Math.max(2, currentPage - 1);
      const end = Math.min(totalPages - 1, currentPage + 1);
      for (let i = start; i <= end; i++) {
        if (!pages.includes(i)) pages.push(i);
      }
      if (currentPage < totalPages - 2) {
        pages.push('ellipsis2');
      }
      if (!pages.includes(totalPages)) pages.push(totalPages);
    }
    return pages;
  };

  const clearFilters = () => {
    setSearch('');
    setSelectedProjectId('all');
    setSelectedCategory('all');
  };

  const canAdjust = profile?.role === UserRole.ADMIN || profile?.role === UserRole.PROJECT_MANAGER || profile?.role === UserRole.STORE_KEEPER;

  const handleAdjust = async () => {
    if (!selectedStock || !user) return;
    const qty = parseFloat(newQuantity);
    if (isNaN(qty)) {
      toast.error('Please enter a valid quantity');
      return;
    }

    setIsSubmitting(true);
    try {
      await InventoryService.adjustStock({
        productId: selectedStock.productId,
        projectId: selectedStock.projectId,
        newQuantity: qty,
        userId: user.uid,
        userName: profile?.name || 'System',
        remarks: remarks || 'Manual adjustment'
      });
      toast.success('Stock adjusted successfully');
      setIsAdjusting(false);
      setSelectedStock(null);
      setRemarks('');
    } catch (err) {
      toast.error('Failed to adjust stock');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleIssue = async () => {
    if (!selectedStock || !user) return;
    const qty = parseFloat(issueQuantity);
    if (isNaN(qty) || qty <= 0) {
      toast.error('Please enter a valid issue quantity');
      return;
    }

    if (qty > (selectedStock.quantity || 0)) {
       toast.error('Insufficient stock available');
       return;
    }

    setIsSubmitting(true);
    try {
      await InventoryService.issueStock({
        productId: selectedStock.productId,
        fromProjectId: MAIN_WAREHOUSE_PROJECT_ID, // Assuming we issue FROM warehouse
        toProjectId: selectedStock.projectId,
        issueQuantity: qty,
        userId: user.uid,
        userName: profile?.name || 'System',
        remarks: remarks || 'Material issue'
      });
      toast.success('Material issued successfully');
      setIsIssuing(false);
      setSelectedStock(null);
      setRemarks('');
      setIssueQuantity('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to issue material');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!projectsLoaded) {
    return (
      <div className="flex justify-center items-center h-[60vh]">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
        <span className="ml-3 text-slate-500 font-medium">Loading inventory scope...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 font-serif italic">Inventory Control</h1>
        <p className="text-slate-500 text-sm">Real-time material tracking across all projects.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white p-6 border border-slate-200 rounded-sm">
           <h3 className="text-xs font-mono uppercase tracking-widest text-slate-400 mb-4">Stock Breakdown</h3>
           <div className="flex items-center gap-4">
              <div className="w-12 h-12 bg-blue-50 rounded-full flex items-center justify-center">
                 <Package className="w-6 h-6 text-blue-600" />
              </div>
              <div>
                 <p className="text-2xl font-semibold">{enrichedStocks.length}</p>
                 <p className="text-xs text-slate-500 uppercase font-mono">Active Material-Project Pairs</p>
              </div>
           </div>
        </div>
        <div className="bg-white p-6 border border-slate-200 rounded-sm">
           <h3 className="text-xs font-mono uppercase tracking-widest text-slate-400 mb-4">Value on Site</h3>
           <div className="flex items-center gap-4">
              <div className="w-12 h-12 bg-green-50 rounded-full flex items-center justify-center">
                 <ArrowUpRight className="w-6 h-6 text-green-600" />
              </div>
              <div>
                 <p className="text-2xl font-semibold">₹{totalValueOnSite.toLocaleString()}</p>
                 <p className="text-xs text-slate-500 uppercase font-mono">Estimated Stock Value</p>
              </div>
           </div>
        </div>
        <div className="bg-white p-6 border border-slate-200 rounded-sm">
           <h3 className="text-xs font-mono uppercase tracking-widest text-slate-400 mb-4">Critical Stock</h3>
           <div className="flex items-center gap-4">
              <div className="w-12 h-12 bg-red-50 rounded-full flex items-center justify-center">
                 <AlertTriangle className="w-6 h-6 text-red-600" />
              </div>
              <div>
                 <p className="text-2xl font-semibold">
                   {enrichedStocks.filter(s => s.quantity <= (s.product?.lowStockThreshold || 0)).length}
                 </p>
                 <p className="text-xs text-slate-500 uppercase font-mono">Materials below threshold</p>
              </div>
           </div>
        </div>
      </div>

      <div className="bg-white border-none rounded-[2.5rem] shadow-xl shadow-slate-200/50 overflow-hidden">
        <div className="p-8 border-b border-slate-50 bg-white flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
           <div className="relative w-full md:w-80">
              <Search className="absolute left-3 top-3.5 h-4 w-4 text-slate-400" />
              <Input 
                 placeholder="Search by name or code..." 
                 className="pl-9 h-12 rounded-2xl bg-slate-50/50 border-slate-100" 
                 value={search}
                 onChange={e => setSearch(e.target.value)}
              />
           </div>
           
           <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
              <Select value={selectedProjectId} onValueChange={setSelectedProjectId}>
                <SelectTrigger className="h-12 w-[180px] rounded-xl border-slate-100 bg-slate-50/50">
                  <SelectValue placeholder="All Warehouses">
                    {selectedProjectId === 'all' 
                      ? 'All Warehouses' 
                      : getWarehouseDisplayName(selectedProjectId, projects.find(p => p.id === selectedProjectId))}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Warehouses</SelectItem>
                  {filteredProjects.map(p => (
                    <SelectItem key={p.id} value={p.id}>{getWarehouseDisplayName(p.id, p)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                <SelectTrigger className="h-12 w-[180px] rounded-xl border-slate-100 bg-slate-50/50">
                  <SelectValue placeholder="All Categories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Categories</SelectItem>
                  {categories.map(c => (
                    <SelectItem key={c} value={c}>{c}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button onClick={clearFilters} variant="ghost" className="h-12 px-4 rounded-xl">Clear</Button>
           </div>
        </div>
        <div className="bg-white border-none rounded-[2.5rem] shadow-xl shadow-slate-200/50 overflow-hidden">
          <div className="overflow-x-auto">
            <div className="hidden md:block min-w-full">
            <Table>
              <TableHeader className="bg-slate-50/50">
                <TableRow className="border-slate-100">
                  <TableHead className="py-4 pl-8 font-bold text-slate-900 uppercase">Warehouse</TableHead>
                  <TableHead className="font-bold text-slate-900 uppercase">Product</TableHead>
                  <TableHead className="font-bold text-slate-900 uppercase">Category</TableHead>
                  <TableHead className="text-right font-bold text-slate-900 uppercase">Quantity</TableHead>
                  <TableHead className="font-bold text-slate-900 uppercase">UOM</TableHead>
                  <TableHead className="font-bold text-slate-900 uppercase">Status</TableHead>
                  <TableHead className="text-right font-bold text-slate-900 uppercase">Last Updated</TableHead>
                  <TableHead className="text-right pr-8 font-bold text-slate-900 uppercase">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginatedStocks.map((stock) => {
                  const isLow = stock.quantity <= (stock.product?.lowStockThreshold || 0);
                  return (
                    <TableRow key={stock.id} className="border-slate-50 hover:bg-slate-50/50 transition-colors">
                      <TableCell className="py-4 pl-8 font-bold text-slate-900">{getWarehouseDisplayName(stock.projectId, stock.project)}</TableCell>
                      <TableCell className="font-bold text-slate-900">{getProductDisplayName(stock.productId, stock.product)}</TableCell>
                      <TableCell className="text-slate-600">{stock.product?.category || (stock.productId === 'pMUUAjtOuJ8BjHiHoBgY' ? 'Cement' : 'Other')}</TableCell>
                      <TableCell className={`text-right font-mono font-bold ${isLow ? 'text-red-700' : 'text-slate-900'}`}>
                        {stock.quantity}
                      </TableCell>
                      <TableCell className="text-xs uppercase font-mono text-slate-500">{stock.product?.uom}</TableCell>
                      <TableCell>
                        {isLow ? (
                          <Badge variant="outline" className="rounded-full border-red-200 bg-red-50 text-red-700 font-bold text-[10px] uppercase">Low Stock</Badge>
                        ) : (
                          <Badge variant="outline" className="rounded-full border-green-200 bg-green-50 text-green-700 font-bold text-[10px] uppercase">In Stock</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right text-xs text-slate-500 font-medium">
                        {formatDateIndian(new Date(stock.lastUpdated))}
                      </TableCell>
                      <TableCell className="text-right pr-8 flex items-center justify-end gap-2">
                        <Button 
                          variant="ghost" 
                          size="sm" 
                          className="h-10 w-10 p-0 rounded-full hover:bg-slate-100 text-slate-400 hover:text-orange-600 transition-colors"
                          onClick={() => {
                            setSelectedStock(stock);
                            setIssueQuantity('');
                            setIsIssuing(true);
                          }}
                        >
                          <ArrowUpRight className="w-4 h-4" />
                        </Button>
                        {canAdjust && (
                          <Button 
                            variant="ghost" 
                            size="sm" 
                            className="h-10 w-10 p-0 rounded-full hover:bg-slate-100 text-slate-400 hover:text-blue-600 transition-colors"
                            onClick={() => {
                              setSelectedStock(stock);
                              setNewQuantity((stock.quantity ?? 0).toString());
                              setIsAdjusting(true);
                            }}
                          >
                            <Settings2 className="w-4 h-4" />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            </div>
            {/* Mobile View */}
            <div className="md:hidden flex flex-col p-4 gap-4">
              {paginatedStocks.map((stock) => {
                const isLow = stock.quantity <= (stock.product?.lowStockThreshold || 0);
                return (
                  <div key={stock.id} className="bg-slate-50 border border-slate-100 p-4 rounded-2xl flex flex-col gap-3">
                    <div className="flex justify-between items-start">
                      <div>
                        <p className="font-bold text-slate-900">{getProductDisplayName(stock.productId, stock.product)}</p>
                        <p className="text-xs text-slate-500 mt-0.5">{getWarehouseDisplayName(stock.projectId, stock.project)}</p>
                      </div>
                      <Badge variant="outline" className={`rounded-full font-bold text-[9px] uppercase ${isLow ? 'border-red-200 bg-red-50 text-red-700' : 'border-green-200 bg-green-50 text-green-700'}`}>
                        {isLow ? 'Low Stock' : 'In Stock'}
                      </Badge>
                    </div>
                    <div className="flex justify-between items-center bg-white p-3 rounded-xl border border-slate-100">
                       <span className="text-xs text-slate-500">{stock.product?.category || (stock.productId === 'pMUUAjtOuJ8BjHiHoBgY' ? 'Cement' : 'Other')}</span>
                       <div className="text-right">
                          <span className={`text-lg font-mono font-bold ${isLow ? 'text-red-700' : 'text-slate-900'}`}>{stock.quantity}</span>
                          <span className="text-[10px] uppercase font-mono text-slate-400 ml-1">{stock.product?.uom}</span>
                       </div>
                    </div>
                    <div className="flex items-center justify-between mt-1">
                      <span className="text-[10px] text-slate-400 font-medium tracking-wider uppercase">{formatDateIndian(new Date(stock.lastUpdated))}</span>
                      <div className="flex gap-2">
                        <Button variant="outline" size="sm" className="h-8 shadow-sm rounded-lg hover:border-orange-200 hover:text-orange-600 bg-white" onClick={() => { setSelectedStock(stock); setIssueQuantity(''); setIsIssuing(true); }}>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </Button>
                        {canAdjust && (
                          <Button variant="outline" size="sm" className="h-8 shadow-sm rounded-lg hover:border-blue-200 hover:text-blue-600 bg-white" onClick={() => { setSelectedStock(stock); setNewQuantity((stock.quantity ?? 0).toString()); setIsAdjusting(true); }}>
                            <Settings2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        {totalPages > 1 && (
          <div className="p-6 border-t border-slate-100 flex items-center justify-between flex-wrap gap-4 bg-slate-50/50">
            <p className="text-xs font-bold text-slate-500 uppercase tracking-widest leading-none">
              Page {currentPage} of {totalPages}
            </p>
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                className="h-10 rounded-xl px-4 font-bold border-slate-200 bg-white hover:bg-slate-50"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
              >
                Previous
              </Button>
              
              {getPageNumbers().map((page, index) => {
                if (typeof page === 'string') {
                  return <span key={`ellipse-${index}`} className="text-slate-400 px-2">...</span>;
                }
                return (
                  <Button
                    key={page}
                    variant={currentPage === page ? 'default' : 'outline'}
                    size="sm"
                    className={`h-10 w-10 p-0 rounded-xl font-bold transition-all ${
                      currentPage === page ? "bg-primary shadow-sm text-white" : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                    }`}
                    onClick={() => setCurrentPage(page)}
                  >
                    {page}
                  </Button>
                );
              })}

              <Button
                variant="outline"
                size="sm"
                className="h-10 rounded-xl px-4 font-bold border-slate-200 bg-white hover:bg-slate-50"
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </div>

      <Dialog open={isAdjusting} onOpenChange={setIsAdjusting}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Adjust Stock Quantity</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1">
              <p className="text-xs font-mono text-slate-400 uppercase tracking-tighter">Product</p>
              <p className="font-semibold">{getProductDisplayName(selectedStock?.productId, selectedStock?.product)}</p>
              <p className="text-xs text-slate-500 lowercase font-mono italic">{getWarehouseDisplayName(selectedStock?.projectId, selectedStock?.project)}</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="quantity">New Quantity {selectedStock?.product?.uom ? `(${selectedStock.product.uom})` : <span className="text-red-500 font-bold ml-1 italic">(No Unit Configured)</span>}</Label>
              <Input 
                id="quantity"
                type="number" 
                value={newQuantity}
                onChange={e => setNewQuantity(e.target.value)}
                placeholder="Enter new stack count..."
              />
              <p className="text-[10px] text-slate-400 font-mono italic">Original count: {selectedStock?.quantity}</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="remarks">Adjustment Reason</Label>
              <Textarea 
                id="remarks"
                value={remarks}
                onChange={e => setRemarks(e.target.value)}
                placeholder="Why is this stock being adjusted?"
                className="resize-none"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAdjusting(false)}>Cancel</Button>
            <Button 
              onClick={handleAdjust} 
              disabled={isSubmitting || !selectedStock?.product?.uom}
              className={cn(
                "transition-all font-bold",
                !selectedStock?.product?.uom ? "bg-slate-200 text-slate-400 cursor-not-allowed" : "bg-orange-600 hover:bg-orange-700"
              )}
            >
              {isSubmitting ? 'Updating...' : 'Commit Adjustment'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isIssuing} onOpenChange={setIsIssuing}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Issue Material to Site</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-1">
              <p className="text-xs font-mono text-slate-400 uppercase tracking-tighter">Product</p>
              <p className="font-semibold text-lg">{getProductDisplayName(selectedStock?.productId, selectedStock?.product)}</p>
              <p className="text-xs text-slate-500 lowercase font-mono italic">{getWarehouseDisplayName(selectedStock?.projectId, selectedStock?.project)}</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="issue-quantity">Quantity to Issue {selectedStock?.product?.uom ? `(${selectedStock.product.uom})` : <span className="text-red-500 font-bold ml-1 italic">(No Unit Configured)</span>}</Label>
              <Input 
                id="issue-quantity"
                type="number" 
                value={issueQuantity}
                onChange={e => setIssueQuantity(e.target.value)}
                placeholder="Enter amount to release..."
              />
              <p className="text-[10px] text-slate-400 font-mono italic">Available in stock: <span className="font-bold text-slate-900">{selectedStock?.quantity}</span></p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="issue-remarks">Issuance Details (Location/Task)</Label>
              <Textarea 
                id="issue-remarks"
                value={remarks}
                onChange={e => setRemarks(e.target.value)}
                placeholder="e.g., Issued to Floor 2 concrete works"
                className="resize-none h-20"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsIssuing(false)}>Cancel</Button>
            <Button 
              onClick={handleIssue} 
              disabled={isSubmitting || !selectedStock?.product?.uom}
              className={cn(
                "transition-all font-bold",
                !selectedStock?.product?.uom ? "bg-slate-200 text-slate-400 cursor-not-allowed" : "bg-blue-600 hover:bg-blue-700"
              )}
            >
              {isSubmitting ? 'Processing...' : 'Confirm Issue'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
