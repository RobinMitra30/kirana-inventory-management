import { Product } from '../types.js';
import { filterTenantScoped } from './inventory.js';

export type SalesRowMatchStatus =
  | 'MATCHED'
  | 'NEW_PRODUCT'
  | 'UNMATCHED'
  | 'AMBIGUOUS';

export type DiscoveredProductCreationStatus =
  | 'NEEDS_DETAILS'
  | 'READY'
  | 'POSSIBLE_DUPLICATE'
  | 'CREATED'
  | 'LINKED_EXISTING'
  | 'IGNORED';

export interface SalesColumnMapping {
  productCol: string;
  qtyCol: string;
  dateCol: string;
  priceCol: string;
  amountCol: string;
  skuCol?: string;
  productNameCol?: string;
  categoryCol?: string;
  unitCol?: string;
  purchasePriceCol?: string;
  barcodeCol?: string;
}

export interface ParsedSalesImportRow {
  rowNumber: number;
  source: Record<string, any>;
  productIdentifier: string;
  extractedSku: string;
  extractedName: string;
  extractedCategory: string;
  extractedUnit: string;
  extractedBarcode: string;
  extractedPurchasePrice: number | null;
  matchedProduct: Product | null;
  matchStatus: SalesRowMatchStatus;
  discoveryGroupKey: string | null;
  quantity: number;
  saleDate: string;
  unitPrice: number;
  totalAmount: number;
  errors: string[];
}

export interface DuplicateProductMatch {
  product: Product;
  reason: 'SKU_EXACT' | 'NAME_EXACT' | 'BARCODE_EXACT' | 'NAME_SIMILAR';
  label: string;
  isHardBlock: boolean;
}

export interface DiscoveredProductCandidate {
  groupKey: string;
  sku: string;
  sourceSkuPreserved: boolean;
  name: string;
  category: string;
  subcategory: string;
  unit: string;
  barcode: string;
  brand: string;
  description: string;
  purchasePrice: number | null;
  sellingPrice: number | null;
  openingStock: number;
  minStockLevel: number;
  salesRowNumbers: number[];
  salesRecordCount: number;
  totalQuantitySold: number;
  status: DiscoveredProductCreationStatus;
  missingFields: string[];
  duplicateMatches: DuplicateProductMatch[];
  allowSimilarCreateConfirmed: boolean;
  linkedProductId: string | null;
  lastError?: string;
}

export interface DiscoveredProductValidationResult {
  isValid: boolean;
  missingFields: string[];
  errors: string[];
  duplicateMatches: DuplicateProductMatch[];
  hasHardDuplicate: boolean;
}

export const CATALOG_MISSING_ERROR = 'Product not found in catalog';
export const NEW_PRODUCT_PENDING_ERROR = 'New product detected — create or link product before importing';
export const AMBIGUOUS_MATCH_ERROR_PREFIX = 'Ambiguous product';

export function normalizeSku(value?: string | null): string {
  return String(value || '')
    .trim()
    .replace(/\s+/g, '')
    .toLowerCase();
}

export function normalizeProductName(value?: string | null): string {
  return String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function normalizeCompactProductName(value?: string | null): string {
  return normalizeProductName(value).replace(/[^a-z0-9]/g, '');
}

export function looksLikeSkuCode(value?: string | null): boolean {
  const trimmed = String(value || '').trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  if (trimmed.length < 3 || trimmed.length > 40) return false;
  return /[0-9]/.test(trimmed) || /[-_]/.test(trimmed);
}

export function generateCandidateSku(name?: string): string {
  const cleaned = String(name || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 12);
  const suffix = Math.random().toString(36).substring(2, 6).toUpperCase();
  return cleaned ? `${cleaned}-${suffix}` : `SKU-${Date.now().toString().slice(-6)}-${suffix}`;
}

export function parseOptionalPositiveOrZeroPrice(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const str = String(raw).trim();
  if (!str) return null;
  const cleaned = str.replace(/[₹,\s]/g, '');
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

function getTokenSimilarity(a: string, b: string): number {
  const tokensA = new Set(
    normalizeProductName(a)
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2)
  );
  const tokensB = new Set(
    normalizeProductName(b)
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2)
  );
  if (tokensA.size < 2 || tokensB.size < 2) return 0;

  let intersection = 0;
  tokensA.forEach((t) => {
    if (tokensB.has(t)) intersection++;
  });
  const union = tokensA.size + tokensB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function findPossibleProductDuplicates(
  candidate: { sku?: string; name?: string; barcode?: string },
  existingProducts: Product[],
  shopId?: string
): DuplicateProductMatch[] {
  const scoped = filterTenantScoped(existingProducts as any[], shopId) as Product[];
  const normSku = normalizeSku(candidate.sku);
  const normName = normalizeProductName(candidate.name);
  const compactName = normalizeCompactProductName(candidate.name);
  const normBarcode = normalizeSku(candidate.barcode);

  const matches: DuplicateProductMatch[] = [];
  const seenIds = new Set<string>();

  for (const prod of scoped) {
    const prodSku = normalizeSku(prod.sku);
    const prodName = normalizeProductName(prod.name);
    const prodCompactName = normalizeCompactProductName(prod.name);
    const prodBarcode = normalizeSku(prod.barcode);

    if (normSku && prodSku && prodSku === normSku) {
      if (!seenIds.has(prod.id)) {
        seenIds.add(prod.id);
        matches.push({
          product: prod,
          reason: 'SKU_EXACT',
          label: `Matching SKU "${prod.sku}" already exists in catalog`,
          isHardBlock: true
        });
      }
      continue;
    }

    if (normBarcode && prodBarcode && prodBarcode === normBarcode) {
      if (!seenIds.has(prod.id)) {
        seenIds.add(prod.id);
        matches.push({
          product: prod,
          reason: 'BARCODE_EXACT',
          label: `Matching barcode "${prod.barcode}" already exists in catalog`,
          isHardBlock: true
        });
      }
      continue;
    }

    if (normName && prodName && prodName === normName) {
      if (!seenIds.has(prod.id)) {
        seenIds.add(prod.id);
        matches.push({
          product: prod,
          reason: 'NAME_EXACT',
          label: `Product "${prod.name}" already exists in catalog`,
          isHardBlock: true
        });
      }
      continue;
    }

    if (normName && prodName) {
      const compactEqual = compactName.length >= 4 && compactName === prodCompactName;
      const tokenSim = getTokenSimilarity(candidate.name || '', prod.name || '');
      if (compactEqual || tokenSim >= 0.8) {
        if (!seenIds.has(prod.id)) {
          seenIds.add(prod.id);
          matches.push({
            product: prod,
            reason: 'NAME_SIMILAR',
            label: `Similar product "${prod.name}" (${prod.sku}) found in catalog`,
            isHardBlock: false
          });
        }
      }
    }
  }

  return matches;
}

export function matchCatalogProductForSalesRow(
  input: {
    rawIdent: string;
    sku?: string;
    name?: string;
    barcode?: string;
  },
  existingProducts: Product[],
  shopId?: string
): {
  matchedProduct: Product | null;
  matchStatus: SalesRowMatchStatus;
  error?: string;
} {
  const scopedProducts = filterTenantScoped(existingProducts as any[], shopId) as Product[];
  const skuCandidates = Array.from(
    new Set([normalizeSku(input.sku), normalizeSku(input.rawIdent)].filter(Boolean))
  );
  const barcodeCandidates = Array.from(
    new Set([normalizeSku(input.barcode), normalizeSku(input.rawIdent)].filter(Boolean))
  );
  const nameCandidates = Array.from(
    new Set([normalizeProductName(input.name), normalizeProductName(input.rawIdent)].filter(Boolean))
  );

  if (skuCandidates.length === 0 && barcodeCandidates.length === 0 && nameCandidates.length === 0) {
    return {
      matchedProduct: null,
      matchStatus: 'UNMATCHED',
      error: 'Missing product identifier'
    };
  }

  // 1. SKU match first
  if (skuCandidates.length > 0) {
    const skuKey = skuCandidates[0];
    const bySku = scopedProducts.filter((p) => normalizeSku(p.sku) === skuKey);
    if (bySku.length === 1) {
      return { matchedProduct: bySku[0], matchStatus: 'MATCHED' };
    }
    if (bySku.length > 1) {
      return {
        matchedProduct: null,
        matchStatus: 'AMBIGUOUS',
        error: 'Ambiguous product SKU match'
      };
    }
    // Check secondary SKU candidate if rawIdent differed from explicit skuCol
    if (skuCandidates.length > 1) {
      const bySecondarySku = scopedProducts.filter((p) => normalizeSku(p.sku) === skuCandidates[1]);
      if (bySecondarySku.length === 1) {
        return { matchedProduct: bySecondarySku[0], matchStatus: 'MATCHED' };
      }
      if (bySecondarySku.length > 1) {
        return {
          matchedProduct: null,
          matchStatus: 'AMBIGUOUS',
          error: 'Ambiguous product SKU match'
        };
      }
    }
  }

  // 2. Barcode match (if present)
  for (const bcKey of barcodeCandidates) {
    const byBarcode = scopedProducts.filter((p) => normalizeSku(p.barcode) === bcKey);
    if (byBarcode.length === 1) {
      return { matchedProduct: byBarcode[0], matchStatus: 'MATCHED' };
    }
    if (byBarcode.length > 1) {
      return {
        matchedProduct: null,
        matchStatus: 'AMBIGUOUS',
        error: 'Ambiguous product barcode match'
      };
    }
  }

  // 3. Normalized product name match
  for (const nameKey of nameCandidates) {
    const byName = scopedProducts.filter((p) => normalizeProductName(p.name) === nameKey);
    if (byName.length === 1) {
      return { matchedProduct: byName[0], matchStatus: 'MATCHED' };
    }
    if (byName.length > 1) {
      return {
        matchedProduct: null,
        matchStatus: 'AMBIGUOUS',
        error: 'Ambiguous product name match'
      };
    }
  }

  // 4. Not found in catalog -> classify as NEW_PRODUCT
  return {
    matchedProduct: null,
    matchStatus: 'NEW_PRODUCT',
    error: NEW_PRODUCT_PENDING_ERROR
  };
}

export function buildDiscoveryGroupKey(input: {
  sku?: string;
  name?: string;
  rawIdent?: string;
}): string {
  const normSku = normalizeSku(input.sku);
  if (normSku) return `sku:${normSku}`;

  const normName = normalizeProductName(input.name || input.rawIdent);
  if (normName) return `name:${normName}`;

  const normRaw = normalizeSku(input.rawIdent);
  return `ident:${normRaw || 'unknown'}`;
}

function normalizeImportSaleDate(rawDate: unknown): string | null {
  if (rawDate === undefined || rawDate === null) return null;

  if (typeof rawDate === 'number') {
    if (!Number.isFinite(rawDate)) return null;
    if (rawDate >= 20000 && rawDate <= 80000) {
      const d = new Date(Math.round((rawDate - 25569) * 86400 * 1000));
      return Number.isNaN(d.getTime()) ? null : d.toISOString().substring(0, 10);
    }
    const d = new Date(rawDate);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().substring(0, 10);
  }

  const trimmed = String(rawDate).trim();
  if (!trimmed) return null;

  if (/^\d{5}(\.\d+)?$/.test(trimmed)) {
    const serial = Number(trimmed);
    if (serial >= 20000 && serial <= 80000) {
      const d = new Date(Math.round((serial - 25569) * 86400 * 1000));
      return Number.isNaN(d.getTime()) ? null : d.toISOString().substring(0, 10);
    }
  }

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() === year &&
      check.getUTCMonth() === month - 1 &&
      check.getUTCDate() === day
    ) {
      return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    }
    return null;
  }

  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() === year &&
      check.getUTCMonth() === month - 1 &&
      check.getUTCDate() === day
    ) {
      return check.toISOString().substring(0, 10);
    }
    return null;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().substring(0, 10);
}

export function processSalesRowsWithDiscovery(
  rawRows: Record<string, any>[],
  mapping: SalesColumnMapping,
  existingProducts: Product[],
  shopId?: string
): {
  parsedRows: ParsedSalesImportRow[];
  discoveredProducts: DiscoveredProductCandidate[];
} {
  const skuHeaderLooksLikeSku = /\b(sku|code)\b/i.test(mapping.productCol || '');
  const parsedRows: ParsedSalesImportRow[] = rawRows.map((row, index) => {
    const rowNumber = index + 1;
    const errors: string[] = [];

    const rawIdent = String(row[mapping.productCol] ?? '').trim();
    const explicitSku = mapping.skuCol ? String(row[mapping.skuCol] ?? '').trim() : '';
    const explicitName = mapping.productNameCol ? String(row[mapping.productNameCol] ?? '').trim() : '';
    const explicitCategory = mapping.categoryCol ? String(row[mapping.categoryCol] ?? '').trim() : '';
    const explicitUnit = mapping.unitCol ? String(row[mapping.unitCol] ?? '').trim() : '';
    const explicitBarcode = mapping.barcodeCol ? String(row[mapping.barcodeCol] ?? '').trim() : '';
    const explicitPurchasePrice = mapping.purchasePriceCol
      ? parseOptionalPositiveOrZeroPrice(row[mapping.purchasePriceCol])
      : null;

    const rawQty = row[mapping.qtyCol];
    const rawDate = row[mapping.dateCol];
    const parsedPrice = mapping.priceCol ? parseOptionalPositiveOrZeroPrice(row[mapping.priceCol]) : null;
    const rawPrice = parsedPrice ?? 0;
    const parsedAmount = mapping.amountCol ? parseOptionalPositiveOrZeroPrice(row[mapping.amountCol]) : null;
    const rawAmount = parsedAmount ?? 0;

    const inferredSku =
      explicitSku ||
      (skuHeaderLooksLikeSku && rawIdent && !/\s/.test(rawIdent)
        ? rawIdent
        : !mapping.productNameCol && looksLikeSkuCode(rawIdent)
          ? rawIdent
          : '');

    const inferredName =
      explicitName ||
      (inferredSku && rawIdent === inferredSku ? '' : rawIdent);

    if (!rawIdent && !explicitSku && !explicitName && !explicitBarcode) {
      errors.push('Missing product identifier');
    }

    const qty = Number(rawQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      errors.push('Invalid or negative quantity');
    }

    const normalizedSaleDate = normalizeImportSaleDate(rawDate);
    if (rawDate === undefined || rawDate === null || String(rawDate).trim() === '') {
      errors.push('Missing sale date');
    } else if (!normalizedSaleDate) {
      errors.push('Invalid sale date');
    }

    const effectiveUnitPrice =
      rawPrice > 0
        ? rawPrice
        : rawAmount > 0 && Number.isFinite(qty) && qty > 0
          ? Number((rawAmount / qty).toFixed(2))
          : 0;

    const matchResult = matchCatalogProductForSalesRow(
      {
        rawIdent,
        sku: inferredSku,
        name: inferredName,
        barcode: explicitBarcode
      },
      existingProducts,
      shopId
    );

    if (matchResult.error && !errors.includes(matchResult.error)) {
      if (!(matchResult.error === 'Missing product identifier' && errors.includes('Missing product identifier'))) {
        errors.push(matchResult.error);
      }
    }

    const discoveryGroupKey =
      matchResult.matchStatus === 'NEW_PRODUCT'
        ? buildDiscoveryGroupKey({
            sku: inferredSku,
            name: inferredName,
            rawIdent
          })
        : null;

    return {
      rowNumber,
      source: row,
      productIdentifier: rawIdent || explicitSku || explicitName || explicitBarcode,
      extractedSku: inferredSku,
      extractedName: inferredName,
      extractedCategory: explicitCategory,
      extractedUnit: explicitUnit,
      extractedBarcode: explicitBarcode,
      extractedPurchasePrice: explicitPurchasePrice,
      matchedProduct: matchResult.matchedProduct,
      matchStatus: matchResult.matchStatus,
      discoveryGroupKey,
      quantity: Number.isFinite(qty) ? qty : 0,
      saleDate: normalizedSaleDate || (rawDate !== undefined && rawDate !== null ? String(rawDate).trim() : ''),
      unitPrice: effectiveUnitPrice,
      totalAmount: rawAmount > 0 ? rawAmount : effectiveUnitPrice * (Number.isFinite(qty) && qty > 0 ? qty : 0),
      errors
    };
  });

  const discoveredProducts = groupDiscoveredNewProducts(parsedRows, existingProducts, shopId);

  // Normalize groupKey back onto rows in case two rows merged by name/sku alias
  const rowToGroupKey = new Map<number, string>();
  for (const candidate of discoveredProducts) {
    for (const rn of candidate.salesRowNumbers) {
      rowToGroupKey.set(rn, candidate.groupKey);
    }
  }
  for (const row of parsedRows) {
    if (row.matchStatus === 'NEW_PRODUCT' && rowToGroupKey.has(row.rowNumber)) {
      row.discoveryGroupKey = rowToGroupKey.get(row.rowNumber)!;
    }
  }

  return { parsedRows, discoveredProducts };
}

export function groupDiscoveredNewProducts(
  parsedRows: ParsedSalesImportRow[],
  existingProducts: Product[],
  shopId?: string
): DiscoveredProductCandidate[] {
  const groups = new Map<string, DiscoveredProductCandidate>();
  const nameAliasToKey = new Map<string, string>();
  const skuAliasToKey = new Map<string, string>();

  for (const row of parsedRows) {
    if (row.matchStatus !== 'NEW_PRODUCT') continue;

    const normSku = normalizeSku(row.extractedSku);
    const normName = normalizeProductName(row.extractedName || (!normSku ? row.productIdentifier : ''));

    let resolvedKey =
      (normSku && skuAliasToKey.get(normSku)) ||
      (normName && nameAliasToKey.get(normName)) ||
      row.discoveryGroupKey ||
      buildDiscoveryGroupKey({
        sku: row.extractedSku,
        name: row.extractedName,
        rawIdent: row.productIdentifier
      });

    if (normSku) skuAliasToKey.set(normSku, resolvedKey);
    if (normName) nameAliasToKey.set(normName, resolvedKey);

    const existingGroup = groups.get(resolvedKey);
    const validRowQty = row.quantity > 0 ? row.quantity : 0;
    const rowSellingPrice = row.unitPrice > 0 ? row.unitPrice : null;

    if (!existingGroup) {
      const initialName = row.extractedName || (!normSku ? row.productIdentifier : '');
      const candidate: DiscoveredProductCandidate = {
        groupKey: resolvedKey,
        sku: row.extractedSku,
        sourceSkuPreserved: Boolean(row.extractedSku),
        name: initialName,
        category: row.extractedCategory,
        subcategory: '',
        unit: row.extractedUnit,
        barcode: row.extractedBarcode,
        brand: '',
        description: '',
        purchasePrice: row.extractedPurchasePrice,
        sellingPrice: rowSellingPrice,
        openingStock: 0, // Never derive stock from quantitySold
        minStockLevel: 5,
        salesRowNumbers: [row.rowNumber],
        salesRecordCount: 1,
        totalQuantitySold: validRowQty,
        status: 'NEEDS_DETAILS',
        missingFields: [],
        duplicateMatches: [],
        allowSimilarCreateConfirmed: false,
        linkedProductId: null
      };
      groups.set(resolvedKey, candidate);
    } else {
      existingGroup.salesRowNumbers.push(row.rowNumber);
      existingGroup.salesRecordCount += 1;
      existingGroup.totalQuantitySold += validRowQty;

      if (!existingGroup.sku && row.extractedSku) {
        existingGroup.sku = row.extractedSku;
        existingGroup.sourceSkuPreserved = true;
      }
      if (!existingGroup.name && row.extractedName) {
        existingGroup.name = row.extractedName;
      }
      if (!existingGroup.category && row.extractedCategory) {
        existingGroup.category = row.extractedCategory;
      }
      if (!existingGroup.unit && row.extractedUnit) {
        existingGroup.unit = row.extractedUnit;
      }
      if (!existingGroup.barcode && row.extractedBarcode) {
        existingGroup.barcode = row.extractedBarcode;
      }
      if (existingGroup.purchasePrice === null && row.extractedPurchasePrice !== null) {
        existingGroup.purchasePrice = row.extractedPurchasePrice;
      }
      if (existingGroup.sellingPrice === null && rowSellingPrice !== null) {
        existingGroup.sellingPrice = rowSellingPrice;
      }
    }
  }

  return Array.from(groups.values()).map((candidate) =>
    evaluateDiscoveredProductStatus(candidate, existingProducts, shopId)
  );
}

export function validateDiscoveredProductDraft(
  candidate: Pick<
    DiscoveredProductCandidate,
    | 'sku'
    | 'name'
    | 'category'
    | 'unit'
    | 'barcode'
    | 'purchasePrice'
    | 'sellingPrice'
    | 'openingStock'
    | 'minStockLevel'
    | 'allowSimilarCreateConfirmed'
  >,
  existingProducts: Product[],
  shopId?: string
): DiscoveredProductValidationResult {
  const missingFields: string[] = [];
  const errors: string[] = [];

  if (!String(candidate.sku || '').trim()) {
    missingFields.push('SKU');
  }
  if (!String(candidate.name || '').trim()) {
    missingFields.push('Product Name');
  }
  if (!String(candidate.category || '').trim()) {
    missingFields.push('Category');
  }
  if (!String(candidate.unit || '').trim()) {
    missingFields.push('Unit');
  }

  if (
    candidate.purchasePrice === null ||
    candidate.purchasePrice === undefined ||
    !Number.isFinite(candidate.purchasePrice) ||
    candidate.purchasePrice < 0
  ) {
    missingFields.push('Purchase Price');
  }

  if (
    candidate.sellingPrice === null ||
    candidate.sellingPrice === undefined ||
    !Number.isFinite(candidate.sellingPrice) ||
    candidate.sellingPrice <= 0
  ) {
    missingFields.push('Selling Price');
  }

  if (
    !Number.isFinite(candidate.openingStock) ||
    candidate.openingStock < 0
  ) {
    errors.push('Opening stock must be 0 or greater.');
  }

  if (
    !Number.isFinite(candidate.minStockLevel) ||
    candidate.minStockLevel < 0
  ) {
    errors.push('Minimum stock level must be 0 or greater.');
  }

  const duplicateMatches = findPossibleProductDuplicates(
    {
      sku: candidate.sku,
      name: candidate.name,
      barcode: candidate.barcode
    },
    existingProducts,
    shopId
  );

  const hasHardDuplicate = duplicateMatches.some((m) => m.isHardBlock);
  const hasUnconfirmedSimilar =
    duplicateMatches.some((m) => !m.isHardBlock) && !candidate.allowSimilarCreateConfirmed;

  if (hasHardDuplicate) {
    errors.push(duplicateMatches.find((m) => m.isHardBlock)!.label);
  } else if (hasUnconfirmedSimilar) {
    errors.push(duplicateMatches[0].label);
  }

  return {
    isValid: missingFields.length === 0 && errors.length === 0,
    missingFields,
    errors,
    duplicateMatches,
    hasHardDuplicate
  };
}

export function evaluateDiscoveredProductStatus(
  candidate: DiscoveredProductCandidate,
  existingProducts: Product[],
  shopId?: string
): DiscoveredProductCandidate {
  if (
    candidate.status === 'CREATED' ||
    candidate.status === 'LINKED_EXISTING' ||
    candidate.status === 'IGNORED'
  ) {
    return candidate;
  }

  const validation = validateDiscoveredProductDraft(candidate, existingProducts, shopId);

  let nextStatus: DiscoveredProductCreationStatus = 'READY';
  if (validation.duplicateMatches.length > 0 && (validation.hasHardDuplicate || !candidate.allowSimilarCreateConfirmed)) {
    nextStatus = 'POSSIBLE_DUPLICATE';
  } else if (validation.missingFields.length > 0) {
    nextStatus = 'NEEDS_DETAILS';
  }

  return {
    ...candidate,
    status: nextStatus,
    missingFields: validation.missingFields,
    duplicateMatches: validation.duplicateMatches
  };
}

export function applyResolvedProductToSalesRows(
  parsedRows: ParsedSalesImportRow[],
  groupKey: string,
  product: Product | null,
  action: 'LINK' | 'IGNORE' | 'RESTORE'
): ParsedSalesImportRow[] {
  return parsedRows.map((row) => {
    if (row.discoveryGroupKey !== groupKey) return row;

    const baseErrors = row.errors.filter(
      (e) =>
        e !== CATALOG_MISSING_ERROR &&
        e !== NEW_PRODUCT_PENDING_ERROR &&
        !e.startsWith(AMBIGUOUS_MATCH_ERROR_PREFIX)
    );

    if (action === 'LINK' && product) {
      return {
        ...row,
        matchedProduct: product,
        matchStatus: 'MATCHED',
        errors: baseErrors
      };
    }

    if (action === 'IGNORE') {
      return {
        ...row,
        matchedProduct: null,
        matchStatus: 'UNMATCHED',
        errors: [...baseErrors, CATALOG_MISSING_ERROR]
      };
    }

    // RESTORE
    return {
      ...row,
      matchedProduct: null,
      matchStatus: 'NEW_PRODUCT',
      errors: [...baseErrors, NEW_PRODUCT_PENDING_ERROR]
    };
  });
}

export function refreshSalesRowsAgainstCatalog(
  parsedRows: ParsedSalesImportRow[],
  existingProducts: Product[],
  shopId?: string,
  ignoredGroupKeys: Set<string> = new Set()
): ParsedSalesImportRow[] {
  return parsedRows.map((row) => {
    if (row.matchedProduct) {
      return row;
    }

    if (row.discoveryGroupKey && ignoredGroupKeys.has(row.discoveryGroupKey)) {
      return row;
    }

    const baseErrors = row.errors.filter(
      (e) =>
        e !== CATALOG_MISSING_ERROR &&
        e !== NEW_PRODUCT_PENDING_ERROR &&
        !e.startsWith(AMBIGUOUS_MATCH_ERROR_PREFIX)
    );

    const matchResult = matchCatalogProductForSalesRow(
      {
        rawIdent: row.productIdentifier,
        sku: row.extractedSku,
        name: row.extractedName,
        barcode: row.extractedBarcode
      },
      existingProducts,
      shopId
    );

    return {
      ...row,
      matchedProduct: matchResult.matchedProduct,
      matchStatus: matchResult.matchStatus,
      errors: matchResult.error ? [...baseErrors, matchResult.error] : baseErrors
    };
  });
}

export function toCatalogProductPayload(
  candidate: DiscoveredProductCandidate,
  shopId: string
): Omit<Product, 'id'> & { shopId: string } {
  const cleanShopId = String(shopId || '').trim();
  const cleanSku = String(candidate.sku || '').trim();
  const cleanName = String(candidate.name || '').trim();
  const cleanCategory = String(candidate.category || '').trim();
  const cleanSubcategory = String(candidate.subcategory || '').trim() || 'General';
  const cleanUnit = String(candidate.unit || '').trim();
  const purchasePrice = Number(candidate.purchasePrice ?? 0);
  const sellingPrice = Number(candidate.sellingPrice ?? 0);
  const openingStock = Math.max(0, Number(candidate.openingStock || 0));
  const minStockLevel = Math.max(0, Number(candidate.minStockLevel || 0));

  return {
    shopId: cleanShopId,
    sku: cleanSku,
    name: cleanName,
    brand: String(candidate.brand || '').trim(),
    category: cleanCategory,
    subcategory: cleanSubcategory,
    uom: cleanUnit,
    purchasePrice,
    sellingPrice,
    unitPrice: sellingPrice,
    minStockLevel,
    reorderLevel: minStockLevel,
    openingStock,
    barcode: String(candidate.barcode || '').trim(),
    description:
      String(candidate.description || '').trim() ||
      `Created via Sales Import product discovery (${cleanSku})`,
    status: 'ACTIVE',
    isActive: true
  };
}
