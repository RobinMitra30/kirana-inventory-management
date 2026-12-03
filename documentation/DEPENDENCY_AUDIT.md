# KiranaReorderAgent — Dependency Security & Compatibility Audit

## 1. Audit Overview
- **Audit Date:** 2026-11-30
- **Package Manager:** `npm` v10.9.9 (`packageManager: npm@10.9.9`, `engines.npm: >=9.0.0`)
- **Runtime Target:** Node.js `>=20.0.0` (active environment: `v22.23.5`, `.nvmrc`: `22`)
- **Packages Audited:** 808 installed packages via `npm ci` (941 total resolved in lockfile across optional platform binaries)

---

## 2. Lockfile Synchronization & Resolution

### Initial Inconsistencies Detected
Prior to Phase 5, `npm ci` failed with `EUSAGE` because `package.json` and `package-lock.json` were out of sync:
- `@google/genai`: `package.json` specified `^3.6.1` while `package-lock.json` held `1.52.0`.
- `protobufjs`: lockfile held `7.5.7` instead of `7.6.6`.
- `ws`: lockfile held `8.20.0` instead of `8.23.1`.
- `@protobufjs/eventemitter`: lockfile held `1.1.0` instead of `1.1.1`.
- `@protobufjs/fetch`: lockfile held `1.1.0` instead of `1.1.1`.
- Additional observations:
  - `.npmrc` is not present in the repository.
  - `vite` (`^6.2.3`) is declared in both `dependencies` and `devDependencies` (preserved as-is to avoid unnecessary dependency edits).
  - `bun.lock` remains present alongside `package-lock.json`, while `npm` is the canonical package manager for scripts and clean `npm ci` builds.

### Remediation Applied
- Synchronized `package-lock.json` to `package.json` using `npm install --package-lock-only` (without deleting `package-lock.json` or upgrading unrelated packages).
- Added explicit `engines` (`node >=20.0.0`, `npm >=9.0.0`) and `packageManager` (`npm@10.9.9`) in `package.json`.
- Created `.nvmrc` (`22`).
- Verified clean reproducible installation by deleting `node_modules` (`rm -rf node_modules`) and executing `npm ci` cleanly (`added 807 packages, and audited 808 packages in 32s`).

---

## 3. Dependency Security Audit (`npm audit`)

### Severity Summary
- **Total Vulnerabilities:** 53
  - **Critical:** 2
  - **High:** 21
  - **Moderate:** 26
  - **Low:** 4

---

## 4. Significant Vulnerabilities Classification & Analysis

### 4.1 Critical Severity

| Affected Package | Dependency Path | Severity | Available Fix | Breaking Fix? | Recommended Action |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `proxy-addr` (`1.1.0 - 2.0.7`) | `express` -> `proxy-addr` | Critical | `npm audit fix` | No (`isSemVerMajor: false`) | **Low Runtime Impact:** KiranaReorderAgent does not rely on `trust proxy` IP subnet filtering for access control (auth uses Firebase ID tokens). Update via non-breaking `npm audit fix` during routine maintenance and re-test Express startup. |
| `websocket-driver` (`<=0.7.4`) | Transitive dev/tooling path | Critical | `npm audit fix` | No (`isSemVerMajor: false`) | **No Production Impact:** WebSockets are not used in production APIs or Firestore transport. Safe to patch via non-breaking update during routine maintenance. |

### 4.2 High Severity (Direct & Significant Transitive)

| Affected Package | Dependency Path | Severity | Available Fix | Breaking Fix? | Recommended Action |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `xlsx` (`*`, installed `0.18.5`) | Direct (`xlsx`) | High | **No fix available** (`fixAvailable: false`) | N/A | **Mitigated by Usage Scope:** SheetJS ceased publishing patches to npm (`0.18.5`). Used only for client-side Excel exports and admin-gated sales imports. Do not parse untrusted public spreadsheets; evaluate migrating to `exceljs` in a future feature phase. |
| `pdfjs-dist` (`>=5.6.83 <6.2.108`) | Direct (`pdfjs-dist`) | High | `npm audit fix` | No (`isSemVerMajor: false`) | **Low Production Impact:** PDF generation uses `jspdf`; `pdfjs-dist` is not exposed to untrusted public PDF uploads. Upgrade to `>=6.2.108` in maintenance cycle. |
| `vite` (`<=6.4.3`) | Direct (`vite`) | High | `npm audit fix` | No (`isSemVerMajor: false`) | **Dev-Server Only:** Dev middleware advisories (such as Windows path handling) do not impact production `dist/server.cjs`. Upgrade Vite 6.x patch when convenient. |
| `react-router` (`6.0.0 - 7.18.1`) / `react-router-dom` | `react-router-dom` -> `react-router` | High | `npm audit fix` | No (`isSemVerMajor: false`) | **Low Runtime Impact:** App runs as a client-side SPA without React Router SSR/RSC form actions. Schedule non-breaking patch update. |
| `zod` (`<4.6.6`) | Direct (`zod`) and `shadcn` -> `zod` | High | `npm audit fix` | No (`isSemVerMajor: false`) | **Low Runtime Impact:** Memory exhaustion only on oversized constrained collections. Schedule patch upgrade to `>=4.6.6`. |
| `shadcn` (`2.0.0 - 4.23.0`) | Direct (`shadcn`) | High | `npm audit fix` | No (`isSemVerMajor: false`) | **CLI/Tooling Only:** Not executed in runtime server or client bundle. |
| `postcss` (`<=8.5.22`) / `source-map-js` (`<=1.2.1`) | Build CSS pipeline | High | `npm audit fix` | No (`isSemVerMajor: false`) | **Build-Time Only:** Not exposed in runtime execution. |
| `body-parser`, `@fastify/busboy`, `@grpc/grpc-js`, `@modelcontextprotocol/sdk`, `brace-expansion`, `browserslist`, `fast-uri`, `form-data`, `hono`, `ip-address`, `js-yaml`, `nanoid`, `node-forge` | Transitive dependency paths | High | `npm audit fix` | No (`isSemVerMajor: false`) | Review and apply non-breaking lockfile updates in a dedicated dependency maintenance release after full regression testing. |

### 4.3 Moderate & Low Severity (Direct & Key Transitive)

| Affected Package | Dependency Path | Severity | Available Fix | Breaking Fix? | Recommended Action |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `firebase-admin` (`12.1.1 - 13.10.0`) via `uuid` (`<11.1.1`) | `firebase-admin` -> `@google-cloud/firestore` -> `google-gax` -> `uuid` | Moderate | `npm audit fix --force` -> `firebase-admin@14.5.1` | **Yes (`isSemVerMajor: true`)** | **Do NOT force upgrade:** Upgrading to `firebase-admin@14.x` is a breaking major change. Current `firebase-admin@13.9.0` does not pass untrusted buffers to `uuid` v3/v5/v6. |
| `typescript-eslint` (`<=8.72.2`) | Direct devDependency | Moderate | `npm audit fix` | No | Dev-only linting dependency; zero production impact. |
| `esbuild` (`0.27.3 - 0.28.0`) | Direct devDependency / `tsx` -> `esbuild` | Low | `npm audit fix` | No | Build/dev runtime tooling only; zero production runtime exposure. |

---

## 5. Remediation Policy
- `npm audit fix --force` was **not** executed because it forces a breaking major upgrade (`firebase-admin@14.5.1`) and risks breaking compatibility across the tested stack.
- Lockfile determinism (`npm ci`) was prioritized and verified across clean `node_modules` removal, automated tests, TypeScript check, and production build.
