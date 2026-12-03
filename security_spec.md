# Security Architecture & Firestore Rules Specification — KiranaReorderAgent

## 1. System Scope & Multi-Tenant Architecture
KiranaReorderAgent is a multi-tenant retail inventory, POS billing, purchasing, and supplier intelligence application backed by Firebase Authentication, Cloud Firestore (dedicated database `ai-studio-kiranainventorym-e93a6e3b-4cfa-4afe-8808-08136ddd2ca0` inside project `gen-lang-client-0883711283`), and an Express server (`server.ts`).

### Primary User Roles
- **`OWNER`**: Shop tenant administrator. Manages shop profile, team members (`OWNER`, `MANAGER`, `STAFF`), catalog, inventory, suppliers, POs, GRNs, sales, and returns strictly within their own `shopId`.
- **`MANAGER`**: Store operations manager. Manages catalog, stock adjustments, suppliers, supplier-product mappings, reorder approvals, POs, GRNs, sales imports, and returns strictly within their own `shopId`.
- **`STAFF`**: Counter/billing staff. Permitted to view catalog/stock/suppliers/invoices and execute POS billing (`salesInvoices`, `shopCounters`, `stocks`, `stockMovements`, `salesReturns`, `returnsToVendor`, `auditLogs`, `auditLogEvents`) strictly within their own `shopId`. Blocked from mutating suppliers, mappings, products, PO approvals, GRNs, user roles, or platform settings.
- **`ADMIN`**: Platform-level administrator. Must be provisioned out-of-band / via Admin SDK. Cannot be self-assigned from the client.

### Authentication Design Caveat (`@system.local`)
Store team accounts created by Owners via `/users` use synthetic `@system.local` emails (`<sanitizedUsername>@system.local`) via Firebase Email/Password without email verification links (`email_verified == false`). Consequently, client-facing Firestore rules enforce `request.auth != null` and active `/users/{uid}` status rather than globally requiring `request.auth.token.email_verified == true`, while compensating with server-side Admin SDK provisioning, minimum password requirements, and strict tenant/role scoping.

---

## 2. Collection & Access Control Matrix

| Collection | Read Access | Create Access | Update Access | Delete Access |
|---|---|---|---|---|
| `shops/{shopId}` | Owner, active shop member, or Platform Admin | Authenticated user creating own shop (`ownerUid == uid`, `status == 'ACTIVE'`, user not yet bound to another shop) | Shop `OWNER` (immutable `shopId`, `ownerUid`) or Platform Admin | Denied (`false`) |
| `users/{userId}` | Self (`uid == userId`), active same-shop user (for shop notifications & owner user list), or Platform Admin | Only during atomic self-onboarding batch (`uid == userId`, `role == 'OWNER'`, `status == 'ACTIVE'`, `getAfter(shops/{shopId}).ownerUid == uid`) or Platform Admin | Platform Admin; OR Self updating ONLY `['name', 'updatedAt']`; OR Shop `OWNER` updating non-ADMIN team members in same `shopId` (`role in ['OWNER','MANAGER','STAFF']`, `status`, `updatedAt`) | Denied (`false`) |
| `shopMemberships/{membershipId}` | Own membership (`uid == auth.uid`), Shop `OWNER`/`MANAGER` of same `shopId`, or Platform Admin | Atomic self-onboarding batch (`OWNER`), Shop `OWNER` for same `shopId` (`OWNER`/`MANAGER`/`STAFF`), or Platform Admin | Shop `OWNER` of same `shopId` (immutable `uid`, `shopId`; cannot assign `ADMIN`), or Platform Admin | Denied (`false`) |
| `products`, `suppliers`, `supplierProductMappings`, `reorderApprovals`, `purchaseOrders`, `grns`, `goodsReceipts`, `salesImports`, `salesRecords`, `catalogImports` | Active shop member (`shopId == caller.shopId`) or Platform Admin | Active `OWNER` / `MANAGER` / ops lead in same `shopId` (`shopId` non-empty & matches caller) or Platform Admin | Active `OWNER` / `MANAGER` / ops lead in same `shopId` (`shopId` immutable) or Platform Admin | Denied (`false` — soft delete via `isDeleted: true`) |
| `stocks`, `stockMovements`, `shopCounters`, `salesInvoices`, `salesReturns`, `returnsToVendor` | Active shop member (`shopId == caller.shopId`) or Platform Admin | Active shop member (`OWNER`/`MANAGER`/`STAFF`) in same `shopId` (`shopId` non-empty) or Platform Admin | Active shop member (`OWNER`/`MANAGER`/`STAFF`) in same `shopId` (`shopId` immutable) or Platform Admin | Denied (`false`) |
| `notifications/{id}` | Target `userId == auth.uid` (and matching `shopId` if set) or Platform Admin | Active shop member dispatching within own `shopId`, or Platform Admin | Target `userId == auth.uid` modifying ONLY `['read']`, or Platform Admin | Denied (`false`) |
| `auditLogEvents`, `auditLogs`, `audit_logs` | Active shop member matching doc `shopId`, or Platform Admin | Active shop member creating immutable record in own `shopId`, or Platform Admin | Denied (`false` — immutable audit trail) | Denied (`false`) |
| `material_categories`, `material_subcategories`, `material_types`, `uoms`, `material_sizes` | Any active authenticated user | Active `OWNER` / `MANAGER` / Platform Admin (`name` validated) | Platform Admin only | Denied (`false`) |
| `systemBackups`, `demoRequests`, `rolePermissions`, `userPermissions`, `permissionAuditLogs`, legacy Construction ERP collections | Platform Admin only (or scoped by `shopId` if `shopId` exists on legacy docs) | Platform Admin only | Platform Admin only | Platform Admin only |
| Default Catch-All `/{document=**}` | Denied (`false`) | Denied (`false`) | Denied (`false`) | Denied (`false`) |

---

## 3. Server-Side API Controls (`server.ts` & `olostepService.ts`)
- **Database Target Consistency:** Admin SDK Firestore calls MUST target `firebaseConfig.firestoreDatabaseId`, matching the client SDK.
- **User Provisioning & Password Reset:** Only authenticated Platform `ADMIN` or Shop `OWNER` (strictly locked to their own `req.user.shopId`, disallowing `ADMIN` creation or cross-tenant resets) may manage accounts; no simulated `200 OK` fallback when Admin SDK is uninitialized; minimum 8-character password enforcement.
- **Backup File Endpoints:** Filenames normalized via `path.basename` and confined to a dedicated backups directory (`ALLOWED_BACKUP_DIR`) with `.json` extension enforcement to block directory traversal.
- **SSRF Guard (`isValidWebSourceUrl`):** Rejects non-HTTP(S) schemes, `localhost`, loopback (`127.0.0.0/8`, `::1`), link-local/metadata (`169.254.0.0/16`), RFC1918 private IPv4 ranges, `0.0.0.0`, `.local`/`.internal` hostnames, and private IPv6 blocks (`fc00::/7`, `fe80::/10`, `::ffff:*`).
- **CORS:** Restricted to explicit allowlisted origins rather than wildcard `*`.
