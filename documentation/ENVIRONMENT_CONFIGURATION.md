# Kirana Inventory Management — Environment Configuration & Architecture

## 1. Configuration Architecture
Kirana Inventory Management uses a centralized, typed environment configuration and fail-fast startup validation module located at `src/server/config/env.ts`.
- **Centralized Parsing**: All environment variables are read and parsed through `validateEnv()`.
- **Fail-Fast Validation**: On server startup, `loadAndValidateConfig()` runs before initializing Express or Firebase Admin services. If any configuration error exists, startup is immediately aborted with a non-zero exit code and clear diagnostic error messages listing variable names only.
- **Secret Protection**: Private keys, API keys, and service account credentials are never logged or exposed in error messages.

---

## 2. Environment Variable Reference Table

| Variable Name | Purpose | Required / Optional | Secret / Non-Secret | Example / Default |
| :--- | :--- | :--- | :--- | :--- |
| `NODE_ENV` | Runtime environment (`development` or `production`) | Optional | Non-Secret | `development` |
| `PORT` | HTTP server port number | Optional | Non-Secret | `3000` |
| `APP_URL` | Base URL for self-referential links and callbacks | Optional | Non-Secret | `http://localhost:3000` |
| `FIREBASE_PROJECT_ID` | Firebase project identifier | Required in Prod / Optional in Dev | Non-Secret | `my-kirana-store` |
| `FIREBASE_CLIENT_EMAIL` | Firebase Admin service account email | Required in Prod / Optional in Dev | Secret | `admin@project.iam.gserviceaccount.com` |
| `FIREBASE_PRIVATE_KEY` | Firebase Admin RSA private key | Required in Prod / Optional in Dev | Secret | `-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----` |
| `GEMINI_API_KEY` | Google Gemini API key for AI assistant | Optional | Secret | `AIzaSy...` |

---

## 3. Local Setup Instructions
1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Populate required development values in `.env`.
3. Start development server:
   ```bash
   npm run dev
   ```

---

## 4. Production Configuration Requirements
When `NODE_ENV=production`:
- `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` are strictly mandatory.
- Invalid PEM keys or missing variables cause an immediate fail-fast startup exit.

---

## 5. Safe Credential Handling & Troubleshooting
- **Escaped Newlines**: Firebase private keys stored with literal `\n` characters are automatically normalized to real newline characters before certificate initialization.
- **Troubleshooting**: If startup fails with configuration errors, check server stderr for the specific variable names failing validation and ensure `.env` values are correctly formatted.
