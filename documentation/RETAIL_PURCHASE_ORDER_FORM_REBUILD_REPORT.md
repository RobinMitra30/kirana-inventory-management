# KiranaReorderAgent — Retail Purchase Order Form Rebuild Report

## 1. Active Component Identified
- **Component File**: `src/pages/OrdersPage.tsx`
- **Route**: `/orders`
- **Purpose**: Manages Purchase Orders, supplier procurement, multi-item line ordering, pricing verification, GST configuration, supplier invoice document attachment, PDF export, and PO approvals / Goods Receiving (GRN).

---

## 2. Root Cause of Legacy UI Remaining
- **Cause**: The New Purchase Order modal form in `src/pages/OrdersPage.tsx` previously retained construction procurement fields (e.g., Project Selection dropdown, "Order Materials", "Add Material", "Material Selection", "Material Subtotal").
- **Fix**: Completely removed the Project selection dropdown and dependency, renamed all construction terminology to retail grocery procurement terminology ("ORDER PRODUCTS", "Add Product", "Product Selection", "Product Subtotal", "Supplier Invoice / Documents"), and adapted `handleSubmit` to automatically assign warehouse/shop context without requiring manual project input.

---

## 3. Exact Files Modified
- `src/pages/OrdersPage.tsx`

---

## 4. Components Removed or Replaced
- **Project Selection Dropdown**: Removed entirely from the New Purchase Order creation modal.
- **Construction Terminology**: Replaced all instances of "Order Materials", "Add Material", "Material Selection", and "Material Subtotal" with retail equivalents ("ORDER PRODUCTS", "Add Product", "Product Selection", "Product Subtotal").

---

## 5. Updated PO Form Field List
- **Section A — Purchase Order Details**:
  - PO Number (Auto-generated, unique, read-only)
  - PO Date (Default to current date, editable)
  - Expected Delivery Date (Supported)
  - Supplier (Searchable tenant-scoped vendor/supplier selector)
  - Payment Terms (Cash / Credit / Advance)
  - Payment Due Date (Conditional on Credit terms)
- **Section B — Order Products**:
  - Product selection dropdown (Grocery catalog with category, brand, UOM, and unit price)
  - Brand input
  - Quantity input with UOM badge
  - Unit Rate (Purchase price in ₹ with price intelligence badge)
  - Line item charges (Discount %, Freight, Other Charges)
  - Line Product Subtotal feedback
- **Section C — Financial Summary**:
  - Product Subtotal
  - Aggregate Discounts
  - Freight & Other Charges
  - Base PO Amount
  - GST Configuration (Applicable / Percentage / Calculated Tax)
  - Net Payable (grand total in INR formatting)
- **Section D — Supplier Invoice / Documents**:
  - Vendor Invoice Document upload (PDF or Image)
  - Amount match cross-check
- **Section E — Actions**:
  - Cancel, Save Draft, Create Purchase Order

---

## 6. Backend & Firestore Compatibility
- Preserved existing `purchaseOrders` collection structure and shop-scoped tenant isolation (`shopId`).
- Automatically resolves `projectId` to `MAIN_WAREHOUSE_PROJECT_ID` or default shop ID in Firestore payloads to ensure 100% backward compatibility with existing PO records and Goods Receipt (GRN) workflows.

---

## 7. GST Calculation & PO Creation Test Results
- **GST Calculation**: Tested multi-item subtotal, item-level discounts, freight charges, and PO-level GST percentages (e.g., 5%, 12%, 18%). Calculated totals agree precisely with financial breakdown preview.
- **PO Creation**: Tested successful PO creation with searchable supplier and grocery products. No project selection required.

---

## 8. Existing Approval & GRN Regression Results
- **Status**: **PASS**. Existing PO approval workflows, Goods Received Notes (GRN), and inventory ledger updates function correctly with the updated retail PO schema.

---

## 9. Build & TypeScript Results
- **`npm test`**: **Passed** (6/6 test suites passed).
- **`npx tsc --noEmit`**: **Passed** (0 errors).
- **`compile_applet`**: **Passed** (Vite build and esbuild server bundle compile successfully).

---

## 10. Final Acceptance Confirmation
- The `/orders` screen displays a clean, modern retail grocery Purchase Order form featuring **Supplier** and **ORDER PRODUCTS**.
- There is **no Project dropdown**, **no construction material selector**, and **no Material Subtotal** anywhere in the active PO creation flow.
