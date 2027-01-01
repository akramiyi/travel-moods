import type { Track } from '../types';
import { DEFAULT_APP_ORIGIN } from './capacitorAudio';
import { supabase } from './supabaseClient';
import {
  buildDuoShareUrl as buildDuoShareUrlBase,
  computeClockOffsetMs,
  computeDriftAction,
  computeReconnectDelayMs,
  isClockSampleUsable,
  normalizeJoinCode,
  type ClockSample,
  type DriftAction,
} from './duoMath';

export {
  computeClockOffsetMs,
  computeDriftAction,
  computeReconnectDelayMs,
  isClockSampleUsable,
  normalizeJoinCode,
};
export type { ClockSample, DriftAction };

export type DuoMode = 'duo' | 'group';
export type DuoControlMode = 'everyone' | 'host_only';

export interface DuoPlaybackState {
  isPlaying: boolean;
  positionMs: number;
  serverUpdatedAtMs: number;
  stateVersion: number;
  updatedBy: string;
}

export interface DuoTrackSummary {
  id: string;
  track_id?: string;
  title: string;
  artist: string;
  coverUrl: string;
  duration?: string;
  album?: string;
}

export interface DuoSession {
  id: string;
  join_code: string;
  host_user_id: string;
  mode: DuoMode;
  max_members: number;
  control_mode: DuoControlMode;
  status: 'active' | 'ended';
  current_track: DuoTrackSummary | null;
  playback_state: Partial<DuoPlaybackState>;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

export interface DuoMember {
  session_id: string;
  user_id: string;
  role: 'host' | 'member';
  display_name: string | null;
  avatar_url: string | null;
  public_key_jwk: JsonWebKey | null;
  joined_at: string;
  left_at: string | null;
}

export interface DuoCipherMessage {
  id: string;
  session_id: string;
  sender_user_id: string;
  sender_name: string | null;
  msg_type: 'chat' | 'song_note' | 'voice';
  track_id: string | null;
  ciphertext_b64: string;
  iv_b64: string;
  key_epoch: number;
  created_at: string;
  expires_at: string;
}

export interface DuoPlainMessage {
  id: string;
  senderUserId: string;
  senderName: string;
  msgType: 'chat' | 'song_note' | 'voice';
  trackId?: string | null;
  text: string;
  encrypted: boolean;
  createdAt: string;
  voicePath?: string;
  voiceIvB64?: string;
  voiceMime?: string;
  voiceDurationMs?: number;
  localStatus?: 'sending' | 'sent' | 'failed';
}

export const DUO_VOICE_BUCKET = 'duo-voice-notes';
export const DUO_MAX_VOICE_MS = 12_000;

export interface DuoPresenceState {
  userId: string;
  name: string;
  isBuffering?: boolean;
  isCallPaused?: boolean;
  isTyping?: boolean;
  updatedAt: number;
}

export function buildDuoShareUrl(joinCode: string): string {
  return buildDuoShareUrlBase(joinCode, DEFAULT_APP_ORIGIN);
}

export interface AdminDuoSessionRow {
  id: string;
  join_code: string;
  mode: DuoMode;
  max_members: number;
  control_mode: DuoControlMode;
  status: 'active' | 'ended';
  current_track: DuoTrackSummary | null;
  created_at: string;
  updated_at: string;
  expires_at: string;
  active_members: number;
  message_count: number;
}

export interface DuoModerationReport {
  id: string;
  session_id: string | null;
  reporter_user_id: string;
  reported_user_id: string | null;
  reason: string;
  reported_message_text: string;
  context_messages: Array<{ senderName: string; text: string; createdAt: string }>;
  status: 'open' | 'reviewed' | 'closed';
  created_at: string;
}

export interface AdminDuoOverview {
  sessions: AdminDuoSessionRow[];
  reports: DuoModerationReport[];
  needsMigration?: boolean;
  error?: string;
}

const PENDING_CODE_KEY = 'tm_duo_pending_code_v1';
const ACTIVE_SESSION_KEY = 'tm_duo_active_session_id_v1';
export const DUO_MAX_CHAT_CHARS = 300;
export const DUO_CHAT_THROTTLE_MS = 800;
export const DUO_REACTION_THROTTLE_MS = 300;

export function toTrackSummary(track?: Track | null): DuoTrackSummary | null {
  if (!track || track.id === 'placeholder') return null;
  return {
    id: track.id,
    track_id: track.track_id,
    title: track.title,
    artist: track.artist,
    coverUrl: track.coverUrl || '/pwa-512x512.png',
    duration: track.duration,
    album: track.album,
  };
}

export function savePendingDuoCode(code: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = code ? normalizeJoinCode(code) : '';
    if (clean.length === 6) window.localStorage.setItem(PENDING_CODE_KEY, clean);
    else window.localStorage.removeItem(PENDING_CODE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function readPendingDuoCode(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const clean = normalizeJoinCode(window.localStorage.getItem(PENDING_CODE_KEY) || '');
    return clean.length === 6 ? clean : null;
  } catch {
    return null;
  }
}

export function saveActiveDuoSessionId(sessionId: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (sessionId) window.localStorage.setItem(ACTIVE_SESSION_KEY, sessionId);
    else window.localStorage.removeItem(ACTIVE_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function readActiveDuoSessionId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(ACTIVE_SESSION_KEY) || null;
  } catch {
    return null;
  }
}

function isMissingDuoTableError(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message || err || '').toLowerCase();
  const code = String((err as { code?: string })?.code || '');
  return (
    code === '42P01' ||
    code === 'PGRST202' ||
    msg.includes('duo_sessions') && msg.includes('does not exist') ||
    msg.includes('could not find the function') ||
    msg.includes('schema cache')
  );
}

function friendlyDuoError(err: unknown): string {
  if (isMissingDuoTableError(err)) {
    return 'Duo feature database setup is pending. Please run the Duo SQL migration in Supabase.';
  }
  return String((err as { message?: string })?.message || 'Unable to reach Duo room service');
}

export async function createDuoSessionDb(opts: {
  mode?: DuoMode;
  maxMembers?: number;
  displayName?: string;
  avatarUrl?: string;
}): Promise<{ session: DuoSession | null; error?: string }> {
  if (!supabase) return { session: null, error: 'Supabase not configured' };
  const { data, error } = await supabase.rpc('create_duo_session', {
    p_mode: opts.mode || 'duo',
    p_max_members: opts.maxMembers || 2,
    p_display_name: opts.displayName || 'Host',
    p_avatar_url: opts.avatarUrl || null,
  });
  if (error || !data) return { session: null, error: friendlyDuoError(error) };
  return { session: data as DuoSession };
}

export async function joinDuoSessionDb(opts: {
  code: string;
  displayName?: string;
  avatarUrl?: string;
}): Promise<{ session: DuoSession | null; error?: string }> {
  if (!supabase) return { session: null, error: 'Supabase not configured' };
  const clean = normalizeJoinCode(opts.code);
  if (clean.length !== 6) return { session: null, error: 'Enter a valid 6-character code' };
  const { data, error } = await supabase.rpc('join_duo_session_by_code', {
    p_code: clean,
    p_display_name: opts.displayName || 'Partner',
    p_avatar_url: opts.avatarUrl || null,
  });
  if (error || !data) return { session: null, error: friendlyDuoError(error) };
  return { session: data as DuoSession };
}

export async function fetchDuoSessionDb(sessionId: string): Promise<DuoSession | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('duo_sessions')
    .select('*')
    .eq('id', sessionId)
    .maybeSingle();
  if (error || !data) return null;
  return data as DuoSession;
}

export async function fetchDuoMembersDb(sessionId: string): Promise<DuoMember[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('duo_session_members')
    .select('*')
    .eq('session_id', sessionId)
    .is('left_at', null);
  if (error || !Array.isArray(data)) return [];
  return data as DuoMember[];
}

export async function publishDuoPublicKeyDb(
  sessionId: string,
  userId: string,
  publicKeyJwk: JsonWebKey
): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase
    .from('duo_session_members')
    .update({ public_key_jwk: publicKeyJwk })
    .eq('session_id', sessionId)
    .eq('user_id', userId);
  return !error;
}

export async function leaveDuoSessionDb(sessionId: string, userId: string): Promise<void> {
  if (!supabase) return;
  await supabase
    .from('duo_session_members')
    .update({ left_at: new Date().toISOString() })
    .eq('session_id', sessionId)
    .eq('user_id', userId);
}

export async function endDuoSessionDb(sessionId: string): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase
    .from('duo_sessions')
    .update({ status: 'ended', updated_at: new Date().toISOString() })
    .eq('id', sessionId);
  return !error;
}

export async function updateDuoControlModeDb(
  sessionId: string,
  controlMode: DuoControlMode
): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase
    .from('duo_sessions')
    .update({ control_mode: controlMode, updated_at: new Date().toISOString() })
    .eq('id', sessionId);
  return !error;
}

export async function regenerateDuoCodeDb(
  sessionId: string
): Promise<{ session: DuoSession | null; error?: string }> {
  if (!supabase) return { session: null, error: 'Supabase not configured' };
  const { data, error } = await supabase.rpc('regenerate_duo_code', { p_session_id: sessionId });
  if (error || !data) return { session: null, error: friendlyDuoError(error) };
  return { session: data as DuoSession };
}

export async function persistDuoPlaybackSnapshotDb(
  sessionId: string,
  track: DuoTrackSummary | null,
  playbackState: DuoPlaybackState
): Promise<void> {
  if (!supabase) return;
  await supabase
    .from('duo_sessions')
    .update({
      ...(track ? { current_track: track } : {}),
      playback_state: playbackState,
      updated_at: new Date().toISOString(),
    })
    .eq('id', sessionId);
}

export async function fetchDuoMessagesDb(
  sessionId: string,
  afterIso?: string | null
): Promise<DuoCipherMessage[]> {
  if (!supabase) return [];
  let q = supabase
    .from('duo_messages')
    .select('*')
    .eq('session_id', sessionId)
    .gt('expires_at', new Date().toISOString());
  if (afterIso) q = q.gt('created_at', afterIso);
  const { data, error } = await q.order('created_at', { ascending: true }).limit(150);
  if (error || !Array.isArray(data)) return [];
  return data as DuoCipherMessage[];
}

export async function insertDuoCipherMessageDb(input: {
  sessionId: string;
  senderUserId: string;
  senderName: string;
  msgType: 'chat' | 'song_note' | 'voice';
  trackId?: string | null;
  ciphertextB64: string;
  ivB64: string;
}): Promise<{ row: DuoCipherMessage | null; error?: string }> {
  if (!supabase) return { row: null, error: 'Supabase not configured' };
  const { data, error } = await supabase
    .from('duo_messages')
    .insert({
      session_id: input.sessionId,
      sender_user_id: input.senderUserId,
      sender_name: input.senderName.slice(0, 80),
      msg_type: input.msgType,
      track_id: input.trackId || null,
      ciphertext_b64: input.ciphertextB64,
      iv_b64: input.ivB64,
      key_epoch: 1,
    })
    .select('*')
    .single();
  if (error || !data) return { row: null, error: friendlyDuoError(error) };
  return { row: data as DuoCipherMessage };
}

export async function uploadEncryptedVoiceBlobDb(
  sessionId: string,
  clipId: string,
  ciphertextBytes: Uint8Array
): Promise<{ path: string | null; error?: string }> {
  if (!supabase) return { path: null, error: 'Supabase not configured' };
  const path = `${sessionId}/${clipId}.bin`;
  const copy = new Uint8Array(ciphertextBytes.byteLength);
  copy.set(ciphertextBytes);
  const blob = new Blob([copy.buffer], { type: 'application/octet-stream' });
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { error } = await supabase.storage.from(DUO_VOICE_BUCKET).upload(path, blob, {
      contentType: 'application/octet-stream',
      upsert: attempt > 0,
    });
    if (!error) return { path };
    lastError = error;
    const msg = String(error.message || '');
    if ((/bucket/i.test(msg) && /not found/i.test(msg)) || /policy|permission|403|401/i.test(msg)) {
      break;
    }
    if (attempt === 0) await new Promise((r) => setTimeout(r, 700));
  }
  const msg = String((lastError as { message?: string })?.message || '');
  if (/bucket/i.test(msg) && /not found/i.test(msg)) {
    return { path: null, error: 'Voice storage setup pending — run the latest Duo 24h + Voice SQL migration in Supabase.' };
  }
  return { path: null, error: friendlyDuoError(lastError) };
}

export async function downloadEncryptedVoiceBlobDb(
  path: string
): Promise<Uint8Array | null> {
  if (!supabase || !path) return null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { data, error } = await supabase.storage.from(DUO_VOICE_BUCKET).download(path);
    if (!error && data) {
      const buf = await data.arrayBuffer();
      return new Uint8Array(buf);
    }
    if (attempt === 0) await new Promise((r) => setTimeout(r, 650));
  }
  return null;
}

export async function submitDuoReportDb(input: {
  sessionId: string;
  reporterUserId: string;
  reportedUserId: string | null;
  reason: string;
  reportedMessageText: string;
  contextMessages: Array<{ senderName: string; text: string; createdAt: string }>;
}): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase not configured' };
  const cleanReason = input.reason.trim().slice(0, 240);
  if (cleanReason.length < 3) {
    return { ok: false, error: 'Please write a brief reason (min 3 characters).' };
  }
  const { error } = await supabase.from('duo_moderation_reports').insert({
    session_id: input.sessionId,
    reporter_user_id: input.reporterUserId,
    reported_user_id: input.reportedUserId,
    reason: cleanReason,
    reported_message_text: input.reportedMessageText.slice(0, 1200),
    context_messages: input.contextMessages.slice(-5),
  });
  if (error) return { ok: false, error: friendlyDuoError(error) };
  return { ok: true };
}

export async function fetchAdminDuoOverviewDb(): Promise<AdminDuoOverview> {
  if (!supabase) return { sessions: [], reports: [], error: 'Supabase not configured' };
  const { data, error } = await supabase.rpc('admin_get_duo_overview');
  if (error || !data) {
    return {
      sessions: [],
      reports: [],
      needsMigration: isMissingDuoTableError(error),
      error: friendlyDuoError(error),
    };
  }
  const payload = data as { sessions?: AdminDuoSessionRow[]; reports?: DuoModerationReport[] };
  return {
    sessions: Array.isArray(payload.sessions) ? payload.sessions : [],
    reports: Array.isArray(payload.reports) ? payload.reports : [],
  };
}

export async function adminUpdateDuoReportStatusDb(
  reportId: string,
  status: 'open' | 'reviewed' | 'closed'
): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase
    .from('duo_moderation_reports')
    .update({ status })
    .eq('id', reportId);
  return !error;
}
