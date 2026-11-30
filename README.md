# KiranaReorderAgent

KiranaReorderAgent is an intelligent, retail-focused inventory management, point-of-sale (POS) billing, and automated replenishment platform built specifically for Indian grocery stores (kirana shops). It streamlines daily operations from master product cataloging and real-time physical stock tracking to automated supplier purchase orders, goods receipt verification (GRN), counter billing with atomic stock decrement, and AI-assisted inventory insights.

**Technology Stack:**
- **Frontend:** React 19 (Vite), TypeScript, Tailwind CSS v4, shadcn/ui, Lucide Icons, Recharts
- **Backend & Server:** Node.js, Express, tsx, esbuild
- **Database & Auth:** Firebase Authentication, Cloud Firestore (Web SDK & Firebase Admin SDK)
- **AI Engine:** Google Gemini API (`@google/genai`)
- **Document Generation:** jsPDF, jsPDF-AutoTable, XLSX

**Demo:** `Demo: Not deployed yet` *(Development preview instances are hosted within Google AI Studio for active development)*.

---

## Table of Contents
1. [Key Capabilities](#key-capabilities)
2. [Architecture](#architecture)
3. [Run Locally](#run-locally)
4. [Configuration Reference](#configuration-reference)
5. [Health Checks and Reliability](#health-checks-and-reliability)
6. [Tests and Verification](#tests-and-verification)
7. [Security and Operational Limitations](#security-and-operational-limitations)
8. [Repository Structure](#repository-structure)
9. [Supporting Documentation](#supporting-documentation)
10. [License](#license)

---

## Key Capabilities

### Implemented & Verified Capabilities
- **Master Product Catalog:** Complete grocery SKU management supporting categories (Staples, Dairy, Beverages, Personal Care, Household), measurement units (kg, g, L, ml, pcs, pack), barcode/SKU tracking, MRP, purchase price, selling price, and tax rates.
- **Real-Time Physical Stock & Inventory Control:** Live physical stock counting, minimum stock thresholds, low-stock warnings, damaged stock write-offs, manual inventory adjustments, and immutable append-only stock movement ledgers (`STOCK_IN`, `STOCK_OUT`, `ADJUSTMENT`, `RETURN`, `DAMAGE`).
- **POS Billing & Instant Invoicing:** Counter checkout interface with product search, cart management, atomic Firestore transaction stock deductions, customer details, cash/UPI/credit payment modes, and professional PDF receipt generation with Indian Rupee (`₹` / `INR`) formatting and multi-page pagination.
- **Sales Import & Historical Analysis:** Batch sales import via CSV/Excel supporting duplicate detection, transactional stock validation, and sales velocity computation.
- **Smart Reorder Recommendations:** Deterministic replenishment calculation combining Average Daily Sales (ADS), supplier lead time, minimum order quantities (MOQ), and safety buffers to generate automated purchase recommendations.
- **Supplier & Purchase Order Lifecycle:** Wholesale vendor directory with catalog prices and lead times; end-to-end purchase order workflows across `DRAFT`, `ORDERED`, `PARTIALLY_RECEIVED`, and `FULLY_RECEIVED` stages.
- **Goods Receiving Note (GRN):** Dock receiving verification matching deliveries against POs, supporting partial delivery recording, damaged/rejected quantity tracking, and verified stock-in synchronization.
- **Customer Sales Returns:** Counter return workflows with credit balance adjustments, customer refunds, and stock reversal.
- **Retail Role-Based Access Control (RBAC):** Granular permissions for Store Owner (`OWNER`), Store Manager (`MANAGER`), Cashier/Staff (`STAFF`), and Super Administrator (`ADMIN`), strictly isolated by `shopId`.
- **AI Inventory Assistant:** Natural language store assistant powered by Google Gemini, securely grounded in read-only store data (stock levels, ADS, reorder suggestions, purchase orders) via a dedicated server endpoint (`/api/ai/assistant`).
- **Production Health Checks & Graceful Shutdown:** Liveness (`/api/health/live`) and readiness (`/api/health/ready`) probe endpoints, alongside graceful connection draining on `SIGTERM` and `SIGINT`.

### Planned / Not Yet Implemented
- Direct USB HID hardware barcode scanner listener hooks (currently supported via text/keyboard input).
- Automated supplier email or WhatsApp message dispatch (supplier messages are drafted in UI for manual copy/send).
- External payment gateway webhook reconciliation (counter payments are recorded directly at checkout).
- Customer loyalty point accumulation.

---

## Architecture

KiranaReorderAgent employs a modern hybrid architecture: a React Single Page Application (SPA) communicating directly with Firestore for low-latency operational data under strict tenant security rules, combined with a Node.js Express server (`server.ts`) for server-side secret isolation, AI generation proxying, administrative user provisioning, and health monitoring.

```mermaid
graph TD
    subgraph Client [Browser / React 19 Frontend]
        UI[React UI & Pages]
        AuthContext[Auth Context]
        ClientStore[Firestore Client SDK / store.ts]
        PDFGen[Client-Side jsPDF Generator]
    end

    subgraph Server [Node.js Express Server / server.ts]
        EnvConfig[Typed Config Loader / src/server/config/env.ts]
        HealthRoutes["Health Probes (/api/health/live, /ready)"]
        AiProxy["AI Proxy Route (/api/ai/assistant)"]
        AdminRoutes["Admin Routes (/api/admin/*)"]
        AdminSDK[Firebase Admin SDK]
    end

    subgraph External [External Cloud Services]
        FirebaseAuth["Firebase Authentication"]
        CloudFirestore[("Cloud Firestore")]
        GeminiAPI["Google Gemini API (@google/genai)"]
    end

    UI --> AuthContext
    AuthContext --> FirebaseAuth
    UI --> ClientStore
    ClientStore -->|Direct Scoped Reads & Writes| CloudFirestore
    UI --> PDFGen
    UI -->|Bearer Token & Prompts| AiProxy
    UI -->|Admin Bearer Token| AdminRoutes
    UI -->|Liveness & Readiness Probes| HealthRoutes

    EnvConfig -->|Validated ServerConfig| Server
    AiProxy -->|Server-Gated API Key| GeminiAPI
    AdminRoutes --> AdminSDK
    AdminSDK --> CloudFirestore
    HealthRoutes -->|Bounded Ping 2.5s| CloudFirestore
```

### Server vs. Client Operations
- **Browser-Side:** User interface rendering, interactive cart and billing, direct Firestore document subscriptions (`onSnapshot`), local data filtering, and client-side PDF document generation.
- **Server-Side:** Fail-fast startup configuration validation, Gemini API key encapsulation, Firebase Admin SDK private key validation, administrative password resets, and hosting platform health probes.
- **Secret Isolation:** Private keys (`FIREBASE_PRIVATE_KEY`, `GEMINI_API_KEY`, `FIREBASE_CLIENT_EMAIL`) never leave the Node.js backend and are never bundled into client assets.

For in-depth architectural specifications and Firestore collection structures, see [ARCHITECTURE.md](ARCHITECTURE.md).

---

## Run Locally

### 1. Prerequisites & Runtime Versions
- **Node.js:** `>=20.0.0` (Recommended: `v22.x`; specified in `.nvmrc`: `22` and `package.json` `engines.node`)
- **Package Manager:** `npm 10.9.9` (Exact runtime policy: `"engines.npm": "10.9.9"`, `"packageManager": "npm@10.9.9"`)
- **Version Manager:** Run `nvm use` to select Node 22 automatically if using NVM.

### 2. Clean Dependency Installation
To install the exact locked dependency tree reproducibly:
```bash
npm ci
```
*(Alternatively, for general installation: `npm install`)*

### 3. Create Local Environment File
Copy `.env.example` to create your local `.env`:
```bash
cp .env.example .env
```
Populate `.env` with safe development values:
```env
PORT=3000
NODE_ENV=development
APP_URL=http://localhost:3000
FIREBASE_PROJECT_ID=gen-lang-client-0883711283
FIREBASE_CLIENT_EMAIL=
FIREBASE_PRIVATE_KEY=
GEMINI_API_KEY=
```
*(In development mode, `GEMINI_API_KEY` and Firebase Admin credentials are optional. The application will start in client mode without them.)*

### 4. Start Development Server
```bash
npm run dev
```
The server will start on `http://localhost:3000` mounting Vite middleware in development mode.

### 5. Run Automated Tests
```bash
npm test
```
Runs the entire automated test suite (Environment configuration, Health checks, Kirana business logic, and POS Invoice PDF generation).

### 6. Run TypeScript Typecheck
```bash
npm run lint
```
Executes `tsc --noEmit` to verify type safety across the entire codebase.

### 7. Build for Production
```bash
npm run build
```
Compiles client assets via Vite to `/dist` and bundles `server.ts` into `dist/server.cjs` via esbuild.

### 8. Start Production Server
```bash
npm start
```
Runs the bundled production server (`node dist/server.cjs`).

### 9. Common Installation Troubleshooting
- **`npm ci` EUSAGE Error:** If `npm ci` fails due to package-lock discrepancies after editing `package.json`, synchronize the lockfile without upgrading other dependencies via `npm install --package-lock-only`. Never use `--force` or `--legacy-peer-deps`.
- **Node.js Engine Warning:** The codebase targets Node.js `>=20.0.0`. If using an older version (e.g. Node 18 or 16), upgrade to Node 20 or 22 (`nvm install 22 && nvm use 22`).
- **Platform-Specific Optional Dependencies:** Optional prebuilt native packages (such as `@tailwindcss/oxide-*` or `@rollup/rollup-*`) download precompiled binaries for your architecture (Windows, macOS, Linux x64/arm64) automatically without requiring local C++ toolchains.
- **Dependency Audit Findings:** Run `npm audit` to inspect dependency advisories. Refer to [DEPENDENCY_AUDIT.md](DEPENDENCY_AUDIT.md) for vulnerability classifications and why non-breaking stability is prioritized over `npm audit fix --force`.

---

## Configuration Reference

The application uses a centralized, typed environment loader located at `src/server/config/env.ts`.

| Variable Name | Purpose | Required / Optional | Secret Classification | Local Dev Example |
| :--- | :--- | :--- | :--- | :--- |
| `NODE_ENV` | Sets execution mode (`development` or `production`) | Optional (defaults to `development`) | Non-Secret | `development` |
| `PORT` | HTTP port on which the server listens | Optional (defaults to `3000`) | Non-Secret | `3000` |
| `APP_URL` | Base public URL for self-referential links | Optional (defaults to `http://localhost:PORT`) | Non-Secret | `http://localhost:3000` |
| `FIREBASE_PROJECT_ID` | Google Cloud / Firebase project identifier | Required in Prod; Optional in Dev | Non-Secret | `gen-lang-client-0883711283` |
| `FIREBASE_CLIENT_EMAIL` | Service account email for Firebase Admin SDK | Required in Prod; Optional in Dev | Secret | `admin@my-project.iam.gserviceaccount.com` |
| `FIREBASE_PRIVATE_KEY` | RSA Private key for Firebase Admin SDK | Required in Prod; Optional in Dev | Secret | `-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----` |
| `GEMINI_API_KEY` | Google Gemini API key for `/api/ai/assistant` | Optional (AI assistant disabled if missing) | Secret | `AIzaSy...` |

### Firebase Private Key Handling
Firebase private keys passed with literal `\n` characters in environment variables are automatically normalized to real newline characters (`.replace(/\\n/g, '\n')`). The loader verifies that the normalized string contains valid PEM `-----BEGIN PRIVATE KEY-----` and `-----END PRIVATE KEY-----` boundaries without ever logging the key contents.

For exhaustive variable descriptions and production requirements, see [CONFIGURATION.md](CONFIGURATION.md).

---

## Health Checks and Reliability

The Express server exposes standard health endpoints for hosting platforms (such as Google Cloud Run or Kubernetes):

- **`GET /api/health/live` (Liveness Probe):**
  - **Purpose:** Verifies that the Node.js process is alive and accepting connections.
  - **Status Code:** `200 OK`.
  - **Response:** Returns `{ "status": "alive", "service": "KiranaReorderAgent", "version": "1.0.0", "timestamp": "..." }`.
  - **Characteristics:** Fast and non-blocking; does not query Firestore or call Gemini.
- **`GET /api/health/ready` (Readiness Probe):**
  - **Purpose:** Verifies that required backing dependencies are available to serve traffic.
  - **Status Codes:** `200 OK` when healthy; `503 Service Unavailable` if Firebase is unavailable or unresponsive.
  - **Characteristics:** Executes a lightweight, bounded Firestore check (`listCollections`) with a 2500ms timeout. In development without Admin credentials, it reports `"ok_client_mode"`. Optional Gemini availability does not affect readiness.
- **Graceful Shutdown:**
  - Listens for `SIGTERM` and `SIGINT`.
  - Stops accepting new incoming connections (`server.close()`).
  - Allows inflight requests up to 10 seconds to complete.
  - Cleans up active Firebase Admin applications.
  - Exits with status `0` upon clean shutdown.

For probe configuration and operational runbooks, see [OPERATIONS.md](OPERATIONS.md).

---

## Tests and Verification

### Automated Test Execution
Run the complete automated test suite:
```bash
npm test
```

### Verified Test Suites & Actual Results
The automated test runner executes four test modules sequentially:
1. **`src/__tests__/env.test.ts` (10 Tests):**
   - Development configuration defaults, required variables in production, malformed PEM private key detection, invalid PORT boundaries, optional Gemini handling, and secret redaction verification.
   - **Result:** `Passed=10, Failed=0`
2. **`src/__tests__/health.test.ts` (9 Test Assertions):**
   - Liveness 200 verification, DB/AI bypass verification, healthy readiness 200, failure readiness 503, timeout handling, unauthenticated probe access, and secret leak prevention.
   - **Result:** `Passed=9, Failed=0` *(Note: Synchronous test block logs `Passed=7, Failed=0`, and the 2 asynchronous failure/timeout assertions log `[PASS]` separately upon completion)*.
3. **`src/__tests__/kirana.test.ts` (17 Tests):**
   - Sales import validation, physical movement type filters, full and partial PO -> GRN receipt, terminal PO receipt guards, POS atomic checkout and stock deduction, legacy stock recovery, cross-shop multi-tenant isolation, UOM integrity, and retail inventory dashboard calculations.
   - **Result:** `Passed=17, Failed=0`
4. **`src/__tests__/posInvoicePdf.test.ts` (11 Tests):**
   - Rupee symbol (`₹` / `INR`) formatting, single/multiple product invoicing, discounts, CGST/SGST breakdowns, tax exemptions, UPI/Credit/Cash payment modes, long line item word wrapping, large monetary totals, and multi-page pagination.
   - **Result:** `Passed=11, Failed=0`

**Total Automated Tests:** 47 passed assertions (45 logged in synchronous suite summary headers due to async test resolution).

### Compilation & Build Verification
- **TypeScript Check (`npm run lint`):** `tsc --noEmit` exits with code 0 (zero errors).
- **Production Build (`npm run build`):** Vite client build and esbuild server bundle complete with exit code 0.

### Not Tested / Blocked Items
- **Physical POS Hardware:** Not tested against physical ESC/POS thermal receipt printers or hardware barcode scanners.
- **External Network Calls:** Live calls to Gemini API or external network services are not executed during automated CI tests (isolated via mocks).
- **Multi-Instance Concurrency:** Clustered multi-node distributed locks are not verified in local single-process tests.

---

## Security and Operational Limitations

1. **Environment Secrets:** Never commit `.env` or `.env.*` files. Use `.env.example` with placeholders only.
2. **Client-Side Secret Protection:** Never reference `FIREBASE_PRIVATE_KEY` or `GEMINI_API_KEY` in frontend source code (`src/`). Client access uses Firebase Web SDK config only.
3. **Multi-Tenant Scoping:** Firestore security relies on the client application providing the active `shopId` and matching security rules in `firestore.rules`. Always verify tenant boundaries during custom queries.
4. **Gemini AI Boundaries:** The AI assistant is an explanatory layer only; it cannot modify inventory, create purchase orders, or alter stock balances.

---

## Repository Structure

```text
/
├── .env.example                       # Safe environment variables template
├── .gitignore                         # Production-safe git ignore rules
├── .nvmrc                             # Pinned Node.js major version (22)
├── ARCHITECTURE.md                    # Detailed system and data architecture
├── CONFIGURATION.md                   # Complete environment configuration guide
├── DEPENDENCY_AUDIT.md                # Dependency versions, audit & lockfile report
├── OPERATIONS.md                      # Operational runbook, health checks, & shutdown
├── README.md                          # Primary project documentation
├── package.json                       # Scripts, dependencies, and engine constraints
├── package-lock.json                  # Canonical npm dependency lockfile
├── server.ts                          # Express backend & server entry point
├── tsconfig.json                      # TypeScript compiler configuration
├── vite.config.ts                     # Vite build configuration
├── index.html                         # SPA entry HTML
├── firestore.rules                    # Cloud Firestore security rules
├── firebase-applet-config.json        # Client Firebase configuration
├── public/                            # Static public assets
└── src/
    ├── App.tsx                        # Client routing and auth guard shell
    ├── main.tsx                       # Root DOM mount
    ├── types.ts                       # Domain types (Product, Stock, PO, GRN, etc.)
    ├── __tests__/                     # Automated test suites
    │   ├── env.test.ts                # Environment validation tests
    │   ├── health.test.ts             # Health endpoint tests
    │   ├── kirana.test.ts             # Kirana retail business logic tests
    │   └── posInvoicePdf.test.ts      # POS Invoice PDF QA tests
    ├── components/                    # Reusable React components
    │   ├── landing/                   # Public landing page components
    │   ├── layout/                    # Dashboard layout, sidebar, and navbar
    │   └── ui/                        # shadcn/ui primitive design components
    ├── pages/                         # Application route views (Billing, Inventory, etc.)
    ├── services/                      # Firestore services and business logic
    │   ├── store.ts                   # Core Firestore CRUD and transactions
    │   ├── reorderEngine.ts           # Smart reorder algorithm
    │   └── accessControlService.ts    # Retail RBAC matrix
    ├── server/
    │   └── config/
    │       └── env.ts                 # Centralized typed environment loader
    └── utils/                         # Utilities (inventory, posInvoicePdf, etc.)
```

---

## Supporting Documentation
- [ARCHITECTURE.md](ARCHITECTURE.md) — Architectural overview, data flows, and Firestore schema.
- [CONFIGURATION.md](CONFIGURATION.md) — Comprehensive environment variable guide and validation rules.
- [DEPENDENCY_AUDIT.md](DEPENDENCY_AUDIT.md) — Locked dependencies, `npm audit` findings, and remediation decisions.
- [OPERATIONS.md](OPERATIONS.md) — Operational runbook, health checks, and troubleshooting.

---

## License

### License Decision Required
A formal open-source or proprietary software license has not yet been designated for this repository. The repository owner must select and commit an appropriate license (e.g., MIT, Apache 2.0, or Proprietary) prior to public release or distribution.
