import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/lib/auth-context';
import { ProductService, SalesImportService } from '@/services/store';
import { Product, SalesImport, SalesRecord, ImportRowError } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table';
import { Label } from "@/components/ui/label";
import { 
  Upload, 
  FileSpreadsheet, 
  CheckCircle2, 
  AlertTriangle, 
  XCircle, 
  History, 
  ArrowRight, 
  RefreshCw, 
  ShieldCheck,
  Search,
  Check
} from 'lucide-react';
import { toast } from 'sonner';
import {
  MAX_SPREADSHEET_COLS,
  MAX_SPREADSHEET_ROWS,
  MAX_SPREADSHEET_SHEETS,
  parseSpreadsheetWithWorkerTimeout,
  validateSpreadsheetFile
} from '@/utils/spreadsheetSafety';

export default function SalesImportPage() {
  const { profile } = useAuth();
  const shopId = profile?.shopId || '';

  const [products, setProducts] = useState<Product[]>([]);
  const [importsHistory, setImportsHistory] = useState<SalesImport[]>([]);
  const [salesRecords, setSalesRecords] = useState<SalesRecord[]>([]);

  // Wizard step: 'upload' | 'mapping' | 'preview' | 'history'
  const [step, setStep] = useState<'upload' | 'mapping' | 'preview' | 'history'>('upload');

  // File parsing states
  const [fileName, setFileName] = useState('');
  const [fileType, setFileType] = useState('');
  const [computedFileHash, setComputedFileHash] = useState('');
  const [workbookData, setWorkbookData] = useState<Record<string, any[]>>({});
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [rawRows, setRawRows] = useState<any[]>([]);
  const [columns, setColumns] = useState<string[]>([]);

  // Column mapping states
  const [mapping, setMapping] = useState({
    productCol: '',
    qtyCol: '',
    dateCol: '',
    priceCol: '',
    amountCol: ''
  });

  // Processed preview states
  const [parsedRows, setParsedRows] = useState<Array<{
    rowNumber: number;
    source: any;
    productIdentifier: string;
    matchedProduct: Product | null;
    matchStatus: 'MATCHED' | 'UNMATCHED' | 'AMBIGUOUS';
    quantity: number;
    saleDate: string;
    unitPrice: number;
    totalAmount: number;
    errors: string[];
  }>>([]);

  const [isApplying, setIsApplying] = useState(false);
  const [hashDuplicateWarning, setHashDuplicateWarning] = useState<string | null>(null);

  useEffect(() => {
    if (!shopId) {
      setProducts([]);
      setImportsHistory([]);
      setSalesRecords([]);
      return;
    }
    const unsubProducts = ProductService.subscribe(setProducts, { shopId });
    const unsubImports = SalesImportService.subscribeImports(shopId, setImportsHistory);
    const unsubRecords = SalesImportService.subscribeSalesRecords(shopId, setSalesRecords);

    return () => {
      unsubProducts();
      unsubImports();
      unsubRecords();
    };
  }, [shopId]);

  // Handle file upload
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const fileCheck = validateSpreadsheetFile(file);
    if ('error' in fileCheck) {
      toast.error(fileCheck.error);
      e.target.value = '';
      return;
    }

    setFileName(file.name);
    setFileType(file.type || file.name.split('.').pop() || 'excel');

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const buffer = evt.target?.result;
        if (!(buffer instanceof ArrayBuffer)) {
          throw new Error('Could not read uploaded file bytes.');
        }

        const hash = await SalesImportService.calculateBufferHash(buffer);
        const safeParsed = await parseSpreadsheetWithWorkerTimeout(buffer, fileCheck.extension, {
          maxSheets: MAX_SPREADSHEET_SHEETS,
          maxRows: MAX_SPREADSHEET_ROWS,
          maxCols: MAX_SPREADSHEET_COLS
        });

        const sheets = safeParsed.sheetsObjects;
        const firstSheet = safeParsed.sheetNames[0];
        const rows = sheets[firstSheet] || [];

        if (rows.length === 0) {
          throw new Error(`No data rows found in worksheet "${firstSheet}".`);
        }
        if (rows.length > MAX_SPREADSHEET_ROWS) {
          throw new Error(`Worksheet "${firstSheet}" has ${rows.length} rows, exceeding the maximum limit of ${MAX_SPREADSHEET_ROWS} rows.`);
        }

        const cols = Object.keys(rows[0]);
        if (cols.length > MAX_SPREADSHEET_COLS) {
          throw new Error(`Worksheet "${firstSheet}" has ${cols.length} columns, exceeding the maximum limit of ${MAX_SPREADSHEET_COLS} columns.`);
        }

        setComputedFileHash(hash);
        setWorkbookData(sheets);
        setSheetNames(safeParsed.sheetNames);
        setSelectedSheet(firstSheet);
        setRawRows(rows);
        setColumns(cols);

        // Auto-detect columns
        const detect = (keywords: string[]) => {
          return cols.find(c => keywords.some(k => c.toLowerCase().includes(k))) || '';
        };

        setMapping({
          productCol: detect(['name', 'product', 'item', 'desc', 'sku', 'barcode']),
          qtyCol: detect(['qty', 'quantity', 'sold', 'volume']),
          dateCol: detect(['date', 'time', 'day', 'timestamp']),
          priceCol: detect(['price', 'rate', 'unitprice', 'selling']),
          amountCol: detect(['amount', 'total', 'revenue', 'value'])
        });

        setStep('mapping');
        toast.success(`File parsed successfully. Found ${rows.length} rows.`);
      } catch (err: any) {
        toast.error(err?.message || 'Failed to parse spreadsheet file.');
      } finally {
        e.target.value = '';
      }
    };
    reader.onerror = () => {
      toast.error('Could not read the selected file.');
      e.target.value = '';
    };

    reader.readAsArrayBuffer(file);
  };

  const handleSheetChange = (sheetName: string) => {
    const rows = workbookData[sheetName] || [];
    if (rows.length > MAX_SPREADSHEET_ROWS) {
      toast.error(`Worksheet "${sheetName}" exceeds the maximum limit of ${MAX_SPREADSHEET_ROWS} rows.`);
      return;
    }
    setSelectedSheet(sheetName);
    setRawRows(rows);
    if (rows.length > 0) {
      setColumns(Object.keys(rows[0]));
    }
  };

  // Run product matching and validation preview
  const handleProcessPreview = () => {
    if (!mapping.productCol || !mapping.qtyCol || !mapping.dateCol) {
      toast.error('Please map Product Identifier, Quantity, and Sale Date columns.');
      return;
    }

    const processed = rawRows.map((row, index) => {
      const rowNumber = index + 1;
      const errors: string[] = [];

      const rawIdent = String(row[mapping.productCol] || '').trim();
      const rawQty = row[mapping.qtyCol];
      const rawDate = row[mapping.dateCol];
      const rawPrice = mapping.priceCol ? Number(row[mapping.priceCol]) || 0 : 0;
      const rawAmount = mapping.amountCol ? Number(row[mapping.amountCol]) || 0 : 0;

      if (!rawIdent) errors.push('Missing product identifier');
      
      const qty = Number(rawQty);
      if (isNaN(qty) || qty <= 0) errors.push('Invalid or negative quantity');

      if (!rawDate) errors.push('Missing sale date');

      // Product Matching Priority: Barcode -> SKU -> Normalized Name
      let matchedProduct: Product | null = null;
      let matchStatus: 'MATCHED' | 'UNMATCHED' | 'AMBIGUOUS' = 'UNMATCHED';

      const normIdent = rawIdent.toLowerCase();
      const byBarcode = products.filter(p => (p as any).barcode && String((p as any).barcode).toLowerCase() === normIdent);
      const bySku = products.filter(p => p.sku && p.sku.toLowerCase() === normIdent);
      const byName = products.filter(p => p.name && p.name.toLowerCase() === normIdent);

      if (byBarcode.length === 1) {
        matchedProduct = byBarcode[0];
        matchStatus = 'MATCHED';
      } else if (byBarcode.length > 1) {
        matchStatus = 'AMBIGUOUS';
        errors.push('Ambiguous product barcode match');
      } else if (bySku.length === 1) {
        matchedProduct = bySku[0];
        matchStatus = 'MATCHED';
      } else if (bySku.length > 1) {
        matchStatus = 'AMBIGUOUS';
        errors.push('Ambiguous product SKU match');
      } else if (byName.length === 1) {
        matchedProduct = byName[0];
        matchStatus = 'MATCHED';
      } else if (byName.length > 1) {
        matchStatus = 'AMBIGUOUS';
        errors.push('Ambiguous product name match');
      } else {
        matchStatus = 'UNMATCHED';
        errors.push('Product not found in catalog');
      }

      return {
        rowNumber,
        source: row,
        productIdentifier: rawIdent,
        matchedProduct,
        matchStatus,
        quantity: isNaN(qty) ? 0 : qty,
        saleDate: String(rawDate || new Date().toISOString()),
        unitPrice: rawPrice,
        totalAmount: rawAmount || (rawPrice * (isNaN(qty) ? 0 : qty)),
        errors
      };
    });

    setParsedRows(processed);
    setStep('preview');
  };

  const handleManualProductMatch = (rowNumber: number, productId: string) => {
    const prod = products.find(p => p.id === productId) || null;
    setParsedRows(prev => prev.map(r => {
      if (r.rowNumber === rowNumber) {
        const newErrors = r.errors.filter(e => e !== 'Product not found in catalog' && e !== 'Ambiguous product name match');
        return {
          ...r,
          matchedProduct: prod,
          matchStatus: prod ? 'MATCHED' : 'UNMATCHED',
          errors: prod ? newErrors : [...newErrors, 'Product not found in catalog']
        };
      }
      return r;
    }));
  };

  const validRowsCount = parsedRows.filter(r => r.errors.length === 0 && r.matchedProduct !== null).length;
  const invalidRowsCount = parsedRows.filter(r => r.errors.length > 0 || r.matchedProduct === null).length;

  const handleApplyImport = async () => {
    if (validRowsCount === 0) {
      toast.error('No valid rows available to import.');
      return;
    }

    setIsApplying(true);
    try {
      const fileHash = computedFileHash || (await SalesImportService.calculateFileHash(fileName + Date.now()));

      // Date range calculation
      const dates = parsedRows.map(r => r.saleDate).filter(Boolean).sort();
      const periodStart = dates[0] || new Date().toISOString();
      const periodEnd = dates[dates.length - 1] || new Date().toISOString();

      const importPayload: SalesImport = {
        importId: '',
        shopId,
        fileName,
        fileHash,
        fileType,
        periodStart,
        periodEnd,
        totalRows: parsedRows.length,
        validRows: validRowsCount,
        invalidRows: invalidRowsCount,
        unmatchedRows: parsedRows.filter(r => r.matchStatus === 'UNMATCHED').length,
        duplicateRows: 0,
        status: 'PREVIEW',
        createdBy: profile?.uid || 'system',
        createdAt: new Date().toISOString()
      };

      const validRecords: SalesRecord[] = parsedRows
        .filter(r => r.errors.length === 0 && r.matchedProduct !== null)
        .map(r => ({
          salesRecordId: '',
          shopId,
          importId: '',
          productId: r.matchedProduct!.id,
          productName: r.matchedProduct!.name,
          sku: r.matchedProduct!.sku,
          barcode: (r.matchedProduct as any).barcode || '',
          quantitySold: r.quantity,
          unit: r.matchedProduct!.uom || 'Each',
          unitSellingPrice: r.unitPrice || r.matchedProduct!.unitPrice,
          totalSalesAmount: r.totalAmount,
          saleDate: r.saleDate,
          sourceRowNumber: r.rowNumber,
          createdAt: new Date().toISOString(),
          createdBy: profile?.uid || 'system'
        }));

      await SalesImportService.applyImport(shopId, importPayload, validRecords, profile);
      toast.success(`Successfully imported ${validRecords.length} sales records!`);
      setStep('history');
    } catch (err: any) {
      toast.error(err.message || 'Failed to apply import.');
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <div className="space-y-6 pb-12 font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white/70 backdrop-blur-xl p-6 rounded-3xl border border-white/80 shadow-lg shadow-teal-950/5">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 bg-teal-600 rounded-xl flex items-center justify-center text-white shadow-md shadow-teal-600/30">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Sales Data Importer</h1>
              <p className="text-xs font-semibold text-slate-500">Upload Excel or CSV sales reports, map columns, match products, and ingest historical sales.</p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setStep('upload')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              step === 'upload' || step === 'mapping' || step === 'preview'
                ? 'bg-teal-600 text-white shadow-md shadow-teal-600/20'
                : 'bg-white/80 text-slate-600 hover:bg-white'
            }`}
          >
            New Import
          </button>
          <button
            onClick={() => setStep('history')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              step === 'history'
                ? 'bg-teal-600 text-white shadow-md shadow-teal-600/20'
                : 'bg-white/80 text-slate-600 hover:bg-white'
            }`}
          >
            Import History ({importsHistory.length})
          </button>
        </div>
      </div>

      {/* Step 1: Upload */}
      {step === 'upload' && (
        <div className="bg-white/80 backdrop-blur-xl p-10 rounded-3xl border border-white/90 shadow-xl shadow-teal-950/5 text-center space-y-6 max-w-2xl mx-auto">
          <div className="w-20 h-20 bg-teal-100 text-teal-600 rounded-3xl mx-auto flex items-center justify-center shadow-inner">
            <Upload className="w-10 h-10" />
          </div>

          <div className="space-y-2">
            <h2 className="text-xl font-extrabold text-slate-900">Upload POS / Sales Report</h2>
            <p className="text-xs text-slate-500 font-semibold max-w-md mx-auto">
              Supported formats: Excel (.xlsx, .xls) or CSV (.csv) up to 5MB and 1,000 rows. Ensure your file contains product names/SKUs, quantities sold, and sale dates.
            </p>
          </div>

          <div className="pt-2">
            <label className="inline-flex items-center justify-center bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-2xl h-12 px-8 shadow-lg shadow-teal-600/25 cursor-pointer transition-all gap-2 text-sm">
              <Upload className="w-4 h-4" />
              Browse Sales File
              <input 
                type="file" 
                accept=".xlsx,.xls,.csv" 
                onChange={handleFileUpload} 
                className="hidden" 
              />
            </label>
          </div>

          <div className="pt-6 border-t border-slate-100 flex items-center justify-center gap-6 text-xs text-slate-400 font-semibold">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-teal-600" />
              Tenant Isolated
            </span>
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              SHA-256 Hash Guard
            </span>
          </div>
        </div>
      )}

      {/* Step 2: Column Mapping */}
      {step === 'mapping' && (
        <div className="bg-white/80 backdrop-blur-xl p-8 rounded-3xl border border-white/90 shadow-xl shadow-teal-950/5 space-y-6 max-w-3xl mx-auto">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">Column Mapping — {fileName}</h2>
              <p className="text-xs text-slate-500 font-semibold">Map your file columns to KiranaReorderAgent sales fields.</p>
            </div>
            {sheetNames.length > 1 && (
              <div className="flex items-center gap-2">
                <Label className="text-xs font-bold text-slate-700">Sheet:</Label>
                <select
                  value={selectedSheet}
                  onChange={e => handleSheetChange(e.target.value)}
                  className="h-9 bg-white border border-slate-200 rounded-xl text-xs font-semibold px-2"
                >
                  {sheetNames.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-2">
            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">Product Identifier (Name / SKU / Barcode) *</Label>
              <select
                value={mapping.productCol}
                onChange={e => setMapping({ ...mapping, productCol: e.target.value })}
                className="w-full h-11 bg-white border border-slate-200 rounded-xl font-semibold px-3 text-sm text-slate-900"
              >
                <option value="">Select column...</option>
                {columns.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">Quantity Sold *</Label>
              <select
                value={mapping.qtyCol}
                onChange={e => setMapping({ ...mapping, qtyCol: e.target.value })}
                className="w-full h-11 bg-white border border-slate-200 rounded-xl font-semibold px-3 text-sm text-slate-900"
              >
                <option value="">Select column...</option>
                {columns.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">Sale Date *</Label>
              <select
                value={mapping.dateCol}
                onChange={e => setMapping({ ...mapping, dateCol: e.target.value })}
                className="w-full h-11 bg-white border border-slate-200 rounded-xl font-semibold px-3 text-sm text-slate-900"
              >
                <option value="">Select column...</option>
                {columns.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-700">Unit Selling Price (Optional)</Label>
              <select
                value={mapping.priceCol}
                onChange={e => setMapping({ ...mapping, priceCol: e.target.value })}
                className="w-full h-11 bg-white border border-slate-200 rounded-xl font-semibold px-3 text-sm text-slate-900"
              >
                <option value="">None / Not mapped</option>
                {columns.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>

          <div className="pt-6 border-t border-slate-100 flex items-center justify-between">
            <Button
              variant="outline"
              onClick={() => setStep('upload')}
              className="rounded-xl h-11 font-bold"
            >
              Back
            </Button>
            <Button
              onClick={handleProcessPreview}
              className="bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-xl h-11 px-8 shadow-md shadow-teal-600/20 gap-2"
            >
              Preview & Validate
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Step 3: Preview & Validation */}
      {step === 'preview' && (
        <div className="space-y-6">
          <div className="bg-white/80 backdrop-blur-xl p-6 rounded-3xl border border-white/90 shadow-xl shadow-teal-950/5 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="px-4 py-3 bg-teal-50 rounded-2xl border border-teal-200/50">
                <p className="text-[10px] uppercase font-bold text-teal-600 tracking-wider">Total Rows</p>
                <p className="text-xl font-extrabold text-slate-900">{parsedRows.length}</p>
              </div>
              <div className="px-4 py-3 bg-emerald-50 rounded-2xl border border-emerald-200/50">
                <p className="text-[10px] uppercase font-bold text-emerald-600 tracking-wider">Valid / Ready</p>
                <p className="text-xl font-extrabold text-emerald-700">{validRowsCount}</p>
              </div>
              <div className="px-4 py-3 bg-red-50 rounded-2xl border border-red-200/50">
                <p className="text-[10px] uppercase font-bold text-red-600 tracking-wider">Errors / Unmatched</p>
                <p className="text-xl font-extrabold text-red-700">{invalidRowsCount}</p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <Button
                variant="outline"
                onClick={() => setStep('mapping')}
                className="rounded-xl h-11 font-bold"
              >
                Change Mapping
              </Button>
              <Button
                disabled={validRowsCount === 0 || isApplying}
                onClick={handleApplyImport}
                className="bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-xl h-11 px-6 shadow-lg shadow-teal-600/25 gap-2"
              >
                {isApplying ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                Apply & Import ({validRowsCount} rows)
              </Button>
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead className="font-bold text-slate-700 text-xs">#</TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs">Source Identifier</TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs">Catalog Match Status</TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs">Qty Sold</TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs">Sale Date</TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs">Validation / Errors</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {parsedRows.slice(0, 50).map(row => (
                  <TableRow key={row.rowNumber} className={row.errors.length > 0 ? 'bg-red-50/40' : 'hover:bg-slate-50/50'}>
                    <TableCell className="font-mono text-xs text-slate-500">{row.rowNumber}</TableCell>
                    <TableCell className="font-bold text-xs text-slate-900">{row.productIdentifier}</TableCell>
                    <TableCell>
                      {row.matchStatus === 'MATCHED' ? (
                        <Badge className="bg-emerald-100 text-emerald-800 font-bold gap-1">
                          <Check className="w-3 h-3" />
                          {row.matchedProduct?.name}
                        </Badge>
                      ) : (
                        <div className="flex items-center gap-2">
                          <Badge className="bg-amber-100 text-amber-800 font-bold">
                            {row.matchStatus}
                          </Badge>
                          <select
                            onChange={e => handleManualProductMatch(row.rowNumber, e.target.value)}
                            className="h-8 bg-white border border-slate-200 rounded-lg text-xs font-semibold px-2 text-slate-800"
                          >
                            <option value="">Select correct product...</option>
                            {products.map(p => (
                              <option key={p.id} value={p.id}>{p.name} {p.size ? `(${p.size})` : ''}</option>
                            ))}
                          </select>
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="font-mono font-bold text-xs text-slate-900">{row.quantity}</TableCell>
                    <TableCell className="font-mono text-xs text-slate-600">{row.saleDate ? row.saleDate.substring(0, 10) : '—'}</TableCell>
                    <TableCell>
                      {row.errors.length === 0 ? (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Valid
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-red-600">
                          <XCircle className="w-3.5 h-3.5" /> {row.errors.join(', ')}
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* Step 4: History */}
      {step === 'history' && (
        <div className="space-y-6">
          <div className="bg-white/80 backdrop-blur-xl p-6 rounded-3xl border border-white/90 shadow-xl shadow-teal-950/5">
            <h2 className="text-lg font-extrabold text-slate-900">Sales Import History</h2>
            <p className="text-xs text-slate-500 font-semibold">Track previous sales uploads, imported record counts, and periods.</p>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead className="font-bold text-slate-700 text-xs">File Name</TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs">Period</TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs">Total Rows</TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs">Valid Imported</TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs">Status</TableHead>
                  <TableHead className="font-bold text-slate-700 text-xs">Import Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {importsHistory.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-12 text-xs text-slate-500 font-semibold">
                      No sales imports recorded yet. Upload your first sales report above.
                    </TableCell>
                  </TableRow>
                ) : (
                  importsHistory.map(imp => (
                    <TableRow key={imp.importId} className="hover:bg-slate-50/50">
                      <TableCell className="font-bold text-slate-900 text-xs flex items-center gap-2">
                        <FileSpreadsheet className="w-4 h-4 text-teal-600" />
                        {imp.fileName}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-600">
                        {imp.periodStart ? imp.periodStart.substring(0, 10) : '—'} to {imp.periodEnd ? imp.periodEnd.substring(0, 10) : '—'}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-800">{imp.totalRows}</TableCell>
                      <TableCell className="font-mono font-bold text-xs text-emerald-700">{imp.validRows}</TableCell>
                      <TableCell>
                        <Badge className="bg-emerald-100 text-emerald-800 font-bold">
                          {imp.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-500">{new Date(imp.createdAt).toLocaleString()}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </div>
  );
}
