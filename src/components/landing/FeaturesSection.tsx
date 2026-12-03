import React from 'react';
import { 
  Package, Layers, BellRing, Truck, ShoppingCart, 
  ClipboardCheck, Receipt, BarChart3, Bot, ArrowRight
} from 'lucide-react';
import { Card } from '@/components/ui/card';

const features = [
  { 
    icon: Package, 
    title: "Product Catalog", 
    desc: "Manage grocery products, categories, SKU, barcodes, brands, units, purchase price, selling price, and tax information." 
  },
  { 
    icon: Layers, 
    title: "Inventory Management", 
    desc: "Track available stock, stock-in, stock-out, adjustments, damaged stock, and complete stock movement history." 
  },
  { 
    icon: BellRing, 
    title: "Smart Reorder Recommendations", 
    desc: "Identify low-stock and out-of-stock products using actual sales velocity, available stock, supplier lead time, and reorder settings." 
  },
  { 
    icon: Truck, 
    title: "Supplier Management", 
    desc: "Maintain supplier details, contact information, product mappings, purchase rates, minimum order quantities, and delivery lead times." 
  },
  { 
    icon: ShoppingCart, 
    title: "Purchase Order Management", 
    desc: "Create supplier-wise purchase orders, track pending quantities, and monitor order lifecycle status." 
  },
  { 
    icon: ClipboardCheck, 
    title: "Goods Receiving (GRN)", 
    desc: "Record received quantities, partial deliveries, rejected quantities, and update inventory through verified goods receipts." 
  },
  { 
    icon: Receipt, 
    title: "Sales & Billing (POS)", 
    desc: "Generate retail customer bills, calculate discounts and applicable taxes, and update inventory through finalized sales." 
  },
  { 
    icon: BarChart3, 
    title: "Reports & Analytics", 
    desc: "Monitor sales performance, inventory valuation, stock movements, purchase history, and low-stock trends." 
  },
  { 
    icon: Bot, 
    title: "AI Inventory Assistant", 
    desc: "Ask questions about authorized inventory, understand reorder recommendations, and draft supplier messages securely." 
  }
];

export function FeaturesSection() {
  return (
    <section id="features" className="py-24 scroll-mt-24 relative z-10 w-full max-w-[1600px] mx-auto px-4 md:px-6">
      <div className="max-w-7xl mx-auto">
        <div className="text-center max-w-3xl mx-auto mb-20">
          <h3 className="text-sm font-bold text-teal-700 uppercase tracking-widest mb-3">Core Capabilities</h3>
          <h4 className="text-4xl md:text-5xl font-extrabold text-slate-900 mb-6 tracking-tight font-sans">Everything your kirana store needs</h4>
          <p className="text-lg text-slate-700 font-medium max-w-2xl mx-auto">
            Designed specifically for grocery and general retail operations, from stock tracking to billing and smart reordering.
          </p>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
          {features.map((f, i) => (
            <Card key={i} className="group p-8 rounded-[2.2rem] border-none shadow-xl shadow-teal-950/5 bg-white/70 backdrop-blur-md hover:scale-[1.02] transition-transform duration-300 flex flex-col justify-between">
              <div>
                <div className="w-14 h-14 rounded-2xl bg-teal-100/70 flex items-center justify-center border border-teal-200 mb-6 group-hover:bg-teal-600 transition-colors duration-300 shadow-sm">
                  <f.icon className="w-7 h-7 text-teal-700 group-hover:text-white transition-colors duration-300" />
                </div>
                <h4 className="font-extrabold text-slate-900 mb-3 text-xl leading-tight font-sans">{f.title}</h4>
                <p className="text-sm text-slate-600 font-medium leading-relaxed mb-6">{f.desc}</p>
              </div>
              <div className="flex items-center text-sm font-bold text-teal-700 group-hover:translate-x-1 transition-transform">
                Explore feature <ArrowRight className="w-4 h-4 ml-1" />
              </div>
            </Card>
          ))}
        </div>
      </div>
    </section>
  );
}
