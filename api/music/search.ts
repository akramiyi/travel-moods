const DEFAULT_SEARCH_API_BASE = 'https://saavn-api-alpha.vercel.app/api/search/songs';

function decodeHtmlEntities(text: unknown): string {
  if (typeof text !== 'string') return '';
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function formatDuration(seconds: unknown): string {
  const num = Number(seconds);
  if (!Number.isFinite(num) || num <= 0) return '';
  const mins = Math.floor(num / 60);
  const secs = Math.floor(num % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function normalizeBaseTitle(title: string): string {
  return title
    .replace(/\s*\(From\s+.*?\)/gi, '')
    .replace(/\s*\[From\s+.*?\]/gi, '')
    .replace(/\s*\([^)]*(remix|lofi|lo-fi|slowed|reverb|unplugged|reprise|cover|version|mashup|sped up|instrumental)[^)]*\)/gi, '')
    .replace(/\s*\[.*?\]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePrimaryArtist(artist: string): string {
  return artist.split(',')[0]?.trim().toLowerCase() || '';
}

function scoreTrackRelevance(track: { title: string; artist: string; playCount: number }, rawQuery: string): number {
  const q = rawQuery.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  const baseTitle = normalizeBaseTitle(track.title);
  const fullTitleLower = track.title.toLowerCase();
  const artistLower = track.artist.toLowerCase();
  const combined = `${baseTitle} ${artistLower}`;

  let score = 0;

  if (q && baseTitle === q) {
    score += 52;
  } else if (q && baseTitle.startsWith(q)) {
    score += 40;
  } else if (q && baseTitle.includes(q)) {
    score += 30;
  } else if (q) {
    const qWords = q.split(/\s+/).filter(Boolean);
    const matched = qWords.filter((w) => combined.includes(w)).length;
    if (qWords.length > 0) {
      score += (matched / qWords.length) * 24;
    }
  }

  // Popularity boost: puts 28M-play original songs well above 1-play or 20K-play covers
  score += Math.log10(Math.max(0, track.playCount) + 10) * 6;

  // Slight bonus for official soundtrack tags like (From "Movie")
  if (/\(from\s+["']?[^)]+/i.test(track.title)) {
    score += 4;
  }

  // Gently penalize secondary versions unless the user explicitly searched for them
  const variantMatch = fullTitleLower.match(
    /\b(reprise|remix|lofi|lo-fi|slowed|reverb|unplugged|mashup|sped up|instrumental|karaoke|cover|8d|ringtone)\b/i
  );
  if (variantMatch && !q.includes(variantMatch[1].toLowerCase())) {
    score -= 7;
  }

  return score;
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const query = String(req.query?.q || '').trim();
    const limit = parseInt(String(req.query?.limit || '15'), 10) || 15;

    if (query) {
      const apiBase = (process.env.MUSIC_SEARCH_API_BASE || DEFAULT_SEARCH_API_BASE).replace(/\/+$/, '');
      const artistApiBase = apiBase.replace(/\/songs$/i, '/artists');
      const upstreamLimit = Math.min(40, Math.max(limit * 2, 30));
      try {
        const [upstreamRes, artistRes] = await Promise.all([
          fetch(`${apiBase}?query=${encodeURIComponent(query)}&limit=${upstreamLimit}`, {
            headers: { Accept: 'application/json' },
          }),
          fetch(`${artistApiBase}?query=${encodeURIComponent(query)}&limit=3`, {
            headers: { Accept: 'application/json' },
          }).catch(() => null),
        ]);

        let artists: Array<{ id: string; name: string; coverUrl: string; role: string }> = [];
        if (artistRes && artistRes.ok) {
          try {
            const artistData = await artistRes.json();
            const rawArtists = Array.isArray(artistData?.data?.results) ? artistData.data.results : [];
            artists = rawArtists
              .filter((a: any) => a?.id && a?.name)
              .slice(0, 3)
              .map((a: any) => {
                const imgs = Array.isArray(a?.image) ? a.image : [];
                const img = imgs[imgs.length - 1]?.url || imgs[imgs.length - 1]?.link || (typeof a?.image === 'string' ? a.image : '');
                return {
                  id: String(a.id),
                  name: decodeHtmlEntities(String(a.name)),
                  coverUrl: img || '',
                  role: String(a?.role || 'Artist'),
                };
              });
          } catch {
            // ignore artist parse failures
          }
        }

        if (upstreamRes.ok) {
          const data = await upstreamRes.json();
          let results = Array.isArray(data?.data?.results)
            ? data.data.results
            : Array.isArray(data?.results)
            ? data.results
            : [];

          // Phonetic Hindi fallback: e.g. "tum hi rab" -> "tu hi rab" when primary results have no Hindi match
          if (/\btum\s+hi\b/i.test(query)) {
            const hasHindiMatch = results.some((item: any) => String(item?.language || '').toLowerCase() === 'hindi');
            if (!hasHindiMatch) {
              try {
                const altQuery = query.replace(/\btum\s+hi\b/gi, 'tu hi');
                const altRes = await fetch(`${apiBase}?query=${encodeURIComponent(altQuery)}&limit=15`, {
                  headers: { Accept: 'application/json' },
                });
                if (altRes.ok) {
                  const altData = await altRes.json();
                  const altResults = Array.isArray(altData?.data?.results) ? altData.data.results : [];
                  if (altResults.length > 0) {
                    results = [...altResults, ...results];
                  }
                }
              } catch {
                // ignore fallback error
              }
            }
          }

          if (results.length > 0) {
            const mapped = results.map((item: any) => {
              const songId = String(item?.id || item?.songId || item?.track_id || '');
              const images = Array.isArray(item?.image) ? item.image : [];
              const coverUrl =
                images[images.length - 1]?.url ||
                images[images.length - 1]?.link ||
                (typeof item?.image === 'string' ? item.image : '');
              const primaryArtist =
                item?.artists?.primary?.map((a: any) => a?.name).filter(Boolean).join(', ') ||
                item?.primaryArtists ||
                item?.artist ||
                'Unknown Artist';

              const downloads = Array.isArray(item?.downloadUrl) ? item.downloadUrl : [];
              const bestDownload = downloads.length > 0 ? downloads[downloads.length - 1] : null;
              const rawStreamUrl =
                (typeof item?.stream_url === 'string' && item.stream_url) ||
                bestDownload?.url ||
                bestDownload?.link ||
                (typeof item?.downloadUrl === 'string' ? item.downloadUrl : '') ||
                '';

              const title = decodeHtmlEntities(item?.title || item?.song || item?.name || 'Unknown Track');
              const artist = decodeHtmlEntities(primaryArtist);
              const playCount = Number(item?.playCount || 0) || 0;

              return {
                id: songId,
                track_id: songId,
                youtubeId: songId,
                title,
                artist,
                album: decodeHtmlEntities(item?.album?.name || item?.album || 'Single'),
                year: item?.year ? String(item.year) : '',
                duration: formatDuration(item?.duration),
                coverUrl,
                stream_url: rawStreamUrl,
                audioUrl: rawStreamUrl ? `/api/music/stream?url=${encodeURIComponent(rawStreamUrl)}` : '',
                lyricsSnippet: '',
                playCount,
              };
            });

            // Deduplicate identical album-compilation duplicates (same title + primary artist) keeping highest playCount
            const byId = new Set<string>();
            const bestByArtistTitle = new Map<string, (typeof mapped)[number]>();
            for (const tr of mapped) {
              if (!tr.id || byId.has(tr.id)) continue;
              byId.add(tr.id);
              const baseTitle = normalizeBaseTitle(tr.title);
              const hasVariant = /\(([^)]*(reprise|remix|lofi|lo-fi|slowed|unplugged|mashup|sped up|instrumental)[^)]*)\)/i.test(tr.title);
              const key = `${baseTitle}${hasVariant ? `::${tr.title.toLowerCase()}` : ''}::${normalizePrimaryArtist(tr.artist)}`;
              const prev = bestByArtistTitle.get(key);
              if (!prev || tr.playCount > prev.playCount) {
                bestByArtistTitle.set(key, tr);
              }
            }

            const ranked = Array.from(bestByArtistTitle.values())
              .sort((a, b) => scoreTrackRelevance(b, query) - scoreTrackRelevance(a, query))
              .slice(0, limit)
              .map(({ playCount: _pc, ...rest }) => rest);

            return res.status(200).json({
              tracks: ranked,
              artists,
              provider: 'jiosaavn-mirror',
              hasJamendoKey: Boolean(process.env.JAMENDO_CLIENT_ID),
            });
          }
        } else {
          console.warn('[Music Search] Upstream non-OK:', upstreamRes.status);
        }
      } catch (upstreamErr: any) {
        console.error('[Music Search] Upstream fetch failed:', upstreamErr?.message || upstreamErr);
      }
    }

    return res.status(200).json({
      tracks: [],
      artists: [],
      provider: 'none',
      hasJamendoKey: Boolean(process.env.JAMENDO_CLIENT_ID),
    });
  } catch (error: any) {
    console.error('[Music Search API Error]', error);
    return res.status(500).json({
      error: 'Failed to search tracks',
      details: error?.message,
      tracks: [],
    });
  }
}
