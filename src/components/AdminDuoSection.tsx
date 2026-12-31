import React, { useEffect, useState, useCallback } from 'react';
import { Lock, RefreshCw, ShieldAlert, XCircle } from 'lucide-react';
import {
  adminUpdateDuoReportStatusDb,
  endDuoSessionDb,
  fetchAdminDuoOverviewDb,
  type AdminDuoOverview,
} from '../utils/duoService';

export const AdminDuoSection: React.FC = () => {
  const [data, setData] = useState<AdminDuoOverview | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchAdminDuoOverviewDb();
    setData(res);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const activeCount = (data?.sessions || []).filter((s) => s.status === 'active').length;
  const openReports = (data?.reports || []).filter((r) => r.status === 'open').length;

  return (
    <section className="rounded-2xl bg-black/35 border border-white/10 p-4 space-y-3.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h3 className="text-sm font-extrabold text-white flex items-center gap-1.5">
            <Lock className="w-4 h-4 text-[#1ed760]" />
            Duo Rooms &amp; Moderation Reports
          </h3>
          <p className="text-[11px] text-[#b3b3b3]">
            Metadata only — E2EE chats are unreadable unless voluntarily reported by a member.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-bold text-white cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Duo</span>
        </button>
      </div>

      {data?.needsMigration ? (
        <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-400/30 rounded-xl p-3">
          Run `supabase/migrations/20270101000000_duo_listen_together_e2ee.sql` in Supabase SQL Editor to enable Duo tracking &amp; reports.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] p-3">
              <p className="text-[11px] text-[#b3b3b3]">Active Duo/Group Rooms</p>
              <p className="text-lg font-black text-[#1ed760]">{activeCount}</p>
            </div>
            <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] p-3">
              <p className="text-[11px] text-[#b3b3b3]">Open Abuse Reports</p>
              <p className="text-lg font-black text-rose-400">{openReports}</p>
            </div>
          </div>

          {(data?.sessions || []).length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-white/85">Recent Rooms (Metadata Only)</p>
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {data!.sessions.slice(0, 15).map((s) => (
                  <div
                    key={s.id}
                    className="rounded-xl bg-[#181818] border border-white/[0.07] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-mono font-bold text-white truncate">
                        {s.join_code}{' '}
                        <span className="font-sans font-semibold text-[#b3b3b3]">
                          • {s.mode} ({s.active_members}/{s.max_members}) • {s.message_count} msgs
                        </span>
                      </p>
                      <p className="text-[11px] text-[#a3a3a3] truncate">
                        {s.current_track?.title || 'No track'} • {s.status}
                      </p>
                    </div>
                    {s.status === 'active' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await endDuoSessionDb(s.id);
                          void load();
                        }}
                        className="px-2.5 py-1 rounded-full bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <XCircle className="w-3 h-3" />
                        <span>Close</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {(data?.reports || []).length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5" />
                User-Submitted Reports
              </p>
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {data!.reports.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-xl bg-rose-950/25 border border-rose-500/25 p-3 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white">{r.reason}</span>
                      <span className="text-[10px] uppercase font-mono text-rose-200">{r.status}</span>
                    </div>
                    <p className="text-white/90 bg-black/40 rounded-lg px-2.5 py-1.5">
                      &ldquo;{r.reported_message_text}&rdquo;
                    </p>
                    {r.status === 'open' && (
                      <div className="flex gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={async () => {
                            await adminUpdateDuoReportStatusDb(r.id, 'reviewed');
                            void load();
                          }}
                          className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-semibold cursor-pointer"
                        >
                          Mark Reviewed
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await adminUpdateDuoReportStatusDb(r.id, 'closed');
                            void load();
                          }}
                          className="px-2.5 py-1 rounded-full bg-[#1ed760]/20 text-[#1ed760] text-[11px] font-semibold cursor-pointer"
                        >
                          Close
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
};
