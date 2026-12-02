import React, { useState, useEffect, useMemo } from 'react';
import { VendorService, POService } from '@/services/store';
import { Vendor, PurchaseOrder } from '@/types';
import { NewVendorDialog } from '@/components/NewVendorDialog';
import { VendorCreditService } from '@/services/vendorCreditService';
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Truck, Star, Mail, Phone, Plus, BarChart3, AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { calculatePOPaymentDetails } from '@/utils/paymentUtils';
import { useAuth } from '@/lib/auth-context';
import { UserRole } from '@/types';
import { VendorCreditReportModal } from '@/components/VendorCreditReportModal';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';

const isProfileIncomplete = (vendor: Vendor) => {
  return !vendor.gstNumber || !vendor.phone || !vendor.address || !vendor.email;
};

export default function VendorsPage() {
  const { profile, shop, loading: authLoading } = useAuth();
  const shopId = profile?.shopId || shop?.shopId || '';
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [isCreditReportOpen, setIsCreditReportOpen] = useState(false);
  const [defaultCreditVendorId, setDefaultCreditVendorId] = useState<string | undefined>();

  const hasCreditReportAccess = profile?.role === UserRole.ADMIN || profile?.role === UserRole.PROJECT_MANAGER || profile?.role === UserRole.PURCHASE_MANAGER;

  useEffect(() => {
    if (authLoading || !shopId) {
      if (!authLoading && !shopId) {
        setVendors([]);
        setPos([]);
      }
      return;
    }
    const unsubVendors = VendorService.subscribe(setVendors);
    const unsubPOs = POService.subscribe(setPos, { shopId });
    return () => {
      unsubVendors();
      unsubPOs();
    };
  }, [authLoading, shopId]);

  const vendorOutstandings = useMemo(() => {
    return VendorCreditService.calculateAllVendorsOutstanding(pos);
  }, [pos]);

  const openCreditLedger = (vendorId: string) => {
    if (!hasCreditReportAccess) return;
    setDefaultCreditVendorId(vendorId);
    setIsCreditReportOpen(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-end">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 font-serif italic">Vendor Directory</h1>
          <p className="text-slate-500 text-sm">Approved suppliers and quality ratings.</p>
        </div>
        <div className="flex gap-3">
          {hasCreditReportAccess && (
            <Button 
              variant="outline" 
              className="bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50"
              onClick={() => { setDefaultCreditVendorId(undefined); setIsCreditReportOpen(true); }}
            >
              <BarChart3 className="w-4 h-4 mr-2" />
              Credit Report
            </Button>
          )}
          <NewVendorDialog />
        </div>
      </div>
      <VendorCreditReportModal open={isCreditReportOpen} onOpenChange={setIsCreditReportOpen} vendors={vendors} pos={pos} defaultVendorId={defaultCreditVendorId} />

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto w-full">
          <div className="hidden md:block min-w-full">
            <Table compact>
              <TableHeader>
                <TableRow className="text-[10px] font-mono uppercase tracking-widest italic bg-slate-50">
                  <TableHead>Vendor Name</TableHead>
                  <TableHead>Contact Info</TableHead>
                  <TableHead>GST Number</TableHead>
                  <TableHead>Address</TableHead>
                  <TableHead>Categories</TableHead>
                  <TableHead className="text-right">Total Outstanding</TableHead>
                  <TableHead>Rating</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="text-sm">
                {vendors.map((vendor) => (
                  <TableRow key={vendor.id}>
                    <TableCell className="font-bold text-slate-900">
                       <div className="flex items-center gap-3">
                         <div className="w-8 h-8 rounded-full bg-orange-50 flex items-center justify-center">
                            <Truck className="w-4 h-4 text-orange-600" />
                         </div>
                         <Link to={`/vendors/${vendor.id}`} className="hover:text-orange-600 flex items-center gap-2">
                           {vendor.name}
                           <BarChart3 className="w-3 h-3 text-slate-400" />
                         </Link>
                         {isProfileIncomplete(vendor) && (
                           <Tooltip>
                             <TooltipTrigger asChild>
                               <span className="cursor-pointer text-amber-500 flex items-center shrink-0">
                                 <AlertTriangle className="w-3.5 h-3.5" />
                               </span>
                             </TooltipTrigger>
                             <TooltipContent>
                               <p className="text-xs font-medium">Vendor profile incomplete</p>
                             </TooltipContent>
                           </Tooltip>
                         )}
                       </div>
                    </TableCell>
                    <TableCell>
                       <div className="space-y-1">
                          <p className="flex items-center gap-2 text-xs text-slate-600"><Mail className="w-3 h-3" /> {vendor.email}</p>
                          <p className="flex items-center gap-2 text-xs text-slate-600"><Phone className="w-3 h-3" /> {vendor.phone || 'N/A'}</p>
                       </div>
                    </TableCell>
                    <TableCell>
                       <span className="font-mono text-xs text-slate-500">{vendor.gstNumber || 'N/A'}</span>
                    </TableCell>
                    <TableCell>
                       <span className="text-xs text-slate-500 max-w-[200px] truncate block" title={vendor.address}>{vendor.address || 'N/A'}</span>
                    </TableCell>
                    <TableCell>
                       <div className="flex gap-1 flex-wrap">
                          {vendor.categories?.map(c => <Badge key={c} variant="outline" className="text-[9px] uppercase px-1 h-4">{c}</Badge>)}
                       </div>
                    </TableCell>
                    <TableCell className="text-right">
                       <span className="font-mono font-bold text-rose-600">₹{(vendorOutstandings[vendor.id] || 0).toLocaleString()}</span>
                    </TableCell>
                    <TableCell>
                       <div className="flex items-center gap-1">
                          <Star className="w-3 h-3 text-yellow-500 fill-yellow-500" />
                          <span className="font-mono text-xs">{vendor.rating || '4.5'}</span>
                       </div>
                    </TableCell>
                    <TableCell>
                      <Badge className="bg-green-100 text-green-700 border-green-200 uppercase text-[9px]">Active</Badge>
                    </TableCell>
                  </TableRow>
                ))}
                {vendors.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} className="h-32 text-center text-slate-400 italic">No vendors registered.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          {/* Mobile View */}
          <div className="md:hidden flex flex-col p-4 gap-4 bg-slate-50">
            {vendors.map((vendor) => (
              <div key={vendor.id} className="bg-white border text-sm border-slate-100 p-4 flex flex-col gap-3 rounded-2xl shadow-sm">
                <div className="flex justify-between items-start">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-orange-50 flex items-center justify-center shrink-0">
                      <Truck className="w-4 h-4 text-orange-600" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <Link to={`/vendors/${vendor.id}`} className="font-bold text-slate-900 hover:text-orange-600 flex items-center gap-1">
                          {vendor.name}
                          <BarChart3 className="w-3 h-3 text-slate-400" />
                        </Link>
                        {isProfileIncomplete(vendor) && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span className="text-amber-500 cursor-pointer flex items-center">
                                <AlertTriangle className="w-3.5 h-3.5" />
                              </span>
                            </TooltipTrigger>
                            <TooltipContent>
                              <p className="text-xs font-medium">Vendor profile incomplete</p>
                            </TooltipContent>
                          </Tooltip>
                        )}
                      </div>
                      <div className="flex items-center gap-1 mt-0.5">
                        <Star className="w-3 h-3 text-yellow-500 fill-yellow-500" />
                        <span className="font-mono text-[10px] text-slate-500">{vendor.rating || '4.5'}</span>
                      </div>
                    </div>
                  </div>
                  <Badge className="bg-green-100 text-green-700 border-green-200 uppercase text-[9px]">Active</Badge>
                </div>
                <div className="bg-slate-50 rounded-lg p-3 space-y-2 mt-1">
                  <p className="flex items-center gap-2 text-xs text-slate-600"><Mail className="w-3 h-3 text-slate-400" /> {vendor.email}</p>
                  <p className="flex items-center gap-2 text-xs text-slate-600"><Phone className="w-3 h-3 text-slate-400" /> {vendor.phone || 'N/A'}</p>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] uppercase text-slate-400 font-bold tracking-widest">GST Number</span>
                  <span className="font-mono text-xs text-slate-600">{vendor.gstNumber || 'N/A'}</span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] uppercase text-slate-400 font-bold tracking-widest">Address</span>
                  <span className="text-xs text-slate-600">{vendor.address || 'N/A'}</span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] uppercase text-slate-400 font-bold tracking-widest">Total Outstanding</span>
                  <span className="font-mono text-sm font-bold text-rose-600">₹{(vendorOutstandings[vendor.id] || 0).toLocaleString()}</span>
                </div>
                {vendor.categories && vendor.categories.length > 0 && (
                   <div className="flex gap-1 flex-wrap mt-1">
                     {vendor.categories.map(c => <Badge key={c} variant="outline" className="text-[9px] uppercase px-2 py-0 h-5 border-slate-200 text-slate-600">{c}</Badge>)}
                   </div>
                )}
              </div>
            ))}
            {vendors.length === 0 && (
              <div className="h-32 flex items-center justify-center text-slate-400 italic">No vendors registered.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
