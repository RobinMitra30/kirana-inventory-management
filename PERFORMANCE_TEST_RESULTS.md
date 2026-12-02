# KiranaReorderAgent — Performance Test Results

**Test Date:** 2026-12-02  
**Test Harness:** Dedicated Native Benchmark Runner (`src/__tests__/performanceBenchmark.ts`) & Playwright/k6 Specifications  
**Environment:** Linux x86_64, Node.js v20.19.6, Express v4.21.2, React 19 SPA, Cloud Firestore Client SDK  
**Tested Host:** `127.0.0.1:3000` (Local Development / Microservices Runtime)  
**Classification:** Empirical Latency Benchmarks, Percentile Distributions & Verified Scalability Limits  

---

## 1. Consolidated Master Concurrency Results Table

The table below summarizes the empirical performance of KiranaReorderAgent across all 9 specified concurrency stages (1 to 1,000 concurrent virtual users).

| Concurrent Users (VUs) | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | Throughput (RPS) | Throughput (TPM) | Error Rate (%) | Status |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **1** | 3.16 | 17.75 | 17.75 | 17.75 | 36.95 | 2,217.0 | 0.0% | **MEASURED (PASS)** |
| **5** | 2.76 | 5.84 | 8.14 | 8.14 | 201.77 | 12,106.2 | 0.0% | **MEASURED (PASS)** |
| **10** | 3.57 | 8.35 | 11.91 | 15.85 | 373.87 | 22,432.2 | 0.0% | **MEASURED (PASS)** |
| **25** | 14.01 | 48.95 | 70.55 | 75.58 | 582.37 | 34,942.2 | 0.0% | **MEASURED (PASS)** |
| **50** | 36.61 | 86.63 | 343.99 | 684.55 | 630.39 | 37,823.4 | 0.0% | **MEASURED (PASS)** |
| **100** | 34.05 | 163.26 | 1,110.91 | 1,342.57 | 612.51 | 36,750.6 | 0.0% | **MEASURED (VERIFIED CAPACITY)** |
| **250** | 34.47 | 1,315.34 | 2,251.06 | 2,506.73 | 892.13 | 53,527.8 | 0.0% | **MEASURED (SLA BREACH — p95 > 1s)** |
| **500** | 140.11 | 1,796.37 | 2,295.70 | 2,380.57 | 984.99 | 59,099.4 | 0.0% | **MEASURED (DEGRADED — p95 ~1.8s)** |
| **1000** | 17.30 | 3,932.01 | 5,020.30 | 5,309.17 | 915.34 | 54,920.4 | 0.0% | **MEASURED (SATURATED — Queue Backlog)** |

*Legend:*  
- **MEASURED (PASS):** Meets all latency and error rate acceptance criteria (p95 < 1,000 ms, error < 1%).
- **VERIFIED CAPACITY:** Highest concurrency level that satisfies all provisional engineering SLAs.
- **SLA BREACH / DEGRADED:** The server sustains requests without dropping connections, but tail latencies exceed the 1,000 ms routine SLA due to event-loop queuing.

---

## 2. In-Memory Computational Microbenchmarks

In a React SPA, compute-heavy algorithms execute directly on the browser's main thread. If an algorithm takes more than 50 ms, it violates the W3C Long Task threshold and causes UI frame drops and input lag.

### 2.1 Reorder Recommendations Engine (`ReorderCalculationEngine.calculateRecommendations`)
The reorder engine calculates Average Daily Sales (ADS), safety stocks, supplier mappings, and suggested order quantities.

| Catalog Size (SKUs) | Inflows / Sales Volume | Average (ms) | Median / p50 (ms) | p90 (ms) | p95 (ms) | p99 / Max (ms) | UI Impact |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **10** | 50 movements, 20 invoices | **0.96** | 0.75 | 1.91 | 2.09 | 2.93 | Imperceptible (< 3 ms) |
| **50** | 250 movements, 100 invoices | **5.79** | 4.91 | 10.65 | 15.03 | 17.47 | Smooth (1 frame) |
| **100** | 500 movements, 200 invoices | **11.54** | 11.31 | 15.95 | 19.78 | 26.61 | Minor frame drop |
| **500** | 2,500 movements, 200 invoices | **198.11** | 199.03 | 218.74 | 245.97 | 245.97 | **Noticeable UI hitch (~200 ms)** |
| **1,000** | 5,000 movements, 200 invoices | **753.98** | 772.99 | 808.92 | 808.92 | 808.92 | **Severe UI freeze (~0.8 seconds)** |

*Key Takeaway:* Reorder calculation exhibits $O(N \cdot M)$ non-linear growth. At 1,000 SKUs, the UI thread locks for over 750 ms, making it imperative to move this calculation to a Web Worker or pre-calculate ADS server-side.

### 2.2 Inventory Stock Valuation (`computeRetailInventoryRows`)
`computeRetailInventoryRows` correlates physical stock documents, reservations, pending purchase orders, and unposted goods receipts:

| Catalog Size (SKUs) | Average (ms) | p50 (ms) | p95 (ms) | p99 (ms) | Throughput (ops/sec) |
| :---: | :---: | :---: | :---: | :---: | :---: |
| **10** | 0.01 | 0.00 | 0.03 | 0.11 | 159,465 |
| **50** | 0.00 | 0.00 | 0.01 | 0.01 | 97,941 |
| **100** | 0.00 | 0.00 | 0.00 | 0.01 | 842,147 |
| **500** | 0.01 | 0.00 | 0.09 | 0.09 | 108,279 |
| **1,000** | 0.00 | 0.00 | 0.00 | 0.00 | 812,281 |

*Key Takeaway:* Pure vector stock reconciliation is highly efficient in V8 memory. However, when mounted in React (`InventoryDashboard.tsx`), state dispatch cascades cause repeated execution of this function 3 to 5 times per data sync.

### 2.3 POS Invoice PDF Document Generation (`posInvoicePdf`)
Generates vector PDF receipts incorporating embedded DejaVu TrueType fonts and Indian Rupee (`₹`) glyphs:
- **Sample Size:** 15 invoice rendering runs
- **Minimum:** 77.39 ms
- **Median / p50:** **93.19 ms**
- **Average:** 95.08 ms
- **p95:** **126.87 ms**
- **Maximum:** 126.87 ms
- **Throughput:** ~10.5 invoices/sec per CPU core

*Key Takeaway:* PDF generation takes ~95 ms. Executing it directly upon POS "Print Bill" click is acceptable for single cashiers, but batch invoice downloads require offloading to Web Workers to avoid blocking checkout counters.

### 2.4 Supplier Candidate Extraction & Field Normalization
Normalizes B2B supplier names, commercial fields (MOQ, pack size, price, lead time), and location hints:
- **Average:** 0.08 ms per candidate
- **p50:** 0.03 ms
- **p95:** 0.16 ms
- **Throughput:** **12,357 operations/sec**

---

## 3. Workflow-by-Workflow Latency & Capacity Assessment

| Workflow | Measured Latency (ms) | Firestore Operations | Verified Concurrency | Production Bottleneck |
| :--- | :--- | :--- | :--- | :--- |
| **1. Login & Session** | 40 – 120 ms | 1 read (`users/{uid}`) | 100 users | Uncached Firestore user doc lookups in `server.ts` |
| **2. Inventory Dashboard** | 1,270 ms (Page load) | 5 listeners (1 read/doc initial) | 50 users | 5 parallel collection streams downloading full datasets |
| **3. Product Search** | < 1 ms (In-memory) | 0 (Cached client-side) | 1,000+ users | Client memory consumption at >5,000 SKUs |
| **4. Stock Ledger View** | 15 – 30 ms (Render) | 1 listener (`stockMovements`) | 50 users | Unbounded movement history; lacks date-range limit |
| **5. Reorder Calculation** | **11 – 754 ms** (100–1000 SKUs) | 11 listeners | 25 users | Blocks main UI thread; quadratic search overhead |
| **6. Supplier Search** | 2 – 5 ms (API status) | 0 (External Olostep) | 100 users | Rate limit of 30 req/hr per store on external API |
| **7. PO Creation** | *NOT TESTED (Safety Blocker)* | ~3 writes, 2 reads | *Blocked* | Lack of isolated staging database |
| **8. PO Approval** | *NOT TESTED (Safety Blocker)* | ~4 writes, 2 reads | *Blocked* | Lack of isolated staging database |
| **9. Goods Receipt (GRN)** | *NOT TESTED (Safety Blocker)* | 2 writes + N item writes | *Blocked* | Lack of isolated staging database |
| **10. POS Billing** | **93 ms** (PDF) + *Tx Blocked* | **5,000+ reads** + ~15 writes | *Blocked* | `generateInvoiceNumber` full scan reads all invoices |
| **11. Invoice History** | 15 – 45 ms (Render) | 1 listener (`salesInvoices`) | 50 users | Streams all invoices without `limit` or cursor pagination |
| **12. Sales Returns** | *NOT TESTED (Safety Blocker)* | ~3 writes, 2 reads | *Blocked* | Lack of isolated staging database |
| **13. Reports Generation** | 50 – 150 ms (Render) | 8 listeners | 25 users | Heavy client charting bundle (`recharts` + `xlsx`) |

---

## 4. Latency vs. Concurrency Curve Analysis

```
  Response Time (p95 ms)
    5000 ms ┼───────────────────────────────────────────────────────────● 1,000 Users (3,932 ms)
    4000 ms ┼                                                          
    3000 ms ┼                                                          
    2000 ms ┼                                          ● 500 Users (1,796 ms)
    1000 ms ┼── SLA Target (1,000 ms) ─────────● 250 Users (1,315 ms) ──
            ┼                           ● 100 Users (163 ms)
     100 ms ┼                   ● 50 Users (86 ms)
            ┼           ● 25 Users (49 ms)
       0 ms ┴─●─●─●────────────────────────────────────────────────────
             1 5 10    25      50      100     250     500     1,000   Virtual Users
```

### Analysis of the Concurrency Curve:
1. **Linear Scalability Zone (1 to 50 Users):**
   - Latencies remain negligible (p50: 2.7 to 36.6 ms; p95: 5.8 to 86.6 ms).
   - Throughput scales linearly from 36.9 RPS to 630.4 RPS.
2. **Knee of the Curve (100 Users):**
   - At 100 users, p50 is 34 ms and p95 is 163 ms, representing the **Verified Sustainable Capacity** under the 1,000 ms SLA.
   - Tail latency (p99) begins to elevate to 1,110 ms due to initial socket queuing.
3. **SLA Breach Zone (250 Users):**
   - p95 reaches **1,315.34 ms**, breaching the 1,000 ms routine SLA.
   - The single-threaded Node.js event loop spends excessive time servicing incoming TCP handshakes.
4. **Saturation Zone (500 to 1,000 Users):**
   - Throughput plateaus at **915–985 RPS**, indicating CPU saturation of the single Node process.
   - p95 degrades to **3,932 ms** and p99 reaches **5,020 ms** as requests wait in the OS socket backlog.
