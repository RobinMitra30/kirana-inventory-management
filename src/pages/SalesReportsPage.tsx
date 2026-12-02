import React, { useState, useEffect, useMemo } from 'react';
import { 
  BarChart3, 
  TrendingUp, 
  Receipt, 
  DollarSign, 
  Package, 
  Calendar 
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { SalesBillingService } from '@/services/store';
import { SalesInvoice } from '@/types';
import { useAuth } from '@/lib/auth-context';
import { formatDateIndian } from "@/utils/dateFormatter";

export default function SalesReportsPage() {
  const { profile, shop } = useAuth();
  const shopId = profile?.shopId || shop?.shopId || '';

  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);

  useEffect(() => {
    if (!shopId) return;
    const unsub = SalesBillingService.subscribeInvoices(shopId, setInvoices);
    return () => unsub();
  }, [shopId]);

  const metrics = useMemo(() => {
    const finalized = invoices.filter(i => i.invoiceStatus === 'FINALIZED');
    const totalSales = finalized.reduce((acc, curr) => acc + curr.grandTotal, 0);
    const totalInvoices = finalized.length;
    const avgBillValue = totalInvoices > 0 ? totalSales / totalInvoices : 0;
    const totalTaxCollected = finalized.reduce((acc, curr) => acc + curr.totalTax, 0);

    // Top selling products computation
    const productSalesMap = new Map<string, { name: string; sku: string; qty: number; revenue: number }>();
    finalized.forEach(inv => {
      inv.lineItems?.forEach(item => {
        const existing = productSalesMap.get(item.productId) || { name: item.productName, sku: item.sku, qty: 0, revenue: 0 };
        existing.qty += item.quantity;
        existing.revenue += item.lineTotal;
        productSalesMap.set(item.productId, existing);
      });
    });

    const topProducts = Array.from(productSalesMap.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 5);

    return {
      totalSales,
      totalInvoices,
      avgBillValue,
      totalTaxCollected,
      topProducts
    };
  }, [invoices]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 font-serif italic">Sales Reports & Analytics</h1>
        <p className="text-slate-500 text-sm">Real-time revenue metrics, invoice summaries, and top-selling grocery products.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold uppercase text-slate-500">Total Sales Revenue</CardTitle>
            <DollarSign className="w-4 h-4 text-emerald-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono text-slate-900">₹{metrics.totalSales.toFixed(2)}</div>
            <p className="text-[11px] text-slate-500 mt-1">From {metrics.totalInvoices} finalized bills</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold uppercase text-slate-500">Total Invoices Generated</CardTitle>
            <Receipt className="w-4 h-4 text-orange-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono text-slate-900">{metrics.totalInvoices}</div>
            <p className="text-[11px] text-slate-500 mt-1">Atomic inventory deductions logged</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold uppercase text-slate-500">Average Bill Value</CardTitle>
            <TrendingUp className="w-4 h-4 text-blue-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono text-slate-900">₹{metrics.avgBillValue.toFixed(2)}</div>
            <p className="text-[11px] text-slate-500 mt-1">Per transaction basket size</p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold uppercase text-slate-500">GST Tax Collected</CardTitle>
            <BarChart3 className="w-4 h-4 text-purple-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono text-slate-900">₹{metrics.totalTaxCollected.toFixed(2)}</div>
            <p className="text-[11px] text-slate-500 mt-1">CGST & SGST aggregated</p>
          </CardContent>
        </Card>
      </div>

      <Card className="border-slate-200 shadow-sm">
        <CardHeader>
          <CardTitle className="text-base font-bold text-slate-900">Top-Selling Products by Revenue</CardTitle>
          <CardDescription>Best-performing grocery items based on finalized sales bills.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product Name</TableHead>
                <TableHead>SKU</TableHead>
                <TableHead>Total Sold Qty</TableHead>
                <TableHead className="text-right">Total Revenue</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {metrics.topProducts.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-center py-6 text-slate-400">
                    No sales data available yet.
                  </TableCell>
                </TableRow>
              ) : (
                metrics.topProducts.map((p, idx) => (
                  <TableRow key={idx}>
                    <TableCell className="font-semibold text-slate-900">{p.name}</TableCell>
                    <TableCell className="font-mono text-xs text-slate-600">{p.sku}</TableCell>
                    <TableCell className="font-mono font-bold text-orange-600">{p.qty}</TableCell>
                    <TableCell className="text-right font-mono font-bold text-slate-900">₹{p.revenue.toFixed(2)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
