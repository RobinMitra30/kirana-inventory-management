# Phase 5 — Reproducible Dependency Installation Report

## 1. Initial Dependency Inconsistencies
Prior to Phase 5 remediation, running `npm ci --dry-run` failed with `npm error code EUSAGE` because `package.json` and `package-lock.json` were out of sync:
- `package-lock.json` had `@google/genai@1.52.0`, whereas `package.json` required `^3.6.1` (and `node_modules/@google/genai` was `3.6.1`).
- `package-lock.json` had `protobufjs@7.5.7` vs. required `protobufjs@7.6.6`.
- `package-lock.json` had `ws@8.20.0` vs. required `ws@8.23.1`.
- `package-lock.json` had `@protobufjs/eventemitter@1.1.0` vs. required `1.1.1`.
- `package-lock.json` had `@protobufjs/fetch@1.1.0` vs. required `1.1.1`.
- No `.npmrc` file existed in the repository.
- `bun.lock` existed alongside `package-lock.json`, while `npm` is used for package scripts and builds.
- `vite` (`^6.2.3`) appears in both `dependencies` and `devDependencies` (preserved as-is to avoid unnecessary changes).

---

## 2. Files Modified / Created
- **Modified:**
  - `package.json` — Added `engines` (`node >=20.0.0`, `npm: "10.9.9"`) and `packageManager` (`npm@10.9.9`).
  - `package-lock.json` — Synchronized to `package.json` via `npm install --package-lock-only`.
  - `README.md` — Documented supported Node.js/npm versions, `npm ci` clean installation, verification commands, and common installation troubleshooting.
  - `OPERATIONS.md` — Added Section 6.4 covering reproducible `npm ci` installation and troubleshooting.
- **Created:**
  - `.nvmrc` — Pinned Node.js major version `22`.
  - `DEPENDENCY_AUDIT.md` — Detailed dependency lockfile and `npm audit` vulnerability analysis.
  - `PHASE_5_DEPENDENCY_REPORT.md` — This Phase 5 report.

---

## 3. Package Version Changes and Reasons
- **Direct dependencies in `package.json`:** No dependency version ranges were modified, upgraded, or downgraded.
- **Lockfile resolution (`package-lock.json`):** Updated via `npm install --package-lock-only` solely to bring `@google/genai` (`3.6.1`) and its transitive dependencies (`protobufjs`, `ws`, `@protobufjs/eventemitter`, `@protobufjs/fetch`) into sync with `package.json`.
- **`--force` / `--legacy-peer-deps`:** Not used. Peer dependencies resolved cleanly.

---

## 4. Node.js and npm Version Requirements
- **Active Environment Verified:** Node.js `v22.23.5`, npm `10.9.9`.
- **Configured Constraints (`package.json`):**
  - `"engines": { "node": ">=20.0.0", "npm": "10.9.9" }`
  - `"packageManager": "npm@10.9.9"`
- **`.nvmrc`:** `22`

---

## 5. Clean Installation (`rm -rf node_modules && npm ci`) Result
- **Status:** **PASS**
- **Command Executed:** `rm -rf node_modules && npm ci`
- **Actual Output Summary:**
  - `added 807 packages, and audited 808 packages in 32s`
  - Completed with exit code `0` and zero `package-lock.json` synchronization errors.
  - Installation did not require any `.env` secrets, Firebase credentials, or machine-specific paths.

---

## 6. Automated Test Result (`npm test`)
- **Status:** **PASS**
- **Executed After Clean `npm ci`:**
  - `src/__tests__/env.test.ts`: `Passed: 10, Failed: 0`
  - `src/__tests__/health.test.ts`: `Passed=7, Failed=0` (synchronous summary) + 2 async failure/timeout assertions `[PASS]` = 9 assertions passed, 0 failed.
  - `src/__tests__/kirana.test.ts`: `Passed=17, Failed=0`
  - `src/__tests__/posInvoicePdf.test.ts`: `Passed=11, Failed=0`
- **External Credentials Note:** All four test suites run cleanly with zero production Firebase or live Gemini API credentials required (external services are isolated/mocked). Live Firestore/Gemini integration paths in `server.ts` were **NOT TESTED** against production services during this phase.

---

## 7. TypeScript Check Result (`npm run lint`)
- **Status:** **PASS**
- **Command:** `tsc --noEmit`
- **Result:** Completed with exit code `0` and zero TypeScript errors after `npm ci`.

---

## 8. Production Build Result (`npm run build` / `compile_applet`)
- **Status:** **PASS**
- **Result:** Frontend Vite bundle and backend `esbuild server.ts` compilation succeeded cleanly after `npm ci` (exit code `0`).

---

## 9. `npm audit` Findings
- **Command Executed:** `npm audit` / `npm audit --json`
- **Total Vulnerabilities:** `53` (`Critical: 2`, `High: 21`, `Moderate: 26`, `Low: 4`).
- **Breaking Upgrade Identified:** `uuid` (`<11.1.1`, Moderate) via `firebase-admin` -> `@google-cloud/firestore` -> `google-gax` requires `firebase-admin@14.5.1` (`isSemVerMajor: true`). `npm audit fix --force` was intentionally **NOT** run.
- **Unpatched Upstream Package:** `xlsx` (`0.18.5`, High) has no fix available on the public npm registry (`fixAvailable: false`).
- **Full Breakdown:** Documented per package, path, severity, fix availability, breaking flag, and mitigation in `DEPENDENCY_AUDIT.md`.

---

## 10. Remaining Vulnerabilities or Blockers
- **53 `npm audit` advisories remain** in `package-lock.json` (primarily dev/build-time tooling, unpatched `xlsx@0.18.5`, and `firebase-admin@13.9.0` transitive `uuid` dependency). None were force-upgraded to avoid breaking changes.
- **Cross-OS Verification:** Clean install was executed on Linux (`v22.23.5`); Windows native execution is **NOT TESTED** in this container environment (though lockfile includes cross-platform optional binaries for `@esbuild/*`, `@rollup/rollup-*`, `@tailwindcss/oxide-*`, and `@napi-rs/canvas-*`).
- **`bun.lock` coexistence:** Legacy `bun.lock` remains untouched in the repo root while `npm` + `package-lock.json` is the verified installation workflow.

---

## 11. Production Firebase Data Confirmation
- **Confirmed:** No production Firebase data, Firestore collections, Firebase project configuration (`firebase-applet-config.json`), or Firestore rules (`firestore.rules`) were modified. Nothing was deployed or pushed to GitHub.
