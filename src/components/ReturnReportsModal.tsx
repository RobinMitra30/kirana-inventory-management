import React, { useState } from 'react';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogDescription,
  DialogFooter 
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { 
  FileSpreadsheet, 
  Download, 
  Printer, 
  Filter, 
  BarChart3, 
  PieChart, 
  FileText,
  Building2,
  Truck,
  Package,
  AlertTriangle
} from 'lucide-react';
import { ProjectReturn, ReturnToVendor, Product, Project, Vendor } from '@/types';
import { toast } from 'sonner';

interface ReturnReportsModalProps {
  isOpen: boolean;
  onClose: () => void;
  storeReturns: ProjectReturn[];
  vendorReturns: ReturnToVendor[];
  products: Product[];
  projects: Project[];
  vendors: Vendor[];
}

export function ReturnReportsModal({
  isOpen,
  onClose,
  storeReturns,
  vendorReturns,
  products,
  projects,
  vendors
}: ReturnReportsModalProps) {
  const [reportType, setReportType] = useState('project');
  const [selectedProjectId, setSelectedProjectId] = useState('ALL');
  const [selectedVendorId, setSelectedVendorId] = useState('ALL');
  const [selectedReason, setSelectedReason] = useState('ALL');

  // Filter store returns
  const filteredStore = storeReturns.filter(ret => {
    if (selectedProjectId !== 'ALL' && ret.projectId !== selectedProjectId) return false;
    if (selectedReason !== 'ALL' && ret.returnType !== selectedReason) return false;
    return true;
  });

  // Filter vendor returns
  const filteredVendor = vendorReturns.filter(rtv => {
    if (selectedVendorId !== 'ALL' && rtv.vendorId !== selectedVendorId) return false;
    return true;
  });

  const exportCSV = () => {
    let csvData = "Return Number,Type,Material,Quantity,Project/Vendor,Status,Reason\n";
    filteredStore.forEach(r => {
      csvData += `"${r.returnNumber}","Store Return","${r.productName}",${r.returnQuantity},"${r.projectName}","${r.status}","${r.returnType}"\n`;
    });
    filteredVendor.forEach(v => {
      csvData += `"${v.rtvNumber}","Vendor Return","${v.productName}",${v.quantity},"${v.vendorName}","${v.status}","${v.reason.replace(/"/g, '""')}"\n`;
    });

    const blob = new Blob([csvData], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `Return_Management_Report_${reportType.toUpperCase()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("CSV Report downloaded successfully!");
  };

  const exportExcel = () => {
    toast.info("Preparing Excel Spreadsheet export...");
    setTimeout(() => {
      exportCSV();
    }, 500);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <Dialog open={isOpen} onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-w-5xl max-h-[92vh] overflow-y-auto p-0 rounded-3xl border-slate-200 shadow-2xl bg-slate-50/50">
        
        {/* Header */}
        <div className="bg-slate-900 text-white p-6 md:p-8 rounded-t-3xl flex justify-between items-center">
          <div>
            <Badge className="bg-primary/20 text-primary-foreground border-primary/30 font-black italic text-[10px] uppercase mb-2">
              Enterprise Analytics & Reporting
            </Badge>
            <h2 className="text-2xl font-black text-white flex items-center gap-2">
              <BarChart3 className="w-6 h-6 text-primary" /> Return Management Master Reports
            </h2>
            <p className="text-xs text-slate-400 mt-1">Export custom audit & financial return reports across all sites</p>
          </div>

          <div className="flex gap-2">
            <Button size="sm" variant="outline" className="bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700 rounded-xl font-bold" onClick={exportCSV}>
              <Download className="w-4 h-4 mr-1.5" /> CSV
            </Button>
            <Button size="sm" variant="outline" className="bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700 rounded-xl font-bold" onClick={exportExcel}>
              <FileSpreadsheet className="w-4 h-4 mr-1.5 text-emerald-400" /> Excel
            </Button>
            <Button size="sm" className="bg-primary text-white rounded-xl font-bold" onClick={handlePrint}>
              <Printer className="w-4 h-4 mr-1.5" /> Print
            </Button>
          </div>
        </div>

        <div className="p-6 md:p-8 space-y-6">
          {/* Preset Buttons */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Button 
              variant={reportType === 'project' ? 'default' : 'outline'}
              className="rounded-2xl h-12 font-bold justify-start px-4 text-xs"
              onClick={() => setReportType('project')}
            >
              <Building2 className="w-4 h-4 mr-2" /> Return by Project
            </Button>

            <Button 
              variant={reportType === 'vendor' ? 'default' : 'outline'}
              className="rounded-2xl h-12 font-bold justify-start px-4 text-xs"
              onClick={() => setReportType('vendor')}
            >
              <Truck className="w-4 h-4 mr-2" /> Return by Vendor
            </Button>

            <Button 
              variant={reportType === 'material' ? 'default' : 'outline'}
              className="rounded-2xl h-12 font-bold justify-start px-4 text-xs"
              onClick={() => setReportType('material')}
            >
              <Package className="w-4 h-4 mr-2" /> Return by Material
            </Button>

            <Button 
              variant={reportType === 'damaged' ? 'default' : 'outline'}
              className="rounded-2xl h-12 font-bold justify-start px-4 text-xs"
              onClick={() => setReportType('damaged')}
            >
              <AlertTriangle className="w-4 h-4 mr-2 text-rose-500" /> Damaged Materials Audit
            </Button>
          </div>

          {/* Filters Bar */}
          <Card className="rounded-2xl border-slate-200 bg-white p-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="text-xs font-bold text-slate-500 uppercase block mb-1">Filter by Project</label>
                <Select value={selectedProjectId} onValueChange={setSelectedProjectId}>
                  <SelectTrigger className="rounded-xl">
                    <SelectValue placeholder="All Projects" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Projects & Sites</SelectItem>
                    {projects.map(p => (
                      <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 uppercase block mb-1">Filter by Vendor</label>
                <Select value={selectedVendorId} onValueChange={setSelectedVendorId}>
                  <SelectTrigger className="rounded-xl">
                    <SelectValue placeholder="All Vendors" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Vendor Suppliers</SelectItem>
                    {vendors.map(v => (
                      <SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 uppercase block mb-1">Filter by Category</label>
                <Select value={selectedReason} onValueChange={setSelectedReason}>
                  <SelectTrigger className="rounded-xl">
                    <SelectValue placeholder="All Return Reasons" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Return Reasons</SelectItem>
                    <SelectItem value="UNUSED_MATERIAL">Unused Material</SelectItem>
                    <SelectItem value="EXCESS_MATERIAL">Excess Material</SelectItem>
                    <SelectItem value="DAMAGED_MATERIAL">Damaged Material</SelectItem>
                    <SelectItem value="WRONG_MATERIAL">Wrong Material</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </Card>

          {/* Table Data */}
          <Card className="rounded-2xl border-slate-200 bg-white overflow-hidden shadow-sm">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead className="font-bold text-slate-900">Return #</TableHead>
                  <TableHead className="font-bold text-slate-900">Type</TableHead>
                  <TableHead className="font-bold text-slate-900">Material</TableHead>
                  <TableHead className="font-bold text-slate-900 text-right">Quantity</TableHead>
                  <TableHead className="font-bold text-slate-900">Project / Vendor</TableHead>
                  <TableHead className="font-bold text-slate-900">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredStore.map(r => (
                  <TableRow key={r.id}>
                    <TableCell className="font-mono font-bold text-slate-900">{r.returnNumber}</TableCell>
                    <TableCell><Badge variant="outline">Store Return</Badge></TableCell>
                    <TableCell className="font-bold">{r.productName}</TableCell>
                    <TableCell className="text-right font-mono font-bold">{r.returnQuantity}</TableCell>
                    <TableCell>{r.projectName}</TableCell>
                    <TableCell><Badge>{r.status}</Badge></TableCell>
                  </TableRow>
                ))}

                {filteredVendor.map(v => (
                  <TableRow key={v.id}>
                    <TableCell className="font-mono font-bold text-primary">{v.rtvNumber}</TableCell>
                    <TableCell><Badge className="bg-blue-100 text-blue-800">Vendor RTV</Badge></TableCell>
                    <TableCell className="font-bold">{v.productName}</TableCell>
                    <TableCell className="text-right font-mono font-bold">{v.quantity}</TableCell>
                    <TableCell>{v.vendorName}</TableCell>
                    <TableCell><Badge>{v.status}</Badge></TableCell>
                  </TableRow>
                ))}

                {filteredStore.length === 0 && filteredVendor.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-12 text-slate-400 font-bold">
                      No returns match the selected report criteria
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>
        </div>

        <DialogFooter className="p-6 bg-slate-100 border-t border-slate-200 rounded-b-3xl">
          <Button variant="outline" className="rounded-xl font-bold" onClick={onClose}>
            Close Report Viewer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
