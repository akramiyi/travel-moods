// scripts/circuit-test.js
// k6 Circuit Breaker Overload & Open-State Fallback Test for Travel Moods
// Usage:
//   $env:MOCK_TARGET_URL="http://127.0.0.1:8788"; npm run test:load:circuit
//   (Also accepts TARGET_URL or K6_TARGET)

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';

const TARGET_URL = (
  __ENV.MOCK_TARGET_URL ||
  __ENV.TARGET_URL ||
  __ENV.K6_TARGET ||
  'https://travelmoods.sbs'
).replace(/\/+$/, '');

const cbOpenCounter = new Counter('circuit_breaker_open_responses');

export const options = {
  vus: Number(__ENV.K6_CB_VUS || __ENV.K6_VUS || 10),
  duration: __ENV.K6_CB_DURATION || __ENV.K6_DURATION || '20s',
  thresholds: {
    http_req_duration: ['p(95)<500'],
    circuit_breaker_open_responses: ['count>=1'],
  },
};

export function triggerCircuitBreaker() {
  const res = http.get(
    `${TARGET_URL}/api/music/search?q=cb_probe_${__VU}&nocache=1`,
    { tags: { endpoint: 'circuit_probe' } }
  );
  const cbHeader = (
    res.headers['X-Circuit-Breaker'] ||
    res.headers['x-circuit-breaker'] ||
    ''
  ).toUpperCase();
  if (cbHeader === 'OPEN') {
    cbOpenCounter.add(1);
  }
  check(res, {
    'returns graceful 200 fallback under open circuit': (r) => r.status === 200,
  });
  sleep(0.1);
}

export default function () {
  triggerCircuitBreaker();
}

export function handleSummary(data) {
  const totalReqs = data.metrics.http_reqs ? data.metrics.http_reqs.values.count : 0;
  const p95 = data.metrics.http_req_duration ? data.metrics.http_req_duration.values['p(95)'] : 0;
  const cbOpen = data.metrics.circuit_breaker_open_responses
    ? data.metrics.circuit_breaker_open_responses.values.count
    : 0;

  const summaryText = [
    '\n=== Travel Moods k6 Circuit Breaker Test Summary ===',
    `Target          : ${TARGET_URL}`,
    `Total Requests  : ${totalReqs}`,
    `p95 Latency     : ${p95.toFixed(1)} ms (target < 500 ms)`,
    `CB OPEN Headers : ${cbOpen}`,
    '=====================================================\n',
  ].join('\n');

  return {
    stdout: summaryText,
  };
}
