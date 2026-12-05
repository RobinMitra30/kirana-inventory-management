import React, { useState, useRef, useEffect } from 'react';
import * as XLSX from 'xlsx';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import {
  Upload,
  Download,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  FileSpreadsheet,
  Search
} from 'lucide-react';
import { toast } from 'sonner';
import { Product, Supplier } from '@/types';
import { ProductService, CatalogImportService } from '@/services/store';
import { useAuth } from '@/lib/auth-context';
import { formatDateIndian } from '@/utils/dateFormatter';
import {
  EXPECTED_TEMPLATE_HEADERS,
  SAMPLE_TEMPLATE_ROWS,
  BulkProductImportValidationResult,
  ParsedProductImportRow,
  buildSampleTemplateWorkbook,
  parseAndValidateProductWorkbook,
  planProductImportBatches
} from '@/utils/bulkProductImport';
import {
  MAX_SPREADSHEET_COLS,
  MAX_SPREADSHEET_ROWS,
  MAX_SPREADSHEET_SHEETS,
  parseSpreadsheetWithWorkerTimeout,
  rebuildSanitizedWorkbook,
  validateSpreadsheetFile
} from '@/utils/spreadsheetSafety';

interface BulkUploadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingProducts: Product[];
  suppliers?: Supplier[];
  shopId?: string;
  currentUser?: { uid: string; name: string };
}

interface FailedExportRow {
  row: number;
  productName: string;
  sku: string;
  errors: string[];
  stage: 'VALIDATION' | 'DUPLICATE_AT_COMMIT' | 'WRITE_ERROR';
}

export function BulkUploadDialog({
  open,
  onOpenChange,
  existingProducts,
  suppliers = [],
  shopId,
  currentUser
}: BulkUploadDialogProps) {
  const { profile, shop, user } = useAuth();
  const activeShopId = String(shopId || profile?.shopId || shop?.shopId || '').trim();

  const [step, setStep] = useState<'upload' | 'preview' | 'importing' | 'summary' | 'history'>('upload');
  const [history, setHistory] = useState<any[]>([]);
  const [historySearch, setHistorySearch] = useState('');
  const [fileName, setFileName] = useState('');
  const [validationResult, setValidationResult] = useState<BulkProductImportValidationResult | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [summary, setSummary] = useState({
    success: 0,
    skippedDuplicates: 0,
    failed: 0,
    total: 0
  });
  const [failedRows, setFailedRows] = useState<FailedExportRow[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const MAX_ROWS = MAX_SPREADSHEET_ROWS;

  useEffect(() => {
    if (!open || !activeShopId) {
      setHistory([]);
      return;
    }
    return CatalogImportService.subscribe(setHistory, { shopId: activeShopId });
  }, [open, activeShopId]);

  const downloadTemplate = (format: 'xlsx' | 'csv') => {
    if (format === 'xlsx') {
      const wb = buildSampleTemplateWorkbook();
      XLSX.writeFile(wb, 'product_import_template.xlsx');
      return;
    }

    const ws = XLSX.utils.aoa_to_sheet([[...EXPECTED_TEMPLATE_HEADERS], ...SAMPLE_TEMPLATE_ROWS]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template');
    XLSX.writeFile(wb, 'product_import_template.csv');
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!activeShopId) {
      toast.error('Active shop context is not ready yet. Please wait and try again.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const fileCheck = validateSpreadsheetFile(file);
    if ('error' in fileCheck) {
      toast.error(fileCheck.error);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setIsValidating(true);
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const data = event.target?.result;
        if (!(data instanceof ArrayBuffer)) {
          throw new Error('Could not read spreadsheet bytes.');
        }

        const safeParsed = await parseSpreadsheetWithWorkerTimeout(data, fileCheck.extension, {
          maxSheets: MAX_SPREADSHEET_SHEETS,
          maxRows: MAX_ROWS,
          maxCols: MAX_SPREADSHEET_COLS
        });
        const wb = rebuildSanitizedWorkbook(safeParsed);

        const result = parseAndValidateProductWorkbook(wb, {
          shopId: activeShopId,
          existingProducts,
          suppliers,
          maxRows: MAX_ROWS
        });

        if (result.schemaError) {
          toast.error(result.schemaError);
          setIsValidating(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
          return;
        }

        if (result.totalDataRows === 0) {
          toast.error(`No product rows found in worksheet "${result.sheetName}".`);
          setIsValidating(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
          return;
        }

        setFileName(file.name);
        setValidationResult(result);
        setStep('preview');
      } catch (err: any) {
        console.error('Excel/CSV parse error:', err);
        toast.error(err?.message || 'Failed to parse file. Please ensure it is a valid Excel (.xlsx, .xls) or CSV (.csv) file.');
        if (fileInputRef.current) fileInputRef.current.value = '';
      } finally {
        setIsValidating(false);
      }
    };
    reader.onerror = () => {
      setIsValidating(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      toast.error('Could not read the selected file.');
    };
    reader.readAsArrayBuffer(file);
  };

  const handleImport = async () => {
    if (!validationResult || !activeShopId) {
      toast.error('Active shop context or parsed rows are missing.');
      return;
    }

    if (validationResult.validRows.length === 0) {
      toast.error('There are no valid rows to import.');
      return;
    }

    setStep('importing');
    setProgress(0);

    const effectiveUser = {
      uid: currentUser?.uid || profile?.uid || user?.uid || 'system',
      name: currentUser?.name || profile?.name || user?.displayName || 'System User'
    };
    const importBatchId = `IMP-${Date.now().toString(36).toUpperCase()}`;

    const initialValidationFailures: FailedExportRow[] = validationResult.rowErrors.map((err) => ({
      row: err.row,
      productName: err.productName,
      sku: err.sku,
      errors: err.errors,
      stage: 'VALIDATION'
    }));

    const runtimeFailures: FailedExportRow[] = [];
    let successCount = 0;
    let skippedDuplicateCount = 0;

    // Plan Firestore commit batches with <= 400 operations per batch (accounting for product + stock + movement)
    const plannedBatches = planProductImportBatches<ParsedProductImportRow>(validationResult.validRows, 400);
    let processedCount = 0;

    for (const batchRows of plannedBatches) {
      const productsPayload = batchRows.map((r) => r.product);
      try {
        const res = await ProductService.batchAdd(productsPayload, {
          shopId: activeShopId,
          user: effectiveUser,
          importBatchId
        });

        successCount += res.insertedCount;
        skippedDuplicateCount += res.skippedDuplicateCount;

        for (const failed of res.failedItems) {
          const matchingRow = batchRows.find(
            (r) => r.product.sku === failed.product.sku && r.product.name === failed.product.name
          );
          runtimeFailures.push({
            row: matchingRow?.rowNumber || 0,
            productName: failed.product.name || '(Unknown)',
            sku: failed.product.sku || '',
            errors: [failed.error || 'Firestore write failed'],
            stage: 'WRITE_ERROR'
          });
        }
      } catch (err: any) {
        console.error('Batch import chunk failed:', err);
        const reason = err?.message || 'Batch commit failed';
        for (const row of batchRows) {
          runtimeFailures.push({
            row: row.rowNumber,
            productName: row.product.name,
            sku: row.product.sku,
            errors: [reason],
            stage: 'WRITE_ERROR'
          });
        }
      }

      processedCount += batchRows.length;
      setProgress(Math.round((processedCount / validationResult.validRows.length) * 100));
    }

    const combinedFailed = [...initialValidationFailures, ...runtimeFailures];
    const totalFailed = combinedFailed.length;

    setSummary({
      success: successCount,
      skippedDuplicates: skippedDuplicateCount,
      failed: totalFailed,
      total: validationResult.totalDataRows
    });
    setFailedRows(combinedFailed);

    try {
      await CatalogImportService.add({
        shopId: activeShopId,
        importBatchId,
        sheetName: validationResult.sheetName,
        userId: effectiveUser.uid,
        userName: effectiveUser.name,
        fileName,
        totalRows: validationResult.totalDataRows,
        successCount,
        skippedDuplicateCount,
        failedCount: totalFailed,
        status: successCount > 0 ? (totalFailed > 0 ? 'PARTIAL' : 'COMPLETED') : 'FAILED'
      });
    } catch (logErr) {
      console.error('Failed to record catalog import audit log:', logErr);
    }

    if (successCount > 0) {
      toast.success(`Imported ${successCount} product(s) successfully.`);
    } else if (skippedDuplicateCount > 0 && totalFailed === 0) {
      toast.info(`Skipped ${skippedDuplicateCount} product(s) that already exist in catalog.`);
    } else {
      toast.error('No products were imported. Review the error summary.');
    }

    setStep('summary');
  };

  const reset = () => {
    setStep('upload');
    setFileName('');
    setValidationResult(null);
    setProgress(0);
    setFailedRows([]);
    setSummary({ success: 0, skippedDuplicates: 0, failed: 0, total: 0 });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const exportFailedRows = () => {
    if (failedRows.length === 0) return;

    const ws = XLSX.utils.json_to_sheet(
      failedRows.map((e) => ({
        'Excel Row': e.row || '-',
        'Product Name': e.productName,
        'SKU Code': e.sku,
        'Stage': e.stage,
        'Errors': e.errors.join('; ')
      }))
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Failed Rows');
    XLSX.writeFile(wb, 'import_errors.xlsx');
  };

  const previewRows = validationResult
    ? [
        ...validationResult.rowErrors.map((err) => ({
          row: err.row,
          productName: err.productName,
          sku: err.sku,
          category: '-',
          openingStock: '-',
          supplierNote: '',
          errors: err.errors
        })),
        ...validationResult.validRows.map((r) => ({
          row: r.rowNumber,
          productName: r.product.name,
          sku: r.product.sku,
          category: r.product.category,
          openingStock: `${r.openingStock} ${r.product.uom}`,
          supplierNote:
            r.supplierMatchStatus === 'MATCHED'
              ? `Linked: ${r.product.supplierName}`
              : r.supplierMatchStatus === 'UNMATCHED'
                ? `Unmatched supplier: ${r.rawSupplierName}`
                : '',
          errors: [] as string[]
        }))
      ].sort((a, b) => a.row - b.row)
    : [];

  return (
    <Dialog
      open={open}
      onOpenChange={(val) => {
        if (step === 'importing') return;
        onOpenChange(val);
        if (!val) setTimeout(reset, 300);
      }}
    >
      <DialogContent className={step === 'preview' ? 'max-w-4xl max-h-[90vh]' : 'max-w-lg'}>
        <DialogHeader>
          <div className="flex justify-between items-center pr-8">
            <DialogTitle className="flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-green-600" />
              {step === 'upload' && 'Bulk Product Upload'}
              {step === 'preview' && 'Import Preview & Validation'}
              {step === 'importing' && 'Importing Products...'}
              {step === 'summary' && 'Import Summary'}
              {step === 'history' && 'Import History'}
            </DialogTitle>
            {step !== 'importing' && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setStep(step === 'history' ? 'upload' : 'history')}
                className="text-xs font-mono"
              >
                {step === 'history' ? 'Back to Upload' : 'View History'}
              </Button>
            )}
          </div>
        </DialogHeader>

        {step === 'history' && (
          <div className="space-y-4 py-4 min-h-[400px] flex flex-col">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                placeholder="Search history by file name..."
                className="pl-9 h-9"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
              />
            </div>
            <div className="border border-slate-200 rounded-lg overflow-hidden flex-1 overflow-y-auto">
              <Table>
                <TableHeader className="bg-slate-50">
                  <TableRow>
                    <TableHead>File Name</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead className="text-right">Success/Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history
                    .filter((h) => h.fileName?.toLowerCase().includes(historySearch.toLowerCase()))
                    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
                    .map((h, idx) => (
                      <TableRow key={h.id || idx}>
                        <TableCell className="font-medium text-xs truncate max-w-[150px]">{h.fileName}</TableCell>
                        <TableCell className="text-[10px] text-slate-500">{formatDateIndian(h.createdAt, true)}</TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          <span className="text-green-600 font-bold">{h.successCount}</span>/{h.totalRows}
                        </TableCell>
                      </TableRow>
                    ))}
                  {history.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={3} className="h-32 text-center text-slate-400 italic">
                        No history found
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setStep('upload')} className="w-full">
                Back to Upload
              </Button>
            </DialogFooter>
          </div>
        )}

        {step === 'upload' && (
          <div className="space-y-6 py-4">
            <div
              className="flex flex-col items-center justify-center border-2 border-dashed border-slate-200 rounded-xl p-10 bg-slate-50 hover:bg-slate-100 transition-colors cursor-pointer group"
              onClick={() => !isValidating && fileInputRef.current?.click()}
            >
              <div className="bg-white p-4 rounded-full shadow-sm mb-4 group-hover:scale-110 transition-transform">
                <Upload className="w-8 h-8 text-orange-600" />
              </div>
              <p className="text-sm font-medium text-slate-700">
                {isValidating ? 'Validating workbook...' : 'Click to upload or drag and drop'}
              </p>
              <p className="text-xs text-slate-500 mt-1">Excel (.xlsx, .xls) or CSV (.csv) up to 5MB (max 1,000 rows)</p>
              <input
                type="file"
                ref={fileInputRef}
                className="hidden"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileUpload}
              />
            </div>

            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Useful Resources</h4>
              <div className="grid grid-cols-2 gap-3">
                <Button variant="outline" className="justify-start gap-2 h-12" onClick={() => downloadTemplate('xlsx')}>
                  <Download className="w-4 h-4" />
                  <div className="text-left">
                    <div className="text-sm">Excel Template</div>
                    <div className="text-[10px] text-slate-500">.xlsx format</div>
                  </div>
                </Button>
                <Button variant="outline" className="justify-start gap-2 h-12" onClick={() => downloadTemplate('csv')}>
                  <Download className="w-4 h-4" />
                  <div className="text-left">
                    <div className="text-sm">CSV Template</div>
                    <div className="text-[10px] text-slate-500">.csv format</div>
                  </div>
                </Button>
              </div>
            </div>

            <div className="rounded-lg bg-orange-50 p-4 border border-orange-100">
              <div className="flex gap-3">
                <AlertCircle className="w-5 h-5 text-orange-600 shrink-0" />
                <div className="text-xs text-orange-800 leading-relaxed">
                  <span className="font-bold">Template rules:</span> Multi-sheet workbooks automatically load the{' '}
                  <span className="font-semibold">Template</span> sheet and skip instruction sheets like{' '}
                  <span className="font-semibold">Read Me</span>. Duplicate Product Name, SKU Code, or Barcode rows are rejected without overwriting existing products.
                </div>
              </div>
            </div>
          </div>
        )}

        {step === 'preview' && validationResult && (
          <div className="space-y-4 py-4 min-h-[400px] flex flex-col">
            <div className="flex flex-wrap justify-between items-center gap-2">
              <div className="flex flex-wrap gap-2">
                <div className="bg-slate-100 px-3 py-1 rounded-full text-xs font-medium text-slate-700 border border-slate-200">
                  Sheet: {validationResult.sheetName} (Header row #{validationResult.headerRowNumber})
                </div>
                <div className="bg-slate-100 px-3 py-1 rounded-full text-xs font-medium text-slate-600 border border-slate-200">
                  Data Rows: {validationResult.totalDataRows}
                </div>
                <div className="bg-green-100 px-3 py-1 rounded-full text-xs font-medium text-green-700 border border-green-200">
                  Ready to Import: {validationResult.validRows.length}
                </div>
                <div className="bg-red-100 px-3 py-1 rounded-full text-xs font-medium text-red-600 border border-red-200">
                  Errors: {validationResult.rowErrors.length}
                </div>
                {validationResult.skippedBlankRows > 0 && (
                  <div className="bg-slate-100 px-3 py-1 rounded-full text-xs font-medium text-slate-500 border border-slate-200">
                    Blank Skipped: {validationResult.skippedBlankRows}
                  </div>
                )}
              </div>
            </div>

            {validationResult.unmatchedSuppliers.length > 0 && (
              <div className="rounded-lg bg-amber-50 p-3 border border-amber-200 flex gap-2.5 items-start">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-900">
                  <span className="font-semibold">Unmatched supplier names detected:</span>{' '}
                  {validationResult.unmatchedSuppliers
                    .map((s) => `${s.supplierName} (rows ${s.rowNumbers.slice(0, 5).join(', ')}${s.rowNumbers.length > 5 ? '...' : ''})`)
                    .join('; ')}
                  . These products will still import cleanly with Supplier Name text, and no broken supplier records will be created.
                </div>
              </div>
            )}

            <div className="border border-slate-200 rounded-lg overflow-hidden flex-1 max-h-[380px] overflow-y-auto">
              <Table>
                <TableHeader className="bg-slate-50 sticky top-0 z-10">
                  <TableRow>
                    <TableHead className="w-16">Row</TableHead>
                    <TableHead className="w-16">Status</TableHead>
                    <TableHead>Product Name</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead>Stock</TableHead>
                    <TableHead>Details / Errors</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {previewRows.map((row, idx) => {
                    const hasErr = row.errors.length > 0;
                    return (
                      <TableRow key={`${row.row}-${idx}`} className={hasErr ? 'bg-red-50/50' : ''}>
                        <TableCell className="text-xs text-slate-500">#{row.row}</TableCell>
                        <TableCell>
                          {hasErr ? (
                            <AlertCircle className="w-4 h-4 text-red-500" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4 text-green-500" />
                          )}
                        </TableCell>
                        <TableCell className="font-medium text-xs">{row.productName}</TableCell>
                        <TableCell className="text-xs font-mono text-slate-600">{row.sku || 'AUTO'}</TableCell>
                        <TableCell className="text-xs text-slate-600">{row.openingStock}</TableCell>
                        <TableCell className="text-[11px]">
                          {hasErr ? (
                            <span className="text-red-600">{row.errors.join('; ')}</span>
                          ) : (
                            <span className="text-slate-500">
                              {row.category}
                              {row.supplierNote ? ` • ${row.supplierNote}` : ''}
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            <DialogFooter className="pt-4 border-t border-slate-100">
              <Button variant="outline" onClick={reset}>
                Cancel & Restart
              </Button>
              <Button
                onClick={handleImport}
                disabled={validationResult.validRows.length === 0}
                className="bg-orange-600 hover:bg-orange-700"
              >
                {validationResult.rowErrors.length > 0
                  ? `Import ${validationResult.validRows.length} Valid Rows`
                  : `Confirm & Import ${validationResult.validRows.length} Products`}
              </Button>
            </DialogFooter>
          </div>
        )}

        {step === 'importing' && (
          <div className="space-y-6 py-10 flex flex-col items-center">
            <div className="w-full max-w-xs space-y-4">
              <Progress value={progress} className="h-2" />
              <div className="flex justify-between text-xs font-mono text-slate-500">
                <span>{progress}% Completed</span>
                <span>Please do not close this window</span>
              </div>
            </div>
            <p className="text-sm text-slate-600 animate-pulse italic">
              Creating catalog products and initializing main store stock...
            </p>
          </div>
        )}

        {step === 'summary' && (
          <div className="space-y-6 py-4">
            <div className="flex flex-col items-center py-4">
              <div className={`p-3 rounded-full mb-4 ${summary.success > 0 ? 'bg-green-100' : 'bg-red-100'}`}>
                {summary.success > 0 ? (
                  <CheckCircle2 className="w-8 h-8 text-green-600" />
                ) : (
                  <AlertCircle className="w-8 h-8 text-red-600" />
                )}
              </div>
              <h3 className="text-lg font-bold text-slate-900">Import Process Finished</h3>
              <p className="text-sm text-slate-500">
                {summary.success > 0
                  ? 'Catalog and opening inventory stock have been updated.'
                  : 'No new products were inserted.'}
              </p>
            </div>

            <div className="grid grid-cols-4 gap-3 border border-slate-100 rounded-xl p-4 bg-slate-50/50">
              <div className="text-center">
                <div className="text-xl font-bold text-slate-900">{summary.total}</div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">Total</div>
              </div>
              <div className="text-center border-x border-slate-200">
                <div className="text-xl font-bold text-green-600">{summary.success}</div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">Imported</div>
              </div>
              <div className="text-center border-r border-slate-200">
                <div className="text-xl font-bold text-amber-600">{summary.skippedDuplicates}</div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">Skipped</div>
              </div>
              <div className="text-center">
                <div className="text-xl font-bold text-red-600">{summary.failed}</div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">Failed</div>
              </div>
            </div>

            <div className="flex justify-between items-center bg-white p-3 border border-slate-200 rounded-lg">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-red-400" />
                <span className="text-xs font-medium text-slate-700">Need to review or fix failed rows?</span>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs gap-1 text-orange-600"
                onClick={exportFailedRows}
                disabled={failedRows.length === 0}
              >
                <Download className="w-3 h-3" /> Export Logs
              </Button>
            </div>

            <DialogFooter>
              <Button onClick={() => onOpenChange(false)} className="w-full">
                Done, Close Window
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
