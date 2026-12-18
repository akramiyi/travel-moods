import { createClient, SupabaseClient, User } from '@supabase/supabase-js';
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
  supabaseUrl && supabaseAnonKey ? createClient(supabaseUrl, supabaseAnonKey) : null;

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
      window.open(data.url, '_blank');
    }
    return;
  }
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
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
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) throw error;
  return data.user;
}

export async function signOutUser() {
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

export async function fetchUserPlaylistsFromDb(userId: string): Promise<CustomPlaylist[]> {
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
    if (basicRes.error || !basicRes.data) return [];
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
  try {
    const { data: authData } = await supabase.auth.getUser();
    const rawMeta = authData?.user?.user_metadata?.playlist_meta;
    if (rawMeta && typeof rawMeta === 'object') {
      authMeta = rawMeta as Record<string, LocalPlaylistMeta>;
    }
  } catch {
    // Ignore
  }

  return pls.map((p: any) => {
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
}

export async function createPlaylistInDb(userId: string, name: string): Promise<CustomPlaylist | null> {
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
  if (!supabase) return;
  await supabase.from('playlists').delete().eq('user_id', userId).eq('id', playlistId);
}

export async function updatePlaylistDetailsInDb(
  userId: string,
  playlistId: string,
  details: { name: string; description?: string; coverUrl?: string; isPrivate?: boolean }
): Promise<string | undefined> {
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
  }

  // Also persist metadata inside Supabase Auth user_metadata as a reliable cross-refresh fallback
  try {
    const { data: authData } = await supabase.auth.getUser();
    const existingMeta = (authData?.user?.user_metadata?.playlist_meta || {}) as Record<string, LocalPlaylistMeta>;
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

  return finalCover;
}

export async function removeTrackFromPlaylistInDb(userId: string, playlistId: string, trackId: string) {
  if (!supabase) return;
  await supabase
    .from('playlist_tracks')
    .delete()
    .eq('user_id', userId)
    .eq('playlist_id', playlistId)
    .eq('track_id', trackId);
}

export async function addTrackToPlaylistInDb(userId: string, playlistId: string, track: Track) {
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
        .ilike('username', normalized)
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
  const existing = getDisplayUsername(user);
  if (existing) {
    registerLocalUsername(user.id, existing);
    if (supabase) {
      try {
        const check = await checkUsernameAvailable(existing, user.id);
        if (check.available) {
          await supabase
            .from('usernames')
            .upsert({ user_id: user.id, username: existing }, { onConflict: 'user_id' });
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

alter table public.user_activity enable row level security;

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.user_activity to authenticated;
grant select on public.usernames to anon, authenticated;
grant select on public.liked_songs to authenticated;
grant select on public.playlists to authenticated;

drop policy if exists "Users can upsert own activity" on public.user_activity;
create policy "Users can upsert own activity"
  on public.user_activity for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Admin can read all activity" on public.user_activity;
create policy "Admin can read all activity"
  on public.user_activity for select
  using (lower(auth.jwt() ->> 'email') = 'meakramiyi@gmail.com');

drop policy if exists "Admin can read all liked_songs" on public.liked_songs;
create policy "Admin can read all liked_songs"
  on public.liked_songs for select
  using (lower(auth.jwt() ->> 'email') = 'meakramiyi@gmail.com');

drop policy if exists "Admin can read all playlists" on public.playlists;
create policy "Admin can read all playlists"
  on public.playlists for select
  using (lower(auth.jwt() ->> 'email') = 'meakramiyi@gmail.com');`;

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
  try {
    const username = getDisplayUsername(user) || user.email?.split('@')[0] || 'user';
    await supabase.from('user_activity').upsert(
      {
        user_id: user.id,
        username,
        email: user.email || null,
        full_name: user.user_metadata?.full_name || null,
        avatar_url: user.user_metadata?.avatar_url || null,
        current_track: payload.currentTrack,
        is_playing: payload.isPlaying,
        position_sec: Math.max(0, Math.floor(payload.positionSec || 0)),
        recent_tracks: (payload.recentTracks || []).slice(0, 8),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    );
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

  const [usernamesRes, activityRes, likesRes, playlistsRes] = await Promise.all([
    supabase.from('usernames').select('user_id, username'),
    supabase.from('user_activity').select('*').order('updated_at', { ascending: false }),
    supabase.from('liked_songs').select('user_id'),
    supabase.from('playlists').select('user_id, name'),
  ]);

  if (activityRes.error || usernamesRes.error) {
    needsActivityTableSql = true;
  }
  const errorDetail = activityRes.error?.message || usernamesRes.error?.message || null;

  const likedCounts = new Map<string, number>();
  for (const row of likesRes.data || []) {
    likedCounts.set(row.user_id, (likedCounts.get(row.user_id) || 0) + 1);
  }

  const playlistMap = new Map<string, string[]>();
  for (const row of playlistsRes.data || []) {
    const list = playlistMap.get(row.user_id) || [];
    if (row.name) list.push(row.name);
    playlistMap.set(row.user_id, list);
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

export type { User };
