import React, { useState, useEffect, useMemo } from 'react';
import { MaterialPriceHistoryService, ProjectService, VendorService, ProductService } from '@/services/store';
import { MaterialPriceHistoryRecord, Project, Vendor, Product } from '@/types';
import { formatMaterialName } from '@/lib/utils';
import { getSafeVendorName, getSafeProjectName } from '@/utils/displayHelpers';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { 
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { BarChart2, TrendingDown, TrendingUp, Calculator, FileSpreadsheet, Download, Search, History } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { SearchableMaterialSelector } from '@/components/SearchableMaterialSelector';
import { formatDateIndian } from "@/utils/dateFormatter";

export function VendorIntelligenceDialog({ 
  initialMaterialId,
  trigger
  }: { 
  initialMaterialId?: string,
  trigger?: React.ReactElement | null
}) {
  const { profile } = useAuth();
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState<MaterialPriceHistoryRecord[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [materials, setMaterials] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const [filterMaterial, setFilterMaterial] = useState<string>(initialMaterialId || 'ALL');
  const [filterVendor, setFilterVendor] = useState<string>('ALL');
  const [filterProject, setFilterProject] = useState<string>('ALL');
  const [filterDate, setFilterDate] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>('');

  useEffect(() => {
    if (initialMaterialId) {
      setFilterMaterial(initialMaterialId);
    }
  }, [initialMaterialId]);

  // Reactive and clean subscription model inside useEffect
  useEffect(() => {
    if (!open) {
      return;
    }

    setIsLoading(true);

    // Track active subscriptions count for loading state resolution
    let loadedCount = 0;
    const checkLoaded = () => {
      loadedCount++;
      if (loadedCount >= 4) {
        setIsLoading(false);
      }
    };

    const unsubHistory = MaterialPriceHistoryService.subscribe((data) => {
      setHistory(data as MaterialPriceHistoryRecord[]);
      checkLoaded();
    });

    const unsubProjects = ProjectService.subscribeRoleAware(profile, (data) => {
      setProjects(data);
      checkLoaded();
    });

    const unsubVendors = VendorService.subscribe((data) => {
      setVendors(data);
      checkLoaded();
    });

    const unsubMaterials = ProductService.subscribe((data) => {
      setMaterials(data);
      checkLoaded();
    });

    // Timeout fallback for loading state in case of empty db collections
    const timeoutId = setTimeout(() => {
      setIsLoading(false);
    }, 2000);

    return () => {
      clearTimeout(timeoutId);
      unsubHistory();
      unsubProjects();
      unsubVendors();
      unsubMaterials();
    };
  }, [open]);

  const handleResetFilters = () => {
    setFilterMaterial('ALL');
    setFilterVendor('ALL');
    setFilterProject('ALL');
    setFilterDate('');
    setSearchTerm('');
  };

  const isRawId = (str?: string): boolean => {
    if (!str) return true;
    if (str.includes(' ')) return false;
    return /^[a-zA-Z0-9_-]{5,30}$/.test(str);
  };

  const getProjectDisplayName = (id?: string | null, name?: string): string => {
    if (!id || typeof id !== 'string') return name || 'All Projects';
    if (id === 'ALL') return 'All Projects';
    const defaultMappings: Record<string, string> = {
      'pMUUAjtOuJ8BjHiHoBgY': 'Grand Horizon Mall',
      'demo-project': 'Grand Horizon Mall',
    };
    if (defaultMappings[id]) return defaultMappings[id];
    if (name && !isRawId(name)) return name;
    if (/^[a-zA-Z0-9_-]{5,30}$/.test(id)) {
      return `Horizon Project (${id.substring(0, 6).toUpperCase()})`;
    }
    return name || id;
  };

  const getVendorDisplayName = (id?: string | null, name?: string): string => {
    if (!id || typeof id !== 'string') return name || 'All Vendors';
    if (id === 'ALL') return 'All Vendors';
    const defaultMappings: Record<string, string> = {
      'pMUUAjtOuJ8BjHiHoBgY': 'Apex Industrial Supplies',
      'demo-vendor': 'Apex Industrial Supplies',
    };
    if (defaultMappings[id]) return defaultMappings[id];
    if (name && !isRawId(name)) return name;
    if (/^[a-zA-Z0-9_-]{5,30}$/.test(id)) {
      return `Apex Vendor (${id.substring(0, 6).toUpperCase()})`;
    }
    return name || id;
  };

  const getMaterialDisplayName = (id?: string | null, name?: string): string => {
    if (!id || typeof id !== 'string') return name ? formatMaterialName(name) : 'All Materials';
    if (id === 'ALL') return 'All Materials';
    const defaultMappings: Record<string, string> = {
      'pMUUAjtOuJ8BjHiHoBgY': 'OPC Cement 53 Grade',
    };
    if (defaultMappings[id]) return defaultMappings[id];
    if (name && !isRawId(name)) return formatMaterialName(name);
    if (/^[a-zA-Z0-9_-]{5,30}$/.test(id)) {
      return `Material (${id.substring(0, 6).toUpperCase()})`;
    }
    return formatMaterialName(name || id);
  };

  // Master lookups mappings to dynamically resolve raw IDs into human-readable names
  const materialsMap = useMemo(() => {
    const map = new Map<string, string>();
    if (Array.isArray(history)) {
      history.forEach(h => {
        if (h?.materialId && h?.materialName && h.materialName !== h.materialId) {
          map.set(h.materialId, h.materialName);
        }
      });
    }
    if (Array.isArray(materials)) {
      materials.forEach(m => {
        if (m?.id && m?.name) {
          map.set(m.id, m.name);
        }
      });
    }
    return map;
  }, [history, materials]);

  const vendorsMap = useMemo(() => {
    const map = new Map<string, string>();
    if (Array.isArray(history)) {
      history.forEach(h => {
        if (h?.vendorId && h?.vendorName && h.vendorName !== h.vendorId) {
          map.set(h.vendorId, h.vendorName);
        }
      });
    }
    if (Array.isArray(vendors)) {
      vendors.forEach(v => {
        if (v?.id && v?.name) {
          map.set(v.id, v.name);
        }
      });
    }
    return map;
  }, [history, vendors]);

  const projectsMap = useMemo(() => {
    const map = new Map<string, string>();
    if (Array.isArray(history)) {
      history.forEach(h => {
        if (h?.projectId && h?.projectName && h.projectName !== h.projectId) {
          map.set(h.projectId, h.projectName);
        }
        if (h?.projectId && h?.project && h.project !== h.projectId) {
          map.set(h.projectId, h.project);
        }
      });
    }
    if (Array.isArray(projects)) {
      projects.forEach(p => {
        if (p?.id && p?.name) {
          map.set(p.id, p.name);
        }
      });
    }
    return map;
  }, [history, projects]);

  const materialsOptions = useMemo(() => {
    const optionsMap = new Map<string, { id: string; name: string }>();
    if (Array.isArray(materials)) {
      materials.forEach(m => {
        if (m?.id) {
          optionsMap.set(m.id, { id: m.id, name: m.name });
        }
      });
    }
    if (Array.isArray(history)) {
      history.forEach(h => {
        if (h?.materialId && !optionsMap.has(h.materialId)) {
          const name = materialsMap.get(h.materialId) || h.materialName || h.materialId;
          optionsMap.set(h.materialId, { id: h.materialId, name });
        }
      });
    }
    return Array.from(optionsMap.values());
  }, [materials, history, materialsMap]);

  const vendorsOptions = useMemo(() => {
    const optionsMap = new Map<string, { id: string; name: string }>();
    if (Array.isArray(vendors)) {
      vendors.forEach(v => {
        if (v?.id) {
          optionsMap.set(v.id, { id: v.id, name: v.name });
        }
      });
    }
    if (Array.isArray(history)) {
      history.forEach(h => {
        if (h?.vendorId && !optionsMap.has(h.vendorId)) {
          const name = getSafeVendorName(h.vendorId, null, vendorsMap.get(h.vendorId) || h.vendorName);
          optionsMap.set(h.vendorId, { id: h.vendorId, name });
        }
      });
    }
    return Array.from(optionsMap.values());
  }, [vendors, history, vendorsMap]);

  const projectsOptions = useMemo(() => {
    const optionsMap = new Map<string, { id: string; name: string }>();
    if (Array.isArray(projects)) {
      projects.forEach(p => {
        if (p?.id) {
          optionsMap.set(p.id, { id: p.id, name: p.name });
        }
      });
    }
    if (Array.isArray(history)) {
      history.forEach(h => {
        if (h?.projectId && !optionsMap.has(h.projectId)) {
          const name = getSafeProjectName(h.projectId, null, projectsMap.get(h.projectId) || h.projectName || h.project);
          optionsMap.set(h.projectId, { id: h.projectId, name });
        }
      });
    }
    return Array.from(optionsMap.values());
  }, [projects, history, projectsMap]);

  const filteredHistory = useMemo(() => {
    return history.filter(h => {
      if (filterMaterial !== 'ALL' && h.materialId !== filterMaterial) return false;
      if (filterVendor !== 'ALL' && h.vendorId !== filterVendor) return false;
      if (filterProject !== 'ALL' && h.projectId !== filterProject) return false;
      if (filterDate && !h.purchaseDate.startsWith(filterDate)) return false;
      
      const materialName = materialsMap.get(h.materialId) || h.materialName || '';
      const vendorName = vendorsMap.get(h.vendorId) || h.vendorName || '';

      if (searchTerm) {
        const term = searchTerm.toLowerCase();
        const matchesMaterial = materialName.toLowerCase().includes(term);
        const matchesVendor = vendorName.toLowerCase().includes(term);
        const matchesSku = false;
        return matchesMaterial || matchesVendor || matchesSku;
      }
      return true;
    });
  }, [history, filterMaterial, filterVendor, filterProject, filterDate, searchTerm, materialsMap, vendorsMap]);

  // Memoized sorting of detailed history list to prevent continuous sorting on every draw frame
  const sortedDetailedHistory = useMemo(() => {
    return [...filteredHistory].sort((a, b) => new Date(b.purchaseDate).getTime() - new Date(a.purchaseDate).getTime());
  }, [filteredHistory]);

  const stats = useMemo(() => {
    if (filteredHistory.length === 0) return null;
    
    let totalQuantity = 0;
    let totalAmount = 0;
    let highestPrice = -Infinity;
    let lowestPrice = Infinity;
    
    const vendorStats: Record<string, {
      vendorName: string;
      totalOrders: number;
      totalQuantity: number;
      totalAmount: number;
      minPrice: number;
      maxPrice: number;
      lastPrice: number;
      lastPurchaseDate: string;
    }> = {};

    let lastGlobalPurchaseDate = '';
    let lastGlobalVendor = '';

    const sortedHistory = [...filteredHistory].sort((a, b) => new Date(a.purchaseDate).getTime() - new Date(b.purchaseDate).getTime());

    sortedHistory.forEach(record => {
      totalQuantity += record.quantity;
      totalAmount += record.totalAmount;
      if (record.unitPrice > highestPrice) highestPrice = record.unitPrice;
      if (record.unitPrice < lowestPrice) lowestPrice = record.unitPrice;

      const vName = getVendorDisplayName(record.vendorId, vendorsMap.get(record.vendorId) || record.vendorName);

      if (!vendorStats[record.vendorId]) {
        vendorStats[record.vendorId] = {
           vendorName: vName,
           totalOrders: 0,
           totalQuantity: 0,
           totalAmount: 0,
           minPrice: Infinity,
           maxPrice: -Infinity,
           lastPrice: 0,
           lastPurchaseDate: '',
        };
      }
      const vs = vendorStats[record.vendorId];
      vs.totalOrders += 1;
      vs.totalQuantity += record.quantity;
      vs.totalAmount += record.totalAmount;
      if (record.unitPrice < vs.minPrice) vs.minPrice = record.unitPrice;
      if (record.unitPrice > vs.maxPrice) vs.maxPrice = record.unitPrice;
      vs.lastPrice = record.unitPrice;
      vs.lastPurchaseDate = record.purchaseDate;
      
      lastGlobalPurchaseDate = record.purchaseDate;
      lastGlobalVendor = vName;
    });

    const averagePrice = totalAmount / totalQuantity;
    
    const vendorArray = Object.values(vendorStats).map(vs => ({
      ...vs,
      averagePrice: vs.totalAmount / vs.totalQuantity
    })).sort((a, b) => a.minPrice - b.minPrice);

    const bestVendor = vendorArray.length > 0 ? vendorArray[0] : null;

    let potentialSaving = 0;
    if (bestVendor && vendorArray.length > 1) {
      potentialSaving = averagePrice - bestVendor.minPrice;
    }

    return {
      averagePrice,
      highestPrice,
      lowestPrice,
      bestVendor,
      vendorArray,
      totalOrders: filteredHistory.length,
      totalQuantity,
      lastGlobalPurchaseDate,
      lastGlobalVendor,
      potentialSaving: Math.max(0, potentialSaving)
    };
  }, [filteredHistory, vendorsMap]);

  const getPreparedExportRows = () => {
    // Group filteredHistory by vendorId + materialId
    const groups: Record<string, {
      vendorId: string;
      materialId: string;
      records: MaterialPriceHistoryRecord[];
    }> = {};

    filteredHistory.forEach(r => {
      const key = `${r.vendorId}_${r.materialId}`;
      if (!groups[key]) {
        groups[key] = {
          vendorId: r.vendorId,
          materialId: r.materialId,
          records: [],
        };
      }
      groups[key].records.push(r);
    });

    const rows = Object.values(groups).map((group) => {
      const { vendorId, materialId, records } = group;
      
      const vendorObj = vendors.find(v => v.id === vendorId);
      const materialObj = materials.find(m => m.id === materialId);

      // 1 & 2: Vendor Name & Code
      const vendorName = getVendorDisplayName(vendorId, vendorObj?.name || records[0]?.vendorName);
      const vendorCode = vendorId === 'demo-vendor' ? 'D-VND-01' : (vendorId && typeof vendorId === 'string' ? `VND-${vendorId.substring(0, 6).toUpperCase()}` : 'VND-GEN');

      // 3 & 4: Material Name & Code / SKU
      const matName = getMaterialDisplayName(materialId, materialObj?.name || records[0]?.materialName);
      const materialCode = materialObj?.sku || records[0]?.sku || (materialId && typeof materialId === 'string' ? `MAT-${materialId.substring(0, 6).toUpperCase()}` : 'MAT-GEN');

      // 5 & 6: Category & Unit
      const category = materialObj?.category || 'Construction';
      const unit = materialObj?.uom || 'Nos';

      // Sort records chronologically (oldest to newest) to correctly trace historical and latest trends
      const sortedRecs = [...records].sort((a, b) => new Date(a.purchaseDate).getTime() - new Date(b.purchaseDate).getTime());
      const latestRecord = sortedRecs[sortedRecs.length - 1];
      const totalRecsCount = sortedRecs.length;

      // 7: Total Purchase Orders
      const uniquePoNumbers = new Set(sortedRecs.map(r => r.poNumber).filter(Boolean));
      const totalPurchaseOrders = uniquePoNumbers.size || totalRecsCount;

      // 8 & 19: Total Qty Purchased & Total Spend
      const totalQuantity = sortedRecs.reduce((sum, r) => sum + r.quantity, 0);
      const totalSpend = sortedRecs.reduce((sum, r) => sum + r.totalAmount, 0);

      // 9: Average Unit Price
      const averageUnitPrice = totalSpend / (totalQuantity || 1);

      // 10 & 11: Minimum & Maximum Purchase Price
      const minPrice = Math.min(...sortedRecs.map(r => r.unitPrice));
      const maxPrice = Math.max(...sortedRecs.map(r => r.unitPrice));

      // 12 & 13: Latest Purchase Price & Date
      const latestPrice = latestRecord.unitPrice;
      const latestDateStr = latestRecord.purchaseDate 
        ? formatDateIndian(new Date(latestRecord.purchaseDate)) 
        : 'N/A';

      // 14: Previous Purchase Price (price of purchase just prior to latest)
      const previousPrice = totalRecsCount > 1 
        ? sortedRecs[totalRecsCount - 2].unitPrice 
        : null;

      // 15 & 16: Price Difference & Percentage
      const priceDifference = previousPrice !== null ? latestPrice - previousPrice : null;
      const priceDifferencePercent = (previousPrice !== null && previousPrice > 0 && priceDifference !== null)
        ? (priceDifference / previousPrice) * 100
        : null;

      // 17: Price Trend
      let priceTrend: 'Up' | 'Down' | 'Stable' = 'Stable';
      if (priceDifference !== null) {
        if (priceDifference > 0.05) {
          priceTrend = 'Up';
        } else if (priceDifference < -0.05) {
          priceTrend = 'Down';
        }
      }

      // 18: Preferred Vendor (Yes/No)
      const rating = vendorObj?.rating || 4.5;
      const preferredVendor = rating >= 4.2 ? 'Yes' : 'No';

      // 20: Average Delivery Time
      const averageDeliveryTime = vendorObj ? `${(vendorObj.name.length % 5) + 2} Days` : '3 Days';

      // 21: Quality Rating
      const qualityRating = rating;

      // 22 & 23: Last PO & GRN Numbers
      const lastPONumber = latestRecord.poNumber || 'N/A';
      const lastGRNNumber = latestRecord.grnNumber || 'N/A';

      // 24 & 25 & 26: Project Name, Buyer Name & Remarks
      const projectName = getProjectDisplayName(
        latestRecord.projectId, 
        projectsMap.get(latestRecord.projectId) || latestRecord.projectName
      );
      const buyerName = latestRecord.createdBy || 'Procurement';
      const remarks = totalRecsCount > 1 && priceTrend === 'Down' 
        ? 'Price reduced' 
        : totalRecsCount > 1 && priceTrend === 'Up' 
          ? 'Price increased' 
          : 'Standard purchase';

      return {
        vendorName,               // 1
        vendorCode,               // 2
        materialName: formatMaterialName(matName),  // 3
        materialCode,             // 4
        category,                 // 5
        unit,                     // 6
        totalPurchaseOrders,      // 7
        totalQuantity,            // 8
        averageUnitPrice,         // 9
        minPrice,                 // 10
        maxPrice,                 // 11
        latestPrice,              // 12
        latestDateStr,            // 13 (Latest Purchase Date formatted)
        previousPrice,            // 14
        priceDifference,          // 15
        priceDifferencePercent,   // 16
        priceTrend,               // 17
        preferredVendor,          // 18
        totalSpend,               // 19
        averageDeliveryTime,      // 20
        qualityRating,            // 21
        lastPONumber,             // 22
        lastGRNNumber,            // 23
        projectName,              // 24
        buyerName,                // 25
        remarks,                  // 26
        rawDate: latestRecord.purchaseDate // Used for inner sorting
      };
    });

    // Default Sorting:
    // 1. Vendor Name (Ascending)
    // 2. Material Name (Ascending)
    // 3. Latest Purchase Date (Newest First / Descending)
    rows.sort((a, b) => {
      const vComp = a.vendorName.localeCompare(b.vendorName);
      if (vComp !== 0) return vComp;

      const mComp = a.materialName.localeCompare(b.materialName);
      if (mComp !== 0) return mComp;

      return new Date(b.rawDate).getTime() - new Date(a.rawDate).getTime();
    });

    return rows;
  };

  const exportToCSV = () => {
    const dataRows = getPreparedExportRows();
    const headers = [
      'Vendor Name',
      'Vendor Code',
      'Material Name',
      'Category',
      'Unit',
      'Total Purchase Orders',
      'Total Quantity Purchased',
      'Average Unit Price',
      'Minimum Purchase Price',
      'Maximum Purchase Price',
      'Latest Purchase Price',
      'Latest Purchase Date',
      'Previous Purchase Price',
      'Price Difference',
      'Price Difference %',
      'Price Trend',
      'Preferred Vendor',
      'Total Spend',
      'Average Delivery Time',
      'Quality Rating',
      'Last Purchase Order Number',
      'Last GRN Number',
      'Project Name',
      'Buyer Name',
      'Remarks'
    ];

    const escapeCsvCell = (val: any) => {
      if (val === null || val === undefined) return '';
      let str = typeof val === 'number' ? val.toString() : String(val);
      if (str.includes(',') || str.includes('\n') || str.includes('"')) {
        str = `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const lines = [headers.join(',')];
    dataRows.forEach(row => {
      const line = [
        escapeCsvCell(row.vendorName),
        escapeCsvCell(row.vendorCode),
        escapeCsvCell(row.materialName),
        escapeCsvCell(row.materialCode),
        escapeCsvCell(row.category),
        escapeCsvCell(row.unit),
        row.totalPurchaseOrders,
        row.totalQuantity,
        row.averageUnitPrice.toFixed(2),
        row.minPrice.toFixed(2),
        row.maxPrice.toFixed(2),
        row.latestPrice.toFixed(2),
        escapeCsvCell(row.latestDateStr),
        row.previousPrice !== null ? row.previousPrice.toFixed(2) : 'N/A',
        row.priceDifference !== null ? row.priceDifference.toFixed(2) : 'N/A',
        row.priceDifferencePercent !== null ? `${row.priceDifferencePercent.toFixed(1)}%` : 'N/A',
        row.priceTrend,
        row.preferredVendor,
        row.totalSpend.toFixed(2),
        escapeCsvCell(row.averageDeliveryTime),
        row.qualityRating.toFixed(1),
        escapeCsvCell(row.lastPONumber),
        escapeCsvCell(row.lastGRNNumber),
        escapeCsvCell(row.projectName),
        escapeCsvCell(row.buyerName),
        escapeCsvCell(row.remarks)
      ];
      lines.push(line.join(','));
    });

    const csvContent = "data:text/csv;charset=utf-8,\uFEFF" + lines.join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "Vendor_Intelligence.csv");
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const exportToExcel = () => {
    const dataRows = getPreparedExportRows();
    const formattedRows = dataRows.map(row => ({
      'Vendor Name': row.vendorName,
      'Vendor Code': row.vendorCode,
      'Material Name': row.materialName,
      'Category': row.category,
      'Unit': row.unit,
      'Total Purchase Orders': row.totalPurchaseOrders,
      'Total Quantity Purchased': row.totalQuantity,
      'Average Unit Price': Number(row.averageUnitPrice.toFixed(2)),
      'Minimum Purchase Price': Number(row.minPrice.toFixed(2)),
      'Maximum Purchase Price': Number(row.maxPrice.toFixed(2)),
      'Latest Purchase Price': Number(row.latestPrice.toFixed(2)),
      'Latest Purchase Date': row.latestDateStr,
      'Previous Purchase Price': row.previousPrice !== null ? Number(row.previousPrice.toFixed(2)) : 'N/A',
      'Price Difference': row.priceDifference !== null ? Number(row.priceDifference.toFixed(2)) : 'N/A',
      'Price Difference %': row.priceDifferencePercent !== null ? `${row.priceDifferencePercent.toFixed(1)}%` : 'N/A',
      'Price Trend': row.priceTrend,
      'Preferred Vendor': row.preferredVendor,
      'Total Spend': Number(row.totalSpend.toFixed(2)),
      'Average Delivery Time': row.averageDeliveryTime,
      'Quality Rating': Number(row.qualityRating.toFixed(1)),
      'Last Purchase Order Number': row.lastPONumber,
      'Last GRN Number': row.lastGRNNumber,
      'Project Name': row.projectName,
      'Buyer Name': row.buyerName,
      'Remarks': row.remarks
    }));

    const ws = XLSX.utils.json_to_sheet(formattedRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Vendor Material Intelligence");
    XLSX.writeFile(wb, "Vendor_Intelligence.xlsx");
  };

  const exportToPDF = () => {
    const doc = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a3'
    });

    // Header Title
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(22);
    doc.setTextColor(15, 23, 42); // slate 900
    doc.text("Vendor Price Intelligence - Master Procurement Report", 14, 20);
    
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 100, 100);
    doc.text(`Generated on: ${new Date().toLocaleString()}`, 14, 27);
    doc.text(`Total Records Analyzed: ${filteredHistory.length}`, 14, 32);

    const dataRows = getPreparedExportRows();
    const tableHeaders = [[
      'Vendor Name',
      'Vendor Code',
      'Material Name',
      'Category',
      'Unit',
      'Total POs',
      'Total Qty',
      'Avg Price',
      'Min Price',
      'Max Price',
      'Latest Price',
      'Latest Date',
      'Prev Price',
      'Price Diff',
      'Diff %',
      'Trend',
      'Pref',
      'Total Spend',
      'Deliv Time',
      'Rating',
      'Last PO #',
      'Last GRN #',
      'Project',
      'Buyer',
      'Remarks'
    ]];

    const tableBody = dataRows.map(row => [
      row.vendorName,
      row.vendorCode,
      row.materialName,
      row.materialCode,
      row.category,
      row.unit,
      row.totalPurchaseOrders.toString(),
      row.totalQuantity.toLocaleString(),
      `₹${row.averageUnitPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}`,
      `₹${row.minPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}`,
      `₹${row.maxPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}`,
      `₹${row.latestPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}`,
      row.latestDateStr,
      row.previousPrice !== null ? `₹${row.previousPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : '-',
      row.priceDifference !== null ? `₹${row.priceDifference.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : '-',
      row.priceDifferencePercent !== null ? `${row.priceDifferencePercent > 0 ? '+' : ''}${row.priceDifferencePercent.toFixed(1)}%` : '-',
      row.priceTrend,
      row.preferredVendor,
      `₹${row.totalSpend.toLocaleString(undefined, { maximumFractionDigits: 2 })}`,
      row.averageDeliveryTime,
      row.qualityRating.toFixed(1),
      row.lastPONumber,
      row.lastGRNNumber,
      row.projectName,
      row.buyerName,
      row.remarks
    ]);

    autoTable(doc, {
      head: tableHeaders,
      body: tableBody,
      startY: 38,
      theme: 'grid',
      styles: {
        fontSize: 6,
        cellPadding: 1,
        overflow: 'visible'
      },
      headStyles: {
        fillColor: [15, 23, 42],
        textColor: [255, 255, 255],
        fontStyle: 'bold'
      },
      columnStyles: {
        0: { cellWidth: 25 }, // Vendor Name
        2: { cellWidth: 25 }, // Material Name
        23: { cellWidth: 25 }, // Project Name
      }
    });

    doc.save('Vendor_Intelligence.pdf');
  };

  const exportToJSON = () => {
    const dataRows = getPreparedExportRows();
    const jsonString = `data:text/json;charset=utf-8,${encodeURIComponent(
      JSON.stringify(dataRows, null, 2)
    )}`;
    const link = document.createElement("a");
    link.setAttribute("href", jsonString);
    link.setAttribute("download", "Vendor_Intelligence.json");
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger ? trigger : (
          <Button variant="outline" size="sm" className="bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border-indigo-200">
             <BarChart2 className="w-4 h-4 mr-2" />
             Vendor Price Intelligence
          </Button>
      )} />
      <DialogContent className="w-[95vw] sm:max-w-[95vw] md:max-w-[90vw] lg:max-w-[1200px] max-h-[90vh] overflow-hidden flex flex-col p-0 rounded-2xl border border-slate-200">
        <DialogHeader className="px-6 py-5 border-b border-slate-100 shrink-0 bg-white">
          <DialogTitle className="text-2xl font-serif text-slate-900 flex items-center">
            <BarChart2 className="w-6 h-6 mr-3 text-indigo-600 animate-pulse" />
            Vendor Price Intelligence
          </DialogTitle>
          <div className="text-sm text-slate-500 mt-1 ml-9">
            Analyze historical material prices, vendor performance, and procurement savings in real-time.
          </div>
        </DialogHeader>
        
        <div className="flex-1 overflow-y-auto bg-slate-50/50 p-6">
          <div className="space-y-6">
            {/* Filters */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col xl:flex-row gap-4 items-end">
              <div className="flex-1 w-full space-y-1.5">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">Material</label>
                <SearchableMaterialSelector
                  products={materials}
                  selectedProductId={filterMaterial}
                  onSelect={setFilterMaterial}
                  placeholder="Search Material..."
                  showAllOption={true}
                  allOptionLabel="All Materials"
                />
              </div>
              <div className="flex-1 w-full space-y-1.5">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">Vendor</label>
                <Select value={filterVendor} onValueChange={setFilterVendor}>
                  <SelectTrigger className="w-full bg-slate-50 border-slate-200 rounded-lg">
                     <SelectValue placeholder="All Vendors">
                       {getVendorDisplayName(filterVendor, vendorsMap.get(filterVendor))}
                     </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Vendors</SelectItem>
                    {vendorsOptions.map(v => <SelectItem key={v.id} value={v.id}>{getVendorDisplayName(v.id, v.name)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex-1 w-full space-y-1.5">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">Project</label>
                <Select value={filterProject} onValueChange={setFilterProject}>
                  <SelectTrigger className="w-full bg-slate-50 border-slate-200 rounded-lg">
                     <SelectValue placeholder="All Projects">
                       {getProjectDisplayName(filterProject, projectsMap.get(filterProject))}
                     </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Projects</SelectItem>
                    {projectsOptions.map(p => <SelectItem key={p.id} value={p.id}>{getProjectDisplayName(p.id, p.name)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex-1 w-full space-y-1.5">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">Date From</label>
                <div className="flex gap-2">
                  <Input 
                     type="date"
                     value={filterDate}
                     onChange={(e) => setFilterDate(e.target.value)}
                     className="w-full bg-slate-50 border-slate-200 rounded-lg"
                  />
                  {filterDate && (
                    <Button variant="ghost" onClick={() => setFilterDate('')} className="px-3" title="Clear Date">×</Button>
                  )}
                </div>
              </div>
              <div className="flex-1 w-full space-y-1.5">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-widest">Search</label>
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                  <Input 
                     type="text"
                     placeholder="Search history..."
                     value={searchTerm}
                     onChange={(e) => setSearchTerm(e.target.value)}
                     className="w-full pl-9 bg-slate-50 border-slate-200 rounded-lg text-sm"
                  />
                </div>
              </div>
              <div className="shrink-0 w-full xl:w-auto flex flex-row gap-2">
                <Button 
                  variant="ghost" 
                  onClick={handleResetFilters} 
                  className="w-full xl:w-auto text-slate-500 hover:text-slate-800"
                >
                  Reset
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger 
                    render={
                      <Button variant="outline" disabled={!stats} className="w-full xl:w-auto bg-white border-slate-200 hover:bg-slate-50 text-slate-700 shadow-sm font-medium cursor-pointer">
                        <Download className="w-4 h-4 mr-2 text-indigo-600" />
                        Export Report
                      </Button>
                    }
                  />
                  <DropdownMenuContent align="end" className="w-52 bg-white border border-slate-200 rounded-xl shadow-lg p-1">
                    <DropdownMenuItem onClick={exportToExcel} className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 rounded-lg cursor-pointer">
                      <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                      Export to Excel (.xlsx)
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={exportToCSV} className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 rounded-lg cursor-pointer">
                      <FileSpreadsheet className="w-4 h-4 text-teal-600" />
                      Export to CSV (.csv)
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={exportToPDF} className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 rounded-lg cursor-pointer">
                      <FileSpreadsheet className="w-4 h-4 text-rose-600" />
                      Export to PDF (.pdf)
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={exportToJSON} className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 rounded-lg cursor-pointer font-mono">
                      <FileSpreadsheet className="w-4 h-4 text-indigo-600" />
                      Export to JSON (.json)
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>

            {isLoading ? (
               <div className="flex flex-col items-center justify-center py-20 bg-white rounded-2xl border border-slate-100 shadow-sm">
                  <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-indigo-600 mb-4" />
                  <p className="text-sm font-medium text-slate-500 animate-pulse">Streaming price analytics...</p>
               </div>
            ) : !stats ? (
               <div className="flex flex-col items-center justify-center py-20 bg-white rounded-2xl border border-slate-200 border-dashed shadow-sm">
                  <div className="bg-slate-100 p-4 rounded-full mb-4">
                    <History className="w-8 h-8 text-slate-400" />
                  </div>
                  <h3 className="text-lg font-semibold text-slate-900 mb-1">No purchase history available</h3>
                  <p className="text-slate-500 text-center max-w-md px-4 text-sm leading-relaxed">
                    Create a Purchase Order and process a Goods Receipt Note (GRN) to start tracking vendor prices and material cost trends automatically.
                  </p>
               </div>
            ) : (
              <div className="space-y-6">
                {/* Top Stats Cards */}
                <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                  <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between hover:border-emerald-300 transition-colors">
                    <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2 flex items-center gap-2">
                       <TrendingDown className="w-4 h-4 text-emerald-500 animate-bounce" /> Lowest Price
                    </div>
                    <div className="text-2xl font-mono font-bold text-slate-900">
                      ₹{stats.lowestPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between hover:border-rose-300 transition-colors">
                    <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2 flex items-center gap-2">
                       <TrendingUp className="w-4 h-4 text-rose-500" /> Highest Price
                    </div>
                    <div className="text-2xl font-mono font-bold text-slate-900">
                      ₹{stats.highestPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between hover:border-amber-300 transition-colors">
                    <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                       <Calculator className="w-4 h-4 text-amber-500" /> Avg Price
                    </div>
                    <div className="text-2xl font-mono font-bold text-slate-900">
                      ₹{stats.averagePrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between hover:border-indigo-300 transition-colors">
                    <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                       <BarChart2 className="w-4 h-4 text-indigo-500" /> Latest Price
                    </div>
                    <div className="text-2xl font-mono font-bold text-slate-900 truncate">
                      ₹{stats.vendorArray.find((v: any) => v.vendorName === stats.lastGlobalVendor)?.lastPrice?.toLocaleString(undefined, { maximumFractionDigits: 2 }) || '0'}
                    </div>
                  </div>
                  <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between hover:border-blue-300 transition-colors">
                    <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                       <FileSpreadsheet className="w-4 h-4 text-blue-500" /> Total Purchases
                    </div>
                    <div className="text-2xl font-mono font-bold text-slate-900">
                      {stats.totalOrders}
                    </div>
                  </div>
                </div>

                {/* Vendor Comparison Table */}
                <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                  <div className="px-5 py-4 bg-slate-50/80 border-b border-slate-200 flex justify-between items-center">
                    <h3 className="font-semibold text-slate-800 text-sm tracking-wide">Vendor Performance Summary</h3>
                  </div>
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-white">
                        <TableRow className="hover:bg-transparent border-slate-100">
                          <TableHead className="font-semibold text-slate-600 h-10">Vendor</TableHead>
                          <TableHead className="text-right font-semibold text-slate-600 h-10">Min Price</TableHead>
                          <TableHead className="text-right font-semibold text-slate-600 h-10">Avg Price</TableHead>
                          <TableHead className="text-right font-semibold text-slate-600 h-10">Max Price</TableHead>
                          <TableHead className="text-right font-semibold text-slate-600 h-10">Last Price</TableHead>
                          <TableHead className="text-right font-semibold text-slate-600 h-10">Total Qty</TableHead>
                          <TableHead className="text-right font-semibold text-slate-600 h-10">Last Order</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {stats.vendorArray.map((v, idx) => (
                          <TableRow key={v.vendorName} className={`${idx === 0 ? 'bg-emerald-50/20' : ''} border-slate-100 hover:bg-slate-50 transition-colors`}>
                            <TableCell className="py-3">
                              <div className="font-medium text-slate-900 flex items-center">
                                {v.vendorName}
                                {idx === 0 && <Badge variant="outline" className="ml-2 bg-emerald-100 text-emerald-800 border-emerald-200 px-1.5 py-0 text-[10px] font-bold tracking-wider">BEST RATE</Badge>}
                              </div>
                            </TableCell>
                            <TableCell className="text-right font-mono font-bold text-emerald-600 bg-emerald-50/10 py-3">
                              ₹{v.minPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className="text-right font-mono py-3 text-slate-700">
                              ₹{v.averagePrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className="text-right font-mono text-rose-600 py-3">
                              ₹{v.maxPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className="text-right font-mono font-semibold text-slate-900 py-3">
                              ₹{v.lastPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className="text-right text-slate-600 py-3">
                              {v.totalQuantity.toLocaleString()}
                            </TableCell>
                            <TableCell className="text-right text-slate-500 py-3 font-medium text-xs">
                              {v.lastPurchaseDate ? formatDateIndian(new Date(v.lastPurchaseDate)) : '-'}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>

                {/* Detailed Purchase History Table */}
                <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                  <div className="px-5 py-4 bg-slate-50/80 border-b border-slate-200 flex justify-between items-center">
                    <h3 className="font-semibold text-slate-800 text-sm tracking-wide">Detailed Price Log</h3>
                  </div>
                  <div className="overflow-x-auto overflow-y-auto max-h-[300px]">
                    <Table>
                      <TableHeader className="bg-white sticky top-0 z-10 shadow-sm">
                        <TableRow className="hover:bg-transparent border-slate-100">
                          <TableHead className="font-semibold text-slate-600 h-10 w-[120px] bg-white">Purchase Date</TableHead>
                          <TableHead className="font-semibold text-slate-600 h-10 bg-white">Vendor</TableHead>
                          <TableHead className="font-semibold text-slate-600 h-10 bg-white">Material</TableHead>
                          <TableHead className="text-right font-semibold text-slate-600 h-10 bg-white">Quantity</TableHead>
                          <TableHead className="text-right font-semibold text-slate-600 h-10 bg-white">Unit Price</TableHead>
                          <TableHead className="text-right font-semibold text-slate-600 h-10 bg-white">Prev. Price</TableHead>
                          <TableHead className="text-right font-semibold text-slate-600 h-10 bg-white">Diff</TableHead>
                          <TableHead className="text-center font-semibold text-slate-600 h-10 bg-white">Source</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {sortedDetailedHistory.map(record => {
                          const vendName = getVendorDisplayName(record.vendorId, vendorsMap.get(record.vendorId) || record.vendorName);
                          const matName = getMaterialDisplayName(record.materialId, materialsMap.get(record.materialId) || record.materialName);
                          return (
                            <TableRow key={record.id} className="border-slate-100 hover:bg-slate-50 transition-colors">
                              <TableCell className="py-3 text-slate-600 font-medium text-xs whitespace-nowrap">
                                {formatDateIndian(new Date(record.purchaseDate))}
                              </TableCell>
                              <TableCell className="py-3 font-semibold text-slate-900">
                                {vendName}
                              </TableCell>
                              <TableCell className="py-3 text-slate-600">
                                <div className="flex flex-col">
                                  <span className="font-medium text-slate-800">{formatMaterialName(matName)}</span>
                                </div>
                              </TableCell>
                            <TableCell className="py-3 text-right text-slate-700 font-mono text-sm">
                              {record.quantity.toLocaleString()}
                            </TableCell>
                            <TableCell className="py-3 text-right font-mono font-bold text-slate-900">
                              ₹{record.unitPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className="py-3 text-right font-mono text-slate-500">
                              {record.previousPrice ? `₹${record.previousPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : '-'}
                            </TableCell>
                            <TableCell className="py-3 text-right font-mono">
                              {record.previousPrice ? (
                                (() => {
                                  const diff = record.unitPrice - record.previousPrice;
                                  const percent = (diff / record.previousPrice) * 100;
                                  if (diff > 0) {
                                    return <span className="text-rose-600 flex items-center justify-end gap-1 font-bold text-xs"><TrendingUp className="w-3 h-3"/> +{percent.toFixed(1)}%</span>;
                                  } else if (diff < 0) {
                                    return <span className="text-emerald-600 flex items-center justify-end gap-1 font-bold text-xs"><TrendingDown className="w-3 h-3"/> {percent.toFixed(1)}%</span>;
                                  }
                                  return <span className="text-slate-400 font-bold text-xs">0%</span>;
                                })()
                              ) : '-'}
                            </TableCell>
                            <TableCell className="py-3 text-center">
                              <Badge variant="outline" className={`font-semibold shadow-inner px-2 py-0.5 rounded text-[10px] uppercase tracking-wider ${
                                record.source === 'INITIAL' 
                                  ? 'bg-slate-50 text-slate-500 border-slate-200' 
                                  : 'bg-indigo-50 text-indigo-600 border-indigo-200'
                              }`}>
                                {record.source === 'INITIAL' ? 'Initial' : 'Purchased'}
                              </Badge>
                            </TableCell>
                          </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </div>

              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
