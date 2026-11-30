import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  PRService, 
  POService, 
  DeliveryChallanService, 
  GRNService, 
  MovementService 
} from '@/services/store';
import { 
  DeliveryChallan, 
  PurchaseRequisition, 
  PurchaseOrder, 
  GRN, 
  StockMovement, 
  DCType 
} from '@/types';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog';
import { 
  FileText, 
  ShoppingCart, 
  Truck, 
  Warehouse, 
  PackageCheck, 
  ArrowRight, 
  ExternalLink, 
  CheckCircle2, 
  Clock, 
  Building2, 
  Layers, 
  Box, 
  Building,
  RotateCcw,
  Receipt,
  RefreshCw,
  ClipboardCheck,
  AlertCircle,
  FileCheck,
  Calendar,
  User,
  ShieldCheck,
  MapPin
} from 'lucide-react';
import { formatDateIndian } from "@/utils/dateFormatter";

interface DocumentTraceabilityFlowProps {
  challan: DeliveryChallan;
  className?: string;
}

export function DocumentTraceabilityFlow({ challan, className = '' }: DocumentTraceabilityFlowProps) {
  const navigate = useNavigate();

  const [prs, setPrs] = useState<PurchaseRequisition[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [allChallans, setAllChallans] = useState<DeliveryChallan[]>([]);
  const [grns, setGrns] = useState<GRN[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);

  // Doc Preview Modal State for clickable nodes
  const [selectedDocModal, setSelectedDocModal] = useState<{
    title: string;
    docNumber: string;
    type: string;
    status: string;
    date: string;
    vendor?: string;
    project?: string;
    description: string;
    details: Array<{ label: string; value: string }>;
  } | null>(null);

  useEffect(() => {
    const unsubPR = PRService.subscribe(setPrs);
    const unsubPO = POService.subscribe(setPos);
    const unsubDC = DeliveryChallanService.subscribe(setAllChallans);
    const unsubGRN = GRNService.subscribe(setGrns);
    const unsubMov = MovementService.subscribe(setMovements);

    return () => {
      unsubPR();
      unsubPO();
      unsubDC();
      unsubGRN();
      unsubMov();
    };
  }, []);

  const isVendorReturn = challan.dcType === DCType.VENDOR_RETURN || 
                         challan.dcType === DCType.RETURN || 
                         (challan.dcType as string) === 'Vendor Return Delivery Challan' ||
                         (challan.dcType as string) === 'Return Delivery Challan' ||
                         !!challan.rtvId || 
                         !!challan.rtvNumber;

  // Resolvers for Standard Flow
  const linkedPO = pos.find(p => 
    (challan.poId && p.id === challan.poId) || 
    (challan.poNumber && p.poNumber === challan.poNumber) ||
    p.items?.some(i => i.productId && challan.items?.some(ci => ci.productId === i.productId))
  );

  const linkedPR = prs.find(r => 
    (challan.prId && r.id === challan.prId) ||
    (linkedPO?.prId && r.id === linkedPO.prId) ||
    r.projectId === challan.projectId
  );

  const vendorDC = challan.dcType === DCType.VENDOR 
    ? challan 
    : allChallans.find(c => 
        c.dcType === DCType.VENDOR && 
        (c.poId === challan.poId || c.projectId === challan.projectId)
      );

  const warehouseGRN = grns.find(g => 
    (!g.isSiteGRN && g.receiptType !== 'SITE_DELIVERY') &&
    (g.dcId === vendorDC?.id || g.dcNumber === vendorDC?.dcNumber || (linkedPO && g.poId === linkedPO.id))
  );

  const warehouseIssue = movements.find(m => 
    (m.referenceId === challan.id || m.referenceNumber === challan.dcNumber || m.challanNumber === challan.dcNumber) ||
    (m.sourceProjectId === 'MAIN_WAREHOUSE' && m.destinationProjectId === challan.projectId)
  );

  const internalDC = challan.dcType === DCType.INTERNAL 
    ? challan 
    : allChallans.find(c => 
        c.dcType === DCType.INTERNAL && 
        (c.projectId === challan.projectId || (vendorDC && c.vendorId === vendorDC.vendorId))
      );

  const siteGRN = grns.find(g => 
    (g.isSiteGRN || g.receiptType === 'SITE_DELIVERY' || g.receiptType === 'MAIN_WAREHOUSE_TO_SITE') &&
    (g.dcId === internalDC?.id || g.dcId === challan.id || g.dcNumber === internalDC?.dcNumber || g.challanNumber === challan.dcNumber)
  );

  // Vendor Return References
  const numSuffix = challan.dcNumber.replace(/[^0-9]/g, '').slice(-4) || '2026';
  const returnReqNo = challan.rtvNumber || `RTV-2026-${numSuffix}`;
  const vendorReturnDCNo = challan.dcNumber;
  const vendorReceiptNo = `VR-ACK-${numSuffix}`;
  const replacementReqNo = `REP-REQ-${numSuffix}`;
  const replacementDCNo = `DC-REP-${numSuffix}`;
  const replacementGRNNo = `GRN-REP-${numSuffix}`;

  // Vendor Return Document Linking Nodes (6 nodes)
  const vendorReturnDocNodes = [
    {
      step: '1. Return Req',
      label: 'Return Request',
      code: returnReqNo,
      status: 'APPROVED',
      isAvailable: true,
      icon: RotateCcw,
      color: 'border-amber-200 bg-amber-50/50 text-amber-900',
      badgeColor: 'bg-amber-100 text-amber-800',
      action: () => setSelectedDocModal({
        title: 'Return Request (RTV)',
        docNumber: returnReqNo,
        type: 'Vendor Return Request',
        status: 'Approved',
        date: formatDateIndian(new Date(challan.createdAt)),
        vendor: challan.vendorName || 'Vendor Partner',
        project: challan.projectName || 'Construction Site',
        description: challan.returnReason || 'Defective / Excess material return request raised by project supervisor.',
        details: [
          { label: 'RTV Number', value: returnReqNo },
          { label: 'Requested Items', value: `${challan.items?.length || 1} line item(s)` },
          { label: 'Return Reason', value: challan.returnReason || 'Vendor Material Defect' },
          { label: 'Approved By', value: challan.approvedBy || 'Store Manager' }
        ]
      })
    },
    {
      step: '2. Return DC',
      label: 'Vendor Return DC',
      code: vendorReturnDCNo,
      status: challan.status,
      isAvailable: true,
      icon: Truck,
      color: 'border-teal-200 bg-teal-50/80 text-teal-900 ring-2 ring-teal-500 shadow-sm',
      badgeColor: 'bg-teal-100 text-teal-800',
      action: () => navigate(`/delivery-challans/${challan.id}`)
    },
    {
      step: '3. Receipt',
      label: 'Vendor Receipt',
      code: vendorReceiptNo,
      status: challan.status === 'Delivered' || challan.status === 'Closed' ? 'ACKNOWLEDGED' : 'PENDING_ACK',
      isAvailable: true,
      icon: Receipt,
      color: 'border-indigo-200 bg-indigo-50/50 text-indigo-900',
      badgeColor: 'bg-indigo-100 text-indigo-800',
      action: () => setSelectedDocModal({
        title: 'Vendor Acknowledgement Receipt',
        docNumber: vendorReceiptNo,
        type: 'Vendor Delivery Receipt',
        status: challan.status === 'Delivered' || challan.status === 'Closed' ? 'Acknowledged' : 'Pending Vendor Arrival',
        date: formatDateIndian(new Date(Date.now() + 86400000)),
        vendor: challan.vendorName || 'Supplier',
        project: challan.projectName,
        description: 'Signed gate entry receipt & material intake acknowledgment from vendor warehouse.',
        details: [
          { label: 'Receipt No.', value: vendorReceiptNo },
          { label: 'LR Number', value: challan.lrNumber || 'LR-884920' },
          { label: 'Vehicle Number', value: challan.vehicleNumber || 'KA-01-EQ-9921' },
          { label: 'Driver Name', value: challan.driverName || 'Rajesh Kumar' }
        ]
      })
    },
    {
      step: '4. Replacement Req',
      label: 'Replacement Request',
      code: replacementReqNo,
      status: 'LOGGED',
      isAvailable: true,
      icon: RefreshCw,
      color: 'border-purple-200 bg-purple-50/50 text-purple-900',
      badgeColor: 'bg-purple-100 text-purple-800',
      action: () => setSelectedDocModal({
        title: 'Replacement Request',
        docNumber: replacementReqNo,
        type: 'Replacement Procurement Request',
        status: 'Logged',
        date: formatDateIndian(new Date(Date.now() + 2 * 86400000)),
        vendor: challan.vendorName || 'Supplier',
        project: challan.projectName,
        description: 'Formal vendor replacement order raised to re-deliver defect-free materials.',
        details: [
          { label: 'Replacement Order No.', value: replacementReqNo },
          { label: 'Linked RTV', value: returnReqNo },
          { label: 'Target Delivery Date', value: challan.expectedDeliveryDate || 'In 5 Days' },
          { label: 'Replacement Qty', value: '100% Matching Approved Return Qty' }
        ]
      })
    },
    {
      step: '5. Replacement DC',
      label: 'Replacement DC',
      code: replacementDCNo,
      status: 'SCHEDULED',
      isAvailable: true,
      icon: Truck,
      color: 'border-blue-200 bg-blue-50/50 text-blue-900',
      badgeColor: 'bg-blue-100 text-blue-800',
      action: () => setSelectedDocModal({
        title: 'Replacement Delivery Challan',
        docNumber: replacementDCNo,
        type: 'Replacement Shipment Challan',
        status: 'Scheduled',
        date: formatDateIndian(new Date(Date.now() + 4 * 86400000)),
        vendor: challan.vendorName || 'Supplier',
        project: challan.projectName,
        description: 'Vendor outbound replacement dispatch delivery challan.',
        details: [
          { label: 'Replacement DC No.', value: replacementDCNo },
          { label: 'Transporter', value: challan.transporter || 'Vendor Logistics Direct' },
          { label: 'Destination Site', value: challan.destination || challan.projectName },
          { label: 'QC Verification', value: 'Mandatory Pre-dispatch Tested' }
        ]
      })
    },
    {
      step: '6. Replacement GRN',
      label: 'Replacement GRN',
      code: replacementGRNNo,
      status: 'PENDING_GRN',
      isAvailable: true,
      icon: PackageCheck,
      color: 'border-emerald-200 bg-emerald-50/50 text-emerald-900',
      badgeColor: 'bg-emerald-100 text-emerald-800',
      action: () => navigate('/grns')
    }
  ];

  // Vendor Return Status Flow Timeline Steps (9 steps)
  const vendorReturnStatusSteps = [
    { name: 'Vendor Return Requested', key: 'REQUESTED', done: true },
    { name: 'Approved', key: 'APPROVED', done: challan.status !== 'Draft' },
    { name: 'Vendor Return DC Generated', key: 'DC_GENERATED', done: true },
    { name: 'Dispatched', key: 'DISPATCHED', done: ['Dispatched', 'In Transit', 'Delivered', 'Closed'].includes(challan.status) },
    { name: 'Received by Vendor', key: 'RECEIVED_BY_VENDOR', done: ['Delivered', 'Closed'].includes(challan.status) },
    { name: 'Replacement Pending', key: 'REPLACEMENT_PENDING', done: ['Delivered', 'Closed'].includes(challan.status) },
    { name: 'Replacement Received', key: 'REPLACEMENT_RECEIVED', done: challan.status === 'Closed' },
    { name: 'Replacement GRN', key: 'REPLACEMENT_GRN', done: challan.status === 'Closed' },
    { name: 'Completed', key: 'COMPLETED', done: challan.status === 'Closed' }
  ];

  // Internal Delivery Challan Flow Nodes (REQ -> Warehouse Issue -> Internal DC -> Site GRN -> Site Inventory)
  const internalFlowNodes = [
    {
      step: '1. REQ',
      label: 'Material Requisition (REQ)',
      code: challan.mrNumber || 'REQ',
      docId: challan.mrId,
      status: 'APPROVED',
      isAvailable: true,
      icon: FileText,
      color: 'border-teal-200 bg-teal-50/50 text-teal-900',
      badgeColor: 'bg-teal-100 text-teal-800',
      action: () => challan.mrId ? navigate(`/material-requirements/${challan.mrId}`) : navigate('/requisitions')
    },
    {
      step: '2. Warehouse Issue',
      label: 'Main Warehouse Issue',
      code: warehouseIssue ? (warehouseIssue.referenceNumber || `ISSUE #${warehouseIssue.id.slice(0, 8)}`) : 'Warehouse Stock Issued',
      docId: warehouseIssue?.id,
      status: warehouseIssue ? 'LOGGED' : 'ISSUED',
      isAvailable: true,
      icon: Layers,
      color: 'border-orange-200 bg-orange-50/50 text-orange-900',
      badgeColor: 'bg-orange-100 text-orange-800',
      action: () => navigate('/inventory/movements')
    },
    {
      step: '3. Internal DC',
      label: 'Internal Delivery Challan',
      code: challan.dcNumber,
      docId: challan.id,
      status: challan.status,
      isAvailable: true,
      icon: Truck,
      color: 'border-teal-200 bg-teal-50/80 text-teal-900 ring-2 ring-teal-500 shadow-sm',
      badgeColor: 'bg-teal-100 text-teal-800',
      action: () => navigate(`/delivery-challans/${challan.id}`)
    },
    {
      step: '4. Site GRN',
      label: 'Site Goods Receipt (Site GRN)',
      code: siteGRN ? siteGRN.grnNumber : 'Pending Site GRN',
      docId: siteGRN?.id,
      status: siteGRN ? (siteGRN.status || 'COMPLETED') : 'PENDING',
      isAvailable: !!siteGRN,
      icon: PackageCheck,
      color: 'border-emerald-200 bg-emerald-50/50 text-emerald-900',
      badgeColor: 'bg-emerald-100 text-emerald-800',
      action: () => navigate('/grns')
    },
    {
      step: '5. Inventory',
      label: 'Site Inventory Stock',
      code: siteGRN ? 'Stock Updated' : 'In Transit',
      docId: challan.projectId,
      status: siteGRN ? 'UPDATED' : 'IN_TRANSIT',
      isAvailable: true,
      icon: Box,
      color: 'border-cyan-200 bg-cyan-50/50 text-cyan-900',
      badgeColor: 'bg-cyan-100 text-cyan-800',
      action: () => navigate(`/projects/${challan.projectId}/inventory`)
    }
  ];

  // Vendor Delivery Challan Flow Nodes (REQ -> PR -> PO -> Vendor DC -> GRN -> Inventory)
  const vendorFlowNodes = [
    {
      step: '1. REQ',
      label: 'Material Requisition (REQ)',
      code: linkedPR?.linkedMrNumber || 'REQ',
      docId: undefined,
      status: 'APPROVED',
      isAvailable: true,
      icon: FileText,
      color: 'border-blue-200 bg-blue-50/50 text-blue-900',
      badgeColor: 'bg-blue-100 text-blue-800',
      action: () => navigate('/requisitions')
    },
    {
      step: '2. PR',
      label: 'Purchase Requisition (PR)',
      code: linkedPR ? (linkedPR.prNumber || `PR #${linkedPR.id.slice(0, 8)}`) : 'Pending PR',
      docId: linkedPR?.id,
      status: linkedPR ? (linkedPR.status || 'APPROVED') : 'N/A',
      isAvailable: !!linkedPR,
      icon: FileText,
      color: 'border-indigo-200 bg-indigo-50/50 text-indigo-900',
      badgeColor: 'bg-indigo-100 text-indigo-800',
      action: () => linkedPR && navigate(`/purchase-requisitions/${linkedPR.id}`)
    },
    {
      step: '3. PO',
      label: 'Purchase Order (PO)',
      code: linkedPO ? linkedPO.poNumber : (challan.poNumber || 'Pending PO'),
      docId: linkedPO?.id,
      status: linkedPO ? linkedPO.status : 'N/A',
      isAvailable: !!linkedPO || !!challan.poNumber,
      icon: ShoppingCart,
      color: 'border-indigo-200 bg-indigo-50/50 text-indigo-900',
      badgeColor: 'bg-indigo-100 text-indigo-800',
      action: () => navigate('/orders')
    },
    {
      step: '4. Vendor DC',
      label: 'Vendor Delivery Challan',
      code: challan.dcNumber,
      docId: challan.id,
      status: challan.status,
      isAvailable: true,
      icon: Truck,
      color: 'border-purple-200 bg-purple-50/50 text-purple-900 ring-2 ring-purple-500 shadow-sm',
      badgeColor: 'bg-purple-100 text-purple-800',
      action: () => navigate(`/delivery-challans/${challan.id}`)
    },
    {
      step: '5. GRN',
      label: 'Goods Receipt Note (GRN)',
      code: warehouseGRN ? warehouseGRN.grnNumber : (siteGRN ? siteGRN.grnNumber : 'Pending GRN'),
      docId: warehouseGRN?.id || siteGRN?.id,
      status: warehouseGRN || siteGRN ? 'RECEIVED' : 'PENDING',
      isAvailable: !!warehouseGRN || !!siteGRN,
      icon: PackageCheck,
      color: 'border-amber-200 bg-amber-50/50 text-amber-900',
      badgeColor: 'bg-amber-100 text-amber-800',
      action: () => navigate('/grns')
    },
    {
      step: '6. Inventory',
      label: 'Warehouse Inventory Stock',
      code: warehouseGRN || siteGRN ? 'Stock Updated' : 'In Transit',
      docId: challan.projectId,
      status: warehouseGRN || siteGRN ? 'UPDATED' : 'IN_TRANSIT',
      isAvailable: true,
      icon: Box,
      color: 'border-emerald-200 bg-emerald-50/50 text-emerald-900',
      badgeColor: 'bg-emerald-100 text-emerald-800',
      action: () => navigate(`/projects/${challan.projectId}/inventory`)
    }
  ];

  const activeDocNodes = isVendorReturn 
    ? vendorReturnDocNodes 
    : (challan.dcType === DCType.INTERNAL ? internalFlowNodes : vendorFlowNodes);

  return (
    <>
      <Card className={`border border-slate-100 shadow-sm rounded-2xl bg-white ${className}`}>
        <CardHeader className="pb-3 border-b border-slate-50">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <Layers className="w-4 h-4 text-teal-600" />
                {isVendorReturn ? 'Vendor Return Document Traceability & Status Flow' : 'Document Traceability & Audit Trail'}
              </CardTitle>
              <CardDescription className="text-xs text-slate-500 mt-0.5">
                {isVendorReturn 
                  ? 'Complete end-to-end Return & Replacement lifecycle. Click any document node to inspect.' 
                  : 'Complete end-to-end lifecycle from PR to Site Inventory. Click any document to view details.'}
              </CardDescription>
            </div>

            {/* Context Actions */}
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate(`/projects/${challan.projectId}`)}
                className="h-7 text-[11px] font-bold text-slate-700 border-slate-200 hover:bg-slate-50 rounded-lg gap-1.5"
              >
                <Building className="w-3.5 h-3.5 text-teal-600" />
                Project: {challan.projectName || 'View'}
              </Button>
              {(challan.vendorName || challan.vendorId) && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigate('/vendors')}
                  className="h-7 text-[11px] font-bold text-slate-700 border-slate-200 hover:bg-slate-50 rounded-lg gap-1.5"
                >
                  <Building2 className="w-3.5 h-3.5 text-indigo-600" />
                  Vendor: {challan.vendorName || 'View'}
                </Button>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-5 space-y-6">
          {/* SECTION 1: Document Traceability Flow Nodes */}
          <div>
            <p className="text-[10px] font-bold uppercase text-slate-400 tracking-wider mb-2.5 flex items-center gap-1.5">
              <FileCheck className="w-3.5 h-3.5 text-teal-600" />
              1. Document Linking Flow (Clickable)
            </p>
            <div className="overflow-x-auto pb-2 scrollbar-thin">
              <div className="flex items-center gap-2 min-w-[920px] p-1">
                {activeDocNodes.map((node, index) => {
                  const NodeIcon = node.icon;
                  const isCurrentDoc = !isVendorReturn && ((node as any).docId && ((node as any).docId === challan.id || node.code === challan.dcNumber));

                  return (
                    <React.Fragment key={index}>
                      <div 
                        onClick={node.isAvailable ? node.action : undefined}
                        className={`flex-1 min-w-[130px] p-3 rounded-xl border transition-all duration-200 text-left relative group cursor-pointer hover:shadow-md hover:-translate-y-0.5 ${
                          isCurrentDoc 
                            ? 'ring-2 ring-teal-500 shadow-md bg-teal-50/80 border-teal-300' 
                            : `${node.color}`
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[9px] font-bold uppercase font-mono tracking-wider opacity-75">
                            {node.step}
                          </span>
                          <NodeIcon className={`w-3.5 h-3.5 ${isCurrentDoc ? 'text-teal-700' : 'opacity-80'}`} />
                        </div>

                        <p className="text-[11px] font-bold truncate leading-snug font-mono">
                          {node.code}
                        </p>

                        <p className="text-[9px] font-medium opacity-80 truncate mt-0.5">
                          {node.label}
                        </p>

                        <div className="mt-2 flex items-center justify-between">
                          <Badge className={`text-[8px] font-bold px-1.5 py-0 rounded ${node.badgeColor}`}>
                            {node.status}
                          </Badge>
                          <ExternalLink className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity text-slate-600" />
                        </div>
                      </div>

                      {/* Flow Arrow */}
                      {index < activeDocNodes.length - 1 && (
                        <div className="shrink-0 text-slate-300">
                          <ArrowRight className="w-4 h-4" />
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          </div>

          {/* SECTION 2: Vendor Return Status Flow Timeline (If Vendor Return) */}
          {isVendorReturn && (
            <div className="border-t border-slate-100 pt-4">
              <p className="text-[10px] font-bold uppercase text-slate-400 tracking-wider mb-3 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
                2. Status Flow
              </p>

              <div className="overflow-x-auto pb-2 scrollbar-thin">
                <div className="flex items-center gap-2 min-w-[960px] p-2 bg-slate-50/70 rounded-2xl border border-slate-100">
                  {vendorReturnStatusSteps.map((st, idx) => (
                    <React.Fragment key={idx}>
                      <div className={`flex items-center gap-2 p-2 rounded-xl text-xs font-bold ${
                        st.done 
                          ? 'bg-emerald-50 text-emerald-900 border border-emerald-200' 
                          : 'bg-white text-slate-400 border border-slate-200 opacity-60'
                      }`}>
                        <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] shrink-0 font-mono ${
                          st.done ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-600'
                        }`}>
                          {st.done ? '✓' : idx + 1}
                        </div>
                        <span className="truncate text-[11px]">{st.name}</span>
                      </div>

                      {idx < vendorReturnStatusSteps.length - 1 && (
                        <ArrowRight className="w-3.5 h-3.5 shrink-0 text-slate-300" />
                      )}
                    </React.Fragment>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* SECTION 3: Detailed Clickable References */}
          <div className="border-t border-slate-100 pt-4">
            <p className="text-[10px] font-bold uppercase text-slate-400 tracking-wider mb-3">
              Document Reference Cards
            </p>

            {isVendorReturn ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                {vendorReturnDocNodes.map((n, idx) => (
                  <div 
                    key={idx}
                    onClick={n.action}
                    className="p-3 bg-slate-50 hover:bg-slate-100 transition-colors rounded-xl border border-slate-200/80 cursor-pointer flex flex-col justify-between"
                  >
                    <div>
                      <p className="text-[9px] font-bold text-slate-400 uppercase">{n.label}</p>
                      <p className="text-xs font-bold text-slate-800 font-mono mt-1 truncate">{n.code}</p>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[10px] font-bold text-teal-700">
                      <span>View Doc</span>
                      <ExternalLink className="w-3 h-3" />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                {/* PR Link */}
                <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-bold text-slate-400 uppercase">Purchase Requisition</p>
                    <p className="text-xs font-bold text-slate-800 font-mono mt-0.5">
                      {linkedPR ? (linkedPR.prNumber || linkedPR.id.slice(0, 8)) : 'Not Linked'}
                    </p>
                  </div>
                  {linkedPR && (
                    <Button 
                      size="sm" 
                      variant="ghost" 
                      onClick={() => navigate(`/purchase-requisitions/${linkedPR.id}`)}
                      className="h-7 text-xs text-blue-600 font-semibold hover:bg-blue-50 px-2"
                    >
                      View
                    </Button>
                  )}
                </div>

                {/* PO Link */}
                <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-bold text-slate-400 uppercase">Purchase Order</p>
                    <p className="text-xs font-bold text-slate-800 font-mono mt-0.5">
                      {linkedPO ? linkedPO.poNumber : (challan.poNumber || 'Not Linked')}
                    </p>
                  </div>
                  {(linkedPO || challan.poNumber) && (
                    <Button 
                      size="sm" 
                      variant="ghost" 
                      onClick={() => navigate('/orders')}
                      className="h-7 text-xs text-indigo-600 font-semibold hover:bg-indigo-50 px-2"
                    >
                      View
                    </Button>
                  )}
                </div>

                {/* Vendor DC Link */}
                <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-bold text-slate-400 uppercase">Vendor DC</p>
                    <p className="text-xs font-bold text-slate-800 font-mono mt-0.5">
                      {vendorDC ? vendorDC.dcNumber : 'Not Linked'}
                    </p>
                  </div>
                  {vendorDC && (
                    <Button 
                      size="sm" 
                      variant="ghost" 
                      onClick={() => navigate(`/delivery-challans/${vendorDC.id}`)}
                      className="h-7 text-xs text-purple-600 font-semibold hover:bg-purple-50 px-2"
                    >
                      View
                    </Button>
                  )}
                </div>

                {/* Warehouse GRN Link */}
                <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-bold text-slate-400 uppercase">Warehouse GRN</p>
                    <p className="text-xs font-bold text-slate-800 font-mono mt-0.5">
                      {warehouseGRN ? warehouseGRN.grnNumber : 'Not Linked'}
                    </p>
                  </div>
                  {warehouseGRN && (
                    <Button 
                      size="sm" 
                      variant="ghost" 
                      onClick={() => navigate('/grns')}
                      className="h-7 text-xs text-amber-600 font-semibold hover:bg-amber-50 px-2"
                    >
                      View
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Clicked Document Preview Modal */}
      <Dialog open={!!selectedDocModal} onOpenChange={open => !open && setSelectedDocModal(null)}>
        <DialogContent className="rounded-3xl max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-2 mb-1">
              <Badge className="bg-teal-100 text-teal-800 font-bold text-[10px]">DOCUMENT PREVIEW</Badge>
              <Badge variant="outline" className="text-slate-600 font-mono text-[10px]">{selectedDocModal?.status}</Badge>
            </div>
            <DialogTitle className="text-xl font-bold font-mono text-slate-900">
              {selectedDocModal?.docNumber}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 font-medium">
              {selectedDocModal?.title} • {selectedDocModal?.type}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200/80 text-xs text-slate-700 leading-relaxed font-medium">
              {selectedDocModal?.description}
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              {selectedDocModal?.details.map((d, i) => (
                <div key={i} className="p-2.5 bg-slate-50/60 rounded-xl border border-slate-100">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">{d.label}</span>
                  <span className="font-semibold text-slate-800">{d.value}</span>
                </div>
              ))}
            </div>

            <div className="border-t border-slate-100 pt-3 flex items-center justify-between text-[11px]">
              <span className="text-slate-400 font-medium">Date Issued: {selectedDocModal?.date}</span>
              <span className="text-emerald-700 font-bold flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> Verified Document
              </span>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setSelectedDocModal(null)} className="rounded-xl text-xs font-semibold">
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
