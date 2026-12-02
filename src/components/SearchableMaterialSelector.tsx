import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Product } from '@/types';
import { ProductService } from '@/services/store';
import { useAuth } from '@/lib/auth-context';
import { 
  Popover, 
  PopoverContent, 
  PopoverTrigger 
} from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { MDMSelect } from '@/components/MDMSelect';
import { useMDM } from '@/hooks/useMDM';
import { 
  Search, 
  Plus, 
  Check, 
  ChevronDown, 
  Package, 
  Barcode, 
  Layers 
} from 'lucide-react';
import { cn, formatMaterialName } from '@/lib/utils';
import { toast } from 'sonner';

interface SearchableMaterialSelectorProps {
  products: Product[];
  selectedProductId: string;
  onSelect: (productId: string) => void;
  className?: string;
  placeholder?: string;
  showAllOption?: boolean;
  allOptionLabel?: string;
  warehouseStocks?: Record<string, number>;
  disabled?: boolean;
}

export function SearchableMaterialSelector({ 
  products = [],
  selectedProductId,
  onSelect,
  className,
  placeholder = 'Select Material...',
  showAllOption = false,
  allOptionLabel = 'All Materials',
  warehouseStocks = {},
  disabled = false,
  excludeProductIds = [],
  error = false
}: SearchableMaterialSelectorProps & { excludeProductIds?: string[], error?: boolean }) {
  const { profile, shop } = useAuth();
  const activeShopId = profile?.shopId || shop?.shopId || '';
  const { uoms, addUOM } = useMDM();
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [isAddingNew, setIsAddingNew] = useState(false);

  // Form states for the "Add New Material" dialog
  const [newName, setNewName] = useState('');
  const [newSize, setNewSize] = useState('');
  const [newCategory, setNewCategory] = useState('Civil');
  const [newUom, setNewUom] = useState('Nos');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Debounce the search term to 300ms
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 300);
    return () => clearTimeout(handler);
  }, [searchQuery]);

  // Keep focusedIndex in bounds when options change
  useEffect(() => {
    setFocusedIndex(0);
  }, [debouncedSearchQuery]);

  // Reset search when opening/closing
  useEffect(() => {
    if (open) {
      setSearchQuery('');
      setDebouncedSearchQuery('');
      setFocusedIndex(0);
      // Clean target autofocus in popover
      setTimeout(() => {
        inputRef.current?.focus();
      }, 100);
    }
  }, [open]);

  const selectedProduct = useMemo(() => {
    if (selectedProductId === 'ALL') {
      return { id: 'ALL', name: allOptionLabel, sku: '', category: '' };
    }
    return products.find(p => p.id === selectedProductId);
  }, [products, selectedProductId, allOptionLabel]);

  // Build filtered choices list
  const selectOptions = useMemo(() => {
    const options: { id: string; name: string; sku: string; category: string; isAll: boolean }[] = [];
    
    // Add "All" option if relevant
    if (showAllOption && !debouncedSearchQuery) {
      options.push({
        id: 'ALL',
        name: allOptionLabel,
        sku: 'ALL_MAT_CODE',
        category: 'All Categories',
        isAll: true
      });
    }

    const searchLower = debouncedSearchQuery.trim().toLowerCase();
    
    const matches = products.filter(p => {
      if (!searchLower) return true;
      const nameMatch = p.name.toLowerCase().includes(searchLower);
      const skuMatch = false;
      const catMatch = p.category ? p.category.toLowerCase().includes(searchLower) : false;
      return nameMatch || skuMatch || catMatch;
    });

    matches.forEach(p => {
      options.push({
        id: p.id || '',
        name: p.name,
        sku: p.sku || '',
        category: p.category || '',
        isAll: false
      });
    });

    return options;
  }, [products, debouncedSearchQuery, showAllOption, allOptionLabel]);

  // Handle single item selection
  const handleSelect = (id: string) => {
    onSelect(id);
    setOpen(false);
  };

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    const optionCount = selectOptions.length;
    if (optionCount === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setFocusedIndex(prev => {
        const nextIndex = (prev + 1) % optionCount;
        scrollToIndex(nextIndex);
        return nextIndex;
      });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setFocusedIndex(prev => {
        const nextIndex = (prev - 1 + optionCount) % optionCount;
        scrollToIndex(nextIndex);
        return nextIndex;
      });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (focusedIndex >= 0 && focusedIndex < optionCount) {
        handleSelect(selectOptions[focusedIndex].id);
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  // Scroll active/focused element into view inside dropdown
  const scrollToIndex = (index: number) => {
    if (!scrollContainerRef.current) return;
    const container = scrollContainerRef.current;
    const item = container.children[index] as HTMLElement;
    if (item) {
      const containerTop = container.scrollTop;
      const containerBottom = containerTop + container.clientHeight;
      const itemTop = item.offsetTop;
      const itemBottom = itemTop + item.clientHeight;

      if (itemBottom > containerBottom) {
        container.scrollTop = itemBottom - container.clientHeight;
      } else if (itemTop < containerTop) {
        container.scrollTop = itemTop;
      }
    }
  };

  // Highlight matches
  const highlightText = (text: string, search: string) => {
    if (!search.trim()) return <span>{text}</span>;
    const searchEscaped = search.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    const regex = new RegExp(`(${searchEscaped})`, 'gi');
    const parts = text.split(regex);
    return (
      <span>
        {parts.map((part, i) => 
          part.toLowerCase() === search.toLowerCase() ? (
            <mark key={i} className="bg-amber-100 text-amber-900 font-semibold px-0.5 rounded">
              {part}
            </mark>
          ) : (
            <span key={i}>{part}</span>
          )
        )}
      </span>
    );
  };

  // Add new material submit
  const handleCreateMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!newName.trim()) {
      toast.error('Material name is required');
      return;
    }
    if (!activeShopId) {
      toast.error('Active shop is required before adding a product.');
      return;
    }
    setIsSubmitting(true);
    try {
      // Check for duplicate name
      const exists = products.find(p => p.name.toLowerCase() === newName.trim().toLowerCase());
      if (exists) {
        toast.info('Material already exists. Selecting it instead.', {
          description: exists.name
        });
        handleSelect(exists.id!);
        setIsAddingNew(false);
        return;
      }

      const generatedSku = `MAT-${Date.now().toString().slice(-6)}`;
      const newProductDoc = {
        shopId: activeShopId,
        name: newName.trim(),
        size: newSize.trim(),
        category: newCategory,
        subcategory: 'General',
        uom: newUom,
        sku: generatedSku,
        description: 'Added via searchable material autocomplete',
        unitPrice: 0,
        minStockLevel: 10,
        hsnCode: '000000'
      };

      const addedId = await ProductService.add(newProductDoc);
      toast.success('Successfully added product to master list');
      setIsAddingNew(false);
      handleSelect(addedId);
    } catch (e) {
      console.error(e);
      toast.error('Could not register new material');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
              type="button"
              variant="outline"
              role="combobox"
              aria-expanded={open}
              disabled={disabled}
              className={cn(
                "w-full justify-between h-10 text-left font-normal border-slate-200 hover:border-slate-300 rounded-lg bg-white shadow-xs transition-colors",
                className
              )}
            >
              {selectedProduct ? (
                <div className="flex items-center gap-2 overflow-hidden w-full">
                  <Package className="w-4 h-4 text-slate-400 shrink-0" />
                  <div className="flex flex-col text-left leading-tight truncate">
                    <span className="font-medium text-slate-800 text-xs truncate">
                      {formatMaterialName(selectedProduct.name)}
                      {selectedProduct.size && <span className="text-slate-500 font-normal ml-1">({selectedProduct.size})</span>}
                    </span>
                  </div>
                </div>
              ) : (
                <span className="text-slate-400 text-sm">{placeholder}</span>
              )}
              <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50 text-slate-500" />
            </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[340px] sm:w-[380px] p-0 bg-white border border-slate-200 rounded-xl shadow-xl z-[90] flex flex-col overflow-hidden animate-in fade-in zoom-in-95" align="start">
          {/* Header Sticky Search */}
          <div className="p-2.5 border-b border-slate-100 bg-slate-50/70 sticky top-0 z-10">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                ref={inputRef}
                placeholder="Search by name or category..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                className="pl-9 pr-4 h-9 bg-white border-slate-200 focus-visible:ring-indigo-500 focus-visible:border-indigo-500 text-sm rounded-lg"
              />
            </div>
          </div>

          {/* Suggestion List (Scrolling) */}
          <div 
            ref={scrollContainerRef}
            className="max-h-[280px] overflow-y-auto divide-y divide-slate-50 p-1 flex flex-col"
          >
            {selectOptions.length > 0 ? (
              selectOptions.map((opt, idx) => {
                const isSelected = selectedProductId === opt.id;
                const isFocused = focusedIndex === idx;
                const stock = opt.id !== 'ALL' ? (warehouseStocks[opt.id] ?? 0) : null;
                return (
                  <button
                    key={opt.id}
                    onClick={() => handleSelect(opt.id)}
                    className={cn(
                      "w-full text-left px-3 py-2.5 text-xs rounded-lg transition-colors flex items-center justify-between gap-3 group relative cursor-pointer",
                      isSelected ? "bg-indigo-50 text-indigo-900 font-medium" : "text-slate-700",
                      isFocused ? "bg-slate-50 border-slate-100" : ""
                    )}
                  >
                    <div className="flex flex-col text-left gap-0.5 truncate flex-1">
                      <div className="font-semibold text-slate-800 text-xs truncate group-hover:text-indigo-600 transition-colors">
                        {opt.isAll ? opt.name : highlightText(formatMaterialName(opt.name), debouncedSearchQuery)}
                        {!opt.isAll && opt.size && <span className="text-slate-500 font-normal ml-1">({highlightText(opt.size, debouncedSearchQuery)})</span>}
                      </div>
                      
                      {!opt.isAll && (
                        <div className="flex items-center gap-2 text-[10px] text-slate-500 font-mono mt-0.5">
                          {opt.category && (
                            <span className="flex items-center gap-1 text-[10px] text-slate-500 capitalize truncate">
                              <Layers className="w-3 h-3 text-slate-400 shrink-0" />
                              {highlightText(opt.category, debouncedSearchQuery)}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {stock !== null && (
                        <span className="bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-sm font-mono text-[9px] font-bold">
                          Stock: {stock}
                        </span>
                      )}
                      {isSelected && <Check className="w-4 h-4 text-indigo-600 font-extrabold" />}
                    </div>
                  </button>
                );
              })
            ) : (
              <div className="p-8 text-center flex flex-col items-center justify-center min-h-[140px]">
                <Package className="w-10 h-10 text-slate-200 mb-2" />
                <p className="text-sm font-semibold text-slate-700">No material found.</p>
                <p className="text-xs text-slate-400 mt-1 max-w-[200px]">
                  Let's register this as a new material in the master inventory.
                </p>
                
                <Button 
                  type="button"
                  size="sm" 
                  variant="outline"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setNewName(searchQuery);
                    setIsAddingNew(true);
                  }}
                  className="mt-4 gap-2 border-dashed border-indigo-200 text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 hover:border-indigo-400 transition-all rounded-lg"
                >
                  <Plus className="w-4 h-4" />
                  Add New Material
                </Button>
              </div>
            )}
          </div>
        </PopoverContent>
      </Popover>

      {/* Register New Material Dialog */}
      <Dialog open={isAddingNew} onOpenChange={setIsAddingNew}>
        <DialogContent className="sm:max-w-md bg-white border border-slate-200 p-6 rounded-2xl shadow-2xl z-[100]">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Package className="w-5 h-5 text-indigo-600" />
              Register New Material
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateMaterial} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-slate-600">Material Name *</Label>
              <Input 
                value={newName} 
                onChange={e => setNewName(e.target.value)} 
                placeholder="e.g. OPC Cement 53 Grade" 
                required
                className="h-10 border-slate-200 rounded-lg text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-slate-600">Size (Optional)</Label>
              <Input 
                value={newSize} 
                onChange={e => setNewSize(e.target.value)} 
                placeholder="e.g. 2x2 ft, 12 mm, 4 inch" 
                className="h-10 border-slate-200 rounded-lg text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-600">Category</Label>
                <select
                  value={newCategory}
                  onChange={e => setNewCategory(e.target.value)}
                  className="w-full h-10 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:outline-hidden focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                >
                  <option value="Civil">Civil</option>
                  <option value="Electrical">Electrical</option>
                  <option value="Plumbing">Plumbing</option>
                  <option value="Steel">Steel & Reinforcement</option>
                  <option value="Finishing">Finishing & Paints</option>
                  <option value="Tools">Tools & Equipment</option>
                  <option value="General">General Construction</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-600">Unit of Measure (UOM)</Label>
                <MDMSelect
                  value={newUom}
                  onValueChange={setNewUom}
                  options={uoms}
                  placeholder="Search & Select UOM"
                  searchPlaceholder="Search UOM..."
                  allowAdd={true}
                  onAdd={addUOM}
                  addLabel="Add Custom UOM"
                />
              </div>
            </div>

            <DialogFooter className="pt-4 border-t border-slate-100 flex gap-2">
              <Button 
                type="button" 
                variant="ghost" 
                onClick={() => setIsAddingNew(false)}
                className="rounded-lg h-10"
              >
                Cancel
              </Button>
              <Button 
                type="submit" 
                disabled={isSubmitting}
                className="bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg px-5 h-10 font-medium"
              >
                {isSubmitting ? 'Registering...' : 'Register & Select'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
