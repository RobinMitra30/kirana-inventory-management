import React, { useState, useMemo } from 'react';
import { Product } from '@/types';
import { 
  Popover, 
  PopoverContent, 
  PopoverTrigger 
} from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Search, Check, ChevronDown, Package } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ProductSelectorProps {
  products: Product[];
  selectedProductId: string;
  onSelect: (productId: string) => void;
  className?: string;
  placeholder?: string;
}

export function ProductSelector({ 
  products, 
  selectedProductId, 
  onSelect, 
  className,
  placeholder = "Search products by name or SKU..."
}: ProductSelectorProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  const selectedProduct = products.find(p => p.id === selectedProductId);

  const filteredProducts = useMemo(() => {
    if (!search.trim()) return products;
    const lowerSearch = search.toLowerCase();
    return products.filter(p => 
      (p.name && p.name.toLowerCase().includes(lowerSearch)) || 
      (p.sku && p.sku.toLowerCase().includes(lowerSearch)) || 
      (p.barcode && p.barcode.toLowerCase().includes(lowerSearch))
    );
  }, [products, search]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn("w-full justify-between h-9 text-left font-normal bg-white", className)}
        >
          {selectedProduct ? (
            <div className="flex items-center gap-2 overflow-hidden">
               <Package className="w-4 h-4 text-orange-500 shrink-0" />
               <span className="truncate font-medium text-slate-800">{selectedProduct.name}</span>
               {selectedProduct.sku && <span className="text-[10px] text-slate-400 font-mono">({selectedProduct.sku})</span>}
            </div>
          ) : (
            <span className="text-slate-400">{placeholder}</span>
          )}
          <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[450px] p-0" align="start">
        <div className="flex flex-col max-h-[400px]">
           <div className="p-3 border-b border-slate-100 bg-slate-50/50 sticky top-0 z-10">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  placeholder={placeholder}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9 h-9 bg-white"
                  autoFocus
                />
              </div>
           </div>

           <div className="flex-1 overflow-y-auto scrollbar-thin scrollbar-thumb-slate-200 min-h-[200px] p-2">
              {filteredProducts.length > 0 ? (
                 <div className="space-y-0.5">
                   {filteredProducts.map((product) => (
                     <button
                       key={product.id}
                       type="button"
                       onClick={() => {
                         onSelect(product.id);
                         setOpen(false);
                         setSearch('');
                       }}
                       className={cn(
                         "w-full flex items-center justify-between px-3 py-2.5 text-sm rounded-md transition-all text-left group",
                         selectedProductId === product.id ? "bg-orange-50 text-orange-700" : "hover:bg-slate-50"
                       )}
                     >
                       <div className="flex flex-col">
                          <span className="font-semibold text-slate-800 group-hover:text-orange-700">{product.name}</span>
                          {product.sku && (
                            <span className="text-[10px] text-slate-400 uppercase font-mono mt-0.5">SKU: {product.sku}</span>
                          )}
                       </div>
                       {selectedProductId === product.id && <Check className="w-4 h-4 text-orange-600 shrink-0" />}
                     </button>
                   ))}
                 </div>
              ) : (
                <div className="p-8 text-center">
                   <div className="w-10 h-10 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-2">
                      <Package className="w-5 h-5 text-slate-300" />
                   </div>
                   <p className="text-sm font-medium text-slate-900">No products found</p>
                   <p className="text-xs text-slate-500 italic mt-1">Try searching by product name, SKU or barcode.</p>
                </div>
              )}
           </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
