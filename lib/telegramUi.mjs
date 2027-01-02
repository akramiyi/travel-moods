// lib/telegramUi.mjs
// Shared Telegram HTML formatting & Unicode progress/loading bar helpers (used by webhook bot & CI monitor).

export function escapeHtml(input) {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Renders a crisp fixed-width progress bar using solid/light blocks.
 * @param {number} used
 * @param {number} total
 * @param {number} width
 */
export function renderProgressBar(used, total, width = 10) {
  const safeTotal = Number(total);
  const safeUsed = Number(used);
  const ratio =
    Number.isFinite(safeTotal) && safeTotal > 0 && Number.isFinite(safeUsed)
      ? Math.max(0, Math.min(1, safeUsed / safeTotal))
      : 0;
  const filledCount = Math.round(ratio * width);
  const emptyCount = Math.max(0, width - filledCount);
  const bar = `${'█'.repeat(filledCount)}${'░'.repeat(emptyCount)}`;
  const pct = Number((ratio * 100).toFixed(1));
  return {
    bar,
    pct,
    pctText: `${pct}%`,
    remainingPctText: `${Number((100 - pct).toFixed(1))}%`,
  };
}

export function latencyBadge(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 0) return '⚪ -';
  if (n <= 400) return `⚡ ${n}ms`;
  if (n <= 1200) return `🟡 ${n}ms`;
  return `🔴 ${n}ms`;
}
