# KiranaReorderAgent — System Architecture Documentation

> **Audit Baseline:** This document was produced from a direct, source-level architecture audit of the KiranaReorderAgent codebase (`server.ts`, `src/`, `server/`, `firestore.rules`, `package.json`, `vite.config.ts`, `firebase-applet-config.json`, and `src/__tests__/`). It reflects the current production architecture, active workflows, separated modules, and known legacy boundaries.

---

## 1. Project Overview

**KiranaReorderAgent** is a multi-tenant retail inventory management, Point-of-Sale (POS) billing, procurement, returns, and deterministic reorder replenishment platform designed for Indian retail grocery stores (Kirana stores).

### Core Capabilities
- **Multi-Tenant Retail Workspace:** Shop-scoped onboarding and role-based access control (`OWNER`, `MANAGER`, `STAFF`, `ADMIN`) backed by Firebase Authentication and tenant-isolated Firestore collections (`shopId`).
- **Catalog & Bulk Onboarding:** Product master management with HSN/GST metadata, Master Data Management (MDM) lookups, and multi-sheet Excel/CSV bulk catalog import with duplicate detection and opening stock initialization.
- **Transactional Stock Ledger:** Main Store (`MAIN_WAREHOUSE`) inventory tracking combining canonical `stocks` snapshots with an append-only `stockMovements` audit ledger, atomic Firestore transactions, and a reconciliation engine.
- **Deterministic Replenishment Engine:** Average Daily Sales (ADS) demand calculation from imported sales records and net finalized POS sales (deducting customer returns), combined with lead time, safety stock, pack size, and MOQ rounding to generate approvable reorder proposals.
- **Purchase Orders & Direct Receiving:** End-to-end PO lifecycle with historical price-variance alerts, invoice attachment verification, credit/advance payment tracking, and direct PO goods receiving (`GoodsReceiptService` without a standalone GRN UI module).
- **POS Billing & Returns Management:** Atomic counter checkout (`INV-YYYY-NNNNN`), Unicode Rupee (`₹`) PDF invoice generation, and a unified Returns hub (`PR-RET-YYYY-NNNNN` purchase returns to suppliers and `RET-YYYY-NNNNN` customer sales returns with resellable vs. damaged stock handling).
- **Olostep Live Supplier Intelligence:** Evidence-based B2B supplier discovery using Olostep Live Web Data API (`/v1/searches`, `/v1/scrapes`, `/v1/answers`), deterministic verification categorization, and an Owner/Manager human approval gate for supplier-product mappings.

### Historical Evolution Note
The repository originally evolved from an earlier construction ERP schema (*SiteFlow ERP*). Legacy Construction ERP folders, archive modules, and unreferenced scripts have been removed from the repository, while minimal runtime compatibility bridges (such as `MAIN_WAREHOUSE` project-key compatibility, `backupService.ts` collection registries, and read-only support for legacy `grns` / `vendors`) remain isolated so active KiranaReorderAgent operational workflows stay strictly retail-shop scoped.

---

## 2. Technology Stack

All versions below are verified against `package.json` (`engines`: Node `>=20.0.0`, npm `10.9.9`):

| Layer | Technologies & Versions | Architectural Role |
| :--- | :--- | :--- |
| **Frontend Runtime** | `react` (`^19.0.1`), `react-dom` (`^19.0.1`), `typescript` (`~5.8.2`), `react-router-dom` (`^7.15.0`) | Lazy-loaded SPA with retry wrapper (`lazyWithRetry`) and client-side routing |
| **Build & Bundling** | `vite` (`^6.2.3`), `@vitejs/plugin-react` (`^5.0.4`), `esbuild` (`^0.28.0`), `tsx` (`^4.21.0`) | Vite middleware in dev; Vite static bundle + `esbuild` CJS server bundle (`dist/server.cjs`) in prod |
| **UI & Styling** | `@tailwindcss/vite` (`^4.1.14`), `tailwindcss` (`^4.1.14`), `@base-ui/react` (`^1.4.1`), `shadcn` (`^4.7.0`), `lucide-react` (`^0.546.0`), `motion` (`^12.23.24`), `sonner` (`^2.0.7`) | Tailwind CSS v4 design system, accessible headless primitives, toast notifications |
| **Charts & Tables** | `recharts` (`^3.9.2`), `@tanstack/react-table` (`^8.21.3`) | Procurement/sales analytics charts and structured inventory tables |
| **Forms & Validation** | `react-hook-form` (`^7.75.0`), `@hookform/resolvers` (`^5.2.2`), `zod` (`^4.4.3`) | Client form validation and schema checks |
| **Database & Auth (Client)** | `firebase` (`^12.13.0`) (`firebase/app`, `firebase/auth`, `firebase/firestore`) | Direct browser Auth and real-time Firestore `onSnapshot` / `runTransaction` operations |
| **Backend Server** | `express` (`^4.21.2`), `cors` (`^2.8.6`), `dotenv` (`^17.2.3`) | Port 3000 HTTP server, auth middleware, health probes, Olostep proxy, Admin routes |
| **Database & Auth (Server)** | `firebase-admin` (`^13.9.0`) + Firestore REST API fallback | Token verification, admin user management, and tenant-scoped server queries |
| **External Web Intelligence** | Olostep Live Web Data API v1 (`POST /v1/searches`, `/v1/scrapes`, `/v1/answers`) via `fetch` | Live supplier discovery and source page markdown extraction |
| **Documents & Spreadsheets** | `xlsx` (`^0.18.5`), `jspdf` (`^4.2.1`), `jspdf-autotable` (`^5.0.8`), `html2canvas` (`^1.4.1`), `modern-screenshot` (`^4.7.0`), `pdfjs-dist` (`^6.1.200`) | Excel/CSV catalog & sales parsing; DejaVuSans Unicode `₹` POS/PO/Return PDF generation |
| **Separated / Optional AI** | `@google/genai` (`^3.6.1`) | Used only by the separated `/api/ai/assistant` route when `GEMINI_API_KEY` is configured |

---

## 3. High-Level System Architecture

KiranaReorderAgent follows a **hybrid Client-Direct + Server-Mediated architecture**:

1. **Client-Direct Operational Path:** The React 19 SPA connects directly to Firebase Authentication and Cloud Firestore (`firebase-applet-config.json` -> database `ai-studio-kiranainventorym-e93a6e3b-4cfa-4afe-8808-08136ddd2ca0`) for low-latency catalog CRUD, real-time `onSnapshot` subscriptions, atomic POS/return/receipt transactions, Excel parsing, and PDF generation.
2. **Server-Mediated Privileged & External API Path:** An Express server (`server.ts` on port `3000`) validates environment config on startup (`src/server/config/env.ts`), serves the SPA (via Vite middleware in dev or `dist/` in prod), exposes health endpoints, enforces Firebase ID token authentication (`verifyShopUser` / `verifyPlatformAdmin`), executes privileged admin tasks, and proxies external APIs (`OlostepService` and optional `Gemini` assistant) so secrets never enter client bundles.

```mermaid
flowchart TD
    subgraph Client["Browser — React 19 SPA (Vite)"]
        UI["Pages & Wizards<br/>(Dashboard, Inventory, Orders, POS, Returns, Vendors)"]
        AuthCtx["AuthContext<br/>(src/lib/auth-context.tsx)"]
        Engines["Client Engines<br/>(inventory.ts, reorderEngine.ts, returns.ts, bulkProductImport.ts)"]
        ClientServices["Firestore Services<br/>(src/services/store.ts)"]
        DocGen["Client Export<br/>(xlsx, jspdf + DejaVuSans)"]
        FirebaseWeb["Firebase Web SDK v12<br/>(Auth + Firestore)"]
    end

    subgraph Backend["Node.js / Express Server (server.ts :3000)"]
        EnvCfg["Fail-Fast Env Loader<br/>(src/server/config/env.ts)"]
        Health["Health Endpoints<br/>(/api/health/live, /ready)"]
        AuthMW["Auth Middleware<br/>(verifyShopUser, verifyPlatformAdmin)"]
        OlostepSvc["OlostepService<br/>(server/services/olostepService.ts)"]
        AdminAPI["Admin Endpoints<br/>(/api/admin/users, backups)"]
        SepAI["Separated Optional Endpoint<br/>(/api/ai/assistant)"]
    end

    subgraph Cloud["Cloud & External Services"]
        FBAuth["Firebase Authentication"]
        Firestore[("Cloud Firestore<br/>DB: ai-studio-kiranainventorym-...")]
        OlostepAPI["Olostep API v1<br/>(/searches, /scrapes, /answers)"]
        GeminiAPI["Google Gemini API<br/>(Optional / Separated)"]
    end

    UI --> AuthCtx
    UI --> Engines
    Engines --> ClientServices
    UI --> DocGen
    AuthCtx --> FirebaseWeb
    ClientServices --> FirebaseWeb
    FirebaseWeb --> FBAuth
    FirebaseWeb -->|"Shop-scoped queries & runTransaction"| Firestore

    UI -->|"Bearer Firebase ID Token"| AuthMW
    AuthMW --> AdminAPI
    AuthMW --> OlostepSvc
    AuthMW --> SepAI
    EnvCfg --> Backend
    Health -->|"2.5s timeout ping"| Firestore
    AdminAPI -->|"Firebase Admin SDK / REST"| Firestore
    OlostepSvc -->|"OLOSTEP_API_KEY (Server-only)"| OlostepAPI
    OlostepSvc -->|"Approved mappings & suppliers"| Firestore
    SepAI -->|"GEMINI_API_KEY (Optional)"| GeminiAPI
```

---

## 4. Authentication & Multi-Tenant Architecture

### Identity & Shop Resolution Flow
Authentication is managed by `AuthProvider` (`src/lib/auth-context.tsx`):
1. **Sign-In Methods:**
   - **Username/Password (`login`):** Normalizes username (`[a-z0-9_]`) into `${username}@system.local` and calls `signInWithEmailAndPassword`.
   - **Google Sign-In (`loginWithGoogle`):** Calls `signInWithPopup` with `GoogleAuthProvider`.
2. **Tenant Profile Hydration (`onAuthStateChanged`):**
   - Loads `users/{uid}` -> retrieves `profile` (`uid`, `email`, `name`, `shopId`, `role`, `status`).
   - If `profile.shopId` exists, loads `shops/{shopId}` -> populates `shop`.
   - If authenticated without `profile.shopId` or a valid `shops/{shopId}` document, `needsOnboarding` evaluates to `true`, redirecting all protected routes (`ProtectedRoute`) to `/onboarding` (`ShopOnboardingPage.tsx`).
3. **Shop Onboarding (`createShop`):**
   - Generates `shopId = shop_${random}_${timestamp}` and executes an atomic `writeBatch` creating:
     - `shops/{shopId}` (`ownerUid`, `shopName`, `phone`, `address`, `status: 'ACTIVE'`)
     - `users/{uid}` (`role: ShopRole.OWNER`, `shopId`, `status: 'ACTIVE'`)
     - `shopMemberships/${shopId}_${uid}` (`role: ShopRole.OWNER`, `shopId`, `uid`, `status: 'ACTIVE'`)

```mermaid
sequenceDiagram
    autonumber
    actor User as Store User
    participant Login as LoginPage / AuthProvider
    participant FBAuth as Firebase Auth
    participant DB as Cloud Firestore
    participant Onboard as ShopOnboardingPage
    participant App as Protected App Shell

    User->>Login: Sign in (Username@system.local or Google Popup)
    Login->>FBAuth: Authenticate credentials
    FBAuth-->>Login: Firebase User (uid, ID Token)
    Login->>DB: getDoc(users/{uid})
    alt Profile missing or shopId missing
        DB-->>Login: null / no shopId
        Login-->>Onboard: needsOnboarding = true -> Redirect /onboarding
        User->>Onboard: Submit Shop Name, Phone, Address
        Onboard->>DB: writeBatch: set shops/{shopId}, users/{uid}, shopMemberships/{shopId}_{uid}
        DB-->>App: Hydrate shop & profile (role: OWNER)
    else Profile & Shop found
        DB-->>Login: UserProfile (shopId, role)
        Login->>DB: getDoc(shops/{shopId})
        DB-->>App: Hydrate tenant context -> Route /dashboard
    end
```

### Role-Based Access Control (RBAC)

| Role | Scope | Primary Permissions in Active Kirana App |
| :--- | :--- | :--- |
| **`OWNER`** | Single Shop (`shopId`) | Full access to dashboard, catalog, bulk import, stock adjustments, suppliers/mappings, PO approvals, POS billing, returns, reports, user management, and backup/recovery UI |
| **`MANAGER`** | Single Shop (`shopId`) | Inventory, catalog, sales import, reorder recommendations/approvals, supplier & mapping management, Olostep approval gate, POs, POS billing, returns, reports |
| **`STAFF`** | Single Shop (`shopId`) | Dashboard, inventory views, products catalog, stock management, POS billing, sales history, returns hub |
| **`ADMIN`** | Platform-Wide | Cross-shop admin diagnostics, `/admin` (`AdminPage.tsx`), `/api/admin/*` routes (`verifyPlatformAdmin`), backup/restore, elevated user management |
| *Legacy Roles* | Compatibility (`types.ts`) | `PROJECT_MANAGER`, `SITE_SUPERVISOR`, `STORE_KEEPER`, `QUALITY_ENGINEER`, `ACCOUNTANT` remain in `UserRole` enum and `Sidebar.tsx` role arrays for backward compatibility |

### Client-Side & Server-Side Tenant Isolation
- **Client Subscription Guards (`src/services/store.ts`):** `subscribeCollectionWithShopFallback` and `fetchCollectionWithShopFallback` synchronously return `[]` without executing any Firestore query if `shopId` is empty or whitespace. When `shopId` is valid, queries filter `where('shopId', '==', shopId)` with `filterTenantScoped` enforcing strict client-side verification (`!docShopId || docShopId === activeShopId`, rejecting foreign `shopId`s).
- **Server Auth Middleware (`server.ts`):**
  - `verifyShopUser`: Verifies Firebase ID token (via Firebase Admin SDK or Google Identity Toolkit `accounts:lookup` REST fallback), reads `users/{uid}` (via Admin Firestore or Firestore REST API), and binds `req.user.shopId` from the user record—rejecting cross-shop request payloads (`403`).
  - `verifyPlatformAdmin`: Requires Admin SDK initialization and `users/{uid}.role === 'ADMIN'`.

---

## 5. Complete Module Architecture

### Active Retail Routes & Navigation (`src/App.tsx` & `src/components/layout/Sidebar.tsx`)

| Sidebar Group | Route Path | Component (`src/pages/`) | Status & Primary Services Used |
| :--- | :--- | :--- | :--- |
| *Public* | `/`, `/home`, `/landing`, `/about`, `/login` | `LandingPage`, `AboutUs`, `LoginPage` | **Active** — Marketing, `DemoRequestForm` (`demoRequests`), Auth |
| *Onboarding* | `/onboarding` | `ShopOnboardingPage` | **Active** — Atomic shop/membership/profile creation |
| **Dashboard** | `/dashboard` | `Dashboard` | **Active** — Live KPIs (`ProductService`, `POService`, `InventoryService`, `MovementService`, `SupplierService`, `GRNService`) |
| **Inventory** | `/inventory/dashboard` | `InventoryDashboard` | **Active** — Unified stock & valuation rows (`computeRetailInventoryRows`), reconciliation modal (`InventoryReconciliationService`) |
| **Inventory** | `/products` | `ProductsPage` | **Active** — Catalog CRUD, MDM selectors, `BulkUploadDialog` (`ProductService.batchAdd`), `ProductDetails` + Olostep modal |
| **Inventory** | `/inventory/control` | `InventoryControl` | **Active** — Stock table/grid & `MovementService.directStockAdjustment` (`INCREMENT`, `DECREMENT`, `DAMAGE_ENTRY`, etc.) |
| **Inventory** | `/returns` | `ReturnsPage` | **Active** — Unified Purchase Returns (`PurchaseReturnWizard`) & Sales Returns (`SalesReturnWizard`), history, status, PDF `ReturnNoteModal` |
| **Inventory** | `/inventory/sales-import` | `SalesImportPage` | **Active** — Excel/CSV sales import wizard (`SalesImportService.batchImportSales`) |
| **Inventory** | `/reorder-recommendations` | `ReorderRecommendationsPage` | **Active** — `ReorderCalculationEngine`, `ReorderApprovalService`, `SupplierIntelligenceModal`, supplier WhatsApp/message draft |
| **Inventory** | `/inventory/movements` | `StockMovements` | **Active** — Immutable stock movement ledger & XLSX export |
| **Purchasing** | `/vendors` | `SuppliersPage` | **Active** — Supplier directory, Active/Inactive lifecycle (`AlertDialog`), `supplierProductMappings`, `SupplierIntelligenceModal` |
| **Purchasing** | `/orders` | `OrdersPage` | **Active** — PO creation/edit/PDF/price-variance/payments & direct goods receiving (`GoodsReceiptService.receiveGoods`) |
| **Sales & Billing** | `/billing` | `BillingPage` | **Active** — POS checkout (`SalesBillingService.finalizeInvoice`), live stock diagnostic panel, instant PDF print/download |
| **Sales & Billing** | `/billing/history` | `SalesHistoryPage` | **Active** — Invoice search, status filter, detail modal, Unicode `₹` PDF download/print |
| **Sales & Billing** | `/billing/returns` | `SalesReturnsPage` | **Active** — Thin wrapper rendering `<ReturnsPage initialTab="sales" />` |
| **Sales & Billing** | `/billing/reports` | `SalesReportsPage` | **Active** — Finalized invoice revenue, average bill value, tax summary, top-selling SKUs |
| **Reports** | `/reports` | `ReportsPage` | **Active** — Procurement analytics, PO charts, vendor credit & fulfillment reports |
| **Admin & System** | `/users` | `UsersPage` | **Active** — Shop user list, role updates, manual user creation (`/api/admin/users`), password resets |
| **Admin & System** | `/admin/backup-recovery` | `AdminBackupRecoveryPage` | **Active** — Full JSON backup/export, Safe Merge, Full Restore (`backupService`) |
| **Admin & System** | `/admin` | `AdminPage` | **Active** — System health card & `demoRequests` management (requires `ADMIN`) |
| *Direct Route Only* | `/admin/data-recovery` | `DataRecoveryPage` | **Direct Route** — Admin Recycle Bin & recovery utility (not linked in `Sidebar.tsx`) |

### Removed, Hidden, Separated & Unrouted Modules (Verified)

| Artifact / Feature | Current Architectural Status | Codebase Evidence |
| :--- | :--- | :--- |
| **Standalone GRN UI Module** | **Removed from UI & Nav** | No `/grns` route in `App.tsx`, no GRN link in `Sidebar.tsx`. Goods receiving occurs directly inside PO details (`OrdersPage.tsx` -> `GoodsReceiptService.receiveGoods` writing to `goodsReceipts`). Legacy `GRNService` (`grns`) remains read-subscribed by `Dashboard`, `InventoryControl`, `InventoryDashboard`, `BillingPage`, `ReorderRecommendationsPage`, `ReportsPage`, and `ReturnsPage` solely for historical `pendingGRN` and historical PO return eligibility. |
| **Purchase Requisitions (PR) UI** | **Removed / Replaced** | No PR page or route in `App.tsx`/`Sidebar.tsx`. Replaced by `ReorderCalculationEngine` + `reorderApprovals` -> PO generation. Referenced only in `backupService.ts` and `dataProtectionService.ts` collection registries for legacy backup/recycle-bin compatibility. |
| **AI Inventory Assistant** | **Separated from Core Nav** | Removed from `Sidebar.tsx` and core dashboards. `AiAssistantPage.tsx` remains routed at `/ai-assistant` in `App.tsx` and backed by `POST /api/ai/assistant` in `server.ts` as an optional, read-only explainer if `GEMINI_API_KEY` is provided. |
| **Legacy Unrouted Compatibility Files** | **Retained for Test/Import Compatibility** | `src/pages/VendorsPage.tsx` and `src/pages/InventoryPage.tsx` are unrouted in `App.tsx` (superseded by `SuppliersPage.tsx` and `InventoryDashboard.tsx`) but retained because `src/__tests__/bulkImportAndRestoration.test.ts` statically verifies their tenant-scoped subscriptions. Legacy Construction ERP pages/components (`UserAccessManagementPage`, `AdminDataManagement`, `DocumentTraceabilityFlow`, `VendorIntelligenceDialog`, `SearchableMaterialSelector`, `accessControlService`, `migrationService`, `ProductNameResolver`, `notificationAndAuditService`) have been removed. |

---

## 6. Olostep Live Supplier Intelligence

Olostep Live Supplier Intelligence provides live public web research for Indian wholesale distributors/suppliers directly inside `SupplierIntelligenceModal.tsx`, mounted in **three active UI locations**:
- `src/components/ProductDetails.tsx` ("Supplier Intelligence" button)
- `src/pages/SuppliersPage.tsx` (Products mapping tab)
- `src/pages/ReorderRecommendationsPage.tsx` (Unmapped/candidate sourcing action)

### Server Endpoints (`server.ts` & `server/services/olostepService.ts`)
- `GET /api/supplier-intelligence/status` — Public health/config check returning `{ isConfigured, service, endpoints: ["/v1/answers", "/v1/searches", "/v1/scrapes"] }`.
- `POST /api/supplier-intelligence/research` (`verifyShopUser`) — Runs live supplier discovery for `{ productId, productName, brand, sku, category, uom, packSize, location, forceFresh }`.
- `POST /api/supplier-intelligence/scrape` (`verifyShopUser`) — Deep-scrapes a specific source URL (`POST https://api.olostep.com/v1/scrapes`, `{ url_to_scrape, formats: ["markdown"] }`).
- `GET /api/supplier-intelligence/trace` (`verifyShopUser`) — Returns up to the 50 most recent `SupplierResearchTrace` records stored in server memory for `req.user.shopId`.
- `POST /api/supplier-intelligence/approve-mapping` (`verifyShopUser` + `OWNER`/`MANAGER`/`ADMIN` check) — Human approval gate creating/linking a `Supplier` and `SupplierProductMapping` in Firestore and recording an `audit_logs` entry.

### Execution & Deterministic Evidence Pipeline
1. **Cache & Rate-Limit Check:** Checks a 15-minute in-memory `cache` (`CACHE_TTL_MS = 15 * 60 * 1000`, keyed by `shopId + productName + brand + location`, bypassed when `forceFresh: true`) and an in-memory per-shop sliding window rate limit (`MAX_REQUESTS_PER_HOUR = 30`).
2. **Search Query Construction (`buildSupplierSearchQuery`):** Normalizes units (e.g., `1L` -> `1 litre`) and builds `<brand> <productName> distributor wholesaler supplier <location | India>`.
3. **Olostep Search (`POST /v1/searches`):** Retrieves web links (`result.links[]`), filtering out non-commercial domains (`youtube`, `instagram`, `twitter/x`, `wikipedia`, `pinterest`, `reddit`, `quora`).
4. **Targeted Scrape (`POST /v1/scrapes`):** Scrapes up to **2** top relevant URLs (when markdown is not already embedded) with a 10s timeout to conserve credits.
5. **Commercial Extraction & Fallback (`POST /v1/answers`):** Parses listed price (`INR`), MOQ, pack size, phone/email, address, delivery area, and lead time deterministically from snippets/markdown via `extractCommercialFieldsFromContent`. Only if `0` candidates are extracted does it fall back to `POST /v1/answers` with a strict JSON schema (`NOT_FOUND` for absent values).
6. **Deterministic Evidence Categorization (`evaluateSupplierEvidence`):** Evaluates 9 per-field statuses (`VERIFIED` / `UNVERIFIED` / `NOT_FOUND`) and assigns one of three categories **without fabricating missing data or claiming automated legal/authenticity verification**:
   - `VERIFIED_INFORMATION`: Valid public web source URL + identified supplier with contact/website + exact product/brand match + verified contact + at least one verified commercial field (price, MOQ, or lead time).
   - `PARTIALLY_VERIFIED`: Valid public source URL + identified supplier + product/brand relevance, even when price/MOQ/lead time are `NOT_FOUND`.
   - `INSUFFICIENT_EVIDENCE`: Missing valid source URL or unidentifiable supplier.
7. **Human Approval Gate (`approveSupplierMapping`):**
   - Enforces `idempotencyKey` replay protection (`approvalIdempotencyMap`), tenant `shopId` match, and `OWNER`/`MANAGER`/`ADMIN` role.
   - Reuses an existing shop supplier matched by `supplierName` or `phone` (or creates a new `suppliers` document), rejects duplicate active `(supplierId, productId)` mappings, and writes `supplierProductMappings` + `audit_logs` (`SUPPLIER_INTELLIGENCE_MAPPING_APPROVED`).
   - **Strict Procurement Boundary:** Never creates POs, never approves payments, and never mutates inventory/stocks.

### Data Boundary: Sent to Olostep vs. Kept Strictly Internal

| Sent to Olostep API | Kept Strictly Internal (Never Sent to Olostep) |
| :--- | :--- |
| Product name, brand (if searched), pack/unit phrasing, city/state store location, target public URLs (for `/v1/scrapes`) | `shopId`, user UIDs/emails, internal inventory levels (`stocks`), sales velocity (`ADS`), POS invoices, customer data, purchase orders, internal supplier pricing, `OLOSTEP_API_KEY`, Firebase tokens |

### Observability & Persistence Characteristics
- Research traces (`SupplierResearchTrace`: `endpointsCalled`, `httpStatus`, `durationMs`, `providerRequestId`, `searchResultsCount`, `urlsScraped`, `creditsConsumed`, `status`, `rejectionReasons`, `humanApprovalIdentity`), the 15-minute query cache, the 30/hr rate-limit counter, and the approval `idempotencyKey` map are stored **in Node.js server memory** (max 50 traces per shop; cleared on server restart). Approved suppliers, mappings, and `SUPPLIER_INTELLIGENCE_MAPPING_APPROVED` audit records are persisted in **Cloud Firestore**.

```mermaid
sequenceDiagram
    autonumber
    actor Manager as Owner / Manager
    participant Modal as SupplierIntelligenceModal
    participant API as Express (/api/supplier-intelligence/*)
    participant Olostep as OlostepService (Server)
    participant WebAPI as Olostep API v1
    participant DB as Cloud Firestore

    Manager->>Modal: Click "Supplier Intelligence" for Product
    Modal->>API: POST /research (Bearer ID Token, productName, brand, location)
    API->>API: verifyShopUser -> extract uid, shopId, role
    API->>Olostep: researchSuppliers(shopId, query...)
    Olostep->>Olostep: Check 15m Cache & 30/hr Rate Limit
    Olostep->>WebAPI: POST /v1/searches ({ query }) [OLOSTEP_API_KEY]
    WebAPI-->>Olostep: Search links[] + metadata
    Olostep->>WebAPI: POST /v1/scrapes (max 2 relevant URLs, markdown)
    WebAPI-->>Olostep: Scraped page markdown
    alt Zero candidates from search + scrape
        Olostep->>WebAPI: POST /v1/answers (structured JSON schema fallback)
        WebAPI-->>Olostep: JSON candidates + sources
    end
    Olostep->>Olostep: evaluateSupplierEvidence() -> Categorize & record in-memory Trace
    Olostep-->>Modal: Candidates + Verification Matrix + Trace
    Manager->>Modal: Review evidence, edit terms, click "Approve & Map Supplier"
    Modal->>API: POST /approve-mapping (idempotencyKey, supplierData, mappingData)
    API->>Olostep: approveSupplierMapping() [Role: OWNER/MANAGER/ADMIN]
    Olostep->>DB: Deduplicate/create suppliers + create supplierProductMappings + log audit_logs
    DB-->>Modal: Success (mappingId, supplierId)
```

---

## 7. AI Assistant — Removed / Separated Functionality

The previous conversational Gemini AI Assistant is **excluded from the primary application navigation (`Sidebar.tsx`) and decoupled from core retail inventory, purchasing, billing, and replenishment workflows**:

- **UI Separation:** `Sidebar.tsx` contains no link to `/ai-assistant`, and core pages (`Dashboard`, `InventoryDashboard`, `OrdersPage`, `BillingPage`, `ReturnsPage`, `SuppliersPage`, `ReorderRecommendationsPage`) operate 100% deterministically without Gemini or any LLM.
- **Residual / Optional Route:** `src/pages/AiAssistantPage.tsx` remains lazy-imported and mounted at `/ai-assistant` in `src/App.tsx`, paired with `POST /api/ai/assistant` in `server.ts`.
- **Current Behavior When Invoked:**
  - If `GEMINI_API_KEY` is unset (the default optional state in `.env.example`), `POST /api/ai/assistant` immediately returns `HTTP 503` (`isUnavailable: true`).
  - If `GEMINI_API_KEY` is configured, the server verifies the caller's Firebase ID token, fetches tenant-scoped Firestore data via Admin SDK or REST API, runs deterministic `computeRetailInventoryRows` + `ReorderCalculationEngine.calculateRecommendations`, and passes that read-only snapshot as grounding context to `@google/genai` (`gemini-4-hydrogen`). Its system instruction forbids mutations or independent calculations.
- **Distinction from Olostep:** Olostep Supplier Intelligence (`server/services/olostepService.ts`) handles external public supplier web search and deterministic evidence scoring using `OLOSTEP_API_KEY`; it does **not** use `@google/genai` or `GEMINI_API_KEY`.

---

## 8. Complete Firestore Database Architecture

- **Firebase Project ID:** `gen-lang-client-0883711283`
- **Configured Named Firestore Database ID:** `ai-studio-kiranainventorym-e93a6e3b-4cfa-4afe-8808-08136ddd2ca0` (initialized in `src/lib/firebase.ts` via `getFirestore(app, firebaseConfig.firestoreDatabaseId)`).

### Active Retail & Multi-Tenant Collections

| Collection | Document ID Strategy | Key Fields | Primary Writers / Readers |
| :--- | :--- | :--- | :--- |
| **`shops`** | `shop_<rand>_<ts>` | `shopId`, `shopName`, `ownerUid`, `phone`, `address`, `gstin`, `status` | `AuthProvider.createShop` |
| **`users`** | `{uid}` (Firebase Auth UID) | `uid`, `email`, `username`, `name`, `shopId`, `role`, `status`, `createdAt` | `AuthProvider`, `/api/admin/users`, `UsersPage` |
| **`shopMemberships`** | `{shopId}_{uid}` | `shopId`, `uid`, `role`, `status`, `createdAt` | `AuthProvider.createShop` |
| **`products`** | Auto-ID | `shopId`, `name`, `sku`, `barcode`, `brand`, `category`, `subcategory`, `uom`/`unit`, `purchasePrice`, `sellingPrice`/`unitPrice`, `mrp`, `gstPercent`, `hsnCode`, `minStockLevel`, `reorderLevel`, `reorderQuantity`, `preferredSupplierId`/`supplierName`, `status`, `isDeleted` | `ProductService` (`add`, `batchAdd`, `update`, `softDelete`) |
| **`stocks`** | Canonical: `{shopId}_MAIN_WAREHOUSE_{productId}` (legacy fallbacks supported) | `shopId`, `projectId` (`MAIN_WAREHOUSE`), `productId`, `physicalStock`, `quantity`, `reservedStock`, `availableStock`, `incomingQuantity`, `unitCost`, `inventoryValue`, `ledgerSynced`, `lastUpdated` | `InventoryService`, `GoodsReceiptService`, `SalesBillingService`, `ReturnToVendorService`, `MovementService`, `InventoryReconciliationService` |
| **`stockMovements`** | Auto-ID (or deterministic idempotent key) | `shopId`, `projectId`, `productId`, `type` (`MovementType`), `quantity` (signed), `unitCost`, `previousStock`, `newStock`, `referenceId`, `referenceNumber`, `referenceType`, `notes`, `performedBy`, `createdAt` | `MovementService`, `GoodsReceiptService`, `SalesBillingService`, `ReturnToVendorService`, `ProductService.batchAdd` |
| **`suppliers`** | Auto-ID (`supplierId` synced on doc) | `supplierId`, `shopId`, `supplierName`, `contactPerson`, `phone`, `email`, `address`, `city`, `gstNumber`, `isActive`, `isDeleted`, `statusUpdatedAt` | `SupplierService`, `OlostepService` approval gate |
| **`supplierProductMappings`** | Auto-ID (`mappingId` synced on doc) | `mappingId`, `shopId`, `supplierId`, `productId`, `supplierProductCode`, `purchasePrice`, `packSize`, `minimumOrderQuantity`, `leadTimeDays`, `isPreferred`, `isActive`, `isDeleted` | `SupplierMappingService`, `OlostepService` approval gate |
| **`purchaseOrders`** | Auto-ID (`poNumber`: `PO-YYYY-NNN` or `PO-YYYY-NNNN`) | `shopId`, `poNumber`, `projectId`, `vendorId`, `vendorName`, `status`, `items[]` (`productId`, `quantityOrdered`, `quantityReceived`, `unitPrice`, `lineTotal`), `subtotal`, `gstAmount`, `grandTotal`, `paymentMode`, `amountPaid`, `outstandingAmount`, `paymentHistory[]`, `priceVerification`, `invoiceAttachment` | `POService`, `ReorderApprovalService`, `GoodsReceiptService` |
| **`goodsReceipts`** | Auto-ID (`receiptNumber`: `GRN-YYYY-NNNN`) | `shopId`, `receiptNumber`, `poId`, `poNumber`, `supplierId`, `supplierName`, `receivedDate`, `receivedBy`, `items[]` (`productId`, `orderedQty`, `newlyReceivedQty`, `rejectedQty`, `unitPrice`), `totalAcceptedQty`, `idempotencyKey` | `GoodsReceiptService.receiveGoods` |
| **`salesInvoices`** | Auto-ID (`invoiceNumber`: `INV-YYYY-NNNNN`) | `shopId`, `invoiceNumber`, `idempotencyKey`, `customerName`, `customerMobile`, `lineItems[]`, `subtotal`, `totalDiscount`, `totalTax`, `grandTotal`, `paymentMode`, `amountPaid`, `paymentStatus`, `invoiceStatus` (`FINALIZED` / `CANCELLED`), `invoiceDate`, `cashierId` | `SalesBillingService` (`finalizeInvoice`, `cancelInvoice`) |
| **`salesReturns`** | Auto-ID (`returnNumber`: `RET-YYYY-NNNNN`) | `shopId`, `returnNumber`, `sourceType` (`INVOICE` / `MANUAL`), `invoiceId`, `invoiceNumber`, `customerName`, `returnedItems[]` (`productId`, `quantity`, `condition`: `RESELLABLE` / `DAMAGED` / `OTHER`, `refundAmount`), `totalRefundAmount`, `refundMode`, `refundStatus`, `reason`, `idempotencyKey` | `SalesBillingService.processReturn` |
| **`returnsToVendor`** | Auto-ID (`rtvNumber`: `PR-RET-YYYY-NNNNN`) | `shopId`, `rtvNumber`, `sourceType` (`PO` / `GRN` / `MANUAL`), `vendorId`, `vendorName`, `poId`, `grnId`, `items[]`, `totalReturnValue`, `reasonCategory`, `status` (`COMPLETED` / `APPROVED` / `PENDING` / `REJECTED`), `idempotencyKey` | `ReturnToVendorService` (`createReturn`, `approve`, `reject`) |
| **`salesImports`** | Auto-ID | `shopId`, `fileName`, `fileType`, `fileHash`, `totalRows`, `validRows`, `errorRows`, `duplicateRows`, `status`, `importedBy`, `importedAt` | `SalesImportService` |
| **`salesRecords`** | Auto-ID | `shopId`, `importId`, `productId`, `productName`, `sku`, `quantitySold`, `saleDate`, `unitPrice`, `totalAmount` | `SalesImportService`, `ReorderCalculationEngine` |
| **`reorderApprovals`** | Deterministic/Auto-ID per `shopId` + `productId` | `shopId`, `productId`, `recommendedQty`, `approvedQty`, `supplierId`, `status` (`PENDING` / `APPROVED` / `REJECTED` / `PO_CREATED`), `poId`, `rejectionReason` | `ReorderApprovalService` |
| **`shopCounters`** | `{shopId}_{PREFIX}_{YEAR}` | `shopId`, `prefix` (`INV`, `SR`, `PR_RET`), `financialYear`, `seq` | Transactional counters in `SalesBillingService` & `ReturnToVendorService` |
| **`catalogImports`** | Auto-ID | `shopId`, `fileName`, `totalRows`, `insertedCount`, `skippedDuplicates`, `createdAt`, `importedBy` | `CatalogImportService` |
| **`auditLogEvents` / `auditLogs` / `audit_logs` / `poDeletionAudit`** | Auto-ID | `shopId`, `action`, `entityType`, `entityId`, `details`, `userId`, `timestamp` | `AuditService`, `AuditLogService`, `POService`, `OlostepService` |
| **`notifications`**, **`materialPriceHistory`**, **`systemBackups`**, **`demoRequests`** | Auto-ID | Alerts, historical item unit costs, full JSON backup snapshots, public demo leads | `NotificationService`, `MaterialPriceHistoryService`, `backupService`, `DemoRequestForm` |

### Legacy & Compatibility Collections
- **`grns` (`GRNService`) & `vendors` (`VendorService`) & `projects` (`ProjectService`):** Maintained for read compatibility with pre-simplification records (`OrdersPage`, `ReportsPage`, `ReturnsPage`, `inventory.ts`).
- **Legacy Construction ERP / CostPro Collections (in `backupService.ts` / `firebase-blueprint.json`):** `purchaseRequisitions`, `deliveryChallans`, `vendorDeliveryDocuments`, `virtualWarehouseReceipts`, `projectReturns`, `returnsToStore`, `projectIssues`, `damaged_inventory`, `reservations`, `siteTasks`, `dailyReports`, `mp_pwd_*`, MDM collections (`material_categories`, `material_subcategories`, `material_types`, `uoms`, `material_sizes`).

```mermaid
erDiagram
    SHOPS ||--o{ USERS : "employs (shopId)"
    SHOPS ||--o{ SHOP_MEMBERSHIPS : "grants access"
    SHOPS ||--o{ PRODUCTS : "owns catalog"
    SHOPS ||--o{ SUPPLIERS : "sources from"
    PRODUCTS ||--o{ STOCKS : "stores balance (MAIN_WAREHOUSE)"
    PRODUCTS ||--o{ STOCK_MOVEMENTS : "logs ledger"
    PRODUCTS ||--o{ SUPPLIER_PRODUCT_MAPPINGS : "mapped to"
    SUPPLIERS ||--o{ SUPPLIER_PRODUCT_MAPPINGS : "supplies"
    SUPPLIERS ||--o{ PURCHASE_ORDERS : "receives PO"
    PURCHASE_ORDERS ||--o{ GOODS_RECEIPTS : "fulfilled by"
    PURCHASE_ORDERS ||--o{ RETURNS_TO_VENDOR : "returned via"
    PRODUCTS ||--o{ SALES_RECORDS : "imported demand"
    SALES_INVOICES ||--o{ SALES_RETURNS : "refunded via"
    SHOPS ||--o{ SHOP_COUNTERS : "atomic numbering"
    SHOPS ||--o{ REORDER_APPROVALS : "queues replenishment"
```

---

## 9. Inventory & Stock Engine

Implemented in `src/utils/inventory.ts`, `src/services/store.ts` (`InventoryService`, `MovementService`, `InventoryReconciliationService`), and `src/services/inventoryValuationService.ts`.

### Canonical Stock Document Resolution
- **Default Store Location:** `MAIN_WAREHOUSE_PROJECT_ID = 'MAIN_WAREHOUSE'` (displayed as `"Main Store"`).
- **Canonical Document ID:** `${shopId}_MAIN_WAREHOUSE_${productId}` (created by `getCanonicalStockDocId`).
- **Transaction Candidate Lookup (`collectCandidateStockRefs`):** Reads `${shopId}_${projectId}_${productId}`, `${shopId}_${productId}`, and `${projectId}_${productId}`, then selects the primary snapshot via `resolveAuthoritativeStockRecord`—preferring an existing document with positive physical stock over zero-quantity incoming placeholders (`incomingQuantity > 0 && physicalStock === 0 && ledgerSynced === false`), and synchronizing updates across matched legacy documents inside the same transaction.

### Stock Calculation & Weighted Average Cost
`calculateStockForProduct` (and O(1)-indexed `buildStockCalculationIndex`) uses **Snapshot-First + Ledger-Fallback**:
1. Computes `ledgerStock` (sum of physical signed movements), `incomingPO` (undelivered approved/ordered PO quantities minus received), `pendingGRN`, and `reservedStock`.
2. **Authoritative Current Stock:** Uses the authoritative `stocks` document (`physicalStock ?? quantity`) whenever available (preserving imported opening stock and manual adjustments), falling back to `ledgerStock` replay only when no `stocks` record exists, when a `maxTimestampMs` cutoff is requested, or when an un-synced `0`-qty incoming placeholder has positive physical inflows.
3. **Key Invariants:**
   - `availableStock = Math.max(0, currentStock - reservedStock)`
   - `incomingQuantity = incomingPO + pendingGRN` (never inflates `currentStock` until physical receipt)
   - **Weighted Average Cost (`computeGoodsReceiptTransition` & `INCREMENT` adjustments):**
     $$\text{New Unit Cost} = \frac{(\text{Old Qty} \times \text{Old Unit Cost}) + (\text{Added Qty} \times \text{Incoming Unit Cost})}{\text{Old Qty} + \text{Added Qty}}$$

### Atomic Transactions, Idempotency & Reconciliation
- **POS Checkout (`SalesBillingService.finalizeInvoice`):** Executes inside `runTransaction`, verifies `availableStock >= qty`, sets `ledgerSynced: true`, creates a deterministic idempotency marker (`${shopId}_${idempotencyKey}`), and writes negative `SALE_OUT` movements.
- **Goods Receiving (`GoodsReceiptService.receiveGoods`):** Atomic transaction guarding against duplicate `idempotencyKey` and over-receiving beyond `quantityOrdered - quantityReceived`.
- **Direct Stock Adjustments (`MovementService.directStockAdjustment`):** Supports `INCREMENT` (`STOCK_IN`), `DECREMENT` (`STOCK_OUT`), `DAMAGE_ENTRY`, `SCRAP_ENTRY`, `ADJUSTMENT_ENTRY`, and `STOCK_ADJUSTMENT`, blocking negative balances.
- **Reconciliation (`InventoryReconciliationService`):** Preview mode audits `stocks` vs. historical `stockMovements`; apply mode commits `writeBatch` repairs with audit logging without resetting valid opening balances.

```mermaid
flowchart LR
    OS["Bulk Import / Opening Stock<br/>(OPENING_STOCK +qty)"] --> Ledger
    GR["PO Goods Receipt<br/>(STOCK_IN +acceptedQty)"] --> Ledger
    SR_Resell["Sales Return: RESELLABLE<br/>(RETURN_IN +qty)"] --> Ledger
    InvCancel["Invoice Cancellation<br/>(STOCK_IN +qty)"] --> Ledger
    AdjIn["Manual Adjustment: INCREMENT<br/>(STOCK_IN +qty)"] --> Ledger

    Ledger[("Main Store Balance<br/>stocks/{shopId}_MAIN_WAREHOUSE_{productId}<br/>+ stockMovements ledger")]

    Ledger -->|"SALE_OUT (-qty)"| POS["POS Checkout<br/>(Blocks if availableStock < qty)"]
    Ledger -->|"RETURN_TO_VENDOR (-qty)"| PR["Purchase Return<br/>(Blocks if physicalStock < qty)"]
    Ledger -->|"STOCK_OUT / DAMAGE / SCRAP (-qty)"| AdjOut["Manual Reduction / Damage"]

    SR_Dmg["Sales Return: DAMAGED / OTHER"] -->|"DAMAGED_RETURN (qty 0)"| AuditOnly["Recorded in stockMovements<br/>& salesReturns (Sellable stock unchanged)"]
    PO_Wait["Approved / Ordered POs"] -.->|"incomingQuantity only"| Incoming["Displayed as Incoming Stock<br/>(Not sellable until received)"]
```

---

## 10. Purchasing & Procurement Workflow

### Deterministic Reorder Calculation (`src/services/reorderEngine.ts`)
`ReorderCalculationEngine.calculateRecommendations` computes reorder suggestions deterministically across all active catalog products (`isActiveCatalogProduct`):

1. **Demand Aggregation (Deduplicated):**
   - Sums `quantitySold` from imported `salesRecords`.
   - Sums net sold units from `FINALIZED` POS `salesInvoices` minus non-excluded `salesReturns` (ignoring `PENDING`, `DRAFT`, `REJECTED`, `CANCELLED`, `VOIDED`).
   - Prevents double counting by skipping `salesRecords` linked to an already counted `salesInvoices` ID, and intentionally excludes `SALE_OUT` ledger movements, POs, and GRNs from sales velocity.
2. **Observation Window & Formulas:**
   - `observationWindowDays`: Explicit option (`30D`/`60D`/`90D`), or `(endDate - startDate + 1)`, or inclusive calendar days between earliest and latest shop sale date.
   - $\text{ADS} = \begin{cases} \dfrac{\text{Total Net Sold}}{\text{observationWindowDays}} & \text{if } \text{totalSold} > 0 \\ 0 & \text{otherwise} \end{cases}$
   - $\text{Lead Time Demand} = \lceil \text{ADS} \times \text{leadTimeDays} \rceil$
   - $\text{Velocity Target} = \lceil \text{ADS} \times (\text{targetCoverageDays} + \text{leadTimeDays}) \rceil + \text{safetyStock}$ (default `targetCoverageDays = 15`)
   - $\text{Target Stock} = \max(\text{Velocity Target},\ \text{reorderThreshold} + \text{safetyStock})$
   - $\text{Reorder Point (ROP)} = \text{reorderThreshold} + \text{safetyStock} + \text{Lead Time Demand}$
   - $\text{Effective Stock} = \text{currentStock} + \text{incomingStock}$
   - $\text{Raw Needed} = \max(0,\ \text{Target Stock} - \text{Effective Stock})$
   - $\text{Recommended Qty}$: Rounded up to multiples of `packSize` ($\lceil \text{Raw Needed} / \text{packSize} \rceil \times \text{packSize}$), then raised to $\lceil \text{MOQ} / \text{packSize} \rceil \times \text{packSize}$ if below `MOQ`.
3. **Supplier Resolution Priority (`resolveProductSupplier`):**
   1. Active `supplierProductMappings` entry with `isPreferred === true` linked to an active supplier (`EXPLICIT_MAPPING`).
   2. Only if **zero** active mappings exist for the product: matches catalog `preferredSupplierId` / `supplierId` or normalized `supplierName` against active suppliers (`CATALOG_MATCH`).
   3. Otherwise returns `preferredSupplier: null` (`NONE`), prompting mapping or Olostep discovery.

### Reorder Approval -> PO -> Direct Goods Receiving
- **Approval & PO Generation:** `ReorderApprovalService.approveAndCreatePOsDetailed` records approvals in `reorderApprovals`, partitions items by supplier (`partitionApprovalsForSupplierPOs`), and generates supplier-grouped Purchase Orders (`PO-YYYY-NNNN`).
- **PO Management (`OrdersPage.tsx` & `POService`):**
  - Checks historical prices (`MaterialPriceHistoryService`): `>10%` increase triggers a manager warning; `>15%` sets `status = 'PRICE_VERIFICATION_REQUIRED'`.
  - Supports supplier invoice upload/amount verification, GST/discount/freight calculation, payment tracking (`Credit` / `Advance`, `RecordPaymentModal`), and PDF export (`poPdfExport.ts`).
- **Direct Receiving (`GoodsReceiptService.receiveGoods`):**
  - Inside `OrdersPage.tsx`, store staff enter received and rejected quantities directly against an approved/shipped/partial PO.
  - Atomically writes `goodsReceipts` (`GRN-YYYY-NNNN`), updates `purchaseOrders.items[].quantityReceived` and PO status (`PARTIAL_RECEIVED` / `RECEIVED`), updates weighted-average `stocks`, and appends `STOCK_IN` `stockMovements`.

```mermaid
flowchart TD
    Demand["Sales Demand<br/>(Imported salesRecords + Net FINALIZED POS salesInvoices - salesReturns)"] --> Engine
    StockState["Main Store Stock & Incoming POs"] --> Engine
    SupMap["Supplier Resolution<br/>(Preferred Mapping -> Catalog Fallback -> Olostep)"] --> Engine

    Engine["ReorderCalculationEngine<br/>(ADS, ROP, Pack Size, MOQ)"] --> Recs["ReorderRecommendationsPage<br/>(NEEDS_REORDER / AT_RISK / SUFFICIENT)"]
    Recs -->|"Owner / Manager Approval"| PO["POService: Create / Group Purchase Order<br/>(purchaseOrders: DRAFT/APPROVED/ORDERED)"]
    PO -->|"Deliveries Arrive"| Recv["OrdersPage: Direct Goods Receiving<br/>(GoodsReceiptService.receiveGoods)"]
    Recv -->|"Atomic runTransaction"| UpdatePO["Update PO quantityReceived<br/>(PARTIAL_RECEIVED -> RECEIVED)"]
    Recv -->|"Atomic runTransaction"| WriteGR["Create goodsReceipts/{id}<br/>+ STOCK_IN movement + stocks"]
```

---

## 11. Sales & Returns Workflow

### POS Billing (`src/pages/BillingPage.tsx` & `SalesBillingService`)
1. Cashier scans/searches products (showing live `availableStock` from `calculateStockForProduct`), builds a cart with optional line discounts, enters customer details and payment mode (`Cash`, `UPI`, `Card`, `Bank Transfer`, `Credit`).
2. `SalesBillingService.finalizeInvoice` executes an atomic `runTransaction`:
   - Checks `idempotencyKey` marker (`${shopId}_${idempotencyKey}`).
   - Increments `shopCounters/${shopId}_INV_${financialYear}` -> formats `INV-YYYY-NNNNN`.
   - Deducts each item via `computeSalesDeductionTransition` (throwing if `availableStock < qty`).
   - Persists `salesInvoices`, updates canonical & legacy `stocks`, appends `SALE_OUT` `stockMovements`, and writes `auditLogs`.
3. `posInvoicePdf.ts` lazily loads embedded `DejaVuSans` fonts (`invoicePdfFonts.ts`) for thermal/A4 PDF print and download with exact Indian `₹` formatting.
4. `cancelInvoice` atomically marks `invoiceStatus: 'CANCELLED'` and restores deducted quantities via `STOCK_IN` movements.

### Unified Returns Hub (`src/pages/ReturnsPage.tsx` & `src/utils/returns.ts`)
Accessible directly from **Inventory → Returns** (`/returns`) and **Sales & Billing → Sales Returns** (`/billing/returns`):

#### A. Purchase Returns (`PurchaseReturnWizard.tsx` -> `ReturnToVendorService.createReturn`)
- **Sources:** `PO` (received Purchase Order), `GRN` (`goodsReceipts` or legacy `grns`), or `MANUAL` supplier return.
- **Validation & Caps (`getEligiblePurchaseReturnItems`):** Per item, caps returnable quantity at $\min(\text{ReceivedQty} - \text{PreviouslyReturnedQty},\ \text{MainStorePhysicalStock})$.
- **Atomic Execution (`runTransaction`):** Validates shop ownership, idempotency, physical stock, and receipt caps; decrements `stocks`; appends negative `RETURN_TO_VENDOR` `stockMovements`; increments `shopCounters/${shopId}_PR_RET_${year}` -> `PR-RET-YYYY-NNNNN`; creates `returnsToVendor` (`status: 'COMPLETED'`); logs `PURCHASE_RETURN_CREATED` audit event.

```mermaid
flowchart TD
    Start["ReturnsPage -> Create Purchase Return"] --> Step1["Step 1: Select Active Supplier"]
    Step1 --> Step2["Step 2: Choose Source (Received PO / Receipt / Manual)"]
    Step2 --> Step3["Step 3: Compute Eligible Qty<br/>min(Received - PreviouslyReturned, MainStorePhysicalStock)"]
    Step3 --> Step4["Step 4: Enter Qty, Reason Category, Date, Remarks"]
    Step4 --> Tx["ReturnToVendorService.createReturn (runTransaction)"]
    Tx --> Check{"Valid shop, idempotency,<br/>stock >= qty & cap >= qty?"}
    Check -->|"No"| Abort["Abort Transaction & Show Error"]
    Check -->|"Yes"| Commit["1. Increment PR-RET-YYYY-NNNNN counter<br/>2. Deduct stocks balance<br/>3. Append RETURN_TO_VENDOR (-qty) movement<br/>4. Create returnsToVendor + auditLogEvents"]
    Commit --> Note["Open Printable Return Note PDF (ReturnNoteModal)"]
```

#### B. Sales Returns (`SalesReturnWizard.tsx` -> `SalesBillingService.processReturn`)
- **Sources:** `INVOICE` (non-cancelled `salesInvoices`) or `MANUAL` return.
- **Eligible Rate & Qty (`getEligibleSalesReturnItems`):** Computes proportional unit refund price (`lineTotal / quantity`) and remaining returnable qty (`soldQty - previouslyReturnedQty`).
- **Condition-Based Inventory Branching:**
  - `RESELLABLE`: Atomically increments `stocks` and logs positive `RETURN_IN` `+qty` movement.
  - `DAMAGED` or `OTHER`: Leaves sellable `stocks` untouched and logs a `0`-quantity `DAMAGED_RETURN` audit movement (`requestedQty` preserved in metadata).
- **Atomic Persistence:** Increments `shopCounters/${shopId}_SR_${year}` -> `RET-YYYY-NNNNN`, records `refundStatus` (`REFUNDED`, `CREDIT_NOTE`, `ADJUSTED`, `PENDING`) and `refundMode`, writes `salesReturns`, and emits `SALES_RETURN_CREATED`.

```mermaid
flowchart TD
    Start["ReturnsPage -> Create Sales Return"] --> Source{"Source Mode?"}
    Source -->|"INVOICE"| Inv["Select Non-Cancelled Sales Invoice<br/>Compute remaining eligible qty & unit refund rate"]
    Source -->|"MANUAL"| Man["Select Catalog Product & Customer Details"]
    Inv --> Cond["Select Item Qty, Condition (RESELLABLE / DAMAGED / OTHER),<br/>Reason & Refund Status/Mode"]
    Man --> Cond
    Cond --> Tx["SalesBillingService.processReturn (runTransaction)"]
    Tx --> Branch{"Item Condition?"}
    Branch -->|"RESELLABLE"| Restock["Increment stocks balance<br/>+ Append RETURN_IN (+qty) movement"]
    Branch -->|"DAMAGED / OTHER"| NoRestock["Keep sellable stocks unchanged<br/>+ Append DAMAGED_RETURN (qty: 0) movement"]
    Restock --> Save["Increment RET-YYYY-NNNNN counter<br/>+ Save salesReturns + auditLogs"]
    NoRestock --> Save
    Save --> Note["Open Printable Credit/Refund Note PDF"]
```

---

## 12. Bulk Import Architecture

### Bulk Catalog Excel/CSV Import (`BulkUploadDialog.tsx` + `src/utils/bulkProductImport.ts` + `ProductService.batchAdd`)
1. **Workbook & Sheet Selection (`parseCatalogImportWorkbook`):** Uses SheetJS (`xlsx`) to scan sheets, skips instruction tabs (`Read Me`, `Instructions`, `Guide`), and scores sheets by alias header matches across the first 10 rows.
2. **Column Mapping & Validation:** Maps 15 canonical headers (required: `Product Name`, `Category`, `Unit`). Strictly parses numbers (stripping `₹`/`,`, handling `%` on GST, preserving explicit `0` for GST and minimum stock, rejecting negative values). Auto-generates `AUTO-XXXX-R###` SKUs when blank.
3. **Tenant Deduplication & Supplier Linking:** Checks incoming rows against both active shop catalog products and earlier rows in the same file by normalized Name, SKU, and Barcode (without cross-shop collision). Matches active suppliers by normalized name (`supplierName` -> `preferredSupplierId`) without creating unverified ghost suppliers.
4. **Firestore Batch Planning (`planProductImportBatches`):** Keeps every `writeBatch` commit `<= 400` operations (respecting Firestore's 500-op hard limit):
   - Product with `openingStock == 0` -> `1` write (`products`).
   - Product with `openingStock > 0` -> `3` writes (`products` + canonical `stocks/{shopId}_MAIN_WAREHOUSE_{productId}` + `OPENING_STOCK` `stockMovements`).
5. **Audit Trail:** Records summary metrics (`totalRows`, `insertedCount`, `skippedDuplicates`) in `catalogImports`.

### Bulk Historical Sales Import (`SalesImportPage.tsx` + `SalesImportService`)
- Parses multi-sheet Excel/CSV sales exports (`xlsx`), allows interactive column-to-field mapping (`productCol`, `qtyCol`, `dateCol`, `priceCol`, `amountCol`), checks file hash for duplicate imports, matches SKUs/names/barcodes to the shop's catalog, and commits `salesImports` + `salesRecords` in batches for `ReorderCalculationEngine`.

```mermaid
flowchart TD
    Upload["Upload .xlsx / .xls / .csv<br/>(BulkUploadDialog)"] --> Parse["parseCatalogImportWorkbook (xlsx)<br/>Skip 'Read Me' sheets -> Auto-detect header row"]
    Parse --> Validate["Strict Row & Numeric Validation<br/>(Preserve 0 GST/MinStock, auto-gen SKU if blank)"]
    Validate --> Dedupe["Tenant-Scoped Deduplication<br/>(Check active catalog & in-file Name / SKU / Barcode)"]
    Dedupe --> SupMatch["Match Active Shop Suppliers by Name<br/>(Zero auto-created ghost suppliers)"]
    SupMatch --> Preview["Preview Valid vs Error/Duplicate Rows<br/>(Reject all-or-invalid submission guard)"]
    Preview --> Plan["planProductImportBatches<br/>(Max 400 Firestore ops per writeBatch)"]
    Plan --> Commit["ProductService.batchAdd<br/>1 op (products) or 3 ops (products + canonical stocks + OPENING_STOCK movement)"]
    Commit --> Log["CatalogImportService.logImport -> catalogImports"]
```

---

## 13. External Integrations Inventory

| Integration | Direction / Runtime | Purpose | Configuration / Auth | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Firebase Authentication** | Client SPA & Server Verify | User login (`@system.local` + Google OAuth popup) & ID token issuance/verification | `firebase-applet-config.json` (client); Admin SDK or Identity Toolkit REST (server) | Required for all protected routes & `/api/*` user endpoints |
| **Cloud Firestore** | Client Web SDK & Server Admin/REST | Multi-tenant document database & transactional ledger (`ai-studio-kiranainventorym-...`) | `firebase-applet-config.json` + optional Service Account env vars | Client enforces `firestore.rules`; server scopes by `users/{uid}.shopId` |
| **Olostep API v1** | Server-only (`server/services/olostepService.ts`) | Live public supplier discovery (`/v1/searches`, `/v1/scrapes`, `/v1/answers`) | `OLOSTEP_API_KEY` (optional, server-only) | Returns `API_KEY_MISSING` trace/503 status cleanly if unconfigured |
| **Google Gemini API (`@google/genai`)** | Server-only (`server.ts` `/api/ai/assistant`) | Optional read-only conversational assistant over shop snapshot | `GEMINI_API_KEY` (optional, server-only) | Excluded from sidebar navigation; returns 503 if unconfigured |
| **Client Document Tools** | Browser-only (`xlsx`, `jspdf`, `jspdf-autotable`) | Excel/CSV bulk catalog & sales parsing; PDF generation for Invoices, POs, Return Notes | Zero external calls | Uses embedded `DejaVuSans` TTF base64 for Unicode `₹` support |

---

## 14. Application Security

- **Secret Containment (`src/server/config/env.ts`):** `FIREBASE_PRIVATE_KEY`, `FIREBASE_CLIENT_EMAIL`, `OLOSTEP_API_KEY`, and `GEMINI_API_KEY` are never prefixed with `VITE_` and never bundled into client JavaScript. `redactSecrets()` scrubs Bearer tokens and API keys from Olostep error traces.
- **Sanitization of Untrusted Web Content:** `sanitizeWebString()` in `olostepService.ts` strips `<script>`, `<style>`, HTML tags, and control characters from scraped supplier listings before rendering or storing fields.
- **API Authentication & Role Gates:**
  - `/api/supplier-intelligence/research`, `/scrape`, `/trace`, and `/api/ai/assistant` require a verified Firebase ID token mapped to a valid `users/{uid}.shopId` (`verifyShopUser`).
  - `/api/supplier-intelligence/approve-mapping` additionally requires `OWNER`, `MANAGER`, or `ADMIN` and asserts `payload.shopId === req.user.shopId`.
  - `/api/admin/*` routes strictly require `verifyPlatformAdmin` (`users/{uid}.role === 'ADMIN'`).
- **Firestore Security Rules Audit (`firestore.rules`):**
  - `shops/{shopId}`: Read for owner/shop members/platform admin; create only by `ownerUid == request.auth.uid`; update only by `isShopOwner(shopId)` or `isPlatformAdmin()`; delete disabled (`false`).
  - `users/{userId}` & `shopMemberships/{membershipId}`: Self or `ADMIN` write; authenticated read.
  - **Legacy Rules Caveat (Lines 47–55):** The catch-all `match /{collection}/{documentId}` rule permits authenticated reads/writes when `shopId` matches `getUserData().shopId` **OR** when `shopId` is missing or empty (`''`) on the document for legacy data compatibility. Therefore, **strict client-side tenant scoping (`filterTenantScoped`, rejecting empty `shopId` in queries/writes, and `SupplierService` / `ProductService` validation guards) and server-side token verification remain essential defense-in-depth controls.**
- **Non-Destructive Audit Trails:** Supplier deactivation (`SupplierService.setSupplierActiveStatus`) preserves mapped products and PO history (`isActive: false`); PO deletion requires deletion reason auditing (`poDeletionAudit` + `auditLogs`); stock mutations require signed ledger entries.

---

## 15. Deployment & Environment Configuration

### Environment Variables (`.env.example` & `src/server/config/env.ts`)

| Variable | Required? | Purpose |
| :--- | :--- | :--- |
| `NODE_ENV` | Optional (`development` default) | `development`, `production`, or `test`. In `production`, Firebase Admin credentials become mandatory |
| `PORT` | Optional (`3000` default) | Express listen port (`1–65535`) |
| `APP_URL` | Optional (`http://localhost:3000`) | Self-referential application URL |
| `OLOSTEP_API_KEY` | Optional (Server-only) | Enables live supplier discovery via Olostep API v1 |
| `GEMINI_API_KEY` | Optional (Server-only) | Enables separated `/api/ai/assistant` endpoint |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Required in `production` (or if any one is provided) | Firebase Admin SDK credentials for privileged admin routes, readiness DB check, and server token verification |

### Startup, Build & Health Probes
- **Fail-Fast Config Validation:** `loadConfig()` validates all environment variables on startup and exits (`process.exit(1)`) on invalid ports, malformed emails, invalid PEM private keys, or missing Admin SDK vars in production.
- **Development (`npm run dev`):** Runs `tsx server.ts` on port `3000`, mounting Vite in middleware mode (`appType: "spa"`). `vite.config.ts` disables HMR when `DISABLE_HMR === 'true'`.
- **Production Build & Start:**
  - `npm run build`: Runs `vite build` (outputs static client to `dist/`) + `esbuild server.ts --bundle --platform=node --format=cjs --packages=external --sourcemap --outfile=dist/server.cjs`.
  - `npm start`: Runs `node dist/server.cjs`, serving `dist/` static assets with SPA fallback while forcing JSON responses on unmatched `/api/*` routes.
- **Health Endpoints & Graceful Shutdown:**
  - `GET /api/health/live` -> `200 { status: "alive", service: "KiranaReorderAgent", version, timestamp }`.
  - `GET /api/health/ready` -> In dev without Admin SDK returns `200 ok_client_mode`; with Admin SDK races `admin.firestore().listCollections()` against a `2500ms` timeout (returning `200` or `503`).
  - `GET /api/health` -> Legacy `200` status payload.
  - Handles `SIGTERM` and `SIGINT` to close the HTTP server and Firebase Admin apps cleanly (10s force timeout).

---

## 16. Testing & Quality Assurance

### Automated Test Suites (`npm test` via `package.json`)
`npm test` executes **9 sequential TypeScript test suites** via `tsx`:
1. `src/__tests__/env.test.ts` — Environment config parsing, PEM normalization, and fail-fast validation rules.
2. `src/__tests__/health.test.ts` — `/api/health/live` and `/api/health/ready` contract verification.
3. `src/__tests__/kirana.test.ts` — Core Kirana inventory, stock calculations, POS, and reorder domain tests.
4. `src/__tests__/posInvoicePdf.test.ts` — `posInvoicePdf.ts` Unicode `₹` formatting, DejaVuSans font embedding, and PDF text extraction assertions.
5. `src/__tests__/supplierIntelligence.test.ts` — Olostep query normalization, `/v1/answers` & `/v1/searches` parsing, deterministic evidence categorization, redaction, and approval gate idempotency/RBAC.
6. `src/__tests__/phase5Remediation.test.ts` — Empty-`shopId` subscription guards, financial-year invoice sequence isolation, 1,000-SKU precomputed index parity & latency (`< 50ms`), and dynamic PDF loading.
7. `src/__tests__/bulkImportAndRestoration.test.ts` — Multi-sheet workbook heuristic, 100-product import parsing, zero-value preservation, cross-shop duplicate isolation, `<= 400` op batch planning, and empty-`shopId` rejection.
8. `src/__tests__/returnsManagement.test.ts` — Purchase return & sales return eligibility, stock/cap enforcement, `RESELLABLE` vs. `DAMAGED_RETURN` (`0` qty) ledger rules, unified history merge, and tenant guards.
9. `src/__tests__/supplierStatusLifecycle.test.ts` — `AlertDialog` confirmation UI, supplier activation/deactivation persistence, active vs. all filtering, and role authorization.

### Performance & Quality Tooling
- **Type Checking:** `npm run lint` (`tsc --noEmit`).
- **Performance Benchmarks & Load Scripts:**
  - `src/__tests__/performanceBenchmark.ts` — Scale/latency benchmark suite.
  - `tests/performance/k6_api_load_test.js` — k6 API load test script.
  - `tests/performance/playwright_workflow_perf.spec.js` — Playwright navigation & memory audit script.
- **Verification Boundary:** All automated `src/__tests__/*` suites run deterministically using in-memory/mocked Firestore fixtures and pure engine functions; live end-to-end persistence and security rules behavior against the production Firestore instance require authenticated browser/Firebase verification.
