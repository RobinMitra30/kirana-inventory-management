import React, { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  PackageCheck,
  Search,
  Truck
} from 'lucide-react';
import { toast } from 'sonner';
import {
  GoodsReceipt,
  GRN,
  MAIN_WAREHOUSE_PROJECT_ID,
  Product,
  PurchaseOrder,
  PurchaseReturnReasonCategory,
  ReturnToVendor,
  Stock,
  StockMovement,
  Supplier,
  Vendor
} from '@/types';
import { ReturnToVendorService } from '@/services/store';
import { calculateStockForProduct, filterTenantScoped, resolveProductIdentity } from '@/utils/inventory';
import {
  EligiblePurchaseReturnItem,
  getEligiblePurchaseReturnItems,
  PURCHASE_RETURN_REASONS,
  validatePurchaseReturnSubmission
} from '@/utils/returns';
import { formatDateIndian } from '@/utils/dateFormatter';
import { formatInvoiceCurrency } from '@/utils/posInvoicePdf';
import { roundMoney } from '@/utils/paymentUtils';

interface PurchaseReturnWizardProps {
  shopId: string;
  user: any;
  suppliers: Supplier[];
  vendors: Vendor[];
  purchaseOrders: PurchaseOrder[];
  goodsReceipts: GoodsReceipt[];
  grns: GRN[];
  products: Product[];
  stocks: Stock[];
  movements: StockMovement[];
  existingPurchaseReturns: ReturnToVendor[];
  onComplete: (created: ReturnToVendor) => void;
  onCancel?: () => void;
}

function makeIdempotencyKey() {
  return `pr_ret_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function PurchaseReturnWizard({
  shopId,
  user,
  suppliers,
  vendors,
  purchaseOrders,
  goodsReceipts,
  grns,
  products,
  stocks,
  movements,
  existingPurchaseReturns,
  onComplete,
  onCancel
}: PurchaseReturnWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [supplierSearch, setSupplierSearch] = useState('');
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [sourceMode, setSourceMode] = useState<'PO' | 'GRN' | 'MANUAL'>('PO');
  const [selectedPoId, setSelectedPoId] = useState('');
  const [selectedGrnId, setSelectedGrnId] = useState('');
  const [manualRef, setManualRef] = useState('');
  const [manualProductSearch, setManualProductSearch] = useState('');

  const [qtyByProduct, setQtyByProduct] = useState<Record<string, string>>({});
  const [manualRateByProduct, setManualRateByProduct] = useState<Record<string, string>>({});
  const [reasonCategory, setReasonCategory] = useState<PurchaseReturnReasonCategory>('Damaged Goods');
  const [returnDate, setReturnDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [remarks, setRemarks] = useState('');

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(makeIdempotencyKey);

  // Merge active shop suppliers and any referenced PO vendors seamlessly
  const supplierOptions = useMemo(() => {
    const map = new Map<string, { id: string; name: string; phone?: string; city?: string }>();
    const scopedSuppliers = filterTenantScoped(suppliers as any[], shopId) as Supplier[];
    for (const s of scopedSuppliers) {
      if (s.isActive === false) continue;
      map.set(s.supplierId, { id: s.supplierId, name: s.supplierName, phone: s.phone, city: s.city });
    }
    const scopedPos = filterTenantScoped(purchaseOrders as any[], shopId) as PurchaseOrder[];
    for (const po of scopedPos) {
      if (po.vendorId && !map.has(po.vendorId)) {
        const legacyVendor = vendors.find((v) => v.id === po.vendorId);
        map.set(po.vendorId, {
          id: po.vendorId,
          name: po.vendorName || legacyVendor?.name || 'Supplier',
          phone: legacyVendor?.phone,
          city: legacyVendor?.city
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [suppliers, vendors, purchaseOrders, shopId]);

  const filteredSuppliers = useMemo(() => {
    const q = supplierSearch.trim().toLowerCase();
    if (!q) return supplierOptions;
    return supplierOptions.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.phone || '').toLowerCase().includes(q) ||
        (s.city || '').toLowerCase().includes(q)
    );
  }, [supplierOptions, supplierSearch]);

  const selectedSupplier = supplierOptions.find((s) => s.id === selectedSupplierId) || null;

  // Authoritative main store physical stock per product
  const stockQtyByProductId = useMemo(() => {
    const scopedProducts = filterTenantScoped(products as any[], shopId) as Product[];
    const scopedStocks = filterTenantScoped(stocks as any[], shopId) as Stock[];
    const scopedMovements = filterTenantScoped(movements as any[], shopId) as StockMovement[];
    const scopedPOs = filterTenantScoped(purchaseOrders as any[], shopId) as PurchaseOrder[];
    const scopedGRNs = filterTenantScoped(grns as any[], shopId) as GRN[];

    const result: Record<string, number> = {};
    for (const p of scopedProducts) {
      const info = calculateStockForProduct(
        p.id,
        MAIN_WAREHOUSE_PROJECT_ID,
        scopedMovements,
        scopedPOs,
        scopedGRNs,
        [],
        p.purchasePrice || p.unitPrice || 0,
        scopedStocks,
        shopId
      );
      result[p.id] = Math.max(0, info.currentStock);
    }
    return result;
  }, [products, stocks, movements, purchaseOrders, grns, shopId]);

  // Received POs for the chosen supplier
  const supplierReceivedPOs = useMemo(() => {
    if (!selectedSupplierId) return [];
    const scopedPOs = filterTenantScoped(purchaseOrders as any[], shopId) as PurchaseOrder[];
    return scopedPOs
      .filter((po) => {
        if (po.vendorId !== selectedSupplierId) return false;
        const st = String(po.status || '').toUpperCase();
        if (['CANCELLED', 'VOIDED', 'REJECTED', 'DRAFT'].includes(st)) return false;
        const hasReceived =
          ['PARTIAL_RECEIVED', 'PARTIALLY_RECEIVED', 'FULLY_RECEIVED', 'RECEIVED', 'CLOSED'].includes(st) ||
          (po.items || []).some((i) => (i.quantityReceived || 0) > 0);
        return hasReceived;
      })
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  }, [purchaseOrders, selectedSupplierId, shopId]);

  // GRNs / GoodsReceipts for the chosen supplier
  const supplierReceipts = useMemo(() => {
    if (!selectedSupplierId) return [] as Array<{ id: string; label: string; date: string; poNumber: string; kind: 'GOODS_RECEIPT' | 'LEGACY_GRN'; doc: any }>;
    const scopedGRs = filterTenantScoped(goodsReceipts as any[], shopId) as GoodsReceipt[];
    const scopedLegacy = filterTenantScoped(grns as any[], shopId) as GRN[];
    const list: Array<{ id: string; label: string; date: string; poNumber: string; kind: 'GOODS_RECEIPT' | 'LEGACY_GRN'; doc: any }> = [];

    for (const gr of scopedGRs) {
      if (gr.supplierId === selectedSupplierId || supplierReceivedPOs.some((p) => p.id === gr.poId)) {
        list.push({
          id: gr.receiptId,
          label: `Receipt ${gr.receiptId.slice(-6).toUpperCase()} (PO: ${gr.poNumber})`,
          date: gr.receivedAt || gr.createdAt,
          poNumber: gr.poNumber,
          kind: 'GOODS_RECEIPT',
          doc: gr
        });
      }
    }
    for (const g of scopedLegacy) {
      if (g.vendorId === selectedSupplierId || supplierReceivedPOs.some((p) => p.id === g.poId)) {
        const parentPo = supplierReceivedPOs.find((p) => p.id === g.poId);
        list.push({
          id: g.id,
          label: g.grnNumber || `GRN-${g.id.slice(-6).toUpperCase()}`,
          date: g.deliveryDate || g.createdAt,
          poNumber: parentPo?.poNumber || g.poId || '',
          kind: 'LEGACY_GRN',
          doc: g
        });
      }
    }
    return list.sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());
  }, [goodsReceipts, grns, selectedSupplierId, supplierReceivedPOs, shopId]);

  const selectedPo = supplierReceivedPOs.find((p) => p.id === selectedPoId) || null;
  const selectedReceiptEntry = supplierReceipts.find((r) => r.id === selectedGrnId) || null;

  // Compute eligible lines based on sourceMode
  const eligibleLines: EligiblePurchaseReturnItem[] = useMemo(() => {
    if (!selectedSupplierId) return [];
    if (sourceMode === 'MANUAL') {
      const q = manualProductSearch.trim().toLowerCase();
      const scopedProducts = (filterTenantScoped(products as any[], shopId) as Product[]).filter(
        (p) => (stockQtyByProductId[p.id] || 0) > 0
      );
      return scopedProducts
        .filter((p) => !q || p.name.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q))
        .slice(0, 50)
        .map((p) => {
          const identity = resolveProductIdentity(p.id, [p]);
          const currentStock = stockQtyByProductId[p.id] || 0;
          const customRate = manualRateByProduct[p.id] !== undefined ? Number(manualRateByProduct[p.id]) : undefined;
          const rate = customRate !== undefined && Number.isFinite(customRate) ? customRate : identity.unitPrice;
          return {
            productId: p.id,
            productName: identity.productName,
            sku: identity.sku,
            uom: identity.uom,
            receivedQty: currentStock,
            previouslyReturnedQty: 0,
            availableReturnQty: currentStock,
            returnQty: 0,
            purchasePrice: roundMoney(rate),
            lineTotal: 0,
            currentStock,
            maxAllowedQty: currentStock
          };
        });
    }

    if (sourceMode === 'PO' && selectedPo) {
      return getEligiblePurchaseReturnItems({
        shopId,
        po: selectedPo,
        allGoodsReceipts: goodsReceipts,
        allGrns: grns,
        products,
        stocks,
        stockQtyByProductId,
        existingPurchaseReturns
      });
    }

    if (sourceMode === 'GRN' && selectedReceiptEntry) {
      return getEligiblePurchaseReturnItems({
        shopId,
        goodsReceipt: selectedReceiptEntry.kind === 'GOODS_RECEIPT' ? selectedReceiptEntry.doc : null,
        grn: selectedReceiptEntry.kind === 'LEGACY_GRN' ? selectedReceiptEntry.doc : null,
        allGoodsReceipts: goodsReceipts,
        allGrns: grns,
        products,
        stocks,
        stockQtyByProductId,
        existingPurchaseReturns
      });
    }

    return [];
  }, [
    selectedSupplierId,
    sourceMode,
    selectedPo,
    selectedReceiptEntry,
    goodsReceipts,
    grns,
    products,
    stocks,
    stockQtyByProductId,
    existingPurchaseReturns,
    manualProductSearch,
    manualRateByProduct,
    shopId
  ]);

  const rowsWithQuantities = useMemo(() => {
    return eligibleLines.map((line) => {
      const raw = qtyByProduct[line.productId] ?? '';
      const parsed = raw === '' ? 0 : Number(raw);
      const returnQty = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
      const lineTotal = roundMoney(returnQty * line.purchasePrice);
      const exceedsAvailable = sourceMode !== 'MANUAL' && returnQty > line.availableReturnQty;
      const exceedsStock = returnQty > line.currentStock;
      return {
        ...line,
        rawInput: raw,
        returnQty,
        lineTotal,
        exceedsAvailable,
        exceedsStock
      };
    });
  }, [eligibleLines, qtyByProduct, sourceMode]);

  const selectedItemsForReturn = rowsWithQuantities.filter((r) => r.returnQty > 0);
  const validation = useMemo(
    () =>
      validatePurchaseReturnSubmission({
        shopId,
        supplierId: selectedSupplier?.id || '',
        supplierName: selectedSupplier?.name || '',
        sourceType: sourceMode,
        manualRef,
        reasonCategory,
        remarks,
        items: selectedItemsForReturn
      }),
    [shopId, selectedSupplier, sourceMode, manualRef, reasonCategory, remarks, selectedItemsForReturn]
  );

  const handleSelectSupplier = (supId: string) => {
    setSelectedSupplierId(supId);
    setSelectedPoId('');
    setSelectedGrnId('');
    setQtyByProduct({});
    setIdempotencyKey(makeIdempotencyKey());
  };

  const handleConfirmSubmit = async () => {
    if (!validation.valid || !selectedSupplier) {
      toast.error(validation.errors[0] || 'Please fix validation errors before submitting.');
      return;
    }

    setIsSubmitting(true);
    try {
      const poRefObj =
        sourceMode === 'PO' && selectedPo
          ? { poId: selectedPo.id, poNumber: selectedPo.poNumber }
          : sourceMode === 'GRN' && selectedReceiptEntry
            ? {
                grnId: selectedReceiptEntry.id,
                grnNumber: selectedReceiptEntry.label,
                poId: selectedReceiptEntry.doc.poId,
                poNumber: selectedReceiptEntry.poNumber
              }
            : {};

      const created = await ReturnToVendorService.processPurchaseReturn(
        {
          shopId,
          supplierId: selectedSupplier.id,
          supplierName: selectedSupplier.name,
          sourceType: sourceMode,
          ...poRefObj,
          manualRef: sourceMode === 'MANUAL' ? manualRef.trim() : undefined,
          returnDate: new Date(returnDate).toISOString(),
          reasonCategory,
          reason: remarks.trim() ? `${reasonCategory}: ${remarks.trim()}` : reasonCategory,
          remarks: remarks.trim(),
          damageStatus: reasonCategory === 'Damaged Goods' || reasonCategory === 'Expired Products',
          items: selectedItemsForReturn.map((item) => ({
            productId: item.productId,
            productName: item.productName,
            sku: item.sku,
            uom: item.uom,
            receivedQty: item.receivedQty,
            previouslyReturnedQty: item.previouslyReturnedQty,
            availableReturnQty: item.availableReturnQty,
            returnQty: item.returnQty,
            purchasePrice: item.purchasePrice
          })),
          idempotencyKey
        },
        user
      );

      setConfirmOpen(false);
      toast.success(`Purchase Return ${created.returnNumber || created.rtvNumber} processed & stock deducted.`);
      onComplete(created);
    } catch (err: any) {
      console.error('Purchase Return failed:', err);
      toast.error(err?.message || 'Failed to process purchase return.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
      {/* Header & Stepper */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Create Purchase Return (Return Goods to Supplier)</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Deducts returned units from Main Store stock and records a verified RETURN_TO_VENDOR ledger movement.
          </p>
        </div>
        {onCancel && (
          <Button type="button" variant="outline" size="sm" onClick={onCancel} className="whitespace-nowrap shrink-0">
            Back to Returns
          </Button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[
          { num: 1, label: '01. Select Supplier' },
          { num: 2, label: '02. Select PO / GRN' },
          { num: 3, label: '03. Products & Qty' },
          { num: 4, label: '04. Reason & Confirm' }
        ].map((item) => {
          const isCurrent = step === item.num;
          const isPast = step > item.num;
          return (
            <button
              key={item.num}
              type="button"
              onClick={() => {
                if (item.num < step) setStep(item.num as 1 | 2 | 3 | 4);
              }}
              disabled={item.num > step}
              className={`px-3 py-2 rounded-lg text-left text-xs font-medium border transition-colors whitespace-nowrap truncate ${
                isCurrent
                  ? 'bg-slate-900 text-white border-slate-900'
                  : isPast
                    ? 'bg-slate-50 text-slate-800 border-slate-300 hover:bg-slate-100 cursor-pointer'
                    : 'bg-white text-slate-400 border-slate-200 cursor-not-allowed'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* STEP 1: Select Supplier */}
      {step === 1 && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <Label className="text-sm font-semibold text-slate-900">Step 1: Choose Supplier to Return Goods To</Label>
              <p className="text-xs text-slate-500">Pick the supplier whose delivered items need to be sent back.</p>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <Input
                value={supplierSearch}
                onChange={(e) => setSupplierSearch(e.target.value)}
                placeholder="Search supplier by name or phone..."
                className="pl-9 h-9"
              />
            </div>
          </div>

          {filteredSuppliers.length === 0 ? (
            <div className="border border-dashed border-slate-300 rounded-lg p-8 text-center space-y-2">
              <Truck className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-semibold text-slate-800">No active suppliers found</p>
              <p className="text-xs text-slate-500">Add a supplier under Purchasing → Suppliers before creating a supplier return.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 max-h-80 overflow-y-auto pr-1">
              {filteredSuppliers.map((sup) => {
                const isSelected = sup.id === selectedSupplierId;
                return (
                  <button
                    key={sup.id}
                    type="button"
                    onClick={() => handleSelectSupplier(sup.id)}
                    className={`p-3.5 rounded-lg border text-left transition-colors ${
                      isSelected
                        ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <p className="font-semibold text-sm text-slate-900 truncate">{sup.name}</p>
                    <p className="text-xs text-slate-500 mt-0.5 truncate tabular-nums">
                      {[sup.phone, sup.city].filter(Boolean).join(' · ') || 'Active Shop Supplier'}
                    </p>
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex justify-end pt-2 border-t border-slate-100">
            <Button
              type="button"
              onClick={() => setStep(2)}
              disabled={!selectedSupplierId}
              className="bg-slate-900 hover:bg-slate-800 text-white gap-2 whitespace-nowrap shrink-0"
            >
              Continue to PO / GRN Selection <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      {/* STEP 2: Select PO / GRN or Controlled Manual */}
      {step === 2 && selectedSupplier && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <Label className="text-sm font-semibold text-slate-900">
                Step 2: Link Original Purchase Order / GRN for {selectedSupplier.name}
              </Label>
              <p className="text-xs text-slate-500">
                Linking an original PO or GRN enforces received-quantity return caps and prevents over-returns.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['PO', 'GRN', 'MANUAL'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setSourceMode(mode);
                    setQtyByProduct({});
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    sourceMode === mode ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {mode === 'PO' ? 'By Purchase Order' : mode === 'GRN' ? 'By GRN / Receipt' : 'Manual Return'}
                </button>
              ))}
            </div>
          </div>

          {sourceMode === 'PO' && (
            <div className="space-y-2">
              {supplierReceivedPOs.length === 0 ? (
                <div className="border border-dashed border-slate-300 rounded-lg p-6 text-center space-y-2">
                  <p className="text-sm font-semibold text-slate-800">No received Purchase Orders found for {selectedSupplier.name}</p>
                  <p className="text-xs text-slate-500">
                    If you received stock before PO tracking was enabled, switch to "Manual Return" above with a reference note.
                  </p>
                  <Button type="button" variant="outline" size="sm" onClick={() => setSourceMode('MANUAL')}>
                    Switch to Controlled Manual Return
                  </Button>
                </div>
              ) : (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <Table>
                    <TableHeader className="bg-slate-50">
                      <TableRow>
                        <TableHead>PO Number</TableHead>
                        <TableHead>Order Date</TableHead>
                        <TableHead>Items</TableHead>
                        <TableHead className="text-right">Order Value</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Select</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {supplierReceivedPOs.map((po) => {
                        const isChosen = selectedPoId === po.id;
                        return (
                          <TableRow key={po.id} className={isChosen ? 'bg-slate-50' : ''}>
                            <TableCell className="font-mono font-semibold text-xs text-slate-900">{po.poNumber}</TableCell>
                            <TableCell className="text-xs text-slate-600 tabular-nums">
                              {formatDateIndian(po.poDate || po.createdAt)}
                            </TableCell>
                            <TableCell className="text-xs text-slate-600 tabular-nums">{po.items?.length || 0} item(s)</TableCell>
                            <TableCell className="text-right font-mono tabular-nums text-xs">
                              {formatInvoiceCurrency(po.grandTotal ?? po.totalAmount)}
                            </TableCell>
                            <TableCell className="text-xs font-medium text-slate-700">{po.status}</TableCell>
                            <TableCell className="text-right">
                              <Button
                                type="button"
                                size="sm"
                                variant={isChosen ? 'default' : 'outline'}
                                onClick={() => {
                                  setSelectedPoId(po.id);
                                  setQtyByProduct({});
                                }}
                                className="h-7 text-xs whitespace-nowrap"
                              >
                                {isChosen ? 'Selected' : 'Select PO'}
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          )}

          {sourceMode === 'GRN' && (
            <div className="space-y-2">
              {supplierReceipts.length === 0 ? (
                <div className="border border-dashed border-slate-300 rounded-lg p-6 text-center space-y-2">
                  <p className="text-sm font-semibold text-slate-800">No GRN / Goods Receipt records found for {selectedSupplier.name}</p>
                  <p className="text-xs text-slate-500">Try selecting "By Purchase Order" or "Manual Return".</p>
                </div>
              ) : (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <Table>
                    <TableHeader className="bg-slate-50">
                      <TableRow>
                        <TableHead>Receipt / GRN</TableHead>
                        <TableHead>PO Number</TableHead>
                        <TableHead>Received Date</TableHead>
                        <TableHead className="text-right">Select</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {supplierReceipts.map((r) => {
                        const isChosen = selectedGrnId === r.id;
                        return (
                          <TableRow key={r.id} className={isChosen ? 'bg-slate-50' : ''}>
                            <TableCell className="font-mono font-semibold text-xs text-slate-900">{r.label}</TableCell>
                            <TableCell className="font-mono text-xs text-slate-600">{r.poNumber}</TableCell>
                            <TableCell className="text-xs text-slate-600 tabular-nums">{formatDateIndian(r.date)}</TableCell>
                            <TableCell className="text-right">
                              <Button
                                type="button"
                                size="sm"
                                variant={isChosen ? 'default' : 'outline'}
                                onClick={() => {
                                  setSelectedGrnId(r.id);
                                  setQtyByProduct({});
                                }}
                                className="h-7 text-xs whitespace-nowrap"
                              >
                                {isChosen ? 'Selected' : 'Select GRN'}
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          )}

          {sourceMode === 'MANUAL' && (
            <div className="border border-amber-200 bg-amber-50/70 rounded-lg p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-900 space-y-1">
                  <p className="font-semibold">Controlled Manual Return (No Linked PO / GRN)</p>
                  <p>
                    Return quantities remain strictly capped at available Main Store physical stock and are logged in the movement audit ledger. Provide a supplier bill/challan reference below.
                  </p>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-800">Supplier Invoice / Challan Reference *</Label>
                <Input
                  value={manualRef}
                  onChange={(e) => setManualRef(e.target.value)}
                  placeholder="e.g. SUP-BILL-4821 or Opening Stock Return"
                  className="bg-white h-9"
                />
              </div>
            </div>
          )}

          <div className="flex justify-between pt-2 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setStep(1)} className="gap-1.5 whitespace-nowrap shrink-0">
              <ArrowLeft className="w-4 h-4" /> Back
            </Button>
            <Button
              type="button"
              onClick={() => setStep(3)}
              disabled={
                (sourceMode === 'PO' && !selectedPoId) ||
                (sourceMode === 'GRN' && !selectedGrnId) ||
                (sourceMode === 'MANUAL' && !manualRef.trim())
              }
              className="bg-slate-900 hover:bg-slate-800 text-white gap-2 whitespace-nowrap shrink-0"
            >
              Continue to Product Selection <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      {/* STEP 3: Products & Return Quantities */}
      {step === 3 && selectedSupplier && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <Label className="text-sm font-semibold text-slate-900">
                Step 3: Enter Return Quantities ({sourceMode === 'PO' ? selectedPo?.poNumber : sourceMode === 'GRN' ? selectedReceiptEntry?.label : `Manual: ${manualRef}`})
              </Label>
              <p className="text-xs text-slate-500">
                Quantities cannot exceed either remaining returnable quantity or current Main Store physical stock.
              </p>
            </div>
            {sourceMode === 'MANUAL' && (
              <Input
                value={manualProductSearch}
                onChange={(e) => setManualProductSearch(e.target.value)}
                placeholder="Search in-stock products..."
                className="sm:w-64 h-9"
              />
            )}
          </div>

          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead>Product Name</TableHead>
                  <TableHead>SKU</TableHead>
                  <TableHead className="text-right">
                    {sourceMode === 'MANUAL' ? 'In Stock' : 'Received'}
                  </TableHead>
                  {sourceMode !== 'MANUAL' && <TableHead className="text-right">Prev. Returned</TableHead>}
                  <TableHead className="text-right">Avail. to Return</TableHead>
                  <TableHead className="text-right">Purchase Price</TableHead>
                  <TableHead className="w-40 text-right">Return Qty</TableHead>
                  <TableHead className="text-right">Line Value</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rowsWithQuantities.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={sourceMode === 'MANUAL' ? 7 : 8} className="py-8 text-center text-xs text-slate-500">
                      No eligible products found for return.
                    </TableCell>
                  </TableRow>
                ) : (
                  rowsWithQuantities.map((row) => (
                    <TableRow key={row.productId} className={row.exceedsAvailable || row.exceedsStock ? 'bg-red-50/70' : ''}>
                      <TableCell className="text-xs font-medium text-slate-900">
                        <div>{row.productName}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          Main Store Stock: {row.currentStock} {row.uom}
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-500">{row.sku || '-'}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-xs">
                        {row.receivedQty}
                      </TableCell>
                      {sourceMode !== 'MANUAL' && (
                        <TableCell className="text-right font-mono tabular-nums text-xs text-slate-500">
                          {row.previouslyReturnedQty}
                        </TableCell>
                      )}
                      <TableCell className="text-right font-mono tabular-nums text-xs font-semibold text-slate-900">
                        {row.maxAllowedQty}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-xs">
                        {sourceMode === 'MANUAL' ? (
                          <Input
                            type="number"
                            min={0}
                            step="0.01"
                            value={manualRateByProduct[row.productId] ?? String(row.purchasePrice)}
                            onChange={(e) =>
                              setManualRateByProduct((prev) => ({ ...prev, [row.productId]: e.target.value }))
                            }
                            className="w-24 h-8 text-right font-mono ml-auto"
                          />
                        ) : (
                          formatInvoiceCurrency(row.purchasePrice)
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Input
                            type="number"
                            min={0}
                            max={row.maxAllowedQty}
                            step="any"
                            placeholder="0"
                            disabled={row.maxAllowedQty <= 0}
                            value={row.rawInput}
                            onChange={(e) =>
                              setQtyByProduct((prev) => ({ ...prev, [row.productId]: e.target.value }))
                            }
                            className="w-20 h-8 text-right font-mono"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={row.maxAllowedQty <= 0}
                            onClick={() =>
                              setQtyByProduct((prev) => ({ ...prev, [row.productId]: String(row.maxAllowedQty) }))
                            }
                            className="h-8 px-2 text-[11px]"
                          >
                            Max
                          </Button>
                        </div>
                        {(row.exceedsAvailable || row.exceedsStock) && (
                          <p className="text-[11px] text-red-600 mt-0.5">
                            Max allowed: {row.maxAllowedQty}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-xs font-semibold text-slate-900">
                        {formatInvoiceCurrency(row.lineTotal)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-wrap justify-between items-center gap-3 pt-2 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setStep(2)} className="gap-1.5 whitespace-nowrap shrink-0">
              <ArrowLeft className="w-4 h-4" /> Back
            </Button>
            <div className="flex items-center gap-4">
              <div className="text-right text-xs text-slate-600 tabular-nums">
                Selected: <span className="font-semibold text-slate-900">{selectedItemsForReturn.length} item(s)</span> ·{' '}
                <span className="font-semibold text-slate-900">{validation.totalQuantity} units</span> ·{' '}
                <span className="font-mono font-bold text-slate-900">{formatInvoiceCurrency(validation.totalReturnValue)}</span>
              </div>
              <Button
                type="button"
                onClick={() => setStep(4)}
                disabled={selectedItemsForReturn.length === 0 || rowsWithQuantities.some((r) => r.exceedsAvailable || r.exceedsStock)}
                className="bg-slate-900 hover:bg-slate-800 text-white gap-2 whitespace-nowrap shrink-0"
              >
                Review Reason & Summary <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 4: Reason, Remarks, Summary & Final Confirmation Trigger */}
      {step === 4 && selectedSupplier && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Return Reason *</Label>
              <Select value={reasonCategory} onValueChange={(v) => setReasonCategory(v as PurchaseReturnReasonCategory)}>
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PURCHASE_RETURN_REASONS.map((r) => (
                    <SelectItem key={r} value={r}>
                      {r}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Return Date *</Label>
              <Input
                type="date"
                value={returnDate}
                onChange={(e) => setReturnDate(e.target.value)}
                className="h-9"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Remarks / Supplier Debit Note Reference</Label>
              <Textarea
                rows={3}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Batch expiry dates, damaged carton count, or pickup driver details..."
              />
            </div>

            {!validation.valid && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 space-y-1">
                {validation.errors.map((err, i) => (
                  <p key={i}>{err}</p>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 border border-slate-200 rounded-xl p-5 bg-slate-50/70 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Purchase Return Summary</h3>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Supplier</span>
                <span className="font-semibold text-slate-900">{selectedSupplier.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Source Reference</span>
                <span className="font-mono text-slate-900">
                  {sourceMode === 'PO' ? selectedPo?.poNumber : sourceMode === 'GRN' ? selectedReceiptEntry?.label : manualRef}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Return Date</span>
                <span className="tabular-nums text-slate-900">{formatDateIndian(returnDate)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Total Return Quantity</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900">{validation.totalQuantity} units</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2">
                <span className="font-semibold text-slate-800">Estimated Return Value</span>
                <span className="font-mono font-bold text-base tabular-nums text-slate-900">
                  {formatInvoiceCurrency(validation.totalReturnValue)}
                </span>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-3 max-h-40 overflow-y-auto space-y-1.5">
              {selectedItemsForReturn.map((item) => (
                <div key={item.productId} className="flex justify-between text-xs">
                  <span className="text-slate-700 truncate pr-2">
                    {item.productName} × {item.returnQty} {item.uom}
                  </span>
                  <span className="font-mono tabular-nums text-slate-900 shrink-0">
                    {formatInvoiceCurrency(item.lineTotal)}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex justify-between gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setStep(3)} className="gap-1.5 whitespace-nowrap shrink-0">
                <ArrowLeft className="w-4 h-4" /> Edit Items
              </Button>
              <Button
                type="button"
                disabled={!validation.valid || isSubmitting}
                onClick={() => setConfirmOpen(true)}
                className="bg-slate-900 hover:bg-slate-800 text-white gap-2 whitespace-nowrap shrink-0"
              >
                <PackageCheck className="w-4 h-4" /> Review & Submit Return
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Final Confirmation Dialog */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="max-w-md bg-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-900">
              <CheckCircle2 className="w-5 h-5 text-slate-900" />
              Confirm Supplier Purchase Return
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600">
              This will generate a unique Purchase Return ID, deduct {validation.totalQuantity} unit(s) from Main Store stock, and record RETURN_TO_VENDOR ledger entries. Historical PO/GRN totals remain intact.
            </DialogDescription>
          </DialogHeader>

          <div className="border border-slate-200 rounded-lg p-3.5 bg-slate-50 text-xs space-y-1.5">
            <div className="flex justify-between">
              <span className="text-slate-500">Supplier:</span>
              <span className="font-semibold text-slate-900">{selectedSupplier?.name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Items / Units:</span>
              <span className="font-mono tabular-nums text-slate-900">
                {selectedItemsForReturn.length} item(s) / {validation.totalQuantity} units
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Return Value:</span>
              <span className="font-mono font-bold tabular-nums text-slate-900">
                {formatInvoiceCurrency(validation.totalReturnValue)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Reason:</span>
              <span className="text-slate-900">{reasonCategory}</span>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmOpen(false)} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleConfirmSubmit}
              disabled={isSubmitting}
              className="bg-slate-900 hover:bg-slate-800 text-white"
            >
              {isSubmitting ? 'Processing Return...' : 'Confirm & Deduct Stock'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
