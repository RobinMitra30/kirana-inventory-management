import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend, Rate, Counter } from 'k6/metrics';

// Custom Prometheus/k6 performance metrics
const ttfbTrend = new Trend('kirana_ttfb_ms');
const durationTrend = new Trend('kirana_req_duration_ms');
const errorRate = new Rate('kirana_error_rate');
const transactionCounter = new Counter('kirana_total_transactions');

// Configurable environment parameters
const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';
const TARGET_VUS = parseInt(__ENV.VUS || '100', 10);
const DURATION = __ENV.DURATION || '30s';
const RAMP_TIME = __ENV.RAMP_TIME || '10s';

export const options = {
  stages: [
    { duration: RAMP_TIME, target: TARGET_VUS }, // Ramp-up
    { duration: DURATION, target: TARGET_VUS },  // Steady-state load
    { duration: '5s', target: 0 }                // Graceful ramp-down
  ],
  thresholds: {
    // Engineering Acceptance Targets
    'http_req_duration': ['p(95)<1000', 'p(99)<2000'],
    'kirana_error_rate': ['rate<0.01'], // Error rate under 1%
  },
};

export default function () {
  const vuId = __VU;
  const iterId = __ITER;
  const requestId = `k6_req_${vuId}_${iterId}_${Date.now()}`;

  const headers = {
    'Accept': 'application/json',
    'X-Request-ID': requestId,
    'X-Test-VU': String(vuId),
  };

  // Scenario 1: Health Liveness (Lightweight baseline)
  const resLive = http.get(`${BASE_URL}/api/health/live`, { headers });
  ttfbTrend.add(resLive.timings.waiting);
  durationTrend.add(resLive.timings.duration);
  transactionCounter.add(1);

  const checkLive = check(resLive, {
    'live status is 200': (r) => r.status === 200,
    'live payload has status alive': (r) => {
      try {
        const body = JSON.parse(r.body);
        return body.status === 'alive';
      } catch {
        return false;
      }
    },
  });
  errorRate.add(!checkLive);

  sleep(0.05);

  // Scenario 2: Service Readiness check
  const resReady = http.get(`${BASE_URL}/api/health`, { headers });
  ttfbTrend.add(resReady.timings.waiting);
  durationTrend.add(resReady.timings.duration);
  transactionCounter.add(1);

  const checkReady = check(resReady, {
    'health status is 200': (r) => r.status === 200,
  });
  errorRate.add(!checkReady);

  sleep(0.05);

  // Scenario 3: Supplier Intelligence Configuration Status
  const resStatus = http.get(`${BASE_URL}/api/supplier-intelligence/status`, { headers });
  ttfbTrend.add(resStatus.timings.waiting);
  durationTrend.add(resStatus.timings.duration);
  transactionCounter.add(1);

  const checkStatus = check(resStatus, {
    'intelligence status is 200': (r) => r.status === 200,
  });
  errorRate.add(!checkStatus);

  // Realistic kirana user think time between interactions
  sleep(0.5 + Math.random() * 0.5);
}
