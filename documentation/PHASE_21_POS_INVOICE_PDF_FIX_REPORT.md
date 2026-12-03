# PHASE 21 — POS INVOICE PDF GENERATION FIX REPORT

**Project:** Kirana Inventory & POS Platform  
**Date:** 2026-11-27  
**Firebase Project ID:** `gen-lang-client-0883711283`  
**Firestore Database ID:** `ai-studio-kiranainventorym-e93a6e3b-4cfa-4afe-8808-08136ddd2ca0`

---

## 1. Root Cause of the Broken POS Invoice PDF

Inspection of the existing PDF generation handlers in `src/pages/BillingPage.tsx` (`downloadInvoicePDF`) and `src/pages/SalesHistoryPage.tsx` (`downloadPDF`) and binary text-extraction testing of `jsPDF` output via `pdfjs-dist` identified the exact root causes:

1. **Font Encoding & Glyph Corruption (`helvetica` WinAnsi vs Unicode `U+20B9 ₹`):**
   - Both pages initialized `new jsPDF('p', 'mm', 'a4')` using jsPDF's built-in Type-1 `"helvetica"` font, which only supports **WinAnsi (Windows-1252 / 8-bit Latin-1)** glyphs (`0x00–0xFF`).
   - The Indian Rupee symbol (`₹`, Unicode `U+20B9`) is outside Latin-1. When passed to `"helvetica"`, jsPDF switches the text string encoding to multi-byte UTF-16BE (`0x20 0xB9`) without an embedded Unicode TrueType CID font.
   - Extracting the raw pre-fix output with `pdfjs-dist` confirmed the exact symptom observed by the user:
     - `"Grand Total: ₹168.00"` rendered as `"G r a n d"` `"T o t a l :"` `"¹ 1 6 8 . 0 0"` (low byte `0xB9` = superscript `¹`, null high bytes rendered as wide character spacing).
     - `"₹160.00"` in table cells rendered as `"¹ 1 6 0 . 0 0"`.
2. **Duplicated, Incomplete, and Divergent Invoice Generators:**
   - `BillingPage.tsx` and `SalesHistoryPage.tsx` had two separate inline PDF functions with different columns (`['#', 'Product Name', 'SKU', 'Qty', 'UOM', 'Price', 'GST', 'Total']` vs `['#', 'Product Name', 'SKU', 'Qty', 'UOM', 'Price', 'Total']`) and no centralized currency formatter.
   - `SalesHistoryPage.tsx` also read `shop?.id` and `shop?.name` instead of `shop?.shopId` and `shop?.shopName`.
3. **Missing Retail Invoice Fields & Layout Protections:**
   - Shop address, phone, configured GSTIN, date **and time**, customer address/mobile, payment settlement (`Amount Paid`, `Balance Due`, `Change Returned`), tax breakdown (`CGST`, `SGST`, `IGST`, `GST (Exempt)`), `Round Off`, optional `Terms & Conditions`, and `Thank you` footer were missing.
   - No column widths, right-aligned numeric formatting, top-baseline multi-line alignment, header repetition on multi-page invoices, or page-break protection for the financial summary block existed.
   - No print action matched the downloaded PDF.

---

## 2. Files Inspected and Modified

### Inspected
- `src/pages/BillingPage.tsx` — `downloadInvoicePDF`, `SalesInvoice` payload mapping, UI actions
- `src/pages/SalesHistoryPage.tsx` — `downloadPDF`, `shop` context usage, invoice detail modal
- `src/utils/poPdfExport.ts` — existing PO PDF export patterns
- `src/utils/dateFormatter.ts` — `formatDateIndian(date, includeTime)`
- `src/types.ts` — `Shop`, `SalesInvoice`, `SalesInvoiceLineItem`
- `src/lib/auth-context.tsx` — `shop` hydration from Firestore
- `package.json` — `jspdf` (`^4.2.1`), `jspdf-autotable` (`^5.0.8`), `pdfjs-dist` (`^6.1.200`)

### Modified / Created
1. **`src/utils/invoicePdfFonts.ts` (Created):** Lazy-loaded module exporting base64-encoded `DejaVuSans.ttf` (`normal`) and `DejaVuSans-Bold.ttf` (`bold`) sourced from system DejaVu Sans TrueType fonts (verified to contain glyph `U+20B9` `₹`).
2. **`src/utils/posInvoicePdf.ts` (Created):** Centralized invoice currency formatter (`formatInvoiceCurrency`), Unicode font registration with `INR ` ASCII safety fallback, A4 PDF builder (`buildPosInvoicePdfDoc`), downloader (`downloadPosInvoicePdf`), and matching hidden-iframe PDF printer (`printPosInvoicePdf`).
3. **`src/pages/BillingPage.tsx` (Modified):** Replaced inline `downloadInvoicePDF` with `downloadPosInvoicePdf` & `printPosInvoicePdf` and added a `Print Bill` button next to `Download Last Bill`.
4. **`src/pages/SalesHistoryPage.tsx` (Modified):** Fixed `shopId` lookup (`shop?.shopId || ...`), replaced inline `downloadPDF` with `downloadPosInvoicePdf` & `printPosInvoicePdf`, and added `Print` buttons in both the table actions and Invoice Detail modal.
5. **`src/__tests__/posInvoicePdf.test.ts` (Created):** Automated binary PDF verification suite using `pdfjs-dist` across the currency formatter and all 10 invoice test scenarios.
6. **`package.json` (Modified):** Updated `"test"` script to execute both `src/__tests__/kirana.test.ts` and `src/__tests__/posInvoicePdf.test.ts`.
7. **`PHASE_21_POS_INVOICE_PDF_FIX_REPORT.md` (Created):** This report.

---

## 3. PDF Library & Font Solution Used

- **Library:** Existing `jsPDF` (`^4.2.1`) + `jspdf-autotable` (`^5.0.8`), avoiding unnecessary dependencies while fixing encoding at the PDF font stream level.
- **Unicode Font Embedding:** Dynamically imports `src/utils/invoicePdfFonts.ts` (automatically code-split into a separate Vite chunk so initial app load is unaffected) and registers **`DejaVuSans`** (`normal` and `bold`) via `doc.addFileToVFS` / `doc.addFont` before any text or `autoTable` call.
- **Safety Fallback:** If font registration ever fails in a constrained runtime, `registerInvoiceUnicodeFont` catches the error cleanly and switches `formatInvoiceCurrency` to `asciiFallback: true` (`INR 168.00`) with `helvetica`, ensuring corrupted symbols never appear.
- **Print / Download Consistency:** Both `downloadPosInvoicePdf` and `printPosInvoicePdf` invoke the identical `buildPosInvoicePdfDoc(inv, shop)` generator; printing streams the generated `application/pdf` Blob into a hidden `<iframe>` and calls `contentWindow.print()` (no `window.open` popups).

---

## 4. Before / After Formatting & Layout Changes

| Element | Before Fix | After Fix |
| :--- | :--- | :--- |
| Font & Encoding | Built-in `helvetica` (WinAnsi) | Embedded `DejaVuSans` Normal + Bold TrueType Unicode CID font (`U+20B9` supported) |
| Currency Output (Extracted PDF Text) | `G r a n d   T o t a l :   ¹ 1 6 8 . 0 0` / `¹ 1 6 0 . 0 0` | `Grand Total`, `₹168.00`, `₹160.00`, `-₹10.00`, `₹1,25,450.50` |
| Header Metadata | Only shop name + bill # + date (no time) | Shop name, optional address/phone/GSTIN (only if configured), `TAX INVOICE` / `RETAIL INVOICE`, Invoice #, Date & Time |
| Customer & Payment Block | Plain text lines (`Customer`, `Payment Mode`) | Bordered 2-column summary with Customer Name, optional Mobile/Address, Payment Mode, Payment Status, optional Cashier |
| Product Table | Default widths, inconsistent columns between Billing & History | Exact 7 columns (`#`, `Product Name`, `SKU`, `Qty`, `UOM`, `Unit Price`, `Amount`), right-aligned numeric columns, `overflow: 'linebreak'`, `valign: 'top'`, `showHead: 'everyPage'`, `rowPageBreak: 'avoid'` |
| Financial Summary & Footer | Unboxed lines without CGST/SGST/IGST/Round Off/Amount Paid/Balance Due/page break checks | Side-by-side Payment Settlement (`Amount Paid`, `Balance Due` or `Change Returned`) & Financial Summary (`Subtotal`, `Discount`, `CGST`/`SGST`/`IGST` or `GST (Exempt)`, `Round Off`, `Grand Total`), optional Terms & Conditions, Thank You message, `Page X of Y`, guarded against split-page clipping |
| Financial Integrity | Preserved | Unchanged — reads exact persisted `SalesInvoice` & `SalesInvoiceLineItem` numbers without recalculating totals, GST, stock, or invoice numbers |

---

## 5. Test Cases and Actual Verification Results

Executed `npm test` (`tsx src/__tests__/kirana.test.ts && tsx src/__tests__/posInvoicePdf.test.ts`), inspecting every generated PDF binary via `pdfjs-dist`:

| # | Test Case | Status | Verified Observations in Extracted PDF |
| :--- | :--- | :--- | :--- |
| 0 | `formatInvoiceCurrency` unit checks | **PASS** | `₹80.00`, `₹168.00`, `-₹10.00`, `+₹0.40`, `₹1,25,450.50`, `INR 168.00` fallback |
| 1 | One product, cash payment | **PASS** | Single A4 page, `₹80.00`, `₹168.00`, `Amount Paid` `₹200.00`, `Change Returned` `₹32.00`; unconfigured GSTIN/Terms omitted |
| 2 | Multiple products | **PASS** | All 3 items aligned cleanly; configured Shop Address, Phone, `GSTIN: 29AABCA1234F1Z5`, and `Terms & Conditions` rendered |
| 3 | Discount applied | **PASS** | Subtotal `₹500.00`, Discount `-₹50.00`, Grand Total `₹473.00` matched source transaction |
| 4 | GST applicable | **PASS** | `TAX INVOICE` header, `CGST` `₹18.00`, `SGST` `₹18.00`, `₹236.00` rendered with zero duplication |
| 5 | GST exempt invoice | **PASS** | `RETAIL INVOICE` header, `GST (Exempt)` `₹0.00`, Grand Total `₹90.00` |
| 6 | UPI payment | **PASS** | `Mode: UPI`, `Status: PAID`, Customer Name & Mobile rendered |
| 7 | Credit payment | **PASS** | `Mode: Credit`, `Status: PARTIALLY_PAID`, `Amount Paid` `₹500.00`, `Balance Due` `₹760.00` |
| 8 | Long product names | **PASS** | 100+ char names wrapped cleanly within `65mm` column (`valign: 'top'`), zero horizontal overlap or clipping |
| 9 | Multiple-page invoice (40 items) | **PASS** | Automatically paginated (`numPages >= 2`), repeated table header (`Product Name`, `Unit Price`) on Page 2, intact summary & `Page X of Y` footers |
| 10 | Large monetary amounts | **PASS** | `₹7,39,000.00` subtotal and `₹8,07,100.00` grand total right-aligned within margins without clipping |
| — | Existing Kirana QA Regression Suite (`kirana.test.ts`) | **PASS** | **14 / 14** passing (zero regression in POS stock deduction, GRN, valuation, reorder, or tenant isolation) |
| — | TypeScript Check (`npm run lint` / `tsc --noEmit`) | **PASS** | Exited with code 0 (`0` TypeScript errors) |
| — | Production Build (`npm run build` / `compile_applet`) | **PASS** | Vite client bundle (with code-split `invoicePdfFonts` chunk) + `dist/server.cjs` built cleanly |

---

## 6. Limitations and Tests Not Performed

- **Interactive Browser File Save & Native Print Dialog:** `downloadPosInvoicePdf` (`doc.save`) and `printPosInvoicePdf` (hidden `<iframe>` `contentWindow.print()`) were verified at the TypeScript, Vite build, and shared `buildPosInvoicePdfDoc` PDF-binary levels; live interactive browser clicking of the OS download/print dialog was **NOT TESTED** in the headless build environment.
- **No Production Firebase Mutations / Deployment:** As instructed, no production Firestore records were modified and the app was not deployed.
