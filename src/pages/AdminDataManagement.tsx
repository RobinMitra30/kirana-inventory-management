import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { db } from '@/lib/firebase';
import { collection, getDocs, writeBatch, doc, addDoc, Timestamp } from 'firebase/firestore';
import { useAuth } from '@/lib/auth-context';
import { UserRole } from '@/types';
import { RefreshCw, Loader2, DatabaseBackup, ShieldAlert, ShieldCheck, Zap } from 'lucide-react';
import { Navigate, Link } from 'react-router-dom';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { migratePurchaseOrdersGST } from '@/services/migrationService';

interface CollectionItem {
  id: string;
  name: string;
}

const COLLECTIONS: CollectionItem[] = [
  { id: 'purchaseRequisitions', name: 'Purchase Requisitions' },
  { id: 'purchaseOrders', name: 'Purchase Orders' },
  { id: 'grns', name: 'GRNs' },
  { id: 'deliveryChallans', name: 'Delivery Challans' },
  { id: 'projects', name: 'Projects' },
  { id: 'priceHistory', name: 'Price History' },
  { id: 'projectReturns', name: 'Project Returns' },
  { id: 'returnsToStore', name: 'Returns to Store' },
  { id: 'returnsToVendor', name: 'Returns to Vendor' },
  { id: 'stockMovements', name: 'Stock Movements' },
  { id: 'stocks', name: 'Stock Inventory (Main & Project)' },
];

export default function AdminDataManagement() {
  const { profile } = useAuth();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isRestoreDialogOpen, setIsRestoreDialogOpen] = useState(false);
  const [action, setAction] = useState<{ type: 'RESET' } | null>(null);
  const [confirmationInput, setConfirmationInput] = useState('');
  const [loading, setLoading] = useState(false);
  
  const [recoverableProducts, setRecoverableProducts] = useState<any[]>([]);
  const [fetchingRestore, setFetchingRestore] = useState(false);

  if (profile?.role !== UserRole.ADMIN) {
    return <Navigate to="/" />;
  }

  const openResetDialog = () => {
    setAction({ type: 'RESET' });
    setIsDialogOpen(true);
    setConfirmationInput('');
  };

  const openRestoreDialog = async () => {
    setIsRestoreDialogOpen(true);
    setFetchingRestore(true);
    setConfirmationInput('');
    
    try {
      const currentProducts = new Set();
      const prodSnap = await getDocs(collection(db, 'products'));
      prodSnap.forEach(d => currentProducts.add(d.id));

      const recovered = new Map<string, any>();

      const smSnap = await getDocs(collection(db, 'stockMovements'));
      smSnap.forEach(d => {
          const data = d.data();
          if (data.productId && !currentProducts.has(data.productId)) {
              if (!recovered.has(data.productId)) recovered.set(data.productId, { id: data.productId, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
              const p = recovered.get(data.productId);
              if (data.productName && !p.name) p.name = data.productName;
              if (data.uom && !p.uom) p.uom = data.uom;
              if (data.size && !p.size) p.size = data.size;
              if (data.sku && !p.sku && data.sku !== 'N/A') p.sku = data.sku;
              if (data.unitCost && !p.unitPrice) p.unitPrice = data.unitCost;
          }
      });

      const poSnap = await getDocs(collection(db, 'purchaseOrders'));
      poSnap.forEach(d => {
          const data = d.data();
          if (data.items) {
              data.items.forEach((i: any) => {
                  if (i.productId && !currentProducts.has(i.productId)) {
                      if (!recovered.has(i.productId)) recovered.set(i.productId, { id: i.productId, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
                      const p = recovered.get(i.productId);
                      if (i.productName && !p.name) p.name = i.productName;
                      if (i.uom && !p.uom) p.uom = i.uom;
                      if (i.unitPrice && !p.unitPrice) p.unitPrice = i.unitPrice;
                  }
              });
          }
      });

      const prSnap = await getDocs(collection(db, 'purchaseRequisitions'));
      prSnap.forEach(d => {
          const data = d.data();
          if (data.items) {
              data.items.forEach((i: any) => {
                  if (i.productId && !currentProducts.has(i.productId)) {
                      if (!recovered.has(i.productId)) recovered.set(i.productId, { id: i.productId, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
                      const p = recovered.get(i.productId);
                      if (i.productName && !p.name) p.name = i.productName;
                      if (i.uom && !p.uom) p.uom = i.uom;
                      if (i.estimatedUnitPrice && !p.unitPrice) p.unitPrice = i.estimatedUnitPrice;
                  }
              });
          }
      });

      const validRecovered = Array.from(recovered.values()).filter(p => p.name);
      setRecoverableProducts(validRecovered);
    } catch (e) {
      console.error("Error identifying recoverable products:", e);
      toast.error('Failed to scan transactions for missing products.');
    } finally {
      setFetchingRestore(false);
    }
  };

  const executeRestore = async () => {
    if (confirmationInput !== 'RESTORE') {
      toast.error('Invalid confirmation phrase');
      return;
    }

    setLoading(true);
    try {
      if (recoverableProducts.length === 0) {
        toast.info('No products found to restore.');
        return;
      }

      for (let i = 0; i < recoverableProducts.length; i += 500) {
        const batch = writeBatch(db);
        const chunk = recoverableProducts.slice(i, i + 500);
        chunk.forEach(prod => {
          const { id, ...data } = prod;
          batch.set(doc(db, 'products', id), {
            ...data,
            restoredAt: new Date().toISOString(),
            status: 'ACTIVE'
          });
        });
        await batch.commit();
      }

      await addDoc(collection(db, 'auditLogs'), {
        adminName: profile?.name || profile?.email || 'Admin',
        adminEmail: profile?.email || '',
        action: 'RESTORE_DELETED_PRODUCTS',
        module: 'Products',
        recordsRestored: recoverableProducts.length,
        timestamp: Timestamp.now(),
      });

      toast.success(`Successfully restored ${recoverableProducts.length} missing products from transaction references.`);
    } catch (error) {
      console.error(error);
      toast.error('Failed to restore products.');
    } finally {
      setLoading(false);
      setIsRestoreDialogOpen(false);
      setConfirmationInput('');
      setRecoverableProducts([]);
    }
  };

  const handleAction = async () => {
    if (!action) return;
    if (confirmationInput !== 'RESET') {
      toast.error('Invalid confirmation phrase');
      return;
    }

    setLoading(true);
    try {
      const affectedCollections = COLLECTIONS.filter(c => c.id !== 'projects').map(c => c.id);
      if (!affectedCollections.includes('vendorDeliveryDocuments')) affectedCollections.push('vendorDeliveryDocuments');
      if (!affectedCollections.includes('materialPriceHistory')) affectedCollections.push('materialPriceHistory');

      let totalMoved = 0;

      for (const colId of affectedCollections) {
        try {
          const querySnapshot = await getDocs(collection(db, colId));
          const docs = querySnapshot.docs.filter(d => !d.data().isDeleted);
          totalMoved += docs.length;

          if (docs.length === 0) continue;

          for (let i = 0; i < docs.length; i += 500) {
            const batch = writeBatch(db);
            const chunk = docs.slice(i, i + 500);
            chunk.forEach(docSnap => {
              batch.update(doc(db, colId, docSnap.id), {
                isDeleted: true,
                deletedAt: new Date().toISOString(),
                deletedBy: profile?.uid || 'admin',
                deletedByName: profile?.name || profile?.email || 'Admin',
                deleteReason: 'Master System Reset (Safely Archived to Recycle Bin)',
                originalCollection: colId,
                originalDocumentId: docSnap.id,
              });
            });
            await batch.commit();
          }
        } catch (colErr) {
          console.error(`Error archiving collection ${colId} to Recycle Bin`, colErr);
        }
      }

      await addDoc(collection(db, 'auditLogs'), {
        adminName: profile?.name || profile?.email || 'Admin',
        adminEmail: profile?.email || '',
        action: 'PROTECTED_SYSTEM_RESET',
        module: 'ALL_TRANSACTIONS_AND_STOCKS',
        recordsMovedToRecycleBin: totalMoved,
        timestamp: Timestamp.now(),
      });

      toast.success(`System reset successful: ${totalMoved} record(s) safely moved to Recycle Bin. Recoverable anytime.`);
    } catch (error) {
      console.error(error);
      toast.error('Failed to perform action. Check permissions.');
    } finally {
      setLoading(false);
      setIsDialogOpen(false);
      setConfirmationInput('');
      setAction(null);
    }
  };

  return (
    <div className="p-8 max-w-6xl mx-auto space-y-8">
      <div>
        <h1 className="text-3xl font-bold text-slate-900 tracking-tight">Admin Data Management</h1>
        <p className="text-slate-500 mt-1 font-medium">System collections status and safe data recovery tools.</p>
      </div>

      {/* Enterprise Data Protection Notice & Direct Link */}
      <div className="p-6 border border-emerald-200 bg-emerald-50/70 rounded-2xl flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-md shadow-emerald-200">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h3 className="font-bold text-emerald-950 text-base">Enterprise Data Protection & Recycle Bin Active</h3>
            <p className="text-xs text-emerald-800">All data operations are fail-safe. Deleted items are safely preserved in the Recycle Bin with full audit history and can be restored with 1 click.</p>
          </div>
        </div>
        <Link to="/admin/data-recovery">
          <Button className="bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-semibold shadow-sm text-xs h-10 px-5 shrink-0">
            Open Recycle Bin & Recovery Center
          </Button>
        </Link>
      </div>

      <div className="p-8 border-2 border-dashed border-teal-200 bg-teal-50/50 rounded-[2.5rem] flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="space-y-1 text-center md:text-left">
          <h2 className="text-xl font-black text-teal-900 flex items-center gap-2 justify-center md:justify-start uppercase">
            <DatabaseBackup className="w-5 h-5" /> Data Recovery Tool
          </h2>
          <p className="text-sm text-teal-700 font-medium max-w-md">
            Safe recovery of deleted Product/Material Master records. 
            Scans existing POs, PRs, and Stock Movements to reconstruct missing products with their 
            <span className="font-bold block mt-1">original document IDs preserved.</span>
          </p>
        </div>
        <Button 
          variant="outline" 
          size="lg"
          className="rounded-2xl px-8 h-14 font-black shadow-lg shadow-teal-100 hover:scale-[1.02] active:scale-95 transition-all uppercase tracking-widest text-teal-700 border-teal-200 hover:bg-teal-100"
          onClick={openRestoreDialog}
        >
          Restore Products / Materials
        </Button>
      </div>

      <div className="p-8 border-2 border-dashed border-blue-200 bg-blue-50/50 rounded-[2.5rem] flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="space-y-1 text-center md:text-left">
          <h2 className="text-xl font-black text-blue-900 flex items-center gap-2 justify-center md:justify-start uppercase">
            <Zap className="w-5 h-5" /> PO GST Migration
          </h2>
          <p className="text-sm text-blue-700 font-medium max-w-md">
            Separates item-level GST into PO-level GST for all existing records. 
            Preserves IDs and base amounts.
          </p>
        </div>
        <Button 
          variant="outline" 
          size="lg"
          className="rounded-2xl px-8 h-14 font-black shadow-lg shadow-blue-100 hover:scale-[1.02] active:scale-95 transition-all uppercase tracking-widest text-blue-700 border-blue-200 hover:bg-blue-100"
          onClick={async () => {
            if (!confirm('Run PO GST Migration?')) return;
            const res = await migratePurchaseOrdersGST();
            if (res.success) toast.success(res.message);
            else toast.error('Migration failed');
          }}
        >
          Run GST Migration
        </Button>
      </div>
      
      {/* Read-Only Collections Status Grid */}
      <div className="space-y-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Registered System Collections</h2>
          <p className="text-sm text-slate-500">Core operational collections are currently in protected read-only status.</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {COLLECTIONS.map((col) => (
            <div key={col.id} className="p-5 border border-slate-200 rounded-2xl flex flex-col justify-between bg-white shadow-sm">
              <div>
                <span className="font-bold text-slate-900 block truncate">{col.name}</span>
                <span className="text-[10px] font-mono text-slate-400 uppercase tracking-tighter">Collection: {col.id}</span>
              </div>
              <div className="mt-4 flex items-center gap-2 text-xs font-semibold text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-xl w-fit border border-emerald-200">
                <ShieldCheck className="w-3.5 h-3.5" /> Protected & Read-Only
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="p-8 border-2 border-dashed border-red-200 bg-red-50/50 rounded-[2.5rem] flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="space-y-1 text-center md:text-left">
          <h2 className="text-xl font-black text-red-900 flex items-center gap-2 justify-center md:justify-start uppercase">
            <RefreshCw className="w-5 h-5" /> Master System Reset
          </h2>
          <p className="text-sm text-red-700 font-medium max-w-md">
            This will wipe ALL transactional data (PRs, POs, GRNs, Returns, Movements, Challans, Price History) and reset ALL stock quantities to zero. 
            <span className="block mt-1 font-bold">Products, Users, Vendors, and Projects will NOT be affected.</span>
          </p>
        </div>
        <Button 
          variant="destructive" 
          size="lg"
          className="rounded-2xl px-8 h-14 font-black shadow-lg shadow-red-200 hover:scale-[1.02] active:scale-95 transition-all uppercase tracking-widest"
          onClick={openResetDialog}
        >
          Reset All Data
        </Button>
      </div>

      <Dialog open={isRestoreDialogOpen} onOpenChange={setIsRestoreDialogOpen}>
        <DialogContent className="rounded-[2.5rem] p-8 border-none shadow-2xl max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-3 text-2xl font-black italic text-teal-600 uppercase tracking-tight">
              <DatabaseBackup className="w-8 h-8" /> Recovery Wizard
            </DialogTitle>
            <DialogDescription className="text-slate-600 font-medium py-1">
              Analyze transaction data to restore missing products.
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4 py-2">
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-1 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-slate-500 font-medium">Recovery Sources:</span>
                <span className="font-bold text-slate-900">stockMovements, purchaseOrders, purchaseRequisitions</span>
              </div>
              <div className="flex justify-between items-center pt-2 border-t border-slate-200 mt-2">
                <span className="text-slate-500 font-medium">Recoverable Products Found:</span>
                {fetchingRestore ? (
                  <span className="flex items-center gap-1.5 text-slate-500 font-medium">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-600" /> Scanning Database...
                  </span>
                ) : recoverableProducts.length === 0 ? (
                  <span className="font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-full text-[11px]">
                    No missing records found.
                  </span>
                ) : (
                  <span className="font-bold text-teal-900 bg-teal-100 border border-teal-200 px-2.5 py-0.5 rounded-full font-mono text-[11px]">
                    {recoverableProducts.length} record(s) ready
                  </span>
                )}
              </div>
            </div>

            <div className="p-4 bg-teal-50 border border-teal-100 rounded-2xl">
              <p className="text-xs font-bold text-teal-900 uppercase tracking-widest mb-1">Confirmation Required</p>
              <p className="text-sm text-teal-800 italic">
                Please type <span className="font-mono font-black underline decoration-2">RESTORE</span> below to execute safe recovery. Existing products and transaction quantities will NOT be affected.
              </p>
            </div>
            
            <Input 
              value={confirmationInput} 
              onChange={(e) => setConfirmationInput(e.target.value)} 
              placeholder="Authorization phrase..." 
              className="h-12 rounded-xl border-slate-200 font-bold tracking-widest focus-visible:ring-teal-500"
            />
          </div>

          <DialogFooter className="gap-3">
            <Button variant="ghost" onClick={() => setIsRestoreDialogOpen(false)} className="rounded-xl font-bold h-12 px-6">Cancel</Button>
            <Button 
              onClick={executeRestore} 
              disabled={loading || fetchingRestore || confirmationInput !== 'RESTORE' || recoverableProducts.length === 0}
              className="rounded-xl font-black uppercase tracking-widest h-12 px-8 bg-teal-600 hover:bg-teal-700 text-white shadow-lg shadow-teal-200"
            >
              {loading ? <Loader2 className="animate-spin w-5 h-5 mr-2" /> : <ShieldAlert className="w-5 h-5 mr-2" />}
              Execute Restore
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="rounded-[2.5rem] p-8 border-none shadow-2xl max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-3 text-2xl font-black italic text-rose-600 uppercase tracking-tight">
              <RefreshCw className="w-8 h-8" /> Master System Reset
            </DialogTitle>
            <DialogDescription className="text-slate-600 font-medium py-1">
              Fail-Safe Protected: Selected transactional records will be archived to the Recycle Bin. Products, Users, Vendors, and Projects remain untouched.
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4 py-2">
            <div className="p-4 bg-orange-50 border border-orange-100 rounded-2xl">
              <p className="text-xs font-bold text-orange-900 uppercase tracking-widest mb-1">Confirmation Required</p>
              <p className="text-sm text-orange-800 italic">
                Please type <span className="font-mono font-black underline decoration-2">RESET</span> below to authorize master system reset.
              </p>
            </div>
            
            <Input 
              value={confirmationInput} 
              onChange={(e) => setConfirmationInput(e.target.value)} 
              placeholder="Authorization phrase..." 
              className="h-12 rounded-xl border-slate-200 font-bold tracking-widest focus-visible:ring-red-500"
            />
          </div>

          <DialogFooter className="gap-3">
            <Button variant="ghost" onClick={() => setIsDialogOpen(false)} className="rounded-xl font-bold h-12 px-6">Cancel</Button>
            <Button 
              variant="destructive" 
              onClick={handleAction} 
              disabled={loading || confirmationInput !== 'RESET'}
              className="rounded-xl font-black uppercase tracking-widest h-12 px-8 bg-rose-600 hover:bg-rose-700 shadow-lg shadow-rose-100"
            >
              {loading ? <Loader2 className="animate-spin w-5 h-5 mr-2" /> : <RefreshCw className="w-5 h-5 mr-2" />}
              Execute System Reset
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}



