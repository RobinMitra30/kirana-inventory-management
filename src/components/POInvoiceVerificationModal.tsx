import React, { useEffect, useMemo, useState } from 'react';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle 
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { 
  FileText, 
  Image as ImageIcon, 
  ExternalLink, 
  Download, 
  ZoomIn, 
  ZoomOut, 
  RotateCcw, 
  CheckCircle2, 
  AlertTriangle, 
  Store, 
  Building2, 
  Calendar,
  X,
  FileCheck
} from 'lucide-react';
import { POInvoiceAttachment, PurchaseOrder, Product, Vendor, Project } from '@/types';
import { cn } from '@/lib/utils';
import { formatDateIndian } from '@/utils/dateFormatter';
import { toast } from 'sonner';
import {
  createBlobFromValidatedDataUrl,
  sanitizeAttachmentFileName,
  validateInvoiceAttachmentUrl
} from '@/utils/safeInvoiceUrl';

interface POInvoiceVerificationModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice: POInvoiceAttachment | null;
  po: PurchaseOrder | null;
  products?: Product[];
  vendors?: Vendor[];
  projects?: Project[];
  temporaryPoData?: {
    poNumber?: string;
    totalAmount: number;
    baseAmount?: number;
    gstAmount?: number;
    vendorName?: string;
    projectName?: string;
    items?: Array<{
      productId: string;
      productName?: string;
      quantityOrdered: number;
      unitPrice: number;
      lineTotal?: number;
      brand?: string;
    }>;
  };
}

export function POInvoiceVerificationModal({
  isOpen,
  onClose,
  invoice,
  po,
  products = [],
  vendors = [],
  projects = [],
  temporaryPoData
}: POInvoiceVerificationModalProps) {
  const [zoomLevel, setZoomLevel] = useState(1);
  const [blobPreviewUrl, setBlobPreviewUrl] = useState<string | null>(null);

  const urlValidation = useMemo(
    () =>
      invoice
        ? validateInvoiceAttachmentUrl(invoice.fileData, invoice.fileType, invoice.fileName)
        : ({ ok: false, reason: 'No attachment provided.' } as const),
    [invoice]
  );

  useEffect(() => {
    if (!isOpen || !urlValidation.ok || urlValidation.kind !== 'data') {
      setBlobPreviewUrl(null);
      return;
    }
    try {
      const blob = createBlobFromValidatedDataUrl(urlValidation);
      const objectUrl = URL.createObjectURL(blob);
      setBlobPreviewUrl(objectUrl);
      return () => {
        URL.revokeObjectURL(objectUrl);
      };
    } catch {
      setBlobPreviewUrl(null);
    }
  }, [isOpen, urlValidation]);

  if (!isOpen || !invoice) return null;

  const safeFileName = sanitizeAttachmentFileName(invoice.fileName, 'vendor-invoice');
  const safeUrl = urlValidation.ok
    ? (urlValidation.kind === 'data' ? blobPreviewUrl : urlValidation.normalizedUrl)
    : null;
  const isPdf = urlValidation.ok ? urlValidation.isPdf : (invoice.fileType.includes('pdf') || safeFileName.toLowerCase().endsWith('.pdf'));

  // Aggregate PO Details either from saved PO or temporary form preview
  const poNumber = po?.poNumber || temporaryPoData?.poNumber || 'New PO (Unsaved)';
  const grandTotal = po ? (po.grandTotal ?? po.totalAmount) : (temporaryPoData?.totalAmount || 0);
  const baseAmount = po ? (po.basePoAmount ?? po.subtotal ?? 0) : (temporaryPoData?.baseAmount || 0);
  const gstAmount = po ? (po.gstAmount ?? 0) : (temporaryPoData?.gstAmount || 0);
  
  const vendorName = temporaryPoData?.vendorName || 
    vendors.find(v => v.id === po?.vendorId)?.name ||
    po?.vendorName ||
    'Specified Vendor';
    
  const projectName = temporaryPoData?.projectName || 
    projects.find(p => p.id === po?.projectId)?.name || 'Assigned Project';

  const invoiceAmount = invoice.invoiceAmount;
  const hasInvoiceAmount = typeof invoiceAmount === 'number' && invoiceAmount > 0;
  const difference = hasInvoiceAmount ? (invoiceAmount - grandTotal) : 0;
  const isExactMatch = hasInvoiceAmount && Math.abs(difference) < 0.01;

  const handleDownload = () => {
    if (!urlValidation.ok || !safeUrl) {
      toast.error(!urlValidation.ok ? urlValidation.reason : 'Attachment preview is not ready.');
      return;
    }
    const link = document.createElement('a');
    link.href = safeUrl;
    link.download = safeFileName;
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleOpenNewTab = () => {
    if (!urlValidation.ok || !safeUrl) {
      toast.error(!urlValidation.ok ? urlValidation.reason : 'Cannot open an invalid or unsafe invoice attachment.');
      return;
    }
    const win = window.open(safeUrl, '_blank', 'noopener,noreferrer');
    if (win) {
      win.opener = null;
    } else {
      toast.error('Pop-up blocked by browser. Use Save File or preview inline.');
    }
  };

  const lineItems = po?.items || temporaryPoData?.items || [];

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-6xl w-[95vw] max-h-[92vh] h-[90vh] flex flex-col p-0 overflow-hidden rounded-2xl bg-slate-900 border-slate-800 text-slate-100">
        
        {/* Modal Top Header Bar */}
        <div className="px-6 py-4 border-b border-slate-800 bg-slate-950 flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-orange-500/10 border border-orange-500/20 flex items-center justify-center text-orange-400">
              <FileCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-white tracking-tight">Invoice & PO Amount Clarification</h2>
                <Badge variant="outline" className="font-mono text-xs border-orange-500/30 text-orange-400 bg-orange-950/30">
                  {poNumber}
                </Badge>
              </div>
              <p className="text-xs text-slate-400">
                Cross-reference vendor invoice document with calculated PO value
              </p>
            </div>
          </div>

          {/* Quick status pill */}
          <div className="flex items-center gap-3">
            {hasInvoiceAmount ? (
              isExactMatch ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-bold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  Amounts Match 100% (₹{grandTotal.toLocaleString()})
                </div>
              ) : (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-400 text-xs font-bold">
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  Discrepancy: {difference > 0 ? `+₹${difference.toLocaleString()} (Invoice higher)` : `-₹${Math.abs(difference).toLocaleString()} (Invoice lower)`}
                </div>
              )
            ) : (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-800 border border-slate-700 text-slate-300 text-xs font-medium">
                <FileText className="w-3.5 h-3.5 text-slate-400" />
                Invoice Attached
              </div>
            )}

            <Button 
              variant="ghost" 
              size="icon" 
              onClick={onClose} 
              className="text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl"
            >
              <X className="w-5 h-5" />
            </Button>
          </div>
        </div>

        {/* Modal Main Content: Split View (Document on left, Comparison on right) */}
        <div className="flex-1 flex flex-col lg:flex-row overflow-hidden bg-slate-900">
          
          {/* LEFT PANE: Document Previewer */}
          <div className="flex-1 flex flex-col bg-slate-950/60 border-b lg:border-b-0 lg:border-r border-slate-800 overflow-hidden relative">
            
            {/* Viewer Controls Toolbar */}
            <div className="px-4 py-2.5 bg-slate-900/90 border-b border-slate-800/80 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 text-xs text-slate-300 truncate max-w-sm">
                {isPdf ? (
                  <FileText className="w-4 h-4 text-rose-400 shrink-0" />
                ) : (
                  <ImageIcon className="w-4 h-4 text-blue-400 shrink-0" />
                )}
                <span className="font-semibold truncate">{safeFileName}</span>
                {invoice.fileSize && (
                  <span className="text-[10px] text-slate-500 shrink-0 font-mono">
                    ({(invoice.fileSize / 1024).toFixed(0)} KB)
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {!isPdf && urlValidation.ok && (
                  <div className="flex items-center gap-1 bg-slate-800/60 rounded-lg p-0.5 border border-slate-700/60 mr-2">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="h-7 w-7 text-slate-300 hover:text-white hover:bg-slate-700" 
                      onClick={() => setZoomLevel(prev => Math.max(0.5, prev - 0.25))}
                      title="Zoom Out"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </Button>
                    <span className="text-[10px] font-mono font-bold text-slate-300 px-1 min-w-[3rem] text-center">
                      {(zoomLevel * 100).toFixed(0)}%
                    </span>
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="h-7 w-7 text-slate-300 hover:text-white hover:bg-slate-700" 
                      onClick={() => setZoomLevel(prev => Math.min(3, prev + 0.25))}
                      title="Zoom In"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </Button>
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="h-7 w-7 text-slate-300 hover:text-white hover:bg-slate-700" 
                      onClick={() => setZoomLevel(1)}
                      title="Reset Zoom"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                )}

                <Button 
                  variant="outline" 
                  size="sm" 
                  onClick={handleOpenNewTab}
                  disabled={!safeUrl}
                  className="h-7 text-xs border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-slate-200 gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Pop Out
                </Button>

                <Button 
                  variant="outline" 
                  size="sm" 
                  onClick={handleDownload}
                  disabled={!safeUrl}
                  className="h-7 text-xs border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-slate-200 gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Save File
                </Button>
              </div>
            </div>

            {/* Viewer Stage Area */}
            <div className="flex-1 overflow-auto p-4 flex items-center justify-center bg-slate-950/40">
              {!urlValidation.ok || !safeUrl ? (
                <div className="max-w-md p-6 rounded-xl border border-rose-500/30 bg-rose-950/20 text-center space-y-2">
                  <AlertTriangle className="w-8 h-8 text-rose-400 mx-auto" />
                  <h3 className="text-sm font-bold text-rose-300">Unsafe or Invalid Attachment Blocked</h3>
                  <p className="text-xs text-slate-400">
                    {!urlValidation.ok ? urlValidation.reason : 'Preparing attachment preview...'}
                  </p>
                </div>
              ) : isPdf ? (
                <div className="w-full h-full flex flex-col rounded-xl overflow-hidden border border-slate-800 bg-slate-900 shadow-2xl">
                  <iframe 
                    src={safeUrl}
                    sandbox="allow-same-origin"
                    className="w-full flex-1 border-0 bg-white"
                    title="Invoice PDF Preview"
                  />
                  <div className="p-2 bg-slate-900 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
                    <span>PDF Document View</span>
                    <button 
                      onClick={handleOpenNewTab} 
                      className="text-orange-400 hover:underline flex items-center gap-1 font-semibold"
                    >
                      Open full PDF in separate window <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="w-full h-full overflow-auto flex items-center justify-center p-2">
                  <div 
                    style={{ transform: `scale(${zoomLevel})`, transformOrigin: 'center center' }} 
                    className="transition-transform duration-200"
                  >
                    <img 
                      src={safeUrl}
                      alt="Vendor Invoice" 
                      className="max-w-full max-h-[72vh] object-contain rounded-xl shadow-2xl border border-slate-700/60 bg-white/5"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* RIGHT PANE: PO Amount Matching & Clarification Details */}
          <div className="w-full lg:w-96 flex flex-col bg-slate-900 shrink-0 overflow-y-auto p-5 space-y-5">
            
            {/* Header Comparison Card */}
            <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4.5 space-y-3.5 shadow-lg">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <span>Financial Clarification Comparison</span>
              </h3>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800/80">
                  <div className="text-[10px] uppercase font-mono tracking-wider text-slate-400 font-semibold mb-1">
                    PO Grand Total
                  </div>
                  <div className="text-lg font-black font-mono text-white">
                    ₹{grandTotal.toLocaleString()}
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono mt-0.5">Calculated in ERP</div>
                </div>

                <div className={cn(
                  "p-3 rounded-xl border",
                  hasInvoiceAmount 
                    ? (isExactMatch ? "bg-emerald-950/30 border-emerald-500/30" : "bg-amber-950/30 border-amber-500/30") 
                    : "bg-slate-900/80 border-slate-800/80"
                )}>
                  <div className="text-[10px] uppercase font-mono tracking-wider text-slate-400 font-semibold mb-1">
                    Invoice Billed
                  </div>
                  <div className={cn(
                    "text-lg font-black font-mono",
                    hasInvoiceAmount ? (isExactMatch ? "text-emerald-400" : "text-amber-400") : "text-slate-400"
                  )}>
                    {hasInvoiceAmount ? `₹${invoiceAmount.toLocaleString()}` : 'Not Specified'}
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                    {invoice.invoiceNumber ? `Bill #${invoice.invoiceNumber}` : 'Vendor Bill'}
                  </div>
                </div>
              </div>

              {/* Status Comparison Banner */}
              {hasInvoiceAmount && (
                <div className={cn(
                  "p-3 rounded-xl border text-xs leading-relaxed",
                  isExactMatch 
                    ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-300" 
                    : "bg-amber-500/10 border-amber-500/25 text-amber-300"
                )}>
                  {isExactMatch ? (
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                      <div>
                        <strong className="font-bold text-emerald-200">100% Amount Match:</strong> The vendor invoice amount strictly equals the PO grand total. Ready for audit and release.
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
                      <div>
                        <strong className="font-bold text-amber-200">Amount Variance Detected:</strong>{' '}
                        Difference of <strong>₹{Math.abs(difference).toLocaleString()}</strong> ({difference > 0 ? 'Invoice exceeds PO' : 'Invoice is below PO'}). Compare line items below.
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* PO Context Info */}
            <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-3">
              <h4 className="text-[11px] uppercase font-bold tracking-wider text-slate-400">Order Context</h4>
              
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between py-1 border-b border-slate-800/80">
                  <span className="text-slate-400 flex items-center gap-1.5">
                    <Store className="w-3.5 h-3.5 text-slate-500" /> Vendor
                  </span>
                  <span className="font-semibold text-slate-200 truncate max-w-[170px]" title={vendorName}>
                    {vendorName}
                  </span>
                </div>

                <div className="flex items-center justify-between py-1 border-b border-slate-800/80">
                  <span className="text-slate-400 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-slate-500" /> Project
                  </span>
                  <span className="font-semibold text-slate-200 truncate max-w-[170px]" title={projectName}>
                    {projectName}
                  </span>
                </div>

                <div className="flex items-center justify-between py-1 border-b border-slate-800/80">
                  <span className="text-slate-400 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-500" /> PO Date
                  </span>
                  <span className="font-mono text-slate-300">
                    {po?.poDate ? formatDateIndian(po.poDate) : 'Current'}
                  </span>
                </div>

                <div className="flex items-center justify-between py-1">
                  <span className="text-slate-400">Uploaded On</span>
                  <span className="font-mono text-slate-400 text-[11px]">
                    {invoice.uploadedAt ? formatDateIndian(invoice.uploadedAt, true) : 'Just now'}
                  </span>
                </div>
              </div>
            </div>

            {/* Financial Breakdown Table */}
            <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-2.5">
              <h4 className="text-[11px] uppercase font-bold tracking-wider text-slate-400">PO Cost Breakdown</h4>
              
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-400">
                  <span>Base Materials Subtotal:</span>
                  <span className="font-mono text-slate-200">₹{baseAmount.toLocaleString()}</span>
                </div>
                {gstAmount > 0 && (
                  <div className="flex justify-between text-slate-400">
                    <span>Applicable GST:</span>
                    <span className="font-mono text-slate-200">+ ₹{gstAmount.toLocaleString()}</span>
                  </div>
                )}
                {po?.discountAmount ? (
                  <div className="flex justify-between text-emerald-400">
                    <span>Discount Applied:</span>
                    <span className="font-mono">- ₹{po.discountAmount.toLocaleString()}</span>
                  </div>
                ) : null}
                {po?.freightAmount ? (
                  <div className="flex justify-between text-slate-400">
                    <span>Freight / Shipping:</span>
                    <span className="font-mono text-slate-200">+ ₹{po.freightAmount.toLocaleString()}</span>
                  </div>
                ) : null}
                {po?.otherCharges ? (
                  <div className="flex justify-between text-slate-400">
                    <span>Other Raw Charges:</span>
                    <span className="font-mono text-slate-200">+ ₹{po.otherCharges.toLocaleString()}</span>
                  </div>
                ) : null}
                <div className="pt-2 border-t border-slate-800 flex justify-between font-bold text-sm text-white">
                  <span>Grand Total PO Value:</span>
                  <span className="font-mono text-orange-400">₹{grandTotal.toLocaleString()}</span>
                </div>
              </div>
            </div>

            {/* Material Items List to cross-check */}
            {lineItems.length > 0 && (
              <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-[11px] uppercase font-bold tracking-wider text-slate-400">Ordered Materials ({lineItems.length})</h4>
                  <span className="text-[10px] text-slate-500 font-mono">Cross-check</span>
                </div>

                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {lineItems.map((item, idx) => {
                    const prodName = (item as any).productName || 
                      products.find(p => p.id === item.productId)?.name || 
                      'Selected Material';
                    const unit = products.find(p => p.id === item.productId)?.uom || (item as any).uom || 'units';
                    const lineVal = item.lineTotal ?? ((item.quantityOrdered || 0) * (item.unitPrice || 0));

                    return (
                      <div key={idx} className="p-2.5 rounded-xl bg-slate-900 border border-slate-800/80 text-xs space-y-1">
                        <div className="flex justify-between items-start gap-2">
                          <span className="font-bold text-slate-200 line-clamp-1">{prodName}</span>
                          <span className="font-mono font-bold text-slate-100 shrink-0">₹{lineVal.toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between items-center text-[10.5px] text-slate-400 font-mono">
                          <span>Qty: {item.quantityOrdered} {unit}</span>
                          <span>@ ₹{item.unitPrice}</span>
                        </div>
                        {item.brand && (
                          <div className="text-[9.5px] text-slate-500">Brand: {item.brand}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Invoice Notes */}
            {invoice.notes && (
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1">
                <span className="text-[10px] uppercase font-bold text-slate-500">Clarification Notes</span>
                <p className="text-slate-300 italic">{invoice.notes}</p>
              </div>
            )}

            <Button 
              onClick={onClose} 
              className="w-full bg-slate-800 hover:bg-slate-700 text-white font-bold h-10 rounded-xl"
            >
              Done Verifying
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
