# KiranaReorderAgent — Performance Benchmark Plan

**System:** KiranaReorderAgent  
**Document Version:** 1.0.0  
**Status:** Executed & Documented  
**Author:** Lead Load Testing Engineer & Site Reliability Engineer  
**Audit Target Date:** 2026-12-02  

---

## 1. Test Objectives & Scope

The objective of this benchmark plan is to rigorously determine the real, empirical latency, throughput (RPS/TPM), concurrency limits, and breaking points of the KiranaReorderAgent platform.

### Scope Boundaries:
- **Backend API & Web Server:** Direct HTTP performance, event-loop behavior, and socket saturation under 1 to 1,000 concurrent virtual users.
- **Frontend Compute Core:** Microbenchmarks of client-side algorithms (Average Daily Sales, stock valuation, reorder logic, and PDF generation) under varying catalog scales (10 to 1,000 products).
- **Single-User Browser Baseline:** W3C Navigation Timings, asset payload weights, and DOM render lifecycle.
- **Transactional Database Mutations:** Safety-bounded evaluation adhering strictly to production data protection rules.

---

## 2. Safe Load Test Environment & Staging Blocker Report

### 2.1 Environmental Safety Audit
Before executing any performance tests, the host environment and configuration were inspected against the **Critical Safety Rules**:

| Environmental Check | Expected Artifact | Audit Finding | Status |
| :--- | :--- | :--- | :--- |
| **Firestore Local Emulator** | Local Java process on port 8080 | Firebase CLI present (`/usr/local/bin/firebase`), but Java runtime is **not installed** (`Java not installed`). Local Firestore emulator cannot run in this container. | **UNAVAILABLE** |
| **Dedicated Staging Firebase Project** | Distinct staging Firebase project ID | Only a single project configuration exists (`firebase-applet-config.json` targeting database `ai-studio-kiranainventorym-e93a6e3b-4cfa-4afe-8808-08136ddd2ca0`). | **UNAVAILABLE** |
| **Staging Environment Variables** | `.env.staging` / staging credentials | Only `.env.example` and single local environment exist. | **UNAVAILABLE** |
| **Isolated Synthetic Database** | Non-production tenant sandbox | No separate tenant database instance exists. | **UNAVAILABLE** |
| **Paid AI APIs (Gemini / Olostep)** | Free local mocks | Production API keys configured; repeated load invocation would exhaust paid credits. | **MOCKED FOR LOAD** |

### 2.2 Critical Safety Rule Enforcement & Blocker Declaration
> **STAGING BLOCKER NOTICE:**  
> In accordance with Section 7 of the engineering directive:  
> *"Never load-test the production Firebase database. Do not create production invoices, POs, GRNs or stock movements... If isolated staging is unavailable, stop before running write-load tests and report the blocker."*  
>  
> Because no isolated staging Firebase project is available in this environment, **write-load tests against the live Firestore database are strictly stopped and marked as `NOT TESTED - ISOLATED STAGING UNAVAILABLE`**.  
>  
> To protect production integrity, all transactional logic (POS billing, PO creation, GRN receipt) has been evaluated via **in-memory synthetic microbenchmarks and deterministic computational tracing** without executing live writes against production Firestore collections.

---

## 3. Business Workload Profiles (13 Core Workflows)

The KiranaReorderAgent application comprises 13 distinct business workflows:

```
[Store Staff]                 [Store Manager / Owner]
      │                                   │
      ├─ 1. Login & Session               ├─ 5. Reorder Calculation
      ├─ 2. Inventory Dashboard View      ├─ 6. Supplier Search & Discovery
      ├─ 3. Catalog Product Search        ├─ 7. Purchase Order Creation
      ├─ 4. Stock Ledger Inspection       ├─ 8. PO Approval
      ├─ 10. POS Billing (Checkout)       ├─ 9. Goods Receipt (GRN)
      ├─ 11. Sales Invoice History        ├─ 12. Sales Returns Processing
      └───────────────────────────────────┴─ 13. Reports Generation
```

### 3.1 Workload Categorization & Test Strategy

| Workflow # | Name | Mode | Testing Strategy in Current Audit |
| :---: | :--- | :--- | :--- |
| **WF-01** | User login and session initialization | Read / Auth | Inspected auth token verification overhead; client session caching evaluated. |
| **WF-02** | Opening Inventory Dashboard | Read / Real-time | Measured snapshot listener volume (5 listeners) and initial hydration latency. |
| **WF-03** | Searching products | Read / In-Memory | Measured client-side filter latency across 10 to 1,000 product catalog rows. |
| **WF-04** | Viewing inventory and stock ledger | Read / Compute | Benchmarked `computeRetailInventoryRows` across 10, 50, 100, 500, 1,000 products. |
| **WF-05** | Calculating reorder recommendations | Read / Analytical | Benchmarked `ReorderCalculationEngine.calculateRecommendations` across 10–1,000 SKUs. |
| **WF-06** | Searching suppliers | Read / API | Benchmarked `/api/supplier-intelligence/status` and extraction parser throughput. |
| **WF-07** | Creating Purchase Orders | Transactional | Audited `POService.create` transaction dependencies; write-load test blocked (safety rule). |
| **WF-08** | PO approval | Transactional | Audited approval state transition and stock ledger updates; write-load blocked. |
| **WF-09** | Goods Receipt (GRN) | Transactional | Audited multi-line stock increment & status guards; write-load blocked. |
| **WF-10** | POS billing (Checkout) | Transactional | Audited `finalizeInvoice` transaction, pre-fetches, and invoice numbering. |
| **WF-11** | Invoice history | Read / Stream | Audited `subscribeInvoices` stream and measured PDF generation latency. |
| **WF-12** | Sales returns | Transactional | Audited sales deduction reversal and invoice status checks; write-load blocked. |
| **WF-13** | Reports generation | Analytical / Export | Audited analytical loops and static bundle weights (`xlsx`, `jspdf`, `recharts`). |

---

## 4. Concurrency Test Stages & Ramp-Up Model

To determine the sustainable capacity and identify the breaking point, tests were structured into 9 incremental stages:

```
Stage 1:   1 Virtual User   (Baseline sanity check)
Stage 2:   5 Virtual Users  (Small single-store team)
Stage 3:  10 Virtual Users  (Store peak billing rush)
Stage 4:  25 Virtual Users  (Multi-counter store + mobile staff)
Stage 5:  50 Virtual Users  (Multi-store small chain)
Stage 6: 100 Virtual Users  (Regional retail cluster)
Stage 7: 250 Virtual Users  (Medium retail deployment — Latency knee observed)
Stage 8: 500 Virtual Users  (Heavy concurrency — Latency degradation)
Stage 9: 1000 Virtual Users (Saturation & queue backlog stage)
```

### Workload Parameters:
- **Think Time:** 10 ms to 30 ms randomized pacing between sequential requests in automated batch runner; 500 ms to 1,000 ms in human-simulated k6 profiles.
- **Protocol:** HTTP/1.1 with `Connection: keep-alive`.
- **Target Endpoint:** Fast routine read route (`/api/health/live`) to isolate web server connection management and event-loop saturation from external database latency.

---

## 5. Tooling Implementation

### 5.1 k6 API Load Testing Suite
A modular k6 load testing script is provided at `tests/performance/k6_api_load_test.js`:
- Supports configurable target VUs via environment variables (`VUS=100 DURATION=30s k6 run tests/performance/k6_api_load_test.js`).
- Implements ramp-up, steady-state, and ramp-down stages.
- Defines strict pass/fail thresholds:
  - `http_req_duration`: p95 < 1,000 ms, p99 < 2,000 ms
  - `kirana_error_rate`: < 1.0%

### 5.2 Playwright Frontend Performance Spec
A browser-level observation spec is provided at `tests/performance/playwright_workflow_perf.spec.ts`:
- Launches headless Chromium to measure W3C Navigation Timing API metrics (`ttfb`, `domContentLoaded`, `loadEventEnd`, `firstContentfulPaint`).
- Intercepts and tallies total network requests and byte payloads.
- Reads `performance.memory` to measure JavaScript heap allocation during view transitions.

### 5.3 Automated Native Performance Runner
A standalone Node.js benchmark runner (`src/__tests__/performanceBenchmark.ts`) was authored and executed to produce deterministic measurements directly inside the development runtime without requiring external binaries.

---

## 6. Engineering Performance Acceptance Targets

The following provisional engineering targets define the pass/fail threshold for KiranaReorderAgent production deployment:

1. **Routine Read APIs (`/api/health/*`, `/api/supplier-intelligence/status`):**
   - **p50:** < 50 ms
   - **p95:** < 1,000 ms
   - **Throughput:** $\ge 500$ RPS
2. **Complex Inventory / Analytical Compute (1,000 Items):**
   - **Inventory Hydration & Rendering:** < 200 ms
   - **Reorder Recommendation ADS Engine:** < 1,000 ms (Acceptance target: p95 < 2,000 ms)
3. **Critical Transactional APIs (POS Checkout, PO Approval, GRN):**
   - **End-to-End Latency:** p95 < 1,500 ms
4. **Reliability & Data Integrity:**
   - **Error Rate:** < 1.0% under peak load
   - **Duplicate Invoices / POs:** 0 (Strict idempotency enforcement)
   - **Stock Inconsistency / Oversell:** 0
   - **Cross-Shop Data Leakage:** 0 (Total multi-tenant isolation)
