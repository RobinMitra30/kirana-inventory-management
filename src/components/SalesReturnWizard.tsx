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
  Receipt,
  Search
} from 'lucide-react';
import { toast } from 'sonner';
import { Product, SalesInvoice, SalesReturn } from '@/types';
import { SalesBillingService } from '@/services/store';
import { filterTenantScoped, resolveProductIdentity } from '@/utils/inventory';
import {
  getEligibleSalesReturnItems,
  SALES_RETURN_REASONS,
  validateSalesReturnSubmission
} from '@/utils/returns';
import { formatDateIndian } from '@/utils/dateFormatter';
import { formatInvoiceCurrency } from '@/utils/posInvoicePdf';
import { roundMoney } from '@/utils/paymentUtils';

interface SalesReturnWizardProps {
  shopId: string;
  user: any;
  invoices: SalesInvoice[];
  products: Product[];
  existingSalesReturns: SalesReturn[];
  onComplete: (created: SalesReturn) => void;
  onCancel?: () => void;
}

function makeIdempotencyKey() {
  return `sr_ret_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function SalesReturnWizard({
  shopId,
  user,
  invoices,
  products,
  existingSalesReturns,
  onComplete,
  onCancel
}: SalesReturnWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [sourceMode, setSourceMode] = useState<'INVOICE' | 'MANUAL'>('INVOICE');
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');

  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [manualProductSearch, setManualProductSearch] = useState('');

  const [qtyByProduct, setQtyByProduct] = useState<Record<string, string>>({});
  const [conditionByProduct, setConditionByProduct] = useState<Record<string, 'RESELLABLE' | 'DAMAGED' | 'OTHER'>>({});
  const [manualRateByProduct, setManualRateByProduct] = useState<Record<string, string>>({});

  const [reasonCategory, setReasonCategory] = useState<string>(SALES_RETURN_REASONS[0]);
  const [returnDate, setReturnDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [refundStatus, setRefundStatus] = useState<'REFUNDED' | 'CREDIT_NOTE' | 'ADJUSTED' | 'PENDING'>('REFUNDED');
  const [refundMode, setRefundMode] = useState<'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'Credit Note' | 'None'>('Cash');
  const [remarks, setRemarks] = useState('');

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(makeIdempotencyKey);

  const eligibleInvoices = useMemo(() => {
    const scoped = filterTenantScoped(invoices as any[], shopId) as SalesInvoice[];
    return scoped
      .filter((inv) => inv.invoiceStatus !== 'CANCELLED')
      .sort((a, b) => new Date(b.invoiceDate || b.createdAt || 0).getTime() - new Date(a.invoiceDate || a.createdAt || 0).getTime());
  }, [invoices, shopId]);

  const filteredInvoices = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    if (!q) return eligibleInvoices.slice(0, 40);
    return eligibleInvoices
      .filter(
        (inv) =>
          (inv.invoiceNumber || '').toLowerCase().includes(q) ||
          (inv.customerName || '').toLowerCase().includes(q) ||
          (inv.customerMobile || '').toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [eligibleInvoices, invoiceSearch]);

  const selectedInvoice = eligibleInvoices.find((i) => i.id === selectedInvoiceId) || null;

  const eligibleLines = useMemo(() => {
    if (sourceMode === 'MANUAL') {
      const q = manualProductSearch.trim().toLowerCase();
      const scopedProducts = filterTenantScoped(products as any[], shopId) as Product[];
      return scopedProducts
        .filter((p) => !q || p.name.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q))
        .slice(0, 40)
        .map((p) => {
          const identity = resolveProductIdentity(p.id, [p]);
          const defaultPrice = roundMoney(Number(p.sellingPrice ?? p.unitPrice ?? identity.unitPrice ?? 0));
          const customRate = manualRateByProduct[p.id] !== undefined ? Number(manualRateByProduct[p.id]) : undefined;
          return {
            productId: p.id,
            productName: identity.productName,
            sku: identity.sku,
            uom: identity.uom,
            soldQty: 0,
            previouslyReturnedQty: 0,
            availableReturnQty: 999999,
            unitRefundPrice: customRate !== undefined && Number.isFinite(customRate) ? roundMoney(customRate) : defaultPrice,
            gstPercent: Number(p.gstPercent ?? 0)
          };
        });
    }

    if (!selectedInvoice) return [];
    return getEligibleSalesReturnItems({
      invoice: selectedInvoice,
      existingSalesReturns,
      products
    });
  }, [sourceMode, selectedInvoice, existingSalesReturns, products, manualProductSearch, manualRateByProduct, shopId]);

  const rowsWithQuantities = useMemo(() => {
    return eligibleLines.map((line) => {
      const raw = qtyByProduct[line.productId] ?? '';
      const parsed = raw === '' ? 0 : Number(raw);
      const quantity = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
      const condition = conditionByProduct[line.productId] || 'RESELLABLE';
      const refundAmount = roundMoney(quantity * line.unitRefundPrice);
      const exceedsAvailable = sourceMode === 'INVOICE' && quantity > line.availableReturnQty;
      return {
        ...line,
        rawInput: raw,
        quantity,
        condition,
        unitPrice: line.unitRefundPrice,
        refundAmount,
        exceedsAvailable
      };
    });
  }, [eligibleLines, qtyByProduct, conditionByProduct, sourceMode]);

  const selectedItems = rowsWithQuantities.filter((r) => r.quantity > 0);
  const effectiveCustomerName = sourceMode === 'INVOICE' ? (selectedInvoice?.customerName || customerName || 'Walk-in Customer') : customerName;
  const effectiveCustomerMobile = sourceMode === 'INVOICE' ? (selectedInvoice?.customerMobile || customerMobile) : customerMobile;
  const combinedReason = remarks.trim() ? `${reasonCategory}: ${remarks.trim()}` : reasonCategory;

  const validation = useMemo(
    () =>
      validateSalesReturnSubmission({
        shopId,
        sourceType: sourceMode,
        invoice: selectedInvoice,
        customerName: effectiveCustomerName,
        reason: combinedReason,
        items: selectedItems
      }),
    [shopId, sourceMode, selectedInvoice, effectiveCustomerName, combinedReason, selectedItems]
  );

  const resellableUnits = selectedItems.filter((i) => i.condition === 'RESELLABLE').reduce((s, i) => s + i.quantity, 0);
  const nonResellableUnits = selectedItems.filter((i) => i.condition !== 'RESELLABLE').reduce((s, i) => s + i.quantity, 0);

  const handleSelectInvoice = (inv: SalesInvoice) => {
    setSelectedInvoiceId(inv.id);
    setCustomerName(inv.customerName || 'Walk-in Customer');
    setCustomerMobile(inv.customerMobile || '');
    setQtyByProduct({});
    setConditionByProduct({});
    setIdempotencyKey(makeIdempotencyKey());
  };

  const handleConfirmSubmit = async () => {
    if (!validation.valid) {
      toast.error(validation.errors[0] || 'Please fix validation errors before submitting.');
      return;
    }

    setIsSubmitting(true);
    try {
      const overallCondition: 'RESELLABLE' | 'DAMAGED' | 'OTHER' =
        resellableUnits > 0 ? 'RESELLABLE' : selectedItems[0]?.condition || 'DAMAGED';

      const created = await SalesBillingService.processReturn(
        {
          shopId,
          sourceType: sourceMode,
          invoiceId: sourceMode === 'INVOICE' && selectedInvoice ? selectedInvoice.id : '',
          invoiceNumber: sourceMode === 'INVOICE' && selectedInvoice ? selectedInvoice.invoiceNumber : '',
          customerName: effectiveCustomerName.trim(),
          customerMobile: effectiveCustomerMobile.trim(),
          returnDate: new Date(returnDate).toISOString(),
          reason: combinedReason,
          reasonCategory,
          remarks: remarks.trim(),
          condition: overallCondition,
          refundStatus,
          refundMode,
          idempotencyKey,
          returnedItems: selectedItems.map((i) => ({
            productId: i.productId,
            productName: i.productName,
            sku: i.sku,
            uom: i.uom,
            soldQuantity: sourceMode === 'INVOICE' ? i.soldQty : undefined,
            previouslyReturnedQuantity: sourceMode === 'INVOICE' ? i.previouslyReturnedQty : undefined,
            availableReturnQuantity: sourceMode === 'INVOICE' ? i.availableReturnQty : undefined,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            refundAmount: i.refundAmount,
            condition: i.condition
          })),
          totalRefundAmount: validation.totalRefundAmount,
          processedBy: user?.name || user?.email || 'Staff',
          processedByUid: user?.uid || 'system'
        },
        user
      );

      setConfirmOpen(false);
      toast.success(`Sales Return ${created.returnNumber} recorded.${resellableUnits > 0 ? ' Resellable items restocked to Main Store.' : ''}`);
      onComplete(created);
    } catch (err: any) {
      console.error('Sales Return failed:', err);
      toast.error(err?.message || 'Failed to process sales return.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Create Sales Return (Goods Returned by Customer)</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Resellable returns restock Main Store via RETURN_IN; damaged returns are logged for audit without inflating sellable stock.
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
          { num: 1, label: '01. Invoice / Source' },
          { num: 2, label: '02. Customer Info' },
          { num: 3, label: '03. Returned Items' },
          { num: 4, label: '04. Refund & Confirm' }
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

      {/* STEP 1: Select Sales Invoice or Manual Return */}
      {step === 1 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <Label className="text-sm font-semibold text-slate-900">Step 1: Select Original Sales Transaction</Label>
              <p className="text-xs text-slate-500">
                Choose a finalized invoice to automatically load sold items and enforce return quantity limits.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['INVOICE', 'MANUAL'] as const).map((mode) => (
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
                  {mode === 'INVOICE' ? 'By Sales Invoice' : 'Manual Return'}
                </button>
              ))}
            </div>
          </div>

          {sourceMode === 'INVOICE' ? (
            <>
              <div className="relative max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <Input
                  value={invoiceSearch}
                  onChange={(e) => setInvoiceSearch(e.target.value)}
                  placeholder="Search by invoice #, customer name, or mobile..."
                  className="pl-9 h-9"
                />
              </div>

              {filteredInvoices.length === 0 ? (
                <div className="border border-dashed border-slate-300 rounded-lg p-8 text-center space-y-2">
                  <Receipt className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-sm font-semibold text-slate-800">No finalized sales invoices matched</p>
                  <p className="text-xs text-slate-500">
                    If the sale happened offline or before POS billing, switch to "Manual Return" above.
                  </p>
                  <Button type="button" variant="outline" size="sm" onClick={() => setSourceMode('MANUAL')}>
                    Switch to Controlled Manual Return
                  </Button>
                </div>
              ) : (
                <div className="border border-slate-200 rounded-lg overflow-hidden max-h-80 overflow-y-auto">
                  <Table>
                    <TableHeader className="bg-slate-50 sticky top-0">
                      <TableRow>
                        <TableHead>Invoice #</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Customer</TableHead>
                        <TableHead>Items</TableHead>
                        <TableHead className="text-right">Grand Total</TableHead>
                        <TableHead className="text-right">Select</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredInvoices.map((inv) => {
                        const isChosen = selectedInvoiceId === inv.id;
                        return (
                          <TableRow key={inv.id} className={isChosen ? 'bg-slate-50' : ''}>
                            <TableCell className="font-mono font-semibold text-xs text-slate-900">{inv.invoiceNumber}</TableCell>
                            <TableCell className="text-xs text-slate-600 tabular-nums">
                              {formatDateIndian(inv.invoiceDate || inv.createdAt)}
                            </TableCell>
                            <TableCell className="text-xs text-slate-800">
                              {inv.customerName || 'Walk-in Customer'}
                              {inv.customerMobile ? ` (${inv.customerMobile})` : ''}
                            </TableCell>
                            <TableCell className="text-xs text-slate-600 tabular-nums">{inv.lineItems?.length || 0} item(s)</TableCell>
                            <TableCell className="text-right font-mono tabular-nums text-xs">
                              {formatInvoiceCurrency(inv.grandTotal)}
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                type="button"
                                size="sm"
                                variant={isChosen ? 'default' : 'outline'}
                                onClick={() => handleSelectInvoice(inv)}
                                className="h-7 text-xs whitespace-nowrap"
                              >
                                {isChosen ? 'Selected' : 'Select Invoice'}
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </>
          ) : (
            <div className="border border-amber-200 bg-amber-50/70 rounded-lg p-4 text-xs text-amber-900 flex gap-2.5 items-start">
              <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Controlled Manual Sales Return</p>
                <p>Use this only when the original POS invoice is unavailable. You will specify the customer, products, and return disposition directly.</p>
              </div>
            </div>
          )}

          <div className="flex justify-end pt-2 border-t border-slate-100">
            <Button
              type="button"
              onClick={() => setStep(2)}
              disabled={sourceMode === 'INVOICE' && !selectedInvoiceId}
              className="bg-slate-900 hover:bg-slate-800 text-white gap-2 whitespace-nowrap shrink-0"
            >
              Continue to Customer Identification <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      {/* STEP 2: Identify Customer */}
      {step === 2 && (
        <div className="space-y-4 max-w-xl">
          <div>
            <Label className="text-sm font-semibold text-slate-900">Step 2: Identify Customer</Label>
            <p className="text-xs text-slate-500">
              {sourceMode === 'INVOICE'
                ? `Auto-filled from Invoice ${selectedInvoice?.invoiceNumber}. Update contact details if needed.`
                : 'Enter the returning customer name and mobile number.'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Customer Name *</Label>
              <Input
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="e.g. Rajesh Sharma or Walk-in Customer"
                className="h-9"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Customer Mobile</Label>
              <Input
                value={customerMobile}
                onChange={(e) => setCustomerMobile(e.target.value)}
                placeholder="10-digit mobile (optional)"
                className="h-9 font-mono"
              />
            </div>
          </div>

          <div className="flex justify-between pt-4 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setStep(1)} className="gap-1.5 whitespace-nowrap shrink-0">
              <ArrowLeft className="w-4 h-4" /> Back
            </Button>
            <Button
              type="button"
              onClick={() => setStep(3)}
              disabled={!customerName.trim()}
              className="bg-slate-900 hover:bg-slate-800 text-white gap-2 whitespace-nowrap shrink-0"
            >
              Select Returned Products <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      {/* STEP 3: Select Returned Products, Quantities & Condition */}
      {step === 3 && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <Label className="text-sm font-semibold text-slate-900">
                Step 3: Select Products & Return Condition ({sourceMode === 'INVOICE' ? selectedInvoice?.invoiceNumber : 'Manual Return'})
              </Label>
              <p className="text-xs text-slate-500">
                Choose Resellable to add items back to Main Store stock, or Damaged / Other to log without restocking.
              </p>
            </div>
            {sourceMode === 'MANUAL' && (
              <Input
                value={manualProductSearch}
                onChange={(e) => setManualProductSearch(e.target.value)}
                placeholder="Search products by name or SKU..."
                className="sm:w-64 h-9"
              />
            )}
          </div>

          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>SKU</TableHead>
                  {sourceMode === 'INVOICE' && <TableHead className="text-right">Sold</TableHead>}
                  {sourceMode === 'INVOICE' && <TableHead className="text-right">Prev. Returned</TableHead>}
                  {sourceMode === 'INVOICE' && <TableHead className="text-right">Eligible Qty</TableHead>}
                  <TableHead className="text-right">Unit Refund</TableHead>
                  <TableHead className="w-36 text-right">Return Qty</TableHead>
                  <TableHead className="w-44">Condition</TableHead>
                  <TableHead className="text-right">Refund Value</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rowsWithQuantities.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={sourceMode === 'INVOICE' ? 9 : 6} className="py-8 text-center text-xs text-slate-500">
                      No products available.
                    </TableCell>
                  </TableRow>
                ) : (
                  rowsWithQuantities.map((row) => (
                    <TableRow key={row.productId} className={row.exceedsAvailable ? 'bg-red-50/70' : ''}>
                      <TableCell className="text-xs font-medium text-slate-900">{row.productName}</TableCell>
                      <TableCell className="font-mono text-xs text-slate-500">{row.sku || '-'}</TableCell>
                      {sourceMode === 'INVOICE' && (
                        <TableCell className="text-right font-mono tabular-nums text-xs">{row.soldQty}</TableCell>
                      )}
                      {sourceMode === 'INVOICE' && (
                        <TableCell className="text-right font-mono tabular-nums text-xs text-slate-500">{row.previouslyReturnedQty}</TableCell>
                      )}
                      {sourceMode === 'INVOICE' && (
                        <TableCell className="text-right font-mono tabular-nums text-xs font-semibold text-slate-900">
                          {row.availableReturnQty}
                        </TableCell>
                      )}
                      <TableCell className="text-right font-mono tabular-nums text-xs">
                        {sourceMode === 'MANUAL' ? (
                          <Input
                            type="number"
                            min={0}
                            step="0.01"
                            value={manualRateByProduct[row.productId] ?? String(row.unitRefundPrice)}
                            onChange={(e) =>
                              setManualRateByProduct((prev) => ({ ...prev, [row.productId]: e.target.value }))
                            }
                            className="w-24 h-8 text-right font-mono ml-auto"
                          />
                        ) : (
                          formatInvoiceCurrency(row.unitRefundPrice)
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Input
                            type="number"
                            min={0}
                            max={sourceMode === 'INVOICE' ? row.availableReturnQty : undefined}
                            step="any"
                            placeholder="0"
                            disabled={sourceMode === 'INVOICE' && row.availableReturnQty <= 0}
                            value={row.rawInput}
                            onChange={(e) =>
                              setQtyByProduct((prev) => ({ ...prev, [row.productId]: e.target.value }))
                            }
                            className="w-20 h-8 text-right font-mono"
                          />
                          {sourceMode === 'INVOICE' && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={row.availableReturnQty <= 0}
                              onClick={() =>
                                setQtyByProduct((prev) => ({ ...prev, [row.productId]: String(row.availableReturnQty) }))
                              }
                              className="h-8 px-2 text-[11px]"
                            >
                              All
                            </Button>
                          )}
                        </div>
                        {row.exceedsAvailable && (
                          <p className="text-[11px] text-red-600 mt-0.5">
                            Max eligible: {row.availableReturnQty}
                          </p>
                        )}
                      </TableCell>
                      <TableCell>
                        <Select
                          value={row.condition}
                          onValueChange={(val: any) =>
                            setConditionByProduct((prev) => ({ ...prev, [row.productId]: val }))
                          }
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="RESELLABLE">Resellable (Restock)</SelectItem>
                            <SelectItem value="DAMAGED">Damaged (No Restock)</SelectItem>
                            <SelectItem value="OTHER">Other (No Restock)</SelectItem>
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-xs font-semibold text-slate-900">
                        {formatInvoiceCurrency(row.refundAmount)}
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
                Selected: <span className="font-semibold text-slate-900">{selectedItems.length} item(s)</span> ·{' '}
                <span className="font-semibold text-slate-900">{validation.totalQuantity} units</span> · Refund{' '}
                <span className="font-mono font-bold text-slate-900">{formatInvoiceCurrency(validation.totalRefundAmount)}</span>
              </div>
              <Button
                type="button"
                onClick={() => setStep(4)}
                disabled={selectedItems.length === 0 || rowsWithQuantities.some((r) => r.exceedsAvailable)}
                className="bg-slate-900 hover:bg-slate-800 text-white gap-2 whitespace-nowrap shrink-0"
              >
                Refund Details & Confirm <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 4: Reason, Refund Status & Confirmation */}
      {step === 4 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Return Reason *</Label>
                <Select value={reasonCategory} onValueChange={setReasonCategory}>
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SALES_RETURN_REASONS.map((r) => (
                      <SelectItem key={r} value={r}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Return Date *</Label>
                <Input type="date" value={returnDate} onChange={(e) => setReturnDate(e.target.value)} className="h-9" />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Refund / Credit Status</Label>
                <Select value={refundStatus} onValueChange={(v: any) => setRefundStatus(v)}>
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="REFUNDED">Refunded to Customer</SelectItem>
                    <SelectItem value="CREDIT_NOTE">Store Credit Issued</SelectItem>
                    <SelectItem value="ADJUSTED">Adjusted Against Credit Balance</SelectItem>
                    <SelectItem value="PENDING">Refund Pending</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700">Refund Mode</Label>
                <Select value={refundMode} onValueChange={(v: any) => setRefundMode(v)}>
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Cash">Cash</SelectItem>
                    <SelectItem value="UPI">UPI</SelectItem>
                    <SelectItem value="Card">Card</SelectItem>
                    <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                    <SelectItem value="Credit Note">Credit Note</SelectItem>
                    <SelectItem value="None">None</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Remarks / Notes</Label>
              <Textarea
                rows={3}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Additional notes about item inspection or refund settlement..."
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
            <h3 className="text-sm font-bold text-slate-900">Sales Return Summary</h3>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Customer</span>
                <span className="font-semibold text-slate-900">{effectiveCustomerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Transaction Ref</span>
                <span className="font-mono text-slate-900">
                  {sourceMode === 'INVOICE' ? selectedInvoice?.invoiceNumber : 'Manual Return'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Resellable (Restock)</span>
                <span className="font-mono tabular-nums text-emerald-700 font-semibold">+{resellableUnits} units</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Damaged / Non-Restock</span>
                <span className="font-mono tabular-nums text-slate-700">{nonResellableUnits} units</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2">
                <span className="font-semibold text-slate-800">Total Refund / Credit Value</span>
                <span className="font-mono font-bold text-base tabular-nums text-slate-900">
                  {formatInvoiceCurrency(validation.totalRefundAmount)}
                </span>
              </div>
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
              Confirm Customer Sales Return
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600">
              Generates a unique Sales Return ID, updates sellable Main Store inventory for resellable units, and writes movement ledger entries atomically. Original invoice history remains unchanged.
            </DialogDescription>
          </DialogHeader>

          <div className="border border-slate-200 rounded-lg p-3.5 bg-slate-50 text-xs space-y-1.5">
            <div className="flex justify-between">
              <span className="text-slate-500">Customer:</span>
              <span className="font-semibold text-slate-900">{effectiveCustomerName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Restock to Main Store:</span>
              <span className="font-mono tabular-nums text-emerald-700 font-semibold">+{resellableUnits} units</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Total Refund Value:</span>
              <span className="font-mono font-bold tabular-nums text-slate-900">
                {formatInvoiceCurrency(validation.totalRefundAmount)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Refund Status:</span>
              <span className="text-slate-900">{refundStatus.replace(/_/g, ' ')} ({refundMode})</span>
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
              {isSubmitting ? 'Processing Return...' : 'Confirm & Complete Return'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
