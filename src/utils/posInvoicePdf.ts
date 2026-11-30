import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { SalesInvoice, Shop } from '@/types';
import { formatDateIndian } from '@/utils/dateFormatter';

export interface ShopInvoiceConfig extends Partial<Shop> {
  name?: string;
  gstin?: string;
  gstNumber?: string;
  termsAndConditions?: string;
  terms?: string;
}

export interface CurrencyFormatOptions {
  asciiFallback?: boolean;
  showPlusSign?: boolean;
}

const UNICODE_FONT_FAMILY = 'DejaVuSans';
const FALLBACK_FONT_FAMILY = 'helvetica';

/**
 * Centralized invoice currency formatter.
 * Guarantees crisp ₹X,XXX.XX formatting without unwanted character spacing or WinAnsi glyph corruption.
 */
export function formatInvoiceCurrency(
  amount: number | undefined | null,
  options: CurrencyFormatOptions = {}
): string {
  const { asciiFallback = false, showPlusSign = false } = options;
  const numeric = Number(amount);
  const safeVal = Number.isFinite(numeric) ? numeric : 0;
  // Normalize -0 to 0
  const normalized = Math.abs(safeVal) < 0.0005 ? 0 : safeVal;
  const absFormatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })
    .format(Math.abs(normalized))
    .replace(/[\u00A0\u2007\u202F]/g, '');

  const prefix = asciiFallback ? 'INR ' : '₹';
  if (normalized < 0) return `-${prefix}${absFormatted}`;
  if (showPlusSign && normalized > 0) return `+${prefix}${absFormatted}`;
  return `${prefix}${absFormatted}`;
}

export interface EmbeddedFontResult {
  fontFamily: typeof UNICODE_FONT_FAMILY | typeof FALLBACK_FONT_FAMILY;
  asciiFallback: boolean;
}

async function registerInvoiceUnicodeFont(doc: jsPDF): Promise<EmbeddedFontResult> {
  try {
    const { DEJAVU_SANS_NORMAL_B64, DEJAVU_SANS_BOLD_B64 } = await import('./invoicePdfFonts');
    if (!DEJAVU_SANS_NORMAL_B64 || !DEJAVU_SANS_BOLD_B64) {
      throw new Error('Embedded font payload unavailable');
    }
    doc.addFileToVFS('DejaVuSans.ttf', DEJAVU_SANS_NORMAL_B64);
    doc.addFont('DejaVuSans.ttf', UNICODE_FONT_FAMILY, 'normal');
    doc.addFileToVFS('DejaVuSans-Bold.ttf', DEJAVU_SANS_BOLD_B64);
    doc.addFont('DejaVuSans-Bold.ttf', UNICODE_FONT_FAMILY, 'bold');
    doc.setFont(UNICODE_FONT_FAMILY, 'normal');
    return { fontFamily: UNICODE_FONT_FAMILY, asciiFallback: false };
  } catch (err) {
    console.warn('[POS Invoice PDF] Unicode font registration failed, falling back to INR ASCII:', err);
    doc.setFont(FALLBACK_FONT_FAMILY, 'normal');
    return { fontFamily: FALLBACK_FONT_FAMILY, asciiFallback: true };
  }
}

export interface BuiltInvoicePdf {
  doc: jsPDF;
  fontFamily: string;
  asciiFallback: boolean;
}

/**
 * Generates an A4 portrait retail POS invoice PDF directly from a SalesInvoice record.
 * Strictly presentation-only: uses exact transaction figures without recalculating totals or taxes.
 */
export async function buildPosInvoicePdfDoc(
  inv: SalesInvoice,
  shop?: ShopInvoiceConfig | null
): Promise<BuiltInvoicePdf> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const { fontFamily, asciiFallback } = await registerInvoiceUnicodeFont(doc);

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2; // 182mm
  const rightEdge = pageWidth - marginX; // 196mm

  const fmt = (val: number | undefined | null, showPlusSign = false) =>
    formatInvoiceCurrency(val, { asciiFallback, showPlusSign });

  const shopName = (shop?.shopName || shop?.name || 'Kirana Store POS').trim();
  const shopAddress = (shop?.address || '').trim();
  const shopPhone = (shop?.phone || '').trim();
  const shopGstin = (shop?.gstin || shop?.gstNumber || '').trim();
  const configuredTerms = (shop?.termsAndConditions || shop?.terms || inv.notes || '').trim();

  const hasTax =
    Number(inv.totalTax || 0) > 0 ||
    Number(inv.cgstAmount || 0) > 0 ||
    Number(inv.sgstAmount || 0) > 0 ||
    Number(inv.igstAmount || 0) > 0;
  const invoiceTitle = hasTax || Boolean(shopGstin) ? 'TAX INVOICE' : 'RETAIL INVOICE';

  // -----------------------------
  // 1. HEADER SECTION
  // -----------------------------
  let leftHeaderY = 16;
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42); // Slate 900
  const shopNameLines = doc.splitTextToSize(shopName, 108);
  doc.text(shopNameLines, marginX, leftHeaderY);
  leftHeaderY += shopNameLines.length * 6;

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105); // Slate 600
  if (shopAddress) {
    const addrLines = doc.splitTextToSize(shopAddress, 108);
    doc.text(addrLines, marginX, leftHeaderY);
    leftHeaderY += addrLines.length * 4;
  }
  if (shopPhone) {
    doc.text(`Phone: ${shopPhone}`, marginX, leftHeaderY);
    leftHeaderY += 4;
  }
  if (shopGstin) {
    doc.setFont(fontFamily, 'bold');
    doc.setTextColor(30, 41, 59);
    doc.text(`GSTIN: ${shopGstin}`, marginX, leftHeaderY);
    leftHeaderY += 4;
  }

  let rightHeaderY = 16;
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(13);
  doc.setTextColor(234, 88, 12); // Orange 600 accent
  doc.text(invoiceTitle, rightEdge, rightHeaderY, { align: 'right' });
  rightHeaderY += 6;

  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Invoice #: ${inv.invoiceNumber}`, rightEdge, rightHeaderY, { align: 'right' });
  rightHeaderY += 4.5;

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Date & Time: ${formatDateIndian(inv.invoiceDate, true)}`, rightEdge, rightHeaderY, {
    align: 'right'
  });
  rightHeaderY += 4.5;

  if (inv.invoiceStatus && inv.invoiceStatus !== 'FINALIZED') {
    doc.setFont(fontFamily, 'bold');
    doc.setTextColor(220, 38, 38);
    doc.text(`Status: ${inv.invoiceStatus}`, rightEdge, rightHeaderY, { align: 'right' });
    rightHeaderY += 4.5;
  }

  const headerBottomY = Math.max(leftHeaderY, rightHeaderY) + 2;
  doc.setDrawColor(203, 213, 225); // Slate 300
  doc.setLineWidth(0.4);
  doc.line(marginX, headerBottomY, rightEdge, headerBottomY);

  // -----------------------------
  // 2. CUSTOMER & PAYMENT DETAILS
  // -----------------------------
  const boxTopY = headerBottomY + 4;
  const colSplitX = marginX + contentWidth * 0.56;
  const leftColWidth = contentWidth * 0.53;
  const rightColWidth = contentWidth * 0.4;

  const custName = (inv.customerName || '').trim() || 'Walk-in Customer';
  const custMobile = (inv.customerMobile || '').trim();
  const custAddress = (inv.customerAddress || '').trim();

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(8.5);
  const custNameLines = doc.splitTextToSize(custName, leftColWidth);
  const custAddrLines = custAddress ? doc.splitTextToSize(custAddress, leftColWidth) : [];

  let leftRowsCount = 1 + custNameLines.length; // label + name
  if (custMobile) leftRowsCount += 1;
  if (custAddrLines.length > 0) leftRowsCount += custAddrLines.length;

  let rightRowsCount = 3; // label + mode + status
  if (inv.cashierName) rightRowsCount += 1;

  const metaBoxHeight = Math.max(leftRowsCount, rightRowsCount) * 4.4 + 6;

  doc.setFillColor(248, 250, 252); // Slate 50
  doc.setDrawColor(226, 232, 240); // Slate 200
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, boxTopY, contentWidth, metaBoxHeight, 1.5, 1.5, 'FD');

  let leftMetaY = boxTopY + 5;
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('BILL TO', marginX + 3, leftMetaY);
  leftMetaY += 4.5;

  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(custNameLines, marginX + 3, leftMetaY);
  leftMetaY += custNameLines.length * 4.2;

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(71, 85, 105);
  if (custMobile) {
    doc.text(`Mobile: ${custMobile}`, marginX + 3, leftMetaY);
    leftMetaY += 4.2;
  }
  if (custAddrLines.length > 0) {
    doc.text(custAddrLines, marginX + 3, leftMetaY);
  }

  let rightMetaY = boxTopY + 5;
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('PAYMENT DETAILS', colSplitX, rightMetaY);
  rightMetaY += 4.5;

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Mode: ${inv.paymentMode}`, colSplitX, rightMetaY);
  rightMetaY += 4.2;

  doc.setFont(fontFamily, 'bold');
  doc.text(`Status: ${inv.paymentStatus}`, colSplitX, rightMetaY, { maxWidth: rightColWidth });
  rightMetaY += 4.2;

  if (inv.cashierName) {
    doc.setFont(fontFamily, 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(`Cashier: ${inv.cashierName}`, colSplitX, rightMetaY, { maxWidth: rightColWidth });
  }

  // -----------------------------
  // 3. PRODUCT LINE ITEMS TABLE
  // -----------------------------
  const tableStartY = boxTopY + metaBoxHeight + 5;
  const lineItems = Array.isArray(inv.lineItems) ? inv.lineItems : [];

  const tableRows = lineItems.map((item, idx) => [
    String(idx + 1),
    item.productName || 'Product',
    item.sku || '—',
    String(item.quantity ?? 0),
    item.uom || 'unit',
    fmt(item.unitSellingPrice),
    fmt(item.lineTotal)
  ]);

  autoTable(doc, {
    startY: tableStartY,
    head: [['#', 'Product Name', 'SKU', 'Qty', 'UOM', 'Unit Price', 'Amount']],
    body: tableRows,
    theme: 'grid',
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    margin: { top: 14, right: marginX, bottom: 20, left: marginX },
    styles: {
      font: fontFamily,
      fontSize: 8.5,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.25,
      cellPadding: { top: 2.4, right: 2.4, bottom: 2.4, left: 2.4 },
      valign: 'top',
      overflow: 'linebreak'
    },
    headStyles: {
      font: fontFamily,
      fontStyle: 'bold',
      fontSize: 8.5,
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      lineColor: [15, 23, 42],
      valign: 'middle',
      cellPadding: { top: 2.8, right: 2.4, bottom: 2.8, left: 2.4 }
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252]
    },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 65, halign: 'left' },
      2: { cellWidth: 26, halign: 'left' },
      3: { cellWidth: 14, halign: 'right' },
      4: { cellWidth: 16, halign: 'center' },
      5: { cellWidth: 25, halign: 'right' },
      6: { cellWidth: 27, halign: 'right', fontStyle: 'bold' }
    },
    didParseCell: (hookData) => {
      if (hookData.section === 'head') {
        const colIdx = hookData.column.index;
        if (colIdx === 0 || colIdx === 4) {
          hookData.cell.styles.halign = 'center';
        } else if (colIdx === 3 || colIdx === 5 || colIdx === 6) {
          hookData.cell.styles.halign = 'right';
        } else {
          hookData.cell.styles.halign = 'left';
        }
      }
    }
  });

  // -----------------------------
  // 4. FINANCIAL SUMMARY & FOOTER
  // -----------------------------
  const summaryRows: Array<{ label: string; value: string; bold?: boolean; accent?: boolean }> = [
    { label: 'Subtotal', value: fmt(inv.subtotal) }
  ];

  if (Number(inv.totalDiscount || 0) > 0) {
    summaryRows.push({ label: 'Discount', value: `-${fmt(inv.totalDiscount)}` });
  }

  const cgst = Number(inv.cgstAmount || 0);
  const sgst = Number(inv.sgstAmount || 0);
  const igst = Number(inv.igstAmount || 0);
  const totalTax = Number(inv.totalTax || 0);

  if (cgst > 0) summaryRows.push({ label: 'CGST', value: fmt(cgst) });
  if (sgst > 0) summaryRows.push({ label: 'SGST', value: fmt(sgst) });
  if (igst > 0) summaryRows.push({ label: 'IGST', value: fmt(igst) });
  if (cgst <= 0 && sgst <= 0 && igst <= 0) {
    if (totalTax > 0) {
      summaryRows.push({ label: 'GST', value: fmt(totalTax) });
    } else {
      summaryRows.push({ label: 'GST (Exempt)', value: fmt(0) });
    }
  }

  if (Number(inv.additionalCharges || 0) > 0) {
    summaryRows.push({ label: 'Additional Charges', value: fmt(inv.additionalCharges) });
  }

  if (Math.abs(Number(inv.roundOff || 0)) >= 0.005) {
    summaryRows.push({ label: 'Round Off', value: fmt(inv.roundOff, true) });
  }

  const grandTotalVal = Number(inv.grandTotal || 0);
  const amountPaidVal = Number(inv.amountPaid || 0);
  const balanceDueVal = Math.max(0, Number(inv.balanceDue ?? Math.max(0, grandTotalVal - amountPaidVal)));
  const changeReturnedVal = Math.max(0, amountPaidVal - grandTotalVal);

  const paymentRows: Array<{ label: string; value: string; highlight?: boolean }> = [
    { label: 'Amount Paid', value: fmt(amountPaidVal) }
  ];
  if (balanceDueVal > 0.005) {
    paymentRows.push({ label: 'Balance Due', value: fmt(balanceDueVal), highlight: true });
  } else if (changeReturnedVal > 0.005) {
    paymentRows.push({ label: 'Change Returned', value: fmt(changeReturnedVal) });
  }

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(8);
  const termsLines = configuredTerms
    ? doc.splitTextToSize(`Terms & Conditions: ${configuredTerms}`, contentWidth)
    : [];

  const summaryBoxHeight = summaryRows.length * 5.2 + 13;
  const paymentBoxHeight = paymentRows.length * 5.2 + 10;
  const blockHeight = Math.max(summaryBoxHeight, paymentBoxHeight);
  const footerHeight = 14 + (termsLines.length > 0 ? termsLines.length * 3.8 + 4 : 0);
  const requiredBottomSpace = blockHeight + footerHeight + 6;

  let summaryStartY = ((doc as any).lastAutoTable?.finalY ?? tableStartY) + 6;
  if (summaryStartY + requiredBottomSpace > pageHeight - 14) {
    doc.addPage();
    summaryStartY = 16;
  }

  // Left: Payment & Settlement Summary Card
  const payBoxWidth = 86;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, summaryStartY, payBoxWidth, paymentBoxHeight, 1.5, 1.5, 'FD');

  let payY = summaryStartY + 5.5;
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('PAYMENT SETTLEMENT', marginX + 3, payY);
  payY += 5;

  paymentRows.forEach(pr => {
    doc.setFont(fontFamily, pr.highlight ? 'bold' : 'normal');
    doc.setFontSize(8.8);
    if (pr.highlight) {
      doc.setTextColor(220, 38, 38);
    } else {
      doc.setTextColor(30, 41, 59);
    }
    doc.text(pr.label, marginX + 3, payY);
    doc.text(pr.value, marginX + payBoxWidth - 3, payY, { align: 'right' });
    payY += 5.2;
  });

  // Right: Financial Summary Box
  const sumBoxWidth = 86;
  const sumBoxX = rightEdge - sumBoxWidth;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.roundedRect(sumBoxX, summaryStartY, sumBoxWidth, summaryBoxHeight, 1.5, 1.5, 'FD');

  let sumY = summaryStartY + 5.8;
  summaryRows.forEach(sr => {
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(71, 85, 105);
    doc.text(sr.label, sumBoxX + 3.5, sumY);
    doc.setTextColor(15, 23, 42);
    doc.text(sr.value, rightEdge - 3.5, sumY, { align: 'right' });
    sumY += 5.2;
  });

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.line(sumBoxX + 3, sumY - 2, rightEdge - 3, sumY - 2);

  sumY += 2.8;
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Grand Total', sumBoxX + 3.5, sumY);
  doc.setTextColor(234, 88, 12);
  doc.text(fmt(grandTotalVal), rightEdge - 3.5, sumY, { align: 'right' });

  // -----------------------------
  // 5. TERMS & THANK YOU FOOTER
  // -----------------------------
  let afterSummaryY = summaryStartY + blockHeight + 7;

  if (termsLines.length > 0) {
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(100, 116, 139);
    doc.text(termsLines, marginX, afterSummaryY);
    afterSummaryY += termsLines.length * 3.8 + 4;
  }

  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.line(marginX, afterSummaryY, rightEdge, afterSummaryY);

  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  doc.text('Thank you for shopping with us!', pageWidth / 2, afterSummaryY + 6, { align: 'center' });

  // Page numbers on all pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(`${shopName} • ${inv.invoiceNumber}`, marginX, pageHeight - 8);
    doc.text(`Page ${p} of ${totalPages}`, rightEdge, pageHeight - 8, { align: 'right' });
  }

  return { doc, fontFamily, asciiFallback };
}

/**
 * Generates and downloads the POS invoice PDF.
 */
export async function downloadPosInvoicePdf(
  inv: SalesInvoice,
  shop?: ShopInvoiceConfig | null
): Promise<void> {
  const { doc } = await buildPosInvoicePdfDoc(inv, shop);
  const safeFileName = `${(inv.invoiceNumber || 'Invoice').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
  doc.save(safeFileName);
}

/**
 * Generates the exact same PDF document and triggers native browser printing via a hidden iframe
 * (never uses window.open, ensuring print output matches the downloaded PDF identically).
 */
export async function printPosInvoicePdf(
  inv: SalesInvoice,
  shop?: ShopInvoiceConfig | null
): Promise<void> {
  const { doc } = await buildPosInvoicePdfDoc(inv, shop);
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);

  await new Promise<void>((resolve, reject) => {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.src = blobUrl;

    const cleanup = () => {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        URL.revokeObjectURL(blobUrl);
      }, 60_000);
    };

    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        cleanup();
        resolve();
      } catch (err) {
        cleanup();
        reject(err);
      }
    };

    iframe.onerror = () => {
      cleanup();
      reject(new Error('Unable to load invoice PDF for printing.'));
    };

    document.body.appendChild(iframe);
  });
}
