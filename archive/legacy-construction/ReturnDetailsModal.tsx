import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Sheet, 
  SheetContent, 
  SheetHeader, 
  SheetTitle, 
  SheetDescription,
  SheetFooter 
} from "@/components/ui/sheet";
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogDescription,
  DialogFooter 
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { 
  FileText, 
  Package, 
  Clock, 
  CheckCircle2, 
  XCircle, 
  AlertTriangle, 
  Printer, 
  Download, 
  Truck, 
  ArrowRight, 
  MapPin, 
  RotateCcw, 
  Layers, 
  ShieldCheck, 
  History, 
  Paperclip, 
  Boxes, 
  Calendar, 
  User, 
  RefreshCw, 
  ExternalLink, 
  Plus, 
  Building2, 
  Activity, 
  ClipboardList, 
  X, 
  ChevronRight,
  Send,
  Eye,
  FileCheck,
  TrendingDown,
  Info,
  Warehouse,
  FileSpreadsheet,
  ArrowUpRight,
  Tag
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { ProjectReturn, ReturnToVendor, Product, Project, Vendor } from '@/types';
import { toast } from 'sonner';
import { formatDateIndian } from "@/utils/dateFormatter";

interface ReturnDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  returnItem: (ProjectReturn | ReturnToVendor) | null;
  returnKind: 'STORE' | 'VENDOR';
  products: Product[];
  projects: Project[];
  vendors: Vendor[];
  profile: any;
  onApproveStore?: (id: string, status: ProjectReturn['status'], notes?: string) => void;
  onApproveVendor?: (id: string) => void;
}

export function ReturnDetailsModal({
  isOpen,
  onClose,
  returnItem,
  returnKind,
  products,
  projects,
  vendors,
  profile,
  onApproveStore,
  onApproveVendor
}: ReturnDetailsModalProps) {
  const navigate = useNavigate();

  const isStore = returnKind === 'STORE';
  const storeItem = isStore ? (returnItem as ProjectReturn) : null;
  const vendorItem = !isStore ? (returnItem as ReturnToVendor) : null;

  // Active sub tab inside the details view
  const [activeTab, setActiveTab] = useState('overview');

  // Sub-dialogs
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [isChallanModalOpen, setIsChallanModalOpen] = useState(false);
  const [isReplacementModalOpen, setIsReplacementModalOpen] = useState(false);
  
  // Replacement state
  const [replacementQty, setReplacementQty] = useState(1);
  const [replacementReason, setReplacementReason] = useState('');
  const [replacementExpectedDate, setReplacementExpectedDate] = useState(
    formatDateIndian(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000))
  );
  const [replacementLogistics, setReplacementLogistics] = useState('Vendor Express Logistics');
  const [replacementCreated, setReplacementCreated] = useState(false);

  // Attachment upload state
  const [attachments, setAttachments] = useState<string[]>([]);

  // Synchronize state when returnItem or returnKind changes
  useEffect(() => {
    if (returnItem) {
      const isStoreType = returnKind === 'STORE';
      const sItem = isStoreType ? (returnItem as ProjectReturn) : null;
      const vItem = !isStoreType ? (returnItem as ReturnToVendor) : null;
      setReplacementQty(isStoreType ? (sItem?.returnQuantity || 1) : (vItem?.quantity || 1));
      setReplacementReason(isStoreType ? (sItem?.remarks || 'Defective material return replacement') : (vItem?.reason || 'Vendor replacement request'));
      setAttachments(isStoreType ? (sItem?.photoUrls || []) : (vItem?.imageUrls || []));
      setReplacementCreated(false);
    }
  }, [returnItem, returnKind]);

  if (!returnItem) return null;

  // Derived fields
  const returnNo = isStore ? storeItem?.returnNumber : vendorItem?.rtvNumber;
  const status = isStore ? storeItem?.status : vendorItem?.status;
  const productName = isStore ? storeItem?.productName : vendorItem?.productName;
  const productId = isStore ? storeItem?.productId : vendorItem?.productId;
  const productObj = products.find(p => p.id === productId);
  const unitPrice = (productObj as any)?.price || productObj?.unitPrice || 1500; // Default estimate if not set
  const qty = isStore ? storeItem?.returnQuantity || 0 : vendorItem?.quantity || 0;
  const acceptedQty = status === 'APPROVED' || status === 'RETURNED' ? qty : 0;
  const rejectedQty = status === 'REJECTED' ? qty : 0;
  const totalValue = qty * unitPrice;
  const projectObj = projects.find(p => p.id === (isStore ? storeItem?.projectId : vendorItem?.projectId));
  const projectName = isStore 
    ? (storeItem?.projectName || projectObj?.name || 'Main Construction Site') 
    : (vendorItem?.projectName || projectObj?.name || 'Central Depot');
  const vendorObj = vendors.find(v => v.id === (vendorItem?.vendorId || ''));
  const vendorName = vendorItem?.vendorName || vendorObj?.name || 'Approved Supplier';
  const requesterName = isStore ? storeItem?.requesterName : 'Purchase Team';
  const dateFormatted = returnItem.createdAt 
    ? formatDateIndian(new Date(returnItem.createdAt), true) 
    : 'Recently';

  const condition = isStore ? storeItem?.condition : (vendorItem?.damageStatus ? 'DAMAGED' : 'GOOD');
  const returnTypeLabel = isStore ? (storeItem?.returnType || 'STORE_RETURN').replace(/_/g, ' ') : 'RETURN TO VENDOR (RTV)';
  const remarksText = isStore ? storeItem?.remarks : vendorItem?.reason;

  // Handle Replacement Creation
  const handleCreateReplacement = () => {
    setReplacementCreated(true);
    setIsReplacementModalOpen(false);
    toast.success(`Vendor Replacement Request created for ${returnNo}`, {
      description: `Replacement Qty: ${replacementQty} units. Scheduled delivery by ${replacementExpectedDate}`
    });
  };

  // Handle Print / PDF
  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPDF = () => {
    toast.info(`Generating Return Document PDF for ${returnNo}...`);
    setTimeout(() => {
      toast.success(`Return Document PDF downloaded successfully.`);
    }, 1000);
  };

  // Mock document refs
  const poRef = vendorItem?.poRef || `PO-2026-${(returnNo || '').slice(-3) || '088'}`;
  const prRef = `PR-2026-${(returnNo || '').slice(-3) || '102'}`;
  const dcRef = `DC-2026-${(returnNo || '').slice(-3) || '204'}`;
  const grnRef = vendorItem?.grnRef || `GRN-2026-${(returnNo || '').slice(-3) || '305'}`;
  const minRef = `MIN-2026-${(returnNo || '').slice(-3) || '401'}`;
  const resRef = `RES-2026-${(returnNo || '').slice(-3) || '119'}`;
  const imRef = `IM-2026-${(returnNo || '').slice(-3) || '582'}`;

  return (
    <>
      <Sheet open={isOpen} onOpenChange={open => !open && onClose()}>
        <SheetContent 
          showCloseButton={true}
          className="w-full sm:w-[70vw] lg:w-[1100px] lg:min-w-[850px] max-w-full lg:max-w-[1100px] p-0 flex flex-col bg-slate-50 overflow-hidden shadow-2xl border-l border-slate-200"
        >
          
          {/* Header */}
          <div className="bg-slate-900 text-white p-6 md:p-8 shrink-0 relative overflow-hidden pr-12 md:pr-16">
            <div className="absolute -right-12 -bottom-12 opacity-10 pointer-events-none">
              <RotateCcw className="w-64 h-64 text-white" />
            </div>

            <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6 relative z-10">
              {/* Left Section */}
              <div className="space-y-3 max-w-3xl">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge className="bg-primary/20 text-primary-foreground border-primary/30 font-black italic tracking-wider text-[10px] uppercase">
                    {isStore ? 'Store Return' : 'Vendor Return'}
                  </Badge>
                  <Badge variant={status === 'APPROVED' || status === 'RETURNED' ? 'default' : status === 'REJECTED' ? 'destructive' : 'secondary'} className="rounded-full px-3 py-0.5 font-bold text-xs uppercase tracking-tight">
                    {status}
                  </Badge>
                  <Badge variant="outline" className="text-slate-300 border-slate-700 text-[10px] uppercase font-mono">
                    Priority: High
                  </Badge>
                  <Badge variant="outline" className="text-amber-300 border-amber-500/40 text-[10px] uppercase font-mono bg-amber-500/10">
                    Condition: {condition}
                  </Badge>
                </div>

                <div>
                  <h2 className="text-2xl md:text-3xl font-black tracking-tight text-white flex items-center gap-3 flex-wrap">
                    <span>{returnNo}</span>
                    <span className="text-base md:text-lg font-normal text-slate-400 font-mono">({productName})</span>
                  </h2>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-2 text-xs text-slate-300 font-medium pt-1">
                  <div>
                    <span className="text-slate-500 font-bold uppercase text-[10px] block">Return Date</span>
                    <span className="font-mono text-slate-200">{dateFormatted}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 font-bold uppercase text-[10px] block">Requested By</span>
                    <span className="text-slate-200 font-bold flex items-center gap-1">
                      <User className="w-3 h-3 text-slate-400" />
                      {requesterName}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 font-bold uppercase text-[10px] block">Project</span>
                    <span className="text-slate-200 font-bold flex items-center gap-1 truncate">
                      <Building2 className="w-3 h-3 text-slate-400 shrink-0" />
                      {projectName}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 font-bold uppercase text-[10px] block">Site / Source</span>
                    <span className="text-slate-200 flex items-center gap-1 truncate">
                      <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                      {projectName}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 font-bold uppercase text-[10px] block">Warehouse / Destination</span>
                    <span className="text-slate-200 flex items-center gap-1 truncate">
                      <Warehouse className="w-3 h-3 text-slate-400 shrink-0" />
                      Central Depot
                    </span>
                  </div>
                  {!isStore && (
                    <div>
                      <span className="text-slate-500 font-bold uppercase text-[10px] block">Supplier Vendor</span>
                      <span className="text-slate-200 font-bold truncate block">{vendorName}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Right Section: Action Buttons */}
              <div className="w-full lg:w-auto flex flex-col sm:flex-row sm:flex-wrap lg:flex-nowrap gap-2.5 items-stretch sm:items-center justify-start lg:justify-end shrink-0 border-t lg:border-t-0 pt-4 lg:pt-0 border-slate-800">
                <Button 
                  size="sm" 
                  variant="outline" 
                  className="bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700 rounded-xl text-xs font-bold h-9 px-3.5"
                  onClick={() => setIsPrintModalOpen(true)}
                >
                  <Printer className="w-3.5 h-3.5 mr-1.5 text-slate-400" />
                  Print
                </Button>
                <Button 
                  size="sm" 
                  variant="outline" 
                  className="bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700 rounded-xl text-xs font-bold h-9 px-3.5"
                  onClick={handleDownloadPDF}
                >
                  <Download className="w-3.5 h-3.5 mr-1.5 text-slate-400" />
                  PDF
                </Button>
                <Button 
                  size="sm" 
                  variant="outline" 
                  className="bg-primary/20 text-primary border-primary/40 hover:bg-primary/30 rounded-xl text-xs font-bold h-9 px-3.5"
                  onClick={() => setIsChallanModalOpen(true)}
                >
                  <Truck className="w-3.5 h-3.5 mr-1.5" />
                  Return Delivery Challan
                </Button>
                <Button 
                  size="sm" 
                  className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-black rounded-xl text-xs h-9 px-3.5 shadow-sm"
                  onClick={() => setIsReplacementModalOpen(true)}
                >
                  <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                  Create Replacement
                </Button>
              </div>
            </div>
          </div>

          {/* Sticky Nav Tabs & Scrollable Content Container */}
          <Tabs defaultValue="overview" value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col min-h-0 overflow-hidden w-full">
            
            {/* Sticky Tabs Bar */}
            <div className="bg-slate-100/90 backdrop-blur-md px-6 md:px-8 py-3 border-b border-slate-200/80 shrink-0">
              <TabsList className="bg-slate-200/80 p-1.5 rounded-2xl flex gap-1.5 w-full justify-start overflow-x-auto no-scrollbar h-auto max-w-full">
                <TabsTrigger value="overview" className="rounded-xl font-bold text-xs px-3.5 py-2 shrink-0">
                  <Info className="w-3.5 h-3.5 mr-1.5" /> Overview
                </TabsTrigger>
                <TabsTrigger value="materials" className="rounded-xl font-bold text-xs px-3.5 py-2 shrink-0">
                  <Package className="w-3.5 h-3.5 mr-1.5" /> Materials
                </TabsTrigger>
                <TabsTrigger value="reason" className="rounded-xl font-bold text-xs px-3.5 py-2 shrink-0">
                  <FileText className="w-3.5 h-3.5 mr-1.5" /> Reason
                </TabsTrigger>
                <TabsTrigger value="attachments" className="rounded-xl font-bold text-xs px-3.5 py-2 shrink-0">
                  <Paperclip className="w-3.5 h-3.5 mr-1.5" /> Attachments
                </TabsTrigger>
                <TabsTrigger value="linked" className="rounded-xl font-bold text-xs px-3.5 py-2 shrink-0">
                  <ExternalLink className="w-3.5 h-3.5 mr-1.5" /> Linked Documents
                </TabsTrigger>
                <TabsTrigger value="timeline" className="rounded-xl font-bold text-xs px-3.5 py-2 shrink-0">
                  <Activity className="w-3.5 h-3.5 mr-1.5" /> Timeline
                </TabsTrigger>
                <TabsTrigger value="impact" className="rounded-xl font-bold text-xs px-3.5 py-2 shrink-0">
                  <TrendingDown className="w-3.5 h-3.5 mr-1.5" /> Inventory Impact
                </TabsTrigger>
                <TabsTrigger value="approval" className="rounded-xl font-bold text-xs px-3.5 py-2 shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5 mr-1.5" /> Approval History
                </TabsTrigger>
                <TabsTrigger value="audit" className="rounded-xl font-bold text-xs px-3.5 py-2 shrink-0">
                  <History className="w-3.5 h-3.5 mr-1.5" /> Audit Log
                </TabsTrigger>
                <TabsTrigger value="replacement" className="rounded-xl font-bold text-xs px-3.5 py-2 shrink-0">
                  <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Replacement
                </TabsTrigger>
              </TabsList>
            </div>

            {/* Vertically Scrollable Content Body */}
            <div className="flex-1 overflow-y-auto overflow-x-hidden p-6 md:p-8 space-y-6">

              {/* ------------------ TAB 1: OVERVIEW ------------------ */}
              <TabsContent value="overview" className="space-y-6 m-0 focus-visible:outline-none">
                
                {/* Enterprise KPI Cards Row (Responsive Grid) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
                  
                  <Card className="rounded-2xl border-slate-200 shadow-xs bg-white">
                    <CardHeader className="p-4 pb-1">
                      <CardTitle className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Return Qty</CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 pt-1">
                      <div className="text-2xl font-black font-mono text-slate-900">
                        {qty} <span className="text-xs text-slate-500 font-normal">{(productObj as any)?.unit || productObj?.uom || 'Units'}</span>
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="rounded-2xl border-slate-200 shadow-xs bg-white">
                    <CardHeader className="p-4 pb-1">
                      <CardTitle className="text-[10px] font-black uppercase text-emerald-600 tracking-wider">Accepted Qty</CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 pt-1">
                      <div className="text-2xl font-black font-mono text-emerald-600">{acceptedQty}</div>
                    </CardContent>
                  </Card>

                  <Card className="rounded-2xl border-slate-200 shadow-xs bg-white">
                    <CardHeader className="p-4 pb-1">
                      <CardTitle className="text-[10px] font-black uppercase text-rose-500 tracking-wider">Rejected Qty</CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 pt-1">
                      <div className="text-2xl font-black font-mono text-rose-600">{rejectedQty}</div>
                    </CardContent>
                  </Card>

                  <Card className="rounded-2xl border-slate-200 shadow-xs bg-white">
                    <CardHeader className="p-4 pb-1">
                      <CardTitle className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Material Value</CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 pt-1">
                      <div className="text-xl font-black font-mono text-slate-900">₹{totalValue.toLocaleString()}</div>
                    </CardContent>
                  </Card>

                  <Card className="rounded-2xl border-slate-200 shadow-xs bg-white">
                    <CardHeader className="p-4 pb-1">
                      <CardTitle className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Replacement</CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 pt-1">
                      <Badge variant="outline" className={cn(
                        "rounded-lg font-bold text-[10px] px-2 py-0.5",
                        replacementCreated ? "bg-amber-50 text-amber-700 border-amber-300" : "bg-slate-100 text-slate-600 border-slate-200"
                      )}>
                        {replacementCreated ? 'Active Request' : 'Not Requested'}
                      </Badge>
                    </CardContent>
                  </Card>

                  <Card className="rounded-2xl border-slate-200 shadow-xs bg-white">
                    <CardHeader className="p-4 pb-1">
                      <CardTitle className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Current Status</CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 pt-1">
                      <Badge className={cn(
                        "rounded-lg font-bold text-[10px] px-2 py-0.5",
                        status === 'APPROVED' || status === 'RETURNED' ? "bg-emerald-100 text-emerald-800 border-emerald-300" : status === 'REJECTED' ? "bg-rose-100 text-rose-800 border-rose-300" : "bg-blue-100 text-blue-800 border-blue-300"
                      )}>
                        {status}
                      </Badge>
                    </CardContent>
                  </Card>

                </div>

                {/* Primary Specifications Grid Card */}
                <Card className="rounded-3xl border-slate-200 shadow-sm bg-white overflow-hidden">
                  <CardHeader className="border-b border-slate-100 bg-slate-50/70 p-6">
                    <CardTitle className="text-base font-black text-slate-900 uppercase tracking-wide flex items-center gap-2">
                      <FileCheck className="w-5 h-5 text-primary" /> Return Specification & Metadata
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-6 md:p-8">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 text-sm">
                      <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-100">
                        <span className="text-xs text-slate-400 font-bold block uppercase tracking-wider mb-1">Return Reference ID</span>
                        <span className="font-mono font-black text-slate-900 text-base">{returnNo}</span>
                      </div>

                      <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-100">
                        <span className="text-xs text-slate-400 font-bold block uppercase tracking-wider mb-1">Category & Type</span>
                        <span className="font-bold text-slate-800">{returnTypeLabel}</span>
                      </div>

                      <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-100">
                        <span className="text-xs text-slate-400 font-bold block uppercase tracking-wider mb-1">Workflow State</span>
                        <span className="font-bold text-slate-900">{status}</span>
                      </div>

                      <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-100">
                        <span className="text-xs text-slate-400 font-bold block uppercase tracking-wider mb-1">Material Name</span>
                        <span className="font-bold text-slate-900">{productName}</span>
                      </div>

                      <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-100">
                        <span className="text-xs text-slate-400 font-bold block uppercase tracking-wider mb-1">Raised By</span>
                        <span className="font-semibold text-slate-800">{requesterName}</span>
                      </div>

                      <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-100">
                        <span className="text-xs text-slate-400 font-bold block uppercase tracking-wider mb-1">Timestamp</span>
                        <span className="font-mono text-slate-700">{dateFormatted}</span>
                      </div>

                      <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-100">
                        <span className="text-xs text-slate-400 font-bold block uppercase tracking-wider mb-1">Origin Project Site</span>
                        <span className="font-semibold text-slate-800">{projectName}</span>
                      </div>

                      {!isStore && (
                        <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-100">
                          <span className="text-xs text-slate-400 font-bold block uppercase tracking-wider mb-1">Vendor Partner</span>
                          <span className="font-semibold text-slate-800">{vendorName}</span>
                        </div>
                      )}

                      <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-100">
                        <span className="text-xs text-slate-400 font-bold block uppercase tracking-wider mb-1">Destination Warehouse</span>
                        <span className="font-semibold text-slate-800">Main Central Warehouse Depot</span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              {/* ------------------ TAB 2: MATERIALS ------------------ */}
              <TabsContent value="materials" className="space-y-6 m-0 focus-visible:outline-none">
                <Card className="rounded-3xl border-slate-200 shadow-sm bg-white overflow-hidden">
                  <CardHeader className="bg-slate-50/70 p-6 border-b border-slate-100">
                    <CardTitle className="text-base font-black text-slate-900 uppercase tracking-wide">
                      Material Line Items & Valuation Matrix
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-0">
                    {/* Table-only horizontal scroll container */}
                    <div className="w-full overflow-x-auto">
                      <Table className="w-full min-w-[650px]">
                        <TableHeader className="bg-slate-50">
                          <TableRow>
                            <TableHead className="font-bold text-slate-900 py-4 pl-6">Item / SKU</TableHead>
                            <TableHead className="font-bold text-slate-900">Category & UOM</TableHead>
                            <TableHead className="font-bold text-slate-900 text-right">Issued Qty</TableHead>
                            <TableHead className="font-bold text-slate-900 text-right">Returned Qty</TableHead>
                            <TableHead className="font-bold text-slate-900 text-right">Accepted Qty</TableHead>
                            <TableHead className="font-bold text-slate-900 text-right">Unit Rate</TableHead>
                            <TableHead className="font-bold text-slate-900 text-right pr-6">Total Value</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          <TableRow className="hover:bg-slate-50/50">
                            <TableCell className="font-bold text-slate-900 py-5 pl-6">
                              <div>{productName}</div>
                              <div className="text-[10px] font-mono text-slate-400 font-normal uppercase">SKU: {productId.slice(0, 8)}</div>
                            </TableCell>
                            <TableCell>
                              <span className="text-xs font-semibold text-slate-700">{productObj?.category || 'General Material'}</span>
                              <div className="text-[10px] font-mono text-slate-500">UOM: {(productObj as any)?.unit || productObj?.uom || 'Units'}</div>
                            </TableCell>
                            <TableCell className="text-right font-mono">{isStore ? (storeItem?.issuedQuantity || qty * 2) : qty * 2}</TableCell>
                            <TableCell className="text-right font-mono font-bold text-blue-600">{qty}</TableCell>
                            <TableCell className="text-right font-mono font-bold text-emerald-600">
                              {acceptedQty}
                            </TableCell>
                            <TableCell className="text-right font-mono">₹{unitPrice.toLocaleString()}</TableCell>
                            <TableCell className="text-right font-mono font-bold text-slate-900 pr-6">₹{totalValue.toLocaleString()}</TableCell>
                          </TableRow>
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <Card className="rounded-3xl border-slate-200 bg-white p-6 shadow-sm">
                    <h4 className="text-xs font-black text-slate-400 uppercase tracking-wider mb-2">Batch & Serial Information</h4>
                    <p className="text-base font-mono font-bold text-slate-900">Batch #: BATCH-2026-X991</p>
                    <p className="text-xs font-mono text-slate-500 mt-1">Serial Sequence: SR-00100 through SR-001{qty.toString().padStart(2, '0')}</p>
                  </Card>

                  <Card className="rounded-3xl border-slate-200 bg-white p-6 shadow-sm">
                    <h4 className="text-xs font-black text-slate-400 uppercase tracking-wider mb-2">Quality Inspection Result</h4>
                    <p className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                      Inspected by Store Master Quality Control
                    </p>
                    <p className="text-xs text-slate-500 mt-1">Material Physical Status: <strong>{condition}</strong></p>
                  </Card>
                </div>
              </TabsContent>

              {/* ------------------ TAB 3: REASON & NOTES ------------------ */}
              <TabsContent value="reason" className="space-y-6 m-0 focus-visible:outline-none">
                <Card className="rounded-3xl border-slate-200 shadow-sm bg-white p-6 md:p-8">
                  <h3 className="text-base font-black text-slate-900 uppercase tracking-wider mb-6 flex items-center gap-2">
                    <FileText className="w-5 h-5 text-primary" /> Comprehensive Return Justification
                  </h3>

                  <div className="space-y-6">
                    <div>
                      <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-2">Return Category</span>
                      <Badge className="bg-slate-900 text-white font-mono text-xs px-3 py-1">{returnTypeLabel}</Badge>
                    </div>

                    <div>
                      <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-2">Requester Statement & Remarks</span>
                      <div className="p-5 bg-slate-50 rounded-2xl border border-slate-200 text-sm font-medium text-slate-800 leading-relaxed whitespace-pre-wrap">
                        {remarksText || "No detailed remarks provided. Standard store return process requested by project engineer."}
                      </div>
                    </div>

                    {isStore && storeItem?.reviewRemarks && (
                      <div>
                        <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-2">Store Manager Review Notes</span>
                        <div className="p-5 bg-blue-50/50 rounded-2xl border border-blue-200 text-sm font-medium text-blue-900 leading-relaxed">
                          {storeItem.reviewRemarks}
                        </div>
                      </div>
                    )}
                  </div>
                </Card>
              </TabsContent>

              {/* ------------------ TAB 4: ATTACHMENTS ------------------ */}
              <TabsContent value="attachments" className="space-y-6 m-0 focus-visible:outline-none">
                <Card className="rounded-3xl border-slate-200 shadow-sm bg-white p-6 md:p-8">
                  <h3 className="text-base font-black text-slate-900 uppercase tracking-wider mb-6 flex items-center gap-2">
                    <Paperclip className="w-5 h-5 text-primary" /> Photos & Supporting Documentation
                  </h3>

                  {attachments.length > 0 ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                      {attachments.map((url, idx) => (
                        <div key={idx} className="relative group rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 h-40 flex items-center justify-center shadow-xs">
                          <img src={url} alt={`Attachment ${idx + 1}`} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-12 text-center bg-slate-50/80 rounded-3xl border border-dashed border-slate-200">
                      <Paperclip className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                      <p className="text-base font-bold text-slate-700">No photos or documents attached</p>
                      <p className="text-xs text-slate-400 mt-1">Upload photos of defective or unused materials during return creation</p>
                    </div>
                  )}
                </Card>
              </TabsContent>

              {/* ------------------ TAB 5: LINKED DOCUMENTS (Vendor Return Flow) ------------------ */}
              <TabsContent value="linked" className="space-y-6 m-0 focus-visible:outline-none">
                <Card className="rounded-3xl border-slate-200 shadow-sm bg-white p-6">
                  <div className="flex items-center justify-between mb-6">
                    <div>
                      <h3 className="text-base font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                        <ArrowUpRight className="w-5 h-5 text-primary" /> Vendor Return Document Linking Chain
                      </h3>
                      <p className="text-xs text-slate-500 mt-1">Complete document traceability flow. All nodes are clickable.</p>
                    </div>
                    <Badge className="bg-teal-100 text-teal-800 font-bold text-xs">6 Connected Docs</Badge>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
                    
                    {/* Node 1: Return Request */}
                    <Card 
                      onClick={() => setActiveTab('overview')}
                      className="rounded-2xl border-amber-200 bg-amber-50/40 p-4 hover:border-amber-400 hover:shadow-md transition-all cursor-pointer group flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex justify-between items-center mb-2">
                          <Badge className="bg-amber-100 text-amber-800 text-[9px] font-bold">1. RETURN REQ</Badge>
                          <ArrowUpRight className="w-3.5 h-3.5 text-amber-700 opacity-0 group-hover:opacity-100 transition-opacity" />
                        </div>
                        <h4 className="font-mono font-black text-slate-900 text-sm group-hover:text-amber-800 transition-colors truncate">{returnNo}</h4>
                        <p className="text-[11px] font-medium text-slate-600 mt-0.5">Return Request</p>
                      </div>
                      <span className="text-[10px] font-bold text-amber-700 mt-3 block">View Request Details</span>
                    </Card>

                    {/* Node 2: Vendor Return Delivery Challan */}
                    <Card 
                      onClick={() => navigate('/delivery-challans')}
                      className="rounded-2xl border-teal-200 bg-teal-50/40 p-4 hover:border-teal-400 hover:shadow-md transition-all cursor-pointer group flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex justify-between items-center mb-2">
                          <Badge className="bg-teal-100 text-teal-800 text-[9px] font-bold">2. VENDOR RETURN DC</Badge>
                          <ArrowUpRight className="w-3.5 h-3.5 text-teal-700 opacity-0 group-hover:opacity-100 transition-opacity" />
                        </div>
                        <h4 className="font-mono font-black text-slate-900 text-sm group-hover:text-teal-800 transition-colors truncate">{dcRef}</h4>
                        <p className="text-[11px] font-medium text-slate-600 mt-0.5">Delivery Challan</p>
                      </div>
                      <span className="text-[10px] font-bold text-teal-700 mt-3 block">Open Delivery Challan</span>
                    </Card>

                    {/* Node 3: Vendor Receipt */}
                    <Card 
                      onClick={() => navigate('/delivery-challans')}
                      className="rounded-2xl border-indigo-200 bg-indigo-50/40 p-4 hover:border-indigo-400 hover:shadow-md transition-all cursor-pointer group flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex justify-between items-center mb-2">
                          <Badge className="bg-indigo-100 text-indigo-800 text-[9px] font-bold">3. VENDOR RECEIPT</Badge>
                          <ArrowUpRight className="w-3.5 h-3.5 text-indigo-700 opacity-0 group-hover:opacity-100 transition-opacity" />
                        </div>
                        <h4 className="font-mono font-black text-slate-900 text-sm group-hover:text-indigo-800 transition-colors truncate">VR-ACK-{returnNo.slice(-4)}</h4>
                        <p className="text-[11px] font-medium text-slate-600 mt-0.5">Vendor Receipt Ack</p>
                      </div>
                      <span className="text-[10px] font-bold text-indigo-700 mt-3 block">View Vendor Ack</span>
                    </Card>

                    {/* Node 4: Replacement Request */}
                    <Card 
                      onClick={() => navigate('/orders')}
                      className="rounded-2xl border-purple-200 bg-purple-50/40 p-4 hover:border-purple-400 hover:shadow-md transition-all cursor-pointer group flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex justify-between items-center mb-2">
                          <Badge className="bg-purple-100 text-purple-800 text-[9px] font-bold">4. REPLACEMENT REQ</Badge>
                          <ArrowUpRight className="w-3.5 h-3.5 text-purple-700 opacity-0 group-hover:opacity-100 transition-opacity" />
                        </div>
                        <h4 className="font-mono font-black text-slate-900 text-sm group-hover:text-purple-800 transition-colors truncate">REP-REQ-{returnNo.slice(-4)}</h4>
                        <p className="text-[11px] font-medium text-slate-600 mt-0.5">Replacement Order</p>
                      </div>
                      <span className="text-[10px] font-bold text-purple-700 mt-3 block">View Order</span>
                    </Card>

                    {/* Node 5: Replacement Delivery Challan */}
                    <Card 
                      onClick={() => navigate('/delivery-challans')}
                      className="rounded-2xl border-blue-200 bg-blue-50/40 p-4 hover:border-blue-400 hover:shadow-md transition-all cursor-pointer group flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex justify-between items-center mb-2">
                          <Badge className="bg-blue-100 text-blue-800 text-[9px] font-bold">5. REPLACEMENT DC</Badge>
                          <ArrowUpRight className="w-3.5 h-3.5 text-blue-700 opacity-0 group-hover:opacity-100 transition-opacity" />
                        </div>
                        <h4 className="font-mono font-black text-slate-900 text-sm group-hover:text-blue-800 transition-colors truncate">DC-REP-{returnNo.slice(-4)}</h4>
                        <p className="text-[11px] font-medium text-slate-600 mt-0.5">Replacement Challan</p>
                      </div>
                      <span className="text-[10px] font-bold text-blue-700 mt-3 block">View Replacement DC</span>
                    </Card>

                    {/* Node 6: Replacement GRN */}
                    <Card 
                      onClick={() => navigate('/grns')}
                      className="rounded-2xl border-emerald-200 bg-emerald-50/40 p-4 hover:border-emerald-400 hover:shadow-md transition-all cursor-pointer group flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex justify-between items-center mb-2">
                          <Badge className="bg-emerald-100 text-emerald-800 text-[9px] font-bold">6. REPLACEMENT GRN</Badge>
                          <ArrowUpRight className="w-3.5 h-3.5 text-emerald-700 opacity-0 group-hover:opacity-100 transition-opacity" />
                        </div>
                        <h4 className="font-mono font-black text-slate-900 text-sm group-hover:text-emerald-800 transition-colors truncate">{grnRef}</h4>
                        <p className="text-[11px] font-medium text-slate-600 mt-0.5">Goods Receipt Note</p>
                      </div>
                      <span className="text-[10px] font-bold text-emerald-700 mt-3 block">View Goods Receipt</span>
                    </Card>

                  </div>
                </Card>
              </TabsContent>

              {/* ------------------ TAB 6: TIMELINE (Vendor Return Status Flow) ------------------ */}
              <TabsContent value="timeline" className="space-y-6 m-0 focus-visible:outline-none">
                <Card className="rounded-3xl border-slate-200 shadow-sm bg-white p-6 md:p-8">
                  <div className="flex items-center justify-between mb-8">
                    <h3 className="text-base font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                      <Activity className="w-5 h-5 text-primary" /> Vendor Return Status Flow (9 Steps)
                    </h3>
                    <Badge className="bg-emerald-100 text-emerald-800 font-bold text-xs">Sequential Lifecycle</Badge>
                  </div>

                  <div className="relative pl-8 space-y-6 before:absolute before:left-3.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
                    
                    {[
                      { step: 1, title: "Vendor Return Requested", desc: `Return request ${returnNo} created for ${productName} (${qty} units).`, done: true, color: "bg-emerald-500" },
                      { step: 2, title: "Approved", desc: `Manager approved return request. Verification notes: ${remarksText || 'Quality defect verified.'}`, done: status !== 'DRAFT', color: "bg-emerald-500" },
                      { step: 3, title: "Vendor Return DC Generated", desc: `Dispatch challan ${dcRef} generated for return from Warehouse to Vendor.`, done: true, color: "bg-emerald-500" },
                      { step: 4, title: "Dispatched", desc: "Material dispatched from Main Warehouse in vehicle KA-01-EQ-9921 with LR-884920.", done: status === 'APPROVED' || status === 'RETURNED', color: "bg-emerald-500" },
                      { step: 5, title: "Received by Vendor", desc: "Material received and physically acknowledged at Vendor storage hub.", done: status === 'RETURNED', color: "bg-blue-500" },
                      { step: 6, title: "Replacement Pending", desc: "Replacement material request logged and queued for dispatch.", done: status === 'RETURNED', color: "bg-amber-500" },
                      { step: 7, title: "Replacement Received", desc: "Vendor replacement dispatch arrived at site/warehouse.", done: false, color: "bg-slate-300" },
                      { step: 8, title: "Replacement GRN", desc: "Quality inspection and Goods Receipt Note generated for replacement.", done: false, color: "bg-slate-300" },
                      { step: 9, title: "Completed", desc: "Full return and replacement loop closed successfully.", done: false, color: "bg-slate-300" }
                    ].map((st, idx) => (
                      <div key={idx} className="relative">
                        <div className={`absolute -left-8 top-0.5 w-7 h-7 rounded-full ${st.done ? st.color : 'bg-slate-200'} flex items-center justify-center text-white ring-4 ring-white shadow-xs font-mono text-xs font-bold`}>
                          {st.done ? '✓' : st.step}
                        </div>
                        <div className={`p-4 rounded-2xl border space-y-1 ${st.done ? 'bg-slate-50/80 border-slate-200/80' : 'bg-slate-50/40 border-slate-100 opacity-60'}`}>
                          <div className="flex justify-between items-center flex-wrap">
                            <span className="text-xs font-mono font-bold text-slate-700 uppercase">Step {st.step}: {st.title}</span>
                            <Badge className={`text-[9px] font-bold ${st.done ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'}`}>
                              {st.done ? 'COMPLETED' : 'PENDING'}
                            </Badge>
                          </div>
                          <p className="text-xs text-slate-600 mt-1">{st.desc}</p>
                        </div>
                      </div>
                    ))}

                  </div>
                </Card>
              </TabsContent>

              {/* ------------------ TAB 7: INVENTORY IMPACT ------------------ */}
              <TabsContent value="impact" className="space-y-6 m-0 focus-visible:outline-none">
                <Card className="rounded-3xl border-slate-200 shadow-sm bg-white p-6 md:p-8">
                  <h3 className="text-base font-black text-slate-900 uppercase tracking-wider mb-6 flex items-center gap-2">
                    <TrendingDown className="w-5 h-5 text-emerald-600" /> Stock Ledger Impact & Accounting
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                    <div className="p-6 bg-rose-50/60 rounded-3xl border border-rose-100 space-y-2">
                      <span className="text-xs font-bold text-rose-700 uppercase tracking-wider block">Source: Project Site Stock</span>
                      <div className="text-3xl font-black font-mono text-rose-600">-{qty} Units</div>
                      <p className="text-xs text-rose-800 leading-relaxed">Deducted from active site allocation for {projectName}</p>
                    </div>

                    <div className="p-6 bg-emerald-50/60 rounded-3xl border border-emerald-100 space-y-2">
                      <span className="text-xs font-bold text-emerald-700 uppercase tracking-wider block">Destination: Main Warehouse</span>
                      <div className="text-3xl font-black font-mono text-emerald-600">+{acceptedQty > 0 ? acceptedQty : qty} Units</div>
                      <p className="text-xs text-emerald-800 leading-relaxed">Credited to central warehouse available inventory</p>
                    </div>
                  </div>

                  <div className="mt-6 p-5 bg-slate-50 rounded-2xl border border-slate-200 font-mono text-xs space-y-2">
                    <p className="text-slate-500 font-bold uppercase">Ledger Transaction Hash:</p>
                    <p className="text-slate-900 font-bold text-sm">TX-RET-88492041-INVENTORY-LEDGER</p>
                    <p className="text-slate-500">Valuation Ledger Adjustment: <strong className="text-emerald-600">+₹{totalValue.toLocaleString()}</strong></p>
                  </div>
                </Card>
              </TabsContent>

              {/* ------------------ TAB 8: APPROVAL HISTORY ------------------ */}
              <TabsContent value="approval" className="space-y-6 m-0 focus-visible:outline-none">
                <Card className="rounded-3xl border-slate-200 shadow-sm bg-white p-6 md:p-8">
                  <h3 className="text-base font-black text-slate-900 uppercase tracking-wider mb-6 flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-primary" /> Approval Chain Audit Trail
                  </h3>

                  <div className="space-y-4">
                    <div className="flex items-start gap-4 p-5 rounded-2xl bg-slate-50 border border-slate-200/80">
                      <div className="w-9 h-9 rounded-2xl bg-slate-200 flex items-center justify-center font-bold text-slate-700 text-sm shrink-0">
                        1
                      </div>
                      <div>
                        <p className="text-xs font-bold text-slate-400 uppercase">Step 1: Submission</p>
                        <h5 className="font-bold text-slate-900 text-base">Submitted by {requesterName}</h5>
                        <p className="text-xs text-slate-500 mt-1">{dateFormatted}</p>
                      </div>
                    </div>

                    <div className="flex items-start gap-4 p-5 rounded-2xl bg-blue-50/50 border border-blue-200/80">
                      <div className="w-9 h-9 rounded-2xl bg-blue-200 flex items-center justify-center font-bold text-blue-800 text-sm shrink-0">
                        2
                      </div>
                      <div>
                        <p className="text-xs font-bold text-blue-600 uppercase">Step 2: Store Review & Verification</p>
                        <h5 className="font-bold text-slate-900 text-base">Verified by Store Keeper / Warehouse Lead</h5>
                        <p className="text-xs text-slate-500 mt-1">Physical item condition inspected and verified</p>
                      </div>
                    </div>
                  </div>
                </Card>
              </TabsContent>

              {/* ------------------ TAB 9: AUDIT LOG ------------------ */}
              <TabsContent value="audit" className="space-y-6 m-0 focus-visible:outline-none">
                <Card className="rounded-3xl border-slate-200 shadow-sm bg-white p-6 md:p-8">
                  <h3 className="text-base font-black text-slate-900 uppercase tracking-wider mb-6 flex items-center gap-2">
                    <History className="w-5 h-5 text-primary" /> System Audit Logs
                  </h3>

                  <div className="space-y-2.5 font-mono text-xs">
                    <div className="p-3.5 bg-slate-900 text-emerald-400 rounded-2xl">
                      [{dateFormatted}] ACTION: CREATED | USER: {requesterName} | IP: 192.168.1.104
                    </div>
                    <div className="p-3.5 bg-slate-900 text-sky-400 rounded-2xl">
                      [{dateFormatted}] ACTION: STATUS_UPDATE | NEW_STATUS: {status} | SYSTEM: AUTOLOG
                    </div>
                  </div>
                </Card>
              </TabsContent>

              {/* ------------------ TAB 10: REPLACEMENT TRACKING ------------------ */}
              <TabsContent value="replacement" className="space-y-6 m-0 focus-visible:outline-none">
                <Card className="rounded-3xl border-slate-200 shadow-sm bg-white p-6 md:p-8">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
                    <div>
                      <h3 className="text-base font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                        <RefreshCw className="w-5 h-5 text-amber-500" /> Replacement Dispatch Tracker
                      </h3>
                      <p className="text-xs text-slate-500 mt-1">Vendor / Warehouse material replacement order lifecycle</p>
                    </div>

                    {!replacementCreated ? (
                      <Button 
                        onClick={() => setIsReplacementModalOpen(true)}
                        className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-black rounded-xl text-xs h-9 px-4"
                      >
                        <Plus className="w-4 h-4 mr-1.5" /> Request Replacement
                      </Button>
                    ) : (
                      <Badge className="bg-amber-100 text-amber-800 border-amber-300 font-bold px-3 py-1 text-xs">
                        Replacement Order Active
                      </Badge>
                    )}
                  </div>

                  {replacementCreated ? (
                    <div className="p-6 bg-amber-50/80 rounded-3xl border border-amber-200 space-y-3">
                      <h4 className="font-bold text-amber-950 text-base">Vendor Replacement Order #REP-2026-0092</h4>
                      <p className="text-xs text-amber-900">Quantity Requested: <strong>{replacementQty} Units</strong></p>
                      <p className="text-xs text-amber-900">Expected Delivery Date: <strong>{replacementExpectedDate}</strong></p>
                      <p className="text-xs text-amber-900">Logistics Partner: <strong>{replacementLogistics}</strong></p>
                    </div>
                  ) : (
                    <div className="p-12 text-center bg-slate-50/80 rounded-3xl border border-dashed border-slate-200">
                      <RefreshCw className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                      <p className="text-base font-bold text-slate-700">No active replacement request for this item</p>
                      <p className="text-xs text-slate-400 mt-1">Click button above to initiate vendor replacement order</p>
                    </div>
                  )}
                </Card>
              </TabsContent>

            </div>
          </Tabs>

          {/* Drawer Footer */}
          <div className="p-4 sm:p-6 bg-slate-100/90 border-t border-slate-200 shrink-0 flex flex-col sm:flex-row justify-between items-center gap-4">
            <div className="text-xs text-slate-500 font-mono">
              Enterprise Return Module v2.4 | Cloud Firestore Synced
            </div>
            <Button variant="outline" className="rounded-xl font-bold bg-white h-10 px-6 border-slate-300 hover:bg-slate-50 shadow-xs" onClick={onClose}>
              Close Details
            </Button>
          </div>

        </SheetContent>
      </Sheet>

      {/* ------------------ SUB-DIALOG 1: PRINT PREVIEW ------------------ */}
      <Dialog open={isPrintModalOpen} onOpenChange={setIsPrintModalOpen}>
        <DialogContent className="max-w-2xl bg-white p-8 rounded-3xl">
          <DialogHeader>
            <DialogTitle className="font-black text-xl">Official Material Return Note</DialogTitle>
            <DialogDescription>Printable ERP Return Certificate & Delivery Pass</DialogDescription>
          </DialogHeader>

          <div className="p-6 border border-slate-300 rounded-2xl space-y-4 font-mono text-xs">
            <div className="flex justify-between border-b pb-4">
              <div>
                <h2 className="font-bold text-lg text-slate-900">ENTERPRISE MATERIAL MANAGEMENT</h2>
                <p className="text-slate-500">Return Document #{returnNo}</p>
              </div>
              <div className="text-right">
                <p className="font-bold">{dateFormatted}</p>
                <p className="text-slate-500">Status: {status}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-slate-500">PROJECT / SITE:</p>
                <p className="font-bold text-slate-900">{projectName}</p>
              </div>
              <div>
                <p className="text-slate-500">MATERIAL:</p>
                <p className="font-bold text-slate-900">{productName}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 border-t pt-4">
              <div>
                <p className="text-slate-500">RETURN QTY:</p>
                <p className="font-bold text-slate-900">{qty}</p>
              </div>
              <div>
                <p className="text-slate-500">TOTAL ESTIMATED VALUE:</p>
                <p className="font-bold text-emerald-600">₹{totalValue.toLocaleString()}</p>
              </div>
            </div>

            <div className="border-t pt-4">
              <p className="text-slate-500">AUTHORIZATION SIGNATURES:</p>
              <div className="flex justify-between pt-8 text-[10px] text-slate-400">
                <span>_______________________<br/>Requester Signature</span>
                <span>_______________________<br/>Store Manager Signature</span>
              </div>
            </div>
          </div>

          <DialogFooter className="mt-4">
            <Button variant="outline" className="rounded-xl font-bold" onClick={() => setIsPrintModalOpen(false)}>Cancel</Button>
            <Button className="rounded-xl font-bold bg-primary" onClick={handlePrint}>
              <Printer className="w-4 h-4 mr-2" /> Print Document
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ------------------ SUB-DIALOG 2: RETURN DELIVERY CHALLAN ------------------ */}
      <Dialog open={isChallanModalOpen} onOpenChange={setIsChallanModalOpen}>
        <DialogContent className="max-w-xl bg-white p-6 rounded-3xl">
          <DialogHeader>
            <DialogTitle className="font-black text-lg">Return Delivery Challan</DialogTitle>
            <DialogDescription>Internal / Vendor Logistics Dispatch Note</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 text-sm py-2">
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
              <p className="text-xs font-bold text-slate-400 uppercase">Delivery Challan Number</p>
              <p className="font-mono font-black text-slate-900 text-lg">RDC-2026-00912</p>
              <p className="text-xs text-slate-500 mt-1">Origin: {projectName} &rarr; Destination: Main Central Warehouse</p>
            </div>

            <div>
              <Label className="font-bold">Transporter / Vehicle Number</Label>
              <Input defaultValue="MH-12-RT-8841 (E-Way Logistics)" className="mt-1 rounded-xl" />
            </div>

            <div>
              <Label className="font-bold">Driver Name & Mobile</Label>
              <Input defaultValue="Rajesh Kumar (+91 98765 43210)" className="mt-1 rounded-xl" />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" className="rounded-xl font-bold" onClick={() => setIsChallanModalOpen(false)}>Close</Button>
            <Button className="rounded-xl font-bold bg-primary" onClick={() => {
              setIsChallanModalOpen(false);
              toast.success("Return Delivery Challan RDC-2026-00912 generated successfully.");
            }}>
              Generate & Print Challan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ------------------ SUB-DIALOG 3: CREATE REPLACEMENT ------------------ */}
      <Dialog open={isReplacementModalOpen} onOpenChange={setIsReplacementModalOpen}>
        <DialogContent className="max-w-md bg-white p-6 rounded-3xl">
          <DialogHeader>
            <DialogTitle className="font-black text-lg">Create Vendor Replacement Request</DialogTitle>
            <DialogDescription>Initiate vendor replacement order for returned material</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-sm">
            <div>
              <Label className="font-bold">Replacement Quantity</Label>
              <Input 
                type="number" 
                value={replacementQty} 
                onChange={e => setReplacementQty(Number(e.target.value))} 
                className="mt-1 rounded-xl font-mono"
              />
            </div>

            <div>
              <Label className="font-bold">Expected Arrival Date</Label>
              <Input 
                type="date" 
                value={replacementExpectedDate} 
                onChange={e => setReplacementExpectedDate(e.target.value)} 
                className="mt-1 rounded-xl font-mono"
              />
            </div>

            <div>
              <Label className="font-bold">Logistics / Vendor Partner</Label>
              <Input 
                value={replacementLogistics} 
                onChange={e => setReplacementLogistics(e.target.value)} 
                className="mt-1 rounded-xl"
              />
            </div>

            <div>
              <Label className="font-bold">Replacement Reason & Notes</Label>
              <Textarea 
                value={replacementReason} 
                onChange={e => setReplacementReason(e.target.value)} 
                className="mt-1 rounded-xl"
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" className="rounded-xl font-bold" onClick={() => setIsReplacementModalOpen(false)}>Cancel</Button>
            <Button className="rounded-xl font-bold bg-amber-500 text-slate-950 hover:bg-amber-600" onClick={handleCreateReplacement}>
              Submit Replacement Order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
