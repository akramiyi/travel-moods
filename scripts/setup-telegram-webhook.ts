// scripts/setup-telegram-webhook.ts
// One-time setup helper to register Telegram bot commands menu (/status, /cache_stats, etc.) & webhook URL.
// Usage (PowerShell):
//   $env:TELEGRAM_BOT_TOKEN="123456:ABC..."
//   $env:TELEGRAM_WEBHOOK_SECRET="your-random-secret"
//   npx tsx scripts/setup-telegram-webhook.ts

import { TELEGRAM_BOT_COMMANDS } from '../api/_lib/telegramWebhook.js';

async function callTelegram(token: string, method: string, payload: unknown) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  const json = await res.json().catch(() => ({ ok: false, status: res.status }));
  return { ok: res.ok && json?.ok !== false, status: res.status, json };
}

async function main() {
  const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const secret = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  const webhookUrl = String(
    process.env.TELEGRAM_WEBHOOK_URL || 'https://travelmoods.sbs/api/telegram-webhook'
  ).trim();

  if (!token || !secret) {
    console.error(
      'Missing env vars. Set TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET before running this script.'
    );
    process.exit(1);
  }
  if (secret.length < 16 || !/^[A-Za-z0-9_-]{1,256}$/.test(secret)) {
    console.error(
      'TELEGRAM_WEBHOOK_SECRET must be 16-256 characters using only A-Z, a-z, 0-9, _ or -.'
    );
    process.exit(1);
  }

  const cmdRes = await callTelegram(token, 'setMyCommands', { commands: TELEGRAM_BOT_COMMANDS });
  console.log('setMyCommands:', JSON.stringify(cmdRes.json));
  if (!cmdRes.ok) process.exit(1);

  const hookRes = await callTelegram(token, 'setWebhook', {
    url: webhookUrl,
    secret_token: secret,
    allowed_updates: ['message'],
    drop_pending_updates: true,
  });
  console.log('setWebhook:', JSON.stringify(hookRes.json));
  if (!hookRes.ok) process.exit(1);

  const infoRes = await callTelegram(token, 'getWebhookInfo', null);
  console.log('getWebhookInfo:', JSON.stringify(infoRes.json));
}

main().catch((err) => {
  console.error('Setup failed:', err);
  process.exit(1);
});
