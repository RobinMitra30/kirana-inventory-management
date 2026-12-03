# Final Production Readiness & Security Audit — KiranaReorderAgent

**Audit Date:** 2026-12-03  
**Target Repository:** `KiranaReorderAgent`  
**Firebase Project ID:** `gen-lang-client-0883711283`  
**Firestore Named Database ID:** `ai-studio-kiranainventorym-e93a6e3b-4cfa-4afe-8808-08136ddd2ca0`  
**Audit Mode:** Read-only & local verification only (no production Firebase reads, writes, or rule deployments)  
**Final Verdict:** **`READY AFTER REQUIRED REMEDIATIONS`**

---

## 1. Executive Summary

An evidence-based production readiness and application security audit was performed across the `KiranaReorderAgent` frontend (`React` + `Vite` + `TypeScript`), backend (`Express` server in `server.ts` + security helpers + Olostep Supplier Intelligence service), `firestore.rules`, dependency supply chain (`package.json` / `package-lock.json`), and business workflows.

### Core Strengths Verified
- **Multi-Tenant Firestore Hardening:** The rewritten `firestore.rules` enforce strict tenant ownership, block cross-tenant reads/writes, forbid empty/missing `shopId`, prevent role/shopId self-escalation on `/users/{userId}` and `/shopMemberships/{membershipId}`, and restrict catalog/procurement mutations to authenticated `OWNER` / `ADMIN` / `MANAGER` roles (`Verified and passed` in local emulator tests `19/19` and `npx eslint firestore.rules`).
- **SSRF & Secret Hygiene:** Olostep Supplier Intelligence URL validation (`isValidPublicWebUrl` in `server/security/securityHelpers.ts`) blocks loopback, RFC1918 private ranges, IPv6 unique-local/link-local, CGNAT, integer/hex IP encodings, `.local`/`.internal` hostnames, and embedded URL credentials (`Verified and passed`). No API keys, service account JSONs, `.env` files, or secrets were found committed in the repository (`Verified and passed`).
- **Local Verification Suite:** All 10 local application test suites (`123` assertions), TypeScript compilation (`tsc --noEmit`), production client+server bundle (`vite build` + `esbuild`), and `firestore.rules` ESLint checks passed (`Verified and passed`).

### Key Risks Requiring Action Before Production Launch
Despite solid core tenant isolation in `firestore.rules`, **6 High**, **8 Medium**, and **4 Low** findings were identified (0 Critical application code blockers, though 3 critical transitive npm advisories exist in dependencies). Most urgently:
1. `POST /api/supplier-intelligence/approve-mapping` falls back to an unauthenticated Firebase Web SDK client (`adminDb`) when Firebase Admin SDK credentials are missing and returns synthetic `HTTP 200 OK` mock IDs (`mock_sup_*` / `map_*`) without persisting data (`F-01`, **High**).
2. `POInvoiceVerificationModal.tsx` injects unescaped invoice filenames and data/URLs into `win.document.write(...)` and `window.open(...)`, creating a stored DOM XSS and URL-scheme injection risk (`F-02`, **High**).
3. `xlsx@0.18.5` carries unpatched Prototype Pollution and ReDoS advisories (`fixAvailable: false`), while `BulkUploadDialog.tsx` and `SalesImportPage.tsx` parse user-uploaded spreadsheets in the browser without enforcing pre-parse `file.size` limits or, in `SalesImportPage`, any row caps (`F-03`, `F-04`, **High**).
4. `src/services/backupService.ts` uses an outdated Construction ERP collection list (`KNOWN_FIRESTORE_COLLECTIONS`), omitting core retail Kirana collections (`shops`, `shopMemberships`, `suppliers`, `salesInvoices`, `salesReturns`, etc.), reconstructs non-embedded historical backups from live database state, and masks post-restore validation failures (`F-05`, **High**).
5. `pdfjs-dist@6.1.200` (flagged High for arbitrary JS execution) is listed under production `dependencies` despite only being used in unit tests (`F-06`, **High**).

---

## 2. Overall Production Readiness Assessment

**Final Verdict:** **`READY AFTER REQUIRED REMEDIATIONS`**

The platform is **not safe to launch as-is** until the 6 High findings (particularly `F-01`, `F-02`, `F-04`, `F-05`, and `F-06`) and P0 deployment prerequisites (deploying the emulator-verified `firestore.rules` and provisioning Firebase Admin credentials on the backend) are resolved. Once those targeted remediations and dependency mitigations are completed, the architecture is suitable for production rollout.

| Assessment Domain | Status | Evidence Summary |
| :--- | :--- | :--- |
| **TypeScript Build & Server Bundle** | `Verified and passed` | `npm run lint` (`tsc --noEmit`) and `npm run build` exited `0` cleanly. |
| **Application Test Suites (10 Suites)** | `Verified and passed` | `npm test` executed cleanly (`10/10` suites, `123` assertions passed, `0` failed). |
| **Firestore Rules Static Lint** | `Verified and passed` | `npx eslint firestore.rules` exited `0` (`0` errors, `0` warnings). |
| **Firestore Rules Runtime (Local Emulator)** | `Verified and passed` | Documented in `documentation/SECURITY_EMULATOR_VERIFICATION.md`: `19 passed, 0 failed` against local Firestore Emulator (`v1.22.0`). *Note: Rules remain undeployed to production per audit constraint.* |
| **Olostep URL SSRF & Auth Guards** | `Mitigated but not eliminated` | `isValidPublicWebUrl` blocks private/internal IPs and schemes; external provider redirects and single-instance rate limits remain (`F-14`, `F-17`). |
| **Excel/CSV Import & Export Pipeline** | `Identified but unresolved` | `xlsx@0.18.5` unpatched CVEs (`F-03`), missing pre-parse byte/row caps (`F-04`), unneutralized CSV formula cells (`F-08`). |
| **Backend Supplier Mapping Persistence** | `Identified but unresolved` | `adminDb` unauthenticated fallback and `mock_*` 200 OK responses when Admin SDK absent (`F-01`). |
| **PO Invoice Viewer & Frontend RBAC** | `Identified but unresolved` | Unescaped `document.write` XSS (`F-02`), missing role/inactive checks in `ProtectedRoute` and `!profile` bug in `OrdersPage` (`F-09`). |
| **Backup & Disaster Recovery Module** | `Identified but unresolved` | Legacy collection list omits core Kirana data; fake historical reconstruction & error masking (`F-05`); ephemeral `./backups` disk (`F-14`). |
| **Live Firebase Auth / Production API E2E** | `Not tested` | Blocked from execution by strict zero-production-access audit safety rules. |
| **Browser UI E2E (Playwright / Cypress)** | `Not tested` | No automated browser E2E test suite exists in the repository. |
| **Production Rules Deployment** | `Blocked` | Intentionally blocked during audit-only mode; must be executed explicitly during release window. |

---

## 3. Critical, High, Medium, and Low Findings

### High Severity Findings

#### F-01: Unauthenticated Web SDK (`adminDb`) Fallback & Silent Mock Persistence in `approve-mapping`
- **Finding ID:** `F-01`
- **Severity:** **High**
- **Status:** `Identified but unresolved`
- **Affected File / Component:** `server.ts` (lines `58-59`, `986-1175`)
- **Evidence from Actual Code:**
  - When Firebase Admin SDK is uninitialized (`dbRef === null`, e.g., service account credentials unavailable in runtime env), `server.ts:58-59` initializes a bare Web SDK instance (`adminDb = getFirestore(initializeApp(firebaseConfig), databaseId)`) with **no signed-in user**.
  - `POST /api/supplier-intelligence/approve-mapping` (`server.ts:986-1175`) authenticates the caller via Identity Toolkit REST + `getUserDocRest`, then attempts Firestore writes through `adminDb`. Under the hardened `firestore.rules`, unauthenticated Web SDK writes fail with `PERMISSION_DENIED`.
  - Worse, if `adminDb` is unavailable (`server.ts:1066`, `1154`), `createSupplier` returns `{ supplierId: "mock_sup_..." }` and `addMapping` returns `{ mappingId: "map_..." }` with **HTTP 200 OK**, reporting success to the UI without persisting to Firestore or writing audit events.
- **Business / Security Impact:** Silent data loss and false confirmation during supplier onboarding if deployed without Firebase Admin SDK credentials; audit log integrity gaps.
- **Recommended Remediation:** Require initialized Firebase Admin SDK (`admin.firestore()`) for `approve-mapping` (or fail closed with HTTP `503` when Admin SDK is absent) or forward authenticated Firestore REST writes bound to the verified user's Bearer token. Remove all `mock_sup_*` / `map_*` synthetic 200 OK fallbacks.
- **Immediate Action Required:** **Yes** (before production launch).

#### F-02: Stored DOM XSS & Unvalidated URL Scheme in PO Invoice Viewer
- **Finding ID:** `F-02`
- **Severity:** **High**
- **Status:** `Identified but unresolved`
- **Affected File / Component:** `src/components/POInvoiceVerificationModal.tsx` (lines `100-118`, mounted in `src/pages/OrdersPage.tsx:3109`)
- **Evidence from Actual Code:**
  - When viewing an uploaded invoice starting with `data:`, lines `102-113` execute `win.document.write(...)` with raw template interpolation of `${invoice.fileName}` inside `<title>` and `${invoice.fileData}` inside `<iframe src="...">`.
  - When `invoice.fileData` does not start with `data:`, line `116` executes `window.open(invoice.fileData, '_blank')` without protocol validation (`javascript:`, `data:text/html`, etc.). Note also that `window.open` behaves unpredictably or is blocked inside embedded iframe environments.
- **Business / Security Impact:** A malicious or compromised tenant manager/staff member uploading a crafted invoice filename or `data:text/html` / `javascript:` payload can trigger arbitrary JavaScript execution in the browser session of an `OWNER`, `ADMIN`, or auditor reviewing PO invoices.
- **Recommended Remediation:** Replace `window.open` + `document.write` entirely with an in-app React `<Modal>` viewer using sanitized text nodes (`fileName` rendered via JSX), strict allowlisting of `data:application/pdf;base64,` / `data:image/(png|jpeg|webp);base64,` or `https:` URLs, `Blob` + `URL.createObjectURL` rendering, and `sandbox` attributes where iframes are used.
- **Immediate Action Required:** **Yes** (before production launch).

#### F-03: Unpatched Production Vulnerabilities in `xlsx@0.18.5` Parsing Untrusted Files
- **Finding ID:** `F-03`
- **Severity:** **High**
- **Status:** `Identified but unresolved`
- **Affected File / Component:** `package.json:55`, `src/components/BulkUploadDialog.tsx:126`, `src/pages/SalesImportPage.tsx:115`, plus Excel export modules (`ProductsPage.tsx`, `InventoryDashboard.tsx`, `ReportsPage.tsx`, `SalesHistoryPage.tsx`, `OrdersPage.tsx`, `BulkUploadDialog.tsx`)
- **Evidence from Actual Code:**
  - `npm audit --omit=dev` flags `xlsx@0.18.5` with two High severity advisories: Prototype Pollution (`GHSA-4r6h-8v6p-xvw6`) and Regular Expression Denial of Service / ReDoS (`GHSA-5pgg-2g8v-p4x9`), with **`fixAvailable: false`** in the public npm registry.
  - Both `BulkUploadDialog.tsx:126` (`XLSX.read(data, { type: 'array' })`) and `SalesImportPage.tsx:115` (`XLSX.read(buffer, { type: 'binary' })`) parse user-supplied `.xlsx`/`.xls`/`.csv` workbooks directly on the main UI thread.
- **Business / Security Impact:** Crafted spreadsheets uploaded by authenticated shop users can hang the browser tab (ReDoS) or trigger prototype pollution in client JavaScript runtime memory.
- **Recommended Remediation:** Replace `xlsx` parsing with a maintained parser such as `exceljs` (for `.xlsx`) + `papaparse` (for `.csv`), or isolate spreadsheet parsing inside a dedicated Web Worker with strict timeouts and `Object.freeze(Object.prototype)` / null-prototype normalization until migration is complete.
- **Immediate Action Required:** **Yes** (enforce strict pre-parse guards immediately; plan library migration).

#### F-04: Missing Pre-Parse File Size & Row Caps in Excel/CSV Importers
- **Finding ID:** `F-04`
- **Severity:** **High**
- **Status:** `Identified but unresolved`
- **Affected File / Component:** `src/components/BulkUploadDialog.tsx` (`112-163`, `435`), `src/pages/SalesImportPage.tsx` (`99-161`)
- **Evidence from Actual Code:**
  - `BulkUploadDialog.tsx:435` displays `"XLSX, XLS, CSV up to 10MB"` in UI copy, but `handleFileUpload` (`lines 112-163`) performs **zero `file.size` check** before loading the entire file via `FileReader.readAsArrayBuffer` and invoking `XLSX.read(...)`. The `MAX_ROWS = 1000` check in `src/utils/bulkProductImport.ts` only runs *after* `XLSX.read` finishes decoding all worksheets.
  - `SalesImportPage.tsx:99-161` likewise lacks any `file.size` cap AND lacks any row count cap, reading the full file into React state (`setFileRawText`) and parsing unbounded rows into memory.
- **Business / Security Impact:** Oversized or zip-bombed `.xlsx` files crash client browser tabs, exhaust memory, or queue excessive Firestore batch writes.
- **Recommended Remediation:** Enforce hard pre-read checks (`file.size <= 5 * 1024 * 1024`, extension & MIME allowlists), enforce early row truncation (`sheet['!ref']` range check / max `1000` rows before parsing objects), and cap batch chunk size in `SalesImportPage`.
- **Immediate Action Required:** **Yes**.

#### F-05: Stale `backupService.ts` Collection Catalog, Misleading Snapshot Reconstruction & Error Masking
- **Finding ID:** `F-05`
- **Severity:** **High**
- **Status:** `Identified but unresolved`
- **Affected File / Component:** `src/services/backupService.ts` (`44-112`, `485-514`, `1056-1064`, `1647`)
- **Evidence from Actual Code:**
  - `KNOWN_FIRESTORE_COLLECTIONS` (`lines 44-112`) lists 54 collections largely belonging to the legacy Construction ERP (`mp_pwd_sor`, `projects`, `siteTasks`, `vendors`, `raBills`, `dprEntries`, `quotations`, etc.) and **omits core Kirana production collections**: `shops`, `shopMemberships`, `suppliers`, `supplierProductMappings`, `salesInvoices`, `salesReturns`, `salesImports`, `salesRecords`, `reorderApprovals`, `shopCounters`, `goodsReceipts`, `auditLogEvents`.
  - In `getBackupPayloadById` (`lines 492-514`), when a historical backup record lacks an embedded payload (`>= 900KB`), the service re-reads the **current live Firestore database** and returns live collections stamped with the historical `backupId` and `createdAt`.
  - In `performPostRestoreIntegrityChecks` (`lines 1056-1064`), exceptions are caught and returned as `{ valid: true, summary: '...verified' }`, masking restore failures as passing integrity checks.
- **Business / Security Impact:** Operators relying on `AdminBackupRecoveryPage` or `DataRecoveryPage` will produce incomplete backups missing retail transactions/tenants, mistake live DB state for historical snapshots, and receive false integrity verification after failed restores.
- **Recommended Remediation:** Replace `KNOWN_FIRESTORE_COLLECTIONS` with the canonical tenant-scoped Kirana collections, forbid live-DB substitution when historical snapshot payloads are absent (return an explicit unavailable error), fail closed (`valid: false`) in post-restore integrity checks, and migrate automated backups to Cloud Storage / Firestore Managed Export.
- **Immediate Action Required:** **Yes** (disable or fix `backupService.ts` before any production reliance).

#### F-06: High-Severity `pdfjs-dist@6.1.200` Listed in Production `dependencies`
- **Finding ID:** `F-06`
- **Severity:** **High**
- **Status:** `Identified but unresolved`
- **Affected File / Component:** `package.json:43`, `src/__tests__/posInvoicePdf.test.ts:13`
- **Evidence from Actual Code:**
  - `npm audit --omit=dev` flags `pdfjs-dist@6.1.200` with High advisory `GHSA-hq66-cqwq-w95j` (arbitrary JavaScript execution when opening a malicious PDF).
  - Repository search confirms `pdfjs-dist` is only imported in `src/__tests__/posInvoicePdf.test.ts:13` for verifying generated invoice PDFs in tests, yet it sits under runtime `"dependencies"` in `package.json`.
- **Business / Security Impact:** Unnecessarily ships a vulnerable PDF parser package in production runtime installs (`npm install --omit=dev`) and inflates supply-chain risk.
- **Recommended Remediation:** Move `pdfjs-dist` to `devDependencies` and upgrade to a patched version when available.
- **Immediate Action Required:** **Yes** (trivial dependency hygiene fix).

---

### Medium Severity Findings

#### F-07: Missing HTTP Rate Limiting & Overbroad `50mb` Global JSON Body Limit
- **Finding ID:** `F-07`
- **Severity:** **Medium**
- **Status:** `Identified but unresolved`
- **Affected File / Component:** `server.ts` (`119-120`, `289-456`, `575-844`, `850-1200`)
- **Evidence:** `server.ts:119-120` configures `express.json({ limit: '50mb' })` and `express.urlencoded({ limit: '50mb', extended: true })` globally for **all** endpoints rather than isolating high payload limits exclusively to `/api/admin/upload-backup`. No Express HTTP rate limiter (`express-rate-limit`) protects auth-sensitive endpoints (`/api/admin/users/:uid/reset-password`, `/api/admin/users`, `/api/ai/assistant`, `/api/supplier-intelligence/*`).
- **Impact:** Increases risk of request-body memory exhaustion on API workers and credential/API quota abuse on backend endpoints.
- **Recommended Remediation:** Set default body limit to `1mb` (`100kb`–`1mb`), apply `50mb` solely to backup upload routes if retained, and add per-IP / per-`uid` rate limiting middleware.
- **Immediate Action Required:** **No** (recommended prior to open public traffic).

#### F-08: Unneutralized CSV Formula Injection Across All CSV Exporters
- **Finding ID:** `F-08`
- **Severity:** **Medium**
- **Status:** `Identified but unresolved`
- **Affected File / Component:** `src/pages/InventoryDashboard.tsx:416-419`, `src/lib/exportMapping.ts:69-88`, `src/components/ReturnReportsModal.tsx:68-76`, `src/pages/ReportsPage.tsx`
- **Evidence:** CSV cells serialize user-editable strings (product names, supplier names, remarks, return reasons) using quote escaping (`"`) without prefixing leading `=`, `+`, `-`, `@`, `\t`, or `\r` characters with `'`.
- **Impact:** When exported CSV reports are opened in Microsoft Excel or LibreOffice Calc, malicious strings starting with formula characters can execute spreadsheet formulas.
- **Recommended Remediation:** Create a shared `sanitizeCsvCell(value)` utility used by all CSV generators that prepends `'` whenever trimmed string content starts with `=`, `+`, `-`, `@`, `\t`, or `\r`.
- **Immediate Action Required:** **No** (P1 hardening).

#### F-09: Frontend `ProtectedRoute` Missing Role & `INACTIVE` Guards; `OrdersPage` `!profile` Fallback Bug
- **Finding ID:** `F-09`
- **Severity:** **Medium**
- **Status:** `Mitigated but not eliminated` (Firestore rules block unauthorized writes for core collections, except `returnsToVendor`)
- **Affected File / Component:** `src/App.tsx:167-197`, `src/pages/OrdersPage.tsx:409`, `src/pages/InventoryControl.tsx:185`, `firestore.rules:325-330`
- **Evidence:**
  1. `ProtectedRoute` in `src/App.tsx` checks `user` and `needsOnboarding` only; it does not block `profile?.status === 'INACTIVE'` or enforce role permissions per route, allowing `STAFF` users who navigate directly via URL to view `/orders`, `/vendors`, `/products`, `/reorder-recommendations`, `/inventory/sales-import`, and `/reports`.
  2. `src/pages/OrdersPage.tsx:409` sets `const isManagerOrAdmin = !profile || ...`, defaulting to `true` when `profile` has not resolved or is `null`.
  3. `firestore.rules:325-330` grants `validShopDocCreate/Update` (`STAFF`-level tenant write) on `/returnsToVendor/{returnId}`, whereas purchase orders/suppliers/GRNs require `isShopManagerOrOwner`.
- **Impact:** `STAFF` and `INACTIVE` users see restricted management interfaces or attempt unauthorized actions (and can mutate `returnsToVendor` records in Firestore).
- **Recommended Remediation:** Enforce `allowedRoles` and `profile?.status === 'ACTIVE'` checks inside `ProtectedRoute`, change `OrdersPage.tsx:409` to `Boolean(profile && ...)`, and tighten `/returnsToVendor` in `firestore.rules` to `isShopManagerOrOwner(shopId)` unless staff purchase returns are explicitly intended.
- **Immediate Action Required:** **No** (P1 hardening; `returnsToVendor` rule should be reviewed with next rules deploy).

#### F-10: POS Checkout Trusts Client-Submitted Totals & Uses Pre-Transaction Ledger Fallback Reads
- **Finding ID:** `F-10`
- **Severity:** **Medium**
- **Status:** `Identified but unresolved`
- **Affected File / Component:** `src/pages/BillingPage.tsx` (`310-354`, `403-428`), `src/services/store.ts` (`5632-5738`), `src/utils/inventory.ts` (`949-1049`)
- **Evidence:** `SalesBillingService.finalizeInvoice` validates `qty > 0` and sufficient stock inside `runTransaction`, but accepts client-calculated `unitSellingPrice`, `discountPercent`, `taxAmount`, `grandTotal`, and `amountPaid` without asserting non-negative bounds (`>= 0`), `0 <= discountPercent <= 100`, or mathematical equivalence against `productsMap` pricing. Additionally, `scopedMovements`, `scopedPos`, and `scopedGrns` fallback arrays (`store.ts:5632-5637`) are fetched outside `runTransaction` for legacy products lacking a `stocks` doc.
- **Impact:** A modified client request (submitted by an authorized `STAFF` user) could record negative prices, invalid discounts, or mismatched totals in `salesInvoices`, or encounter minor race conditions on products without pre-existing `stocks` docs.
- **Recommended Remediation:** Enforce strict numeric validation (`Number.isFinite`, `unitSellingPrice >= 0`, `0 <= discountPercent <= 100`, `grandTotal >= 0`, `amountPaid >= 0`) and recompute invoice subtotals/tax/grandTotal deterministically inside `finalizeInvoice` before committing the transaction; backfill `stocks` documents so ledger fallback reads are unnecessary.
- **Immediate Action Required:** **No** (P1 hardening).

#### F-11: Wildcard Cloud Run / Firebase CORS Regex & Missing HTTP Security Headers
- **Finding ID:** `F-11`
- **Severity:** **Medium**
- **Status:** `Mitigated but not eliminated` (Bearer token auth mitigates CSRF, no session cookies)
- **Affected File / Component:** `server.ts:104-121`, `server/security/securityHelpers.ts:55-85`
- **Evidence:** `isAllowedOrigin` permits any `https://*.run.app`, `https://*.web.app`, or `https://*.firebaseapp.com` origin dynamically via regex (`server/security/securityHelpers.ts:74-78`). Furthermore, `server.ts` does not configure `helmet` headers (`X-Content-Type-Options`, `X-Frame-Options` / `frame-ancestors`, `Strict-Transport-Security`, `Referrer-Policy`).
- **Impact:** Any third-party hosted Cloud Run or Firebase app can issue cross-origin API calls against the backend (only exploitable if an attacker already holds a valid user Bearer token), and responses lack baseline browser hardening headers.
- **Recommended Remediation:** Restrict CORS to explicit environment-configured origins (`ALLOWED_ORIGINS`) with exact domain matching, and add `helmet` (configured cleanly for AI Studio iframe compatibility if required).
- **Immediate Action Required:** **No** (P1 hardening).

#### F-12: Architecture Drift (`/api/ai/assistant` & Legacy Construction ERP Modules / Unscoped Query Fallback)
- **Finding ID:** `F-12`
- **Severity:** **Medium**
- **Status:** `Identified but unresolved`
- **Affected File / Component:** `server.ts:575-844` (`POST /api/ai/assistant`), `src/App.tsx:179` (`/ai-assistant`), `src/pages/AiAssistantPage.tsx`, `src/services/accessControlService.ts`, `src/services/dataProtectionService.ts:255-272`, `src/pages/AdminPage.tsx` (`demoRequests`), `src/pages/AdminDataManagement.tsx`, `src/services/store.ts:609, 616-756, 1129-1445, 2961-3057, 5438`
- **Evidence:**
  - Despite `ARCHITECTURE.md` stating the legacy AI Assistant was retired, `POST /api/ai/assistant` (`server.ts:575-844`) and `/ai-assistant` (`App.tsx:179`) remain live and reachable by URL.
  - Legacy Construction ERP code remains inside `store.ts` (`ProjectService`, `TaskService`, `ProgressService`, `VendorService`, `repairNegativeStocks` calling `window.alert()`, `removeDPRStockMovements` calling `deleteDoc` on `stockMovements`), `AdminPage.tsx` (still subscribing to removed `demoRequests`), `AdminDataManagement.tsx`, `accessControlService.ts`, and `dataProtectionService.ts`.
  - `AuditService.subscribe` (`store.ts:5438`) falls back to an unscoped `collection(db, 'auditLogEvents')` query if `!shopId` (which `firestore.rules` denies, causing runtime listener errors if called without `shopId`).
- **Impact:** Expanded attack surface, dead-end runtime Firestore permission errors if legacy views are opened, and operational confusion between retired ERP modules and active Kirana workflows.
- **Recommended Remediation:** Remove or explicitly feature-gate `/api/ai/assistant`, `/ai-assistant`, `AdminDataManagement`, `demoRequests` subscriptions, and Construction ERP services (`ProjectService`, `TaskService`, `ProgressService`), and reject empty `shopId` early in `AuditService.subscribe`.
- **Immediate Action Required:** **No** (P1/P2 cleanup).

#### F-13: Remaining Production & Transitive npm Advisories + Duplicate `vite` Dependency
- **Finding ID:** `F-13`
- **Severity:** **Medium**
- **Status:** `Mitigated but not eliminated` (several affected features like RTDB / SSR / `trust proxy` are unused)
- **Affected File / Component:** `package.json`, `package-lock.json`
- **Evidence:** `npm audit --omit=dev` reports **45 production advisories** (`3 critical, 21 high, 18 moderate, 3 low`), including `proxy-addr@2.0.7` (Critical), `websocket-driver@0.7.4` (Critical), `react-router@7.15.0` (High/Mod), `zod@4.4.3` (High), `node-forge@1.4.0` (High/Mod), `fflate` / `dompurify` (via `jspdf`), `@grpc/grpc-js` (High), `hono` / `@modelcontextprotocol/sdk` (via `@google/genai`). Additionally, `vite@6.4.2` is declared in **both** `dependencies` (`package.json:54`) and `devDependencies` (`package.json:75`).
- **Impact:** Increases supply-chain exposure and triggers CI/CD vulnerability scanners.
- **Recommended Remediation:** Run targeted upgrades (`npm update` / bump `zod >= 4.6.6`, `react-router-dom`, `@google/genai`, `jspdf`, `firebase`), remove `vite` from `dependencies`, and keep it solely in `devDependencies` (note: `tsx server.ts` uses `vite` dynamically only when `NODE_ENV !== 'production'`, so ensure production runs `node dist/server.cjs` via `npm start`).
- **Immediate Action Required:** **No** (P1/P2).

#### F-14: Ephemeral Local Container Disk (`./backups`) & Single-Instance Rate Limiter
- **Finding ID:** `F-14`
- **Severity:** **Medium**
- **Status:** `Identified but unresolved`
- **Affected File / Component:** `server.ts` (`44`, `194-252`), `server/services/olostepService.ts`
- **Evidence:** `/api/admin/upload-backup`, `/api/admin/backups`, and `/api/admin/restore-backup` read and write files inside `path.join(process.cwd(), 'backups')` on the local container filesystem. Similarly, `olostepService.ts` tracks per-shop rate limits (`30 req/hr`) and deduplication in an in-memory JavaScript `Map`.
- **Impact:** Backups saved to container disk are permanently lost upon Cloud Run container restart, redeployment, or horizontal scaling, and Olostep rate limits reset per instance/restart.
- **Recommended Remediation:** Store backups in Google Cloud Storage (GCS) buckets with lifecycle retention and move rate-limit/quota state to Firestore atomic counters or Cloud Memorystore (Redis).
- **Immediate Action Required:** **No** (P1 operational resilience).

---

### Low Severity Findings

#### F-15: Verbose Internal Error Context Disclosure
- **Finding ID:** `F-15`
- **Severity:** **Low**
- **Status:** `Identified but unresolved`
- **Affected File / Component:** `src/lib/error-handler.ts:4-18`, `server.ts` (`842`, `936`, `1183`, `1196`), `src/pages/LoginPage.tsx:159`
- **Evidence:** `handleFirestoreError` serializes `userId`, `email`, `operationType`, and Firestore document `path` into JSON error messages thrown to the client. Several `server.ts` catch blocks return raw `err?.message` to API callers. `LoginPage.tsx:159` labels Google SSO `"Developer Login (Google)"` in production UI.
- **Impact:** Exposes internal Firestore collection paths, SDK error strings, and non-production UI terminology to end users.
- **Recommended Remediation:** Log full diagnostic errors server-side/telemetry-only, return generic sanitized error codes to clients, and rename `"Developer Login (Google)"` to `"Sign in with Google"`.
- **Immediate Action Required:** **No**.

#### F-16: Root Directory Clutter, Legacy Patch Scripts & Lockfile Divergence
- **Finding ID:** `F-16`
- **Severity:** **Low**
- **Status:** `Identified but unresolved`
- **Affected File / Component:** Root `/` (`test-admin.js`, `check_default_db.js`, `dump_audits.js`, `patch_*.cjs`, `fix_orders.patch`, `all_query_usages.txt`, `walkthrough.md`, `security_spec.md`), `legacy_construction_erp/`, `archive/legacy-construction/`, `bun.lock`
- **Evidence:** ~25 legacy scratch/patch scripts, `.patch`/`.txt` files, and legacy archive folders remain in the repository alongside both `bun.lock` and `package-lock.json`.
- **Impact:** Developer confusion, slower repo onboarding, and risk of accidental execution of deprecated scripts.
- **Recommended Remediation:** Archive or remove unused root diagnostic/patch scripts and standardize on a single lockfile (`package-lock.json`).
- **Immediate Action Required:** **No**.

#### F-17: Residual Redirect / DNS-Rebinding Risk via External Fetcher & Undeployed Hardened Rules
- **Finding ID:** `F-17`
- **Severity:** **Low**
- **Status:** `Mitigated but not eliminated`
- **Affected File / Component:** `server/security/securityHelpers.ts:154-260`, `server/services/olostepService.ts`, `firestore.rules`
- **Evidence:** `isValidPublicWebUrl` validates initial supplier URLs strictly, but HTTP redirects and DNS resolution occur inside Olostep's external cloud scraping infrastructure (`api.olostep.com`). Separately, the hardened `firestore.rules` (verified 19/19 in local emulator) have not yet been deployed to production Firestore.
- **Impact:** Production Firestore remains protected by whatever prior ruleset is currently live until `firestore.rules` is deployed; external scraper redirect behavior depends on Olostep controls.
- **Recommended Remediation:** Explicitly deploy `firestore.rules` during release and periodically audit Olostep domain/URL allowlists.
- **Immediate Action Required:** **Yes** for production rules deployment at release time.

#### F-18: Synthetic `@system.local` Auth Accounts Without Email Verification
- **Finding ID:** `F-18`
- **Severity:** **Low**
- **Status:** `Identified but unresolved`
- **Affected File / Component:** `server.ts:289-424` (`/api/users`, `/api/admin/users`)
- **Evidence:** Shop `OWNER`/`ADMIN` users provision staff accounts using username-derived `@system.local` synthetic emails via Firebase Admin SDK (`emailVerified: false` / synthetic domain) without self-service email verification.
- **Impact:** Acceptable for local store cashier/staff accounts created by shop owners, but limits password self-recovery via email and mixes synthetic identities with Google OAuth users.
- **Recommended Remediation:** Document clearly as an accepted design choice for cashier accounts, enforce strong initial password rules (`min 10+ chars` / forced reset on first login), and restrict admin password resets with rate limits.
- **Immediate Action Required:** **No**.

---

## 4. Dependency Vulnerability Analysis

Commands run in read-only audit:
- `npm audit --omit=dev --json` → **`45` production vulnerabilities** (`3 critical`, `21 high`, `18 moderate`, `3 low`)
- `npm audit --json` → **`54` total vulnerabilities** (`3 critical`, `21 high`, `27 moderate`, `3 low`)

### Production Dependency Vulnerability Breakdown

| Package | Installed / Range | Severity | Advisory / Issue | Usage & Reachability in App | Fix Available |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `proxy-addr` | `2.0.7` (via `express`, `@google/genai -> @modelcontextprotocol/sdk`) | **Critical** | `GHSA-jqcg-44mw-7w3h` (IP spoof via `trust proxy`) | App does not enable Express `trust proxy` or IP-based auth ACLs (`Mitigated`). | Via Express / MCP SDK updates |
| `websocket-driver` | `0.7.4` (via `firebase -> @firebase/database`) | **Critical** | `GHSA-xv26-6w52-cph6`, `GHSA-v36f-rjg3-3v46` | App uses Firestore only, never Firebase Realtime Database (`Mitigated`). | Upgrade `firebase` / overrides |
| `xlsx` | `0.18.5` (Direct in `dependencies`) | **High** | `GHSA-4r6h-8v6p-xvw6` (Proto Pollution), `GHSA-5pgg-2g8v-p4x9` (ReDoS) | **Directly reachable** in `BulkUploadDialog.tsx` & `SalesImportPage.tsx` (`Unresolved`). | **No** (`fixAvailable: false`) |
| `pdfjs-dist` | `6.1.200` (Direct in `dependencies`) | **High** | `GHSA-hq66-cqwq-w95j` (Arbitrary JS execution) | Imported **only** in `src/__tests__/posInvoicePdf.test.ts` (not bundled into Vite prod JS). | Move to `devDependencies` / update |
| `react-router` / `react-router-dom` | `7.15.0` (Direct in `dependencies`) | **High / Mod** | 12 advisories (`GHSA-chx6-hx7r-mcp5`, `GHSA-qwww-vcr4-c8h2`, etc.) | Client-only `<BrowserRouter>` SPA (no SSR/framework loaders/actions used). | Update `react-router-dom` |
| `zod` | `4.4.3` (Direct in `dependencies`) | **High** | `GHSA-mrhx-c7xc-m3w5` (DoS via regex/validation) | Used across server schemas (`olostepService`). | `zod >= 4.6.6` |
| `node-forge` | `1.4.0` (Transitive via `firebase-admin` / `@google-cloud/*`) | **High / Mod** | 16 advisories (ASN.1 / RSA / verification flaws) | Indirect server SDK dependency. | Transitive update |
| `fflate`, `dompurify` | Transitive via `jspdf@4.2.0` | **High / Mod** | Decompression / sanitizer advisories | Used in `posInvoicePdf.ts` (only generates PDFs from structured store invoices, not HTML strings). | Update `jspdf` |
| `@grpc/grpc-js`, `uuid`, `body-parser`, `qs`, `hono`, `fast-uri` | Transitive (`firebase-admin`, `express`, `@google/genai`) | **High / Mod / Low** | Various DoS / parsing / entropy advisories | Standard framework internals. | `npm audit fix` / package bumps |

### Excel & CSV Malicious File Import/Export Risk Evaluation
1. **Excel Workbook Parsing (`BulkUploadDialog.tsx`, `SalesImportPage.tsx`):** Directly invokes vulnerable `xlsx@0.18.5` on the browser main thread with **no pre-parse `file.size` guard**, leaving clients exposed to tab freezes / memory crashes (`F-03`, `F-04`).
2. **CSV Formula Injection (`InventoryDashboard.tsx`, `exportMapping.ts`, `ReturnReportsModal.tsx`, `ReportsPage.tsx`):** All CSV export functions fail to neutralize leading `=`, `+`, `-`, `@`, `\t`, `\r` characters (`F-08`).

---

## 5. Backend & API Security Findings (`server.ts`, `server/security/securityHelpers.ts`, `server/services/olostepService.ts`)

### Route-by-Route Security Matrix

| Endpoint | Auth Middleware | Role / Tenant Enforcement | Key Security Observations |
| :--- | :--- | :--- | :--- |
| `GET /api/health`, `GET /api/health/live` | Public (None) | N/A | Clean liveness probe; leaks no secrets (`Verified and passed`). |
| `GET /api/health/ready` | Public (None) | N/A | Reports Firebase Admin / Olostep config booleans (`boolean` only, no keys). |
| `GET /api/admin/backups`, `POST /api/admin/upload-backup`, `POST /api/admin/restore-backup` | `verifyAdmin` | `ADMIN` / `OWNER` + `shopId` match | Works on ephemeral local `./backups` (`F-14`). `restore-backup` restricts `ALLOWED_COLLECTIONS`. |
| `POST /api/users`, `POST /api/admin/users`, `POST /api/admin/users/:uid/reset-password` | `verifyAdmin` | `ADMIN` / `OWNER` scoped to own `shopId` | Prevents privilege escalation (`STAFF` cannot call; cross-shop target blocked). Lacks rate limiting (`F-07`). |
| `POST /api/ai/assistant` | `verifyShopUser` | Shop user verified | **Architecture Drift (`F-12`):** Retired AI assistant endpoint remains live with `50mb` body limit and no rate limiter (`F-07`). |
| `POST /api/supplier-intelligence/discover` | `verifyShopUser` | Any active shop user (`verifyShopUser`) | Strict SSRF checks via `isValidPublicWebUrl` (`Verified and passed`), Zod validation, in-memory 30 req/hr quota (`F-14`). |
| `POST /api/supplier-intelligence/research` | `verifyShopUser` | Shop user (`verifyShopUser`) | Strict SSRF check + Zod validation; note `STAFF` can trigger paid Olostep searches unless restricted to managers. |
| `POST /api/supplier-intelligence/approve-mapping` | `verifyShopUser` | Enforces `OWNER`/`ADMIN`/`MANAGER` | **High Finding `F-01`:** Falls back to unauthenticated `adminDb` when Admin SDK missing and returns synthetic `mock_*` `HTTP 200 OK` on missing DB. |

### Key Backend Hardening Gaps
- **Authentication Architecture:** `verifyShopUser` and `verifyAdmin` correctly validate Firebase ID tokens via Firebase Admin SDK or Identity Toolkit REST (`accounts:lookup`) fallback without trusting raw client headers (`Verified and passed`).
- **CORS & Headers (`F-11`):** Wildcard `*.run.app` / `*.web.app` / `*.firebaseapp.com` origin regex and absence of `helmet` response headers.
- **Raw Error Disclosure (`F-15`):** Catch blocks at `server.ts:842, 936, 1183, 1196` propagate raw `err?.message` to HTTP responses.

---

## 6. Firebase & Multi-Tenant Security Findings

### Firestore Security Rules (`firestore.rules`)
- **Tenant Isolation:** Every shop collection enforces `shopId` matching the authenticated caller's `activeShopId()` (`users/{uid}.shopId` or `shopMemberships/{uid}_{shopId}`), blocking missing/empty `shopId` (`Verified and passed`).
- **Self-Service Escalation Prevention:** `/users/{userId}` and `/shopMemberships/{membershipId}` block self-modification of `role`, `shopId`, `status`, and synthetic `OWNER` bootstrap (`Verified and passed`).
- **Role Tier Separation:** Catalog/procurement collections (`products`, `suppliers`, `supplierProductMappings`, `purchaseOrders`, `grns`, `reorderApprovals`) require `isShopManagerOrOwner(shopId)`.
- **Minor RBAC Gap (`F-09`):** `/returnsToVendor/{returnId}` allows `validShopDocCreate` / `validShopDocUpdate` (any active shop member including `STAFF`) rather than `isShopManagerOrOwner(shopId)`.
- **Deployment State (`F-17`):** Rules passed `npx eslint firestore.rules` and `19/19` local emulator runtime assertions (`SECURITY_EMULATOR_VERIFICATION.md`), but **remain pending deployment** to database `ai-studio-kiranainventorym-e93a6e3b-4cfa-4afe-8808-08136ddd2ca0`.

### Firestore Service & Access Control Findings
- `src/services/backupService.ts` (`F-05`): `KNOWN_FIRESTORE_COLLECTIONS` omits 12 core Kirana collections (`shops`, `shopMemberships`, `suppliers`, `supplierProductMappings`, `salesInvoices`, `salesReturns`, `salesImports`, `salesRecords`, `reorderApprovals`, `shopCounters`, `goodsReceipts`, `auditLogEvents`).
- `src/services/store.ts:5438` (`F-12`): `AuditService.subscribe` drops `where('shopId', '==', shopId)` when `!shopId`, guaranteeing a Firestore rule rejection instead of returning early.
- `src/services/accessControlService.ts` & `src/services/dataProtectionService.ts` (`F-12`): Contain legacy Construction ERP role/export stubs referencing collections absent from `firestore.rules` (notably `dataProtectionService.ts:255-272` references `vendors` / `tasks` / `dpr`).

---

## 7. Frontend & Role-Permission Findings

- **Stored DOM XSS & Unvalidated `window.open` (`F-02`):** `src/components/POInvoiceVerificationModal.tsx:100-118` renders unescaped `invoice.fileName` and `invoice.fileData` inside `document.write(...)` / `window.open(...)`.
- **Route & Status Guard Gaps (`F-09`):**
  - `src/App.tsx:167-197` (`ProtectedRoute`) only verifies Firebase Auth session and shop onboarding completion; it does not block `profile?.status === 'INACTIVE'` or enforce role-based route access (`STAFF` can open `/orders`, `/products`, `/vendors`, `/reorder-recommendations`, `/inventory/sales-import`, `/reports` via direct URL).
  - `src/pages/OrdersPage.tsx:409` assigns `isManagerOrAdmin = !profile || ...` (defaults to permissive `true` while profile is absent/null).
- **Development Helpers & Alert Calls:**
  - `src/pages/BillingPage.tsx:76-82` gates dev quick-fill helpers safely behind `import.meta.env.DEV` (`Verified and passed`).
  - Legacy helper `store.ts:2961-3057` (`repairNegativeStocks`) invokes blocking `window.alert()`, which fails/disrupts embedded iframes (`F-12`).

---

## 8. Secrets & Repository Exposure Findings

- **Secret Scan (`Verified and passed`):** Full inspection of `.env.example`, `.gitignore`, `src/`, `server/`, `server.ts`, and `firebase-applet-config.json` found **zero** committed private API keys, OAuth client secrets, Firebase service account JSONs, or `.env` files on disk.
- **`.gitignore` Coverage (`Verified and passed`):** Properly excludes `.env*` (except `.env.example`), `node_modules`, `dist`, `build`, `backups/`, and `*.log`.
- **Firebase Client Config (`Verified and passed`):** `firebase-applet-config.json` contains only standard public Firebase Web SDK configuration (`projectId`, `appId`, `apiKey`, `firestoreDatabaseId`)—safe for client inclusion when paired with enforced `firestore.rules`.
- **Repository Hygiene (`F-16`):** ~25 legacy `.js` / `.cjs` / `.patch` / `.txt` files at `/` and `legacy_construction_erp/` + `archive/legacy-construction/` folders clutter the repo; both `bun.lock` and `package-lock.json` exist.

---

## 9. Business Workflow Integrity Findings (All 11 Workflows)

| # | Kirana Workflow | Primary Implementation | Integrity & Security Verdict |
| :-: | :--- | :--- | :--- |
| **1** | **Auth & Shop Onboarding** | `LoginPage.tsx`, `ShopOnboardingPage.tsx`, `auth-context.tsx`, `firestore.rules` | **Strong** (`Verified and passed` in emulator rules). Prevents self-escalation and orphaned shops; `INACTIVE` accounts should also be blocked at `ProtectedRoute` (`F-09`). |
| **2** | **Team & User Management** | `UsersPage.tsx`, `server.ts` (`/api/users`, `/api/admin/users`) | **Good** with gaps. `verifyAdmin` properly isolates by `shopId`. Lacks HTTP rate limiting (`F-07`); uses `@system.local` synthetic emails (`F-18`). |
| **3** | **Product Catalog & Bulk Excel/CSV Import** | `ProductsPage.tsx`, `BulkUploadDialog.tsx`, `bulkProductImport.ts` | **At Risk (`F-03`, `F-04`).** Strong schema/duplicate/unit checks inside `bulkProductImport.ts`, but relies on vulnerable `xlsx@0.18.5` without pre-parse `file.size` verification. |
| **4** | **Supplier Master & Product Mapping** | `SuppliersPage.tsx`, `store.ts` (`SupplierService`, `SupplierProductMappingService`), `server.ts` | **Strong in Firestore**, **High risk via API (`F-01`)** when Admin SDK is absent (`adminDb` / `mock_*` 200 OK fallback). |
| **5** | **Olostep Live Supplier Intelligence** | `olostepService.ts`, `securityHelpers.ts`, `ReorderRecommendationsPage.tsx` | **Good (`Mitigated`).** Zod validation + strict private-IP SSRF guard (`isValidPublicWebUrl`). Rate limiter is single-instance in-memory (`F-14`), and `STAFF` can call `/discover` & `/research` (`verifyShopUser`). |
| **6** | **Reorder Engine & Approval Queue** | `ReorderRecommendationsPage.tsx`, `store.ts` (`ReorderService`), `inventory.ts` | **Strong.** Server-side `firestore.rules` limit `reorderApprovals` mutations to `isShopManagerOrOwner`, and calculations use deterministic stock/velocity/MOQ/pack-size math (`kirana.test.ts` passed). |
| **7** | **Purchase Orders & Approvals** | `OrdersPage.tsx`, `POInvoiceVerificationModal.tsx`, `store.ts` (`POService`) | **At Risk (`F-02`, `F-09`).** PO approval workflow & Firestore rules are sound, but `POInvoiceVerificationModal` has stored XSS (`F-02`), and `OrdersPage` has `!profile` role fallback (`F-09`). |
| **8** | **Goods Receipt (GRN) & Weighted-Avg Stock** | `OrdersPage.tsx`, `InventoryControl.tsx`, `store.ts` (`GRNService`, `StockService`), `inventory.ts` | **Strong.** Transactional stock increments, weighted-average unit cost updates, and partial-receipt clamping work cleanly (`phase5Remediation.test.ts` passed). |
| **9** | **POS Billing & PDF Invoice** | `BillingPage.tsx`, `posInvoicePdf.ts`, `store.ts` (`SalesBillingService`) | **Moderate Risk (`F-10`).** Transactional stock deduction & atomic sequential invoice counters (`shopCounters`) work well (`posInvoicePdf.test.ts` passed), but checkout lacks server/transaction bounds checking on client-sent price/discount/totals. |
| **10** | **Sales Import & Velocity** | `SalesImportPage.tsx`, `SalesHistoryPage.tsx`, `store.ts` (`SalesService`) | **At Risk (`F-03`, `F-04`).** Missing pre-parse `file.size` and row-count limits before `XLSX.read`, plus raw CSV file retained in React state. |
| **11** | **Returns Management & Backup/Reconciliation** | `ReturnsPage.tsx`, `ReturnReportsModal.tsx`, `AdminBackupRecoveryPage.tsx`, `backupService.ts` | **At Risk (`F-05`, `F-08`, `F-09`, `F-14`).** Sales/vendor returns inventory logic (`returnsManagement.test.ts` passed), but `returnsToVendor` permits `STAFF` writes (`F-09`), return exports lack CSV formula escaping (`F-08`), and `backupService.ts` skips core Kirana collections (`F-05`). |

---

## 10. Reliability and Operational Risks

1. **Non-Persistent Server Backups (`F-14`):** `./backups` files written via `/api/admin/upload-backup` vanish on container replacement or auto-scaling across Cloud Run replicas.
2. **Broken Disaster Recovery Module (`F-05`):** Running browser-side backups skips core Kirana collections (`shops`, `salesInvoices`, `suppliers`, etc.) and masks failed post-restore checks as valid.
3. **In-Memory Olostep Rate Limiting (`F-14`):** Horizontal scaling multiplies effective API quota per shop (`30 req/hr * N instances`) and clears limits on every deploy.
4. **Silent Failure Under Missing Admin Credentials (`F-01`):** Returning synthetic `mock_sup_*` `HTTP 200 OK` payloads masks configuration outages instead of failing loudly via `/api/health/ready` and `503`.
5. **Dual-Role `STAFF` Access to Legacy / Management Routes (`F-09`, `F-12`):** Direct URL visits can trigger unhandled Firestore `PERMISSION_DENIED` states or reach retired `/ai-assistant`.

---

## 11. Tests Actually Executed and Their Results

### Executed Directly During This Audit Session (Local, Zero Production Access)

| Command / Check | Result | Exact Counts / Outcome | Notes |
| :--- | :--- | :--- | :--- |
| `npm test` | `Verified and passed` | **10 / 10 suites passed (`123` assertions passed, `0` failed)** | Breakdown: `env.test.ts` (12/0), `health.test.ts` (7/0), `kirana.test.ts` (37/0), `posInvoicePdf.test.ts` (11/0), `supplierIntelligence.test.ts` (14/0), `phase5Remediation.test.ts` (11/0), `bulkImportAndRestoration.test.ts` (9/0), `returnsManagement.test.ts` (9/0), `supplierStatusLifecycle.test.ts` (5/0), `securityAudit.test.ts` (8/0). |
| `npx eslint firestore.rules` | `Verified and passed` | **Exit `0` (`0` errors, `0` warnings)** | Static security linting of Firestore rules. |
| `npm run lint` (`tsc --noEmit`) | `Verified and passed` | **Exit `0` (`0` type errors)** | Full TypeScript type verification across client & server. |
| `npm run build` (`vite build && esbuild`) | `Verified and passed` | **Exit `0`** | Built client SPA (`dist/`) and bundled server (`dist/server.cjs`). |
| `npm audit --omit=dev --json` | Executed (`Exit 1`) | **`45` production advisories (`3` Crit, `21` High, `18` Mod, `3` Low)** | Identified `xlsx`, `pdfjs-dist`, `proxy-addr`, `websocket-driver`, `react-router`, `zod`, etc. |

### Prior Local Verification Referenced (Not Re-Executed in This Session)
- `npm run test:rules` (Local Firestore Emulator `v1.22.0` + OpenJDK `21.0.13.1` + `@firebase/rules-unit-testing@^5.0.0`, documented in `documentation/SECURITY_EMULATOR_VERIFICATION.md`): **`19 passed, 0 failed`**. Status: `Verified and passed` (against local emulator prior to audit).

### Out-of-Scope / Not Tested
- **Live Production Firebase Auth / Firestore / Olostep API End-to-End Tests:** `Not tested` (explicitly prohibited by zero-production-access rule).
- **Automated Headless Browser UI E2E (Playwright/Cypress):** `Not tested` (no E2E suite in repository).

---

## 12. Remediation Recommendations with Priorities

### P0 — Immediate / Pre-Launch Blockers
1. **Fix `POST /api/supplier-intelligence/approve-mapping` (`F-01`):** Require initialized Firebase Admin SDK (or verified caller-token REST writes) and remove all `mock_sup_*` / `map_*` synthetic `200 OK` fallbacks and unauthenticated `adminDb` usage.
2. **Eliminate XSS & Unsafe `window.open` in `POInvoiceVerificationModal.tsx` (`F-02`):** Render invoice previews inside a safe React modal using JSX text nodes and strict MIME/protocol validation (`data:application/pdf;base64,`, `data:image/*`, or `https:`).
3. **Add Pre-Parse Byte & Row Caps to `BulkUploadDialog.tsx` and `SalesImportPage.tsx` (`F-04`):** Reject files `> 5MB` before `FileReader`/`XLSX.read` execution and cap imported sales rows per batch.
4. **Fix or Disable `backupService.ts` (`F-05`):** Update `KNOWN_FIRESTORE_COLLECTIONS` to canonical Kirana collections, remove live-DB substitution for missing snapshots, and stop swallowing errors in `performPostRestoreIntegrityChecks`.
5. **Move `pdfjs-dist` to `devDependencies` (`F-06`):** Removes a High-severity runtime advisory from production bundles (`package.json`).
6. **Deploy Verified `firestore.rules` (`F-17`):** Explicitly deploy the `19/19`-verified ruleset to production database `ai-studio-kiranainventorym-e93a6e3b-4cfa-4afe-8808-08136ddd2ca0` during launch.

### P1 — Short-Term Hardening
7. **Frontend RBAC & `OrdersPage` Fix (`F-09`):** Enforce `role` and `profile.status === 'ACTIVE'` checks in `ProtectedRoute`; change `OrdersPage.tsx:409` from `!profile || ...` to `Boolean(profile && ...)`; evaluate restricting `/returnsToVendor` in `firestore.rules` to `isShopManagerOrOwner`.
8. **Transaction Validation in `SalesBillingService.finalizeInvoice` (`F-10`):** Validate finite non-negative prices, `[0, 100]` discounts, and server-recomputed invoice totals inside `runTransaction`.
9. **Add `helmet`, Rate Limiting & Narrow Body Limits (`F-07`, `F-11`):** Default `express.json({ limit: '1mb' })`, add `express-rate-limit` on `/api/*`, tighten `isAllowedOrigin` to explicit env allowlists, and emit baseline security headers.
10. **Sanitize CSV Exports (`F-08`):** Escape leading formula characters (`=`, `+`, `-`, `@`, `\t`, `\r`) across all CSV exporters.

### P2 — Cleanup & Supply-Chain Modernization
11. **Migrate Off `xlsx@0.18.5` (`F-03`):** Replace SheetJS `0.18.5` with `exceljs` + `papaparse` (or Web Worker isolation) and update `zod`, `react-router-dom`, `@google/genai`, `jspdf`, `firebase`; remove `vite` from `dependencies` (`F-13`).
12. **Persist Backups to GCS & Centralize Olostep Quotas (`F-14`):** Replace container `./backups` disk storage with GCS and use Firestore/Redis counters for multi-instance rate limiting.
13. **Decommission Dead Code & Root Clutter (`F-12`, `F-15`, `F-16`):** Remove `/api/ai/assistant`, `/ai-assistant`, legacy Construction ERP services/scripts, `AdminDataManagement`, `demoRequests`, and sanitize client/API error responses.

---

## 13. Remaining Limitations and Accepted Risks

- **No Live Cloud E2E Test Execution:** Runtime behavior against live production Firebase Auth tokens, production IAM roles, and live Olostep HTTP endpoints was `Not tested` to strictly preserve production integrity.
- **Unpatched Upstream `xlsx@0.18.5`:** Until `xlsx` is replaced, authenticated shop users retain theoretical client-side ReDoS/prototype-pollution risk (`Mitigated` only once P0 `5MB` / row caps and P2 worker isolation are added).
- **Synthetic `@system.local` Staff Accounts (`F-18`):** Accepted operational model for owner-provisioned cashiers without corporate email addresses, assuming strong admin-enforced initial passwords and rate-limited password resets.
- **Olostep External Redirect Handling (`F-17`):** Initial SSRF URL validation is strict locally, while downstream HTTP redirects occur within `api.olostep.com`.

---

## 14. Production Deployment Checklist

- [ ] **Remediate P0 Findings:** `F-01` (fail closed without mock fallback), `F-02` (remove `document.write`/`window.open` XSS), `F-04` (pre-parse file size/row caps), `F-05` (fix/disable `backupService.ts`), `F-06` (move `pdfjs-dist` to `devDependencies`).
- [ ] **Provision Runtime Secrets & Env Vars:** Set `FIREBASE_SERVICE_ACCOUNT_KEY` (or Cloud Run Workload Identity ADC with Firestore/Auth access), `OLOSTEP_API_KEY`, `NODE_ENV=production`, and explicit `ALLOWED_ORIGINS` (never commit secrets).
- [ ] **Verify `/api/health/ready`:** Confirm Firebase Admin SDK reports initialized (`true`) in the target staging/production environment before enabling `/api/supplier-intelligence/approve-mapping`.
- [ ] **Deploy `firestore.rules`:** Deploy the verified `firestore.rules` explicitly to project `gen-lang-client-0883711283`, database `ai-studio-kiranainventorym-e93a6e3b-4cfa-4afe-8808-08136ddd2ca0`.
- [ ] **Verify Firestore Indexes:** Confirm composite indexes required for `shopId`-scoped queries (`salesInvoices`, `purchaseOrders`, `stockMovements`, `reorderApprovals`, `auditLogEvents`) are built and active.
- [ ] **Re-run Full Verification Gate:** Re-execute `npm run test:rules`, `npm test`, `npx eslint firestore.rules`, `npm run lint`, and `npm run build` after P0 edits.
- [ ] **Staging Smoke Tests (Non-Prod):** Test Google SSO onboarding, staff provisioning, POS invoice creation + PDF export, bulk CSV/XLSX upload cap rejection, PO approval/GRN stock math, and Olostep supplier discovery/mapping persistence.

---

## 15. Explicit Production Firebase Integrity Confirmation

I explicitly confirm that throughout this entire Final Production Readiness & Security Audit:
- **Zero connections** were made to production Firebase (`gen-lang-client-0883711283` or database `ai-studio-kiranainventorym-e93a6e3b-4cfa-4afe-8808-08136ddd2ca0`).
- **Zero Firestore rules deployments** were executed (`deploy_firebase` / `firebase deploy` were not run).
- **Zero reads, writes, deletes, resets, migrations, or seeding operations** were performed against production Firestore or production Firebase Auth.
- **Zero source code, rule, dependency, or configuration files** were modified; **only** this audit report (`documentation/FINAL_PRODUCTION_READINESS_AUDIT.md`) was created.
