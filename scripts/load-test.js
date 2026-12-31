// scripts/load-test.js
// k6 Backend Load Test for Travel Moods
// Mix: 40% /api/music/search, 30% /api/music/resolve, 20% /api/music/tracks, 10% /api/music/recommendations
//
// Usage:
//   Default 100 VUs x 5m mix:
//     k6 run scripts/load-test.js
//   Custom VUs / Duration / Target (supports TARGET_URL or K6_TARGET):
//     $env:TARGET_URL="https://travelmoods.sbs"; $env:K6_VUS="10"; $env:K6_DURATION="30s"; npm run test:load

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

const TARGET_URL = (__ENV.TARGET_URL || __ENV.K6_TARGET || 'https://travelmoods.sbs').replace(/\/+$/, '');
const SLEEP_SEC = Number(__ENV.K6_SLEEP_SEC || 0.2);

const cacheHitRate = new Rate('cache_hit_rate');
const appErrorRate = new Rate('app_error_rate');
const rateLimitedCounter = new Counter('waf_rate_limited_429');
const searchLatency = new Trend('endpoint_search_ms', true);
const resolveLatency = new Trend('endpoint_resolve_ms', true);
const tracksLatency = new Trend('endpoint_tracks_ms', true);
const recoLatency = new Trend('endpoint_recommendations_ms', true);

const SEARCH_QUERIES = ['arijit singh', 'faded alan walker', 'atif aslam', 'saiyaara', 'tum hi ho'];
const RESOLVE_IDS = ['WsHtbZuu', 'ZyWQEqq7', 'B6d7Dnf9', 'rE_g9GJw', 'BPQTGcTh'];

export const options = {
  vus: Number(__ENV.K6_VUS || 100),
  duration: __ENV.K6_DURATION || '5m',
  thresholds: {
    'http_req_duration{phase:workload}': ['p(95)<1500'],
    'http_req_failed{phase:workload}': ['rate<0.01'],
    app_error_rate: ['rate<0.01'],
  },
};

function recordCacheHeader(res) {
  const xc = (res.headers['X-Cache'] || res.headers['x-cache'] || '').toUpperCase();
  const xcs = (res.headers['X-Cache-Status'] || res.headers['x-cache-status'] || '').toUpperCase();
  const isHit = xc === 'HIT' || xc === 'STALE' || xcs.includes('HIT') || xcs === 'REVALIDATING';
  cacheHitRate.add(isHit ? 1 : 0);
}

// Pre-warm Cloudflare L2 Edge Cache, isolate L1 LRU, and D1 recommendation snapshot before VUs measure latency
export function setup() {
  const urls = [];
  for (const q of SEARCH_QUERIES) {
    urls.push(['GET', `${TARGET_URL}/api/music/search?q=${encodeURIComponent(q)}&limit=10`, null, { tags: { phase: 'setup' } }]);
  }
  for (const id of RESOLVE_IDS) {
    urls.push(['GET', `${TARGET_URL}/api/music/resolve?id=${encodeURIComponent(id)}`, null, { tags: { phase: 'setup' } }]);
  }
  urls.push(['GET', `${TARGET_URL}/api/music/tracks?tag=trending&language=hindi&limit=12`, null, { tags: { phase: 'setup' } }]);
  urls.push([
    'POST',
    `${TARGET_URL}/api/music/recommendations`,
    JSON.stringify({ preferredLanguages: ['hindi', 'english'], preferredMoods: ['chill'], limit: 10 }),
    { headers: { 'Content-Type': 'application/json' }, tags: { phase: 'setup' } },
  ]);

  let warmOk = 0;
  for (const item of urls) {
    const res =
      item[0] === 'POST'
        ? http.post(item[1], item[2], item[3])
        : http.get(item[1], item[3]);
    if (res.status === 200) warmOk += 1;
    sleep(0.15);
  }
  return { warmedUrls: urls.length, warmOk };
}

export function weightedWorkload() {
  const roll = Math.random();
  let res;

  if (roll < 0.4) {
    // 40% /api/music/search
    const q = SEARCH_QUERIES[Math.floor(Math.random() * SEARCH_QUERIES.length)];
    res = http.get(`${TARGET_URL}/api/music/search?q=${encodeURIComponent(q)}&limit=10`, {
      tags: { endpoint: 'search', phase: 'workload' },
    });
    searchLatency.add(res.timings.duration);
  } else if (roll < 0.7) {
    // 30% /api/music/resolve
    const id = RESOLVE_IDS[Math.floor(Math.random() * RESOLVE_IDS.length)];
    res = http.get(`${TARGET_URL}/api/music/resolve?id=${encodeURIComponent(id)}`, {
      tags: { endpoint: 'resolve', phase: 'workload' },
    });
    resolveLatency.add(res.timings.duration);
  } else if (roll < 0.9) {
    // 20% /api/music/tracks
    res = http.get(`${TARGET_URL}/api/music/tracks?tag=trending&language=hindi&limit=12`, {
      tags: { endpoint: 'tracks', phase: 'workload' },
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
        tags: { endpoint: 'recommendations', phase: 'workload' },
      }
    );
    recoLatency.add(res.timings.duration);
  }

  if (res.status === 429) {
    rateLimitedCounter.add(1);
  }

  const ok = check(res, {
    'status is 200': (r) => r.status === 200,
    'valid JSON body': (r) => Boolean(r.body) && (r.body.startsWith('{') || r.body.startsWith('[')),
  });
  appErrorRate.add(ok ? 0 : 1);
  recordCacheHeader(res);
  sleep(SLEEP_SEC);
}

export default function () {
  weightedWorkload();
}

export function handleSummary(data) {
  const totalReqs = data.metrics.http_reqs ? data.metrics.http_reqs.values.count : 0;
  const workloadDuration =
    data.metrics['http_req_duration{phase:workload}'] || data.metrics.http_req_duration;
  const p95 = workloadDuration ? workloadDuration.values['p(95)'] : 0;
  const workloadFailed =
    data.metrics['http_req_failed{phase:workload}'] || data.metrics.http_req_failed;
  const errRate = workloadFailed ? workloadFailed.values.rate * 100 : 0;
  const appErrRate = data.metrics.app_error_rate ? data.metrics.app_error_rate.values.rate * 100 : 0;
  const hitRate = data.metrics.cache_hit_rate ? data.metrics.cache_hit_rate.values.rate * 100 : 0;
  const waf429 = data.metrics.waf_rate_limited_429 ? data.metrics.waf_rate_limited_429.values.count : 0;

  const summaryText = [
    '\n=== Travel Moods k6 Load Test Summary ===',
    `Target          : ${TARGET_URL}`,
    `Warm-Up         : setup() ran pre-load endpoints before VU traffic`,
    `Total Requests  : ${totalReqs}`,
    `Workload p95    : ${p95.toFixed(1)} ms (target < 1500 ms)`,
    `HTTP Error Rate : ${errRate.toFixed(2)}% (target < 1%)`,
    `App Error Rate  : ${appErrRate.toFixed(2)}% (target < 1%)`,
    `Cache Hit Rate  : ${hitRate.toFixed(2)}%`,
    `WAF 429 Count   : ${waf429}`,
    '=========================================\n',
  ].join('\n');

  return {
    stdout: summaryText,
  };
}
