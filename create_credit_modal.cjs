const fs = require('fs');

const content = `
import React, { useState, useMemo, useEffect, Fragment } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { FileText, Download, Eye, ArrowLeft, FilterX, Clock, CreditCard, Users, TrendingUp, X, IndianRupee, ChevronDown, ChevronRight, Box } from 'lucide-react';
import { Vendor, PurchaseOrder, Project } from '@/types';
import { calculatePOPaymentDetails, getMaterialOutstandings } from '@/utils/paymentUtils';
import { ProjectService } from '@/services/store';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { cn } from '@/lib/utils';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vendors: Vendor[];
  pos: PurchaseOrder[];
  defaultVendorId?: string;
}

export function VendorCreditReportModal({ open, onOpenChange, vendors, pos, defaultVendorId }: Props) {
  const [projects, setProjects] = useState<Project[]>([]);
  
  // View Toggles
  const [mainView, setMainView] = useState<'vendor' | 'material'>('vendor');
  const [showOutstandingOnly, setShowOutstandingOnly] = useState(true);

  // Filters
  const [selectedVendorId, setSelectedVendorId] = useState<string>('ALL');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('ALL');
  const [paymentStatus, setPaymentStatus] = useState<string>('ALL');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [dueThisMonth, setDueThisMonth] = useState(false);
  const [materialSearch, setMaterialSearch] = useState('');
  
  // Detail View State
  const [viewingVendorId, setViewingVendorId] = useState<string | null>(null);
  const [vendorViewTab, setVendorViewTab] = useState<'po' | 'material'>('po');
  const [expandedPoId, setExpandedPoId] = useState<string | null>(null);

  useEffect(() => {
    const unsub = ProjectService.subscribe(setProjects);
    return () => unsub();
  }, []);

  useEffect(() => {
    if (open && defaultVendorId) {
      setViewingVendorId(defaultVendorId);
    }
  }, [open, defaultVendorId]);

  const handleClose = () => {
    setViewingVendorId(null);
    setExpandedPoId(null);
    onOpenChange(false);
  };

  const resetFilters = () => {
    setSelectedVendorId('ALL');
    setSelectedProjectId('ALL');
    setPaymentStatus('ALL');
    setDateFrom('');
    setDateTo('');
    setDueThisMonth(false);
    setMaterialSearch('');
    setShowOutstandingOnly(true);
  };

  // 1. Core PO Filtering (Credit + Pending Advance)
  const activePos = useMemo(() => {
    return pos.filter(po => 
      (po.paymentMode === 'Credit' || (po.paymentMode === 'Advance' && calculatePOPaymentDetails(po).paymentStatus === 'Pending Advance')) &&
      po.status !== 'CANCELLED' && 
      po.status !== 'REJECTED' && 
      po.status !== 'DRAFT'
    );
  }, [pos]);

  // 2. Main Vendor Data & KPIs
  const { vendorData, globalKpis, allMaterialOutstandings } = useMemo(() => {
    const vData: Record<string, {
      vendor: Vendor;
      pos: PurchaseOrder[];
      totalPurchase: number;
      amountPaid: number;
      outstanding: number;
      overdue: number;
      pendingAdvance: number;
      lastPaymentDate?: string;
    }> = {};

    let totalPurchase = 0;
    let amountPaid = 0;
    let outstanding = 0;
    let overdue = 0;
    let pendingAdvance = 0;
    let vendorsWithOutstanding = 0;
    let totalCreditPos = 0;

    const materials: any[] = [];

    activePos.forEach(po => {
      const vendor = vendors.find(v => v.id === po.vendorId);
      if (!vendor) return;

      if (selectedProjectId !== 'ALL' && po.projectId !== selectedProjectId) return;
      if (dateFrom && new Date(po.createdAt) < new Date(dateFrom)) return;
      if (dateTo && new Date(po.createdAt) > new Date(dateTo + 'T23:59:59')) return;

      const details = calculatePOPaymentDetails(po);
      
      let isOverdue = false;
      const today = new Date();
      today.setHours(0,0,0,0);
      let isDueThisMonth = false;

      if (po.paymentDueDate) {
        const dueDate = new Date(po.paymentDueDate);
        isOverdue = dueDate < today && details.outstandingAmount > 0;
        if (dueDate.getMonth() === today.getMonth() && dueDate.getFullYear() === today.getFullYear()) {
          isDueThisMonth = true;
        }
      }

      if (dueThisMonth && !isDueThisMonth) return;
      if (paymentStatus !== 'ALL') {
        const pStatus = details.paymentStatus;
        if (paymentStatus === 'Overdue' && !isOverdue) return;
        if (paymentStatus === 'Pending' && pStatus !== 'Pending' && pStatus !== 'Pending Advance') return;
        if (paymentStatus === 'Partial' && pStatus !== 'Partially Paid') return;
        if (paymentStatus === 'Paid' && pStatus !== 'Paid') return;
      }

      // Material Breakdown for this PO
      const matLines = getMaterialOutstandings(po);
      
      let poIncluded = false;
      matLines.forEach(ml => {
        if (materialSearch && !ml.materialName.toLowerCase().includes(materialSearch.toLowerCase())) return;
        if (showOutstandingOnly && ml.lineOutstanding <= 0) return;
        poIncluded = true;
        materials.push({
          ...ml,
          poId: po.id,
          poNumber: po.poNumber,
          vendorId: vendor.id,
          vendorName: vendor.name,
          paymentMode: po.paymentMode
        });
      });

      // Filter Vendor table strictly if OutstandingOnly is on
      if (showOutstandingOnly && details.outstandingAmount <= 0) return;
      if (selectedVendorId !== 'ALL' && selectedVendorId !== vendor.id) return;
      
      // If we are filtering by material, and this PO doesn't have it, skip
      if (materialSearch && !poIncluded) return;

      if (!vData[po.vendorId]) {
        vData[po.vendorId] = {
          vendor,
          pos: [],
          totalPurchase: 0,
          amountPaid: 0,
          outstanding: 0,
          overdue: 0,
          pendingAdvance: 0,
          lastPaymentDate: undefined
        };
      }

      vData[po.vendorId].pos.push(po);
      vData[po.vendorId].totalPurchase += details.totalPoAmount;
      vData[po.vendorId].amountPaid += details.amountPaid;

      if (po.paymentMode === 'Credit') {
        vData[po.vendorId].outstanding += details.outstandingAmount;
        if (isOverdue) {
          vData[po.vendorId].overdue += details.outstandingAmount;
        }
      } else if (po.paymentMode === 'Advance' && details.paymentStatus === 'Pending Advance') {
        vData[po.vendorId].pendingAdvance += details.outstandingAmount;
      }

      if (details.lastPaymentDate) {
        const currLast = vData[po.vendorId].lastPaymentDate;
        if (!currLast || new Date(details.lastPaymentDate) > new Date(currLast)) {
          vData[po.vendorId].lastPaymentDate = details.lastPaymentDate;
        }
      }
    });

    const vList = Object.values(vData).sort((a, b) => b.outstanding - a.outstanding);

    vList.forEach(curr => {
      totalPurchase += curr.totalPurchase;
      amountPaid += curr.amountPaid;
      outstanding += curr.outstanding;
      pendingAdvance += curr.pendingAdvance;
      overdue += curr.overdue;
      if (curr.outstanding > 0) vendorsWithOutstanding++;
      totalCreditPos += curr.pos.filter(p => p.paymentMode === 'Credit').length;
    });

    return { 
      vendorData: vList, 
      globalKpis: { totalPurchase, amountPaid, outstanding, pendingAdvance, overdue, vendorsWithOutstanding, totalCreditPos },
      allMaterialOutstandings: materials
    };
  }, [activePos, vendors, selectedProjectId, dateFrom, dateTo, dueThisMonth, paymentStatus, selectedVendorId, materialSearch, showOutstandingOnly]);


  // Global Material View Aggregation
  const globalMaterialAggregation = useMemo(() => {
    const agg: Record<string, any> = {};
    allMaterialOutstandings.forEach(ml => {
      const key = \`\${ml.materialName}_\${ml.vendorId}\`;
      if (!agg[key]) {
        agg[key] = {
          materialName: ml.materialName,
          vendorName: ml.vendorName,
          pendingQty: 0,
          uom: ml.uom || 'Unit',
          outstandingValue: 0,
          poIds: new Set()
        };
      }
      agg[key].pendingQty += ml.pendingQty;
      
      // Only count financial outstanding if it's credit
      if (ml.paymentMode === 'Credit') {
        agg[key].outstandingValue += ml.lineOutstanding;
      }
      agg[key].poIds.add(ml.poId);
    });
    
    return Object.values(agg).map(a => ({
      ...a,
      poCount: a.poIds.size
    })).sort((a, b) => b.outstandingValue - a.outstandingValue);
  }, [allMaterialOutstandings]);


  // Detail View Data (Single Vendor)
  const detailData = useMemo(() => {
    if (!viewingVendorId) return null;
    const vInfo = vendorData.find(v => v.vendor.id === viewingVendorId);
    if (!vInfo) return null;

    // PO-wise Ledger
    const poLedger = vInfo.pos.map(po => {
      const details = calculatePOPaymentDetails(po);
      return { po, details, materialLines: getMaterialOutstandings(po) };
    }).sort((a, b) => new Date(b.po.createdAt).getTime() - new Date(a.po.createdAt).getTime());

    // Material-wise Summary for this vendor
    const matAgg: Record<string, any> = {};
    let outstandingMaterialsCount = 0;
    
    poLedger.forEach(({ materialLines, po }) => {
      materialLines.forEach(ml => {
        if (showOutstandingOnly && ml.lineOutstanding <= 0) return;
        
        if (!matAgg[ml.materialName]) {
          matAgg[ml.materialName] = { materialName: ml.materialName, outstandingValue: 0, pendingQty: 0, uom: ml.uom };
          if (ml.lineOutstanding > 0) outstandingMaterialsCount++;
        }
        matAgg[ml.materialName].pendingQty += ml.pendingQty;
        if (po.paymentMode === 'Credit') {
          matAgg[ml.materialName].outstandingValue += ml.lineOutstanding;
        }
      });
    });

    const outstandingPosCount = poLedger.filter(p => p.details.outstandingAmount > 0).length;

    return {
      vendor: vInfo.vendor,
      kpis: {
        totalPOValue: vInfo.totalPurchase,
        totalPaid: vInfo.amountPaid,
        totalOutstanding: vInfo.outstanding,
        outstandingPos: outstandingPosCount,
        outstandingMaterials: outstandingMaterialsCount
      },
      poLedger,
      materialSummary: Object.values(matAgg).sort((a, b) => b.outstandingValue - a.outstandingValue)
    };
  }, [viewingVendorId, vendorData, showOutstandingOnly]);


  // PDF Export
  const exportPDF = () => {
    const doc = new jsPDF('landscape');
    
    if (!viewingVendorId) {
      // Global Export
      doc.setFontSize(16);
      doc.text("Vendor Credit Report", 14, 20);
      doc.setFontSize(10);
      doc.text(\`Generated: \${new Date().toLocaleString()}\`, 14, 28);
      doc.text(\`Total Credit POs: \${globalKpis.totalCreditPos}\`, 14, 36);
      doc.text(\`Total Outstanding: INR \${globalKpis.outstanding.toLocaleString()}\`, 14, 44);

      if (mainView === 'vendor') {
        autoTable(doc, {
          startY: 55,
          head: [['Vendor Name', 'POs', 'Total Purchase', 'Amount Paid', 'Credit Out.', 'Pend. Adv.', 'Overdue']],
          body: vendorData.map(v => [
            v.vendor.name,
            v.pos.length.toString(),
            v.totalPurchase.toLocaleString(),
            v.amountPaid.toLocaleString(),
            v.outstanding.toLocaleString(),
            v.pendingAdvance.toLocaleString(),
            v.overdue.toLocaleString()
          ]),
          theme: 'grid',
          headStyles: { fillColor: [15, 23, 42] }
        });
      } else {
        autoTable(doc, {
          startY: 55,
          head: [['Material', 'Vendor', 'Pending Qty', 'Outstanding Value', 'PO Count']],
          body: globalMaterialAggregation.map(m => [
            m.materialName,
            m.vendorName,
            \`\${m.pendingQty} \${m.uom}\`,
            m.outstandingValue.toLocaleString(),
            m.poCount.toString()
          ]),
          theme: 'grid',
          headStyles: { fillColor: [15, 23, 42] }
        });
      }
      doc.save('Vendor_Credit_Report.pdf');
    } else if (detailData) {
      // Vendor Detail Export
      doc.setFontSize(16);
      doc.text(\`Vendor Credit Ledger: \${detailData.vendor.name}\`, 14, 20);
      doc.setFontSize(10);
      doc.text(\`Total Outstanding: INR \${detailData.kpis.totalOutstanding.toLocaleString()}\`, 14, 30);
      
      let currentY = 40;

      // Print POs and Material Breakdowns
      detailData.poLedger.forEach(({ po, details, materialLines }) => {
        if (showOutstandingOnly && details.outstandingAmount <= 0) return;

        autoTable(doc, {
          startY: currentY,
          head: [[\`PO Number: \${po.poNumber}\`, 'Date', 'Project', 'PO Total', 'Paid', 'Outstanding', 'Status']],
          body: [[
            po.poNumber,
            new Date(po.createdAt).toLocaleDateString(),
            projects.find(p => p.id === po.projectId)?.name || 'Unknown',
            details.totalPoAmount.toLocaleString(),
            details.amountPaid.toLocaleString(),
            details.outstandingAmount.toLocaleString(),
            details.paymentStatus
          ]],
          theme: 'plain',
          headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' }
        });
        
        currentY = (doc as any).lastAutoTable.finalY + 2;

        const matBody = materialLines
          .filter(ml => !showOutstandingOnly || ml.lineOutstanding > 0)
          .map(ml => [
            ml.materialName,
            \`\${ml.quantityOrdered} \${ml.uom}\`,
            ml.linePayable.toLocaleString(),
            ml.linePaidAmount.toLocaleString(),
            ml.lineOutstanding.toLocaleString()
          ]);

        if (matBody.length > 0) {
          autoTable(doc, {
            startY: currentY,
            head: [['Material', 'Qty', 'Payable Value', 'Paid Allocation', 'Outstanding']],
            body: matBody,
            theme: 'grid',
            styles: { fontSize: 8 },
            margin: { left: 20 }
          });
          currentY = (doc as any).lastAutoTable.finalY + 10;
        } else {
          currentY += 10;
        }
      });
      doc.save(\`Credit_Ledger_\${detailData.vendor.name.replace(/\\s+/g, '_')}.pdf\`);
    }
  };

  const exportExcel = () => {
    if (!viewingVendorId) {
      const wb = XLSX.utils.book_new();
      
      const vData = vendorData.map(v => ({
        'Vendor Name': v.vendor.name,
        'POs': v.pos.length,
        'Total Purchase': v.totalPurchase,
        'Amount Paid': v.amountPaid,
        'Credit Outstanding': v.outstanding,
        'Pending Advance': v.pendingAdvance,
        'Overdue': v.overdue
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(vData), 'Vendor Summary');
      
      const mData = globalMaterialAggregation.map(m => ({
        'Material': m.materialName,
        'Vendor': m.vendorName,
        'Pending Qty': m.pendingQty,
        'UOM': m.uom,
        'Outstanding Value': m.outstandingValue,
        'PO Count': m.poCount
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(mData), 'Material Outstanding');

      XLSX.writeFile(wb, 'Vendor_Credit_Report.xlsx');
    } else if (detailData) {
      const wb = XLSX.utils.book_new();
      
      const poData = detailData.poLedger.map(({ po, details }) => ({
        'PO Number': po.poNumber,
        'Date': new Date(po.createdAt).toLocaleDateString(),
        'Mode': po.paymentMode,
        'Total Amount': details.totalPoAmount,
        'Paid': details.amountPaid,
        'Outstanding': details.outstandingAmount,
        'Status': details.paymentStatus
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(poData), 'PO Outstanding');

      const matData: any[] = [];
      detailData.poLedger.forEach(({ po, materialLines }) => {
        materialLines.forEach(ml => {
          matData.push({
            'PO Number': po.poNumber,
            'Material': ml.materialName,
            'Ordered Qty': ml.quantityOrdered,
            'Pending Qty': ml.pendingQty,
            'Payable Value': ml.linePayable,
            'Allocated Paid': ml.linePaidAmount,
            'Outstanding': ml.lineOutstanding,
            'Status': ml.paymentStatus
          });
        });
      });
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(matData), 'Material Breakdown');
      XLSX.writeFile(wb, \`Ledger_\${detailData.vendor.name}.xlsx\`);
    }
  };


  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-7xl w-[95vw] h-[90vh] flex flex-col p-0 gap-0 overflow-hidden bg-slate-50">
        <DialogHeader className="px-6 py-4 border-b border-slate-200 bg-white shrink-0 flex flex-row items-center justify-between">
          <div className="flex items-center gap-3">
            {viewingVendorId && (
              <Button variant="ghost" size="icon" onClick={() => setViewingVendorId(null)} className="h-8 w-8 text-slate-500 hover:text-slate-900 rounded-full">
                <ArrowLeft className="w-5 h-5" />
              </Button>
            )}
            <div>
              <DialogTitle className="text-xl font-black text-slate-900 flex items-center gap-2">
                {viewingVendorId && detailData ? \`\${detailData.vendor.name} - Credit Ledger\` : 'Vendor Credit Report'}
              </DialogTitle>
              <p className="text-xs text-slate-500 font-medium mt-0.5">Track vendor liabilities and outstanding credit payments.</p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={exportPDF} className="h-8 text-xs font-bold gap-2">
              <FileText className="w-3.5 h-3.5" /> PDF Export
            </Button>
            <Button variant="outline" size="sm" onClick={exportExcel} className="h-8 text-xs font-bold gap-2">
              <Download className="w-3.5 h-3.5" /> Excel Export
            </Button>
            <Button variant="ghost" size="icon" className="h-8 w-8 ml-2 text-slate-400 hover:text-slate-600 rounded-full" onClick={handleClose}>
              <X className="w-5 h-5" />
            </Button>
          </div>
        </DialogHeader>

        <div className="flex-1 flex flex-col p-4 gap-4 overflow-hidden">
          
          {!viewingVendorId ? (
            <>
              {/* Main Report KPIs */}
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3 shrink-0">
                <Card title="Total Purchase" value={\`₹\${globalKpis.totalPurchase.toLocaleString()}\`} icon={<IndianRupee className="w-4 h-4 text-slate-600" />} color="slate" />
                <Card title="Amount Paid" value={\`₹\${globalKpis.amountPaid.toLocaleString()}\`} icon={<CreditCard className="w-4 h-4 text-emerald-600" />} color="emerald" />
                <Card title="Credit Outstand." value={\`₹\${globalKpis.outstanding.toLocaleString()}\`} icon={<TrendingUp className="w-4 h-4 text-orange-600" />} color="orange" />
                <Card title="Overdue Amt" value={\`₹\${globalKpis.overdue.toLocaleString()}\`} icon={<Clock className="w-4 h-4 text-rose-600" />} color="rose" />
                <Card title="Pending Advance" value={\`₹\${globalKpis.pendingAdvance.toLocaleString()}\`} icon={<Box className="w-4 h-4 text-indigo-600" />} color="indigo" />
                <Card title="Vendors Pending" value={globalKpis.vendorsWithOutstanding.toString()} icon={<Users className="w-4 h-4 text-blue-600" />} color="blue" />
                <Card title="Credit POs" value={globalKpis.totalCreditPos.toString()} icon={<FileText className="w-4 h-4 text-slate-600" />} color="slate" />
              </div>

              {/* View Toggle & Filters */}
              <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-sm flex flex-col gap-3 shrink-0">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex p-1 bg-slate-100 rounded-lg">
                    <button 
                      onClick={() => setMainView('vendor')}
                      className={cn("px-4 py-1.5 text-xs font-bold uppercase rounded-md transition-all", mainView === 'vendor' ? "bg-white shadow-sm text-slate-900" : "text-slate-500 hover:text-slate-700")}
                    >
                      Vendor View
                    </button>
                    <button 
                      onClick={() => setMainView('material')}
                      className={cn("px-4 py-1.5 text-xs font-bold uppercase rounded-md transition-all", mainView === 'material' ? "bg-white shadow-sm text-slate-900" : "text-slate-500 hover:text-slate-700")}
                    >
                      Material View
                    </button>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-2">
                      <Switch checked={showOutstandingOnly} onCheckedChange={setShowOutstandingOnly} id="outOnlyMain" />
                      <Label htmlFor="outOnlyMain" className="text-xs font-bold text-slate-700 cursor-pointer">Outstanding Only</Label>
                    </div>
                  </div>
                </div>
                
                <div className="flex flex-wrap gap-4 items-end">
                  <div className="space-y-1.5 w-48">
                    <Label className="text-[10px] font-bold uppercase text-slate-500">Vendor</Label>
                    <Select value={selectedVendorId} onValueChange={setSelectedVendorId}>
                      <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">All Vendors</SelectItem>
                        {vendors.map(v => <SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5 w-48">
                    <Label className="text-[10px] font-bold uppercase text-slate-500">Project</Label>
                    <Select value={selectedProjectId} onValueChange={setSelectedProjectId}>
                      <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">All Projects</SelectItem>
                        {projects.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5 w-48">
                    <Label className="text-[10px] font-bold uppercase text-slate-500">Material Search</Label>
                    <Input className="h-8 text-xs" placeholder="Search material..." value={materialSearch} onChange={e => setMaterialSearch(e.target.value)} />
                  </div>
                  <div className="space-y-1.5 w-32">
                    <Label className="text-[10px] font-bold uppercase text-slate-500">From Date</Label>
                    <Input type="date" className="h-8 text-xs" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
                  </div>
                  <div className="space-y-1.5 w-32">
                    <Label className="text-[10px] font-bold uppercase text-slate-500">To Date</Label>
                    <Input type="date" className="h-8 text-xs" value={dateTo} onChange={e => setDateTo(e.target.value)} />
                  </div>
                  <Button variant="ghost" onClick={resetFilters} className="h-8 text-xs text-slate-500 hover:text-slate-900 ml-auto">
                    <FilterX className="w-3.5 h-3.5 mr-1.5" /> Reset
                  </Button>
                </div>
              </div>

              {/* Data Table */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm flex-1 flex flex-col min-h-0">
                <div className="overflow-auto flex-1">
                  <Table>
                    {mainView === 'vendor' ? (
                      <>
                        <TableHeader className="sticky top-0 bg-slate-50 z-10 shadow-sm">
                          <TableRow className="text-[10px] uppercase font-mono tracking-wider">
                            <TableHead>Vendor Name</TableHead>
                            <TableHead className="text-center">Credit POs</TableHead>
                            <TableHead className="text-right">Total Purchase</TableHead>
                            <TableHead className="text-right">Amount Paid</TableHead>
                            <TableHead className="text-right">Credit Outstanding</TableHead>
                            <TableHead className="text-right">Pending Advance</TableHead>
                            <TableHead className="text-right">Overdue</TableHead>
                            <TableHead className="text-center">Action</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {vendorData.length === 0 ? (
                            <TableRow><TableCell colSpan={8} className="text-center py-8 text-slate-500">No records found.</TableCell></TableRow>
                          ) : (
                            vendorData.map((v) => {
                              let highlightColor = "text-emerald-600";
                              if (v.overdue > 0) highlightColor = "text-red-600";
                              else if (v.outstanding > 0) highlightColor = "text-orange-600";
                              return (
                                <TableRow key={v.vendor.id} className="text-sm hover:bg-slate-50/80">
                                  <TableCell className="font-bold text-slate-900">{v.vendor.name}</TableCell>
                                  <TableCell className="text-center font-mono">{v.pos.length}</TableCell>
                                  <TableCell className="text-right font-mono font-bold text-slate-700">₹{v.totalPurchase.toLocaleString()}</TableCell>
                                  <TableCell className="text-right font-mono text-emerald-600">₹{v.amountPaid.toLocaleString()}</TableCell>
                                  <TableCell className={\`text-right font-mono font-black \${highlightColor}\`}>₹{v.outstanding.toLocaleString()}</TableCell>
                                  <TableCell className="text-right font-mono font-bold text-indigo-600">₹{v.pendingAdvance.toLocaleString()}</TableCell>
                                  <TableCell className={\`text-right font-mono font-bold \${v.overdue > 0 ? 'text-red-600' : 'text-slate-400'}\`}>₹{v.overdue.toLocaleString()}</TableCell>
                                  <TableCell className="text-center">
                                    <Button size="sm" variant="outline" className="h-7 text-[10px] font-bold uppercase tracking-wider" onClick={() => setViewingVendorId(v.vendor.id)}>
                                      <Eye className="w-3.5 h-3.5 mr-1" /> View
                                    </Button>
                                  </TableCell>
                                </TableRow>
                              )
                            })
                          )}
                        </TableBody>
                      </>
                    ) : (
                      <>
                        <TableHeader className="sticky top-0 bg-slate-50 z-10 shadow-sm">
                          <TableRow className="text-[10px] uppercase font-mono tracking-wider">
                            <TableHead>Material</TableHead>
                            <TableHead>Vendor</TableHead>
                            <TableHead className="text-right">Material Pending</TableHead>
                            <TableHead className="text-right">Financial Outstanding</TableHead>
                            <TableHead className="text-center">PO Count</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {globalMaterialAggregation.length === 0 ? (
                            <TableRow><TableCell colSpan={5} className="text-center py-8 text-slate-500">No records found.</TableCell></TableRow>
                          ) : (
                            globalMaterialAggregation.map((m, idx) => (
                              <TableRow key={idx} className="text-sm hover:bg-slate-50/80">
                                <TableCell className="font-bold text-slate-900">{m.materialName}</TableCell>
                                <TableCell className="text-slate-700">{m.vendorName}</TableCell>
                                <TableCell className="text-right font-mono text-slate-600">{m.pendingQty} {m.uom}</TableCell>
                                <TableCell className="text-right font-mono font-bold text-orange-600">₹{m.outstandingValue.toLocaleString()}</TableCell>
                                <TableCell className="text-center font-mono">{m.poCount}</TableCell>
                              </TableRow>
                            ))
                          )}
                        </TableBody>
                      </>
                    )}
                  </Table>
                </div>
              </div>
            </>
          ) : detailData && (
            <>
              {/* Detail View KPIs */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3 shrink-0">
                <Card title="Total PO Value" value={\`₹\${detailData.kpis.totalPOValue.toLocaleString()}\`} icon={<IndianRupee className="w-4 h-4 text-slate-600" />} color="slate" />
                <Card title="Total Paid" value={\`₹\${detailData.kpis.totalPaid.toLocaleString()}\`} icon={<CreditCard className="w-4 h-4 text-emerald-600" />} color="emerald" />
                <Card title="Total Outstanding" value={\`₹\${detailData.kpis.totalOutstanding.toLocaleString()}\`} icon={<TrendingUp className="w-4 h-4 text-orange-600" />} color="orange" />
                <Card title="Outstanding POs" value={detailData.kpis.outstandingPos.toString()} icon={<FileText className="w-4 h-4 text-blue-600" />} color="blue" />
                <Card title="Outstanding Materials" value={detailData.kpis.outstandingMaterials.toString()} icon={<Box className="w-4 h-4 text-indigo-600" />} color="indigo" />
              </div>

              <div className="flex items-center justify-between shrink-0 bg-white p-2 rounded-xl border border-slate-200 shadow-sm">
                <div className="flex p-1 bg-slate-100 rounded-lg">
                  <button 
                    onClick={() => setVendorViewTab('po')}
                    className={cn("px-4 py-1.5 text-xs font-bold uppercase rounded-md transition-all", vendorViewTab === 'po' ? "bg-white shadow-sm text-slate-900" : "text-slate-500 hover:text-slate-700")}
                  >
                    PO-wise Ledger
                  </button>
                  <button 
                    onClick={() => setVendorViewTab('material')}
                    className={cn("px-4 py-1.5 text-xs font-bold uppercase rounded-md transition-all", vendorViewTab === 'material' ? "bg-white shadow-sm text-slate-900" : "text-slate-500 hover:text-slate-700")}
                  >
                    Outstanding by Material
                  </button>
                </div>
                <div className="flex items-center gap-2 px-3">
                  <Switch checked={showOutstandingOnly} onCheckedChange={setShowOutstandingOnly} id="outOnlyDetail" />
                  <Label htmlFor="outOnlyDetail" className="text-xs font-bold text-slate-700 cursor-pointer">Outstanding Only</Label>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm flex-1 flex flex-col min-h-0">
                <div className="overflow-auto flex-1 p-0">
                  {vendorViewTab === 'po' ? (
                    <div className="flex flex-col">
                      {detailData.poLedger.filter(p => !showOutstandingOnly || p.details.outstandingAmount > 0).map(({ po, details, materialLines }) => {
                        const isExpanded = expandedPoId === po.id;
                        return (
                          <div key={po.id} className="border-b border-slate-200 last:border-0">
                            <div 
                              className={cn("px-4 py-3 flex items-center justify-between cursor-pointer hover:bg-slate-50 transition-colors", isExpanded ? "bg-slate-50" : "bg-white")}
                              onClick={() => setExpandedPoId(isExpanded ? null : po.id)}
                            >
                              <div className="flex items-center gap-4">
                                {isExpanded ? <ChevronUp className="w-5 h-5 text-slate-400" /> : <ChevronDown className="w-5 h-5 text-slate-400" />}
                                <div>
                                  <div className="flex items-center gap-2">
                                    <h4 className="font-bold text-slate-900">{po.poNumber}</h4>
                                    <Badge variant="outline" className={cn("text-[10px] uppercase font-bold px-2 py-0", po.paymentMode === 'Credit' ? 'border-orange-200 text-orange-700' : 'border-indigo-200 text-indigo-700')}>{po.paymentMode}</Badge>
                                    <Badge variant="outline" className={cn("text-[10px] uppercase font-bold px-2 py-0", 
                                      details.paymentStatus === 'Paid' ? 'border-emerald-200 text-emerald-700' :
                                      details.paymentStatus === 'Overdue' ? 'border-rose-200 text-rose-700' :
                                      details.paymentStatus === 'Pending Advance' ? 'border-indigo-200 text-indigo-700' :
                                      'border-slate-200 text-slate-700'
                                    )}>{details.paymentStatus}</Badge>
                                  </div>
                                  <p className="text-xs text-slate-500 font-medium mt-0.5">Project: {projects.find(p => p.id === po.projectId)?.name} • {new Date(po.createdAt).toLocaleDateString()}</p>
                                </div>
                              </div>
                              <div className="flex items-center gap-8 text-right">
                                <div>
                                  <p className="text-[10px] uppercase font-bold text-slate-400">Total Value</p>
                                  <p className="font-mono font-bold text-slate-700">₹{details.totalPoAmount.toLocaleString()}</p>
                                </div>
                                <div>
                                  <p className="text-[10px] uppercase font-bold text-slate-400">Paid</p>
                                  <p className="font-mono font-bold text-emerald-600">₹{details.amountPaid.toLocaleString()}</p>
                                </div>
                                <div>
                                  <p className="text-[10px] uppercase font-bold text-slate-400">Outstanding</p>
                                  <p className="font-mono font-black text-rose-600">₹{details.outstandingAmount.toLocaleString()}</p>
                                </div>
                              </div>
                            </div>
                            
                            {isExpanded && (
                              <div className="bg-slate-50 border-t border-slate-200 p-4 pt-2">
                                <h5 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 mt-2">Outstanding Material Breakdown</h5>
                                <div className="border border-slate-200 rounded-lg overflow-hidden bg-white shadow-sm mb-4">
                                  <Table>
                                    <TableHeader className="bg-slate-100">
                                      <TableRow className="text-[10px] uppercase font-mono">
                                        <TableHead>Material</TableHead>
                                        <TableHead className="text-right">Qty</TableHead>
                                        <TableHead className="text-right">Unit Rate</TableHead>
                                        <TableHead className="text-right">Material Value</TableHead>
                                        <TableHead className="text-right">Paid Alloc.</TableHead>
                                        <TableHead className="text-right">Outstanding</TableHead>
                                        <TableHead className="text-center">Status</TableHead>
                                      </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                      {materialLines.filter(ml => !showOutstandingOnly || ml.lineOutstanding > 0).map((ml, idx) => (
                                        <TableRow key={idx} className="text-xs">
                                          <TableCell className="font-bold text-slate-800">{ml.materialName}</TableCell>
                                          <TableCell className="text-right font-mono">{ml.quantityOrdered} {ml.uom}</TableCell>
                                          <TableCell className="text-right font-mono">₹{ml.unitPrice.toLocaleString()}</TableCell>
                                          <TableCell className="text-right font-mono font-medium">₹{ml.linePayable.toLocaleString()}</TableCell>
                                          <TableCell className="text-right font-mono text-emerald-600">₹{ml.linePaidAmount.toLocaleString()}</TableCell>
                                          <TableCell className="text-right font-mono font-bold text-rose-600">₹{ml.lineOutstanding.toLocaleString()}</TableCell>
                                          <TableCell className="text-center">
                                            <Badge variant="outline" className={cn("text-[9px] uppercase px-1.5 py-0", 
                                              ml.paymentStatus === 'Paid' ? 'border-emerald-200 text-emerald-700 bg-emerald-50' : 
                                              ml.paymentStatus === 'Pending Advance' ? 'border-indigo-200 text-indigo-700 bg-indigo-50' :
                                              'border-amber-200 text-amber-700 bg-amber-50'
                                            )}>{ml.paymentStatus}</Badge>
                                          </TableCell>
                                        </TableRow>
                                      ))}
                                    </TableBody>
                                  </Table>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <Table>
                      <TableHeader className="sticky top-0 bg-slate-50 z-10 shadow-sm">
                        <TableRow className="text-[10px] uppercase font-mono tracking-wider">
                          <TableHead>Material</TableHead>
                          <TableHead className="text-right">Material Pending Qty</TableHead>
                          <TableHead className="text-right">Financial Outstanding</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {detailData.materialSummary.length === 0 ? (
                          <TableRow><TableCell colSpan={3} className="text-center py-8 text-slate-500">No outstanding materials found.</TableCell></TableRow>
                        ) : (
                          detailData.materialSummary.map((m, idx) => (
                            <TableRow key={idx} className="text-sm">
                              <TableCell className="font-bold text-slate-900">{m.materialName}</TableCell>
                              <TableCell className="text-right font-mono text-slate-600">{m.pendingQty} {m.uom}</TableCell>
                              <TableCell className="text-right font-mono font-bold text-orange-600">₹{m.outstandingValue.toLocaleString()}</TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  )}
                </div>
              </div>
            </>
          )}

        </div>
      </DialogContent>
    </Dialog>
  );
}

function Card({ title, value, icon, color }: { title: string, value: string, icon: React.ReactNode, color: string }) {
  const bgClasses: Record<string, string> = {
    blue: 'bg-blue-50 border-blue-100',
    emerald: 'bg-emerald-50 border-emerald-100',
    orange: 'bg-orange-50 border-orange-100',
    rose: 'bg-rose-50 border-rose-100',
    indigo: 'bg-indigo-50 border-indigo-100',
    slate: 'bg-slate-50 border-slate-100'
  };
  return (
    <div className={\`p-4 rounded-xl border \${bgClasses[color]} flex flex-col justify-center\`}>
      <div className="flex items-center gap-2 mb-1">
        {icon}
        <h4 className="text-[10px] font-bold uppercase tracking-wider text-slate-600">{title}</h4>
      </div>
      <p className="text-lg font-black text-slate-900 font-mono">{value}</p>
    </div>
  );
}
`;

fs.writeFileSync('src/components/VendorCreditReportModal.tsx', content);

