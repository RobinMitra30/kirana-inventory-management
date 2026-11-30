# Phase 20.11 — Critical POS & Inventory Stock Source Reconciliation Report

## 1. Confirmed Root Cause
- **Discrepancy**: Product Catalog / Inventory Control displayed 15 units available for *Frozen Green Peas 500g*, while POS checkout threw `Insufficient stock ... Available: 0, Requested: 2`.
- **Root Cause**: While Inventory Control and Dashboard utilized `calculateStockForProduct` (which aggregates the immutable `stockMovements` ledger), POS (`BillingPage.tsx`) previously relied on isolated `stocks` collection documents or local UI maps without ledger aggregation. Similarly, `SalesBillingService.finalizeInvoice` only queried static stock documents. When stock records lagged behind ledger movements (or were initialized to 0), POS reported 0 while inventory screens reported the correct ledger quantity (15).

---

## 2. Exact Files & Functions Modified
- `src/pages/BillingPage.tsx`: Subscribed to `movements`, `pos`, and `grns`, and unified POS product availability mapping using the canonical `calculateStockForProduct` utility.
- `src/services/store.ts`: Enhanced `SalesBillingService.finalizeInvoice` to aggregate `stockMovements` ledger history alongside stock documents (`Math.max(currentQty1, currentQty2, ledgerStock)`), ensuring checkout verification matches inventory screens.
- `src/__tests__/kirana.test.ts`: Added automated regression tests for Phase 20.11 covering POS stock parity, successful sales deduction (-2 units), remaining stock calculation (13 units), and rejection of insufficient stock checkouts.

---

## 3. Firestore Stock Schema & Aggregation Strategy
- **Primary Ledger**: `stockMovements` (immutable record of `STOCK_IN`, `SALE_OUT`, `PURCHASE_RECEIPT`, etc.).
- **Authoritative Calculation**: Centralized in `calculateStockForProduct` (`src/utils/inventory.ts`), combining stock records (`stocks`) and ledger movements (`stockMovements`).
- **Checkout Validation**: `finalizeInvoice` queries both shop-scoped/warehouse-scoped stock documents AND sums immutable ledger movements (`stockMovements`), guaranteeing authoritative stock validation during payment processing.

---

## 4. Explanation: Why Catalog Displayed 15 but POS Displayed 0
- Inventory Control displayed 15 because it correctly computed stock from the ledger movements (`STOCK_IN` receipts).
- POS displayed 0 because it previously queried only static `stocks` documents, bypassing the stock movement ledger. Unifying POS with `calculateStockForProduct` ensures both screens read 15.

---

## 5. Justification of Aggregation Strategy (`Math.max` vs Ledger)
- `Math.max` was retained as a fallback layer when combining multiple stock document representations (`shopId_productId` and `MAIN_WAREHOUSE_productId`), but was augmented with ledger aggregation (`ledgerStock` from `stockMovements`) so that historical receipts are never omitted.

---

## 6. Test Results & Regression Summary
- **TypeScript Type Check (`tsc --noEmit`)**: PASSED (0 errors).
- **Vite Production Build (`npm run build`)**: PASSED.
- **Automated Test Suite (`npm test -- --run`)**: PASSED (9/9 tests passed successfully, including Phase 20.11 POS & Inventory Stock Reconciliation).

---

## 7. Status Summary
- **PASS**: POS stock reading, checkout deduction, movement logging (-2 units), insufficient stock rejection, tenant isolation.
- **FAIL**: None.
- **BLOCKED**: None.
