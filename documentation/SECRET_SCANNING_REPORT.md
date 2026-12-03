# Secret Scanning & Git Hygiene Report — KiranaReorderAgent

**Audit Date:** 2026-11-30  
**Target:** KiranaReorderAgent Workspace  
**Public Release Readiness:** **NOT READY** *(Pending credential rotation & authoritative full-history Gitleaks scan)*

---

## 1. Executive Summary
A comprehensive working-tree secret and Git hygiene audit was executed across all non-ignored files in the KiranaReorderAgent workspace.

- **Critical Working-Tree Finding (Remediated in Current Files):** 30 legacy root maintenance/recovery `.js` scripts contained hardcoded Firebase Authentication email and password literals passed to `signInWithEmailAndPassword(...)`. All 30 scripts have been remediated in the current working tree to read `process.env.KIRANA_SCRIPT_EMAIL` and `process.env.KIRANA_SCRIPT_PASSWORD` instead.
- **Git History Scan Status (`BLOCKED / NOT EXECUTED`):** The workspace container does not contain a `.git` repository (`fatal: not a git repository`) and `gitleaks` is not installed in the container environment. Therefore, full-history Git scanning could not be executed here and remains **REQUIRED** on the authoritative Git repository before public release.
- **Credential Rotation Required:** Because hardcoded Firebase Authentication credentials existed in the 30 maintenance scripts, that account's password **must be rotated immediately** in Firebase Authentication, regardless of whether those files are scrubbed from future commits.

---

## 2. Scanner Execution Summary

| Scan Method | Scope | Status | Result |
| :--- | :--- | :--- | :--- |
| `gitleaks git --verbose --redact` | Full Git commit history & deleted files | **NOT EXECUTED / BLOCKED** | `gitleaks` CLI not installed (`gitleaks: not found`) and workspace lacks `.git` history. |
| Redacted Workspace Pattern Scan (Pass 1 & 2) | 292 non-ignored files (`src/`, `server.ts`, root scripts, JSONs, docs) | **EXECUTED (PASS AFTER REMEDIATION)** | Initial scan found 30 scripts with hardcoded `signInWithEmailAndPassword` credentials; post-remediation scan confirmed 0 remaining hardcoded secrets. |
| `.gitignore` Verification (`git check-ignore`) | Ignore rules tested via isolated bare `GIT_DIR` | **EXECUTED (PASS)** | `.env`, `.env.*`, `*service-account*.json`, `*firebase-adminsdk*.json`, `*.pem`, `*.key`, `node_modules/`, `dist/`, `backups/`, and operational dumps verified ignored; `.env.example` verified trackable. |

---

## 3. Confirmed Findings (Redacted — No Secret Values Printed)

### 3.1 Real Credentials Exposed in Working Tree (Remediated in Current Files)
- **Rule / Type:** Hardcoded Firebase Authentication Email & Password (`signInWithEmailAndPassword`)
- **Severity:** **HIGH**
- **Location:** Current working tree (30 legacy root maintenance/diagnostic scripts):
  - `analyze_inventory_sources.js` (line 12)
  - `apply_financial_audit_corrections.js` (line 13)
  - `audit_all_collections.js` (line 12)
  - `check_all_collections.js` (line 12)
  - `check_default_db.js` (line 13)
  - `check_orgs.js` (line 12)
  - `check_users_audits.js` (lines 11, 12, 18)
  - `check_vendors.js` (line 12)
  - `complete_reconciliation_audit.js` (line 12)
  - `dump_audits.js` (line 12)
  - `execute_complete_recovery.js` (line 34)
  - `extract_mr_items.js` (line 12)
  - `find_collections.js` (lines 11, 12, 17)
  - `fix_and_validate_products.js` (line 12)
  - `inspect_audit_full.js` (line 12)
  - `inspect_audits_detail.js` (line 12)
  - `inspect_mph.js` (line 12)
  - `inspect_po_grn.js` (lines 11, 12, 17)
  - `inspect_vwr.js` (line 12)
  - `queryStocksWithAuth.js` (lines 12, 13, 19)
  - `restore_and_resolve_products.js` (line 12)
  - `restore_from_backup.js` (line 130)
  - `restore_project_shreyas.js` (line 12)
  - `restore_remaining_data.js` (line 29)
  - `restore_target_pos.js` (line 14)
  - `scan_all_products.js` (line 12)
  - `test_direct_doc.js` (line 12)
  - `test_inventory_dashboard_calc.js` (line 99)
  - `validate_project_fix.js` (line 12)
  - `verify_recovery_status.js` (line 12)
- **Status:** Replaced with `process.env.KIRANA_SCRIPT_EMAIL` and `process.env.KIRANA_SCRIPT_PASSWORD` in all 30 files.
- **Required Action:** Rotate the exposed Firebase Auth user's password immediately and check the authoritative Git history for prior commits containing these files.

---

## 4. Operational Dumps & PII Files Flagged for Exclusion
The following files contain operational Firestore snapshots, user emails, or customer/vendor phone numbers (no private keys or API secrets detected):
- `all_audit_logs_full.json` (contains emails)
- `audit_dump_complete.json` (contains emails and phone numbers)
- `po_approvals_audit.json`, `po_grn_audit_logs.json`, `product_audit_mentions.json` (contain emails)
- `backups/*` and root `all_*.json`, `final_*.json`, `current_pos_live.json`, `po_*.json`, `mr_items.json` (operational Firestore records)

**Action Taken:** Added `backups/`, `SiteFlow_Backup*.json`, `audit_dump_complete.json`, `all_*.json`, `final_*.json`, `current_pos_live.json`, `po_*.json`, `mr_items.json`, and `product_audit_mentions.json` to `.gitignore`.

---

## 5. False Positives & Intentional Public Config Verified

| File | Rule Triggered | Classification | Rationale |
| :--- | :--- | :--- | :--- |
| `firebase-applet-config.json:4` | Google API Key (`AIza...`) | **Intentional Public Config** | Standard Firebase Web SDK client configuration (`apiKey`, `projectId`, `appId`). Protected via Firebase Auth & `firestore.rules`. |
| `src/__tests__/env.test.ts` | PEM Header / Service Account Email | **False Positive (Test Fixture)** | Dummy synthetic strings (`test@example.com`, truncated `...` PEM string) used for unit testing `validateEnv()`. |
| `src/server/config/env.ts:68` | PEM Header | **False Positive (Validation Logic)** | Boundary validation string checking for `-----BEGIN PRIVATE KEY-----`. |
| `CONFIGURATION.md`, `ENVIRONMENT_CONFIGURATION.md`, `OPERATIONS.md`, `README.md` | PEM Header / Service Account Email | **False Positive (Documentation)** | Placeholder format examples (`admin@my-project.iam.gserviceaccount.com`). |
| `src/pages/AdminBackupRecoveryPage.tsx`, `src/services/backupService.ts`, `src/components/*`, `src/pages/SuppliersPage.tsx` | Email Literal | **False Positive (UI Placeholders)** | Input placeholder text and fallback display labels. |

---

## 6. Next Steps Before Public Release
1. **Rotate Credentials (`PENDING`):** Reset the password for the Firebase Auth account previously embedded in the 30 root maintenance scripts and revoke refresh tokens.
2. **Run Gitleaks on Authoritative Repo (`BLOCKED`):** Execute `gitleaks git --verbose --redact` against the full `.git` history once the authoritative `.git` repository is accessible.
3. **Verify Tracked/Staged Status of Operational Dumps (`NOT VERIFIABLE` here):** In the authoritative Git repository, verify `git ls-files` does not track any of the 25 operational JSON dumps/backups (`audit_dump_complete.json`, `all_*.json`, `po_*.json`, `backups/`, etc.) and scrub Git history if previously committed.
4. **Phase 6.1 Script & Policy Verification (`VERIFIED`):** All 30 remediated maintenance scripts were verified to read `KIRANA_SCRIPT_EMAIL` and `KIRANA_SCRIPT_PASSWORD`, fail safely when unset, and never log credentials. Runtime policy aligns to Node `>=20.0.0` (`.nvmrc`: `22`) and exact `npm` `10.9.9` (`v22.23.5` / `10.9.9` verified locally).

