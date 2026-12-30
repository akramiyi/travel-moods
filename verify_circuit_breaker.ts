// verify_circuit_breaker.ts
// Automated verification for:
// 1. JioSaavn Circuit Breaker (5x failure -> OPEN -> 0-network short-circuit -> 45s time-travel HALF_OPEN -> CLOSED)
// 2. Cloudflare D1 Failover (failing D1 binding -> graceful live recommendation engine fallback)
//
// Run: npm run test:circuit

import assert from 'node:assert/strict';
import { jiosaavnCircuitBreaker } from './lib/circuitBreaker.js';
import { serverLruCache } from './lib/cache.js';
import { fetchJioSaavnJson } from './api/_lib/jiosaavnDirect.js';
import { handleRecommendationsRequest, routeApiRequest } from './api/_lib/edgeHandlers.js';

interface CheckLog {
  name: string;
  passed: boolean;
  detail: string;
}

const checks: CheckLog[] = [];

function logCheck(name: string, passed: boolean, detail: string) {
  checks.push({ name, passed, detail });
  console.log(`[${passed ? 'PASS' : 'FAIL'}] ${name} -> ${detail}`);
}

async function run() {
  const realFetch = globalThis.fetch;
  const realNow = Date.now;
  let nowOffsetMs = 0;

  Date.now = () => realNow.call(Date) + nowOffsetMs;

  try {
    // =========================================================================
    // PART 1: Circuit Breaker 5x fail -> OPEN -> short-circuit -> 45s HALF_OPEN -> CLOSED
    // =========================================================================
    jiosaavnCircuitBreaker.reset();
    serverLruCache.invalidateByTags(['*']);

    let jioSaavnUpstreamCalls = 0;
    let mockMode: 'fail500' | 'okSearch' | 'okSingle' = 'fail500';

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

      if (url.includes('jiosaavn.com')) {
        jioSaavnUpstreamCalls += 1;
        if (mockMode === 'fail500') {
          return new Response(JSON.stringify({ error: 'Upstream 503' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (mockMode === 'okSearch' || url.includes('search.getResults')) {
          return new Response(
            JSON.stringify({
              results: [
                {
                  id: 'CB_TEST_1',
                  title: 'Safar Track',
                  song: 'Safar Track',
                  album: 'Road Trip',
                  year: '2026',
                  image: 'https://c.saavncdn.com/111/test-150x150.jpg',
                  language: 'hindi',
                  play_count: '500000',
                  more_info: {
                    duration: '215',
                    album: 'Road Trip',
                    artistMap: { primary_artists: [{ id: 'a1', name: 'Arijit Singh' }] },
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ ok: true, results: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.includes('freetouse.com') || url.includes('itunes.apple.com')) {
        return new Response(JSON.stringify({ data: [], results: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return realFetch(input);
    }) as typeof fetch;

    for (let i = 1; i <= 5; i++) {
      const res = await fetchJioSaavnJson(
        `https://www.jiosaavn.com/api.php?__call=search.getResults&q=cb_${i}`,
        { retries: 0, stage: `cb_fail_${i}` }
      );
      assert.equal(res.ok, false);
    }

    assert.equal(jioSaavnUpstreamCalls, 5, 'Expected exactly 5 upstream calls before circuit opened');
    assert.equal(jiosaavnCircuitBreaker.getState(), 'OPEN', 'Circuit must be OPEN after 5 failures');
    logCheck(
      '1. 5x Upstream Failure Opens Circuit',
      true,
      `upstreamCalls=${jioSaavnUpstreamCalls}, state=${jiosaavnCircuitBreaker.getState()}`
    );

    // Send 3 requests while circuit is OPEN -> MUST short-circuit with 0 upstream JioSaavn calls
    const beforeOpenCalls = jioSaavnUpstreamCalls;
    const shortRes1 = await fetchJioSaavnJson('https://www.jiosaavn.com/api.php?q=blocked1', { retries: 0 });
    const shortRes2 = await fetchJioSaavnJson('https://www.jiosaavn.com/api.php?q=blocked2', { retries: 0 });
    const apiResDuringOpen = await routeApiRequest(
      new Request('https://travelmoods.sbs/api/music/search?q=kalyani&nocache=1'),
      {}
    );
    const cbHeader = apiResDuringOpen.headers.get('X-Circuit-Breaker');

    assert.equal(shortRes1.circuitOpen, true);
    assert.equal(shortRes2.circuitOpen, true);
    assert.equal(
      jioSaavnUpstreamCalls,
      beforeOpenCalls,
      'OPEN circuit must make 0 upstream JioSaavn calls'
    );
    assert.equal(cbHeader, 'OPEN');
    logCheck(
      '2. Open-Circuit Short-Circuit (0 Network Calls)',
      true,
      `upstreamCallsDuringOpen=${jioSaavnUpstreamCalls - beforeOpenCalls}, shortCircuits=${jiosaavnCircuitBreaker.getStats().totalShortCircuits}, header=${cbHeader}`
    );

    // Time-travel +45,001 ms -> HALF_OPEN state -> failed probe reopens -> +45,001 ms -> healthy probe -> CLOSED
    nowOffsetMs += 45_001;
    assert.equal(jiosaavnCircuitBreaker.getState(), 'HALF_OPEN', 'Expected HALF_OPEN after 45s wait');

    // Failed half-open probe re-opens immediately
    const failedProbe = await fetchJioSaavnJson('https://www.jiosaavn.com/api.php?q=probe_fail', { retries: 0 });
    assert.equal(failedProbe.ok, false);
    assert.equal(jiosaavnCircuitBreaker.getState(), 'OPEN', 'Failed HALF_OPEN probe must re-OPEN');

    // Time-travel another +45,001 ms and heal upstream
    nowOffsetMs += 45_001;
    assert.equal(jiosaavnCircuitBreaker.getState(), 'HALF_OPEN', 'Expected HALF_OPEN on second cooldown');
    mockMode = 'okSingle';
    const beforeProbeCalls = jioSaavnUpstreamCalls;
    const healedProbe = await fetchJioSaavnJson('https://www.jiosaavn.com/api.php?q=probe_ok', { retries: 0 });
    assert.equal(healedProbe.ok, true);
    assert.equal(jioSaavnUpstreamCalls, beforeProbeCalls + 1, 'Expected 1 probe request in HALF_OPEN');
    assert.equal(jiosaavnCircuitBreaker.getState(), 'CLOSED', 'Expected CLOSED after successful probe');
    logCheck(
      '3. 45s Time-Travel HALF_OPEN -> CLOSED Recovery',
      true,
      `state=${jiosaavnCircuitBreaker.getState()}, consecutiveFailures=${jiosaavnCircuitBreaker.getStats().consecutiveFailures}`
    );

    // =========================================================================
    // PART 2: D1 Binding Failure -> Graceful Live Engine Compute Fallback
    // =========================================================================
    serverLruCache.invalidateByTags(['*']);
    mockMode = 'okSearch';

    const failingD1 = {
      prepare() {
        throw new Error('D1_ERROR: simulated database outage');
      },
    };

    const recoReq = new Request('https://travelmoods.sbs/api/music/recommendations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        preferredLanguages: ['hindi'],
        preferredMoods: ['chill'],
        limit: 6,
      }),
    });

    const recoRes = await handleRecommendationsRequest(recoReq, { RECO_DB: failingD1 });
    assert.equal(recoRes.status, 200, 'Recommendations must stay 200 even when D1 throws');
    const recoJson: any = await recoRes.json();
    assert.ok(Array.isArray(recoJson?.tracks) && recoJson.tracks.length > 0, 'Expected live engine fallback tracks');
    const recoSource = recoRes.headers.get('X-Reco-Source') || '';
    const recoD1 = recoRes.headers.get('X-Reco-D1') || '';
    assert.equal(recoSource, 'live-engine');

    logCheck(
      '4. D1 Binding Failure -> Live Compute Fallback',
      true,
      `status=${recoRes.status}, tracks=${recoJson.tracks.length}, X-Reco-Source=${recoSource}, X-Reco-D1=${recoD1}`
    );
  } finally {
    globalThis.fetch = realFetch;
    Date.now = realNow;
    jiosaavnCircuitBreaker.reset();
    serverLruCache.invalidateByTags(['*']);
  }

  console.log(`\nCircuit Breaker & D1 Failover Summary: ${checks.filter((c) => c.passed).length}/${checks.length} passed.`);
}

run().catch((err) => {
  console.error('Circuit breaker verification failed:', err);
  process.exit(1);
});
