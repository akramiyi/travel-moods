import { useState, useEffect, useRef, useCallback } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import type { Track } from '../types';
import { supabase, type User } from '../utils/supabaseClient';
import {
  clearSessionKeyPair,
  computeSafetyFingerprint,
  decryptDuoBytes,
  decryptDuoPayload,
  deriveSharedAesKey,
  encryptDuoBytes,
  encryptDuoPayload,
  getOrCreateSessionKeyPair,
} from '../utils/duoCrypto';
import {
  DUO_CHAT_THROTTLE_MS,
  DUO_MAX_CHAT_CHARS,
  DUO_MAX_VOICE_MS,
  DUO_REACTION_THROTTLE_MS,
  computeClockOffsetMs,
  computeDriftAction,
  computeReconnectDelayMs,
  createDuoSessionDb,
  downloadEncryptedVoiceBlobDb,
  endDuoSessionDb,
  fetchDuoMembersDb,
  fetchDuoMessagesDb,
  fetchDuoSessionDb,
  insertDuoCipherMessageDb,
  isClockSampleUsable,
  joinDuoSessionDb,
  leaveDuoSessionDb,
  normalizeJoinCode,
  persistDuoPlaybackSnapshotDb,
  publishDuoPublicKeyDb,
  readActiveDuoSessionId,
  readPendingDuoCode,
  regenerateDuoCodeDb,
  saveActiveDuoSessionId,
  savePendingDuoCode,
  submitDuoReportDb,
  toTrackSummary,
  updateDuoControlModeDb,
  uploadEncryptedVoiceBlobDb,
  type ClockSample,
  type DuoCipherMessage,
  type DuoControlMode,
  type DuoMember,
  type DuoPlaybackState,
  type DuoPlainMessage,
  type DuoPresenceState,
  type DuoSession,
  type DuoTrackSummary,
} from '../utils/duoService';

const DUO_MAX_VOICE_CACHE = 25;
const DUO_MAX_PENDING_MSGS = 15;
const DUO_MAX_PENDING_LIKES = 5;

interface PendingOutgoingMessage {
  tempId: string;
  sessionId: string;
  senderUserId: string;
  senderName: string;
  msgType: 'chat' | 'song_note';
  trackId: string | null;
  text: string;
  ciphertextB64: string;
  ivB64: string;
  createdAt: string;
}

export interface FloatingDuoReaction {
  id: string;
  emoji: string;
  senderName: string;
  driftX: number;
}

export interface PlayerDuoOutgoingEvent {
  kind: 'play' | 'pause' | 'seek' | 'track' | 'buffering' | 'position_tick' | 'sync_snapshot' | 'like_toggle';
  isPlaying?: boolean;
  positionMs?: number;
  track?: Track | null;
  isBuffering?: boolean;
  liked?: boolean;
}

export interface DuoPartnerActivity {
  text: string;
  tone: 'live' | 'amber' | 'pink';
  ts: number;
}

export interface DuoRemoteCommand {
  kind: 'play_track' | 'play' | 'pause' | 'seek' | 'rate';
  track?: DuoTrackSummary | null;
  positionMs?: number;
  isPlaying?: boolean;
  rate?: number;
}

export function useDuoSession(opts: {
  user: User | null;
  displayName: string;
  activeTrack?: Track;
  isSheetOpen: boolean;
  onOpenSheet: () => void;
  onRequireAuth?: (msg: string) => void;
}) {
  const { user, displayName, activeTrack, isSheetOpen, onOpenSheet, onRequireAuth } = opts;

  const [session, setSession] = useState<DuoSession | null>(null);
  const [members, setMembers] = useState<DuoMember[]>([]);
  const [messages, setMessages] = useState<DuoPlainMessage[]>([]);
  const [partnerPresence, setPartnerPresence] = useState<DuoPresenceState | null>(null);
  const [connectionState, setConnectionState] = useState<'idle' | 'connecting' | 'connected' | 'reconnecting'>('idle');
  const [safetyCode, setSafetyCode] = useState<{ digits: string; emojis: string } | null>(null);
  const [e2eeReady, setE2eeReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [reactions, setReactions] = useState<FloatingDuoReaction[]>([]);
  const [activeNoteBanner, setActiveNoteBanner] = useState<{ senderName: string; text: string; nonce: number } | null>(null);
  const [pendingCode, setPendingCode] = useState<string | null>(() => readPendingDuoCode());
  const [driftMs, setDriftMs] = useState<number>(0);
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [lastPartnerActivity, setLastPartnerActivity] = useState<DuoPartnerActivity | null>(null);
  const [waitForPartner, setWaitForPartner] = useState<boolean>(true);
  const [pendingSendCount, setPendingSendCount] = useState<number>(0);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const voiceUrlCacheRef = useRef<Map<string, string>>(new Map());
  const voiceInFlightRef = useRef<Map<string, Promise<string | null>>>(new Map());
  const sharedKeyRef = useRef<CryptoKey | null>(null);
  const myKeyPairRef = useRef<{ publicKeyJwk: JsonWebKey; privateKeyJwk: JsonWebKey } | null>(null);
  const rawCipherMsgsRef = useRef<DuoCipherMessage[]>([]);
  const membersRef = useRef<DuoMember[]>([]);
  const prevSessionIdRef = useRef<string | null>(null);
  const stateVersionRef = useRef<number>(0);
  const lastRemoteUpdatedAtRef = useRef<number>(0);
  const senderLastVersionRef = useRef<Map<string, number>>(new Map());
  const connectionStateRef = useRef<'idle' | 'connecting' | 'connected' | 'reconnecting'>('idle');
  const myPresenceRef = useRef<{ isBuffering: boolean; isTyping: boolean }>({ isBuffering: false, isTyping: false });
  const isRemoteApplyingRef = useRef<boolean>(false);
  const remoteGuardTimerRef = useRef<number | null>(null);
  const clockSamplesRef = useRef<ClockSample[]>([]);
  const clockOffsetMsRef = useRef<number>(0);
  const rttMsRef = useRef<number | null>(null);
  const lastPlaybackStateRef = useRef<{
    isPlaying: boolean;
    positionMs: number;
    updatedAtMs: number;
    trackId: string;
    origin: 'local' | 'remote';
  } | null>(null);
  const lastDriftSeekAtRef = useRef<number>(0);
  const lastChatSentAtRef = useRef<number>(0);
  const lastReactionSentAtRef = useRef<number>(0);
  const lastPersistAtRef = useRef<number>(0);
  const persistTimerRef = useRef<number | null>(null);
  const latestPersistRef = useRef<{
    sessionId: string;
    track: DuoTrackSummary | null;
    state: DuoPlaybackState;
  } | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const lastTypingTrackAtRef = useRef<number>(0);
  const noteBannerTimerRef = useRef<number | null>(null);
  const manualTeardownRef = useRef<boolean>(false);
  const reconnectAttemptRef = useRef<number>(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingBurstTimerRef = useRef<number | null>(null);
  const lastSyncReqAtRef = useRef<number>(0);
  const lastForegroundRefreshAtRef = useRef<number>(0);
  const pendingOutgoingMsgsRef = useRef<Map<string, PendingOutgoingMessage>>(new Map());
  const pendingLikesRef = useRef<Map<string, { track: Track; liked: boolean }>>(new Map());
  const pendingPlaybackBroadcastRef = useRef<{
    stateVersion: number;
    isPlaying: boolean;
    positionMs: number;
    updatedAtMs: number;
    updatedBy: string;
    actorName: string;
    track: DuoTrackSummary | null;
    forceSeek: boolean;
  } | null>(null);
  const activateSessionRef = useRef<((sess: DuoSession) => Promise<void>) | null>(null);
  const isSheetOpenRef = useRef(isSheetOpen);
  const userRef = useRef(user);
  const sessionRef = useRef(session);
  const displayNameRef = useRef(displayName);
  const activeTrackRef = useRef(activeTrack);
  const waitForPartnerRef = useRef(waitForPartner);

  useEffect(() => { connectionStateRef.current = connectionState; }, [connectionState]);
  useEffect(() => { membersRef.current = members; }, [members]);
  useEffect(() => { isSheetOpenRef.current = isSheetOpen; if (isSheetOpen) setUnreadCount(0); }, [isSheetOpen]);
  useEffect(() => { userRef.current = user; }, [user]);
  useEffect(() => { sessionRef.current = session; }, [session]);
  useEffect(() => { displayNameRef.current = displayName; }, [displayName]);
  useEffect(() => { activeTrackRef.current = activeTrack; }, [activeTrack]);
  useEffect(() => { waitForPartnerRef.current = waitForPartner; }, [waitForPartner]);

  const dispatchRemoteCmd = useCallback((cmd: DuoRemoteCommand) => {
    isRemoteApplyingRef.current = true;
    if (remoteGuardTimerRef.current) window.clearTimeout(remoteGuardTimerRef.current);
    remoteGuardTimerRef.current = window.setTimeout(() => {
      isRemoteApplyingRef.current = false;
    }, cmd.kind === 'play_track' ? 1800 : 950);
    window.dispatchEvent(new CustomEvent<DuoRemoteCommand>('travel-moods-duo-remote-cmd', { detail: cmd }));
  }, []);

  const showFloatingReaction = useCallback((emoji: string, senderName: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const driftX = Math.round((Math.random() - 0.5) * 80);
    setReactions((prev) => [...prev.slice(-8), { id, emoji, senderName, driftX }]);
    window.setTimeout(() => {
      setReactions((prev) => prev.filter((r) => r.id !== id));
    }, 2200);
  }, []);

  const showSongNoteBanner = useCallback((senderName: string, text: string) => {
    if (noteBannerTimerRef.current) window.clearTimeout(noteBannerTimerRef.current);
    setActiveNoteBanner({ senderName, text, nonce: Date.now() });
    noteBannerTimerRef.current = window.setTimeout(() => setActiveNoteBanner(null), 5500);
  }, []);

  const decodeCipherMessage = useCallback(
    async (r: DuoCipherMessage, key: CryptoKey | null): Promise<DuoPlainMessage> => {
      if (!key) {
        return {
          id: r.id,
          senderUserId: r.sender_user_id,
          senderName: r.sender_name || 'Partner',
          msgType: r.msg_type,
          trackId: r.track_id,
          text: r.msg_type === 'voice' ? 'Voice note (waiting for key…)' : 'Waiting for partner key to decrypt…',
          encrypted: true,
          createdAt: r.created_at,
        };
      }
      const plain = await decryptDuoPayload(key, r.ciphertext_b64, r.iv_b64);
      if (r.msg_type === 'voice' && plain) {
        try {
          const meta = JSON.parse(plain) as { path?: string; iv?: string; mime?: string; durationMs?: number };
          if (meta?.path && meta?.iv) {
            return {
              id: r.id,
              senderUserId: r.sender_user_id,
              senderName: r.sender_name || 'Partner',
              msgType: 'voice',
              trackId: r.track_id,
              text: 'Voice note',
              encrypted: true,
              createdAt: r.created_at,
              voicePath: meta.path,
              voiceIvB64: meta.iv,
              voiceMime: meta.mime || 'audio/webm',
              voiceDurationMs: Math.min(DUO_MAX_VOICE_MS, Math.max(500, Number(meta.durationMs || 3000))),
            };
          }
        } catch {
          // Fall through to unreadable label
        }
      }
      return {
        id: r.id,
        senderUserId: r.sender_user_id,
        senderName: r.sender_name || 'Partner',
        msgType: r.msg_type,
        trackId: r.track_id,
        text: plain ?? '[Encrypted on a different device key]',
        encrypted: true,
        createdAt: r.created_at,
      };
    },
    []
  );

  const decryptAllCachedMessages = useCallback(async () => {
    const key = sharedKeyRef.current;
    const rows = rawCipherMsgsRef.current;
    const decoded = await Promise.all(rows.map((r) => decodeCipherMessage(r, key)));
    setMessages(decoded);
  }, [decodeCipherMessage]);

  const recomputeE2eeKey = useCallback(
    async (sess: DuoSession, memberList: DuoMember[]) => {
      const me = userRef.current;
      if (!me) return;
      const myPair = myKeyPairRef.current || (await getOrCreateSessionKeyPair(sess.id, me.id));
      myKeyPairRef.current = myPair;

      const partner = memberList.find((m) => m.user_id !== me.id && m.left_at === null);
      if (!partner?.public_key_jwk) {
        sharedKeyRef.current = null;
        setE2eeReady(false);
        setSafetyCode(null);
        await decryptAllCachedMessages();
        return;
      }
      const derived = await deriveSharedAesKey(
        myPair.privateKeyJwk,
        partner.public_key_jwk,
        sess.id
      );
      sharedKeyRef.current = derived;
      const fp = await computeSafetyFingerprint(myPair.publicKeyJwk, partner.public_key_jwk);
      setSafetyCode(fp);
      setE2eeReady(true);
      await decryptAllCachedMessages();
    },
    [decryptAllCachedMessages]
  );

  const clearVoiceCache = useCallback(() => {
    voiceUrlCacheRef.current.forEach((url) => URL.revokeObjectURL(url));
    voiceUrlCacheRef.current.clear();
    voiceInFlightRef.current.clear();
  }, []);

  const cacheVoiceUrl = useCallback((msgId: string, url: string) => {
    const cache = voiceUrlCacheRef.current;
    if (cache.has(msgId)) {
      cache.delete(msgId);
    } else if (cache.size >= DUO_MAX_VOICE_CACHE) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey) {
        const oldUrl = cache.get(oldestKey);
        if (oldUrl) URL.revokeObjectURL(oldUrl);
        cache.delete(oldestKey);
      }
    }
    cache.set(msgId, url);
  }, []);

  const resetLocalRoomState = useCallback(() => {
    clearVoiceCache();
    prevSessionIdRef.current = null;
    rawCipherMsgsRef.current = [];
    membersRef.current = [];
    senderLastVersionRef.current.clear();
    clockSamplesRef.current = [];
    clockOffsetMsRef.current = 0;
    rttMsRef.current = null;
    lastPlaybackStateRef.current = null;
    pendingOutgoingMsgsRef.current.clear();
    pendingLikesRef.current.clear();
    pendingPlaybackBroadcastRef.current = null;
    latestPersistRef.current = null;
    if (persistTimerRef.current) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    setPendingSendCount(0);
    setRttMs(null);
    setDriftMs(0);
    setLastPartnerActivity(null);
    sharedKeyRef.current = null;
    setE2eeReady(false);
    setSafetyCode(null);
    setMembers([]);
    setMessages([]);
  }, [clearVoiceCache]);

  const schedulePersistSnapshot = useCallback(
    (sessionId: string, track: DuoTrackSummary | null, state: DuoPlaybackState, immediate: boolean) => {
      latestPersistRef.current = { sessionId, track, state };
      const flush = () => {
        if (persistTimerRef.current) {
          window.clearTimeout(persistTimerRef.current);
          persistTimerRef.current = null;
        }
        const pending = latestPersistRef.current;
        if (!pending) return;
        latestPersistRef.current = null;
        lastPersistAtRef.current = Date.now();
        void persistDuoPlaybackSnapshotDb(pending.sessionId, pending.track, pending.state);
      };
      const elapsed = Date.now() - lastPersistAtRef.current;
      if (immediate || elapsed >= 1500) {
        flush();
        return;
      }
      if (!persistTimerRef.current) {
        persistTimerRef.current = window.setTimeout(flush, Math.max(200, 1500 - elapsed));
      }
    },
    []
  );

  const deltaSyncMessages = useCallback(
    async (sessionId: string) => {
      const lastRow = rawCipherMsgsRef.current[rawCipherMsgsRef.current.length - 1];
      const deltaRows = await fetchDuoMessagesDb(sessionId, lastRow?.created_at || null);
      if (deltaRows.length === 0) return;
      const existingIds = new Set(rawCipherMsgsRef.current.map((r) => r.id));
      const freshRows = deltaRows.filter((r) => !existingIds.has(r.id));
      if (freshRows.length === 0) return;
      rawCipherMsgsRef.current = [...rawCipherMsgsRef.current, ...freshRows];
      const decoded = await Promise.all(freshRows.map((r) => decodeCipherMessage(r, sharedKeyRef.current)));
      setMessages((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        const add = decoded.filter((m) => !seen.has(m.id));
        if (add.length === 0) return prev;
        return [...prev, ...add];
      });
    },
    [decodeCipherMessage]
  );

  const submitPendingMessage = useCallback(async (item: PendingOutgoingMessage): Promise<{ ok: boolean; error?: string }> => {
    const inserted = await insertDuoCipherMessageDb({
      sessionId: item.sessionId,
      senderUserId: item.senderUserId,
      senderName: item.senderName,
      msgType: item.msgType,
      trackId: item.trackId,
      ciphertextB64: item.ciphertextB64,
      ivB64: item.ivB64,
    });
    if (!inserted.row) {
      setMessages((prev) =>
        prev.map((m) => (m.id === item.tempId ? { ...m, localStatus: 'failed' } : m))
      );
      if (!pendingOutgoingMsgsRef.current.has(item.tempId)) {
        if (pendingOutgoingMsgsRef.current.size >= DUO_MAX_PENDING_MSGS) {
          const firstKey = pendingOutgoingMsgsRef.current.keys().next().value;
          if (firstKey) pendingOutgoingMsgsRef.current.delete(firstKey);
        }
        pendingOutgoingMsgsRef.current.set(item.tempId, item);
        setPendingSendCount(pendingOutgoingMsgsRef.current.size);
      }
      return { ok: false, error: inserted.error || 'Message queued — will retry on reconnect' };
    }
    pendingOutgoingMsgsRef.current.delete(item.tempId);
    setPendingSendCount(pendingOutgoingMsgsRef.current.size);
    if (!rawCipherMsgsRef.current.some((r) => r.id === inserted.row!.id)) {
      rawCipherMsgsRef.current = [...rawCipherMsgsRef.current, inserted.row];
    }
    setMessages((prev) =>
      prev.map((m) =>
        m.id === item.tempId
          ? {
              ...m,
              id: inserted.row!.id,
              createdAt: inserted.row!.created_at,
              localStatus: 'sent',
            }
          : m
      )
    );
    if (channelRef.current && connectionStateRef.current === 'connected') {
      void channelRef.current.send({
        type: 'broadcast',
        event: 'chat',
        payload: inserted.row,
      });
    }
    return { ok: true };
  }, []);

  const flushPendingOnReconnect = useCallback(() => {
    const ch = channelRef.current;
    if (!ch || connectionStateRef.current !== 'connected') return;

    const pendingPb = pendingPlaybackBroadcastRef.current;
    if (pendingPb) {
      pendingPlaybackBroadcastRef.current = null;
      void ch.send({ type: 'broadcast', event: 'playback', payload: pendingPb });
    }

    if (pendingLikesRef.current.size > 0 && userRef.current) {
      const uid = userRef.current.id;
      const likes: Array<{ track: Track; liked: boolean }> = [];
      pendingLikesRef.current.forEach((v) => likes.push(v));
      pendingLikesRef.current.clear();
      for (const l of likes) {
        void ch.send({
          type: 'broadcast',
          event: 'like_sync',
          payload: {
            track: l.track,
            liked: l.liked,
            actorName: displayNameRef.current || 'Partner',
            updatedBy: uid,
          },
        });
      }
    }

    if (pendingOutgoingMsgsRef.current.size > 0) {
      const queue: PendingOutgoingMessage[] = [];
      pendingOutgoingMsgsRef.current.forEach((v) => queue.push(v));
      for (const item of queue) {
        void submitPendingMessage(item);
      }
    }
  }, [submitPendingMessage]);

  const teardownChannel = useCallback(async (isManual = true) => {
    if (isManual) manualTeardownRef.current = true;
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (pingBurstTimerRef.current) {
      window.clearTimeout(pingBurstTimerRef.current);
      pingBurstTimerRef.current = null;
    }
    if (channelRef.current && supabase) {
      try {
        await supabase.removeChannel(channelRef.current);
      } catch {
        // Ignore teardown errors
      }
    }
    channelRef.current = null;
    if (isManual) {
      reconnectAttemptRef.current = 0;
      connectionStateRef.current = 'idle';
      setConnectionState('idle');
      setPartnerPresence(null);
    }
  }, []);

  const scheduleReconnect = useCallback(() => {
    if (manualTeardownRef.current || !sessionRef.current || !userRef.current) return;
    if (reconnectTimerRef.current) return;
    const delay = computeReconnectDelayMs(reconnectAttemptRef.current);
    reconnectAttemptRef.current = Math.min(8, reconnectAttemptRef.current + 1);
    connectionStateRef.current = 'reconnecting';
    setConnectionState('reconnecting');
    reconnectTimerRef.current = window.setTimeout(() => {
      reconnectTimerRef.current = null;
      const sess = sessionRef.current;
      if (!sess || manualTeardownRef.current || !userRef.current) return;
      void activateSessionRef.current?.(sess);
    }, delay);
  }, []);

  const activateSession = useCallback(
    async (sess: DuoSession) => {
      const me = userRef.current;
      if (!me || !supabase) return;
      const isSameSessionReconnect = prevSessionIdRef.current === sess.id;
      manualTeardownRef.current = false;
      await teardownChannel(false);
      prevSessionIdRef.current = sess.id;
      setSession(sess);
      saveActiveDuoSessionId(sess.id);
      setErrorMsg(null);
      const nextConnState = isSameSessionReconnect ? 'reconnecting' : 'connecting';
      setConnectionState(nextConnState);
      connectionStateRef.current = nextConnState;
      if (!isSameSessionReconnect) {
        senderLastVersionRef.current.clear();
        rawCipherMsgsRef.current = [];
        pendingOutgoingMsgsRef.current.clear();
        pendingLikesRef.current.clear();
        pendingPlaybackBroadcastRef.current = null;
        setPendingSendCount(0);
      }
      stateVersionRef.current = Math.max(
        stateVersionRef.current,
        Number(sess.playback_state?.stateVersion || 0)
      );

      // 1. Load or create device-only ECDH P-256 keypair, then publish + fetch members & messages in PARALLEL
      const pair = myKeyPairRef.current || (await getOrCreateSessionKeyPair(sess.id, me.id));
      myKeyPairRef.current = pair;
      const lastCipherRow = isSameSessionReconnect
        ? rawCipherMsgsRef.current[rawCipherMsgsRef.current.length - 1]
        : null;
      const [, memberListRaw, fetchedRows] = await Promise.all([
        publishDuoPublicKeyDb(sess.id, me.id, pair.publicKeyJwk),
        fetchDuoMembersDb(sess.id),
        fetchDuoMessagesDb(sess.id, lastCipherRow?.created_at || null),
      ]);
      // Ensure our own member row has our fresh public key even if read beat write
      const memberList = memberListRaw.map((m) =>
        m.user_id === me.id && !m.public_key_jwk
          ? { ...m, public_key_jwk: pair.publicKeyJwk }
          : m
      );
      membersRef.current = memberList;
      setMembers(memberList);

      if (isSameSessionReconnect) {
        const existingIds = new Set(rawCipherMsgsRef.current.map((r) => r.id));
        const addRows = fetchedRows.filter((r) => !existingIds.has(r.id));
        if (addRows.length > 0) {
          rawCipherMsgsRef.current = [...rawCipherMsgsRef.current, ...addRows];
        }
      } else {
        rawCipherMsgsRef.current = fetchedRows;
      }
      await recomputeE2eeKey(sess, memberList);

      // Guard if user left/switched room during async fetch
      if (manualTeardownRef.current || prevSessionIdRef.current !== sess.id) return;

      // 2. Connect Private Supabase Realtime Channel (RLS-enforced on realtime.messages)
      const ch = supabase.channel(`duo:${sess.id}`, {
        config: {
          private: true,
          broadcast: { self: false },
          presence: { key: me.id },
        },
      });

      ch.on('presence', { event: 'sync' }, () => {
        const state = ch.presenceState<DuoPresenceState>();
        let foundPartner: DuoPresenceState | null = null;
        for (const [uid, entries] of Object.entries(state)) {
          if (uid !== me.id && Array.isArray(entries) && entries.length > 0) {
            foundPartner = entries[entries.length - 1];
            break;
          }
        }
        setPartnerPresence(foundPartner);
      });

      ch.on('broadcast', { event: 'pubkey' }, async ({ payload }) => {
        const p = payload as { userId?: string; displayName?: string; avatarUrl?: string | null; publicKeyJwk?: JsonWebKey };
        if (!p?.userId || !p.publicKeyJwk) return;
        // Merge broadcast pubkey directly into local members list (avoids extra HTTP round-trip on weak net)
        const prevList = membersRef.current;
        const exists = prevList.some((m) => m.user_id === p.userId);
        const nextList: DuoMember[] = exists
          ? prevList.map((m) =>
              m.user_id === p.userId
                ? {
                    ...m,
                    display_name: p.displayName || m.display_name,
                    avatar_url: p.avatarUrl ?? m.avatar_url,
                    public_key_jwk: p.publicKeyJwk!,
                    left_at: null,
                  }
                : m
            )
          : [
              ...prevList,
              {
                session_id: sess.id,
                user_id: p.userId,
                role: p.userId === sess.host_user_id ? 'host' : 'member',
                display_name: p.displayName || 'Partner',
                avatar_url: p.avatarUrl || null,
                public_key_jwk: p.publicKeyJwk,
                joined_at: new Date().toISOString(),
                left_at: null,
              },
            ];
        membersRef.current = nextList;
        setMembers(nextList);
        await recomputeE2eeKey(sess, nextList);
      });

      ch.on('broadcast', { event: 'ping' }, ({ payload }) => {
        const p = payload as { sendAt?: number };
        if (!p?.sendAt) return;
        void ch.send({
          type: 'broadcast',
          event: 'pong',
          payload: { sendAt: p.sendAt, remoteAt: Date.now() },
        });
      });

      ch.on('broadcast', { event: 'pong' }, ({ payload }) => {
        const p = payload as { sendAt?: number; remoteAt?: number };
        if (!p?.sendAt || !p?.remoteAt) return;
        const measuredRtt = Math.max(0, Date.now() - p.sendAt);
        const offsetMs = p.remoteAt - (p.sendAt + measuredRtt / 2);
        if (!isClockSampleUsable({ rttMs: measuredRtt, offsetMs })) return;
        clockSamplesRef.current = [...clockSamplesRef.current.slice(-7), { rttMs: measuredRtt, offsetMs }];
        clockOffsetMsRef.current = computeClockOffsetMs(clockSamplesRef.current);
        rttMsRef.current = measuredRtt;
        setRttMs(measuredRtt);
      });

      ch.on('broadcast', { event: 'request_sync' }, () => {
        window.dispatchEvent(new CustomEvent('travel-moods-duo-sync-request'));
      });

      ch.on('broadcast', { event: 'playback' }, ({ payload }) => {
        const p = payload as {
          stateVersion: number;
          isPlaying: boolean;
          positionMs: number;
          updatedAtMs: number;
          updatedBy: string;
          actorName?: string;
          track?: DuoTrackSummary | null;
          forceSeek?: boolean;
        };
        if (!p || typeof p.stateVersion !== 'number' || !p.updatedBy) return;
        if (p.updatedBy === me.id) return;
        const prevFromSender = senderLastVersionRef.current.get(p.updatedBy) ?? -1;
        if (p.stateVersion <= prevFromSender && !p.forceSeek) return;
        senderLastVersionRef.current.set(p.updatedBy, Math.max(prevFromSender, p.stateVersion));

        const incomingTs = Number(p.updatedAtMs || Date.now());
        stateVersionRef.current = Math.max(stateVersionRef.current, p.stateVersion);
        lastRemoteUpdatedAtRef.current = incomingTs;

        const estimatedRemoteNowMs = Date.now() + clockOffsetMsRef.current;
        const elapsedMs = p.isPlaying ? Math.max(0, estimatedRemoteNowMs - incomingTs) : 0;
        const targetPosMs = Math.max(0, Math.round((p.positionMs || 0) + elapsedMs));
        lastPlaybackStateRef.current = {
          isPlaying: p.isPlaying,
          positionMs: p.positionMs || 0,
          updatedAtMs: incomingTs,
          trackId: p.track?.id || lastPlaybackStateRef.current?.trackId || '',
          origin: 'remote',
        };

        const actor = p.actorName || 'Partner';
        if (p.track) {
          setSession((prev) => (prev ? { ...prev, current_track: p.track || null } : prev));
          const curLocal = activeTrackRef.current;
          const isSameTrack =
            curLocal && (curLocal.id === p.track.id || (p.track.track_id && curLocal.track_id === p.track.track_id));
          if (!isSameTrack) {
            setLastPartnerActivity({ text: `${actor} started "${p.track.title}"`, tone: 'live', ts: Date.now() });
            showSongNoteBanner(actor, `Playing: ${p.track.title}`);
            dispatchRemoteCmd({
              kind: 'play_track',
              track: p.track,
              positionMs: targetPosMs,
              isPlaying: p.isPlaying,
            });
            return;
          }
        }
        if (p.forceSeek) {
          const sec = Math.floor(targetPosMs / 1000);
          setLastPartnerActivity({
            text: `${actor} jumped to ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`,
            tone: 'live',
            ts: Date.now(),
          });
          dispatchRemoteCmd({ kind: 'seek', positionMs: targetPosMs });
        } else {
          setLastPartnerActivity({
            text: p.isPlaying ? `${actor} resumed playback` : `${actor} paused playback`,
            tone: p.isPlaying ? 'live' : 'amber',
            ts: Date.now(),
          });
        }
        dispatchRemoteCmd({ kind: p.isPlaying ? 'play' : 'pause', positionMs: targetPosMs });
        showSongNoteBanner(actor, p.isPlaying ? 'Resumed playback' : 'Paused playback');
      });

      ch.on('broadcast', { event: 'like_sync' }, ({ payload }) => {
        const p = payload as { track?: Track; liked?: boolean; actorName?: string; updatedBy?: string };
        if (!p?.track || typeof p.liked !== 'boolean' || !p.updatedBy || p.updatedBy === me.id) return;
        const actor = p.actorName || 'Partner';
        setLastPartnerActivity({
          text: p.liked
            ? `${actor} liked "${p.track.title}" • saved to both`
            : `${actor} removed like on "${p.track.title}"`,
          tone: 'pink',
          ts: Date.now(),
        });
        showSongNoteBanner(actor, p.liked ? `Liked "${p.track.title}" (saved to both!)` : `Unliked "${p.track.title}"`);
        window.dispatchEvent(
          new CustomEvent('travel-moods-duo-remote-like', {
            detail: { track: p.track, liked: p.liked },
          })
        );
      });

      ch.on('broadcast', { event: 'chat' }, async ({ payload }) => {
        const row = payload as DuoCipherMessage;
        if (!row?.id || !row.ciphertext_b64 || !row.iv_b64) return;
        if (rawCipherMsgsRef.current.some((m) => m.id === row.id)) return;
        rawCipherMsgsRef.current = [...rawCipherMsgsRef.current, row];
        const msgObj = await decodeCipherMessage(row, sharedKeyRef.current);
        setMessages((prev) => [...prev, msgObj]);
        if (!isSheetOpenRef.current) setUnreadCount((c) => c + 1);
        if (row.msg_type === 'song_note' && msgObj.text && !msgObj.text.startsWith('[')) {
          setLastPartnerActivity({ text: `${msgObj.senderName} sent a song note`, tone: 'pink', ts: Date.now() });
          showSongNoteBanner(msgObj.senderName, msgObj.text);
        } else if (row.msg_type === 'voice') {
          setLastPartnerActivity({ text: `${msgObj.senderName} sent a voice note`, tone: 'pink', ts: Date.now() });
          showSongNoteBanner(msgObj.senderName, 'Sent a voice note');
        } else {
          setLastPartnerActivity({ text: `${msgObj.senderName} sent a message`, tone: 'pink', ts: Date.now() });
        }
      });

      ch.on('broadcast', { event: 'reaction' }, ({ payload }) => {
        const p = payload as { emoji?: string; senderName?: string };
        if (p?.emoji) {
          setLastPartnerActivity({ text: `${p.senderName || 'Partner'} reacted ${p.emoji}`, tone: 'pink', ts: Date.now() });
          showFloatingReaction(p.emoji, p.senderName || 'Partner');
        }
      });

      ch.on('broadcast', { event: 'session_ended' }, () => {
        saveActiveDuoSessionId(null);
        setSession(null);
        resetLocalRoomState();
        setErrorMsg('Your partner ended this Duo room.');
        void teardownChannel(true);
      });

      channelRef.current = ch;
      ch.subscribe(async (status) => {
        if (channelRef.current !== ch) return;
        if (status === 'SUBSCRIBED') {
          reconnectAttemptRef.current = 0;
          if (reconnectTimerRef.current) {
            window.clearTimeout(reconnectTimerRef.current);
            reconnectTimerRef.current = null;
          }
          connectionStateRef.current = 'connected';
          setConnectionState('connected');
          await ch.track({
            userId: me.id,
            name: displayNameRef.current || 'Listener',
            isBuffering: myPresenceRef.current.isBuffering,
            isTyping: myPresenceRef.current.isTyping,
            updatedAt: Date.now(),
          });
          await ch.send({
            type: 'broadcast',
            event: 'pubkey',
            payload: {
              userId: me.id,
              displayName: displayNameRef.current || 'Listener',
              avatarUrl: me.user_metadata?.avatar_url || null,
              publicKeyJwk: pair.publicKeyJwk,
            },
          });
          // Send initial NTP ping + 1.2s follow-up sample for fast clock lock on jittery mobile net
          await ch.send({ type: 'broadcast', event: 'ping', payload: { sendAt: Date.now() } });
          if (pingBurstTimerRef.current) window.clearTimeout(pingBurstTimerRef.current);
          pingBurstTimerRef.current = window.setTimeout(() => {
            pingBurstTimerRef.current = null;
            if (channelRef.current === ch && connectionStateRef.current === 'connected') {
              void ch.send({ type: 'broadcast', event: 'ping', payload: { sendAt: Date.now() } });
            }
          }, 1200);
          // Flush any queued messages/playback/likes recorded during a brief drop
          flushPendingOnReconnect();
          // Ask partner for live current song + millisecond position (cooldown prevents jitter storms)
          if (Date.now() - lastSyncReqAtRef.current > 2500) {
            lastSyncReqAtRef.current = Date.now();
            await ch.send({ type: 'broadcast', event: 'request_sync', payload: { userId: me.id } });
          }
          // Fallback: if joining fresh and room already has a persisted track snapshot, align right away
          if (!isSameSessionReconnect && sess.current_track && sess.host_user_id !== me.id) {
            const snap = sess.playback_state || {};
            const snapTs = Number(snap.serverUpdatedAtMs || Date.now());
            const snapPlaying = Boolean(snap.isPlaying);
            const elapsed = snapPlaying ? Math.max(0, Date.now() - snapTs) : 0;
            dispatchRemoteCmd({
              kind: 'play_track',
              track: sess.current_track,
              positionMs: Math.max(0, Math.round(Number(snap.positionMs || 0) + elapsed)),
              isPlaying: snapPlaying,
            });
          } else {
            window.dispatchEvent(new CustomEvent('travel-moods-duo-sync-request'));
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          scheduleReconnect();
        }
      });
    },
    [
      dispatchRemoteCmd,
      flushPendingOnReconnect,
      recomputeE2eeKey,
      resetLocalRoomState,
      scheduleReconnect,
      showFloatingReaction,
      showSongNoteBanner,
      teardownChannel,
    ]
  );

  useEffect(() => {
    activateSessionRef.current = activateSession;
  }, [activateSession]);

  // Detect ?duo=XXXXXX URL param on boot (stores pending code cleanly)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      const rawCode = url.searchParams.get('duo');
      if (!rawCode) return;
      const clean = normalizeJoinCode(rawCode);
      if (clean.length === 6) {
        savePendingDuoCode(clean);
        setPendingCode(clean);
        url.searchParams.delete('duo');
        const nextSearch = url.searchParams.toString();
        window.history.replaceState(
          window.history.state,
          '',
          `${url.pathname}${nextSearch ? `?${nextSearch}` : ''}${url.hash}`
        );
        onOpenSheet();
      }
    } catch {
      // Ignore malformed URL
    }
  }, [onOpenSheet]);

  // Restore last active session on boot when signed in
  useEffect(() => {
    if (!user?.id) {
      if (sessionRef.current) {
        void teardownChannel(true);
        setSession(null);
        resetLocalRoomState();
      }
      return;
    }
    const storedId = readActiveDuoSessionId();
    if (!storedId || sessionRef.current) return;
    let cancelled = false;
    void fetchDuoSessionDb(storedId).then((sess) => {
      if (cancelled) return;
      if (sess && sess.status === 'active' && new Date(sess.expires_at).getTime() > Date.now()) {
        void activateSession(sess);
      } else {
        saveActiveDuoSessionId(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id, activateSession, resetLocalRoomState, teardownChannel]);

  // Immediately reconnect + flush queued events when phone/browser network recovers
  useEffect(() => {
    const onNetRestore = () => {
      const sess = sessionRef.current;
      if (!sess || !userRef.current || manualTeardownRef.current) return;
      reconnectAttemptRef.current = 0;
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (connectionStateRef.current !== 'connected' || !channelRef.current) {
        void activateSessionRef.current?.(sess);
        return;
      }
      flushPendingOnReconnect();
      void deltaSyncMessages(sess.id);
      void channelRef.current.send({ type: 'broadcast', event: 'ping', payload: { sendAt: Date.now() } });
    };
    window.addEventListener('online', onNetRestore);
    window.addEventListener('travel-moods-network-restored', onNetRestore);
    return () => {
      window.removeEventListener('online', onNetRestore);
      window.removeEventListener('travel-moods-network-restored', onNetRestore);
    };
  }, [deltaSyncMessages, flushPendingOnReconnect]);

  // Periodic NTP ping every 10s while connected & page visible (also powers live low-connectivity strip)
  useEffect(() => {
    if (connectionState !== 'connected') return;
    const timer = window.setInterval(() => {
      if (document.hidden || !channelRef.current) return;
      void channelRef.current.send({
        type: 'broadcast',
        event: 'ping',
        payload: { sendAt: Date.now() },
      });
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [connectionState]);

  // Bridge outgoing playback events from MusicPlayer -> Realtime + drift smoothing
  useEffect(() => {
    const onPlayerEvent = (e: Event) => {
      const detail = (e as CustomEvent<PlayerDuoOutgoingEvent>).detail;
      const ch = channelRef.current;
      const sess = sessionRef.current;
      const me = userRef.current;
      if (!detail || !sess || !me) return;

      if (detail.kind === 'like_toggle' && detail.track && typeof detail.liked === 'boolean') {
        if (ch && connectionStateRef.current === 'connected') {
          void ch.send({
            type: 'broadcast',
            event: 'like_sync',
            payload: {
              track: detail.track,
              liked: detail.liked,
              actorName: displayNameRef.current || 'Partner',
              updatedBy: me.id,
            },
          });
        } else {
          if (pendingLikesRef.current.size >= DUO_MAX_PENDING_LIKES) {
            const firstKey = pendingLikesRef.current.keys().next().value;
            if (firstKey) pendingLikesRef.current.delete(firstKey);
          }
          pendingLikesRef.current.set(detail.track.id, { track: detail.track, liked: detail.liked });
        }
        return;
      }

      if (detail.kind === 'buffering') {
        myPresenceRef.current.isBuffering = Boolean(detail.isBuffering);
        if (ch && connectionStateRef.current === 'connected') {
          void ch.track({
            userId: me.id,
            name: displayNameRef.current || 'Listener',
            isBuffering: myPresenceRef.current.isBuffering,
            isTyping: myPresenceRef.current.isTyping,
            updatedAt: Date.now(),
          });
        }
        return;
      }

      if (detail.kind === 'position_tick') {
        if (connectionStateRef.current !== 'connected' || isRemoteApplyingRef.current) return;
        const last = lastPlaybackStateRef.current;
        // CRITICAL: Never compare your own local clock against partner's clockOffset (causes self-seek loops!)
        if (!last || last.origin !== 'remote') return;
        const curId = detail.track?.id || activeTrackRef.current?.id || '';
        if (!last.isPlaying || !detail.isPlaying || !curId || last.trackId !== curId) return;
        if ((detail.positionMs || 0) <= 0) return;
        if (waitForPartnerRef.current && partnerPresence?.isBuffering) return;
        const estNow = Date.now() + clockOffsetMsRef.current;
        const targetMs = last.positionMs + Math.max(0, estNow - last.updatedAtMs);
        const action = computeDriftAction(detail.positionMs || 0, targetMs, rttMsRef.current);
        setDriftMs(action.deltaMs);
        if (action.kind === 'seek') {
          if (Date.now() - lastDriftSeekAtRef.current < 10_000) return;
          lastDriftSeekAtRef.current = Date.now();
          dispatchRemoteCmd({ kind: 'seek', positionMs: action.targetMs });
        } else if (action.kind === 'nudge') {
          dispatchRemoteCmd({ kind: 'rate', rate: action.rate });
        } else {
          dispatchRemoteCmd({ kind: 'rate', rate: 1 });
        }
        return;
      }

      if (isRemoteApplyingRef.current && detail.kind !== 'sync_snapshot') return;
      if (detail.kind !== 'sync_snapshot' && sess.control_mode === 'host_only' && sess.host_user_id !== me.id) return;

      const summary = toTrackSummary(detail.track || activeTrackRef.current);
      if (!summary && detail.kind === 'sync_snapshot') return;
      stateVersionRef.current += 1;
      const updatedAtMs = Date.now();
      lastRemoteUpdatedAtRef.current = updatedAtMs;
      const positionMs = Math.max(0, Math.round(detail.positionMs || 0));
      const isPlaying =
        detail.kind === 'pause' ? false : detail.kind === 'play' ? true : Boolean(detail.isPlaying);

      lastPlaybackStateRef.current = {
        isPlaying,
        positionMs,
        updatedAtMs,
        trackId: summary?.id || '',
        origin: 'local',
      };

      const pbPayload = {
        stateVersion: stateVersionRef.current,
        isPlaying,
        positionMs,
        updatedAtMs,
        updatedBy: me.id,
        actorName: displayNameRef.current || 'Partner',
        track: summary,
        forceSeek: detail.kind === 'seek' || detail.kind === 'sync_snapshot',
      };
      if (ch && connectionStateRef.current === 'connected') {
        void ch.send({ type: 'broadcast', event: 'playback', payload: pbPayload });
      } else {
        // Keep only the latest state to flush the instant Realtime reconnects
        pendingPlaybackBroadcastRef.current = pbPayload;
      }

      // Trailing-edge coalesced snapshot persist: never drops final pause/seek AND never stacks HTTP calls
      schedulePersistSnapshot(
        sess.id,
        summary,
        {
          isPlaying,
          positionMs,
          serverUpdatedAtMs: updatedAtMs,
          stateVersion: stateVersionRef.current,
          updatedBy: me.id,
        },
        detail.kind === 'track' || detail.kind === 'sync_snapshot'
      );
    };

    window.addEventListener('travel-moods-player-duo-event', onPlayerEvent);
    return () => window.removeEventListener('travel-moods-player-duo-event', onPlayerEvent);
  }, [connectionState, dispatchRemoteCmd, partnerPresence?.isBuffering, schedulePersistSnapshot]);

  // Resync latest snapshot & delta messages when returning to foreground (10s cooldown saves weak mobile data)
  useEffect(() => {
    const onVisible = () => {
      if (document.hidden || !sessionRef.current || manualTeardownRef.current) return;
      const sessId = sessionRef.current.id;
      const now = Date.now();
      if (now - lastForegroundRefreshAtRef.current >= 10_000) {
        lastForegroundRefreshAtRef.current = now;
        void fetchDuoSessionDb(sessId).then((fresh) => {
          if (!fresh || sessionRef.current?.id !== sessId) return;
          if (fresh.status === 'ended') {
            saveActiveDuoSessionId(null);
            setSession(null);
            resetLocalRoomState();
            void teardownChannel(true);
            return;
          }
          setSession(fresh);
        });
        void deltaSyncMessages(sessId);
      }
      if (connectionStateRef.current !== 'connected' || !channelRef.current) {
        reconnectAttemptRef.current = 0;
        void activateSessionRef.current?.(sessionRef.current);
      } else {
        void channelRef.current.send({ type: 'broadcast', event: 'ping', payload: { sendAt: now } });
        if (now - lastSyncReqAtRef.current > 2500) {
          lastSyncReqAtRef.current = now;
          void channelRef.current.send({ type: 'broadcast', event: 'request_sync', payload: { userId: userRef.current?.id } });
        }
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [deltaSyncMessages, resetLocalRoomState, teardownChannel]);

  useEffect(() => {
    return () => {
      if (remoteGuardTimerRef.current) window.clearTimeout(remoteGuardTimerRef.current);
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      if (noteBannerTimerRef.current) window.clearTimeout(noteBannerTimerRef.current);
      if (persistTimerRef.current) window.clearTimeout(persistTimerRef.current);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (pingBurstTimerRef.current) window.clearTimeout(pingBurstTimerRef.current);
      clearVoiceCache();
      void teardownChannel(true);
    };
  }, [clearVoiceCache, teardownChannel]);

  const startSession = useCallback(async () => {
    if (!user) {
      onRequireAuth?.('Sign in to create an End-to-End Encrypted Duo room.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    const res = await createDuoSessionDb({
      mode: 'duo',
      maxMembers: 2,
      displayName,
      avatarUrl: user.user_metadata?.avatar_url || undefined,
    });
    setBusy(false);
    if (!res.session) {
      setErrorMsg(res.error || 'Could not create Duo room');
      return;
    }
    await activateSession(res.session);
  }, [user, displayName, activateSession, onRequireAuth]);

  const joinSession = useCallback(
    async (rawCode: string) => {
      if (!user) {
        savePendingDuoCode(rawCode);
        setPendingCode(normalizeJoinCode(rawCode));
        onRequireAuth?.('Sign in to join this End-to-End Encrypted Duo room.');
        return;
      }
      setBusy(true);
      setErrorMsg(null);
      const res = await joinDuoSessionDb({
        code: rawCode,
        displayName,
        avatarUrl: user.user_metadata?.avatar_url || undefined,
      });
      setBusy(false);
      if (!res.session) {
        setErrorMsg(res.error || 'Could not join Duo room');
        return;
      }
      savePendingDuoCode(null);
      setPendingCode(null);
      await activateSession(res.session);
    },
    [user, displayName, activateSession, onRequireAuth]
  );

  const leaveSession = useCallback(async () => {
    const sess = sessionRef.current;
    const me = userRef.current;
    if (sess && me) {
      await leaveDuoSessionDb(sess.id, me.id);
      clearSessionKeyPair(sess.id, me.id);
    }
    saveActiveDuoSessionId(null);
    await teardownChannel(true);
    setSession(null);
    resetLocalRoomState();
  }, [resetLocalRoomState, teardownChannel]);

  const endSession = useCallback(async () => {
    const sess = sessionRef.current;
    const me = userRef.current;
    if (!sess || !me) return;
    if (channelRef.current) {
      await channelRef.current.send({ type: 'broadcast', event: 'session_ended', payload: {} });
    }
    await endDuoSessionDb(sess.id);
    clearSessionKeyPair(sess.id, me.id);
    saveActiveDuoSessionId(null);
    await teardownChannel(true);
    setSession(null);
    resetLocalRoomState();
  }, [resetLocalRoomState, teardownChannel]);

  const sendMessage = useCallback(
    async (rawText: string, msgType: 'chat' | 'song_note' = 'chat', trackId?: string | null) => {
      const sess = sessionRef.current;
      const me = userRef.current;
      const key = sharedKeyRef.current;
      if (!sess || !me) return { ok: false, error: 'Not in a room' };
      if (!key) return { ok: false, error: 'Waiting for your partner to join so E2EE keys exchange.' };
      const text = rawText.trim().slice(0, DUO_MAX_CHAT_CHARS);
      if (!text) return { ok: false, error: 'Type a message first.' };
      const now = Date.now();
      if (now - lastChatSentAtRef.current < DUO_CHAT_THROTTLE_MS) {
        return { ok: false, error: 'Sending too fast — wait a moment.' };
      }
      lastChatSentAtRef.current = now;

      const tempId = `temp-${now}-${Math.random().toString(36).slice(2, 7)}`;
      const createdAt = new Date(now).toISOString();
      const senderName = displayNameRef.current || 'Me';
      const resolvedTrackId = trackId || activeTrackRef.current?.id || null;

      // Optimistic bubble renders instantly even on weak 3G/4G
      const optimistic: DuoPlainMessage = {
        id: tempId,
        senderUserId: me.id,
        senderName,
        msgType,
        trackId: resolvedTrackId,
        text,
        encrypted: true,
        createdAt,
        localStatus: 'sending',
      };
      setMessages((prev) => [...prev, optimistic]);
      if (msgType === 'song_note') {
        showSongNoteBanner(senderName, text);
      }

      const { ciphertextB64, ivB64 } = await encryptDuoPayload(key, text);
      const item: PendingOutgoingMessage = {
        tempId,
        sessionId: sess.id,
        senderUserId: me.id,
        senderName,
        msgType,
        trackId: resolvedTrackId,
        text,
        ciphertextB64,
        ivB64,
        createdAt,
      };
      void submitPendingMessage(item);
      return { ok: true };
    },
    [showSongNoteBanner, submitPendingMessage]
  );

  const retryMessage = useCallback(
    async (msgId: string): Promise<{ ok: boolean; error?: string }> => {
      const item = pendingOutgoingMsgsRef.current.get(msgId);
      if (!item) return { ok: false, error: 'Nothing to retry.' };
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, localStatus: 'sending' } : m))
      );
      return submitPendingMessage(item);
    },
    [submitPendingMessage]
  );

  const sendTyping = useCallback((isTyping: boolean) => {
    const ch = channelRef.current;
    const me = userRef.current;
    if (!ch || !me || connectionStateRef.current !== 'connected') return;
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    const now = Date.now();
    const shouldTrack = isTyping
      ? !myPresenceRef.current.isTyping || now - lastTypingTrackAtRef.current >= 1500
      : myPresenceRef.current.isTyping;
    myPresenceRef.current.isTyping = isTyping;
    if (shouldTrack) {
      lastTypingTrackAtRef.current = now;
      void ch.track({
        userId: me.id,
        name: displayNameRef.current || 'Listener',
        isBuffering: myPresenceRef.current.isBuffering,
        isTyping,
        updatedAt: now,
      });
    }
    if (isTyping) {
      typingTimerRef.current = window.setTimeout(() => {
        myPresenceRef.current.isTyping = false;
        if (channelRef.current && connectionStateRef.current === 'connected') {
          void channelRef.current.track({
            userId: me.id,
            name: displayNameRef.current || 'Listener',
            isBuffering: myPresenceRef.current.isBuffering,
            isTyping: false,
            updatedAt: Date.now(),
          });
        }
      }, 2800);
    }
  }, []);

  const sendReaction = useCallback(
    async (emoji: string) => {
      const now = Date.now();
      if (now - lastReactionSentAtRef.current < DUO_REACTION_THROTTLE_MS) return;
      lastReactionSentAtRef.current = now;
      showFloatingReaction(emoji, displayNameRef.current || 'Me');
      if (channelRef.current && connectionStateRef.current === 'connected') {
        await channelRef.current.send({
          type: 'broadcast',
          event: 'reaction',
          payload: { emoji, senderName: displayNameRef.current || 'Partner' },
        });
      }
    },
    [showFloatingReaction]
  );

  const replayLast15s = useCallback(() => {
    const last = lastPlaybackStateRef.current;
    const estNow = Date.now() + clockOffsetMsRef.current;
    const keepPlaying = last ? last.isPlaying : true;
    const baseMs = last
      ? last.positionMs + (last.isPlaying ? Math.max(0, estNow - last.updatedAtMs) : 0)
      : 15_000;
    const targetMs = Math.max(0, Math.round(baseMs - 15_000));
    dispatchRemoteCmd({ kind: 'seek', positionMs: targetMs });
    if (sessionRef.current && userRef.current) {
      stateVersionRef.current += 1;
      const payload = {
        stateVersion: stateVersionRef.current,
        isPlaying: keepPlaying,
        positionMs: targetMs,
        updatedAtMs: Date.now(),
        updatedBy: userRef.current.id,
        actorName: displayNameRef.current || 'Partner',
        track: toTrackSummary(activeTrackRef.current),
        forceSeek: true,
      };
      if (channelRef.current && connectionStateRef.current === 'connected') {
        void channelRef.current.send({ type: 'broadcast', event: 'playback', payload });
      } else {
        pendingPlaybackBroadcastRef.current = payload;
      }
    }
  }, [dispatchRemoteCmd]);

  const setControlMode = useCallback(async (mode: DuoControlMode) => {
    const sess = sessionRef.current;
    if (!sess) return;
    const ok = await updateDuoControlModeDb(sess.id, mode);
    if (ok) setSession((prev) => (prev ? { ...prev, control_mode: mode } : prev));
  }, []);

  const regenerateCode = useCallback(async () => {
    const sess = sessionRef.current;
    if (!sess) return;
    const res = await regenerateDuoCodeDb(sess.id);
    if (res.session) setSession(res.session);
    else if (res.error) setErrorMsg(res.error);
  }, []);

  const sendVoiceNote = useCallback(
    async (rawBlob: Blob, mime: string, durationMs: number): Promise<{ ok: boolean; error?: string }> => {
      const sess = sessionRef.current;
      const me = userRef.current;
      const key = sharedKeyRef.current;
      if (!sess || !me) return { ok: false, error: 'Not in a room' };
      if (!key) return { ok: false, error: 'Waiting for partner key before sending voice notes.' };
      if (!rawBlob || rawBlob.size < 200) return { ok: false, error: 'Recording too short.' };
      if (rawBlob.size > 480 * 1024) return { ok: false, error: 'Voice clip too large (max 12s).' };

      const clipId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const rawBuf = await rawBlob.arrayBuffer();
      const { ciphertextBytes, ivB64: voiceIvB64 } = await encryptDuoBytes(key, rawBuf);
      const uploaded = await uploadEncryptedVoiceBlobDb(sess.id, clipId, ciphertextBytes);
      if (!uploaded.path) return { ok: false, error: uploaded.error || 'Voice upload failed' };

      const clampedDur = Math.min(DUO_MAX_VOICE_MS, Math.max(500, Math.round(durationMs)));
      const metaJson = JSON.stringify({
        kind: 'voice',
        path: uploaded.path,
        iv: voiceIvB64,
        mime: mime || 'audio/webm',
        durationMs: clampedDur,
      });
      const { ciphertextB64, ivB64 } = await encryptDuoPayload(key, metaJson);
      const inserted = await insertDuoCipherMessageDb({
        sessionId: sess.id,
        senderUserId: me.id,
        senderName: displayNameRef.current || 'Me',
        msgType: 'voice',
        trackId: activeTrackRef.current?.id || null,
        ciphertextB64,
        ivB64,
      });
      if (!inserted.row) return { ok: false, error: inserted.error || 'Voice message save failed' };

      // Cache sender's own decrypted blob URL (LRU capped at 25 blobs) for instant replay
      const localUrl = URL.createObjectURL(rawBlob);
      cacheVoiceUrl(inserted.row.id, localUrl);

      rawCipherMsgsRef.current = [...rawCipherMsgsRef.current, inserted.row];
      const msgObj: DuoPlainMessage = {
        id: inserted.row.id,
        senderUserId: me.id,
        senderName: displayNameRef.current || 'Me',
        msgType: 'voice',
        trackId: inserted.row.track_id,
        text: 'Voice note',
        encrypted: true,
        createdAt: inserted.row.created_at,
        voicePath: uploaded.path,
        voiceIvB64,
        voiceMime: mime || 'audio/webm',
        voiceDurationMs: clampedDur,
      };
      setMessages((prev) => [...prev, msgObj]);
      if (channelRef.current && connectionStateRef.current === 'connected') {
        await channelRef.current.send({ type: 'broadcast', event: 'chat', payload: inserted.row });
      }
      return { ok: true };
    },
    [cacheVoiceUrl]
  );

  const loadVoiceBlobUrl = useCallback(async (msg: DuoPlainMessage): Promise<string | null> => {
    const cached = voiceUrlCacheRef.current.get(msg.id);
    if (cached) return cached;
    const inFlight = voiceInFlightRef.current.get(msg.id);
    if (inFlight) return inFlight;
    const key = sharedKeyRef.current;
    if (!key || !msg.voicePath || !msg.voiceIvB64) return null;
    const task = (async () => {
      try {
        const encBytes = await downloadEncryptedVoiceBlobDb(msg.voicePath!);
        if (!encBytes) return null;
        const plainBuf = await decryptDuoBytes(key, encBytes, msg.voiceIvB64!);
        if (!plainBuf) return null;
        const blob = new Blob([plainBuf], { type: msg.voiceMime || 'audio/webm' });
        const url = URL.createObjectURL(blob);
        cacheVoiceUrl(msg.id, url);
        return url;
      } finally {
        voiceInFlightRef.current.delete(msg.id);
      }
    })();
    voiceInFlightRef.current.set(msg.id, task);
    return task;
  }, [cacheVoiceUrl]);

  const reportMessage = useCallback(
    async (msg: DuoPlainMessage, reason: string) => {
      const sess = sessionRef.current;
      const me = userRef.current;
      if (!sess || !me) return { ok: false, error: 'Not in a room' };
      const idx = messages.findIndex((m) => m.id === msg.id);
      const start = Math.max(0, idx - 5);
      const context = messages.slice(start, Math.max(idx, start)).map((m) => ({
        senderName: m.senderName,
        text: m.text,
        createdAt: m.createdAt,
      }));
      return submitDuoReportDb({
        sessionId: sess.id,
        reporterUserId: me.id,
        reportedUserId: msg.senderUserId,
        reason,
        reportedMessageText: msg.text,
        contextMessages: context,
      });
    },
    [messages]
  );

  const partnerMember = members.find((m) => user && m.user_id !== user.id) || null;
  const isHost = Boolean(session && user && session.host_user_id === user.id);

  return {
    session,
    members,
    partnerMember,
    isHost,
    messages,
    partnerPresence,
    connectionState,
    safetyCode,
    e2eeReady,
    busy,
    errorMsg,
    unreadCount,
    reactions,
    activeNoteBanner,
    pendingCode,
    driftMs,
    rttMs,
    lastPartnerActivity,
    pendingSendCount,
    waitForPartner,
    setWaitForPartner,
    setErrorMsg,
    dismissNoteBanner: () => setActiveNoteBanner(null),
    startSession,
    joinSession,
    leaveSession,
    endSession,
    sendMessage,
    retryMessage,
    sendVoiceNote,
    loadVoiceBlobUrl,
    sendTyping,
    sendReaction,
    replayLast15s,
    setControlMode,
    regenerateCode,
    reportMessage,
  };
}
