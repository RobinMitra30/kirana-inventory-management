import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { DeliveryChallanService, GRNService } from '@/services/store';
import { DeliveryChallan, GRN, DCType, DCStatus } from '@/types';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { 
  Truck, 
  Clock, 
  PackageCheck, 
  CheckCircle2, 
  Calendar, 
  Building2, 
  ArrowRightLeft, 
  TrendingUp, 
  Layers, 
  Box, 
  ArrowRight,
  Send,
  CheckSquare
} from 'lucide-react';
import { 
  ResponsiveContainer, 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  Tooltip, 
  CartesianGrid, 
  AreaChart, 
  Area, 
  Cell 
} from 'recharts';
import { formatDateIndian } from "@/utils/dateFormatter";

export function DeliveryChallanDashboardWidgets({ projectId }: { projectId?: string } = {}) {
  const navigate = useNavigate();
  const [allChallans, setAllChallans] = useState<DeliveryChallan[]>([]);
  const [allGrns, setAllGrns] = useState<GRN[]>([]);

  useEffect(() => {
    const unsubDC = DeliveryChallanService.subscribe(setAllChallans);
    const unsubGRN = GRNService.subscribe(setAllGrns);
    return () => {
      unsubDC();
      unsubGRN();
    };
  }, []);

  const challans = useMemo(() => {
    if (!projectId) return allChallans;
    return allChallans.filter(c => c.projectId === projectId || c.destinationProjectId === projectId || c.sourceProjectId === projectId);
  }, [allChallans, projectId]);

  const grns = useMemo(() => {
    if (!projectId) return allGrns;
    return allGrns.filter(g => g.projectId === projectId);
  }, [allGrns, projectId]);

  const isToday = (dateStr?: string) => {
    if (!dateStr) return false;
    const todayStr = new Date().toISOString().split('T')[0];
    return dateStr.startsWith(todayStr);
  };

  // Metric Computations
  const pendingDispatchCount = useMemo(() => {
    return challans.filter(c => c.status === DCStatus.APPROVED || c.status === DCStatus.DRAFT || c.status === 'PENDING').length;
  }, [challans]);

  const inTransitCount = useMemo(() => {
    return challans.filter(c => c.status === DCStatus.IN_TRANSIT).length;
  }, [challans]);

  const pendingGRNCount = useMemo(() => {
    return challans.filter(c => {
      const isDispatched = c.status === DCStatus.IN_TRANSIT || c.status === DCStatus.DELIVERED || c.status === DCStatus.APPROVED;
      const hasGRN = grns.some(g => g.dcId === c.id || g.dcNumber === c.dcNumber);
      return isDispatched && !hasGRN;
    }).length;
  }, [challans, grns]);

  const closedDCCount = useMemo(() => {
    return challans.filter(c => c.status === DCStatus.CLOSED || c.status === DCStatus.DELIVERED || grns.some(g => g.dcId === c.id || g.dcNumber === c.dcNumber)).length;
  }, [challans, grns]);

  const todayDispatchesCount = useMemo(() => {
    return challans.filter(c => isToday(c.dispatchDate) || (c.status === DCStatus.IN_TRANSIT && isToday(c.createdAt))).length;
  }, [challans]);

  const todayDeliveriesCount = useMemo(() => {
    return challans.filter(c => isToday(c.expectedDeliveryDate) || grns.some(g => (g.dcId === c.id || g.dcNumber === c.dcNumber) && isToday(g.createdAt || g.receivedDate))).length;
  }, [challans, grns]);

  const vendorDeliveriesCount = useMemo(() => {
    return challans.filter(c => c.dcType === DCType.VENDOR || c.dcType === 'VENDOR').length;
  }, [challans]);

  const internalTransfersCount = useMemo(() => {
    return challans.filter(c => c.dcType === DCType.INTERNAL || c.dcType === 'INTERNAL').length;
  }, [challans]);

  // Chart 1: Daily Dispatch Data (Past 7 Days)
  const dailyDispatchData = useMemo(() => {
    const days: { date: string; label: string; count: number; qty: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      const label = formatDateIndian(d);

      const dayChallans = challans.filter(c => (c.dispatchDate && c.dispatchDate.startsWith(dateStr)) || (c.createdAt && c.createdAt.startsWith(dateStr)));
      const count = dayChallans.length;
      const qty = dayChallans.reduce((sum, c) => {
        const itemSum = (c.items || []).reduce((s, it) => s + (it.dispatchQuantity || it.quantity || 0), 0);
        return sum + itemSum;
      }, 0);

      days.push({ date: dateStr, label, count, qty });
    }
    return days;
  }, [challans]);

  // Chart 2: Monthly Dispatch Data (Past 6 Months)
  const monthlyDispatchData = useMemo(() => {
    const months: { monthKey: string; label: string; count: number; qty: number }[] = [];
    const now = new Date();

    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const monthKey = `${year}-${month}`;
      const label = formatDateIndian(d);

      const monthChallans = challans.filter(c => {
        const dateStr = c.dispatchDate || c.createdAt;
        return dateStr && dateStr.startsWith(monthKey);
      });

      const count = monthChallans.length;
      const qty = monthChallans.reduce((sum, c) => {
        const itemSum = (c.items || []).reduce((s, it) => s + (it.dispatchQuantity || it.quantity || 0), 0);
        return sum + itemSum;
      }, 0);

      months.push({ monthKey, label, count, qty });
    }
    return months;
  }, [challans]);

  // Chart 3: Top Dispatched Materials
  const topDispatchedMaterials = useMemo(() => {
    const matMap: Record<string, { name: string; totalQty: number; uom: string }> = {};

    challans.forEach(c => {
      (c.items || []).forEach(it => {
        const name = it.productName || it.productId || 'Unknown Item';
        const qty = Number(it.dispatchQuantity || it.quantity) || 0;
        const uom = it.uom || 'units';

        if (!matMap[name]) {
          matMap[name] = { name, totalQty: 0, uom };
        }
        matMap[name].totalQty += qty;
      });
    });

    return Object.values(matMap)
      .sort((a, b) => b.totalQty - a.totalQty)
      .slice(0, 6);
  }, [challans]);

  const cardsList = [
    {
      title: 'Pending Dispatch',
      value: pendingDispatchCount,
      description: 'Approved & awaiting departure',
      icon: Clock,
      color: 'bg-amber-500/10 text-amber-700 border-amber-200/60',
      badgeBg: 'bg-amber-100 text-amber-800',
      onClick: () => navigate('/delivery-challans?status=APPROVED')
    },
    {
      title: 'In Transit',
      value: inTransitCount,
      description: 'On road to destination site',
      icon: Truck,
      color: 'bg-blue-500/10 text-blue-700 border-blue-200/60',
      badgeBg: 'bg-blue-100 text-blue-800',
      onClick: () => navigate('/delivery-challans?status=IN_TRANSIT')
    },
    {
      title: 'Pending GRN',
      value: pendingGRNCount,
      description: 'Delivered, waiting site GRN',
      icon: PackageCheck,
      color: 'bg-purple-500/10 text-purple-700 border-purple-200/60',
      badgeBg: 'bg-purple-100 text-purple-800',
      onClick: () => navigate('/grns?status=PENDING_APPROVAL')
    },
    {
      title: 'Closed DC',
      value: closedDCCount,
      description: 'Fully fulfilled & acknowledged',
      icon: CheckCircle2,
      color: 'bg-emerald-500/10 text-emerald-700 border-emerald-200/60',
      badgeBg: 'bg-emerald-100 text-emerald-800',
      onClick: () => navigate('/delivery-challans?status=CLOSED')
    },
    {
      title: "Today's Dispatches",
      value: todayDispatchesCount,
      description: 'Dispatched on current date',
      icon: Send,
      color: 'bg-teal-500/10 text-teal-700 border-teal-200/60',
      badgeBg: 'bg-teal-100 text-teal-800',
      onClick: () => navigate('/delivery-challans?dispatchDate=today')
    },
    {
      title: "Today's Deliveries",
      value: todayDeliveriesCount,
      description: 'Received or expected today',
      icon: Calendar,
      color: 'bg-indigo-500/10 text-indigo-700 border-indigo-200/60',
      badgeBg: 'bg-indigo-100 text-indigo-800',
      onClick: () => navigate('/delivery-challans?deliveredDate=today')
    },
    {
      title: 'Vendor Deliveries',
      value: vendorDeliveriesCount,
      description: 'Direct procurement from vendors',
      icon: Building2,
      color: 'bg-rose-500/10 text-rose-700 border-rose-200/60',
      badgeBg: 'bg-rose-100 text-rose-800',
      onClick: () => navigate('/delivery-challans?type=VENDOR_DELIVERY')
    },
    {
      title: 'Internal Transfers',
      value: internalTransfersCount,
      description: 'Main warehouse to project site',
      icon: ArrowRightLeft,
      color: 'bg-cyan-500/10 text-cyan-700 border-cyan-200/60',
      badgeBg: 'bg-cyan-100 text-cyan-800',
      onClick: () => navigate('/delivery-challans?type=INTERNAL_TRANSFER')
    }
  ];

  return (
    <div className="space-y-6 pt-2">
      {/* Section Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <Truck className="w-6 h-6 text-teal-600" />
            Delivery Challan Logistics Widgets
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time material dispatch, in-transit monitoring, and site receipt analytics
          </p>
        </div>
        <Button
          onClick={() => navigate('/delivery-challans')}
          variant="outline"
          size="sm"
          className="h-8 text-xs font-bold text-slate-700 border-slate-200 hover:bg-slate-50 rounded-full gap-1"
        >
          View Challans
          <ArrowRight className="w-3.5 h-3.5" />
        </Button>
      </div>

      {/* 8 Delivery Challan Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cardsList.map((card, idx) => {
          const Icon = card.icon;
          return (
            <Card 
              key={idx} 
              onClick={card.onClick}
              className="rounded-2xl border border-slate-100/80 shadow-md shadow-slate-900/5 bg-white/70 backdrop-blur-md relative overflow-hidden group hover:scale-[1.02] hover:shadow-lg transition-all duration-300 cursor-pointer"
            >
              <CardContent className="p-5 flex flex-col justify-between h-36">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-slate-500 font-bold flex items-center gap-1.5">
                      {card.title}
                    </p>
                    <h3 className="text-3xl font-black text-slate-900 mt-1.5 font-mono tracking-tight leading-none">
                      {card.value}
                    </h3>
                  </div>
                  <div className={`p-2 rounded-xl border ${card.color}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-500 font-medium mt-auto">
                  <span>{card.description}</span>
                  <Badge className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${card.badgeBg}`}>
                    Live
                  </Badge>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Delivery Challan Analytics Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Chart 1: Daily Dispatch Trend */}
        <Card className="rounded-2xl border border-slate-100/80 shadow-md shadow-slate-900/5 bg-white/70 backdrop-blur-md p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <CardTitle className="text-base font-bold text-slate-900">Daily Dispatch Trend</CardTitle>
                <CardDescription className="text-xs text-slate-500">Challan dispatches over the last 7 days</CardDescription>
              </div>
              <Badge variant="outline" className="text-[10px] font-mono text-teal-700 bg-teal-50 border-teal-200">
                Last 7 Days
              </Badge>
            </div>

            <div className="h-56 w-full pt-2">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailyDispatchData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip 
                    contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', border: 'none', color: '#fff', fontSize: '11px' }}
                    labelStyle={{ color: '#94a3b8', fontWeight: 'bold' }}
                    formatter={(val: any) => [`${val} Challans`, 'Dispatches']}
                  />
                  <Bar dataKey="count" radius={[6, 6, 0, 0]} fill="#0d9488">
                    {dailyDispatchData.map((_, index) => (
                      <Cell key={`cell-${index}`} fill={index === dailyDispatchData.length - 1 ? '#0f766e' : '#14b8a6'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </Card>

        {/* Chart 2: Monthly Dispatch Trend */}
        <Card className="rounded-2xl border border-slate-100/80 shadow-md shadow-slate-900/5 bg-white/70 backdrop-blur-md p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <CardTitle className="text-base font-bold text-slate-900">Monthly Dispatch Trend</CardTitle>
                <CardDescription className="text-xs text-slate-500">Material dispatch volume over 6 months</CardDescription>
              </div>
              <Badge variant="outline" className="text-[10px] font-mono text-indigo-700 bg-indigo-50 border-indigo-200">
                6 Months
              </Badge>
            </div>

            <div className="h-56 w-full pt-2">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={monthlyDispatchData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorQty" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6366f1" stopOpacity={0.4}/>
                      <stop offset="95%" stopColor="#6366f1" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip 
                    contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', border: 'none', color: '#fff', fontSize: '11px' }}
                    labelStyle={{ color: '#94a3b8', fontWeight: 'bold' }}
                    formatter={(val: any) => [`${val} units`, 'Dispatched Qty']}
                  />
                  <Area type="monotone" dataKey="qty" stroke="#4f46e5" strokeWidth={2.5} fillOpacity={1} fill="url(#colorQty)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </Card>

        {/* Chart 3: Top Dispatched Materials */}
        <Card className="rounded-2xl border border-slate-100/80 shadow-md shadow-slate-900/5 bg-white/70 backdrop-blur-md p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <CardTitle className="text-base font-bold text-slate-900">Top Dispatched Materials</CardTitle>
                <CardDescription className="text-xs text-slate-500">Highest quantity materials issued via DC</CardDescription>
              </div>
              <Badge variant="outline" className="text-[10px] font-mono text-amber-700 bg-amber-50 border-amber-200">
                By Quantity
              </Badge>
            </div>

            <div className="h-56 w-full pt-2">
              {topDispatchedMaterials.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-400 font-medium">
                  No Dispatched Materials Recorded
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={topDispatchedMaterials} layout="vertical" margin={{ top: 5, right: 10, left: 10, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                    <XAxis type="number" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <YAxis dataKey="name" type="category" width={80} tick={{ fontSize: 9, fill: '#334155' }} axisLine={false} tickLine={false} />
                    <Tooltip 
                      contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', border: 'none', color: '#fff', fontSize: '11px' }}
                      formatter={(val: any, name: any, props: any) => [`${val} ${props.payload.uom}`, 'Total Dispatched']}
                    />
                    <Bar dataKey="totalQty" radius={[0, 6, 6, 0]} fill="#f59e0b">
                      {topDispatchedMaterials.map((_, index) => (
                        <Cell key={`cell-${index}`} fill={index === 0 ? '#d97706' : '#f59e0b'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
