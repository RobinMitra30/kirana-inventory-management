# KiranaReorderAgent — Operations & Reliability Runbook

This runbook covers operational management, health check probes, graceful shutdown mechanics, hosting platform integration, and incident troubleshooting for KiranaReorderAgent.

---

## 1. Application Startup Lifecycle

```mermaid
flowchart TD
    Start([Node.js Process Starts]) --> LoadEnv[Load .env via dotenv]
    LoadEnv --> ValidateConfig[Execute loadAndValidateConfig]
    
    ValidateConfig --> ConfigValid{Valid?}
    ConfigValid -- No --> PrintErrors[Log Variable Names Only] --> ExitFail[process.exit 1]
    
    ConfigValid -- Yes --> CheckAdmin[Inspect Firebase Admin Credentials]
    CheckAdmin --> InitAdmin[Initialize Firebase Admin SDK]
    
    InitAdmin --> MountRoutes[Mount Express Routes & API Middleware]
    MountRoutes --> CheckEnvMode{NODE_ENV == production?}
    
    CheckEnvMode -- No --> MountVite[Mount Vite Dev Middlewares]
    CheckEnvMode -- Yes --> ServeStatic[Serve Precompiled dist/ Static Assets]
    
    MountVite --> Listen[Listen on 0.0.0.0:PORT]
    ServeStatic --> Listen
    Listen --> RegisterSignals[Register SIGTERM & SIGINT Handlers]
    RegisterSignals --> Ready([Ready to Handle Traffic])
```

---

## 2. Health Check Endpoints

KiranaReorderAgent provides two distinct health check endpoints designed for cloud platforms, container orchestrators (Kubernetes), and load balancers.

### 2.1 Liveness Probe (`GET /api/health/live`)
- **Objective:** Assesses whether the process is alive, unblocked, and capable of processing the event loop.
- **Probe Frequency:** Every 5–10 seconds.
- **Dependency Isolation:** Executes zero database queries, network calls, or AI operations.
- **HTTP Status Code:** `200 OK`
- **Response Payload:**
  ```json
  {
    "status": "alive",
    "service": "KiranaReorderAgent",
    "version": "1.0.0",
    "timestamp": "2026-11-30T02:00:00.000Z"
  }
  ```

### 2.2 Readiness Probe (`GET /api/health/ready`)
- **Objective:** Assesses whether backing dependencies are reachable and the server can safely handle end-user requests.
- **Probe Frequency:** Every 10–15 seconds.
- **Check Details:**
  - Performs a bounded-time Firestore check (`admin.firestore().listCollections()`).
  - Strict **2500ms timeout** via `Promise.race()` to avoid hanging probes.
  - In development when Firebase Admin credentials are omitted, returns `"ok_client_mode"` to allow local workflows.
  - **Gemini AI Exclusion:** Because Gemini AI is an optional enhancement, AI availability is excluded from readiness evaluation.
- **HTTP Status Codes:**
  - `200 OK`: When Firestore responds within the 2.5s window.
  - `503 Service Unavailable`: When Firebase is unavailable or the check times out.
- **Healthy Response (200 OK):**
  ```json
  {
    "status": "ready",
    "service": "KiranaReorderAgent",
    "checks": {
      "firebase": "ok"
    },
    "timestamp": "2026-11-30T02:00:00.000Z"
  }
  ```
- **Unhealthy Response (503 Service Unavailable):**
  ```json
  {
    "status": "not_ready",
    "service": "KiranaReorderAgent",
    "checks": {
      "firebase": "unavailable"
    },
    "timestamp": "2026-11-30T02:00:00.000Z"
  }
  ```

---

## 3. Cloud & Hosting Platform Configuration

### 3.1 Kubernetes Deployment Probes
```yaml
livenessProbe:
  httpGet:
    path: /api/health/live
    port: 3000
  initialDelaySeconds: 5
  periodSeconds: 10
  timeoutSeconds: 2
  failureThreshold: 3

readinessProbe:
  httpGet:
    path: /api/health/ready
    port: 3000
  initialDelaySeconds: 10
  periodSeconds: 15
  timeoutSeconds: 3
  failureThreshold: 2
```

### 3.2 Google Cloud Run Health Configuration
In Google Cloud Run services:
- **Port:** `3000` (or injected via `$PORT`)
- **Health Check Path:** `/api/health/live`
- **Grace Period:** 10 seconds

---

## 4. Graceful Shutdown Behavior

The server listens for `SIGTERM` (standard container termination) and `SIGINT` (manual interrupt / Ctrl+C):

1. **Signal Interception:** Catches the shutdown signal and logs:
   `Received SIGTERM. Starting graceful shutdown...`
2. **Close Connection Pool:** Invokes `server.close()`, which stops accepting new HTTP connections while allowing in-flight requests to complete.
3. **Clean Up Firebase Admin:** Calls `Promise.all(admin.apps.map(app => app.delete()))` to gracefully terminate persistent Firestore streaming connections.
4. **Safety Timeout:** Sets a hard 10-second timeout. If active connections fail to close within 10 seconds, the process forcibly exits with code `1`.
5. **Clean Exit:** Exits with code `0` upon clean resource cleanup.

---

## 5. Operational Verification Commands

Test health endpoints locally:

```bash
# Verify process liveness
curl -i http://localhost:3000/api/health/live

# Verify dependency readiness
curl -i http://localhost:3000/api/health/ready

# Verify legacy compatibility endpoint
curl -i http://localhost:3000/api/health
```

---

## 6. Troubleshooting Guide

### 6.1 Server Exits with Configuration Validation Error
- **Symptom:** Process terminates with exit code 1 immediately upon launch.
- **Log Message:** `Configuration validation failed: - FIREBASE_PRIVATE_KEY is malformed...`
- **Remediation:**
  - Verify that the private key in `.env` includes both `-----BEGIN PRIVATE KEY-----` and `-----END PRIVATE KEY-----`.
  - Ensure escaped newlines (`\n`) are preserved properly without unescaped literal carriage returns breaking the string.

### 6.2 Readiness Returns 503
- **Symptom:** Load balancer reports 503 from `/api/health/ready`.
- **Causes:**
  1. Firestore latency exceeded 2500ms timeout.
  2. Firebase Admin credentials are unauthenticated or revoked.
  3. Network egress from the container to Google Cloud APIs is blocked.
- **Remediation:** Test internet egress and verify Firebase service account status in Google Cloud IAM.

### 6.3 AI Assistant Returns 503
- **Symptom:** AI chat panel reports assistant unavailable.
- **Cause:** `GEMINI_API_KEY` is not configured in `.env`.
- **Note:** Core inventory, POS billing, and purchase orders continue to operate normally.

### 6.4 Reproducible Dependency Installation (`npm ci`)
- **Runtime Requirement:** Node.js `>=20.0.0` (`.nvmrc` pinned to `22`) and exact `npm` `10.9.9` (`"engines.npm": "10.9.9"`, `"packageManager": "npm@10.9.9"`).
- **Clean Install Command:** Always use `npm ci` in CI/CD pipelines and clean checkouts to install the exact dependency tree locked in `package-lock.json`.
- **No Secrets Required for Install:** `npm ci`, `npm run lint`, and `npm run build` do not require Firebase credentials or `.env` secrets.
- **Troubleshooting:** Do not use `--force` or `--legacy-peer-deps`. If `package.json` and `package-lock.json` diverge after intentional package edits, run `npm install --package-lock-only` and re-verify with `npm ci`. See [DEPENDENCY_AUDIT.md](DEPENDENCY_AUDIT.md) for full details.

