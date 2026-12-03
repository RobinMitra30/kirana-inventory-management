# PHASE 20.10 — Complete Retail Inventory Dashboard Rebuild Report

## 1. Executive Summary

Rebuilt `src/pages/InventoryDashboard.tsx` from a 2,863-line legacy Construction ERP warehouse/site view into a dedicated grocery/kirana **Retail Inventory Dashboard** backed by the canonical inventory calculation utility (`calculateStockForProduct`, `computeRetailInventoryRows`, and `filterAndSortRetailInventoryRows` in `src/utils/inventory.ts`). Cross-module subscription scoping and retail terminology were also aligned across `src/pages/StockMovements.tsx`, `src/pages/ProductsPage.tsx`, `src/components/ProductDetails.tsx`, `src/pages/InventoryControl.tsx`, `src/components/layout/Navbar.tsx`, and `src/types.ts`.

---

## 2. Files Inspected & Modified

### Inspected
- `src/pages/InventoryDashboard.tsx` (full 2,863-line pre-rebuild inspection)
- `src/utils/inventory.ts`
- `src/services/store.ts`
- `src/pages/InventoryControl.tsx`
- `src/pages/ProductsPage.tsx`
- `src/components/ProductDetails.tsx`
- `src/pages/StockMovements.tsx`
- `src/pages/BillingPage.tsx`
- `src/lib/utils.ts`
- `src/components/layout/Navbar.tsx`
- `src/types.ts`

### Modified / Rebuilt
| File | Change Summary |
| :--- | :--- |
| `src/utils/inventory.ts` | Added `computeRetailInventoryRows`, `filterAndSortRetailInventoryRows`, `getRetailReorderThreshold`, `getRetailReorderStatus`, `isActiveCatalogProduct`; hardened `resolveProductIdentity` SKU fallback to ignore `'unknown'` |
| `src/pages/InventoryDashboard.tsx` | Complete retail rebuild (6 retail summary cards, 10-column retail table, search/category/status/sort filters, CSV export, retail stock adjustment modal, non-destructive reconciliation modal, tenant-scoped subscriptions) |
| `src/pages/StockMovements.tsx` | Added `{ shopId }` options and `[shopId]` effect dependency to `MovementService.subscribe` and `ProductService.subscribe`; scoped products via `filterTenantScoped`; removed `ProjectService` dependency and `'Grand Horizon Mall'` / `'Horizon Project'` fallbacks |
| `src/pages/ProductsPage.tsx` | Added `{ shopId }` options and `filterTenantScoped` filtering; replaced `window.location.href` / `window.history.pushState` with React Router `useNavigate()` / `useSearchParams()`; updated retail catalog subtitle |
| `src/components/ProductDetails.tsx` | Replaced `window.location.href` with `useNavigate()`; updated `"Material Master Details"` copy to retail `"Product Master Details"` |
| `src/pages/InventoryControl.tsx` | Aligned reorder threshold to `getRetailReorderThreshold(product)` and updated stock adjustment `projectName` to `'Main Store'` |
| `src/components/layout/Navbar.tsx` | Updated route labels: `/inventory/dashboard` -> `Inventory Dashboard`, `/inventory/control` -> `Stock Management`, `/products` -> `Product Catalog` |
| `src/types.ts` | Added optional `reorderLevel?: number` field on `Product` interface |
| `src/__tests__/kirana.test.ts` | Added Phase 20.10 Retail Inventory Dashboard regression test cases covering all 10 required scenarios |

---

## 3. Construction-Era Logic Removed

The following construction ERP code, state, subscriptions, tabs, and UI concepts were completely removed from `src/pages/InventoryDashboard.tsx` (and cleaned up in `StockMovements.tsx`):
- Subscriptions & dependencies on `ProjectService`, `PRService` (`prs`), `MaterialRequisitionService` (`mrs`), `ProjectReturnService` (`projectReturns`), `vendors`, and `reservations`
- `"Main Warehouse Inventory"`, `"Warehouse: Main Warehouse"`, and `"Main Warehouse SSOT Audit"` sections
- Construction columns: `WAREHOUSE`, `RESERVED`, `AVAILABLE` (construction reserve breakdown), `TOTAL ISSUED`, `RETURNED`, `DAMAGED`, `PENDING PO`, `PENDING GRN`
- Legacy tabs: `warehouse-stock`, `purchase-dashboard` (`Project-wise Expenditure`, `Project Investment Rankings`), `pending-po` (`PROJECT` column), `grn-report` (`PROJECT` column), `vendor-ledger`, and `site-wise` (`Site Material Consumption`)
- Construction dialogs & copy: `"Add to Store"`, `"New Material"` (`e.g. GI Pipe`, `Estimate Unit Price`), `"Warehouse Transfer"`, `"Client Supplied Material"`
- Hardcoded `'Grand Horizon Mall'` and `'Horizon Project (...)'` location fallbacks in `StockMovements.tsx`

---

## 4. Retail Inventory Calculations & Architecture

### Single Source of Truth (`src/utils/inventory.ts`)
1. **Product Scoping**: `filterTenantScoped(products, shopId)` filtered by `isActiveCatalogProduct(product)` (excluding `INACTIVE`, `ARCHIVED`, `DISCONTINUED`, `DELETED`, and `isDeleted` records).
2. **Per-Product Stock Computation**: Calls `calculateStockForProduct(product.id, MAIN_WAREHOUSE_PROJECT_ID, movements, pos, grns, [], unitCostFallback, stocks, shopId)`:
   - **Current Stock**: Resolved from authoritative tenant-scoped `stocks` record (or unposted ledger recovery when stock doc is missing/unsynced placeholder). Pending POs and `INCOMING_STOCK` entries **never** inflate physical stock.
   - **Incoming Stock**: Remaining unreceived quantity on open POs (`DRAFT`, `PENDING`, `PRICE_VERIFICATION_REQUIRED`, `APPROVED`, `SHIPPED`, `PARTIAL_RECEIVED`, `PARTIALLY_RECEIVED`) plus unapproved GRNs (`DRAFT`, `PENDING_APPROVAL`).
   - **Available Stock**: `Math.max(0, currentStock - reservedStock)`.
   - **Reorder Level & Status**: Threshold via `getRetailReorderThreshold(product)` (`product.reorderLevel ?? product.minStockLevel ?? 10`):
     - `currentStock <= 0` -> `Out of Stock` (`OUT_OF_STOCK`)
     - `currentStock <= reorderLevel` -> `Low Stock` (`LOW_STOCK`)
     - `currentStock > reorderLevel` -> `In Stock` (`IN_STOCK`)
   - **Stock Value**: `currentStock × unitCost` (weighted average / stock unit cost / purchase price / unit price fallback).
3. **6 Retail Summary Cards** (`computeRetailInventoryRows`):
   - **Total Active Products**
   - **Total Physical Units**
   - **Total Inventory Valuation**
   - **Low Stock Products**
   - **Out of Stock Products**
   - **Incoming PO Quantity**
4. **10-Column Retail Table**:
   `Product Name` | `SKU / Barcode` | `Category` | `Current Stock` | `Incoming Stock` | `Available Stock` | `Reorder Level` | `Reorder Status` | `Stock Value` | `Actions` (`View Product` / `Adjust Stock`)

### Firestore Collections & Queries Used by `InventoryDashboard.tsx`
- `products` (`ProductService.subscribe(..., { shopId })`)
- `stocks` (`InventoryService.subscribe(..., { shopId })`, canonical doc ID `${shopId}_MAIN_WAREHOUSE_${productId}`)
- `stockMovements` (`MovementService.subscribe(..., { shopId })`, appended immutably on stock adjustments)
- `purchaseOrders` (`POService.subscribe(..., { shopId })`)
- `grns` (`GRNService.subscribe(..., { shopId })`)

---

## 5. Verification & Test Results

| Check / Test Case | Status | Details |
| :--- | :--- | :--- |
| TypeScript Type Check (`npm run lint` / `tsc --noEmit`) | **PASS** | Exit code 0, 0 errors |
| Production Build (`npm run build`) | **PASS** | Vite build succeeded cleanly |
| `kirana.test.ts` (17/17 tests, incl. 10 Retail Dashboard tests) | **PASS** | Exit code 0; verified positive stock, `Out of Stock`, `Low Stock`, PO pending != physical, partial GRN excluding rejected qty, full GRN, POS `SALE_OUT` deduction, resolved product name/SKU in ledger (never `"Product"`), Inventory Dashboard vs POS parity, and multi-shop isolation |
| `posInvoicePdf.test.ts` (11/11 tests) | **PASS** | Exit code 0 |
| Live Authenticated Browser UI & Production Firestore E2E | **NOT TESTED** | Automated test suite runs against deterministic domain/transaction fixtures in Node (`tsx`); live Firebase Auth session & interactive browser clicks were not executed in this environment |

---

## 6. Remaining Construction-Specific References Elsewhere in Codebase

For transparency, legacy ERP files outside the rebuilt Retail Inventory Dashboard still retain construction-era terminology for backward compatibility with older routes/services:
- `src/types.ts`: Legacy `UserRole` enum values (`PROJECT_MANAGER`, `SITE_SUPERVISOR`, etc.) and `MAIN_WAREHOUSE_PROJECT_ID = 'MAIN_WAREHOUSE'` identifier constant (used internally as the default store location key)
- `src/services/store.ts` & `src/services/inventoryValuationService.ts` & `src/services/dataProtectionService.ts`: Legacy construction site/warehouse transfer methods (`PRService`, `MaterialRequisitionService`, `ProjectReturnService`, `'Main Warehouse'` string fallbacks)
- `src/pages/OrdersPage.tsx`: `'Grand Horizon Mall'` default project lookup & `"Material Subtotal"` / `"Material"` table header labels
- `src/pages/ReportsPage.tsx`, `src/pages/InventoryPage.tsx`, `src/pages/ReturnsManagement.tsx`, `src/components/ReturnDetailsModal.tsx`, `src/components/DocumentTraceabilityFlow.tsx`, `src/components/VendorIntelligenceDialog.tsx`, `src/utils/displayHelpers.ts`, `src/utils/poPdfExport.ts`, `src/services/backupService.ts`: Legacy project site / warehouse / material requisition labels
- `src/components/layout/Navbar.tsx`: Legacy `/requisitions` route mapping (`'Material Requisitions'`)
