import React, { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { Printer, Download, FileText } from 'lucide-react';
import { Shop } from '@/types';
import { UnifiedReturnHistoryEntry } from '@/utils/returns';
import { formatDateIndian } from '@/utils/dateFormatter';
import { formatInvoiceCurrency } from '@/utils/posInvoicePdf';
import { toast } from 'sonner';

interface ReturnNoteModalProps {
  entry: UnifiedReturnHistoryEntry | null;
  shop?: Shop | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ReturnNoteModal({ entry, shop, open, onOpenChange }: ReturnNoteModalProps) {
  const [downloading, setDownloading] = useState(false);

  if (!entry) return null;

  const isPurchase = entry.returnType === 'PURCHASE_RETURN';
  const rtv = entry.rawPurchaseReturn;
  const sr = entry.rawSalesReturn;

  const lineItems = isPurchase
    ? (rtv?.items && rtv.items.length > 0
        ? rtv.items.map((item) => ({
            name: item.productName,
            sku: item.sku || '-',
            uom: item.uom || 'unit',
            qty: item.returnQty,
            unitPrice: item.purchasePrice,
            lineTotal: item.lineTotal,
            note: rtv.reasonCategory || rtv.reason
          }))
        : [
            {
              name: rtv?.productName || 'Item',
              sku: rtv?.sku || '-',
              uom: 'unit',
              qty: rtv?.quantity || 0,
              unitPrice: entry.totalQuantity > 0 ? entry.returnValue / entry.totalQuantity : 0,
              lineTotal: entry.returnValue,
              note: rtv?.reason || ''
            }
          ])
    : (sr?.returnedItems || []).map((item) => ({
        name: item.productName,
        sku: item.sku || '-',
        uom: item.uom || 'unit',
        qty: item.quantity,
        unitPrice: item.unitPrice,
        lineTotal: item.refundAmount,
        note: item.condition
      }));

  const handleDownloadPdf = async () => {
    setDownloading(true);
    try {
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable')
      ]);
      const doc = new jsPDF();
      const title = isPurchase ? 'PURCHASE RETURN / DEBIT NOTE' : 'SALES RETURN / CREDIT NOTE';

      doc.setFontSize(16);
      doc.setFont('helvetica', 'bold');
      doc.text(shop?.shopName || 'Kirana Store', 14, 18);
      doc.setFontSize(11);
      doc.setFont('helvetica', 'normal');
      doc.text(title, 14, 26);

      doc.setFontSize(9);
      doc.text(`Return ID: ${entry.returnNumber}`, 14, 35);
      doc.text(`Date: ${formatDateIndian(entry.date, true)}`, 14, 41);
      doc.text(`${isPurchase ? 'Supplier' : 'Customer'}: ${entry.partyName}`, 14, 47);
      doc.text(`Reference: ${entry.referenceLabel}`, 14, 53);
      doc.text(`Status: ${entry.status}${entry.refundStatus ? ` (${entry.refundStatus})` : ''}`, 120, 35);
      doc.text(`Reason: ${entry.reason || '-'}`, 120, 41, { maxWidth: 75 });

      autoTable(doc, {
        startY: 62,
        head: [['#', 'Product', 'SKU', 'Qty', 'Unit Rate', 'Total', 'Condition / Note']],
        body: lineItems.map((li, idx) => [
          String(idx + 1),
          li.name,
          li.sku,
          `${li.qty} ${li.uom}`,
          formatInvoiceCurrency(li.unitPrice, { asciiFallback: true }),
          formatInvoiceCurrency(li.lineTotal, { asciiFallback: true }),
          li.note
        ]),
        styles: { fontSize: 8.5 },
        headStyles: { fillColor: [15, 23, 42] }
      });

      const finalY = (doc as any).lastAutoTable?.finalY || 120;
      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      doc.text(`Total Quantity: ${entry.totalQuantity}`, 14, finalY + 12);
      doc.text(
        `Total Return Value: ${formatInvoiceCurrency(entry.returnValue, { asciiFallback: true })}`,
        120,
        finalY + 12
      );
      if (entry.remarks) {
        doc.setFontSize(9);
        doc.setFont('helvetica', 'normal');
        doc.text(`Remarks: ${entry.remarks}`, 14, finalY + 20, { maxWidth: 180 });
      }

      doc.save(`${entry.returnNumber}.pdf`);
      toast.success(`Downloaded ${entry.returnNumber}.pdf`);
    } catch (err) {
      console.error('Return note PDF export failed:', err);
      toast.error('Could not generate PDF return note.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto bg-white">
        <DialogHeader className="border-b border-slate-200 pb-4">
          <div className="flex flex-wrap items-start justify-between gap-4 pr-6">
            <div>
              <p className="text-xs font-medium text-slate-500">
                {isPurchase ? 'Purchase Return Note' : 'Sales Return Note'} · {entry.referenceLabel}
              </p>
              <DialogTitle className="text-xl font-bold text-slate-900 mt-1 flex items-center gap-2 font-mono tabular-nums">
                <FileText className="w-5 h-5 text-slate-600" />
                {entry.returnNumber}
              </DialogTitle>
            </div>
            <div className="text-right">
              <span className="text-xs font-semibold text-slate-700">
                {entry.status}
                {entry.refundStatus ? ` · ${entry.refundStatus.replace(/_/g, ' ')}` : ''}
              </span>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {formatDateIndian(entry.date, true)}
              </p>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-5 py-2">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border border-slate-200 rounded-lg p-4 bg-slate-50/70 text-sm">
            <div>
              <p className="text-xs text-slate-500">{isPurchase ? 'Supplier' : 'Customer'}</p>
              <p className="font-semibold text-slate-900 mt-0.5">{entry.partyName}</p>
              {sr?.customerMobile && <p className="text-xs text-slate-500 tabular-nums">{sr.customerMobile}</p>}
            </div>
            <div>
              <p className="text-xs text-slate-500">Source Reference</p>
              <p className="font-medium text-slate-900 mt-0.5">{entry.referenceLabel}</p>
              <p className="text-xs text-slate-500">
                {isPurchase ? 'Stock deducted from Main Store' : sr?.condition === 'RESELLABLE' ? 'Restocked to Main Store' : 'Non-resellable (Not restocked)'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Processed By</p>
              <p className="font-medium text-slate-900 mt-0.5">
                {(isPurchase ? rtv?.createdByName || rtv?.approvedByName : sr?.processedBy) || 'Staff'}
              </p>
              {sr?.refundMode && <p className="text-xs text-slate-500">Settlement: {sr.refundMode}</p>}
            </div>
          </div>

          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>SKU</TableHead>
                  <TableHead className="text-right">Qty Returned</TableHead>
                  <TableHead className="text-right">Rate</TableHead>
                  <TableHead className="text-right">Value</TableHead>
                  <TableHead>Disposition / Reason</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lineItems.map((item, idx) => (
                  <TableRow key={`${item.sku}-${idx}`}>
                    <TableCell className="font-medium text-slate-900 text-sm">{item.name}</TableCell>
                    <TableCell className="font-mono text-xs text-slate-500">{item.sku}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums text-sm">
                      {item.qty} {item.uom}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums text-sm">
                      {formatInvoiceCurrency(item.unitPrice)}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums font-semibold text-slate-900 text-sm">
                      {formatInvoiceCurrency(item.lineTotal)}
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">{item.note}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-slate-200 pt-4">
            <div className="space-y-1 text-xs text-slate-600">
              <p>
                <span className="font-semibold text-slate-800">Reason:</span> {entry.reason || '-'}
              </p>
              {entry.remarks && (
                <p>
                  <span className="font-semibold text-slate-800">Remarks:</span> {entry.remarks}
                </p>
              )}
            </div>
            <div className="text-right shrink-0">
              <p className="text-xs text-slate-500 tabular-nums">
                Total Units: <span className="font-semibold text-slate-900">{entry.totalQuantity}</span>
              </p>
              <p className="text-lg font-bold text-slate-900 font-mono tabular-nums">
                {formatInvoiceCurrency(entry.returnValue)}
              </p>
            </div>
          </div>
        </div>

        <DialogFooter className="border-t border-slate-200 pt-4 gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => window.print()}
            className="gap-2 whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" /> Print Return Note
          </Button>
          <Button
            type="button"
            onClick={handleDownloadPdf}
            disabled={downloading}
            className="bg-slate-900 hover:bg-slate-800 text-white gap-2 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            {downloading ? 'Generating PDF...' : 'Download PDF Note'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
