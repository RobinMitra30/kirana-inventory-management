import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { 
  ShoppingCart, 
  Search, 
  Plus, 
  Minus, 
  Trash2, 
  Download, 
  Receipt,
  AlertTriangle,
  RefreshCw,
  Loader2,
  Bug,
  Printer
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  ProductService,
  InventoryService,
  SalesBillingService,
  MovementService,
  POService,
  GRNService,
  subscribeInventoryRefresh
} from '@/services/store';
import { Product, Stock, SalesInvoice, SalesInvoiceLineItem, StockMovement, PurchaseOrder, GRN, MAIN_WAREHOUSE_PROJECT_ID } from '@/types';
import { buildPosStockDiagnostic, calculateStockForProduct, filterTenantScoped } from '@/utils/inventory';
import { useAuth } from '@/lib/auth-context';
import { toast } from 'sonner';
import { formatDateIndian } from "@/utils/dateFormatter";
import { cn } from '@/lib/utils';

const createCheckoutIdempotencyKey = () =>
  `POS-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const INITIAL_LOADING_FLAGS = {
  products: false,
  stocks: false,
  movements: false,
  pos: false,
  grns: false
};

export default function BillingPage() {
  const { profile, shop } = useAuth();
  const shopId = shop?.shopId || profile?.shopId || '';

  const [products, setProducts] = useState<Product[]>([]);
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [grns, setGrns] = useState<GRN[]>([]);

  const [loadingFlags, setLoadingFlags] = useState(INITIAL_LOADING_FLAGS);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  
  // Cart items
  const [cart, setCart] = useState<Array<{ product: Product; quantity: number; discountPercent: number; unitPrice: number }>>([]);
  const cartRef = useRef(cart);
  cartRef.current = cart;

  // Customer & Payment Details
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [paymentMode, setPaymentMode] = useState<'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'Credit'>('Cash');
  const [amountPaidInput, setAmountPaidInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [checkoutIdempotencyKey, setCheckoutIdempotencyKey] = useState<string>(createCheckoutIdempotencyKey);
  const [lastGeneratedInvoice, setLastGeneratedInvoice] = useState<SalesInvoice | null>(null);

  // Dev-only diagnostic selection state
  const [diagProductId, setDiagProductId] = useState<string>('');
  const [showDevDiag, setShowDevDiag] = useState<boolean>(true);

  const isStockLoading =
    !loadingFlags.products ||
    !loadingFlags.stocks ||
    !loadingFlags.movements ||
    !loadingFlags.pos ||
    !loadingFlags.grns;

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
      setLoadingFlags({
        products: true,
        stocks: true,
        movements: true,
        pos: true,
        grns: true
      });
      setLastSyncedAt(new Date().toISOString());
    } catch (err: any) {
      const msg = err?.message || 'Failed to sync live inventory data.';
      setSyncError(msg);
    } finally {
      setIsManualRefreshing(false);
    }
  }, [shopId]);

  useEffect(() => {
    if (!shopId) {
      setProducts([]);
      setStocks([]);
      setMovements([]);
      setPos([]);
      setGrns([]);
      setLoadingFlags(INITIAL_LOADING_FLAGS);
      return;
    }

    setLoadingFlags(INITIAL_LOADING_FLAGS);
    setSyncError(null);

    const handleSubError = (source: string) => (err: Error) => {
      console.error(`[POS ${source} sync error]`, err);
      setSyncError(err.message || `Failed to load ${source} from Firestore.`);
      setLoadingFlags(prev => ({ ...prev, [source]: true }));
    };

    const unsubProducts = ProductService.subscribe(
      (items) => {
        setProducts(items);
        setLoadingFlags(prev => ({ ...prev, products: true }));
        setLastSyncedAt(new Date().toISOString());
      },
      { shopId, onError: handleSubError('products') }
    );
    const unsubStocks = InventoryService.subscribe(
      (items) => {
        setStocks(items);
        setLoadingFlags(prev => ({ ...prev, stocks: true }));
        setLastSyncedAt(new Date().toISOString());
      },
      { shopId, onError: handleSubError('stocks') }
    );
    const unsubMovements = MovementService.subscribe(
      (items) => {
        setMovements(items);
        setLoadingFlags(prev => ({ ...prev, movements: true }));
        setLastSyncedAt(new Date().toISOString());
      },
      { shopId, onError: handleSubError('movements') }
    );
    const unsubPos = POService.subscribe(
      (items) => {
        setPos(items);
        setLoadingFlags(prev => ({ ...prev, pos: true }));
      },
      { shopId, onError: handleSubError('pos') }
    );
    const unsubGrns = GRNService.subscribe(
      (items) => {
        setGrns(items);
        setLoadingFlags(prev => ({ ...prev, grns: true }));
      },
      { shopId, onError: handleSubError('grns') }
    );

    const unsubRefresh = subscribeInventoryRefresh((updatedShopId) => {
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

  const scopedProducts = useMemo(
    () => filterTenantScoped(products as any[], shopId) as Product[],
    [products, shopId]
  );

  // Map available physical stock per product using authoritative calculateStockForProduct
  const stockMap = useMemo(() => {
    const map = new Map<string, number>();
    scopedProducts.forEach(product => {
      const stockInfo = calculateStockForProduct(
        product.id,
        MAIN_WAREHOUSE_PROJECT_ID,
        movements,
        pos,
        grns,
        [],
        product.sellingPrice || product.unitPrice || 0,
        stocks,
        shopId
      );
      map.set(product.id, stockInfo.availableStock);
    });
    return map;
  }, [scopedProducts, movements, pos, grns, stocks, shopId]);

  const categories = useMemo(() => {
    return Array.from(new Set(scopedProducts.map(p => p.category))).filter(Boolean).sort();
  }, [scopedProducts]);

  const filteredProducts = useMemo(() => {
    return scopedProducts.filter(p => {
      const normalizedStatus = p.status ? String(p.status).trim().toUpperCase() : '';
      if (
        normalizedStatus === 'INACTIVE' ||
        normalizedStatus === 'ARCHIVED' ||
        normalizedStatus === 'DISCONTINUED' ||
        normalizedStatus === 'DELETED'
      ) {
        return false;
      }
      const matchesCategory = selectedCategory === 'ALL' || p.category === selectedCategory;
      const q = searchQuery.toLowerCase();
      const matchesSearch = !searchQuery || 
        p.name.toLowerCase().includes(q) || 
        (p.sku && p.sku.toLowerCase().includes(q)) || 
        (p.barcode && p.barcode.toLowerCase().includes(q));
      return matchesCategory && matchesSearch;
    });
  }, [scopedProducts, selectedCategory, searchQuery]);

  const addToCart = (product: Product) => {
    if (isStockLoading) {
      toast.info('Inventory is still syncing. Please wait a moment.');
      return;
    }
    const available = stockMap.get(product.id) || 0;
    const existing = cart.find(item => item.product.id === product.id);
    const currentQtyInCart = existing ? existing.quantity : 0;

    if (currentQtyInCart + 1 > available) {
      toast.error(`Cannot add more. Available stock for ${product.name} is ${available}.`);
      return;
    }

    if (existing) {
      setCart(cart.map(item => item.product.id === product.id ? { ...item, quantity: item.quantity + 1 } : item));
    } else {
      setCart([...cart, { product, quantity: 1, discountPercent: 0, unitPrice: product.sellingPrice || product.unitPrice || 0 }]);
    }
    if (import.meta.env.DEV) {
      setDiagProductId(product.id);
    }
    setCheckoutIdempotencyKey(createCheckoutIdempotencyKey());
  };

  const updateCartItemQuantity = (productId: string, newQty: number) => {
    if (newQty <= 0) {
      setCart(cart.filter(item => item.product.id !== productId));
      setCheckoutIdempotencyKey(createCheckoutIdempotencyKey());
      return;
    }
    const available = stockMap.get(productId) || 0;
    if (newQty > available) {
      toast.error(`Requested quantity exceeds available stock (${available}).`);
      return;
    }
    setCart(cart.map(item => item.product.id === productId ? { ...item, quantity: newQty } : item));
    setCheckoutIdempotencyKey(createCheckoutIdempotencyKey());
  };

  const updateCartItemPrice = (productId: string, newPrice: number) => {
    setCart(cart.map(item => item.product.id === productId ? { ...item, unitPrice: Math.max(0, newPrice) } : item));
  };

  const updateCartItemDiscount = (productId: string, newDisc: number) => {
    setCart(cart.map(item => item.product.id === productId ? { ...item, discountPercent: Math.min(100, Math.max(0, newDisc)) } : item));
  };

  const removeFromCart = (productId: string) => {
    setCart(cart.filter(item => item.product.id !== productId));
    setCheckoutIdempotencyKey(createCheckoutIdempotencyKey());
  };

  // Financial Calculations
  const calculations = useMemo(() => {
    let subtotal = 0;
    let totalDiscount = 0;
    let taxableAmount = 0;
    let totalTax = 0;

    const lineItems: SalesInvoiceLineItem[] = cart.map(item => {
      const lineSub = item.quantity * item.unitPrice;
      const discAmt = lineSub * (item.discountPercent / 100);
      const taxable = Math.max(0, lineSub - discAmt);
      const gstPct = item.product.gstPercent || 5; // Default 5% grocery GST if not set
      const taxAmt = taxable * (gstPct / 100);
      const lineTot = taxable + taxAmt;

      subtotal += lineSub;
      totalDiscount += discAmt;
      taxableAmount += taxable;
      totalTax += taxAmt;

      return {
        productId: item.product.id,
        productName: item.product.name,
        sku: item.product.sku || 'SKU-GEN',
        barcode: item.product.barcode,
        uom: item.product.uom || item.product.unit || 'unit',
        quantity: item.quantity,
        unitSellingPrice: item.unitPrice,
        discountPercent: item.discountPercent,
        discountAmount: discAmt,
        gstPercent: gstPct,
        taxableAmount: taxable,
        taxAmount: taxAmt,
        lineTotal: lineTot
      };
    });

    const grandTotalRaw = taxableAmount + totalTax;
    const grandTotal = Math.round(grandTotalRaw);
    const roundOff = Number((grandTotal - grandTotalRaw).toFixed(2));

    const cgst = totalTax / 2;
    const sgst = totalTax / 2;

    return {
      lineItems,
      subtotal,
      totalDiscount,
      taxableAmount,
      cgst,
      sgst,
      igst: 0,
      totalTax,
      roundOff,
      grandTotal
    };
  }, [cart]);

  const amountPaid = amountPaidInput === '' ? calculations.grandTotal : parseFloat(amountPaidInput) || 0;
  const balanceDue = Math.max(0, calculations.grandTotal - amountPaid);
  const paymentStatus = amountPaid >= calculations.grandTotal ? 'PAID' : (amountPaid > 0 ? 'PARTIALLY_PAID' : 'UNPAID');

  const handleFinalizeInvoice = async () => {
    const activeCart = cartRef.current;
    if (!shopId) {
      toast.error("Shop context missing. Please re-login.");
      return;
    }
    if (activeCart.length === 0) {
      toast.error("Cart is empty. Add products to generate a bill.");
      return;
    }

    setIsSubmitting(true);
    try {
      // Pre-checkout live revalidation against authoritative inventory snapshot
      const fresh = await InventoryService.fetchFreshShopInventoryData(shopId);
      setProducts(fresh.products);
      setStocks(fresh.stocks);
      setMovements(fresh.movements);
      setPos(fresh.pos);
      setGrns(fresh.grns);
      setLastSyncedAt(new Date().toISOString());

      for (const item of activeCart) {
        const liveStock = calculateStockForProduct(
          item.product.id,
          MAIN_WAREHOUSE_PROJECT_ID,
          fresh.movements,
          fresh.pos,
          fresh.grns,
          [],
          item.product.sellingPrice || item.product.unitPrice || 0,
          fresh.stocks,
          shopId
        );
        if (liveStock.availableStock < item.quantity) {
          toast.error(
            `Insufficient stock for ${item.product.name}. Available: ${liveStock.availableStock}, Requested: ${item.quantity}`
          );
          setIsSubmitting(false);
          return;
        }
      }

      const invoicePayload = {
        shopId,
        idempotencyKey: checkoutIdempotencyKey,
        invoiceDate: new Date().toISOString(),
        customerName: customerName.trim() || 'Walk-in Customer',
        customerMobile: customerMobile.trim(),
        customerAddress: customerAddress.trim(),
        paymentMode,
        paymentStatus,
        invoiceStatus: 'FINALIZED' as const,
        lineItems: calculations.lineItems,
        subtotal: calculations.subtotal,
        totalDiscount: calculations.totalDiscount,
        taxableAmount: calculations.taxableAmount,
        cgstAmount: calculations.cgst,
        sgstAmount: calculations.sgst,
        igstAmount: 0,
        totalTax: calculations.totalTax,
        additionalCharges: 0,
        roundOff: calculations.roundOff,
        grandTotal: calculations.grandTotal,
        amountPaid,
        balanceDue
      };

      const finalized = await SalesBillingService.finalizeInvoice(invoicePayload, profile);
      setLastGeneratedInvoice(finalized);
      toast.success(`Invoice ${finalized.invoiceNumber} generated successfully & inventory updated!`);
      
      // Reset cart & rotate idempotency key for next bill
      setCart([]);
      setCustomerName('');
      setCustomerMobile('');
      setCustomerAddress('');
      setAmountPaidInput('');
      setCheckoutIdempotencyKey(createCheckoutIdempotencyKey());
      await refreshInventoryData();
    } catch (err: any) {
      console.error("Billing error:", err);
      toast.error(err.message || "Failed to finalize invoice.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const downloadInvoicePDF = async (inv: SalesInvoice) => {
    try {
      const { downloadPosInvoicePdf } = await import('@/utils/posInvoicePdf');
      await downloadPosInvoicePdf(inv, shop);
      toast.success("Invoice PDF downloaded successfully");
    } catch (err: any) {
      console.error("PDF download error:", err);
      toast.error(err?.message || "Failed to generate invoice PDF.");
    }
  };

  const printInvoicePDF = async (inv: SalesInvoice) => {
    try {
      const { printPosInvoicePdf } = await import('@/utils/posInvoicePdf');
      await printPosInvoicePdf(inv, shop);
    } catch (err: any) {
      console.error("PDF print error:", err);
      toast.error(err?.message || "Failed to print invoice PDF.");
    }
  };

  // Resolve dev diagnostic target product (selected product -> first cart item -> catalog search match -> first item)
  const devDiagnostic = useMemo(() => {
    if (!import.meta.env.DEV || scopedProducts.length === 0) return null;
    const selected =
      scopedProducts.find(p => p.id === diagProductId) ||
      cart[0]?.product ||
      scopedProducts.find(p => p.name.toLowerCase().includes('frozen green peas')) ||
      scopedProducts[0];
    if (!selected) return null;
    const cartEntry = cart.find(item => item.product.id === selected.id);
    return buildPosStockDiagnostic({
      product: selected,
      shopId,
      locationId: MAIN_WAREHOUSE_PROJECT_ID,
      stocks,
      movements,
      pos,
      grns,
      posMappedStock: stockMap.get(selected.id) ?? 0,
      cartRequestedQuantity: cartEntry?.quantity ?? 0
    });
  }, [scopedProducts, diagProductId, cart, shopId, stocks, movements, pos, grns, stockMap]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 font-serif italic">Retail Billing & POS</h1>
          <p className="text-slate-500 text-sm">Generate retail sales bills with automatic atomic inventory deduction.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={refreshInventoryData}
            disabled={!shopId || isManualRefreshing}
            className="gap-2"
          >
            <RefreshCw className={cn("w-3.5 h-3.5", isManualRefreshing && "animate-spin")} />
            {isManualRefreshing ? 'Syncing Stock...' : 'Refresh Stock'}
          </Button>
          {lastGeneratedInvoice && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => printInvoicePDF(lastGeneratedInvoice)}
                className="gap-2"
              >
                <Printer className="w-4 h-4" /> Print Bill
              </Button>
              <Button onClick={() => downloadInvoicePDF(lastGeneratedInvoice)} className="bg-emerald-600 hover:bg-emerald-700 gap-2">
                <Download className="w-4 h-4" /> Download Last Bill ({lastGeneratedInvoice.invoiceNumber})
              </Button>
            </>
          )}
        </div>
      </div>

      {syncError && (
        <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>
              <strong>Inventory sync failed:</strong> {syncError}
            </span>
          </div>
          <Button size="sm" variant="outline" onClick={refreshInventoryData} className="h-7 text-xs border-rose-300 bg-white">
            Retry Sync
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Product Catalog Search & Selection */}
        <div className="lg:col-span-7 space-y-4">
          <Card className="border-slate-200 shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-bold text-slate-800 flex items-center justify-between">
                <span>Grocery Product Catalog</span>
                <span className="text-xs font-mono font-normal text-slate-500">
                  {isStockLoading ? 'Syncing live stock...' : `${filteredProducts.length} items available`}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                  <Input 
                    placeholder="Search by name, SKU or barcode..." 
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9 h-9"
                  />
                </div>
                <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                  <SelectTrigger className="w-full sm:w-[180px] h-9">
                    <SelectValue placeholder="All Categories" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Categories</SelectItem>
                    {categories.map(cat => <SelectItem key={cat} value={cat}>{cat}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              {isStockLoading && filteredProducts.length === 0 ? (
                <div className="py-12 text-center text-slate-500 text-xs flex flex-col items-center gap-2">
                  <Loader2 className="w-5 h-5 animate-spin text-orange-600" />
                  <span>Loading product catalog & authoritative warehouse stock...</span>
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="py-10 text-center text-slate-400 text-xs">
                  No matching grocery products found for this shop.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[500px] overflow-y-auto pr-1">
                  {filteredProducts.map(p => {
                    const stock = stockMap.get(p.id) || 0;
                    const isOutOfStock = !isStockLoading && stock <= 0;
                    return (
                      <div 
                        key={p.id}
                        onClick={() => !isStockLoading && !isOutOfStock && addToCart(p)}
                        className={cn(
                          "p-3 rounded-xl border transition-all flex flex-col justify-between gap-2 bg-white",
                          isStockLoading
                            ? "border-slate-200 bg-slate-50/60"
                            : isOutOfStock
                              ? "opacity-50 cursor-not-allowed border-slate-200 bg-slate-50"
                              : "cursor-pointer hover:border-orange-400 hover:shadow-xs border-slate-200"
                        )}
                      >
                        <div>
                          <div className="flex justify-between items-start gap-2">
                            <h4 className="text-xs font-bold text-slate-900 line-clamp-1">{p.name}</h4>
                            <span className="text-xs font-mono font-bold text-orange-600">₹{p.sellingPrice || p.unitPrice || 0}</span>
                          </div>
                          <p className="text-[10px] text-slate-500 uppercase font-mono mt-0.5">{p.category} • {p.uom || p.unit || 'unit'}</p>
                        </div>
                        <div className="flex justify-between items-center pt-2 border-t border-slate-100">
                          {isStockLoading ? (
                            <span className="text-[10px] font-semibold text-slate-400">Stock: Syncing...</span>
                          ) : (
                            <span className={cn("text-[10px] font-semibold", stock <= 0 ? "text-rose-600" : stock <= 5 ? "text-amber-600" : "text-slate-600")}>
                              Stock: {stock}
                            </span>
                          )}
                          <Button size="sm" variant="outline" className="h-7 text-xs px-2" disabled={isStockLoading || isOutOfStock}>
                            <Plus className="w-3 h-3 mr-1" /> Add
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right: Cart, Customer & Finalize POS */}
        <div className="lg:col-span-5 space-y-4">
          <Card className="border-slate-200 shadow-sm flex flex-col h-full">
            <CardHeader className="pb-3 border-b border-slate-100">
              <CardTitle className="text-base font-bold text-slate-900 flex items-center justify-between">
                <span className="flex items-center gap-2"><ShoppingCart className="w-4 h-4 text-orange-600" /> Current Bill</span>
                <Badge variant="secondary" className="font-mono">{cart.length} items</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pt-4 flex-1 flex flex-col justify-between">
              <div className="space-y-4">
                {/* Customer Details */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[10px] font-bold uppercase text-slate-500">Customer Name</Label>
                    <Input placeholder="Walk-in" value={customerName} onChange={e => setCustomerName(e.target.value)} className="h-8 text-xs" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] font-bold uppercase text-slate-500">Mobile No.</Label>
                    <Input placeholder="10-digit mobile" value={customerMobile} onChange={e => setCustomerMobile(e.target.value)} className="h-8 text-xs font-mono" />
                  </div>
                </div>

                {/* Cart Items List */}
                <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                  {cart.length === 0 ? (
                    <div className="text-center py-8 text-slate-400 text-xs">
                      Cart is empty. Click products on the left to add items.
                    </div>
                  ) : (
                    cart.map(item => (
                      <div key={item.product.id} className="p-2.5 bg-slate-50 rounded-lg border border-slate-100 space-y-2">
                        <div className="flex justify-between items-start">
                          <div>
                            <h5 className="text-xs font-bold text-slate-800">{item.product.name}</h5>
                            <p className="text-[10px] font-mono text-slate-500">₹{item.unitPrice} / {item.product.uom || 'unit'}</p>
                          </div>
                          <button onClick={() => removeFromCart(item.product.id)} className="text-slate-400 hover:text-red-500">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex justify-between items-center pt-1">
                          <div className="flex items-center gap-1.5">
                            <Button size="icon" variant="outline" className="h-6 w-6" onClick={() => updateCartItemQuantity(item.product.id, item.quantity - 1)}>
                              <Minus className="w-3 h-3" />
                            </Button>
                            <span className="font-mono text-xs font-bold w-6 text-center">{item.quantity}</span>
                            <Button size="icon" variant="outline" className="h-6 w-6" onClick={() => updateCartItemQuantity(item.product.id, item.quantity + 1)}>
                              <Plus className="w-3 h-3" />
                            </Button>
                          </div>
                          <span className="font-mono text-xs font-bold text-slate-900">
                            ₹{(item.quantity * item.unitPrice).toFixed(2)}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Payment Mode & Amount Paid */}
                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                  <div className="space-y-1">
                    <Label className="text-[10px] font-bold uppercase text-slate-500">Payment Mode</Label>
                    <Select value={paymentMode} onValueChange={(val: any) => setPaymentMode(val)}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Cash">Cash</SelectItem>
                        <SelectItem value="UPI">UPI / QR</SelectItem>
                        <SelectItem value="Card">Card</SelectItem>
                        <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                        <SelectItem value="Credit">Credit (Pay Later)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] font-bold uppercase text-slate-500">Amount Paid (₹)</Label>
                    <Input 
                      type="number" 
                      placeholder={calculations.grandTotal.toString()}
                      value={amountPaidInput}
                      onChange={e => setAmountPaidInput(e.target.value)}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                </div>

                {/* Financial Totals */}
                <div className="space-y-1.5 pt-3 border-t border-slate-200 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal:</span>
                    <span className="font-mono">₹{calculations.subtotal.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Discount:</span>
                    <span className="font-mono text-rose-600">-₹{calculations.totalDiscount.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>GST (CGST + SGST):</span>
                    <span className="font-mono">₹{calculations.totalTax.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Round Off:</span>
                    <span className="font-mono">₹{calculations.roundOff.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-base font-bold text-slate-900 pt-2 border-t border-slate-200">
                    <span>Grand Total:</span>
                    <span className="font-mono text-orange-600">₹{calculations.grandTotal.toFixed(2)}</span>
                  </div>
                  {balanceDue > 0 && (
                    <div className="flex justify-between text-xs font-semibold text-red-600">
                      <span>Balance Due (Credit):</span>
                      <span className="font-mono">₹{balanceDue.toFixed(2)}</span>
                    </div>
                  )}
                </div>
              </div>

              <Button 
                onClick={handleFinalizeInvoice} 
                disabled={isSubmitting || cart.length === 0} 
                className="w-full bg-orange-600 hover:bg-orange-700 h-11 font-bold text-sm gap-2 mt-4"
              >
                <Receipt className="w-4 h-4" /> {isSubmitting ? 'Processing Bill...' : `Generate Bill (₹${calculations.grandTotal})`}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      {import.meta.env.DEV && (
        <Card className="border-slate-300 bg-slate-50/80 shadow-xs">
          <CardHeader className="py-3 px-4 flex flex-row items-center justify-between gap-3 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <Bug className="w-4 h-4 text-indigo-600" />
              <CardTitle className="text-xs font-mono font-bold uppercase tracking-wider text-slate-800">
                DEV POS Stock Diagnostic
              </CardTitle>
              {lastSyncedAt && (
                <span className="text-[10px] font-mono text-slate-500">
                  Synced: {formatDateIndian(lastSyncedAt, true)}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {scopedProducts.length > 0 && (
                <Select
                  value={devDiagnostic?.productId || ''}
                  onValueChange={(val) => setDiagProductId(val)}
                >
                  <SelectTrigger className="h-7 w-[220px] text-xs bg-white">
                    <SelectValue placeholder="Inspect product..." />
                  </SelectTrigger>
                  <SelectContent>
                    {scopedProducts.map(p => (
                      <SelectItem key={p.id} value={p.id} className="text-xs">
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-[11px] px-2 bg-white"
                onClick={() => setShowDevDiag(v => !v)}
              >
                {showDevDiag ? 'Hide' : 'Show'}
              </Button>
            </div>
          </CardHeader>
          {showDevDiag && devDiagnostic && (
            <CardContent className="p-4 space-y-3 text-xs font-mono">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                  <div className="text-[10px] text-slate-500 uppercase">Product & Canonical ID</div>
                  <div className="font-bold text-slate-900 truncate">{devDiagnostic.productName}</div>
                  <div className="text-[11px] text-slate-600 break-all">{devDiagnostic.productId}</div>
                </div>
                <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                  <div className="text-[10px] text-slate-500 uppercase">Shop & Stock Location</div>
                  <div className="font-bold text-slate-900 break-all">{devDiagnostic.shopId || '(missing shopId)'}</div>
                  <div className="text-[11px] text-slate-600">{devDiagnostic.stockLocation}</div>
                </div>
                <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                  <div className="text-[10px] text-slate-500 uppercase">Physical / Available / POS Mapped</div>
                  <div className="font-bold text-slate-900">
                    {devDiagnostic.canonicalPhysicalStock} / {devDiagnostic.availableStock} / {devDiagnostic.posMappedStock} {devDiagnostic.uom}
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Reserved: {devDiagnostic.reservedStock} • Incoming: {devDiagnostic.incomingQuantity}
                  </div>
                </div>
                <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                  <div className="text-[10px] text-slate-500 uppercase">Cart Req & Validation</div>
                  <div className="font-bold text-slate-900">
                    Requested: {devDiagnostic.cartRequestedQuantity} • [{devDiagnostic.validationResult}]
                  </div>
                  <div className={cn(
                    "text-[11px]",
                    devDiagnostic.validationResult === 'INSUFFICIENT' ? 'text-rose-600' : 'text-emerald-700'
                  )}>
                    {devDiagnostic.validationMessage}
                  </div>
                </div>
              </div>

              <div className="p-2.5 bg-white rounded-lg border border-slate-200 space-y-1">
                <div className="text-[10px] text-slate-500 uppercase">
                  Canonical Stock Doc ID: <span className="text-slate-800 font-semibold">{devDiagnostic.canonicalStockDocId}</span>
                </div>
                {devDiagnostic.rawStockDocuments.length === 0 ? (
                  <div className="text-[11px] text-amber-700">
                    No raw stock documents matched for this shop/location (resolved via movement ledger if STOCK_IN exists).
                  </div>
                ) : (
                  <div className="space-y-1">
                    {devDiagnostic.rawStockDocuments.map(raw => (
                      <div key={raw.docId} className="text-[11px] text-slate-700 flex flex-wrap gap-x-4 gap-y-0.5 border-t border-slate-100 pt-1">
                        <span>docId: <strong>{raw.docId}</strong></span>
                        <span>projectId: <strong>{raw.projectId || '(blank)'}</strong></span>
                        <span>physicalStock: <strong>{raw.physicalStock ?? 'n/a'}</strong></span>
                        <span>availableStock: <strong>{raw.availableStock ?? 'n/a'}</strong></span>
                        <span>reservedStock: <strong>{raw.reservedStock ?? 0}</strong></span>
                        <span>incomingQty: <strong>{raw.incomingQuantity ?? 0}</strong></span>
                        <span>ledgerSynced: <strong>{String(raw.ledgerSynced ?? false)}</strong></span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          )}
        </Card>
      )}
    </div>
  );
}

