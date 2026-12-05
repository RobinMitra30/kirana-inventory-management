import {
  StructuredSupplierCandidate,
  SupplierResearchSource,
  SupplierResearchTrace,
  SupplierResearchOutcomeStatus,
  SupplierVerificationCategory,
  FieldVerificationStatus,
  SupplierMappingApprovalPayload,
  Supplier,
  SupplierProductMapping
} from '../../src/types.js';
import { isValidPublicWebUrl } from '../security/securityHelpers.js';

export interface OlostepResearchInput {
  shopId: string;
  productId?: string;
  productName: string;
  brand?: string;
  sku?: string;
  category?: string;
  uom?: string;
  packSize?: number;
  location?: string;
  forceFresh?: boolean;
}

export interface OlostepResearchResult {
  success: boolean;
  isConfigured: boolean;
  trace: SupplierResearchTrace;
  candidates: StructuredSupplierCandidate[];
  error?: string;
  message?: string;
  isCached?: boolean;
}

interface OlostepHttpResponse {
  status: number;
  durationMs: number;
  requestId: string | null;
  creditsConsumed: number | null;
  data: any;
}

// In-memory cache: queryKey -> { result: OlostepResearchResult, expiresAt: number }
const cache = new Map<string, { result: OlostepResearchResult; expiresAt: number }>();
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes

// In-memory rate limiting: shopId -> timestamps of requests in the last hour
const rateLimitMap = new Map<string, number[]>();
const MAX_REQUESTS_PER_HOUR = 30;

// In-memory recent research traces: shopId -> SupplierResearchTrace[]
const tracesMap = new Map<string, SupplierResearchTrace[]>();

// In-memory idempotency cache for mapping approvals: idempotencyKey -> approval result
const approvalIdempotencyMap = new Map<string, {
  timestamp: string;
  supplierId: string;
  mappingId: string;
  result: any;
}>();

/**
 * Redacts API keys or Bearer tokens from any error message or log string.
 */
export function redactSecrets(input: string, secretKey?: string): string {
  if (!input || typeof input !== 'string') return '';
  let out = input.replace(/Bearer\s+[A-Za-z0-9_\-.]+/gi, 'Bearer [REDACTED]');
  if (secretKey && secretKey.trim().length >= 4) {
    const escaped = secretKey.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(escaped, 'g'), '[REDACTED_API_KEY]');
  }
  return out;
}

/**
 * Sanitizes untrusted strings from web crawls/scrapes.
 * Strips script tags, HTML tags, and control characters to prevent prompt or UI injection.
 */
export function sanitizeWebString(input: any): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Validates whether a URL is a legitimate public web source (blocking private/loopback/metadata IPs).
 */
export function isValidWebSourceUrl(urlStr: string): boolean {
  return isValidPublicWebUrl(urlStr);
}

/**
 * Extracts domain name from a URL.
 */
export function extractDomain(urlStr: string): string {
  try {
    return new URL(urlStr).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * Normalizes unit phrases for natural search queries (e.g. "1L" -> "1 litre", "500ml" -> "500 ml").
 */
export function buildSupplierSearchQuery(input: {
  productName: string;
  brand?: string;
  packSize?: number;
  uom?: string;
  location?: string;
}): string {
  const rawName = sanitizeWebString(input.productName || '');
  const rawBrand = sanitizeWebString(input.brand || '');

  // Expand 1L -> 1 litre for better Indian search recall while keeping concise search terms
  const normalizedName = rawName.replace(/\b(\d+)\s*[lL]\b/g, '$1 litre');

  const nameIncludesBrand =
    rawBrand && normalizedName.toLowerCase().includes(rawBrand.toLowerCase());

  const locationTokens = sanitizeWebString(input.location || '')
    .replace(/\bIndia\b/gi, '')
    .replace(/[,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const parts = [
    nameIncludesBrand ? '' : rawBrand,
    normalizedName,
    'distributor wholesaler supplier',
    locationTokens || 'India'
  ]
    .map(p => p.trim())
    .filter(Boolean);

  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Deterministic Evidence Validation Engine
 * Evaluates candidate data against strict criteria:
 * 1. Exact product & brand match
 * 2. Source validity
 * 3. Supplier identity evidence
 * 4. Commercial data completeness
 * 5. Delivery area evidence
 * 6. Information freshness
 *
 * Classification rule:
 * - VERIFIED_INFORMATION: Valid public source + verified supplier identity + product match + verified contact + at least one verified commercial condition (price, MOQ, or lead time).
 * - PARTIALLY_VERIFIED: Valid public source + identified supplier (VERIFIED or UNVERIFIED) + product/brand relevance, even when MOQ, price, or lead time are NOT_FOUND.
 * - INSUFFICIENT_EVIDENCE: Missing valid source URL or unknown/unidentifiable supplier.
 */
export function evaluateSupplierEvidence(
  candidate: Partial<StructuredSupplierCandidate>,
  targetProduct: { productName: string; brand?: string; location?: string }
): {
  verificationCategory: SupplierVerificationCategory;
  fieldVerification: StructuredSupplierCandidate['fieldVerification'];
  validationReasons: string[];
} {
  const reasons: string[] = [];
  const pName = (targetProduct.productName || '').toLowerCase().trim();
  const brand = (targetProduct.brand || '').toLowerCase().trim();
  const loc = (targetProduct.location || '').toLowerCase().trim();
  const locParts = loc
    .split(/[\s,]+/)
    .map(s => s.trim())
    .filter(s => s.length >= 3 && s !== 'india');

  const cSupplier = (candidate.supplierName || '').trim();
  const cDesc = `${cSupplier} ${candidate.productMatchDescription || ''}`.toLowerCase();
  const cSources = candidate.sourceUrls || [];
  const cPrice = candidate.listedPrice;
  const cMoq = candidate.minimumOrderQuantity;
  const cPackSize = candidate.packSize;
  const cLeadTime = candidate.publishedLeadTime;
  const cDeliveryArea = (candidate.publishedDeliveryArea || '').toLowerCase();
  const cPhone = candidate.contactPhone;
  const cEmail = candidate.contactEmail;
  const cWebsite = candidate.officialWebsite || candidate.productPageUrl;

  const validSources = cSources.filter(s => isValidWebSourceUrl(s.url));

  // 1. Supplier Name & Identity
  let nameStatus: FieldVerificationStatus = 'NOT_FOUND';
  if (
    cSupplier &&
    cSupplier.length >= 3 &&
    !cSupplier.toLowerCase().includes('unknown') &&
    cSupplier.toUpperCase() !== 'NOT_FOUND'
  ) {
    nameStatus = (cWebsite || cPhone || cEmail || validSources.length > 0) ? 'VERIFIED' : 'UNVERIFIED';
    if (nameStatus === 'VERIFIED') {
      reasons.push(`Supplier identity corroborated by public web source: "${cSupplier}"`);
    } else {
      reasons.push(`Supplier name listed as "${cSupplier}", but contact/website is unverified.`);
    }
  } else {
    reasons.push('Supplier identity could not be verified from public sources.');
  }

  // 2. Product & Brand Match
  let productMatchStatus: FieldVerificationStatus = 'NOT_FOUND';
  const productWords = pName.split(/\s+/).filter(w => w.length > 2);
  const hasBrand = brand ? cDesc.includes(brand) : productWords.some(w => cDesc.includes(w));
  const matchedWordCount = productWords.filter(w => cDesc.includes(w)).length;
  const hasProductWords = matchedWordCount >= Math.min(2, Math.max(1, productWords.length));

  if (cDesc && hasBrand && hasProductWords) {
    productMatchStatus = 'VERIFIED';
    reasons.push('Exact product & brand match confirmed in published listing.');
  } else if (cDesc && (hasBrand || matchedWordCount > 0)) {
    productMatchStatus = 'UNVERIFIED';
    reasons.push('Partial product/brand or category match found in supplier listing.');
  } else {
    reasons.push('No exact product/brand match documented in source.');
  }

  // 3. Listed Price
  let priceStatus: FieldVerificationStatus = 'NOT_FOUND';
  if (typeof cPrice === 'number' && Number.isFinite(cPrice) && cPrice > 0) {
    priceStatus = candidate.priceType === 'PUBLIC_LISTED' ? 'VERIFIED' : 'UNVERIFIED';
    reasons.push(`Public listed price discovered: ₹${cPrice.toFixed(2)} (${candidate.priceType || 'PUBLIC_LISTED'}).`);
  } else {
    reasons.push('Listed price not published in source — marked NOT_FOUND.');
  }

  // 4. Pack Size
  let packSizeStatus: FieldVerificationStatus = 'NOT_FOUND';
  if (typeof cPackSize === 'number' && Number.isFinite(cPackSize) && cPackSize > 0) {
    packSizeStatus = 'VERIFIED';
    reasons.push(`Pack size of ${cPackSize} unit(s) corroborated.`);
  } else {
    reasons.push('Pack size not explicitly specified — marked NOT_FOUND.');
  }

  // 5. Minimum Order Quantity (MOQ)
  let moqStatus: FieldVerificationStatus = 'NOT_FOUND';
  if (typeof cMoq === 'number' && Number.isFinite(cMoq) && cMoq > 0) {
    moqStatus = 'VERIFIED';
    reasons.push(`MOQ of ${cMoq} units corroborated from distributor terms.`);
  } else {
    reasons.push('MOQ not published in source — marked NOT_FOUND.');
  }

  // 6. Lead Time
  let leadTimeStatus: FieldVerificationStatus = 'NOT_FOUND';
  if (cLeadTime && cLeadTime !== 'NOT_FOUND' && cLeadTime.trim().length > 0) {
    leadTimeStatus = 'VERIFIED';
    reasons.push(`Published fulfillment lead time: ${cLeadTime}.`);
  } else {
    reasons.push('Lead time not published in source — marked NOT_FOUND.');
  }

  // 7. Delivery Area
  let deliveryAreaStatus: FieldVerificationStatus = 'NOT_FOUND';
  if (cDeliveryArea && cDeliveryArea !== 'not_found') {
    const matchesLoc =
      locParts.some(part => cDeliveryArea.includes(part)) ||
      cDeliveryArea.includes('all india') ||
      cDeliveryArea.includes('pan india') ||
      cDeliveryArea.includes('nationwide');
    if (matchesLoc) {
      deliveryAreaStatus = 'VERIFIED';
      reasons.push(`Delivery area explicitly covers store location (${candidate.publishedDeliveryArea}).`);
    } else {
      deliveryAreaStatus = 'UNVERIFIED';
      reasons.push(`Published delivery area is "${candidate.publishedDeliveryArea}", regional coverage unconfirmed.`);
    }
  } else {
    reasons.push('Delivery area not published in source — marked NOT_FOUND.');
  }

  // 8. Contact Info
  let contactStatus: FieldVerificationStatus = 'NOT_FOUND';
  if (cPhone || cEmail || cWebsite) {
    contactStatus = (cPhone && cPhone.replace(/\D/g, '').length >= 8) ? 'VERIFIED' : 'UNVERIFIED';
    reasons.push(`Public business contact corroborated: ${[cPhone, cEmail, cWebsite].filter(Boolean).join(', ')}.`);
  } else {
    reasons.push('Public phone/email contact details not found in public snippet.');
  }

  // 9. Source Validity
  let sourceStatus: FieldVerificationStatus = 'NOT_FOUND';
  if (validSources.length > 0) {
    sourceStatus = 'VERIFIED';
    reasons.push(`Corroborated by ${validSources.length} valid public web source(s).`);
  } else {
    sourceStatus = 'NOT_FOUND';
    reasons.push('No valid source URLs provided for this candidate.');
  }

  const fieldVerification = {
    supplierName: nameStatus,
    productMatch: productMatchStatus,
    listedPrice: priceStatus,
    packSize: packSizeStatus,
    moq: moqStatus,
    leadTime: leadTimeStatus,
    deliveryArea: deliveryAreaStatus,
    contactInfo: contactStatus,
    sourceValidity: sourceStatus
  };

  // Deterministic Category Assessment
  let verificationCategory: SupplierVerificationCategory = 'INSUFFICIENT_EVIDENCE';

  const isVerifiedCore = nameStatus === 'VERIFIED' && sourceStatus === 'VERIFIED';
  const hasCommercialData =
    priceStatus === 'VERIFIED' || moqStatus === 'VERIFIED' || leadTimeStatus === 'VERIFIED';
  const hasGoodProductMatch = productMatchStatus === 'VERIFIED';

  if (isVerifiedCore && hasGoodProductMatch && hasCommercialData && contactStatus === 'VERIFIED') {
    verificationCategory = 'VERIFIED_INFORMATION';
  } else if (
    (nameStatus === 'VERIFIED' || nameStatus === 'UNVERIFIED') &&
    sourceStatus === 'VERIFIED' &&
    (hasGoodProductMatch || productMatchStatus === 'UNVERIFIED')
  ) {
    verificationCategory = 'PARTIALLY_VERIFIED';
  } else {
    verificationCategory = 'INSUFFICIENT_EVIDENCE';
  }

  return {
    verificationCategory,
    fieldVerification,
    validationReasons: reasons
  };
}

/**
 * Extracts commercial fields (price, MOQ, pack size, phone, email, address, delivery area, lead time)
 * deterministically from any public listing text or scraped markdown without inventing values.
 */
export function extractCommercialFieldsFromContent(
  content: string,
  locationHint?: string
): {
  listedPrice: number | null;
  priceType: StructuredSupplierCandidate['priceType'];
  packSize: number | null;
  minimumOrderQuantity: number | null;
  publishedLeadTime: string | null;
  publishedDeliveryArea: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  businessAddress: string | null;
} {
  const clean = sanitizeWebString(content);

  // Price extraction: match ₹ / Rs. / INR before or after number
  let listedPrice: number | null = null;
  let priceType: StructuredSupplierCandidate['priceType'] = 'NOT_FOUND';
  const pricePrefixMatch = clean.match(/(?:₹|INR|Rs\.?)\s*([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)/i);
  const priceSuffixMatch = !pricePrefixMatch
    ? clean.match(/\b([0-9]+(?:,[0-9]+)*(?:\.[0-9]{1,2})?)\s*(?:INR|Rs\.?)\b/i)
    : null;
  const rawPriceStr = pricePrefixMatch?.[1] || priceSuffixMatch?.[1];
  if (rawPriceStr) {
    const parsed = parseFloat(rawPriceStr.replace(/,/g, ''));
    if (Number.isFinite(parsed) && parsed > 0 && parsed < 500000) {
      listedPrice = parsed;
      priceType = /wholesale|distributor|trade|bulk|carton|case/i.test(clean)
        ? 'ESTIMATED_WHOLESALE'
        : 'PUBLIC_LISTED';
    }
  }

  // MOQ extraction
  let minimumOrderQuantity: number | null = null;
  const moqMatch = clean.match(
    /(?:MOQ|Min(?:imum)?\s*Order(?:\s*Qty|\s*Quantity)?)\s*[:\-]?\s*([0-9]+)\s*(?:units?|packs?|litres?|ltrs?|boxes|cartons|pcs|pieces|kg)?/i
  );
  if (moqMatch) {
    const parsedMoq = parseInt(moqMatch[1], 10);
    if (Number.isFinite(parsedMoq) && parsedMoq > 0 && parsedMoq < 100000) {
      minimumOrderQuantity = parsedMoq;
    }
  }

  // Pack size extraction (only when explicitly stated as Pack Size / Carton / Case Pack)
  let packSize: number | null = null;
  const packMatch = clean.match(
    /(?:Pack\s*Size|Packaging\s*Size|Case\s*Pack|Carton\s*of|Pack\s*of)\s*[:\-]?\s*([0-9]+)\s*(?:x\s*[0-9]+|pcs|packs?|units?|pouches|bottles|tetrapacks?)?/i
  );
  if (packMatch) {
    const parsedPack = parseInt(packMatch[1], 10);
    if (Number.isFinite(parsedPack) && parsedPack > 0 && parsedPack <= 500) {
      packSize = parsedPack;
    }
  }

  // Lead time extraction
  let publishedLeadTime: string | null = null;
  const leadMatch = clean.match(
    /(?:Lead\s*Time|Delivery\s*Time|Dispatch(?:\s*Time)?|Delivery\s*within)\s*[:\-]?\s*([0-9]+(?:\s*-\s*[0-9]+)?\s*(?:days?|hours?|weeks?)|same\s*day|next\s*day)/i
  );
  if (leadMatch) {
    publishedLeadTime = sanitizeWebString(leadMatch[1]);
  }

  // Contact Phone extraction (Indian mobile / landline patterns)
  let contactPhone: string | null = null;
  const phoneMatch = clean.match(/(?:\+91[\-\s]?)?[6789]\d{4}[\-\s]?\d{5}|\b0\d{2,4}[\-\s]?\d{6,8}\b/);
  if (phoneMatch) {
    contactPhone = phoneMatch[0].trim();
  }

  // Contact Email extraction
  let contactEmail: string | null = null;
  const emailMatch = clean.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  if (emailMatch && !/example\.com|sentry\.io|wixpress\.com/i.test(emailMatch[0])) {
    contactEmail = emailMatch[0].trim();
  }

  // Delivery Area extraction
  let publishedDeliveryArea: string | null = null;
  const areaMatch = clean.match(
    /(?:Delivery\s*Area|Service\s*Area|Location|City|Address)\s*[:\-]\s*([A-Za-z0-9\s,.-]{3,60})/i
  );
  if (areaMatch) {
    publishedDeliveryArea = sanitizeWebString(areaMatch[1]).slice(0, 80);
  } else if (locationHint) {
    const hintParts = locationHint
      .split(/[,]/)
      .map(s => s.trim())
      .filter(s => s.length >= 3 && s.toLowerCase() !== 'india');
    const matchedParts = hintParts.filter(part =>
      clean.toLowerCase().includes(part.toLowerCase())
    );
    if (matchedParts.length > 0) {
      publishedDeliveryArea = matchedParts.join(', ');
    }
  }

  // Business Address extraction
  let businessAddress: string | null = null;
  const addrMatch = clean.match(
    /(?:Address|Registered\s*Office|Location|Shop\s*No\.?|Plot\s*No\.?)\s*[:\-]\s*([A-Za-z0-9\s,./#-]{8,120})/i
  );
  if (addrMatch) {
    businessAddress = sanitizeWebString(addrMatch[1]).slice(0, 120);
  }

  return {
    listedPrice,
    priceType,
    packSize,
    minimumOrderQuantity,
    publishedLeadTime,
    publishedDeliveryArea,
    contactPhone,
    contactEmail,
    businessAddress
  };
}

/**
 * Derives a clean supplier/distributor business name from a search result title, URL, and snippet
 * without inventing unrelated company names.
 */
export function deriveSupplierNameFromLink(
  link: { title?: string; url: string; snippet?: string; description?: string },
  scrapedMarkdown?: string
): string {
  const rawTitle = sanitizeWebString(link.title || '');
  const snippet = sanitizeWebString(link.snippet || link.description || '');
  const combined = `${rawTitle} ${snippet} ${sanitizeWebString((scrapedMarkdown || '').slice(0, 1500))}`;
  const domain = extractDomain(link.url);

  // 1. Check pipe-separated company name at the end of B2B product titles (e.g., "... in Pune | Kamal Mini Market")
  if (rawTitle.includes('|')) {
    const pipeParts = rawTitle.split('|').map(s => s.trim()).filter(Boolean);
    const tail = pipeParts[pipeParts.length - 1];
    if (
      tail &&
      tail.length >= 4 &&
      tail.length <= 55 &&
      !/indiamart|justdial|tradeindia|exportersindia|dial4trade|amul\s*-\s*the\s*taste/i.test(tail)
    ) {
      return tail;
    }
  }

  // 2. Check if text explicitly names a Seller / Supplier / Company / Distributor
  const explicitCompanyMatch = combined.match(
    /(?:Supplier|Distributor|Wholesaler|Dealer|Seller(?:\s*Name)?|Sold\s*by|Company\s*Name|Agency|Stockist)\s*(?:&\s*Address\s*with\s*FSSAI)?\s*[:\-]\s*([A-Z][A-Za-z0-9\s&.,'()-]{3,55})/
  );
  if (explicitCompanyMatch) {
    const candidate = sanitizeWebString(explicitCompanyMatch[1]).split(/[|•·\n]/)[0].trim();
    if (candidate.length >= 4 && !/^(amul|milk|gold|pune|india|wholesaler|distributor)$/i.test(candidate)) {
      return candidate;
    }
  }

  // 3. Look for business entity suffixes in title or snippet (e.g., "Vardhaman Associates", "Katraj Dairy", "ABC Enterprises")
  const entityRegex =
    /\b([A-Z][A-Za-z0-9&'.-]*(?:\s+[A-Z][A-Za-z0-9&'.-]*){0,4}\s+(?:Distributors?|Agency|Agencies|Associates|Enterprises?|Traders?|Trading|Wholesale|Wholesalers|Dairy|Foods?|Marketing|Sales|Corporation|Pvt\.?\s*Ltd\.?|Limited|LLP|Stores?|Suppliers?|Mini\s+Market|Market|Mart))(?:\s*\([A-Z0-9\s]+\))?\b/;
  const candidatesToCheck = [rawTitle, snippet];
  for (const textSource of candidatesToCheck) {
    const match = textSource.match(entityRegex);
    if (match) {
      const cleanEntity = sanitizeWebString(match[0]);
      if (
        cleanEntity.length >= 4 &&
        !/^(Find|Top|Best|List|Buy|Shop|Order|Online|Chill\s+Food|Amul\s+Milk\s+Distributors|Milk\s+Distributors|Wholesale\s+Distributors)/i.test(cleanEntity)
      ) {
        return cleanEntity;
      }
    }
  }

  // 4. Parse structured title segments separated by "-", "|", ":"
  if (rawTitle) {
    const segments = rawTitle
      .split(/\s*[\|–—\-]\s*/)
      .map(s => s.trim())
      .filter(s => s.length >= 3);

    if (segments.length >= 2) {
      const lastSeg = segments[segments.length - 1];
      const firstSeg = segments[0];
      if (!/indiamart|justdial|tradeindia|exportersindia|google|facebook|youtube/i.test(lastSeg)) {
        return `${lastSeg} (${domain || 'Listed Supplier'})`;
      }
      return `${firstSeg} (${domain})`;
    }
    return `${rawTitle.slice(0, 75)}${domain ? ` (${domain})` : ''}`;
  }

  return domain ? `Listed Supplier on ${domain}` : '';
}

export class OlostepService {
  private apiKey: string | undefined;

  constructor(apiKey?: string) {
    this.apiKey = apiKey !== undefined ? apiKey : process.env.OLOSTEP_API_KEY;
  }

  /**
   * Sets or updates API key
   */
  setApiKey(key?: string) {
    this.apiKey = key;
  }

  /**
   * Returns whether the API key is configured without leaking its value
   */
  isConfigured(): boolean {
    const key = this.apiKey !== undefined ? this.apiKey : process.env.OLOSTEP_API_KEY;
    return Boolean(key && key.trim().length > 0);
  }

  private getEffectiveApiKey(): string | undefined {
    const key = this.apiKey !== undefined ? this.apiKey : process.env.OLOSTEP_API_KEY;
    return key && key.trim().length > 0 ? key.trim() : undefined;
  }

  /**
   * Applies shop-level rate limiting
   */
  private checkRateLimit(shopId: string): boolean {
    const now = Date.now();
    const oneHourAgo = now - 60 * 60 * 1000;
    const timestamps = (rateLimitMap.get(shopId) || []).filter(t => t > oneHourAgo);

    if (timestamps.length >= MAX_REQUESTS_PER_HOUR) {
      rateLimitMap.set(shopId, timestamps);
      return false;
    }

    timestamps.push(now);
    rateLimitMap.set(shopId, timestamps);
    return true;
  }

  /**
   * Performs an authenticated, timeout-bounded HTTP POST to the official Olostep API
   * Header format: Authorization: Bearer OLOSTEP_API_KEY
   */
  private async postToOlostep(
    endpoint: 'searches' | 'scrapes' | 'answers',
    body: Record<string, any>,
    timeoutMs: number = 15000
  ): Promise<OlostepHttpResponse> {
    const key = this.getEffectiveApiKey();
    if (!key) {
      const err: any = new Error('OLOSTEP_API_KEY is not configured on the server.');
      err.code = 'API_KEY_MISSING';
      throw err;
    }

    const url = `https://api.olostep.com/v1/${endpoint}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const startTime = Date.now();

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${key}`,
          'Accept': 'application/json'
        },
        body: JSON.stringify(body),
        signal: controller.signal
      });

      clearTimeout(timer);
      const durationMs = Date.now() - startTime;
      const headerRequestId =
        response.headers?.get?.('x-request-id') ||
        response.headers?.get?.('x-olostep-request-id') ||
        null;

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        const safeText = redactSecrets(errorText.slice(0, 300), key);
        console.warn(
          `[Olostep] POST /v1/${endpoint} failed: HTTP ${response.status} (${durationMs}ms)` +
          (headerRequestId ? ` requestId=${headerRequestId}` : '') +
          (safeText ? ` detail=${safeText}` : '')
        );
        const errObj: any = new Error(
          `Olostep /v1/${endpoint} returned HTTP ${response.status}: ${safeText}`
        );
        errObj.status = response.status;
        errObj.durationMs = durationMs;
        errObj.requestId = headerRequestId;
        if (response.status === 401 || response.status === 403) {
          errObj.code = 'AUTH_FAILURE';
        } else if (response.status === 402 || response.status === 429) {
          errObj.code = 'QUOTA_EXHAUSTED';
        }
        throw errObj;
      }

      const data = await response.json();
      const requestId = data?.id || data?.retrieve_id || headerRequestId || null;
      const creditsConsumed =
        typeof data?.credits_consumed === 'number'
          ? data.credits_consumed
          : typeof data?.result?.credits_consumed === 'number'
            ? data.result.credits_consumed
            : null;

      console.info(
        `[Olostep] POST /v1/${endpoint} succeeded: HTTP ${response.status} (${durationMs}ms)` +
        (requestId ? ` requestId=${requestId}` : '')
      );

      return {
        status: response.status,
        durationMs,
        requestId,
        creditsConsumed,
        data
      };
    } catch (err: any) {
      clearTimeout(timer);
      const durationMs = Date.now() - startTime;
      if (err.name === 'AbortError' || /aborted|timed out/i.test(err.message || '')) {
        console.warn(`[Olostep] POST /v1/${endpoint} timeout after ${durationMs}ms (limit ${timeoutMs}ms)`);
        const timeoutErr: any = new Error(`Olostep /v1/${endpoint} timed out after ${timeoutMs}ms`);
        timeoutErr.code = 'PROVIDER_TIMEOUT';
        timeoutErr.status = 504;
        timeoutErr.durationMs = durationMs;
        throw timeoutErr;
      }
      err.message = redactSecrets(err.message || 'Olostep API request failed', key);
      if (!err.durationMs) err.durationMs = durationMs;
      if (!err.status) {
        console.error(
          `[Olostep] POST /v1/${endpoint} network error (${durationMs}ms): ${err.message}`
        );
      }
      throw err;
    }
  }

  /**
   * Parses POST /v1/searches documented response shape:
   * { id, object: "search", result: { links: [ { url, title, description, snippet, markdown_content } ] } }
   * Also supports links array directly under response.links or string URLs.
   */
  public parseSearchResponseLinks(searchData: any): Array<{
    url: string;
    title: string;
    description: string;
    markdownContent?: string;
  }> {
    if (!searchData || typeof searchData !== 'object') return [];

    const rawLinks = Array.isArray(searchData?.result?.links)
      ? searchData.result.links
      : Array.isArray(searchData?.links)
        ? searchData.links
        : Array.isArray(searchData?.result?.results)
          ? searchData.result.results
          : [];

    const seenUrls = new Set<string>();
    const parsed: Array<{
      url: string;
      title: string;
      description: string;
      markdownContent?: string;
    }> = [];

    for (const item of rawLinks) {
      if (typeof item === 'string') {
        if (isValidWebSourceUrl(item) && !seenUrls.has(item)) {
          seenUrls.add(item);
          parsed.push({
            url: item,
            title: extractDomain(item),
            description: ''
          });
        }
        continue;
      }

      if (item && typeof item === 'object') {
        const url = String(item.url || item.link || item.href || '').trim();
        if (!isValidWebSourceUrl(url) || seenUrls.has(url)) continue;
        seenUrls.add(url);

        const title = sanitizeWebString(item.title || item.name || extractDomain(url));
        const description = sanitizeWebString(
          item.description || item.snippet || item.summary || ''
        );
        const markdownContent =
          typeof item.markdown_content === 'string'
            ? item.markdown_content
            : typeof item.text_content === 'string'
              ? item.text_content
              : undefined;

        parsed.push({
          url,
          title,
          description,
          markdownContent
        });
      }
    }

    return parsed;
  }

  /**
   * Parses POST /v1/answers documented response shape:
   * Request: { task: "...", json: { ... } }
   * Response: { id: "answer_...", result: { json_content: "{...}", sources: ["https://..."] } }
   */
  public parseAnswersResponse(
    answerData: any,
    target: OlostepResearchInput,
    timestamp: string
  ): {
    candidates: StructuredSupplierCandidate[];
    sources: SupplierResearchSource[];
    parseError?: string;
  } {
    if (!answerData || typeof answerData !== 'object') {
      return { candidates: [], sources: [], parseError: 'Empty or non-object Answers response' };
    }

    const resultObj = answerData.result && typeof answerData.result === 'object'
      ? answerData.result
      : answerData;

    // 1. Parse sources from result.sources (array of string URLs or objects)
    const rawSources = Array.isArray(resultObj?.sources)
      ? resultObj.sources
      : Array.isArray(answerData?.sources)
        ? answerData.sources
        : [];

    const sources: SupplierResearchSource[] = [];
    const seenSourceUrls = new Set<string>();
    for (const s of rawSources) {
      if (typeof s === 'string' && isValidWebSourceUrl(s) && !seenSourceUrls.has(s)) {
        seenSourceUrls.add(s);
        sources.push({
          title: extractDomain(s),
          url: s,
          domain: extractDomain(s)
        });
      } else if (s && typeof s === 'object' && isValidWebSourceUrl(s.url) && !seenSourceUrls.has(s.url)) {
        seenSourceUrls.add(s.url);
        sources.push({
          title: sanitizeWebString(s.title || extractDomain(s.url)),
          url: s.url,
          snippet: sanitizeWebString(s.snippet || s.description || ''),
          domain: extractDomain(s.url)
        });
      }
    }

    // 2. Parse json_content (stringified JSON or object)
    const rawJsonContent =
      resultObj?.json_content !== undefined
        ? resultObj.json_content
        : resultObj?.json !== undefined
          ? resultObj.json
          : answerData?.candidates !== undefined
            ? { suppliers: answerData.candidates }
            : null;

    let structuredPayload: any = null;
    if (typeof rawJsonContent === 'string' && rawJsonContent.trim().length > 0) {
      try {
        // Strip markdown code fences if present
        const cleanedJson = rawJsonContent
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/, '');
        structuredPayload = JSON.parse(cleanedJson);
      } catch {
        // If json_content is plain text, fall back to text extraction
        const textCandidates = this.extractCandidatesFromText(
          rawJsonContent,
          sources,
          target,
          timestamp
        );
        return {
          candidates: textCandidates,
          sources,
          parseError: textCandidates.length === 0 ? 'Invalid JSON in result.json_content' : undefined
        };
      }
    } else if (rawJsonContent && typeof rawJsonContent === 'object') {
      structuredPayload = rawJsonContent;
    }

    const rawSuppliersList: any[] = Array.isArray(structuredPayload)
      ? structuredPayload
      : Array.isArray(structuredPayload?.suppliers)
        ? structuredPayload.suppliers
        : Array.isArray(structuredPayload?.candidates)
          ? structuredPayload.candidates
          : Array.isArray(structuredPayload?.distributors)
            ? structuredPayload.distributors
            : structuredPayload && typeof structuredPayload === 'object' && (structuredPayload.supplierName || structuredPayload.supplier_name || structuredPayload.name)
              ? [structuredPayload]
              : [];

    const candidates: StructuredSupplierCandidate[] = [];
    for (let i = 0; i < rawSuppliersList.length; i++) {
      const raw = rawSuppliersList[i];
      if (!raw || typeof raw !== 'object') continue;
      const built = this.buildCandidateFromRaw(raw, sources, target, timestamp, i);
      if (built) {
        candidates.push(built);
      }
    }

    // Also inspect answer/text fallback if present
    if (candidates.length === 0 && (resultObj?.answer || resultObj?.markdown_content || answerData?.answer)) {
      const text = String(resultObj?.answer || resultObj?.markdown_content || answerData?.answer || '');
      candidates.push(...this.extractCandidatesFromText(text, sources, target, timestamp));
    }

    return { candidates, sources };
  }

  /**
   * Main Supplier Research Pipeline
   * 1. Generates search query ("Amul Gold Milk 1 litre distributor wholesaler Pune Maharashtra")
   * 2. Calls POST /v1/searches ({ query })
   * 3. Inspects result.links[] and filters relevant supplier/product pages
   * 4. Calls POST /v1/scrapes ({ url_to_scrape, formats: ["markdown"] }) on top relevant URLs (max 2 to conserve credits)
   * 5. Extracts supplier candidates from search links + scraped content
   * 6. Optionally calls POST /v1/answers ({ task, json }) only when enrichment/fallback is required
   * 7. Evaluates evidence deterministically without discarding valid PARTIALLY_VERIFIED suppliers
   */
  async researchSuppliers(input: OlostepResearchInput): Promise<OlostepResearchResult> {
    const {
      shopId,
      productId,
      productName,
      brand,
      sku,
      category,
      uom,
      packSize,
      location,
      forceFresh
    } = input;
    const timestamp = new Date().toISOString();
    const overallStart = Date.now();

    if (!shopId) {
      return {
        success: false,
        isConfigured: this.isConfigured(),
        trace: this.createEmptyTrace('UNKNOWN_SHOP', 'MISSING_SHOP_ID', 'FAILED', 'Shop ID is required for tenant isolation.'),
        candidates: [],
        error: 'MISSING_SHOP_ID',
        message: 'Shop ID is required for tenant isolation.'
      };
    }

    if (!productName || !productName.trim()) {
      return {
        success: false,
        isConfigured: this.isConfigured(),
        trace: this.createEmptyTrace(shopId, 'EMPTY_PRODUCT_QUERY', 'FAILED', 'Product name is required for supplier research.'),
        candidates: [],
        error: 'EMPTY_PRODUCT_NAME',
        message: 'Product name is required for supplier research.'
      };
    }

    // Check if API key is configured BEFORE rate-limiting or network calls
    if (!this.isConfigured()) {
      const query = buildSupplierSearchQuery({ productName, brand, packSize, uom, location });
      const trace: SupplierResearchTrace = {
        id: `trace_missing_key_${Date.now()}`,
        shopId,
        query,
        toolUsed: 'searches',
        endpointsCalled: [],
        httpStatus: 503,
        durationMs: Date.now() - overallStart,
        providerRequestId: null,
        searchResultsCount: 0,
        urlsScraped: [],
        sourcesDiscovered: 0,
        extractedCandidatesCount: 0,
        rejectedCandidatesCount: 0,
        creditsConsumed: 0,
        sourceUrls: [],
        timestamp,
        status: 'API_KEY_MISSING',
        finalOutcome: 'OLOSTEP_API_KEY is missing from server environment configuration.',
        productContext: {
          productId,
          productName,
          brand,
          sku,
          category,
          uom,
          packSize,
          location
        },
        rejectionReasons: [
          'OLOSTEP_API_KEY is not configured on the server. Add OLOSTEP_API_KEY to enable live supplier research.'
        ]
      };
      this.recordTrace(shopId, trace);
      return {
        success: false,
        isConfigured: false,
        trace,
        candidates: [],
        error: 'API_KEY_MISSING',
        message: 'OLOSTEP_API_KEY is not configured on the server.'
      };
    }

    // Cache check
    const cacheKey = `${shopId}:${productName.toLowerCase().trim()}:${(brand || '').toLowerCase().trim()}:${(location || '').toLowerCase().trim()}`;
    if (!forceFresh && cache.has(cacheKey)) {
      const entry = cache.get(cacheKey)!;
      if (entry.expiresAt > Date.now()) {
        return {
          ...entry.result,
          isCached: true
        };
      } else {
        cache.delete(cacheKey);
      }
    }

    // Rate Limiting check
    if (!this.checkRateLimit(shopId)) {
      const trace = this.createEmptyTrace(
        shopId,
        productName,
        'QUOTA_EXHAUSTED',
        'Shop research rate limit of 30 queries/hour exceeded.'
      );
      trace.rejectionReasons = ['Shop research rate limit of 30 queries/hour exceeded.'];
      this.recordTrace(shopId, trace);
      return {
        success: false,
        isConfigured: true,
        trace,
        candidates: [],
        error: 'RATE_LIMIT_EXCEEDED',
        message: 'Shop rate limit reached for supplier research. Please wait before retrying.'
      };
    }

    const query = buildSupplierSearchQuery({
      productName,
      brand,
      packSize,
      uom,
      location
    });

    const endpointsCalled: string[] = [];
    const urlsScraped: string[] = [];
    const rejectionReasons: string[] = [];
    let totalCredits = 0;
    let hasCreditsInfo = false;
    let lastHttpStatus = 200;
    let primaryRequestId: string | null = null;
    let searchResultsCount = 0;
    let rejectedCandidatesCount = 0;

    try {
      // STEP A & B: Perform Olostep Search: POST /v1/searches with { query }
      endpointsCalled.push('POST /v1/searches');
      let searchRes: OlostepHttpResponse;
      try {
        searchRes = await this.postToOlostep('searches', { query }, 15000);
      } catch (firstErr: any) {
        if (firstErr?.status >= 500 && firstErr?.code !== 'PROVIDER_TIMEOUT') {
          await new Promise(r => setTimeout(r, 400));
          searchRes = await this.postToOlostep('searches', { query }, 15000);
        } else {
          throw firstErr;
        }
      }

      lastHttpStatus = searchRes.status;
      primaryRequestId = searchRes.requestId;
      if (typeof searchRes.creditsConsumed === 'number') {
        totalCredits += searchRes.creditsConsumed;
        hasCreditsInfo = true;
      }

      // STEP C: Inspect actual result.links
      const allLinks = this.parseSearchResponseLinks(searchRes.data);
      searchResultsCount = allLinks.length;

      // Filter out irrelevant social media / video / generic encyclopedia links
      const excludedDomainPattern =
        /(?:^|\.)(?:youtube\.com|youtu\.be|instagram\.com|twitter\.com|x\.com|wikipedia\.org|pinterest\.com|reddit\.com|quora\.com)$/i;

      const relevantLinks = allLinks.filter(link => {
        const domain = extractDomain(link.url);
        if (excludedDomainPattern.test(domain)) {
          rejectionReasons.push(`Excluded non-commercial social/encyclopedia link: ${link.url}`);
          rejectedCandidatesCount++;
          return false;
        }
        return true;
      });

      // STEP D: Scrape up to 2 top relevant URLs if they do not already embed markdown_content
      const scrapedMarkdownByUrl = new Map<string, string>();
      const linksToScrape = relevantLinks
        .filter(l => !l.markdownContent)
        .slice(0, 2);

      for (const link of linksToScrape) {
        try {
          endpointsCalled.push('POST /v1/scrapes');
          const scrapeRes = await this.postToOlostep(
            'scrapes',
            {
              url_to_scrape: link.url,
              formats: ['markdown']
            },
            10000
          );
          urlsScraped.push(link.url);
          if (typeof scrapeRes.creditsConsumed === 'number') {
            totalCredits += scrapeRes.creditsConsumed;
            hasCreditsInfo = true;
          }
          const md =
            scrapeRes.data?.result?.markdown_content ||
            scrapeRes.data?.result?.text_content ||
            scrapeRes.data?.markdown_content ||
            scrapeRes.data?.markdown ||
            scrapeRes.data?.text ||
            '';
          if (typeof md === 'string' && md.trim().length > 0) {
            scrapedMarkdownByUrl.set(link.url, md);
          }
        } catch (scrapeErr: any) {
          // Retain search results even if an individual scrape fails
          rejectionReasons.push(
            `Scrape warning for ${link.url}: ${redactSecrets(scrapeErr?.message || 'Scrape failed', this.getEffectiveApiKey())}`
          );
        }
      }

      // STEP E: Extract supplier candidates from search links + scraped content
      const candidates: StructuredSupplierCandidate[] = [];
      const seenSupplierKeys = new Set<string>();

      for (let i = 0; i < relevantLinks.length && candidates.length < 8; i++) {
        const link = relevantLinks[i];
        const scrapedMd = link.markdownContent || scrapedMarkdownByUrl.get(link.url) || '';
        const candidate = this.buildCandidateFromSearchLink(
          link,
          scrapedMd,
          input,
          timestamp,
          i
        );

        if (!candidate) {
          rejectedCandidatesCount++;
          rejectionReasons.push(`Could not extract supplier identity from ${link.url}`);
          continue;
        }

        const dedupeKey = `${candidate.supplierName.toLowerCase().trim()}::${extractDomain(link.url)}`;
        if (seenSupplierKeys.has(dedupeKey)) {
          continue;
        }
        seenSupplierKeys.add(dedupeKey);
        candidates.push(candidate);
      }

      // STEP F: If Search returned zero links or zero candidates, fallback/enrich with POST /v1/answers
      if (candidates.length === 0) {
        try {
          endpointsCalled.push('POST /v1/answers');
          const answerTask = `Find public wholesale suppliers, distributors, B2B dealers or trade listings for ${brand ? `${brand} ` : ''}${productName}${location ? ` in or serving ${location}` : ' in India'}. Return only real businesses and public sources. Use NOT_FOUND for any unavailable field.`;
          const answerSchema = {
            suppliers: [
              {
                supplierName: '',
                officialWebsite: '',
                productPageUrl: '',
                productMatchDescription: '',
                listedPrice: 'NOT_FOUND',
                packSize: 'NOT_FOUND',
                minimumOrderQuantity: 'NOT_FOUND',
                publishedLeadTime: 'NOT_FOUND',
                publishedDeliveryArea: '',
                contactPhone: 'NOT_FOUND',
                contactEmail: 'NOT_FOUND',
                businessAddress: 'NOT_FOUND',
                sourceUrl: ''
              }
            ]
          };

          const answerRes = await this.postToOlostep(
            'answers',
            {
              task: answerTask,
              json: answerSchema
            },
            15000
          );

          lastHttpStatus = answerRes.status;
          if (!primaryRequestId) primaryRequestId = answerRes.requestId;
          if (typeof answerRes.creditsConsumed === 'number') {
            totalCredits += answerRes.creditsConsumed;
            hasCreditsInfo = true;
          }

          const parsedAnswers = this.parseAnswersResponse(answerRes.data, input, timestamp);
          if (parsedAnswers.parseError) {
            rejectionReasons.push(parsedAnswers.parseError);
          }

          for (const c of parsedAnswers.candidates) {
            const key = c.supplierName.toLowerCase().trim();
            if (!seenSupplierKeys.has(key)) {
              seenSupplierKeys.add(key);
              candidates.push(c);
            }
          }
        } catch (ansErr: any) {
          rejectionReasons.push(
            `Answers enrichment fallback failed: ${redactSecrets(ansErr?.message || 'Unknown error', this.getEffectiveApiKey())}`
          );
        }
      }

      // Determine precise outcome status for Failure Transparency
      let outcomeStatus: SupplierResearchOutcomeStatus = 'SUCCESS';
      let finalOutcomeMessage = '';

      if (candidates.length > 0) {
        outcomeStatus = 'SUCCESS';
        finalOutcomeMessage = `Extracted ${candidates.length} source-backed supplier candidate(s) from ${searchResultsCount} search result(s).`;
      } else if (searchResultsCount === 0) {
        outcomeStatus = 'ZERO_SEARCH_RESULTS';
        finalOutcomeMessage = 'Provider returned zero search results for this query.';
      } else if (relevantLinks.length === 0) {
        outcomeStatus = 'NO_RELEVANT_RESULTS';
        finalOutcomeMessage = `Provider returned ${searchResultsCount} result(s), but none were relevant commercial supplier pages.`;
      } else {
        outcomeStatus = 'EXTRACTION_FAILED';
        finalOutcomeMessage = `Inspected ${relevantLinks.length} search link(s), but no verifiable supplier candidates could be extracted.`;
      }

      const allSourceUrls = Array.from(
        new Set([
          ...candidates.flatMap(c => c.sourceUrls.map(s => s.url)),
          ...relevantLinks.map(l => l.url)
        ])
      );

      const toolUsed: SupplierResearchTrace['toolUsed'] =
        urlsScraped.length > 0
          ? 'searches+scrapes'
          : endpointsCalled.includes('POST /v1/answers')
            ? 'searches+answers'
            : 'searches';

      const trace: SupplierResearchTrace = {
        id: `trace_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        shopId,
        query,
        toolUsed,
        endpointsCalled,
        httpStatus: lastHttpStatus,
        durationMs: Date.now() - overallStart,
        providerRequestId: primaryRequestId,
        searchResultsCount,
        urlsScraped,
        sourcesDiscovered: allSourceUrls.length,
        extractedCandidatesCount: candidates.length,
        rejectedCandidatesCount,
        creditsConsumed: hasCreditsInfo ? totalCredits : null,
        sourceUrls: allSourceUrls,
        timestamp,
        status: outcomeStatus,
        finalOutcome: finalOutcomeMessage,
        productContext: {
          productId,
          productName,
          brand,
          sku,
          category,
          uom,
          packSize,
          location
        },
        rejectionReasons: rejectionReasons.length > 0 ? rejectionReasons : undefined
      };

      const result: OlostepResearchResult = {
        success: candidates.length > 0,
        isConfigured: true,
        trace,
        candidates,
        error: candidates.length === 0 ? outcomeStatus : undefined,
        message: finalOutcomeMessage
      };

      if (candidates.length > 0) {
        cache.set(cacheKey, { result, expiresAt: Date.now() + CACHE_TTL_MS });
      }
      this.recordTrace(shopId, trace);

      return result;
    } catch (err: any) {
      const safeErrorMsg = redactSecrets(
        err?.message || 'Failed to query Olostep API',
        this.getEffectiveApiKey()
      );

      let failureStatus: SupplierResearchOutcomeStatus = 'FAILED';
      if (err?.code === 'AUTH_FAILURE' || err?.status === 401 || err?.status === 403) {
        failureStatus = 'AUTH_FAILURE';
      } else if (err?.code === 'QUOTA_EXHAUSTED' || err?.status === 402 || err?.status === 429) {
        failureStatus = 'QUOTA_EXHAUSTED';
      } else if (err?.code === 'PROVIDER_TIMEOUT' || err?.status === 504 || /timed out/i.test(safeErrorMsg)) {
        failureStatus = 'PROVIDER_TIMEOUT';
      } else if (err?.code === 'API_KEY_MISSING') {
        failureStatus = 'API_KEY_MISSING';
      }

      const trace: SupplierResearchTrace = {
        id: `trace_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        shopId,
        query,
        toolUsed: 'searches',
        endpointsCalled,
        httpStatus: typeof err?.status === 'number' ? err.status : 500,
        durationMs: Date.now() - overallStart,
        providerRequestId: err?.requestId || primaryRequestId || null,
        searchResultsCount,
        urlsScraped,
        sourcesDiscovered: 0,
        extractedCandidatesCount: 0,
        rejectedCandidatesCount,
        creditsConsumed: hasCreditsInfo ? totalCredits : null,
        sourceUrls: [],
        timestamp,
        status: failureStatus,
        finalOutcome: safeErrorMsg,
        productContext: {
          productId,
          productName,
          brand,
          sku,
          category,
          uom,
          packSize,
          location
        },
        rejectionReasons: [...rejectionReasons, safeErrorMsg]
      };

      this.recordTrace(shopId, trace);

      return {
        success: false,
        isConfigured: this.isConfigured(),
        trace,
        candidates: [],
        error: failureStatus,
        message: safeErrorMsg
      };
    }
  }

  /**
   * Builds a StructuredSupplierCandidate from a real search result link and optional scraped markdown.
   * Never fabricates missing commercial fields; marks unavailable fields as null / NOT_FOUND.
   */
  private buildCandidateFromSearchLink(
    link: { url: string; title: string; description: string },
    scrapedMarkdown: string,
    target: OlostepResearchInput,
    timestamp: string,
    index: number
  ): StructuredSupplierCandidate | null {
    if (!isValidWebSourceUrl(link.url)) return null;

    const supplierName = deriveSupplierNameFromLink(link, scrapedMarkdown);
    if (!supplierName || supplierName.length < 3) return null;

    const combinedText = [
      link.title,
      link.description,
      scrapedMarkdown ? scrapedMarkdown.slice(0, 3000) : ''
    ]
      .filter(Boolean)
      .join(' — ');

    const extracted = extractCommercialFieldsFromContent(combinedText, target.location);
    const domain = extractDomain(link.url);

    const matchDesc = sanitizeWebString(
      link.description ||
        (scrapedMarkdown ? scrapedMarkdown.slice(0, 260) : '') ||
        link.title
    ).slice(0, 320);

    const sourceEntry: SupplierResearchSource = {
      title: link.title || domain,
      url: link.url,
      snippet: sanitizeWebString(link.description || scrapedMarkdown.slice(0, 200)).slice(0, 240),
      domain
    };

    const candidatePartial: Partial<StructuredSupplierCandidate> = {
      candidateId: `cand_${Date.now()}_${index}`,
      supplierName,
      officialWebsite: `https://${domain}`,
      productPageUrl: link.url,
      productMatchDescription: matchDesc || `${link.title} (${domain})`,
      listedPrice: extracted.listedPrice,
      currency: 'INR',
      priceType: extracted.priceType,
      packSize: extracted.packSize,
      minimumOrderQuantity: extracted.minimumOrderQuantity,
      publishedLeadTime: extracted.publishedLeadTime,
      publishedDeliveryArea: extracted.publishedDeliveryArea,
      contactPhone: extracted.contactPhone,
      contactEmail: extracted.contactEmail,
      businessAddress: extracted.businessAddress,
      sourceUrls: [sourceEntry],
      researchTimestamp: timestamp
    };

    const evalResult = evaluateSupplierEvidence(candidatePartial, {
      productName: target.productName,
      brand: target.brand,
      location: target.location
    });

    return {
      ...candidatePartial,
      fieldVerification: evalResult.fieldVerification,
      verificationCategory: evalResult.verificationCategory,
      validationReasons: evalResult.validationReasons
    } as StructuredSupplierCandidate;
  }

  /**
   * Scrapes an individual source URL for deep inspection via POST /v1/scrapes
   * Uses official request body: { url_to_scrape: url, formats: ["markdown"] }
   */
  async scrapeSourceUrl(
    url: string,
    shopId: string
  ): Promise<{ success: boolean; data?: any; error?: string }> {
    if (!this.isConfigured()) {
      return { success: false, error: 'OLOSTEP_API_KEY_NOT_CONFIGURED' };
    }
    if (!isValidWebSourceUrl(url)) {
      return { success: false, error: 'INVALID_URL' };
    }
    if (!this.checkRateLimit(shopId)) {
      return { success: false, error: 'RATE_LIMIT_EXCEEDED' };
    }

    try {
      const res = await this.postToOlostep(
        'scrapes',
        {
          url_to_scrape: url,
          formats: ['markdown']
        },
        12000
      );
      const data = res.data;
      const md =
        data?.result?.markdown_content ||
        data?.result?.text_content ||
        data?.markdown_content ||
        data?.markdown ||
        data?.text ||
        '';
      return {
        success: true,
        data: {
          title: sanitizeWebString(data?.result?.page_metadata?.title || data?.title || extractDomain(url)),
          markdown: sanitizeWebString(String(md).slice(0, 4000)),
          url,
          statusCode: data?.result?.page_metadata?.status_code || res.status
        }
      };
    } catch (err: any) {
      return {
        success: false,
        error: redactSecrets(err?.message || 'Failed to scrape source', this.getEffectiveApiKey())
      };
    }
  }

  /**
   * Extracts supplier candidates from unstructured text blocks
   */
  private extractCandidatesFromText(
    text: string,
    sources: SupplierResearchSource[],
    target: OlostepResearchInput,
    timestamp: string
  ): StructuredSupplierCandidate[] {
    const candidates: StructuredSupplierCandidate[] = [];
    const lines = text.split(/\n\n+/);

    for (let i = 0; i < lines.length; i++) {
      const block = lines[i].trim();
      if (!block || block.length < 15) continue;

      const nameMatch = block.match(
        /(?:(?:Supplier|Distributor|Company|Dealer|Vendor|Wholesaler)\s*(?:Name)?[:\-]\s*|\d+\.\s*\*{0,2})([A-Z0-9][A-Za-z0-9\s&.,'()-]{3,50})/i
      );
      const supplierName = nameMatch ? sanitizeWebString(nameMatch[1]) : '';
      if (!supplierName || supplierName.toUpperCase() === 'NOT_FOUND') continue;

      const extracted = extractCommercialFieldsFromContent(block, target.location);
      const urlMatch = block.match(/https?:\/\/[^\s)"]+/);
      const officialWebsite = urlMatch ? urlMatch[0] : (sources[0]?.url || null);

      const candidateSources =
        sources.length > 0
          ? sources
          : officialWebsite && isValidWebSourceUrl(officialWebsite)
            ? [{ title: supplierName, url: officialWebsite, domain: extractDomain(officialWebsite) }]
            : [];

      const candidateObj: Partial<StructuredSupplierCandidate> = {
        candidateId: `cand_${Date.now()}_${i}`,
        supplierName,
        officialWebsite,
        productPageUrl: officialWebsite,
        productMatchDescription: sanitizeWebString(block.slice(0, 300)),
        listedPrice: extracted.listedPrice,
        currency: 'INR',
        priceType: extracted.priceType,
        packSize: extracted.packSize,
        minimumOrderQuantity: extracted.minimumOrderQuantity,
        publishedLeadTime: extracted.publishedLeadTime,
        publishedDeliveryArea: extracted.publishedDeliveryArea,
        contactPhone: extracted.contactPhone,
        contactEmail: extracted.contactEmail,
        businessAddress: extracted.businessAddress,
        sourceUrls: candidateSources,
        researchTimestamp: timestamp
      };

      const evalResult = evaluateSupplierEvidence(candidateObj, {
        productName: target.productName,
        brand: target.brand,
        location: target.location
      });

      candidates.push({
        ...candidateObj,
        fieldVerification: evalResult.fieldVerification,
        verificationCategory: evalResult.verificationCategory,
        validationReasons: evalResult.validationReasons
      } as StructuredSupplierCandidate);
    }

    return candidates;
  }

  private buildCandidateFromRaw(
    raw: any,
    sources: SupplierResearchSource[],
    target: OlostepResearchInput,
    timestamp: string,
    index: number = 0
  ): StructuredSupplierCandidate | null {
    const rawName = sanitizeWebString(
      raw.supplierName || raw.supplier_name || raw.company_name || raw.name || ''
    );
    if (!rawName || rawName.toUpperCase() === 'NOT_FOUND') return null;

    const cleanNotFound = (val: any): string | null => {
      if (val === null || val === undefined) return null;
      const str = sanitizeWebString(String(val));
      if (!str || str.toUpperCase() === 'NOT_FOUND' || str.toLowerCase() === 'null' || str.toLowerCase() === 'n/a') {
        return null;
      }
      return str;
    };

    const parseNumericField = (val: any): number | null => {
      if (val === null || val === undefined || val === 'NOT_FOUND') return null;
      if (typeof val === 'number') return Number.isFinite(val) && val > 0 ? val : null;
      const cleaned = String(val).replace(/[^0-9.]/g, '');
      const num = parseFloat(cleaned);
      return Number.isFinite(num) && num > 0 ? num : null;
    };

    const candidateSources: SupplierResearchSource[] = [];
    if (Array.isArray(raw.sources) && raw.sources.length > 0) {
      for (const s of raw.sources) {
        if (typeof s === 'string' && isValidWebSourceUrl(s)) {
          candidateSources.push({ title: extractDomain(s), url: s, domain: extractDomain(s) });
        } else if (s && typeof s === 'object' && isValidWebSourceUrl(s.url)) {
          candidateSources.push({
            title: sanitizeWebString(s.title || extractDomain(s.url)),
            url: s.url,
            snippet: sanitizeWebString(s.snippet || ''),
            domain: extractDomain(s.url)
          });
        }
      }
    }

    const singleSourceUrl = cleanNotFound(raw.sourceUrl || raw.source_url || raw.productPageUrl || raw.product_page_url || raw.officialWebsite || raw.website);
    if (singleSourceUrl && isValidWebSourceUrl(singleSourceUrl) && !candidateSources.some(s => s.url === singleSourceUrl)) {
      candidateSources.push({
        title: rawName,
        url: singleSourceUrl,
        domain: extractDomain(singleSourceUrl)
      });
    }

    if (sources.length > 0) {
      for (const s of sources) {
        if (!candidateSources.some(cs => cs.url === s.url)) {
          candidateSources.push(s);
        }
      }
    }

    const listedPrice = parseNumericField(raw.listedPrice ?? raw.listed_price ?? raw.price);
    const minimumOrderQuantity = parseNumericField(raw.minimumOrderQuantity ?? raw.minimum_order_quantity ?? raw.moq);
    const packSize = parseNumericField(raw.packSize ?? raw.pack_size);

    const priceType = listedPrice
      ? raw.priceType === 'ESTIMATED_WHOLESALE'
        ? 'ESTIMATED_WHOLESALE'
        : 'PUBLIC_LISTED'
      : 'NOT_FOUND';

    const officialWebsite = cleanNotFound(raw.officialWebsite || raw.official_website || raw.website);
    const productPageUrl = cleanNotFound(raw.productPageUrl || raw.product_page_url || raw.sourceUrl || raw.source_url) || candidateSources[0]?.url || null;

    const candidateObj: Partial<StructuredSupplierCandidate> = {
      candidateId: raw.candidateId || `cand_${Date.now()}_${index}`,
      supplierName: rawName,
      officialWebsite: officialWebsite && isValidWebSourceUrl(officialWebsite) ? officialWebsite : null,
      productPageUrl: productPageUrl && isValidWebSourceUrl(productPageUrl) ? productPageUrl : null,
      productMatchDescription:
        cleanNotFound(raw.productMatchDescription || raw.product_match_description || raw.description) ||
        `${target.productName} supplier listing`,
      listedPrice,
      currency: cleanNotFound(raw.currency) || 'INR',
      priceType,
      packSize,
      minimumOrderQuantity,
      publishedLeadTime: cleanNotFound(raw.publishedLeadTime || raw.published_lead_time || raw.leadTime),
      publishedDeliveryArea: cleanNotFound(raw.publishedDeliveryArea || raw.published_delivery_area || raw.deliveryArea),
      contactPhone: cleanNotFound(raw.contactPhone || raw.contact_phone || raw.phone),
      contactEmail: cleanNotFound(raw.contactEmail || raw.contact_email || raw.email),
      businessAddress: cleanNotFound(raw.businessAddress || raw.business_address || raw.address),
      sourceUrls: candidateSources,
      researchTimestamp: timestamp
    };

    const evalResult = evaluateSupplierEvidence(candidateObj, {
      productName: target.productName,
      brand: target.brand,
      location: target.location
    });

    return {
      ...candidateObj,
      fieldVerification: evalResult.fieldVerification,
      verificationCategory: evalResult.verificationCategory,
      validationReasons: evalResult.validationReasons
    } as StructuredSupplierCandidate;
  }

  /**
   * Records a research activity trace for observability & demo
   */
  private recordTrace(shopId: string, trace: SupplierResearchTrace) {
    const list = tracesMap.get(shopId) || [];
    list.unshift(trace);
    if (list.length > 50) list.pop(); // keep last 50
    tracesMap.set(shopId, list);
  }

  /**
   * Retrieves recent traces for a shop
   */
  getRecentTraces(shopId: string): SupplierResearchTrace[] {
    return tracesMap.get(shopId) || [];
  }

  /**
   * Creates an empty trace structure
   */
  private createEmptyTrace(
    shopId: string,
    query: string,
    status: SupplierResearchOutcomeStatus,
    finalOutcome?: string
  ): SupplierResearchTrace {
    return {
      id: `trace_${Date.now()}`,
      shopId,
      query,
      toolUsed: 'searches',
      endpointsCalled: [],
      durationMs: 0,
      providerRequestId: null,
      searchResultsCount: 0,
      urlsScraped: [],
      sourcesDiscovered: 0,
      extractedCandidatesCount: 0,
      rejectedCandidatesCount: 0,
      creditsConsumed: null,
      sourceUrls: [],
      timestamp: new Date().toISOString(),
      status,
      finalOutcome,
      productContext: {
        productName: query
      }
    };
  }

  /**
   * Human Approval & Mapping Execution Gate
   * Enforces:
   * 1. Idempotency protection (never duplicate on retry)
   * 2. Shop tenant isolation
   * 3. Role authorization (Owner / Manager only)
   * 4. Does not duplicate suppliers or mappings
   * 5. Does not automatically overwrite preferred supplier unless explicitly approved
   * 6. Strict procurement boundaries: NEVER creates PO, NEVER pays, NEVER changes stock!
   */
  async approveSupplierMapping(
    payload: SupplierMappingApprovalPayload,
    actor: { uid: string; name?: string; role?: string; shopId: string },
    dbServices: {
      findSupplierByNameOrPhone: (shopId: string, name: string, phone: string) => Promise<Supplier | null>;
      createSupplier: (shopId: string, data: any, user: any) => Promise<string>;
      findActiveMapping: (shopId: string, supplierId: string, productId: string) => Promise<SupplierProductMapping | null>;
      addMapping: (shopId: string, data: any, user: any) => Promise<{ mappingId: string }>;
      logAudit: (shopId: string, action: string, targetType: string, targetId: string, details: string, user: any, metadata?: any) => Promise<void>;
    }
  ): Promise<{
    success: boolean;
    supplierId: string;
    mappingId: string;
    isIdempotentReplay?: boolean;
    message: string;
  }> {
    const { idempotencyKey, shopId, productId, mappingData, supplierData, supplierId: providedSupplierId } = payload;

    // 1. Check Idempotency Cache
    if (idempotencyKey && approvalIdempotencyMap.has(idempotencyKey)) {
      const cached = approvalIdempotencyMap.get(idempotencyKey)!;
      return {
        success: true,
        supplierId: cached.supplierId,
        mappingId: cached.mappingId,
        isIdempotentReplay: true,
        message: 'Mapping was already approved and created with this idempotency key. No duplicate action performed.'
      };
    }

    // 2. Tenant Isolation Check
    if (!shopId || shopId !== actor.shopId) {
      throw new Error(`Cross-shop access denied: user belongs to shop "${actor.shopId}", not "${shopId}".`);
    }

    // 3. Role Authorization (Owner or Manager only)
    const role = (actor.role || '').toUpperCase();
    if (role !== 'OWNER' && role !== 'MANAGER' && role !== 'ADMIN') {
      throw new Error('Unauthorized: Only Shop Owners and Managers can approve supplier mappings.');
    }

    // 4. Resolve or Create Supplier
    let targetSupplierId = providedSupplierId;
    if (!targetSupplierId) {
      if (!supplierData || !supplierData.supplierName || !supplierData.phone) {
        throw new Error('Supplier name and phone number are required to create a supplier record.');
      }

      // Check if duplicate supplier already exists by name or phone
      const existing = await dbServices.findSupplierByNameOrPhone(shopId, supplierData.supplierName, supplierData.phone);
      if (existing) {
        targetSupplierId = existing.supplierId;
      } else {
        targetSupplierId = await dbServices.createSupplier(shopId, {
          supplierName: supplierData.supplierName.trim(),
          phone: supplierData.phone.trim(),
          email: supplierData.email?.trim() || undefined,
          address: supplierData.address?.trim() || undefined,
          city: supplierData.city?.trim() || undefined,
          gstNumber: supplierData.gstNumber?.trim() || undefined,
          notes: 'Discovered and approved via Olostep Live Supplier Intelligence'
        }, actor);
      }
    }

    // 5. Check Duplicate Mapping
    const existingActiveMapping = await dbServices.findActiveMapping(shopId, targetSupplierId, productId);
    if (existingActiveMapping) {
      throw new Error(`An active mapping between this supplier and product already exists (Mapping ID: ${existingActiveMapping.mappingId}).`);
    }

    // 6. Save the Mapping
    const mappingResult = await dbServices.addMapping(shopId, {
      supplierId: targetSupplierId,
      productId,
      supplierProductCode: mappingData.supplierProductCode || undefined,
      purchasePrice: typeof mappingData.purchasePrice === 'number' && mappingData.purchasePrice > 0 ? mappingData.purchasePrice : null,
      packSize: mappingData.packSize > 0 ? mappingData.packSize : 1,
      minimumOrderQuantity: typeof mappingData.minimumOrderQuantity === 'number' && mappingData.minimumOrderQuantity > 0 ? mappingData.minimumOrderQuantity : null,
      leadTimeDays: typeof mappingData.leadTimeDays === 'number' && mappingData.leadTimeDays >= 0 ? mappingData.leadTimeDays : null,
      isPreferred: Boolean(mappingData.isPreferred),
      isActive: true
    }, actor);

    // 7. Audit Log
    await dbServices.logAudit(
      shopId,
      'SUPPLIER_INTELLIGENCE_MAPPING_APPROVED',
      'SupplierProductMapping',
      mappingResult.mappingId,
      `Owner/Manager ${actor.name || actor.uid} approved supplier mapping for product ${productId} from Olostep research.`,
      actor,
      {
        candidateId: payload.candidateId,
        supplierId: targetSupplierId,
        isPreferred: mappingData.isPreferred,
        purchasePrice: mappingData.purchasePrice,
        approvalNotes: payload.approvalNotes
      }
    );

    // Update trace with human approval metadata
    const traces = tracesMap.get(shopId) || [];
    const activeTrace = traces.find(t => t.productContext.productId === productId) || traces[0];
    if (activeTrace) {
      activeTrace.humanApprovalIdentity = `${actor.name || actor.uid} (${role})`;
      activeTrace.humanApprovalTimestamp = new Date().toISOString();
      activeTrace.mappingActionOutcome = `Mapping ${mappingResult.mappingId} established with supplier ${targetSupplierId}`;
    }

    const output = {
      success: true,
      supplierId: targetSupplierId,
      mappingId: mappingResult.mappingId,
      message: 'Supplier and product mapping successfully established from verified intelligence.'
    };

    // Store in idempotency cache
    if (idempotencyKey) {
      approvalIdempotencyMap.set(idempotencyKey, {
        timestamp: new Date().toISOString(),
        supplierId: targetSupplierId,
        mappingId: mappingResult.mappingId,
        result: output
      });
    }

    return output;
  }
}

// Export singleton instance
export const olostepService = new OlostepService();
