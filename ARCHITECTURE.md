# KiranaReorderAgent — Technical Architecture Documentation

## 1. System Overview

KiranaReorderAgent is an intelligent, retail-focused inventory management, point-of-sale (POS) billing, and automated replenishment platform built specifically for Indian grocery stores (kirana shops). 

The application uses a hybrid architecture:
- **Client Application (Browser):** A high-performance React 19 Single Page Application (SPA) built with Vite, interacting directly with Cloud Firestore through the Firebase Web SDK for low-latency operational CRUD and real-time reactive subscriptions (`onSnapshot`).
- **Backend Application (Node.js/Express):** A lightweight server (`server.ts`) that handles fail-fast configuration validation, hosting platform health checks (`/api/health/live`, `/api/health/ready`), administrative user provisioning via the Firebase Admin SDK, and server-side mediation for the Google Gemini AI assistant.
- **Data & Identity Layer:** Cloud Firestore for document storage and transactions; Firebase Authentication for secure identity management.

---

## 2. Technology Stack

| Layer | Technologies | Purpose |
| :--- | :--- | :--- |
| **Frontend UI** | React 19, TypeScript, Vite | Fast client rendering and responsive user experience |
| **Styling & Components**| Tailwind CSS v4, shadcn/ui (Radix primitives), Lucide Icons | Responsive modern design system |
| **State & Subscriptions**| React Hooks (`useState`, `useEffect`, `useMemo`), Firestore `onSnapshot` | Real-time reactive data updates across active counters |
| **Client Storage & DB** | Cloud Firestore Web SDK v12 | Direct client-to-database access under security rules |
| **Server Engine** | Node.js, Express, tsx, esbuild | HTTP server, health checks, server-side secrets, and API proxy |
| **Server-Side Firebase**| Firebase Admin SDK v13 | Privileged operations (user creation, password reset) |
| **AI Assistant** | Google Gemini API (`@google/genai`) | Natural language inventory intelligence and reorder explanation |
| **Document Generation** | jsPDF, jsPDF-AutoTable, XLSX | Thermal/A4 receipt PDF creation and Excel report export |
| **Validation & Schema** | Zod, TypeScript | Runtime and build-time type verification |

---

## 3. Client vs. Server Architectural Boundary

```mermaid
graph TD
    subgraph Browser ["Client-Side (Browser SPA)"]
        UI["React 19 SPA (Pages & Components)"]
        ClientAuth["Firebase Client Auth SDK"]
        ClientFirestore["Firebase Client Firestore SDK"]
        PDFExport["Client-Side PDF/Excel Generator"]
    end

    subgraph Backend ["Server-Side (Node.js / Express)"]
        ServerEntry["server.ts (Port 3000)"]
        Config["Typed Config Loader (src/server/config/env.ts)"]
        AdminSDK["Firebase Admin SDK (admin.initializeApp)"]
        AiService["Gemini AI Proxy (/api/ai/assistant)"]
        HealthService["Health Checks (/api/health/live, /ready)"]
    end

    subgraph CloudServices ["Cloud Infrastructure"]
        FirebaseAuth["Firebase Authentication Service"]
        CloudDB[("Cloud Firestore")]
        GeminiAPI["Google Gemini AI Platform"]
    end

    UI --> ClientAuth
    ClientAuth --> FirebaseAuth
    UI --> ClientFirestore
    ClientFirestore -->|Scoped by shopId| CloudDB
    UI --> PDFExport

    UI -->|Bearer Token & Prompts| AiService
    UI -->|Admin Bearer Token| ServerEntry
    ServerEntry --> AdminSDK
    AdminSDK --> CloudDB
    Config --> ServerEntry
    AiService -->|Private GEMINI_API_KEY| GeminiAPI
    HealthService -->|Bounded Ping 2.5s| CloudDB
```

### Boundary Rules & Secret Containment
1. **Secrets Never Leave Server:** The `FIREBASE_PRIVATE_KEY` and `GEMINI_API_KEY` are read strictly within `src/server/config/env.ts` and used exclusively on the Node.js server. Neither variable is ever prefixed with `VITE_` or exposed to Vite bundling.
2. **Direct Firestore Access via Security Rules:** The client connects directly to Firestore using public project configuration (`firebase-applet-config.json`). Every read and write is validated against `firestore.rules`, ensuring users can only read and write documents belonging to their assigned `shopId`.
3. **Privileged Operations via Server:** Actions requiring administrative authority (such as resetting a cashier's password or bootstrapping a new store) route through server endpoints (`/api/admin/*`) protected by the `verifyPlatformAdmin` middleware.

---

## 4. End-to-End Retail Data Flow

```mermaid
sequenceDiagram
    autonumber
    actor Supplier as Wholesale Supplier
    actor Staff as Store Staff / Cashier
    participant UI as POS / Billing UI
    participant Store as Firestore Client Store
    participant DB as Cloud Firestore
    participant Engine as Reorder Engine

    Note over Engine,DB: Automated Reorder Detection
    Engine->>DB: Query stocks, ADS & supplier lead times
    Engine-->>UI: Display recommended PO items

    Note over Staff,Supplier: Purchase Order Lifecycle
    Staff->>UI: Create & Approve Purchase Order (PO)
    UI->>DB: Write PO (Status: ORDERED)
    Supplier-->>Staff: Physical delivery arrives at store

    Note over Staff,DB: Goods Receiving Note (GRN)
    Staff->>UI: Record received & accepted quantities
    UI->>DB: Create GRN & append STOCK_IN movement
    UI->>DB: Increment physical stock quantity

    Note over Staff,DB: Counter POS Billing
    Staff->>UI: Add items to cart & complete checkout
    UI->>DB: Execute runTransaction: Deduct stock atomically
    UI->>DB: Create SalesInvoice & append STOCK_OUT movement
    UI-->>Staff: Generate & print PDF invoice (Rupee format)
```

---

## 5. Cloud Firestore Collections Schema

The database architecture is designed for high-throughput retail operations with strict tenant isolation:

### `shops`
- **Document ID:** `shopId` (e.g., `shop_shreyas_kirana_001`)
- **Fields:** `name`, `ownerId`, `address`, `gstin`, `phone`, `createdAt`, `updatedAt`

### `users`
- **Document ID:** `uid` (matching Firebase Auth UID)
- **Fields:** `email`, `name`, `shopId`, `role` (`OWNER`, `MANAGER`, `STAFF`, `ADMIN`), `status` (`active`, `inactive`), `createdAt`

### `products`
- **Document ID:** Generated UUID or SKU
- **Fields:** `shopId`, `name`, `sku`, `barcode`, `category`, `unit` (`kg`, `g`, `L`, `ml`, `pcs`, `pack`), `mrp`, `purchasePrice`, `sellingPrice`, `taxRate`, `minStockThreshold`, `reorderQuantity`, `preferredSupplierId`, `isActive`

### `stocks`
- **Document ID:** Deterministic composite key: `${productId}_${shopId}`
- **Fields:** `productId`, `shopId`, `quantity`, `reservedStock`, `lastStockInDate`, `lastStockOutDate`, `updatedAt`

### `stockMovements`
- **Document ID:** Auto-generated ID (Append-only immutable audit trail)
- **Fields:** `shopId`, `productId`, `movementType` (`STOCK_IN`, `STOCK_OUT`, `ADJUSTMENT`, `RETURN`, `DAMAGE`), `quantity`, `balanceAfter`, `referenceId` (PO ID, Invoice ID, or GRN ID), `referenceType` (`PURCHASE_ORDER`, `GOODS_RECEIPT`, `POS_INVOICE`, `MANUAL_ADJUSTMENT`), `notes`, `performedBy`, `timestamp`

### `suppliers`
- **Document ID:** Generated ID
- **Fields:** `shopId`, `name`, `contactPerson`, `phone`, `email`, `address`, `gstin`, `leadTimeDays`, `minOrderAmount`, `paymentTerms`, `isActive`

### `purchaseOrders`
- **Document ID:** Formatted ID (e.g., `PO-2026-461`)
- **Fields:** `shopId`, `supplierId`, `supplierName`, `status` (`DRAFT`, `ORDERED`, `PARTIALLY_RECEIVED`, `FULLY_RECEIVED`, `CANCELLED`), `items` (`array` of `{ productId, productName, orderedQuantity, receivedQuantity, unitPrice, lineTotal }`), `totalAmount`, `orderDate`, `expectedDeliveryDate`, `createdById`, `createdAt`

### `goodsReceipts`
- **Document ID:** Formatted ID (e.g., `GRN-2026-089`)
- **Fields:** `shopId`, `purchaseOrderId`, `supplierId`, `receivedDate`, `items` (`array` of `{ productId, productName, orderedQuantity, receivedQuantity, rejectedQuantity, rejectionReason }`), `receivedById`, `notes`, `createdAt`

### `salesInvoices`
- **Document ID:** Formatted invoice number (e.g., `INV-2026-001`)
- **Fields:** `shopId`, `customerName`, `customerPhone`, `items` (`array` of `{ productId, name, quantity, unitPrice, discount, taxRate, lineTotal }`), `subtotal`, `discountTotal`, `taxTotal`, `grandTotal`, `paymentMode` (`CASH`, `UPI`, `CREDIT`, `SPLIT`), `status` (`COMPLETED`, `REFUNDED`, `CANCELLED`), `cashierId`, `createdAt`

### `salesRecords`
- **Document ID:** Auto-generated ID
- **Fields:** `shopId`, `invoiceId`, `productId`, `quantity`, `unitPrice`, `lineTotal`, `date`, `timestamp`

### `auditLogs`
- **Document ID:** Auto-generated ID
- **Fields:** `action`, `entityId`, `entityType`, `details`, `performedBy`, `timestamp`

---

## 6. Transactional Stock Engine & Consistency

To guarantee 100% stock reconciliation and eliminate discrepancies between the POS, inventory dashboards, and physical shelves:

1. **Atomic Deductions via `runTransaction`:** Every POS checkout transaction reads the current stock balance and calculates the new balance inside an atomic Firestore transaction. If another cashier modifies the item concurrently, Firestore automatically retries the transaction.
2. **Preventing Overselling:** If `availableStock = quantity - reservedStock` is less than the requested cart quantity, the transaction throws an immediate `INSUFFICIENT_STOCK` error and prevents checkout.
3. **Immutable Movement Ledger:** Every change to physical stock writes a corresponding `stockMovements` document. The physical quantity on the `stocks` document matches the cumulative sum of physical movements.

---

## 7. Smart Reorder Engine Formula

The replenishment engine (`src/services/reorderEngine.ts`) deterministically computes reorder recommendations without relying on unpredictable external heuristics:

$$\text{ADS} = \frac{\sum \text{Sales in Last } N \text{ Days}}{N}$$

$$\text{Reorder Point (ROP)} = (\text{ADS} \times \text{Lead Time in Days}) + \text{Safety Buffer}$$

$$\text{Suggested Order Qty} = \max(\text{MOQ}, \text{ROP} - \text{Current Stock} + \text{Pending PO Qty})$$

- **ADS (Average Daily Sales):** Calculated from confirmed `salesRecords` over a rolling 7-day or 30-day window.
- **Safety Buffer:** Configurable minimum days of stock to absorb demand spikes or supplier delays.

---

## 8. AI Inventory Assistant Architecture

The AI assistant (`/api/ai/assistant`) is implemented as an explanatory interface powered by `@google/genai` (Gemini 2.5 Flash):

1. **Strict Context Grounding:** The server gathers authorized, deterministic shop context (stock levels, out-of-stock items, ADS, active POs) directly from the active session.
2. **Read-Only System Instruction:** The system prompt explicitly forbids the AI from performing purchasing or stock mutations. It can only explain data and draft messages for store staff to review.
3. **Optional Status:** If `GEMINI_API_KEY` is not provided in environment variables, the endpoint returns a clear 503 error explaining that AI capabilities are unavailable, while the rest of the application remains fully functional.
