# KiranaReorderAgent — Configuration Reference

This guide provides an exhaustive specification of all environment variables, validation rules, security classifications, and setup procedures for KiranaReorderAgent.

---

## 1. Centralized Typed Configuration Architecture

Environment configuration is parsed and validated by a single centralized module:
`src/server/config/env.ts`

### Key Design Principles
- **No Scattered `process.env` Access:** Server modules import validated settings from `env.ts` rather than reading raw `process.env`.
- **Fail-Fast Validation:** When the server boots (`server.ts`), `loadAndValidateConfig()` runs before initializing Express or Firebase. If required configuration is missing or malformed, the process exits immediately (`process.exit(1)`) with descriptive errors listing variable names only.
- **Zero Secret Leakage:** Validation error messages and logs never print private keys, API keys, or partial secret values.
- **Frontend Isolation:** None of the server secrets (`FIREBASE_PRIVATE_KEY`, `GEMINI_API_KEY`, `FIREBASE_CLIENT_EMAIL`) are ever exposed to the client bundle or prefixed with `VITE_`.

---

## 2. Environment Variables Specification

| Variable Name | Description | Environment | Required / Optional | Type | Secret? | Default / Example |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `NODE_ENV` | Application environment mode | Dev & Prod | Optional | String (`development` \| `production`) | No | `development` |
| `PORT` | TCP port on which Express listens | Dev & Prod | Optional | Number (1–65535) | No | `3000` |
| `APP_URL` | Base public URL for self-referential links | Dev & Prod | Optional | Valid URL string | No | `http://localhost:3000` |
| `FIREBASE_PROJECT_ID` | GCP / Firebase project identifier | Dev & Prod | Required in Prod; Optional in Dev | String | No | `gen-lang-client-0883711283` |
| `FIREBASE_CLIENT_EMAIL` | Service Account email for Firebase Admin SDK | Dev & Prod | Required in Prod; Optional in Dev | Email String | Yes | `firebase-adminsdk@...iam.gserviceaccount.com` |
| `FIREBASE_PRIVATE_KEY` | RSA Private Key for Firebase Admin SDK | Dev & Prod | Required in Prod; Optional in Dev | PEM String | Yes | `-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----` |
| `GEMINI_API_KEY` | Google Gemini API key for AI assistant features | Dev & Prod | Optional | String | Yes | `AIzaSy...` |

---

## 3. Detailed Variable Reference

### `NODE_ENV`
- **Purpose:** Controls runtime behaviors such as Vite middleware injection in development and strict credential validation in production.
- **Accepted Values:** `development`, `production`, `test`.
- **Default:** `development`.

### `PORT`
- **Purpose:** Specifies the port for the Node.js HTTP server.
- **Validation:** Must be an integer between `1` and `65535`. If an invalid string or out-of-range number is provided, validation fails with:
  `PORT is invalid (must be an integer between 1 and 65535).`
- **Default:** `3000`.

### `APP_URL`
- **Purpose:** Defines the root URL used for self-referential links, OAuth redirects, and API endpoints.
- **Default:** `http://localhost:${PORT}`.

### `FIREBASE_PROJECT_ID`
- **Purpose:** Identifies the target Firebase / Google Cloud project.
- **Behavior:** Strictly required when `NODE_ENV=production`. In development, required if other Firebase Admin credentials are provided.

### `FIREBASE_CLIENT_EMAIL`
- **Purpose:** The client email associated with the Firebase Admin service account.
- **Security:** Secret. Must never be shared or committed to source control.

### `FIREBASE_PRIVATE_KEY`
- **Purpose:** The RSA private key required for Firebase Admin SDK certificate authentication.
- **Security:** Highly sensitive secret.
- **Newline Normalization:** In environment variable storage, newline characters are frequently escaped as literal `\n`. The configuration loader automatically normalizes these via:
  ```typescript
  normalizedPrivateKey = rawPrivateKey.replace(/\\n/g, "\n");
  ```
- **PEM Validation:** The loader confirms that the key begins with `-----BEGIN PRIVATE KEY-----` and ends with `-----END PRIVATE KEY-----`. If either boundary is missing, startup is halted with:
  `FIREBASE_PRIVATE_KEY is malformed (missing PEM header or footer).`

### `GEMINI_API_KEY`
- **Purpose:** Authenticates calls to the Google Gemini API (`@google/genai`) for the conversational inventory assistant (`/api/ai/assistant`).
- **Optional Nature:** If this variable is omitted, the application operates normally with the AI assistant disabled (returns HTTP 503 from the AI endpoint). The core retail POS, inventory, orders, and reporting functions remain completely unaffected.

---

## 4. Local Development Setup

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. For basic local development, a minimal `.env` is sufficient:
   ```env
   NODE_ENV=development
   PORT=3000
   APP_URL=http://localhost:3000
   FIREBASE_PROJECT_ID=gen-lang-client-0883711283
   FIREBASE_CLIENT_EMAIL=
   FIREBASE_PRIVATE_KEY=
   GEMINI_API_KEY=
   ```
3. Start the server:
   ```bash
   npm run dev
   ```

---

## 5. Production Configuration Requirements

When running with `NODE_ENV=production`:
1. `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` **must** be present.
2. Fallback to unauthenticated client mode is disallowed in production.
3. If any required variable is missing, startup stops with an exit code of `1`.

Example of production error output:
```text
Configuration validation failed:
- FIREBASE_PROJECT_ID is missing.
- FIREBASE_CLIENT_EMAIL is missing.
- FIREBASE_PRIVATE_KEY is missing.
```

---

## 6. Safe Credential Handling

- **Never Commit Secrets:** `.gitignore` includes rules to block `.env`, `.env.*`, `service-account*.json`, and `*.pem` files.
- **Audit Tooling:** Run `git check-ignore -v .env` to verify that local environment files are ignored by Git.
- **Key Rotation:** If a service account private key or Gemini API key is accidentally exposed, immediately revoke it in the Google Cloud Console / Firebase Console and generate a new key.
