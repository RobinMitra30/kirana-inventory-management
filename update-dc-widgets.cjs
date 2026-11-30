const fs = require('fs');
let content = fs.readFileSync('src/components/DeliveryChallanDashboardWidgets.tsx', 'utf8');

content = content.replace(
  `  const cardsList = [
    {
      title: 'Pending Dispatch',
      value: pendingDispatchCount,
      description: 'Approved & awaiting departure',
      icon: Clock,
      color: 'bg-amber-500/10 text-amber-700 border-amber-200/60',
      badgeBg: 'bg-amber-100 text-amber-800'
    },
    {
      title: 'In Transit',
      value: inTransitCount,
      description: 'On road to destination site',
      icon: Truck,
      color: 'bg-blue-500/10 text-blue-700 border-blue-200/60',
      badgeBg: 'bg-blue-100 text-blue-800'
    },
    {
      title: 'Pending GRN',
      value: pendingGRNCount,
      description: 'Delivered, waiting site GRN',
      icon: PackageCheck,
      color: 'bg-purple-500/10 text-purple-700 border-purple-200/60',
      badgeBg: 'bg-purple-100 text-purple-800'
    },
    {
      title: 'Closed DC',
      value: closedDCCount,
      description: 'Fully fulfilled & acknowledged',
      icon: CheckCircle2,
      color: 'bg-emerald-500/10 text-emerald-700 border-emerald-200/60',
      badgeBg: 'bg-emerald-100 text-emerald-800'
    },
    {
      title: "Today's Dispatches",
      value: todayDispatchesCount,
      description: 'Dispatched on current date',
      icon: Send,
      color: 'bg-teal-500/10 text-teal-700 border-teal-200/60',
      badgeBg: 'bg-teal-100 text-teal-800'
    },
    {
      title: "Today's Deliveries",
      value: todayDeliveriesCount,
      description: 'Received or expected today',
      icon: Calendar,
      color: 'bg-indigo-500/10 text-indigo-700 border-indigo-200/60',
      badgeBg: 'bg-indigo-100 text-indigo-800'
    },
    {
      title: 'Vendor Deliveries',
      value: vendorDeliveriesCount,
      description: 'Direct procurement from vendors',
      icon: Building2,
      color: 'bg-rose-500/10 text-rose-700 border-rose-200/60',
      badgeBg: 'bg-rose-100 text-rose-800'
    },
    {
      title: 'Internal Transfers',
      value: internalTransfersCount,
      description: 'Main warehouse to project site',
      icon: ArrowRightLeft,
      color: 'bg-cyan-500/10 text-cyan-700 border-cyan-200/60',
      badgeBg: 'bg-cyan-100 text-cyan-800'
    }
  ];`,
  `  const cardsList = [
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
      onClick: () => navigate('/delivery-challans?status=DISPATCHED')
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
  ];`
);

content = content.replace(
  `            <Card key={idx} className="rounded-2xl border border-slate-100/80 shadow-md shadow-slate-900/5 bg-white/70 backdrop-blur-md relative overflow-hidden group hover:scale-[1.01] transition-transform">`,
  `            <Card 
              key={idx} 
              onClick={card.onClick}
              className="rounded-2xl border border-slate-100/80 shadow-md shadow-slate-900/5 bg-white/70 backdrop-blur-md relative overflow-hidden group hover:scale-[1.02] hover:shadow-lg transition-all duration-300 cursor-pointer"
            >`
);

fs.writeFileSync('src/components/DeliveryChallanDashboardWidgets.tsx', content);
console.log('Widgets updated');
