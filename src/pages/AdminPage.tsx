import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { db } from '@/lib/firebase';
import { collection, addDoc, doc, setDoc, updateDoc, query, orderBy, getDocs, onSnapshot, where } from 'firebase/firestore';
import { UserRole } from '@/types';
import { Shield, Search, Mail, Building, Phone } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { formatDateIndian } from "@/utils/dateFormatter";

interface DemoRequest {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  companyName: string;
  phoneNumber: string;
  companySize: string;
  status: string;
  createdAt: string;
}

export default function AdminPage() {
  const { user, profile } = useAuth();
  const [demoRequests, setDemoRequests] = useState<DemoRequest[]>([]);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    // Only admins should see this, but it's protected by rules anyway.
    if (profile?.role !== UserRole.ADMIN) return;

    const q = query(collection(db, 'demoRequests'), orderBy('createdAt', 'desc'));
    
    // Realtime listen to demo requests
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const requests: DemoRequest[] = [];
      snapshot.forEach(doc => {
        requests.push({ id: doc.id, ...doc.data() } as DemoRequest);
      });
      setDemoRequests(requests);
    }, (error) => {
      console.error("Error fetching demo requests:", error);
    });

    return () => unsubscribe();
  }, [profile]);

  const filteredRequests = demoRequests.filter(req => {
    const q = searchQuery.toLowerCase();
    return (
      req.firstName?.toLowerCase().includes(q) ||
      req.lastName?.toLowerCase().includes(q) ||
      req.email?.toLowerCase().includes(q) ||
      req.status?.toLowerCase().includes(q)
    );
  });

  if (profile?.role !== UserRole.ADMIN) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] space-y-4">
        <div className="w-16 h-16 bg-red-100 rounded-2xl flex items-center justify-center text-red-600">
          <Shield className="w-8 h-8" />
        </div>
        <h1 className="text-2xl font-bold text-slate-900">Access Restricted</h1>
        <p className="text-slate-500 text-sm text-center max-w-md">
          Platform Administration is restricted strictly to authorized Platform ADMIN accounts.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 font-serif italic">Administrative Control</h1>
        <p className="text-slate-500 text-sm">System configuration and maintenance.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-1 gap-8">
        <div className="bg-white p-8 border border-slate-200 rounded-sm space-y-4 max-w-md">
          <h2 className="text-lg font-bold italic">System Health</h2>
          <div className="space-y-2">
            <div className="flex justify-between text-xs font-mono">
              <span className="text-slate-400 uppercase">Database Status</span>
              <span className="text-green-600 font-bold uppercase tracking-widest flex items-center gap-1">
                <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></span> Operational
              </span>
            </div>
            <div className="flex justify-between text-xs font-mono">
              <span className="text-slate-400 uppercase">Auth Mode</span>
              <span className="text-slate-900 font-bold">FIREBASE_OAUTH</span>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-sm overflow-hidden">
        <div className="p-6 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold">Demo Requests</h2>
            <p className="text-sm text-slate-500">Manage incoming requests from the landing page.</p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input 
              placeholder="Search requests..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-10 bg-white"
            />
          </div>
        </div>
        
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm whitespace-nowrap">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-xs font-bold">
              <tr>
                <th className="px-6 py-4">Name</th>
                <th className="px-6 py-4">Company</th>
                <th className="px-6 py-4">Contact</th>
                <th className="px-6 py-4">Company Size</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4">Requested On</th>
                <th className="px-6 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredRequests.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-slate-500 py-10">
                    No demo requests found.
                  </td>
                </tr>
              ) : (
                filteredRequests.map((req) => (
                  <tr key={req.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="px-6 py-4">
                      <div className="font-bold text-slate-900">{req.firstName} {req.lastName}</div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-bold text-slate-700 font-sans">{req.companyName}</div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center text-slate-600 gap-1.5 text-xs">
                          <Mail className="w-3.5 h-3.5 text-slate-400" />
                          {req.email}
                        </div>
                        {req.phoneNumber && (
                           <div className="flex items-center text-slate-500 gap-1.5 text-xs">
                             <Phone className="w-3.5 h-3.5 text-slate-400" />
                             {req.phoneNumber}
                           </div>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 text-xs font-bold border border-slate-200">
                        <Building className="w-3.5 h-3.5" />
                        {req.companySize || 'N/A'}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span className={`inline-flex px-2 py-1 text-[10px] font-bold uppercase tracking-wider rounded-md border ${
                        req.status === 'Pending' 
                          ? 'bg-amber-50 text-amber-700 border-amber-200' 
                          : req.status === 'Contacted' 
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : 'bg-green-50 text-green-700 border-green-200'
                      }`}>
                        {req.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-slate-500">
                      {req.createdAt ? formatDateIndian(new Date(req.createdAt), true) : 'Unknown'}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <Button 
                        variant="outline" 
                        size="sm"
                        onClick={async () => {
                          const newStatus = req.status === 'Pending' ? 'Contacted' : req.status === 'Contacted' ? 'Converted' : 'Pending';
                          try {
                            await updateDoc(doc(db, 'demoRequests', req.id), { status: newStatus });
                            
                            // Audit log
                            await addDoc(collection(db, 'auditLogs'), {
                              action: 'UPDATE_DEMO_REQUEST_STATUS',
                              entityId: req.id,
                              entityType: 'demoRequests',
                              details: `Status changed from ${req.status} to ${newStatus}`,
                              performedBy: user?.uid || 'unknown',
                              performedAt: new Date().toISOString()
                            });

                            toast.success(`Status updated to ${newStatus}`);
                          } catch(err) {
                            toast.error('Failed to update status');
                          }
                        }}
                      >
                        Change Status
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
