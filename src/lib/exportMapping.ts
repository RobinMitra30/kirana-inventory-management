import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';

export const EXPORT_DATASET_MAPPING = {
  'procurement-ai': {
    id: 'procurement-ai',
    name: 'Procurement AI Report',
    description: 'Real-time price intelligence, dual-pricing verification flags, cost volatility, and vendor comparison.',
    dataset: 'Procurement AI Intelligence Data'
  },
  'purchase-orders': {
    id: 'purchase-orders',
    name: 'Purchase Order Report',
    description: 'Active purchase orders, supplier status, approval workflows, and expenditure tracking.',
    dataset: 'Purchase Orders Data'
  },
  'delivery-challans': {
    id: 'delivery-challans',
    name: 'Delivery Challan Report',
    description: 'Internal and vendor delivery challans, shipment tracking, and fulfillment logs.',
    dataset: 'Delivery Challans Data'
  },
  'grns': {
    id: 'grns',
    name: 'GRN Report',
    description: 'Goods Receipt Notes, inspection status, quality ratings, and warehouse stock updates.',
    dataset: 'Goods Receipt Notes Data'
  },
  'returns': {
    id: 'returns',
    name: 'Returns Report',
    description: 'Damaged, rejected, or recovered item returns and stock adjustment logs.',
    dataset: 'Returns Management Data'
  },
  'audit-logs': {
    id: 'audit-logs',
    name: 'Audit Log Report',
    description: 'System-wide approval audit logs, price verification approvals, and security tracking.',
    dataset: 'Procurement Approval Audit Logs'
  }
};

/**
 * Centralized Export Helper for Procurement AI Report (PDF, Excel, CSV)
 */
export function exportProcurementAIReport(
  format: 'pdf' | 'excel' | 'csv',
  {
    kpis,
    materialSummaryList,
    selectedMaterialId,
    selectedPeriod,
    vendors,
    pos
  }: {
    kpis: any;
    materialSummaryList: any[];
    selectedMaterialId: string;
    selectedPeriod: string;
    vendors: any[];
    pos: any[];
  }
) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dateStr = new Date().toLocaleString();

  if (format === 'csv') {
    const headers = ['Material Name', 'Category', 'Last Vendor', 'Previous Purchase (INR)', 'Current Purchase (INR)', 'Variance (%)', 'AI Recommendation'];
    const rows = materialSummaryList.map(item => [
      `"${item.name || ''}"`,
      `"${item.category || ''}"`,
      `"${item.lastVendor || ''}"`,
      item.prevPrice || 0,
      item.latestPrice || 0,
      `${item.diffPct?.toFixed(1) || 0}%`,
      `"${item.recommendation || ''}"`
    ]);

    const csvContent = "data:text/csv;charset=utf-8," + [
      `"Procurement AI Intelligence Report"`,
      `"Generated Date: ${dateStr}"`,
      `"Selected Material Filter: ${selectedMaterialId}"`,
      `"Selected Period: ${selectedPeriod}"`,
      ``,
      headers.join(','),
      ...rows.map(r => r.join(','))
    ].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Procurement_AI_Intelligence_Report_${timestamp}.csv`);
    document.body.appendChild(link);
    link.click();
    link.remove();
  } else if (format === 'excel') {
    const summaryData = [
      { Metric: 'Report Title', Value: 'Procurement AI Intelligence Report' },
      { Metric: 'Generated Date', Value: dateStr },
      { Metric: 'Selected Material Filter', Value: selectedMaterialId },
      { Metric: 'Selected Period', Value: selectedPeriod },
      { Metric: 'Total Materials Analysed', Value: materialSummaryList.length },
      { Metric: 'Vendor Price Alerts', Value: kpis.vendorAlerts },
      { Metric: 'Blocked Purchases', Value: kpis.blockedPurchases },
      { Metric: 'Savings Achieved (INR)', Value: Math.round(kpis.savingsAchieved) }
    ];

    const materialsData = materialSummaryList.map(item => ({
      'Material Name': item.name,
      Category: item.category,
      'Last Vendor': item.lastVendor,
      'Previous Purchase (INR)': item.prevPrice || 0,
      'Current Purchase (INR)': item.latestPrice || 0,
      'Variance (%)': `${item.diffPct?.toFixed(1) || 0}%`,
      'AI Recommendation': item.recommendation
    }));

    const vendorComparisonData = vendors.map(v => ({
      'Vendor Name': v.name,
      Category: v.category || 'General',
      Rating: v.rating || 'N/A',
      Status: v.status || 'ACTIVE'
    }));

    const wb = XLSX.utils.book_new();
    const wsSummary = XLSX.utils.json_to_sheet(summaryData);
    const wsMaterials = XLSX.utils.json_to_sheet(materialsData);
    const wsVendors = XLSX.utils.json_to_sheet(vendorComparisonData);

    XLSX.utils.book_append_sheet(wb, wsSummary, 'Executive Summary');
    XLSX.utils.book_append_sheet(wb, wsMaterials, 'Price Intelligence');
    XLSX.utils.book_append_sheet(wb, wsVendors, 'Vendor Comparison');

    XLSX.writeFile(wb, `Procurement_AI_Intelligence_Report_${timestamp}.xlsx`);
  } else if (format === 'pdf') {
    const doc = new jsPDF('p', 'pt', 'a4');
    const pageWidth = doc.internal.pageSize.getWidth();

    // 1. Header Box
    doc.setFillColor(79, 70, 229); // Indigo-600
    doc.rect(40, 40, 40, 40, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text('AI', 60, 65, { align: 'center' });

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text('Procurement AI Intelligence Report', 90, 57);

    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(`Generated Date & Time: ${dateStr} | Filter: ${selectedMaterialId === 'ALL' ? 'All Materials' : selectedMaterialId}`, 90, 72);

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(1);
    doc.line(40, 95, pageWidth - 40, 95);

    // 2. Executive Summary Metrics Table
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('EXECUTIVE SUMMARY & KEY PERFORMANCE INDICATORS', 40, 115);

    const summaryRows = [
      ['Total Materials Analysed', materialSummaryList.length.toString()],
      ['Vendor Price Alerts', kpis.vendorAlerts.toString()],
      ['Blocked Purchases', kpis.blockedPurchases.toString()],
      ['Savings Achieved', `INR ${Math.round(kpis.savingsAchieved).toLocaleString()}`],
      ['Selected Period Analysis', selectedPeriod]
    ];

    autoTable(doc, {
      startY: 125,
      head: [['KPI Metric Description', 'Recorded Value / Count']],
      body: summaryRows,
      theme: 'grid',
      headStyles: { fillColor: [79, 70, 229], textColor: 255, fontSize: 9, fontStyle: 'bold' },
      styles: { fontSize: 8.5, cellPadding: 5 },
      margin: { left: 40, right: 40 }
    });

    let currentY = (doc as any).lastAutoTable.finalY + 25;

    // 3. Executive Material Price Intelligence Table
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('EXECUTIVE MATERIAL PRICE INTELLIGENCE TABLE', 40, currentY);
    currentY += 10;

    const materialTableRows = materialSummaryList.map(item => [
      item.name || '',
      item.lastVendor || 'N/A',
      item.prevPrice ? `INR ${item.prevPrice.toLocaleString()}` : '—',
      `INR ${item.latestPrice.toLocaleString()}`,
      item.prevPrice === 0 ? 'First Buy' : `${item.diffPct > 0 ? '+' : ''}${item.diffPct.toFixed(1)}%`,
      item.recommendation || ''
    ]);

    autoTable(doc, {
      startY: currentY,
      head: [['Material Name', 'Last Vendor', 'Previous Purchase', 'Current Purchase', 'Variance', 'AI Recommendation']],
      body: materialTableRows,
      theme: 'striped',
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5, fontStyle: 'bold' },
      styles: { fontSize: 8, cellPadding: 4.5 },
      margin: { left: 40, right: 40 },
      didDrawPage: (data) => {
        // Footer on every page
        const pageCount = doc.getCurrentPageInfo().pageNumber;
        doc.setFontSize(8);
        doc.setTextColor(140, 140, 140);
        doc.text('Generated by Sync Inventory', 40, doc.internal.pageSize.getHeight() - 25);
        doc.text(`Generated: ${dateStr}`, 220, doc.internal.pageSize.getHeight() - 25);
        doc.text(`Page ${pageCount}`, pageWidth - 60, doc.internal.pageSize.getHeight() - 25);
      }
    });

    currentY = (doc as any).lastAutoTable.finalY + 25;

    // Check if we need a new page for vendor comparison
    if (currentY > doc.internal.pageSize.getHeight() - 150) {
      doc.addPage();
      currentY = 50;
    }

    // 4. Vendor Comparison & Variance Analysis
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('VENDOR COMPARISON & PRICE VARIANCE ANALYSIS', 40, currentY);
    currentY += 10;

    const vendorRows = vendors.slice(0, 10).map(v => [
      v.name,
      v.category || 'General',
      v.rating ? `${v.rating} / 5.0` : 'N/A',
      v.status || 'ACTIVE'
    ]);

    autoTable(doc, {
      startY: currentY,
      head: [['Vendor Name', 'Category', 'Quality Rating', 'Status']],
      body: vendorRows.length > 0 ? vendorRows : [['No vendors registered', '-', '-', '-']],
      theme: 'grid',
      headStyles: { fillColor: [13, 148, 136], textColor: 255, fontSize: 8.5, fontStyle: 'bold' },
      styles: { fontSize: 8, cellPadding: 4.5 },
      margin: { left: 40, right: 40 },
      didDrawPage: (data) => {
        const pageCount = doc.getCurrentPageInfo().pageNumber;
        doc.setFontSize(8);
        doc.setTextColor(140, 140, 140);
        doc.text('Generated by Sync Inventory', 40, doc.internal.pageSize.getHeight() - 25);
        doc.text(`Generated: ${dateStr}`, 220, doc.internal.pageSize.getHeight() - 25);
        doc.text(`Page ${pageCount}`, pageWidth - 60, doc.internal.pageSize.getHeight() - 25);
      }
    });

    doc.save(`Procurement_AI_Intelligence_Report_${timestamp}.pdf`);
  }
}
