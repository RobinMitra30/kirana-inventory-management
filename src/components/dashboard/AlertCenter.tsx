import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AlertTriangle } from 'lucide-react';

export const AlertCenter = ({ data }: { data: any }) => {
    const alerts = [];
    if (data.delayedProjects > 0) alerts.push({ title: 'Delayed Projects', count: data.delayedProjects });
    if (data.pendingPOs > 0) alerts.push({ title: 'Pending POs', count: data.pendingPOs });
    if (data.pendingPRs > 0) alerts.push({ title: 'Pending Requisitions', count: data.pendingPRs });
    
    return (
        <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><AlertTriangle className="text-red-500" /> Alert Center</CardTitle></CardHeader>
            <CardContent>
                {alerts.map(a => <div key={a.title} className="flex justify-between p-2 border-b">{a.title} <span className="font-bold text-red-600">{a.count}</span></div>)}
                {alerts.length === 0 && <p className="text-green-600">No critical alerts.</p>}
            </CardContent>
        </Card>
    );
}
