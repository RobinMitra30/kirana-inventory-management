# KiranaReorderAgent

**An AI-assisted inventory replenishment and retail inventory management platform for neighbourhood grocery stores (kirana shops).**

[![React](https://img.shields.io/badge/React-19.0.1-61DAFB?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6.2-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20.0.0-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-4.21-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![Firebase](https://img.shields.io/badge/Firebase-Auth_%26_Firestore-FFCA28?logo=firebase&logoColor=black)](https://firebase.google.com/)
[![Testing](https://img.shields.io/badge/Tests-tsx_%2B_node:assert-4B32C3)](https://tsx.is/)

KiranaReorderAgent centralizes daily retail operations for neighbourhood grocery stores—combining master product cataloging, Main Store stock tracking, POS counter billing, deterministic sales-velocity reorder calculations, purchase order management, purchase/sales returns, bulk Excel onboarding, and evidence-based live supplier discovery in a multi-tenant web application.

### Why KiranaReorderAgent?
Neighbourhood grocery retailers often rely on disconnected spreadsheets, paper ledgers, and guesswork when restocking fast-moving staples. KiranaReorderAgent solves this by:
- **Connecting POS Sales Directly to Replenishment:** Every finalized bill and imported sales sheet feeds deterministic Average Daily Sales (ADS) calculations, factoring in supplier lead time, safety stock, pack size, and Minimum Order Quantity (MOQ).
- **Preventing Stockouts & Overselling:** Atomic Firestore transactions keep Main Store physical stock, available stock, and the immutable movement ledger synchronized across billing, goods receiving, adjustments, and returns.
- **Streamlining Procurement & Supplier Sourcing:** Converts approved reorder suggestions directly into supplier-grouped Purchase Orders, verifies supplier invoices, tracks direct PO receipts, and assists owners with live public web supplier discovery via Olostep.

### Feature Highlights
- Multi-tenant shop onboarding with role-based access (`OWNER`, `MANAGER`, `STAFF`, `ADMIN`)
- Unified Inventory Dashboard & automated stock reconciliation engine
- Counter POS Billing (`INV-YYYY-NNNNN`) with Unicode Rupee (`₹`) thermal/A4 PDF invoices
- Unified Returns Hub supporting Supplier Purchase Returns (`PR-RET-YYYY-NNNNN`) and Customer Sales Returns (`RET-YYYY-NNNNN`)
- Multi-sheet Excel/CSV bulk catalog import with opening stock initialization and duplicate protection
- Olostep Live Supplier Intelligence with deterministic evidence scoring and an Owner/Manager approval gate

---

## Table of Contents

1. [Key Features](#key-features)
2. [Olostep Live Supplier Intelligence](#olostep-live-supplier-intelligence)
3. [Technology Stack](#technology-stack)
4. [System Architecture](#system-architecture)
5. [Installation & Local Setup](#installation--local-setup)
6. [Environment Variables Reference](#environment-variables-reference)
7. [Project Directory Structure](#project-directory-structure)
8. [Application Workflows](#application-workflows)
9. [Security & Data Protection](#security--data-protection)
10. [Testing & Quality Checks](#testing--quality-checks)
11. [Documentation](#documentation)
12. [Contribution Guidelines](#contribution-guidelines)
13. [License & Disclaimer](#license--disclaimer)

---

## Key Features

### Implemented Capabilities

| Feature Area | Route / Module | End-User Capability |
| :--- | :--- | :--- |
| **Dashboard & Analytics** | `/dashboard` (`Dashboard.tsx`) | Displays active catalog SKU count, Main Store physical units, active purchase orders, suppliers count, low-stock alerts, and recent orders. |
| **Product & Catalog Management** | `/products` (`ProductsPage.tsx`) | Full SKU/barcode catalog with categories, subcategories, HSN codes, GST %, MRP, purchase/selling prices, minimum stock levels, and MDM attribute selectors. |
| **Inventory Dashboard & Main Store Stock** | `/inventory/dashboard` (`InventoryDashboard.tsx`) | Aggregates active catalog items at the canonical **Main Store** (`MAIN_WAREHOUSE`) with real-time physical, reserved, available, incoming PO stock, and stock valuation. |
| **Stock Management & Adjustments** | `/inventory/control` (`InventoryControl.tsx`) | Table/grid stock browser with manual stock adjustments (`INCREMENT`, `DECREMENT`, `DAMAGE_ENTRY`, `SCRAP_ENTRY`, `STOCK_ADJUSTMENT`) backed by ledger entries. |
| **Stock Reconciliation** | `InventoryDashboard.tsx` (`InventoryReconciliationService`) | Previews discrepancies between `stocks` snapshots and historical `stockMovements`, and applies audited batch repairs without overwriting valid opening stock. |
| **Stock Movement Ledger** | `/inventory/movements` (`StockMovements.tsx`) | Append-only audit log of all inflows, POS sales deductions, goods receipts, adjustments, and returns with Excel export (`xlsx`). |
| **Supplier Directory & Lifecycle** | `/vendors` (`SuppliersPage.tsx`) | Manage suppliers (contact details, city, GSTIN) with non-destructive Active/Inactive toggling (`AlertDialog` confirmation) that preserves linked catalog mappings and PO history. |
| **Supplier-Product Mappings** | `/vendors` (`SuppliersPage.tsx`) | Link products to preferred and backup suppliers with supplier SKU codes, purchase cost, pack size, MOQ, and lead time days used by the reorder engine. |
| **Olostep Live Supplier Intelligence** | `SupplierIntelligenceModal.tsx` | Discover wholesale suppliers by product, brand, and store city/region using live web search and page scraping; review evidence and approve supplier mappings. |
| **Smart Reorder Recommendations** | `/reorder-recommendations` (`ReorderRecommendationsPage.tsx`) | Deterministic ADS, Reorder Point, and recommended order quantity calculations across `ALL`, `30D`, `60D`, or `90D` sales windows, with Manager/Owner approval to create POs. |
| **Purchase Order Management** | `/orders` (`OrdersPage.tsx`) | Create/edit POs, trigger historical price-variance checks (`>10%` warning, `>15%` verification hold), upload supplier invoices, record payments, and export PDF POs. |
| **Stock Receiving Against POs (Goods Receipt)** | `/orders` (`OrdersPage.tsx` -> `GoodsReceiptService`) | Record accepted and rejected quantities directly inside Purchase Orders (`goodsReceipts` collection), atomically updating PO fulfillment status, weighted average cost, and Main Store stock. |
| **Purchase Returns** | `/returns` (`PurchaseReturnWizard.tsx`) | Multi-step wizard to return damaged, expired, wrong, or excess goods to suppliers from received POs, receipts, or manual entries (`PR-RET-YYYY-NNNNN`) with printable PDF return notes. |
| **Sales & POS Counter Billing** | `/billing`, `/billing/history`, `/billing/reports` | Counter POS cart with live available-stock validation, atomic checkout (`INV-YYYY-NNNNN`), payment mode tracking, invoice cancellation/reversal, revenue analytics, and Unicode `₹` PDF receipts. |
| **Sales Returns** | `/returns`, `/billing/returns` (`SalesReturnWizard.tsx`) | Process customer returns against finalized invoices or manual entries (`RET-YYYY-NNNNN`), branching stock handling by item condition (`RESELLABLE` restocks; `DAMAGED`/`OTHER` logs zero-qty audit). |
| **Bulk Excel/CSV Import** | `BulkUploadDialog.tsx`, `/inventory/sales-import` | Multi-sheet Excel/CSV product catalog import (auto-detecting sheets/headers, deduplicating SKU/Name/Barcode, initializing opening stock) plus historical sales import (`salesImports` / `salesRecords`). |
| **Reporting & Analytics** | `/reports`, `/billing/reports` | Visualizes procurement trends, top-selling products, vendor credit exposure, order fulfillment, and tax summaries. |
| **Auth, Multi-Tenant Access & Backups** | `/login`, `/onboarding`, `/users`, `/admin/backup-recovery` | Firebase Auth (username/password & Google Sign-In), shop onboarding (`shopId`), role-scoped views, user creation/password reset, and full JSON backup / Safe Merge / Full Restore tools. |

### Workflow Simplifications, Separated Features & Roadmap Notes

- **Goods Receipt Notes (GRN):** Standalone `/grns` navigation and GRN pages were intentionally removed to match real kirana receiving workflows. Staff receive deliveries directly from the **Purchase Orders** screen (`GoodsReceiptService`), while historical records in the legacy `grns` collection remain supported read-only for stock and purchase-return calculations.
- **Purchase Requisitions (PR):** Not implemented as an active UI workflow; replaced by **Reorder Recommendations & Approvals** feeding directly into Purchase Orders.
- **Separated / Optional AI Assistant:** The conversational Gemini Q&A view (`/ai-assistant` / `POST /api/ai/assistant`) has been removed from primary sidebar navigation and is **not** part of core inventory, POS, or procurement workflows. If `GEMINI_API_KEY` is omitted, that endpoint returns `HTTP 503` cleanly without affecting any application features.
- **Not Yet Implemented:** Hardware HID barcode scanner listener hooks (currently uses standard keyboard/text search input), automated outbound WhatsApp/email dispatch (order messages are drafted in-app for copy/send), external payment gateway webhook reconciliation, and customer loyalty point ledgers.

---

## Olostep Live Supplier Intelligence

KiranaReorderAgent integrates with the **Olostep Live Web Data API** (`server/services/olostepService.ts`) to help shop owners and managers find wholesale distributors and B2B suppliers for catalog items.

### How It Works
1. **Context-Scoped Query:** From **Product Details**, **Suppliers**, or **Reorder Recommendations**, authorized users launch `SupplierIntelligenceModal` with a product name, optional brand, pack size, and store city/region (e.g., Bengaluru, Pune, Indore).
2. **Server-Side Discovery Pipeline:** The Express backend (`POST /api/supplier-intelligence/research`) enforces Firebase ID token auth, checks a 15-minute in-memory cache and a 30 requests/hour per-shop rate limit, and queries Olostep using `OLOSTEP_API_KEY`:
   - `POST /v1/searches` to locate public commercial supplier listings (filtering out social/encyclopedia domains).
   - `POST /v1/scrapes` (up to 2 top relevant URLs, markdown format) for deeper contact/pricing extraction.
   - `POST /v1/answers` structured JSON fallback only when search/scrape yields zero candidates.
3. **Deterministic Evidence Evaluation:** Each discovered candidate is evaluated without inventing missing commercial terms and classified into `VERIFIED_INFORMATION`, `PARTIALLY_VERIFIED`, or `INSUFFICIENT_EVIDENCE` with per-field statuses (`VERIFIED`, `UNVERIFIED`, `NOT_FOUND`).
4. **Human Approval Gate:** Users review source URLs, edit/confirm supplier contact info, pack size, MOQ, lead time, and purchase cost, then click **Approve & Map Supplier** (`POST /api/supplier-intelligence/approve-mapping`). Only `OWNER`, `MANAGER`, or `ADMIN` roles can persist a supplier and `supplierProductMappings` record to Firestore.

> **Important:** Discovered supplier listings are public web candidates collected from external search/scrape results. Store owners must independently verify supplier authenticity, GST registration, pricing, credit terms, and delivery coverage before placing orders. Olostep integration is independent of the separated Gemini AI Assistant and requires `OLOSTEP_API_KEY` on the server.

---

## Technology Stack

| Layer | Technologies (`package.json`) | Purpose |
| :--- | :--- | :--- |
| **Frontend UI** | React `19.0.1`, TypeScript `~5.8.2`, React Router `7.15.0` | Lazy-loaded Single Page Application with route & auth guards |
| **Styling & Components** | Tailwind CSS v4 (`@tailwindcss/vite` `4.1.14`), `@base-ui/react` `1.4.1`, `shadcn` `4.7.0`, `lucide-react` `0.546.0`, `motion` `12.23.24`, `sonner` `2.0.7` | Responsive design system, accessible dialogs/selects, toast alerts |
| **Charts, Forms & Tables** | `recharts` `3.9.2`, `@tanstack/react-table` `8.21.3`, `react-hook-form` `7.75.0`, `zod` `4.4.3` | Analytics visualization, tabular filtering, and form validation |
| **Backend Server** | Node.js `>=20.0.0`, Express `4.21.2`, `cors` `2.8.6`, `dotenv` `17.2.3` | Port `3000` API server, health probes, auth middleware, SPA serving |
| **Database & Auth** | `firebase` `12.13.0` (Web SDK), `firebase-admin` `13.9.0` (Server SDK + Firestore REST fallback) | Firebase Authentication & Cloud Firestore transactional persistence |
| **External Integrations** | Olostep REST API v1 (`fetch`); optional `@google/genai` `3.6.1` (separated route) | Live web supplier intelligence; optional separated AI Q&A endpoint |
| **Documents & Spreadsheets** | `xlsx` `0.18.5`, `jspdf` `4.2.1`, `jspdf-autotable` `5.0.8`, `html2canvas` `1.4.1`, `pdfjs-dist` `6.1.200` | Multi-sheet Excel/CSV import & export; Unicode `₹` PDF generation |
| **Build & Test Tooling** | Vite `6.2.3`, `tsx` `4.21.0`, `esbuild` `0.28.0`, ESLint `10.0.1`, `@firebase/eslint-plugin-security-rules` | Dev server middleware, CJS server bundling, TypeScript checks, `tsx` test runner |

---

## System Architecture

KiranaReorderAgent uses a **hybrid Client-Direct + Server-Mediated** architecture:

- **Frontend (Browser SPA):** Renders UI views, subscribes directly to tenant-scoped Firestore collections via `onSnapshot`, runs atomic `runTransaction` updates for POS checkout, goods receipts, and returns, parses Excel workbooks in-browser (`xlsx`), and generates PDFs client-side (`jspdf`).
- **Backend (`server.ts`):** Validates environment configuration on startup (`src/server/config/env.ts`), serves the SPA, provides `/api/health/live` and `/api/health/ready` probes, protects `/api/supplier-intelligence/*` and `/api/admin/*` routes with Firebase ID token verification, and keeps `OLOSTEP_API_KEY` and Firebase Admin credentials strictly server-side.
- **Data & Auth Layer:** Firebase Authentication manages user sessions (`@system.local` username auth and Google OAuth), while Cloud Firestore persists shop-scoped data isolated by `shopId` and governed by `firestore.rules`.

```mermaid
flowchart TD
    Browser["Browser: React 19 SPA<br/>(POS, Inventory, Orders, Returns, Reorder, Vendors)"]
    FBAuth["Firebase Authentication"]
    Firestore[("Cloud Firestore<br/>(Tenant-scoped by shopId)")]
    Server["Node.js / Express Server<br/>(server.ts :3000)"]
    Olostep["Olostep API v1<br/>(/searches, /scrapes, /answers)"]

    Browser -->|"Login / ID Token"| FBAuth
    Browser -->|"onSnapshot & runTransaction"| Firestore
    Browser -->|"Bearer ID Token (/api/supplier-intelligence/*, /api/admin/*)"| Server
    Server -->|"Verify Token & Admin Ops"| FBAuth
    Server -->|"Admin SDK / REST Queries & Mappings"| Firestore
    Server -->|"OLOSTEP_API_KEY (Server-only)"| Olostep
```

For full database collection schemas, stock engine invariants, reorder math, and 9 sequence/entity diagrams, see **[ARCHITECTURE.md](ARCHITECTURE.md)**.

---

## Installation & Local Setup

### Prerequisites

Verify your local environment meets the requirements declared in `package.json` and `.nvmrc`:
- **Node.js:** `>=20.0.0` (`.nvmrc` specifies `22`)
- **npm:** `10.9.9` (`packageManager` in `package.json`)
- **Git:** For cloning the repository
- **Firebase Project:** With Authentication and Cloud Firestore enabled
- **Olostep API Account (Optional):** Required only if enabling Olostep Live Supplier Intelligence (`OLOSTEP_API_KEY`)

### 1. Clone the Repository

Replace `<YOUR_GITHUB_REPOSITORY_URL>` with your repository's actual GitHub URL:

```bash
git clone <YOUR_GITHUB_REPOSITORY_URL>
cd KiranaReorderAgent
```

*(If using `nvm`, run `nvm use` in the project root to align with `.nvmrc`.)*

### 2. Install Dependencies

Install dependencies using `npm` (matching `package-lock.json` and `package.json`):

```bash
npm install
```

*(For clean CI or reproducible lockfile installs, use `npm ci`.)*

### 3. Configure Environment Variables

Create your local `.env` file from the template:

```bash
cp .env.example .env
```

Edit `.env` as needed for local development:

```env
NODE_ENV="development"
PORT="3000"
APP_URL="http://localhost:3000"

# Optional: enables Olostep Live Supplier Intelligence endpoints
OLOSTEP_API_KEY=""

# Optional: enables the separated /api/ai/assistant route
GEMINI_API_KEY=""

# Optional in development; required in production for Firebase Admin SDK routes
FIREBASE_PROJECT_ID=""
FIREBASE_CLIENT_EMAIL=""
FIREBASE_PRIVATE_KEY=""
```

**Important Notes on Configuration & Secrets:**
- `.env` is ignored by `.gitignore` and **must never be committed** to version control; `.env.example` is only a placeholder template.
- Server secrets (`OLOSTEP_API_KEY`, `GEMINI_API_KEY`, `FIREBASE_PRIVATE_KEY`, `FIREBASE_CLIENT_EMAIL`) are read exclusively by `src/server/config/env.ts` on the backend and are never exposed to the browser bundle.
- **Client vs. Admin Firebase Config:** The browser SPA uses public Firebase Web SDK configuration (`firebase-applet-config.json`), whereas `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` initialize the server-side Firebase Admin SDK for `/api/admin/*` routes, production `/api/health/ready` checks, and server-side token verification.

### 4. Firebase Setup

1. **Create or Select a Firebase Project:** Open the [Firebase Console](https://console.firebase.google.com/) and create/select your project.
2. **Enable Authentication Providers:** Under **Authentication → Sign-in method**, enable:
   - **Email/Password** (used for username sign-in mapped to `<username>@system.local`)
   - **Google** (used for Google Sign-In popup)
3. **Create Cloud Firestore Database:** Provision Firestore in your project and record the database ID.
4. **Configure Client Web Settings (`firebase-applet-config.json`):** Update `firebase-applet-config.json` with your project's public Firebase Web App configuration (`projectId`, `appId`, `apiKey`, `authDomain`, `firestoreDatabaseId`, `storageBucket`, `messagingSenderId`, `oAuthClientId`).
5. **Deploy Firestore Security Rules:** Apply `firestore.rules` from the repository root to your Firestore database (via Firebase CLI or Firebase Console Rules editor).
6. **Configure Firebase Admin Credentials (When Required):** If running in `NODE_ENV=production` or using server-side password resets, manual user creation (`/api/admin/users`), and disk backup endpoints (`/api/admin/*`), generate a Service Account JSON in Firebase Console → Project Settings → Service Accounts and copy its `project_id`, `client_email`, and `private_key` into `.env`.
7. **Shop Onboarding & Roles:** Sign in for the first time via `/login`; authenticated users without a shop are automatically routed to `/onboarding` to register their shop, which creates their `OWNER` profile and tenant `shopId`. Platform-level `ADMIN` privileges are granted on the user document (`users/{uid}.role = "ADMIN"`).

### 5. Start Development Server

```bash
npm run dev
```

This runs `tsx server.ts`, mounting Vite in middleware mode and serving both the React frontend and Express API at:

- **Local URL:** `http://localhost:3000`

### 6. Production Build & Start

```bash
npm run build
npm start
```

- `npm run build` builds the Vite frontend into `dist/` and bundles `server.ts` into `dist/server.cjs` via `esbuild`.
- `npm start` executes `node dist/server.cjs` (note: `NODE_ENV=production` requires valid `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` values in `.env` or environment secrets).

---

## Environment Variables Reference

All variables below are validated by `src/server/config/env.ts` (which exits on startup if invalid values are supplied):

| Variable | Purpose | Required |
| :--- | :--- | :--- |
| `NODE_ENV` | Execution mode (`development`, `production`, or `test`) | Optional (defaults to `development`) |
| `PORT` | HTTP port for the Express server (`1–65535`) | Optional (defaults to `3000`) |
| `APP_URL` | Base URL used for application self-reference | Optional (defaults to `http://localhost:3000`) |
| `OLOSTEP_API_KEY` | Server-side API key for Olostep Live Supplier Intelligence | Optional (discovery disabled without key) |
| `GEMINI_API_KEY` | Server-side key for separated `/api/ai/assistant` route | Optional (returns `503` without key) |
| `FIREBASE_PROJECT_ID` | Firebase project ID for server Admin SDK | Required in `production` (or if any Admin var is set); Optional in `development` |
| `FIREBASE_CLIENT_EMAIL` | Service account email for server Admin SDK | Required in `production` (or if any Admin var is set); Optional in `development` |
| `FIREBASE_PRIVATE_KEY` | PEM private key for server Admin SDK (`\n` auto-normalized) | Required in `production` (or if any Admin var is set); Optional in `development` |

---

## Project Directory Structure

```text
KiranaReorderAgent/
├── .env.example                 # Template of supported server environment variables
├── .gitignore                   # Excludes .env, keys, node_modules, dist, and local dumps
├── .nvmrc                       # Pinned Node.js major version (22)
├── ARCHITECTURE.md              # Detailed technical architecture, schemas & 9 Mermaid diagrams
├── README.md                    # Project overview, setup guide, and repository index
├── eslint.config.js             # ESLint & @firebase/eslint-plugin-security-rules config
├── firebase-applet-config.json  # Client-side Firebase Web SDK & Firestore DB configuration
├── firebase-blueprint.json      # Schema blueprint metadata
├── firestore.rules              # Cloud Firestore security & tenant-isolation rules
├── index.html                   # Vite SPA HTML entry point
├── package.json                 # Dependencies, engines, and npm scripts
├── package-lock.json            # Canonical npm lockfile
├── server.ts                    # Express server entry (API routes, auth, health, Vite/static)
├── tsconfig.json                # TypeScript compiler configuration
├── vite.config.ts               # Vite bundler and Tailwind v4 configuration
├── documentation/               # Supporting operational, security, dependency & phase docs
├── public/                      # Static public assets
├── server/
│   └── services/
│       └── olostepService.ts    # Olostep search/scrape/answers client, evaluator & approval gate
├── tests/
│   └── performance/             # k6 API load test and Playwright performance audit scripts
└── src/
    ├── App.tsx                  # Client router, lazy page loading, auth & onboarding guards
    ├── main.tsx                 # React DOM entry point
    ├── types.ts                 # Shared TypeScript interfaces & enums
    ├── __tests__/               # Automated tsx test suites & performance benchmark script
    ├── components/              # Reusable UI primitives, layout shell, wizards & modals
    ├── data/                    # Built-in sample catalog definitions
    ├── hooks/                   # Custom React hooks (MDM lookups)
    ├── lib/                     # AuthProvider, Firebase client init & UI helpers
    ├── pages/                   # Route views (Dashboard, Inventory, Orders, Billing, Returns, etc.)
    ├── server/
    │   └── config/
    │       └── env.ts           # Fail-fast environment variable validator
    ├── services/                # Firestore CRUD/transactions, reorder engine, backup & RBAC
    └── utils/                   # Stock math, bulk Excel parser, returns logic & PDF generators
```

---

## Application Workflows

### 1. Catalog Setup & Bulk Excel Import
Store owners can add individual items or upload multi-sheet `.xlsx` / `.xls` / `.csv` workbooks through **Products Catalog → Bulk Import** (`BulkUploadDialog.tsx`). The importer skips instruction sheets (`Read Me`), maps 15 columns automatically, deduplicates against the shop's active catalog by Name, SKU, and Barcode, auto-generates missing SKUs (`AUTO-XXXX-R###`), links existing suppliers by name, and writes products plus opening stock (`OPENING_STOCK` movements) in batches of `<= 400` Firestore operations.

### 2. Supplier Discovery (Olostep) & Catalog Mapping
Inside **Product Details**, **Suppliers**, or **Reorder Recommendations**, Owners and Managers can launch **Supplier Intelligence** to search live public suppliers by product, brand, and city. After reviewing extracted price/MOQ/contact evidence and source links, approving a candidate creates or links the supplier and writes a `supplierProductMappings` record with pack size, MOQ, lead time, and preferred status.

### 3. Procurement: Reorder → Purchase Order → Direct Goods Receipt

```mermaid
flowchart LR
    Sales["Imported Sales +<br/>Net POS Invoices"] --> Engine["ReorderCalculationEngine<br/>(ADS, Lead Time, Pack Size, MOQ)"]
    Stock["Main Store Stock &<br/>Pending POs"] --> Engine
    Engine -->|"Owner/Manager Approval"| PO["Purchase Order<br/>(purchaseOrders)"]
    PO -->|"Supplier Delivers"| Recv["Direct Receiving in PO View<br/>(GoodsReceiptService.receiveGoods)"]
    Recv -->|"Atomic runTransaction"| Inv["Update PO Quantity Received +<br/>Weighted Avg Cost + STOCK_IN Ledger"]
```

### 4. Inventory Adjustments
From **Inventory → Stock Management** (`/inventory/control`), staff can perform controlled `INCREMENT`, `DECREMENT`, `DAMAGE_ENTRY`, `SCRAP_ENTRY`, or count adjustments. Every adjustment updates Main Store `stocks` and appends a signed entry to `stockMovements` while preventing negative physical stock.

### 5. POS Sales & Sales Returns
At **Sales & Billing → Billing / POS** (`/billing`), cashiers verify live `availableStock` and finalize bills inside a Firestore transaction that generates sequential `INV-YYYY-NNNNN` invoice numbers, writes `SALE_OUT` movements, and prints Unicode `₹` PDF receipts. Customer returns via **Returns** (`/returns`) or **Sales Returns** (`/billing/returns`) issue `RET-YYYY-NNNNN` notes: `RESELLABLE` items restock (`RETURN_IN`), while `DAMAGED` or `OTHER` items record a zero-quantity `DAMAGED_RETURN` audit entry without polluting sellable stock.

### 6. Purchase Returns (Return to Supplier)
From **Inventory → Returns → Create Purchase Return**, users pick a supplier and an eligible PO, receipt, or manual reference. The wizard caps return quantities at `min(ReceivedQty - PreviouslyReturnedQty, MainStorePhysicalStock)` and atomically deducts `stocks`, logs a `RETURN_TO_VENDOR` movement, generates `PR-RET-YYYY-NNNNN`, and provides a printable return note PDF.

```mermaid
flowchart TD
    POS["POS Checkout (BillingPage)"] -->|"runTransaction: SALE_OUT (-qty)"| Stocks[("Main Store Stock<br/>stocks + stockMovements")]
    P_Ret["Purchase Return (PurchaseReturnWizard)"] -->|"runTransaction: RETURN_TO_VENDOR (-qty)"| Stocks
    S_Ret["Sales Return (SalesReturnWizard)"] -->|"Condition = RESELLABLE: RETURN_IN (+qty)"| Stocks
    S_Ret -->|"Condition = DAMAGED / OTHER"| Audit["Log DAMAGED_RETURN (qty 0)<br/>Sellable stock unchanged"]
```

---

## Security & Data Protection

- **Firebase Authentication:** All protected routes require an authenticated Firebase user; `/api/*` data endpoints verify Bearer Firebase ID tokens on the server.
- **Role-Based Access Control (RBAC):** Distinct `OWNER`, `MANAGER`, `STAFF`, and `ADMIN` roles restrict navigation and sensitive operations (such as mapping approvals, reorder approvals, user administration, and backups).
- **Multi-Tenant `shopId` Isolation:** Client subscriptions and fetch helpers guard against empty `shopId` queries and filter records to the active shop; server routes bind `shopId` directly from `users/{uid}` and reject cross-shop payloads (`403`).
- **Firestore Security Rules (`firestore.rules`):** Enforces authenticated, shop-scoped rules for `shops`, `users`, `shopMemberships`, and retail collections. *(Note: `firestore.rules` still includes legacy compatibility allowing reads/writes on documents lacking a `shopId`; client-side strict scoping and server token checks provide essential defense-in-depth.)*
- **Server-Side Secret Handling:** `OLOSTEP_API_KEY`, `GEMINI_API_KEY`, and Firebase Admin credentials stay on the Node.js server only, and `redactSecrets()` strips API keys/tokens from error messages. Never commit `.env` or service-account JSON files to GitHub.
- **Idempotency & Ledger Integrity:** POS billing, goods receiving, purchase returns, sales returns, and Olostep mapping approvals all require `idempotencyKey` protection, sequential shop counters (`shopCounters`), and signed `stockMovements` audit entries.

---

## Testing & Quality Checks

The following scripts are defined in `package.json`:

| Command | Tool | What It Checks |
| :--- | :--- | :--- |
| `npm test` | `tsx` | Runs 9 sequential automated test suites in `src/__tests__/`: `env.test.ts`, `health.test.ts`, `kirana.test.ts`, `posInvoicePdf.test.ts`, `supplierIntelligence.test.ts`, `phase5Remediation.test.ts`, `bulkImportAndRestoration.test.ts`, `returnsManagement.test.ts`, and `supplierStatusLifecycle.test.ts`. |
| `npm run lint` | `tsc --noEmit` | Runs full TypeScript static type-checking across frontend and server sources. |
| `npm run build` | `vite` + `esbuild` | Builds the production browser bundle (`dist/`) and server CJS bundle (`dist/server.cjs`). |

Additional performance scripts in the repository:
- `npx tsx src/__tests__/performanceBenchmark.ts` — Scale/latency benchmark for inventory & reorder calculations.
- `tests/performance/k6_api_load_test.js` & `tests/performance/playwright_workflow_perf.spec.js` — Load and browser performance test scripts.

> **Testing Scope Note:** The `src/__tests__/*.test.ts` suites run deterministically against pure domain logic and in-memory/mocked fixtures. Live Firebase Authentication, Firestore security rules enforcement, and external Olostep API calls must be verified separately against an authenticated Firebase project and configured server environment. *(Tests were not executed as part of updating this documentation.)*

---

## Documentation

- **[ARCHITECTURE.md](ARCHITECTURE.md)** — Full technical architecture, database collection schemas, stock & reorder formulas, and 9 Mermaid diagrams.
- **[documentation/DOCUMENTATION.md](documentation/DOCUMENTATION.md)** — Documentation index.
- **[documentation/CONFIGURATION.md](documentation/CONFIGURATION.md)** — Environment variable reference and startup validation guide.
- **[documentation/DEPLOYMENT.md](documentation/DEPLOYMENT.md)** — Production deployment instructions and checks.
- **[documentation/OPERATIONS.md](documentation/OPERATIONS.md)** — Operational runbook, health checks (`/api/health/live`, `/api/health/ready`), and shutdown behavior.
- **[documentation/SECURITY.md](documentation/SECURITY.md)** — Security guidelines and practices.
- **[documentation/DEPENDENCY_AUDIT.md](documentation/DEPENDENCY_AUDIT.md)** — Dependency inventory and audit notes.
- **[documentation/RELEASE_CHECKLIST.md](documentation/RELEASE_CHECKLIST.md)** — Release verification checklist.

---

## Contribution Guidelines

1. **Fork & Branch:** Fork the repository and create a descriptive feature or bugfix branch from `main` (e.g., `fix/pos-tax-rounding` or `feat/supplier-filter`).
2. **Local Setup:** Follow the [Installation & Local Setup](#installation--local-setup) instructions and verify `.env` stays untracked.
3. **Code & Test Standards:** Keep TypeScript types strict (`npm run lint`), add or update deterministic unit tests under `src/__tests__/` for business logic changes, verify `npm test` and `npm run build` succeed before opening a PR, and preserve `shopId` tenant isolation on every query and mutation.
4. **Pull Requests:** Describe the problem solved, affected modules, manual verification steps taken, and any new environment variables or Firestore rules implications.
5. **Security Reporting:** Do not open public GitHub issues for suspected credential leaks, tenant-isolation bypasses, or rule vulnerabilities; report them privately to the repository maintainers through GitHub's private vulnerability reporting or direct maintainer contact.

---

## License & Disclaimer

### License
No `LICENSE` file is currently present in this repository. All rights remain reserved by the repository owner until an explicit license file is added.

### Business Data Disclaimer
Sample product catalogs, supplier candidates discovered through Olostep live web research, pricing, GST/HSN rates, reorder recommendations, and stock figures are provided as operational aids and demonstration baselines. Always verify commercial terms, tax classifications, supplier legitimacy, and physical stock counts independently before relying on them for live business, accounting, or tax filings.
