import { useEffect, useState } from 'react';

export interface CoverPalette {
  primaryHex: string;
  ambientHex: string;
  ambientRgba: string;
  lyricsBg: string;
  lyricsInactiveHex: string;
}

export const DEFAULT_HOME_AMBIENT_HEX = '#4a4a50';

export const DEFAULT_LIKED_PALETTE: CoverPalette = {
  primaryHex: '#593cc4',
  ambientHex: '#3b2a7e',
  ambientRgba: 'rgba(67, 47, 146, 0.58)',
  lyricsBg: '#27204f',
  lyricsInactiveHex: '#cfc6ff',
};

const FALLBACK_HUES = [355, 222, 262, 165, 28, 332, 198];
const PALETTE_CACHE = new Map<string, CoverPalette>();
const PENDING_EXTRACTIONS = new Map<string, Promise<CoverPalette>>();

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function hslToHex(h: number, sPct: number, lPct: number): string {
  const s = clamp(sPct, 0, 100) / 100;
  const l = clamp(lPct, 0, 100) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = ((h % 360) + 360) % 360 / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hp >= 0 && hp < 1) {
    r1 = c;
    g1 = x;
  } else if (hp < 2) {
    r1 = x;
    g1 = c;
  } else if (hp < 3) {
    g1 = c;
    b1 = x;
  } else if (hp < 4) {
    g1 = x;
    b1 = c;
  } else if (hp < 5) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }
  const m = l - c / 2;
  const toHex = (n: number) =>
    Math.round((n + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r1)}${toHex(g1)}${toHex(b1)}`;
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: (h * 60) % 360, s, l };
}

function buildPaletteFromHsl(h: number, s: number, _l: number): CoverPalette {
  if (s < 0.11) {
    return {
      primaryHex: '#434b5c',
      ambientHex: '#2f3644',
      ambientRgba: 'rgba(54, 62, 78, 0.52)',
      lyricsBg: '#272c36',
      lyricsInactiveHex: '#cad2e0',
    };
  }
  const sat = clamp(Math.round(s * 100), 38, 72);
  const ambientHex = hslToHex(h, sat, 28);
  const primaryHex = hslToHex(h, clamp(sat + 8, 44, 80), 44);
  const lyricsBg = hslToHex(h, clamp(sat - 2, 34, 64), 21);
  const lyricsInactiveHex = hslToHex(h, clamp(sat, 36, 72), 84);
  const r = parseInt(ambientHex.slice(1, 3), 16);
  const g = parseInt(ambientHex.slice(3, 5), 16);
  const b = parseInt(ambientHex.slice(5, 7), 16);
  return {
    primaryHex,
    ambientHex,
    ambientRgba: `rgba(${r}, ${g}, ${b}, 0.56)`,
    lyricsBg,
    lyricsInactiveHex,
  };
}

export function buildSeedPalette(seed: string): CoverPalette {
  let hash = 2166136261;
  const clean = (seed || 'travel-moods').toLowerCase();
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hue = FALLBACK_HUES[Math.abs(hash) % FALLBACK_HUES.length];
  return buildPaletteFromHsl(hue, 0.56, 0.34);
}

function sampleImageElement(img: HTMLImageElement): CoverPalette | null {
  try {
    const size = 24;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    const buckets = new Map<
      string,
      { rSum: number; gSum: number; bSum: number; weight: number }
    >();
    let totalR = 0;
    let totalG = 0;
    let totalB = 0;
    let totalCount = 0;

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 140) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      totalR += r;
      totalG += g;
      totalB += b;
      totalCount++;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const luma = (max + min) / 2;
      if (luma < 18 || luma > 236) continue;

      const sat = max === 0 ? 0 : (max - min) / max;
      const weight = 1 + sat * 3.2;
      const qKey = `${r >> 5}-${g >> 5}-${b >> 5}`;
      const existing = buckets.get(qKey);
      if (existing) {
        existing.rSum += r * weight;
        existing.gSum += g * weight;
        existing.bSum += b * weight;
        existing.weight += weight;
      } else {
        buckets.set(qKey, {
          rSum: r * weight,
          gSum: g * weight,
          bSum: b * weight,
          weight,
        });
      }
    }

    if (buckets.size === 0) {
      if (totalCount === 0) return null;
      const hsl = rgbToHsl(totalR / totalCount, totalG / totalCount, totalB / totalCount);
      return buildPaletteFromHsl(hsl.h, hsl.s, hsl.l);
    }

    let winner: { rSum: number; gSum: number; bSum: number; weight: number } | null = null;
    for (const bkt of buckets.values()) {
      if (!winner || bkt.weight > winner.weight) {
        winner = bkt;
      }
    }
    if (!winner || winner.weight <= 0) return null;

    const avgR = winner.rSum / winner.weight;
    const avgG = winner.gSum / winner.weight;
    const avgB = winner.bSum / winner.weight;
    const hsl = rgbToHsl(avgR, avgG, avgB);
    return buildPaletteFromHsl(hsl.h, hsl.s, hsl.l);
  } catch {
    return null;
  }
}

export function getCachedCoverPalette(imageUrl?: string): CoverPalette | null {
  if (!imageUrl) return null;
  return PALETTE_CACHE.get(imageUrl) || null;
}

export function extractCoverPalette(
  imageUrl?: string,
  fallbackSeed = 'travel-moods'
): Promise<CoverPalette> {
  if (!imageUrl || typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(buildSeedPalette(fallbackSeed));
  }
  const cached = PALETTE_CACHE.get(imageUrl);
  if (cached) return Promise.resolve(cached);

  const pending = PENDING_EXTRACTIONS.get(imageUrl);
  if (pending) return pending;

  const promise = new Promise<CoverPalette>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    let settled = false;

    const finish = (palette: CoverPalette) => {
      if (settled) return;
      settled = true;
      if (PALETTE_CACHE.size >= 80) {
        const oldestKey = PALETTE_CACHE.keys().next().value;
        if (oldestKey) PALETTE_CACHE.delete(oldestKey);
      }
      PALETTE_CACHE.set(imageUrl, palette);
      PENDING_EXTRACTIONS.delete(imageUrl);
      resolve(palette);
    };

    const timer = window.setTimeout(() => {
      finish(buildSeedPalette(fallbackSeed || imageUrl));
    }, 2500);

    img.onload = () => {
      window.clearTimeout(timer);
      const sampled = sampleImageElement(img);
      finish(sampled || buildSeedPalette(fallbackSeed || imageUrl));
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      finish(buildSeedPalette(fallbackSeed || imageUrl));
    };

    img.src = imageUrl;
  });

  PENDING_EXTRACTIONS.set(imageUrl, promise);
  return promise;
}

export function useCoverPalette(imageUrl?: string, fallbackSeed = ''): CoverPalette {
  const [palette, setPalette] = useState<CoverPalette>(() => {
    if (imageUrl) {
      const cached = PALETTE_CACHE.get(imageUrl);
      if (cached) return cached;
    }
    return buildSeedPalette(fallbackSeed || imageUrl || 'travel-moods');
  });

  useEffect(() => {
    if (!imageUrl) {
      setPalette(buildSeedPalette(fallbackSeed || 'travel-moods'));
      return;
    }
    const cached = PALETTE_CACHE.get(imageUrl);
    if (cached) {
      setPalette(cached);
      return;
    }
    setPalette(buildSeedPalette(fallbackSeed || imageUrl));
    let cancelled = false;
    extractCoverPalette(imageUrl, fallbackSeed || imageUrl).then((resolved) => {
      if (!cancelled) setPalette(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [imageUrl, fallbackSeed]);

  return palette;
}
