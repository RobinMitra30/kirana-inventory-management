import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export const KPISection = ({ data }: { data: any }) => (
    <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card><CardHeader><CardTitle className="text-sm">Active Projects</CardTitle></CardHeader><CardContent><div className="text-2xl font-bold">{data.activeProjects}</div></CardContent></Card>
        <Card><CardHeader><CardTitle className="text-sm">Total Project Value</CardTitle></CardHeader><CardContent><div className="text-2xl font-bold">₹{(data.totalProjectValue / 10000000).toFixed(1)}Cr</div></CardContent></Card>
        <Card><CardHeader><CardTitle className="text-sm">Procurement Cost</CardTitle></CardHeader><CardContent><div className="text-2xl font-bold">₹{(data.totalProcurementCost / 100000).toFixed(1)}L</div></CardContent></Card>
        <Card><CardHeader><CardTitle className="text-sm">Inventory Value</CardTitle></CardHeader><CardContent><div className="text-2xl font-bold">₹{(data.totalInventoryValue / 100000).toFixed(1)}L</div></CardContent></Card>
    </div>
);
