import React, { useCallback, useEffect, useState } from 'react';
import { Activity, ArrowLeft, CheckCircle2, FileText, Mail, RefreshCw, ShieldCheck, Scale, AlertTriangle } from 'lucide-react';
import { resolveApiUrl } from '../utils/capacitorAudio';

export type LegalPageKind = 'privacy' | 'terms' | 'dmca' | 'status';

interface HealthStatusData {
  status: string;
  timestamp: string;
  runtime: string;
  latencyMs: number;
  d1Bound: boolean;
  services?: {
    d1?: string;
    jiosaavn?: string;
    cache?: string;
  };
  circuitBreaker?: {
    state?: string;
    totalSuccesses?: number;
    totalFailures?: number;
    totalShortCircuits?: number;
  };
  cacheStats?: {
    size?: number;
    hitRate?: string;
    hits?: number;
    l2Hits?: number;
    misses?: number;
  };
  deepChecks?: {
    d1?: { ok?: boolean; latencyMs?: number };
    jiosaavn?: { ok?: boolean; latencyMs?: number };
  };
}

interface LegalPagesViewProps {
  page: LegalPageKind;
  onSelectPage: (page: LegalPageKind) => void;
  onBackToApp: () => void;
}

const CONTACT_EMAIL = 'zyanbhaiiyi@gmail.com';
const DEVELOPER_NAME = 'Akram Ansari';
const EFFECTIVE_DATE = 'December 31, 2026';

export const LegalPagesView: React.FC<LegalPagesViewProps> = ({
  page,
  onSelectPage,
  onBackToApp,
}) => {
  const [statusData, setStatusData] = useState<HealthStatusData | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const loadHealthStatus = useCallback(async (deep = false) => {
    setStatusLoading(true);
    setStatusError(null);
    try {
      const res = await fetch(resolveApiUrl(`/api/health${deep ? '?deep=1' : ''}`), {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as HealthStatusData;
      setStatusData(json);
    } catch (err: any) {
      setStatusError(err?.message || 'Unable to reach /api/health');
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    if (page === 'status') {
      void loadHealthStatus(false);
    }
  }, [page, loadHealthStatus]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.scrollTo({ top: 0, behavior: 'auto' });
    const prevTitle = document.title;
    const label =
      page === 'privacy'
        ? 'Privacy Policy — Travel Moods'
        : page === 'terms'
          ? 'Terms of Service — Travel Moods'
          : page === 'status'
            ? 'System Status — Travel Moods'
            : 'DMCA & Copyright Notice — Travel Moods';
    document.title = label;
    return () => {
      document.title = prevTitle;
    };
  }, [page]);

  return (
    <div
      data-tm-legal-page={page}
      className="min-h-dvh bg-[#0a0a0a] text-white pb-28 selection:bg-[#1ed760] selection:text-black overflow-y-auto"
    >
      {/* Top Safe Header */}
      <header className="sticky top-0 z-20 border-b border-white/[0.08] bg-[#0a0a0a]/95 backdrop-blur-md">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-[max(0.9rem,var(--tm-safe-top))] pb-3.5 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackToApp}
            className="inline-flex items-center gap-2 text-sm font-semibold text-white/90 hover:text-white px-3 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.13] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Travel Moods</span>
          </button>

          <nav aria-label="Legal and status navigation" className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                { id: 'status', label: 'Status' },
                { id: 'privacy', label: 'Privacy Policy' },
                { id: 'terms', label: 'Terms of Service' },
                { id: 'dmca', label: 'DMCA' },
              ] as const
            ).map((tab) => {
              const active = page === tab.id;
              return (
                <a
                  key={tab.id}
                  href={`/${tab.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onSelectPage(tab.id);
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${
                    active
                      ? 'bg-[#1ed760] text-black'
                      : 'bg-[#181818] text-[#b3b3b3] hover:text-white hover:bg-[#242424]'
                  }`}
                >
                  {tab.label}
                </a>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-8 space-y-6">
        {page === 'status' && (
          <article className="space-y-6">
            <div className="space-y-2 border-b border-white/10 pb-5 flex items-start justify-between gap-4 flex-wrap">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#1ed760]/15 text-[#1ed760] text-xs font-bold">
                  <Activity className="w-3.5 h-3.5" />
                  <span>Live System Status</span>
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                  Travel Moods Service Status
                </h1>
                <p className="text-xs text-[#a7a7a7]">
                  Real-time edge health, Cloudflare D1 recommendations store, upstream circuit breaker, and caching telemetry.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={statusLoading}
                  onClick={() => void loadHealthStatus(false)}
                  className="px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${statusLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
                <button
                  type="button"
                  disabled={statusLoading}
                  onClick={() => void loadHealthStatus(true)}
                  className="px-3.5 py-2 rounded-full bg-[#1ed760] text-black text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  Run Deep Upstream Check
                </button>
              </div>
            </div>

            {statusError && (
              <div className="rounded-2xl bg-rose-950/50 border border-rose-500/40 p-4 text-xs text-rose-200 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{statusError}</span>
              </div>
            )}

            {statusData ? (
              <div className="space-y-4">
                <div className="rounded-2xl bg-[#141414] border border-white/[0.08] p-5 flex items-center justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-3">
                    {statusData.status === 'ok' ? (
                      <CheckCircle2 className="w-7 h-7 text-[#1ed760] shrink-0" />
                    ) : (
                      <AlertTriangle className="w-7 h-7 text-amber-400 shrink-0" />
                    )}
                    <div>
                      <p className="text-lg font-black text-white">
                        {statusData.status === 'ok'
                          ? 'All Systems Operational'
                          : 'Degraded Upstream — Fallback Active'}
                      </p>
                      <p className="text-xs text-[#a7a7a7]">
                        Runtime: {statusData.runtime} • Edge latency: {statusData.latencyMs}ms • Updated:{' '}
                        {new Date(statusData.timestamp).toLocaleTimeString()}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-2xl bg-[#141414] border border-white/[0.07] p-4 space-y-1">
                    <p className="text-xs font-bold text-[#a7a7a7]">Cloudflare D1 Recommendations</p>
                    <p className={`text-base font-extrabold ${statusData.d1Bound ? 'text-[#1ed760]' : 'text-amber-300'}`}>
                      {statusData.d1Bound ? 'Connected (Bound)' : 'Fallback Mode'}
                    </p>
                    {statusData.deepChecks?.d1 && (
                      <p className="text-[11px] text-[#b3b3b3]">
                        Deep probe: {statusData.deepChecks.d1.ok ? 'Pass' : 'Fail'} ({statusData.deepChecks.d1.latencyMs ?? 0}ms)
                      </p>
                    )}
                  </div>

                  <div className="rounded-2xl bg-[#141414] border border-white/[0.07] p-4 space-y-1">
                    <p className="text-xs font-bold text-[#a7a7a7]">Music Catalog Circuit Breaker</p>
                    <p
                      className={`text-base font-extrabold ${
                        statusData.circuitBreaker?.state === 'CLOSED'
                          ? 'text-[#1ed760]'
                          : 'text-amber-300'
                      }`}
                    >
                      {statusData.circuitBreaker?.state || 'CLOSED'}
                    </p>
                    {statusData.deepChecks?.jiosaavn ? (
                      <p className="text-[11px] text-[#b3b3b3]">
                        Upstream probe: {statusData.deepChecks.jiosaavn.ok ? 'Healthy' : 'Unreachable'} (
                        {statusData.deepChecks.jiosaavn.latencyMs ?? 0}ms)
                      </p>
                    ) : (
                      <p className="text-[11px] text-[#b3b3b3]">
                        Successes: {statusData.circuitBreaker?.totalSuccesses ?? 0} • Short-circuits:{' '}
                        {statusData.circuitBreaker?.totalShortCircuits ?? 0}
                      </p>
                    )}
                  </div>

                  <div className="rounded-2xl bg-[#141414] border border-white/[0.07] p-4 space-y-1">
                    <p className="text-xs font-bold text-[#a7a7a7]">Edge Isolate Cache Hit Rate</p>
                    <p className="text-base font-extrabold text-white">
                      {statusData.cacheStats?.hitRate || '0%'}
                    </p>
                    <p className="text-[11px] text-[#b3b3b3]">
                      Entries: {statusData.cacheStats?.size ?? 0} • L1 Hits: {statusData.cacheStats?.hits ?? 0} • L2 Hits:{' '}
                      {statusData.cacheStats?.l2Hits ?? 0}
                    </p>
                  </div>

                  <div className="rounded-2xl bg-[#141414] border border-white/[0.07] p-4 space-y-1">
                    <p className="text-xs font-bold text-[#a7a7a7]">Automated Monitoring</p>
                    <p className="text-base font-extrabold text-white">Every 30m + Daily 09:00 IST</p>
                    <p className="text-[11px] text-[#b3b3b3]">
                      Checks edge health, search sanity, SSL certificate, Supabase Auth &amp; OTA release parity.
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-[#141414] border border-white/[0.07] p-8 text-center text-xs text-[#a7a7a7]">
                Checking live service health…
              </div>
            )}
          </article>
        )}

        {page === 'privacy' && (
          <article className="space-y-6">
            <div className="space-y-2 border-b border-white/10 pb-5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#1ed760]/15 text-[#1ed760] text-xs font-bold">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Privacy Policy</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                Travel Moods Privacy Policy
              </h1>
              <p className="text-xs text-[#a7a7a7]">
                Effective Date: {EFFECTIVE_DATE} • Developer: {DEVELOPER_NAME} • Domain: https://travelmoods.sbs
              </p>
            </div>

            <section className="rounded-2xl bg-[#141414] border border-white/[0.07] p-5 space-y-3 text-sm text-[#d4d4d4] leading-relaxed">
              <h2 className="text-base font-bold text-white">1. Overview &amp; Zero-Ads Policy</h2>
              <p>
                Travel Moods is a personal, ad-free music and travel atmosphere web &amp; Android application. We collect only the minimum data needed to run playback, optional account sync, offline caching, and music recommendations. We do not sell personal data or run third-party advertising trackers.
              </p>
            </section>

            <section className="rounded-2xl bg-[#141414] border border-white/[0.07] p-5 space-y-3 text-sm text-[#d4d4d4] leading-relaxed">
              <h2 className="text-base font-bold text-white">2. Information We Process</h2>
              <ul className="list-disc pl-5 space-y-2 text-[#c7c7c7]">
                <li>
                  <strong className="text-white">Optional Account Data (Supabase Auth):</strong>{' '}
                  If you sign in with Google or email, we receive your user ID, email address, display name, and avatar URL to sync your playlists, liked songs, username handle, and taste preferences across sessions.
                </li>
                <li>
                  <strong className="text-white">Listening Preferences &amp; Recommendations:</strong>{' '}
                  Your chosen languages, moods, followed artists, likes, and skip/completion signals stay scoped to your account (`user_preferences` and `user_artist_follows` are strictly owner-only under Row-Level Security) and are used to compute personalized recommendations (cached temporarily up to 12 hours in Cloudflare D1).
                </li>
                <li>
                  <strong className="text-white">Public Social Profile Data:</strong>{' '}
                  If you use a public `@username` profile or set playlists to public, only non-email display info (username, avatar, public playlists, and current track status via `listener_profiles`) is visible publicly. Private playlists and your email address are never publicly listed.
                </li>
                <li>
                  <strong className="text-white">Duo Listen Together (End-to-End Encrypted):</strong>{' '}
                  Optional Duo rooms use client-side Web Crypto encryption (<code className="text-white/90">ECDH P-256</code> + <code className="text-white/90">AES-GCM-256</code>). Private keys stay strictly on your device; Supabase Realtime, Postgres &amp; private Storage only store encrypted chat ciphertext and encrypted short voice clip binaries with random IVs, which automatically expire and delete after <strong className="text-white">24 hours</strong>. Admins cannot read normal Duo messages or voice clips — admins see only room metadata (room code, member count, status) and messages voluntarily submitted by a participant via the <strong className="text-white">Report</strong> button for safety review.
                </li>
                <li>
                  <strong className="text-white">On-Device Storage:</strong>{' '}
                  Queue state, search history, catalog/lyrics/canvas caches, and offline audio downloads are stored locally on your device (`localStorage`, `IndexedDB`, and Android internal app storage).
                </li>
              </ul>
            </section>

            <section className="rounded-2xl bg-[#141414] border border-white/[0.07] p-5 space-y-3 text-sm text-[#d4d4d4] leading-relaxed">
              <h2 className="text-base font-bold text-white">3. Third-Party Services Used</h2>
              <ul className="list-disc pl-5 space-y-1.5 text-[#c7c7c7]">
                <li><strong className="text-white">Cloudflare Pages &amp; D1:</strong> Edge hosting, caching, security filtering, and ephemeral recommendation snapshots.</li>
                <li><strong className="text-white">Supabase:</strong> Authentication, Postgres database with Row-Level Security, and cover image storage.</li>
                <li><strong className="text-white">Audio, Artwork &amp; Lyrics Providers:</strong> Third-party public catalogs &amp; CDNs (including JioSaavn CDN, LRCLIB, iTunes preview metadata, and Pinterest public boards for Moods wallpapers).</li>
              </ul>
            </section>

            <section className="rounded-2xl bg-[#141414] border border-white/[0.07] p-5 space-y-3 text-sm text-[#d4d4d4] leading-relaxed">
              <h2 className="text-base font-bold text-white">4. Your Choices, Cache Clearing &amp; Deletion</h2>
              <p>
                You can enable Private Session or toggle personalization/cache storage inside <strong className="text-white">Settings</strong>, clear on-device caches at any time, or delete playlists/likes directly in the app. To request permanent deletion of your Supabase account and associated cloud records, email{' '}
                <a href={`mailto:${CONTACT_EMAIL}`} className="text-[#1ed760] underline underline-offset-4">
                  {CONTACT_EMAIL}
                </a>
                .
              </p>
            </section>
          </article>
        )}

        {page === 'terms' && (
          <article className="space-y-6">
            <div className="space-y-2 border-b border-white/10 pb-5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#1ed760]/15 text-[#1ed760] text-xs font-bold">
                <Scale className="w-3.5 h-3.5" />
                <span>Terms of Service</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                Travel Moods Terms of Service
              </h1>
              <p className="text-xs text-[#a7a7a7]">
                Effective Date: {EFFECTIVE_DATE} • Developer: {DEVELOPER_NAME} • Service: https://travelmoods.sbs
              </p>
            </div>

            <section className="rounded-2xl bg-[#141414] border border-white/[0.07] p-5 space-y-3 text-sm text-[#d4d4d4] leading-relaxed">
              <h2 className="text-base font-bold text-white">1. Acceptance &amp; Personal Use</h2>
              <p>
                By accessing Travel Moods on Web or Android, you agree to use the service strictly for personal, non-commercial listening and organization of your playlists. Automated scraping, API flooding, abuse of rate-limited AI endpoints, or redistribution of third-party streams is prohibited.
              </p>
            </section>

            <section className="rounded-2xl bg-[#141414] border border-white/[0.07] p-5 space-y-3 text-sm text-[#d4d4d4] leading-relaxed">
              <h2 className="text-base font-bold text-white">2. Accounts &amp; User Content</h2>
              <p>
                You are responsible for keeping your sign-in credentials secure and choosing appropriate usernames and playlist titles. Public playlists (`is_private = false`) may be viewed by others who hold the share link or visit your `@username` profile. In <strong className="text-white">Duo Listen Together</strong> rooms, abusive conduct or spam may be reported voluntarily by a participant (which attaches that message and up to 5 recent context messages for safety review); rooms may be closed by the host or administrators to prevent abuse.
              </p>
            </section>

            <section className="rounded-2xl bg-[#141414] border border-white/[0.07] p-5 space-y-3 text-sm text-[#d4d4d4] leading-relaxed">
              <h2 className="text-base font-bold text-white">3. Third-Party Catalog Availability</h2>
              <p>
                Travel Moods aggregates metadata, artwork, lyrics, and stream references from external public catalogs and CDNs without claiming ownership over third-party recordings. Availability, audio bitrate, lyrics, and visual canvases may change or be removed without prior notice.
              </p>
            </section>

            <section className="rounded-2xl bg-[#141414] border border-white/[0.07] p-5 space-y-3 text-sm text-[#d4d4d4] leading-relaxed">
              <h2 className="text-base font-bold text-white">4. Disclaimer &amp; Limitation of Liability</h2>
              <p>
                Travel Moods is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo; without warranties of uninterrupted availability. For questions or legal inquiries, contact{' '}
                <a href={`mailto:${CONTACT_EMAIL}`} className="text-[#1ed760] underline underline-offset-4">
                  {CONTACT_EMAIL}
                </a>
                .
              </p>
            </section>
          </article>
        )}

        {page === 'dmca' && (
          <article className="space-y-6">
            <div className="space-y-2 border-b border-white/10 pb-5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#1ed760]/15 text-[#1ed760] text-xs font-bold">
                <FileText className="w-3.5 h-3.5" />
                <span>DMCA &amp; Takedown</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                DMCA &amp; Copyright Takedown Policy
              </h1>
              <p className="text-xs text-[#a7a7a7]">
                Effective Date: {EFFECTIVE_DATE} • Developer &amp; Agent: {DEVELOPER_NAME} ({CONTACT_EMAIL})
              </p>
            </div>

            <section className="rounded-2xl bg-[#141414] border border-white/[0.07] p-5 space-y-3 text-sm text-[#d4d4d4] leading-relaxed">
              <h2 className="text-base font-bold text-white">1. Content Architecture</h2>
              <p>
                Travel Moods respects intellectual property rights and complies with the Digital Millennium Copyright Act (17 U.S.C. § 512). Travel Moods does not permanently host third-party audio files or commercial music catalogs on its servers; search metadata, lyrics, and media references are resolved dynamically from external public APIs and CDNs.
              </p>
            </section>

            <section className="rounded-2xl bg-[#141414] border border-white/[0.07] p-5 space-y-3 text-sm text-[#d4d4d4] leading-relaxed">
              <h2 className="text-base font-bold text-white">2. How to Submit a Takedown Notice</h2>
              <p>
                If you are a copyright owner or authorized agent and believe content accessible through `travelmoods.sbs` infringes your rights, please send a written notice including:
              </p>
              <ul className="list-disc pl-5 space-y-1.5 text-[#c7c7c7]">
                <li>Identification of the copyrighted work claimed to have been infringed.</li>
                <li>Exact Travel Moods URL, track title, or external stream/track identifier to block or remove.</li>
                <li>Your full name, organization, email address, and phone number or postal address.</li>
                <li>A statement of good-faith belief that the disputed use is not authorized by the rights holder or the law.</li>
                <li>A statement under penalty of perjury that the notice is accurate and you are authorized to act on behalf of the copyright owner, with physical or electronic signature.</li>
              </ul>
            </section>

            <section className="rounded-2xl bg-[#141414] border border-white/[0.07] p-5 space-y-3 text-sm text-[#d4d4d4] leading-relaxed">
              <h2 className="text-base font-bold text-white">3. Designated Takedown Contact</h2>
              <p className="flex flex-wrap items-center gap-2">
                <Mail className="w-4 h-4 text-[#1ed760]" />
                <span>Send DMCA notices directly to:</span>
                <a
                  href={`mailto:${CONTACT_EMAIL}?subject=DMCA%20Takedown%20Notice%20-%20Travel%20Moods`}
                  className="text-[#1ed760] font-semibold underline underline-offset-4"
                >
                  {CONTACT_EMAIL}
                </a>
              </p>
              <p className="text-xs text-[#a7a7a7]">
                Valid requests are reviewed promptly, and confirmed references/cache entries are disabled or purged cleanly.
              </p>
            </section>
          </article>
        )}

        <footer className="pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs text-[#9c9c9c]">
          <span>© 2026 Travel Moods by {DEVELOPER_NAME} • https://travelmoods.sbs</span>
          <div className="flex flex-wrap items-center gap-4">
            <a
              href="/status"
              onClick={(e) => {
                e.preventDefault();
                onSelectPage('status');
              }}
              className="hover:text-white underline underline-offset-4"
            >
              Status
            </a>
            <a
              href="/privacy"
              onClick={(e) => {
                e.preventDefault();
                onSelectPage('privacy');
              }}
              className="hover:text-white underline underline-offset-4"
            >
              Privacy Policy
            </a>
            <a
              href="/terms"
              onClick={(e) => {
                e.preventDefault();
                onSelectPage('terms');
              }}
              className="hover:text-white underline underline-offset-4"
            >
              Terms of Service
            </a>
            <a
              href="/dmca"
              onClick={(e) => {
                e.preventDefault();
                onSelectPage('dmca');
              }}
              className="hover:text-white underline underline-offset-4"
            >
              DMCA
            </a>
          </div>
        </footer>
      </main>
    </div>
  );
};
