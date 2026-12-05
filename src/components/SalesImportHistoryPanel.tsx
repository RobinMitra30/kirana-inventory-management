import React, { useMemo, useState } from 'react';
import { FileSpreadsheet, AlertCircle, CheckCircle2, Eye, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { SalesImport } from '@/types';
import { NormalizedImportHistoryRow, normalizeImportHistory } from '@/utils/salesAnalytics';
import { formatDateIndian } from '@/utils/dateFormatter';

interface SalesImportHistoryPanelProps {
  imports: SalesImport[];
  shopId: string;
  emptyMessage?: string;
}

export function SalesImportHistoryPanel({
  imports,
  shopId,
  emptyMessage = 'No sales imports recorded yet. Upload a CSV or Excel sales file in Sales Data Import to populate history.'
}: SalesImportHistoryPanelProps) {
  const [inspectingImport, setInspectingImport] = useState<NormalizedImportHistoryRow | null>(null);

  const rows = useMemo(() => normalizeImportHistory(imports, shopId), [imports, shopId]);

  const renderStatusText = (status: SalesImport['status']) => {
    switch (status) {
      case 'APPLIED':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            APPLIED
          </span>
        );
      case 'FAILED':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
            <XCircle className="w-3.5 h-3.5 shrink-0" />
            FAILED
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            {status}
          </span>
        );
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-slate-50">
              <TableRow>
                <TableHead className="font-semibold text-slate-700 text-xs">File Name</TableHead>
                <TableHead className="font-semibold text-slate-700 text-xs">Import Date & Time</TableHead>
                <TableHead className="font-semibold text-slate-700 text-xs">Sales Period</TableHead>
                <TableHead className="font-semibold text-slate-700 text-xs text-right">Total Rows</TableHead>
                <TableHead className="font-semibold text-slate-700 text-xs text-right">Imported</TableHead>
                <TableHead className="font-semibold text-slate-700 text-xs text-right">Failed</TableHead>
                <TableHead className="font-semibold text-slate-700 text-xs text-right">Duplicate / Skipped</TableHead>
                <TableHead className="font-semibold text-slate-700 text-xs">Status</TableHead>
                <TableHead className="font-semibold text-slate-700 text-xs text-right">Errors</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="text-center py-12 text-xs text-slate-500">
                    {emptyMessage}
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((imp) => {
                  const hasIssues =
                    imp.failedRows > 0 ||
                    imp.skippedOrDuplicateRows > 0 ||
                    imp.rowErrors.length > 0;
                  const issueCount =
                    imp.rowErrors.length > 0
                      ? imp.rowErrors.length
                      : imp.failedRows + imp.skippedOrDuplicateRows;

                  return (
                    <TableRow key={imp.importId} className="hover:bg-slate-50/70">
                      <TableCell className="text-xs font-semibold text-slate-900">
                        <div className="flex items-center gap-2 min-w-[160px]">
                          <FileSpreadsheet className="w-4 h-4 text-teal-600 shrink-0" />
                          <span className="truncate max-w-[220px]" title={imp.fileName}>
                            {imp.fileName}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDateIndian(imp.importedAt, true)}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {imp.periodStart ? imp.periodStart.substring(0, 10) : '—'} to{' '}
                        {imp.periodEnd ? imp.periodEnd.substring(0, 10) : '—'}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-800 text-right tabular-nums">
                        {imp.totalRows}
                      </TableCell>
                      <TableCell className="font-mono font-semibold text-xs text-emerald-700 text-right tabular-nums">
                        {imp.successfulRows}
                      </TableCell>
                      <TableCell
                        className={`font-mono text-xs text-right tabular-nums ${
                          imp.failedRows > 0 ? 'font-semibold text-red-700' : 'text-slate-500'
                        }`}
                      >
                        {imp.failedRows}
                      </TableCell>
                      <TableCell
                        className={`font-mono text-xs text-right tabular-nums ${
                          imp.skippedOrDuplicateRows > 0
                            ? 'font-semibold text-amber-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {imp.skippedOrDuplicateRows}
                      </TableCell>
                      <TableCell>{renderStatusText(imp.status)}</TableCell>
                      <TableCell className="text-right">
                        {hasIssues ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setInspectingImport(imp)}
                            className="h-8 text-xs font-semibold gap-1.5 whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Inspect ({issueCount})
                          </Button>
                        ) : (
                          <span className="text-xs text-slate-400">No errors</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      <Dialog
        open={Boolean(inspectingImport)}
        onOpenChange={(open) => {
          if (!open) setInspectingImport(null);
        }}
      >
        <DialogContent className="sm:max-w-[760px] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-slate-900">
              Import Row Errors & Skipped Items
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {inspectingImport?.fileName} · Imported{' '}
              {inspectingImport?.importedAt
                ? formatDateIndian(inspectingImport.importedAt, true)
                : 'N/A'}
            </DialogDescription>
          </DialogHeader>

          {inspectingImport && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
                  <p className="text-slate-500">Total Rows</p>
                  <p className="text-base font-bold font-mono tabular-nums text-slate-900">
                    {inspectingImport.totalRows}
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50">
                  <p className="text-emerald-700">Imported</p>
                  <p className="text-base font-bold font-mono tabular-nums text-emerald-900">
                    {inspectingImport.successfulRows}
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-red-200 bg-red-50">
                  <p className="text-red-700">Failed</p>
                  <p className="text-base font-bold font-mono tabular-nums text-red-900">
                    {inspectingImport.failedRows}
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-amber-200 bg-amber-50">
                  <p className="text-amber-800">Duplicate / Skipped</p>
                  <p className="text-base font-bold font-mono tabular-nums text-amber-900">
                    {inspectingImport.skippedOrDuplicateRows}
                  </p>
                </div>
              </div>

              {inspectingImport.rowErrors.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-600">
                  Row-level error details were not captured for this legacy import batch. Summary
                  counts show {inspectingImport.failedRows} failed and{' '}
                  {inspectingImport.skippedOrDuplicateRows} skipped/duplicate rows.
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <Table>
                    <TableHeader className="bg-slate-50">
                      <TableRow>
                        <TableHead className="text-xs font-semibold text-slate-700">Row #</TableHead>
                        <TableHead className="text-xs font-semibold text-slate-700">Identifier / SKU</TableHead>
                        <TableHead className="text-xs font-semibold text-slate-700 text-right">Qty</TableHead>
                        <TableHead className="text-xs font-semibold text-slate-700">Sale Date</TableHead>
                        <TableHead className="text-xs font-semibold text-slate-700">Type</TableHead>
                        <TableHead className="text-xs font-semibold text-slate-700">Error / Reason</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {inspectingImport.rowErrors.map((err, idx) => (
                        <TableRow key={`${err.rowNumber}-${idx}`}>
                          <TableCell className="font-mono text-xs tabular-nums text-slate-600">
                            {err.rowNumber}
                          </TableCell>
                          <TableCell className="text-xs text-slate-900">
                            <div className="font-medium">
                              {err.sourceData?.identifier || err.sourceData?.sku || '—'}
                            </div>
                            {err.sourceData?.sku &&
                              err.sourceData?.identifier &&
                              err.sourceData.sku !== err.sourceData.identifier && (
                                <div className="font-mono text-[11px] text-slate-500">
                                  SKU: {err.sourceData.sku}
                                </div>
                              )}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums text-right text-slate-700">
                            {err.sourceData?.quantity ?? '—'}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums text-slate-600">
                            {err.sourceData?.saleDate || '—'}
                          </TableCell>
                          <TableCell className="text-xs font-semibold text-slate-700">
                            {err.errorType}
                          </TableCell>
                          <TableCell className="text-xs text-red-700">
                            {err.errorMessage}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
