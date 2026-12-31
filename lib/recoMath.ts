// lib/recoMath.ts
// Shared Phase 1 & Phase 2 recommendation math for Cloudflare Edge Functions + Web/APK Client:
// - Granular playback reward classification & bounded discounted Beta (Thompson Sampling) updates
// - Sliding pseudo-count cap (alpha + beta <= 40) so preferences keep adapting
// - Dynamic channel interleaving quotas
// - Pure metadata heuristic vector, session mood-transition momentum, and Multi-Cluster MMR diversity

export type RecoChannel = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

export const RECO_CHANNELS: readonly RecoChannel[] = ['A', 'B', 'C', 'D', 'E', 'F'];

export interface BanditArmState {
  alpha: number;
  beta: number;
  updatedAt?: number;
}

export type ChannelBanditMap = Record<RecoChannel, BanditArmState>;

export type PlaybackOutcomeKind = 'complete' | 'engaged' | 'partial_skip' | 'quick_skip';

export const BANDIT_SLIDING_CAP = 40;
export const BANDIT_DECAY_HALF_DAYS = 14;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const DEFAULT_BANDIT_PRIORS: Record<RecoChannel, { alpha: number; beta: number }> = {
  A: { alpha: 4.0, beta: 6.0 }, // Same Artist baseline ~0.40
  B: { alpha: 2.5, beta: 7.5 }, // Co-occurrence baseline ~0.25
  C: { alpha: 2.0, beta: 8.0 }, // Mood/Language baseline ~0.20
  D: { alpha: 1.2, beta: 8.8 }, // Trending baseline ~0.12
  E: { alpha: 0.8, beta: 9.2 }, // Era/Metadata baseline ~0.08
  F: { alpha: 1.1, beta: 8.9 }, // Discovery baseline ~0.11
};

export function clampNumber(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

export function inferTrackMoodShared(
  title: string,
  artist: string,
  album = '',
  explicitMood = ''
): string {
  const explicit = (explicitMood || '').trim().toLowerCase();
  if (explicit) return explicit;
  const text = `${title} ${artist} ${album}`.toLowerCase();
  // Check sad & party before romantic so breakup tracks mentioning "dil"/"tum" or club tracks don't misclassify
  if (
    /\b(channa|mereya|judai|bewafa|tanhai|dard|aansu|agar tum|sad|tadap|hamdard|humdard|naina|zaroorat|fitoor|khairiyat|chaahunga|adhoore|adhuri|bekhayali|tujhe kitna|banjaara|galliyan|bhula|alvida|ruswai|phir bhi|ae dil hai mushkil|kal ho naa ho|muskurane|kabira|lo maan liya|thodi jagah|mera dil bhi|kyunki|heartbreak|breakup)\b/.test(
      text
    )
  ) {
    return 'sad';
  }
  if (
    /\b(party|nach|dance|dj|club|patola|badtameez|hookah|kar gayi|workout|energy|daaru|aaj ki raat|thumkeshwari|nashe|gallan|laung laachi|sadda|slowly|mast kalander|bom diggy|kala chashma|dilbar|pataka|bhangra|proper patola|jatt te|saregama\s*carvaan\s*party)\b/.test(
      text
    )
  ) {
    return 'party';
  }
  if (
    /\b(kesariya|tum|pyar|pyaar|ishq|dil|mohabbat|apna|raabta|shayad|satranga|tujh|rab|kalank|love|romance|humsafar|chand mera|pal pal|phir mohabbat|zihaal|jugraafiya|gale lag|tu hi|tere bina|raataan|pehli nazar|bahut jatate)\b/.test(
      text
    )
  ) {
    return 'romantic';
  }
  if (/\b(kun|faya|sufi|qalandar|maula|noor|mangal|qawwali|devotional|ramayana)\b/.test(text)) {
    return 'soulful';
  }
  if (/\b(ilahi|roobaroo|safar|rahi|drive|highway|yeh jawaani|travel|road|patakha)\b/.test(text)) {
    return 'road trip';
  }
  if (/\b(faded|spectre|darkside|ignite|alone|walker|edm|electronic|on my way)\b/.test(text)) {
    return 'electronic';
  }
  return 'popular';
}

export function decayBanditArm(
  channel: RecoChannel,
  rawArm: Partial<BanditArmState> | undefined,
  nowMs = Date.now()
): BanditArmState {
  const prior = DEFAULT_BANDIT_PRIORS[channel];
  if (!rawArm || typeof rawArm !== 'object') {
    return { alpha: prior.alpha, beta: prior.beta, updatedAt: nowMs };
  }
  const rawAlpha = clampNumber(Number(rawArm.alpha ?? prior.alpha), 0.5, BANDIT_SLIDING_CAP);
  const rawBeta = clampNumber(Number(rawArm.beta ?? prior.beta), 0.5, BANDIT_SLIDING_CAP);
  const updatedAt = Number(rawArm.updatedAt || nowMs) || nowMs;
  const daysSince = Math.max(0, (nowMs - updatedAt) / MS_PER_DAY);
  const decay = Math.exp(-daysSince / BANDIT_DECAY_HALF_DAYS);

  // Decay gently toward channel prior so cold-start behavior recovers gracefully over idle weeks
  const alpha = prior.alpha + (rawAlpha - prior.alpha) * decay;
  const beta = prior.beta + (rawBeta - prior.beta) * decay;
  return {
    alpha: Number(clampNumber(alpha, 0.5, BANDIT_SLIDING_CAP).toFixed(4)),
    beta: Number(clampNumber(beta, 0.5, BANDIT_SLIDING_CAP).toFixed(4)),
    updatedAt: nowMs,
  };
}

export function enforceBanditSlidingCap(
  alpha: number,
  beta: number,
  nowMs = Date.now()
): BanditArmState {
  let a = Math.max(0.5, Number.isFinite(alpha) ? alpha : 1.0);
  let b = Math.max(0.5, Number.isFinite(beta) ? beta : 1.0);
  const total = a + b;
  if (total > BANDIT_SLIDING_CAP) {
    const scale = BANDIT_SLIDING_CAP / total;
    a = Math.max(0.5, a * scale);
    b = Math.max(0.5, b * scale);
    const excess = a + b - BANDIT_SLIDING_CAP;
    if (excess > 0) {
      if (a >= b) a = Math.max(0.5, a - excess);
      else b = Math.max(0.5, b - excess);
    }
  }
  return {
    alpha: Math.max(0.5, Math.floor(a * 10000) / 10000),
    beta: Math.max(0.5, Math.floor(b * 10000) / 10000),
    updatedAt: nowMs,
  };
}

export function classifyPlaybackOutcome(params: {
  listenedSec: number;
  durationSec: number;
  naturalEnd?: boolean;
}): {
  outcome: PlaybackOutcomeKind;
  completionRatio: number;
  boundedReward: number;
} {
  const listened = Math.max(0, Number(params.listenedSec) || 0);
  const duration = Math.max(0, Number(params.durationSec) || 0);
  const ratio =
    params.naturalEnd && (duration <= 0 || listened >= duration * 0.65)
      ? 1
      : duration > 0
      ? clampNumber(listened / duration, 0, 1)
      : clampNumber(listened / 180, 0, 1);

  if (params.naturalEnd || (duration > 0 && ratio >= 0.8)) {
    return { outcome: 'complete', completionRatio: Math.max(ratio, 0.8), boundedReward: 0.92 };
  }
  if (listened >= 30 || ratio >= 0.45) {
    return {
      outcome: 'engaged',
      completionRatio: ratio,
      boundedReward: Number(clampNumber(0.55 + 0.3 * ratio, 0.55, 0.85).toFixed(4)),
    };
  }
  if (listened >= 8) {
    return { outcome: 'partial_skip', completionRatio: ratio, boundedReward: 0.25 };
  }
  return { outcome: 'quick_skip', completionRatio: ratio, boundedReward: 0.0 };
}

export function applyBoundedBanditReward(
  channel: RecoChannel,
  rawArm: Partial<BanditArmState> | undefined,
  boundedReward: number,
  observationWeight = 1.0,
  nowMs = Date.now()
): BanditArmState {
  const decayed = decayBanditArm(channel, rawArm, nowMs);
  const r = clampNumber(boundedReward, 0, 1);
  const w = clampNumber(observationWeight, 0.1, 1.5);
  return enforceBanditSlidingCap(decayed.alpha + r * w, decayed.beta + (1 - r) * w, nowMs);
}

// Box-Muller normal sample for Marsaglia-Tsang Gamma generation
function sampleNormal(rng: () => number): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function sampleGamma(shape: number, rng: () => number): number {
  if (!Number.isFinite(shape) || shape <= 0) return 1;
  if (shape < 1) {
    const g = sampleGamma(shape + 1, rng);
    const u = Math.max(1e-7, rng());
    return g * Math.pow(u, 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (let i = 0; i < 32; i++) {
    const x = sampleNormal(rng);
    const v = 1 + c * x;
    if (v <= 0) continue;
    const v3 = v * v * v;
    const u = Math.max(1e-7, rng());
    if (u < 1 - 0.0331 * x * x * x * x) return d * v3;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v3 + Math.log(v3))) return d * v3;
  }
  return Math.max(0.05, shape);
}

export function sampleBeta(alpha: number, beta: number, rng: () => number = Math.random): number {
  const a = Math.max(0.2, alpha);
  const b = Math.max(0.2, beta);
  const x = sampleGamma(a, rng);
  const y = sampleGamma(b, rng);
  const denom = x + y;
  if (denom <= 0) return a / (a + b);
  return clampNumber(x / denom, 0.02, 0.98);
}

export function sampleChannelWeights(
  channelBandit?: Partial<Record<RecoChannel, Partial<BanditArmState>>>,
  rng: () => number = Math.random,
  nowMs = Date.now()
): Record<RecoChannel, number> {
  const rawSamples: Record<RecoChannel, number> = { A: 0.4, B: 0.25, C: 0.2, D: 0.1, E: 0.05, F: 0.08 };
  let totalSample = 0;

  for (const ch of RECO_CHANNELS) {
    const prior = DEFAULT_BANDIT_PRIORS[ch];
    const priorMean = prior.alpha / (prior.alpha + prior.beta);
    const arm = decayBanditArm(ch, channelBandit?.[ch], nowMs);
    const hasPersonalObs =
      Math.abs(arm.alpha - prior.alpha) > 0.05 || Math.abs(arm.beta - prior.beta) > 0.05;

    if (!hasPersonalObs) {
      // Cold user -> stay close to tuned baseline priors cleanly
      rawSamples[ch] = priorMean;
    } else {
      const sampled = sampleBeta(arm.alpha, arm.beta, rng);
      const obsCount = Math.max(0, arm.alpha + arm.beta - (prior.alpha + prior.beta));
      const confidence = Math.min(1, obsCount / 6);
      // Smooth blend for very few interactions + floor 0.04 so discovery never dies completely
      const blended = priorMean * (1 - confidence) + sampled * confidence;
      rawSamples[ch] = clampNumber(blended, 0.04, 0.65);
    }
    totalSample += rawSamples[ch];
  }

  // Normalize sum to 1.08 (matches baseline A..F total mass) so scoring deltas stay calibrated
  const TARGET_MASS = 1.08;
  const factor = totalSample > 0 ? TARGET_MASS / totalSample : 1;
  const normalized = {} as Record<RecoChannel, number>;
  for (const ch of RECO_CHANNELS) {
    normalized[ch] = Number((rawSamples[ch] * factor).toFixed(4));
  }
  return normalized;
}

export function buildDynamicRoundRobinSequence(
  weights: Record<RecoChannel, number>
): RecoChannel[] {
  const total = RECO_CHANNELS.reduce((acc, ch) => acc + Math.max(0.02, weights[ch] || 0), 0);
  const SLOTS = 10;
  const counts: Record<RecoChannel, number> = { A: 1, B: 1, C: 1, D: 1, E: 1, F: 1 };
  let assigned = 6; // Guarantee >=1 slot per channel first

  // Distribute remaining 4 slots proportionally via largest remainder
  const remainders: Array<{ ch: RecoChannel; rem: number }> = [];
  for (const ch of RECO_CHANNELS) {
    const ideal = (Math.max(0.02, weights[ch] || 0) / total) * SLOTS;
    const extra = Math.max(0, Math.floor(ideal) - 1);
    const take = Math.min(3, extra);
    counts[ch] += take;
    assigned += take;
    remainders.push({ ch, rem: ideal - counts[ch] });
  }
  remainders.sort((a, b) => b.rem - a.rem);
  let rIdx = 0;
  while (assigned < SLOTS && remainders.length > 0) {
    const ch = remainders[rIdx % remainders.length].ch;
    if (counts[ch] < 4) {
      counts[ch] += 1;
      assigned += 1;
    }
    rIdx += 1;
    if (rIdx > 20) break;
  }

  // Spread slots smoothly using deficit interleaving (avoids AAA clusters)
  const sequence: RecoChannel[] = [];
  const remaining = { ...counts };
  const progress: Record<RecoChannel, number> = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 };

  while (sequence.length < SLOTS) {
    let picked: RecoChannel | null = null;
    let bestNeed = -Infinity;
    for (const ch of RECO_CHANNELS) {
      if (remaining[ch] <= 0) continue;
      progress[ch] += counts[ch];
      if (progress[ch] > bestNeed) {
        bestNeed = progress[ch];
        picked = ch;
      }
    }
    if (!picked) break;
    sequence.push(picked);
    remaining[picked] -= 1;
    progress[picked] -= SLOTS;
  }
  return sequence.length > 0 ? sequence : ['A', 'B', 'C', 'A', 'B', 'D', 'C', 'F', 'E'];
}

export interface TrackMetadataVectorInput {
  baseTitle: string;
  primaryArtist: string;
  albumKey: string;
  language: string;
  mood: string;
  yearBucket: string;
  durBucket: string;
}

export function getYearBucket(yearRaw: unknown): string {
  const y = parseInt(String(yearRaw || '0'), 10);
  if (!Number.isFinite(y) || y < 1950) return 'unknown';
  if (y < 2000) return 'classic';
  if (y < 2010) return '2000s';
  if (y < 2020) return '2010s';
  return '2020s';
}

export function getDurationBucket(durSec: number): string {
  if (!Number.isFinite(durSec) || durSec <= 0) return 'mid';
  if (durSec < 180) return 'short';
  if (durSec <= 270) return 'mid';
  return 'long';
}

export function computeMetadataSimilarity(
  a: TrackMetadataVectorInput,
  b: TrackMetadataVectorInput
): number {
  let sim = 0;
  if (a.primaryArtist && b.primaryArtist && a.primaryArtist === b.primaryArtist) sim += 0.42;
  if (
    a.albumKey &&
    b.albumKey &&
    a.albumKey !== 'single' &&
    a.albumKey.length >= 3 &&
    a.albumKey === b.albumKey
  ) {
    sim += 0.2;
  }
  if (a.mood && b.mood && a.mood === b.mood) sim += 0.18;
  if (a.language && b.language && a.language === b.language) sim += 0.1;
  if (a.yearBucket !== 'unknown' && a.yearBucket === b.yearBucket) sim += 0.05;
  if (a.durBucket === b.durBucket) sim += 0.05;
  return clampNumber(sim, 0, 1);
}

export function computeTransitionMomentumBoost(
  recentMoods: string[] | undefined,
  candidateMood: string,
  moodTransitions: Record<string, number> | undefined
): number {
  if (!recentMoods?.length || !candidateMood || !moodTransitions) return 0;
  const cand = candidateMood.toLowerCase();
  const latestNewestFirst = String(recentMoods[0] || '').trim().toLowerCase();
  const latestChronological = String(recentMoods[recentMoods.length - 1] || '').trim().toLowerCase();

  const wPrimary = latestNewestFirst
    ? Number(moodTransitions[`${latestNewestFirst}>${cand}`] || 0) || 0
    : 0;
  const wTail =
    latestChronological && latestChronological !== latestNewestFirst
      ? Number(moodTransitions[`${latestChronological}>${cand}`] || 0) || 0
      : 0;

  const weight = wPrimary !== 0 ? wPrimary : wTail;
  if (weight === 0) return 0;
  // Soft saturating boost/penalty bounded in [-0.18, +0.22]
  return weight > 0
    ? Number(Math.min(0.22, weight * 0.055).toFixed(4))
    : Number(Math.max(-0.18, weight * 0.055).toFixed(4));
}

export interface MmrSelectableCandidate<T> {
  item: T;
  baseScore: number;
  clusterKey: string;
  features: TrackMetadataVectorInput;
}

/**
 * Multi-Cluster + MMR diversity re-ranker (pure math, <1ms):
 * 1. Prevents consecutive artist clones (strict <=2 adjacent gap / <=2 artist cap when alternatives exist)
 * 2. Penalizes high metadata similarity to recent 3 picked items (Maximal Marginal Relevance)
 * 3. Balances up to 3 taste clusters (prevents single-mood/single-language filter bubble)
 */
export function selectWithMmrAndClusters<T>(
  candidates: MmrSelectableCandidate<T>[],
  limit: number,
  opts?: { mmrLambda?: number; enforceUniqueAlbum?: boolean }
): T[] {
  if (!Array.isArray(candidates) || candidates.length === 0 || limit <= 0) return [];
  const mmrLambda = opts?.mmrLambda ?? 0.72;
  const enforceAlbum = opts?.enforceUniqueAlbum ?? true;

  const pool = [...candidates].sort((a, b) => b.baseScore - a.baseScore);
  const selected: MmrSelectableCandidate<T>[] = [];
  const selectedTitles = new Set<string>();
  const selectedAlbums = new Set<string>();
  const artistCounts = new Map<string, number>();
  const clusterCounts = new Map<string, number>();
  const distinctClusters = new Set(pool.map((c) => c.clusterKey).filter(Boolean)).size;

  const pickNext = (strictGuards: boolean): MmrSelectableCandidate<T> | null => {
    let bestIdx = -1;
    let bestScore = -Infinity;

    for (let i = 0; i < pool.length; i++) {
      const cand = pool[i];
      if (selectedTitles.has(cand.features.baseTitle)) continue;

      if (strictGuards) {
        if (
          enforceAlbum &&
          cand.features.albumKey !== 'single' &&
          cand.features.albumKey.length >= 3 &&
          selectedAlbums.has(cand.features.albumKey)
        ) {
          continue;
        }
        const totalForArtist = artistCounts.get(cand.features.primaryArtist) || 0;
        if (totalForArtist >= 2) continue;
        const len = selected.length;
        if (
          len >= 1 &&
          selected[len - 1].features.primaryArtist === cand.features.primaryArtist
        ) {
          continue;
        }
      }

      // Compute max similarity against the last 3 selected tracks for local MMR variety
      let maxSim = 0;
      const windowStart = Math.max(0, selected.length - 3);
      for (let j = windowStart; j < selected.length; j++) {
        const sim = computeMetadataSimilarity(cand.features, selected[j].features);
        if (sim > maxSim) maxSim = sim;
      }

      // Multi-cluster exploration lift when one cluster begins dominating >50% of queue
      let clusterBalance = 0;
      if (distinctClusters >= 2 && selected.length >= 2) {
        const cCount = clusterCounts.get(cand.clusterKey) || 0;
        const share = cCount / selected.length;
        if (share === 0) clusterBalance = 0.14;
        else if (share < 0.25) clusterBalance = 0.06;
        else if (share > 0.55) clusterBalance = -0.12;
      }

      const mmrScore =
        mmrLambda * cand.baseScore - (1 - mmrLambda) * maxSim + clusterBalance;

      if (mmrScore > bestScore) {
        bestScore = mmrScore;
        bestIdx = i;
      }
    }

    if (bestIdx < 0) return null;
    const [chosen] = pool.splice(bestIdx, 1);
    return chosen;
  };

  while (selected.length < limit && pool.length > 0) {
    const next = pickNext(true) ?? pickNext(false);
    if (!next) break;
    selected.push(next);
    selectedTitles.add(next.features.baseTitle);
    if (next.features.albumKey !== 'single') selectedAlbums.add(next.features.albumKey);
    artistCounts.set(
      next.features.primaryArtist,
      (artistCounts.get(next.features.primaryArtist) || 0) + 1
    );
    clusterCounts.set(next.clusterKey, (clusterCounts.get(next.clusterKey) || 0) + 1);
  }

  return selected.map((s) => s.item);
}
