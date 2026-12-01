import { MAIN_WAREHOUSE_PROJECT_ID, Vendor, Supplier } from '../types';

/**
 * Checks if a string looks like a raw database ID (Firestore auto ID, UUID, or internal code like vendor_001, site_009, MAT_001)
 */
export function isRawId(val?: string | null): boolean {
  if (!val) return true;
  const s = val.trim();
  if (!s) return true;
  // Internal ID prefix patterns
  if (/^(vendor_|warehouse_|site_|MAT_|CAT_|uid_|prod_|proj_|req_|po_|grn_|dc_|ret_|task_|issue_)/i.test(s)) {
    return true;
  }
  // Firestore auto-generated ID or random UUID: 15+ alphanumeric chars without spaces
  if (s.length >= 15 && /^[A-Za-z0-9_-]+$/.test(s) && !s.includes(' ')) {
    return true;
  }
  return false;
}

/**
 * Safely get project display name
 */
export function getSafeProjectName(
  projectId?: string | null,
  projectObj?: { name?: string; projectName?: string; label?: string } | null,
  fallbackName?: string | null
): string {
  if (projectId === MAIN_WAREHOUSE_PROJECT_ID || projectId === 'warehouse_001' || projectId === 'MAIN_WAREHOUSE') {
    return 'Main Warehouse';
  }
  if (projectObj?.name && !isRawId(projectObj.name)) return projectObj.name;
  if (projectObj?.projectName && !isRawId(projectObj.projectName)) return projectObj.projectName;
  if (projectObj?.label && !isRawId(projectObj.label)) return projectObj.label;
  if (fallbackName && !isRawId(fallbackName)) return fallbackName;
  if (projectId && !isRawId(projectId)) return projectId;
  return 'Unknown Project';
}

/**
 * Safely get vendor display name
 */
export function getSafeVendorName(
  vendorId?: string | null,
  vendorObj?: { name?: string; vendorName?: string } | null,
  fallbackName?: string | null
): string {
  if (vendorObj?.name && !isRawId(vendorObj.name)) return vendorObj.name;
  if (vendorObj?.vendorName && !isRawId(vendorObj.vendorName)) return vendorObj.vendorName;
  if (fallbackName && !isRawId(fallbackName)) return fallbackName;
  if (vendorId && !isRawId(vendorId)) return vendorId;
  return 'Unknown Vendor';
}

function isGeneratedName(name: string): boolean {
  if (!name) return true;
  const trimmed = name.trim();
  if (/^Material [A-Za-z0-9]+$/i.test(trimmed)) return true;
  if (/^Construction Material [A-Za-z0-9]+$/i.test(trimmed)) return true;
  if (/^Unknown Material/i.test(trimmed)) return true;
  if (/^Unknown Product/i.test(trimmed)) return true;
  if (/^[a-zA-Z0-9]{20}$/.test(trimmed)) return true;
  return false;
}

/**
 * Safely get product/material display name
 */
export function getSafeProductName(
  productId?: string | null,
  productObj?: { name?: string; productName?: string; description?: string } | null,
  fallbackName?: string | null
): string {
  if (productObj?.name && !isRawId(productObj.name) && !isGeneratedName(productObj.name)) return productObj.name;
  if (productObj?.productName && !isRawId(productObj.productName) && !isGeneratedName(productObj.productName)) return productObj.productName;
  if (fallbackName && !isRawId(fallbackName) && !isGeneratedName(fallbackName)) return fallbackName;
  return 'Product not found';
}

/**
 * Safely get warehouse / site display name
 */
export function getSafeWarehouseName(
  warehouseId?: string | null,
  warehouseObj?: { name?: string; warehouseName?: string } | null,
  fallbackName?: string | null
): string {
  if (warehouseId === MAIN_WAREHOUSE_PROJECT_ID || warehouseId === 'warehouse_001' || warehouseId === 'MAIN_WAREHOUSE') {
    return 'Main Warehouse';
  }
  if (warehouseObj?.name && !isRawId(warehouseObj.name)) return warehouseObj.name;
  if (warehouseObj?.warehouseName && !isRawId(warehouseObj.warehouseName)) return warehouseObj.warehouseName;
  if (fallbackName && !isRawId(fallbackName)) return fallbackName;
  if (warehouseId && !isRawId(warehouseId)) return warehouseId;
  return 'Main Warehouse';
}

/**
 * Safely get site display name
 */
export function getSafeSiteName(
  siteId?: string | null,
  siteObj?: { name?: string; siteName?: string; location?: string } | null,
  fallbackName?: string | null
): string {
  if (siteObj?.name && !isRawId(siteObj.name)) return siteObj.name;
  if (siteObj?.siteName && !isRawId(siteObj.siteName)) return siteObj.siteName;
  if (siteObj?.location && !isRawId(siteObj.location)) return siteObj.location;
  if (fallbackName && !isRawId(fallbackName)) return fallbackName;
  if (siteId && !isRawId(siteId)) return siteId;
  return 'Project Site';
}

/**
 * Safely get client display name
 */
export function getSafeClientName(
  clientId?: string | null,
  clientObj?: { name?: string; clientName?: string; companyName?: string } | null,
  fallbackName?: string | null
): string {
  if (clientObj?.name && !isRawId(clientObj.name)) return clientObj.name;
  if (clientObj?.clientName && !isRawId(clientObj.clientName)) return clientObj.clientName;
  if (clientObj?.companyName && !isRawId(clientObj.companyName)) return clientObj.companyName;
  if (fallbackName && !isRawId(fallbackName)) return fallbackName;
  if (clientId && !isRawId(clientId)) return clientId;
  return 'Standard Client';
}

/**
 * Safely get category display name
 */
export function getSafeCategoryName(
  categoryId?: string | null,
  categoryObj?: { name?: string; categoryName?: string } | null,
  fallbackName?: string | null
): string {
  if (categoryObj?.name && !isRawId(categoryObj.name)) return categoryObj.name;
  if (categoryObj?.categoryName && !isRawId(categoryObj.categoryName)) return categoryObj.categoryName;
  if (fallbackName && !isRawId(fallbackName)) return fallbackName;
  if (categoryId && !isRawId(categoryId)) return categoryId;
  return 'General Category';
}

/**
 * Safely get user display name
 */
export function getSafeUserName(
  userId?: string | null,
  userObj?: { name?: string; email?: string; displayName?: string } | null,
  fallbackName?: string | null
): string {
  if (userObj?.name && !isRawId(userObj.name)) return userObj.name;
  if (userObj?.displayName && !isRawId(userObj.displayName)) return userObj.displayName;
  if (userObj?.email && userObj.email.includes('@')) return userObj.email.split('@')[0];
  if (fallbackName && !isRawId(fallbackName) && !fallbackName.includes('uid_')) return fallbackName;
  if (userId && !isRawId(userId) && !userId.includes('uid_')) return userId;
  return 'Authorized User';
}

/**
 * Safely format document numbers (PR, PO, GRN, DC, RTW, TASK, ISSUE)
 */
export function getSafeDocumentNumber(
  type: 'PR' | 'PO' | 'GRN' | 'DC' | 'RETURN' | 'ISSUE' | 'TASK',
  docNumber?: string | null,
  docId?: string | null
): string {
  if (docNumber && !isRawId(docNumber)) return docNumber;
  if (docId && !isRawId(docId)) return docId;
  
  const numPart = docId ? Math.abs(hashCode(docId) % 10000).toString().padStart(4, '0') : '0101';
  switch (type) {
    case 'PR': return `PR-2026-${numPart}`;
    case 'PO': return `PO-2026-${numPart}`;
    case 'GRN': return `GRN-2026-${numPart}`;
    case 'DC': return `IDC-2026-${numPart}`;
    case 'RETURN': return `RTW-${numPart}`;
    case 'ISSUE': return `ISSUE-${numPart}`;
    case 'TASK': return `TASK-${numPart}`;
    default: return `DOC-${numPart}`;
  }
}

function hashCode(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash |= 0;
  }
  return hash;
}

export function supplierToVendorRecord(sup: Supplier): Vendor {
  return {
    id: sup.supplierId || (sup as any).id || '',
    shopId: sup.shopId,
    name: sup.supplierName,
    contactPerson: sup.contactPerson || '',
    email: sup.email || '',
    phone: sup.phone || '',
    alternatePhone: sup.alternatePhone,
    address: sup.address || '',
    city: sup.city,
    gstNumber: sup.gstNumber,
    categories: [],
    rating: 0,
    status: sup.isActive !== false ? 'ACTIVE' : 'INACTIVE',
    isActive: sup.isActive !== false,
    notes: sup.notes
  };
}

export function mergeVendorsAndSuppliers(
  vendors: Vendor[] = [],
  suppliers: Supplier[] = []
): Vendor[] {
  const byId = new Map<string, Vendor>();
  vendors.forEach(v => {
    if (v?.id) byId.set(v.id, v);
  });
  suppliers.forEach(sup => {
    const sid = sup?.supplierId || (sup as any)?.id || '';
    if (!sid || byId.has(sid)) return;
    byId.set(sid, supplierToVendorRecord(sup));
  });
  return Array.from(byId.values());
}

export function resolveVendorOrSupplier(
  vendorId?: string | null,
  vendors: Vendor[] = [],
  suppliers: Supplier[] = [],
  fallbackName?: string | null
): Vendor | undefined {
  if (vendorId) {
    const vend = vendors.find(v => v.id === vendorId);
    if (vend) return vend;
    const sup = suppliers.find(s => (s.supplierId || (s as any).id) === vendorId);
    if (sup) return supplierToVendorRecord(sup);
  }
  if (fallbackName && !isRawId(fallbackName)) {
    const norm = fallbackName.trim().toLowerCase();
    const byName = vendors.find(v => (v.name || '').trim().toLowerCase() === norm);
    if (byName) return byName;
    const supByName = suppliers.find(s => (s.supplierName || '').trim().toLowerCase() === norm);
    if (supByName) return supplierToVendorRecord(supByName);
    return {
      id: vendorId || '',
      name: fallbackName,
      contactPerson: '',
      email: '',
      phone: '',
      address: '',
      categories: [],
      rating: 0,
      status: 'ACTIVE',
      isActive: true
    };
  }
  return undefined;
}

