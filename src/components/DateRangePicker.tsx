import React, { useState } from 'react';
import { Calendar as CalendarIcon } from 'lucide-react';
import { subDays, startOfWeek, endOfWeek, startOfMonth, endOfMonth, subMonths } from 'date-fns';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { formatDateIndian } from "@/utils/dateFormatter";

export interface DateRange {
  from: Date | undefined;
  to: Date | undefined;
}

interface Props {
  value: DateRange;
  onChange: (range: DateRange) => void;
}

export function DateRangePicker({ value, onChange }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const [preset, setPreset] = useState<string>('last30');

  const handlePreset = (val: string) => {
    setPreset(val);
    const now = new Date();
    let from: Date;
    let to: Date = now;
    
    switch (val) {
      case 'today': from = now; break;
      case 'yesterday': from = subDays(now, 1); to = subDays(now, 1); break;
      case 'thisWeek': from = startOfWeek(now); break;
      case 'last7': from = subDays(now, 7); break;
      case 'last30': from = subDays(now, 30); break;
      case 'thisMonth': from = startOfMonth(now); break;
      case 'lastMonth': from = startOfMonth(subMonths(now, 1)); to = endOfMonth(subMonths(now, 1)); break;
      default: from = subDays(now, 30);
    }
    onChange({ from, to });
    if (val !== 'custom') setIsOpen(false);
  };

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className={cn("w-[260px] justify-start text-left font-normal rounded-xl", !value.from && "text-muted-foreground")}>
          <CalendarIcon className="mr-2 h-4 w-4" />
          {value.from ? (
            value.to ? (
              <>
                {formatDateIndian(value.from)} - {formatDateIndian(value.to)}
              </>
            ) : (
              formatDateIndian(value.from)
            )
          ) : (
            <span>Pick a date range</span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <div className="p-2 border-b">
          <Select onValueChange={handlePreset} defaultValue="last30">
            <SelectTrigger>
              <SelectValue placeholder="Select period" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="today">Today</SelectItem>
              <SelectItem value="yesterday">Yesterday</SelectItem>
              <SelectItem value="thisWeek">This Week</SelectItem>
              <SelectItem value="last7">Last 7 Days</SelectItem>
              <SelectItem value="last30">Last 30 Days</SelectItem>
              <SelectItem value="thisMonth">This Month</SelectItem>
              <SelectItem value="lastMonth">Last Month</SelectItem>
              <SelectItem value="custom">Custom Range</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Calendar
          initialFocus
          mode="range"
          defaultMonth={value.from}
          selected={{ from: value.from, to: value.to }}
          onSelect={(range) => {
              setPreset('custom');
              onChange({ from: range?.from, to: range?.to });
          }}
          numberOfMonths={2}
        />
      </PopoverContent>
    </Popover>
  );
}
