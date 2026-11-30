import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Store, Phone, MapPin, ArrowRight, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';

export default function ShopOnboardingPage() {
  const { user, shop, createShop, logout } = useAuth();
  const navigate = useNavigate();

  const [shopName, setShopName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // If shop already exists, redirect to dashboard
  if (shop) {
    navigate('/dashboard', { replace: true });
    return null;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shopName.trim()) {
      toast.error('Please enter your shop name');
      return;
    }
    if (!phone.trim()) {
      toast.error('Please enter a contact phone number');
      return;
    }

    setIsSubmitting(true);
    try {
      await createShop({
        shopName: shopName.trim(),
        phone: phone.trim(),
        address: address.trim()
      });
      toast.success('Shop onboarded successfully!');
      navigate('/dashboard', { replace: true });
    } catch (err: any) {
      console.error('Failed to create shop:', err);
      toast.error(err.message || 'Failed to onboard shop. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#addfe2] bg-gradient-to-tr from-[#9cd4d9] via-[#bce3e6] to-[#def5f6] flex flex-col items-center justify-center p-4 relative font-sans">
      <div className="absolute top-[-10%] right-[-10%] w-[55%] h-[55%] rounded-full bg-[#7ec5cb]/30 blur-[130px]" />
      <div className="absolute bottom-[-15%] left-[-10%] w-[65%] h-[65%] rounded-full bg-[#8bc4cb]/25 blur-[140px]" />

      <div className="max-w-lg w-full bg-white/70 backdrop-blur-2xl p-8 sm:p-10 rounded-[2.5rem] shadow-2xl shadow-teal-950/10 border border-white/80 relative z-10 space-y-8">
        <div className="text-center space-y-3">
          <div className="w-16 h-16 bg-teal-600 text-white rounded-2xl mx-auto flex items-center justify-center shadow-lg shadow-teal-600/30">
            <Store className="w-8 h-8" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">Setup Your Shop</h1>
            <p className="text-sm font-semibold text-slate-600 mt-1">Welcome{user?.email ? ` (${user.email})` : ''}! Register your retail shop to initialize inventory and reorder intelligence.</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 text-left">
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2">
              <Store className="w-4 h-4 text-teal-600" />
              Shop Name *
            </label>
            <Input 
              type="text"
              placeholder="e.g. Balaji Kirana & General Store"
              value={shopName}
              onChange={e => setShopName(e.target.value)}
              className="h-12 bg-white/90 border-white/60 rounded-xl shadow-sm text-slate-900 font-semibold focus:ring-teal-500/20 focus:border-teal-500"
              required
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2">
              <Phone className="w-4 h-4 text-teal-600" />
              Contact Phone *
            </label>
            <Input 
              type="tel"
              placeholder="e.g. +91 98765 43210"
              value={phone}
              onChange={e => setPhone(e.target.value)}
              className="h-12 bg-white/90 border-white/60 rounded-xl shadow-sm text-slate-900 font-semibold focus:ring-teal-500/20 focus:border-teal-500"
              required
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-teal-600" />
              Shop Address (Optional)
            </label>
            <Input 
              type="text"
              placeholder="e.g. Main Market, Indore, MP"
              value={address}
              onChange={e => setAddress(e.target.value)}
              className="h-12 bg-white/90 border-white/60 rounded-xl shadow-sm text-slate-900 font-semibold focus:ring-teal-500/20 focus:border-teal-500"
            />
          </div>

          <div className="pt-2">
            <Button 
              type="submit" 
              disabled={isSubmitting}
              className="w-full h-12 bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-xl shadow-lg shadow-teal-600/25 transition-all gap-2 text-base"
            >
              {isSubmitting ? 'Creating Shop & Tenant Space...' : 'Complete Onboarding & Start'}
              {!isSubmitting && <ArrowRight className="w-5 h-5" />}
            </Button>
          </div>
        </form>

        <div className="pt-4 border-t border-slate-200/60 flex items-center justify-between text-xs text-slate-500 font-semibold">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-teal-600" />
            Secure Multi-Tenant Isolation
          </span>
          <button 
            onClick={logout}
            className="text-red-600 hover:underline font-bold"
          >
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}
