import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useNavigate } from 'react-router-dom';
import { ProductService, SalesImportService } from '@/services/store';
import { Product, SalesImport, SalesRecord } from '@/types';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { Label } from '@/components/ui/label';
import {
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ArrowRight,
  RefreshCw,
  ShieldCheck,
  Check,
  Plus,
  Edit2,
  EyeOff,
  RotateCcw,
  Link2,
  PackagePlus
} from 'lucide-react';
import { toast } from 'sonner';
import {
  MAX_SPREADSHEET_COLS,
  MAX_SPREADSHEET_ROWS,
  MAX_SPREADSHEET_SHEETS,
  parseSpreadsheetWithWorkerTimeout,
  validateSpreadsheetFile
} from '@/utils/spreadsheetSafety';
import {
  AMBIGUOUS_MATCH_ERROR_PREFIX,
  CATALOG_MISSING_ERROR,
  DiscoveredProductCandidate,
  NEW_PRODUCT_PENDING_ERROR,
  ParsedSalesImportRow,
  SalesColumnMapping,
  applyResolvedProductToSalesRows,
  evaluateDiscoveredProductStatus,
  processSalesRowsWithDiscovery,
  refreshSalesRowsAgainstCatalog,
  toCatalogProductPayload,
  validateDiscoveredProductDraft
} from '@/utils/salesProductDiscovery';
import { NewProductDiscoveryModal } from '@/components/NewProductDiscoveryModal';
import { buildImportRowErrors } from '@/utils/salesAnalytics';
import { SalesImportHistoryPanel } from '@/components/SalesImportHistoryPanel';

function autoDetectSalesColumns(cols: string[]): SalesColumnMapping {
  const findCol = (keywords: string[], excludeCols: Set<string> = new Set()) =>
    cols.find(
      (c) =>
        !excludeCols.has(c) &&
        keywords.some((k) => c.toLowerCase().includes(k))
    ) || '';

  const skuCol = findCol(['sku', 'item code', 'product code', 'material code']);
  const productNameCol = findCol(
    ['product name', 'item name', 'material name', 'product_name', 'item_name'],
    new Set(skuCol ? [skuCol] : [])
  );
  const productCol =
    productNameCol ||
    findCol(['name', 'product', 'item', 'desc', 'sku', 'barcode']) ||
    skuCol;

  const used = new Set([productCol, skuCol, productNameCol].filter(Boolean));
  const qtyCol = findCol(['qty', 'quantity', 'sold', 'volume'], used);
  const dateCol = findCol(['date', 'time', 'day', 'timestamp'], used);
  const purchasePriceCol = findCol(
    ['purchase price', 'cost price', 'buying price', 'purchase_price', 'cost'],
    used
  );
  const priceCol = findCol(
    ['selling price', 'selling_price', 'unit price', 'unit_price', 'mrp', 'rate', 'price'],
    new Set([...used, ...(purchasePriceCol ? [purchasePriceCol] : [])])
  );
  const amountCol = findCol(['amount', 'total', 'revenue', 'value'], used);
  const categoryCol = findCol(['category', 'dept', 'group'], used);
  const unitCol = findCol(['unit', 'uom', 'measure'], used);
  const barcodeCol = findCol(['barcode', 'ean', 'upc'], used);

  return {
    productCol,
    qtyCol,
    dateCol,
    priceCol,
    amountCol,
    skuCol: skuCol && skuCol !== productCol ? skuCol : skuCol,
    productNameCol: productNameCol || '',
    categoryCol,
    unitCol,
    purchasePriceCol,
    barcodeCol
  };
}

export default function SalesImportPage() {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const shopId = profile?.shopId || '';

  const [products, setProducts] = useState<Product[]>([]);
  const [recentlyCreatedProducts, setRecentlyCreatedProducts] = useState<Product[]>([]);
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
  const [mapping, setMapping] = useState<SalesColumnMapping>({
    productCol: '',
    qtyCol: '',
    dateCol: '',
    priceCol: '',
    amountCol: '',
    skuCol: '',
    productNameCol: '',
    categoryCol: '',
    unitCol: '',
    purchasePriceCol: '',
    barcodeCol: ''
  });

  // Processed preview & discovery states
  const [parsedRows, setParsedRows] = useState<ParsedSalesImportRow[]>([]);
  const [discoveredProducts, setDiscoveredProducts] = useState<DiscoveredProductCandidate[]>([]);
  const [editingCandidateKey, setEditingCandidateKey] = useState<string | null>(null);
  const [creatingGroupKeys, setCreatingGroupKeys] = useState<Set<string>>(new Set());
  const [isBulkCreating, setIsBulkCreating] = useState(false);
  const [discoveryConfirmation, setDiscoveryConfirmation] = useState<string | null>(null);
  const [isApplying, setIsApplying] = useState(false);

  useEffect(() => {
    if (!shopId) {
      setProducts([]);
      setRecentlyCreatedProducts([]);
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

  // Merge live subscription catalog with locally created items to avoid snapshot lag
  const effectiveCatalog = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) {
      map.set(p.id, p);
    }
    for (const p of recentlyCreatedProducts) {
      if (!map.has(p.id)) {
        map.set(p.id, p);
      }
    }
    return Array.from(map.values());
  }, [products, recentlyCreatedProducts]);

  // Keep duplicate checks and pending rows synced whenever catalog changes
  useEffect(() => {
    if (step !== 'preview' || discoveredProducts.length === 0) return;
    setDiscoveredProducts((prev) =>
      prev.map((c) => evaluateDiscoveredProductStatus(c, effectiveCatalog, shopId))
    );
  }, [effectiveCatalog, shopId, step]);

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
          throw new Error(
            `Worksheet "${firstSheet}" has ${rows.length} rows, exceeding the maximum limit of ${MAX_SPREADSHEET_ROWS} rows.`
          );
        }

        const cols = Object.keys(rows[0]);
        if (cols.length > MAX_SPREADSHEET_COLS) {
          throw new Error(
            `Worksheet "${firstSheet}" has ${cols.length} columns, exceeding the maximum limit of ${MAX_SPREADSHEET_COLS} columns.`
          );
        }

        setComputedFileHash(hash);
        setWorkbookData(sheets);
        setSheetNames(safeParsed.sheetNames);
        setSelectedSheet(firstSheet);
        setRawRows(rows);
        setColumns(cols);
        setMapping(autoDetectSalesColumns(cols));
        setDiscoveryConfirmation(null);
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
      const cols = Object.keys(rows[0]);
      setColumns(cols);
      setMapping(autoDetectSalesColumns(cols));
    }
  };

  // Run product matching, new product detection, and validation preview
  const handleProcessPreview = () => {
    if (!mapping.productCol || !mapping.qtyCol || !mapping.dateCol) {
      toast.error('Please map Product Identifier, Quantity, and Sale Date columns.');
      return;
    }

    const { parsedRows: processed, discoveredProducts: discovered } =
      processSalesRowsWithDiscovery(rawRows, mapping, effectiveCatalog, shopId);

    setParsedRows(processed);
    setDiscoveredProducts(discovered);
    setDiscoveryConfirmation(null);
    setStep('preview');
  };

  const handleManualProductMatch = (rowNumber: number, productId: string) => {
    const prod = effectiveCatalog.find((p) => p.id === productId) || null;
    const targetRow = parsedRows.find((r) => r.rowNumber === rowNumber);
    const updatedRows = parsedRows.map((r) => {
      if (r.rowNumber !== rowNumber) return r;
      const newErrors = r.errors.filter(
        (e) =>
          e !== CATALOG_MISSING_ERROR &&
          e !== NEW_PRODUCT_PENDING_ERROR &&
          !e.startsWith(AMBIGUOUS_MATCH_ERROR_PREFIX)
      );
      return {
        ...r,
        matchedProduct: prod,
        matchStatus: prod ? ('MATCHED' as const) : r.discoveryGroupKey ? ('NEW_PRODUCT' as const) : ('UNMATCHED' as const),
        errors: prod
          ? newErrors
          : [...newErrors, r.discoveryGroupKey ? NEW_PRODUCT_PENDING_ERROR : CATALOG_MISSING_ERROR]
      };
    });
    setParsedRows(updatedRows);

    if (targetRow?.discoveryGroupKey) {
      const remainingUnmatched = updatedRows.filter(
        (r) =>
          r.discoveryGroupKey === targetRow.discoveryGroupKey &&
          r.matchedProduct === null
      );
      if (remainingUnmatched.length === 0 && prod) {
        setDiscoveredProducts((prev) =>
          prev.map((c) =>
            c.groupKey === targetRow.discoveryGroupKey
              ? { ...c, status: 'LINKED_EXISTING', linkedProductId: prod.id }
              : c
          )
        );
      }
    }
  };

  const editingCandidate = useMemo(
    () => discoveredProducts.find((c) => c.groupKey === editingCandidateKey) || null,
    [discoveredProducts, editingCandidateKey]
  );

  const handleSaveCandidateDraft = (updated: DiscoveredProductCandidate) => {
    const evaluated = evaluateDiscoveredProductStatus(updated, effectiveCatalog, shopId);
    setDiscoveredProducts((prev) =>
      prev.map((c) => (c.groupKey === evaluated.groupKey ? evaluated : c))
    );
    toast.success(`Saved product details for "${evaluated.name || evaluated.sku}".`);
  };

  const handleLinkCandidateToExisting = (groupKey: string, existingProduct: Product) => {
    const linkedRowsCount = parsedRows.filter((r) => r.discoveryGroupKey === groupKey).length;

    setParsedRows((prev) => applyResolvedProductToSalesRows(prev, groupKey, existingProduct, 'LINK'));
    setDiscoveredProducts((prev) =>
      prev.map((c) =>
        c.groupKey === groupKey
          ? {
              ...c,
              status: 'LINKED_EXISTING',
              linkedProductId: existingProduct.id,
              lastError: undefined
            }
          : c
      )
    );

    const msg = `Linked ${linkedRowsCount} sales ${linkedRowsCount === 1 ? 'row' : 'rows'} to existing product "${existingProduct.name}" (${existingProduct.sku}).`;
    setDiscoveryConfirmation(msg);
    toast.success(msg);
  };

  const handleIgnoreCandidate = (groupKey: string) => {
    setParsedRows((prev) => applyResolvedProductToSalesRows(prev, groupKey, null, 'IGNORE'));
    setDiscoveredProducts((prev) =>
      prev.map((c) => (c.groupKey === groupKey ? { ...c, status: 'IGNORED' } : c))
    );
    toast.info('New product ignored for now. Valid matched rows can still be imported.');
  };

  const handleRestoreCandidate = (groupKey: string) => {
    setParsedRows((prev) => applyResolvedProductToSalesRows(prev, groupKey, null, 'RESTORE'));
    setDiscoveredProducts((prev) =>
      prev.map((c) =>
        c.groupKey === groupKey
          ? evaluateDiscoveredProductStatus({ ...c, status: 'NEEDS_DETAILS' }, effectiveCatalog, shopId)
          : c
      )
    );
  };

  const executeCatalogCreation = async (candidatesToCreate: DiscoveredProductCandidate[]) => {
    if (!shopId) {
      toast.error('Active shop is not loaded yet.');
      return;
    }
    if (candidatesToCreate.length === 0) return;

    const keys = candidatesToCreate.map((c) => c.groupKey);
    setCreatingGroupKeys((prev) => new Set([...prev, ...keys]));
    if (candidatesToCreate.length > 1) {
      setIsBulkCreating(true);
    }

    try {
      const payloadItems = candidatesToCreate.map((c) => ({
        groupKey: c.groupKey,
        product: toCatalogProductPayload(c, shopId),
        openingStock: Math.max(0, Number(c.openingStock || 0)),
        allowSimilarCreate: c.allowSimilarCreateConfirmed
      }));

      const result = await ProductService.createDiscoveredProducts(payloadItems, {
        shopId,
        user: profile
          ? { uid: profile.uid, name: profile.name, email: profile.email }
          : undefined
      });

      const createdProductsList = result.created.map((c) => c.product);
      const nextCatalog = [...effectiveCatalog];
      for (const createdProd of createdProductsList) {
        if (!nextCatalog.some((p) => p.id === createdProd.id)) {
          nextCatalog.push(createdProd);
        }
      }

      if (createdProductsList.length > 0) {
        setRecentlyCreatedProducts((prev) => [...prev, ...createdProductsList]);
      }

      // Build set of ignored groups to preserve user's "Ignore for Now" choices
      const ignoredKeys = new Set<string>(
        discoveredProducts.filter((d) => d.status === 'IGNORED').map((d) => d.groupKey)
      );

      const createdByGroup = new Map<string, Product>(
        result.created.map((item) => [item.groupKey, item.product])
      );
      const conflictByGroup = new Map(
        result.duplicateConflicts.map((item) => [item.groupKey, item])
      );
      const failedByGroup = new Map(result.failed.map((item) => [item.groupKey, item.error]));

      // Relink parsed rows directly + refresh against updated catalog
      let newlyLinkedRowsCount = 0;
      setParsedRows((prevRows) => {
        let updatedRows = prevRows;
        createdByGroup.forEach((createdProd, groupKey) => {
          newlyLinkedRowsCount += updatedRows.filter(
            (r) => r.discoveryGroupKey === groupKey
          ).length;
          updatedRows = applyResolvedProductToSalesRows(
            updatedRows,
            groupKey,
            createdProd,
            'LINK'
          );
        });
        return refreshSalesRowsAgainstCatalog(
          updatedRows,
          nextCatalog,
          shopId,
          ignoredKeys
        );
      });

      setDiscoveredProducts((prev) =>
        prev.map((c) => {
          const createdProd = createdByGroup.get(c.groupKey);
          if (createdProd) {
            return {
              ...c,
              sku: createdProd.sku,
              name: createdProd.name,
              category: createdProd.category,
              unit: createdProd.uom,
              purchasePrice: createdProd.purchasePrice ?? c.purchasePrice,
              sellingPrice: createdProd.sellingPrice ?? createdProd.unitPrice,
              status: 'CREATED',
              linkedProductId: createdProd.id,
              lastError: undefined
            };
          }

          const conflict = conflictByGroup.get(c.groupKey);
          if (conflict) {
            return evaluateDiscoveredProductStatus(
              {
                ...c,
                lastError: conflict.reason
              },
              nextCatalog,
              shopId
            );
          }

          const errMsg = failedByGroup.get(c.groupKey);
          if (errMsg) {
            return {
              ...c,
              lastError: errMsg
            };
          }

          return evaluateDiscoveredProductStatus(c, nextCatalog, shopId);
        })
      );

      if (result.created.length > 0) {
        const affectedRowsCount = parsedRows.filter((r) =>
          createdByGroup.has(r.discoveryGroupKey || '')
        ).length;
        const msg = `Created ${result.created.length} ${result.created.length === 1 ? 'product' : 'products'} in catalog and linked ${affectedRowsCount} sales ${affectedRowsCount === 1 ? 'row' : 'rows'} automatically.`;
        setDiscoveryConfirmation(msg);
        toast.success(msg);
        setEditingCandidateKey(null);
      }

      if (result.duplicateConflicts.length > 0) {
        const firstConflict = result.duplicateConflicts[0];
        toast.warning(
          `Duplicate check blocked ${result.duplicateConflicts.length} item(s): ${firstConflict.reason}. Link to existing product instead.`
        );
        setEditingCandidateKey(firstConflict.groupKey);
      }

      if (result.failed.length > 0) {
        toast.error(result.failed[0].error);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to create discovered product(s).');
    } finally {
      setCreatingGroupKeys((prev) => {
        const next = new Set(prev);
        keys.forEach((k) => next.delete(k));
        return next;
      });
      setIsBulkCreating(false);
    }
  };

  const handleCreateSingleCandidate = async (candidate: DiscoveredProductCandidate) => {
    const evaluated = evaluateDiscoveredProductStatus(candidate, effectiveCatalog, shopId);
    const validation = validateDiscoveredProductDraft(evaluated, effectiveCatalog, shopId);

    // Update latest draft in state
    setDiscoveredProducts((prev) =>
      prev.map((c) => (c.groupKey === evaluated.groupKey ? evaluated : c))
    );

    if (!validation.isValid) {
      if (validation.duplicateMatches.length > 0) {
        toast.warning('Possible duplicate found. Review and link to the existing product or adjust details.');
      } else {
        toast.info(`Please enter required fields: ${validation.missingFields.join(', ')}`);
      }
      setEditingCandidateKey(evaluated.groupKey);
      return;
    }

    await executeCatalogCreation([evaluated]);
  };

  const handleCreateAllNewProducts = async () => {
    const actionable = discoveredProducts.filter(
      (c) =>
        c.status !== 'CREATED' &&
        c.status !== 'LINKED_EXISTING' &&
        c.status !== 'IGNORED'
    );

    if (actionable.length === 0) {
      toast.info('All new products have already been resolved.');
      return;
    }

    const readyItems: DiscoveredProductCandidate[] = [];
    const needsAttention: DiscoveredProductCandidate[] = [];

    for (const item of actionable) {
      const evaluated = evaluateDiscoveredProductStatus(item, effectiveCatalog, shopId);
      const validation = validateDiscoveredProductDraft(evaluated, effectiveCatalog, shopId);
      if (validation.isValid) {
        readyItems.push(evaluated);
      } else {
        needsAttention.push(evaluated);
      }
    }

    if (readyItems.length === 0 && needsAttention.length > 0) {
      const first = needsAttention[0];
      const msg =
        first.duplicateMatches.length > 0
          ? `Review duplicate check for "${first.name || first.sku}" before creating.`
          : `Complete required fields (${first.missingFields.join(', ')}) for "${first.name || first.sku}".`;
      toast.info(msg);
      setEditingCandidateKey(first.groupKey);
      return;
    }

    await executeCatalogCreation(readyItems);

    if (needsAttention.length > 0) {
      const nextItem = needsAttention[0];
      toast.info(
        `${needsAttention.length} remaining product(s) need details or duplicate review. Opening "${nextItem.name || nextItem.sku}".`
      );
      setEditingCandidateKey(nextItem.groupKey);
    }
  };

  const validRowsCount = parsedRows.filter(
    (r) => r.errors.length === 0 && r.matchedProduct !== null
  ).length;
  const invalidRowsCount = parsedRows.filter(
    (r) => r.errors.length > 0 || r.matchedProduct === null
  ).length;
  const pendingNewProductsCount = discoveredProducts.filter(
    (c) =>
      c.status !== 'CREATED' &&
      c.status !== 'LINKED_EXISTING' &&
      c.status !== 'IGNORED'
  ).length;

  const handleApplyImport = async () => {
    if (validRowsCount === 0) {
      toast.error('No valid rows available to import.');
      return;
    }

    setIsApplying(true);
    try {
      const fileHash =
        computedFileHash || (await SalesImportService.calculateFileHash(fileName + Date.now()));

      const dates = parsedRows.map((r) => r.saleDate).filter(Boolean).sort();
      const periodStart = dates[0] || new Date().toISOString();
      const periodEnd = dates[dates.length - 1] || new Date().toISOString();

      const ignoredKeys = new Set<string>(
        discoveredProducts.filter((d) => d.status === 'IGNORED').map((d) => d.groupKey)
      );
      const { rowErrors, failedRows, skippedRows } = buildImportRowErrors(parsedRows, ignoredKeys);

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
        failedRows,
        skippedRows,
        unmatchedRows: parsedRows.filter(
          (r) => r.matchStatus === 'UNMATCHED' || r.matchStatus === 'NEW_PRODUCT'
        ).length,
        duplicateRows: 0,
        rowErrors,
        status: 'PREVIEW',
        createdBy: profile?.uid || 'system',
        createdAt: new Date().toISOString()
      };

      const validRecords: SalesRecord[] = parsedRows
        .filter((r) => r.errors.length === 0 && r.matchedProduct !== null)
        .map((r) => {
          const resolvedUnitPrice =
            r.unitPrice > 0
              ? r.unitPrice
              : Number(r.matchedProduct!.sellingPrice ?? r.matchedProduct!.unitPrice ?? 0);
          const resolvedTotalAmount =
            r.totalAmount > 0
              ? r.totalAmount
              : Number((resolvedUnitPrice * r.quantity).toFixed(2));
          return {
            salesRecordId: '',
            shopId,
            importId: '',
            productId: r.matchedProduct!.id,
            productName: r.matchedProduct!.name,
            sku: r.matchedProduct!.sku,
            barcode: (r.matchedProduct as any).barcode || '',
            quantitySold: r.quantity,
            unit: r.matchedProduct!.uom || 'Each',
            unitSellingPrice: resolvedUnitPrice,
            totalSalesAmount: resolvedTotalAmount,
            saleDate: r.saleDate,
            sourceRowNumber: r.rowNumber,
            createdAt: new Date().toISOString(),
            createdBy: profile?.uid || 'system'
          };
        });

      await SalesImportService.applyImport(shopId, importPayload, validRecords, profile);
      toast.success(`Successfully imported ${validRecords.length} sales records! Reflected in Sales & Billing reports.`);
      setStep('history');
    } catch (err: any) {
      toast.error(err.message || 'Failed to apply import.');
    } finally {
      setIsApplying(false);
    }
  };

  const renderDiscoveryStatus = (candidate: DiscoveredProductCandidate) => {
    switch (candidate.status) {
      case 'CREATED':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            Created in Catalog
          </span>
        );
      case 'LINKED_EXISTING':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700">
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            Linked to Existing
          </span>
        );
      case 'IGNORED':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <EyeOff className="w-3.5 h-3.5 shrink-0" />
            Ignored
          </span>
        );
      case 'POSSIBLE_DUPLICATE':
        return (
          <div className="space-y-0.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              Possible Duplicate
            </span>
            <p className="text-[11px] text-amber-700/90">
              {candidate.duplicateMatches[0]?.label}
            </p>
          </div>
        );
      case 'NEEDS_DETAILS':
        return (
          <div className="space-y-0.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              New Product Detected
            </span>
            <p className="text-[11px] text-slate-500">
              Needs: {candidate.missingFields.join(', ')}
            </p>
          </div>
        );
      case 'READY':
      default:
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700">
            <PackagePlus className="w-3.5 h-3.5 shrink-0" />
            Ready to Create
          </span>
        );
    }
  };

  return (
    <div className="space-y-6 pb-12 font-sans">
      <NewProductDiscoveryModal
        open={Boolean(editingCandidate)}
        onOpenChange={(open) => {
          if (!open) setEditingCandidateKey(null);
        }}
        candidate={editingCandidate}
        existingProducts={effectiveCatalog}
        shopId={shopId}
        isSubmitting={Boolean(editingCandidate && creatingGroupKeys.has(editingCandidate.groupKey))}
        onSaveDraftOnly={handleSaveCandidateDraft}
        onCreateImmediately={async (updated) => {
          await executeCatalogCreation([updated]);
        }}
        onLinkToExisting={handleLinkCandidateToExisting}
      />

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-teal-600 rounded-xl flex items-center justify-center text-white shrink-0">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Sales Data Importer</h1>
            <p className="text-xs text-slate-500">
              Upload Excel or CSV sales reports, discover new products into your catalog, and ingest sales records.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setStep('upload')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              step === 'upload' || step === 'mapping' || step === 'preview'
                ? 'bg-teal-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            New Import
          </button>
          <button
            onClick={() => setStep('history')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              step === 'history'
                ? 'bg-teal-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Import History ({importsHistory.length})
          </button>
        </div>
      </div>

      {/* Step 1: Upload */}
      {step === 'upload' && (
        <div className="bg-white p-10 rounded-2xl border border-slate-200 shadow-xs text-center space-y-6 max-w-2xl mx-auto">
          <div className="w-16 h-16 bg-teal-50 text-teal-600 rounded-2xl mx-auto flex items-center justify-center border border-teal-100">
            <Upload className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <h2 className="text-xl font-bold text-slate-900">Upload POS / Sales Report</h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Supported formats: Excel (.xlsx, .xls) or CSV (.csv) up to 5MB and 1,000 rows. Include SKU or Product Name, quantity sold, and sale dates.
            </p>
          </div>

          <div className="pt-2">
            <label className="inline-flex items-center justify-center bg-teal-600 hover:bg-teal-700 text-white font-semibold rounded-xl h-11 px-7 cursor-pointer transition-colors gap-2 text-sm whitespace-nowrap">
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

          <div className="pt-5 border-t border-slate-100 flex items-center justify-center gap-6 text-xs text-slate-500">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-teal-600" />
              Tenant Isolated
            </span>
            <span aria-hidden="true">·</span>
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              SHA-256 Hash Guard
            </span>
          </div>
        </div>
      )}

      {/* Step 2: Column Mapping */}
      {step === 'mapping' && (
        <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-xs space-y-6 max-w-4xl mx-auto">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Column Mapping — {fileName}</h2>
              <p className="text-xs text-slate-500">
                Map required sales fields and optional catalog discovery columns.
              </p>
            </div>
            {sheetNames.length > 1 && (
              <div className="flex items-center gap-2">
                <Label className="text-xs font-semibold text-slate-700">Sheet:</Label>
                <select
                  value={selectedSheet}
                  onChange={(e) => handleSheetChange(e.target.value)}
                  className="h-9 bg-white border border-slate-200 rounded-lg text-xs font-medium px-2"
                >
                  {sheetNames.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">
                Primary Product Identifier (SKU / Name / Barcode) *
              </Label>
              <select
                value={mapping.productCol}
                onChange={(e) => setMapping({ ...mapping, productCol: e.target.value })}
                className="w-full h-10 bg-white border border-slate-200 rounded-lg font-medium px-3 text-sm text-slate-900"
              >
                <option value="">Select column...</option>
                {columns.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Quantity Sold *</Label>
              <select
                value={mapping.qtyCol}
                onChange={(e) => setMapping({ ...mapping, qtyCol: e.target.value })}
                className="w-full h-10 bg-white border border-slate-200 rounded-lg font-medium px-3 text-sm text-slate-900"
              >
                <option value="">Select column...</option>
                {columns.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Sale Date *</Label>
              <select
                value={mapping.dateCol}
                onChange={(e) => setMapping({ ...mapping, dateCol: e.target.value })}
                className="w-full h-10 bg-white border border-slate-200 rounded-lg font-medium px-3 text-sm text-slate-900"
              >
                <option value="">Select column...</option>
                {columns.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">
                Unit Selling Price (Optional)
              </Label>
              <select
                value={mapping.priceCol}
                onChange={(e) => setMapping({ ...mapping, priceCol: e.target.value })}
                className="w-full h-10 bg-white border border-slate-200 rounded-lg font-medium px-3 text-sm text-slate-900"
              >
                <option value="">None / Not mapped</option>
                {columns.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div>
              <h3 className="text-xs font-semibold text-slate-800">
                Optional Product Discovery Columns
              </h3>
              <p className="text-xs text-slate-500">
                If your sales report includes separate SKU, Name, Category, Unit, or Purchase Price columns, map them here to prefill new catalog items.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1">
                <Label className="text-xs text-slate-600">SKU Column</Label>
                <select
                  value={mapping.skuCol || ''}
                  onChange={(e) => setMapping({ ...mapping, skuCol: e.target.value })}
                  className="w-full h-9 bg-white border border-slate-200 rounded-lg px-2.5 text-xs text-slate-800"
                >
                  <option value="">None / Use primary</option>
                  {columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-slate-600">Product Name Column</Label>
                <select
                  value={mapping.productNameCol || ''}
                  onChange={(e) => setMapping({ ...mapping, productNameCol: e.target.value })}
                  className="w-full h-9 bg-white border border-slate-200 rounded-lg px-2.5 text-xs text-slate-800"
                >
                  <option value="">None / Use primary</option>
                  {columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-slate-600">Category Column</Label>
                <select
                  value={mapping.categoryCol || ''}
                  onChange={(e) => setMapping({ ...mapping, categoryCol: e.target.value })}
                  className="w-full h-9 bg-white border border-slate-200 rounded-lg px-2.5 text-xs text-slate-800"
                >
                  <option value="">None</option>
                  {columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-slate-600">Unit / UOM Column</Label>
                <select
                  value={mapping.unitCol || ''}
                  onChange={(e) => setMapping({ ...mapping, unitCol: e.target.value })}
                  className="w-full h-9 bg-white border border-slate-200 rounded-lg px-2.5 text-xs text-slate-800"
                >
                  <option value="">None</option>
                  {columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-slate-600">Purchase Price Column</Label>
                <select
                  value={mapping.purchasePriceCol || ''}
                  onChange={(e) => setMapping({ ...mapping, purchasePriceCol: e.target.value })}
                  className="w-full h-9 bg-white border border-slate-200 rounded-lg px-2.5 text-xs text-slate-800"
                >
                  <option value="">None</option>
                  {columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-slate-600">Barcode Column</Label>
                <select
                  value={mapping.barcodeCol || ''}
                  onChange={(e) => setMapping({ ...mapping, barcodeCol: e.target.value })}
                  className="w-full h-9 bg-white border border-slate-200 rounded-lg px-2.5 text-xs text-slate-800"
                >
                  <option value="">None</option>
                  {columns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="pt-5 border-t border-slate-100 flex items-center justify-between">
            <Button
              variant="outline"
              onClick={() => setStep('upload')}
              className="rounded-xl h-10 font-semibold whitespace-nowrap shrink-0"
            >
              Back
            </Button>
            <Button
              onClick={handleProcessPreview}
              className="bg-teal-600 hover:bg-teal-700 text-white font-semibold rounded-xl h-10 px-6 gap-2 whitespace-nowrap shrink-0"
            >
              Preview & Validate
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Step 3: Preview, Auto Product Discovery & Validation */}
      {step === 'preview' && (
        <div className="space-y-6">
          {/* Summary Metrics & Actions */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 w-full lg:w-auto">
              <div className="px-4 py-3 bg-slate-50 rounded-xl border border-slate-200">
                <p className="text-xs font-medium text-slate-600">Total Rows</p>
                <p className="text-xl font-bold text-slate-900 tabular-nums font-mono">
                  {parsedRows.length}
                </p>
              </div>
              <div className="px-4 py-3 bg-emerald-50 rounded-xl border border-emerald-200">
                <p className="text-xs font-medium text-emerald-700">Valid / Ready</p>
                <p className="text-xl font-bold text-emerald-800 tabular-nums font-mono">
                  {validRowsCount}
                </p>
              </div>
              <div className="px-4 py-3 bg-amber-50 rounded-xl border border-amber-200">
                <p className="text-xs font-medium text-amber-800">New Products Detected</p>
                <p className="text-xl font-bold text-amber-900 tabular-nums font-mono">
                  {pendingNewProductsCount}
                </p>
              </div>
              <div className="px-4 py-3 bg-red-50 rounded-xl border border-red-200">
                <p className="text-xs font-medium text-red-700">Errors / Unmatched</p>
                <p className="text-xl font-bold text-red-800 tabular-nums font-mono">
                  {invalidRowsCount}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Button
                variant="outline"
                onClick={() => setStep('mapping')}
                className="rounded-xl h-10 font-semibold whitespace-nowrap shrink-0"
              >
                Change Mapping
              </Button>
              {pendingNewProductsCount > 0 && (
                <Button
                  type="button"
                  disabled={isBulkCreating}
                  onClick={handleCreateAllNewProducts}
                  className="bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded-xl h-10 px-5 gap-2 whitespace-nowrap shrink-0"
                >
                  {isBulkCreating ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <PackagePlus className="w-4 h-4" />
                  )}
                  Create New Products & Continue
                </Button>
              )}
              <Button
                disabled={validRowsCount === 0 || isApplying}
                onClick={handleApplyImport}
                className="bg-teal-600 hover:bg-teal-700 text-white font-semibold rounded-xl h-10 px-6 gap-2 whitespace-nowrap shrink-0"
              >
                {isApplying ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                Apply & Import ({validRowsCount} rows)
              </Button>
            </div>
          </div>

          {discoveryConfirmation && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-medium text-emerald-900">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{discoveryConfirmation}</span>
              </div>
              <button
                type="button"
                onClick={() => setDiscoveryConfirmation(null)}
                className="text-xs font-semibold text-emerald-800 hover:underline whitespace-nowrap shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Dedicated Section: New Products Detected */}
          {discoveredProducts.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
              <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/70">
                <div>
                  <h2 className="text-base font-bold text-slate-900">New Products Detected</h2>
                  <p className="text-xs text-slate-500">
                    Unique products not found in your catalog · Opening stock defaults to 0 (sales quantity is never added as stock)
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    disabled={pendingNewProductsCount === 0 || isBulkCreating}
                    onClick={handleCreateAllNewProducts}
                    className="bg-teal-600 hover:bg-teal-700 text-white font-semibold rounded-lg h-9 px-4 text-xs gap-1.5 whitespace-nowrap shrink-0"
                  >
                    {isBulkCreating ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    Create All New Products
                  </Button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-slate-50">
                    <TableRow>
                      <TableHead className="font-semibold text-slate-700 text-xs">SKU</TableHead>
                      <TableHead className="font-semibold text-slate-700 text-xs">Product Name</TableHead>
                      <TableHead className="font-semibold text-slate-700 text-xs">Category</TableHead>
                      <TableHead className="font-semibold text-slate-700 text-xs">Unit</TableHead>
                      <TableHead className="font-semibold text-slate-700 text-xs text-right">Selling Price</TableHead>
                      <TableHead className="font-semibold text-slate-700 text-xs text-right">Sales Records</TableHead>
                      <TableHead className="font-semibold text-slate-700 text-xs text-right">Total Qty Sold</TableHead>
                      <TableHead className="font-semibold text-slate-700 text-xs">Creation Status</TableHead>
                      <TableHead className="font-semibold text-slate-700 text-xs text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {discoveredProducts.map((candidate) => {
                      const isCreating = creatingGroupKeys.has(candidate.groupKey);
                      const isResolved =
                        candidate.status === 'CREATED' ||
                        candidate.status === 'LINKED_EXISTING';
                      const isIgnored = candidate.status === 'IGNORED';

                      return (
                        <TableRow key={candidate.groupKey} className="hover:bg-slate-50/70">
                          <TableCell className="font-mono text-xs text-slate-800">
                            {candidate.sku ? (
                              candidate.sku
                            ) : (
                              <span className="text-amber-700 font-sans font-medium">Missing SKU</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs font-semibold text-slate-900">
                            {candidate.name ? (
                              candidate.name
                            ) : (
                              <span className="text-amber-700 font-medium">Missing Name</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs text-slate-700">
                            {candidate.category || (
                              <span className="text-slate-400">Select category</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs text-slate-700">
                            {candidate.unit || (
                              <span className="text-slate-400">Select unit</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs font-mono tabular-nums text-right text-slate-800">
                            {candidate.sellingPrice !== null && candidate.sellingPrice > 0
                              ? `₹${candidate.sellingPrice.toFixed(2)}`
                              : '—'}
                          </TableCell>
                          <TableCell className="text-xs font-mono tabular-nums text-right text-slate-700">
                            {candidate.salesRecordCount}
                          </TableCell>
                          <TableCell className="text-xs font-mono tabular-nums text-right font-semibold text-slate-900">
                            {candidate.totalQuantitySold}
                          </TableCell>
                          <TableCell>{renderDiscoveryStatus(candidate)}</TableCell>
                          <TableCell className="text-right">
                            {isResolved ? (
                              <span className="text-xs font-medium text-emerald-700">
                                Rows Linked
                              </span>
                            ) : isIgnored ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => handleRestoreCandidate(candidate.groupKey)}
                                className="h-8 text-xs font-medium gap-1 whitespace-nowrap"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Restore
                              </Button>
                            ) : (
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {candidate.duplicateMatches.length > 0 && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() =>
                                      handleLinkCandidateToExisting(
                                        candidate.groupKey,
                                        candidate.duplicateMatches[0].product
                                      )
                                    }
                                    className="h-8 text-xs font-semibold border-teal-300 text-teal-700 hover:bg-teal-50 gap-1 whitespace-nowrap"
                                  >
                                    <Link2 className="w-3.5 h-3.5" />
                                    Link Existing
                                  </Button>
                                )}
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={isCreating}
                                  onClick={() => handleCreateSingleCandidate(candidate)}
                                  className="h-8 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold gap-1 whitespace-nowrap"
                                >
                                  {isCreating ? (
                                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Plus className="w-3.5 h-3.5" />
                                  )}
                                  Create Product
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isCreating}
                                  onClick={() => setEditingCandidateKey(candidate.groupKey)}
                                  className="h-8 text-xs font-medium gap-1 whitespace-nowrap"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                  Edit Details
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  disabled={isCreating}
                                  onClick={() => handleIgnoreCandidate(candidate.groupKey)}
                                  className="h-8 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
                                >
                                  Ignore for Now
                                </Button>
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}

          {/* Sales Rows Preview Table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="px-6 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
              <h2 className="text-sm font-bold text-slate-900">Sales Rows Preview</h2>
              <span className="text-xs text-slate-500 tabular-nums">
                Showing {Math.min(50, parsedRows.length)} of {parsedRows.length} rows
              </span>
            </div>
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead className="font-semibold text-slate-700 text-xs">#</TableHead>
                  <TableHead className="font-semibold text-slate-700 text-xs">Source Identifier</TableHead>
                  <TableHead className="font-semibold text-slate-700 text-xs">Catalog Match Status</TableHead>
                  <TableHead className="font-semibold text-slate-700 text-xs text-right">Qty Sold</TableHead>
                  <TableHead className="font-semibold text-slate-700 text-xs">Sale Date</TableHead>
                  <TableHead className="font-semibold text-slate-700 text-xs">Validation / Errors</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {parsedRows.slice(0, 50).map((row) => (
                  <TableRow
                    key={row.rowNumber}
                    className={
                      row.matchStatus === 'NEW_PRODUCT'
                        ? 'bg-amber-50/35'
                        : row.errors.length > 0
                          ? 'bg-red-50/35'
                          : 'hover:bg-slate-50/60'
                    }
                  >
                    <TableCell className="font-mono text-xs text-slate-500 tabular-nums">
                      {row.rowNumber}
                    </TableCell>
                    <TableCell className="text-xs">
                      <p className="font-semibold text-slate-900">{row.productIdentifier || '—'}</p>
                      {(row.extractedSku || row.extractedName) &&
                        row.extractedSku !== row.productIdentifier && (
                          <p className="text-[11px] text-slate-500 font-mono">
                            {row.extractedSku ? `SKU: ${row.extractedSku}` : ''}
                            {row.extractedSku && row.extractedName ? ' · ' : ''}
                            {row.extractedName && row.extractedName !== row.productIdentifier
                              ? row.extractedName
                              : ''}
                          </p>
                        )}
                    </TableCell>
                    <TableCell>
                      {row.matchStatus === 'MATCHED' ? (
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                          <Check className="w-3.5 h-3.5 shrink-0" />
                          <span>{row.matchedProduct?.name}</span>
                          <span className="text-slate-400 font-mono font-normal">
                            ({row.matchedProduct?.sku})
                          </span>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-xs font-semibold ${
                              row.matchStatus === 'NEW_PRODUCT'
                                ? 'text-amber-700'
                                : 'text-red-700'
                            }`}
                          >
                            {row.matchStatus === 'NEW_PRODUCT'
                              ? 'New Product Detected'
                              : row.matchStatus}
                          </span>
                          {row.matchStatus === 'NEW_PRODUCT' && row.discoveryGroupKey && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setEditingCandidateKey(row.discoveryGroupKey)}
                              className="h-7 px-2.5 text-xs font-medium border-amber-300 text-amber-800 hover:bg-amber-50 whitespace-nowrap"
                            >
                              Create / Link
                            </Button>
                          )}
                          <select
                            value=""
                            onChange={(e) => handleManualProductMatch(row.rowNumber, e.target.value)}
                            className="h-8 bg-white border border-slate-200 rounded-lg text-xs font-medium px-2 text-slate-800"
                          >
                            <option value="">Link existing product...</option>
                            {effectiveCatalog.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} {p.sku ? `(${p.sku})` : ''}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="font-mono font-semibold text-xs text-slate-900 text-right tabular-nums">
                      {row.quantity}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-slate-600 tabular-nums">
                      {row.saleDate ? row.saleDate.substring(0, 10) : '—'}
                    </TableCell>
                    <TableCell>
                      {row.errors.length === 0 ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Valid
                        </span>
                      ) : row.matchStatus === 'NEW_PRODUCT' &&
                        row.errors.length === 1 &&
                        row.errors[0] === NEW_PRODUCT_PENDING_ERROR ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
                          <AlertTriangle className="w-3.5 h-3.5" /> New Product Detected
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-600">
                          <XCircle className="w-3.5 h-3.5 shrink-0" /> {row.errors.join(', ')}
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
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Sales Import History</h2>
              <p className="text-xs text-slate-500">
                Track sales uploads, imported vs failed/skipped rows, and inspect row-level errors.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate('/billing/reports')}
              className="rounded-xl h-9 text-xs font-semibold gap-1.5 whitespace-nowrap shrink-0"
            >
              View in Sales & Billing Reports
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </div>

          <SalesImportHistoryPanel
            imports={importsHistory}
            shopId={shopId}
            emptyMessage="No sales imports recorded yet. Upload your first sales report above."
          />
        </div>
      )}
    </div>
  );
}
