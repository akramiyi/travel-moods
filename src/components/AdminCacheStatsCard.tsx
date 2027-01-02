import React, { useCallback, useEffect, useState } from 'react';
import { Activity, Database, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { resolveApiUrl } from '../utils/capacitorAudio';
import { supabase } from '../utils/supabaseClient';

interface AdminCacheStatsPayload {
  cacheEnabled: boolean;
  authVia?: string;
  stats: {
    size: number;
    maxEntries: number;
    hitRate: string;
    hits: number;
    l2Hits: number;
    staleHits: number;
    misses: number;
  };
  singleflight?: {
    inFlight?: number;
    coalescedHits?: number;
  };
  circuitBreaker?: {
    state: string;
    consecutiveFailures: number;
    totalSuccesses: number;
    totalFailures: number;
    totalShortCircuits: number;
    lastError?: string;
  };
}

export const AdminCacheStatsCard: React.FC = () => {
  const [data, setData] = useState<AdminCacheStatsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [invalidating, setInvalidating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const getToken = async (): Promise<string | null> => {
    if (!supabase) return null;
    try {
      const { data: s } = await supabase.auth.getSession();
      return s?.session?.access_token || null;
    } catch {
      return null;
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const token = await getToken();
      if (!token) {
        setNotice('Sign in with admin account to read live edge stats.');
        return;
      }
      const res = await fetch(resolveApiUrl('/api/music/cache-stats'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setNotice(`Edge stats unavailable (HTTP ${res.status})`);
        return;
      }
      const json = (await res.json()) as AdminCacheStatsPayload;
      setData(json);
    } catch (err: any) {
      setNotice(err?.message || 'Failed to load cache stats');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleInvalidateSearch = async () => {
    setInvalidating(true);
    setNotice(null);
    try {
      const token = await getToken();
      if (!token) return;
      const res = await fetch(resolveApiUrl('/api/music/cache-invalidate?tags=search,tracks'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const json = await res.json();
        setNotice(`Invalidated ${json?.invalidated ?? 0} edge entries.`);
        void load();
      } else {
        setNotice(`Invalidate failed (HTTP ${res.status})`);
      }
    } finally {
      setInvalidating(false);
    }
  };

  const cbState = data?.circuitBreaker?.state || 'UNKNOWN';
  const cbColor =
    cbState === 'CLOSED'
      ? 'text-[#1ed760]'
      : cbState === 'HALF_OPEN'
        ? 'text-amber-300'
        : 'text-rose-400';

  return (
    <section className="rounded-2xl bg-black/35 border border-white/10 p-4 space-y-3.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h3 className="text-sm font-extrabold text-white flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-[#1ed760]" />
            Edge Cache &amp; Circuit Breaker (Live)
          </h3>
          <p className="text-[11px] text-[#b3b3b3]">
            Live isolate cache hit rate, singleflight coalescing &amp; JioSaavn upstream circuit health.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleInvalidateSearch()}
            disabled={invalidating || loading}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-bold text-white cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="w-3 h-3" />
            <span>{invalidating ? 'Clearing…' : 'Clear Search/Tracks'}</span>
          </button>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1ed760] text-black text-[11px] font-bold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {notice && (
        <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-400/30 rounded-xl px-3 py-2">
          {notice}
        </p>
      )}

      {data && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] p-3">
            <p className="text-[11px] text-[#b3b3b3] flex items-center gap-1">
              <Database className="w-3 h-3 text-[#1ed760]" />
              <span>Hit Rate</span>
            </p>
            <p className="text-lg font-black text-[#1ed760]">{data.stats?.hitRate || '0%'}</p>
            <p className="text-[10px] text-white/55">
              L1:{data.stats?.hits ?? 0} • L2:{data.stats?.l2Hits ?? 0}
            </p>
          </div>

          <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] p-3">
            <p className="text-[11px] text-[#b3b3b3]">LRU Entries</p>
            <p className="text-lg font-black text-white">
              {data.stats?.size ?? 0}
              <span className="text-xs font-normal text-white/50">/{data.stats?.maxEntries ?? 0}</span>
            </p>
            <p className="text-[10px] text-white/55">Misses: {data.stats?.misses ?? 0}</p>
          </div>

          <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] p-3">
            <p className="text-[11px] text-[#b3b3b3] flex items-center gap-1">
              <ShieldAlert className="w-3 h-3 text-white/70" />
              <span>Circuit State</span>
            </p>
            <p className={`text-lg font-black ${cbColor}`}>{cbState}</p>
            <p className="text-[10px] text-white/55">
              Fails: {data.circuitBreaker?.consecutiveFailures ?? 0} • Short-circuits:{' '}
              {data.circuitBreaker?.totalShortCircuits ?? 0}
            </p>
          </div>

          <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] p-3">
            <p className="text-[11px] text-[#b3b3b3]">Singleflight</p>
            <p className="text-lg font-black text-white">{data.singleflight?.coalescedHits ?? 0}</p>
            <p className="text-[10px] text-white/55">
              In-flight: {data.singleflight?.inFlight ?? 0}
            </p>
          </div>
        </div>
      )}
    </section>
  );
};
