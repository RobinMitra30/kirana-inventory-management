import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Product, Supplier, SupplierProductMapping } from '@/types';
import { useAuth } from '@/lib/auth-context';
import { SupplierService, SupplierMappingService } from '@/services/store';
import { resolveProductSupplier, isMappingActive, isSupplierActive } from '@/services/reorderEngine';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { ArrowLeft, Package, History, Info, Briefcase, FileText, Truck, Star, Sparkles } from 'lucide-react';
import { SupplierIntelligenceModal } from '@/components/SupplierIntelligenceModal';

export function ProductDetails({
  product,
  onBack,
  suppliers: propSuppliers,
  mappings: propMappings
}: {
  product: Product;
  onBack: () => void;
  suppliers?: Supplier[];
  mappings?: SupplierProductMapping[];
}) {
  const navigate = useNavigate();
  const { profile, shop } = useAuth();
  const shopId = (product as any)?.shopId || profile?.shopId || shop?.shopId || (shop as any)?.id || '';

  const [fetchedSuppliers, setFetchedSuppliers] = useState<Supplier[]>([]);
  const [fetchedMappings, setFetchedMappings] = useState<SupplierProductMapping[]>([]);
  const [isIntelligenceOpen, setIsIntelligenceOpen] = useState(false);

  useEffect(() => {
    if ((propSuppliers && propMappings) || !shopId) return;
    const unsubSup = SupplierService.subscribe(shopId, setFetchedSuppliers);
    const unsubMap = SupplierMappingService.subscribeForShop(shopId, setFetchedMappings);
    return () => {
      unsubSup();
      unsubMap();
    };
  }, [propSuppliers, propMappings, shopId]);

  const suppliers = propSuppliers || fetchedSuppliers;
  const mappings = propMappings || fetchedMappings;

  const resolvedSupplier = useMemo(
    () => resolveProductSupplier(product, mappings, suppliers),
    [product, mappings, suppliers]
  );

  const productSupplierMappings = useMemo(() => {
    const activeSupIds = new Set(suppliers.filter(isSupplierActive).map(s => s.supplierId));
    return mappings
      .filter(m => m.productId === product.id && isMappingActive(m) && activeSupIds.has(m.supplierId))
      .map(m => ({
        mapping: m,
        supplier: suppliers.find(s => s.supplierId === m.supplierId)!
      }));
  }, [mappings, suppliers, product.id]);

  if (!product) return null;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={onBack} className="rounded-full shrink-0">
          <ArrowLeft className="w-5 h-5 text-slate-500" />
        </Button>
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 font-serif italic">{product.name}</h1>
          <p className="text-slate-500 text-sm">Product Master Details</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card className="rounded-[2.5rem] shadow-xl shadow-slate-200/50 border-none bg-white overflow-hidden">
            <CardHeader className="p-8 border-b border-slate-50">
              <CardTitle className="text-xl font-bold italic tracking-tight text-slate-900 flex items-center gap-2">
                <Info className="w-5 h-5 text-primary" /> Basic Information
              </CardTitle>
            </CardHeader>
            <CardContent className="p-8">
              <div className="grid grid-cols-2 md:grid-cols-3 gap-8">
                <div className="space-y-1">
                  <p className="text-[10px] uppercase font-bold text-slate-400 tracking-widest">Category</p>
                  <p className="font-bold text-slate-900">{product.category}</p>
                </div>
                <div className="space-y-1">
                  <p className="text-[10px] uppercase font-bold text-slate-400 tracking-widest">Sub-category</p>
                  <p className="font-bold text-slate-900">{product.subcategory || '—'}</p>
                </div>
                <div className="space-y-1">
                  <p className="text-[10px] uppercase font-bold text-slate-400 tracking-widest">UOM</p>
                  <p className="font-bold text-slate-900 uppercase font-mono">{product.uom}</p>
                </div>
                <div className="space-y-1">
                  <p className="text-[10px] uppercase font-bold text-slate-400 tracking-widest">Size</p>
                  <p className="font-bold text-slate-900">{product.size || '—'}</p>
                </div>
                <div className="space-y-1">
                  <p className="text-[10px] uppercase font-bold text-slate-400 tracking-widest">Standard Price</p>
                  <p className="font-black text-slate-900 italic text-xl">
                    ₹{(Number.isFinite(product.unitPrice) ? product.unitPrice : 0).toLocaleString()}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-[10px] uppercase font-bold text-slate-400 tracking-widest">Min Stock</p>
                  <p className="font-bold text-slate-900">
                    {(Number.isFinite(product.minStockLevel) ? product.minStockLevel : 0).toLocaleString()}
                  </p>
                </div>
                <div className="space-y-1 col-span-2 md:col-span-3">
                  <p className="text-[10px] uppercase font-bold text-slate-400 tracking-widest">Description</p>
                  <p className="font-medium text-slate-600 leading-relaxed text-sm">
                    {product.description || 'No description available for this product.'}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-[2.5rem] shadow-xl shadow-slate-200/50 border-none bg-white overflow-hidden">
            <CardHeader className="p-8 border-b border-slate-50 flex flex-row items-center justify-between gap-4">
              <div>
                <CardTitle className="text-xl font-bold italic tracking-tight text-slate-900 flex items-center gap-2">
                  <Truck className="w-5 h-5 text-teal-600" /> Preferred Supplier & Procurement Terms
                </CardTitle>
                <CardDescription className="text-xs font-medium text-slate-500">
                  Active supplier mappings, preferred supplier, cost, pack size, MOQ, and lead time.
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-xl font-bold text-xs border-teal-200 text-teal-800 hover:bg-teal-50 gap-1.5"
                  onClick={() => setIsIntelligenceOpen(true)}
                >
                  <Sparkles className="w-3.5 h-3.5 text-teal-600" />
                  Supplier Intelligence
                </Button>
                <Button variant="outline" size="sm" className="rounded-xl font-bold text-xs" onClick={() => navigate('/vendors')}>
                  Manage Mappings
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-8 space-y-6">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
                <div className="space-y-1 col-span-2 md:col-span-1">
                  <p className="text-[10px] uppercase font-bold text-slate-400 tracking-widest">Preferred Supplier</p>
                  {resolvedSupplier.preferredSupplier ? (
                    <p className="font-bold text-teal-800 flex items-center gap-1">
                      <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                      {resolvedSupplier.preferredSupplier.supplierName}
                    </p>
                  ) : (
                    <p className="font-bold text-amber-700">No Preferred Supplier</p>
                  )}
                </div>
                <div className="space-y-1">
                  <p className="text-[10px] uppercase font-bold text-slate-400 tracking-widest">Purchase Cost</p>
                  <p className="font-bold text-slate-900">
                    {resolvedSupplier.purchaseCostConfigured ? `₹${resolvedSupplier.purchasePrice.toFixed(2)}` : 'Missing'}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-[10px] uppercase font-bold text-slate-400 tracking-widest">Pack Size / MOQ</p>
                  <p className="font-bold text-slate-900">
                    {resolvedSupplier.packSize} / {resolvedSupplier.moqConfigured ? resolvedSupplier.moq : 'Not set'}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-[10px] uppercase font-bold text-slate-400 tracking-widest">Lead Time</p>
                  <p className="font-bold text-slate-900">
                    {resolvedSupplier.leadTimeConfigured ? `${resolvedSupplier.leadTimeDays} days` : 'Not set'}
                  </p>
                </div>
              </div>

              {productSupplierMappings.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <p className="text-[10px] uppercase font-bold text-slate-400 tracking-widest">
                    All Active Supplier Mappings ({productSupplierMappings.length})
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {productSupplierMappings.map(({ mapping, supplier }) => (
                      <Badge
                        key={mapping.mappingId}
                        variant="outline"
                        className={`px-3 py-1 text-xs font-semibold ${
                          mapping.isPreferred
                            ? 'bg-amber-50 border-amber-200 text-amber-900'
                            : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        {supplier.supplierName}
                        {mapping.isPreferred ? ' (Preferred)' : ''}
                        {mapping.purchasePrice ? ` • ₹${mapping.purchasePrice}` : ''}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="rounded-[2.5rem] shadow-xl shadow-slate-200/50 border-none bg-slate-900 text-white overflow-hidden">
            <CardHeader className="p-8 border-b border-slate-800">
              <CardTitle className="text-xl font-bold italic tracking-tight text-white flex items-center gap-2">
                <Package className="w-5 h-5 text-orange-400" /> Stock Modules
              </CardTitle>
              <CardDescription className="text-slate-400 font-medium">Navigate to live modules</CardDescription>
            </CardHeader>
            <CardContent className="p-6">
              <div className="grid grid-cols-1 gap-3">
                <Button className="w-full h-12 bg-white/10 hover:bg-white/20 text-white font-bold justify-start" onClick={() => navigate(`/inventory/dashboard?search=${encodeURIComponent(product.name)}`)}>
                  <Package className="w-4 h-4 mr-3" /> View Inventory
                </Button>
                <Button className="w-full h-12 bg-white/10 hover:bg-white/20 text-white font-bold justify-start" onClick={() => navigate('/vendors')}>
                  <Briefcase className="w-4 h-4 mr-3" /> View Suppliers
                </Button>
                <Button className="w-full h-12 bg-white/10 hover:bg-white/20 text-white font-bold justify-start" onClick={() => navigate('/orders')}>
                  <FileText className="w-4 h-4 mr-3" /> View Purchase Orders
                </Button>
                <Button className="w-full h-12 bg-white/10 hover:bg-white/20 text-white font-bold justify-start" onClick={() => navigate('/material-price-history')}>
                  <History className="w-4 h-4 mr-3" /> View Price History
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <SupplierIntelligenceModal
        open={isIntelligenceOpen}
        onOpenChange={setIsIntelligenceOpen}
        preselectedProduct={product}
      />
    </div>
  );
}
