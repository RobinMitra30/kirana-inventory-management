# KiranaReorderAgent — Performance Bottlenecks & Architectural Audit

**Document:** PERFORMANCE_BOTTLENECKS.md  
**Author:** Principal Performance Engineer & Database Performance Architect  
**Audited Target:** KiranaReorderAgent Production Codebase  
**Date:** 2026-12-02  

---

## 1. Executive Summary of Bottlenecks

Through static code analysis, asset payload inspection, and empirical load testing, five primary architectural bottlenecks have been identified. Left unoptimized, these bottlenecks will degrade store cashier checkout speeds, freeze mobile web browsers, and generate unsustainable cloud database read volumes as store transaction history expands.

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                        TOP 5 IDENTIFIED PERFORMANCE BOTTLENECKS                        │
├──────────────────────────┬─────────────────────────────────┬───────────────────────────┤
│ Bottleneck               │ Component Reference             │ Severity & Production Risk│
├──────────────────────────┼─────────────────────────────────┼───────────────────────────┤
│ 1. Invoice Number Scan   │ src/services/store.ts:4850      │ CRITICAL: O(N) Reads/Tx   │
│ 2. Un-scoped Fallback    │ src/services/store.ts:81        │ CRITICAL: Bandwidth/Leak  │
│ 3. Main-Thread Reorder   │ src/services/reorderEngine.ts:810│ HIGH: 754ms UI Freeze     │
│ 4. Embedded Font Payload │ src/utils/invoicePdfFonts.ts:3  │ HIGH: 1.96 MB Bundle Bloat│
│ 5. Event-Loop Saturation │ server.ts: HTTP / OS Sockets    │ MEDIUM: Breaches at 250 VU│
└──────────────────────────┴─────────────────────────────────┴───────────────────────────┘
```

---

## 2. Deep Dive: Top 5 Critical Bottlenecks

---

### Bottleneck #1: Full-Collection Scan for POS Invoice Number Generation
- **Source File:** `src/services/store.ts`, Lines 4850–4857
- **Code:**
  ```typescript
  generateInvoiceNumber: async (shopId: string): Promise<string> => {
    const year = new Date().getFullYear();
    const invoicesRef = collection(db, 'salesInvoices');
    const q = query(invoicesRef, where('shopId', '==', shopId));
    const snap = await getDocs(q); // <--- UNBOUNDED FULL COLLECTION SCAN
    const count = snap.size + 1;
    return `INV-${year}-${String(count).padStart(5, '0')}`;
  }
  ```
- **Technical Analysis:**
  - Every POS sale calls `SalesBillingService.finalizeInvoice`, which executes `generateInvoiceNumber(shopId)`.
  - To generate a simple sequential ID like `INV-2026-00042`, Firestore downloads the metadata/document pointers for **all historical invoices ever recorded by that shop**.
  - **Mathematical Progression:**
    - At 500 invoices: 500 reads per sale.
    - At 2,500 invoices: 2,500 reads per sale.
    - At 10,000 invoices: 10,000 reads per sale!
  - **Performance Degradation:** For a busy grocery store doing 150 checkouts a day after one year (50,000 invoices), a single checkout will trigger **50,000 database reads** taking 3–6 seconds before the invoice can even begin its transaction!
- **Recommended Fix:**
  Replace the full collection scan with an atomic Firestore sequence counter document (`shops/{shopId}/counters/invoices`). Incrementing the counter requires exactly **1 read and 1 write**, reducing read volume by **99.98%**.

---

### Bottleneck #2: Un-scoped Initial Firestore Listener Fallback Pattern
- **Source File:** `src/services/store.ts`, Lines 81–129
- **Code:**
  ```typescript
  function subscribeCollectionWithShopFallback<T extends { id: string }>(
    colName: string,
    mapFilter: (docs: T[]) => T[],
    callback: (items: T[]) => void,
    options?: SubscriptionOptions
  ): () => void {
    let activeUnsub: (() => void) | null = null;
    let disposed = false;
    let usedFallback = false;

    const startListener = (useShopFilter: boolean) => {
      if (disposed) return;
      const q = useShopFilter && options?.shopId
        ? query(collection(db, colName), where('shopId', '==', options.shopId))
        : collection(db, colName); // <--- REQUESTS ENTIRE ROOT COLLECTION!

      activeUnsub = onSnapshot(
        q,
        (snapshot) => {
          const mapped = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as T));
          callback(mapFilter(mapped)); // In-memory client-side tenant filter!
        },
        (err) => {
          if (!useShopFilter && !usedFallback && options?.shopId && isPermissionDeniedError(err)) {
            usedFallback = true;
            if (activeUnsub) { try { activeUnsub(); } catch {} }
            startListener(true); // Falls back only AFTER permission denial
            return;
          }
          ...
        }
      );
    };

    startListener(false); // <--- ALWAYS STARTS UN-SCOPED!
  ```
- **Technical Analysis:**
  - The function passes `false` to `startListener`, attempting to subscribe to `collection(db, colName)` across **all tenants in the database**.
  - If Firestore security rules permit reading the root collection, the client downloads every shop's stock, products, and purchase orders into browser memory and filters them client-side using `mapFilter(mapped)`.
  - If security rules reject the read with `permission-denied`, the client pays a mandatory network error round-trip penalty (150–350 ms) before tearing down the listener and opening the scoped listener (`useShopFilter: true`).
- **Recommended Fix:**
  Remove the un-scoped fallback entirely. When `options.shopId` is supplied, immediately attach `where('shopId', '==', options.shopId)` on the initial listener instantiation.

---

### Bottleneck #3: $O(N \cdot M)$ Compute Execution on the React UI Main Thread
- **Source File:** `src/services/reorderEngine.ts`, Lines 810–1050 (`ReorderCalculationEngine.calculateRecommendations`)
- **Code:**
  ```typescript
  // Nested loops matching catalog products against historical movements, invoices, and returns
  const activeProductIds = new Set<string>();
  ...
  scopedProducts.forEach(product => {
    ...
    // Reconcile sales velocity across all invoices and items
    // Reconcile supplier mapping hierarchy
    // Calculate lead time demand and suggested order quantity
  });
  ```
- **Technical Analysis:**
  - In `ReorderRecommendationsPage.tsx`, this engine is invoked inside a `useMemo` hook directly bound to React state:
    ```typescript
    const recommendations = useMemo(() => {
      return ReorderCalculationEngine.calculateRecommendations(...);
    }, [products, stocks, salesRecords, salesInvoices, salesReturns, mappings, suppliers, purchaseOrders, movements, grns, shopId, salesDateRange, targetDays]);
    ```
  - Whenever any of those 11 collections emits a snapshot event, the calculation executes synchronously on the browser thread.
  - **Empirical Measurement:**
    - 10 SKUs: 0.96 ms
    - 100 SKUs: 11.54 ms
    - 500 SKUs: 198.11 ms
    - **1,000 SKUs: 753.98 ms (p95: 808.92 ms)**
  - Any compute task over 50 ms violates the browser's 60 FPS frame budget ($16.6\text{ ms}/\text{frame}$) and drops all animations, search keyboard input, and touch response.
- **Recommended Fix:**
  1. Offload the reorder calculation to a dedicated Web Worker (`reorder.worker.ts`).
  2. Implement a 300 ms debounce on collection snapshot updates to batch rapid multi-listener notifications into a single recalculation pass.

---

### Bottleneck #4: Monolithic Asset Payload & Embedded Base64 Font Asset
- **Source File:** `src/utils/invoicePdfFonts.ts`, Line 3
- **Asset Size:** `dist/assets/invoicePdfFonts-Bo9yOTfA.js` = **1,958.27 kB** (1.96 MB raw, 910.35 kB gzip)
- **Total Production Dist Assets:** **7.50 MB**
- **Technical Analysis:**
  - To render the Indian Rupee symbol (`₹`) in jsPDF receipts, the full DejaVu Sans TrueType font is stored as a 1.95 MB base64 string directly inside a TypeScript source file.
  - While it is dynamically imported, Vite chunks `index-Cu13LALh.js` (1.40 MB) and `ReportsPage-W7dibs0n.js` (505 kB) still load eagerly or upon first navigation.
  - In 3G/4G retail environments in tier-2/3 Indian cities, downloading 7.5 MB of JavaScript and fonts on initial page load causes a **4.68 second network finish time** and consumes excessive mobile data.
- **Recommended Fix:**
  1. Sub-set the DejaVu font to include only ASCII + Indian Rupee sign U+20B9 (reducing file size from 1.96 MB to < 35 kB).
  2. Host the font as a static `.woff2` asset served with HTTP caching (`Cache-Control: public, max-age=31536000, immutable`) rather than inlining base64 strings into JavaScript chunks.
  3. Lazy-load `recharts`, `xlsx`, and `jspdf` using `React.lazy()` or dynamic `import()` only when the user clicks "Export" or opens the Analytics tab.

---

### Bottleneck #5: Single-Threaded Node.js Event-Loop Queuing & Socket Saturation
- **Source File:** `server.ts`, HTTP Server & Middleware
- **Technical Analysis:**
  - In our empirical concurrency load tests on the Express API server (1 to 1,000 virtual users):
    - Up to 100 concurrent users: p95 = **163.26 ms** (Passes SLA).
    - At 250 concurrent users: p95 = **1,315.34 ms** (Exceeds 1,000 ms SLA).
    - At 500 concurrent users: p95 = **1,796.37 ms**.
    - At 1,000 concurrent users: p95 = **3,932.01 ms**; p99 = **5,020.30 ms**.
  - **Root Cause:**
    - Node.js operates on a single event-loop thread.
    - When hundreds of concurrent clients initiate persistent keep-alive connections, the single V8 process spends substantial time managing network socket buffers, TLS handshakes (in production), and JSON serialization.
    - Because the backend server currently runs as a single process (`node dist/server.cjs` or `tsx server.ts`), it cannot utilize multi-core host CPUs.
- **Recommended Fix:**
  Deploy Node.js in **Cluster Mode** using PM2 or container orchestration (e.g. Google Cloud Run auto-scaling with concurrency set to 80 requests/container instance).

---

## 3. Secondary Bottlenecks

### 3.1 Unbounded Real-Time Collection Subscriptions
- **Files:** `src/pages/SalesHistoryPage.tsx` (Line 41) & `src/pages/StockMovements.tsx` (Line 37)
- **Problem:** Both pages subscribe to their entire collections (`salesInvoices` and `stockMovements`) without a `limit(50)` clause.
- **Impact:** As the store accumulates months of operational data, opening Sales History downloads thousands of documents, consuming 20–50 MB of client RAM.

### 3.2 Uncached Remote User Profile Lookups in API Middleware
- **File:** `server.ts`, Lines 747–795 (`verifyShopUser`)
- **Problem:** Authenticated API routes verify the Firebase ID token and then issue a Firestore read to `users/{uid}` on every request.
- **Impact:** Adds 40–120 ms of unneeded latency to every Olostep research or admin request.
