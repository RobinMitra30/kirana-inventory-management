import React, { useEffect, useState } from 'react';
import { MaterialPriceHistoryService, VendorService } from '@/services/store';
import { MaterialPriceHistoryRecord, Vendor } from '@/types';
import { Badge } from '@/components/ui/badge';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ArrowDown, ArrowUp, Minus } from 'lucide-react';
import { formatDateIndian } from "@/utils/dateFormatter";

interface PriceComparisonBadgeProps {
  materialId: string;
  currentPrice: number;
}

export function PriceComparisonBadge({ materialId, currentPrice }: PriceComparisonBadgeProps) {
  const [lastRecord, setLastRecord] = useState<MaterialPriceHistoryRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [vendors, setVendors] = useState<Vendor[]>([]);

  useEffect(() => {
    const unsubVendors = VendorService.subscribe((data) => {
      setVendors(data);
    });
    return () => {
      unsubVendors();
    };
  }, []);

  useEffect(() => {
    if (!materialId) {
      setLoading(false);
      return;
    }
    
    let isMounted = true;
    const fetchLatest = async () => {
      setLoading(true);
      const record = await MaterialPriceHistoryService.getLatestPrice(materialId);
      if (isMounted) {
        setLastRecord(record as MaterialPriceHistoryRecord);
        setLoading(false);
      }
    };
    fetchLatest();
    return () => { isMounted = false; };
  }, [materialId]);

  if (loading || !lastRecord) {
    return null; // Return null if no history or loading
  }

  const prevPrice = lastRecord?.unitPrice ?? 0;
  const currPrice = currentPrice ?? 0;
  const diff = currPrice - prevPrice;
  const percentDiff = prevPrice > 0 ? (diff / prevPrice) * 100 : 0;
  const absPercent = Math.abs(percentDiff);

  const resolvedVendorName = (() => {
    if (!lastRecord) return 'N/A';
    if (lastRecord.vendorId) {
      const match = vendors.find(v => v.id === lastRecord.vendorId);
      if (match?.name) return match.name;
    }
    return lastRecord.vendorName || 'N/A';
  })();

  let status: 'lower' | 'similar' | 'higher' = 'similar';
  if (percentDiff > 2) {
    status = 'higher';
  } else if (percentDiff < -2) {
    status = 'lower';
  }

  const badgeProps = {
    higher: { color: 'bg-red-100 text-red-800 hover:bg-red-100', icon: <ArrowUp className="w-3 h-3 mr-1" /> },
    lower: { color: 'bg-green-100 text-green-800 hover:bg-green-100', icon: <ArrowDown className="w-3 h-3 mr-1" /> },
    similar: { color: 'bg-yellow-100 text-yellow-800 hover:bg-yellow-100', icon: <Minus className="w-3 h-3 mr-1" /> }
  };

  const { color, icon } = badgeProps[status];

  const getSafeDateStr = (dateStr: string | undefined | null) => {
    if (!dateStr) return 'N/A';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return 'N/A';
      return formatDateIndian(d);
    } catch {
      return 'N/A';
    }
  };

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger render={
          <Badge className={`cursor-help ml-2 flex items-center ${color}`} variant="outline">
            {icon}
            {absPercent.toFixed(1)}%
          </Badge>
        } />
        <TooltipContent className="p-3 text-sm space-y-1 w-64 bg-white shadow-lg border border-slate-200 text-slate-800">
          <div className="font-medium border-b border-slate-100 pb-1 mb-2">Price Comparison</div>
          <div className="flex justify-between">
            <span className="text-slate-500">Last Price:</span>
            <span className="font-bold">₹{prevPrice.toLocaleString()}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Current:</span>
            <span className="font-bold">₹{currPrice.toLocaleString()}</span>
          </div>
          <div className={`flex justify-between ${status === 'higher' ? 'text-red-600' : (status === 'lower' ? 'text-green-600' : 'text-yellow-600')}`}>
            <span>{status === 'higher' ? 'Increase:' : (status === 'lower' ? 'Saving:' : 'Difference:')}</span>
            <span className="font-bold">₹{Math.abs(diff).toLocaleString()} ({absPercent.toFixed(1)}%)</span>
          </div>
          <div className="text-xs text-slate-400 mt-2 border-t border-slate-100 pt-2">
            Prev. Vendor: {resolvedVendorName}
          </div>
          <div className="text-xs text-slate-400">
            Date: {getSafeDateStr(lastRecord?.purchaseDate)}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
