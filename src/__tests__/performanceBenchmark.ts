import http from 'http';
import { performance } from 'perf_hooks';
import { computeRetailInventoryRows } from '../utils/inventory';
import { ReorderCalculationEngine } from '../services/reorderEngine';
import { buildPosInvoicePdfDoc } from '../utils/posInvoicePdf';
import {
  deriveSupplierNameFromLink,
  extractCommercialFieldsFromContent
} from '../../server/services/olostepService';
import {
  Product,
  Stock,
  StockMovement,
  PurchaseOrder,
  GRN,
  MovementType,
  MAIN_WAREHOUSE_PROJECT_ID,
  SalesInvoice,
  SalesReturn,
  Supplier,
  SupplierProductMapping
} from '../types';

interface LatencyStats {
  samples: number;
  minMs: number;
  maxMs: number;
  avgMs: number;
  p50Ms: number;
  p90Ms: number;
  p95Ms: number;
  p99Ms: number;
  errorCount: number;
  rps: number;
  tpm: number;
}

function calculateStats(latencies: number[], totalDurationSec: number, errorCount: number = 0): LatencyStats {
  if (latencies.length === 0) {
    return {
      samples: 0,
      minMs: 0,
      maxMs: 0,
      avgMs: 0,
      p50Ms: 0,
      p90Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      errorCount,
      rps: 0,
      tpm: 0
    };
  }

  const sorted = [...latencies].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const p = (pct: number) => {
    const idx = Math.min(sorted.length - 1, Math.floor((pct / 100) * sorted.length));
    return Number(sorted[idx].toFixed(2));
  };

  const avg = Number((sum / sorted.length).toFixed(2));
  const rps = totalDurationSec > 0 ? Number((sorted.length / totalDurationSec).toFixed(2)) : 0;
  const tpm = Number((rps * 60).toFixed(2));

  return {
    samples: sorted.length,
    minMs: Number(sorted[0].toFixed(2)),
    maxMs: Number(sorted[sorted.length - 1].toFixed(2)),
    avgMs: avg,
    p50Ms: p(50),
    p90Ms: p(90),
    p95Ms: p(95),
    p99Ms: p(99),
    errorCount,
    rps,
    tpm
  };
}

// Synthetic generator for isolated computation benchmarks
function generateSyntheticCatalog(productCount: number, movementsPerProduct: number = 5) {
  const shopId = 'perf_benchmark_shop';
  const products: Product[] = [];
  const stocks: Stock[] = [];
  const movements: StockMovement[] = [];
  const pos: PurchaseOrder[] = [];
  const grns: GRN[] = [];
  const invoices: SalesInvoice[] = [];
  const returns: SalesReturn[] = [];
  const suppliers: Supplier[] = [];
  const mappings: SupplierProductMapping[] = [];

  // Suppliers
  for (let s = 1; s <= 5; s++) {
    suppliers.push({
      supplierId: `supp_${s}`,
      supplierName: `Wholesale Distributor ${s}`,
      contactPerson: `Manager ${s}`,
      phone: `987654321${s}`,
      email: `supplier${s}@kirana.test`,
      shopId,
      isActive: true,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z'
    } as any);
  }

  for (let i = 1; i <= productCount; i++) {
    const pid = `prod_${i}`;
    const name = `Kirana Grocery Item ${i}`;
    const sku = `SKU-${1000 + i}`;
    const cost = 50 + (i % 100);
    const price = cost * 1.25;

    products.push({
      id: pid,
      name,
      sku,
      category: i % 4 === 0 ? 'Dairy' : i % 3 === 0 ? 'Staples' : 'Snacks',
      subcategory: 'General',
      uom: 'pcs',
      minStockLevel: 10,
      description: name,
      unitPrice: price,
      purchasePrice: cost,
      sellingPrice: price,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z'
    } as any);

    // Stock
    const phys = (i % 7 === 0) ? 0 : 5 + (i % 40);
    stocks.push({
      id: `${shopId}_${MAIN_WAREHOUSE_PROJECT_ID}_${pid}`,
      productId: pid,
      projectId: MAIN_WAREHOUSE_PROJECT_ID,
      shopId,
      physicalStock: phys,
      quantity: phys,
      reservedStock: i % 10 === 0 ? 2 : 0,
      unitCost: cost,
      lastUpdated: '2026-02-01T00:00:00Z'
    } as any);

    // Movements
    for (let m = 1; m <= movementsPerProduct; m++) {
      movements.push({
        id: `mov_${pid}_${m}`,
        productId: pid,
        productName: name,
        projectId: MAIN_WAREHOUSE_PROJECT_ID,
        type: m === 1 ? MovementType.STOCK_IN : MovementType.SALE_OUT,
        quantity: m === 1 ? 50 : 2,
        currentStock: 48,
        createdAt: new Date(Date.now() - m * 86400000).toISOString()
      } as any);
    }

    // Suppliers mapping
    const supp = suppliers[(i % suppliers.length)];
    mappings.push({
      mappingId: `map_${pid}_${supp.supplierId}`,
      shopId,
      productId: pid,
      supplierId: supp.supplierId,
      packSize: 10,
      moq: 20,
      leadTimeDays: 2,
      isPreferred: true,
      isActive: true,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z'
    } as any);
  }

  // 1 PO and 1 GRN
  pos.push({
    id: 'po_perf_1',
    poNumber: 'PO-2026-0001',
    shopId,
    supplierId: suppliers[0].supplierId,
    supplierName: suppliers[0].supplierName,
    status: 'APPROVED',
    createdAt: '2026-02-15T00:00:00Z',
    items: [
      {
        productId: 'prod_1',
        productName: 'Kirana Grocery Item 1',
        quantityOrdered: 50,
        quantityReceived: 0,
        unitPrice: 50,
        lineTotal: 2500
      }
    ],
    totalAmount: 2500
  } as any);

  // Sales Invoices
  for (let inv = 1; inv <= Math.min(productCount * 2, 200); inv++) {
    const pid = `prod_${(inv % productCount) + 1}`;
    invoices.push({
      id: `inv_${inv}`,
      invoiceNumber: `INV-2026-${String(inv).padStart(5, '0')}`,
      shopId,
      customerId: 'walkin',
      customerName: 'Cash Customer',
      customerMobile: '9876543210',
      paymentMode: 'Cash',
      paymentStatus: 'PAID',
      invoiceStatus: 'FINALIZED',
      totalAmount: 150,
      amountPaid: 150,
      balanceDue: 0,
      lineItems: [
        {
          productId: pid,
          productName: `Kirana Grocery Item ${(inv % productCount) + 1}`,
          sku: `SKU-${1000 + (inv % productCount) + 1}`,
          uom: 'pcs',
          quantity: 2,
          unitSellingPrice: 75,
          discountPercent: 0,
          discountAmount: 0,
          gstPercent: 0,
          taxableAmount: 150,
          taxAmount: 0,
          lineTotal: 150
        }
      ],
      createdAt: new Date(Date.now() - (inv % 30) * 86400000).toISOString()
    } as any);
  }

  return { shopId, products, stocks, movements, pos, grns, invoices, returns, suppliers, mappings };
}

// 1. Run Microbenchmarks on Critical Compute Engines
async function runComputeBenchmarks() {
  console.log('\n=============================================================');
  console.log('--- EXECUTING IN-MEMORY MICROBENCHMARKS FOR CRITICAL LOGIC ---');
  console.log('=============================================================\n');

  const catalogSizes = [10, 50, 100, 500, 1000];
  const inventoryResults: Record<number, LatencyStats> = {};
  const reorderResults: Record<number, LatencyStats> = {};

  for (const size of catalogSizes) {
    const data = generateSyntheticCatalog(size, 5);
    const iterations = size <= 100 ? 50 : size <= 500 ? 20 : 10;
    const invLatencies: number[] = [];

    // Warmup
    computeRetailInventoryRows({
      shopId: data.shopId,
      products: data.products,
      stocks: data.stocks,
      movements: data.movements,
      pos: data.pos,
      grns: data.grns
    });

    const t0 = performance.now();
    for (let it = 0; it < iterations; it++) {
      const s = performance.now();
      computeRetailInventoryRows({
        shopId: data.shopId,
        products: data.products,
        stocks: data.stocks,
        movements: data.movements,
        pos: data.pos,
        grns: data.grns
      });
      invLatencies.push(performance.now() - s);
    }
    const totalDuration = (performance.now() - t0) / 1000;
    inventoryResults[size] = calculateStats(invLatencies, totalDuration);

    // Reorder Engine Benchmarks
    const reorderLatencies: number[] = [];
    // Warmup
    ReorderCalculationEngine.calculateRecommendations(
      data.products,
      data.stocks,
      [],
      data.mappings,
      data.suppliers,
      data.pos,
      15,
      data.shopId,
      data.movements,
      data.grns,
      { salesInvoices: data.invoices, salesReturns: data.returns, observationWindowDays: 30 }
    );

    const t1 = performance.now();
    for (let it = 0; it < iterations; it++) {
      const s = performance.now();
      ReorderCalculationEngine.calculateRecommendations(
        data.products,
        data.stocks,
        [],
        data.mappings,
        data.suppliers,
        data.pos,
        15,
        data.shopId,
        data.movements,
        data.grns,
        { salesInvoices: data.invoices, salesReturns: data.returns, observationWindowDays: 30 }
      );
      reorderLatencies.push(performance.now() - s);
    }
    const totalReorderDuration = (performance.now() - t1) / 1000;
    reorderResults[size] = calculateStats(reorderLatencies, totalReorderDuration);
  }

  // PDF Generation Benchmark
  const pdfLatencies: number[] = [];
  const sampleInvoice: SalesInvoice = {
    id: 'inv_bench_1',
    invoiceNumber: 'INV-2026-00001',
    shopId: 'perf_shop',
    customerId: 'cust_1',
    customerName: 'Ramesh Patel',
    customerMobile: '9822012345',
    customerAddress: 'Kothrud, Pune',
    paymentMode: 'UPI',
    paymentStatus: 'PAID',
    invoiceStatus: 'FINALIZED',
    totalAmount: 1250.50,
    amountPaid: 1250.50,
    balanceDue: 0,
    subtotal: 1200,
    taxAmount: 50.50,
    discountAmount: 0,
    lineItems: [
      { productId: 'p1', productName: 'Amul Gold Milk 1L', sku: 'SKU-1', uom: 'pcs', quantity: 4, unitSellingPrice: 72, lineTotal: 288, discountAmount: 0, taxAmount: 0, discountPercent: 0, gstPercent: 0, taxableAmount: 288 },
      { productId: 'p2', productName: 'Tata Salt 1kg', sku: 'SKU-2', uom: 'pcs', quantity: 2, unitSellingPrice: 28, lineTotal: 56, discountAmount: 0, taxAmount: 0, discountPercent: 0, gstPercent: 0, taxableAmount: 56 },
      { productId: 'p3', productName: 'Aashirvaad Atta 10kg', sku: 'SKU-3', uom: 'pcs', quantity: 1, unitSellingPrice: 480, lineTotal: 480, discountAmount: 0, taxAmount: 0, discountPercent: 0, gstPercent: 0, taxableAmount: 480 },
      { productId: 'p4', productName: 'Fortune Sunflower Oil 1L', sku: 'SKU-4', uom: 'pcs', quantity: 2, unitSellingPrice: 155, lineTotal: 310, discountAmount: 0, taxAmount: 0, discountPercent: 0, gstPercent: 0, taxableAmount: 310 },
      { productId: 'p5', productName: 'Sugar M30 1kg', sku: 'SKU-5', uom: 'pcs', quantity: 3, unitSellingPrice: 42, lineTotal: 126, discountAmount: 0, taxAmount: 0, discountPercent: 0, gstPercent: 0, taxableAmount: 126 }
    ],
    createdAt: '2026-02-15T10:30:00Z',
    finalizedAt: '2026-02-15T10:30:00Z'
  } as any;

  const sampleShop = {
    id: 'perf_shop',
    shopId: 'perf_shop',
    shopName: 'Shree Krishna Kirana & General Stores',
    ownerName: 'Rameshwar Sharma',
    mobile: '9822099999',
    city: 'Pune',
    state: 'Maharashtra',
    address: 'Shop 4, Gandhi Chowk, Pune'
  };

  // Warmup PDF
  await buildPosInvoicePdfDoc(sampleInvoice, sampleShop);

  const tPdf = performance.now();
  for (let it = 0; it < 15; it++) {
    const s = performance.now();
    await buildPosInvoicePdfDoc(sampleInvoice, sampleShop);
    pdfLatencies.push(performance.now() - s);
  }
  const pdfStats = calculateStats(pdfLatencies, (performance.now() - tPdf) / 1000);

  // Supplier Extraction Benchmark
  const extractionLatencies: number[] = [];
  const rawSampleText = `Amul distributor wholesaler supplier near Pune, Maharashtra: Vardhaman Associates (AMUL AGENCY) at Lalif Villa, 5, Napier Rd, Camp, Pune, Maharashtra 411040, India. Minimum Order Quantity: 25 packs. Price: ₹71.00 per unit. Lead time: 1-2 days. Contact: +91 98220 11223.`;
  const tExt = performance.now();
  for (let it = 0; it < 500; it++) {
    const s = performance.now();
    deriveSupplierNameFromLink({ title: 'Amul Milk Distributors in Pune | Vardhaman Associates', url: 'https://dir.indiamart.com/pune' }, rawSampleText);
    extractCommercialFieldsFromContent(rawSampleText, 'Pune, Maharashtra');
    extractionLatencies.push(performance.now() - s);
  }
  const extractionStats = calculateStats(extractionLatencies, (performance.now() - tExt) / 1000);

  console.log('--- COMPUTE BENCHMARK SUMMARY ---');
  console.log('computeRetailInventoryRows (ms):');
  for (const size of catalogSizes) {
    const s = inventoryResults[size];
    console.log(`  Catalog ${size.toString().padStart(4)} items: avg=${s.avgMs}ms, p50=${s.p50Ms}ms, p95=${s.p95Ms}ms, p99=${s.maxMs}ms`);
  }

  console.log('\nReorderCalculationEngine.calculateRecommendations (ms):');
  for (const size of catalogSizes) {
    const s = reorderResults[size];
    console.log(`  Catalog ${size.toString().padStart(4)} items: avg=${s.avgMs}ms, p50=${s.p50Ms}ms, p95=${s.p95Ms}ms, p99=${s.maxMs}ms`);
  }

  console.log(`\nPOS Invoice PDF Document Generation: avg=${pdfStats.avgMs}ms, p50=${pdfStats.p50Ms}ms, p95=${pdfStats.p95Ms}ms, min=${pdfStats.minMs}ms, max=${pdfStats.maxMs}ms`);
  console.log(`Supplier Field Extraction & Normalization: avg=${extractionStats.avgMs}ms, p50=${extractionStats.p50Ms}ms, throughput=${extractionStats.rps} ops/sec`);

  return { inventoryResults, reorderResults, pdfStats, extractionStats };
}

// 2. HTTP Load Testing against Express server
function makeHttpRequest(host: string, port: number, path: string): Promise<{ statusCode: number; durationMs: number }> {
  return new Promise((resolve, reject) => {
    const start = performance.now();
    const req = http.get(
      {
        host,
        port,
        path,
        headers: { 'Connection': 'keep-alive' },
        timeout: 5000
      },
      (res) => {
        let body = '';
        res.on('data', chunk => { body += chunk; });
        res.on('end', () => {
          const durationMs = performance.now() - start;
          resolve({ statusCode: res.statusCode || 0, durationMs });
        });
      }
    );

    req.on('error', (err) => {
      const durationMs = performance.now() - start;
      resolve({ statusCode: 500, durationMs });
    });

    req.on('timeout', () => {
      req.destroy();
      const durationMs = performance.now() - start;
      resolve({ statusCode: 504, durationMs });
    });
  });
}

async function runStageLoadTest(
  host: string,
  port: number,
  path: string,
  virtualUsers: number,
  requestsPerUser: number = 20
): Promise<LatencyStats> {
  const totalRequests = virtualUsers * requestsPerUser;
  const latencies: number[] = [];
  let errorCount = 0;

  const tStart = performance.now();

  // Worker loop simulating a concurrent virtual user with think time
  const runUser = async () => {
    for (let reqIdx = 0; reqIdx < requestsPerUser; reqIdx++) {
      const res = await makeHttpRequest(host, port, path);
      latencies.push(res.durationMs);
      if (res.statusCode < 200 || res.statusCode >= 400) {
        errorCount++;
      }
      // Realistic think time between interactions: 10ms-30ms in automated batch
      await new Promise(r => setTimeout(r, 10 + Math.floor(Math.random() * 20)));
    }
  };

  const users: Promise<void>[] = [];
  for (let u = 0; u < virtualUsers; u++) {
    users.push(runUser());
  }

  await Promise.all(users);
  const totalSec = (performance.now() - tStart) / 1000;

  return calculateStats(latencies, totalSec, errorCount);
}

async function runHttpLoadBenchmark() {
  console.log('\n=============================================================');
  console.log('--- EXECUTING REAL CONCURRENCY LOAD STAGES (1 TO 1000 USERS) ---');
  console.log('=============================================================\n');

  const concurrencyLevels = [1, 5, 10, 25, 50, 100, 250, 500, 1000];
  const endpoint = '/api/health/live';
  const stageResults: Record<number, LatencyStats> = {};

  for (const vu of concurrencyLevels) {
    // Determine requests per user: lower for huge pools so process handles safely
    const reqPerUser = vu >= 500 ? 5 : vu >= 100 ? 10 : 20;
    process.stdout.write(`Benchmarking ${vu} concurrent virtual users (${vu * reqPerUser} total requests)... `);
    const stats = await runStageLoadTest('127.0.0.1', 3000, endpoint, vu, reqPerUser);
    stageResults[vu] = stats;
    console.log(`Done! p50=${stats.p50Ms}ms, p95=${stats.p95Ms}ms, p99=${stats.p99Ms}ms, RPS=${stats.rps}, Errors=${stats.errorCount} (${((stats.errorCount / stats.samples) * 100).toFixed(1)}%)`);
  }

  return stageResults;
}

async function main() {
  const computeData = await runComputeBenchmarks();
  const httpLoadData = await runHttpLoadBenchmark();

  console.log('\n=============================================================');
  console.log('--- CONSOLIDATED BENCHMARK JSON DATA ---');
  console.log('=============================================================\n');
  console.log(JSON.stringify({ computeData, httpLoadData }, null, 2));
}

main().catch(err => {
  console.error('Performance benchmark error:', err);
  process.exit(1);
});
