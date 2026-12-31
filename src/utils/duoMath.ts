export interface ClockSample {
  rttMs: number;
  offsetMs: number;
}

export type DriftAction =
  | { kind: 'ok'; deltaMs: number; rate: 1 }
  | { kind: 'nudge'; deltaMs: number; rate: number }
  | { kind: 'seek'; deltaMs: number; targetMs: number };

export function normalizeJoinCode(raw: string): string {
  return (raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function buildDuoShareUrl(
  joinCode: string,
  origin = 'https://travelmoods.sbs'
): string {
  const base = (origin || 'https://travelmoods.sbs').replace(/\/+$/, '');
  return `${base}/music?duo=${encodeURIComponent(normalizeJoinCode(joinCode))}`;
}

/**
 * NTP / Cristian's algorithm using rolling minimum RTT sample.
 * offset = remoteTs - (sendLocalTs + rtt / 2)
 */
export function computeClockOffsetMs(samples: ClockSample[]): number {
  if (samples.length === 0) return 0;
  let best = samples[0];
  for (let i = 1; i < samples.length; i += 1) {
    if (samples[i].rttMs < best.rttMs) best = samples[i];
  }
  return Math.round(best.offsetMs);
}

/**
 * Smooth Spotify Jam-style drift policy:
 * - <= 250ms: ignore (inaudible, prevents jitter)
 * - 250..3000ms: pitch-preserving speed nudge (1.015x catch-up / 0.985x slow-down, never pauses audio)
 * - > 3000ms: hard seek (with cooldown enforced in caller)
 */
export function computeDriftAction(localPosMs: number, targetPosMs: number): DriftAction {
  const deltaMs = Math.round(localPosMs - targetPosMs);
  const abs = Math.abs(deltaMs);
  if (abs <= 250) return { kind: 'ok', deltaMs, rate: 1 };
  if (abs <= 3000) {
    return { kind: 'nudge', deltaMs, rate: deltaMs < 0 ? 1.015 : 0.985 };
  }
  return { kind: 'seek', deltaMs, targetMs: Math.max(0, Math.round(targetPosMs)) };
}
