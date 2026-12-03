import React, { useEffect } from 'react';
import { Navbar } from '@/components/landing/Navbar';
import { HeroSection } from '@/components/landing/HeroSection';
import { FeaturesSection } from '@/components/landing/FeaturesSection';
import { Button } from '@/components/ui/button';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { 
  Store, Package, Layers, Truck, ShoppingCart, ClipboardCheck, 
  Receipt, BarChart3, Bot, CheckCircle, ArrowRight, ShieldCheck,
  Target, Sparkles, Compass, Mail, FileText
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { scrollToLandingSection } from '@/lib/scrollToSection';
import { usePageMeta } from '@/lib/usePageMeta';

export default function LandingPage() {
  const { user, loading } = useAuth();
  const location = useLocation();

  usePageMeta(
    'Kirana Inventory Management | Smart Stock & Reordering',
    'Manage grocery products, track inventory, monitor sales, manage suppliers, and create purchase orders with Kirana Inventory Management.'
  );

  useEffect(() => {
    if (!loading && user) {
      return;
    }

    const sectionId = location.hash.replace(/^#/, '');
    if (!sectionId) {
      return;
    }

    let timeoutId: number | undefined;
    const rafId = window.requestAnimationFrame(() => {
      if (!scrollToLandingSection(sectionId)) {
        timeoutId = window.setTimeout(() => {
          scrollToLandingSection(sectionId);
        }, 120);
      }
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      if (timeoutId !== undefined) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [location.hash, loading, user]);

  if (!loading && user) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="min-h-screen bg-[#addfe2] bg-gradient-to-tr from-[#9cd4d9] via-[#bce3e6] to-[#def5f6] overflow-clip relative font-sans">
        {/* Decorative backdrop elements */}
        <div className="absolute top-[-10%] right-[-10%] w-[55%] h-[55%] rounded-full bg-[#7ec5cb]/30 blur-[130px] pointer-events-none" />
        <div className="absolute bottom-[-15%] left-[-10%] w-[65%] h-[65%] rounded-full bg-[#8bc4cb]/25 blur-[140px] pointer-events-none" />
        <div className="absolute top-[35%] left-[15%] w-[40%] h-[40%] rounded-full bg-[#addce0]/25 blur-[110px] pointer-events-none" />
        
        <div className="relative z-10 min-h-screen">
          <Navbar />
          
          <main className="pb-24">
            <HeroSection />
            <FeaturesSection />
            
            {/* Key Statistics & Why Choose Us Section */}
            <section id="why" className="py-24 relative w-full mx-auto px-4 md:px-6">
              <div className="max-w-7xl mx-auto">
                <div className="grid lg:grid-cols-2 gap-16 items-center">
                  <div>
                    <h3 className="text-sm font-bold text-teal-700 uppercase tracking-widest mb-3">Why Kirana Inventory</h3>
                    <h4 className="text-4xl md:text-5xl font-extrabold text-slate-900 mb-6 tracking-tight font-sans">Built for everyday grocery retail success</h4>
                    <p className="text-lg text-slate-700 mb-8 leading-relaxed font-medium">
                      Replace messy notebooks and confusing spreadsheets with a smart, streamlined inventory and reordering system built for local stores.
                    </p>
                    <ul className="space-y-5">
                      {[
                        "Know which grocery products are running low instantly",
                        "Reduce manual stock calculations and billing errors",
                        "Manage multiple grocery and daily staple categories",
                        "Keep supplier and purchase records strictly organized",
                        "Track partial and complete supplier deliveries effortlessly",
                        "Make purchasing decisions using actual inventory data"
                      ].map((text, i) => (
                        <li key={i} className="flex items-start gap-4">
                          <div className="min-w-6 h-6 rounded-full bg-teal-500/20 flex items-center justify-center mt-1">
                            <CheckCircle className="w-4 h-4 text-teal-700" />
                          </div>
                          <span className="text-slate-800 font-bold text-base">{text}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  
                  {/* Retail Metrics Cards */}
                  <div className="grid sm:grid-cols-2 gap-6">
                    <Card className="rounded-[2rem] border-none shadow-xl shadow-teal-950/5 bg-white/70 backdrop-blur-md p-8 group hover:scale-[1.02] transition-transform">
                      <div className="w-12 h-12 rounded-2xl bg-teal-100 flex items-center justify-center text-teal-700 mb-4 border border-teal-200">
                        <Package className="w-6 h-6" />
                      </div>
                      <div className="text-2xl font-extrabold text-slate-900 mb-1 font-sans">Product Catalog</div>
                      <p className="text-slate-600 text-sm font-medium">Full tracking of barcodes, MRP, purchase & selling price.</p>
                    </Card>
                    
                    <Card className="rounded-[2rem] border-none shadow-xl shadow-teal-950/5 bg-white/70 backdrop-blur-md p-8 group hover:scale-[1.02] transition-transform sm:translate-y-6">
                      <div className="w-12 h-12 rounded-2xl bg-emerald-100 flex items-center justify-center text-emerald-700 mb-4 border border-emerald-200">
                        <ShieldCheck className="w-6 h-6" />
                      </div>
                      <div className="text-2xl font-extrabold text-slate-900 mb-1 font-sans">Stock Visibility</div>
                      <p className="text-slate-600 text-sm font-medium">Real-time physical stock count across your shop floor.</p>
                    </Card>
                    
                    <Card className="rounded-[2rem] border-none shadow-xl shadow-teal-950/5 bg-white/70 backdrop-blur-md p-8 group hover:scale-[1.02] transition-transform">
                      <div className="w-12 h-12 rounded-2xl bg-blue-100 flex items-center justify-center text-blue-700 mb-4 border border-blue-200">
                        <Truck className="w-6 h-6" />
                      </div>
                      <div className="text-2xl font-extrabold text-slate-900 mb-1 font-sans">Supplier Network</div>
                      <p className="text-slate-600 text-sm font-medium">Manage wholesale vendors, lead times, and purchase orders.</p>
                    </Card>

                    <Card className="rounded-[2rem] border-none shadow-xl shadow-teal-950/5 bg-white/70 backdrop-blur-md p-8 group hover:scale-[1.02] transition-transform sm:translate-y-6">
                      <div className="w-12 h-12 rounded-2xl bg-amber-100 flex items-center justify-center text-amber-700 mb-4 border border-amber-200">
                        <Receipt className="w-6 h-6" />
                      </div>
                      <div className="text-2xl font-extrabold text-slate-900 mb-1 font-sans">Sales & Billing</div>
                      <p className="text-slate-600 text-sm font-medium">Fast POS checkout generating bills and auto-deducting stock.</p>
                    </Card>
                  </div>
                </div>
              </div>
            </section>

            {/* Core Modules Section */}
            <section id="modules" className="py-24 scroll-mt-24 relative">
              <div className="max-w-7xl mx-auto px-6 relative z-10 w-full">
                <div className="flex flex-col md:flex-row md:items-end justify-between mb-16 gap-6">
                  <div className="max-w-2xl">
                    <h3 className="text-sm font-bold text-teal-700 uppercase tracking-widest mb-3">System Modules</h3>
                    <h4 className="text-4xl md:text-5xl font-extrabold text-slate-900 tracking-tight font-sans">Explore Retail Modules</h4>
                  </div>
                  <Link to="/login">
                    <Button variant="outline" className="rounded-xl border-white/60 bg-white/60 font-bold text-slate-800 hover:bg-white shadow-sm">View All Modules</Button>
                  </Link>
                </div>
                
                <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
                  {[
                    { title: "Inventory Dashboard", desc: "Monitor stock value, low stock warnings, and daily stock movements at a glance.", icon: BarChart3 },
                    { title: "Product Catalog", desc: "Organize items with categories, units (kg, pcs, L, g), and barcode support.", icon: Package },
                    { title: "Stock Management", desc: "Record opening stock, adjustments, damage write-offs, and stock-in/stock-out history.", icon: Layers },
                    { title: "Smart Reorder", desc: "Automated replenishment suggestions based on sales velocity and lead times.", icon: Bot },
                    { title: "Purchase Orders", desc: "Create and send purchase orders to suppliers and track delivery progress.", icon: ShoppingCart },
                    { title: "Goods Receiving (GRN)", desc: "Verify delivered purchase items against POs and update live physical inventory.", icon: ClipboardCheck },
                    { title: "Billing / POS", desc: "Counter billing interface for instant customer invoicing and inventory deduction.", icon: Receipt },
                    { title: "Suppliers Directory", desc: "Maintain vendor contacts, catalog rates, and order histories.", icon: Truck },
                    { title: "Reports & Analytics", desc: "Comprehensive reports on sales, valuation, stock turnover, and supplier performance.", icon: BarChart3 }
                  ].map((m, i) => (
                    <Card key={i} className="rounded-[2rem] border-none shadow-xl shadow-teal-950/5 bg-white/70 backdrop-blur-md p-8 group hover:scale-[1.02] transition-transform flex flex-col justify-between">
                      <div>
                        <div className="w-12 h-12 rounded-2xl bg-teal-100 flex items-center justify-center text-teal-700 mb-6 border border-teal-200">
                          <m.icon className="w-6 h-6" />
                        </div>
                        <h5 className="text-xl font-extrabold text-slate-900 mb-2 font-sans">{m.title}</h5>
                        <p className="text-slate-600 text-sm font-medium mb-6 leading-relaxed">{m.desc}</p>
                      </div>
                      <Link to="/login" className="text-teal-700 font-bold text-sm hover:text-teal-800 flex items-center gap-2">
                        Explore Module <ArrowRight className="w-4 h-4" />
                      </Link>
                    </Card>
                  ))}
                </div>
              </div>
            </section>

            {/* How It Works Section */}
            <section id="how-it-works" className="py-24 scroll-mt-24 relative">
              <div className="max-w-7xl mx-auto px-6">
                <div className="text-center max-w-3xl mx-auto mb-20">
                  <h3 className="text-sm font-bold text-teal-700 uppercase tracking-widest mb-3">Workflow</h3>
                  <h4 className="text-4xl md:text-5xl font-extrabold text-slate-900 mb-6 tracking-tight font-sans">How It Works</h4>
                  <p className="text-lg text-slate-700 font-medium">Simple 6-step workflow designed for busy kirana shop owners.</p>
                </div>

                <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
                  {[
                    { step: "01", title: "Add Products", desc: "Set up grocery products, units, categories, prices, and suppliers." },
                    { step: "02", title: "Track Stock", desc: "Record opening inventory and monitor daily stock movements and sales." },
                    { step: "03", title: "Identify Reorder Needs", desc: "Use actual sales and available stock to identify items needing replenishment." },
                    { step: "04", title: "Approve Purchase", desc: "Review reorder recommendations and approve supplier-wise purchase orders." },
                    { step: "05", title: "Receive Goods", desc: "Record delivered quantities through Goods Receipt (GRN) and update inventory." },
                    { step: "06", title: "Monitor Performance", desc: "Review sales, stock valuation, supplier, and purchase reports." }
                  ].map((s, i) => (
                    <Card key={i} className="rounded-[2.2rem] border-none shadow-xl shadow-teal-950/5 bg-white/70 backdrop-blur-md p-8 relative overflow-hidden">
                      <div className="text-5xl font-extrabold text-teal-600/20 mb-4 font-sans">{s.step}</div>
                      <h5 className="text-xl font-extrabold text-slate-900 mb-2 font-sans">{s.title}</h5>
                      <p className="text-slate-600 text-sm font-medium leading-relaxed">{s.desc}</p>
                    </Card>
                  ))}
                </div>
              </div>
            </section>

            {/* Testimonials / Customer Proof Section */}
            <section className="py-24 relative">
              <div className="max-w-7xl mx-auto px-6 text-center">
                <h3 className="text-sm font-bold text-teal-700 uppercase tracking-widest mb-3">Retail Use Cases</h3>
                <h4 className="text-4xl md:text-5xl font-extrabold text-slate-900 mb-6 tracking-tight font-sans">Designed for Everyday Kirana Store Operations</h4>
                <p className="text-lg text-slate-700 font-medium max-w-2xl mx-auto mb-16">
                  Trusted across independent retail establishments for reliable stock control and frictionless billing.
                </p>
                
                <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-8 text-left">
                  {[
                    { title: "Grocery & General Stores", desc: "Manage thousands of packaged staples, spices, oils, and household goods." },
                    { title: "Mini Supermarkets", desc: "Multi-counter billing, barcode scanning, and organized supplier purchase tracking." },
                    { title: "Convenience Stores", desc: "Quick stock auditing and low-stock alerts to prevent empty shelves." },
                    { title: "Independent Retail Shops", desc: "Affordable, intuitive inventory software requiring zero specialized training." }
                  ].map((u, i) => (
                    <Card key={i} className="rounded-[2rem] border-none shadow-xl shadow-teal-950/5 bg-white/70 backdrop-blur-md p-8">
                      <div className="w-12 h-12 rounded-2xl bg-teal-100 flex items-center justify-center text-teal-700 mb-4 border border-teal-200">
                        <Store className="w-6 h-6" />
                      </div>
                      <h5 className="text-lg font-extrabold text-slate-900 mb-2 font-sans">{u.title}</h5>
                      <p className="text-slate-600 text-sm font-medium leading-relaxed">{u.desc}</p>
                    </Card>
                  ))}
                </div>
              </div>
            </section>

            {/* About Us Section */}
            <section id="about" className="py-24 scroll-mt-24 relative">
              <div className="max-w-7xl mx-auto px-6">
                <Card className="rounded-[2.5rem] border-none shadow-xl shadow-teal-950/5 bg-white/75 backdrop-blur-xl p-10 md:p-16">
                  <div className="grid lg:grid-cols-2 gap-12 lg:gap-16 items-center">
                    <div>
                      <h3 className="text-sm font-bold text-teal-700 uppercase tracking-widest mb-3">Our Story & Mission</h3>
                      <h4 className="text-4xl sm:text-5xl font-extrabold text-slate-900 mb-6 tracking-tight font-sans">About Us</h4>
                      <p className="text-lg text-slate-700 mb-6 leading-relaxed font-medium">
                        Built to simplify everyday kirana store operations, Kirana Inventory Management brings product management, stock tracking, supplier purchases, sales billing, and inventory insights together in one platform.
                      </p>
                      <p className="text-lg text-slate-700 mb-8 leading-relaxed font-medium">
                        Our mission is to empower neighbourhood grocery retailers and independent store owners with fast, dependable digital tools that keep shelves stocked and operations effortless.
                      </p>
                      <div className="space-y-4">
                        <h5 className="font-extrabold text-slate-900">Core Principles</h5>
                        <div className="flex gap-3 flex-wrap">
                          <span className="px-4 py-2 bg-teal-50 border border-teal-200 rounded-xl text-sm font-bold text-teal-800">Retail Simplicity</span>
                          <span className="px-4 py-2 bg-teal-50 border border-teal-200 rounded-xl text-sm font-bold text-teal-800">Reliable Stock Accuracy</span>
                          <span className="px-4 py-2 bg-teal-50 border border-teal-200 rounded-xl text-sm font-bold text-teal-800">Zero Stockouts</span>
                        </div>
                      </div>
                    </div>

                    <div className="grid gap-5">
                      {[
                        {
                          icon: Target,
                          title: 'Our Mission',
                          desc: 'Eliminate manual registers and guesswork so local kirana stores can reorder accurately using real sales and stock data.',
                        },
                        {
                          icon: Sparkles,
                          title: 'Built for Store Teams',
                          desc: 'Designed around daily counter billing, barcode lookups, partial supplier deliveries, and clear role-based access.',
                        },
                        {
                          icon: Compass,
                          title: 'Practical Reliability',
                          desc: 'Every product, purchase order, goods receipt, and return updates a structured inventory ledger you can trust.',
                        },
                      ].map((value, idx) => (
                        <div
                          key={idx}
                          className="bg-white/85 rounded-2xl p-6 border border-slate-200/80 shadow-sm flex items-start gap-4"
                        >
                          <div className="w-12 h-12 rounded-2xl bg-teal-100 flex items-center justify-center text-teal-700 border border-teal-200 shrink-0">
                            <value.icon className="w-6 h-6" />
                          </div>
                          <div>
                            <h5 className="text-lg font-extrabold text-slate-900 mb-1 font-sans">{value.title}</h5>
                            <p className="text-sm text-slate-600 font-medium leading-relaxed">{value.desc}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </Card>
              </div>
            </section>

            {/* Dedicated Contact & Support Section */}
            <section id="contact" className="py-24 scroll-mt-24 relative">
              <div className="max-w-7xl mx-auto px-6">
                <Card className="rounded-[2.5rem] border-none shadow-xl shadow-teal-950/5 bg-white/75 backdrop-blur-xl p-10 md:p-16">
                  <div className="grid lg:grid-cols-2 gap-12 lg:gap-16 items-center">
                    <div>
                      <h3 className="text-sm font-bold text-teal-700 uppercase tracking-widest mb-3">Contact & Support</h3>
                      <h4 className="text-4xl sm:text-5xl font-extrabold text-slate-900 mb-6 tracking-tight font-sans">Contact Us</h4>
                      <p className="text-lg text-slate-700 mb-8 leading-relaxed font-medium">
                        Ready to organize your kirana store inventory, suppliers, and daily billing? Sign in to set up your store workspace or contact our support channel for assistance.
                      </p>
                      <div className="flex flex-col sm:flex-row gap-4">
                        <Link to="/login">
                          <Button size="lg" className="rounded-xl px-8 py-6 text-base font-bold bg-teal-600 hover:bg-teal-700 shadow-lg shadow-teal-600/20 w-full sm:w-auto text-white">
                            Get Started <ArrowRight className="w-5 h-5 ml-2" />
                          </Button>
                        </Link>
                        <Link to="/login">
                          <Button size="lg" variant="outline" className="rounded-xl px-8 py-6 text-base font-bold border-slate-200 bg-white/75 hover:bg-white text-slate-800 w-full sm:w-auto shadow-sm">
                            Login
                          </Button>
                        </Link>
                      </div>
                    </div>

                    <div className="grid gap-5">
                      <div className="bg-white/85 rounded-2xl p-6 border border-slate-200/80 shadow-sm flex items-start gap-4">
                        <div className="w-12 h-12 rounded-2xl bg-teal-100 flex items-center justify-center text-teal-700 border border-teal-200 shrink-0">
                          <Mail className="w-6 h-6" />
                        </div>
                        <div>
                          <h5 className="text-lg font-extrabold text-slate-900 mb-1 font-sans">Support & Inquiries</h5>
                          <p className="text-sm text-slate-700 font-bold mb-1">[support@yourdomain.com]</p>
                          <p className="text-sm text-slate-600 font-medium leading-relaxed">
                            Reach out for store onboarding help, catalog guidance, or account support.
                          </p>
                        </div>
                      </div>

                      <div className="bg-white/85 rounded-2xl p-6 border border-slate-200/80 shadow-sm flex items-start gap-4">
                        <div className="w-12 h-12 rounded-2xl bg-teal-100 flex items-center justify-center text-teal-700 border border-teal-200 shrink-0">
                          <ShieldCheck className="w-6 h-6" />
                        </div>
                        <div>
                          <h5 className="text-lg font-extrabold text-slate-900 mb-1 font-sans">Store Workspace Access</h5>
                          <p className="text-sm text-slate-600 font-medium leading-relaxed">
                            Shop owners can sign in directly to configure their shop profile, while staff members receive credentials from their store administrator.
                          </p>
                        </div>
                      </div>

                      <div className="bg-white/85 rounded-2xl p-6 border border-slate-200/80 shadow-sm flex items-start gap-4">
                        <div className="w-12 h-12 rounded-2xl bg-teal-100 flex items-center justify-center text-teal-700 border border-teal-200 shrink-0">
                          <FileText className="w-6 h-6" />
                        </div>
                        <div>
                          <h5 className="text-lg font-extrabold text-slate-900 mb-1 font-sans">Policies & Legal</h5>
                          <p className="text-sm text-slate-600 font-medium leading-relaxed mb-2">
                            Review how store data is handled and governed across the platform.
                          </p>
                          <div className="flex flex-wrap gap-4 text-sm font-bold text-teal-700">
                            <Link to="/privacy-policy" className="hover:underline">Privacy Policy</Link>
                            <Link to="/terms" className="hover:underline">Terms of Service</Link>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </Card>
              </div>
            </section>
          </main>

          {/* Footer */}
          <footer className="relative pb-10 pt-12 border-t border-teal-900/10 bg-white/40 backdrop-blur-md">
            <div className="max-w-7xl mx-auto px-6">
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-10 mb-12">
                <div className="col-span-2 lg:col-span-2">
                  <div className="flex items-center gap-3 mb-4">
                      <div className="w-10 h-10 rounded-xl bg-teal-600 flex items-center justify-center text-white font-bold text-xl shadow-lg shadow-teal-600/20">
                        <Store className="w-6 h-6 text-white" />
                      </div>
                      <h1 className="text-xl font-extrabold text-slate-900 tracking-tight font-sans">Kirana Inventory</h1>
                  </div>
                  <p className="text-slate-600 max-w-sm mb-4 font-medium text-sm">
                    Modern inventory management and smart reordering platform built for grocery and general retail stores.
                  </p>
                </div>
                
                <div>
                  <h4 className="font-extrabold text-slate-900 mb-4 font-sans uppercase tracking-wider text-sm">Platform</h4>
                  <ul className="space-y-3 text-slate-600 font-medium text-sm">
                    <li><a href="#features" onClick={(e) => { if (scrollToLandingSection('features')) e.preventDefault(); }} className="hover:text-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded">Features</a></li>
                    <li><a href="#modules" onClick={(e) => { if (scrollToLandingSection('modules')) e.preventDefault(); }} className="hover:text-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded">Modules</a></li>
                    <li><a href="#how-it-works" onClick={(e) => { if (scrollToLandingSection('how-it-works')) e.preventDefault(); }} className="hover:text-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded">How It Works</a></li>
                  </ul>
                </div>
                <div>
                  <h4 className="font-extrabold text-slate-900 mb-4 font-sans uppercase tracking-wider text-sm">Company</h4>
                  <ul className="space-y-3 text-slate-600 font-medium text-sm">
                    <li><a href="#about" onClick={(e) => { if (scrollToLandingSection('about')) e.preventDefault(); }} className="hover:text-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded">About Us</a></li>
                    <li><a href="#contact" onClick={(e) => { if (scrollToLandingSection('contact')) e.preventDefault(); }} className="hover:text-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded">Contact</a></li>
                    <li><Link to="/login" className="hover:text-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded">Login</Link></li>
                  </ul>
                </div>
                <div>
                  <h4 className="font-extrabold text-slate-900 mb-4 font-sans uppercase tracking-wider text-sm">Legal</h4>
                  <ul className="space-y-3 text-slate-600 font-medium text-sm">
                    <li><Link to="/privacy-policy" className="hover:text-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded">Privacy Policy</Link></li>
                    <li><Link to="/terms" className="hover:text-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded">Terms of Service</Link></li>
                  </ul>
                </div>
              </div>
              
              <div className="pt-8 border-t border-slate-200/80 flex flex-col md:flex-row items-center justify-between gap-4">
                 <p className="text-sm text-slate-600 font-bold">© {new Date().getFullYear()} Kirana Inventory Management. All rights reserved.</p>
                 <div className="flex gap-4">
                    <Link to="/login"><Button variant="ghost" size="sm" className="font-bold text-slate-700 rounded-xl hover:bg-white/60">Log In</Button></Link>
                    <Link to="/login"><Button size="sm" className="bg-teal-600 text-white rounded-xl px-4 font-bold shadow-md shadow-teal-600/20 hover:bg-teal-700">Get Started</Button></Link>
                 </div>
              </div>
            </div>
          </footer>
        </div>
    </div>
  );
}
