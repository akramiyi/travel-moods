// scripts/load-test.js
// k6 Backend Load & Circuit Breaker Test for Travel Moods
// Usage:
//   Default 100 VUs x 5m mix:
//     k6 run scripts/load-test.js
//   Safe smoke run (e.g. against local wrangler/vite or low VU quota check):
//     K6_VUS=10 K6_DURATION=30s k6 run scripts/load-test.js
//   Mocked Circuit Breaker overload trigger test:
//     SCENARIO=circuit MOCK_TARGET_URL=http://127.0.0.1:8788 k6 run scripts/load-test.js

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

const TARGET_URL = (__ENV.TARGET_URL || 'https://travelmoods.sbs').replace(/\/+$/, '');
const MOCK_TARGET_URL = (__ENV.MOCK_TARGET_URL || TARGET_URL).replace(/\/+$/, '');
const SCENARIO_MODE = (__ENV.SCENARIO || 'load').toLowerCase();
const VUS = Number(__ENV.K6_VUS || 100);
const DURATION = __ENV.K6_DURATION || '5m';

const cacheHitRate = new Rate('cache_hit_rate');
const appErrorRate = new Rate('app_error_rate');
const rateLimitedCounter = new Counter('waf_rate_limited_429');
const cbOpenCounter = new Counter('circuit_breaker_open_responses');
const searchLatency = new Trend('endpoint_search_ms', true);
const resolveLatency = new Trend('endpoint_resolve_ms', true);
const tracksLatency = new Trend('endpoint_tracks_ms', true);
const recoLatency = new Trend('endpoint_recommendations_ms', true);

const SEARCH_QUERIES = ['arijit singh', 'faded alan walker', 'atif aslam', 'saiyaara', 'tum hi ho'];
const RESOLVE_IDS = ['WsHtbZuu', 'ZyWQEqq7', 'B6d7Dnf9', 'rE_g9GJw', 'BPQTGcTh'];

const scenarios =
  SCENARIO_MODE === 'circuit'
    ? {
        circuit_breaker_trigger: {
          executor: 'constant-vus',
          vus: Number(__ENV.K6_CB_VUS || 10),
          duration: __ENV.K6_CB_DURATION || '20s',
          exec: 'triggerCircuitBreaker',
        },
      }
    : {
        api_workload_mix: {
          executor: 'constant-vus',
          vus: VUS,
          duration: DURATION,
          exec: 'weightedWorkload',
        },
      };

export const options = {
  scenarios,
  thresholds:
    SCENARIO_MODE === 'circuit'
      ? {
          http_req_duration: ['p(95)<500'],
          circuit_breaker_open_responses: ['count>=1'],
        }
      : {
          http_req_duration: ['p(95)<1500'],
          http_req_failed: ['rate<0.01'],
          app_error_rate: ['rate<0.01'],
        },
};

function recordCacheHeader(res) {
  const xc = (res.headers['X-Cache'] || res.headers['x-cache'] || '').toUpperCase();
  const xcs = (res.headers['X-Cache-Status'] || res.headers['x-cache-status'] || '').toUpperCase();
  const isHit = xc === 'HIT' || xc === 'STALE' || xcs.includes('HIT') || xcs === 'REVALIDATING';
  cacheHitRate.add(isHit ? 1 : 0);
}

export function weightedWorkload() {
  const roll = Math.random();
  let res;

  if (roll < 0.4) {
    // 40% /api/music/search
    const q = SEARCH_QUERIES[Math.floor(Math.random() * SEARCH_QUERIES.length)];
    res = http.get(`${TARGET_URL}/api/music/search?q=${encodeURIComponent(q)}&limit=10`, {
      tags: { endpoint: 'search' },
    });
    searchLatency.add(res.timings.duration);
  } else if (roll < 0.7) {
    // 30% /api/music/resolve
    const id = RESOLVE_IDS[Math.floor(Math.random() * RESOLVE_IDS.length)];
    res = http.get(`${TARGET_URL}/api/music/resolve?id=${encodeURIComponent(id)}`, {
      tags: { endpoint: 'resolve' },
    });
    resolveLatency.add(res.timings.duration);
  } else if (roll < 0.9) {
    // 20% /api/music/tracks
    res = http.get(`${TARGET_URL}/api/music/tracks?tag=trending&language=hindi&limit=12`, {
      tags: { endpoint: 'tracks' },
    });
    tracksLatency.add(res.timings.duration);
  } else {
    // 10% /api/music/recommendations
    res = http.post(
      `${TARGET_URL}/api/music/recommendations`,
      JSON.stringify({
        preferredLanguages: ['hindi', 'english'],
        preferredMoods: ['chill'],
        limit: 10,
      }),
      {
        headers: { 'Content-Type': 'application/json' },
        tags: { endpoint: 'recommendations' },
      }
    );
    recoLatency.add(res.timings.duration);
  }

  if (res.status === 429) {
    rateLimitedCounter.add(1);
  }

  const ok = check(res, {
    'status is 200': (r) => r.status === 200,
    'valid JSON body': (r) => r.body && (r.body.startsWith('{') || r.body.startsWith('[')),
  });
  appErrorRate.add(ok ? 0 : 1);
  recordCacheHeader(res);
  sleep(0.2);
}

export function triggerCircuitBreaker() {
  // Burst uncached searches against a failing-upstream mock server to force Circuit Breaker OPEN fast-path
  const res = http.get(
    `${MOCK_TARGET_URL}/api/music/search?q=cb_probe_${__VU}&nocache=1`,
    { tags: { endpoint: 'circuit_probe' } }
  );
  const cbHeader = (res.headers['X-Circuit-Breaker'] || res.headers['x-circuit-breaker'] || '').toUpperCase();
  if (cbHeader === 'OPEN') {
    cbOpenCounter.add(1);
  }
  check(res, {
    'returns graceful 200 fallback under open circuit': (r) => r.status === 200,
  });
  sleep(0.1);
}

export function handleSummary(data) {
  const totalReqs = data.metrics.http_reqs ? data.metrics.http_reqs.values.count : 0;
  const p95 = data.metrics.http_req_duration ? data.metrics.http_req_duration.values['p(95)'] : 0;
  const errRate = data.metrics.http_req_failed ? data.metrics.http_req_failed.values.rate * 100 : 0;
  const hitRate = data.metrics.cache_hit_rate ? data.metrics.cache_hit_rate.values.rate * 100 : 0;
  const waf429 = data.metrics.waf_rate_limited_429 ? data.metrics.waf_rate_limited_429.values.count : 0;
  const cbOpen = data.metrics.circuit_breaker_open_responses
    ? data.metrics.circuit_breaker_open_responses.values.count
    : 0;

  const summaryText = [
    '\n=== Travel Moods k6 Load Test Summary ===',
    `Scenario        : ${SCENARIO_MODE}`,
    `Target          : ${SCENARIO_MODE === 'circuit' ? MOCK_TARGET_URL : TARGET_URL}`,
    `Total Requests  : ${totalReqs}`,
    `p95 Latency     : ${p95.toFixed(1)} ms (target < 1500 ms)`,
    `HTTP Error Rate : ${errRate.toFixed(2)}% (target < 1%)`,
    `Cache Hit Rate  : ${hitRate.toFixed(2)}%`,
    `WAF 429 Count   : ${waf429}`,
    `CB OPEN Headers : ${cbOpen}`,
    '=========================================\n',
  ].join('\n');

  return {
    stdout: summaryText,
  };
}
