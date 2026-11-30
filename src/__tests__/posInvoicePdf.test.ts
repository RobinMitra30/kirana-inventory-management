/**
 * POS Invoice PDF Generation & Binary Layout Verification Suite
 * Generates all 10 required invoice scenarios using buildPosInvoicePdfDoc,
 * parses the resulting PDF binary streams via pdfjs-dist, and verifies:
 * - Crisp Indian Rupee symbol (U+20B9 ₹) with zero WinAnsi corruption or character spacing
 * - Exact financial/tax parity with source SalesInvoice transactions
 * - Right-aligned numeric columns & wrapped long product names with no overlap/clipping
 * - Automatic multi-page breaks & repeated table headers
 * - Conditional shop GSTIN and Terms & Conditions
 */

import { strict as assert } from 'assert';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { SalesInvoice, SalesInvoiceLineItem } from '../types';
import { buildPosInvoicePdfDoc, formatInvoiceCurrency, ShopInvoiceConfig } from '../utils/posInvoicePdf';

interface ExtractedRun {
  page: number;
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface ParsedPdf {
  numPages: number;
  fullText: string;
  pagesText: string[];
  runs: ExtractedRun[];
  pageWidthPt: number;
  pageHeightPt: number;
}

async function parsePdfBytes(bytes: Uint8Array): Promise<ParsedPdf> {
  const loadingTask = pdfjsLib.getDocument({ data: bytes, verbosity: 0 });
  const pdf = await loadingTask.promise;
  const pagesText: string[] = [];
  const runs: ExtractedRun[] = [];
  let pageWidthPt = 0;
  let pageHeightPt = 0;

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    pageWidthPt = vp.width;
    pageHeightPt = vp.height;

    const tc = await page.getTextContent();
    const pageStrings: string[] = [];
    for (const item of tc.items as any[]) {
      const str = String(item.str || '');
      if (str.trim().length > 0) {
        pageStrings.push(str);
        runs.push({
          page: p,
          str,
          x: item.transform[4],
          y: item.transform[5],
          width: item.width,
          height: item.height || Math.abs(item.transform[3]) || 8
        });
      }
    }
    pagesText.push(pageStrings.join(' | '));
  }

  return {
    numPages: pdf.numPages,
    fullText: pagesText.join('\n'),
    pagesText,
    runs,
    pageWidthPt,
    pageHeightPt
  };
}

function assertCleanCurrencyAndNoOverlap(parsed: ParsedPdf, label: string) {
  // 1. Verify A4 portrait dimensions (210mm x 297mm = ~595.28 x 841.89 pt)
  assert.ok(Math.abs(parsed.pageWidthPt - 595.28) < 2, `${label}: expected A4 width, got ${parsed.pageWidthPt}`);
  assert.ok(Math.abs(parsed.pageHeightPt - 841.89) < 2, `${label}: expected A4 height, got ${parsed.pageHeightPt}`);

  // 2. Verify Rupee symbol exists cleanly and NO WinAnsi superscript-1 corruption or spaced-out digits exist
  assert.ok(parsed.fullText.includes('₹'), `${label}: expected ₹ symbol in PDF text`);
  assert.equal(/¹\s*\d/.test(parsed.fullText), false, `${label}: found corrupted superscript-1 currency artifact`);
  assert.equal(/₹\s+\d/.test(parsed.fullText), false, `${label}: found unwanted space after ₹`);
  assert.equal(/\d\s+\d\s+\./.test(parsed.fullText), false, `${label}: found spaced-out digits before decimal`);

  // 3. Check margins and horizontal non-overlap within each page/baseline
  const runsByPage = new Map<number, ExtractedRun[]>();
  for (const r of parsed.runs) {
    assert.ok(r.x >= 30, `${label}: text "${r.str}" clipped past left margin (x=${r.x.toFixed(1)})`);
    assert.ok(
      r.x + r.width <= parsed.pageWidthPt - 30,
      `${label}: text "${r.str}" clipped past right margin (x+w=${(r.x + r.width).toFixed(1)})`
    );
    if (!runsByPage.has(r.page)) runsByPage.set(r.page, []);
    runsByPage.get(r.page)!.push(r);
  }

  for (const [pageNum, pageRuns] of runsByPage.entries()) {
    const sorted = [...pageRuns].sort((a, b) => b.y - a.y || a.x - b.x);
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const a = sorted[i];
        const b = sorted[j];
        if (Math.abs(a.y - b.y) > 2.0) break;
        const aRight = a.x + a.width;
        const bRight = b.x + b.width;
        const xOverlap = Math.min(aRight, bRight) - Math.max(a.x, b.x);
        if (xOverlap > 1.5) {
          assert.fail(
            `${label} Page ${pageNum}: overlapping text "${a.str}" (x=${a.x.toFixed(1)}..${aRight.toFixed(1)}) and "${b.str}" (x=${b.x.toFixed(1)}..${bRight.toFixed(1)}) at y=${a.y.toFixed(1)}`
          );
        }
      }
    }
  }
}

function makeLineItem(overrides: Partial<SalesInvoiceLineItem>): SalesInvoiceLineItem {
  const qty = overrides.quantity ?? 1;
  const price = overrides.unitSellingPrice ?? 100;
  const discPct = overrides.discountPercent ?? 0;
  const discAmt = overrides.discountAmount ?? Number(((qty * price * discPct) / 100).toFixed(2));
  const taxable = overrides.taxableAmount ?? Number((qty * price - discAmt).toFixed(2));
  const gstPct = overrides.gstPercent ?? 0;
  const taxAmt = overrides.taxAmount ?? Number(((taxable * gstPct) / 100).toFixed(2));
  const lineTotal = overrides.lineTotal ?? Number((taxable + taxAmt).toFixed(2));

  return {
    productId: 'prod_1',
    productName: 'Sample Grocery Item',
    sku: 'SKU-101',
    uom: 'unit',
    quantity: qty,
    unitSellingPrice: price,
    discountPercent: discPct,
    discountAmount: discAmt,
    gstPercent: gstPct,
    taxableAmount: taxable,
    taxAmount: taxAmt,
    lineTotal,
    ...overrides
  };
}

function makeInvoice(
  items: SalesInvoiceLineItem[],
  overrides: Partial<SalesInvoice> = {}
): SalesInvoice {
  const subtotal = overrides.subtotal ?? items.reduce((s, i) => s + i.quantity * i.unitSellingPrice, 0);
  const totalDiscount = overrides.totalDiscount ?? items.reduce((s, i) => s + i.discountAmount, 0);
  const taxableAmount = overrides.taxableAmount ?? items.reduce((s, i) => s + i.taxableAmount, 0);
  const totalTax = overrides.totalTax ?? items.reduce((s, i) => s + i.taxAmount, 0);
  const cgstAmount = overrides.cgstAmount ?? Number((totalTax / 2).toFixed(2));
  const sgstAmount = overrides.sgstAmount ?? Number((totalTax / 2).toFixed(2));
  const igstAmount = overrides.igstAmount ?? 0;
  const rawTotal = taxableAmount + totalTax + (overrides.additionalCharges ?? 0);
  const grandTotal = overrides.grandTotal ?? Math.round(rawTotal);
  const roundOff = overrides.roundOff ?? Number((grandTotal - rawTotal).toFixed(2));
  const amountPaid = overrides.amountPaid ?? grandTotal;
  const balanceDue = overrides.balanceDue ?? Math.max(0, grandTotal - amountPaid);

  return {
    id: 'inv_test',
    shopId: 'shop_test',
    invoiceNumber: 'INV-2026-00001',
    invoiceDate: '2026-11-27T10:30:00.000Z',
    customerName: 'Walk-in Customer',
    customerMobile: '',
    cashierName: 'Ramesh',
    paymentMode: 'Cash',
    paymentStatus: balanceDue > 0 ? 'UNPAID' : 'PAID',
    invoiceStatus: 'FINALIZED',
    lineItems: items,
    subtotal,
    totalDiscount,
    taxableAmount,
    cgstAmount,
    sgstAmount,
    igstAmount,
    totalTax,
    additionalCharges: 0,
    roundOff,
    grandTotal,
    amountPaid,
    balanceDue,
    createdAt: '2026-11-27T10:30:00.000Z',
    finalizedAt: '2026-11-27T10:30:00.000Z',
    ...overrides
  };
}

const fullShopConfig: ShopInvoiceConfig = {
  shopId: 'shop_test',
  shopName: 'Annapurna Super Mart',
  address: '42 MG Road, Indiranagar, Bengaluru 560038',
  phone: '+91 9876543210',
  gstin: '29AABCA1234F1Z5',
  termsAndConditions: 'Goods once sold will be exchanged within 48 hours with original bill.'
};

const minimalShopConfig: ShopInvoiceConfig = {
  shopId: 'shop_min',
  shopName: 'Corner Kirana Store',
  phone: '9988776655',
  address: ''
};

let passed = 0;
let failed = 0;

async function runCase(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`  [PASS] ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`  [FAIL] ${name}`);
    console.error(`         ${err?.stack || err?.message || err}`);
    failed++;
  }
}

async function main() {
  console.log('====================================================');
  console.log('Starting POS Invoice PDF Layout & Rupee QA Suite');
  console.log('====================================================');

  // Unit formatter checks
  await runCase('Currency Formatter: renders exact ₹ and INR fallback formats', async () => {
    assert.equal(formatInvoiceCurrency(80), '₹80.00');
    assert.equal(formatInvoiceCurrency(168), '₹168.00');
    assert.equal(formatInvoiceCurrency(-10), '-₹10.00');
    assert.equal(formatInvoiceCurrency(0.4, { showPlusSign: true }), '+₹0.40');
    assert.equal(formatInvoiceCurrency(125450.5), '₹1,25,450.50');
    assert.equal(formatInvoiceCurrency(168, { asciiFallback: true }), 'INR 168.00');
  });

  // Case 1: One product, cash payment (change returned)
  await runCase('Case 1: One product, cash payment', async () => {
    const item = makeLineItem({
      productName: 'Frozen Green Peas 500g',
      sku: 'FRZ-PEA-500',
      uom: 'pack',
      quantity: 2,
      unitSellingPrice: 80,
      gstPercent: 5,
      lineTotal: 168
    });
    const inv = makeInvoice([item], {
      invoiceNumber: 'INV-2026-00101',
      paymentMode: 'Cash',
      amountPaid: 200,
      balanceDue: 0,
      roundOff: 0
    });
    const built = await buildPosInvoicePdfDoc(inv, minimalShopConfig);
    assert.equal(built.fontFamily, 'DejaVuSans');
    const parsed = await parsePdfBytes(new Uint8Array(built.doc.output('arraybuffer')));
    assertCleanCurrencyAndNoOverlap(parsed, 'Case 1');
    assert.equal(parsed.numPages, 1);
    assert.ok(parsed.fullText.includes('Frozen Green Peas 500g'));
    assert.ok(parsed.fullText.includes('₹80.00'));
    assert.ok(parsed.fullText.includes('₹168.00'));
    assert.ok(parsed.fullText.includes('₹200.00'));
    assert.ok(parsed.fullText.includes('Change Returned'));
    assert.ok(parsed.fullText.includes('₹32.00'));
    // Unconfigured GSTIN and Terms must not appear
    assert.equal(parsed.fullText.includes('GSTIN:'), false);
    assert.equal(parsed.fullText.includes('Terms & Conditions:'), false);
  });

  // Case 2: Multiple products
  await runCase('Case 2: Multiple products', async () => {
    const items = [
      makeLineItem({ productId: 'p1', productName: 'Onion 1kg', sku: 'VEG-ONN', uom: 'kg', quantity: 3, unitSellingPrice: 40, gstPercent: 0 }),
      makeLineItem({ productId: 'p2', productName: 'Amul Fresh Cream 250ml', sku: 'DRY-CRM', uom: 'pack', quantity: 2, unitSellingPrice: 65, gstPercent: 12 }),
      makeLineItem({ productId: 'p3', productName: 'Tata Salt 1kg', sku: 'STPL-SLT', uom: 'pack', quantity: 4, unitSellingPrice: 28, gstPercent: 5 })
    ];
    const inv = makeInvoice(items, { invoiceNumber: 'INV-2026-00102' });
    const built = await buildPosInvoicePdfDoc(inv, fullShopConfig);
    const parsed = await parsePdfBytes(new Uint8Array(built.doc.output('arraybuffer')));
    assertCleanCurrencyAndNoOverlap(parsed, 'Case 2');
    assert.ok(parsed.fullText.includes('Annapurna Super Mart'));
    assert.ok(parsed.fullText.includes('GSTIN: 29AABCA1234F1Z5'));
    assert.ok(parsed.fullText.includes('Onion 1kg'));
    assert.ok(parsed.fullText.includes('Amul Fresh Cream 250ml'));
    assert.ok(parsed.fullText.includes('Tata Salt 1kg'));
    assert.ok(parsed.fullText.includes('Terms & Conditions:'));
  });

  // Case 3: Discount applied
  await runCase('Case 3: Discount applied', async () => {
    const item = makeLineItem({
      productName: 'Aashirvaad Atta 5kg',
      sku: 'FLR-ATT-5K',
      uom: 'bag',
      quantity: 2,
      unitSellingPrice: 250,
      discountPercent: 10,
      gstPercent: 5
    });
    const inv = makeInvoice([item], { invoiceNumber: 'INV-2026-00103' });
    const built = await buildPosInvoicePdfDoc(inv, fullShopConfig);
    const parsed = await parsePdfBytes(new Uint8Array(built.doc.output('arraybuffer')));
    assertCleanCurrencyAndNoOverlap(parsed, 'Case 3');
    assert.ok(parsed.fullText.includes('₹500.00')); // Subtotal
    assert.ok(parsed.fullText.includes('-₹50.00')); // Discount
    assert.ok(parsed.fullText.includes('₹473.00')); // Grand Total rounded from 472.50
  });

  // Case 4: GST applicable (CGST + SGST + IGST check)
  await runCase('Case 4: GST applicable (CGST & SGST breakdown)', async () => {
    const item = makeLineItem({
      productName: 'Cold Pressed Mustard Oil 1L',
      sku: 'OIL-MST-1L',
      uom: 'bottle',
      quantity: 1,
      unitSellingPrice: 200,
      gstPercent: 18
    });
    const inv = makeInvoice([item], {
      invoiceNumber: 'INV-2026-00104',
      cgstAmount: 18,
      sgstAmount: 18,
      igstAmount: 0,
      totalTax: 36,
      grandTotal: 236,
      roundOff: 0
    });
    const built = await buildPosInvoicePdfDoc(inv, fullShopConfig);
    const parsed = await parsePdfBytes(new Uint8Array(built.doc.output('arraybuffer')));
    assertCleanCurrencyAndNoOverlap(parsed, 'Case 4');
    assert.ok(parsed.fullText.includes('TAX INVOICE'));
    assert.ok(parsed.fullText.includes('CGST'));
    assert.ok(parsed.fullText.includes('SGST'));
    assert.ok(parsed.fullText.includes('₹18.00'));
    assert.ok(parsed.fullText.includes('₹236.00'));
  });

  // Case 5: GST exempt invoice
  await runCase('Case 5: GST exempt invoice', async () => {
    const item = makeLineItem({
      productName: 'Fresh Farm Tomatoes 1kg',
      sku: 'VEG-TOM-1K',
      uom: 'kg',
      quantity: 2,
      unitSellingPrice: 45,
      gstPercent: 0
    });
    const inv = makeInvoice([item], {
      invoiceNumber: 'INV-2026-00105',
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 0,
      totalTax: 0,
      grandTotal: 90
    });
    const built = await buildPosInvoicePdfDoc(inv, minimalShopConfig);
    const parsed = await parsePdfBytes(new Uint8Array(built.doc.output('arraybuffer')));
    assertCleanCurrencyAndNoOverlap(parsed, 'Case 5');
    assert.ok(parsed.fullText.includes('RETAIL INVOICE'));
    assert.ok(parsed.fullText.includes('GST (Exempt)'));
    assert.ok(parsed.fullText.includes('₹0.00'));
    assert.ok(parsed.fullText.includes('₹90.00'));
  });

  // Case 6: UPI payment
  await runCase('Case 6: UPI payment', async () => {
    const item = makeLineItem({
      productName: 'Bru Instant Coffee 200g',
      sku: 'BEV-COF-200',
      uom: 'jar',
      quantity: 1,
      unitSellingPrice: 320,
      gstPercent: 18
    });
    const inv = makeInvoice([item], {
      invoiceNumber: 'INV-2026-00106',
      paymentMode: 'UPI',
      paymentStatus: 'PAID',
      customerName: 'Ananya Verma',
      customerMobile: '9811223344'
    });
    const built = await buildPosInvoicePdfDoc(inv, fullShopConfig);
    const parsed = await parsePdfBytes(new Uint8Array(built.doc.output('arraybuffer')));
    assertCleanCurrencyAndNoOverlap(parsed, 'Case 6');
    assert.ok(parsed.fullText.includes('Mode: UPI'));
    assert.ok(parsed.fullText.includes('Status: PAID'));
    assert.ok(parsed.fullText.includes('Ananya Verma'));
    assert.ok(parsed.fullText.includes('Mobile: 9811223344'));
  });

  // Case 7: Credit payment (Unpaid / Balance Due)
  await runCase('Case 7: Credit payment with Balance Due', async () => {
    const item = makeLineItem({
      productName: 'Basmati Rice Premium 10kg',
      sku: 'RIC-BAS-10K',
      uom: 'bag',
      quantity: 1,
      unitSellingPrice: 1200,
      gstPercent: 5
    });
    const inv = makeInvoice([item], {
      invoiceNumber: 'INV-2026-00107',
      paymentMode: 'Credit',
      paymentStatus: 'PARTIALLY_PAID',
      amountPaid: 500,
      balanceDue: 760,
      grandTotal: 1260,
      customerName: 'Hotel Sagar',
      customerMobile: '9123456789'
    });
    const built = await buildPosInvoicePdfDoc(inv, fullShopConfig);
    const parsed = await parsePdfBytes(new Uint8Array(built.doc.output('arraybuffer')));
    assertCleanCurrencyAndNoOverlap(parsed, 'Case 7');
    assert.ok(parsed.fullText.includes('Mode: Credit'));
    assert.ok(parsed.fullText.includes('Status: PARTIALLY_PAID'));
    assert.ok(parsed.fullText.includes('Amount Paid'));
    assert.ok(parsed.fullText.includes('₹500.00'));
    assert.ok(parsed.fullText.includes('Balance Due'));
    assert.ok(parsed.fullText.includes('₹760.00'));
  });

  // Case 8: Long product names (multiline wrapping without overflow/overlap)
  await runCase('Case 8: Long product names wrap cleanly without clipping or overlap', async () => {
    const items = [
      makeLineItem({
        productId: 'p_long_1',
        productName:
          'Organic Cold-Pressed Extra Virgin Wood-Churned Karnataka Groundnut Cooking Oil Refill Pouch Family Pack 5 Litre',
        sku: 'ORG-GN-OIL-5L-FAM',
        uom: 'pouch',
        quantity: 1,
        unitSellingPrice: 1450,
        gstPercent: 5
      }),
      makeLineItem({
        productId: 'p_long_2',
        productName:
          'Artisanal Stone-Ground Whole Wheat Sharbati Chakki Fresh Atta Zero Maida Vacuum Sealed Bag 10kg',
        sku: 'SHB-ATT-10K',
        uom: 'bag',
        quantity: 2,
        unitSellingPrice: 520,
        gstPercent: 0
      })
    ];
    const inv = makeInvoice(items, { invoiceNumber: 'INV-2026-00108' });
    const built = await buildPosInvoicePdfDoc(inv, fullShopConfig);
    const parsed = await parsePdfBytes(new Uint8Array(built.doc.output('arraybuffer')));
    assertCleanCurrencyAndNoOverlap(parsed, 'Case 8');
    const joinedText = parsed.runs.map(r => r.str).join(' ').replace(/\s+/g, ' ');
    assert.ok(joinedText.includes('Organic Cold-Pressed Extra Virgin Wood-Churned Karnataka'));
    assert.ok(joinedText.includes('Groundnut Cooking Oil Refill Pouch Family Pack 5 Litre'));
    assert.ok(joinedText.includes('Sharbati Chakki Fresh Atta'));
  });

  // Case 9: Multiple-page invoice (40 line items)
  await runCase('Case 9: Multiple-page invoice repeats headers & paginates summary cleanly', async () => {
    const items = Array.from({ length: 40 }, (_, i) =>
      makeLineItem({
        productId: `mp_${i + 1}`,
        productName: `Kirana Daily Essential Item #${i + 1} Premium Pack`,
        sku: `ESS-${String(i + 1).padStart(3, '0')}`,
        uom: 'pack',
        quantity: (i % 4) + 1,
        unitSellingPrice: 55 + i * 3,
        gstPercent: 5
      })
    );
    const inv = makeInvoice(items, { invoiceNumber: 'INV-2026-00109' });
    const built = await buildPosInvoicePdfDoc(inv, fullShopConfig);
    const parsed = await parsePdfBytes(new Uint8Array(built.doc.output('arraybuffer')));
    assertCleanCurrencyAndNoOverlap(parsed, 'Case 9');
    assert.ok(parsed.numPages >= 2, `Expected >=2 pages for 40 items, got ${parsed.numPages}`);
    // Header repeated on Page 2
    assert.ok(parsed.pagesText[1].includes('Product Name'), 'Expected repeated Product Name table header on page 2');
    assert.ok(parsed.pagesText[1].includes('Unit Price'), 'Expected repeated Unit Price table header on page 2');
    assert.ok(parsed.fullText.includes(`Page 1 of ${parsed.numPages}`));
    assert.ok(parsed.fullText.includes(`Page ${parsed.numPages} of ${parsed.numPages}`));
    assert.ok(parsed.fullText.includes('Thank you for shopping with us!'));
  });

  // Case 10: Large monetary amounts (lakhs / crores formatting & right-alignment)
  await runCase('Case 10: Large monetary amounts fit cleanly without clipping', async () => {
    const items = [
      makeLineItem({
        productId: 'p_bulk_1',
        productName: 'Commercial Bulk Refined Sunflower Oil Tin 15kg',
        sku: 'BLK-SUN-15K',
        uom: 'tin',
        quantity: 120,
        unitSellingPrice: 2450,
        gstPercent: 5
      }),
      makeLineItem({
        productId: 'p_bulk_2',
        productName: 'Wholesale Cashew W240 Grade Carton 10kg',
        sku: 'DRY-CSH-10K',
        uom: 'box',
        quantity: 50,
        unitSellingPrice: 8900,
        gstPercent: 12
      })
    ];
    const inv = makeInvoice(items, {
      invoiceNumber: 'INV-2026-00110',
      paymentMode: 'Bank Transfer',
      paymentStatus: 'PAID'
    });
    const built = await buildPosInvoicePdfDoc(inv, fullShopConfig);
    const parsed = await parsePdfBytes(new Uint8Array(built.doc.output('arraybuffer')));
    assertCleanCurrencyAndNoOverlap(parsed, 'Case 10');
    assert.ok(parsed.fullText.includes('₹7,39,000.00')); // Subtotal: 294000 + 445000
    assert.ok(parsed.fullText.includes('₹8,07,100.00')); // Grand Total: 308700 + 498400
  });

  console.log('====================================================');
  console.log(`PDF QA Execution Summary: Passed=${passed}, Failed=${failed}`);
  console.log('====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch(err => {
  console.error('Fatal PDF QA error:', err);
  process.exit(1);
});
