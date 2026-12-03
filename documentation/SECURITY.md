# Security Policy & Git Hygiene Standards — KiranaReorderAgent

## 1. Secret Management Rules
1. **Never Hardcode Credentials:** Passwords, RSA private keys, service account emails, OAuth tokens, and API keys (`GEMINI_API_KEY`, `FIREBASE_PRIVATE_KEY`, `FIREBASE_CLIENT_EMAIL`) must never be hardcoded in application source code, maintenance scripts, tests, or documentation.
2. **Server-Side Isolation Only:**
   - Privileged credentials must only be read on the Node.js backend via `src/server/config/env.ts`.
   - Never prefix secret environment variables with `VITE_` or import them into `src/` browser code.
   - Public client configuration (`firebase-applet-config.json`) contains only Firebase Web SDK identifiers and relies on Firebase Authentication and `firestore.rules` for access control.
3. **Environment Variable Usage in Maintenance Scripts:** Operational or diagnostic Node.js scripts must read authentication credentials from environment variables (e.g., `KIRANA_SCRIPT_EMAIL`, `KIRANA_SCRIPT_PASSWORD`, `FIREBASE_PRIVATE_KEY`) and fail fast if unset.

---

## 2. `.env` Handling Policy
- **Local Development:** Copy `.env.example` to `.env` and populate secrets locally.
- **Ignore Enforcement:** `.gitignore` ignores `.env` and all `.env.*` variants while keeping `!.env.example` trackable.
- **`.env.example` Rules:** Must contain placeholders or safe local defaults (`PORT=3000`, `NODE_ENV=development`, `APP_URL=http://localhost:3000`) only. Never copy real keys, tokens, or service account details into `.env.example`.

---

## 3. Gitleaks Full-History Secret Scanning Procedure

Before pushing to any public repository or cutting a public release, run Gitleaks across the full Git history (including deleted files and past commits):

### Installation
```bash
# macOS (Homebrew)
brew install gitleaks

# Linux (Binary release / apt / container)
# Verify installation:
gitleaks version
```

### Full-History Scan Commands
```bash
# Scan complete Git history (all commits, branches, and deleted files) with secret redaction
gitleaks git --verbose --redact --report-format json --report-path gitleaks-history-report.json

# Scan current working directory & untracked files with secret redaction
gitleaks dir --verbose --redact --report-format json --report-path gitleaks-dir-report.json
```
> **Important:** Always use `--redact` so secret values are never printed to terminal logs or CI artifacts. Delete generated report files (`*.json`) after review or keep them out of Git.

---

## 4. Credential Rotation Procedure

If any credential is exposed in the working tree or Git commit history:
1. **Assume Compromise Immediately:** Deleting a secret in a newer commit does **not** remove it from Git history.
2. **Revoke & Rotate:**
   - **Firebase Auth User Passwords:** Reset the exposed user password immediately in Firebase Console -> Authentication -> Users (or revoke refresh tokens via Admin SDK).
   - **Firebase Service Account Keys:** Revoke/delete the exposed private key in Google Cloud Console -> IAM & Admin -> Service Accounts -> Keys, then generate a new key and inject it via secure runtime secrets.
   - **Gemini API Keys:** Delete/regenerate the compromised key in Google AI Studio / Google Cloud Console -> APIs & Services -> Credentials.
3. **Purge Git History (Owner-Approved Manual Step):**
   - If the authoritative Git repository contains historical commits with secrets, rewrite history cleanly using `git filter-repo` (never blindly without team coordination), force-push to the private remote only after team alignment, and re-run `gitleaks git --verbose --redact` to confirm zero remaining historical hits.

---

## 5. Git Hygiene Checklist Before Public Release
- [ ] Confirm `git check-ignore -v .env .env.production .env.local` shows all `.env*` files are ignored.
- [ ] Confirm `git check-ignore -v .env.example` shows `.env.example` is NOT ignored.
- [ ] Confirm `*service-account*.json`, `*firebase-adminsdk*.json`, `*.pem`, `*.key`, `*.p12`, `node_modules/`, `dist/`, and `backups/` are ignored.
- [ ] Confirm `git ls-files` contains zero `.env` files, service-account JSONs, backups, or operational PII dumps.
- [ ] Run `gitleaks git --verbose --redact` on the authoritative Git repo and confirm 0 findings.
- [ ] Confirm all exposed credentials have been rotated before flipping repository visibility to public.

---

## 6. Runtime Policy & Script Verification Standards
- **Supported Runtime Policy:** Node.js `>=20.0.0` (`.nvmrc`: `22`) and exact `npm` `10.9.9` (`"engines.npm": "10.9.9"`, `"packageManager": "npm@10.9.9"`).
- **Maintenance Script Guardrails:** Operational scripts must never hardcode credentials, must fail fast when `KIRANA_SCRIPT_EMAIL` / `KIRANA_SCRIPT_PASSWORD` are unset, and must never log credential values.
- **Operational Data Dumps:** Exported Firestore audit/backup JSONs (`audit_dump_complete.json`, `all_*.json`, `po_*.json`, `backups/`) contain operational business records/PII and are excluded via `.gitignore`; archive or remove them from working trees before public sharing.

