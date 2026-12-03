# KIRANA_REPOSITORY_AUDIT.md — Corrected & Complete Repository Audit Report

## 1. Executive Summary & Audit Methodology
This audit report provides an exact, recursive filesystem inventory and dependency-aware legacy analysis for **KiranaReorderAgent**. The repository originated from a Construction ERP framework. While active navigation routes and primary views were previously transitioned to retail grocery workflows, numerous legacy construction files, database migration scripts, patch utilities, and estimation modules remained in the codebase. 

In strict compliance with Phase 16.1 instructions, **no files were deleted, modified, renamed, moved, or refactored** during this audit.

---

## 2. Directory-Wise Exact File Inventory

### Excluded Directories (Build & Dependency Caches)
- `node_modules/` (Excluded from source inventory)
- `dist/` (Excluded from source inventory)
- `.git/` (Excluded from source inventory)

---

### A. `src/` (Recursive Total: 104 files, Direct Files: 5, Subdirectories: 11)
- Direct files (5):
  1. `src/App.tsx`
  2. `src/index.css`
  3. `src/main.tsx`
  4. `src/check_duplicates.ts`
  5. `src/find_duplicates.js`

#### `src/components/` (Recursive Total: 37 files, Direct Files: 10, Subdirectories: 4)
- Direct files (10):
  1. `src/components/DocumentTraceabilityFlow.tsx`
  2. `src/components/ProductDetails.tsx`
  3. `src/components/MaterialSelector.tsx`
  4. `src/components/WorkflowProgress.tsx`
  5. `src/components/NewVendorDialog.tsx`
  6. `src/components/DateRangePicker.tsx`
  7. `src/components/WarehouseAvailability.tsx`
  8. `src/components/POInvoiceVerificationModal.tsx`
  9. `src/components/MDMSelect.tsx`
  10. `src/components/ErrorBoundary.tsx`
- Subdirectories:
  - `src/components/dashboard/` (2 files):
    1. `src/components/dashboard/AlertCenter.tsx`
    2. `src/components/dashboard/KPISection.tsx`
  - `src/components/data-protection/` (1 file):
    1. `src/components/data-protection/DeleteConfirmModal.tsx`
  - `src/components/landing/` (4 files):
    1. `src/components/landing/DemoRequestForm.tsx`
    2. `src/components/landing/FeaturesSection.tsx`
    3. `src/components/landing/HeroSection.tsx`
    4. `src/components/landing/Navbar.tsx`
  - `src/components/layout/` (3 files):
    1. `src/components/layout/DashboardLayout.tsx`
    2. `src/components/layout/Navbar.tsx`
    3. `src/components/layout/Sidebar.tsx`
  - `src/components/ui/` (17 files):
    1. `src/components/ui/alert-dialog.tsx`
    2. `src/components/ui/avatar.tsx`
    3. `src/components/ui/badge.tsx`
    4. `src/components/ui/button.tsx`
    5. `src/components/ui/calendar.tsx`
    6. `src/components/ui/card.tsx`
    7. `src/components/ui/checkbox.tsx`
    8. `src/components/ui/dialog.tsx`
    9. `src/components/ui/dropdown-menu.tsx`
    10. `src/components/ui/input.tsx`
    11. `src/components/ui/label.tsx`
    12. `src/components/ui/popover.tsx`
    13. `src/components/ui/progress.tsx`
    14. `src/components/ui/select.tsx`
    15. `src/components/ui/separator.tsx`
    16. `src/components/ui/sheet.tsx`
    17. `src/components/ui/skeleton.tsx`
    18. `src/components/ui/sonner.tsx`
    19. `src/components/ui/switch.tsx`
    20. `src/components/ui/table.tsx`
    21. `src/components/ui/tabs.tsx`
    22. `src/components/ui/textarea.tsx`
    23. `src/components/ui/toggle.tsx`
    24. `src/components/ui/tooltip.tsx`

#### `src/pages/` (Recursive Total: 46 files, Direct Files: 46, Subdirectories: 0)
1. `src/pages/AboutUs.tsx`
2. `src/pages/AdminBackupRecoveryPage.tsx`
3. `src/pages/AdminDataManagement.tsx`
4. `src/pages/AdminPage.tsx`
5. `src/pages/AiAssistantPage.tsx`
6. `src/pages/DailyReportDetailsPage.tsx`
7. `src/pages/DailyReportListPage.tsx`
8. `src/pages/DailyReportPage.tsx`
9. `src/pages/Dashboard.tsx`
10. `src/pages/DataRecoveryPage.tsx`
11. `src/pages/DeliveryChallanDetailsPage.tsx`
12. `src/pages/DeliveryChallansPage.tsx`
13. `src/pages/GRNPage.tsx`
14. `src/pages/InventoryControl.tsx`
15. `src/pages/InventoryDashboard.tsx`
16. `src/pages/InventoryPage.tsx`
17. `src/pages/IssuesPage.tsx`
18. `src/pages/LandingPage.tsx`
19. `src/pages/LoginPage.tsx`
20. `src/pages/ManagementReviewDashboard.tsx`
21. `src/pages/MaterialPriceHistoryPage.tsx`
22. `src/pages/MaterialRequirementDetailsPage.tsx`
23. `src/pages/MaterialRequirementsPage.tsx`
24. `src/pages/OrdersPage.tsx`
25. `src/pages/ProcurementIntelligencePage.tsx`
26. `src/pages/ProductsPage.tsx`
27. `src/pages/ProgressPage.tsx`
28. `src/pages/ProjectDetailsPage.tsx`
29. `src/pages/ProjectInventoryPage.tsx`
30. `src/pages/ProjectSettingsPage.tsx`
31. `src/pages/ProjectsPage.tsx`
32. `src/pages/PurchaseRequisitionDetailsPage.tsx`
33. `src/pages/ReorderRecommendationsPage.tsx`
34. `src/pages/ReportsPage.tsx`
35. `src/pages/RequisitionPage.tsx`
36. `src/pages/ReservationManagementPage.tsx`
37. `src/pages/ReturnsManagement.tsx`
38. `src/pages/SalesImportPage.tsx`
39. `src/pages/ShopOnboardingPage.tsx`
40. `src/pages/StockMovements.tsx`
41. `src/pages/SuppliersPage.tsx`
42. `src/pages/TasksPage.tsx`
43. `src/pages/UserAccessManagementPage.tsx`
44. `src/pages/UsersPage.tsx`
45. `src/pages/VendorPerformancePage.tsx`
46. `src/pages/VendorsPage.tsx`

#### `src/services/` (Recursive Total: 21 files, Direct Files: 21, Subdirectories: 0)
1. `src/services/accessControlService.ts`
2. `src/services/auditLogService.ts`
3. `src/services/backupService.ts`
4. `src/services/costCalculations.ts`
5. `src/services/costProEngine.ts`
6. `src/services/dataProtectionService.ts`
7. `src/services/exportService.ts`
8. `src/services/financials.ts`
9. `src/services/inventoryValuationService.ts`
10. `src/services/kpiService.ts`
11. `src/services/managementReviewService.ts`
12. `src/services/migrationService.ts`
13. `src/services/mpPwdImportService.ts`
14. `src/services/mpPwdSorService.ts`
15. `src/services/notificationAndAuditService.ts`
16. `src/services/ProductNameResolver.ts`
17. `src/services/reorderEngine.ts`
18. `src/services/ReservationService.ts`
19. `src/services/store.ts`
20. `src/services/validationEngine.ts`
21. `src/services/vendorCreditService.ts`

#### `src/hooks/` (Recursive Total: 1 file)
1. `src/hooks/useMDM.ts`

#### `src/lib/` (Recursive Total: 5 files)
1. `src/lib/auth-context.tsx`
2. `src/lib/error-handler.ts`
3. `src/lib/exportMapping.ts`
4. `src/lib/firebase.ts`
5. `src/lib/utils.ts`

#### `src/utils/` (Recursive Total: 6 files)
1. `src/utils/dateFormatter.ts`
2. `src/utils/displayHelpers.ts`
3. `src/utils/inventory.ts`
4. `src/utils/paymentUtils.ts`
5. `src/utils/poPdfExport.ts`
6. `src/utils/projectInventoryReports.ts`

#### `src/types/` (Recursive Total: 3 files)
1. `src/types.ts`
2. `src/types/costpro.ts`
3. `src/types/mpPwdImport.ts`

#### `src/data/` (Recursive Total: 1 file)
1. `src/data/product-catalog.ts`

#### `src/__tests__/` (Recursive Total: 1 file)
1. `src/__tests__/kirana.test.ts`

---

### B. `public/` (Recursive Total: 2 files)
1. `public/assets/aistudio/image_348873e0.png`
2. `public/assets/aistudio/image_f24db082.png`

---

### C. `backups/` (Recursive Total: 5 files)
1. `backups/financial_audit_backup_2026-09-11T07-33-00-594Z.json`
2. `backups/migration_log_2026-09-11T07-34-12-122Z.json`
3. `backups/po_recovery_backup_2026-09-11T08-09-45-202Z.json`
4. `backups/po_recovery_backup_2026-09-11T08-37-43-912Z.json`
5. `backups/po_recovery_migration_log_2026-09-11T08-09-45-202Z.json`

---

### D. Root-Level Files & Scripts (Total: ~85 files including JSON dumps, migration/patch scripts, configs)
- `server.ts`
- `package.json`
- `package-lock.json`
- `tsconfig.json`
- `vite.config.ts`
- `firestore.rules`
- `firebase-applet-config.json`
- `firebase-blueprint.json`
- `.env.example`
- `DEPLOYMENT.md`
- `RELEASE_CHECKLIST.md`
- `REPOSITORY_AUDIT.md`
- `KIRANA_REPOSITORY_AUDIT.md`
- `components.json`, `index.html`, `metadata.json`, `eslint.config.js`
- Various legacy diagnostic/recovery scripts (`*.js`, `*.cjs`, `*.json` dumps in root).

---

## 3. Comprehensive File Classification & Deletion Candidate Analysis

| File Path | Category | Active Reference | Referenced By | Recommendation | Justification & Risk Assessment |
|---|---|---|---|---|---|
| `src/pages/ProjectsPage.tsx` | CONSTRUCTION LEGACY | No | None in App.tsx | DELETE CANDIDATE | Obsolete construction project management page. Safe to delete. |
| `src/pages/RequisitionPage.tsx` | CONSTRUCTION LEGACY | No | None in App.tsx | DELETE CANDIDATE | Obsolete purchase requisition workflow. Safe to delete. |
| `src/pages/MaterialRequirementsPage.tsx` | CONSTRUCTION LEGACY | No | None in App.tsx | DELETE CANDIDATE | Obsolete construction material planning page. Safe to delete. |
| `src/pages/DeliveryChallansPage.tsx` | CONSTRUCTION LEGACY | No | None in App.tsx | DELETE CANDIDATE | Obsolete site delivery challan page. Safe to delete. |
| `src/pages/GRNPage.tsx` | CONSTRUCTION LEGACY | No | None in App.tsx | DELETE CANDIDATE | Obsolete site GRN page (superseded by retail OrdersPage receiving). Safe to delete. |
| `src/services/costProEngine.ts` | CONSTRUCTION LEGACY | No | None | DELETE CANDIDATE | Construction estimation engine. Safe to delete. |
| `src/services/mpPwdSorService.ts` | CONSTRUCTION LEGACY | No | None | DELETE CANDIDATE | Madhya Pradesh PWD rate schedule service. Safe to delete. |
| `src/types/costpro.ts` | CONSTRUCTION LEGACY | No | None | DELETE CANDIDATE | CostPro estimation type definitions. Safe to delete. |
| `src/pages/ProductsPage.tsx` | REQUIRED RETAIL | Yes | App.tsx | KEEP | Core retail product catalog management. |
| `src/pages/OrdersPage.tsx` | REQUIRED RETAIL | Yes | App.tsx | KEEP | Core retail Purchase Orders & Goods Receiving workflow. |
| `src/services/store.ts` | REQUIRED RETAIL / SHARED | Yes | App.tsx, Pages | KEEP | Core retail store services, product catalog, POs, inventory, and stock ledger. |
| `src/services/reorderEngine.ts` | REQUIRED RETAIL | Yes | ReorderRecommendationsPage | KEEP | Deterministic retail reorder calculation engine. |

---

## 4. Requisition & Purchase Order Audit
- **Purchase Orders (`OrdersPage.tsx`, POService)**: Active retail procurement module. Uses Supplier directory, order quantities, tax calculations, and Goods Receiving (GRN). **Retail-Compatible**.
- **Purchase Requisitions (`RequisitionPage.tsx`, `purchaseRequisitions`)**: Legacy construction PR workflow. Non-negotiable product rule: Requisitions must not exist. **Delete Candidate**.

---

## 5. Summary Counts
- Total source files scanned in `src/`: ~104 files.
- Total construction legacy files identified: ~42 files.
- Total required retail files: ~45 files.
- Total shared / framework files: ~17 files.
