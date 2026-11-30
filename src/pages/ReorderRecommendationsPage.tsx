import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/lib/auth-context';
import { ProductService, InventoryService, SalesImportService, SupplierService, SupplierMappingService, POService, ReorderApprovalService, MovementService, GRNService } from '@/services/store';
import { Product, Stock, SalesRecord, SupplierProductMapping, Supplier, PurchaseOrder, ReorderApprovalRecord, ShopRole, UserRole, StockMovement, GRN } from '@/types';
import { ReorderCalculationEngine, ReorderRecommendation } from '@/services/reorderEngine';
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
  Sparkles, 
  AlertTriangle, 
  CheckCircle2, 
  ShoppingCart, 
  Truck, 
  TrendingUp, 
  Package, 
  Info, 
  ShieldCheck,
  Search,
  ArrowRight,
  Check,
  X,
  MessageSquare,
  Copy,
  ExternalLink
} from 'lucide-react';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';

export default function ReorderRecommendationsPage() {
  const { profile } = useAuth();
  const shopId = profile?.shopId || '';
  const navigate = useNavigate();

  const isManagerOrOwner = profile?.role === ShopRole.OWNER || profile?.role === ShopRole.MANAGER || profile?.role === UserRole.ADMIN || profile?.role === UserRole.OWNER;

  const [products, setProducts] = useState<Product[]>([]);
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [salesRecords, setSalesRecords] = useState<SalesRecord[]>([]);
  const [mappings, setMappings] = useState<SupplierProductMapping[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [grns, setGrns] = useState<GRN[]>([]);
  const [approvalRecords, setApprovalRecords] = useState<ReorderApprovalRecord[]>([]);

  const [targetDays, setTargetDays] = useState(15);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);

  // Rejection modal state
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');

  // Supplier Message Draft Modal State
  const [messageDraftModal, setMessageDraftModal] = useState<{
    supplierName: string;
    phone: string;
    poNumber: string;
    items: Array<{ name: string; qty: number }>;
  } | null>(null);
  const [messageLang, setMessageLang] = useState<'english' | 'hinglish'>('english');

  useEffect(() => {
    if (!shopId) return;
    const unsubProducts = ProductService.subscribe(setProducts);
    const unsubStocks = InventoryService.subscribe(setStocks);
    const unsubMovements = MovementService.subscribe(setMovements);
    const unsubGrns = GRNService.subscribe(setGrns);
    const unsubSales = SalesImportService.subscribeSalesRecords(shopId, setSalesRecords);
    const unsubMappings = SupplierMappingService.subscribeForShop(shopId, setMappings);
    const unsubSuppliers = SupplierService.subscribe(shopId, setSuppliers);
    const unsubPOs = POService.subscribe(setPurchaseOrders);
    const unsubApprovals = ReorderApprovalService.subscribe(shopId, setApprovalRecords);

    return () => {
      unsubProducts();
      unsubStocks();
      unsubMovements();
      unsubGrns();
      unsubSales();
      unsubMappings();
      unsubSuppliers();
      unsubPOs();
      unsubApprovals();
    };
  }, [shopId]);

  const recommendations = useMemo(() => {
    return ReorderCalculationEngine.calculateRecommendations(
      products,
      stocks,
      salesRecords,
      mappings,
      suppliers,
      purchaseOrders,
      targetDays,
      shopId,
      movements,
      grns
    );
  }, [products, stocks, salesRecords, mappings, suppliers, purchaseOrders, targetDays, shopId, movements, grns]);

  // Map recommendation to existing approval record if any
  const recommendationsWithApproval = useMemo(() => {
    return recommendations.map(rec => {
      const approval = approvalRecords.find(a => a.productId === rec.productId && a.status !== 'REJECTED');
      return {
        ...rec,
        approvalRecord: approval || null
      };
    });
  }, [recommendations, approvalRecords]);

  const filteredRecommendations = useMemo(() => {
    const s = search.toLowerCase();
    return recommendationsWithApproval.filter(rec => {
      const matchesSearch = 
        rec.productName.toLowerCase().includes(s) ||
        rec.sku.toLowerCase().includes(s) ||
        rec.category.toLowerCase().includes(s);

      if (statusFilter !== 'ALL' && rec.status !== statusFilter) return false;
      return matchesSearch;
    });
  }, [recommendationsWithApproval, search, statusFilter]);

  const summary = useMemo(() => {
    return {
      needsReorder: recommendationsWithApproval.filter(r => r.status === 'NEEDS_REORDER').length,
      pendingApproval: approvalRecords.filter(r => r.status === 'PENDING_APPROVAL').length,
      approved: approvalRecords.filter(r => r.status === 'APPROVED').length,
      orderCreated: approvalRecords.filter(r => r.status === 'ORDER_CREATED').length,
      totalEstimatedCost: recommendationsWithApproval.reduce((sum, r) => sum + r.estimatedCost, 0)
    };
  }, [recommendationsWithApproval, approvalRecords]);

  const handleGenerateApprovalRecord = async (rec: ReorderRecommendation) => {
    if (!isManagerOrOwner) {
      toast.error('Only Owners and Managers can generate approval requests.');
      return;
    }
    if (!rec.preferredSupplier) {
      toast.error('Preferred supplier required before generating approval.');
      return;
    }

    try {
      await ReorderApprovalService.createRecord(shopId, {
        productId: rec.productId,
        productName: rec.productName,
        supplierId: rec.preferredSupplier.supplierId,
        supplierName: rec.preferredSupplier.supplierName,
        recommendedQty: rec.recommendedQty,
        purchasePrice: rec.purchasePrice,
        estimatedCost: rec.estimatedCost,
        status: 'PENDING_APPROVAL',
        createdBy: profile?.uid || 'system'
      }, profile);
      toast.success('Approval request generated for ' + rec.productName);
    } catch (err: any) {
      toast.error(err.message || 'Failed to create approval record.');
    }
  };

  const handleApprove = async (approvalId: string) => {
    if (!isManagerOrOwner) {
      toast.error('Staff cannot approve recommendations.');
      return;
    }
    try {
      await ReorderApprovalService.approve(approvalId, profile);
      toast.success('Recommendation approved.');
    } catch (err: any) {
      toast.error(err.message || 'Failed to approve.');
    }
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingId || !rejectionReason.trim()) {
      toast.error('Rejection reason is mandatory.');
      return;
    }
    try {
      await ReorderApprovalService.reject(rejectingId, rejectionReason.trim(), profile);
      toast.success('Recommendation rejected.');
      setRejectingId(null);
      setRejectionReason('');
    } catch (err: any) {
      toast.error(err.message || 'Failed to reject.');
    }
  };

  const handleBatchApproveAndCreatePOs = async () => {
    if (!isManagerOrOwner) {
      toast.error('Staff cannot create Purchase Orders.');
      return;
    }
    if (selectedIds.length === 0) {
      toast.error('Please select approved recommendations to convert into Purchase Orders.');
      return;
    }

    setIsProcessing(true);
    try {
      const createdPOIds = await ReorderApprovalService.approveAndCreatePOs(shopId, selectedIds, approvalRecords, profile);
      toast.success(`Successfully generated ${createdPOIds.length} supplier Purchase Order(s)!`);
      setSelectedIds([]);

      // Find created POs to offer WhatsApp / Message draft
      const latestPO = purchaseOrders.find(po => po.id === createdPOIds[0]);
      if (latestPO) {
        const sup = suppliers.find(s => s.supplierId === latestPO.vendorId);
        if (sup) {
          setMessageDraftModal({
            supplierName: sup.supplierName,
            phone: sup.phone,
            poNumber: latestPO.poNumber,
            items: latestPO.items.map(i => ({ name: i.productName || 'Item', qty: i.quantityOrdered }))
          });
        }
      }

      navigate('/orders');
    } catch (err: any) {
      toast.error(err.message || 'Failed to create purchase orders.');
    } finally {
      setIsProcessing(false);
    }
  };

  // Supplier Message Draft Content
  const messageDraftText = useMemo(() => {
    if (!messageDraftModal) return '';
    const { supplierName, poNumber, items } = messageDraftModal;
    const itemList = items.map(i => `- ${i.name}: ${i.qty} units`).join('\n');

    if (messageLang === 'english') {
      return `Hello ${supplierName},\n\nWe have generated Purchase Order *${poNumber}* for store replenishment. Please review the required items below:\n\n${itemList}\n\nPlease confirm dispatch at your earliest convenience.\n\nThank you,\n${shopId ? 'Store Management' : 'Kirana Store'}`;
    } else {
      return `Namaste ${supplierName} ji,\n\nStore replenishment ke liye Purchase Order *${poNumber}* generate kar diya gaya hai. Kripya niche diye items note karein:\n\n${itemList}\n\nJaldi dispatch confirm karein. Shukriya!\n\nRegards,\n${shopId ? 'Store Management' : 'Kirana Store'}`;
    }
  }, [messageDraftModal, messageLang, shopId]);

  const handleCopyMessage = () => {
    navigator.clipboard.writeText(messageDraftText);
    toast.success('Supplier message copied to clipboard!');
  };

  const handleWhatsAppShare = () => {
    if (!messageDraftModal?.phone) {
      toast.error('Supplier phone number missing.');
      return;
    }
    const cleanPhone = messageDraftModal.phone.replace(/[^0-9]/g, '');
    const url = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(messageDraftText)}`;
    window.open(url, '_blank');
  };

  return (
    <div className="space-y-6 pb-12 font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white/70 backdrop-blur-xl p-6 rounded-3xl border border-white/80 shadow-lg shadow-teal-950/5">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 bg-teal-600 rounded-xl flex items-center justify-center text-white shadow-md shadow-teal-600/30">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Reorder Approvals & PO Workflow</h1>
              <p className="text-xs font-semibold text-slate-500">Review recommendations, approve requests, and automatically group items into supplier Purchase Orders.</p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Button
            disabled={selectedIds.length === 0 || isProcessing}
            onClick={handleBatchApproveAndCreatePOs}
            className="bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-2xl h-11 px-6 shadow-lg shadow-teal-600/25 gap-2"
          >
            <ShoppingCart className="w-4 h-4" />
            Create Supplier POs ({selectedIds.length})
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white/80 backdrop-blur-xl p-5 rounded-3xl border border-white/90 shadow-lg shadow-teal-950/5 space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-red-600">Needs Reorder</p>
          <p className="text-2xl font-extrabold text-slate-900">{summary.needsReorder}</p>
        </div>

        <div className="bg-white/80 backdrop-blur-xl p-5 rounded-3xl border border-white/90 shadow-lg shadow-teal-950/5 space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-amber-600">Pending Approval</p>
          <p className="text-2xl font-extrabold text-slate-900">{summary.pendingApproval}</p>
        </div>

        <div className="bg-white/80 backdrop-blur-xl p-5 rounded-3xl border border-white/90 shadow-lg shadow-teal-950/5 space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-600">Approved (Ready for PO)</p>
          <p className="text-2xl font-extrabold text-slate-900">{summary.approved}</p>
        </div>

        <div className="bg-gradient-to-br from-teal-600 to-teal-700 p-5 rounded-3xl text-white shadow-lg shadow-teal-900/10 space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-teal-100">Orders Created</p>
          <p className="text-2xl font-extrabold">{summary.orderCreated}</p>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col sm:flex-row gap-4 items-center justify-between bg-white/50 backdrop-blur-md p-4 rounded-2xl border border-white/80">
        <div className="relative w-full sm:w-96">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <Input
            placeholder="Search products by name or SKU..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="pl-10 h-11 bg-white/90 border-white/60 rounded-xl shadow-sm text-slate-900 font-semibold"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto pb-2 sm:pb-0">
          {[
            { label: 'All', value: 'ALL' },
            { label: 'Needs Reorder', value: 'NEEDS_REORDER' },
            { label: 'At Risk', value: 'AT_RISK' },
            { label: 'Sufficient', value: 'SUFFICIENT_STOCK' }
          ].map(tab => (
            <button
              key={tab.value}
              onClick={() => setStatusFilter(tab.value)}
              className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                statusFilter === tab.value 
                  ? 'bg-teal-600 text-white shadow-md shadow-teal-600/20' 
                  : 'bg-white/80 text-slate-600 hover:bg-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Recommendations & Approvals Table */}
      <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
        <Table>
          <TableHeader className="bg-slate-50">
            <TableRow>
              <TableHead className="w-12 text-center">
                <input 
                  type="checkbox"
                  onChange={e => {
                    if (e.target.checked) {
                      const approvedIds = approvalRecords.filter(a => a.status === 'APPROVED').map(a => a.approvalId);
                      setSelectedIds(approvedIds);
                    } else {
                      setSelectedIds([]);
                    }
                  }}
                  className="w-4 h-4 text-teal-600 rounded border-slate-300"
                />
              </TableHead>
              <TableHead className="font-bold text-slate-700 text-xs">Product</TableHead>
              <TableHead className="font-bold text-slate-700 text-xs">Stock / ADS</TableHead>
              <TableHead className="font-bold text-slate-700 text-xs">Recommended Qty</TableHead>
              <TableHead className="font-bold text-slate-700 text-xs">Preferred Supplier</TableHead>
              <TableHead className="font-bold text-slate-700 text-xs">Approval Status</TableHead>
              <TableHead className="text-right font-bold text-slate-700 text-xs">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredRecommendations.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-12 text-xs text-slate-500 font-semibold">
                  No product recommendations found.
                </TableCell>
              </TableRow>
            ) : (
              filteredRecommendations.map(rec => {
                const approval = rec.approvalRecord;
                const isSelectableForPO = approval?.status === 'APPROVED';

                return (
                  <TableRow key={rec.productId} className="hover:bg-slate-50/50">
                    <TableCell className="text-center">
                      {isSelectableForPO && (
                        <input 
                          type="checkbox"
                          checked={selectedIds.includes(approval.approvalId)}
                          onChange={e => {
                            if (e.target.checked) {
                              setSelectedIds([...selectedIds, approval.approvalId]);
                            } else {
                              setSelectedIds(selectedIds.filter(id => id !== approval.approvalId));
                            }
                          }}
                          className="w-4 h-4 text-teal-600 rounded border-slate-300"
                        />
                      )}
                    </TableCell>
                    <TableCell>
                      <div>
                        <p className="font-bold text-slate-900 text-xs">{rec.productName}</p>
                        <p className="text-[11px] font-mono text-slate-500">SKU: {rec.sku || 'N/A'}</p>
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-slate-700">
                      <span className="font-bold">{rec.currentStock} in stock</span>
                      <span className="text-[10px] text-teal-600 block">ADS: {rec.ads.toFixed(1)}/day</span>
                    </TableCell>
                    <TableCell className="font-mono font-bold text-emerald-700 text-xs">
                      {rec.recommendedQty > 0 ? `${rec.recommendedQty} units` : '-'}
                      <span className="text-[10px] text-slate-500 block font-normal">₹{rec.estimatedCost.toFixed(0)}</span>
                    </TableCell>
                    <TableCell>
                      {rec.preferredSupplier ? (
                        <div>
                          <p className="text-xs font-bold text-slate-900">{rec.preferredSupplier.supplierName}</p>
                          <p className="text-[10px] text-slate-500">{rec.preferredSupplier.phone}</p>
                        </div>
                      ) : (
                        <span className="text-xs text-amber-600 font-semibold">No Preferred Supplier</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {!approval ? (
                        <Badge className="bg-slate-100 text-slate-600 font-bold">Not Requested</Badge>
                      ) : approval.status === 'PENDING_APPROVAL' ? (
                        <Badge className="bg-amber-100 text-amber-800 font-bold">Pending Approval</Badge>
                      ) : approval.status === 'APPROVED' ? (
                        <Badge className="bg-emerald-100 text-emerald-800 font-bold">Approved</Badge>
                      ) : approval.status === 'ORDER_CREATED' ? (
                        <Badge className="bg-teal-100 text-teal-800 font-bold">PO Created ({approval.poNumber})</Badge>
                      ) : (
                        <Badge className="bg-red-100 text-red-800 font-bold">Rejected</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right space-x-2">
                      {!approval && rec.recommendedQty > 0 && rec.preferredSupplier && (
                        <Button
                          size="sm"
                          onClick={() => handleGenerateApprovalRecord(rec)}
                          className="bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs h-8 px-3 rounded-xl"
                        >
                          Request Approval
                        </Button>
                      )}

                      {approval?.status === 'PENDING_APPROVAL' && isManagerOrOwner && (
                        <>
                          <Button
                            size="sm"
                            onClick={() => handleApprove(approval.approvalId)}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs h-8 px-3 rounded-xl gap-1"
                          >
                            <Check className="w-3.5 h-3.5" /> Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setRejectingId(approval.approvalId)}
                            className="text-red-600 border-red-200 hover:bg-red-50 font-bold text-xs h-8 px-3 rounded-xl gap-1"
                          >
                            <X className="w-3.5 h-3.5" /> Reject
                          </Button>
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {/* Rejection Modal */}
      <Dialog open={Boolean(rejectingId)} onOpenChange={() => setRejectingId(null)}>
        <DialogContent className="max-w-md bg-white/95 backdrop-blur-2xl rounded-[2.5rem] p-8 shadow-2xl border-white/80">
          <DialogHeader>
            <DialogTitle className="text-xl font-extrabold text-slate-900">Reject Recommendation</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleRejectSubmit} className="space-y-4 pt-4">
            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">Rejection Reason *</Label>
              <Input
                required
                placeholder="e.g. Stock sufficient based on festival demand forecast"
                value={rejectionReason}
                onChange={e => setRejectionReason(e.target.value)}
                className="h-11 bg-white border-slate-200 rounded-xl font-semibold"
              />
            </div>

            <div className="pt-4 flex items-center justify-end gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setRejectingId(null)}
                className="rounded-xl h-11 font-bold"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl h-11 px-6 shadow-md shadow-red-600/20"
              >
                Confirm Rejection
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Supplier Message Draft Modal */}
      {messageDraftModal && (
        <Dialog open={Boolean(messageDraftModal)} onOpenChange={() => setMessageDraftModal(null)}>
          <DialogContent className="max-w-lg bg-white/95 backdrop-blur-2xl rounded-[2.5rem] p-8 shadow-2xl border-white/80">
            <DialogHeader>
              <DialogTitle className="text-xl font-extrabold text-slate-900 flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-teal-600" />
                Supplier WhatsApp Message Draft
              </DialogTitle>
              <p className="text-xs text-slate-500 font-semibold">Review generated PO message for {messageDraftModal.supplierName}</p>
            </DialogHeader>

            <div className="space-y-4 pt-4">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setMessageLang('english')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    messageLang === 'english' ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  English
                </button>
                <button
                  onClick={() => setMessageLang('hinglish')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    messageLang === 'hinglish' ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  Hinglish
                </button>
              </div>

              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 font-mono text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                {messageDraftText}
              </div>

              <div className="pt-2 flex items-center justify-between gap-3">
                <Button
                  onClick={handleCopyMessage}
                  variant="outline"
                  className="rounded-xl h-11 font-bold gap-2 flex-1"
                >
                  <Copy className="w-4 h-4" /> Copy Message
                </Button>
                <Button
                  onClick={handleWhatsAppShare}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl h-11 px-6 shadow-md shadow-emerald-600/20 gap-2 flex-1"
                >
                  <ExternalLink className="w-4 h-4" /> Open WhatsApp
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
