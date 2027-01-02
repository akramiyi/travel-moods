// api/_lib/telegramWebhook.ts
// Authenticated two-way Telegram Bot webhook handler (strict secret-header + admin chat_id allowlist)
// with live loading-bar transition (sendMessage -> editMessageText) & visual progress bars.

import {
  constantTimeEqual,
  logEdgeError,
  readBoundedJsonBody,
} from '../../lib/validation.js';
import {
  getCacheConfig,
  purgeEdgeCacheByTags,
  serverLruCache,
} from '../../lib/cache.js';
import { sharedSingleflight } from '../../lib/singleflight.js';
import { jiosaavnCircuitBreaker } from '../../lib/circuitBreaker.js';
import { fetchCloudflareDailyQuota } from '../../lib/cfQuota.mjs';
import { escapeHtml, latencyBadge, renderProgressBar } from '../../lib/telegramUi.mjs';

export interface TelegramBotCommandDef {
  command: string;
  description: string;
}

export const TELEGRAM_BOT_COMMANDS: TelegramBotCommandDef[] = [
  { command: 'status', description: 'Live deep health, D1, JioSaavn & circuit breaker' },
  { command: 'stats', description: 'Quick summary of health, cache & circuit' },
  { command: 'cache_stats', description: 'Edge LRU cache hit rate, singleflight & TTLs' },
  { command: 'invalidate', description: 'Clear edge cache (e.g. /invalidate search,tracks)' },
  { command: 'quota', description: 'Today Cloudflare Pages + Workers requests / 100k' },
  { command: 'deploy_info', description: 'Live OTA SHA vs GitHub latest APK release' },
  { command: 'sanity', description: 'Run live JioSaavn search check (/sanity <query>)' },
  { command: 'help', description: 'Show all Travel Moods bot commands' },
];

export interface TelegramWebhookDeps {
  runDeepHealth: (origin: string) => Promise<any>;
  runSearchSanity: (origin: string, query: string) => Promise<any>;
  checkRateLimit: (key: string, maxReq: number, windowMs: number) => boolean;
  getEnv: (key: string) => string;
  fetchImpl?: typeof fetch;
}

const LIVE_PROGRESS_COMMANDS = new Set([
  'status',
  'stats',
  'cache_stats',
  'invalidate',
  'quota',
  'deploy_info',
  'sanity',
]);

const DIVIDER = '━━━━━━━━━━━━━━';

export function parseTelegramCommand(rawText: string): { command: string; args: string } | null {
  const clean = String(rawText || '').trim();
  if (!clean.startsWith('/')) return null;
  const match = clean.match(/^\/([a-z0-9_]{1,32})(?:@[a-z0-9_]{3,64})?(?:\s+([\s\S]*))?$/i);
  if (!match) return null;
  return {
    command: match[1].toLowerCase(),
    args: String(match[2] || '').trim(),
  };
}

function jsonReply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function circuitVisualBar(state: string): { icon: string; bar: string; label: string } {
  if (state === 'CLOSED') {
    return { icon: '🟢', bar: renderProgressBar(100, 100).bar, label: '100% HEALTHY' };
  }
  if (state === 'HALF_OPEN') {
    return { icon: '🟡', bar: renderProgressBar(50, 100).bar, label: '50% PROBING' };
  }
  return { icon: '🔴', bar: renderProgressBar(0, 100).bar, label: '0% OPEN' };
}

function helpMessageHtml(): string {
  return [
    '🤖 <b>Travel Moods — Admin Bot</b>',
    DIVIDER,
    'Tap or type any command below:',
    '',
    '🟢 /status — <i>Health, D1, JioSaavn &amp; circuit bar</i>',
    '📊 /stats — <i>Overall health, cache &amp; circuit stats</i>',
    '🗄️ /cache_stats — <i>LRU capacity bar, hit rate &amp; TTLs</i>',
    '🧹 /invalidate <code>[tags]</code> — <i>Clear cache (default: search,tracks)</i>',
    '☁️ /quota — <i>Cloudflare daily usage &amp; remaining bar</i>',
    '🚀 /deploy_info — <i>Live OTA SHA vs GitHub APK build</i>',
    '🎵 /sanity <code>[query]</code> — <i>Live JioSaavn search check</i>',
    '❓ /help — <i>Show this menu</i>',
  ].join('\n');
}

function loadingMessageHtml(cmd: string): string {
  return [
    `⏳ <b>Running /${escapeHtml(cmd)}...</b>`,
    `<code>[▓▓▓░░░░░░░] 30%</code> <i>Fetching live metrics...</i>`,
  ].join('\n');
}

async function callTelegramApi(
  botToken: string,
  method: 'sendMessage' | 'editMessageText',
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch
): Promise<{ ok: boolean; status: number; messageId: number | null }> {
  try {
    const res = await fetchImpl(`https://api.telegram.org/bot${botToken}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(7000),
    });
    const raw = await res.text().catch(() => '');
    let parsed: any = null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
    if (!res.ok || parsed?.ok === false) {
      logEdgeError('telegram-webhook', method, `HTTP ${res.status}: ${raw.slice(0, 140)}`);
      return { ok: false, status: res.status, messageId: null };
    }
    return {
      ok: true,
      status: res.status,
      messageId: parsed?.result?.message_id ?? null,
    };
  } catch (err) {
    logEdgeError('telegram-webhook', method, err);
    return { ok: false, status: 0, messageId: null };
  }
}

async function executeTelegramCommand(
  cmd: string,
  args: string,
  origin: string,
  env: Record<string, any>,
  deps: TelegramWebhookDeps
): Promise<string> {
  const fetchImpl = deps.fetchImpl || fetch;

  if (cmd === 'start' || cmd === 'help') {
    return helpMessageHtml();
  }

  if (cmd === 'status') {
    const h = await deps.runDeepHealth(origin);
    const d1Ok = Boolean(h?.d1Bound && h?.deepChecks?.d1?.ok !== false);
    const jioOk = Boolean(h?.deepChecks?.jiosaavn?.ok);
    const cb = h?.circuitBreaker || jiosaavnCircuitBreaker.getStats();
    const cbState = String(cb?.state || 'UNKNOWN');
    const edgeOk = Boolean(h?.status === 'ok');
    const upChecks = [edgeOk, d1Ok, jioOk, cbState !== 'OPEN'].filter(Boolean).length;
    const healthBar = renderProgressBar(upChecks, 4);
    const cs = h?.cacheStats || serverLruCache.getStats();
    const cacheBar = renderProgressBar(cs?.size ?? 0, cs?.maxEntries ?? 500);
    const cbVis = circuitVisualBar(cbState);

    return [
      `${upChecks === 4 ? '🟢' : '🟡'} <b>Travel Moods — Live Status</b>`,
      DIVIDER,
      `💚 <b>System Health:</b> <code>[${healthBar.bar}] ${healthBar.pctText}</code> (${upChecks}/4 UP)`,
      '',
      `• Edge Runtime: <code>${escapeHtml(h?.runtime || 'edge')}</code> • ${latencyBadge(h?.latencyMs)}`,
      `• D1 Database: ${d1Ok ? '✅' : '❌'} <code>${d1Ok ? 'OK' : 'ISSUE'}</code> (${latencyBadge(h?.deepChecks?.d1?.latencyMs)})`,
      `• JioSaavn API: ${jioOk ? '✅' : '❌'} <code>${jioOk ? 'OK' : 'FAIL'}</code> (${latencyBadge(h?.deepChecks?.jiosaavn?.latencyMs)})`,
      `• Circuit: ${cbVis.icon} <code>${escapeHtml(cbState)}</code> (fails=${cb?.consecutiveFailures ?? 0}, short=${cb?.totalShortCircuits ?? 0})`,
      '',
      `🗄️ <b>Cache Slots:</b> <code>[${cacheBar.bar}] ${cacheBar.pctText}</code> (<code>${cs?.size ?? 0}/${cs?.maxEntries ?? 500}</code>)`,
      `🎯 <b>Hit Rate:</b> <code>${cs?.hitRate ?? 0}%</code>`,
    ].join('\n');
  }

  if (cmd === 'stats') {
    const h = await deps.runDeepHealth(origin);
    const cs = serverLruCache.getStats();
    const sf = sharedSingleflight.getStats();
    const cb = jiosaavnCircuitBreaker.getStats();
    const jioOk = Boolean(h?.deepChecks?.jiosaavn?.ok);
    const cacheBar = renderProgressBar(cs.size, cs.maxEntries);
    const hitBar = renderProgressBar(cs.hitRate, 100);
    const cbVis = circuitVisualBar(cb.state);

    return [
      `📊 <b>Travel Moods — Live Stats</b>`,
      DIVIDER,
      `${cbVis.icon} <b>Circuit:</b> <code>[${cbVis.bar}] ${escapeHtml(cb.state)}</code>`,
      `📦 <b>Cache Fill:</b> <code>[${cacheBar.bar}] ${cacheBar.pctText}</code> (<code>${cs.size}/${cs.maxEntries}</code>)`,
      `🎯 <b>Hit Rate:</b> <code>[${hitBar.bar}] ${cs.hitRate}%</code>`,
      '',
      `• JioSaavn Probe: ${jioOk ? '✅ OK' : '❌ FAIL'} • Edge: <code>${escapeHtml(h?.status || 'unknown')}</code>`,
      `• Cache Hits: L1=<code>${cs.hits}</code> | L2=<code>${cs.l2Hits}</code> | Miss=<code>${cs.misses}</code>`,
      `• Singleflight: coalesced <code>${sf.coalescedHits}/${sf.totalCalls}</code>`,
      `• Circuit Totals: ok=<code>${cb.totalSuccesses}</code> | fail=<code>${cb.totalFailures}</code> | short=<code>${cb.totalShortCircuits}</code>`,
    ].join('\n');
  }

  if (cmd === 'cache_stats') {
    const config = getCacheConfig(env);
    const cs = serverLruCache.getStats();
    const sf = sharedSingleflight.getStats();
    const cb = jiosaavnCircuitBreaker.getStats();
    const fillBar = renderProgressBar(cs.size, cs.maxEntries);
    const hitBar = renderProgressBar(cs.hitRate, 100);
    const cbVis = circuitVisualBar(cb.state);

    return [
      `🗄️ <b>Edge Cache &amp; Circuit Stats</b>`,
      DIVIDER,
      `📦 <b>Cache Fill:</b> <code>[${fillBar.bar}] ${fillBar.pctText}</code> (<code>${cs.size}/${cs.maxEntries}</code>)`,
      `🎯 <b>Hit Rate:</b> <code>[${hitBar.bar}] ${cs.hitRate}%</code>`,
      `${cbVis.icon} <b>Circuit:</b> <code>[${cbVis.bar}] ${escapeHtml(cb.state)}</code>`,
      '',
      `• Status: <code>${config.enabled ? 'ENABLED' : 'DISABLED'}</code>`,
      `• Breakdown: L1=<code>${cs.hits}</code> | L2=<code>${cs.l2Hits}</code> | Stale=<code>${cs.staleHits}</code> | Miss=<code>${cs.misses}</code>`,
      `• Singleflight: <code>${sf.coalescedHits}/${sf.totalCalls}</code> coalesced (inFlight=<code>${sf.inFlightCount}</code>)`,
      `• TTLs (sec): <code>search=${config.ttlSearchSec} resolve=${config.ttlResolveSec} tracks=${config.ttlTracksSec}</code>`,
    ].join('\n');
  }

  if (cmd === 'invalidate') {
    let tags = args
      ? args
          .split(/[\s,]+/)
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 10)
      : ['search', 'tracks'];
    if (tags.some((t) => t.toLowerCase() === 'all' || t === '*')) {
      tags = ['*'];
    }
    const beforeSize = serverLruCache.getStats().size;
    const { removedKeys } = serverLruCache.invalidateByTags(tags);
    const edgePurged = await purgeEdgeCacheByTags(tags);
    const clearBar = renderProgressBar(beforeSize > 0 ? removedKeys.length : 1, beforeSize > 0 ? beforeSize : 1);

    return [
      `🧹 <b>Edge Cache Invalidated</b>`,
      DIVIDER,
      `✅ <b>Cleared:</b> <code>[${clearBar.bar}] 100%</code>`,
      '',
      `• Tags: <code>${escapeHtml(tags.join(', '))}</code>`,
      `• L1 Keys Removed: <code>${removedKeys.length}</code>`,
      `• L2 Edge Entries Purged: <code>${edgePurged}</code>`,
    ].join('\n');
  }

  if (cmd === 'quota') {
    const cfToken = deps.getEnv('CLOUDFLARE_API_TOKEN');
    const cfAccount = deps.getEnv('CLOUDFLARE_ACCOUNT_ID');
    if (!cfToken || !cfAccount) {
      return [
        `⚠️ <b>Cloudflare Quota Tokens Missing</b>`,
        DIVIDER,
        `Add <code>CLOUDFLARE_API_TOKEN</code> and <code>CLOUDFLARE_ACCOUNT_ID</code> in Cloudflare Dashboard -&gt; travel-moods -&gt; Variables and Secrets.`,
      ].join('\n');
    }
    const q = await fetchCloudflareDailyQuota(cfToken, cfAccount);
    if (!q || (q as any).error) {
      return `❌ <b>Cloudflare Quota Error</b>\n<code>${escapeHtml((q as any)?.error || 'Empty response')}</code>`;
    }
    const usedBar = renderProgressBar(q.requests, 100_000);
    const leftBar = renderProgressBar(Math.max(0, 100_000 - q.requests), 100_000);
    const remaining = Math.max(0, 100_000 - q.requests);
    const statusBadge =
      usedBar.pct >= 90 ? '🔴 CRITICAL (&gt;90%)' : usedBar.pct >= 80 ? '🟡 HIGH (&gt;80%)' : '🟢 SAFE (&lt;80%)';

    return [
      `☁️ <b>Cloudflare Daily Quota (UTC)</b>`,
      DIVIDER,
      `📊 <b>Used:</b> <code>[${usedBar.bar}] ${usedBar.pctText}</code>`,
      `🔋 <b>Left:</b> <code>[${leftBar.bar}] ${usedBar.remainingPctText}</code>`,
      '',
      `• Total Requests: <code>${q.requests.toLocaleString('en-US')} / 100,000</code>`,
      `• Remaining Today: <code>${remaining.toLocaleString('en-US')}</code>`,
      `• Pages Functions: <code>${q.pagesRequests.toLocaleString('en-US')}</code>`,
      `• Workers Scripts: <code>${q.workersRequests.toLocaleString('en-US')}</code>`,
      `• Errors: <code>${q.errors}</code> ${q.errors === 0 ? '✅' : '⚠️'}`,
      '',
      `<i>Status: ${statusBadge}</i>`,
    ].join('\n');
  }

  if (cmd === 'deploy_info') {
    const ghRepo = deps.getEnv('GITHUB_REPOSITORY') || 'akramiyi/travel-moods';
    const [otaRes, ghRes] = await Promise.all([
      fetchImpl(`${origin}/updates/manifest.json?t=${Date.now()}`, { signal: AbortSignal.timeout(4000) }).catch(() => null),
      fetchImpl(`https://api.github.com/repos/${ghRepo}/releases/latest`, {
        headers: { 'User-Agent': 'travel-moods-bot/1.0', Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      }).catch(() => null),
    ]);
    const ota = otaRes && otaRes.ok ? ((await otaRes.json().catch(() => null)) as any) : null;
    const rel = ghRes && ghRes.ok ? ((await ghRes.json().catch(() => null)) as any) : null;
    const assets = Array.isArray(rel?.assets) ? rel.assets : [];
    const apk = assets.find((a: any) => String(a?.name || '').endsWith('.apk'));
    const apkMeta = assets.find((a: any) => a?.name === 'apk-manifest.json');
    let apkInfo: any = null;
    if (apkMeta?.browser_download_url) {
      const mRes = await fetchImpl(apkMeta.browser_download_url, { signal: AbortSignal.timeout(4000) }).catch(() => null);
      if (mRes && mRes.ok) apkInfo = await mRes.json().catch(() => null);
    }
    const otaSha = String(ota?.commitSha || 'unknown').slice(0, 7);
    const ghSha = String(apkInfo?.commit || 'unknown').slice(0, 7);
    const inSync = otaSha === ghSha && otaSha !== 'unknown';
    const sizeMb = apk?.size ? (Number(apk.size) / (1024 * 1024)).toFixed(1) : '?';
    const otaMb = ota?.sizeBytes ? (Number(ota.sizeBytes) / (1024 * 1024)).toFixed(2) : '?';
    const syncBar = renderProgressBar(inSync ? 100 : otaSha !== 'unknown' ? 50 : 0, 100);

    return [
      `🚀 <b>Travel Moods — Deploy Info</b>`,
      DIVIDER,
      `${inSync ? '✅' : '⏳'} <b>Sync:</b> <code>[${syncBar.bar}] ${inSync ? 'IN SYNC' : 'BUILDING / DIFF'}</code>`,
      '',
      `• Web/OTA SHA: <code>${escapeHtml(otaSha)}</code> (${otaMb} MB)`,
      `• Bundle ID: <code>${escapeHtml(ota?.bundleId || 'unknown')}</code>`,
      `• GitHub APK: <code>v${escapeHtml(apkInfo?.versionName || '?')}</code> • SHA=<code>${escapeHtml(ghSha)}</code> (${sizeMb} MB)`,
    ].join('\n');
  }

  if (cmd === 'sanity') {
    const query = (args || 'kesariya').replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, 60) || 'kesariya';
    const t0 = Date.now();
    const res = await deps.runSearchSanity(origin, query);
    const ms = Date.now() - t0;
    const tracks = Array.isArray(res?.tracks) ? res.tracks : [];
    const bar = renderProgressBar(tracks.length, 3);
    const preview = tracks
      .slice(0, 3)
      .map((t: any, i: number) => `${i + 1}. <b>${escapeHtml(t.title)}</b> — ${escapeHtml(t.artist)}`)
      .join('\n');

    return [
      `🎵 <b>Search Sanity ("${escapeHtml(query)}")</b>`,
      DIVIDER,
      `${tracks.length > 0 ? '✅' : '❌'} <b>Results:</b> <code>[${bar.bar}] ${tracks.length}/3</code> • ${latencyBadge(ms)}`,
      `• Provider: <code>${escapeHtml(res?.provider || 'unknown')}</code> • Circuit: <code>${escapeHtml(jiosaavnCircuitBreaker.getState())}</code>`,
      '',
      preview || '<i>No tracks returned.</i>',
    ].join('\n');
  }

  return `❓ Unknown command <code>/${escapeHtml(cmd)}</code>\nSend /help to see all commands.`;
}

export async function handleTelegramWebhookRequest(
  req: Request,
  env: Record<string, any>,
  deps: TelegramWebhookDeps
): Promise<Response> {
  if (req.method !== 'POST') {
    return jsonReply({ error: 'Method Not Allowed' }, 405);
  }

  const botToken = deps.getEnv('TELEGRAM_BOT_TOKEN');
  const webhookSecret = deps.getEnv('TELEGRAM_WEBHOOK_SECRET');
  const adminChatRaw = deps.getEnv('TELEGRAM_ADMIN_CHAT_ID') || deps.getEnv('TELEGRAM_CHAT_ID');
  const allowedChatIds = adminChatRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (!botToken || !webhookSecret || allowedChatIds.length === 0) {
    return jsonReply({ error: 'Telegram bot webhook is not configured.' }, 503);
  }

  const headerSecret = (req.headers.get('x-telegram-bot-api-secret-token') || '').trim();
  if (!constantTimeEqual(headerSecret, webhookSecret)) {
    return jsonReply({ error: 'Forbidden' }, 403);
  }

  const clientIp =
    (req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for')?.split(',')[0] || 'tg').trim();
  if (!deps.checkRateLimit(`tg:${clientIp}`, 25, 60_000)) {
    return jsonReply({ error: 'Too Many Requests' }, 429);
  }

  const body = await readBoundedJsonBody(req, 16_384);
  const msg = body?.message || body?.edited_message;
  const chatId = msg?.chat?.id !== undefined && msg?.chat?.id !== null ? String(msg.chat.id).trim() : '';
  if (!msg || !chatId) {
    return jsonReply({ ok: true, ignored: 'no_message' }, 200);
  }

  const isAllowedAdmin = allowedChatIds.some((allowed) => constantTimeEqual(chatId, allowed));
  if (!isAllowedAdmin) {
    logEdgeError('telegram-webhook', 'auth', 'Ignored message from non-admin chat', {
      hasText: Boolean(msg?.text),
    });
    return jsonReply({ ok: true, ignored: 'unauthorized_chat' }, 200);
  }

  const fetchImpl = deps.fetchImpl || fetch;
  const sendHtml = (text: string) =>
    callTelegramApi(
      botToken,
      'sendMessage',
      {
        chat_id: chatId,
        text: text.slice(0, 3900),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      },
      fetchImpl
    );

  const parsed = parseTelegramCommand(String(msg.text || ''));
  if (!parsed) {
    const delivered = await sendHtml('🤖 Send /help to see Travel Moods bot commands.');
    return jsonReply({ ok: true, command: 'non_command', delivered: delivered.ok }, 200);
  }

  let loadingMsgId: number | null = null;
  if (LIVE_PROGRESS_COMMANDS.has(parsed.command)) {
    const init = await sendHtml(loadingMessageHtml(parsed.command));
    if (init.ok && init.messageId) {
      loadingMsgId = init.messageId;
    }
  }

  const origin = new URL(req.url).origin;
  let replyText = '';
  try {
    replyText = await executeTelegramCommand(parsed.command, parsed.args, origin, env, deps);
  } catch (err) {
    logEdgeError('telegram-webhook', `cmd:${parsed.command}`, err);
    replyText = `❌ <b>Command /${escapeHtml(parsed.command)} failed</b>\n<code>${escapeHtml(
      err instanceof Error ? err.message : 'Unknown error'
    )}</code>`;
  }

  if (loadingMsgId) {
    const edited = await callTelegramApi(
      botToken,
      'editMessageText',
      {
        chat_id: chatId,
        message_id: loadingMsgId,
        text: replyText.slice(0, 3900),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      },
      fetchImpl
    );
    if (edited.ok) {
      return jsonReply({ ok: true, command: parsed.command, delivered: true, mode: 'edited' }, 200);
    }
  }

  const delivery = await sendHtml(replyText);
  return jsonReply({ ok: true, command: parsed.command, delivered: delivery.ok }, 200);
}
