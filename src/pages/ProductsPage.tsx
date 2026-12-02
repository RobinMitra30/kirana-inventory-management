import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ProductService, SupplierService, SupplierMappingService } from '@/services/store';
import { Product, Supplier, SupplierProductMapping } from '@/types';
import { filterTenantScoped } from '@/utils/inventory';
import { resolveProductSupplier } from '@/services/reorderEngine';
import { MDMSelect } from '@/components/MDMSelect';
import { useMDM } from '@/hooks/useMDM';
import { Button } from '@/components/ui/button';
import { PriceComparisonBadge } from '@/components/PriceComparisonBadge';
import { Input } from '@/components/ui/input';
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
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Plus, Search, Edit2, AlertCircle, Upload, Trash2, Download } from 'lucide-react';
import { toast } from 'sonner';
import { masterCatalog } from '@/data/product-catalog';

import { ProductDetails } from "@/components/ProductDetails";
import { BulkUploadDialog } from '@/components/BulkUploadDialog';
import { useAuth } from '@/lib/auth-context';
import { DeleteConfirmModal } from '@/components/data-protection/DeleteConfirmModal';

import { VendorIntelligenceDialog } from '@/components/VendorIntelligenceDialog';

export default function ProductsPage() {
  const { profile, shop, loading: authLoading } = useAuth();
  const shopId = profile?.shopId || shop?.shopId || '';
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [products, setProducts] = useState<Product[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [mappings, setMappings] = useState<SupplierProductMapping[]>([]);
  const [search, setSearch] = useState('');
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isBulkOpen, setIsBulkOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [itemToRecycle, setItemToRecycle] = useState<{ id: string; name: string } | null>(null);

  const {
    categories,
    subcategories,
    materialTypes,
    uoms,
    sizes,
    addCategory,
    addSubcategory,
    addMaterialType,
    addUOM,
    addSize
  } = useMDM();

  const [newProduct, setNewProduct] = useState<Omit<Product, 'id'>>({
    sku: '',
    name: '',
    size: '',
    category: '',
    subcategory: '',
    uom: 'Each',
    minStockLevel: 10,
    description: '',
    unitPrice: 0,
    hsnCode: ''
  });

  // Cascading lists for New Product Form
  const filteredSubcategories = useMemo(() => {
    if (!newProduct.category) return [];
    return subcategories.filter(s => (s.categoryId || '').toLowerCase() === (newProduct.category || '').toLowerCase());
  }, [subcategories, newProduct.category]);

  const suggestedSizes = useMemo(() => {
    if (!newProduct.subcategory) return [];
    return sizes.filter(s => (s.subcategoryId || '').toLowerCase() === (newProduct.subcategory || '').toLowerCase());
  }, [sizes, newProduct.subcategory]);

  // Cascading lists for Edit Product Form
  const filteredEditSubcategories = useMemo(() => {
    if (!editingProduct?.category) return [];
    return subcategories.filter(s => (s.categoryId || '').toLowerCase() === (editingProduct.category || '').toLowerCase());
  }, [subcategories, editingProduct?.category]);

  const suggestedEditSizes = useMemo(() => {
    if (!editingProduct?.subcategory) return [];
    return sizes.filter(s => (s.subcategoryId || '').toLowerCase() === (editingProduct.subcategory || '').toLowerCase());
  }, [sizes, editingProduct?.subcategory]);

  useEffect(() => {
    if (authLoading || !shopId) {
      if (!authLoading && !shopId) {
        setProducts([]);
        setSuppliers([]);
        setMappings([]);
      }
      return;
    }
    const unsubProducts = ProductService.subscribe(setProducts, { shopId });
    const unsubSuppliers = SupplierService.subscribe(shopId, setSuppliers);
    const unsubMappings = SupplierMappingService.subscribeForShop(shopId, setMappings);
    return () => {
      unsubProducts();
      unsubSuppliers();
      unsubMappings();
    };
  }, [authLoading, shopId]);

  const scopedProducts = useMemo(
    () => filterTenantScoped(products as any[], shopId) as Product[],
    [products, shopId]
  );

  const supplierResolutionByProductId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof resolveProductSupplier>>();
    scopedProducts.forEach(p => {
      map.set(p.id, resolveProductSupplier(p, mappings, suppliers));
    });
    return map;
  }, [scopedProducts, mappings, suppliers]);

  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 8;

  useEffect(() => {
    setCurrentPage(1);
  }, [search]);

  const searchStr = (search || '').toLowerCase();
  const filtered = scopedProducts.filter(p =>
    (p.name || '').toLowerCase().includes(searchStr) ||
    (p.sku || '').toLowerCase().includes(searchStr) ||
    (p.barcode || '').toLowerCase().includes(searchStr) ||
    (p.size && (p.size || '').toLowerCase().includes(searchStr)) ||
    (p.category || '').toLowerCase().includes(searchStr)
  );

  const totalPages = Math.ceil(filtered.length / itemsPerPage);
  const paginatedProducts = filtered.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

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

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shopId) {
      toast.error('Active shop is not loaded yet. Please wait and try again.');
      return;
    }
    if (!newProduct.name || !newProduct.category || !newProduct.subcategory || !newProduct.uom) {
      toast.error('Please fill in all required fields');
      return;
    }
    try {
      const internalSku = `SKU-${Date.now().toString().slice(-6)}-${Math.random().toString(36).substr(2, 4).toUpperCase()}`;
      await ProductService.add({
        ...newProduct,
        shopId,
        sku: internalSku,
        hsnCode: newProduct.hsnCode || ''
      });
      setIsAddOpen(false);
      toast.success('Product added successfully');
      setNewProduct({
        sku: '',
        name: '',
        size: '',
        category: '',
        subcategory: '',
        uom: 'Each',
        minStockLevel: 10,
        description: '',
        unitPrice: 0,
        hsnCode: ''
      });
    } catch (err) {
      console.error('Add Product Error:', err);
      toast.error('Failed to add product.');
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    try {
      await ProductService.update(editingProduct.id, editingProduct);
      setEditingProduct(null);
      toast.success('Product updated successfully');
    } catch (err) {
      console.error('Update Product Error:', err);
      toast.error('Failed to update product.');
    }
  };

  const handleDelete = (id: string, name: string) => {
    setItemToRecycle({ id, name });
  };

  const viewingProductId = searchParams.get('productId');

  const viewingProduct = useMemo(() => {
    return scopedProducts.find(p => p.id === viewingProductId) || null;
  }, [scopedProducts, viewingProductId]);

  const handleBackToCatalog = () => {
    searchParams.delete('productId');
    setSearchParams(searchParams, { replace: true });
  };

  if (viewingProduct) {
    return (
      <ProductDetails
        product={viewingProduct}
        onBack={handleBackToCatalog}
        suppliers={suppliers}
        mappings={mappings}
      />
    );
  }

  return (
    <div className="space-y-6">
      <BulkUploadDialog 
        open={isBulkOpen} 
        onOpenChange={setIsBulkOpen} 
        existingProducts={scopedProducts}
        suppliers={suppliers}
        shopId={shopId}
        currentUser={profile ? { uid: profile.uid, name: profile.name } : undefined}
      />

      <DeleteConfirmModal
        isOpen={!!itemToRecycle}
        onClose={() => setItemToRecycle(null)}
        collectionId="products"
        recordId={itemToRecycle?.id || ''}
        recordName={itemToRecycle?.name || 'Product'}
        onDeleted={() => {
          toast.success(`"${itemToRecycle?.name}" moved to Recycle Bin`);
          setItemToRecycle(null);
        }}
      />

      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 font-serif italic">Product Catalog</h1>
          <p className="text-slate-500 text-sm">Manage store products, pricing, and reorder parameters.</p>
        </div>
        
        <div className="flex gap-2">
          <Button variant="outline" className="h-10 gap-2 border-slate-200" onClick={() => setIsBulkOpen(true)}>
            <Download className="w-4 h-4 text-slate-500" /> Download Sample File
          </Button>

          <Button variant="outline" className="h-10 gap-2 border-slate-200" onClick={() => setIsBulkOpen(true)}>
            <Upload className="w-4 h-4" /> Upload Bulk Products
          </Button>

          <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
            <DialogTrigger render={
              <Button className="bg-orange-600 hover:bg-orange-700 h-10 gap-2">
                <Plus className="w-4 h-4" /> Add Product
              </Button>
            } />
            <DialogContent className="sm:max-w-[500px]">
              <DialogHeader>
                <DialogTitle className="text-xl font-bold tracking-tight text-slate-900">Add New Product</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleAdd} className="space-y-4 py-4">
                <div className="grid grid-cols-1 gap-4">
                  <div className="space-y-2">
                    <Label className="text-xs font-bold uppercase tracking-wider text-slate-400">Category*</Label>
                    <MDMSelect
                      value={newProduct.category}
                      onValueChange={(val) => {
                        setNewProduct(prev => ({ ...prev, category: val, subcategory: '', size: '' }));
                      }}
                      options={categories}
                      placeholder="Select Category"
                      searchPlaceholder="Search category..."
                      allowAdd={true}
                      onAdd={addCategory}
                      addLabel="Add Category"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-4">
                  <div className="space-y-2">
                    <Label className="text-xs font-bold uppercase tracking-wider text-slate-400">Sub-category*</Label>
                    <MDMSelect
                      value={newProduct.subcategory}
                      onValueChange={(val) => {
                        setNewProduct(prev => ({ ...prev, subcategory: val, size: '' }));
                      }}
                      options={filteredSubcategories}
                      placeholder={newProduct.category ? "Select Sub-category" : "Select Category first"}
                      searchPlaceholder="Search sub-category..."
                      disabled={!newProduct.category}
                      allowAdd={true}
                      onAdd={(val) => addSubcategory(val, newProduct.category, newProduct.category)}
                      addLabel="Add Sub-category"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="text-xs font-bold uppercase tracking-wider text-slate-400">Product Name*</Label>
                    <Input id="name" value={newProduct.name} onChange={e => setNewProduct({...newProduct, name: e.target.value})} placeholder="e.g. Aashirvaad Atta 5kg, Tata Salt" required className="rounded-xl h-12" />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs font-bold uppercase tracking-wider text-slate-400">Size (Optional)</Label>
                    <MDMSelect
                      value={newProduct.size || ''}
                      onValueChange={(val) => {
                        setNewProduct(prev => ({ ...prev, size: val }));
                      }}
                      options={suggestedSizes}
                      placeholder={newProduct.subcategory ? "Select or enter Size" : "Select Sub-category first"}
                      searchPlaceholder="Search size suggestions..."
                      disabled={!newProduct.subcategory}
                      allowAdd={true}
                      onAdd={(val) => addSize(val, newProduct.subcategory, newProduct.subcategory)}
                      addLabel="Custom Size"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="text-xs font-bold uppercase tracking-wider text-slate-400">UOM*</Label>
                    <MDMSelect
                      value={newProduct.uom}
                      onValueChange={(val) => {
                        setNewProduct(prev => ({ ...prev, uom: val }));
                      }}
                      options={uoms}
                      placeholder="Select UOM"
                      searchPlaceholder="Search UOM..."
                      allowAdd={true}
                      onAdd={addUOM}
                      addLabel="Add UOM"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs font-bold uppercase tracking-wider text-slate-400">Min Stock Level</Label>
                    <Input id="minStock" type="number" step="any" value={isNaN(newProduct.minStockLevel) ? '' : newProduct.minStockLevel} onChange={e => setNewProduct({...newProduct, minStockLevel: e.target.value === '' ? 0 : Number(e.target.value)})} required className="rounded-xl h-12" />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-4">
                  <div className="space-y-2">
                    <Label className="text-xs font-bold uppercase tracking-wider text-slate-400">Standard Price (₹)*</Label>
                    <Input id="price" type="number" step="any" value={isNaN(newProduct.unitPrice) ? '' : newProduct.unitPrice} onChange={e => setNewProduct({...newProduct, unitPrice: e.target.value === '' ? 0 : Number(e.target.value)})} required className="rounded-xl h-12" />
                  </div>
                </div>
                <Button type="submit" className="w-full bg-orange-600 hover:bg-orange-700 h-12 rounded-xl text-sm font-bold uppercase tracking-wider text-white">Create Product</Button>
              </form>
            </DialogContent>
          </Dialog>

          <Dialog open={!!editingProduct} onOpenChange={(open) => !open && setEditingProduct(null)}>
            <DialogContent className="sm:max-w-[500px]">
              <DialogHeader>
                <DialogTitle className="text-xl font-bold tracking-tight text-slate-900">Edit Product</DialogTitle>
              </DialogHeader>
              {editingProduct && (
                <form onSubmit={handleUpdate} className="space-y-4 py-4">
                  <div className="grid grid-cols-1 gap-4">
                    <div className="space-y-2">
                      <Label className="text-xs font-bold uppercase tracking-wider text-slate-400">Category*</Label>
                      <MDMSelect
                        value={editingProduct.category}
                        onValueChange={(val) => {
                          setEditingProduct(prev => prev ? ({ ...prev, category: val, subcategory: '', size: '' }) : null);
                        }}
                        options={categories}
                        placeholder="Select Category"
                        searchPlaceholder="Search category..."
                        allowAdd={true}
                        onAdd={addCategory}
                        addLabel="Add Category"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-4">
                    <div className="space-y-2">
                      <Label className="text-xs font-bold uppercase tracking-wider text-slate-400">Sub-category*</Label>
                      <MDMSelect
                        value={editingProduct.subcategory}
                        onValueChange={(val) => {
                          setEditingProduct(prev => prev ? ({ ...prev, subcategory: val, size: '' }) : null);
                        }}
                        options={filteredEditSubcategories}
                        placeholder={editingProduct.category ? "Select Sub-category" : "Select Category first"}
                        searchPlaceholder="Search sub-category..."
                        disabled={!editingProduct.category}
                        allowAdd={true}
                        onAdd={(val) => addSubcategory(val, editingProduct.category, editingProduct.category)}
                        addLabel="Add Sub-category"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label className="text-xs font-bold uppercase tracking-wider text-slate-400">Product Name*</Label>
                      <Input id="edit-name" value={editingProduct.name} onChange={e => setEditingProduct({...editingProduct, name: e.target.value})} required className="rounded-xl h-12" />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-xs font-bold uppercase tracking-wider text-slate-400">Size (Optional)</Label>
                      <MDMSelect
                        value={editingProduct.size || ''}
                        onValueChange={(val) => {
                          setEditingProduct(prev => prev ? ({ ...prev, size: val }) : null);
                        }}
                        options={suggestedEditSizes}
                        placeholder={editingProduct.subcategory ? "Select or enter Size" : "Select Sub-category first"}
                        searchPlaceholder="Search size suggestions..."
                        disabled={!editingProduct.subcategory}
                        allowAdd={true}
                        onAdd={(val) => addSize(val, editingProduct.subcategory, editingProduct.subcategory)}
                        addLabel="Custom Size"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label className="text-xs font-bold uppercase tracking-wider text-slate-400">UOM*</Label>
                      <MDMSelect
                        value={editingProduct.uom}
                        onValueChange={(val) => {
                          setEditingProduct(prev => prev ? ({ ...prev, uom: val }) : null);
                        }}
                        options={uoms}
                        placeholder="Select UOM"
                        searchPlaceholder="Search UOM..."
                        allowAdd={true}
                        onAdd={addUOM}
                        addLabel="Add UOM"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-xs font-bold uppercase tracking-wider text-slate-400">Min Stock Level</Label>
                      <Input id="edit-minStock" type="number" step="any" value={isNaN(editingProduct.minStockLevel) ? '' : editingProduct.minStockLevel} onChange={e => setEditingProduct({...editingProduct, minStockLevel: e.target.value === '' ? 0 : Number(e.target.value)})} required className="rounded-xl h-12" />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-4">
                    <div className="space-y-2">
                      <Label className="text-xs font-bold uppercase tracking-wider text-slate-400">Standard Price (₹)*</Label>
                      <Input id="edit-price" type="number" step="any" value={isNaN(editingProduct.unitPrice) ? '' : editingProduct.unitPrice} onChange={e => setEditingProduct({...editingProduct, unitPrice: e.target.value === '' ? 0 : Number(e.target.value)})} required className="rounded-xl h-12" />
                    </div>
                  </div>
                  <Button type="submit" className="w-full bg-orange-600 hover:bg-orange-700 h-12 rounded-xl text-sm font-bold uppercase tracking-wider text-white">Update Product</Button>
                </form>
              )}
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6">
        <div className="bg-white border-none rounded-[2.5rem] shadow-xl shadow-slate-200/50 overflow-hidden">
          <div className="p-8 border-b border-slate-50 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-3.5 h-4 w-4 text-slate-400" />
              <Input 
                placeholder="Filter by name, SKU, barcode..." 
                className="pl-9 h-12 rounded-2xl bg-slate-50/50 border-slate-100"
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </div>
            <div className="text-xs font-bold text-slate-400 uppercase tracking-widest">
              Total items: {filtered.length}
            </div>
          </div>
          <div className="overflow-x-auto w-full">
            <div className="hidden md:block min-w-full">
            <Table compact>
            <TableHeader className="bg-slate-50/50">
              <TableRow className="border-slate-100 whitespace-nowrap">
                <TableHead className="font-bold text-slate-900">PRODUCT NAME</TableHead>
                <TableHead className="font-bold text-slate-900">CATEGORY</TableHead>
                <TableHead className="font-bold text-slate-900">SUB-CATEGORY</TableHead>
                <TableHead className="font-bold text-slate-900">UOM</TableHead>
                <TableHead className="font-bold text-slate-900">SIZE</TableHead>
                <TableHead className="font-bold text-slate-900">PREFERRED SUPPLIER</TableHead>
                <TableHead className="font-bold text-slate-900 text-right">STANDARD PRICE</TableHead>
                <TableHead className="font-bold text-slate-900 text-right">MIN STOCK</TableHead>
                <TableHead className="font-bold text-slate-900 text-center">STATUS</TableHead>
                <TableHead className="text-right pr-8 font-bold text-slate-900">ACTIONS</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedProducts.map((product) => {
                const resolvedSupplier = supplierResolutionByProductId.get(product.id);
                return (
                <TableRow key={product.id} className="border-slate-50 hover:bg-slate-50/50 transition-colors group whitespace-nowrap">
                  <TableCell className="font-bold text-slate-900 cursor-pointer hover:text-primary transition-colors" onClick={() => navigate(`/products?productId=${product.id}`)}>
                     {product.name}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="rounded-full border-slate-200 font-bold text-[9px] uppercase">{product.category}</Badge>
                  </TableCell>
                  <TableCell>
                    <span className="text-slate-500 font-medium text-xs">{product.subcategory || '—'}</span>
                  </TableCell>
                  <TableCell className="font-mono text-xs text-slate-500 uppercase">{product.uom}</TableCell>
                  <TableCell className="text-slate-500 font-medium text-xs">{product.size || '—'}</TableCell>
                  <TableCell className="text-xs">
                    {resolvedSupplier?.preferredSupplier ? (
                      <span className="font-bold text-teal-800">{resolvedSupplier.preferredSupplier.supplierName}</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => navigate('/vendors')}
                        className="text-amber-700 hover:underline font-semibold"
                      >
                        No Preferred Supplier
                      </button>
                    )}
                  </TableCell>
                  <TableCell className="text-right font-black text-slate-900">
                    ₹{(product.unitPrice ?? 0).toLocaleString()}
                  </TableCell>
                  <TableCell className="text-right">
                    <span className="font-mono text-slate-900 font-bold">{product.minStockLevel}</span>
                  </TableCell>
                  <TableCell className="text-center">
                    <Badge variant="outline" className="rounded-full border-emerald-200 text-emerald-700 bg-emerald-50 font-bold text-[9px] uppercase">
                       ACTIVE
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right pr-8">
                    <div className="flex justify-end gap-2">
                      <Button variant="outline" size="sm" className="h-8 rounded-lg font-bold text-xs" onClick={() => navigate(`/inventory/dashboard?search=${encodeURIComponent(product.name)}`)}>
                        <Search className="w-3.5 h-3.5 mr-1" /> View Inventory
                      </Button>
                      <Button variant="ghost" size="sm" className="h-8 w-8 p-0 rounded-full hover:bg-slate-100 text-slate-400 hover:text-orange-600 transition-colors" title="Edit" onClick={() => setEditingProduct(product)}>
                        <Edit2 className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="sm" className="h-8 w-8 p-0 rounded-full hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition-colors" title="Move to Recycle Bin" onClick={() => handleDelete(product.id, product.name)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
                );
              })}
              {filtered.length === 0 && (
                <TableRow>
                  <TableCell colSpan={10} className="h-32 text-center text-slate-400 italic font-medium">
                    No products found in catalog.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
          </div>
          {/* Mobile View */}
          <div className="md:hidden flex flex-col p-4 gap-4 bg-slate-50">
            {paginatedProducts.map((product) => {
              const resolvedSupplier = supplierResolutionByProductId.get(product.id);
              return (
              <div key={product.id} className="bg-white border text-sm border-slate-100 p-4 flex flex-col gap-3 rounded-2xl shadow-sm cursor-pointer" onClick={() => navigate(`/products?productId=${product.id}`)}>
                <div className="flex justify-between items-start">
                  <div>
                    <p className="font-bold text-slate-900">{product.name}</p>
                    <p className="text-xs text-slate-500 font-medium">{product.subcategory || '—'}</p>
                  </div>
                  <Badge variant="outline" className="rounded-full border-slate-200 font-bold text-[9px] uppercase">{product.category}</Badge>
                </div>
                
                <div className="bg-slate-50 rounded-lg p-3 grid grid-cols-2 gap-2 mt-1">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[10px] uppercase text-slate-400 font-bold tracking-widest">UOM</span>
                    <span className="font-mono text-xs text-slate-600 uppercase">{product.uom}</span>
                  </div>
                  <div className="flex flex-col gap-0.5 text-right">
                    <span className="text-[10px] uppercase text-slate-400 font-bold tracking-widest">Price</span>
                    <div className="flex items-center justify-end gap-1">
                      <span className="font-mono text-xs text-slate-900 font-bold">₹{product.unitPrice}</span>
                    </div>
                  </div>
                  <div className="flex flex-col gap-0.5 col-span-2 pt-1 border-t border-slate-200/60">
                    <span className="text-[10px] uppercase text-slate-400 font-bold tracking-widest">Preferred Supplier</span>
                    <span className={`text-xs font-bold ${resolvedSupplier?.preferredSupplier ? 'text-teal-800' : 'text-amber-700'}`}>
                      {resolvedSupplier?.preferredSupplier?.supplierName || 'No Preferred Supplier'}
                    </span>
                  </div>
                </div>

                <div className="flex justify-end gap-2 mt-2">
                  <Button variant="outline" size="sm" className="h-8 shadow-sm rounded-lg hover:border-slate-200 hover:text-slate-700 bg-white" onClick={(e) => { e.stopPropagation(); navigate(`/inventory/dashboard?search=${encodeURIComponent(product.name)}`); }}>
                    <Search className="h-3.5 w-3.5 mr-1" /> Inventory
                  </Button>
                  <Button variant="outline" size="sm" className="h-8 shadow-sm rounded-lg hover:border-orange-200 hover:text-orange-600 bg-white" title="Edit" onClick={(e) => { e.stopPropagation(); setEditingProduct(product); }}>
                    <Edit2 className="h-3.5 w-3.5" />
                  </Button>
                  <Button variant="outline" size="sm" className="h-8 shadow-sm rounded-lg hover:border-rose-200 hover:text-rose-600 bg-white" title="Move to Recycle Bin" onClick={(e) => { e.stopPropagation(); handleDelete(product.id, product.name); }}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
              );
            })}
            {filtered.length === 0 && (
              <div className="h-32 flex items-center justify-center text-slate-400 italic">No products found in catalog.</div>
            )}
          </div>
          </div>
          {totalPages > 1 && (
            <div className="p-6 border-t border-slate-100 flex items-center justify-between flex-wrap gap-4 bg-slate-50/50">
              <p className="text-xs font-bold text-slate-500 uppercase tracking-widest leading-none">
                Page {currentPage} of {totalPages}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-10 rounded-xl px-4 font-bold border-slate-200 bg-white hover:bg-slate-50"
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                >
                  Previous
                </Button>
                <div className="flex items-center gap-1">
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
                </div>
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
      </div>
    </div>
  );
}
