import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/lib/auth-context';
import { SupplierService, SupplierMappingService, ProductService } from '@/services/store';
import { Supplier, SupplierProductMapping, Product } from '@/types';
import { filterTenantScoped, isActiveCatalogProduct } from '@/utils/inventory';
import {
  getSupplierMappingSummary,
  resolveProductSupplier,
  isAuthorizedMappingManager,
  isSupplierActive,
  isMappingActive,
  hasDuplicateActiveMapping
} from '@/services/reorderEngine';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog';
import { Label } from '@/components/ui/label';
import {
  Truck,
  Plus,
  Search,
  Phone,
  Mail,
  MapPin,
  Building2,
  Edit2,
  Star,
  Package,
  AlertCircle,
  ChevronRight,
  Clock,
  RotateCcw,
  ShieldAlert,
  Sparkles
} from 'lucide-react';
import { toast } from 'sonner';
import { SupplierIntelligenceModal } from '@/components/SupplierIntelligenceModal';

interface MappingFormState {
  supplierId: string;
  productId: string;
  supplierProductCode: string;
  purchasePrice: string;
  packSize: string;
  minimumOrderQuantity: string;
  leadTimeDays: string;
  isPreferred: boolean;
  isActive: boolean;
}

const EMPTY_SUPPLIER_FORM = {
  supplierName: '',
  contactPerson: '',
  phone: '',
  alternatePhone: '',
  email: '',
  address: '',
  city: '',
  gstNumber: '',
  notes: ''
};

const EMPTY_MAPPING_FORM: MappingFormState = {
  supplierId: '',
  productId: '',
  supplierProductCode: '',
  purchasePrice: '',
  packSize: '1',
  minimumOrderQuantity: '',
  leadTimeDays: '',
  isPreferred: false,
  isActive: true
};

export default function SuppliersPage() {
  const { profile, shop, loading: authLoading } = useAuth();
  const shopId = profile?.shopId || shop?.shopId || '';
  const canManageMappings = isAuthorizedMappingManager(profile, shopId);

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [mappings, setMappings] = useState<SupplierProductMapping[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [isSyncingCatalogMatches, setIsSyncingCatalogMatches] = useState(false);
  const [pendingStatusAction, setPendingStatusAction] = useState<{ supplier: Supplier; nextActive: boolean } | null>(null);
  const [isUpdatingSupplierStatus, setIsUpdatingSupplierStatus] = useState(false);

  const [activeTab, setActiveTab] = useState<'SUPPLIERS' | 'PRODUCTS'>('SUPPLIERS');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ACTIVE');

  // Product Preferred Suppliers Tab State
  const [productViewSearch, setProductViewSearch] = useState('');
  const [productViewFilter, setProductViewFilter] = useState<'ALL' | 'MAPPED' | 'UNMAPPED'>('ALL');

  // Supplier Intelligence Modal State
  const [isIntelligenceOpen, setIsIntelligenceOpen] = useState(false);
  const [intelligenceProduct, setIntelligenceProduct] = useState<Product | null>(null);

  // Supplier Modal & Details State
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [selectedSupplierIdForDetails, setSelectedSupplierIdForDetails] = useState<string | null>(null);
  const [mappedProductSearch, setMappedProductSearch] = useState('');
  const [mappedFilter, setMappedFilter] = useState<'ACTIVE' | 'PREFERRED' | 'MISSING_TERMS' | 'INACTIVE' | 'ALL'>('ACTIVE');

  // Mapping Modal State (supports Add + Edit)
  const [isMappingOpen, setIsMappingOpen] = useState(false);
  const [editingMapping, setEditingMapping] = useState<SupplierProductMapping | null>(null);
  const [mappingProductSearch, setMappingProductSearch] = useState('');
  const [mappingData, setMappingData] = useState<MappingFormState>(EMPTY_MAPPING_FORM);
  const [formData, setFormData] = useState(EMPTY_SUPPLIER_FORM);

  useEffect(() => {
    if (authLoading) return;
    if (!shopId) {
      setSuppliers([]);
      setMappings([]);
      setProducts([]);
      return;
    }
    const unsubSuppliers = SupplierService.subscribe(shopId, setSuppliers);
    const unsubMappings = SupplierMappingService.subscribeForShop(shopId, setMappings);
    const unsubProducts = ProductService.subscribe(setProducts, { shopId });

    return () => {
      unsubSuppliers();
      unsubMappings();
      unsubProducts();
    };
  }, [authLoading, shopId]);

  const scopedProducts = useMemo(
    () => (filterTenantScoped(products as any[], shopId) as Product[]).filter(isActiveCatalogProduct),
    [products, shopId]
  );

  const scopedSuppliers = useMemo(
    () => filterTenantScoped(suppliers as any[], shopId) as Supplier[],
    [suppliers, shopId]
  );

  const scopedMappings = useMemo(
    () => filterTenantScoped(mappings as any[], shopId) as SupplierProductMapping[],
    [mappings, shopId]
  );

  const activeSuppliers = useMemo(
    () => scopedSuppliers.filter(isSupplierActive),
    [scopedSuppliers]
  );

  const selectedSupplierForDetails = useMemo(
    () => scopedSuppliers.find(s => s.supplierId === selectedSupplierIdForDetails) || null,
    [scopedSuppliers, selectedSupplierIdForDetails]
  );

  const filteredSuppliers = useMemo(() => {
    const s = search.trim().toLowerCase();
    return scopedSuppliers.filter(sup => {
      const matchesSearch =
        !s ||
        (sup.supplierName || '').toLowerCase().includes(s) ||
        (sup.phone || '').toLowerCase().includes(s) ||
        (sup.contactPerson || '').toLowerCase().includes(s) ||
        (sup.city || '').toLowerCase().includes(s) ||
        (sup.gstNumber || '').toLowerCase().includes(s);

      if (statusFilter === 'ACTIVE' && !isSupplierActive(sup)) return false;
      if (statusFilter === 'INACTIVE' && isSupplierActive(sup)) return false;

      return matchesSearch;
    });
  }, [scopedSuppliers, search, statusFilter]);

  const productPreferredRows = useMemo(() => {
    const q = productViewSearch.trim().toLowerCase();
    return scopedProducts
      .map(prod => {
        const resolved = resolveProductSupplier(prod, scopedMappings, scopedSuppliers);
        return {
          product: prod,
          resolved
        };
      })
      .filter(({ product, resolved }) => {
        if (productViewFilter === 'MAPPED' && !resolved.preferredSupplier && resolved.mappedSupplierCount === 0) {
          return false;
        }
        if (productViewFilter === 'UNMAPPED' && resolved.preferredSupplier) {
          return false;
        }
        if (!q) return true;
        return (
          (product.name || '').toLowerCase().includes(q) ||
          (product.sku || '').toLowerCase().includes(q) ||
          (product.barcode || '').toLowerCase().includes(q) ||
          (resolved.preferredSupplier?.supplierName || '').toLowerCase().includes(q)
        );
      });
  }, [scopedProducts, scopedMappings, scopedSuppliers, productViewSearch, productViewFilter]);

  const getSupplierSummary = (supplier: Supplier) => {
    return getSupplierMappingSummary(supplier, scopedMappings, scopedProducts);
  };

  const selectedSupplierSummary = useMemo(() => {
    if (!selectedSupplierForDetails) return null;
    return getSupplierMappingSummary(selectedSupplierForDetails, scopedMappings, scopedProducts);
  }, [selectedSupplierForDetails, scopedMappings, scopedProducts]);

  const filteredModalMappings = useMemo(() => {
    if (!selectedSupplierSummary || !selectedSupplierForDetails) return [];
    const q = mappedProductSearch.trim().toLowerCase();

    const pool =
      mappedFilter === 'INACTIVE'
        ? selectedSupplierSummary.inactiveMappings
        : mappedFilter === 'ALL'
          ? [...selectedSupplierSummary.explicitMappings, ...selectedSupplierSummary.inactiveMappings]
          : selectedSupplierSummary.explicitMappings;

    return pool.filter(m => {
      if (mappedFilter === 'PREFERRED' && !m.isPreferred) return false;
      if (mappedFilter === 'MISSING_TERMS') {
        const hasMissing =
          !(Number(m.purchasePrice) > 0) ||
          m.minimumOrderQuantity === null ||
          m.minimumOrderQuantity === undefined ||
          m.leadTimeDays === null ||
          m.leadTimeDays === undefined;
        if (!hasMissing) return false;
      }

      if (!q) return true;
      const prod = scopedProducts.find(p => p.id === m.productId) || products.find(p => p.id === m.productId);
      return (
        (prod?.name || '').toLowerCase().includes(q) ||
        (prod?.sku || '').toLowerCase().includes(q) ||
        (prod?.barcode || '').toLowerCase().includes(q) ||
        (m.supplierProductCode || '').toLowerCase().includes(q)
      );
    });
  }, [selectedSupplierSummary, selectedSupplierForDetails, mappedFilter, mappedProductSearch, scopedProducts, products]);

  // Catalog products searchable inside Mapping Dialog (name, SKU, barcode)
  const pickerProducts = useMemo(() => {
    const q = mappingProductSearch.trim().toLowerCase();
    return scopedProducts.filter(p => {
      if (!q) return true;
      return (
        (p.name || '').toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q)
      );
    });
  }, [scopedProducts, mappingProductSearch]);

  const selectedPickerProductInfo = useMemo(() => {
    if (!mappingData.productId) return null;
    const prod = scopedProducts.find(p => p.id === mappingData.productId);
    if (!prod) return null;
    const resolved = resolveProductSupplier(prod, scopedMappings, scopedSuppliers);
    return { product: prod, resolved };
  }, [mappingData.productId, scopedProducts, scopedMappings, scopedSuppliers]);

  const openCreateMappingModal = (preset?: { supplierId?: string; productId?: string }) => {
    if (!canManageMappings) {
      toast.error('Only authorized Owners or Managers can manage supplier-product mappings.');
      return;
    }
    const defaultSupId =
      preset?.supplierId ||
      (selectedSupplierForDetails && isSupplierActive(selectedSupplierForDetails)
        ? selectedSupplierForDetails.supplierId
        : activeSuppliers[0]?.supplierId || '');

    const presetProd = preset?.productId ? scopedProducts.find(p => p.id === preset.productId) : undefined;
    const presetPrice =
      presetProd && Number(presetProd.purchasePrice) > 0 ? String(presetProd.purchasePrice) : '';

    setEditingMapping(null);
    setMappingProductSearch('');
    setMappingData({
      supplierId: defaultSupId,
      productId: preset?.productId || '',
      supplierProductCode: presetProd?.sku || '',
      purchasePrice: presetPrice,
      packSize: '1',
      minimumOrderQuantity: '',
      leadTimeDays: '',
      isPreferred: false,
      isActive: true
    });
    setIsMappingOpen(true);
  };

  const openEditMappingModal = (mapping: SupplierProductMapping) => {
    if (!canManageMappings) {
      toast.error('Only authorized Owners or Managers can edit supplier-product mappings.');
      return;
    }
    setEditingMapping(mapping);
    setMappingProductSearch('');
    setMappingData({
      supplierId: mapping.supplierId,
      productId: mapping.productId,
      supplierProductCode: mapping.supplierProductCode || '',
      purchasePrice:
        mapping.purchasePrice !== null && mapping.purchasePrice !== undefined && Number(mapping.purchasePrice) > 0
          ? String(mapping.purchasePrice)
          : '',
      packSize: String(mapping.packSize > 0 ? mapping.packSize : 1),
      minimumOrderQuantity:
        mapping.minimumOrderQuantity !== null && mapping.minimumOrderQuantity !== undefined
          ? String(mapping.minimumOrderQuantity)
          : '',
      leadTimeDays:
        mapping.leadTimeDays !== null && mapping.leadTimeDays !== undefined
          ? String(mapping.leadTimeDays)
          : '',
      isPreferred: Boolean(mapping.isPreferred),
      isActive: isMappingActive(mapping)
    });
    setIsMappingOpen(true);
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageMappings) {
      toast.error('Only authorized Owners or Managers can manage suppliers.');
      return;
    }
    if (!formData.supplierName.trim()) {
      toast.error('Supplier name is mandatory.');
      return;
    }
    if (!formData.phone.trim()) {
      toast.error('Phone number is mandatory.');
      return;
    }

    try {
      if (editingSupplier) {
        await SupplierService.update(
          editingSupplier.supplierId,
          formData,
          profile,
          shopId,
          editingSupplier.docId
        );
        toast.success('Supplier updated successfully.');
      } else {
        await SupplierService.add(shopId, formData, profile);
        toast.success('Supplier added successfully.');
      }
      setIsAddOpen(false);
      setEditingSupplier(null);
      setFormData(EMPTY_SUPPLIER_FORM);
    } catch (err: any) {
      toast.error(err.message || 'Failed to save supplier.');
    }
  };

  const requestSupplierStatusChange = (supplier: Supplier, nextActive: boolean) => {
    if (!canManageMappings) {
      toast.error('Only authorized Owners or Managers can update supplier status.');
      return;
    }
    if (isUpdatingSupplierStatus) return;
    const currentlyActive = isSupplierActive(supplier);
    if (currentlyActive === nextActive) return;
    setPendingStatusAction({ supplier, nextActive });
  };

  const handleConfirmSupplierStatusChange = async () => {
    if (!pendingStatusAction || isUpdatingSupplierStatus) return;
    if (!canManageMappings) {
      toast.error('Only authorized Owners or Managers can update supplier status.');
      return;
    }

    const { supplier, nextActive } = pendingStatusAction;
    if (isSupplierActive(supplier) === nextActive) {
      setPendingStatusAction(null);
      return;
    }

    setIsUpdatingSupplierStatus(true);
    try {
      const result = await SupplierService.setStatus(
        supplier.supplierId,
        nextActive,
        profile,
        shopId,
        supplier.docId
      );

      setSuppliers(prev =>
        prev.map(s =>
          s.supplierId === result.supplierId || (result.docId && s.docId === result.docId)
            ? { ...s, isActive: result.isActive, updatedAt: result.supplier.updatedAt }
            : s
        )
      );

      setPendingStatusAction(null);
      toast.success(
        nextActive
          ? `${supplier.supplierName} activated.`
          : `${supplier.supplierName} deactivated.`
      );
    } catch (err: any) {
      console.error('Supplier status update failed:', err);
      toast.error(err?.message || `Failed to ${nextActive ? 'activate' : 'deactivate'} supplier.`);
    } finally {
      setIsUpdatingSupplierStatus(false);
    }
  };

  const handleSaveMapping = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageMappings) {
      toast.error('Only authorized Owners or Managers can manage mappings.');
      return;
    }
    if (!mappingData.supplierId) {
      toast.error('Please select an active supplier.');
      return;
    }
    if (!mappingData.productId) {
      toast.error('Please select a product.');
      return;
    }
    const packNum = Number(mappingData.packSize);
    if (!Number.isFinite(packNum) || packNum <= 0) {
      toast.error('Pack size must be greater than zero.');
      return;
    }

    const parsedPrice =
      mappingData.purchasePrice.trim() !== '' ? Number(mappingData.purchasePrice) : null;
    if (parsedPrice !== null && (!Number.isFinite(parsedPrice) || parsedPrice < 0)) {
      toast.error('Purchase cost cannot be negative.');
      return;
    }

    const parsedMoq =
      mappingData.minimumOrderQuantity.trim() !== '' ? Number(mappingData.minimumOrderQuantity) : null;
    if (parsedMoq !== null && (!Number.isFinite(parsedMoq) || parsedMoq < 0)) {
      toast.error('MOQ cannot be negative.');
      return;
    }

    const parsedLeadTime =
      mappingData.leadTimeDays.trim() !== '' ? Number(mappingData.leadTimeDays) : null;
    if (parsedLeadTime !== null && (!Number.isFinite(parsedLeadTime) || parsedLeadTime < 0)) {
      toast.error('Lead time cannot be negative.');
      return;
    }

    try {
      if (editingMapping) {
        await SupplierMappingService.updateMapping(
          editingMapping.mappingId,
          editingMapping.productId,
          shopId,
          {
            supplierProductCode: mappingData.supplierProductCode.trim(),
            purchasePrice: parsedPrice,
            packSize: packNum,
            minimumOrderQuantity: parsedMoq,
            leadTimeDays: parsedLeadTime,
            isPreferred: mappingData.isActive ? mappingData.isPreferred : false,
            isActive: mappingData.isActive
          },
          profile
        );
        toast.success('Supplier-product mapping updated.');
      } else {
        await SupplierMappingService.addMapping(
          shopId,
          {
            supplierId: mappingData.supplierId,
            productId: mappingData.productId,
            supplierProductCode: mappingData.supplierProductCode.trim(),
            purchasePrice: parsedPrice,
            packSize: packNum,
            minimumOrderQuantity: parsedMoq,
            leadTimeDays: parsedLeadTime,
            isPreferred: mappingData.isPreferred,
            isActive: true
          },
          profile
        );
        toast.success('Product successfully mapped to supplier.');
      }

      setIsMappingOpen(false);
      setEditingMapping(null);
      setMappingData(EMPTY_MAPPING_FORM);
    } catch (err: any) {
      toast.error(err.message || 'Failed to save mapping.');
    }
  };

  const handleTogglePreferred = async (mapping: SupplierProductMapping) => {
    if (!canManageMappings) {
      toast.error('Only authorized Owners or Managers can change preferred supplier.');
      return;
    }
    if (!isMappingActive(mapping)) {
      toast.error('Reactivate this mapping before marking it as preferred.');
      return;
    }
    try {
      await SupplierMappingService.updateMapping(
        mapping.mappingId,
        mapping.productId,
        shopId,
        { isPreferred: !mapping.isPreferred },
        profile
      );
      toast.success(mapping.isPreferred ? 'Preferred status cleared.' : 'Marked as preferred supplier.');
    } catch (err: any) {
      toast.error(err.message || 'Failed to update preferred supplier.');
    }
  };

  const handleDeactivateMapping = async (mappingId: string) => {
    if (!canManageMappings) {
      toast.error('Only authorized Owners or Managers can deactivate mappings.');
      return;
    }
    if (!confirm('Deactivate this product mapping?')) return;
    try {
      await SupplierMappingService.deactivateMapping(mappingId, profile, shopId);
      toast.success('Mapping deactivated.');
    } catch (err: any) {
      toast.error(err.message || 'Failed to deactivate mapping.');
    }
  };

  const handleReactivateMapping = async (mapping: SupplierProductMapping) => {
    if (!canManageMappings) {
      toast.error('Only authorized Owners or Managers can reactivate mappings.');
      return;
    }
    try {
      await SupplierMappingService.updateMapping(
        mapping.mappingId,
        mapping.productId,
        shopId,
        { isActive: true },
        profile
      );
      toast.success('Mapping reactivated.');
    } catch (err: any) {
      toast.error(err.message || 'Failed to reactivate mapping.');
    }
  };

  const handleFormalizeCatalogMatches = async (supplier: Supplier, catalogProducts: Product[]) => {
    if (!canManageMappings) {
      toast.error('Only authorized Owners or Managers can formalize mappings.');
      return;
    }
    if (!shopId || catalogProducts.length === 0) return;
    setIsSyncingCatalogMatches(true);
    let createdCount = 0;
    try {
      for (const prod of catalogProducts) {
        const hasAnyOtherPreferred = scopedMappings.some(
          m => m.productId === prod.id && isMappingActive(m) && m.isPreferred
        );
        const catalogCost = Number(prod.purchasePrice) > 0 ? Number(prod.purchasePrice) : null;
        await SupplierMappingService.addMapping(
          shopId,
          {
            supplierId: supplier.supplierId,
            productId: prod.id,
            supplierProductCode: prod.sku || '',
            purchasePrice: catalogCost,
            packSize: 1,
            minimumOrderQuantity: null,
            leadTimeDays: null,
            isPreferred: !hasAnyOtherPreferred,
            isActive: true
          },
          profile
        );
        createdCount++;
      }
      toast.success(`Formalized ${createdCount} supplier product mapping(s). Missing MOQ/lead times were left unset for explicit review.`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to formalize catalog product mappings.');
    } finally {
      setIsSyncingCatalogMatches(false);
    }
  };

  return (
    <div className="space-y-6 pb-12 font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white/70 backdrop-blur-xl p-6 rounded-3xl border border-white/80 shadow-lg shadow-teal-950/5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-teal-600 rounded-xl flex items-center justify-center text-white shadow-md shadow-teal-600/30">
            <Truck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Suppliers & Product Mappings</h1>
            <p className="text-xs font-semibold text-slate-500">Manage suppliers, product catalogs, preferred supplier links, pack sizes, MOQ, and lead times.</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-slate-100/90 p-1 rounded-2xl">
            <button
              type="button"
              onClick={() => setActiveTab('SUPPLIERS')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                activeTab === 'SUPPLIERS' ? 'bg-white text-teal-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Suppliers ({scopedSuppliers.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('PRODUCTS')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                activeTab === 'PRODUCTS' ? 'bg-white text-teal-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Product Preferred Suppliers ({scopedProducts.length})
            </button>
          </div>

          <div className="flex items-center gap-3">
            <Button
              onClick={() => {
                setIntelligenceProduct(null);
                setIsIntelligenceOpen(true);
              }}
              variant="outline"
              className="border-teal-200 text-teal-800 hover:bg-teal-50 font-bold rounded-xl h-11 px-4 gap-2 shadow-sm"
            >
              <Sparkles className="w-4 h-4 text-teal-600" />
              Live Supplier Intelligence
            </Button>

            {canManageMappings && (
              <Button
                onClick={() => {
                  setEditingSupplier(null);
                  setFormData(EMPTY_SUPPLIER_FORM);
                  setIsAddOpen(true);
                }}
                className="bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-xl shadow-lg shadow-teal-600/25 h-11 px-5 gap-2"
              >
                <Plus className="w-4 h-4" />
                Add Supplier
              </Button>
            )}
          </div>
        </div>
      </div>

      {!canManageMappings && (
        <div className="flex items-center gap-2.5 bg-amber-50 border border-amber-200 text-amber-900 px-4 py-3 rounded-2xl text-xs font-semibold">
          <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
          Read-only view: only shop Owners or Managers can add, edit, or deactivate suppliers and product mappings.
        </div>
      )}

      {activeTab === 'SUPPLIERS' ? (
        <>
          {/* Filters & Search */}
          <div className="flex flex-col sm:flex-row gap-4 items-center justify-between bg-white/50 backdrop-blur-md p-4 rounded-2xl border border-white/80">
            <div className="relative w-full sm:w-96">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <Input
                placeholder="Search suppliers by name, phone, city, GST..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="pl-10 h-11 bg-white/90 border-white/60 rounded-xl shadow-sm text-slate-900 font-semibold"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              {(['ACTIVE', 'INACTIVE', 'ALL'] as const).map(status => (
                <button
                  key={status}
                  onClick={() => setStatusFilter(status)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                    statusFilter === status
                      ? 'bg-teal-600 text-white shadow-md shadow-teal-600/20'
                      : 'bg-white/80 text-slate-600 hover:bg-white'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>

          {/* Supplier Grid */}
          {filteredSuppliers.length === 0 ? (
            <div className="bg-white/60 backdrop-blur-xl p-12 rounded-3xl border border-white/85 text-center space-y-4 shadow-sm">
              <div className="w-16 h-16 bg-teal-100 text-teal-600 rounded-2xl mx-auto flex items-center justify-center">
                <Truck className="w-8 h-8" />
              </div>
              <div className="max-w-md mx-auto space-y-1">
                <h3 className="text-lg font-bold text-slate-900">No suppliers found</h3>
                <p className="text-xs font-semibold text-slate-500">
                  {scopedSuppliers.length === 0
                    ? 'Your shop does not have any suppliers registered yet. Add your first supplier to begin mapping products and purchase orders.'
                    : 'No suppliers match your current search or filter criteria.'}
                </p>
              </div>
              {scopedSuppliers.length === 0 && canManageMappings && (
                <Button
                  onClick={() => setIsAddOpen(true)}
                  className="bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-xl h-11 px-6 shadow-md shadow-teal-600/20"
                >
                  <Plus className="w-4 h-4 mr-2" />
                  Add First Supplier
                </Button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredSuppliers.map(sup => {
                const summary = getSupplierSummary(sup);
                return (
                  <div
                    key={sup.supplierId}
                    className="bg-white/80 backdrop-blur-xl p-6 rounded-3xl border border-white/90 shadow-xl shadow-teal-950/5 flex flex-col justify-between space-y-4 hover:shadow-2xl transition-all group"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-lg font-extrabold text-slate-900 group-hover:text-teal-600 transition-colors">
                            {sup.supplierName}
                          </h3>
                          {sup.gstNumber && (
                            <p className="text-[11px] font-mono font-bold text-slate-500 mt-0.5">GST: {sup.gstNumber}</p>
                          )}
                        </div>
                        <Badge className={isSupplierActive(sup) ? 'bg-emerald-100 text-emerald-800 font-bold' : 'bg-slate-100 text-slate-600 font-bold'}>
                          {isSupplierActive(sup) ? 'Active' : 'Inactive'}
                        </Badge>
                      </div>

                      <div className="space-y-2 pt-2 text-xs font-semibold text-slate-600 border-t border-slate-100">
                        {sup.contactPerson && (
                          <div className="flex items-center gap-2">
                            <Building2 className="w-4 h-4 text-slate-400 shrink-0" />
                            <span>{sup.contactPerson}</span>
                          </div>
                        )}
                        <div className="flex items-center gap-2">
                          <Phone className="w-4 h-4 text-teal-600 shrink-0" />
                          <span>{sup.phone}</span>
                        </div>
                        {sup.email && (
                          <div className="flex items-center gap-2">
                            <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                            <span className="truncate">{sup.email}</span>
                          </div>
                        )}
                        {(sup.city || sup.address) && (
                          <div className="flex items-center gap-2">
                            <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                            <span className="truncate">{[sup.city, sup.address].filter(Boolean).join(', ')}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                          <Package className="w-4 h-4 text-teal-600" />
                          <span>{summary.totalMappedCount} Products Mapped</span>
                        </div>
                        {summary.preferredCount > 0 && (
                          <p className="text-[10px] font-bold text-amber-700 mt-0.5">
                            {summary.preferredCount} Preferred • {summary.explicitMappings.length} Explicit
                          </p>
                        )}
                      </div>

                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setMappedProductSearch('');
                          setMappedFilter(isSupplierActive(sup) ? 'ACTIVE' : 'ALL');
                          setSelectedSupplierIdForDetails(sup.supplierId);
                        }}
                        className="text-teal-600 hover:text-teal-700 hover:bg-teal-50 font-bold text-xs h-9 px-3 gap-1 rounded-xl"
                      >
                        View Details
                        <ChevronRight className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        /* Product Preferred Suppliers Directory Tab */
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-4 items-center justify-between bg-white/50 backdrop-blur-md p-4 rounded-2xl border border-white/80">
            <div className="relative w-full sm:w-96">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <Input
                placeholder="Search products by name, SKU, barcode, or supplier..."
                value={productViewSearch}
                onChange={e => setProductViewSearch(e.target.value)}
                className="pl-10 h-11 bg-white/90 border-white/60 rounded-xl shadow-sm text-slate-900 font-semibold"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              {([
                { label: 'All', value: 'ALL' },
                { label: 'Has Supplier', value: 'MAPPED' },
                { label: 'No Preferred Supplier', value: 'UNMAPPED' }
              ] as const).map(f => (
                <button
                  key={f.value}
                  onClick={() => setProductViewFilter(f.value)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                    productViewFilter === f.value
                      ? 'bg-teal-600 text-white shadow-md shadow-teal-600/20'
                      : 'bg-white/80 text-slate-600 hover:bg-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead className="font-bold text-slate-700 text-xs">Product / SKU / Barcode</TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs">Preferred Supplier</TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs">Mapped Suppliers</TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs">Purchase Cost</TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs">Pack / MOQ / Lead</TableHead>
                  <TableHead className="text-right font-bold text-slate-700 text-xs">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {productPreferredRows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-10 text-xs text-slate-500 font-semibold">
                      No matching catalog products found.
                    </TableCell>
                  </TableRow>
                ) : (
                  productPreferredRows.map(({ product, resolved }) => (
                    <TableRow key={product.id} className="hover:bg-slate-50/50">
                      <TableCell>
                        <p className="font-bold text-slate-900 text-xs">{product.name}</p>
                        <p className="text-[11px] font-mono text-slate-500">
                          SKU: {product.sku || 'N/A'}
                          {product.barcode ? ` • Barcode: ${product.barcode}` : ''}
                        </p>
                      </TableCell>
                      <TableCell>
                        {resolved.preferredSupplier ? (
                          <div>
                            <div className="flex items-center gap-1.5">
                              <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500 shrink-0" />
                              <span className="text-xs font-bold text-slate-900">
                                {resolved.preferredSupplier.supplierName}
                              </span>
                            </div>
                            <p className="text-[10px] text-slate-500">
                              {resolved.mappingSource === 'CATALOG_MATCH' ? 'Catalog Match' : 'Explicit Preferred'}
                            </p>
                          </div>
                        ) : (
                          <Badge className="bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                            No Preferred Supplier
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-xs font-bold text-slate-700">
                        {resolved.mappedSupplierCount > 0 ? `${resolved.mappedSupplierCount} active` : 'None'}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {resolved.purchaseCostConfigured ? (
                          <span className="font-bold text-emerald-700">₹{resolved.purchasePrice.toFixed(2)}</span>
                        ) : (
                          <span className="text-amber-700 font-semibold">Missing</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs font-semibold text-slate-600">
                        Pack: {resolved.packSize} • MOQ: {resolved.moqConfigured ? resolved.moq : 'Not set'} • Lead:{' '}
                        {resolved.leadTimeConfigured ? `${resolved.leadTimeDays}d` : 'Not set'}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setIntelligenceProduct(product);
                              setIsIntelligenceOpen(true);
                            }}
                            className="h-8 rounded-xl font-bold text-xs text-teal-700 hover:bg-teal-50 gap-1"
                            title="Research live suppliers using Olostep Web Data"
                          >
                            <Sparkles className="w-3 h-3 text-teal-600" />
                            Find Suppliers
                          </Button>

                          {resolved.preferredMapping && canManageMappings ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openEditMappingModal(resolved.preferredMapping!)}
                              className="h-8 rounded-xl font-bold text-xs gap-1"
                            >
                              <Edit2 className="w-3 h-3" /> Edit Terms
                            </Button>
                          ) : canManageMappings ? (
                            <Button
                              size="sm"
                              disabled={activeSuppliers.length === 0}
                              onClick={() =>
                                openCreateMappingModal({
                                  supplierId: resolved.preferredSupplier?.supplierId || activeSuppliers[0]?.supplierId,
                                  productId: product.id
                                })
                              }
                              className="bg-teal-600 hover:bg-teal-700 text-white h-8 rounded-xl font-bold text-xs"
                            >
                              Map Supplier
                            </Button>
                          ) : (
                            <span className="text-[11px] text-slate-400">Read-only</span>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* Add / Edit Supplier Dialog */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className="max-w-lg bg-white/95 backdrop-blur-2xl rounded-[2.5rem] p-8 shadow-2xl border-white/80">
          <DialogHeader>
            <DialogTitle className="text-2xl font-extrabold text-slate-900">
              {editingSupplier ? 'Edit Supplier' : 'Register New Supplier'}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveSupplier} className="space-y-4 pt-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2 sm:col-span-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">Supplier / Business Name *</Label>
                <Input
                  required
                  placeholder="e.g. Balaji Distributors"
                  value={formData.supplierName}
                  onChange={e => setFormData({ ...formData, supplierName: e.target.value })}
                  className="h-11 bg-white border-slate-200 rounded-xl font-semibold"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">Contact Phone *</Label>
                <Input
                  required
                  placeholder="e.g. +91 98765 43210"
                  value={formData.phone}
                  onChange={e => setFormData({ ...formData, phone: e.target.value })}
                  className="h-11 bg-white border-slate-200 rounded-xl font-semibold"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">Contact Person</Label>
                <Input
                  placeholder="e.g. Rajesh Sharma"
                  value={formData.contactPerson}
                  onChange={e => setFormData({ ...formData, contactPerson: e.target.value })}
                  className="h-11 bg-white border-slate-200 rounded-xl font-semibold"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">Email Address</Label>
                <Input
                  type="email"
                  placeholder="e.g. supplier@email.com"
                  value={formData.email}
                  onChange={e => setFormData({ ...formData, email: e.target.value })}
                  className="h-11 bg-white border-slate-200 rounded-xl font-semibold"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">GST Number</Label>
                <Input
                  placeholder="e.g. 22AAAAA0000A1Z5"
                  value={formData.gstNumber}
                  onChange={e => setFormData({ ...formData, gstNumber: e.target.value })}
                  className="h-11 bg-white border-slate-200 rounded-xl font-semibold"
                />
              </div>

              <div className="space-y-2 sm:col-span-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">City / Town</Label>
                <Input
                  placeholder="e.g. Indore"
                  value={formData.city}
                  onChange={e => setFormData({ ...formData, city: e.target.value })}
                  className="h-11 bg-white border-slate-200 rounded-xl font-semibold"
                />
              </div>

              <div className="space-y-2 sm:col-span-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">Full Address</Label>
                <Input
                  placeholder="e.g. Grain Market, Wholesalers Hub"
                  value={formData.address}
                  onChange={e => setFormData({ ...formData, address: e.target.value })}
                  className="h-11 bg-white border-slate-200 rounded-xl font-semibold"
                />
              </div>
            </div>

            <div className="pt-4 flex items-center justify-end gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsAddOpen(false)}
                className="rounded-xl h-11 font-bold"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-xl h-11 px-6 shadow-md shadow-teal-600/20"
              >
                {editingSupplier ? 'Update Supplier' : 'Save Supplier'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Supplier Details & Mapped Products Modal */}
      {selectedSupplierForDetails && (
        <Dialog
          open={Boolean(selectedSupplierForDetails)}
          onOpenChange={open => {
            if (!open && !isUpdatingSupplierStatus) {
              setPendingStatusAction(null);
              setSelectedSupplierIdForDetails(null);
            }
          }}
        >
          <DialogContent className="max-w-5xl bg-white/95 backdrop-blur-2xl rounded-[2.5rem] p-8 shadow-2xl border-white/80 max-h-[90vh] overflow-y-auto">
            <DialogHeader className="flex flex-row items-center justify-between gap-4 pr-10 pb-4 border-b border-slate-100">
              <div>
                <div className="flex items-center gap-2">
                  <DialogTitle className="text-2xl font-extrabold text-slate-900">
                    {selectedSupplierForDetails.supplierName}
                  </DialogTitle>
                  <Badge className={isSupplierActive(selectedSupplierForDetails) ? 'bg-emerald-100 text-emerald-800 font-bold' : 'bg-slate-100 text-slate-600 font-bold'}>
                    {isSupplierActive(selectedSupplierForDetails) ? 'Active' : 'Inactive'}
                  </Badge>
                </div>
                <p className="text-xs font-semibold text-slate-500 mt-1">Supplier Directory Profile & Product Catalog Mappings</p>
              </div>

              {canManageMappings && (
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    disabled={isUpdatingSupplierStatus}
                    onClick={() => {
                      setEditingSupplier(selectedSupplierForDetails);
                      setFormData({
                        supplierName: selectedSupplierForDetails.supplierName,
                        contactPerson: selectedSupplierForDetails.contactPerson || '',
                        phone: selectedSupplierForDetails.phone,
                        alternatePhone: selectedSupplierForDetails.alternatePhone || '',
                        email: selectedSupplierForDetails.email || '',
                        address: selectedSupplierForDetails.address || '',
                        city: selectedSupplierForDetails.city || '',
                        gstNumber: selectedSupplierForDetails.gstNumber || '',
                        notes: selectedSupplierForDetails.notes || ''
                      });
                      setIsAddOpen(true);
                    }}
                    variant="outline"
                    size="sm"
                    className="rounded-xl font-bold h-9 gap-1"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    Edit
                  </Button>
                  {isSupplierActive(selectedSupplierForDetails) ? (
                    <Button
                      type="button"
                      disabled={isUpdatingSupplierStatus}
                      onClick={() => requestSupplierStatusChange(selectedSupplierForDetails, false)}
                      variant="outline"
                      size="sm"
                      className="rounded-xl font-bold h-9 text-red-600 border-red-200 hover:bg-red-50"
                    >
                      {isUpdatingSupplierStatus ? 'Deactivating...' : 'Deactivate'}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      disabled={isUpdatingSupplierStatus}
                      onClick={() => requestSupplierStatusChange(selectedSupplierForDetails, true)}
                      variant="outline"
                      size="sm"
                      className="rounded-xl font-bold h-9 text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                    >
                      {isUpdatingSupplierStatus ? 'Activating...' : 'Activate'}
                    </Button>
                  )}
                </div>
              )}
            </DialogHeader>

            <div className="space-y-6 pt-4">
              {/* Supplier Info Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 bg-slate-50/80 p-4 rounded-2xl border border-slate-100">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Phone</p>
                  <p className="text-xs font-bold text-slate-900 mt-0.5">{selectedSupplierForDetails.phone}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Contact Person</p>
                  <p className="text-xs font-bold text-slate-900 mt-0.5">{selectedSupplierForDetails.contactPerson || 'N/A'}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Email</p>
                  <p className="text-xs font-bold text-slate-900 mt-0.5 truncate">{selectedSupplierForDetails.email || 'N/A'}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">GST Number</p>
                  <p className="text-xs font-mono font-bold text-slate-900 mt-0.5">{selectedSupplierForDetails.gstNumber || 'N/A'}</p>
                </div>
              </div>

              {/* Mapped Products Section */}
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">
                      Mapped Products & Pricing Terms ({selectedSupplierSummary?.explicitMappings.length || 0} active)
                    </h3>
                    <p className="text-xs text-slate-500 font-semibold">
                      Supplier-specific purchase prices, pack sizes, MOQ, lead times, and preferred status.
                    </p>
                  </div>

                  {canManageMappings && isSupplierActive(selectedSupplierForDetails) && (
                    <Button
                      onClick={() => openCreateMappingModal({ supplierId: selectedSupplierForDetails.supplierId })}
                      className="bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-xl h-10 px-4 gap-2 text-xs shadow-md shadow-teal-600/20"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Map Product
                    </Button>
                  )}
                </div>

                {/* Search and Filter Mapped Products */}
                <div className="flex flex-col sm:flex-row gap-3 items-center justify-between">
                  <div className="relative w-full sm:w-80">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                    <Input
                      placeholder="Filter mapped products by name, SKU, barcode..."
                      value={mappedProductSearch}
                      onChange={e => setMappedProductSearch(e.target.value)}
                      className="pl-9 h-9 bg-white border-slate-200 rounded-xl text-xs font-semibold"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {([
                      { label: 'Active', value: 'ACTIVE' },
                      { label: 'Preferred', value: 'PREFERRED' },
                      { label: 'Missing Terms', value: 'MISSING_TERMS' },
                      { label: `Inactive (${selectedSupplierSummary?.inactiveMappings.length || 0})`, value: 'INACTIVE' },
                      { label: 'All', value: 'ALL' }
                    ] as const).map(tab => (
                      <button
                        key={tab.value}
                        type="button"
                        onClick={() => setMappedFilter(tab.value)}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all ${
                          mappedFilter === tab.value
                            ? 'bg-teal-600 text-white shadow-sm'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
                  <Table>
                    <TableHeader className="bg-slate-50">
                      <TableRow>
                        <TableHead className="font-bold text-slate-700 text-xs">Product / SKU</TableHead>
                        <TableHead className="font-bold text-slate-700 text-xs">Supplier Code</TableHead>
                        <TableHead className="font-bold text-slate-700 text-xs">Purchase Cost</TableHead>
                        <TableHead className="font-bold text-slate-700 text-xs">Pack Size</TableHead>
                        <TableHead className="font-bold text-slate-700 text-xs">MOQ</TableHead>
                        <TableHead className="font-bold text-slate-700 text-xs">Lead Time</TableHead>
                        <TableHead className="font-bold text-slate-700 text-xs">Preferred</TableHead>
                        <TableHead className="text-right font-bold text-slate-700 text-xs">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredModalMappings.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={8} className="text-center py-8 text-xs text-slate-500 font-semibold">
                            No mappings match the selected filter. Click 'Map Product' above to link catalog items.
                          </TableCell>
                        </TableRow>
                      ) : (
                        filteredModalMappings.map(m => {
                          const prod = scopedProducts.find(p => p.id === m.productId) || products.find(p => p.id === m.productId);
                          const active = isMappingActive(m);
                          const hasCost = m.purchasePrice !== null && m.purchasePrice !== undefined && Number(m.purchasePrice) > 0;
                          const hasMoq = m.minimumOrderQuantity !== null && m.minimumOrderQuantity !== undefined;
                          const hasLead = m.leadTimeDays !== null && m.leadTimeDays !== undefined;
                          const currentProdResolved = prod ? resolveProductSupplier(prod, scopedMappings, scopedSuppliers) : null;
                          const otherPreferredName =
                            !m.isPreferred && currentProdResolved?.preferredSupplier
                              ? currentProdResolved.preferredSupplier.supplierName
                              : null;

                          return (
                            <TableRow key={m.mappingId} className={`hover:bg-slate-50/50 ${!active ? 'opacity-65 bg-slate-50/60' : ''}`}>
                              <TableCell className="text-xs">
                                <p className="font-bold text-slate-900">
                                  {prod?.name || 'Unknown Product'}
                                  {prod?.size && <span className="text-slate-500 font-normal ml-1">({prod.size})</span>}
                                </p>
                                <p className="text-[10px] font-mono text-slate-500">
                                  SKU: {prod?.sku || 'N/A'}
                                  {prod?.barcode ? ` • ${prod.barcode}` : ''}
                                </p>
                                {!active && (
                                  <Badge className="mt-1 bg-slate-200 text-slate-700 text-[9px] font-bold">Inactive</Badge>
                                )}
                              </TableCell>
                              <TableCell className="font-mono text-xs text-slate-600">{m.supplierProductCode || '—'}</TableCell>
                              <TableCell className="font-mono text-xs">
                                {hasCost ? (
                                  <span className="font-bold text-emerald-700">₹{Number(m.purchasePrice).toFixed(2)}</span>
                                ) : (
                                  <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-800 text-[10px] font-bold">
                                    Missing
                                  </Badge>
                                )}
                              </TableCell>
                              <TableCell className="text-xs font-semibold text-slate-700">
                                {m.packSize} {prod?.uom || 'Unit'}
                              </TableCell>
                              <TableCell className="text-xs font-semibold text-slate-700">
                                {hasMoq ? m.minimumOrderQuantity : <span className="text-slate-400">Not set</span>}
                              </TableCell>
                              <TableCell className="text-xs font-semibold text-slate-700">
                                {hasLead ? (
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                                    {m.leadTimeDays}d
                                  </span>
                                ) : (
                                  <span className="text-slate-400">Not set</span>
                                )}
                              </TableCell>
                              <TableCell>
                                {active ? (
                                  <div className="space-y-1">
                                    <button
                                      type="button"
                                      disabled={!canManageMappings}
                                      onClick={() => handleTogglePreferred(m)}
                                      className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold transition-all ${
                                        m.isPreferred
                                          ? 'bg-amber-100 text-amber-800 shadow-sm'
                                          : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                      } ${!canManageMappings ? 'cursor-not-allowed opacity-70' : ''}`}
                                    >
                                      <Star className={`w-3.5 h-3.5 ${m.isPreferred ? 'fill-amber-500 text-amber-500' : ''}`} />
                                      {m.isPreferred ? 'Preferred' : 'Make Preferred'}
                                    </button>
                                    {otherPreferredName && (
                                      <p className="text-[10px] text-slate-500">Pref: {otherPreferredName}</p>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-slate-400">—</span>
                                )}
                              </TableCell>
                              <TableCell className="text-right">
                                {canManageMappings && (
                                  <div className="inline-flex items-center gap-1">
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => openEditMappingModal(m)}
                                      className="text-slate-700 hover:bg-slate-100 text-xs font-bold h-8 px-2.5"
                                    >
                                      <Edit2 className="w-3.5 h-3.5 mr-1" />
                                      Edit
                                    </Button>
                                    {active ? (
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => handleDeactivateMapping(m.mappingId)}
                                        className="text-red-600 hover:bg-red-50 text-xs font-bold h-8 px-2.5"
                                      >
                                        Deactivate
                                      </Button>
                                    ) : (
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => handleReactivateMapping(m)}
                                        className="text-teal-700 hover:bg-teal-50 text-xs font-bold h-8 px-2.5 gap-1"
                                      >
                                        <RotateCcw className="w-3 h-3" />
                                        Reactivate
                                      </Button>
                                    )}
                                  </div>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })
                      )}
                    </TableBody>
                  </Table>
                </div>

                {selectedSupplierSummary && selectedSupplierSummary.catalogMatchedProducts.length > 0 && (
                  <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div>
                        <p className="text-xs font-extrabold text-amber-900">
                          Catalog-Linked Products ({selectedSupplierSummary.catalogMatchedProducts.length})
                        </p>
                        <p className="text-[11px] text-amber-800">
                          Matched via product catalog supplier field. Save explicit mappings to configure pack size, MOQ, lead time, and purchase cost.
                        </p>
                      </div>
                      {canManageMappings && isSupplierActive(selectedSupplierForDetails) && (
                        <Button
                          size="sm"
                          disabled={isSyncingCatalogMatches}
                          onClick={() =>
                            handleFormalizeCatalogMatches(
                              selectedSupplierForDetails,
                              selectedSupplierSummary.catalogMatchedProducts
                            )
                          }
                          className="bg-amber-700 hover:bg-amber-800 text-white font-bold text-xs rounded-xl h-9 px-4 shrink-0"
                        >
                          {isSyncingCatalogMatches ? 'Saving...' : 'Save All to Supplier Terms'}
                        </Button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {selectedSupplierSummary.catalogMatchedProducts.slice(0, 12).map(prod => (
                        <Badge key={prod.id} variant="outline" className="bg-white border-amber-200 text-slate-800 font-semibold text-[11px]">
                          {prod.name} {prod.sku ? `(${prod.sku})` : ''}
                        </Badge>
                      ))}
                      {selectedSupplierSummary.catalogMatchedProducts.length > 12 && (
                        <Badge variant="outline" className="bg-white border-amber-200 text-amber-900 font-bold text-[11px]">
                          +{selectedSupplierSummary.catalogMatchedProducts.length - 12} more
                        </Badge>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <AlertDialog
              open={Boolean(pendingStatusAction)}
              onOpenChange={open => {
                if (!open && !isUpdatingSupplierStatus) {
                  setPendingStatusAction(null);
                }
              }}
            >
              <AlertDialogContent className="z-[60] max-w-md bg-white rounded-2xl p-6 shadow-2xl border border-slate-200">
                <AlertDialogHeader>
                  <AlertDialogTitle className="text-lg font-bold text-slate-900">
                    {pendingStatusAction?.nextActive ? 'Activate Supplier' : 'Deactivate Supplier'}
                  </AlertDialogTitle>
                  <AlertDialogDescription className="text-sm text-slate-600">
                    {pendingStatusAction?.nextActive
                      ? `Are you sure you want to activate ${pendingStatusAction.supplier.supplierName}? They will be available again for purchase orders and product mappings.`
                      : `Are you sure you want to deactivate ${pendingStatusAction?.supplier.supplierName}? All existing product mappings and historical purchase records will be preserved.`}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="bg-transparent border-t-0 mx-0 mb-0 px-0 pt-2 pb-0">
                  <AlertDialogCancel variant="outline" size="default" disabled={isUpdatingSupplierStatus}>
                    Cancel
                  </AlertDialogCancel>
                  <AlertDialogAction
                    type="button"
                    disabled={isUpdatingSupplierStatus}
                    onClick={handleConfirmSupplierStatusChange}
                    className={
                      pendingStatusAction?.nextActive
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        : 'bg-red-600 hover:bg-red-700 text-white'
                    }
                  >
                    {isUpdatingSupplierStatus
                      ? pendingStatusAction?.nextActive
                        ? 'Activating...'
                        : 'Deactivating...'
                      : pendingStatusAction?.nextActive
                        ? 'Confirm Activate'
                        : 'Confirm Deactivate'}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </DialogContent>
        </Dialog>
      )}

      {/* Map / Edit Product Mapping Dialog */}
      <Dialog
        open={isMappingOpen}
        onOpenChange={open => {
          setIsMappingOpen(open);
          if (!open) {
            setEditingMapping(null);
            setMappingProductSearch('');
          }
        }}
      >
        <DialogContent className="max-w-lg bg-white/95 backdrop-blur-2xl rounded-[2.5rem] p-8 shadow-2xl border-white/80 max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-xl font-extrabold text-slate-900">
              {editingMapping ? 'Edit Supplier-Product Mapping' : 'Map Product to Supplier'}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveMapping} className="space-y-4 pt-4">
            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">Supplier *</Label>
              <select
                required
                disabled={Boolean(editingMapping || selectedSupplierForDetails)}
                value={mappingData.supplierId}
                onChange={e => setMappingData({ ...mappingData, supplierId: e.target.value })}
                className="w-full h-11 bg-white border border-slate-200 rounded-xl font-semibold px-3 text-sm text-slate-900 disabled:bg-slate-100"
              >
                <option value="">Select supplier...</option>
                {activeSuppliers.map(s => (
                  <option key={s.supplierId} value={s.supplierId}>
                    {s.supplierName} ({s.phone})
                  </option>
                ))}
              </select>
            </div>

            {!editingMapping ? (
              <div className="space-y-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Search & Select Product *
                </Label>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                  <Input
                    placeholder="Filter products by name, SKU, or barcode..."
                    value={mappingProductSearch}
                    onChange={e => setMappingProductSearch(e.target.value)}
                    className="pl-9 h-10 bg-slate-50 border-slate-200 rounded-xl text-xs font-semibold"
                  />
                </div>
                <select
                  required
                  value={mappingData.productId}
                  onChange={e => {
                    const selectedProd = scopedProducts.find(p => p.id === e.target.value);
                    const knownCost =
                      selectedProd && Number(selectedProd.purchasePrice) > 0
                        ? String(selectedProd.purchasePrice)
                        : '';
                    setMappingData({
                      ...mappingData,
                      productId: e.target.value,
                      supplierProductCode: selectedProd?.sku || '',
                      purchasePrice: knownCost
                    });
                  }}
                  className="w-full h-11 bg-white border border-slate-200 rounded-xl font-semibold px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
                >
                  <option value="">Select product ({pickerProducts.length} shown)...</option>
                  {pickerProducts.map(p => {
                    const alreadyMapped = hasDuplicateActiveMapping(
                      scopedMappings,
                      shopId,
                      mappingData.supplierId,
                      p.id
                    );
                    const costLabel =
                      Number(p.purchasePrice) > 0 ? `Cost ₹${p.purchasePrice}` : 'Cost Not set';
                    return (
                      <option key={p.id} value={p.id} disabled={alreadyMapped}>
                        {p.name} {p.sku ? `[${p.sku}]` : ''} {p.barcode ? `[BC:${p.barcode}]` : ''} — {costLabel}
                        {alreadyMapped ? ' (Already Mapped)' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
            ) : (
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Product</p>
                <p className="text-sm font-extrabold text-slate-900">
                  {scopedProducts.find(p => p.id === editingMapping.productId)?.name || editingMapping.productId}
                </p>
              </div>
            )}

            {selectedPickerProductInfo?.resolved.preferredSupplier &&
              selectedPickerProductInfo.resolved.preferredSupplier.supplierId !== mappingData.supplierId && (
                <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900">
                  <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    Current preferred supplier:{' '}
                    <strong>{selectedPickerProductInfo.resolved.preferredSupplier.supplierName}</strong>. Marking this
                    mapping as preferred will switch the product&apos;s preferred supplier atomically.
                  </span>
                </div>
              )}

            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">Supplier Product Code (SKU)</Label>
              <Input
                placeholder="e.g. SUP-SKU-998"
                value={mappingData.supplierProductCode}
                onChange={e => setMappingData({ ...mappingData, supplierProductCode: e.target.value })}
                className="h-11 bg-white border-slate-200 rounded-xl font-semibold"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">Purchase Cost (₹)</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Missing if blank"
                  value={mappingData.purchasePrice}
                  onChange={e => setMappingData({ ...mappingData, purchasePrice: e.target.value })}
                  className="h-11 bg-white border-slate-200 rounded-xl font-semibold"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">Pack Size *</Label>
                <Input
                  type="number"
                  min="1"
                  required
                  value={mappingData.packSize}
                  onChange={e => setMappingData({ ...mappingData, packSize: e.target.value })}
                  className="h-11 bg-white border-slate-200 rounded-xl font-semibold"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">Min. Order Qty (MOQ)</Label>
                <Input
                  type="number"
                  min="0"
                  placeholder="Not set"
                  value={mappingData.minimumOrderQuantity}
                  onChange={e => setMappingData({ ...mappingData, minimumOrderQuantity: e.target.value })}
                  className="h-11 bg-white border-slate-200 rounded-xl font-semibold"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">Lead Time (Days)</Label>
                <Input
                  type="number"
                  min="0"
                  placeholder="Not set"
                  value={mappingData.leadTimeDays}
                  onChange={e => setMappingData({ ...mappingData, leadTimeDays: e.target.value })}
                  className="h-11 bg-white border-slate-200 rounded-xl font-semibold"
                />
              </div>
            </div>

            {editingMapping && (
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="isActiveMapping"
                  checked={mappingData.isActive}
                  onChange={e =>
                    setMappingData({
                      ...mappingData,
                      isActive: e.target.checked,
                      isPreferred: e.target.checked ? mappingData.isPreferred : false
                    })
                  }
                  className="w-4 h-4 text-teal-600 rounded border-slate-300 focus:ring-teal-500"
                />
                <label htmlFor="isActiveMapping" className="text-xs font-bold text-slate-700">
                  Mapping Active
                </label>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                id="isPreferred"
                disabled={!mappingData.isActive}
                checked={mappingData.isActive && mappingData.isPreferred}
                onChange={e => setMappingData({ ...mappingData, isPreferred: e.target.checked })}
                className="w-4 h-4 text-teal-600 rounded border-slate-300 focus:ring-teal-500"
              />
              <label htmlFor="isPreferred" className="text-xs font-bold text-slate-700">
                Mark as Preferred Supplier for this product
              </label>
            </div>

            <div className="pt-4 flex items-center justify-end gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsMappingOpen(false)}
                className="rounded-xl h-11 font-bold"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-xl h-11 px-6 shadow-md shadow-teal-600/20"
              >
                {editingMapping ? 'Update Mapping' : 'Save Mapping'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Live Supplier Intelligence Modal (Olostep-Powered) */}
      <SupplierIntelligenceModal
        open={isIntelligenceOpen}
        onOpenChange={setIsIntelligenceOpen}
        preselectedProduct={intelligenceProduct}
      />
    </div>
  );
}
