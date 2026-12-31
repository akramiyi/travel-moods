import React, { useState } from 'react';
import { Track } from '../types';
import { resolveApiUrl } from '../utils/capacitorAudio';
import { supabase } from '../utils/supabaseClient';
import { Sparkles, Loader2, CloudRain, Sunrise, Moon, Flame, AlertCircle, X, Shuffle } from 'lucide-react';
import { TRACK_LIST } from '../data/cyberData';
import { xaliPlaylist } from '../data/xaliPlaylist';

const MOOD_PRESETS = [
  { id: 'nostalgic', label: 'Nostalgic 90s', icon: <Sparkles size={14} /> },
  { id: 'rainy', label: 'Monsoon Vibes', icon: <CloudRain size={14} /> },
  { id: 'sunset', label: 'Sunset Drive', icon: <Sunrise size={14} /> },
  { id: 'latenight', label: 'Late Night Chill', icon: <Moon size={14} /> },
  { id: 'energy', label: 'High Energy', icon: <Flame size={14} /> },
];

function buildLocalMoodMix(moodId: string, moodLabel: string, place: string): Track[] {
  const xaliMapped: Track[] = xaliPlaylist.map((t: any, idx: number) => ({
    id: `local-xali-${idx}`,
    youtubeId: t.id,
    title: t.title,
    artist: t.artist,
    album: `${moodLabel} Mix`,
    year: 'Curated',
    duration: '0:00',
    coverUrl: `https://i.ytimg.com/vi/${t.id}/hqdefault.jpg`,
    lyricsSnippet: '',
  }));

  const pool = moodId === 'nostalgic' ? [...TRACK_LIST] : [...TRACK_LIST, ...xaliMapped];

  const keywords: Record<string, string[]> = {
    nostalgic: ['90s', 'sanu', 'udit', 'alka', 'pyar', 'dil', 'raat', 'kasoor', 'baazigar'],
    rainy: ['barsaat', 'rimjhim', 'bheegi', 'barish', 'rain', 'sawan', 'bairan', 'mausam'],
    sunset: ['safar', 'rahi', 'chal', 'hawa', 'vaadiyan', 'sham', 'aasmaan', 'tera', 'dil diyan'],
    latenight: ['raat', 'chaand', 'khamosh', 'slowed', 'lofi', 'ishq', 'tanhai', 'neend', 'raanjhana'],
    energy: ['alan', 'walker', 'play', 'deewangi', 'churaliya', 'nasha', 'mast', 'jumma', 'dhoom'],
  };

  const terms = [...(keywords[moodId] || []), ...(place ? place.toLowerCase().split(/\s+/) : [])];

  const scored = pool.map((track) => {
    const hay = `${track.title} ${track.artist} ${track.album}`.toLowerCase();
    const score = terms.reduce((acc, term) => (term && hay.includes(term) ? acc + 2 : acc), 0);
    return { track, score, rand: Math.random() };
  });

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : b.rand - a.rand));

  const seen = new Set<string>();
  const picked: Track[] = [];
  for (const item of scored) {
    if (!seen.has(item.track.youtubeId)) {
      seen.add(item.track.youtubeId);
      picked.push(item.track);
    }
    if (picked.length >= 18) break;
  }
  return picked;
}

interface MoodMixSelectorProps {
  onPlaylistGenerated: (tracks: Track[], moodName: string) => void;
}

export const MoodMixSelector: React.FC<MoodMixSelectorProps> = ({ onPlaylistGenerated }) => {
  const [isLoading, setIsLoading] = useState(false);
  const [activeMood, setActiveMood] = useState<string | null>(null);
  const [failedMood, setFailedMood] = useState<{ id: string; label: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [place, setPlace] = useState('');

  const handleMoodSelect = async (moodId: string, moodLabel: string) => {
    setIsLoading(true);
    setActiveMood(moodId);
    setFailedMood(null);
    setErrorMsg(null);

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData?.session?.access_token;
        if (token) headers['Authorization'] = `Bearer ${token}`;
      } catch {
        // Optional session header
      }
      const response = await fetch(resolveApiUrl('/api/mood-playlist'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mood: moodLabel.slice(0, 40),
          place: place.trim().slice(0, 80),
        }),
      });

      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        if (response.status === 401) {
          throw new Error('SIGN_IN_REQUIRED');
        }
        throw new Error(errBody.error || `Server error (${response.status})`);
      }

      const data = await response.json();

      if (data.tracks && data.tracks.length > 0) {
        onPlaylistGenerated(data.tracks, `AI: ${moodLabel}`);
      } else {
        throw new Error('No tracks returned for this mood.');
      }
    } catch (err: any) {
      console.error('[MoodMix Error]', err);
      // Do NOT keep the failed mood highlighted as active and do NOT interrupt current music
      setActiveMood(null);
      setFailedMood({ id: moodId, label: moodLabel });
      const msg =
        err?.message === 'SIGN_IN_REQUIRED'
          ? 'Sign in to generate AI Mood Mixes, or tap the curated mix below.'
          : err?.message?.includes('Missing API keys')
            ? 'AI Mood Mix requires server API keys. Your current song is still playing.'
            : 'AI Mood Mix is temporarily unavailable. Your current song is still playing.';
      setErrorMsg(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleUseLocalMoodMix = () => {
    if (!failedMood) return;
    const localTracks = buildLocalMoodMix(failedMood.id, failedMood.label, place.trim());
    setActiveMood(failedMood.id);
    setErrorMsg(null);
    setFailedMood(null);
    onPlaylistGenerated(localTracks, `${failedMood.label} (Curated)`);
  };

  return (
    <div className="flex flex-col gap-3 p-3.5 rounded-xl bg-white/5 border border-white/10">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles size={15} className="text-red-400" />
          <h3 className="text-xs sm:text-sm font-semibold text-white">AI Mood Mix</h3>
        </div>
        {isLoading && <Loader2 size={15} className="text-red-400 animate-spin" />}
      </div>

      <div>
        <label htmlFor="mood-place-input" className="sr-only">
          Location or destination vibe (optional)
        </label>
        <input
          id="mood-place-input"
          name="place"
          type="text"
          placeholder="Where are you? e.g. Manali, Goa, Highway (Optional)"
          value={place}
          onChange={(e) => setPlace(e.target.value)}
          className="w-full bg-black/45 border border-white/15 rounded-lg px-3 py-2 text-xs text-white placeholder-white/45 focus:outline-none focus:border-red-400 transition-colors"
          disabled={isLoading}
        />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {MOOD_PRESETS.map((mood) => {
          const isSelected = activeMood === mood.id;
          return (
            <button
              key={mood.id}
              type="button"
              onClick={() => handleMoodSelect(mood.id, mood.label)}
              disabled={isLoading}
              aria-pressed={isSelected}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                isSelected
                  ? 'bg-red-500 text-white shadow-[0_0_12px_rgba(239,68,68,0.5)]'
                  : 'bg-white/10 text-slate-200 hover:bg-white/20'
              } disabled:opacity-50 disabled:cursor-not-allowed`}
            >
              {mood.icon}
              <span>{mood.label}</span>
            </button>
          );
        })}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="p-2.5 rounded-lg bg-red-950/70 border border-red-500/40 text-xs text-red-100 flex flex-col gap-2"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertCircle size={14} className="text-red-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => {
                setErrorMsg(null);
                setFailedMood(null);
              }}
              className="text-red-300 hover:text-white p-0.5 cursor-pointer shrink-0"
            >
              <X size={13} />
            </button>
          </div>
          {failedMood && (
            <button
              type="button"
              onClick={handleUseLocalMoodMix}
              className="self-start flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold transition-colors cursor-pointer"
            >
              <Shuffle size={12} />
              <span>Play Curated {failedMood.label} Mix</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
