import {
  createClient,
  SupabaseClient,
  User,
} from '@supabase/supabase-js';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Track } from '../types';
import { isNativeCapacitor, DEFAULT_APP_ORIGIN } from './capacitorAudio';

const supabaseUrl =
  (import.meta.env.VITE_SUPABASE_URL as string | undefined) ||
  'https://tfykgzrycygmtlxezmjv.supabase.co';
const supabaseAnonKey =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ||
  'sb_publishable_lTT_rRSZtabZJpQ-2grUAg_Kn_zOyfh';

export const supabase: SupabaseClient | null =
  supabaseUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          flowType: 'pkce',
          detectSessionInUrl: true,
          persistSession: true,
          autoRefreshToken: true,
          storage: typeof window !== 'undefined' ? window.localStorage : undefined,
        },
      })
    : null;

const OAUTH_LOCK_KEY = 'travel_moods_oauth_inflight_ts';

export function consumeOAuthCallbackError(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const url = new URL(window.location.href);
    const hashRaw = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash;
    const hashParams = new URLSearchParams(hashRaw);
    const errCode = url.searchParams.get('error_code') || hashParams.get('error_code');
    const err = url.searchParams.get('error') || hashParams.get('error');
    const errDesc = url.searchParams.get('error_description') || hashParams.get('error_description');
    if (!errCode && !err) return null;

    ['error', 'error_code', 'error_description'].forEach((k) => {
      url.searchParams.delete(k);
      hashParams.delete(k);
    });
    const nextHash = hashParams.toString() ? `#${hashParams.toString()}` : '';
    const nextSearch = url.searchParams.toString() ? `?${url.searchParams.toString()}` : '';
    window.history.replaceState(window.history.state, '', `${url.pathname}${nextSearch}${nextHash}`);

    if (errCode === 'bad_oauth_state') {
      return 'Google sign-in session expired or was interrupted in another tab. Please tap Continue with Google again.';
    }
    return errDesc || err || 'Authentication failed. Please try signing in again.';
  } catch {
    return null;
  }
}

const CACHED_USER_KEY = 'travel_moods_cached_user_v1';

export function getCachedAuthUserSync(): User | null {
  if (typeof window === 'undefined' || !supabase) return null;
  try {
    const projectRef = new URL(supabaseUrl).hostname.split('.')[0] || '';
    const candidateKeys: string[] = [];
    if (projectRef) candidateKeys.push(`sb-${projectRef}-auth-token`);
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && /^sb-[a-z0-9]+-auth-token$/i.test(k) && !candidateKeys.includes(k)) {
        candidateKeys.push(k);
      }
    }
    for (const k of candidateKeys) {
      const raw = window.localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const u = parsed?.user || parsed?.currentSession?.user || parsed?.session?.user;
      if (u && typeof u.id === 'string' && u.id.length > 0) {
        return u as User;
      }
    }
    const fallbackRaw = window.localStorage.getItem(CACHED_USER_KEY);
    if (fallbackRaw) {
      const parsed = JSON.parse(fallbackRaw);
      if (parsed && typeof parsed.id === 'string' && parsed.id.length > 0) {
        return parsed as User;
      }
    }
  } catch {
    // Ignore cache parse error
  }
  return null;
}

export function cacheAuthUserSync(user: User | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (user && user.id) {
      window.localStorage.setItem(CACHED_USER_KEY, JSON.stringify(user));
    } else {
      window.localStorage.removeItem(CACHED_USER_KEY);
    }
  } catch {
    // Ignore storage error
  }
}

// Handle OAuth deep-link callback & shared URL deep-links inside Capacitor Android APK
if (typeof window !== 'undefined' && isNativeCapacitor() && Capacitor.isPluginAvailable('App') && supabase) {
  CapApp.addListener('appUrlOpen', async ({ url }) => {
    if (!url) return;
    if (!url.startsWith('com.travelmoods.app://auth-callback')) {
      try {
        const parsedShare = new URL(url.replace('com.travelmoods.app://', `${DEFAULT_APP_ORIGIN.replace(/\/+$/, '')}/`));
        if (parsedShare.pathname || parsedShare.search) {
          window.location.href = `${parsedShare.pathname}${parsedShare.search}${parsedShare.hash}`;
        }
      } catch {
        // Ignore malformed deep link
      }
      return;
    }
    if (Capacitor.isPluginAvailable('Browser')) {
      try {
        await Browser.close();
      } catch {
        // Ignore if already closed
      }
    }
    try {
      const parsed = new URL(url.replace('com.travelmoods.app://', 'https://localhost/'));
      const errDesc = parsed.searchParams.get('error_description') || parsed.searchParams.get('error');
      if (errDesc) {
        window.dispatchEvent(new CustomEvent('travel-moods-auth-error', { detail: errDesc }));
        return;
      }
      const code = parsed.searchParams.get('code');
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) {
          window.dispatchEvent(new CustomEvent('travel-moods-auth-error', { detail: error.message }));
        } else {
          window.dispatchEvent(new CustomEvent('travel-moods-auth-finished'));
        }
        return;
      }
      const hashStr = url.includes('#') ? url.split('#')[1] : '';
      if (hashStr) {
        const hashParams = new URLSearchParams(hashStr);
        const hashErr = hashParams.get('error_description') || hashParams.get('error');
        if (hashErr) {
          window.dispatchEvent(new CustomEvent('travel-moods-auth-error', { detail: hashErr }));
          return;
        }
        const access_token = hashParams.get('access_token');
        const refresh_token = hashParams.get('refresh_token');
        if (access_token && refresh_token) {
          const { error } = await supabase.auth.setSession({ access_token, refresh_token });
          if (error) {
            window.dispatchEvent(new CustomEvent('travel-moods-auth-error', { detail: error.message }));
          } else {
            window.dispatchEvent(new CustomEvent('travel-moods-auth-finished'));
          }
          return;
        }
      }
      window.dispatchEvent(new CustomEvent('travel-moods-auth-finished'));
    } catch (err: any) {
      console.error('[Capacitor OAuth Callback Error]', err);
      window.dispatchEvent(
        new CustomEvent('travel-moods-auth-error', { detail: err?.message || 'Google login failed' })
      );
    }
  });
  if (Capacitor.isPluginAvailable('Browser')) {
    Browser.addListener('browserFinished', () => {
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent('travel-moods-auth-finished'));
      }, 900);
    });
  }
}

export interface CustomPlaylist {
  id: string;
  name: string;
  tracks: Track[];
  description?: string;
  coverUrl?: string;
  isPrivate?: boolean;
}

export async function signInWithGoogle() {
  if (!supabase) throw new Error('Supabase is not configured');
  if (typeof window !== 'undefined') {
    try {
      const prevTs = Number(window.localStorage.getItem(OAUTH_LOCK_KEY) || 0);
      if (prevTs > 0 && Date.now() - prevTs < 2500) {
        return;
      }
      window.localStorage.setItem(OAUTH_LOCK_KEY, String(Date.now()));
    } catch {
      // Ignore storage error
    }
  }
  if (isNativeCapacitor() && Capacitor.isPluginAvailable('App')) {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: 'com.travelmoods.app://auth-callback',
        skipBrowserRedirect: true,
      },
    });
    if (error) throw error;
    if (data?.url) {
      if (Capacitor.isPluginAvailable('Browser')) {
        try {
          await Browser.open({ url: data.url });
          return;
        } catch {
          // Fall through to system browser open
        }
      }
      window.open(data.url, '_blank', 'noopener,noreferrer');
    }
    return;
  }
  const webOrigin =
    typeof window !== 'undefined' && window.location.protocol.startsWith('http')
      ? window.location.origin
      : DEFAULT_APP_ORIGIN.replace(/\/+$/, '');
  const webRedirect = `${webOrigin}/music`;
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: webRedirect,
    },
  });
  if (error) throw error;
}

export async function signInWithEmail(email: string, password: string) {
  if (!supabase) throw new Error('Supabase is not configured');
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data.user;
}

export async function signUpWithEmail(email: string, password: string) {
  if (!supabase) throw new Error('Supabase is not configured');
  const webOrigin =
    !isNativeCapacitor() && typeof window !== 'undefined' && window.location.protocol.startsWith('http')
      ? window.location.origin
      : DEFAULT_APP_ORIGIN.replace(/\/+$/, '');
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${webOrigin}/music`,
    },
  });
  if (error) throw error;
  return data.user;
}

export async function signOutUser() {
  prefsCache.clear();
  prefsInFlight.clear();
  followsCache.clear();
  followsInFlight.clear();
  if (typeof localStorage !== 'undefined') {
    try {
      [
        PREFERRED_LANGUAGES_KEY,
        PREFERRED_MOODS_KEY,
        FOLLOWED_ARTISTS_KEY,
        LEGACY_LIKED_ARTISTS_KEY,
        'tm_onboarding_completed',
      ].forEach((k) => localStorage.removeItem(k));
    } catch {
      // Ignore storage errors
    }
  }
  notifyTasteUpdated();
  if (!supabase) return;
  await supabase.auth.signOut();
}

const likedInFlight = new Map<string, Promise<Track[]>>();
const likedCache = new Map<string, { ts: number; data: Track[] }>();

export async function fetchLikedSongsFromDb(userId: string): Promise<Track[]> {
  if (!supabase) return [];
  const cached = likedCache.get(userId);
  if (cached && Date.now() - cached.ts < 5000) return cached.data;
  const pending = likedInFlight.get(userId);
  if (pending) return pending;

  const promise = (async () => {
    const { data, error } = await supabase
      .from('liked_songs')
      .select('track_data')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error || !data) return [];
    const mapped = data.map((row: any) => row.track_data as Track).filter(Boolean);
    likedCache.set(userId, { ts: Date.now(), data: mapped });
    return mapped;
  })().finally(() => {
    likedInFlight.delete(userId);
  });

  likedInFlight.set(userId, promise);
  return promise;
}

export async function upsertLikedSongInDb(userId: string, track: Track) {
  likedCache.delete(userId);
  if (!supabase) return;
  await supabase.from('liked_songs').upsert(
    {
      user_id: userId,
      track_id: track.id,
      track_data: track,
    },
    { onConflict: 'user_id,track_id' }
  );
}

export async function removeLikedSongFromDb(userId: string, trackId: string) {
  likedCache.delete(userId);
  if (!supabase) return;
  await supabase.from('liked_songs').delete().eq('user_id', userId).eq('track_id', trackId);
}

interface LocalPlaylistMeta {
  description?: string;
  coverUrl?: string;
  isPrivate?: boolean;
}

function getLocalPlaylistMetaMap(): Record<string, LocalPlaylistMeta> {
  try {
    const raw = localStorage.getItem('travel_moods_playlist_meta');
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function setLocalPlaylistMeta(playlistId: string, meta: LocalPlaylistMeta) {
  try {
    const map = getLocalPlaylistMetaMap();
    map[playlistId] = { ...map[playlistId], ...meta };
    localStorage.setItem('travel_moods_playlist_meta', JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export async function uploadPlaylistCoverToSupabase(
  userId: string,
  playlistId: string,
  dataUrl: string
): Promise<string> {
  if (!supabase || !dataUrl.startsWith('data:')) return dataUrl;
  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const path = `${userId}/${playlistId}-${Date.now()}.jpg`;
    const { error } = await supabase.storage
      .from('playlist-covers')
      .upload(path, blob, { upsert: true, contentType: 'image/jpeg' });
    if (!error) {
      const { data: pub } = supabase.storage.from('playlist-covers').getPublicUrl(path);
      if (pub?.publicUrl) return pub.publicUrl;
    }
  } catch {
    // Fallback to compressed dataUrl if Storage bucket is not configured
  }
  return dataUrl;
}

const playlistsInFlight = new Map<string, Promise<CustomPlaylist[]>>();
const playlistsCache = new Map<string, { ts: number; data: CustomPlaylist[] }>();

export async function fetchUserPlaylistsFromDb(userId: string): Promise<CustomPlaylist[]> {
  if (!supabase) return [];
  const cached = playlistsCache.get(userId);
  if (cached && Date.now() - cached.ts < 5000) return cached.data;
  const pending = playlistsInFlight.get(userId);
  if (pending) return pending;

  const promise = (async (): Promise<CustomPlaylist[]> => {
    if (!supabase) return [];
    let pls: any[] | null = null;
    const fullRes = await supabase
      .from('playlists')
      .select('id, name, description, cover_url, is_private, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (!fullRes.error && fullRes.data) {
      pls = fullRes.data;
    } else {
      const basicRes = await supabase
        .from('playlists')
        .select('id, name, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });
      if (basicRes.error || !basicRes.data) {
        try {
          const cachedRaw = localStorage.getItem('travel_moods_custom_playlists');
          if (cachedRaw) {
            const parsed = JSON.parse(cachedRaw);
            if (Array.isArray(parsed)) return parsed as CustomPlaylist[];
          }
        } catch {
          // Ignore cache parse error
        }
        return [];
      }
      pls = basicRes.data;
    }

    const { data: items } = await supabase
      .from('playlist_tracks')
      .select('playlist_id, track_data, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: true });

    const tracksByPlaylist = new Map<string, Track[]>();
    for (const row of items || []) {
      const list = tracksByPlaylist.get(row.playlist_id) || [];
      if (row.track_data) {
        const tr = { ...(row.track_data as Track) } as Track & { addedAt?: string };
        if (row.created_at && !tr.addedAt) tr.addedAt = row.created_at;
        list.push(tr);
      }
      tracksByPlaylist.set(row.playlist_id, list);
    }

    const localMeta = getLocalPlaylistMetaMap();
    let authMeta: Record<string, LocalPlaylistMeta> = {};
    const needsFallbackMeta = pls.some(
      (p: any) => typeof p.description !== 'string' && !p.cover_url
    );
    if (needsFallbackMeta) {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const rawMeta = sessionData?.session?.user?.user_metadata?.playlist_meta;
        if (rawMeta && typeof rawMeta === 'object') {
          authMeta = rawMeta as Record<string, LocalPlaylistMeta>;
        }
      } catch {
        // Ignore
      }
    }

    const result = pls.map((p: any) => {
      const id = String(p.id);
      const meta = { ...(authMeta[id] || {}), ...(localMeta[id] || {}) };
      return {
        id,
        name: String(p.name),
        tracks: tracksByPlaylist.get(p.id) || [],
        description: typeof p.description === 'string' ? p.description : meta.description,
        coverUrl: typeof p.cover_url === 'string' && p.cover_url ? p.cover_url : meta.coverUrl,
        isPrivate: typeof p.is_private === 'boolean' ? p.is_private : meta.isPrivate,
      };
    });
    playlistsCache.set(userId, { ts: Date.now(), data: result });
    return result;
  })().finally(() => {
    playlistsInFlight.delete(userId);
  });

  playlistsInFlight.set(userId, promise);
  return promise;
}

export async function createPlaylistInDb(userId: string, name: string): Promise<CustomPlaylist | null> {
  playlistsCache.delete(userId);
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('playlists')
    .insert({ user_id: userId, name })
    .select('id, name')
    .single();
  if (error || !data) return null;
  return { id: String(data.id), name: String(data.name), tracks: [] };
}

export async function deletePlaylistInDb(userId: string, playlistId: string) {
  playlistsCache.delete(userId);
  if (!supabase) return;
  await supabase.from('playlists').delete().eq('user_id', userId).eq('id', playlistId);
}

export async function updatePlaylistDetailsInDb(
  userId: string,
  playlistId: string,
  details: { name: string; description?: string; coverUrl?: string; isPrivate?: boolean }
): Promise<string | undefined> {
  playlistsCache.delete(userId);
  let finalCover = details.coverUrl;
  if (finalCover && finalCover.startsWith('data:')) {
    finalCover = await uploadPlaylistCoverToSupabase(userId, playlistId, finalCover);
  }

  setLocalPlaylistMeta(playlistId, {
    description: details.description,
    coverUrl: finalCover,
    isPrivate: details.isPrivate,
  });

  if (!supabase) return finalCover;

  const fullUpdate = await supabase
    .from('playlists')
    .update({
      name: details.name,
      description: details.description ?? null,
      cover_url: finalCover ?? null,
      is_private: Boolean(details.isPrivate),
    })
    .eq('user_id', userId)
    .eq('id', playlistId);

  if (fullUpdate.error) {
    await supabase
      .from('playlists')
      .update({ name: details.name })
      .eq('user_id', userId)
      .eq('id', playlistId);

    // Fallback to user_metadata only if playlists table lacks extra metadata columns
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const existingMeta = (sessionData?.session?.user?.user_metadata?.playlist_meta || {}) as Record<string, LocalPlaylistMeta>;
      const updatedMeta = {
        ...existingMeta,
        [playlistId]: {
          description: details.description,
          coverUrl: finalCover,
          isPrivate: details.isPrivate,
        },
      };
      await supabase.auth.updateUser({ data: { playlist_meta: updatedMeta } });
    } catch {
      // Ignore
    }
  }

  return finalCover;
}

export async function removeTrackFromPlaylistInDb(userId: string, playlistId: string, trackId: string) {
  playlistsCache.delete(userId);
  if (!supabase) return;
  await supabase
    .from('playlist_tracks')
    .delete()
    .eq('user_id', userId)
    .eq('playlist_id', playlistId)
    .eq('track_id', trackId);
}

export async function addTrackToPlaylistInDb(userId: string, playlistId: string, track: Track) {
  playlistsCache.delete(userId);
  if (!supabase) return;
  await supabase.from('playlist_tracks').upsert(
    {
      playlist_id: playlistId,
      user_id: userId,
      track_id: track.id,
      track_data: track,
    },
    { onConflict: 'playlist_id,track_id' }
  );
}

export function generateRandomUsername(seed?: string): string {
  const cleanBase = (seed || 'listener')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 12) || 'listener';
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return `${cleanBase}_${suffix}`;
}

export function getDisplayUsername(user: User | null | undefined): string {
  if (!user) return '';
  const meta = user.user_metadata?.username;
  if (typeof meta === 'string' && meta.trim()) return meta.trim();
  try {
    const cached = localStorage.getItem(`travel_moods_username_${user.id}`);
    if (cached && cached.trim()) return cached.trim();
  } catch {
    // Ignore storage errors
  }
  return '';
}

export function sanitizeUsername(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 20);
}

function getLocalUsernameRegistry(): Record<string, string> {
  try {
    const raw = localStorage.getItem('travel_moods_username_registry');
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function registerLocalUsername(userId: string, username: string) {
  try {
    const reg = getLocalUsernameRegistry();
    for (const [uname, uid] of Object.entries(reg)) {
      if (uid === userId && uname !== username) delete reg[uname];
    }
    reg[username] = userId;
    localStorage.setItem('travel_moods_username_registry', JSON.stringify(reg));
  } catch {
    // Ignore
  }
}

export async function checkUsernameAvailable(
  rawUsername: string,
  currentUserId?: string
): Promise<{ available: boolean; normalized: string; reason?: string }> {
  const normalized = sanitizeUsername(rawUsername);
  if (normalized.length < 3) {
    return { available: false, normalized, reason: 'Minimum 3 characters required' };
  }

  const localReg = getLocalUsernameRegistry();
  const localOwner = localReg[normalized];
  if (localOwner && localOwner !== currentUserId) {
    return { available: false, normalized, reason: `@${normalized} is unavailable` };
  }

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('usernames')
        .select('user_id')
        .eq('username', normalized)
        .limit(5);
      if (error) {
        return {
          available: false,
          normalized,
          reason: `Check failed (${error.message})`,
        };
      }
      if (data && data.some((row: any) => row.user_id !== currentUserId)) {
        return { available: false, normalized, reason: `@${normalized} is unavailable` };
      }
    } catch {
      return { available: false, normalized, reason: 'Could not verify username' };
    }
  }

  return { available: true, normalized };
}

export async function getOrCreateUsername(user: User): Promise<string> {
  const existing = sanitizeUsername(getDisplayUsername(user));
  if (existing && existing.length >= 3) {
    registerLocalUsername(user.id, existing);
    try {
      if (localStorage.getItem(`travel_moods_username_synced_${user.id}`) === existing) {
        return existing;
      }
    } catch {
      // Ignore storage errors
    }
    if (supabase) {
      try {
        const check = await checkUsernameAvailable(existing, user.id);
        if (check.available) {
          await supabase
            .from('usernames')
            .upsert({ user_id: user.id, username: existing }, { onConflict: 'user_id' });
          try {
            localStorage.setItem(`travel_moods_username_synced_${user.id}`, existing);
          } catch {
            // Ignore
          }
          return existing;
        }
        // Existing handle was already claimed in DB by another account -> generate a unique one
      } catch {
        return existing;
      }
    } else {
      return existing;
    }
  }

  const seed = user.user_metadata?.full_name || user.email?.split('@')[0] || 'traveler';
  let generated = generateRandomUsername(seed);
  for (let i = 0; i < 5; i++) {
    const check = await checkUsernameAvailable(generated, user.id);
    if (check.available) break;
    generated = generateRandomUsername(seed);
  }

  registerLocalUsername(user.id, generated);
  try {
    localStorage.setItem(`travel_moods_username_${user.id}`, generated);
  } catch {
    // Ignore
  }
  if (supabase) {
    try {
      await supabase
        .from('usernames')
        .upsert({ user_id: user.id, username: generated }, { onConflict: 'user_id' });
      await supabase.auth.updateUser({ data: { username: generated } });
      try {
        localStorage.setItem(`travel_moods_username_synced_${user.id}`, generated);
      } catch {
        // Ignore
      }
    } catch {
      // Non-fatal if metadata/table update fails
    }
  }
  return generated;
}

export async function updateUsername(user: User, rawUsername: string): Promise<string> {
  const check = await checkUsernameAvailable(rawUsername, user.id);
  if (!check.available) {
    throw new Error(check.reason || 'Username is unavailable');
  }
  const finalName = check.normalized;

  if (supabase) {
    const { error: tblErr } = await supabase
      .from('usernames')
      .upsert({ user_id: user.id, username: finalName }, { onConflict: 'user_id' });
    if (tblErr) {
      if (tblErr.code === '23505' || tblErr.message?.toLowerCase().includes('duplicate')) {
        throw new Error(`@${finalName} is unavailable (already taken)`);
      }
      throw new Error(tblErr.message || 'Could not save username');
    }
    const { error } = await supabase.auth.updateUser({ data: { username: finalName } });
    if (error) throw error;
  }

  registerLocalUsername(user.id, finalName);
  try {
    localStorage.setItem(`travel_moods_username_${user.id}`, finalName);
    localStorage.setItem(`travel_moods_username_synced_${user.id}`, finalName);
  } catch {
    // Ignore
  }
  return finalName;
}

export const ADMIN_EMAIL = 'meakramiyi@gmail.com';

export function isAdminEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === ADMIN_EMAIL;
}

export interface AdminUserStatusItem {
  user_id: string;
  username: string;
  email: string | null;
  full_name: string | null;
  avatar_url: string | null;
  current_track: Track | null;
  is_playing: boolean;
  position_sec: number;
  recent_tracks: Track[];
  updated_at: string | null;
  liked_count: number;
  playlist_count: number;
  playlist_names: string[];
}

export const ADMIN_ACTIVITY_SQL = `-- Run once in Supabase SQL Editor to enable live music tracking for Admin
create table if not exists public.user_activity (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text,
  email text,
  full_name text,
  avatar_url text,
  current_track jsonb,
  is_playing boolean default false,
  position_sec integer default 0,
  recent_tracks jsonb default '[]'::jsonb,
  updated_at timestamptz default now()
);

create index if not exists idx_user_activity_updated_at on public.user_activity (updated_at desc);
create index if not exists idx_playlists_user_created on public.playlists (user_id, created_at desc);
create index if not exists idx_playlist_tracks_user_created on public.playlist_tracks (user_id, created_at);
create index if not exists idx_usernames_lower_username on public.usernames (lower(username));

alter table public.user_activity enable row level security;

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.user_activity to authenticated;
grant select on public.usernames to anon, authenticated;
grant select on public.liked_songs to authenticated;
grant select on public.playlists to authenticated;

drop policy if exists "Users can upsert own activity" on public.user_activity;
drop policy if exists "Admin can read all activity" on public.user_activity;
drop policy if exists "Public read user_activity" on public.user_activity;
drop policy if exists "Public can view user_activity" on public.user_activity;
drop policy if exists "Users and admin can view own activity" on public.user_activity;
create policy "Users and admin can view own activity"
  on public.user_activity for select to authenticated
  using ((select auth.uid()) = user_id or lower(coalesce((select auth.jwt()) ->> 'email', '')) = 'meakramiyi@gmail.com');
drop policy if exists "Users can insert own activity" on public.user_activity;
create policy "Users can insert own activity"
  on public.user_activity for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists "Users can update own activity" on public.user_activity;
create policy "Users can update own activity"
  on public.user_activity for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
drop policy if exists "Users can delete own activity" on public.user_activity;
create policy "Users can delete own activity"
  on public.user_activity for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Admin can read all liked_songs" on public.liked_songs;
drop policy if exists "Users manage own liked_songs" on public.liked_songs;
drop policy if exists "Users and admin can view liked_songs" on public.liked_songs;
create policy "Users and admin can view liked_songs"
  on public.liked_songs for select to authenticated
  using ((select auth.uid()) = user_id or lower((select auth.jwt()) ->> 'email') = 'meakramiyi@gmail.com');

drop policy if exists "Admin can read all playlists" on public.playlists;
drop policy if exists "Public read non-private playlists" on public.playlists;
drop policy if exists "Anyone can view public own or admin playlists" on public.playlists;
create policy "Anyone can view public own or admin playlists"
  on public.playlists for select to anon, authenticated
  using (coalesce(is_private, false) = false or (select auth.uid()) = user_id or lower((select auth.jwt()) ->> 'email') = 'meakramiyi@gmail.com');`;

export async function syncUserActivityInDb(
  user: User,
  payload: {
    currentTrack: Track | null;
    isPlaying: boolean;
    positionSec: number;
    recentTracks?: Track[];
  }
) {
  if (!supabase || !user?.id) return;
  if (readPrivateSession()) return;
  try {
    const username = getDisplayUsername(user) || user.email?.split('@')[0] || 'user';
    const row: Record<string, any> = {
      user_id: user.id,
      username,
      email: user.email || null,
      full_name: user.user_metadata?.full_name || null,
      avatar_url: user.user_metadata?.avatar_url || null,
      current_track: payload.currentTrack,
      is_playing: payload.isPlaying,
      position_sec: Math.max(0, Math.floor(payload.positionSec || 0)),
      updated_at: new Date().toISOString(),
    };
    if (Array.isArray(payload.recentTracks)) {
      row.recent_tracks = payload.recentTracks.slice(0, 8);
    }
    await supabase.from('user_activity').upsert(row, { onConflict: 'user_id' });
  } catch {
    // Non-fatal if user_activity table has not been created yet
  }
}

export async function fetchAdminUsersStatus(adminUser: User | null): Promise<{
  users: AdminUserStatusItem[];
  needsActivityTableSql: boolean;
  errorDetail?: string | null;
}> {
  if (!supabase || !adminUser || !isAdminEmail(adminUser.email)) {
    return { users: [], needsActivityTableSql: false, errorDetail: null };
  }

  let needsActivityTableSql = false;

  const [usernamesRes, activityRes, summaryRes] = await Promise.all([
    supabase.from('usernames').select('user_id, username').limit(200),
    supabase
      .from('user_activity')
      .select('user_id, username, email, full_name, avatar_url, current_track, is_playing, position_sec, recent_tracks, updated_at')
      .order('updated_at', { ascending: false })
      .limit(100),
    supabase.rpc('get_admin_library_summary'),
  ]);

  if (activityRes.error || usernamesRes.error) {
    needsActivityTableSql = true;
  }
  const errorDetail = activityRes.error?.message || usernamesRes.error?.message || null;

  const likedCounts = new Map<string, number>();
  const playlistMap = new Map<string, string[]>();

  if (!summaryRes.error && Array.isArray(summaryRes.data)) {
    for (const row of summaryRes.data as Array<{
      user_id: string;
      liked_count: number | string;
      playlist_names: string[] | null;
    }>) {
      if (!row?.user_id) continue;
      likedCounts.set(row.user_id, Number(row.liked_count || 0));
      playlistMap.set(
        row.user_id,
        Array.isArray(row.playlist_names) ? row.playlist_names.filter(Boolean) : []
      );
    }
  } else {
    // Fallback for environments before get_admin_library_summary migration
    const [likesRes, playlistsRes] = await Promise.all([
      supabase.from('liked_songs').select('user_id').limit(2000),
      supabase.from('playlists').select('user_id, name').limit(500),
    ]);
    for (const row of likesRes.data || []) {
      likedCounts.set(row.user_id, (likedCounts.get(row.user_id) || 0) + 1);
    }
    for (const row of playlistsRes.data || []) {
      const list = playlistMap.get(row.user_id) || [];
      if (row.name) list.push(row.name);
      playlistMap.set(row.user_id, list);
    }
  }

  const activityMap = new Map<string, any>();
  for (const row of activityRes.data || []) {
    activityMap.set(row.user_id, row);
  }

  const mergedMap = new Map<string, AdminUserStatusItem>();

  for (const u of usernamesRes.data || []) {
    const act = activityMap.get(u.user_id);
    const pNames = playlistMap.get(u.user_id) || [];
    mergedMap.set(u.user_id, {
      user_id: u.user_id,
      username: act?.username || u.username || 'user',
      email: act?.email || null,
      full_name: act?.full_name || null,
      avatar_url: act?.avatar_url || null,
      current_track: act?.current_track || null,
      is_playing: Boolean(act?.is_playing),
      position_sec: Number(act?.position_sec || 0),
      recent_tracks: Array.isArray(act?.recent_tracks) ? act.recent_tracks : [],
      updated_at: act?.updated_at || null,
      liked_count: likedCounts.get(u.user_id) || 0,
      playlist_count: pNames.length,
      playlist_names: pNames,
    });
  }

  for (const act of activityRes.data || []) {
    if (!mergedMap.has(act.user_id)) {
      const pNames = playlistMap.get(act.user_id) || [];
      mergedMap.set(act.user_id, {
        user_id: act.user_id,
        username: act.username || 'user',
        email: act.email || null,
        full_name: act.full_name || null,
        avatar_url: act.avatar_url || null,
        current_track: act.current_track || null,
        is_playing: Boolean(act.is_playing),
        position_sec: Number(act.position_sec || 0),
        recent_tracks: Array.isArray(act.recent_tracks) ? act.recent_tracks : [],
        updated_at: act.updated_at || null,
        liked_count: likedCounts.get(act.user_id) || 0,
        playlist_count: pNames.length,
        playlist_names: pNames,
      });
    }
  }

  const users = Array.from(mergedMap.values()).sort((a, b) => {
    if (a.is_playing !== b.is_playing) return a.is_playing ? -1 : 1;
    const ta = a.updated_at ? new Date(a.updated_at).getTime() : 0;
    const tb = b.updated_at ? new Date(b.updated_at).getTime() : 0;
    return tb - ta;
  });

  return { users, needsActivityTableSql, errorDetail };
}

// ---------- Public Profiles (/ @username ), Follow/Unfollow & Friends Feed ----------
export interface PublicProfileData {
  userId: string;
  username: string;
  fullName: string | null;
  avatarUrl: string | null;
  currentTrack: Track | null;
  isPlaying: boolean;
  playlists: CustomPlaylist[];
  followersCount: number;
  followingCount: number;
}

export interface FriendFeedItem {
  userId: string;
  username: string;
  fullName: string | null;
  avatarUrl: string | null;
  currentTrack: Track | null;
  isPlaying: boolean;
  updatedAt: string | null;
}

export const PUBLIC_SOCIAL_SQL = `
CREATE TABLE IF NOT EXISTS public.user_follows (
  follower_id uuid NOT NULL,
  following_id uuid NOT NULL,
  following_username text,
  created_at timestamptz DEFAULT now(),
  PRIMARY KEY (follower_id, following_id)
);
CREATE INDEX IF NOT EXISTS idx_user_follows_following_id ON public.user_follows (following_id);
ALTER TABLE public.user_follows ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.user_follows TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.user_follows TO authenticated;
GRANT SELECT ON public.playlists, public.playlist_tracks TO anon, authenticated;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'user_follows' AND policyname = 'Public can view user_follows') THEN
    CREATE POLICY "Public can view user_follows" ON public.user_follows FOR SELECT TO anon, authenticated USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'user_follows' AND policyname = 'Users can insert own follows') THEN
    CREATE POLICY "Users can insert own follows" ON public.user_follows FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = follower_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'user_follows' AND policyname = 'Users can update own follows') THEN
    CREATE POLICY "Users can update own follows" ON public.user_follows FOR UPDATE TO authenticated USING ((select auth.uid()) = follower_id) WITH CHECK ((select auth.uid()) = follower_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'user_follows' AND policyname = 'Users can delete own follows') THEN
    CREATE POLICY "Users can delete own follows" ON public.user_follows FOR DELETE TO authenticated USING ((select auth.uid()) = follower_id);
  END IF;
END $$;
`;

let userFollowsTableMissing = false;

const LOCAL_FOLLOWS_KEY = 'travel_moods_followed_users';

interface LocalFollowEntry {
  userId: string;
  username: string;
}

function readLocalFollows(): LocalFollowEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_FOLLOWS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalFollows(entries: LocalFollowEntry[]): void {
  try {
    localStorage.setItem(LOCAL_FOLLOWS_KEY, JSON.stringify(entries));
  } catch {
    // Ignore
  }
}

export async function getFollowedUserHandles(currentUserId?: string): Promise<LocalFollowEntry[]> {
  const local = readLocalFollows();
  if (!supabase || !currentUserId || userFollowsTableMissing) return local;
  try {
    const { data, error } = await supabase
      .from('user_follows')
      .select('following_id, following_username')
      .eq('follower_id', currentUserId);
    if (error) {
      if (error.code === 'PGRST205' || error.code === '42P01') userFollowsTableMissing = true;
      return local;
    }
    if (!Array.isArray(data)) return local;
    const merged = new Map<string, LocalFollowEntry>();
    for (const entry of local) {
      if (entry.userId) merged.set(entry.userId, entry);
    }
    for (const row of data) {
      if (row.following_id) {
        merged.set(row.following_id, {
          userId: row.following_id,
          username: row.following_username || row.following_id.slice(0, 8),
        });
      }
    }
    const list = Array.from(merged.values());
    writeLocalFollows(list);
    return list;
  } catch {
    return local;
  }
}

export async function followUserInDb(
  followerId: string | undefined,
  targetUserId: string,
  targetUsername: string
): Promise<boolean> {
  const cleanHandle = targetUsername.replace(/^@/, '').toLowerCase();
  const prev = readLocalFollows().filter(
    (x) => x.userId !== targetUserId && x.username.toLowerCase() !== cleanHandle
  );
  writeLocalFollows([{ userId: targetUserId, username: cleanHandle }, ...prev]);

  if (!supabase || !followerId || !targetUserId) return true;
  try {
    const { error } = await supabase.from('user_follows').upsert(
      {
        follower_id: followerId,
        following_id: targetUserId,
        following_username: cleanHandle,
      },
      { onConflict: 'follower_id,following_id' }
    );
    return !error;
  } catch {
    return false;
  }
}

export async function unfollowUserInDb(
  followerId: string | undefined,
  targetUserId: string,
  targetUsername?: string
): Promise<boolean> {
  const cleanHandle = (targetUsername || '').replace(/^@/, '').toLowerCase();
  const next = readLocalFollows().filter(
    (x) => x.userId !== targetUserId && (!cleanHandle || x.username.toLowerCase() !== cleanHandle)
  );
  writeLocalFollows(next);

  if (!supabase || !followerId || !targetUserId) return true;
  try {
    const { error } = await supabase
      .from('user_follows')
      .delete()
      .eq('follower_id', followerId)
      .eq('following_id', targetUserId);
    return !error;
  } catch {
    return false;
  }
}

export async function fetchPublicProfileByUsername(
  rawHandle: string
): Promise<PublicProfileData | null> {
  if (!supabase) return null;
  const cleanHandle = rawHandle.replace(/^@/, '').trim().toLowerCase();
  if (!cleanHandle) return null;

  let targetUserId = '';
  let resolvedUsername = cleanHandle;
  let fullName: string | null = null;
  let avatarUrl: string | null = null;
  let currentTrack: Track | null = null;
  let isPlaying = false;

  try {
    const uRes = await supabase
      .from('usernames')
      .select('user_id, username')
      .eq('username', cleanHandle)
      .limit(1);
    if (uRes.data && uRes.data.length > 0) {
      targetUserId = uRes.data[0].user_id;
      resolvedUsername = uRes.data[0].username || cleanHandle;
    }
  } catch {
    // Ignore
  }

  try {
    const publicRes = targetUserId
      ? await supabase
          .from('listener_profiles')
          .select('user_id, username, full_name, avatar_url, current_track, is_playing')
          .eq('user_id', targetUserId)
          .limit(1)
      : await supabase
          .from('listener_profiles')
          .select('user_id, username, full_name, avatar_url, current_track, is_playing')
          .ilike('username', cleanHandle)
          .limit(1);

    let act = !publicRes.error ? publicRes.data?.[0] : null;
    if (!act && (publicRes.error?.code === 'PGRST205' || publicRes.error?.code === '42P01')) {
      const { data: sessionData } = await supabase.auth.getSession();
      const isSignedIn = Boolean(sessionData?.session);
      if (targetUserId || isSignedIn) {
        const actQuery = targetUserId
          ? supabase
              .from('user_activity')
              .select('user_id, username, full_name, avatar_url, current_track, is_playing')
              .eq('user_id', targetUserId)
              .limit(1)
          : supabase
              .from('user_activity')
              .select('user_id, username, full_name, avatar_url, current_track, is_playing')
              .ilike('username', cleanHandle)
              .limit(1);
        const actRes = await actQuery;
        act = actRes.data?.[0] || null;
      }
    }
    if (act) {
      targetUserId = targetUserId || act.user_id || '';
      resolvedUsername = act.username || resolvedUsername;
      fullName = act.full_name || null;
      avatarUrl = act.avatar_url || null;
      currentTrack = (act.current_track as Track) || null;
      isPlaying = Boolean(act.is_playing);
    }
  } catch {
    // Ignore
  }

  if (!targetUserId) return null;

  const playlists: CustomPlaylist[] = [];
  if (targetUserId) {
    try {
      const plRes = await supabase
        .from('playlists')
        .select('id, name, description, cover_url, is_private, created_at')
        .eq('user_id', targetUserId)
        .eq('is_private', false)
        .order('created_at', { ascending: false });
      if (Array.isArray(plRes.data) && plRes.data.length > 0) {
        const plIds = plRes.data.map((p) => p.id);
        const trRes = await supabase
          .from('playlist_tracks')
          .select('playlist_id, track_id, track_data, added_at')
          .in('playlist_id', plIds)
          .order('added_at', { ascending: true });
        const trMap = new Map<string, Track[]>();
        for (const row of trRes.data || []) {
          const list = trMap.get(row.playlist_id) || [];
          if (row.track_data) list.push(row.track_data as Track);
          trMap.set(row.playlist_id, list);
        }
        for (const p of plRes.data) {
          playlists.push({
            id: p.id,
            name: p.name,
            description: p.description || '',
            coverUrl: p.cover_url || '',
            isPrivate: Boolean(p.is_private),
            tracks: trMap.get(p.id) || [],
          });
        }
      }
    } catch {
      // Ignore
    }
  }

  let followersCount = 0;
  let followingCount = 0;
  if (!userFollowsTableMissing) {
    try {
      const [f1, f2] = await Promise.all([
        supabase.from('user_follows').select('follower_id', { count: 'exact', head: true }).eq('following_id', targetUserId),
        supabase.from('user_follows').select('following_id', { count: 'exact', head: true }).eq('follower_id', targetUserId),
      ]);
      if (f1.error && (f1.error.code === 'PGRST205' || f1.error.code === '42P01')) {
        userFollowsTableMissing = true;
      } else {
        followersCount = f1.count || 0;
        followingCount = f2.count || 0;
      }
    } catch {
      // Ignore
    }
  }

  return {
    userId: targetUserId,
    username: resolvedUsername,
    fullName,
    avatarUrl,
    currentTrack,
    isPlaying,
    playlists,
    followersCount,
    followingCount,
  };
}

export async function fetchFriendsListeningFeed(
  currentUserId?: string
): Promise<FriendFeedItem[]> {
  if (!supabase) return [];
  const follows = await getFollowedUserHandles(currentUserId);
  const followedIds = follows.map((f) => f.userId).filter(Boolean);
  if (followedIds.length === 0) return [];

  try {
    let res = await supabase
      .from('listener_profiles')
      .select('user_id, username, full_name, avatar_url, current_track, is_playing, updated_at')
      .in('user_id', followedIds);
    if (res.error && (res.error.code === 'PGRST205' || res.error.code === '42P01')) {
      res = await supabase
        .from('user_activity')
        .select('user_id, username, full_name, avatar_url, current_track, is_playing, updated_at')
        .in('user_id', followedIds);
    }
    const { data, error } = res;
    if (error || !Array.isArray(data)) return [];
    return data
      .map((row: any) => ({
        userId: row.user_id,
        username: row.username || 'listener',
        fullName: row.full_name || null,
        avatarUrl: row.avatar_url || null,
        currentTrack: (row.current_track as Track) || null,
        isPlaying: Boolean(row.is_playing),
        updatedAt: row.updated_at || null,
      }))
      .sort((a, b) => {
        if (a.isPlaying !== b.isPlaying) return a.isPlaying ? -1 : 1;
        const ta = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
        const tb = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
        return tb - ta;
      });
  } catch {
    return [];
  }
}

// ---------- User Preferences & Artist Follows (Onboarding + Personalization) ----------
export const PREFERRED_LANGUAGES_KEY = 'tm_preferred_languages';
export const PREFERRED_MOODS_KEY = 'tm_preferred_moods';
export const FOLLOWED_ARTISTS_KEY = 'tm_followed_artists';
const LEGACY_LIKED_ARTISTS_KEY = 'travel_moods_liked_artists';

export interface UserPreferences {
  preferredLanguages: string[];
  preferredMoods: string[];
  onboardingCompleted: boolean;
  updatedAt?: string;
}

export interface FollowedArtistItem {
  id: string;
  name: string;
  coverUrl: string;
  role: string;
  followedAt?: string;
}

const DEFAULT_PREFERENCES: UserPreferences = {
  preferredLanguages: ['hindi', 'english'],
  preferredMoods: [],
  onboardingCompleted: false,
};

function notifyTasteUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('tm-taste-updated'));
  }
}

export function readLocalPreferences(): UserPreferences {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_PREFERENCES };
  try {
    const rawLangs = localStorage.getItem(PREFERRED_LANGUAGES_KEY);
    const rawMoods = localStorage.getItem(PREFERRED_MOODS_KEY);
    const langs = rawLangs ? JSON.parse(rawLangs) : DEFAULT_PREFERENCES.preferredLanguages;
    const moods = rawMoods ? JSON.parse(rawMoods) : [];
    const onboardingCompleted = localStorage.getItem('tm_onboarding_completed') === '1';
    return {
      preferredLanguages:
        Array.isArray(langs) && langs.length > 0
          ? langs.map((l) => String(l).toLowerCase()).filter(Boolean)
          : ['hindi', 'english'],
      preferredMoods: Array.isArray(moods)
        ? moods.map((m) => String(m).toLowerCase()).filter(Boolean)
        : [],
      onboardingCompleted,
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function writeLocalPreferences(prefs: UserPreferences): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const langs = Array.isArray(prefs.preferredLanguages)
      ? prefs.preferredLanguages.map((l) => String(l).toLowerCase()).filter(Boolean)
      : ['hindi', 'english'];
    const moods = Array.isArray(prefs.preferredMoods)
      ? prefs.preferredMoods.map((m) => String(m).toLowerCase()).filter(Boolean)
      : [];
    localStorage.setItem(
      PREFERRED_LANGUAGES_KEY,
      JSON.stringify(langs.length > 0 ? langs : ['hindi', 'english'])
    );
    localStorage.setItem(PREFERRED_MOODS_KEY, JSON.stringify(moods));
    localStorage.setItem('tm_onboarding_completed', prefs.onboardingCompleted ? '1' : '0');
    notifyTasteUpdated();
  } catch {
    // Ignore storage quota errors
  }
}

export function readLocalFollowedArtists(): FollowedArtistItem[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw =
      localStorage.getItem(FOLLOWED_ARTISTS_KEY) ||
      localStorage.getItem(LEGACY_LIKED_ARTISTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((a: any) => a && a.id && a.name)
      .map((a: any) => ({
        id: String(a.id),
        name: String(a.name),
        coverUrl: String(a.coverUrl || a.artist_image || ''),
        role: String(a.role || 'Artist'),
        followedAt: a.followedAt ? String(a.followedAt) : undefined,
      }));
  } catch {
    return [];
  }
}

export function writeLocalFollowedArtists(artists: FollowedArtistItem[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const clean = artists
      .filter((a) => a && a.id && a.name)
      .map((a) => ({
        id: String(a.id),
        name: String(a.name),
        coverUrl: String(a.coverUrl || ''),
        role: String(a.role || 'Artist'),
        followedAt: a.followedAt,
      }));
    const serialized = JSON.stringify(clean);
    localStorage.setItem(FOLLOWED_ARTISTS_KEY, serialized);
    localStorage.setItem(LEGACY_LIKED_ARTISTS_KEY, serialized);
    notifyTasteUpdated();
  } catch {
    // Ignore storage quota errors
  }
}

const prefsInFlight = new Map<string, Promise<UserPreferences & { exists: boolean }>>();
const prefsCache = new Map<string, { ts: number; data: UserPreferences & { exists: boolean } }>();
const followsInFlight = new Map<string, Promise<FollowedArtistItem[]>>();
const followsCache = new Map<string, { ts: number; data: FollowedArtistItem[] }>();

export async function fetchUserPreferencesFromDb(
  userId: string
): Promise<UserPreferences & { exists: boolean }> {
  const local = readLocalPreferences();
  if (!supabase || !userId) return { ...local, exists: false };

  const cached = prefsCache.get(userId);
  if (cached && Date.now() - cached.ts < 5000) return cached.data;
  const pending = prefsInFlight.get(userId);
  if (pending) return pending;

  const promise = (async (): Promise<UserPreferences & { exists: boolean }> => {
    try {
      const { data, error } = await supabase!
        .from('user_preferences')
        .select('preferred_languages, preferred_moods, onboarding_completed, updated_at')
        .eq('user_id', userId)
        .maybeSingle();

      if (error) {
        return { ...local, exists: false };
      }
      if (!data) {
        const fresh: UserPreferences = {
          preferredLanguages: ['hindi', 'english'],
          preferredMoods: [],
          onboardingCompleted: false,
        };
        writeLocalPreferences(fresh);
        const res = { ...fresh, exists: false };
        prefsCache.set(userId, { ts: Date.now(), data: res });
        return res;
      }

      const prefs: UserPreferences = {
        preferredLanguages:
          Array.isArray(data.preferred_languages) && data.preferred_languages.length > 0
            ? data.preferred_languages.map((l: string) => String(l).toLowerCase())
            : ['hindi', 'english'],
        preferredMoods: Array.isArray(data.preferred_moods)
          ? data.preferred_moods.map((m: string) => String(m).toLowerCase())
          : [],
        onboardingCompleted: Boolean(data.onboarding_completed),
        updatedAt: data.updated_at || undefined,
      };
      writeLocalPreferences(prefs);
      const res = { ...prefs, exists: true };
      prefsCache.set(userId, { ts: Date.now(), data: res });
      return res;
    } catch {
      return { ...local, exists: false };
    }
  })().finally(() => {
    prefsInFlight.delete(userId);
  });

  prefsInFlight.set(userId, promise);
  return promise;
}

export async function upsertUserPreferencesInDb(
  userId: string,
  prefs: UserPreferences
): Promise<boolean> {
  if (userId) prefsCache.delete(userId);
  const normalized: UserPreferences = {
    preferredLanguages:
      prefs.preferredLanguages.length > 0
        ? Array.from(new Set(prefs.preferredLanguages.map((l) => l.toLowerCase().trim()).filter(Boolean)))
        : ['hindi', 'english'],
    preferredMoods: Array.from(
      new Set(prefs.preferredMoods.map((m) => m.toLowerCase().trim()).filter(Boolean))
    ),
    onboardingCompleted: Boolean(prefs.onboardingCompleted),
    updatedAt: new Date().toISOString(),
  };
  writeLocalPreferences(normalized);

  if (!supabase || !userId) return true;
  try {
    const { error } = await supabase.from('user_preferences').upsert(
      {
        user_id: userId,
        preferred_languages: normalized.preferredLanguages,
        preferred_moods: normalized.preferredMoods,
        onboarding_completed: normalized.onboardingCompleted,
        updated_at: normalized.updatedAt,
      },
      { onConflict: 'user_id' }
    );
    if (!error) {
      prefsCache.set(userId, { ts: Date.now(), data: { ...normalized, exists: true } });
    }
    return !error;
  } catch {
    return false;
  }
}

export async function fetchFollowedArtistsFromDb(
  userId: string
): Promise<FollowedArtistItem[]> {
  const local = readLocalFollowedArtists();
  if (!supabase || !userId) return local;

  const cached = followsCache.get(userId);
  if (cached && Date.now() - cached.ts < 5000) return cached.data;
  const pending = followsInFlight.get(userId);
  if (pending) return pending;

  const promise = (async (): Promise<FollowedArtistItem[]> => {
    try {
      const { data, error } = await supabase!
        .from('user_artist_follows')
        .select('artist_id, artist_name, artist_image, followed_at')
        .eq('user_id', userId)
        .order('followed_at', { ascending: false });

      if (error || !Array.isArray(data)) return local;

      const list: FollowedArtistItem[] = data.map((row: any) => ({
        id: String(row.artist_id),
        name: String(row.artist_name),
        coverUrl: String(row.artist_image || ''),
        role: 'Artist',
        followedAt: row.followed_at || undefined,
      }));
      writeLocalFollowedArtists(list);
      followsCache.set(userId, { ts: Date.now(), data: list });
      return list;
    } catch {
      return local;
    }
  })().finally(() => {
    followsInFlight.delete(userId);
  });

  followsInFlight.set(userId, promise);
  return promise;
}

export async function isArtistFollowedInDb(
  userId: string | undefined,
  artistId: string
): Promise<boolean> {
  const local = readLocalFollowedArtists();
  const localMatch = local.some((a) => a.id === artistId);
  if (!supabase || !userId || !artistId) return localMatch;
  try {
    const { data, error } = await supabase
      .from('user_artist_follows')
      .select('artist_id, artist_name, artist_image, followed_at')
      .eq('user_id', userId)
      .eq('artist_id', String(artistId))
      .maybeSingle();
    if (error) return localMatch;
    if (data && data.artist_id) {
      if (!localMatch) {
        const merged: FollowedArtistItem[] = [
          {
            id: String(data.artist_id),
            name: String(data.artist_name || 'Artist'),
            coverUrl: String(data.artist_image || ''),
            role: 'Artist',
            followedAt: data.followed_at || undefined,
          },
          ...local.filter((a) => a.id !== String(data.artist_id)),
        ];
        writeLocalFollowedArtists(merged);
        followsCache.set(userId, { ts: Date.now(), data: merged });
      }
      return true;
    }
    return false;
  } catch {
    return localMatch;
  }
}

export async function followArtistInDb(
  userId: string | undefined,
  artist: FollowedArtistItem
): Promise<boolean> {
  if (userId) followsCache.delete(userId);
  const prev = readLocalFollowedArtists().filter((a) => a.id !== artist.id);
  const nextItem: FollowedArtistItem = {
    ...artist,
    role: artist.role || 'Artist',
    followedAt: new Date().toISOString(),
  };
  const updated = [nextItem, ...prev];
  writeLocalFollowedArtists(updated);

  if (!supabase || !userId) return true;
  try {
    const { error } = await supabase.from('user_artist_follows').upsert(
      {
        user_id: userId,
        artist_id: String(artist.id),
        artist_name: String(artist.name),
        artist_image: String(artist.coverUrl || ''),
        followed_at: nextItem.followedAt,
      },
      { onConflict: 'user_id,artist_id' }
    );
    if (!error) {
      followsCache.set(userId, { ts: Date.now(), data: updated });
    }
    return !error;
  } catch {
    return false;
  }
}

export async function unfollowArtistInDb(
  userId: string | undefined,
  artistId: string
): Promise<boolean> {
  if (userId) followsCache.delete(userId);
  const prev = readLocalFollowedArtists();
  const updated = prev.filter((a) => a.id !== artistId);
  writeLocalFollowedArtists(updated);

  if (!supabase || !userId) return true;
  try {
    const { error } = await supabase
      .from('user_artist_follows')
      .delete()
      .eq('user_id', userId)
      .eq('artist_id', String(artistId));
    if (!error) {
      followsCache.set(userId, { ts: Date.now(), data: updated });
    }
    return !error;
  } catch {
    return false;
  }
}

export async function syncFollowedArtistsInDb(
  userId: string | undefined,
  artists: FollowedArtistItem[]
): Promise<boolean> {
  if (userId) followsCache.delete(userId);
  const deduped = Array.from(
    new Map(
      artists
        .filter((a) => a && a.id && a.name)
        .map((a) => [
          String(a.id),
          {
            id: String(a.id),
            name: String(a.name),
            coverUrl: String(a.coverUrl || ''),
            role: 'Artist',
            followedAt: a.followedAt || new Date().toISOString(),
          },
        ])
    ).values()
  );
  writeLocalFollowedArtists(deduped);

  if (!supabase || !userId) return true;
  try {
    const existingRes = await supabase
      .from('user_artist_follows')
      .select('artist_id')
      .eq('user_id', userId);

    const existingIds = new Set<string>(
      Array.isArray(existingRes.data)
        ? existingRes.data.map((r: any) => String(r.artist_id))
        : []
    );
    const desiredIds = new Set<string>(deduped.map((a) => a.id));
    const toRemove = Array.from(existingIds).filter((id) => !desiredIds.has(id));

    if (toRemove.length > 0) {
      await supabase
        .from('user_artist_follows')
        .delete()
        .eq('user_id', userId)
        .in('artist_id', toRemove);
    }

    if (deduped.length > 0) {
      const rows = deduped.map((a) => ({
        user_id: userId,
        artist_id: a.id,
        artist_name: a.name,
        artist_image: a.coverUrl || '',
        followed_at: a.followedAt || new Date().toISOString(),
      }));
      const { error } = await supabase
        .from('user_artist_follows')
        .upsert(rows, { onConflict: 'user_id,artist_id' });
      if (!error) {
        followsCache.set(userId, { ts: Date.now(), data: deduped });
      }
      return !error;
    }
    followsCache.set(userId, { ts: Date.now(), data: [] });
    return true;
  } catch {
    return false;
  }
}

export const PRIVATE_SESSION_KEY = 'tm_private_session';
export const CANVAS_ENABLED_KEY = 'tm_canvas_enabled';

export function readPrivateSession(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(PRIVATE_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export function writePrivateSession(enabled: boolean): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PRIVATE_SESSION_KEY, enabled ? '1' : '0');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('travel-moods-private-session-updated', { detail: enabled }));
    }
  } catch {
    // Ignore storage errors
  }
}

export function readCanvasEnabled(): boolean {
  if (typeof localStorage === 'undefined') return true;
  try {
    const raw = localStorage.getItem(CANVAS_ENABLED_KEY);
    return raw !== '0' && raw !== 'false';
  } catch {
    return true;
  }
}

export function writeCanvasEnabled(enabled: boolean): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CANVAS_ENABLED_KEY, enabled ? '1' : '0');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('travel-moods-canvas-updated', { detail: enabled }));
    }
  } catch {
    // Ignore storage errors
  }
}

export interface OwnProfileSnapshot {
  username: string;
  fullName: string;
  avatarUrl: string | null;
  followersCount: number;
  followingCount: number;
  publicPlaylists: CustomPlaylist[];
  recentActivityTracks: Track[];
  currentTrack: Track | null;
  activityUpdatedAt: string | null;
}

export async function fetchOwnProfileSnapshot(
  user: User
): Promise<{ data: OwnProfileSnapshot; error: string | null }> {
  const fallbackName =
    user.user_metadata?.full_name ||
    getDisplayUsername(user) ||
    user.email?.split('@')[0] ||
    'Travel Moods Listener';
  const fallbackHandle = sanitizeUsername(getDisplayUsername(user)) || 'listener';
  const fallback: OwnProfileSnapshot = {
    username: fallbackHandle,
    fullName: fallbackName,
    avatarUrl: user.user_metadata?.avatar_url || null,
    followersCount: 0,
    followingCount: readLocalFollows().length,
    publicPlaylists: [],
    recentActivityTracks: [],
    currentTrack: null,
    activityUpdatedAt: null,
  };

  if (!supabase || !user?.id) {
    return { data: fallback, error: null };
  }

  let errorMsg: string | null = null;
  let resolvedUsername = fallbackHandle;
  let fullName = fallbackName;
  let avatarUrl: string | null = user.user_metadata?.avatar_url || null;
  let recentActivityTracks: Track[] = [];
  let currentTrack: Track | null = null;
  let activityUpdatedAt: string | null = null;
  let followersCount = 0;
  let followingCount = fallback.followingCount;
  const publicPlaylists: CustomPlaylist[] = [];

  try {
    const [unameRes, actRes, plRes, f1Res, f2Res] = await Promise.all([
      supabase.from('usernames').select('username').eq('user_id', user.id).maybeSingle(),
      supabase
        .from('user_activity')
        .select('username, full_name, avatar_url, current_track, recent_tracks, updated_at')
        .eq('user_id', user.id)
        .maybeSingle(),
      supabase
        .from('playlists')
        .select('id, name, description, cover_url, is_private, created_at')
        .eq('user_id', user.id)
        .eq('is_private', false)
        .order('created_at', { ascending: false }),
      userFollowsTableMissing
        ? Promise.resolve({ count: 0, error: null })
        : supabase
            .from('user_follows')
            .select('follower_id', { count: 'exact', head: true })
            .eq('following_id', user.id),
      userFollowsTableMissing
        ? Promise.resolve({ count: fallback.followingCount, error: null })
        : supabase
            .from('user_follows')
            .select('following_id', { count: 'exact', head: true })
            .eq('follower_id', user.id),
    ]);

    if (unameRes.data?.username) {
      resolvedUsername = unameRes.data.username;
    }
    if (actRes.data) {
      if (actRes.data.username && !unameRes.data?.username) {
        resolvedUsername = actRes.data.username;
      }
      if (actRes.data.full_name) fullName = actRes.data.full_name;
      if (actRes.data.avatar_url) avatarUrl = actRes.data.avatar_url;
      if (Array.isArray(actRes.data.recent_tracks)) {
        recentActivityTracks = actRes.data.recent_tracks.filter(Boolean) as Track[];
      }
      if (actRes.data.current_track) {
        currentTrack = actRes.data.current_track as Track;
      }
      activityUpdatedAt = actRes.data.updated_at || null;
    } else if (actRes.error && actRes.error.code !== 'PGRST116') {
      errorMsg = actRes.error.message;
    }

    if (Array.isArray(plRes.data) && plRes.data.length > 0) {
      const plIds = plRes.data.map((p: any) => p.id);
      const trRes = await supabase
        .from('playlist_tracks')
        .select('playlist_id, track_data, added_at')
        .in('playlist_id', plIds)
        .order('added_at', { ascending: true });
      const trMap = new Map<string, Track[]>();
      for (const row of trRes.data || []) {
        const list = trMap.get(row.playlist_id) || [];
        if (row.track_data) list.push(row.track_data as Track);
        trMap.set(row.playlist_id, list);
      }
      for (const p of plRes.data) {
        publicPlaylists.push({
          id: p.id,
          name: p.name,
          description: p.description || '',
          coverUrl: p.cover_url || '',
          isPrivate: Boolean(p.is_private),
          tracks: trMap.get(p.id) || [],
        });
      }
    } else if (plRes.error && !errorMsg) {
      errorMsg = plRes.error.message;
    }

    if (!userFollowsTableMissing) {
      if (
        (f1Res as any)?.error &&
        ((f1Res as any).error.code === 'PGRST205' || (f1Res as any).error.code === '42P01')
      ) {
        userFollowsTableMissing = true;
      } else {
        followersCount = Number((f1Res as any)?.count || 0);
        followingCount = Number((f2Res as any)?.count ?? fallback.followingCount);
      }
    }
  } catch (err: any) {
    errorMsg = err?.message || 'Unable to reach profile service';
  }

  return {
    data: {
      username: resolvedUsername,
      fullName,
      avatarUrl,
      followersCount,
      followingCount,
      publicPlaylists,
      recentActivityTracks,
      currentTrack,
      activityUpdatedAt,
    },
    error: errorMsg,
  };
}

export async function updateOwnDisplayProfile(
  user: User,
  updates: { fullName?: string; username?: string }
): Promise<{ fullName: string; username: string }> {
  let finalFullName = (updates.fullName ?? user.user_metadata?.full_name ?? '').trim();
  let finalUsername = sanitizeUsername(getDisplayUsername(user)) || 'listener';

  if (typeof updates.username === 'string' && updates.username.trim()) {
    const cleanNew = sanitizeUsername(updates.username);
    if (cleanNew !== finalUsername) {
      finalUsername = await updateUsername(user, updates.username);
    }
  }

  if (supabase && typeof updates.fullName === 'string' && finalFullName) {
    const { data, error } = await supabase.auth.updateUser({
      data: { full_name: finalFullName },
    });
    if (error) throw new Error(error.message || 'Could not update display name');
    if (data?.user) {
      cacheAuthUserSync(data.user);
    }
    try {
      if (!readPrivateSession()) {
        await supabase
          .from('user_activity')
          .upsert(
            {
              user_id: user.id,
              username: finalUsername,
              full_name: finalFullName,
              avatar_url: user.user_metadata?.avatar_url || null,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'user_id' }
          );
      }
    } catch {
      // Non-fatal if activity row update fails
    }
  } else if (!finalFullName) {
    finalFullName = user.user_metadata?.full_name || finalUsername;
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('travel-moods-profile-updated', {
        detail: { fullName: finalFullName, username: finalUsername },
      })
    );
  }

  return { fullName: finalFullName, username: finalUsername };
}

const hydrateInFlight = new Map<string, Promise<void>>();

/**
 * Re-hydrates localStorage on fresh origins (e.g. migrating from *.pages.dev to travelmoods.sbs)
 * from Supabase tables while preserving existing native offline downloads in OfflineAudioStore.
 */
export async function rehydrateUserDataFromSupabase(userId: string): Promise<void> {
  if (!supabase || !userId) return;
  const active = hydrateInFlight.get(userId);
  if (active) return active;

  const task = (async () => {
    try {
      const [dbLikes, dbPlaylists] = await Promise.all([
        fetchLikedSongsFromDb(userId).catch(() => [] as Track[]),
        fetchUserPlaylistsFromDb(userId).catch(() => [] as CustomPlaylist[]),
        fetchUserPreferencesFromDb(userId).catch(() => null),
        fetchFollowedArtistsFromDb(userId).catch(() => []),
      ]);

      if (typeof localStorage !== 'undefined') {
        if (dbLikes.length > 0) {
          let prevLikes: Track[] = [];
          try {
            const rawLikes = localStorage.getItem('travel_moods_liked_songs');
            if (rawLikes) prevLikes = JSON.parse(rawLikes);
          } catch {
            prevLikes = [];
          }
          const seen = new Set(dbLikes.map((t) => t.id));
          const merged = [
            ...dbLikes,
            ...(Array.isArray(prevLikes) ? prevLikes.filter((t) => t && !seen.has(t.id)) : []),
          ];
          localStorage.setItem('travel_moods_liked_songs', JSON.stringify(merged));
          window.dispatchEvent(new CustomEvent('travel-moods-likes-updated'));
        }

        const hasLocalPlaylists = Boolean(localStorage.getItem('travel_moods_custom_playlists'));
        if (dbPlaylists.length > 0 || !hasLocalPlaylists) {
          localStorage.setItem('travel_moods_custom_playlists', JSON.stringify(dbPlaylists));
          window.dispatchEvent(new CustomEvent('travel-moods-playlists-updated'));
        }

        let hasLocalRecent = false;
        try {
          const rawRecent = localStorage.getItem('travel_moods_recent_played');
          const parsedRecent = rawRecent ? JSON.parse(rawRecent) : [];
          hasLocalRecent = Array.isArray(parsedRecent) && parsedRecent.length > 0;
        } catch {
          hasLocalRecent = false;
        }
        if (!hasLocalRecent && supabase) {
          try {
            const { data: actData } = await supabase
              .from('user_activity')
              .select('recent_tracks')
              .eq('user_id', userId)
              .maybeSingle();
            const recent = Array.isArray(actData?.recent_tracks)
              ? (actData.recent_tracks.filter(Boolean) as Track[])
              : [];
            if (recent.length > 0) {
              localStorage.setItem(
                'travel_moods_recent_played',
                JSON.stringify(recent.slice(0, 50))
              );
              window.dispatchEvent(new CustomEvent('travel-moods-recents-updated'));
            }
          } catch {
            // Non-fatal if user_activity has no row yet
          }
        }

        localStorage.setItem('tm_supabase_hydrated_user_v1', userId);
      }
    } catch {
      // Ignore transient hydration failures
    }
  })().finally(() => {
    hydrateInFlight.delete(userId);
  });

  hydrateInFlight.set(userId, task);
  return task;
}

export type { User };
