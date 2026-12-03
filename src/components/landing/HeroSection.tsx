import React from 'react';
import { motion } from 'motion/react';
import { ArrowRight, CheckCircle2, TrendingUp, Package, AlertTriangle, ShoppingCart, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { scrollToLandingSection } from '@/lib/scrollToSection';

export function HeroSection() {
  return (
    <section className="relative pt-12 pb-16 px-4 md:px-6 z-10 w-full max-w-[1600px] mx-auto">
      <div className="grid lg:grid-cols-[1.1fr,1fr] gap-8 items-stretch">
        
        {/* Left Side: Call to Action Card */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="rounded-[2.5rem] border-none shadow-xl shadow-teal-950/5 bg-white/70 backdrop-blur-xl p-10 md:p-14 flex flex-col justify-center relative overflow-hidden"
        >
          <div className="absolute top-0 right-0 w-64 h-64 bg-teal-400/10 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute bottom-0 left-0 w-48 h-48 bg-emerald-400/10 rounded-full blur-2xl pointer-events-none" />

          <div className="relative z-10">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-50 border border-teal-100 text-teal-800 text-xs font-bold uppercase tracking-widest mb-8 shadow-sm">
              <span className="flex h-2 w-2 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-teal-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-teal-500"></span>
              </span>
              Kirana Store Inventory & Smart Reordering
            </div>
            
            <h1 className="text-4xl sm:text-5xl lg:text-6xl xl:text-7xl font-extrabold text-slate-900 mb-6 tracking-tight leading-[1.1] font-sans">
              Your Kirana Store. <br />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-teal-600 to-emerald-600">Fully in Control.</span>
            </h1>
            
            <p className="text-lg text-slate-700 mb-10 max-w-xl leading-relaxed font-medium">
              From product management and daily stock tracking to supplier purchases and sales billing, manage your entire kirana store from one place.
            </p>
            
            <div className="flex flex-col sm:flex-row gap-4 mb-10">
              <Link to="/login">
                <Button size="lg" className="rounded-xl px-8 py-7 text-lg font-bold bg-teal-600 hover:bg-teal-700 shadow-xl shadow-teal-600/20 w-full sm:w-auto text-white">
                  Get Started <ArrowRight className="w-5 h-5 ml-2" />
                </Button>
              </Link>
              <a
                href="#features"
                onClick={(e) => {
                  if (scrollToLandingSection('features')) {
                    e.preventDefault();
                  }
                }}
              >
                <Button size="lg" variant="outline" className="rounded-xl px-8 py-7 text-lg font-bold border-slate-200 bg-white/60 hover:bg-white text-slate-800 w-full sm:w-auto shadow-sm">
                  Explore Features
                </Button>
              </a>
            </div>
            
            <div className="flex flex-wrap items-center gap-6 text-sm text-slate-600 font-bold">
              <div className="flex items-center gap-2"><CheckCircle2 className="w-5 h-5 text-teal-600"/> Real-time stock sync</div>
              <div className="flex items-center gap-2"><CheckCircle2 className="w-5 h-5 text-teal-600"/> Smart reorders</div>
              <div className="flex items-center gap-2"><CheckCircle2 className="w-5 h-5 text-teal-600"/> POS & Billing</div>
            </div>
          </div>
        </motion.div>
        
        {/* Right Side: Grocery Inventory Preview Cards */}
        <motion.div
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.7, delay: 0.2 }}
          className="flex flex-col gap-6"
        >
          {/* Top smaller stats */}
          <div className="grid grid-cols-2 gap-6">
            <Card className="rounded-[2rem] border-none shadow-xl shadow-teal-950/5 bg-white/70 backdrop-blur-md relative overflow-hidden group hover:scale-[1.02] transition-transform p-8 flex flex-col justify-center h-48">
              <p className="text-xs font-bold text-slate-500 mb-1 tracking-widest uppercase">Catalog Products</p>
              <h2 className="text-4xl font-extrabold text-slate-900 tracking-tight font-sans">282</h2>
              <p className="text-xs text-teal-700 font-bold mt-1">Grocery & Staples active</p>
              <div className="w-12 h-12 bg-teal-100 rounded-2xl flex items-center justify-center absolute top-6 right-6 text-teal-700 border border-teal-200 shadow-sm">
                 <Package className="w-6 h-6" />
              </div>
            </Card>
            
            <Card className="rounded-[2rem] border-none shadow-xl shadow-teal-950/5 bg-white/70 backdrop-blur-md relative overflow-hidden group hover:scale-[1.02] transition-transform p-8 flex flex-col justify-center h-48">
              <p className="text-xs font-bold text-slate-500 mb-1 tracking-widest uppercase">Today's Sales</p>
              <h2 className="text-4xl font-extrabold text-slate-900 tracking-tight font-sans">₹24,500</h2>
              <p className="text-xs text-emerald-700 font-bold mt-1">42 Bills Generated</p>
              <div className="w-12 h-12 bg-emerald-100 rounded-2xl flex items-center justify-center absolute top-6 right-6 text-emerald-700 border border-emerald-200 shadow-sm">
                 <TrendingUp className="w-6 h-6" />
              </div>
            </Card>
          </div>

          {/* Large Preview Card with Grocery Items */}
          <Card className="rounded-[2.5rem] border-none shadow-xl shadow-teal-950/5 bg-white/70 backdrop-blur-md overflow-hidden flex-1 relative flex flex-col p-8">
            <div className="flex items-center justify-between mb-6">
               <div>
                 <h3 className="text-xl font-extrabold text-slate-900">Live Inventory Watch</h3>
                 <p className="text-xs text-slate-500 font-semibold">Active stock levels & reorder alerts</p>
               </div>
               <span className="px-3 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full text-xs font-bold">System Online</span>
            </div>
            
            <div className="flex-1 bg-white/60 rounded-2xl border border-slate-200/80 p-5 flex flex-col gap-3 relative">
               <div className="flex items-center justify-between pb-3 border-b border-slate-100 text-xs font-extrabold text-slate-500 uppercase tracking-wider">
                 <span>Item Name</span>
                 <span>Stock</span>
                 <span>Status</span>
               </div>
               {[
                 { name: "Aashirvaad Wheat Flour 10kg", stock: "14 bags", status: "In Stock", color: "text-emerald-700 bg-emerald-50 border-emerald-200" },
                 { name: "Fortune Sun Lite Oil 1L", stock: "6 bottles", status: "Low Stock", color: "text-amber-700 bg-amber-50 border-amber-200" },
                 { name: "Tata Salt 1kg", stock: "45 packets", status: "In Stock", color: "text-emerald-700 bg-emerald-50 border-emerald-200" },
                 { name: "Amul Fresh Milk 500ml", stock: "0 pkts", status: "Reorder Needed", color: "text-rose-700 bg-rose-50 border-rose-200" }
               ].map((item, i) => (
                 <div key={i} className="flex items-center justify-between py-2 text-sm font-bold text-slate-800 bg-white/80 px-3 rounded-xl border border-slate-100 shadow-xs">
                   <span className="truncate pr-2">{item.name}</span>
                   <span className="text-slate-600 font-semibold">{item.stock}</span>
                   <span className={`px-2.5 py-0.5 rounded-full text-xs border font-extrabold ${item.color}`}>{item.status}</span>
                 </div>
               ))}
            </div>
            
            <div className="absolute -bottom-4 -right-4 bg-white p-4 rounded-2xl shadow-xl shadow-teal-900/10 border border-slate-100 flex items-center gap-3">
               <div className="w-10 h-10 bg-teal-100 rounded-xl flex items-center justify-center text-teal-700">
                 <ShieldCheck className="w-6 h-6" />
               </div>
               <div className="pr-2">
                 <div className="text-sm font-extrabold text-slate-900">Smart Reorder Active</div>
                 <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Zero Stockouts</div>
               </div>
            </div>
          </Card>
        </motion.div>
      </div>
    </section>
  );
}
