import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/lib/auth-context';
import { SupplierService, SupplierMappingService, ProductService } from '@/services/store';
import { Supplier, SupplierProductMapping, Product } from '@/types';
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
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { 
  Truck, 
  Plus, 
  Search, 
  Phone, 
  Mail, 
  MapPin, 
  Building2, 
  CheckCircle2, 
  XCircle, 
  Edit2, 
  Star, 
  Package, 
  AlertCircle, 
  ShieldCheck,
  ChevronRight,
  Clock
} from 'lucide-react';
import { toast } from 'sonner';

export default function SuppliersPage() {
  const { profile } = useAuth();
  const shopId = profile?.shopId || '';

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [mappings, setMappings] = useState<SupplierProductMapping[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ACTIVE');
  
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [selectedSupplierForDetails, setSelectedSupplierForDetails] = useState<Supplier | null>(null);
  const [isMappingOpen, setIsMappingOpen] = useState(false);

  // New Supplier Form
  const [formData, setFormData] = useState({
    supplierName: '',
    contactPerson: '',
    phone: '',
    alternatePhone: '',
    email: '',
    address: '',
    city: '',
    gstNumber: '',
    notes: ''
  });

  // New Mapping Form
  const [mappingData, setMappingData] = useState({
    productId: '',
    supplierProductCode: '',
    purchasePrice: 0,
    packSize: 1,
    minimumOrderQuantity: 1,
    leadTimeDays: 2,
    isPreferred: false
  });

  useEffect(() => {
    if (!shopId) return;
    const unsubSuppliers = SupplierService.subscribe(shopId, setSuppliers);
    const unsubMappings = SupplierMappingService.subscribeForShop(shopId, setMappings);
    const unsubProducts = ProductService.subscribe(setProducts);

    return () => {
      unsubSuppliers();
      unsubMappings();
      unsubProducts();
    };
  }, [shopId]);

  const filteredSuppliers = useMemo(() => {
    const s = search.toLowerCase();
    return suppliers.filter(sup => {
      const matchesSearch = 
        (sup.supplierName || '').toLowerCase().includes(s) ||
        (sup.phone || '').toLowerCase().includes(s) ||
        (sup.contactPerson || '').toLowerCase().includes(s) ||
        (sup.city || '').toLowerCase().includes(s);

      if (statusFilter === 'ACTIVE' && !sup.isActive) return false;
      if (statusFilter === 'INACTIVE' && sup.isActive) return false;

      return matchesSearch;
    });
  }, [suppliers, search, statusFilter]);

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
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
        await SupplierService.update(editingSupplier.supplierId, formData, profile);
        toast.success('Supplier updated successfully.');
      } else {
        await SupplierService.add(shopId, formData, profile);
        toast.success('Supplier added successfully.');
      }
      setIsAddOpen(false);
      setEditingSupplier(null);
      setFormData({
        supplierName: '',
        contactPerson: '',
        phone: '',
        alternatePhone: '',
        email: '',
        address: '',
        city: '',
        gstNumber: '',
        notes: ''
      });
    } catch (err: any) {
      toast.error(err.message || 'Failed to save supplier.');
    }
  };

  const handleDeactivate = async (supplierId: string) => {
    if (!confirm('Are you sure you want to deactivate this supplier? Historical purchase records will be preserved.')) return;
    try {
      await SupplierService.deactivate(supplierId, profile);
      toast.success('Supplier deactivated.');
    } catch (err: any) {
      toast.error(err.message || 'Failed to deactivate supplier.');
    }
  };

  const handleAddMapping = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSupplierForDetails) return;
    if (!mappingData.productId) {
      toast.error('Please select a product.');
      return;
    }
    if (mappingData.packSize <= 0) {
      toast.error('Pack size must be greater than zero.');
      return;
    }

    try {
      await SupplierMappingService.addMapping(shopId, {
        supplierId: selectedSupplierForDetails.supplierId,
        productId: mappingData.productId,
        supplierProductCode: mappingData.supplierProductCode.trim(),
        purchasePrice: Number(mappingData.purchasePrice),
        packSize: Number(mappingData.packSize),
        minimumOrderQuantity: Number(mappingData.minimumOrderQuantity),
        leadTimeDays: Number(mappingData.leadTimeDays),
        isPreferred: mappingData.isPreferred,
        isActive: true
      }, profile);

      toast.success('Product successfully mapped to supplier.');
      setIsMappingOpen(false);
      setMappingData({
        productId: '',
        supplierProductCode: '',
        purchasePrice: 0,
        packSize: 1,
        minimumOrderQuantity: 1,
        leadTimeDays: 2,
        isPreferred: false
      });
    } catch (err: any) {
      toast.error(err.message || 'Failed to create mapping.');
    }
  };

  const handleTogglePreferred = async (mapping: SupplierProductMapping) => {
    try {
      await SupplierMappingService.updateMapping(mapping.mappingId, mapping.productId, shopId, {
        isPreferred: !mapping.isPreferred
      }, profile);
      toast.success('Preferred supplier updated.');
    } catch (err: any) {
      toast.error(err.message || 'Failed to update preferred supplier.');
    }
  };

  const handleDeactivateMapping = async (mappingId: string) => {
    if (!confirm('Deactivate this product mapping?')) return;
    try {
      await SupplierMappingService.deactivateMapping(mappingId, profile);
      toast.success('Mapping deactivated.');
    } catch (err: any) {
      toast.error(err.message || 'Failed to deactivate mapping.');
    }
  };

  // Helper to count mapped products for supplier
  const getMappedCount = (supplierId: string) => {
    return mappings.filter(m => m.supplierId === supplierId && m.isActive).length;
  };

  return (
    <div className="space-y-6 pb-12 font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white/70 backdrop-blur-xl p-6 rounded-3xl border border-white/80 shadow-lg shadow-teal-950/5">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 bg-teal-600 rounded-xl flex items-center justify-center text-white shadow-md shadow-teal-600/30">
              <Truck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Suppliers & Mappings</h1>
              <p className="text-xs font-semibold text-slate-500">Manage vendor directory, supplier catalogs, pack sizes, MOQ, and lead times.</p>
            </div>
          </div>
        </div>

        <Button
          onClick={() => {
            setEditingSupplier(null);
            setFormData({
              supplierName: '',
              contactPerson: '',
              phone: '',
              alternatePhone: '',
              email: '',
              address: '',
              city: '',
              gstNumber: '',
              notes: ''
            });
            setIsAddOpen(true);
          }}
          className="bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-xl shadow-lg shadow-teal-600/25 h-11 px-5 gap-2"
        >
          <Plus className="w-4 h-4" />
          Add Supplier
        </Button>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col sm:flex-row gap-4 items-center justify-between bg-white/50 backdrop-blur-md p-4 rounded-2xl border border-white/80">
        <div className="relative w-full sm:w-96">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <Input
            placeholder="Search suppliers by name, phone, city..."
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

      {/* Supplier Grid / Table */}
      {filteredSuppliers.length === 0 ? (
        <div className="bg-white/60 backdrop-blur-xl p-12 rounded-3xl border border-white/85 text-center space-y-4 shadow-sm">
          <div className="w-16 h-16 bg-teal-100 text-teal-600 rounded-2xl mx-auto flex items-center justify-center">
            <Truck className="w-8 h-8" />
          </div>
          <div className="max-w-md mx-auto space-y-1">
            <h3 className="text-lg font-bold text-slate-900">No suppliers found</h3>
            <p className="text-xs font-semibold text-slate-500">
              {suppliers.length === 0 
                ? 'Your shop does not have any suppliers registered yet. Add your first supplier to begin mapping products and purchase orders.'
                : 'No suppliers match your current search or filter criteria.'}
            </p>
          </div>
          {suppliers.length === 0 && (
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
            const mappedCount = getMappedCount(sup.supplierId);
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
                    <Badge className={sup.isActive ? 'bg-emerald-100 text-emerald-800 font-bold' : 'bg-slate-100 text-slate-600 font-bold'}>
                      {sup.isActive ? 'Active' : 'Inactive'}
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

                <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                    <Package className="w-4 h-4 text-teal-600" />
                    <span>{mappedCount} Products Mapped</span>
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setSelectedSupplierForDetails(sup)}
                      className="text-teal-600 hover:text-teal-700 hover:bg-teal-50 font-bold text-xs h-9 px-3 gap-1 rounded-xl"
                    >
                      View Details
                      <ChevronRight className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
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
        <Dialog open={Boolean(selectedSupplierForDetails)} onOpenChange={() => setSelectedSupplierForDetails(null)}>
          <DialogContent className="max-w-4xl bg-white/95 backdrop-blur-2xl rounded-[2.5rem] p-8 shadow-2xl border-white/80 max-h-[90vh] overflow-y-auto">
            <DialogHeader className="flex flex-row items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <DialogTitle className="text-2xl font-extrabold text-slate-900">
                  {selectedSupplierForDetails.supplierName}
                </DialogTitle>
                <p className="text-xs font-semibold text-slate-500 mt-1">Supplier Directory Profile & Product Catalog Mappings</p>
              </div>

              <div className="flex items-center gap-2">
                <Button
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
                {selectedSupplierForDetails.isActive && (
                  <Button
                    onClick={() => handleDeactivate(selectedSupplierForDetails.supplierId)}
                    variant="outline"
                    size="sm"
                    className="rounded-xl font-bold h-9 text-red-600 border-red-200 hover:bg-red-50"
                  >
                    Deactivate
                  </Button>
                )}
              </div>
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
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">Mapped Products & Pricing Terms</h3>
                    <p className="text-xs text-slate-500 font-semibold">Supplier-specific purchase prices, pack sizes, MOQ, and lead times.</p>
                  </div>

                  <Button
                    onClick={() => setIsMappingOpen(true)}
                    className="bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-xl h-10 px-4 gap-2 text-xs shadow-md shadow-teal-600/20"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Map Product
                  </Button>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
                  <Table>
                    <TableHeader className="bg-slate-50">
                      <TableRow>
                        <TableHead className="font-bold text-slate-700 text-xs">Product</TableHead>
                        <TableHead className="font-bold text-slate-700 text-xs">Supplier Code</TableHead>
                        <TableHead className="font-bold text-slate-700 text-xs">Purchase Price (₹)</TableHead>
                        <TableHead className="font-bold text-slate-700 text-xs">Pack Size</TableHead>
                        <TableHead className="font-bold text-slate-700 text-xs">MOQ</TableHead>
                        <TableHead className="font-bold text-slate-700 text-xs">Lead Time</TableHead>
                        <TableHead className="font-bold text-slate-700 text-xs">Preferred</TableHead>
                        <TableHead className="text-right font-bold text-slate-700 text-xs">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {mappings.filter(m => m.supplierId === selectedSupplierForDetails.supplierId && m.isActive).length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={8} className="text-center py-8 text-xs text-slate-500 font-semibold">
                            No products mapped to this supplier yet. Click 'Map Product' above.
                          </TableCell>
                        </TableRow>
                      ) : (
                        mappings
                          .filter(m => m.supplierId === selectedSupplierForDetails.supplierId && m.isActive)
                          .map(m => {
                            const prod = products.find(p => p.id === m.productId);
                            return (
                              <TableRow key={m.mappingId} className="hover:bg-slate-50/50">
                                <TableCell className="font-bold text-slate-900 text-xs">
                                  {prod?.name || 'Unknown Product'}
                                  {prod?.size && <span className="text-slate-500 font-normal ml-1">({prod.size})</span>}
                                </TableCell>
                                <TableCell className="font-mono text-xs text-slate-600">{m.supplierProductCode || '-'}</TableCell>
                                <TableCell className="font-mono font-bold text-emerald-700 text-xs">₹{m.purchasePrice?.toFixed(2)}</TableCell>
                                <TableCell className="text-xs font-semibold text-slate-700">{m.packSize} {prod?.uom || 'Unit'}</TableCell>
                                <TableCell className="text-xs font-semibold text-slate-700">{m.minimumOrderQuantity}</TableCell>
                                <TableCell className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                                  {m.leadTimeDays} Days
                                </TableCell>
                                <TableCell>
                                  <button
                                    onClick={() => handleTogglePreferred(m)}
                                    className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold transition-all ${
                                      m.isPreferred 
                                        ? 'bg-amber-100 text-amber-800 shadow-sm' 
                                        : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                    }`}
                                  >
                                    <Star className={`w-3.5 h-3.5 ${m.isPreferred ? 'fill-amber-500 text-amber-500' : ''}`} />
                                    {m.isPreferred ? 'Preferred' : 'Make Preferred'}
                                  </button>
                                </TableCell>
                                <TableCell className="text-right">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => handleDeactivateMapping(m.mappingId)}
                                    className="text-red-600 hover:bg-red-50 text-xs font-bold h-8"
                                  >
                                    Remove
                                  </Button>
                                </TableCell>
                              </TableRow>
                            );
                          })
                      )}
                    </TableBody>
                  </Table>
                </div>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Map Product Dialog */}
      <Dialog open={isMappingOpen} onOpenChange={setIsMappingOpen}>
        <DialogContent className="max-w-md bg-white/95 backdrop-blur-2xl rounded-[2.5rem] p-8 shadow-2xl border-white/80">
          <DialogHeader>
            <DialogTitle className="text-xl font-extrabold text-slate-900">Map Product to Supplier</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleAddMapping} className="space-y-4 pt-4">
            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">Select Product *</Label>
              <select
                required
                value={mappingData.productId}
                onChange={e => setMappingData({ ...mappingData, productId: e.target.value })}
                className="w-full h-11 bg-white border border-slate-200 rounded-xl font-semibold px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
              >
                <option value="">Select product from catalog...</option>
                {products.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.size ? `(${p.size})` : ''} - [₹{p.unitPrice}]
                  </option>
                ))}
              </select>
            </div>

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
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">Purchase Price (₹) *</Label>
                <Input
                  type="number"
                  step="0.01"
                  required
                  value={mappingData.purchasePrice}
                  onChange={e => setMappingData({ ...mappingData, purchasePrice: parseFloat(e.target.value) || 0 })}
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
                  onChange={e => setMappingData({ ...mappingData, packSize: parseInt(e.target.value) || 1 })}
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
                  required
                  value={mappingData.minimumOrderQuantity}
                  onChange={e => setMappingData({ ...mappingData, minimumOrderQuantity: parseInt(e.target.value) || 0 })}
                  className="h-11 bg-white border-slate-200 rounded-xl font-semibold"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">Lead Time (Days)</Label>
                <Input
                  type="number"
                  min="0"
                  required
                  value={mappingData.leadTimeDays}
                  onChange={e => setMappingData({ ...mappingData, leadTimeDays: parseInt(e.target.value) || 0 })}
                  className="h-11 bg-white border-slate-200 rounded-xl font-semibold"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <input
                type="checkbox"
                id="isPreferred"
                checked={mappingData.isPreferred}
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
                Save Mapping
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
