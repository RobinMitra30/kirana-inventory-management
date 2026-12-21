# KiranaReorderAgent

**AI-Assisted Retail Inventory Management & Automated Replenishment Platform for Neighbourhood Grocery (Kirana) Stores**

> **Homingo Hackathon – Edition 01** · **Track:** Automation  
> **Live Application:** https://kirana-inventory-management-psi.vercel.app  
> **GitHub Repository:** https://github.com/RobinMitra30/kirana-inventory-management/

[![React](https://img.shields.io/badge/React-19.0.1-61DAFB?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6.2-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20.0.0-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-4.21-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![Firebase](https://img.shields.io/badge/Firebase-Auth_%26_Firestore-FFCA28?logo=firebase&logoColor=black)](https://firebase.google.com/)

**KiranaReorderAgent** is a multi-tenant retail operations, Point-of-Sale (POS) billing, procurement, and deterministic inventory replenishment platform built for neighbourhood kirana and grocery stores. It connects counter sales and historical sales imports directly to explainable reorder calculations, automates supplier-grouped Purchase Order (PO) creation, reconciles Main Store stock through atomic transactions, and helps store managers discover B2B suppliers from the live public web when items lack preferred supplier mappings.

---

## Demo Access – For Judges

You can directly access the live application using the following testing credentials.

**Live Application:**  
https://kirana-inventory-management-psi.vercel.app/login

**Testing Credentials**

| Field | Details |
| :--- | :--- |
| **Email** | `testing@gmail.com` |
| **Password** | `Testing@1234` |

### Instructions
1. Open the live application using the link above.
2. Enter the provided testing email and password.
3. Click the **Login** button to access the application.
4. Explore the available modules and test the application's functionality.

> **Note:** These credentials are provided exclusively for project evaluation and demonstration purposes. Please do not modify or delete any existing project data.

---

## Table of Contents

- [Demo Access – For Judges](#demo-access--for-judges)
1. [Problem Statement](#1-problem-statement)
2. [Solution Overview](#2-solution-overview)
3. [Key Features](#3-key-features)
4. [Automation Workflow](#4-automation-workflow)
5. [AI Capabilities vs. Deterministic Business Logic](#5-ai-capabilities-vs-deterministic-business-logic)
6. [Olostep Live Supplier Intelligence](#6-olostep-live-supplier-intelligence)
7. [Inventory Replenishment Logic](#7-inventory-replenishment-logic)
8. [Technology Stack](#8-technology-stack)
9. [System Architecture](#9-system-architecture)
10. [User Roles and Access Control](#10-user-roles-and-access-control)
11. [Database Structure and Multi-Tenant Isolation](#11-database-structure-and-multi-tenant-isolation)
12. [Installation and Local Setup](#12-installation-and-local-setup)
13. [Environment Variable Configuration](#13-environment-variable-configuration)
14. [Available npm Scripts and Testing Instructions](#14-available-npm-scripts-and-testing-instructions)
15. [Deployment Instructions](#15-deployment-instructions)
16. [Security and Data Protection](#16-security-and-data-protection)
17. [Known Limitations and Remaining Technical Risks](#17-known-limitations-and-remaining-technical-risks)
18. [Future Improvements](#18-future-improvements)
19. [Hackathon Project Summary](#19-hackathon-project-summary)
20. [License and Disclaimer](#20-license-and-disclaimer)

---

## 1. Problem Statement

Neighbourhood grocery and kirana stores manage hundreds to thousands of fast-moving consumer goods (FMCG) across varied pack sizes, supplier lead times, GST slabs, and fluctuating daily demand—frequently without integrated tooling:

- **Disconnected Billing & Stock:** Counter sales are recorded in paper notebooks or standalone billing apps that never update stock balances or purchase forecasts.
- **Guesswork Replenishment:** Store owners reorder intuitively, leading either to stockouts of high-velocity staples (milk, atta, cooking oil, pulses) or overstocking slow-moving items and tying up working capital.
- **Manual PO & Supplier Overhead:** Reordering requires manually checking which supplier carries each SKU, remembering Minimum Order Quantities (MOQs) and carton pack sizes, and tracking partial deliveries across phone calls.
- **Fragmented Returns & Price Drift:** Customer returns and supplier returns rarely reconcile back into sellable vs. damaged stock ledgers, while unnoticed supplier unit-price increases erode thin retail margins.

---

## 2. Solution Overview

KiranaReorderAgent unifies daily store execution and automated replenishment into a single tenant-isolated web platform:

1. **Unified Stock & Demand Signal:** Every finalized POS bill (`salesInvoices`), customer return (`salesReturns`), and imported historical sales sheet (`salesRecords`) feeds an automated, deduplicated demand stream alongside real-time Main Store (`MAIN_WAREHOUSE`) stock snapshots and incoming PO balances.
2. **Explainable Automated Replenishment:** A deterministic calculation engine evaluates Average Daily Sales (ADS), supplier lead time, safety stock, pack-size multiples, and MOQ constraints to produce transparent reorder recommendations (`NEEDS_REORDER`, `AT_RISK`, `SUFFICIENT_STOCK`, `INSUFFICIENT_SALES_DATA`).
3. **One-Click Supplier-Grouped Procurement:** Approved reorder proposals automatically partition by preferred supplier into Purchase Orders, flag historical price spikes (`>10%` warning, `>15%` verification hold), and support direct inward receiving inside the PO screen.
4. **Evidence-Based Supplier Sourcing:** When SKUs lack a preferred distributor, managers can trigger Olostep Live Supplier Intelligence to research public web listings, score evidence deterministically, and approve new `suppliers` and `supplierProductMappings` through a strict human approval gate.

---

## 3. Key Features

All capabilities below reflect modules implemented and active in the current repository:

### Core Retail & Inventory Operations
- **Multi-Tenant Shop Onboarding (`/login`, `/onboarding`):** Username/Email & password (`<username>@system.local` or direct email) and Google Sign-In via Firebase Authentication, followed by atomic onboarding creating the tenant shop, `OWNER` profile, and membership binding.
- **Role-Aware Dashboard (`/dashboard`):** Live summary of active catalog SKUs, Main Store physical units, active Purchase Orders, active suppliers, low-stock alerts, and recent order activity.
- **Product Catalog & Bulk Excel/CSV Import (`/products`, `BulkUploadDialog.tsx`):** SKU/barcode catalog with categories, subcategories, HSN codes, GST percentages, MRP, purchase/selling prices, reorder thresholds, and Master Data Management (MDM) lookups. Multi-sheet `.xlsx` / `.xls` / `.csv` bulk onboarding skips instruction tabs, auto-detects headers across 15 fields, deduplicates Name/SKU/Barcode within the shop, auto-generates missing SKUs (`AUTO-XXXX-R###`), and commits up to 1,000 products safely in `<= 400`-operation Firestore batches.
- **Inventory Dashboard & Reconciliation (`/inventory/dashboard`):** Single-source-of-truth view (`MAIN_WAREHOUSE`) combining physical stock, reserved quantities, available stock, incoming PO quantities, and stock valuation, plus a preview/apply **Inventory Reconciliation** utility (`InventoryReconciliationService`) to resolve snapshot vs. movement drift without overwriting valid opening stock.
- **Stock Control & Immutable Ledger (`/inventory/control`, `/inventory/movements`):** Controlled stock adjustments (`INCREMENT`, `DECREMENT`, `DAMAGE_ENTRY`, `SCRAP_ENTRY`, `STOCK_ADJUSTMENT`) that prevent negative physical balances and append signed audit records to `stockMovements`, with Excel export.

### Automated Replenishment, Sourcing & Procurement
- **Sales Data Import (`/inventory/sales-import`):** Interactive Excel/CSV sales import wizard with column mapping, SHA-256 `ArrayBuffer` duplicate-file detection, catalog SKU/barcode matching, and `<= 1,000`-row batch ingestion into `salesImports` and `salesRecords`.
- **Reorder Recommendations & Approval Queue (`/reorder-recommendations`):** Evaluates catalog items across selectable `ALL`, `30D`, `60D`, or `90D` windows, surfaces human-readable mathematical explanations, drafts supplier WhatsApp/text order messages for copy/send, and lets Owners/Managers approve items directly into supplier-grouped POs.
- **Supplier Directory & Lifecycle (`/vendors`, `SuppliersPage.tsx`):** Manage suppliers and SKU-level `supplierProductMappings` (supplier code, purchase price, pack size, MOQ, lead time, preferred toggle) with non-destructive `ACTIVE` / `INACTIVE` toggling (`AlertDialog` confirmation) that preserves historical POs and catalog mappings.
- **Olostep Live Supplier Intelligence (`SupplierIntelligenceModal.tsx`):** Accessible from Product Details, Suppliers, and Reorder Recommendations to discover public distributors and map verified suppliers with Manager/Owner approval.
- **Purchase Orders & Direct Receiving (`/orders`, `OrdersPage.tsx`):** Create/edit POs, trigger historical price-variance alerts (`MaterialPriceHistoryService`), upload and safely preview vendor invoice attachments (`POInvoiceVerificationModal.tsx`), track `Credit` / `Advance` payments, export PDF POs, and receive deliveries directly inside the PO screen (`GoodsReceiptService.receiveGoods`), updating weighted-average unit cost atomically.

### POS Billing, Returns, Analytics & Administration
- **Counter POS Billing & PDF Invoices (`/billing`, `/billing/history`, `/billing/reports`):** Real-time available-stock checks during cart checkout, atomic `runTransaction` invoice generation (`INV-YYYY-NNNNN`), payment mode tracking (`Cash`, `UPI`, `Card`, `Bank Transfer`, `Credit`), invoice cancellation/restock reversal, revenue reporting, and dynamically loaded Unicode Rupee (`₹`) A4/thermal PDFs (`DejaVuSans`).
- **Unified Returns Hub (`/returns`, `/billing/returns`):**
  - **Purchase Returns (`PR-RET-YYYY-NNNNN`):** Multi-step wizard against received POs, receipts (`goodsReceipts` / legacy `grns`), or manual references, capped at `min(ReceivedQty - PreviouslyReturnedQty, MainStorePhysicalStock)`.
  - **Sales Returns (`RET-YYYY-NNNNN`):** Process returns from finalized POS invoices or manual entries; `RESELLABLE` items restock (`RETURN_IN`), while `DAMAGED` / `OTHER` items append a `0`-quantity `DAMAGED_RETURN` ledger record without inflating sellable inventory. Both support printable Return Note PDFs.
- **Procurement Reports (`/reports`):** Supplier spend, PO fulfillment status, and vendor credit analytics (`Recharts`).
- **Team & Backup Administration (`/users`, `/admin/backup-recovery`, `/admin`):** Shop team provisioning and password resets via Firebase Admin SDK, plus JSON backup export, Safe Merge Restore, and Full Restore diagnostics across canonical Kirana collections.

### Intentional Workflow Simplifications & Boundaries
- **No Standalone GRN or PR Screens:** Separate Purchase Requisition (PR) and standalone GRN navigation tabs were intentionally omitted to fit single-store kirana workflows. Goods receiving happens directly inside Purchase Orders (`GoodsReceiptService`), while historical `grns` remain read-supported.
- **Hardware & Messaging Scope:** Product lookup uses keyboard/text search (no dedicated USB HID barcode-wedge event hook yet), and supplier order drafts are generated in-app for manual copy/sharing rather than dispatched via an automated WhatsApp Business API webhook.

---

## 4. Automation Workflow

KiranaReorderAgent automates the operational loop from point-of-sale consumption to supplier-grouped restocking while preserving human sign-off before financial commitments (PO creation or supplier mapping):

```mermaid
flowchart LR
    POS["POS Billing (INV-YYYY-NNNNN)<br/>& Historical Sales Imports"] -->|"Net Sold Units (- Returns)"| Demand["Demand Aggregation<br/>(Deduplicated by Invoice)"]
    Stocks["Main Store Stocks (stocks)<br/>& Incoming PO Balances"] --> Engine
    Demand --> Engine

    Engine["Deterministic Reorder Engine<br/>(ADS, ROP, Target Stock,<br/>Pack Size & MOQ Rounding)"] --> Status{"Stock vs.<br/>Reorder Point"}

    Status -->|"NEEDS_REORDER / AT_RISK"| SupCheck{"Preferred Active<br/>Supplier Mapped?"}
    Status -->|"SUFFICIENT_STOCK"| Monitor["Monitor Only"]

    SupCheck -->|"No"| Olostep["Olostep Live Supplier Intelligence<br/>(/searches -> /scrapes -> /answers)<br/>+ Owner/Manager Mapping Approval"]
    Olostep --> Gate
    SupCheck -->|"Yes"| Gate["Owner / Manager Approval Queue<br/>(reorderApprovals)"]

    Gate -->|"Auto-Group by Supplier"| PO["Create Purchase Orders<br/>(PO-YYYY-NNNN) + Price Variance Check"]
    PO -->|"Delivery Arrives"| Recv["Direct Receiving in Orders View<br/>(GoodsReceiptService.receiveGoods)"]
    Recv -->|"Atomic Firestore Transaction"| Ledger["Update PO Received Qty,<br/>Weighted Avg Cost & STOCK_IN Ledger"]
    Ledger --> Stocks
```

---

## 5. AI Capabilities vs. Deterministic Business Logic

KiranaReorderAgent separates **deterministic retail mathematics** from **external web sourcing** and **optional LLM explanation** so inventory numbers are always auditable and reproducible:

| Capability | Implementation Mechanism | AI / LLM Involved? | Scope & Mutation Authority |
| :--- | :--- | :--- | :--- |
| **Reorder Quantities, ADS, ROP, Pack & MOQ** | `ReorderCalculationEngine` (`src/services/reorderEngine.ts`) | **No — 100% Deterministic** | Pure TypeScript arithmetic over sales & stock inputs; **never generated by an LLM**. |
| **Stock Balances & Weighted Average Cost** | `calculateStockForProduct`, `computeGoodsReceiptTransition` (`src/utils/inventory.ts`) | **No — 100% Deterministic** | Transactional snapshot + ledger formulas; enforces non-negative stock invariants. |
| **Purchase & Sales Return Eligibility** | `src/utils/returns.ts` | **No — 100% Deterministic** | Enforces receipt caps and resellable vs. damaged stock branching. |
| **Supplier Evidence Classification** | `evaluateSupplierEvidence` (`server/services/olostepService.ts`) | **No — 100% Deterministic** | Rule-based scoring (`VERIFIED_INFORMATION`, `PARTIALLY_VERIFIED`, `INSUFFICIENT_EVIDENCE`). |
| **Live Supplier Web Discovery** | Olostep REST API v1 (`OLOSTEP_API_KEY`) | **External Web Search & Scraping** | Fetches public distributor listings; requires explicit human `OWNER`/`MANAGER` approval before writing to Firestore. |
| **Optional Conversational Explainer (`/ai-assistant`)** | `@google/genai` (`gemini-4-hydrogen`) via `POST /api/ai/assistant` (`GEMINI_API_KEY`) | **Yes — Optional & Separated LLM** | **Excluded from primary sidebar navigation.** Strictly read-only explainer over server-computed deterministic snapshots; returns `503` cleanly when `GEMINI_API_KEY` is unset and **cannot** calculate numbers independently or mutate orders/stock. |

---

## 6. Olostep Live Supplier Intelligence

When a product lacks an active preferred supplier—or when store managers want alternative wholesale leads—the platform integrates with the **Olostep Live Web Data API** (`server/services/olostepService.ts`, UI in `src/components/SupplierIntelligenceModal.tsx`).

### Pipeline & Endpoints (`server.ts`)
1. **`GET /api/supplier-intelligence/status`** — Public status endpoint reporting whether `OLOSTEP_API_KEY` is configured (`{ isConfigured, service, endpoints }`).
2. **`POST /api/supplier-intelligence/research`** (`verifyShopUser`) —
   - Checks a **15-minute in-memory cache** (`CACHE_TTL_MS = 15 * 60 * 1000`) and a **30 requests/hour per-shop sliding rate limit** (`MAX_REQUESTS_PER_HOUR = 30`).
   - Normalizes units (`1L` → `1 litre`) and builds `<brand> <productName> distributor wholesaler supplier <location | India>`.
   - Calls `POST https://api.olostep.com/v1/searches`, filters non-commercial domains (`youtube`, `instagram`, `twitter/x`, `wikipedia`, `pinterest`, `reddit`, `quora`), deep-scrapes up to **2** candidate URLs (`POST /v1/scrapes` with markdown output and a 10s timeout), and falls back to `POST /v1/answers` structured JSON extraction only if `0` candidates were parsed from search + scrape.
   - Scores 9 verification fields (`VERIFIED` / `UNVERIFIED` / `NOT_FOUND`) deterministically without fabricating missing prices, MOQs, or lead times.
3. **`POST /api/supplier-intelligence/scrape`** (`verifyShopUser`) — Inspects a specific public supplier URL after SSRF validation (`isValidPublicWebUrl`).
4. **`GET /api/supplier-intelligence/trace`** (`verifyShopUser`) — Returns up to the 50 most recent server-memory research traces for the caller's shop (`endpointsCalled`, `httpStatus`, `durationMs`, `creditsConsumed`, `rejectionReasons`).
5. **`POST /api/supplier-intelligence/approve-mapping`** (`authorizeSupplierMappingApproval`) —
   - **Strict Human Approval Gate:** Requires verified Firebase Admin SDK authentication, active `users/{uid}` and `shopMemberships/{shopId}_{uid}` records, and `OWNER` / `MANAGER` / `ADMIN` role matching `shopId`. Fails closed (`503`) if Firebase Admin credentials are unconfigured.
   - Enforces `idempotencyKey` replay protection, deduplicates suppliers by name or phone, writes `suppliers` + `supplierProductMappings` + `audit_logs` (`SUPPLIER_INTELLIGENCE_MAPPING_APPROVED`), and **never** creates POs or alters stock automatically.

### Privacy & Data Boundary
- **Sent to Olostep API:** Product name, brand, pack/unit phrasing, city/state store location, and candidate public URLs.
- **Kept Strictly Internal:** `shopId`, user UIDs/emails, `stocks` levels, ADS sales velocity, POS invoices, customer data, purchase orders, internal supplier pricing, `OLOSTEP_API_KEY`, and Firebase tokens.

---

## 7. Inventory Replenishment Logic

Implemented deterministically in `ReorderCalculationEngine.calculateRecommendations` (`src/services/reorderEngine.ts`):

1. **Deduplicated Demand Aggregation & Average Daily Sales (`ADS`):**
   - Aggregates `quantitySold` from imported `salesRecords` plus net quantities from `FINALIZED` POS `salesInvoices` minus valid `salesReturns` (ignoring `PENDING`, `DRAFT`, `REJECTED`, `CANCELLED`, and `VOIDED` returns).
   - Skips `salesRecords` linked to an already-counted `invoiceId` or `invoiceNumber` to prevent double counting, and excludes `SALE_OUT` ledger movements, POs, and receipts from velocity math.
   - Determines `observationWindowDays` from the selected filter (`30`, `60`, `90`), explicit date range, or inclusive calendar days between earliest and latest shop sale dates:
     $$\text{ADS} = \begin{cases} \dfrac{\text{Total Net Units Sold}}{\text{observationWindowDays}} & \text{if } \text{Total Net Units Sold} > 0 \text{ and } \text{validSalesDays} > 0 \\ 0 & \text{otherwise} \end{cases}$$

2. **Effective Available Stock:**
   $$\text{Effective Stock} = \text{Current Physical Stock} + \text{Incoming Stock}$$
   *(where $\text{Incoming Stock} = \text{Pending PO Qty} + \text{Pending GRN Qty}$; never counted as sellable stock until physical receipt).*

3. **Target Stock & Reorder Point (`ROP`):**
   - $\text{Lead Time Demand} = \begin{cases} \lceil \text{ADS} \times \text{leadTimeDays} \rceil & \text{if sales history exists} \\ 0 & \text{otherwise} \end{cases}$
   - $\text{Velocity Target} = \begin{cases} \lceil \text{ADS} \times (\text{targetCoverageDays} + \text{leadTimeDays}) \rceil + \text{safetyStock} & \text{if sales history exists (default } \text{targetCoverageDays} = 15\text{)} \\ 0 & \text{otherwise} \end{cases}$
   - $\text{Threshold Target} = \text{reorderThreshold} + \text{safetyStock}$
   - $\text{Target Stock} = \max(\text{Velocity Target},\ \text{Threshold Target})$
   - $\text{Reorder Point (ROP)} = \text{Threshold Target} + \text{Lead Time Demand}$

4. **Raw Reorder Quantity:**
   $$\text{Raw Needed} = \max(0,\ \text{Target Stock} - \text{Effective Stock})$$

5. **Pack-Size Rounding & Minimum Order Quantity (`MOQ`) Enforcement:**
   - When $\text{Raw Needed} > 0$ (with $\text{packSize} \ge 1$):
     $$\text{Pack Rounded Qty} = \left\lceil \frac{\text{Raw Needed}}{\text{packSize}} \right\rceil \times \text{packSize}$$
   - If a supplier mapping defines $\text{MOQ} > 0$ and $\text{Pack Rounded Qty} < \text{MOQ}$:
     $$\text{Recommended Qty} = \left\lceil \frac{\text{MOQ}}{\text{packSize}} \right\rceil \times \text{packSize}$$

6. **Explainable Output & Supplier Resolution:**
   - Resolves supplier precedence cleanly: active `EXPLICIT_MAPPING` (`isPreferred: true`) → catalog supplier fallback (`CATALOG_MATCH`, only when zero explicit mappings exist) → `NONE`.
   - Classifies each SKU as `NEEDS_REORDER` ($\text{Raw Needed} > 0$ and $\text{Effective Stock} \le \text{ROP}$), `AT_RISK` ($\text{Raw Needed} > 0$ and $\text{Effective Stock} > \text{ROP}$), `SUFFICIENT_STOCK`, or `INSUFFICIENT_SALES_DATA`, and generates a plain-English `explanation` citing exact ADS, window days, lead time, safety stock, pack size, MOQ, and target supplier.

---

## 8. Technology Stack

Verified directly against `package.json` (`engines`: Node `>=20.0.0`, npm `10.9.9`):

| Layer | Technologies & Versions | Role in KiranaReorderAgent |
| :--- | :--- | :--- |
| **Frontend Core** | `react` (`^19.0.1`), `react-dom` (`^19.0.1`), `typescript` (`~5.8.2`), `react-router-dom` (`^7.15.0`) | Lazy-loaded SPA (`lazyWithRetry`) with protected onboarding & tenant views |
| **UI & Styling** | `@tailwindcss/vite` (`^4.1.14`), `tailwindcss` (`^4.1.14`), `@base-ui/react` (`^1.4.1`), `shadcn` (`^4.7.0`), `lucide-react` (`^0.546.0`), `motion` (`^12.23.24`), `sonner` (`^2.0.7`) | Responsive Tailwind v4 components, accessible modals/dialogs, toast feedback |
| **Data Visualization & Forms** | `recharts` (`^3.9.2`), `@tanstack/react-table` (`^8.21.3`), `react-hook-form` (`^7.75.0`), `@hookform/resolvers` (`^5.2.2`), `zod` (`^4.4.3`) | Procurement/POS analytics charts, tables, and validated forms |
| **Backend Server** | `express` (`^4.21.2`), `cors` (`^2.8.6`), `dotenv` (`^17.2.3`) | Port `3000` API server, fail-fast env loader, auth middleware, Vite/static host |
| **Database & Authentication** | `firebase` (`^12.13.0`), `firebase-admin` (`^13.9.0`) | Firebase Auth (`@system.local` + Google OAuth) & Cloud Firestore real-time/transactional DB |
| **External Intelligence & Optional AI** | Olostep Live Web Data API v1 (`fetch`); `@google/genai` (`^3.6.1`) | Public supplier web discovery; separated optional `/api/ai/assistant` explainer |
| **Documents & Spreadsheets** | `xlsx` (`^0.18.5`) + Web Worker, `jspdf` (`^4.2.1`), `jspdf-autotable` (`^5.0.8`), `html2canvas` (`^1.4.1`), `modern-screenshot` (`^4.7.0`) | Worker-isolated Excel/CSV import (`5MB`/`1,000`-row caps); Unicode `₹` PDF receipts & POs |
| **Build, Lint & Test Tooling** | `vite` (`^6.2.3`), `esbuild` (`^0.28.0`), `tsx` (`^4.21.0`), `eslint` (`^10.0.1`), `@firebase/eslint-plugin-security-rules` (`^0.0.2`), `@firebase/rules-unit-testing` (`^5.0.0`), `pdfjs-dist` (`^6.5.438`, dev-only) | Dev middleware, CJS server bundling, TypeScript checks, `tsx` suites, Firestore emulator rules verification |

---

## 9. System Architecture

KiranaReorderAgent uses a **hybrid Client-Direct + Server-Mediated architecture**:

- **Client-Direct Operational Path (`src/`):** The React 19 SPA connects directly to Firebase Authentication and Cloud Firestore (`firebase-applet-config.json`) for real-time `onSnapshot` subscriptions, atomic `runTransaction` POS billing/receiving/returns, Web Worker spreadsheet parsing (`src/workers/xlsxParseWorker.ts`), and browser PDF generation (`jspdf`).
- **Server-Mediated Privileged & External API Path (`server.ts`, `server/`):** The Express server validates environment configuration at startup (`src/server/config/env.ts`), exposes liveness/readiness probes, verifies Firebase ID tokens, enforces Admin SDK authorization for user provisioning, password resets, and Olostep mapping approvals, and keeps secrets (`OLOSTEP_API_KEY`, `GEMINI_API_KEY`, Firebase service account keys) strictly on the server.

```mermaid
flowchart TD
    subgraph Client["Browser — React 19 SPA (Vite)"]
        UI["Pages & Wizards<br/>(Dashboard, Products, Inventory, Reorder, Orders, POS, Returns, Vendors)"]
        AuthCtx["AuthContext (src/lib/auth-context.tsx)"]
        Engines["Deterministic Engines<br/>(reorderEngine.ts, inventory.ts, returns.ts, bulkProductImport.ts)"]
        Worker["Web Worker<br/>(src/workers/xlsxParseWorker.ts)"]
        ClientServices["Firestore Services (src/services/store.ts)"]
        FirebaseWeb["Firebase Web SDK v12"]
    end

    subgraph Server["Node.js / Express Server (server.ts :3000)"]
        EnvCfg["Fail-Fast Env Loader (src/server/config/env.ts)"]
        Health["Health Probes (/api/health/live, /ready)"]
        AuthMW["AuthZ & Security Guards<br/>(verifyShopUser, verifyOwnerOrPlatformAdmin, supplierApprovalAuth)"]
        OlostepSvc["OlostepService (server/services/olostepService.ts)"]
        AdminAPI["Admin Routes (/api/admin/users, backups)"]
        SepAI["Separated Optional Route (/api/ai/assistant)"]
    end

    subgraph Cloud["Cloud & External Services"]
        FBAuth["Firebase Authentication"]
        Firestore[("Cloud Firestore<br/>(Multi-tenant by shopId)")]
        OlostepAPI["Olostep API v1<br/>(/searches, /scrapes, /answers)"]
        GeminiAPI["Google Gemini API<br/>(Optional / Read-only)"]
    end

    UI --> AuthCtx
    UI --> Engines
    UI --> Worker
    Engines --> ClientServices
    AuthCtx --> FirebaseWeb
    ClientServices --> FirebaseWeb
    FirebaseWeb --> FBAuth
    FirebaseWeb -->|"Shop-scoped queries & runTransaction"| Firestore

    UI -->|"Bearer Firebase ID Token"| AuthMW
    AuthMW --> AdminAPI
    AuthMW --> OlostepSvc
    AuthMW --> SepAI
    EnvCfg --> Server
    Health -->|"2.5s timeout check"| Firestore
    AdminAPI -->|"Firebase Admin SDK"| Firestore
    OlostepSvc -->|"OLOSTEP_API_KEY"| OlostepAPI
    OlostepSvc -->|"Approved mappings (Admin Firestore)"| Firestore
    SepAI -->|"GEMINI_API_KEY (Optional)"| GeminiAPI
```

### Repository Layout

```text
KiranaReorderAgent/
├── .env.example                    # Template of server environment variables
├── .nvmrc                          # Node.js 22 version hint
├── ARCHITECTURE.md                 # Deep-dive system architecture and formulas
├── eslint.config.js                # ESLint + Firestore security-rules linter config
├── firebase-applet-config.json     # Public Firebase Web SDK & Firestore DB configuration
├── firebase.json                   # Firestore rules & local emulator port config
├── firestore.rules                 # Hardened multi-tenant Firestore security rules
├── package.json                    # Dependencies, engines, and npm scripts
├── server.ts                       # Express server entry, auth middleware, API & SPA host
├── server/
│   ├── security/
│   │   ├── securityHelpers.ts      # CORS allowlist, SSRF guard, backup path confinement, user authz
│   │   └── supplierApprovalAuth.ts # Fail-closed Admin SDK authz for Olostep mapping approval
│   └── services/
│       └── olostepService.ts       # Olostep search/scrape/answers, evidence scorer & trace cache
├── tests/
│   ├── firestore.rules.test.ts     # 19 Firestore Emulator security rule tests
│   └── performance/                # k6 load test & Playwright navigation audit scripts
└── src/
    ├── App.tsx                     # Routes, lazy loading, auth & onboarding route guards
    ├── types.ts                    # Shared TypeScript interfaces & enums
    ├── __tests__/                  # 11 automated tsx test suites + performance benchmark
    ├── components/                 # UI components, Sidebar, PO invoice modal, BulkUploadDialog, wizards
    ├── pages/                      # Retail pages (Dashboard, Products, Billing, Orders, Returns, etc.)
    ├── server/config/env.ts        # Fail-fast server environment validation
    ├── services/                   # store.ts, reorderEngine.ts, backupService.ts, valuation
    ├── utils/                      # inventory.ts, returns.ts, safeInvoiceUrl.ts, spreadsheetSafety.ts, PDF
    └── workers/
        └── xlsxParseWorker.ts      # Isolated Web Worker for bounded Excel/CSV parsing
```

---

## 10. User Roles and Access Control

Active tenant roles enforced across `firestore.rules`, backend middleware (`server.ts`, `supplierApprovalAuth.ts`), and `src/components/layout/Sidebar.tsx`:

| Role | Scope | Capabilities & Restrictions |
| :--- | :--- | :--- |
| **`OWNER`** | Single Shop (`shopId`) | Assigned automatically during shop onboarding (`/onboarding`). Manages shop catalog, stock, suppliers, mappings, Olostep approvals, reorder approvals, POs, direct receiving, POS billing, returns, reports, and creating/managing non-`ADMIN` shop team members (`/api/admin/users`, `/users`). |
| **`MANAGER`** | Single Shop (`shopId`) | Operates inventory, catalog, sales imports, reorder recommendations/approvals, supplier & mapping management, Olostep approval gate, POs, direct receiving, POS billing, returns, and reports. Denied `/users` and `/admin/*`. |
| **`STAFF`** | Single Shop (`shopId`) | Counter-focused navigation: Dashboard, Inventory Dashboard, Products Catalog, Stock Management, Returns, Billing / POS, and Sales & Bills History. Permitted POS checkout (`salesInvoices`), `stocks`/`stockMovements`, `salesReturns`, and `returnsToVendor` in Firestore rules; **denied** catalog, supplier, mapping, reorder, or PO writes at Firestore & API layers. |
| **`ADMIN`** | Platform-Wide | Platform-level diagnostic role granting access to `/admin`, `/admin/backup-recovery`, `/api/admin/upload-backup`, `/api/admin/backup-file-status`, and `/api/admin/get-backup-file`. |

*(Note: `UserRole` in `src/types.ts` and `firestore.rules` retains legacy role labels such as `PROJECT_MANAGER`, `STORE_KEEPER`, and `ACCOUNTANT` solely for backward compatibility with older records.)*

---

## 11. Database Structure and Multi-Tenant Isolation

- **Configured Named Firestore Database ID:** `ai-studio-kiranainventorym-e93a6e3b-4cfa-4afe-8808-08136ddd2ca0` (bound in `src/lib/firebase.ts` via `getFirestore(app, firebaseConfig.firestoreDatabaseId)` and in `server.ts` via `getAdminFirestore(admin.app(), firebaseConfig.firestoreDatabaseId)`).
- **Primary Tenant Isolation Key:** Every shop-scoped document carries a non-empty, immutable `shopId` string (`1–128` chars) validated by `firestore.rules`, client-side `filterTenantScoped` / empty-`shopId` query guards, and server middleware.

### Core Collections

| Domain | Collections | Key Isolation & Integrity Invariants |
| :--- | :--- | :--- |
| **Tenant & Identity** | `shops`, `users`, `shopMemberships`, `shopCounters` | Atomic onboarding (`writeBatch`) enforces `ownerUid == request.auth.uid`; users cannot self-elevate `role` or reassign `shopId`; `shopCounters` (`{shopId}_{PREFIX}_{FY}`) guarantees gap-free sequential IDs (`INV`, `SR`, `PR_RET`). |
| **Catalog & Suppliers** | `products`, `suppliers`, `supplierProductMappings`, `catalogImports` | `OWNER`/`MANAGER` write access only in `firestore.rules`; non-destructive `isActive`/`isDeleted` deactivation; physical `delete: if false`. |
| **Procurement & Reorder** | `reorderApprovals`, `purchaseOrders`, `goodsReceipts`, `grns`, `returnsToVendor` | `reorderApprovals`, `purchaseOrders`, `goodsReceipts`, and `grns` restrict writes to `OWNER`/`MANAGER`; `returnsToVendor` tracks supplier returns with `idempotencyKey`. |
| **POS & Sales Velocity** | `salesInvoices`, `salesReturns`, `salesImports`, `salesRecords` | Atomic `runTransaction` stock deduction on POS checkout; condition-aware returns (`RESELLABLE` vs. `DAMAGED`); `salesImports`/`salesRecords` scoped to `OWNER`/`MANAGER` writes. |
| **Inventory & Audit** | `stocks` (`{shopId}_MAIN_WAREHOUSE_{productId}`), `stockMovements`, `materialPriceHistory`, `notifications`, `auditLogEvents`, `auditLogs`, `audit_logs`, `systemBackups` | Audit logs (`auditLogEvents`, `auditLogs`, `audit_logs`) are strictly append-only (`allow update, delete: if false`); unknown collections hit an explicit default-deny catch-all (`match /{document=**} { allow read, write: if false; }`). |

```mermaid
erDiagram
    SHOPS ||--o{ USERS : "assigns (shopId)"
    SHOPS ||--o{ SHOP_MEMBERSHIPS : "binds role"
    SHOPS ||--o{ PRODUCTS : "owns catalog"
    SHOPS ||--o{ SUPPLIERS : "sources from"
    PRODUCTS ||--o{ STOCKS : "stores balance (MAIN_WAREHOUSE)"
    PRODUCTS ||--o{ STOCK_MOVEMENTS : "appends ledger"
    PRODUCTS ||--o{ SUPPLIER_PRODUCT_MAPPINGS : "mapped to"
    SUPPLIERS ||--o{ SUPPLIER_PRODUCT_MAPPINGS : "supplies"
    SUPPLIERS ||--o{ PURCHASE_ORDERS : "receives"
    PURCHASE_ORDERS ||--o{ GOODS_RECEIPTS : "fulfilled via"
    PURCHASE_ORDERS ||--o{ RETURNS_TO_VENDOR : "returned via"
    PRODUCTS ||--o{ SALES_RECORDS : "imported velocity"
    SALES_INVOICES ||--o{ SALES_RETURNS : "refunded via"
    SHOPS ||--o{ SHOP_COUNTERS : "sequential numbering"
    SHOPS ||--o{ REORDER_APPROVALS : "queues replenishment"
```

---

## 12. Installation and Local Setup

### Prerequisites
- **Node.js:** `>=20.0.0` (`.nvmrc` specifies `22`)
- **npm:** `10.9.9` (per `package.json`)
- **Git**
- **Firebase Project** with **Authentication** (Email/Password + Google) and **Cloud Firestore** enabled
- **Java JRE 17+** *(only required if running the local Firestore Emulator security rule tests via `npm run test:rules`)*

### Step-by-Step Local Setup

1. **Clone the repository:**
   ```bash
   git clone https://github.com/RobinMitra30/kirana-inventory-management.git
   cd kirana-inventory-management
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```
   *(Use `npm ci` for deterministic CI lockfile installs.)*

3. **Create your local `.env` file from `.env.example`:**
   ```bash
   cp .env.example .env
   ```

4. **Configure Firebase client & rules:**
   - Ensure `firebase-applet-config.json` contains your Firebase Web App's public configuration (`projectId`, `appId`, `apiKey`, `authDomain`, `firestoreDatabaseId`, `storageBucket`, `messagingSenderId`).
   - Enable **Email/Password** and **Google** providers in Firebase Authentication.
   - Deploy `firestore.rules` to your Firebase project's Firestore database (`firebase.json` points to `firestore.rules`), or test locally against the Firebase Firestore Emulator.
   - Optional for local dev, **required for `NODE_ENV=production`**, Admin user provisioning (`/api/admin/users`), password resets, and Olostep mapping approval (`/api/supplier-intelligence/approve-mapping`): populate `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` in `.env` from a Firebase Service Account JSON.

5. **Start the development server:**
   ```bash
   npm run dev
   ```
   Runs `tsx server.ts` on `http://localhost:3000` with Vite middleware serving the React SPA alongside the Express `/api/*` backend.

---

## 13. Environment Variable Configuration

All server variables are validated at startup by `src/server/config/env.ts` (`loadConfig()`), which exits immediately on invalid values. Never commit `.env` or real secret keys.

| Variable | Source | Requirement | Purpose |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | `.env.example` | Optional (`development` default) | `development`, `production`, or `test`. In `production`, Firebase Admin SDK variables become mandatory. |
| `PORT` | `.env.example` | Optional (`3000` default) | Express HTTP listen port (`1–65535`). |
| `APP_URL` | `.env.example` | Optional (`http://localhost:3000`) | Base URL for self-referential application links. |
| `OLOSTEP_API_KEY` | `.env.example` | Optional (Server-only) | Enables Olostep Live Supplier Intelligence (`/api/supplier-intelligence/research`, `/scrape`). |
| `GEMINI_API_KEY` | `.env.example` | Optional (Server-only) | Enables separated `/api/ai/assistant` Q&A route (returns `HTTP 503` when unset). |
| `FIREBASE_PROJECT_ID` | `.env.example` | Required in `production` (or if any Admin SDK var is set) | Firebase project ID for server-side `firebase-admin`. |
| `FIREBASE_CLIENT_EMAIL` | `.env.example` | Required in `production` (or if any Admin SDK var is set) | Service account client email for server-side `firebase-admin`. |
| `FIREBASE_PRIVATE_KEY` | `.env.example` | Required in `production` (or if any Admin SDK var is set) | PEM private key for server-side `firebase-admin` (`\n` escapes normalized automatically). |
| `ALLOWED_ORIGINS` | `server.ts` | Optional (Server-only) | Comma-separated list of additional allowed CORS origins. |
| `DISABLE_HMR` | `vite.config.ts` | Optional | Set to `true` to disable Vite HMR file watching in hosted preview environments. |

---

## 14. Available npm Scripts and Testing Instructions

### Scripts Defined in `package.json`

| Script / Command | Execution | Purpose |
| :--- | :--- | :--- |
| `npm run dev` | `tsx server.ts` | Starts Express + Vite middleware dev server on port `3000`. |
| `npm run build` | `vite build && esbuild server.ts ...` | Builds Vite client bundle + Web Worker (`dist/`) and bundles `server.ts` (`dist/server.cjs`). |
| `npm start` | `node dist/server.cjs` | Runs the compiled production Express server serving `dist/` and `/api/*`. |
| `npm run preview` | `vite preview` | Previews the built Vite client bundle. |
| `npm run clean` | `rm -rf dist` | Removes the build output directory. |
| `npm run lint` | `tsc --noEmit` | Runs full TypeScript type checking across client, worker, server, and test files. |
| `npm test` | Sequential `tsx` runner | Executes all **11** unit and security test suites under `src/__tests__/`. |
| `npm run test:rules` | `firebase emulators:exec --only firestore "npx tsx tests/firestore.rules.test.ts"` | Runs the **19** Firestore security-rule assertions against a local offline Firestore Emulator (requires Java JRE 17+). |
| `npx eslint firestore.rules` | ESLint (`@firebase/eslint-plugin-security-rules`) | Runs ANTLR4 static grammar & rule validation against `firestore.rules`. |

### Additional Benchmark & Load Scripts
- `npx tsx src/__tests__/performanceBenchmark.ts` — Scale/latency benchmark for stock & reorder engine calculations.
- `tests/performance/k6_api_load_test.js` & `tests/performance/playwright_workflow_perf.spec.js` — Load and browser workflow performance scripts.

### Verified Local Check Results

All checks below were executed locally against mocked/emulator fixtures with **zero production Firebase connections**:

| Check | Command | Verified Result |
| :--- | :--- | :--- |
| **Application & Security Unit Suites** | `npm test` | **11 / 11 suites passed (`136` assertions passed, `0` failed)**: `env.test.ts` (`12`), `health.test.ts` (`7`), `kirana.test.ts` (`37`), `posInvoicePdf.test.ts` (`11`), `supplierIntelligence.test.ts` (`14`), `phase5Remediation.test.ts` (`11`), `bulkImportAndRestoration.test.ts` (`9`), `returnsManagement.test.ts` (`9`), `supplierStatusLifecycle.test.ts` (`5`), `securityAudit.test.ts` (`8`), `securityRemediation.test.ts` (`13`). |
| **Local Firestore Rules Emulator** | `npm run test:rules` | **`19 passed, 0 failed`** on offline local Firestore Emulator (`v1.22.0`, OpenJDK 21) covering unauthenticated deny, cross-tenant isolation, role/shopId self-escalation prevention, `INACTIVE` user lockout, append-only audits, physical delete blocks, atomic onboarding, and POS checkout batches. |
| **Firestore Rules Static Lint** | `npx eslint firestore.rules` | **Passed (`Exit 0`, `0` errors, `0` warnings)**. |
| **TypeScript Type Checking** | `npm run lint` | **Passed (`Exit 0`, `0` errors)**. |
| **Production Build** | `npm run build` | **Passed (`Exit 0`)** — generated `dist/` client SPA + Web Worker chunk and `dist/server.cjs`. |

> **Scope Note:** Automated tests validate pure domain logic, backend authorization helpers, security controls, and offline Firestore Emulator rules. They do **not** execute against live production Firebase Auth, live Cloud Firestore, or live Olostep HTTP endpoints, and there is no automated headless browser E2E CI suite covering end-to-end UI rendering.

---

## 15. Deployment Instructions

1. **Provision Production Environment Variables:**
   Set `NODE_ENV="production"`, `PORT="3000"` (or host port), `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, optional `OLOSTEP_API_KEY`, optional `GEMINI_API_KEY`, and `ALLOWED_ORIGINS` in your hosting environment secrets.
2. **Deploy Hardened `firestore.rules` & Verify Indexes:**
   Explicitly deploy `firestore.rules` to your target Firebase project and database (`firebase.json`) before routing live shop traffic, and confirm composite indexes exist for `shopId`-scoped queries.
3. **Build & Start the Full-Stack Server:**
   ```bash
   npm ci
   npm run build
   npm start
   ```
4. **Verify Health Probes:**
   - `GET /api/health/live` → `200 { status: "alive", service: "KiranaReorderAgent", ... }`
   - `GET /api/health/ready` → `200 { status: "ready", checks: { firebase: "ok" } }` (returns `503` in `production` if Firebase Admin SDK fails or times out after `2500ms`)
   - `GET /api/health` → Legacy `200` status payload

> **Hosting Note for Static Platforms (e.g., Vercel):** The repository provides an integrated Node.js Express server (`server.ts` → `dist/server.cjs`) rather than a `vercel.json` or serverless API adapter. While the Vite SPA (`dist/`) can be hosted statically (such as on `https://kirana-inventory-management-psi.vercel.app`), backend API routes (`/api/supplier-intelligence/*`, `/api/admin/*`, `/api/ai/assistant`, `/api/health/*`) require a Node.js runtime host (e.g., Cloud Run, Railway, Render, or VM) or serverless route wrappers.

---

## 16. Security and Data Protection

Passing automated tests does **not** guarantee production security; production security depends on deploying `firestore.rules`, protecting runtime credentials, and addressing open hardening items below. Controls currently implemented in the repository include:

- **Tenant-Isolated Firestore Rules (`firestore.rules`):** Enforces non-empty immutable `shopId`, prevents self-escalation of `role`/`shopId`/`status`, blocks synthetic `OWNER` membership spoofing, enforces append-only audit logs, disables physical document deletes (`delete: if false`), and applies an explicit default-deny catch-all.
- **Fail-Closed Supplier Approval Gate (`server/security/supplierApprovalAuth.ts`):** Requires verified Firebase Admin ID tokens (`401`), fails closed (`503`) if Admin SDK is unconfigured, checks active `users` and `shopMemberships` status, enforces `OWNER`/`MANAGER`/`ADMIN` role, and rejects cross-shop approval payloads (`403`).
- **XSS-Hardened PO Invoice Viewer (`src/utils/safeInvoiceUrl.ts`, `POInvoiceVerificationModal.tsx`):** Eliminates `document.write`, strictly allowlists base64 PDF/image payloads and credential-free `https:` URLs, renders via lifecycle-revoked `Blob` URLs inside a sandboxed `<iframe>`, and uses `noopener,noreferrer` pop-outs.
- **Bounded Web Worker Spreadsheet Parsing (`src/utils/spreadsheetSafety.ts`, `xlsxParseWorker.ts`):** Enforces `<= 5MB` size limits, extension/MIME/magic-byte checks, `<= 10` sheets, pre-`sheet_to_json` `!ref` bounds (`<= 1,000` rows, `<= 50` columns), `8s` Web Worker timeout termination, disabled HTML/formula/VBA parsing flags, and prototype-pollution key filtering (`__proto__`, `constructor`, `prototype`), plus `1mb` default Express JSON body limits (`25mb` isolated to backup uploads).
- **SSRF, Path Traversal & Secret Redaction (`server/security/securityHelpers.ts`, `olostepService.ts`):** Blocks loopback, RFC1918 private IPs, IPv6 local ranges, cloud metadata IPs (`169.254.169.254`), internal hostnames, and embedded URL credentials; confines server backup file routes to `backups/`; strips API keys and Bearer tokens from traces.
- **Fail-Closed Backup Integrity Verification (`src/services/backupService.ts`):** Scans 35 canonical Kirana collections, forbids silent live-DB substitution when historical snapshots lack payloads, and fails closed (`valid: false`) on integrity/read errors.

---

## 17. Known Limitations and Remaining Technical Risks

Audited directly against the current repository and `documentation/FINAL_PRODUCTION_READINESS_AUDIT.md`:

- **Production Rules Deployment Prerequisite:** Hardened `firestore.rules` pass offline emulator checks (`19/19`) but must be deployed to your live Firebase database before serving production traffic.
- **`xlsx@0.18.5` Upstream Advisories:** `xlsx@0.18.5` has unpatched Prototype Pollution and ReDoS advisories (`fixAvailable: false` on npm). Runtime risk is mitigated via Web Worker timeout isolation, `5MB`/`1,000`-row bounds, disabled formula/HTML flags, and prototype key filtering, until an async parser replacement is implemented.
- **Transitive Dependency Advisories:** `npm audit --omit=dev` reports remaining production advisories in transitive/direct dependencies (`proxy-addr`, `websocket-driver`, `react-router`, `zod`, `node-forge`, `jspdf` sub-deps) — several code paths (`trust proxy`, Firebase RTDB, SSR loaders) are unused by the app, but dependency upgrades should be tracked.
- **Frontend Route Guard & `OrdersPage` Fallback Gap:** `ProtectedRoute` in `src/App.tsx` checks authentication and onboarding status only (relying on `Sidebar.tsx` hiding and Firestore/API rules rather than router-level `role` / `INACTIVE` enforcement). In `OrdersPage.tsx`, `isManagerOrAdmin` checks `!profile || ...` while profile loads (backend/Firestore rules still block unauthorized mutations).
- **CSV Export Formula Escaping:** CSV generators (`InventoryDashboard.tsx`, `exportMapping.ts`, `ReturnReportsModal.tsx`, `ReportsPage.tsx`) do not prefix leading `=`, `+`, `-`, `@`, `\t`, or `\r` cells with `'`.
- **Client-Calculated POS Checkout Totals:** `SalesBillingService.finalizeInvoice` enforces transactional stock availability and sequential counters, but trusts client-submitted unit price, discount, tax, and grand total numbers from authorized POS staff.
- **Ephemeral Server Backups & In-Memory Olostep State:** `/api/admin/*` backup routes store files on local `./backups` container disk, and Olostep rate limits (`30/hr`), 15-min cache, approval idempotency keys, and research traces live in Node.js process memory (resetting on server restart or across horizontally scaled instances).
- **CORS Domain Wildcards & Missing API Rate Limiter:** `isAllowedCorsOrigin` permits wildcard `*.run.app`, `*.web.app`, and `*.firebaseapp.com` origins alongside `ALLOWED_ORIGINS`, and Express lacks global `helmet` headers and HTTP rate-limiting middleware on `/api/admin/*` and `/api/ai/assistant`.
- **Remaining Compatibility Artifacts:** A few unrouted compatibility files (`VendorsPage.tsx`, `InventoryPage.tsx`, `/ai-assistant`, legacy enum entries in `types.ts`, and `demoRequests` viewer in `AdminPage.tsx`) remain isolated for test or historical schema compatibility.

---

## 18. Future Improvements

1. **Migrate Off `xlsx@0.18.5`:** Refactor import/export flows to an asynchronous maintained parser (e.g., streaming `exceljs` + `papaparse`) and upgrade `zod`, `react-router-dom`, and `jspdf`.
2. **Router-Level RBAC & Checkout Validation:** Enforce `allowedRoles` and `ACTIVE` user status in `ProtectedRoute`, fix `OrdersPage` `!profile` checks, add `sanitizeCsvCell()` across CSV exporters, and recompute POS invoice totals inside `SalesBillingService.finalizeInvoice`.
3. **Cloud Storage Backups & Shared Quota Store:** Move server backup storage from `./backups` to Google Cloud Storage (GCS) or Firestore Managed Exports, and move Olostep rate limits/traces to Firestore counters or Redis.
4. **Express Hardening:** Add `helmet` headers, `express-rate-limit` on `/api/*`, and restrict CORS to explicit `ALLOWED_ORIGINS`.
5. **Hardware & Automated Procurement Extensions:** Add HID barcode scanner support in POS/catalog lookup, automated Playwright browser E2E CI tests, and opt-in WhatsApp Business API / supplier portal integrations.

---

## 19. Hackathon Project Summary

| Attribute | Details |
| :--- | :--- |
| **Project Name** | **KiranaReorderAgent** |
| **Hackathon** | **Homingo Hackathon – Edition 01** |
| **Track** | **Automation** |
| **Problem Solved** | Eliminates manual stock tracking, stockouts, overstocking, and fragmented supplier sourcing in neighbourhood kirana stores. |
| **Core Automation Loop** | Deduplicated POS + imported sales demand → Deterministic ADS/ROP/Pack/MOQ engine → Owner/Manager approval → Supplier-grouped POs → Direct receiving & weighted-average stock updates (+ Olostep live supplier discovery for unmapped SKUs). |
| **Live App URL** | https://kirana-inventory-management-psi.vercel.app |
| **Repository URL** | https://github.com/RobinMitra30/kirana-inventory-management/ |
| **Additional Docs** | [ARCHITECTURE.md](ARCHITECTURE.md) · [documentation/DOCUMENTATION.md](documentation/DOCUMENTATION.md) · [documentation/FINAL_PRODUCTION_READINESS_AUDIT.md](documentation/FINAL_PRODUCTION_READINESS_AUDIT.md) · [documentation/SECURITY_EMULATOR_VERIFICATION.md](documentation/SECURITY_EMULATOR_VERIFICATION.md) |

---

## 20. License and Disclaimer

- **License:** **No `LICENSE` file has been declared in this repository.** All rights remain reserved by the repository author until an explicit open-source or commercial license is added.
- **Operational Disclaimer:** Reorder quantities, ADS metrics, GST/HSN fields, and supplier candidates discovered via Olostep public web research are operational aids; shop owners should independently verify supplier credentials, pricing, tax compliance, and physical stock counts before commercial transactions.
