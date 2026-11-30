import * as React from "react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { ChevronDown, Search, Plus, Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export interface MDMOption {
  id: string;
  name: string;
}

interface MDMSelectProps {
  value: string; // The ID or Name of selected option
  onValueChange: (value: string, name: string) => void;
  options: (string | MDMOption)[];
  placeholder: string;
  searchPlaceholder?: string;
  disabled?: boolean;
  className?: string;
  triggerClassName?: string;
  allowAdd?: boolean;
  onAdd?: (newVal: string) => Promise<string> | string | void; // Returns the id of the newly added option
  addLabel?: string;
  id?: string;
}

export function MDMSelect({
  value,
  onValueChange,
  options = [],
  placeholder,
  searchPlaceholder = "Type to search...",
  disabled = false,
  className,
  triggerClassName,
  allowAdd = false,
  onAdd,
  addLabel = "Add new",
  id
}: MDMSelectProps) {
  const [open, setOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [focusedIndex, setFocusedIndex] = React.useState(-1);
  const [isAdding, setIsAdding] = React.useState(false);
  const [placement, setPlacement] = React.useState<"bottom" | "top">("bottom");
  const [align, setAlign] = React.useState<"left" | "right">("left");
  
  const containerRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const scrollContainerRef = React.useRef<HTMLDivElement>(null);

  // Normalize options to { id, name }
  const normalizedOptions = React.useMemo(() => {
    return options.map(opt => {
      if (typeof opt === "string") {
        return { id: opt, name: opt };
      }
      return opt;
    });
  }, [options]);

  // Filter options based on query
  const filteredOptions = React.useMemo(() => {
    if (!searchQuery) return normalizedOptions;
    const query = searchQuery.toLowerCase().trim();
    return normalizedOptions.filter(opt => opt.name.toLowerCase().includes(query));
  }, [normalizedOptions, searchQuery]);

  // Find the currently selected option
  const selectedOption = React.useMemo(() => {
    const found = normalizedOptions.find(opt => opt.id === value || opt.name === value);
    if (!found && value) {
      return { id: value, name: value };
    }
    return found || null;
  }, [normalizedOptions, value]);

  // Check if search query exactly matches any option
  const hasExactMatch = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return true;
    return normalizedOptions.some(opt => opt.name.toLowerCase() === query);
  }, [normalizedOptions, searchQuery]);

  // Position calculation (flip upward if bottom space is tight, align left/right based on container edge)
  const updatePosition = React.useCallback(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    
    // If less than 240px below and more space above, open upward
    if (spaceBelow < 240 && spaceAbove > 180) {
      setPlacement("top");
    } else {
      setPlacement("bottom");
    }

    // If near the right edge of viewport (< 260px from left)
    const spaceRight = window.innerWidth - rect.left;
    if (spaceRight < 260 && rect.right >= 260) {
      setAlign("right");
    } else {
      setAlign("left");
    }
  }, []);

  // Reset search & calculate position on open
  React.useEffect(() => {
    if (open) {
      setSearchQuery("");
      setFocusedIndex(-1);
      updatePosition();
      
      // Focus input
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 50);

      const handleResizeOrScroll = () => {
        updatePosition();
      };

      window.addEventListener("resize", handleResizeOrScroll);
      window.addEventListener("scroll", handleResizeOrScroll, true);

      return () => {
        clearTimeout(timer);
        window.removeEventListener("resize", handleResizeOrScroll);
        window.removeEventListener("scroll", handleResizeOrScroll, true);
      };
    }
  }, [open, updatePosition]);

  // Handle outside click specifically closing only the dropdown
  React.useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
    };
  }, [open]);

  // Scroll active item into view
  React.useEffect(() => {
    if (focusedIndex >= 0 && scrollContainerRef.current) {
      const container = scrollContainerRef.current;
      const items = container.querySelectorAll("[data-select-item]");
      const activeItem = items[focusedIndex] as HTMLDivElement | undefined;
      if (activeItem) {
        const containerTop = container.scrollTop;
        const containerBottom = containerTop + container.clientHeight;
        const elemTop = activeItem.offsetTop;
        const elemBottom = elemTop + activeItem.clientHeight;

        if (elemTop < containerTop) {
          container.scrollTop = elemTop;
        } else if (elemBottom > containerBottom) {
          container.scrollTop = elemBottom - container.clientHeight;
        }
      }
    }
  }, [focusedIndex]);

  const handleSelect = (opt: MDMOption) => {
    onValueChange(opt.id, opt.name);
    setOpen(false);
  };

  const handleAddNew = async () => {
    const trimmed = searchQuery.trim();
    if (!trimmed || !onAdd) return;
    
    try {
      setIsAdding(true);
      const res = await onAdd(trimmed);
      const newId = typeof res === 'string' ? res : trimmed;
      onValueChange(newId, trimmed);
      setOpen(false);
    } catch (error) {
      console.error("Error adding new master record:", error);
    } finally {
      setIsAdding(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const itemsCount = filteredOptions.length + (allowAdd && searchQuery.trim() && !hasExactMatch ? 1 : 0);
    
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setFocusedIndex(prev => (prev + 1 >= itemsCount ? 0 : prev + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setFocusedIndex(prev => (prev - 1 < 0 ? itemsCount - 1 : prev - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (focusedIndex >= 0 && focusedIndex < filteredOptions.length) {
        handleSelect(filteredOptions[focusedIndex]);
      } else if (focusedIndex === filteredOptions.length && allowAdd && searchQuery.trim() && !hasExactMatch) {
        handleAddNew();
      } else if (filteredOptions.length === 1) {
        handleSelect(filteredOptions[0]);
      } else if (allowAdd && searchQuery.trim() && !hasExactMatch) {
        handleAddNew();
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className={cn("relative w-full", className)}>
      <Button
        id={id}
        type="button"
        variant="outline"
        role="combobox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          if (!disabled) {
            setOpen(prev => !prev);
          }
        }}
        className={cn(
          "w-full justify-between h-10 px-3 text-left font-normal border-slate-200 hover:border-slate-300 rounded-lg bg-white shadow-2xs transition-colors focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500",
          disabled && "opacity-50 cursor-not-allowed bg-slate-50",
          triggerClassName
        )}
      >
        {selectedOption ? (
          <span className="text-slate-800 text-sm truncate font-medium">{selectedOption.name}</span>
        ) : (
          <span className="text-slate-400 text-sm font-normal truncate">{placeholder}</span>
        )}
        <ChevronDown className={cn("ml-2 h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200", open && "rotate-180")} />
      </Button>

      {open && (
        <div
          className={cn(
            "absolute z-50 w-[260px] sm:w-[280px] max-w-[calc(100vw-2rem)] bg-white border border-slate-200 rounded-xl shadow-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-100",
            placement === "top" ? "bottom-full mb-1.5 origin-bottom" : "top-full mt-1.5 origin-top",
            align === "right" ? "right-0" : "left-0"
          )}
          style={{ maxHeight: '280px' }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Sticky Search Header */}
          <div className="p-2 border-b border-slate-100 bg-slate-50/90 sticky top-0 z-10">
            <div className="relative flex items-center">
              <Search className="absolute left-2.5 h-3.5 w-3.5 text-slate-400 shrink-0 pointer-events-none" />
              <Input
                ref={inputRef}
                placeholder={searchPlaceholder}
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setFocusedIndex(-1);
                }}
                onKeyDown={handleKeyDown}
                className="pl-8 pr-2.5 h-8 text-xs bg-white border-slate-200 focus-visible:ring-1 focus-visible:ring-indigo-500 rounded-md w-full shadow-none"
              />
            </div>
          </div>

          {/* Independent Scrollable Options List */}
          <div 
            ref={scrollContainerRef}
            className="overflow-y-auto overscroll-contain p-1 flex flex-col max-h-[200px] divide-y divide-slate-50"
            onWheel={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
          >
            {filteredOptions.length > 0 ? (
              filteredOptions.map((opt, idx) => {
                const isSelected = selectedOption?.id === opt.id || selectedOption?.name === opt.name;
                const isFocused = focusedIndex === idx;
                return (
                  <div
                    key={opt.id || `${opt.name}-${idx}`}
                    data-select-item
                    onClick={() => handleSelect(opt)}
                    className={cn(
                      "flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer select-none",
                      isSelected ? "bg-indigo-50 text-indigo-900 font-semibold" : "text-slate-700 hover:bg-slate-50 hover:text-slate-900",
                      isFocused && !isSelected && "bg-slate-100/80 text-slate-900"
                    )}
                  >
                    <span className="truncate">{opt.name}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-indigo-600 shrink-0 ml-2" />}
                  </div>
                );
              })
            ) : (
              !allowAdd && (
                <div className="py-6 text-center text-xs font-medium text-slate-400">
                  No matching results
                </div>
              )
            )}

            {allowAdd && searchQuery.trim() && !hasExactMatch && (
              <div
                data-select-item
                onClick={handleAddNew}
                className={cn(
                  "flex items-center gap-2 px-2.5 py-2 my-0.5 rounded-lg text-xs font-semibold text-indigo-600 hover:bg-indigo-50 cursor-pointer border border-dashed border-indigo-200 bg-indigo-50/30 transition-colors",
                  focusedIndex === filteredOptions.length && "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-300"
                )}
              >
                {isAdding ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Plus className="w-3.5 h-3.5 shrink-0 text-indigo-600" />
                )}
                <span className="truncate">
                  {isAdding ? "Adding..." : `${addLabel} "${searchQuery.trim()}"`}
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

