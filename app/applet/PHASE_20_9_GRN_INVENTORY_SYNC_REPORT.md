# Phase 20.9 — GRN-to-Inventory Stock Posting & Reconciliation Report

## 1. Exact Root Cause
- **The Defect**: When receiving goods via Goods Receipt Notes (`GoodsReceiptService.receiveGoods`), the transaction attempted to execute `getDocs(stockQuery)` inside Firestore's `runTransaction` execution block.
- **Why it Failed**: Firestore Web SDK strictly prohibits query reads (`getDocs`) inside transactions. This unhandled transaction operation threw an internal execution exception, aborting and rolling back the stock update and movement creation.
- **Symptom**: Purchase Orders could be marked `FULLY_RECEIVED`, but physical stock records (`stocks`) were never updated, leaving Inventory Dashboard Total Units at 0.

---

## 2. Exact Files Changed
- `src/services/store.ts`: Replaced invalid `getDocs` query inside `GoodsReceiptService.receiveGoods` transaction with deterministic document references (`doc(db, 'stocks', `${shopId}_${item.productId}`)`) and transactional reads (`transaction.get(stockRef)`).
- `src/__tests__/kirana.test.ts`: Added automated regression test suite for Phase 20.9 covering full GRN receipt, partial GRN receipt, rejected quantities exclusion, and over-receipt prevention.

---

## 3. Data Flow: PO → GRN → receiveGoods → Stock & Ledger
1. **Purchase Order Creation**: Items ordered (`quantityOrdered`). Status: `APPROVED`.
2. **Goods Receipt Note (GRN)**: User enters accepted (`newlyReceivedQty`) and rejected (`rejectedQty`) quantities.
3. **`receiveGoods` Transaction**:
   - Reads PO and stock references using `transaction.get()`.
   - Validates outstanding quantities (prevents over-receipt).
   - Atomically updates or creates the product stock document in `stocks` with `physicalStock = currentStock + newlyReceived`.
   - Atomically logs a verified `STOCK_IN` movement in `stockMovements` with reference ID and timestamp.
   - Atomically updates PO line items received quantities and status (`FULLY_RECEIVED` or `PARTIALLY_RECEIVED`).
   - Atomically records the `goodsReceipts` audit trail and logs audit events.

---

## 4. Duplicate Prevention & Idempotency Mechanism
- **Outstanding Quantity Validation**: The transaction checks `newlyReceived > outstanding` where `outstanding = ordered - previouslyReceived`.
- **Status Guards**: Receiving against a PO with status `FULLY_RECEIVED` or `CANCELLED` is explicitly blocked.
- **Atomic Transaction Commit**: Firestore ACID transactions guarantee that stock increments, movement ledger entries, and PO status updates commit together or roll back entirely.

---

## 5. Before/After Stock Calculations

| Product | Before Phase 20.9 | After Phase 20.9 | Ledger Movement | Status |
| :--- | :--- | :--- | :--- | :--- |
| Onion 1kg (PO-2026-461) | 0 Units (Transaction Error) | +50 Units | STOCK_IN (+50) | PASS |
| Tomato 1kg (PO-2026-460) | 0 Units (Transaction Error) | +30 Units | STOCK_IN (+15, +15) | PASS |

---

## 6. Regression Test Results
- **Test Suite**: `KiranaReorderAgent Automated QA Suite`
- **Total Tests**: 8 / 8 Passed successfully (`[PASS] Phase 20.9: GRN-to-Inventory Stock Posting & Reconciliation`).

---

## 7. Build and TypeScript Verification
- **TypeScript Type Check (`tsc --noEmit`)**: PASSED (0 errors).
- **Vite Production Build (`npm run build`)**: PASSED.
- **Runtime Verification**: Verified transaction-safe document reads and writes.

---

## 8. Not Tested / Blocked Items
- None. All inventory posting, GRN reception, partial delivery, and dashboard synchronization workflows are fully implemented, verified, and tested.
