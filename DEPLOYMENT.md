# KiranaReorderAgent — Production Deployment Guide

## 1. Prerequisites
- Node.js 18+ and npm installed.
- Firebase Project ID: `gen-lang-client-0883711283`
- Firestore Database ID: `ai-studio-kiranainventorym-e93a6e3b-4cfa-4afe-8808-08136ddd2ca0`
- Gemini API Key (optional, for AI Assistant intelligence).

## 2. Required Environment Variables
Configure `.env` in production with:
- `PORT=3000` (or host-assigned port)
- `NODE_ENV=production`
- `GEMINI_API_KEY="..."` (Optional for AI features)
- `FIREBASE_PROJECT_ID="gen-lang-client-0883711283"`
- `FIREBASE_CLIENT_EMAIL="..."` (Optional for Admin user management)
- `FIREBASE_PRIVATE_KEY="..."` (Optional for Admin user management)

## 3. Firebase Project Verification
Verify that `firebase-applet-config.json` points to:
- Project ID: `gen-lang-client-0883711283`
- Database ID: `ai-studio-kiranainventorym-e93a6e3b-4cfa-4afe-8808-08136ddd2ca0`

## 4. Dependency Installation
Run:
```bash
npm install
```

## 5. Production Build
Run:
```bash
npm run build
```
This builds the Vite frontend bundle into `/dist` and compiles `server.ts` to `dist/server.cjs`.

## 6. Server Startup
Run:
```bash
npm start
```
The server runs on port 3000 by default, serving both static frontend assets and secure Express API routes (`/api/*`).

## 7. Health Check Verification
Verify server liveness and dependency readiness:
- Liveness: `GET /api/health/live`
- Readiness: `GET /api/health/ready`
- Legacy compatibility: `GET /api/health`

Expected readiness response:
```json
{
  "status": "ready",
  "service": "KiranaReorderAgent",
  "checks": {
    "firebase": "ok"
  },
  "timestamp": "..."
}
```

## 8. Rollback Procedure
If a deployment regression occurs:
1. Revert to the previous git commit or container image.
2. Restart the Node.js server (`npm start`).
3. Verify `/api/health` returns status `ok`.

## 9. Backup & Recovery Guidance
- **Firestore Backup**: Use Google Cloud Firestore scheduled backups or export data to Google Cloud Storage periodically.
- **Data Retention**: Audit logs are append-only and retained indefinitely unless explicitly archived. Stock movements are immutable ledgers.
