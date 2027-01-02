// api/_lib/telegramWebhook.ts
// Authenticated two-way Telegram Bot webhook handler (strict secret-header + admin chat_id allowlist).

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

function helpMessageText(): string {
  return [
    '🤖 Travel Moods Admin Bot Commands',
    '',
    '/status — Live health, D1, JioSaavn & circuit breaker',
    '/stats — Combined health + cache + circuit summary',
    '/cache_stats — LRU size, hit rate, singleflight & TTLs',
    '/invalidate [tags] — Clear cache (default: search,tracks; ya "all")',
    '/quota — Cloudflare Pages + Workers requests / 100k',
    '/deploy_info — Live OTA manifest vs GitHub APK release',
    '/sanity [query] — Live search test (default: kesariya)',
    '/help — Show this command list',
  ].join('\n');
}

async function sendTelegramReply(
  botToken: string,
  chatId: string,
  text: string,
  fetchImpl: typeof fetch
): Promise<{ sent: boolean; status: number }> {
  try {
    const res = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: text.slice(0, 3900),
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      logEdgeError('telegram-webhook', 'sendMessage', `HTTP ${res.status}: ${errBody.slice(0, 140)}`);
    }
    return { sent: res.ok, status: res.status };
  } catch (err) {
    logEdgeError('telegram-webhook', 'sendMessage', err);
    return { sent: false, status: 0 };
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
    return helpMessageText();
  }

  if (cmd === 'status') {
    const h = await deps.runDeepHealth(origin);
    const d1Ok = Boolean(h?.d1Bound && h?.deepChecks?.d1?.ok !== false);
    const jioOk = Boolean(h?.deepChecks?.jiosaavn?.ok);
    const cb = h?.circuitBreaker || jiosaavnCircuitBreaker.getStats();
    const cs = h?.cacheStats || serverLruCache.getStats();
    return [
      `🟢 Travel Moods Live Status`,
      `• Overall: ${h?.status || 'unknown'} (${h?.runtime || 'edge'}, ${h?.latencyMs ?? '?'}ms)`,
      `• D1 Database: ${d1Ok ? 'OK' : 'ISSUE'} (${h?.deepChecks?.d1?.latencyMs ?? '-'}ms)`,
      `• JioSaavn Probe: ${jioOk ? 'OK' : 'FAIL'} (${h?.deepChecks?.jiosaavn?.latencyMs ?? '-'}ms)`,
      `• Circuit Breaker: ${cb?.state || 'UNKNOWN'} (failures=${cb?.consecutiveFailures ?? 0}, shortCircuits=${cb?.totalShortCircuits ?? 0})`,
      `• Isolate Cache: ${cs?.size ?? 0}/${cs?.maxEntries ?? 500} (hitRate=${cs?.hitRate ?? 0}%)`,
    ].join('\n');
  }

  if (cmd === 'stats') {
    const h = await deps.runDeepHealth(origin);
    const cs = serverLruCache.getStats();
    const sf = sharedSingleflight.getStats();
    const cb = jiosaavnCircuitBreaker.getStats();
    const jioOk = Boolean(h?.deepChecks?.jiosaavn?.ok);
    return [
      `📊 Travel Moods Live Stats`,
      `• Status: ${h?.status || 'unknown'} | JioSaavn: ${jioOk ? 'OK' : 'FAIL'} | Circuit: ${cb.state}`,
      `• Cache: ${cs.size}/${cs.maxEntries} entries | HitRate: ${cs.hitRate}% (L1=${cs.hits}, L2=${cs.l2Hits}, misses=${cs.misses})`,
      `• Singleflight: coalesced=${sf.coalescedHits}, total=${sf.totalCalls}`,
      `• Circuit Totals: ok=${cb.totalSuccesses}, fail=${cb.totalFailures}, short=${cb.totalShortCircuits}`,
    ].join('\n');
  }

  if (cmd === 'cache_stats') {
    const config = getCacheConfig(env);
    const cs = serverLruCache.getStats();
    const sf = sharedSingleflight.getStats();
    const cb = jiosaavnCircuitBreaker.getStats();
    return [
      `🗄️ Edge Cache Stats (This Isolate)`,
      `• Enabled: ${config.enabled ? 'yes' : 'no'}`,
      `• Entries: ${cs.size}/${cs.maxEntries} | HitRate: ${cs.hitRate}%`,
      `• Hits: L1=${cs.hits}, L2=${cs.l2Hits}, Stale=${cs.staleHits}, Miss=${cs.misses}`,
      `• Singleflight Coalesced: ${sf.coalescedHits}/${sf.totalCalls} (inFlight=${sf.inFlightCount})`,
      `• Circuit Breaker: ${cb.state} (ok=${cb.totalSuccesses}, fail=${cb.totalFailures}, short=${cb.totalShortCircuits})`,
      `• TTLs (s): search=${config.ttlSearchSec}, resolve=${config.ttlResolveSec}, tracks=${config.ttlTracksSec}`,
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
    const { removedKeys } = serverLruCache.invalidateByTags(tags);
    const edgePurged = await purgeEdgeCacheByTags(tags);
    return [
      `🧹 Edge Cache Invalidated`,
      `• Tags: ${tags.join(', ')}`,
      `• L1 Isolate Keys Removed: ${removedKeys.length}`,
      `• L2 Edge Entries Purged: ${edgePurged}`,
    ].join('\n');
  }

  if (cmd === 'quota') {
    const cfToken = deps.getEnv('CLOUDFLARE_API_TOKEN');
    const cfAccount = deps.getEnv('CLOUDFLARE_ACCOUNT_ID');
    if (!cfToken || !cfAccount) {
      return [
        `⚠️ Cloudflare quota tokens not set in Cloudflare Pages env.`,
        `Add CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID in Cloudflare Dashboard -> travel-moods -> Settings -> Variables and Secrets.`,
      ].join('\n');
    }
    const q = await fetchCloudflareDailyQuota(cfToken, cfAccount);
    if (!q || (q as any).error) {
      return `❌ Cloudflare Quota Error: ${(q as any)?.error || 'Empty response'}`;
    }
    return [
      `☁️ Cloudflare Today Quota (UTC)`,
      `• Total Requests: ${q.requests} / 100,000 (${q.pctOfFreeQuota}%)`,
      `• Pages Functions: ${q.pagesRequests}`,
      `• Workers Scripts: ${q.workersRequests}`,
      `• Errors: ${q.errors}`,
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
    const sizeMb = apk?.size ? (Number(apk.size) / (1024 * 1024)).toFixed(1) : '?';
    return [
      `🚀 Travel Moods Deploy Info`,
      `• Web/OTA SHA: ${otaSha} (bundle=${ota?.bundleId || 'unknown'})`,
      `• GitHub APK: v${apkInfo?.versionName || '?'} | SHA=${ghSha} | ${sizeMb} MB`,
      `• Sync: ${otaSha === ghSha && otaSha !== 'unknown' ? '✅ IN SYNC' : '⚠️ CHECK SYNC'}`,
    ].join('\n');
  }

  if (cmd === 'sanity') {
    const query = (args || 'kesariya').replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, 60) || 'kesariya';
    const t0 = Date.now();
    const res = await deps.runSearchSanity(origin, query);
    const ms = Date.now() - t0;
    const tracks = Array.isArray(res?.tracks) ? res.tracks : [];
    const preview = tracks
      .slice(0, 3)
      .map((t: any, i: number) => `${i + 1}. ${t.title} — ${t.artist}`)
      .join('\n');
    return [
      `🎵 Search Sanity ("${query}")`,
      `• Provider: ${res?.provider || 'unknown'} | Count: ${tracks.length} | Time: ${ms}ms`,
      `• Circuit: ${jiosaavnCircuitBreaker.getState()}`,
      preview || 'No tracks returned.',
    ].join('\n');
  }

  return `❓ Unknown command "/${cmd}".\nSend /help to see all supported commands.`;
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

  const parsed = parseTelegramCommand(String(msg.text || ''));
  if (!parsed) {
    const delivered = await sendTelegramReply(
      botToken,
      chatId,
      'Send /help to see Travel Moods bot commands.',
      deps.fetchImpl || fetch
    );
    return jsonReply({ ok: true, command: 'non_command', delivered: delivered.sent }, 200);
  }

  const origin = new URL(req.url).origin;
  let replyText = '';
  try {
    replyText = await executeTelegramCommand(parsed.command, parsed.args, origin, env, deps);
  } catch (err) {
    logEdgeError('telegram-webhook', `cmd:${parsed.command}`, err);
    replyText = `❌ Command /${parsed.command} failed: ${err instanceof Error ? err.message : 'Unknown error'}`;
  }

  const delivery = await sendTelegramReply(botToken, chatId, replyText, deps.fetchImpl || fetch);
  return jsonReply({ ok: true, command: parsed.command, delivered: delivery.sent }, 200);
}
