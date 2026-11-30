import React from 'react';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { MDMSelect } from '@/components/MDMSelect';
import { DateRangePicker, DateRange } from '@/components/DateRangePicker';

export interface FilterState {
  dateRange: DateRange;
  materialSearch: string;
  category: string;
  subcategory: string;
  stockStatus: string;
}

interface Props {
  filters: FilterState;
  setFilters: (filters: FilterState) => void;
  categories: string[];
}

export function InventoryFilterBar({ filters, setFilters, categories }: Props) {
  return (
    <div className="sticky top-0 z-10 bg-white/80 backdrop-blur-md border-b border-slate-200 p-4 shadow-sm flex flex-wrap gap-4 items-center">
      <div className="flex-1 min-w-[200px]">
        <div className="relative flex items-center">
          <Search className="absolute left-3 h-4 w-4 text-slate-400" />
          <Input 
            placeholder="Search materials (Name, Code, Cat, Ref)..."
            value={filters.materialSearch}
            onChange={(e) => setFilters({ ...filters, materialSearch: e.target.value })}
            className="rounded-xl pl-9"
          />
        </div>
      </div>
      
      <DateRangePicker 
        value={filters.dateRange} 
        onChange={(range) => setFilters({ ...filters, dateRange: range })} 
      />

      <MDMSelect
        value={filters.category}
        onValueChange={(v) => setFilters({ ...filters, category: v })}
        options={['ALL', ...categories]}
        placeholder="Category"
      />
      
      <MDMSelect
        value={filters.stockStatus}
        onValueChange={(v) => setFilters({ ...filters, stockStatus: v })}
        options={['ALL', 'IN_STOCK', 'LOW_STOCK', 'NO_STOCK']}
        placeholder="Stock Status"
      />
    </div>
  );
}
