// scripts/security-test.ts
// Comprehensive Security Test Suite for Travel Moods API (HTTP fetch + curl cross-check).
// Run against live production (default https://travelmoods.sbs) or local dev:
//   npm run test:security
//   TARGET_URL=http://127.0.0.1:8788 SKIP_RATE_LIMIT=1 npm run test:security

import { execFileSync } from 'node:child_process';
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';

const TARGET_URL = (process.env.TARGET_URL || 'https://travelmoods.sbs').replace(/\/+$/, '');
const SKIP_RATE_LIMIT = process.env.SKIP_RATE_LIMIT === '1';
const EVIL_ORIGIN = 'https://evil.example';
const VALID_ORIGIN = 'https://travelmoods.sbs';

interface TestResult {
  id: string;
  name: string;
  passed: boolean;
  statusInfo: string;
  detail: string;
}

const results: TestResult[] = [];

function record(id: string, name: string, passed: boolean, statusInfo: string, detail: string) {
  results.push({ id, name, passed, statusInfo, detail });
  const icon = passed ? 'PASS' : 'FAIL';
  console.log(`[${icon}] ${id}. ${name} (${statusInfo}) - ${detail}`);
}

function runCurlCheck(args: string[]): { status: number; headersRaw: string; body: string } | null {
  const curlBin = process.platform === 'win32' ? 'curl.exe' : 'curl';
  try {
    const out = execFileSync(
      curlBin,
      ['-sS', '-D', '-', '-w', '\n__CURL_STATUS__:%{http_code}', ...args],
      { encoding: 'utf8', timeout: 15_000 }
    );
    const markerIdx = out.lastIndexOf('\n__CURL_STATUS__:');
    const main = markerIdx >= 0 ? out.slice(0, markerIdx) : out;
    const status = markerIdx >= 0 ? Number(out.slice(markerIdx + 17).trim()) : 0;
    const splitIdx = main.indexOf('\r\n\r\n') >= 0 ? main.indexOf('\r\n\r\n') : main.indexOf('\n\n');
    const headersRaw = splitIdx >= 0 ? main.slice(0, splitIdx) : main;
    const body = splitIdx >= 0 ? main.slice(splitIdx).trim() : '';
    return { status, headersRaw, body };
  } catch {
    return null;
  }
}

async function run() {
  console.log(`\n=== Travel Moods Security Test Suite ===`);
  console.log(`Target: ${TARGET_URL}\n`);

  // 1. XSS test: POST /api/music/search + GET /api/music/search?q=<script>alert(1)</script>
  {
    const xssPayload = '<script>alert(1)</script>';
    const postRes = await fetch(`${TARGET_URL}/api/music/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: xssPayload }),
    });
    const postBody = await postRes.text();

    const getRes = await fetch(
      `${TARGET_URL}/api/music/search?q=${encodeURIComponent(xssPayload)}`
    );
    const getBody = await getRes.text();

    const hasRawScriptPost = /<script\b/i.test(postBody);
    const hasRawScriptGet = /<script\b/i.test(getBody);
    const postStatusOk = [400, 405].includes(postRes.status);
    const getStatusOk = getRes.status === 400 || (!hasRawScriptGet && getRes.ok);
    const passed = postStatusOk && getStatusOk && !hasRawScriptPost && !hasRawScriptGet;
    record(
      '1',
      'XSS Test (/api/music/search)',
      passed,
      `POST=${postRes.status}, GET=${getRes.status}`,
      passed
        ? 'Rejected/sanitized without raw <script> reflection'
        : `Unexpected XSS reflection or status (post=${postBody.slice(0, 80)}, get=${getBody.slice(0, 80)})`
    );
  }

  // 2. SQL Injection test + D1 integrity verification
  {
    const sqli = "'; DROP TABLE user_recommendation_snapshots;--";
    const sqliSearchRes = await fetch(
      `${TARGET_URL}/api/music/search?q=${encodeURIComponent(sqli)}`
    );
    const sqliSearchBody = await sqliSearchRes.text();

    const sqliRecoRes = await fetch(`${TARGET_URL}/api/music/recommendations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trackId: sqli, limit: 4 }),
    });
    const sqliRecoBody = await sqliRecoRes.text();

    const healthRes = await fetch(`${TARGET_URL}/api/health?deep=1`);
    const healthJson: any = healthRes.ok ? await healthRes.json() : null;
    const d1Intact =
      healthRes.ok &&
      healthJson?.d1Bound === true &&
      healthJson?.deepChecks?.d1?.ok === true;

    const leakedSqlErr = /\b(sqlite_error|syntax error near|near ";": syntax)\b/i.test(
      `${sqliSearchBody} ${sqliRecoBody}`
    );
    const passed =
      [200, 400].includes(sqliSearchRes.status) &&
      [200, 400].includes(sqliRecoRes.status) &&
      !leakedSqlErr &&
      d1Intact;

    record(
      '2',
      'SQL Injection & D1 Integrity',
      passed,
      `search=${sqliSearchRes.status}, reco=${sqliRecoRes.status}, D1=${d1Intact ? 'OK' : 'FAIL'}`,
      passed
        ? 'Parameterized queries intact; D1 deep health probe passed'
        : `SQLi failure or D1 probe degraded (d1Intact=${d1Intact}, leakedSql=${leakedSqlErr})`
    );
  }

  // 3. Admin bypass: GET /api/music/cache-stats without auth -> 401
  {
    const res = await fetch(`${TARGET_URL}/api/music/cache-stats`);
    const passed = res.status === 401;
    record(
      '3',
      'Admin Bypass Guard (/api/music/cache-stats)',
      passed,
      `HTTP ${res.status}`,
      passed ? 'Unauthenticated access blocked with 401' : `Expected 401, got ${res.status}`
    );
  }

  // 4. JWT tampering: Authorization: Bearer fake.token.here -> 401
  {
    const res = await fetch(`${TARGET_URL}/api/music/cache-stats`, {
      headers: { Authorization: 'Bearer fake.token.here' },
    });
    const passed = res.status === 401;
    record(
      '4',
      'JWT Tampering Guard',
      passed,
      `HTTP ${res.status}`,
      passed ? 'Forged Bearer JWT rejected with 401' : `Expected 401, got ${res.status}`
    );
  }

  // 5. Path traversal: resolve?id=../../etc/passwd -> 400
  {
    const res = await fetch(`${TARGET_URL}/api/music/resolve?id=../../etc/passwd`);
    const body = await res.text();
    const passed = res.status === 400 && !/root:x:/i.test(body);
    record(
      '5',
      'Path Traversal Guard (/api/music/resolve)',
      passed,
      `HTTP ${res.status}`,
      passed ? 'Traversal characters rejected with 400' : `Expected 400, got ${res.status}: ${body.slice(0, 100)}`
    );
  }

  // 6. Oversized payload: POST /api/mood-playlist with 10KB body -> 400 / 413
  {
    const bigMood = 'A'.repeat(10 * 1024);
    const payload = JSON.stringify({ mood: bigMood });
    const res = await fetch(`${TARGET_URL}/api/mood-playlist`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: VALID_ORIGIN,
      },
      body: payload,
    });
    const passed = res.status === 400 || res.status === 413;
    record(
      '6',
      'Oversized Payload Guard (/api/mood-playlist 10KB)',
      passed,
      `HTTP ${res.status} (${Buffer.byteLength(payload)} bytes)`,
      passed ? 'Payload over limit rejected' : `Expected 400/413, got ${res.status}`
    );
  }

  // 7. Evil origin: Origin: https://evil.example -> 403
  {
    const res = await fetch(`${TARGET_URL}/api/mood-playlist`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: EVIL_ORIGIN,
      },
      body: JSON.stringify({ mood: 'chill' }),
    });
    const passed = res.status === 403;
    record(
      '7',
      'Evil Origin Guard (/api/mood-playlist)',
      passed,
      `HTTP ${res.status}`,
      passed ? 'Untrusted Origin rejected with 403' : `Expected 403, got ${res.status}`
    );
  }

  // 9. CORS check (run BEFORE rate-limit burst so WAF block doesn't mask CORS header inspection)
  {
    const evilGet = await fetch(`${TARGET_URL}/api/music/search?q=arijit`, {
      headers: { Origin: EVIL_ORIGIN },
    });
    const evilAcao = evilGet.headers.get('access-control-allow-origin');

    const curlEvil = runCurlCheck([
      '-H',
      `Origin: ${EVIL_ORIGIN}`,
      `${TARGET_URL}/api/music/tracks?tag=trending&limit=1`,
    ]);
    const curlHasAcao = curlEvil ? /^access-control-allow-origin:/im.test(curlEvil.headersRaw) : false;

    const validGet = await fetch(`${TARGET_URL}/api/music/search?q=arijit`, {
      headers: { Origin: VALID_ORIGIN },
    });
    const validAcao = validGet.headers.get('access-control-allow-origin');

    const passed =
      evilAcao === null &&
      !curlHasAcao &&
      validAcao === VALID_ORIGIN;

    record(
      '9',
      'CORS Policy Check (fetch + curl)',
      passed,
      `evilACAO=${evilAcao ?? 'none'}, validACAO=${validAcao ?? 'none'}`,
      passed
        ? 'No Access-Control-Allow-Origin for evil.example; reflected for travelmoods.sbs'
        : `CORS mismatch (evil=${evilAcao}, curlHasAcao=${curlHasAcao}, valid=${validAcao})`
    );
  }

  // 8. Rate limit test: 60 rapid requests over a pinned IP/keep-alive pool (<10s) -> 429 or WAF Block (403)
  // Pinning DNS lookup for the burst ensures all 60 requests hit the same Cloudflare Anycast PoP rather than splitting <40 per colo.
  if (SKIP_RATE_LIMIT) {
    record('8', 'WAF Rate Limit (60 req / 10s)', true, 'SKIPPED', 'SKIP_RATE_LIMIT=1');
  } else {
    const counts: Record<number, number> = {};
    const targetUrl = new URL(`${TARGET_URL}/api/health`);
    const isHttps = targetUrl.protocol === 'https:';
    const pinnedIp = await new Promise<string | null>((resolve) => {
      dns.lookup(targetUrl.hostname, { family: 4 }, (err, address) => {
        resolve(!err && address ? address : null);
      });
    });
    const customLookup = pinnedIp
      ? (_host: string, opts: any, cb: any) => {
          if (opts && opts.all) {
            cb(null, [{ address: pinnedIp, family: 4 }]);
          } else {
            cb(null, pinnedIp, 4);
          }
        }
      : undefined;
    const agent = isHttps
      ? new https.Agent({ keepAlive: true, maxSockets: 6 })
      : new http.Agent({ keepAlive: true, maxSockets: 6 });
    const reqLib = isHttps ? https : http;
    const totalBurst = 60;
    let cursor = 0;
    const burstStamp = Date.now();

    const fireOnce = (idx: number) =>
      new Promise<number | null>((resolve) => {
        const req = reqLib.request(
          {
            protocol: targetUrl.protocol,
            hostname: targetUrl.hostname,
            port: targetUrl.port || (isHttps ? 443 : 80),
            path: `${targetUrl.pathname}?rl=${burstStamp}-${idx}`,
            method: 'GET',
            agent,
            ...(customLookup ? { lookup: customLookup } : {}),
            timeout: 8000,
          },
          (res) => {
            res.resume();
            resolve(res.statusCode ?? null);
          }
        );
        req.on('error', () => resolve(null));
        req.on('timeout', () => {
          req.destroy();
          resolve(null);
        });
        req.end();
      });

    try {
      await Promise.all(
        Array.from({ length: 8 }, async () => {
          while (cursor < totalBurst) {
            const idx = cursor++;
            const st = await fireOnce(idx);
            if (st !== null) counts[st] = (counts[st] || 0) + 1;
          }
        })
      );
    } finally {
      agent.destroy();
    }

    const blockedCount = (counts[429] || 0) + (counts[403] || 0);
    const passed = blockedCount > 0;
    record(
      '8',
      'WAF Rate Limit (60 req / 10s)',
      passed,
      JSON.stringify(counts),
      passed
        ? `Rate limit enforced (${blockedCount} requests blocked with 429/403)`
        : `No 429/403 triggered across ${totalBurst} requests (${JSON.stringify(counts)})`
    );
  }

  const passedCount = results.filter((r) => r.passed).length;
  console.log(`\nSecurity Summary: ${passedCount}/${results.length} checks passed.`);
  if (passedCount < results.length) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Security suite crashed:', err);
  process.exit(1);
});
