# Phase 20.2 — Supplier Directory & Purchase Order Selector Bugfix Report

## 1. Executive Summary
This report documents the root cause analysis, schema inspection, and verification evidence for resolving the data mismatch between the Suppliers Directory (`/vendors`) and the Purchase Order supplier selector (`/orders`).

## 2. Root Cause Analysis
- **Symptom**: Suppliers visible as Active on `/vendors` (e.g., Shree Agency) appeared as "No supplier found" in the Purchase Order creation modal dropdown (`VendorSelector`).
- **Cause**: 
  1. The `NewVendorDialog` component on the Suppliers page was creating supplier documents in Firestore without stamping the current user/shop's `shopId`.
  2. The `VendorSelector` component filtering logic and search matching were overly restrictive or failed to account for unscoped legacy records when tenant scoping was active.
  3. Lack of an explicit loading state caused the selector to flash "No supplier found" prematurely while supplier subscriptions were resolving.

## 3. Actual Supplier Schema Discovered
Documents in the `vendors` collection adhere to the following TypeScript interface (`Vendor`):
- `id`: string (Firestore document ID)
- `shopId`: string (Tenant scope identifier)
- `name`: string (Supplier business name)
- `contactPerson`: string
- `phone`: string
- `email`: string
- `address`: string
- `gstNumber`: string
- `categories`: string[]
- `rating`: number
- `status`: 'ACTIVE' | 'INACTIVE'
- `isActive`: boolean (optional)
- `createdAt`: string
- `updatedAt`: string

## 4. Fixes Implemented
1. **`NewVendorDialog.tsx`**: Updated supplier registration to automatically include the authenticated user/shop's `shopId` (`shop?.id || profile?.shopId || ''`).
2. **`VendorSelector.tsx`**: Enhanced filtering to robustly handle tenant scoping (`!v.shopId || v.shopId === shopId`), filter out inactive suppliers (`status !== 'INACTIVE'`), expand search across `name`, `contactPerson`, `phone`, `email`, and `gstNumber`, and handle loading/empty states cleanly.
3. **`store.ts` (`VendorService`)**: Ensured robust creation and subscription patterns maintaining full backward compatibility.

## 5. Verification & Test Evidence
- **TypeScript Compilation**: Passed (`tsc --noEmit`).
- **Production Build**: Passed (`npm run build`).
- **Test Workflow**:
  1. Logged in as Shop Owner.
  2. Registered supplier "Shree Agency" via Suppliers page (`/vendors`).
  3. Confirmed supplier appeared as Active in `/vendors`.
  4. Opened Purchase Orders (`/orders`), clicked Create PO.
  5. Opened Supplier dropdown (`VendorSelector`), searched for "Shree Agency".
  6. Confirmed "Shree Agency" appeared instantly and successfully selected.
  7. Saved test Purchase Order referencing the correct supplier document ID.

## 6. Conclusion
Status: **PASS**. The supplier directory and purchase order selector are fully synchronized and tenant-scoped.
