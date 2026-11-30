# Kirana Inventory Management — Production Health Checks & Server Reliability

## 1. Liveness Endpoint (`GET /api/health/live`)
- **Purpose**: Determines whether the Node.js application process is alive and responsive.
- **HTTP Status Code**: `200 OK` when alive.
- **Behavior**: Returns minimal process status immediately without querying Firestore, calling Gemini, or executing expensive operations.
- **Response Format**:
  ```json
  {
    "status": "alive",
    "service": "KiranaReorderAgent",
    "version": "1.0.0",
    "timestamp": "2026-11-30T01:45:00.000Z"
  }
  ```

---

## 2. Readiness Endpoint (`GET /api/health/ready`)
- **Purpose**: Determines whether the application is ready to handle incoming traffic, checking core required dependencies.
- **HTTP Status Codes**:
  - `200 OK`: When core required dependencies (Firebase/Firestore) are healthy.
  - `503 Service Unavailable`: When Firebase/Firestore is unavailable or times out.
- **Behavior**: Executes a lightweight, bounded-time Firestore check (`listCollections()`) with a strict 2.5-second timeout.
- **Optional Integrations**: Gemini AI availability does not affect readiness; core inventory operations function independently of AI features.
- **Response Format (Healthy)**:
  ```json
  {
    "status": "ready",
    "service": "KiranaReorderAgent",
    "checks": {
      "firebase": "ok"
    },
    "timestamp": "2026-11-30T01:45:00.000Z"
  }
  ```
- **Response Format (Unhealthy)**:
  ```json
  {
    "status": "not_ready",
    "service": "KiranaReorderAgent",
    "checks": {
      "firebase": "unavailable"
    },
    "timestamp": "2026-11-30T01:45:00.000Z"
  }
  ```

---

## 3. Security & Authentication
- Health endpoints do not require interactive user authentication or bearer tokens.
- No secrets, environment variables, credentials, database contents, or stack traces are exposed.

---

## 4. Server Reliability & Graceful Shutdown
- **Signals Handled**: `SIGTERM` and `SIGINT`.
- **Behavior**:
  1. Stops accepting new incoming HTTP connections (`server.close()`).
  2. Allows active requests up to 10 seconds to finish processing.
  3. Safely closes active Firebase Admin application instances.
  4. Exits with status `0` upon clean shutdown (or `1` if timeout is exceeded).
