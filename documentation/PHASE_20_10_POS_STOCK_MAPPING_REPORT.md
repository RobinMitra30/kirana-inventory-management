# PHASE 20.10 — POS ZERO-STOCK MAPPING & LIVE INVENTORY CONSISTENCY REPORT

**Project:** Kirana Inventory & POS Platform  
**Firebase Project ID:** `gen-lang-client-0883711283`  
**Firestore Database ID:** `ai-studio-kiranainventorym-e93a6e3b-4cfa-4afe-8808-08136ddd2ca0`  
**Target Environment Dev URL:** `https://ais-dev-hzcfiajjlddtmktlbxems5-683644981824.asia-east1.run.app`

---

## 1. Exact Root Causes Identified

End-to-end inspection of the 10-stage data pipeline (`products` → `stocks` → `GRN` → `STOCK_IN` → Inventory Dashboard → Stock Management → POS Query → POS Card → Cart Validation → `SalesBillingService.finalizeInvoice()`) identified **five interacting defects**:

1. **Unscoped Firestore Listeners vs `firestore.rules` (`src/services/store.ts`, `src/pages/BillingPage.tsx`):**
   - `firestore.rules` enforces tenant isolation on reads (`resource.data.shopId == getUserShopId()` for non-admin users).
   - `ProductService.subscribe`, `InventoryService.subscribe`, `MovementService.subscribe`, `POService.subscribe`, and `GRNService.subscribe` subscribed to raw `collection(db, ...)` without a `where('shopId', '==', shopId)` fallback. If any document in a collection belonged to another shop, Firestore rejected the entire listener with `permission-denied`, leaving `stocks = []` / `movements = []` on POS.
   - `BillingPage.tsx` had **no loading or error state**, so failed or still-loading subscriptions silently mapped every product card to `Stock: 0`.
2. **`resolveAuthoritativeStockRecord` 0-Quantity Canonical Doc Shadowing & Location Alias Drift (`src/utils/inventory.ts`):**
   - `resolveAuthoritativeStockRecord` previously scored `!isIncomingPlaceholderStock` (`+10000`) and canonical doc ID (`+1000`) regardless of `physicalStock`. Whenever a `0`-quantity canonical document (`${shopId}_MAIN_WAREHOUSE_${productId}` with `incomingQuantity: 0`) coexisted with a positive legacy stock document (`${shopId}_${productId}` or a random-ID doc with `physicalStock: 15`), it selected the `0`-quantity canonical document.
   - Stock and movement records using Main Store aliases (`MAIN_WAREHOUSE`, `main-warehouse`, `warehouse_001`, `Main Warehouse`, `Main Store`, `Store-01`, or `warehouseId === 'MAIN_WAREHOUSE'`) were not normalized uniformly across all modules.
3. **`calculateStockForProduct` Unposted-Movement Recovery Blindspot & `reservedStock` Mismatch (`src/utils/inventory.ts`):**
   - When `authoritativeStock === 0` and ledger movements summed to `ledgerStock > 0`, recovery previously required `isIncomingPlaceholderStock(stockRecord) || mTime > stockTime`. If a `0`-qty stock doc had `incomingQuantity: 0` and a `lastUpdated` timestamp newer than the `STOCK_IN` movement, recovery failed and returned `0`.
   - `calculateStockForProduct` also ignored `stockRecord.reservedStock` when `reservations` array was empty (as passed by `BillingPage.tsx`), whereas `computeSalesDeductionTransition` enforced `stockRecord.reservedStock`.
4. **`SalesBillingService.finalizeInvoice()` Key/Ledger Mismatch (`src/services/store.ts`):**
   - Server-side checkout validation only checked the 3 hardcoded `getCandidateStockDocIds(...)` documents in `stocks` and never queried legacy/random-ID `stocks` documents by `productId` or `stockMovements`/`purchaseOrders`/`grns`. Thus POS UI could display available stock via movement/legacy resolution while `finalizeInvoice()` still threw `Insufficient stock ... Available: 0`.
5. **POS Product Status & Stale-Closure Edge Cases (`src/pages/BillingPage.tsx`):**
   - `filteredProducts` strictly required `p.status === 'ACTIVE'`, hiding products saved with `'Active'` / `'active'`.
   - Checkout did not revalidate against a fresh Firestore snapshot before submitting, nor did it refresh when GRN/stock adjustment/reconciliation events occurred.

---

## 2. First Point Where Stock Became Zero

Depending on the shop's Firestore data state, stock first collapsed to `0` at **Stage 2 / Stage 7 / Stage 10**:
- **Stage 7 (POS Query / Mapping) for non-admin users:** `InventoryService.subscribe(setStocks)` / `MovementService.subscribe(setMovements)` failed with `permission-denied` against `firestore.rules` (or had not yet emitted) and `BillingPage.tsx` defaulted `stockMap.get(p.id) || 0`, immediately rendering `Stock: 0` on POS cards.
- **Stage 2 → Stage 5/6/7 (Canonical vs Legacy Stock Doc Split):** When a `0`-qty canonical doc (`incomingQuantity: 0`) shadowed a positive legacy/random-ID stock doc, `resolveAuthoritativeStockRecord` picked `0` before any UI rendered.
- **Stage 10 (`SalesBillingService.finalizeInvoice()`):** Even when Stage 7 resolved `15` (e.g., via `STOCK_IN` movements or random-ID `stocks` doc), `finalizeInvoice()` bypassed `calculateStockForProduct` and looked only at the 3 candidate doc IDs, yielding `Available: 0` and aborting checkout.

---

## 3. Files and Functions Inspected

| File | Functions / Symbols Inspected |
| :--- | :--- |
| `src/pages/BillingPage.tsx` | `BillingPage`, `stockMap`, `filteredProducts`, `addToCart`, `updateCartItemQuantity`, `handleFinalizeInvoice` |
| `src/pages/InventoryControl.tsx` | `InventoryControl`, `computedProductStocks`, `metrics`, `handleStockAdjustment` |
| `src/pages/InventoryDashboard.tsx` | `InventoryDashboard`, `stockSummaryData`, `warehouseStockData`, `metrics`, `handleOpenReconcilePreview` |
| `src/utils/inventory.ts` | `calculateStockForProduct`, `resolveAuthoritativeStockRecord`, `computeGoodsReceiptTransition`, `computeSalesDeductionTransition`, `buildReconciliationPlan`, `getCandidateStockDocIds`, `getCanonicalStockDocId`, `filterTenantScoped` |
| `src/services/store.ts` | `ProductService.subscribe`, `InventoryService.subscribe`, `MovementService.subscribe`, `POService.subscribe`, `GRNService.subscribe`, `GoodsReceiptService.receiveGoods`, `SalesBillingService.finalizeInvoice`, `InventoryReconciliationService.applySafeReconciliation` |
| `src/types.ts` | `MAIN_WAREHOUSE_PROJECT_ID`, `Product`, `Stock`, `StockMovement`, `PurchaseOrder`, `GRN`, `SalesInvoice` |
| `firestore.rules` | Shop-scoped read/write rules (`products`, `stocks`, `stockMovements`, `purchaseOrders`, `grns`, `salesInvoices`) |
| `src/__tests__/kirana.test.ts` | QA & regression suite Scenarios A–H |

---

## 4. Files Modified

1. **`src/utils/inventory.ts`**
   - Added `isMainStoreLocation(projectId?, warehouseId?)` normalizing all Main Store aliases (`MAIN_WAREHOUSE`, `main-warehouse`, `warehouse_001`, `Main Warehouse`, `Main Store`, `Store-01`, blank).
   - Fixed `resolveAuthoritativeStockRecord` so positive `physicalStock > 0` takes precedence over stale `0`-qty canonical placeholders (`+20000` weight).
   - Fixed `calculateStockForProduct` unposted-movement recovery (`!isLedgerSynced && !hasExplicitZeroingMovement`) while honoring `ledgerSynced: true` (preventing concurrent post-sale oversell), and reconciled `reservedStock = Math.max(docReserved, projReserved)`.
   - Added `PosStockDiagnostic` and `buildPosStockDiagnostic(...)`.
2. **`src/services/store.ts`**
   - Added `SubscriptionOptions`, `subscribeCollectionWithShopFallback`, `fetchCollectionWithShopFallback`, `subscribeInventoryRefresh`, and `notifyInventoryUpdated`.
   - Updated `ProductService`, `POService`, `GRNService`, `MovementService`, and `InventoryService` subscriptions to auto-fallback to `where('shopId', '==', shopId)` on `permission-denied` and surface errors via `onError`.
   - Added `InventoryService.fetchFreshShopInventoryData(shopId)`.
   - Marked stock writes with `ledgerSynced: true` and emitted `notifyInventoryUpdated(shopId)` after `directStockAdjustment`, `receiveGoods`, `finalizeInvoice`, and `applySafeReconciliation`.
   - Updated `SalesBillingService.finalizeInvoice()` to pre-discover legacy/random-ID `stocks` docs + movements + POs + GRNs via `fetchCollectionWithShopFallback`, lock all candidate + discovered stock refs inside `runTransaction`, and evaluate `calculateStockForProduct(...)` before calling `computeSalesDeductionTransition`.
3. **`src/pages/BillingPage.tsx`**
   - Scoped all subscriptions to `shopId` with `onError` callbacks and per-collection loading flags (`isStockLoading`).
   - Added error alert banner with Retry button and loading placeholders so POS cards never silently show `Stock: 0` during sync or failure.
   - Added `"Refresh Stock"` button and `subscribeInventoryRefresh` auto-sync.
   - Made product status filtering case-insensitive (only excluding explicitly deactivated statuses).
   - Added pre-checkout fresh snapshot revalidation inside `handleFinalizeInvoice` using `cartRef.current` to avoid stale closures.
   - Added development-only (`import.meta.env.DEV`) **DEV POS Stock Diagnostic** panel powered by `buildPosStockDiagnostic`.
4. **`src/pages/InventoryControl.tsx`** & **`src/pages/InventoryDashboard.tsx`**
   - Passed `{ shopId }` fallback options to inventory subscriptions and added `shopId` to `useEffect` dependencies.
5. **`src/__tests__/kirana.test.ts`**
   - Added Scenarios **I, J, K, L** covering canonical 0-qty shadowing, Main Store aliases, unposted `STOCK_IN` vs `ledgerSynced: true` oversell protection, `reservedStock` parity, and `buildPosStockDiagnostic`.
6. **`src/vite-env.d.ts`**
   - Added `/// <reference types="vite/client" />` so `import.meta.env.DEV` passes strict TypeScript typechecking (`tsc --noEmit`).
7. **`PHASE_20_10_POS_STOCK_MAPPING_REPORT.md`**
   - This investigation and verification report.

---

## 5. Actual `productId` and Stock Document Mapping Used in Tests

- **Canonical Stock Document ID Pattern:** `${shopId}_MAIN_WAREHOUSE_${productId}` (computed via `getCanonicalStockDocId`).
- **Legacy Candidate Patterns Checked:** `${shopId}_${productId}`, `MAIN_WAREHOUSE_${productId}`, plus any random-ID `stocks` docs matching `where('productId', 'in', ...)` within the same shop.
- **Concrete Unit-Test Fixtures Executed (`src/__tests__/kirana.test.ts`, no production IDs hardcoded in app code):**
  - `prod_peas_pos` (`shop_kirana_e`) → `${shopId}_MAIN_WAREHOUSE_prod_peas_pos`
  - `prod_peas` (`shop_kirana_f`) → legacy `${shopId}_prod_peas` deduplicated with canonical `${shopId}_MAIN_WAREHOUSE_prod_peas`
  - `prod_peas_alias` (`shop_kirana_i`) → `random_legacy_stock_doc_01` (`projectId: 'warehouse_001'`, `warehouseId: 'MAIN_WAREHOUSE'`) vs stale 0-qty canonical doc
  - `prod_peas_sync` (`shop_kirana_j`), `prod_peas_res` (`shop_kirana_k`), `prod_peas_diag` (`shop_kirana_l`)
- **Live Production Catalog Document:** Not queried directly from live Firestore in this environment (no authenticated live user session or CLI Firestore credentials present).

---

## 6. Inventory vs POS Quantities Before and After Fix

| Test Scenario (Frozen Green Peas 500g Fixture) | Before Fix | After Fix (Inventory & POS Unified) |
| :--- | :--- | :--- |
| Stale 0-qty canonical doc (`incomingQuantity: 0`) + 15-qty legacy doc (`Scenario I`) | `0` (0-qty canonical doc won) | **15** across Inventory Dashboard, Stock Management, POS card, and checkout |
| Unposted `STOCK_IN: +15` with unsynced 0-qty doc (`lastUpdated > createdAt`) (`Scenario J`) | `0` (timestamp guard blocked recovery) | **15** across Inventory UI & POS; drops to **0** after sale writes `ledgerSynced: true` |
| Sale of 2 from 15 stock (`Scenario E`) | Checkout failed (`Available: 0`) or reverted to `15` via `Math.max` | Deducts **15 → 13**, writes `SALE_OUT: -2`, stays **13** without upward revert |
| Reserved stock on doc (`physical: 10`, `reserved: 8`) (`Scenario K`) | Inventory showed `10` available; checkout threw at `Available: 2` | Both Inventory & POS report **Available: 2** (`validationResult` accurate) |

---

## 7. Cart Validation Result

- **Client Cart Controls (`addToCart`, `updateCartItemQuantity`):** Disabled during `isStockLoading` so stale `0` cannot mislead cashiers; strictly enforces `requestedQty <= availableStock` from unified `calculateStockForProduct`.
- **Pre-Checkout Live Revalidation (`handleFinalizeInvoice`):** Fetches `InventoryService.fetchFreshShopInventoryData(shopId)` immediately prior to transaction submission, refreshes local state, verifies every item in `cartRef.current`, and displays `Insufficient stock for <Product>. Available: X, Requested: Y` if depleted concurrently.
- **Unit Test Coverage:** Verified via Scenarios **E**, **J**, **K**, **L**.

---

## 8. Checkout and `SALE_OUT` Result

- **`SalesBillingService.finalizeInvoice()`** now reads and locks both candidate canonical/legacy refs and pre-discovered random-ID stock refs inside `runTransaction`, computes the authoritative state via `calculateStockForProduct(...)`, executes `computeSalesDeductionTransition(...)`, records negative `SALE_OUT` movements in `stockMovements`, writes `ledgerSynced: true` to the canonical stock doc (and synchronizes matched legacy docs), and invokes `notifyInventoryUpdated(shopId)`.
- **Unit Test Verification:** Verified via `computeSalesDeductionTransition` in Scenarios **E**, **H**, **K** (`stockBefore: 15` → `stockAfter: 13`, `MovementType.SALE_OUT`, `quantity: -2`). Live Firestore transaction execution against production DB was not run.

---

## 9. Tenant & Location Isolation Results

- **`matchesShopScope` & `filterTenantScoped`:** Blocks cross-shop documents (`Scenario G`: `shop_alpha` stock `40` vs `shop_beta` stock `999`; cross-shop GRN throws `Cross-shop access denied`).
- **Firestore Subscription & Query Scoping:** `subscribeCollectionWithShopFallback` & `fetchCollectionWithShopFallback` automatically retry with `where('shopId', '==', shopId)` on `permission-denied` so non-admin shop staff cannot encounter empty lists under `firestore.rules`.
- **Location Normalization:** `isMainStoreLocation` unifies `MAIN_WAREHOUSE`, `main-warehouse`, `warehouse_001`, `Main Warehouse`, `Main Store`, `Store-01`, and blank warehouse IDs (`Scenario I`), while isolating non-warehouse project IDs (e.g., `site_proj_99`).

---

## 10. Actual Test Execution Evidence

1. **`npm test` (`tsx src/__tests__/kirana.test.ts`):**
   - Executed after test suite expansion: **14 Passed, 0 Failed** (Baseline x2 + Scenarios A through L).
2. **Production Build (`compile_applet` / `vite build`):**
   - Output: `Build succeeded - the applet is compiled`.
3. **TypeScript Static Check (`lint_applet` / `tsc --noEmit`):**
   - Output: `Linting completed successfully` (`exit code 0`).
4. **Local Firebase Emulator Check:**
   - Verified `java` is unavailable (`java: not found`) and no `firebase.json` exists in workspace root.

---

## 11. Verification Status Matrix

| Check / Flow Stage | Status | Details |
| :--- | :--- | :--- |
| Authoritative Stock Resolution (`calculateStockForProduct` & `resolveAuthoritativeStockRecord`) | **PASS** | Verified in unit Scenarios A, C, E, F, G, I, J, K (14/14 passing) |
| POS Stock Mapping Helper & Dev Diagnostic (`buildPosStockDiagnostic`) | **PASS** | Verified in unit Scenario L and implemented in `BillingPage.tsx` under `import.meta.env.DEV` |
| Multi-Tenant Isolation & Main Store Location Aliases | **PASS** | Verified in unit Scenarios G & I; Firestore shop fallback implemented in `store.ts` |
| Pre-Sale & Post-Sale Oversell Protection (`ledgerSynced: true`, `reservedStock`) | **PASS** | Verified in unit Scenarios E, J, K |
| TypeScript Typecheck (`tsc --noEmit`) & Vite Production Build | **PASS** | Zero errors on `lint_applet` and `compile_applet` |
| Live Browser UI Verification (`BillingPage` w/ authenticated shop user) | **NOT TESTED** | No authenticated headless browser / user credentials available in build sandbox |
| Live / Emulated Firestore `finalizeInvoice` & `firestore.rules` Execution | **BLOCKED** | No local Java runtime / `firebase.json` for Firebase Emulator; live DB not mutated |
