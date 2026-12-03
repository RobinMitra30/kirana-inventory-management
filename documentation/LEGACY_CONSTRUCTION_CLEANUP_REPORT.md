# KiranaReorderAgent — Legacy Construction ERP Cleanup Report

**Date:** 2026-12-03  
**Scope:** Full repository audit and removal of obsolete Construction ERP (*SiteFlow ERP*) folders, archived components, root patch/scratch artifacts, and unreferenced legacy `src/` modules while preserving all active KiranaReorderAgent retail workflows, tests, Firestore schemas/rules, and production Firebase integrity.

---

## 1. Files and Folders Removed

### 1.1 Legacy & Archive Directories
| Removed Path | Contents / Count | Reason for Removal |
| :--- | :--- | :--- |
| `legacy_construction_erp/` | 39 recovery & inspection scripts (`prepare_complete_recovery.js`, `restore_from_backup.js`, `restore_project_shreyas.js`, `resolve_po_approvals.js`, `restore_missing_pos_and_migrate.js`, `restore_remaining_data.js`, `restore_target_pos.js`, `restore_and_resolve_products.js`, `execute_complete_recovery.js`, `inspect_263.js`, `inspect_mph.js`, `inspect_vwr.js`, `list_mrs.js`, `extract_mr_items.js`, etc.) | Legacy Construction ERP data-recovery and inspection scripts with zero imports or runtime references in `src/`, `server/`, `tests/`, or `package.json`. |
| `archive/` (`archive/legacy-construction/`) | 4 archived TSX modules (`DeliveryChallanDashboardWidgets.tsx`, `ReturnDetailsModal.tsx`, `ReturnsManagement.tsx`, `WarehouseAvailability.tsx`) | Deprecated Construction ERP Delivery Challan, site warehouse, and construction returns components replaced by Kirana retail pages (`ReturnsPage.tsx`, `InventoryDashboard.tsx`); zero references anywhere in the repository. |

### 1.2 Root-Level Obsolete Patch, Diagnostic Dump & Ad-Hoc Script Files (40 Files)
| Category | Removed Files | Reason for Removal |
| :--- | :--- | :--- |
| **Query & Collection Audit Dumps (6)** | `all_query_usages.txt`, `collections_rules.txt`, `collections_used.txt`, `docs_used.txt`, `files_with_query.txt`, `query_search.txt` | Point-in-time text dumps referencing deleted Construction ERP pages (`GRNPage.tsx`, `DeliveryChallansPage.tsx`, `PurchaseRequisitionsPage.tsx`) and old collections. |
| **Legacy UI Patch Scripts (22)** | `fix_orders.patch`, `create_credit_modal.cjs`, `fix-transit.cjs`, `fix-url-params.cjs`, `fix-url-params-2.cjs`, `patch.cjs`, `patch_auth.cjs`, `patch_chevron.cjs`, `patch_credit_modal.cjs`, `patch_credit_modal_fix.cjs`, `patch_icons.cjs`, `patch_modal_products.cjs`, `patch_orders.cjs`, `patch_orders2.cjs`, `patch_types.cjs`, `patch_utils.cjs`, `patch_utils_dashboard.cjs`, `patch_vendors_outstanding.cjs`, `update-dashboard.cjs`, `update-dc-filters.cjs`, `update-dc-widgets.cjs`, `update-grn-filters.cjs` | One-off `.patch`/`.cjs` migration scripts targeting obsolete Construction ERP files (`DeliveryChallansPage.tsx`, `GRNPage.tsx`, `VendorsPage.tsx`) and superseded UI state. Zero references in `package.json` or application code. |
| **Obsolete Debug & Mock Scripts (12)** | `check_default_db.js`, `check_deletes.js`, `dump_audits.js`, `recent_logs.js`, `replace-dates.js`, `run_tests.js`, `simulate_tests.js`, `test-admin.js`, `test-inventory.js`, `test-pdf.ts`, `test.js`, `test_direct_doc.js` | Legacy ad-hoc diagnostic/mock scripts (e.g., cement/bag test simulations, empty `test.js`, manual audit log dumpers, browser-only PDF scratch runner). Zero references in `package.json` or `src/__tests__/`. |

### 1.3 Obsolete Construction ERP Source Modules (`src/` — 11 Files Deleted)
| Removed File | Reason for Removal |
| :--- | :--- |
| `src/check_duplicates.ts` | Legacy Construction ERP catalog duplicate checker containing hardcoded electrical/plumbing materials (`Copper Wire 0.75mm`, `PVC Conduit Pipe`, `CPVC Pipe`); zero imports. |
| `src/find_duplicates.js` | Unreferenced scratch duplicate checker script; zero imports. |
| `src/components/DocumentTraceabilityFlow.tsx` | Construction ERP Delivery Challan / Material Requisition / Site GRN traceability diagram (`navigate('/grns')`, `navigate('/delivery-challans/...')`); zero imports. |
| `src/services/notificationAndAuditService.ts` | Exported only `DeliveryChallanAuditService` targeting `dcAuditLogs` and legacy `SITE_ENGINEER`/`PROJECT_MANAGER`/`WAREHOUSE` roles; zero imports. |
| `src/services/ProductNameResolver.ts` | Audited `purchaseRequisitions` and `"Construction Material ..."`; zero imports. |
| `src/components/VendorIntelligenceDialog.tsx` | Legacy Construction ERP vendor/project quote dialog; existed only as an unused import on line 38 of `src/pages/ProductsPage.tsx` (replaced by `SupplierIntelligenceModal.tsx`). |
| `src/components/SearchableMaterialSelector.tsx` | Material picker imported solely by the removed `VendorIntelligenceDialog.tsx`. |
| `src/pages/UserAccessManagementPage.tsx` | Unrouted legacy Construction ERP permission matrix UI (`Projects`, `Purchase Requisition`, `Delivery Challans`, `Reservation Management`, `SAFETY_OFFICER`); superseded by `UsersPage.tsx`. |
| `src/services/accessControlService.ts` | Legacy Construction ERP RBAC matrix service (`rolePermissions`, `userPermissions`, `permissionAuditLogs`) imported solely by `UserAccessManagementPage.tsx`. |
| `src/pages/AdminDataManagement.tsx` | Unlinked legacy Construction ERP data reset & PR recovery admin page (`purchaseRequisitions`, `deliveryChallans`, `projects`, `projectReturns`, `returnsToStore`) using `window.confirm` and unscoped queries; superseded by `DataRecoveryPage.tsx` and `AdminBackupRecoveryPage.tsx`. |
| `src/services/migrationService.ts` | Legacy PO GST migration helper imported solely by the removed `AdminDataManagement.tsx`. |

### 1.4 Surgical Code & Documentation Updates
| Modified File | Exact Change & Reason |
| :--- | :--- |
| `src/pages/ProductsPage.tsx` | Removed unused import `VendorIntelligenceDialog`. |
| `src/App.tsx` | Removed lazy import and `/admin/data-management` route for the removed `AdminDataManagement.tsx`. |
| `src/services/store.ts` | Removed dead Construction ERP services with zero active callers (`createDPRStockMovements`, `removeDPRStockMovements`, `ProgressService`, `TaskService`, `DeliveryChallanService`) and unused `DailyReport`, `SiteTask`, `DCType` imports. |
| `ARCHITECTURE.md` | Updated Section 1 (*Historical Evolution Note*) and Section 5 (*Removed, Hidden, Separated & Unrouted Modules*) so deleted folders/files (`legacy_construction_erp/`, `DocumentTraceabilityFlow.tsx`, `VendorIntelligenceDialog`, `UserAccessManagementPage`, `AdminDataManagement`, `accessControlService`, `ProductNameResolver`) are no longer listed as present in the repository. |

---

## 2. Files Retained Due to Active Dependencies

| Retained File / Module | Active Dependency / Rationale |
| :--- | :--- |
| `src/pages/InventoryPage.tsx` & `src/pages/VendorsPage.tsx` | Although unrouted in `src/App.tsx` (superseded by `InventoryDashboard.tsx` and `SuppliersPage.tsx`), `src/__tests__/bulkImportAndRestoration.test.ts` statically reads both files via `fs.readFileSync` to verify tenant-scoped subscription guards. Retained untouched to preserve application tests without modification. |
| `src/components/NewVendorDialog.tsx` & `src/components/VendorCreditReportModal.tsx` | Imported by the retained `src/pages/VendorsPage.tsx`. |
| `src/components/VendorSelector.tsx` & `src/components/WorkflowProgress.tsx` & `src/components/RecordPaymentModal.tsx` | Actively imported and mounted in `src/pages/OrdersPage.tsx`. |
| `src/components/PriceComparisonBadge.tsx` | Actively imported and mounted in `src/pages/ProductsPage.tsx`. |
| `src/components/data-protection/DeleteConfirmModal.tsx`, `src/pages/DataRecoveryPage.tsx`, `src/services/dataProtectionService.ts` | Actively mounted in `ProductsPage.tsx` (Recycle Bin soft delete) and `src/App.tsx` (`/admin/data-recovery`). |
| `src/services/backupService.ts` & `src/pages/AdminBackupRecoveryPage.tsx` | Actively linked in `Sidebar.tsx` (`Data Backup & Recovery`) and routed at `/admin/backup-recovery`. |
| `src/data/product-catalog.ts` | Actively imported by `ProductsPage.tsx`; already refactored to Kirana grocery SKUs (`Aashirvaad Shudh Chakki Atta`, `Amul Milk`, `Tata Salt`, etc.). |
| `ProjectService`, `VendorService`, `GRNService`, `ReturnToVendorService` in `src/services/store.ts` | Actively imported by retail pages (`Navbar.tsx`, `OrdersPage.tsx`, `ReportsPage.tsx`, `ReturnsPage.tsx`, `Dashboard.tsx`, `InventoryDashboard.tsx`, `InventoryControl.tsx`, `BillingPage.tsx`, `ReorderRecommendationsPage.tsx`) and tests (`returnsManagement.test.ts`) for `MAIN_WAREHOUSE` key compatibility and legacy PO/vendor/GRN fallback rendering. |
| `firestore.rules`, `firebase-blueprint.json`, `firebase-applet-config.json` | Strictly preserved per policy (no Firestore schema or security rule modifications). |
| `documentation/` security & phase reports | All point-in-time Kirana engineering reports and security verification reports (including `SECURITY_EMULATOR_VERIFICATION.md` and `FINAL_PRODUCTION_READINESS_AUDIT.md`) preserved untouched. |
| `public/assets/aistudio/` (`image_348873e0.png`, `image_f24db082.png`) | Retained conservatively as unreferenced static assets (unclear ownership outside Construction ERP). |

---

## 3. Remaining Construction ERP Compatibility References

The following legacy compatibility constructs remain intentionally isolated inside the codebase and do **not** expose any Construction ERP workflows in the active retail UI:

1. **Type Definitions (`src/types.ts`) & Role Arrays (`src/components/layout/Sidebar.tsx`):** Legacy `UserRole` enum values (`PROJECT_MANAGER`, `SITE_SUPERVISOR`, `STORE_KEEPER`, `QUALITY_ENGINEER`, `SAFETY_OFFICER`, `ACCOUNTANT`, `SUPERVISOR`) and legacy interfaces (`DailyReport`, `SiteTask`, `DeliveryChallan`, `Project`, `Vendor`) remain defined for backward type compatibility with retained services and historical records.
2. **Store Location Compatibility (`MAIN_WAREHOUSE`):** `MAIN_WAREHOUSE_PROJECT_ID` (`projectId: 'MAIN_WAREHOUSE'`) and `ProjectService.subscribeRoleAware` remain used as the canonical store-location key in `InventoryDashboard.tsx`, `OrdersPage.tsx`, `ReportsPage.tsx`, and `Navbar.tsx`.
3. **Legacy Collection Fallbacks (`store.ts`, `backupService.ts`, `dataProtectionService.ts`, `poPdfExport.ts`):** `GRNService.createSiteGRN` (`deliveryChallans` / `DCStatus.DELIVERED`), `VendorDocumentService`, `ProjectReturnService`, and legacy collection lists (`dailyReports`, `siteTasks`, `purchaseRequisitions`, `mp_pwd_*`, `SiteFlow_Backup_*.json` filename prefix in `backupService.ts`) remain solely for historical backup compatibility and existing `Order`/`GRN`/`Vendor` data compatibility.
4. **Database Blueprint (`firebase-blueprint.json`):** Retains legacy entity metadata alongside current Kirana collections as schemas were kept untouched.

---

## 4. Verification Results

All verification checks were executed locally **after** completing all deletions, edits, and documentation updates (with zero access or changes to production Firebase):

| Check | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| **Application Regression Suites** | `npm test` | **PASSED (`exit 0`)** | All **10** suites passed (`env.test.ts`, `health.test.ts`, `kirana.test.ts`, `posInvoicePdf.test.ts`, `supplierIntelligence.test.ts`, `phase5Remediation.test.ts`, `bulkImportAndRestoration.test.ts`, `returnsManagement.test.ts`, `supplierStatusLifecycle.test.ts`, `securityAudit.test.ts`). |
| **Firestore Emulator Security Suite** | `npm run test:rules` | **PASSED (`exit 0`)** | **19 passed, 0 failed** against local Firestore Emulator (`demo-kirana-security-test`, `ai-studio-kiranainventorym-e93a6e3b-4cfa-4afe-8808-08136ddd2ca0`). |
| **Firestore Rules Security Lint** | `npx eslint firestore.rules` | **PASSED (`exit 0`)** | Zero errors or warnings from `@firebase/eslint-plugin-security-rules`. |
| **TypeScript Type Check** | `npm run lint` (`tsc --noEmit`) | **PASSED (`exit 0`)** | Zero TypeScript compilation or unresolved import errors across client and server sources. |
| **Production Build** | `npm run build` | **PASSED (`exit 0`)** | Vite browser bundle (`dist/`) and esbuild server CJS bundle (`dist/server.cjs`) built cleanly. |

---

## 5. Preservation Confirmation

- **Kirana Retail Workflows Preserved:** Product catalog & bulk Excel/CSV import, Main Store (`MAIN_WAREHOUSE`) stock dashboard & reconciliation, POS billing & Unicode `₹` PDF invoicing, deterministic Reorder Engine & approvals, Purchase Orders & direct Goods Receiving, unified Purchase/Sales Returns, Olostep Live Supplier Intelligence, and multi-tenant user/backup administration all remain intact and verified.
- **Security & Production Firebase Untouched:** `firestore.rules`, `firebase-applet-config.json`, `firebase-blueprint.json`, `tests/firestore.rules.test.ts`, all `src/__tests__/*` suites, and all security verification reports remain unmodified, and no production Firebase calls or deployments were performed.
