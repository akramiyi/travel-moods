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
 * Reject extreme spike samples (e.g., radio wake-up / stalled socket) so they
 * cannot poison NTP clock offset calibration on weak mobile networks.
 */
export function isClockSampleUsable(sample: ClockSample): boolean {
  return (
    Number.isFinite(sample.rttMs) &&
    Number.isFinite(sample.offsetMs) &&
    sample.rttMs >= 0 &&
    sample.rttMs <= 6000
  );
}

/**
 * Exponential reconnect backoff (capped at 15s) to avoid storming Supabase
 * Realtime when signal drops briefly on 3G/4G.
 */
export function computeReconnectDelayMs(attempt: number): number {
  const safe = Math.max(0, Math.min(8, Math.floor(attempt)));
  return Math.min(15_000, Math.round(1200 * Math.pow(2, safe)));
}

/**
 * Smooth Spotify Jam-style drift policy (adaptive to measured RTT):
 * - <= deadband (250ms on fast net, up to 650ms on slow/jittery net): ignore
 * - deadband..seekThreshold (3000..4500ms): pitch-preserving speed nudge (1.015x / 0.985x)
 * - > seekThreshold: hard seek (with cooldown enforced in caller)
 */
export function computeDriftAction(
  localPosMs: number,
  targetPosMs: number,
  rttMs?: number | null
): DriftAction {
  const deltaMs = Math.round(localPosMs - targetPosMs);
  const abs = Math.abs(deltaMs);
  const extraRtt = rttMs && rttMs > 150 ? rttMs - 150 : 0;
  const deadbandMs = Math.min(650, 250 + Math.round(extraRtt * 0.45));
  const seekThresholdMs = Math.min(4500, 3000 + Math.round(extraRtt * 1.5));
  if (abs <= deadbandMs) return { kind: 'ok', deltaMs, rate: 1 };
  if (abs <= seekThresholdMs) {
    return { kind: 'nudge', deltaMs, rate: deltaMs < 0 ? 1.015 : 0.985 };
  }
  return { kind: 'seek', deltaMs, targetMs: Math.max(0, Math.round(targetPosMs)) };
}
