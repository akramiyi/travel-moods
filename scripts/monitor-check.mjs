// scripts/monitor-check.mjs
// Production monitor for Travel Moods (Edge API, D1, JioSaavn Circuit, Cache Stats, OTA vs Release, SSL, Supabase Auth, optional CF quota).
// Sends Telegram Bot alerts with 30-min per-alert cooldown & daily 09:00 IST digest (strictly zero user PII).

import fs from 'node:fs/promises';
import path from 'node:path';
import tls from 'node:tls';

const DEFAULT_BASE_URL = 'https://travelmoods.sbs';
const DEFAULT_SUPABASE_URL = 'https://tfykgzrycygmtlxezmjv.supabase.co';
const DEFAULT_GH_REPO = 'akramiyi/travel-moods';
const COOLDOWN_MS = 30 * 60 * 1000;

export function shouldSendAlert(stateMap, alertKey, nowMs = Date.now(), cooldownMs = COOLDOWN_MS) {
  const prev = Number(stateMap?.[alertKey]?.lastSentAt || 0);
  if (!Number.isFinite(prev) || prev <= 0) return true;
  return nowMs - prev >= cooldownMs;
}

export function applyAlertCooldown(prevState, failingAlerts, nowMs = Date.now(), cooldownMs = COOLDOWN_MS) {
  const next = { ...(prevState || {}) };
  const toSend = [];
  const recovered = [];
  const failingSet = new Set(failingAlerts.map((a) => a.key));

  for (const key of Object.keys(next)) {
    if (next[key]?.active && !failingSet.has(key)) {
      recovered.push(key);
      next[key] = { ...next[key], active: false, recoveredAt: nowMs };
    }
  }

  for (const alert of failingAlerts) {
    if (shouldSendAlert(next, alert.key, nowMs, cooldownMs)) {
      toSend.push(alert);
      next[alert.key] = { lastSentAt: nowMs, active: true, message: alert.message };
    } else {
      next[alert.key] = { ...(next[alert.key] || {}), active: true, message: alert.message };
    }
  }

  return { nextState: next, toSend, recovered };
}

async function fetchJsonTimed(url, headers = {}, timeoutMs = 10000) {
  const startedAt = Date.now();
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'travel-moods-monitor/1.0', ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, ms: Date.now() - startedAt, json, text };
}

export async function checkSslExpiryDays(hostname, port = 443) {
  return new Promise((resolve) => {
    const sock = tls.connect(
      { host: hostname, port, servername: hostname, rejectUnauthorized: true },
      () => {
        try {
          const cert = sock.getPeerCertificate();
          const expMs = cert?.valid_to ? Date.parse(cert.valid_to) : NaN;
          const daysLeft = Number.isFinite(expMs) ? Math.floor((expMs - Date.now()) / 86_400_000) : null;
          sock.end();
          resolve({ ok: daysLeft !== null && daysLeft >= 14, daysLeft, validTo: cert?.valid_to || null });
        } catch (err) {
          sock.destroy();
          resolve({ ok: false, daysLeft: null, error: String(err?.message || err) });
        }
      }
    );
    sock.setTimeout(8000, () => {
      sock.destroy();
      resolve({ ok: false, daysLeft: null, error: 'TLS handshake timeout' });
    });
    sock.on('error', (err) => {
      resolve({ ok: false, daysLeft: null, error: String(err?.message || err) });
    });
  });
}

async function checkCloudflareDailyQuota(cfToken, accountId) {
  if (!cfToken || !accountId) return null;
  const todayUtc = new Date().toISOString().slice(0, 10);
  const query = `
    query ($accountTag: String!, $date: Date!) {
      viewer {
        accounts(filter: { accountTag: $accountTag }) {
          workersInvocationsAdaptive(
            filter: { date_geq: $date, date_leq: $date }
            limit: 10
          ) {
            sum { requests errors subrequests }
          }
        }
      }
    }
  `;
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfToken}`,
    },
    body: JSON.stringify({ query, variables: { accountTag: accountId, date: todayUtc } }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return { error: `HTTP ${res.status}` };
  const payload = await res.json();
  const rows = payload?.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive || [];
  let requests = 0;
  let errors = 0;
  for (const r of rows) {
    requests += Number(r?.sum?.requests || 0);
    errors += Number(r?.sum?.errors || 0);
  }
  const pctOfFreeQuota = Math.round((requests / 100_000) * 1000) / 10;
  return { requests, errors, pctOfFreeQuota };
}

export async function sendTelegramMessage(token, chatId, text, fetchImpl = fetch) {
  const cleanToken = String(token || '').trim();
  const cleanChatId = String(chatId || '').trim();
  const hasToken = Boolean(cleanToken);
  const hasChatId = Boolean(cleanChatId);
  if (!hasToken || !hasChatId) {
    const reason =
      !hasToken && !hasChatId
        ? 'missing_both_secrets'
        : !hasToken
        ? 'missing_bot_token'
        : 'missing_chat_id';
    const hint = !hasToken
      ? 'Set TELEGRAM_BOT_TOKEN (from @BotFather) in GitHub Repo Settings -> Secrets and variables -> Actions.'
      : 'Set TELEGRAM_CHAT_ID (numeric ID from @userinfobot) in GitHub Repo Settings -> Secrets and variables -> Actions.';
    console.error(`[Telegram] Not sent (${reason}): ${hint}`);
    return { sent: false, status: 0, reason, hint };
  }

  try {
    const res = await fetchImpl(`https://api.telegram.org/bot${cleanToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: cleanChatId,
        text: text.slice(0, 3900),
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(10000),
    });
    const rawText = await res.text();
    let payload = null;
    try {
      payload = JSON.parse(rawText);
    } catch {
      payload = null;
    }

    if (!res.ok || payload?.ok === false) {
      const errorCode = Number(payload?.error_code || res.status || 0);
      const description = String(payload?.description || res.statusText || rawText || 'Unknown error').slice(0, 240);
      let hint = `Telegram API error (HTTP ${res.status}): ${description}`;
      if (errorCode === 401 || res.status === 401) {
        hint = '401 Unauthorized: TELEGRAM_BOT_TOKEN is invalid or revoked. Re-copy token from @BotFather without quotes/spaces.';
      } else if (res.status === 400 && /chat not found/i.test(description)) {
        hint = '400 Chat Not Found: Check TELEGRAM_CHAT_ID and make sure you clicked Start (/start) in your bot chat first.';
      } else if (res.status === 400) {
        hint = `400 Bad Request: ${description}`;
      } else if (res.status === 403) {
        hint = `403 Forbidden: Bot was blocked by user or lacks permission to message this chat (${description}).`;
      } else if (res.status === 429) {
        const retryAfter = payload?.parameters?.retry_after;
        hint = `429 Rate Limited: Telegram throttled requests${retryAfter ? ` (retry after ${retryAfter}s)` : ''}.`;
      }
      console.error(
        JSON.stringify({
          level: 'error',
          component: 'telegram',
          status: res.status,
          errorCode,
          description,
          hint,
        })
      );
      return {
        sent: false,
        status: res.status,
        errorCode,
        reason: 'telegram_api_error',
        description,
        hint,
      };
    }

    const messageId = payload?.result?.message_id ?? null;
    console.log(`[Telegram] Delivered successfully (HTTP ${res.status}, message_id=${messageId ?? 'unknown'})`);
    return { sent: true, status: res.status, messageId };
  } catch (err) {
    const errMsg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    console.error(`[Telegram] Request failed before response: ${errMsg}`);
    return {
      sent: false,
      status: 0,
      reason: 'network_error',
      description: errMsg.slice(0, 240),
      hint: 'Check network/DNS access to api.telegram.org or timeout settings.',
    };
  }
}

async function runMonitor() {
  const baseUrl = (process.env.MONITOR_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const supabaseUrl = (process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const ghRepo = process.env.GITHUB_REPOSITORY || DEFAULT_GH_REPO;
  const adminToken = (process.env.ADMIN_TOKEN || '').trim();
  const tgToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const tgChatId = (process.env.TELEGRAM_CHAT_ID || '').trim();
  const cfToken = (process.env.CLOUDFLARE_API_TOKEN || '').trim();
  const cfAccountId = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const mode = (process.env.MONITOR_MODE || 'check').toLowerCase();
  const stateFile = path.resolve(process.env.MONITOR_STATE_FILE || '.monitor-state/cooldown.json');

  const host = new URL(baseUrl).hostname;
  const alerts = [];
  const report = {
    checkedAt: new Date().toISOString(),
    mode,
    baseUrl,
    secretsConfigured: {
      telegramBotToken: Boolean(tgToken),
      telegramChatId: Boolean(tgChatId),
      adminToken: Boolean(adminToken),
      cloudflareQuota: Boolean(cfToken && cfAccountId),
    },
    checks: {},
  };

  // Parallel checks (lightweight, aggregate only — zero PII)
  const [healthRes, sanityRes, cacheRes, otaRes, ghReleaseRes, sslRes, sbRes, cfQuota] =
    await Promise.all([
      fetchJsonTimed(`${baseUrl}/api/health?deep=1`).catch((e) => ({ ok: false, status: 0, error: e.message })),
      fetchJsonTimed(`${baseUrl}/api/music/search?q=kesariya&limit=3`).catch((e) => ({ ok: false, status: 0, error: e.message })),
      adminToken
        ? fetchJsonTimed(`${baseUrl}/api/music/cache-stats`, { 'X-Admin-Token': adminToken }).catch((e) => ({ ok: false, status: 0, error: e.message }))
        : Promise.resolve(null),
      fetchJsonTimed(`${baseUrl}/updates/manifest.json?t=${Date.now()}`).catch((e) => ({ ok: false, status: 0, error: e.message })),
      fetchJsonTimed(`https://api.github.com/repos/${ghRepo}/releases/latest`).catch((e) => ({ ok: false, status: 0, error: e.message })),
      checkSslExpiryDays(host),
      fetchJsonTimed(
        `${supabaseUrl}/auth/v1/health`,
        supabaseAnonKey ? { apikey: supabaseAnonKey } : {}
      ).catch((e) => ({ ok: false, status: 0, error: e.message })),
      checkCloudflareDailyQuota(cfToken, cfAccountId).catch((e) => ({ error: e.message })),
    ]);

  // 1. Deep Health + D1 + JioSaavn Circuit Breaker
  const hJson = healthRes.json || {};
  const d1Ok = Boolean(hJson.d1Bound && hJson.deepChecks?.d1?.ok !== false);
  const jioOk = Boolean(hJson.deepChecks?.jiosaavn?.ok);
  const circuitState = String(hJson.circuitBreaker?.state || 'UNKNOWN');
  report.checks.health = {
    ok: Boolean(healthRes.ok && d1Ok && jioOk && circuitState !== 'OPEN'),
    status: healthRes.status,
    ms: healthRes.ms,
    d1Ok,
    jioOk,
    circuitState,
  };
  if (!healthRes.ok) {
    alerts.push({ key: 'health_deep', message: `Health endpoint failed (HTTP ${healthRes.status || 'ERR'})` });
  } else if (!d1Ok) {
    alerts.push({ key: 'd1_down', message: `D1 RECO_DB unbound or probe failed` });
  }
  if (circuitState === 'OPEN') {
    alerts.push({ key: 'circuit_open', message: `JioSaavn circuit breaker OPEN (${hJson.circuitBreaker?.lastError || 'upstream fail'})` });
  } else if (healthRes.ok && !jioOk) {
    alerts.push({ key: 'jiosaavn_probe', message: `Deep probe for JioSaavn track failed` });
  }

  // 2. Content Sanity + Cache Warmer ("kesariya")
  const trackCount = Array.isArray(sanityRes.json?.tracks) ? sanityRes.json.tracks.length : 0;
  report.checks.searchSanity = {
    ok: Boolean(sanityRes.ok && trackCount > 0),
    status: sanityRes.status,
    ms: sanityRes.ms,
    tracks: trackCount,
  };
  if (!report.checks.searchSanity.ok) {
    alerts.push({ key: 'search_sanity', message: `Search sanity "kesariya" failed (HTTP ${sanityRes.status}, tracks=${trackCount})` });
  }

  // 3. Admin Cache Stats
  if (cacheRes) {
    const cStats = cacheRes.json?.stats || {};
    report.checks.cacheStats = {
      ok: Boolean(cacheRes.ok),
      hitRate: cStats.hitRate ?? 'N/A',
      entries: cStats.size ?? 0,
      hits: cStats.hits ?? 0,
      misses: cStats.misses ?? 0,
    };
    if (!cacheRes.ok) {
      alerts.push({ key: 'cache_stats', message: `Admin /api/music/cache-stats returned HTTP ${cacheRes.status}` });
    }
  }

  // 4. OTA Manifest vs GitHub Latest Release Consistency
  const otaSha = String(otaRes.json?.commitSha || '').slice(0, 7);
  const otaAgeMs = otaRes.json?.builtAt ? Date.now() - Date.parse(otaRes.json.builtAt) : Infinity;
  const assets = Array.isArray(ghReleaseRes.json?.assets) ? ghReleaseRes.json.assets : [];
  const apkAsset = assets.find((a) => String(a?.name || '').endsWith('.apk'));
  const apkManifestAsset = assets.find((a) => a?.name === 'apk-manifest.json');
  const otaManifestAsset = assets.find((a) => a?.name === 'ota-manifest.json');
  let ghSha = '';
  let ghVersion = '';
  if (apkManifestAsset?.browser_download_url) {
    const am = await fetchJsonTimed(apkManifestAsset.browser_download_url).catch(() => null);
    ghSha = String(am?.json?.commit || am?.json?.commitSha || '').slice(0, 7);
    ghVersion = String(am?.json?.versionName || '');
  }
  if (!ghSha && otaManifestAsset?.browser_download_url) {
    const om = await fetchJsonTimed(otaManifestAsset.browser_download_url).catch(() => null);
    ghSha = String(om?.json?.commitSha || '').slice(0, 7);
  }
  const shaMismatch = Boolean(otaSha && ghSha && otaSha !== ghSha && otaAgeMs > 10 * 60_000);
  const apkMissing = Boolean(ghReleaseRes.ok && (!apkAsset || Number(apkAsset.size || 0) < 1_000_000));
  report.checks.otaAndRelease = {
    ok: Boolean(otaRes.ok && !shaMismatch && !apkMissing),
    otaSha: otaSha || 'missing',
    ghSha: ghSha || 'unknown',
    ghVersion: ghVersion || undefined,
    apkSizeMb: apkAsset?.size ? Math.round((apkAsset.size / (1024 * 1024)) * 10) / 10 : 0,
  };
  if (apkMissing) {
    alerts.push({ key: 'apk_missing', message: `GitHub latest release missing valid APK asset` });
  } else if (shaMismatch) {
    alerts.push({ key: 'ota_mismatch', message: `OTA SHA (${otaSha}) != GitHub latest release SHA (${ghSha})` });
  }

  // 5. SSL Expiry
  report.checks.ssl = sslRes;
  if (!sslRes.ok) {
    alerts.push({
      key: 'ssl_expiry',
      message: sslRes.daysLeft !== null
        ? `SSL certificate expires in ${sslRes.daysLeft} days`
        : `SSL check failed: ${sslRes.error || 'unknown'}`,
    });
  }

  // 6. Supabase Auth Health (with apikey -> 200; without key -> 401 GoTrue API-key prompt also proves alive)
  const sbReachable = Boolean(
    sbRes.ok || (!supabaseAnonKey && sbRes.status === 401 && /api key/i.test(sbRes.text || ''))
  );
  report.checks.supabaseAuth = {
    ok: sbReachable,
    status: sbRes.status,
    ms: sbRes.ms,
  };
  if (!sbReachable) {
    alerts.push({ key: 'supabase_auth', message: `Supabase Auth health failed (HTTP ${sbRes.status || 'ERR'})` });
  }

  // 7. Optional Cloudflare Daily Quota
  if (cfQuota) {
    report.checks.cloudflareQuota = cfQuota;
    if (cfQuota.pctOfFreeQuota >= 80) {
      alerts.push({
        key: 'cf_quota',
        message: `Cloudflare daily Workers quota at ${cfQuota.pctOfFreeQuota}% (${cfQuota.requests}/100k)`,
      });
    }
  }

  // Load/save persistent cooldown state
  let prevState = {};
  try {
    const raw = await fs.readFile(stateFile, 'utf8');
    prevState = JSON.parse(raw) || {};
  } catch {
    prevState = {};
  }
  const { nextState, toSend, recovered } = applyAlertCooldown(prevState, alerts);
  try {
    await fs.mkdir(path.dirname(stateFile), { recursive: true });
    await fs.writeFile(stateFile, JSON.stringify(nextState, null, 2));
  } catch (err) {
    console.warn('Unable to write cooldown state:', err?.message);
  }

  const buildSummaryMessage = (headerTitle) => {
    const lines = [
      headerTitle,
      `• Overall: ${alerts.length === 0 ? '✅ ALL SYSTEMS HEALTHY' : `🔴 ${alerts.length} ALERT(S)`}`,
      `• Health: ${report.checks.health.ok ? 'OK' : 'ISSUE'} (${report.checks.health.ms}ms, circuit=${circuitState})`,
      `• Search Sanity: ${report.checks.searchSanity.ok ? 'OK' : 'FAIL'} (${report.checks.searchSanity.ms}ms, ${trackCount} tracks)`,
      report.checks.cacheStats
        ? `• Cache Hit Rate: ${report.checks.cacheStats.hitRate} (hits=${report.checks.cacheStats.hits}, entries=${report.checks.cacheStats.entries})`
        : `• Cache Stats: ADMIN_TOKEN unset`,
      `• OTA/APK SHA: ${report.checks.otaAndRelease.otaSha} / ${report.checks.otaAndRelease.ghSha} (APK ${report.checks.otaAndRelease.apkSizeMb} MB)`,
      `• SSL Days Left: ${sslRes.daysLeft ?? 'unknown'}d`,
      `• Supabase Auth: ${report.checks.supabaseAuth.ok ? 'OK' : 'FAIL'} (${report.checks.supabaseAuth.ms}ms)`,
      cfQuota && !cfQuota.error
        ? `• Workers Daily Quota: ${cfQuota.requests}/100k (${cfQuota.pctOfFreeQuota}%, errors=${cfQuota.errors})`
        : null,
      alerts.length > 0 ? `• Failing Checks: ${alerts.map((a) => `${a.key}: ${a.message}`).join(' | ')}` : null,
      `• Checked At: ${report.checkedAt}`,
    ].filter(Boolean);
    return lines.join('\n');
  };

  // Send Telegram messages when appropriate:
  // - mode=test   -> ALWAYS send (success or failure) to verify bot token + chat_id delivery
  // - mode=digest -> ALWAYS send daily summary
  // - mode=check  -> send ONLY on new/expired-cooldown alerts or recovery (zero 30-min spam)
  let telegramResult = null;
  if (mode === 'test') {
    telegramResult = await sendTelegramMessage(
      tgToken,
      tgChatId,
      buildSummaryMessage(`🧪 Travel Moods Monitor Test (${host})`)
    );
  } else if (mode === 'digest') {
    telegramResult = await sendTelegramMessage(
      tgToken,
      tgChatId,
      buildSummaryMessage('📊 Travel Moods Daily Digest (09:00 IST)')
    );
  } else {
    if (toSend.length > 0) {
      const lines = [
        `🔴 Travel Moods Alert (${host})`,
        ...toSend.map((a) => `• [${a.key}] ${a.message}`),
        `Time: ${new Date().toISOString()}`,
      ];
      telegramResult = await sendTelegramMessage(tgToken, tgChatId, lines.join('\n'));
    } else if (recovered.length > 0) {
      const msg = `✅ Travel Moods Recovered (${host}): ${recovered.join(', ')}`;
      telegramResult = await sendTelegramMessage(tgToken, tgChatId, msg);
    } else {
      const secretsReady = Boolean(tgToken && tgChatId);
      telegramResult = {
        sent: false,
        skipped: true,
        reason: 'healthy_no_alerts',
        secretsReady,
      };
      if (!secretsReady) {
        console.warn(
          '[Monitor] Mode=check passed cleanly, but TELEGRAM_BOT_TOKEN and/or TELEGRAM_CHAT_ID secrets are NOT set — alerts will not reach Telegram until added.'
        );
      } else {
        console.log(
          '[Monitor] Mode=check passed cleanly (0 alerts). Skipping Telegram message in check mode; use mode=test or mode=digest to force delivery.'
        );
      }
    }
  }

  report.alertsTriggered = alerts.length;
  report.alertsSent = toSend.length;
  report.recovered = recovered;
  report.telegram = telegramResult;

  if (process.env.GITHUB_STEP_SUMMARY) {
    const tgStatusText = telegramResult?.sent
      ? `✅ Sent (HTTP ${telegramResult.status}, msg_id=${telegramResult.messageId ?? 'ok'})`
      : telegramResult?.skipped
      ? `⏭️ Skipped (${telegramResult.reason}; secretsReady=${telegramResult.secretsReady})`
      : `❌ Failed (${telegramResult?.reason || 'unknown'}: ${telegramResult?.hint || telegramResult?.description || 'see logs'})`;
    const summaryMd = [
      '### Travel Moods Monitor Report',
      `- Checked At: \`${report.checkedAt}\` (mode: \`${mode}\`)`,
      `- Secrets Present: \`TELEGRAM_BOT_TOKEN=${Boolean(tgToken)}\`, \`TELEGRAM_CHAT_ID=${Boolean(tgChatId)}\`, \`ADMIN_TOKEN=${Boolean(adminToken)}\``,
      `- Telegram Delivery: **${tgStatusText}**`,
      `- Health: **${report.checks.health.ok ? 'OK' : 'FAIL'}** (circuit: \`${circuitState}\`, d1: \`${d1Ok}\`, jiosaavn: \`${jioOk}\`)`,
      `- Search Sanity ("kesariya"): **${report.checks.searchSanity.ok ? 'OK' : 'FAIL'}** (${trackCount} tracks, ${report.checks.searchSanity.ms}ms)`,
      `- OTA/Release SHA: \`${report.checks.otaAndRelease.otaSha}\` vs \`${report.checks.otaAndRelease.ghSha}\` (APK ${report.checks.otaAndRelease.apkSizeMb} MB)`,
      `- SSL Days Left: \`${sslRes.daysLeft ?? 'unknown'}\``,
      `- Supabase Auth: **${report.checks.supabaseAuth.ok ? 'OK' : 'FAIL'}**`,
      `- Alerts Triggered: **${alerts.length}** (sent: ${toSend.length}, recovered: ${recovered.length})`,
    ].join('\n');
    await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, `${summaryMd}\n`);
  }

  console.log(JSON.stringify(report, null, 2));
  // Fail exit if core endpoints failed OR explicit mode=test failed to deliver to Telegram
  if (!report.checks.health.ok || !report.checks.searchSanity.ok || (mode === 'test' && !telegramResult?.sent)) {
    process.exitCode = 1;
  }
}

const isDirectCli =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith('monitor-check.mjs');

if (isDirectCli) {
  runMonitor().catch((err) => {
    console.error('Monitor crash:', err);
    process.exit(1);
  });
}
