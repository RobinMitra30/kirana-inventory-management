# PHASE 20.9 — PERMANENT PURCHASE → GRN → INVENTORY → POS STOCK RECONCILIATION REPORT

**Date:** 2026-11-27  
**Application:** KiranaReorderAgent  
**Firebase Project ID:** `gen-lang-client-0883711283`  
**Firestore Database ID:** `ai-studio-kiranainventorym-e93a6e3b-4cfa-4afe-8808-08136ddd2ca0`

---

## 1. Executive Summary

This report documents the permanent root-cause resolution for the Purchase Order (`PO`) → Goods Receipt Note (`GRN`) → Physical Inventory (`stocks`) → Stock Ledger (`stockMovements`) → Reorder Engine → POS Billing synchronization defects observed across KiranaReorderAgent (including `PO-2026-461` scenarios, generic `'Product'` ledger labels, and POS checkout `Insufficient stock` errors).

All inventory calculation, GRN receipt, sales deduction, product identity resolution, and reconciliation logic has been consolidated into a single authoritative domain module (`/src/utils/inventory.ts`), wired into all transactional Firestore services (`/src/services/store.ts`, `/src/services/reorderEngine.ts`, `/src/services/inventoryValuationService.ts`) and synchronized across all React pages (`Dashboard`, `InventoryDashboard`, `InventoryControl`, `InventoryPage`, `StockMovements`, `OrdersPage`, `ReorderRecommendationsPage`, `ReportsPage`, `BillingPage`).

---

## 2. Root Cause Analysis

Inspection of the end-to-end data flow uncovered seven concrete defects causing ledger/UI/POS divergence:

1. **Divergent Stock Document Key Schemes (`stocks` collection):**
   - `POService.updateStatus` previously created placeholder `stocks` documents using random Firestore auto-IDs (`physicalStock: 0`, `incomingQuantity > 0`).
   - Legacy `GoodsReceiptService.receiveGoods` wrote `stocks` at `${shopId}_${productId}` (omitting `projectId`), whereas `InventoryService`, `SalesBillingService`, and UI readers queried `${projectId}_${productId}` or `${shopId}_${MAIN_WAREHOUSE}_${productId}`.
2. **Faulty `Math.max` Band-Aid & Placeholder Confusion (`src/utils/inventory.ts`):**
   - Previously, `calculateStockForProduct` resolved `Math.max(authoritativeStock, ledgerStock)`, which temporarily hid missing writes during GRN but caused sold items (where `authoritativeStock` dropped below historical `STOCK_IN` ledger sums) to revert upward—or failed when `stocks` doc keys differed from what POS read.
   - `0`-qty incoming placeholder docs masked unposted legacy `STOCK_IN` movements lacking `projectId`.
3. **Divergent Local Stock Math in UI & Engines:**
   - `InventoryDashboard.tsx` maintained a separate `calculateHistoricalStock` implementation instead of `calculateStockForProduct`.
   - `ReorderCalculationEngine` did not scope by `shopId` or receive `movements`/`grns`, computing stock differently from Dashboard and Inventory Control.
   - `InventoryValuationService` summed raw `stocks` arrays without deduplicating legacy/canonical multi-key documents.
4. **Partial GRN Completion Loop Bug & Status Naming Drift:**
   - Partial GRN transitions previously risked evaluating completion only over submitted receipt lines instead of *all* line items on the PO, and status values drifted between legacy `'PARTIAL_RECEIVED'` / `'RECEIVED'` and `'PARTIALLY_RECEIVED'` / `'FULLY_RECEIVED'`.
5. **Non-Transactional Reads Inside POS Transaction & Double-Submit Risk:**
   - `SalesBillingService.finalizeInvoice` performed non-transactional `getDocs` queries inside `runTransaction` and lacked a deterministic checkout idempotency guard.
   - `OrdersPage` Receive Goods dialog lacked a double-submit lock and idempotency key.
6. **Generic `'Product'` / Missing `sku`/`uom` Propagation:**
   - PO creation, GRN receipt, manual adjustments, and `StockMovements.tsx` fell back to `'Product'` or `'Unknown'` instead of resolving canonical name/SKU/UOM from the `products` catalog.
7. **Shop Identity Field Mismatch in POS (`BillingPage.tsx`):**
   - `BillingPage.tsx` referenced non-existent `shop?.id` / `shop?.name` instead of `shop?.shopId` / `shop?.shopName` defined on `Shop` (`src/types.ts`).

---

## 3. Canonical Architecture & Schema Contract

All services and UI modules now obey a strict canonical schema contract:

| Collection | Canonical Document ID / Key Fields | Authoritative Invariants |
|---|---|---|
| `stocks` | `${shopId}_MAIN_WAREHOUSE_${productId}` (canonical), fallback read support for `${shopId}_${productId}` and `MAIN_WAREHOUSE_${productId}` | `shopId`, `projectId: 'MAIN_WAREHOUSE'`, `warehouseId: 'MAIN_WAREHOUSE'`, `productId`, `productName`, `sku`, `uom`, `physicalStock`, `quantity`, `reservedStock`, `availableStock = max(0, physicalStock - reservedStock)`, `incomingQuantity`, `unitCost`, `inventoryValue`. |
| `stockMovements` | Auto-ID or deterministic reference entry | `shopId`, `projectId` (defaults to `'MAIN_WAREHOUSE'` for store movements), `productId`, `productName` (canonical resolved, never generic `'Product'`), `sku`, `uom`, `type` (`STOCK_IN`, `SALE_OUT`, etc.; non-physical types `INCOMING_STOCK`, `PO_CREATED`, etc. contribute `0` to physical stock), `quantity`, `previousQuantity`, `newQuantity`, `currentStock`. |
| `purchaseOrders` | `id` | `shopId`, `projectId`, `status` (`DRAFT`, `PENDING`, `PRICE_VERIFICATION_REQUIRED`, `APPROVED`, `SHIPPED`, `PARTIAL_RECEIVED`, `PARTIALLY_RECEIVED`, `FULLY_RECEIVED`, `RECEIVED`, `CLOSED`, `REJECTED`, `CANCELLED`, `VOIDED`), enriched `items[]` with `productName`, `sku`, `uom`, `quantityOrdered`, `quantityReceived`. |
| `goodsReceipts` | `id` (`grn_${shopId}_${poId}_${idempotencyKey}` when keyed) | Immutable `receiptId`, `shopId`, `poId`, `poNumber`, `items[]` with `orderedQty`, `previouslyReceivedQty`, `newlyReceivedQty`, `rejectedQty`. |
| `salesInvoices` | `id` (`inv_${shopId}_${idempotencyKey}` when keyed) | `shopId`, `idempotencyKey`, atomic `stockBefore`/`stockAfter` on `lineItems[]`. |

---

## 4. Modified Files & Functions Inventory

| File | Key Changes Implemented |
|---|---|
| `/src/types.ts` | Added `'PARTIALLY_RECEIVED'` to `PurchaseOrder['status']` union to align TypeScript types with runtime GRN transitions. |
| `/src/utils/inventory.ts` | Authoritative SSOT domain layer: `getCanonicalStockDocId`, `getCandidateStockDocIds`, `matchesShopScope`, `filterTenantScoped`, `isGenericProductName`, `resolveProductIdentity`, `calculateMovementChange`, `isIncomingPlaceholderStock`, `resolveAuthoritativeStockRecord`, `calculateStockForProduct`, `computeGoodsReceiptTransition`, `computeSalesDeductionTransition`, `buildReconciliationPlan`. |
| `/src/services/store.ts` | Rewrote `GoodsReceiptService.receiveGoods` and `SalesBillingService.finalizeInvoice` to use transactional upfront reads, idempotency keys, pure transition helpers, and canonical + legacy stock key sync; updated `POService.updateStatus` (removed random placeholder `stocks` doc creation), `InventoryService.directStockAdjustment`/`adjustStock`, `ReorderApprovalService`, `processReturn`, `cancelInvoice`, and added `InventoryReconciliationService` (`previewReconciliation`, `applySafeReconciliation`). |
| `/src/services/reorderEngine.ts` | Added optional `shopId`, `movements`, `grns` params; applied `filterTenantScoped`; delegated `currentStock` and `incomingStock` to `calculateStockForProduct`. |
| `/src/services/inventoryValuationService.ts` | Added `deduplicateStocks(stocks, shopId?)` via `resolveAuthoritativeStockRecord`; added optional `shopId` scoping across all 4 valuation methods; standardized relative imports. |
| `/src/pages/StockMovements.tsx` | Subscribed to `ProductService`; added `shopId` tenant scoping; resolved product names/SKUs/UOMs via `resolveProductIdentity`; fixed SKU search, table `colSpan={8}`, duplicate `</motion.div>` JSX bug, and KPI inflow totals (excluding `INCOMING_STOCK`). |
| `/src/pages/InventoryControl.tsx` | Applied `filterTenantScoped` to products, passed `shopId` into `calculateStockForProduct`, aligned valuation to `stockInfo.inventoryValue`. |
| `/src/pages/BillingPage.tsx` | Fixed `shop?.shopId`/`shop?.shopName` binding, tenant-scoped product list, mapped `stockInfo.availableStock` (`shopId`-scoped), and added `checkoutIdempotencyKey` rotated per cart/checkout. |
| `/src/pages/Dashboard.tsx` | Subscribed to `MovementService` & `GRNService`; computed stock KPIs from `calculateStockForProduct(..., stocks, shopId)`; normalized `'PARTIALLY_RECEIVED'` & `'FULLY_RECEIVED'` status handling. |
| `/src/pages/ReorderRecommendationsPage.tsx` | Subscribed to `MovementService` & `GRNService` and passed them along with `shopId` to `ReorderCalculationEngine.calculateRecommendations`. |
| `/src/pages/OrdersPage.tsx` | Standardized `currentShopId`, enriched PO items on submit with `resolveProductIdentity`, normalized all PO status checks (`PARTIAL_RECEIVED`/`PARTIALLY_RECEIVED`, `RECEIVED`/`FULLY_RECEIVED`), added `isReceivingGoods` & `receiveIdempotencyKey` double-submit protection, and rendered canonical product names in Receive Goods & detail modals. |
| `/src/pages/InventoryDashboard.tsx` | Removed divergent `calculateHistoricalStock`; unified metrics and tables onto `calculateStockForProduct`; added canonical fields to manual adjustments; wired `"Stock Reconcile"` button to dry-run `previewReconciliation` modal + explicit `"Apply Safe Update(s)"` confirmation calling `applySafeReconciliation(..., { dryRun: false })`. |
| `/src/pages/InventoryPage.tsx` | Deduplicated `stocks` via `resolveAuthoritativeStockRecord` and passed `shopId` into `calculateStockForProduct`. |
| `/src/pages/ReportsPage.tsx` | Updated `materialRequirementsReport` to use `filterTenantScoped` + `calculateStockForProduct`, normalized PO statuses in procurement reports, and fixed `prod.uom` type access. |
| `/src/__tests__/kirana.test.ts` | Upgraded automated suite to directly import and test production functions across Baseline checks and Scenarios A–H. |

---

## 5. GRN & PO Integrity Fixes

- **All-Item Completion Evaluation:** `computeGoodsReceiptTransition` updates submitted items in `updatedPoItems` and evaluates `allFullyReceived = updatedPoItems.every(i => quantityReceived >= quantityOrdered)` across *every* item on the PO (preventing a PO from prematurely becoming `FULLY_RECEIVED` when an item was omitted from a partial receipt payload).
- **Rejected Quantity Exclusion:** `rejectedQty` is validated non-negative and recorded on `GoodsReceiptLineItem` and movement remarks, while only `newlyReceivedQty` increments `physicalStock` and `STOCK_IN` ledger quantity.
- **Over-Receipt & Terminal Guard:** Rejects negative quantities, `newlyReceivedQty > (ordered - previouslyReceived)`, cross-shop access (`Cross-shop access denied.`), and terminal PO statuses (`FULLY_RECEIVED`, `RECEIVED`, `CLOSED`, `CANCELLED`, `VOIDED`, `REJECTED`).
- **Transactional Atomicity & Idempotency:** `GoodsReceiptService.receiveGoods` reads PO, candidate stock keys, and idempotency GRN doc upfront inside `runTransaction`, computes the transition deterministically, writes the canonical stock doc + syncs any legacy doc IDs, writes `STOCK_IN` ledger movements, and records `GoodsReceipt` atomically before issuing non-blocking post-commit notifications.

---

## 6. Product Name & Stock Ledger Fixes

- `resolveProductIdentity(productId, productsMap, fallback)` treats `'product'`, `'unknown'`, `'unknown product'`, `'unknown material'`, `'unnamed product'`, `'n/a'`, and blank strings as generic placeholders and resolves the authoritative catalog name, `sku`, `uom`, and price.
- `OrdersPage.tsx` enriches line items on PO creation; `computeGoodsReceiptTransition` and `computeSalesDeductionTransition` enrich line items, stock docs, and `stockMovements`; `StockMovements.tsx` resolves missing/generic names on display and export via live `ProductService` subscription.
- Legacy movements missing `projectId` are attributed to `MAIN_WAREHOUSE` only for Main Store stock reads (`calculateStockForProduct`) without deleting historical records.

---

## 7. Reconciliation Utility & Dry-Run Results

- `buildReconciliationPlan` scans tenant-scoped products, stocks, movements, purchase orders, and GRNs in read-only `dryRun: true` mode and emits structured `CREATE_OR_UPDATE_STOCK`, `ENRICH_MOVEMENT`, and `ENRICH_PO_ITEM` actions without ever deleting records or resetting positive physical stock to zero.
- `InventoryReconciliationService.applySafeReconciliation(shopId, { dryRun = true, user })` enforces `dryRun: true` by default and commits batched updates only when explicitly triggered after preview confirmation in `InventoryDashboard.tsx`.
- **Unit-level verification (`Scenario D` & `Scenario F`):** Confirmed `buildReconciliationPlan` identifies unposted `STOCK_IN` movements with `0`-qty incoming placeholder stock, generates canonical `${shopId}_MAIN_WAREHOUSE_${productId}` stock writes, enriches generic `'Product'` / missing `projectId` movements, and repairs PO items lacking names/SKUs. Live production Firestore execution was **not run** (requires authenticated browser session).

---

## 8. Cross-Module Parity Verification

Static code audit and unit suite verification confirm all modules call the same domain functions:
- **Inventory SSOT:** `Dashboard`, `InventoryDashboard`, `InventoryControl`, `InventoryPage`, `ReorderEngine`, `ReportsPage`, and `BillingPage` all compute physical/available/incoming stock through `calculateStockForProduct` (`src/utils/inventory.ts`) with explicit `shopId` scoping.
- **Valuation Deduplication:** `InventoryValuationService` deduplicates `stocks` by `productId::projectId` using `resolveAuthoritativeStockRecord`.
- **POS Checkout Parity:** `BillingPage` displays `stockInfo.availableStock` and `SalesBillingService.finalizeInvoice` validates/deducts via `computeSalesDeductionTransition` using the same authoritative stock resolution order (`getCandidateStockDocIds`) and writes `SALE_OUT` movements with `projectId: 'MAIN_WAREHOUSE'`.

---

## 9. Automated Test Suite Coverage & Exact Observed Outputs

Command executed: `npm test` (`tsx src/__tests__/kirana.test.ts`)

**Status:** **PASSED** (`Passed=10, Failed=0`, exit code `0`)

Observed output:
```text
====================================================
Starting KiranaReorderAgent Production QA Suite
====================================================
  [PASS] Baseline: Sales Import Validation & Duplicate Detection
  [PASS] Baseline: calculateMovementChange strictly excludes non-physical types
  [PASS] Scenario A: Full PO -> GRN receipt updates stock, movement, and ReorderEngine
  [PASS] Scenario B: Multi-item partial GRN & rejected qty handling
  [PASS] Scenario C: Terminal PO receipt guard, over-receipt guard, & placeholder exclusion
  [PASS] Scenario D: Product name resolution & non-destructive reconciliation plan
  [PASS] Scenario E: POS sale deducts stock atomically and does not revert via Math.max
  [PASS] Scenario F: Legacy PO-2026-461 recovery + cross-module valuation & reorder parity
  [PASS] Scenario G: Strict multi-tenant isolation across shops
  [PASS] Scenario H: UOM integrity (kg, pcs, pack) preserved end-to-end
====================================================
Test Execution Summary: Passed=10, Failed=0
====================================================
```

---

## 10. Build, Typecheck & Emulator/UI Verification Status

| Check | Status | Exact Observed Details |
|---|---|---|
| Production Unit & Domain Suite (`npm test`) | **PASSED** | `Passed=10, Failed=0` testing `calculateStockForProduct`, `computeGoodsReceiptTransition`, `computeSalesDeductionTransition`, `resolveProductIdentity`, `buildReconciliationPlan`, `ReorderCalculationEngine`, `InventoryValuationService`, and tenant isolation. |
| Production Bundle (`vite build && esbuild server.ts ...` via `compile_applet`) | **PASSED** | Exit code `0`, `1031 modules transformed`, client Vite bundle and `dist/server.cjs` built cleanly. |
| TypeScript Typecheck (`tsc --noEmit` via `lint_applet`) | **PASSED** | Exit code `0`, zero TypeScript diagnostics across `src/` and `src/__tests__/`. |
| Firebase Firestore Emulator Integration | **BLOCKED** | Environment check confirmed `java: not found` and `no firebase.json` in `/app/applet` (`/usr/local/bin/firebase` is present, but JVM/emulator config is absent). |
| Live Browser UI & Live Firestore Database (`PO-2026-461` live check) | **NOT TESTED** | Interactive browser login/click-through and live Firestore queries against `ai-studio-kiranainventorym-e93a6e3b-4cfa-4afe-8808-08136ddd2ca0` were not executed from this headless verification environment. |

---

## 11. Performance, Scale & Concurrency Considerations

- **Bounded Transactional Reads:** Both `GoodsReceiptService.receiveGoods` and `SalesBillingService.finalizeInvoice` read only the specific PO/invoice/idempotency doc and candidate `stocks` keys per product upfront inside `runTransaction`, eliminating `getDocs` collection scans inside Firestore transactions and avoiding contention stalls.
- **Retry / Double-Click Idempotency:** Deterministic idempotency keys (`checkoutIdempotencyKey` in `BillingPage`, `receiveIdempotencyKey` in `OrdersPage`) prevent duplicate invoice deductions or duplicate GRNs under rapid double-clicks or network retries.
- **Batch Chunking in Reconciliation:** `InventoryReconciliationService.applySafeReconciliation` chunks Firestore `writeBatch` operations (safely under the 500-op Firestore batch limit) so large catalogs reconcile reliably.

---

## 12. Known Limitations & Operational Prerequisites

1. **Historical Data Backfill Requirement:** Existing legacy records in Firestore (such as unposted `STOCK_IN` movements or `0`-qty placeholder `stocks` docs created before Phase 20.9, e.g., `PO-2026-461`) will dynamically display recovered quantities on Stock/POS pages via `calculateStockForProduct`, and running **"Stock Reconcile"** -> **"Apply Safe Update(s)"** in `InventoryDashboard` is recommended once per store to persist canonical `stocks` docs and enrich historical `stockMovements`/`purchaseOrders` metadata.
2. **Firestore Security Rules / Emulator Suite:** Full Firestore transaction rule/integration replay requires a local JVM + `firebase.json` emulator configuration or authenticated QA session against staging.
3. **Offline / Multi-Cashier Concurrency:** Concurrent POS cashiers billing the *exact same* SKU simultaneously rely on Firestore optimistic concurrency transaction retries (`runTransaction`), bounded by client retry behavior.

---

## 13. Final Go / No-Go Recommendation

**Recommendation: CONDITIONAL GO (Ready for Staging / Authenticated QA Verification)**

- **Verified Ready:** Domain SSOT math, GRN/PO/POS transition logic, multi-tenant scoping, UOM preservation, automated regression coverage (`10/10` passing), zero-error TypeScript (`tsc --noEmit`), and clean Vite/esbuild production compilation (`dist/`).
- **Required Pre-Signoff Gate:** Execute one authenticated browser verification pass in the running app:
  1. Open **Inventory Dashboard** → click **Stock Reconcile** → verify the dry-run preview modal shows accurate canonical updates for any legacy `PO-2026-461` items → click **Apply Safe Update(s)**.
  2. Confirm **Dashboard**, **Inventory Control**, **Stock Movements**, **Reorder Recommendations**, and **POS Billing** show identical physical/available counts and canonical grocery names (no generic `'Product'`).
  3. Complete one live POS sale (e.g., qty `2`) and verify stock decrements persistently across page reload and receipts.
