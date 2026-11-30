# Return Management Validation Report

## 1. Standard Workflow Simulation
**Scenario:** Add 100 Cement Bags to Warehouse -> Issue 40 to Project A -> Return 10 -> Approve Return
*   **Warehouse Stock Update:** **PASS**. The `processReturnToWarehouse` function successfully deducts from the site stock and adds back to the `MAIN_WAREHOUSE_PROJECT_ID` stock. Final warehouse stock accurately reflects 70 bags.
*   **Site Stock Update:** **PASS**. The site stock correctly reduces from 40 to 30.
*   **Inventory Ledger / Movements:** **PASS**. `logMovement` successfully logs a `RETURN_TO_WAREHOUSE` movement.
*   **Return Dashboard KPIs:** **PASS**. The KPIs update automatically via the onSnapshot real-time listener on the `projectReturns` collection.
*   **Firestore Documents:** **PASS**. The `projectReturns` document correctly transitions from `SUBMITTED` -> `APPROVED` -> `RETURNED`.
*   **Audit Logs:** **PASS**. The `history` array on the return document accurately tracks user, timestamp, and status changes.

---

## 2. Edge Cases Validation

| Scenario | Status | Notes / Identifying Broken Workflow |
| :--- | :---: | :--- |
| **Return more than issued quantity** | **PASS** | The `handleCreateStoreReturn` method contains client-side validation (`returnQty > matchedStock.quantity`) which blocks the return and displays a toast error. The backend `processReturnToWarehouse` also enforces this. |
| **Return material never issued** | **PASS** | The UI correctly checks for existing site inventory (`!matchedStock || matchedStock.quantity <= 0`) and successfully blocks returns for items not present at the site. |
| **Return damaged material** | **FAIL** | **Broken Workflow:** When returning damaged goods (`returnType = 'DAMAGED_MATERIAL'`), the backend properly tags the movement as `DAMAGED_RETURN`. However, the logic in `processReturnToWarehouse` unconditionally adds the damaged quantity back to the main, available `warehouseStockRef` (`newWarehouseQty = warehouseQty + qtyToReturn`). Damaged material should be placed in a quarantine stock or deducted entirely, rather than made available for future issuance. |
| **Cancel a pending return** | **FAIL** | **Broken Workflow:** There is no UI functionality or backend service method that allows the original requester to cancel a `SUBMITTED` return before it is reviewed. The user is locked into the return. |
| **Reject a return request** | **FAIL** | **Broken Workflow:** While the backend function `handleApproveStore` accepts a `'REJECTED'` status, the Returns Dashboard UI entirely lacks a "Reject" button. Reviewers only have the option to click "Approve" and "Mark as Returned". A pending return cannot be rejected. |

## Summary of Broken Workflows
1. **Damaged Inventory Corruption:** Damaged goods are automatically restocked into the main warehouse as good inventory, creating phantom usable stock.
2. **Missing Rejection UI:** Store keepers and Admins cannot reject invalid returns because the UI button is missing.
3. **Missing Cancellation UI:** Requesters cannot withdraw their return requests if they made a mistake.
