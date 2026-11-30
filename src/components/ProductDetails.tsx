import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Product } from '@/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { ArrowLeft, Package, History, Info, Briefcase, FileText } from 'lucide-react';

export function ProductDetails({ product, onBack }: { product: Product, onBack: () => void }) {
  const navigate = useNavigate();
  if (!product) return null;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={onBack} className="rounded-full shrink-0">
          <ArrowLeft className="w-5 h-5 text-slate-500" />
        </Button>
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 font-serif italic">{product.name}</h1>
          <p className="text-slate-500 text-sm">Product Master Details</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card className="rounded-[2.5rem] shadow-xl shadow-slate-200/50 border-none bg-white overflow-hidden">
             <CardHeader className="p-8 border-b border-slate-50">
               <CardTitle className="text-xl font-bold italic tracking-tight text-slate-900 flex items-center gap-2">
                 <Info className="w-5 h-5 text-primary" /> Basic Information
               </CardTitle>
             </CardHeader>
             <CardContent className="p-8">
               <div className="grid grid-cols-2 md:grid-cols-3 gap-8">
                 <div className="space-y-1">
                   <p className="text-[10px] uppercase font-bold text-slate-400 tracking-widest">Category</p>
                   <p className="font-bold text-slate-900">{product.category}</p>
                 </div>
                 <div className="space-y-1">
                   <p className="text-[10px] uppercase font-bold text-slate-400 tracking-widest">Sub-category</p>
                   <p className="font-bold text-slate-900">{product.subcategory || '—'}</p>
                 </div>
                 <div className="space-y-1">
                   <p className="text-[10px] uppercase font-bold text-slate-400 tracking-widest">UOM</p>
                   <p className="font-bold text-slate-900 uppercase font-mono">{product.uom}</p>
                 </div>
                 <div className="space-y-1">
                   <p className="text-[10px] uppercase font-bold text-slate-400 tracking-widest">Size</p>
                   <p className="font-bold text-slate-900">{product.size || '—'}</p>
                 </div>
                 <div className="space-y-1">
                   <p className="text-[10px] uppercase font-bold text-slate-400 tracking-widest">Standard Price</p>
                   <p className="font-black text-slate-900 italic text-xl">₹{(Number.isFinite(product.unitPrice) ? product.unitPrice : 0).toLocaleString()}</p>
                 </div>
                 <div className="space-y-1">
                   <p className="text-[10px] uppercase font-bold text-slate-400 tracking-widest">Min Stock</p>
                   <p className="font-bold text-slate-900">{(Number.isFinite(product.minStockLevel) ? product.minStockLevel : 0).toLocaleString()}</p>
                 </div>
                 <div className="space-y-1 col-span-2 md:col-span-3">
                   <p className="text-[10px] uppercase font-bold text-slate-400 tracking-widest">Description</p>
                   <p className="font-medium text-slate-600 leading-relaxed text-sm">{product.description || 'No description available for this product.'}</p>
                 </div>
               </div>
             </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="rounded-[2.5rem] shadow-xl shadow-slate-200/50 border-none bg-slate-900 text-white overflow-hidden">
             <CardHeader className="p-8 border-b border-slate-800">
               <CardTitle className="text-xl font-bold italic tracking-tight text-white flex items-center gap-2">
                 <Package className="w-5 h-5 text-orange-400" /> Stock Modules
               </CardTitle>
               <CardDescription className="text-slate-400 font-medium">Navigate to live modules</CardDescription>
             </CardHeader>
             <CardContent className="p-6">
               <div className="grid grid-cols-1 gap-3">
                 <Button className="w-full h-12 bg-white/10 hover:bg-white/20 text-white font-bold justify-start" onClick={() => navigate(`/inventory/dashboard?search=${encodeURIComponent(product.name)}`)}>
                   <Package className="w-4 h-4 mr-3" /> View Inventory
                 </Button>
                 <Button className="w-full h-12 bg-white/10 hover:bg-white/20 text-white font-bold justify-start" onClick={() => navigate('/vendors')}>
                   <Briefcase className="w-4 h-4 mr-3" /> View Suppliers
                 </Button>
                 <Button className="w-full h-12 bg-white/10 hover:bg-white/20 text-white font-bold justify-start" onClick={() => navigate('/orders')}>
                   <FileText className="w-4 h-4 mr-3" /> View Purchase Orders
                 </Button>
                 <Button className="w-full h-12 bg-white/10 hover:bg-white/20 text-white font-bold justify-start" onClick={() => navigate('/material-price-history')}>
                   <History className="w-4 h-4 mr-3" /> View Price History
                 </Button>
               </div>
             </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
