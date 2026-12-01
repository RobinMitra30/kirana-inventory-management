import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { PurchaseOrder, Project, Vendor, Product } from '../types';
import { formatDateIndian } from "@/utils/dateFormatter";
import { resolveVendorOrSupplier } from './displayHelpers';

export type PdfLayout = '1' | '2' | '4';

// A simple utility to get a neat project name string
const getProjectDisplayName = (projectId?: string | null, proj?: Project): string => {
  if (proj?.name) return proj.name;
  if (!projectId || typeof projectId !== 'string') return 'Main Store';
  return `Project-${projectId.substring(0, 6).toUpperCase()}`;
};

const formatPdfDateTime = (isoString?: string) => {
  return formatDateIndian(isoString, true);
};

interface PoPdfExportOptions {
  pos: PurchaseOrder[];
  projects: Project[];
  vendors: Vendor[];
  products: Product[];
  layout: PdfLayout;
  filename?: string;
  priceHistoryStats?: Record<string, any>; // optional if we pre-fetch it, or we omit the price history log for multi-PO
}

export const generatePoPDF = (options: PoPdfExportOptions) => {
  const { pos, projects, vendors, products, layout, filename } = options;
  if (pos.length === 0) return;
  
  const orientation = layout === '2' ? 'landscape' : 'portrait';
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const primaryColor: [number, number, number] = [15, 23, 42]; // Slate 900
  
  if (layout === '1') {
    // Generate detailed 1-PO per page
    pos.forEach((po, index) => {
      if (index > 0) doc.addPage();
      renderSinglePo(doc, po, projects, vendors, products, primaryColor);
    });
  } else if (layout === '2') {
    // Generate compact 2-POs per page (Landscape: Left/Right columns)
    for (let i = 0; i < pos.length; i++) {
      if (i > 0 && i % 2 === 0) doc.addPage();
      
      const isLeft = i % 2 === 0;
      const startX = isLeft ? 10 : 158.5; // 297/2 + 10 margin
      
      // Draw vertical divider if there's at least one PO on this page and we are on the first one
      if (isLeft && i + 1 < pos.length) { 
          doc.setDrawColor(220, 220, 220);
          doc.setLineWidth(0.5);
          doc.line(148.5, 10, 148.5, 200);
      }
      
      renderCompactPo(doc, pos[i], projects, vendors, products, primaryColor, startX, 10);
    }
  } else if (layout === '4') {
    // Generate compact 4-POs per page (Landscape: 2x2 grid)
    const MAX_ITEMS_PER_QUARTER = 12;
    const poBlocks: {po: PurchaseOrder, items: any[], pageNum: number, totalPages: number}[] = [];

    pos.forEach(po => {
      if (po.items.length === 0) {
        poBlocks.push({po, items: [], pageNum: 1, totalPages: 1});
      } else {
        const chunks = Math.ceil(po.items.length / MAX_ITEMS_PER_QUARTER);
        for (let i = 0; i < chunks; i++) {
          poBlocks.push({
            po,
            items: po.items.slice(i * MAX_ITEMS_PER_QUARTER, (i + 1) * MAX_ITEMS_PER_QUARTER),
            pageNum: i + 1,
            totalPages: chunks
          });
        }
      }
    });

    for (let i = 0; i < poBlocks.length; i++) {
      if (i > 0 && i % 4 === 0) doc.addPage();
      
      const posIndex = i % 4;
      const isLeft = posIndex % 2 === 0;
      const isTop = posIndex < 2;
      
      const startX = isLeft ? 0 : 148.5;
      const startY = isTop ? 0 : 105;
      
      if (posIndex === 0) {
        doc.setDrawColor(220, 220, 220);
        doc.setLineWidth(0.5);
        doc.line(148.5, 5, 148.5, 205); // Vertical divider
        doc.line(5, 105, 292, 105); // Horizontal divider
      }
      
      renderQuarterPo(doc, poBlocks[i], projects, vendors, products, primaryColor, startX, startY);
    }
  }

  const defaultName = pos.length === 1 
    ? `PurchaseOrder_${pos[0].poNumber || pos[0].id.slice(-6)}.pdf` 
    : `PurchaseOrders_${new Date().toISOString().split('T')[0]}.pdf`;

  doc.save(filename || defaultName);
};

const renderSinglePo = (
  doc: jsPDF, 
  po: PurchaseOrder, 
  projects: Project[], 
  vendors: Vendor[], 
  products: Product[],
  primaryColor: [number, number, number]
) => {
  const proj = projects.find(p => p.id === po.projectId);
  const vend = resolveVendorOrSupplier(po.vendorId, vendors, [], po.vendorName);
  
  const isDraft = po.status === 'DRAFT';
  const isPendingApproval = po.status === 'PENDING' || po.status === 'PRICE_VERIFICATION_REQUIRED';
  const isRejected = po.status === 'REJECTED';
  const isCancelled = po.status === 'CANCELLED';
  const isApproved = !isDraft && !isPendingApproval && !isRejected && !isCancelled;

  // 1. Separate "Draft Preview" and "Not a Firm Order" notices
  if (isDraft || isPendingApproval) {
    doc.setFontSize(40);
    doc.setTextColor(250, 220, 220); 
    doc.setFont('helvetica', 'bold');
    // Subtle watermark for 'NOT A FIRM ORDER'
    doc.text("NOT A FIRM ORDER", 20, 160, { angle: 45 });
  }

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text("PURCHASE ORDER", 14, 25);
  
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 100, 100);
  doc.text(`PO Number: ${po.poNumber || po.id.slice(-6).toUpperCase()}`, 14, 32);
  doc.text(`Date of Issue: ${formatDateIndian(new Date(po.poDate || po.createdAt))}`, 14, 37);
  doc.text(`Status Code: ${po.status}`, 14, 42);
  
  // Payment Status Box
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  if (po.paymentStatus === 'Paid') {
    doc.setTextColor(22, 163, 74); // Emerald 600
    doc.text(`PAYMENT STATUS: PAID`, 130, 25);
  } else if (po.paymentStatus === 'Pending' && po.paymentMode === 'Credit') {
    doc.setTextColor(234, 88, 12); // Orange 600
    doc.text(`PAYMENT PENDING`, 130, 25);
  } else {
    doc.setTextColor(234, 88, 12); // Orange 600
    doc.text(`PAYMENT: ${po.paymentStatus?.toUpperCase() || 'PENDING'}`, 130, 25);
  }
  
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 100, 100);
  doc.text(`Payment Mode: ${po.paymentMode || 'Credit'}`, 130, 31);
  doc.text(`Amount Paid: Rs. ${(po.amountPaid || 0).toLocaleString()}`, 130, 36);
  doc.text(`Outstanding: Rs. ${(po.outstandingAmount ?? po.totalAmount ?? 0).toLocaleString()}`, 130, 41);
  if (po.paymentMode === 'Credit' && po.paymentDueDate) {
    doc.text(`Due Date: ${formatDateIndian(new Date(po.paymentDueDate))}`, 130, 46);
  }

  // Addresses
  doc.setFontSize(11);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.setFont('helvetica', 'bold');
  doc.text("SHIP TO / DELIVERY SITE:", 14, 55);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(50, 50, 50);
  doc.text(getProjectDisplayName(po.projectId, proj), 14, 61);
  doc.text(proj?.location || "Horizon Project Development Location", 14, 66);

  doc.setFontSize(11);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.setFont('helvetica', 'bold');
  doc.text("SUPPLIER (VENDOR) DETAILS:", 110, 55);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(50, 50, 50);
  doc.text(vend?.name || "Unknown Vendor", 110, 61);
  doc.text(`Phone: ${vend?.phone || 'N/A'}`, 110, 66);
  doc.text(`Email: ${vend?.email || 'N/A'}`, 110, 71);
  if (vend?.gstNumber) {
    doc.text(`GSTIN/TAX: ${vend?.gstNumber}`, 110, 76);
  }

  doc.setDrawColor(220, 225, 230);
  doc.setLineWidth(0.5);
  doc.line(14, 82, 196, 82);

  // Line items
  const tableHeaders = ['Material Description', 'Brand', 'Ordered Qty', 'Unit Rate', 'GST %', 'Disc %', 'Total Amount'];
  const tableRows = po.items.map(item => {
    const prod = products.find(p => p.id === item.productId);
    const lTotal = item.quantityOrdered * item.unitPrice;
    return [
      prod?.name || 'Unknown Material',
      item.brand || '—',
      `${item.quantityOrdered} ${prod?.uom || (prod as any)?.unit || 'Nos'}`,
      `INR ${(item.unitPrice ?? 0).toLocaleString()}`,
      `${item.gstPercent ?? po.gstPercent ?? po.taxPercent ?? 18}%`,
      `${item.discountPercent || 0}%`,
      `INR ${lTotal.toLocaleString()}`
    ];
  });

  const rowCount = po.items.length;
  const isCompact = rowCount > 5;

  autoTable(doc, {
    head: [tableHeaders],
    body: tableRows,
    startY: 85,
    theme: 'striped',
    margin: { bottom: 20 },
    headStyles: { 
      fillColor: [51, 65, 85],
      cellPadding: isCompact ? 1 : 2
    },
    styles: { 
      fontSize: isCompact ? 7.5 : 8.5,
      cellPadding: isCompact ? 1 : 2
    }
  });

  let lastY = (doc as any).lastAutoTable.finalY + 8;
  
  // We omit historical price intelligence since it requires async DB call and is better suited as a separate report feature unless pre-fetched.
  
  const pageHeight = doc.internal.pageSize.getHeight();
  const summaryBlockHeight = 42; // Space required for financial summary and stamps
  
  if (lastY + summaryBlockHeight > pageHeight - 10) {
    doc.addPage();
    lastY = 20;
  }

  const fSub = po.subtotal ?? po.items.reduce((sum, item) => sum + (item.quantityOrdered * item.unitPrice), 0);
  const fTaxes = po.gstAmount ?? po.items.reduce((sum, item) => sum + ((item.quantityOrdered * item.unitPrice) * ((item.gstPercent ?? po.gstPercent ?? po.taxPercent ?? 18) / 100)), 0);
  const fDiscounts = po.discountAmount ?? po.items.reduce((sum, item) => sum + ((item.quantityOrdered * item.unitPrice) * ((item.discountPercent ?? 0) / 100)), 0);
  const fFreight = po.freightCharge ?? po.freightAmount ?? 0;
  const fOther = po.otherCharges ?? 0;
  const fGrand = po.grandTotal ?? po.totalAmount;

  const startSummaryY = lastY;
  let currentSummaryY = startSummaryY;

  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text("FINANCIAL SUMMARY", 115, currentSummaryY);
  doc.line(115, currentSummaryY + 2, 196, currentSummaryY + 2);
  currentSummaryY += 8;

  doc.setFont('helvetica', 'normal');
  doc.text("Subtotal:", 115, currentSummaryY);
  doc.text(`INR ${fSub.toLocaleString()}`, 196, currentSummaryY, { align: 'right' });
  currentSummaryY += 6;

  doc.text("GST Amount:", 115, currentSummaryY);
  doc.text(`INR ${fTaxes.toLocaleString()}`, 196, currentSummaryY, { align: 'right' });
  currentSummaryY += 6;

  if (fDiscounts > 0) {
    doc.setTextColor(34, 139, 34);
    doc.text("Discount:", 115, currentSummaryY);
    doc.text(`-INR ${fDiscounts.toLocaleString()}`, 196, currentSummaryY, { align: 'right' });
    doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    currentSummaryY += 6;
  }
  
  if (fFreight > 0) {
    doc.text("Freight:", 115, currentSummaryY);
    doc.text(`INR ${fFreight.toLocaleString()}`, 196, currentSummaryY, { align: 'right' });
    currentSummaryY += 6;
  }
  if (fOther > 0) {
    doc.text("Other:", 115, currentSummaryY);
    doc.text(`INR ${fOther.toLocaleString()}`, 196, currentSummaryY, { align: 'right' });
    currentSummaryY += 6;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text("Grand Total:", 115, currentSummaryY + 3);
  doc.text(`INR ${fGrand.toLocaleString()}`, 196, currentSummaryY + 3, { align: 'right' });

  // Document Status / Certificate Stamp Box
  // We place it at startSummaryY so it sits side-by-side with the financial summary on the left.
  const stampY = startSummaryY + 2; 

  if (isApproved) {
    doc.setDrawColor(34, 139, 34);
    doc.setLineWidth(1);
    doc.rect(14, stampY - 4, 85, 26);
    doc.setFontSize(8.5);
    doc.setTextColor(34, 139, 34);
    doc.setFont('helvetica', 'bold');
    doc.text("AUTHENTIC PROCUREMENT STAMP", 18, stampY + 1);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(`Status: ${po.status}`, 18, stampY + 6);
    
    if (po.approvedByName) {
      doc.setFont('helvetica', 'bold');
      doc.text(`Approved By: ${po.approvedByName}`, 18, stampY + 11);
      doc.setFont('helvetica', 'normal');
      const formattedAppDate = formatPdfDateTime(po.approvedAt || po.createdAt);
      doc.text(`Approved On: ${formattedAppDate}`, 18, stampY + 16);
    } else {
      doc.setFont('helvetica', 'italic');
      doc.text(`Approved By: Approval history unavailable`, 18, stampY + 11);
      doc.setFont('helvetica', 'normal');
      doc.text(`Approved On: ${formatPdfDateTime(po.createdAt)}`, 18, stampY + 16);
    }
  } else if (isDraft) {
    doc.setDrawColor(200, 50, 50);
    doc.setLineWidth(0.5);
    doc.rect(14, stampY - 4, 85, 25);
    doc.setFontSize(9);
    doc.setTextColor(200, 50, 50);
    doc.setFont('helvetica', 'bold');
    doc.text("DRAFT PREVIEW", 18, stampY + 1);
    doc.setFont('helvetica', 'normal');
    doc.text("Awaiting Workflow Authorization", 18, stampY + 6);
    doc.text("NOT A FIRM ORDER", 18, stampY + 11);
    doc.text("Do not process or ship.", 18, stampY + 16);
  } else if (isPendingApproval) {
    doc.setDrawColor(200, 100, 50);
    doc.setLineWidth(0.5);
    doc.rect(14, stampY - 4, 85, 25);
    doc.setFontSize(9);
    doc.setTextColor(200, 100, 50);
    doc.setFont('helvetica', 'bold');
    doc.text("PENDING APPROVAL", 18, stampY + 1);
    doc.setFont('helvetica', 'normal');
    doc.text("NOT A FIRM ORDER", 18, stampY + 6);
    doc.text("Do not process or ship.", 18, stampY + 11);
  } else if (isRejected) {
    doc.setDrawColor(200, 50, 50);
    doc.setLineWidth(0.5);
    doc.rect(14, stampY - 4, 85, 25);
    doc.setFontSize(9);
    doc.setTextColor(200, 50, 50);
    doc.setFont('helvetica', 'bold');
    doc.text("Status: REJECTED", 18, stampY + 1);
    doc.setFont('helvetica', 'normal');
    doc.text("This document has been rejected.", 18, stampY + 6);
  } else if (isCancelled) {
    doc.setDrawColor(150, 150, 150);
    doc.setLineWidth(0.5);
    doc.rect(14, stampY - 4, 85, 25);
    doc.setFontSize(9);
    doc.setTextColor(150, 150, 150);
    doc.setFont('helvetica', 'bold');
    doc.text("Status: CANCELLED", 18, stampY + 1);
    doc.setFont('helvetica', 'normal');
    doc.text("This document has been cancelled.", 18, stampY + 6);
  }
};

const renderCompactPo = (
  doc: jsPDF, 
  po: PurchaseOrder, 
  projects: Project[], 
  vendors: Vendor[], 
  products: Product[],
  primaryColor: [number, number, number],
  startX: number,
  startY: number
) => {
  const proj = projects.find(p => p.id === po.projectId);
  const vend = resolveVendorOrSupplier(po.vendorId, vendors, [], po.vendorName);
  
  const isDraft = po.status === 'DRAFT';
  const isPendingApproval = po.status === 'PENDING' || po.status === 'PRICE_VERIFICATION_REQUIRED';
  const isRejected = po.status === 'REJECTED';
  const isCancelled = po.status === 'CANCELLED';
  const isApproved = !isDraft && !isPendingApproval && !isRejected && !isCancelled;

  // Max width for elements in this PO block is 128.5 (148.5 - 20)
  const blockWidth = 128.5;

  // Watermarks (underneath text)
  if (isDraft || isPendingApproval) {
    doc.setFontSize(24);
    doc.setTextColor(252, 235, 235);
    doc.setFont('helvetica', 'bold');
    doc.text("NOT A FIRM ORDER", startX + 15, startY + 100, { angle: 30 });
    doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]); // reset
  }

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text("PURCHASE ORDER", startX + 5, startY + 5);
  
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 100, 100);
  doc.text(`PO Number: ${po.poNumber || po.id.slice(-6).toUpperCase()}`, startX + 5, startY + 11);
  doc.text(`Date: ${formatDateIndian(new Date(po.poDate || po.createdAt))}`, startX + 5, startY + 15);
  doc.text(`Status: ${po.status}`, startX + 5, startY + 19);
  
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  if (po.paymentStatus === 'Paid') {
    doc.setTextColor(22, 163, 74);
    doc.text(`PAYMENT STATUS: PAID`, startX + (blockWidth / 2) + 5, startY + 5);
  } else if (po.paymentStatus === 'Pending' && po.paymentMode === 'Credit') {
    doc.setTextColor(234, 88, 12);
    doc.text(`PAYMENT PENDING`, startX + (blockWidth / 2) + 5, startY + 5);
  } else {
    doc.setTextColor(234, 88, 12);
    doc.text(`PAYMENT: ${po.paymentStatus?.toUpperCase() || 'PENDING'}`, startX + (blockWidth / 2) + 5, startY + 5);
  }
  
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 100, 100);
  doc.text(`Mode: ${po.paymentMode || 'Credit'}`, startX + (blockWidth / 2) + 5, startY + 11);
  doc.text(`Paid: Rs. ${(po.amountPaid || 0).toLocaleString()}`, startX + (blockWidth / 2) + 5, startY + 15);
  doc.text(`Outstanding: Rs. ${(po.outstandingAmount ?? po.totalAmount ?? 0).toLocaleString()}`, startX + (blockWidth / 2) + 5, startY + 19);

  // Vendor & Delivery Grid
  doc.setFontSize(9);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.setFont('helvetica', 'bold');
  doc.text("VENDOR:", startX + 5, startY + 27);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(50, 50, 50);
  doc.text(vend?.name || "Unknown Vendor", startX + 5, startY + 31, { maxWidth: blockWidth / 2 - 5 });
  doc.text(`Phone: ${vend?.phone || 'N/A'}`, startX + 5, startY + 35);
  doc.text(`Email: ${vend?.email || 'N/A'}`, startX + 5, startY + 39);

  doc.setFontSize(9);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.setFont('helvetica', 'bold');
  doc.text("DELIVERY SITE:", startX + (blockWidth / 2) + 5, startY + 27);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(50, 50, 50);
  const pName = getProjectDisplayName(po.projectId, proj);
  doc.text(pName.substring(0, 30) + (pName.length > 30 ? '...' : ''), startX + (blockWidth / 2) + 5, startY + 31, { maxWidth: blockWidth / 2 - 5 });
  const pLoc = proj?.location || "Horizon Project Development";
  doc.text(pLoc.substring(0, 30) + (pLoc.length > 30 ? '...' : ''), startX + (blockWidth / 2) + 5, startY + 35, { maxWidth: blockWidth / 2 - 5 });

  // Divider
  doc.setDrawColor(220, 225, 230);
  doc.setLineWidth(0.5);
  doc.line(startX + 5, startY + 43, startX + blockWidth - 5, startY + 43);

  // Material Table
  const tableHeaders = ['Material', 'Brand', 'Qty', 'Rate', 'GST', 'Total'];
  const tableRows = [];

  for (const item of po.items) {
    const prod = products.find(p => p.id === item.productId);
    const lTotal = item.quantityOrdered * item.unitPrice;
    const name = prod?.name || 'Unknown';
    tableRows.push([
      name.substring(0, 20) + (name.length > 20 ? '...' : ''),
      (item.brand || '—').substring(0, 15),
      `${item.quantityOrdered} ${prod?.uom || ''}`,
      item.unitPrice.toLocaleString(),
      `${item.gstPercent ?? po.gstPercent ?? po.taxPercent ?? 18}%`,
      lTotal.toLocaleString()
    ]);
  }

  // Draw table inside the half page
  autoTable(doc, {
    head: [tableHeaders],
    body: tableRows,
    startY: startY + 46,
    margin: { left: startX + 5, right: 297 - (startX + blockWidth - 5) },
    tableWidth: blockWidth - 10,
    theme: 'striped',
    headStyles: { fillColor: [51, 65, 85], fontSize: 7, cellPadding: 1.5 },
    bodyStyles: { fontSize: 7, cellPadding: 1.5 },
    columnStyles: {
      0: { cellWidth: 25 },
      1: { cellWidth: 15 },
      2: { cellWidth: 15 },
      3: { cellWidth: 15 },
      4: { cellWidth: 10 },
      5: { cellWidth: 'auto', halign: 'right' }
    },
    // Don't page break autoTable inside our split-page layout; clip instead if too long
    pageBreak: 'avoid'
  });

  let lastY = (doc as any).lastAutoTable.finalY + 6;

  // Financial Summary
  const fSub = po.subtotal ?? po.items.reduce((s, i) => s + (i.quantityOrdered * i.unitPrice), 0);
  const fTaxes = po.gstAmount ?? po.items.reduce((s, i) => s + ((i.quantityOrdered * i.unitPrice) * ((i.gstPercent ?? po.gstPercent ?? po.taxPercent ?? 18) / 100)), 0);
  const fGrand = po.grandTotal ?? po.totalAmount;

  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(50, 50, 50);
  const sumLeftX = startX + (blockWidth / 2) + 10;
  const sumRightX = startX + blockWidth - 5;
  
  doc.text("Subtotal:", sumLeftX, lastY);
  doc.text(`INR ${fSub.toLocaleString()}`, sumRightX, lastY, { align: 'right' });
  lastY += 4;
  
  doc.text("GST Amount:", sumLeftX, lastY);
  doc.text(`INR ${fTaxes.toLocaleString()}`, sumRightX, lastY, { align: 'right' });
  lastY += 5;

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text("Grand Total:", sumLeftX, lastY);
  doc.text(`INR ${fGrand.toLocaleString()}`, sumRightX, lastY, { align: 'right' });
  lastY += 8;

  // Status / Authorization Badge
  const badgeY = lastY;
  const badgeHeight = 16;
  doc.setLineWidth(0.3);

  if (isDraft) {
    doc.setDrawColor(200, 50, 50);
    doc.setFillColor(255, 240, 240);
    doc.rect(startX + 5, badgeY, blockWidth - 10, badgeHeight, 'FD');
    doc.setTextColor(200, 50, 50);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.text("DRAFT PREVIEW", startX + (blockWidth / 2), badgeY + 6, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.text("NOT A FIRM ORDER", startX + (blockWidth / 2), badgeY + 11, { align: 'center' });
  } else if (isPendingApproval) {
    doc.setDrawColor(200, 100, 50);
    doc.setFillColor(255, 245, 240);
    doc.rect(startX + 5, badgeY, blockWidth - 10, badgeHeight, 'FD');
    doc.setTextColor(200, 100, 50);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.text("PENDING APPROVAL", startX + (blockWidth / 2), badgeY + 6, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.text("NOT A FIRM ORDER", startX + (blockWidth / 2), badgeY + 11, { align: 'center' });
  } else if (isRejected) {
    doc.setDrawColor(200, 50, 50);
    doc.setFillColor(255, 240, 240);
    doc.rect(startX + 5, badgeY, blockWidth - 10, badgeHeight, 'FD');
    doc.setTextColor(200, 50, 50);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.text("Status: REJECTED", startX + (blockWidth / 2), badgeY + 9, { align: 'center' });
  } else if (isCancelled) {
    doc.setDrawColor(150, 150, 150);
    doc.setFillColor(245, 245, 245);
    doc.rect(startX + 5, badgeY, blockWidth - 10, badgeHeight, 'FD');
    doc.setTextColor(150, 150, 150);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.text("Status: CANCELLED", startX + (blockWidth / 2), badgeY + 9, { align: 'center' });
  } else if (isApproved) {
    doc.setDrawColor(34, 139, 34);
    doc.setFillColor(240, 255, 240);
    doc.rect(startX + 5, badgeY, blockWidth - 10, badgeHeight + 3, 'FD');
    doc.setTextColor(34, 139, 34);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.text(`Status: ${po.status}`, startX + (blockWidth / 2), badgeY + 5, { align: 'center' });
    doc.setFontSize(6.5);
    doc.setFont('helvetica', 'normal');
    if (po.approvedByName) {
      doc.text(`Approved By: ${po.approvedByName} | ${formatPdfDateTime(po.approvedAt || po.createdAt)}`, startX + (blockWidth / 2), badgeY + 9.5, { align: 'center' });
    } else {
      doc.text(`Approval history unavailable | ${formatPdfDateTime(po.createdAt)}`, startX + (blockWidth / 2), badgeY + 9.5, { align: 'center' });
    }
  }
};

const renderQuarterPo = (
  doc: jsPDF, 
  block: {po: PurchaseOrder, items: any[], pageNum: number, totalPages: number}, 
  projects: Project[], 
  vendors: Vendor[], 
  products: Product[],
  primaryColor: [number, number, number],
  startX: number,
  startY: number
) => {
  const { po, items, pageNum, totalPages } = block;
  const proj = projects.find(p => p.id === po.projectId);
  const vend = resolveVendorOrSupplier(po.vendorId, vendors, [], po.vendorName);
  
  const isDraft = po.status === 'DRAFT';
  const isPendingApproval = po.status === 'PENDING' || po.status === 'PRICE_VERIFICATION_REQUIRED';
  const isRejected = po.status === 'REJECTED';
  const isCancelled = po.status === 'CANCELLED';
  const isApproved = !isDraft && !isPendingApproval && !isRejected && !isCancelled;

  const blockWidth = 138.5; // 148.5 - 10 margin
  const blockHeight = 95; // 105 - 10 margin

  // Watermarks (underneath text)
  if (isDraft || isPendingApproval) {
    doc.setFontSize(14);
    doc.setTextColor(252, 235, 235);
    doc.setFont('helvetica', 'bold');
    doc.text("NOT A FIRM ORDER", startX + 25, startY + 50, { angle: 30 });
    doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]); // reset
  }

  // Header (Compact single line)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text("PURCHASE ORDER", startX + 5, startY + 6);
  
  doc.setFontSize(6.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 100, 100);
  
  let poNumText = `PO- ${po.poNumber || po.id.slice(-6).toUpperCase()}`;
  if (totalPages > 1) {
    poNumText += ` (Page ${pageNum}/${totalPages})`;
  }
  
  let paymentText = po.paymentStatus === 'Paid' ? 'PAID' : (po.paymentStatus === 'Pending' && po.paymentMode === 'Credit' ? 'PAYMENT PENDING' : `${po.paymentMode || 'Credit'} - ${po.paymentStatus || 'Pending'}`);
  
  doc.text(`${poNumText}  |  ${formatDateIndian(new Date(po.poDate || po.createdAt))}  |  ${po.status}  |  ${paymentText} (Rs. ${po.amountPaid || 0} / Rs. ${po.totalAmount || 0})`, startX + 5, startY + 9.5);

  // Vendor & Delivery Grid (Side-by-side, compact)
  doc.setFontSize(6.5);
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.setFont('helvetica', 'bold');
  doc.text("VENDOR:", startX + 5, startY + 13.5);
  doc.text("DELIVERY SITE:", startX + (blockWidth / 2) + 5, startY + 13.5);
  
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6);
  doc.setTextColor(50, 50, 50);
  
  const trunc = (str: string, len: number) => (str && str.length > len) ? str.substring(0, len - 3) + '...' : (str || '');
  
  // Vendor Details
  const vName = trunc(vend?.name || "Unknown Vendor", 40);
  const vContact = trunc(`Ph: ${vend?.phone || 'N/A'} | Em: ${vend?.email || 'N/A'}`, 45);
  const vGst = vend?.gstNumber ? `GST: ${vend?.gstNumber}` : '';
  
  doc.text(vName, startX + 5, startY + 16.5);
  doc.text(vContact, startX + 5, startY + 19.5);
  if (vGst) {
    doc.text(vGst, startX + 5, startY + 22.5);
  }
  
  // Delivery Details
  const pName = trunc(getProjectDisplayName(po.projectId, proj), 45);
  const pLoc = trunc(proj?.location || "Horizon Project Development", 45);
  doc.text(pName, startX + (blockWidth / 2) + 5, startY + 16.5);
  doc.text(pLoc, startX + (blockWidth / 2) + 5, startY + 19.5);

  // Divider
  doc.setDrawColor(220, 225, 230);
  doc.setLineWidth(0.2);
  doc.line(startX + 5, startY + 24.5, startX + blockWidth + 5, startY + 24.5);

  // Material Table
  const tableHeaders = ['Material', 'Qty', 'UOM', 'Rate', 'GST', 'Total'];
  const tableRows = [];

  for (const item of items) {
    const prod = products.find(p => p.id === item.productId);
    const lTotal = item.quantityOrdered * item.unitPrice;
    const name = prod?.name || 'Unknown';
    tableRows.push([
      name,
      item.quantityOrdered.toString(),
      trunc(prod?.uom || '-', 8),
      item.unitPrice.toLocaleString(),
      `${item.gstPercent ?? po.gstPercent ?? po.taxPercent ?? 18}%`,
      lTotal.toLocaleString()
    ]);
  }

  autoTable(doc, {
    head: [tableHeaders],
    body: tableRows,
    startY: startY + 26,
    margin: { left: startX + 5, right: 297 - (startX + blockWidth + 5) },
    tableWidth: blockWidth,
    theme: 'striped',
    headStyles: { fillColor: [51, 65, 85], fontSize: 5, cellPadding: 0.8 },
    bodyStyles: { fontSize: 5, cellPadding: 0.8 },
    columnStyles: {
      0: { cellWidth: 52 },
      1: { cellWidth: 13.5 },
      2: { cellWidth: 13.5 },
      3: { cellWidth: 20.5 },
      4: { cellWidth: 13.5 },
      5: { cellWidth: 25.5, halign: 'right' }
    },
    pageBreak: 'avoid'
  });

  let lastY = (doc as any).lastAutoTable.finalY + 3;

  if (pageNum === totalPages) {
    // Financial Summary
    const fSub = po.subtotal ?? po.items.reduce((s, i) => s + (i.quantityOrdered * i.unitPrice), 0);
    const fTaxes = po.gstAmount ?? po.items.reduce((s, i) => s + ((i.quantityOrdered * i.unitPrice) * ((i.gstPercent ?? po.gstPercent ?? po.taxPercent ?? 18) / 100)), 0);
    const fDiscounts = po.discountAmount ?? po.items.reduce((s, i) => s + ((i.quantityOrdered * i.unitPrice) * ((i.discountPercent || 0) / 100)), 0);
    const fGrand = po.grandTotal ?? po.totalAmount;

    doc.setFontSize(5.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(50, 50, 50);
    const sumLeftX = startX + (blockWidth / 2) + 15;
    const sumRightX = startX + blockWidth + 5;
    
    doc.text("Subtotal:", sumLeftX, lastY);
    doc.text(`INR ${fSub.toLocaleString()}`, sumRightX, lastY, { align: 'right' });
    lastY += 3;
    
    doc.text("GST Amount:", sumLeftX, lastY);
    doc.text(`INR ${fTaxes.toLocaleString()}`, sumRightX, lastY, { align: 'right' });
    lastY += 3;

    if (fDiscounts > 0) {
      doc.text("Discount:", sumLeftX, lastY);
      doc.text(`-INR ${fDiscounts.toLocaleString()}`, sumRightX, lastY, { align: 'right' });
      lastY += 3;
    }

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    doc.text("Grand Total:", sumLeftX, lastY);
    doc.text(`INR ${fGrand.toLocaleString()}`, sumRightX, lastY, { align: 'right' });
    lastY += 5;
    
    // Status Badge
    const badgeY = lastY;
    const badgeHeight = 6;
    doc.setLineWidth(0.2);

    if (isDraft) {
      doc.setDrawColor(200, 50, 50);
      doc.setFillColor(255, 240, 240);
      doc.rect(startX + 5, badgeY, blockWidth, badgeHeight, 'FD');
      doc.setTextColor(200, 50, 50);
      doc.setFontSize(5.5);
      doc.setFont('helvetica', 'bold');
      doc.text("DRAFT PREVIEW - NOT A FIRM ORDER", startX + 5 + (blockWidth / 2), badgeY + 4, { align: 'center' });
    } else if (isPendingApproval) {
      doc.setDrawColor(200, 100, 50);
      doc.setFillColor(255, 245, 240);
      doc.rect(startX + 5, badgeY, blockWidth, badgeHeight, 'FD');
      doc.setTextColor(200, 100, 50);
      doc.setFontSize(5.5);
      doc.setFont('helvetica', 'bold');
      doc.text("PENDING APPROVAL - NOT A FIRM ORDER", startX + 5 + (blockWidth / 2), badgeY + 4, { align: 'center' });
    } else if (isRejected) {
      doc.setDrawColor(200, 50, 50);
      doc.setFillColor(255, 240, 240);
      doc.rect(startX + 5, badgeY, blockWidth, badgeHeight, 'FD');
      doc.setTextColor(200, 50, 50);
      doc.setFontSize(6);
      doc.setFont('helvetica', 'bold');
      doc.text("Status: REJECTED", startX + 5 + (blockWidth / 2), badgeY + 4.5, { align: 'center' });
    } else if (isCancelled) {
      doc.setDrawColor(150, 150, 150);
      doc.setFillColor(245, 245, 245);
      doc.rect(startX + 5, badgeY, blockWidth, badgeHeight, 'FD');
      doc.setTextColor(150, 150, 150);
      doc.setFontSize(6);
      doc.setFont('helvetica', 'bold');
      doc.text("Status: CANCELLED", startX + 5 + (blockWidth / 2), badgeY + 4.5, { align: 'center' });
    } else if (isApproved) {
      doc.setDrawColor(34, 139, 34);
      doc.setFillColor(240, 255, 240);
      doc.rect(startX + 5, badgeY, blockWidth, badgeHeight, 'FD');
      doc.setTextColor(34, 139, 34);
      doc.setFontSize(5.5);
      doc.setFont('helvetica', 'bold');
      if (po.approvedByName) {
        doc.text(`Status: ${po.status} | Approved By: ${po.approvedByName}`, startX + 5 + (blockWidth / 2), badgeY + 4, { align: 'center' });
      } else {
        doc.text(`Status: ${po.status} | Approval history unavailable`, startX + 5 + (blockWidth / 2), badgeY + 4, { align: 'center' });
      }
    }
  } else {
    // Not the last page of this PO
    doc.setFontSize(6);
    doc.setFont('helvetica', 'italic');
    doc.setTextColor(100, 100, 100);
    doc.text("Continued on next section...", startX + 5 + (blockWidth / 2), lastY + 3, { align: 'center' });
  }
};
