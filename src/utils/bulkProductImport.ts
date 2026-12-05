import * as XLSX from 'xlsx';
import { Product, Supplier } from '../types';
import { filterTenantScoped } from './inventory';
import { roundMoney } from './paymentUtils';
import { isSupplierActive, normalizeSupplierName } from '../services/reorderEngine';
import {
  inspectWorksheetBounds,
  MAX_SPREADSHEET_COLS,
  MAX_SPREADSHEET_ROWS,
  MAX_SPREADSHEET_SHEETS,
  sanitizeSpreadsheetCell
} from './spreadsheetSafety';

export const EXPECTED_TEMPLATE_HEADERS = [
  'Product Name',
  'SKU Code',
  'Barcode',
  'Brand',
  'Category',
  'Subcategory',
  'Unit',
  'Purchase Price',
  'Selling Price',
  'GST Rate',
  'HSN Code',
  'Opening Stock',
  'Minimum Stock',
  'Supplier Name',
  'Product Description'
] as const;

export const SAMPLE_TEMPLATE_ROWS: (string | number)[][] = [
  ['Amul Gold Milk 1L', 'DEMO-MILK-001', '8901262010011', 'Amul', 'Dairy Products', 'Milk', 'packet', 58, 64, 5, '0401', 50, 10, 'Amul Distributor', 'Fresh pasteurized full cream milk'],
  ['Amul Butter 500g', 'DEMO-BUTTER-002', '8901262020022', 'Amul', 'Dairy Products', 'Butter', 'packet', 260, 280, 12, '0405', 25, 5, 'Amul Distributor', 'Delicious table butter'],
  ['Aashirvaad Atta 5kg', 'DEMO-ATTA-003', '8901030542101', 'Aashirvaad', 'Grocery', 'Flour', 'packet', 220, 245, 0, '1101', 40, 10, 'ITC Ltd', 'Choice chapati atta 5kg pack'],
  ['Tata Salt 1kg', 'DEMO-SALT-004', '8901440012304', 'Tata', 'Grocery', 'Salt', 'packet', 24, 28, 0, '2501', 100, 20, 'Tata Consumer', 'Vacuum evaporated iodised salt'],
  ['Maggi Noodles 70g', 'DEMO-MAGGI-005', '8901058853205', 'Nestle', 'Snacks', 'Noodles', 'packet', 12, 14, 18, '1902', 150, 30, 'Nestle India', '2-minute instant masala noodles']
];

export type CanonicalImportField =
  | 'productName'
  | 'skuCode'
  | 'barcode'
  | 'brand'
  | 'category'
  | 'subcategory'
  | 'unit'
  | 'purchasePrice'
  | 'sellingPrice'
  | 'gstRate'
  | 'hsnCode'
  | 'openingStock'
  | 'minimumStock'
  | 'supplierName'
  | 'productDescription';

const HEADER_ALIAS_MAP: Record<string, CanonicalImportField> = {
  'product name': 'productName',
  'productname': 'productName',
  'name': 'productName',
  'item name': 'productName',
  'material name': 'productName',
  'sku code': 'skuCode',
  'skucode': 'skuCode',
  'sku': 'skuCode',
  'material code': 'skuCode',
  'item code': 'skuCode',
  'barcode': 'barcode',
  'bar code': 'barcode',
  'ean': 'barcode',
  'upc': 'barcode',
  'barcode / ean': 'barcode',
  'brand': 'brand',
  'manufacturer': 'brand',
  'category': 'category',
  'subcategory': 'subcategory',
  'sub category': 'subcategory',
  'sub-category': 'subcategory',
  'unit': 'unit',
  'uom': 'unit',
  'unit of measure': 'unit',
  'purchase price': 'purchasePrice',
  'purchaseprice': 'purchasePrice',
  'cost price': 'purchasePrice',
  'buying price': 'purchasePrice',
  'unit cost': 'purchasePrice',
  'selling price': 'sellingPrice',
  'sellingprice': 'sellingPrice',
  'mrp': 'sellingPrice',
  'sale price': 'sellingPrice',
  'unit price': 'sellingPrice',
  'price': 'sellingPrice',
  'gst rate': 'gstRate',
  'gstrate': 'gstRate',
  'gst': 'gstRate',
  'gst %': 'gstRate',
  'gst percent': 'gstRate',
  'tax rate': 'gstRate',
  'hsn code': 'hsnCode',
  'hsncode': 'hsnCode',
  'hsn': 'hsnCode',
  'hsn/sac': 'hsnCode',
  'opening stock': 'openingStock',
  'openingstock': 'openingStock',
  'initial stock': 'openingStock',
  'current stock': 'openingStock',
  'stock': 'openingStock',
  'minimum stock': 'minimumStock',
  'minimumstock': 'minimumStock',
  'minimum stock alert': 'minimumStock',
  'min stock': 'minimumStock',
  'min stock level': 'minimumStock',
  'reorder level': 'minimumStock',
  'supplier name': 'supplierName',
  'suppliername': 'supplierName',
  'supplier': 'supplierName',
  'vendor name': 'supplierName',
  'vendor': 'supplierName',
  'product description': 'productDescription',
  'productdescription': 'productDescription',
  'description': 'productDescription',
  'notes': 'productDescription'
};

const INSTRUCTION_SHEET_NAMES = new Set([
  'read me',
  'readme',
  'read_me',
  'read-me',
  'instructions',
  'instruction',
  'guide',
  'notes',
  'help',
  'about',
  'info'
]);

const PREFERRED_DATA_SHEET_NAMES = [
  'template',
  'products',
  'catalog',
  'materials',
  'items',
  'data',
  'sheet1'
];

export interface BulkImportRowError {
  row: number;
  productName: string;
  sku: string;
  errors: string[];
}

export interface ParsedProductImportRow {
  rowNumber: number;
  product: Omit<Product, 'id'> & { shopId: string };
  openingStock: number;
  supplierMatchStatus: 'NONE' | 'MATCHED' | 'UNMATCHED';
  rawSupplierName: string;
}

export interface BulkProductImportValidationResult {
  sheetName: string;
  headerRowNumber: number;
  totalDataRows: number;
  skippedBlankRows: number;
  validRows: ParsedProductImportRow[];
  rowErrors: BulkImportRowError[];
  unmatchedSuppliers: Array<{ supplierName: string; rowNumbers: number[] }>;
  schemaError?: string;
}

function normalizeHeaderCell(val: unknown): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .replace(/[_*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeTextCell(val: unknown): string {
  return String(val ?? '').trim();
}

function isRowCompletelyEmpty(row: unknown[]): boolean {
  if (!Array.isArray(row) || row.length === 0) return true;
  return row.every(cell => normalizeTextCell(cell) === '');
}

function detectHeaderRowInRows2D(rows2D: unknown[][]): {
  headerRowIndex: number;
  colIndexByField: Partial<Record<CanonicalImportField, number>>;
  matchedFieldCount: number;
} | null {
  const maxScan = Math.min(rows2D.length, 20);
  let bestMatch: {
    headerRowIndex: number;
    colIndexByField: Partial<Record<CanonicalImportField, number>>;
    matchedFieldCount: number;
  } | null = null;

  for (let r = 0; r < maxScan; r++) {
    const row = rows2D[r];
    if (!Array.isArray(row) || isRowCompletelyEmpty(row)) continue;

    const colIndexByField: Partial<Record<CanonicalImportField, number>> = {};
    for (let c = 0; c < row.length; c++) {
      const normalized = normalizeHeaderCell(row[c]);
      if (!normalized) continue;
      const mapped = HEADER_ALIAS_MAP[normalized];
      if (mapped && colIndexByField[mapped] === undefined) {
        colIndexByField[mapped] = c;
      }
    }

    const matchedFieldCount = Object.keys(colIndexByField).length;
    const hasCoreColumn =
      colIndexByField.productName !== undefined ||
      colIndexByField.skuCode !== undefined;

    if (matchedFieldCount >= 3 && hasCoreColumn) {
      if (!bestMatch || matchedFieldCount > bestMatch.matchedFieldCount) {
        bestMatch = { headerRowIndex: r, colIndexByField, matchedFieldCount };
      }
    }
  }

  return bestMatch;
}

export function selectProductImportSheet(wb: XLSX.WorkBook): {
  sheetName: string;
  rows2D: unknown[][];
  headerMatch: {
    headerRowIndex: number;
    colIndexByField: Partial<Record<CanonicalImportField, number>>;
    matchedFieldCount: number;
  } | null;
  boundsError?: string;
} {
  const sheetNames = wb.SheetNames || [];
  if (sheetNames.length === 0) {
    return { sheetName: '', rows2D: [], headerMatch: null };
  }
  if (sheetNames.length > MAX_SPREADSHEET_SHEETS) {
    return {
      sheetName: sheetNames[0],
      rows2D: [],
      headerMatch: null,
      boundsError: `Workbook contains ${sheetNames.length} worksheets, exceeding the maximum allowed ${MAX_SPREADSHEET_SHEETS}.`
    };
  }

  const normalizedName = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');
  const isInstructionSheet = (name: string) => INSTRUCTION_SHEET_NAMES.has(normalizedName(name));

  // Build candidate priority order:
  // 1. Exact preferred names (Template, Products, Catalog, ...)
  // 2. Any other non-instruction sheets
  // 3. Instruction sheets only as absolute last resort if workbook has nothing else
  const orderedNames: string[] = [];
  for (const preferred of PREFERRED_DATA_SHEET_NAMES) {
    const match = sheetNames.find(s => normalizedName(s) === preferred);
    if (match && !orderedNames.includes(match)) {
      orderedNames.push(match);
    }
  }
  for (const s of sheetNames) {
    if (!isInstructionSheet(s) && !orderedNames.includes(s)) {
      orderedNames.push(s);
    }
  }
  for (const s of sheetNames) {
    if (!orderedNames.includes(s)) {
      orderedNames.push(s);
    }
  }

  let firstNonInstructionCandidate: {
    sheetName: string;
    rows2D: unknown[][];
    headerMatch: null;
  } | null = null;

  for (const name of orderedNames) {
    const ws = wb.Sheets[name];
    if (!ws) continue;
    const bounds = inspectWorksheetBounds(ws, name, {
      maxRows: MAX_SPREADSHEET_ROWS + 25,
      maxCols: MAX_SPREADSHEET_COLS
    });
    if ('error' in bounds) {
      return {
        sheetName: name,
        rows2D: [],
        headerMatch: null,
        boundsError: bounds.error
      };
    }

    const rawRows2D = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      blankrows: true
    });
    const rows2D = rawRows2D.map(row =>
      Array.isArray(row) ? row.map(cell => sanitizeSpreadsheetCell(cell)) : []
    );
    const headerMatch = detectHeaderRowInRows2D(rows2D);
    if (headerMatch) {
      return { sheetName: name, rows2D, headerMatch };
    }
    if (!isInstructionSheet(name) && !firstNonInstructionCandidate) {
      firstNonInstructionCandidate = { sheetName: name, rows2D, headerMatch: null };
    }
  }

  if (firstNonInstructionCandidate) {
    return firstNonInstructionCandidate;
  }

  const fallbackName = orderedNames[0];
  const fallbackWs = wb.Sheets[fallbackName];
  if (fallbackWs) {
    const bounds = inspectWorksheetBounds(fallbackWs, fallbackName, {
      maxRows: MAX_SPREADSHEET_ROWS + 25,
      maxCols: MAX_SPREADSHEET_COLS
    });
    if ('error' in bounds) {
      return {
        sheetName: fallbackName,
        rows2D: [],
        headerMatch: null,
        boundsError: bounds.error
      };
    }
  }
  const fallbackRows2D = fallbackWs
    ? XLSX.utils
        .sheet_to_json<unknown[]>(fallbackWs, { header: 1, defval: '', blankrows: true })
        .map(row => (Array.isArray(row) ? row.map(cell => sanitizeSpreadsheetCell(cell)) : []))
    : [];
  return {
    sheetName: fallbackName,
    rows2D: fallbackRows2D,
    headerMatch: null
  };
}

export function parseStrictNonNegativeNumber(
  raw: unknown,
  fieldLabel: string,
  options?: { allowPercentSuffix?: boolean; maxValue?: number }
): { provided: boolean; value: number | null; error?: string } {
  if (raw === undefined || raw === null) {
    return { provided: false, value: null };
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return { provided: true, value: null, error: `${fieldLabel} must be a valid number` };
    }
    if (raw < 0) {
      return { provided: true, value: null, error: `${fieldLabel} cannot be negative` };
    }
    if (options?.maxValue !== undefined && raw > options.maxValue) {
      return { provided: true, value: null, error: `${fieldLabel} cannot exceed ${options.maxValue}` };
    }
    return { provided: true, value: raw };
  }

  let text = String(raw).trim();
  if (!text) {
    return { provided: false, value: null };
  }

  // Strip Indian/US currency symbols, commas, spaces, and optional % suffix
  text = text.replace(/[₹$,]/g, '').trim();
  if (options?.allowPercentSuffix) {
    text = text.replace(/%$/, '').trim();
  }

  if (!text || !/^[+-]?(\d+\.?\d*|\.\d+)$/.test(text)) {
    return { provided: true, value: null, error: `${fieldLabel} ("${String(raw).trim()}") is not a valid number` };
  }

  const num = Number(text);
  if (!Number.isFinite(num)) {
    return { provided: true, value: null, error: `${fieldLabel} must be a finite number` };
  }
  if (num < 0) {
    return { provided: true, value: null, error: `${fieldLabel} cannot be negative` };
  }
  if (options?.maxValue !== undefined && num > options.maxValue) {
    return { provided: true, value: null, error: `${fieldLabel} cannot exceed ${options.maxValue}` };
  }
  return { provided: true, value: num };
}

function generateDeterministicSku(name: string, rowNumber: number, takenSkus: Set<string>): string {
  const letters = name
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4)
    .padEnd(3, 'X');
  let attempt = 0;
  while (true) {
    const suffix = attempt === 0 ? `R${String(rowNumber).padStart(3, '0')}` : `R${String(rowNumber).padStart(3, '0')}_${attempt}`;
    const candidate = `AUTO-${letters}-${suffix}`;
    if (!takenSkus.has(candidate.toLowerCase())) {
      return candidate;
    }
    attempt++;
  }
}

function getSupplierId(supplier: Partial<Supplier>): string {
  return String(supplier.supplierId || (supplier as any).id || '').trim();
}

export function parseAndValidateProductWorkbook(
  wb: XLSX.WorkBook,
  options: {
    shopId: string;
    existingProducts: Product[];
    suppliers?: Supplier[];
    maxRows?: number;
  }
): BulkProductImportValidationResult {
  const cleanShopId = String(options.shopId || '').trim();
  const maxRows = options.maxRows ?? 1000;

  if (!cleanShopId) {
    return {
      sheetName: '',
      headerRowNumber: 0,
      totalDataRows: 0,
      skippedBlankRows: 0,
      validRows: [],
      rowErrors: [],
      unmatchedSuppliers: [],
      schemaError: 'Active shop ID is missing. Please sign in and select a shop before importing.'
    };
  }

  const selection = selectProductImportSheet(wb);
  if (selection.boundsError) {
    return {
      sheetName: selection.sheetName,
      headerRowNumber: 0,
      totalDataRows: 0,
      skippedBlankRows: 0,
      validRows: [],
      rowErrors: [],
      unmatchedSuppliers: [],
      schemaError: selection.boundsError
    };
  }
  if (!selection.sheetName) {
    return {
      sheetName: '',
      headerRowNumber: 0,
      totalDataRows: 0,
      skippedBlankRows: 0,
      validRows: [],
      rowErrors: [],
      unmatchedSuppliers: [],
      schemaError: 'The uploaded workbook contains no worksheets.'
    };
  }

  if (!selection.headerMatch) {
    return {
      sheetName: selection.sheetName,
      headerRowNumber: 0,
      totalDataRows: 0,
      skippedBlankRows: 0,
      validRows: [],
      rowErrors: [],
      unmatchedSuppliers: [],
      schemaError: `Could not locate valid product column headers in sheet "${selection.sheetName}". Expected columns such as: ${EXPECTED_TEMPLATE_HEADERS.slice(0, 7).join(', ')}.`
    };
  }

  const { headerRowIndex, colIndexByField } = selection.headerMatch;
  const headerRowNumber = headerRowIndex + 1;

  // Verify mandatory header columns exist
  const missingHeaders: string[] = [];
  if (colIndexByField.productName === undefined) missingHeaders.push('Product Name');
  if (colIndexByField.category === undefined) missingHeaders.push('Category');
  if (colIndexByField.unit === undefined) missingHeaders.push('Unit');
  if (missingHeaders.length > 0) {
    return {
      sheetName: selection.sheetName,
      headerRowNumber,
      totalDataRows: 0,
      skippedBlankRows: 0,
      validRows: [],
      rowErrors: [],
      unmatchedSuppliers: [],
      schemaError: `Missing required column header(s) in "${selection.sheetName}" (row ${headerRowNumber}): ${missingHeaders.join(', ')}.`
    };
  }

  // Filter existing products & suppliers strictly to this shopId
  const scopedExistingProducts = filterTenantScoped(options.existingProducts as any[], cleanShopId) as Product[];
  const existingNames = new Set(
    scopedExistingProducts.map(p => (p.name || '').trim().toLowerCase()).filter(Boolean)
  );
  const existingSkus = new Set(
    scopedExistingProducts.map(p => (p.sku || '').trim().toLowerCase()).filter(Boolean)
  );
  const existingBarcodes = new Set(
    scopedExistingProducts.map(p => (p.barcode || '').trim().toLowerCase()).filter(Boolean)
  );

  const activeSuppliers = (filterTenantScoped((options.suppliers || []) as any[], cleanShopId) as Supplier[])
    .filter(isSupplierActive);
  const supplierByNormName = new Map<string, Supplier>();
  for (const sup of activeSuppliers) {
    const norm = normalizeSupplierName(sup.supplierName);
    if (norm && !supplierByNormName.has(norm)) {
      supplierByNormName.set(norm, sup);
    }
  }

  const seenNamesInFile = new Map<string, number>();
  const seenSkusInFile = new Map<string, number>();
  const seenBarcodesInFile = new Map<string, number>();
  const takenSkus = new Set<string>(existingSkus);

  const validRows: ParsedProductImportRow[] = [];
  const rowErrors: BulkImportRowError[] = [];
  const unmatchedSupplierRowsMap = new Map<string, number[]>();
  let skippedBlankRows = 0;
  let totalDataRows = 0;

  const getCell = (row: unknown[], field: CanonicalImportField): unknown => {
    const idx = colIndexByField[field];
    return idx === undefined ? '' : row[idx];
  };

  for (let i = headerRowIndex + 1; i < selection.rows2D.length; i++) {
    const row = selection.rows2D[i];
    if (isRowCompletelyEmpty(row)) {
      skippedBlankRows++;
      continue;
    }

    totalDataRows++;
    const excelRowNumber = i + 1;

    if (totalDataRows > maxRows) {
      return {
        sheetName: selection.sheetName,
        headerRowNumber,
        totalDataRows,
        skippedBlankRows,
        validRows: [],
        rowErrors: [],
        unmatchedSuppliers: [],
        schemaError: `File exceeds the maximum limit of ${maxRows} rows.`
      };
    }

    const errors: string[] = [];

    const name = normalizeTextCell(getCell(row, 'productName'));
    const rawSku = normalizeTextCell(getCell(row, 'skuCode'));
    const barcode = normalizeTextCell(getCell(row, 'barcode'));
    const brand = normalizeTextCell(getCell(row, 'brand'));
    const category = normalizeTextCell(getCell(row, 'category'));
    const subcategory = normalizeTextCell(getCell(row, 'subcategory'));
    const unit = normalizeTextCell(getCell(row, 'unit'));
    const hsnCode = normalizeTextCell(getCell(row, 'hsnCode'));
    const rawSupplierName = normalizeTextCell(getCell(row, 'supplierName'));
    const description = normalizeTextCell(getCell(row, 'productDescription'));

    if (!name) errors.push('Product Name is required');
    if (!category) errors.push('Category is required');
    if (!unit) errors.push('Unit is required');

    // Duplicate checks against existing shop catalog
    const normName = name.toLowerCase();
    if (name) {
      if (existingNames.has(normName)) {
        errors.push(`Duplicate Product Name: "${name}" already exists in catalog`);
      } else if (seenNamesInFile.has(normName)) {
        errors.push(`Duplicate Product Name in file: "${name}" already appeared at Excel row #${seenNamesInFile.get(normName)}`);
      } else {
        seenNamesInFile.set(normName, excelRowNumber);
      }
    }

    if (rawSku) {
      const normSku = rawSku.toLowerCase();
      if (existingSkus.has(normSku)) {
        errors.push(`Duplicate SKU Code: "${rawSku}" already exists in catalog`);
      } else if (seenSkusInFile.has(normSku)) {
        errors.push(`Duplicate SKU Code in file: "${rawSku}" already appeared at Excel row #${seenSkusInFile.get(normSku)}`);
      } else {
        seenSkusInFile.set(normSku, excelRowNumber);
        takenSkus.add(normSku);
      }
    }

    if (barcode) {
      const normBarcode = barcode.toLowerCase();
      if (existingBarcodes.has(normBarcode)) {
        errors.push(`Duplicate Barcode: "${barcode}" already exists in catalog`);
      } else if (seenBarcodesInFile.has(normBarcode)) {
        errors.push(`Duplicate Barcode in file: "${barcode}" already appeared at Excel row #${seenBarcodesInFile.get(normBarcode)}`);
      } else {
        seenBarcodesInFile.set(normBarcode, excelRowNumber);
      }
    }

    // Numeric field validation (strict, preserves explicit 0!)
    const parsedPurchase = parseStrictNonNegativeNumber(getCell(row, 'purchasePrice'), 'Purchase Price');
    if (parsedPurchase.error) errors.push(parsedPurchase.error);

    const parsedSelling = parseStrictNonNegativeNumber(getCell(row, 'sellingPrice'), 'Selling Price');
    if (parsedSelling.error) errors.push(parsedSelling.error);

    const parsedGst = parseStrictNonNegativeNumber(getCell(row, 'gstRate'), 'GST Rate', {
      allowPercentSuffix: true,
      maxValue: 100
    });
    if (parsedGst.error) errors.push(parsedGst.error);

    const parsedOpeningStock = parseStrictNonNegativeNumber(getCell(row, 'openingStock'), 'Opening Stock');
    if (parsedOpeningStock.error) errors.push(parsedOpeningStock.error);

    const parsedMinStock = parseStrictNonNegativeNumber(getCell(row, 'minimumStock'), 'Minimum Stock');
    if (parsedMinStock.error) errors.push(parsedMinStock.error);

    if (errors.length > 0) {
      rowErrors.push({
        row: excelRowNumber,
        productName: name || '(Blank)',
        sku: rawSku,
        errors
      });
      continue;
    }

    const purchasePrice = parsedPurchase.provided && parsedPurchase.value !== null ? roundMoney(parsedPurchase.value) : 0;
    const sellingPrice =
      parsedSelling.provided && parsedSelling.value !== null
        ? roundMoney(parsedSelling.value)
        : (purchasePrice > 0 ? roundMoney(purchasePrice * 1.15) : 0);
    const gstPercent = parsedGst.provided && parsedGst.value !== null ? parsedGst.value : 0;
    const openingStock = parsedOpeningStock.provided && parsedOpeningStock.value !== null ? parsedOpeningStock.value : 0;
    const minStockLevel = parsedMinStock.provided && parsedMinStock.value !== null ? parsedMinStock.value : 10;

    const finalSku = rawSku || generateDeterministicSku(name, excelRowNumber, takenSkus);
    takenSkus.add(finalSku.toLowerCase());

    // Match supplier safely against active shop suppliers (never silently create broken/duplicate suppliers)
    let matchedSupplierId: string | undefined;
    let resolvedSupplierName = rawSupplierName;
    let supplierMatchStatus: 'NONE' | 'MATCHED' | 'UNMATCHED' = 'NONE';

    if (rawSupplierName) {
      const matched = supplierByNormName.get(normalizeSupplierName(rawSupplierName));
      if (matched) {
        matchedSupplierId = getSupplierId(matched) || undefined;
        resolvedSupplierName = matched.supplierName || rawSupplierName;
        supplierMatchStatus = 'MATCHED';
      } else {
        supplierMatchStatus = 'UNMATCHED';
        const key = rawSupplierName;
        const list = unmatchedSupplierRowsMap.get(key) || [];
        list.push(excelRowNumber);
        unmatchedSupplierRowsMap.set(key, list);
      }
    }

    validRows.push({
      rowNumber: excelRowNumber,
      openingStock,
      supplierMatchStatus,
      rawSupplierName,
      product: {
        shopId: cleanShopId,
        name,
        sku: finalSku,
        barcode,
        brand,
        category,
        subcategory: subcategory || 'General',
        uom: unit,
        purchasePrice,
        sellingPrice,
        unitPrice: sellingPrice > 0 ? sellingPrice : purchasePrice,
        gstPercent,
        hsnCode,
        minStockLevel,
        reorderLevel: minStockLevel,
        openingStock,
        ...(matchedSupplierId
          ? { supplierId: matchedSupplierId, preferredSupplierId: matchedSupplierId }
          : {}),
        ...(resolvedSupplierName ? { supplierName: resolvedSupplierName } : {}),
        description,
        status: 'ACTIVE',
        isActive: true
      }
    });
  }

  const unmatchedSuppliers = Array.from(unmatchedSupplierRowsMap.entries()).map(([supplierName, rowNumbers]) => ({
    supplierName,
    rowNumbers
  }));

  return {
    sheetName: selection.sheetName,
    headerRowNumber,
    totalDataRows,
    skippedBlankRows,
    validRows,
    rowErrors,
    unmatchedSuppliers
  };
}

export function planProductImportBatches<T extends { openingStock: number }>(
  rows: T[],
  maxOpsPerBatch = 400
): T[][] {
  const safeMaxOps = Math.max(10, Math.min(450, maxOpsPerBatch));
  const batches: T[][] = [];
  let currentBatch: T[] = [];
  let currentOps = 0;

  for (const row of rows) {
    // 1 write for product + (2 writes for canonical stock + opening movement if openingStock > 0)
    const rowOps = row.openingStock > 0 ? 3 : 1;
    if (currentBatch.length > 0 && currentOps + rowOps > safeMaxOps) {
      batches.push(currentBatch);
      currentBatch = [];
      currentOps = 0;
    }
    currentBatch.push(row);
    currentOps += rowOps;
  }

  if (currentBatch.length > 0) {
    batches.push(currentBatch);
  }

  return batches;
}

export function buildSampleTemplateWorkbook(): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const templateWs = XLSX.utils.aoa_to_sheet([[...EXPECTED_TEMPLATE_HEADERS], ...SAMPLE_TEMPLATE_ROWS]);
  XLSX.utils.book_append_sheet(wb, templateWs, 'Template');

  const readmeRows = [
    ['KiranaReorderAgent — Bulk Material / Product Import Guide'],
    [''],
    ['Worksheet', 'Purpose'],
    ['Template', 'Enter all products/materials to import here. Do not rename the column headers.'],
    ['Read Me', 'Instructions only (automatically skipped during import).'],
    [''],
    ['Required Columns', 'Product Name, Category, Unit'],
    ['Optional Columns', 'SKU Code, Barcode, Brand, Subcategory, Purchase Price, Selling Price, GST Rate, HSN Code, Opening Stock, Minimum Stock, Supplier Name, Product Description'],
    ['Notes', 'Duplicate Product Name, SKU Code, or Barcode values in the same shop are rejected cleanly without overwriting existing products. Opening Stock > 0 initializes main store physical stock atomically.']
  ];
  const readmeWs = XLSX.utils.aoa_to_sheet(readmeRows);
  XLSX.utils.book_append_sheet(wb, readmeWs, 'Read Me');

  return wb;
}
