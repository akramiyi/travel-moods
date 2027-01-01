import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Flag,
  Heart,
  Lock,
  MessageCircle,
  Mic,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Square,
  Users,
  X,
} from 'lucide-react';
import type { Track } from '../types';
import { triggerHaptic } from '../utils/haptics';
import {
  DUO_MAX_CHAT_CHARS,
  DUO_MAX_VOICE_MS,
  buildDuoShareUrl,
  normalizeJoinCode,
  type DuoControlMode,
  type DuoMember,
  type DuoPlainMessage,
  type DuoPresenceState,
  type DuoSession,
} from '../utils/duoService';

interface DuoSheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUserId?: string;
  myDisplayName?: string;
  activeTrack?: Track;
  session: DuoSession | null;
  partnerMember: DuoMember | null;
  isHost: boolean;
  messages: DuoPlainMessage[];
  partnerPresence: DuoPresenceState | null;
  connectionState: 'idle' | 'connecting' | 'connected' | 'reconnecting';
  safetyCode: { digits: string; emojis: string } | null;
  e2eeReady: boolean;
  busy: boolean;
  errorMsg: string | null;
  pendingCode: string | null;
  driftMs: number;
  waitForPartner: boolean;
  onToggleWaitForPartner: (next: boolean) => void;
  onClearError: () => void;
  onStartSession: () => Promise<void>;
  onJoinSession: (code: string) => Promise<void>;
  onLeaveSession: () => Promise<void>;
  onEndSession: () => Promise<void>;
  onSendMessage: (
    text: string,
    msgType?: 'chat' | 'song_note',
    trackId?: string | null
  ) => Promise<{ ok: boolean; error?: string }>;
  onRetryMessage?: (msgId: string) => Promise<{ ok: boolean; error?: string }>;
  onSendVoiceNote: (
    blob: Blob,
    mime: string,
    durationMs: number
  ) => Promise<{ ok: boolean; error?: string }>;
  onLoadVoiceUrl: (msg: DuoPlainMessage) => Promise<string | null>;
  onTyping: (typing: boolean) => void;
  onSendReaction: (emoji: string) => Promise<void>;
  onReplay15s: () => void;
  onSetControlMode: (mode: DuoControlMode) => Promise<void>;
  onRegenerateCode: () => Promise<void>;
  onReportMessage: (
    msg: DuoPlainMessage,
    reason: string
  ) => Promise<{ ok: boolean; error?: string }>;
}

const QUICK_REACTIONS = ['❤️', '🔥', '🥺', '🎵', '😍'];

export const DuoSheetModal: React.FC<DuoSheetModalProps> = ({
  isOpen,
  onClose,
  currentUserId,
  myDisplayName,
  activeTrack,
  session,
  partnerMember,
  isHost,
  messages,
  partnerPresence,
  connectionState,
  safetyCode,
  e2eeReady,
  busy,
  errorMsg,
  pendingCode,
  driftMs,
  waitForPartner,
  onToggleWaitForPartner,
  onClearError,
  onStartSession,
  onJoinSession,
  onLeaveSession,
  onEndSession,
  onSendMessage,
  onRetryMessage,
  onSendVoiceNote,
  onLoadVoiceUrl,
  onTyping,
  onSendReaction,
  onReplay15s,
  onSetControlMode,
  onRegenerateCode,
  onReportMessage,
}) => {
  const [tab, setTab] = useState<'chat' | 'sync' | 'security'>('chat');
  const [codeInput, setCodeInput] = useState(pendingCode || '');
  const [chatInput, setChatInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [copiedState, setCopiedState] = useState<'code' | 'link' | null>(null);
  const [reportingMsg, setReportingMsg] = useState<DuoPlainMessage | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportStatus, setReportStatus] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recElapsedMs, setRecElapsedMs] = useState(0);
  const [voiceSending, setVoiceSending] = useState(false);
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [voiceLoadingId, setVoiceLoadingId] = useState<string | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const recStreamRef = useRef<MediaStream | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recStartRef = useRef<number>(0);
  const recTickRef = useRef<number | null>(null);
  const recCancelledRef = useRef<boolean>(false);
  const voiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  const setMusicDuck = (duck: boolean) => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('travel-moods-duo-audio-duck', { detail: { duck } }));
    }
  };

  const cleanupRecorder = () => {
    if (recTickRef.current) {
      window.clearInterval(recTickRef.current);
      recTickRef.current = null;
    }
    recStreamRef.current?.getTracks().forEach((t) => t.stop());
    recStreamRef.current = null;
    mediaRecRef.current = null;
    setIsRecording(false);
    setRecElapsedMs(0);
    setMusicDuck(false);
  };

  useEffect(() => {
    return () => {
      recCancelledRef.current = true;
      if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
        try { mediaRecRef.current.stop(); } catch { /* ignore */ }
      }
      cleanupRecorder();
      if (voiceAudioRef.current) {
        voiceAudioRef.current.pause();
        voiceAudioRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (pendingCode && !codeInput) setCodeInput(pendingCode);
  }, [pendingCode, codeInput]);

  useEffect(() => {
    if (isOpen && tab === 'chat') {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [isOpen, tab, messages.length]);

  if (!isOpen) return null;

  const shareUrl = session ? buildDuoShareUrl(session.join_code) : '';
  const shownError = localError || errorMsg;

  const copyText = async (val: string, kind: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedState(kind);
      window.setTimeout(() => setCopiedState(null), 1800);
      triggerHaptic('light');
    } catch {
      setLocalError('Copy failed — long press code to copy.');
    }
  };

  const shareWhatsApp = () => {
    if (!session) return;
    const text = `Come listen together on Travel Moods (E2EE Duo Room) 🎧\nCode: ${session.join_code}\n${shareUrl}`;
    if (navigator.share) {
      void navigator.share({ title: 'Travel Moods Duo', text, url: shareUrl }).catch(() => {});
      return;
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const trimmed = chatInput.trim();
    if (!trimmed) return;
    const res = await onSendMessage(trimmed, 'chat');
    if (res.ok) {
      setChatInput('');
      onTyping(false);
    } else if (res.error) {
      setLocalError(res.error);
    }
  };

  const handleNoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const trimmed = noteInput.trim();
    if (!trimmed) return;
    const res = await onSendMessage(trimmed, 'song_note', activeTrack?.id || null);
    if (res.ok) {
      setNoteInput('');
      setTab('chat');
    } else if (res.error) {
      setLocalError(res.error);
    }
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportingMsg) return;
    setReportStatus(null);
    const res = await onReportMessage(reportingMsg, reportReason);
    if (res.ok) {
      setReportStatus('Report submitted for admin review.');
      window.setTimeout(() => {
        setReportingMsg(null);
        setReportReason('');
        setReportStatus(null);
      }, 1500);
    } else {
      setReportStatus(res.error || 'Could not submit report');
    }
  };

  const startVoiceRecording = async () => {
    if (!e2eeReady || isRecording || voiceSending) return;
    setLocalError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setLocalError('Voice recording is not supported on this device/browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
      const chosenMime = preferredTypes.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
      const recorder = new MediaRecorder(
        stream,
        chosenMime ? { mimeType: chosenMime, audioBitsPerSecond: 16_000 } : { audioBitsPerSecond: 16_000 }
      );
      recStreamRef.current = stream;
      mediaRecRef.current = recorder;
      recChunksRef.current = [];
      recCancelledRef.current = false;
      recStartRef.current = Date.now();
      setIsRecording(true);
      setRecElapsedMs(0);
      setMusicDuck(true);
      triggerHaptic('light');

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        const wasCancelled = recCancelledRef.current;
        const elapsed = Date.now() - recStartRef.current;
        const blobType = recorder.mimeType || chosenMime || 'audio/webm';
        const blob = new Blob(recChunksRef.current, { type: blobType });
        cleanupRecorder();
        if (wasCancelled || blob.size < 200) return;
        setVoiceSending(true);
        const res = await onSendVoiceNote(blob, blobType, elapsed);
        setVoiceSending(false);
        if (!res.ok && res.error) setLocalError(res.error);
      };

      recorder.start(250);
      recTickRef.current = window.setInterval(() => {
        const elapsed = Date.now() - recStartRef.current;
        setRecElapsedMs(Math.min(DUO_MAX_VOICE_MS, elapsed));
        if (elapsed >= DUO_MAX_VOICE_MS && mediaRecRef.current?.state === 'recording') {
          mediaRecRef.current.stop();
        }
      }, 150);
    } catch {
      cleanupRecorder();
      setLocalError('Microphone permission denied — allow mic access to send voice notes.');
    }
  };

  const stopVoiceRecording = (cancel = false) => {
    recCancelledRef.current = cancel;
    if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
      mediaRecRef.current.stop();
    } else {
      cleanupRecorder();
    }
  };

  const togglePlayVoice = async (msg: DuoPlainMessage) => {
    if (playingVoiceId === msg.id && voiceAudioRef.current) {
      voiceAudioRef.current.pause();
      setPlayingVoiceId(null);
      setMusicDuck(false);
      return;
    }
    if (voiceAudioRef.current) {
      voiceAudioRef.current.pause();
      voiceAudioRef.current = null;
      setPlayingVoiceId(null);
    }
    setVoiceLoadingId(msg.id);
    const url = await onLoadVoiceUrl(msg);
    setVoiceLoadingId(null);
    if (!url) {
      setLocalError('Could not decrypt or download voice note (expired after 24h?).');
      return;
    }
    const audio = new Audio(url);
    voiceAudioRef.current = audio;
    setPlayingVoiceId(msg.id);
    setMusicDuck(true);
    audio.onended = () => {
      setPlayingVoiceId(null);
      setMusicDuck(false);
    };
    audio.onerror = () => {
      setPlayingVoiceId(null);
      setMusicDuck(false);
    };
    audio.play().catch(() => {
      setPlayingVoiceId(null);
      setMusicDuck(false);
    });
  };

  const partnerStatusLabel = partnerPresence
    ? partnerPresence.isTyping
      ? 'typing…'
      : partnerPresence.isBuffering
        ? 'Buffering…'
        : partnerPresence.isCallPaused
          ? 'Paused (call)'
          : 'Online • Listening'
    : partnerMember
      ? 'Away'
      : 'Waiting to join…';

  return (
    <div
      data-no-sheet-drag
      data-tm-duo-backdrop="true"
      onClick={onClose}
      className="fixed inset-0 z-[225] bg-black/70 flex flex-col justify-end md:justify-center items-center animate-tm-backdrop-fade"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Boyfriend Girlfriend Duo Listen Together"
        onClick={(e) => e.stopPropagation()}
        className="w-full md:max-w-lg max-h-[88dvh] md:max-h-[82vh] bg-[#141414] border-t md:border border-white/10 rounded-t-2xl md:rounded-2xl shadow-2xl text-white flex flex-col overflow-hidden"
      >
        {/* Top Handle + Header */}
        <div className="px-4 pt-2.5 pb-3 border-b border-white/[0.08] shrink-0 bg-gradient-to-r from-[#261421] via-[#181818] to-[#13221a]">
          <div className="md:hidden w-9 h-1 rounded-full bg-white/25 mx-auto mb-2.5" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-[#ff4d8d]/20 border border-[#ff4d8d]/40 flex items-center justify-center shrink-0">
                <Heart className="w-4 h-4 text-[#ff6ea0] fill-[#ff6ea0]" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <h2 className="text-[15px] font-bold truncate">
                    {session && partnerMember?.display_name
                      ? `${myDisplayName || 'You'} ♥ ${partnerMember.display_name}`
                      : session
                        ? `${myDisplayName || 'You'} • Duo Room`
                        : 'Boyfriend ⇅ Girlfriend'}
                  </h2>
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#1ed760]/15 text-[#1ed760] text-[10px] font-bold shrink-0">
                    <Lock className="w-2.5 h-2.5" />
                    E2EE
                  </span>
                </div>
                <p className="text-[11px] text-[#b3b3b3] truncate">
                  {session
                    ? `${partnerMember?.display_name || 'Partner'} • ${partnerStatusLabel}`
                    : 'Real-time synced music & E2EE chat (max 2)'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Duo sheet"
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Error Alert */}
        {shownError && (
          <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-rose-950/70 border border-rose-500/40 text-xs text-rose-100 flex items-center justify-between gap-2 shrink-0">
            <span>{shownError}</span>
            <button
              type="button"
              onClick={() => {
                setLocalError(null);
                onClearError();
              }}
              className="text-rose-200 hover:text-white cursor-pointer"
              aria-label="Dismiss error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Body */}
        {!session ? (
          <div className="p-4 pb-[max(1.25rem,var(--tm-safe-bottom))] overflow-y-auto space-y-4">
            <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-3.5 text-xs text-[#d4d4d4] space-y-1.5 leading-relaxed">
              <p className="font-semibold text-white flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#1ed760]" />
                True End-to-End Encrypted (ECDH P-256 + AES-GCM-256)
              </p>
              <p className="text-[#b3b3b3]">
                Keys stay only on you &amp; your partner&apos;s phones. Travel Moods admins &amp; servers cannot read your chats. Messages &amp; voice notes auto-delete after 24 hours.
              </p>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => void onStartSession()}
              className="w-full py-3 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] active:scale-[0.99] text-black text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition"
            >
              <Sparkles className="w-4 h-4" />
              <span>{busy ? 'Creating Room…' : 'Create Duo Room (6-Char Code)'}</span>
            </button>

            <div className="rounded-xl bg-[#1c1c1c] border border-white/[0.08] p-3.5 space-y-2.5">
              <label htmlFor="duo-join-code" className="block text-xs font-bold text-white">
                Join Partner&apos;s Room
              </label>
              <div className="flex gap-2">
                <input
                  id="duo-join-code"
                  type="text"
                  maxLength={6}
                  value={codeInput}
                  onChange={(e) => setCodeInput(normalizeJoinCode(e.target.value))}
                  placeholder="EX: AB7K2M"
                  className="flex-1 px-3 py-2.5 rounded-xl bg-black/50 border border-white/15 focus:border-[#ff6ea0] outline-none text-sm font-mono tracking-[0.22em] uppercase text-white placeholder:tracking-normal placeholder:text-white/35"
                />
                <button
                  type="button"
                  disabled={busy || codeInput.length !== 6}
                  onClick={() => void onJoinSession(codeInput)}
                  className="px-4 py-2.5 rounded-xl bg-[#ff4d8d] hover:bg-[#ff619b] text-white text-xs font-bold cursor-pointer disabled:opacity-45 shrink-0"
                >
                  Join
                </button>
              </div>
            </div>

            {/* Future Roadmap Preview (schema ready!) */}
            <div className="rounded-xl border border-dashed border-white/15 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-[#a3a3a3]">
              <span className="inline-flex items-center gap-2">
                <Users className="w-4 h-4 text-white/55" />
                Friends / Group Mode (up to 10)
              </span>
              <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-bold uppercase text-white/75">
                Phase 2
              </span>
            </div>
          </div>
        ) : (
          <>
            {/* Invite Code Strip */}
            <div className="px-4 py-2.5 bg-black/35 border-b border-white/[0.07] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[10px] uppercase tracking-wider text-[#b3b3b3] font-semibold">
                  Code
                </span>
                <span className="text-sm font-mono font-extrabold tracking-[0.2em] text-white">
                  {session.join_code}
                </span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ${
                    connectionState === 'connected'
                      ? 'bg-[#1ed760]/15 text-[#1ed760]'
                      : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  {connectionState === 'connected'
                    ? 'Live'
                    : connectionState === 'reconnecting'
                      ? 'Reconnecting…'
                      : 'Connecting…'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void copyText(session.join_code, 'code')}
                  className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedState === 'code' ? <Check className="w-3 h-3 text-[#1ed760]" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedState === 'code' ? 'Copied' : 'Code'}</span>
                </button>
                <button
                  type="button"
                  onClick={shareWhatsApp}
                  className="px-2.5 py-1 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] text-black text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Share2 className="w-3 h-3" />
                  <span>Invite</span>
                </button>
              </div>
            </div>

            {/* Tabs */}
            <div className="px-4 pt-2 pb-1 flex items-center gap-1.5 border-b border-white/[0.06] shrink-0">
              {(
                [
                  { id: 'chat', label: 'Chat', Icon: MessageCircle },
                  { id: 'sync', label: 'Sync & Notes', Icon: RefreshCw },
                  { id: 'security', label: 'Security', Icon: ShieldCheck },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    tab === id
                      ? 'bg-white text-black'
                      : 'bg-white/[0.06] text-[#c7c7c7] hover:bg-white/[0.12]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {tab === 'chat' && (
              <div className="flex-1 min-h-0 flex flex-col">
                <div className="px-4 py-1.5 text-[11px] text-[#a3a3a3] bg-[#181818] border-b border-white/[0.05] flex items-center justify-between gap-2 shrink-0">
                  <span className="truncate">
                    {e2eeReady
                      ? 'End-to-End Encrypted • Auto-deletes in 24h'
                      : 'Share the code — E2EE activates once partner joins'}
                  </span>
                  {e2eeReady && safetyCode && (
                    <span className="shrink-0 font-mono text-[10px] text-[#1ed760]">{safetyCode.emojis}</span>
                  )}
                </div>

                {/* Messages */}
                <div className="flex-1 min-h-[190px] overflow-y-auto px-4 py-3 space-y-2.5">
                  {messages.length === 0 ? (
                    <div className="py-10 text-center space-y-1.5">
                      <p className="text-sm font-semibold text-white/85">Say hi to your partner</p>
                      <p className="text-xs text-[#a3a3a3]">
                        Send encrypted chats, song dedication notes, or tap a reaction below.
                      </p>
                    </div>
                  ) : (
                    messages.map((m) => {
                      const isMine = m.senderUserId === currentUserId;
                      return (
                        <div
                          key={m.id}
                          className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                        >
                          <div
                            className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-[13px] leading-snug break-words ${
                              m.msgType === 'song_note'
                                ? 'bg-gradient-to-r from-[#ff4d8d]/25 to-purple-500/25 border border-pink-400/40 text-white'
                                : isMine
                                  ? 'bg-[#1ed760] text-black font-medium rounded-br-sm'
                                  : 'bg-[#262626] text-white rounded-bl-sm'
                            }`}
                          >
                            {m.msgType === 'song_note' && (
                              <span className="block text-[10px] font-bold uppercase tracking-wider text-[#ff8ab4] mb-0.5">
                                Song Note
                              </span>
                            )}
                            {m.msgType === 'voice' ? (
                              <button
                                type="button"
                                onClick={() => void togglePlayVoice(m)}
                                className="flex items-center gap-2.5 min-w-[148px] cursor-pointer text-left"
                              >
                                <span
                                  className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                                    isMine ? 'bg-black/20 text-black' : 'bg-[#1ed760] text-black'
                                  }`}
                                >
                                  {playingVoiceId === m.id ? (
                                    <Pause className="w-3.5 h-3.5 fill-current" />
                                  ) : (
                                    <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                                  )}
                                </span>
                                <span className="flex-1 min-w-0">
                                  <span className="block text-[12px] font-bold leading-tight">
                                    {voiceLoadingId === m.id
                                      ? 'Decrypting…'
                                      : playingVoiceId === m.id
                                        ? 'Playing…'
                                        : 'Voice Note'}
                                  </span>
                                  <span className="block text-[10px] opacity-75 font-mono">
                                    {`${Math.max(1, Math.round((m.voiceDurationMs || 1000) / 1000))}s • E2EE`}
                                  </span>
                                </span>
                              </button>
                            ) : (
                              <span>{m.text}</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 px-1 text-[10px] text-white/45">
                            <span>{m.senderName}</span>
                            {isMine && m.localStatus === 'sending' && (
                              <span className="text-amber-300/85">Sending…</span>
                            )}
                            {isMine && m.localStatus === 'failed' && onRetryMessage && (
                              <button
                                type="button"
                                onClick={() => void onRetryMessage(m.id)}
                                className="text-rose-300 hover:text-rose-200 underline cursor-pointer"
                              >
                                Queued • Retry
                              </button>
                            )}
                            {!isMine && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReportingMsg(m);
                                  setReportReason('');
                                  setReportStatus(null);
                                }}
                                className="inline-flex items-center gap-0.5 text-white/45 hover:text-rose-300 cursor-pointer"
                                title="Report message"
                              >
                                <Flag className="w-2.5 h-2.5" />
                                <span>Report</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={listEndRef} />
                </div>

                {/* Quick Reactions */}
                <div className="px-4 py-1.5 flex items-center justify-between gap-1 border-t border-white/[0.06] shrink-0">
                  <div className="flex items-center gap-1.5">
                    {QUICK_REACTIONS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => void onSendReaction(emoji)}
                        className="w-8 h-8 rounded-full bg-white/[0.07] hover:bg-white/[0.15] active:scale-90 text-base flex items-center justify-center cursor-pointer transition"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={!e2eeReady || voiceSending}
                    onClick={() => (isRecording ? stopVoiceRecording(false) : void startVoiceRecording())}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer disabled:opacity-45 transition ${
                      isRecording
                        ? 'bg-rose-600 text-white animate-pulse'
                        : 'bg-white/[0.08] hover:bg-white/[0.16] text-white'
                    }`}
                    title="Record encrypted voice note (up to 12s)"
                  >
                    {isRecording ? <Square className="w-3 h-3 fill-current" /> : <Mic className="w-3 h-3" />}
                    <span>
                      {voiceSending
                        ? 'Sending…'
                        : isRecording
                          ? `${Math.floor(recElapsedMs / 1000)}s / 12s`
                          : 'Voice'}
                    </span>
                  </button>
                </div>

                {/* Composer */}
                <form
                  onSubmit={handleChatSubmit}
                  className="px-3 pt-2 pb-[max(0.75rem,var(--tm-safe-bottom))] border-t border-white/[0.08] flex items-center gap-2 shrink-0 bg-[#121212]"
                >
                  {isRecording ? (
                    <>
                      <div className="flex-1 px-3.5 py-2 rounded-full bg-rose-950/60 border border-rose-500/40 text-xs font-semibold text-rose-200 flex items-center justify-between">
                        <span>Recording encrypted voice…</span>
                        <span className="font-mono">{Math.floor(recElapsedMs / 1000)}s</span>
                      </div>
                      <button
                        type="button"
                        aria-label="Cancel voice recording"
                        onClick={() => stopVoiceRecording(true)}
                        className="w-9 h-9 rounded-full bg-white/15 text-white flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="Send voice note"
                        onClick={() => stopVoiceRecording(false)}
                        className="w-9 h-9 rounded-full bg-[#1ed760] text-black flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <Send className="w-4 h-4" />
                      </button>
                    </>
                  ) : (
                    <>
                      <input
                        type="text"
                        maxLength={DUO_MAX_CHAT_CHARS}
                        disabled={!e2eeReady}
                        value={chatInput}
                        onChange={(e) => {
                          setChatInput(e.target.value);
                          onTyping(Boolean(e.target.value.trim()));
                        }}
                        placeholder={
                          e2eeReady ? 'Message (E2EE)…' : 'Waiting for partner to join…'
                        }
                        className="flex-1 px-3.5 py-2 rounded-full bg-[#242424] text-sm text-white placeholder:text-white/40 outline-none focus:ring-1 focus:ring-[#1ed760] disabled:opacity-50"
                      />
                      <button
                        type="submit"
                        disabled={!e2eeReady || !chatInput.trim()}
                        aria-label="Send message"
                        className="w-9 h-9 rounded-full bg-[#1ed760] text-black flex items-center justify-center cursor-pointer disabled:opacity-40 shrink-0"
                      >
                        <Send className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </form>
              </div>
            )}

            {tab === 'sync' && (
              <div className="p-4 pb-[max(1.25rem,var(--tm-safe-bottom))] overflow-y-auto space-y-4">
                <div className="rounded-xl bg-[#1e1e1e] p-3.5 space-y-2 border border-white/[0.07]">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#b3b3b3] font-semibold">Playback Sync</span>
                    <span
                      className={`font-mono font-bold ${
                        Math.abs(driftMs) <= 150 ? 'text-[#1ed760]' : 'text-amber-300'
                      }`}
                    >
                      {Math.abs(driftMs) <= 80 ? 'In sync' : `${driftMs > 0 ? '+' : ''}${driftMs}ms`}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-white truncate">
                    {activeTrack && activeTrack.id !== 'placeholder'
                      ? `${activeTrack.title} — ${activeTrack.artist}`
                      : session.current_track?.title || 'No song playing yet'}
                  </p>
                  <button
                    type="button"
                    onClick={onReplay15s}
                    className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Replay last 15s together</span>
                  </button>
                </div>

                {/* Song Note / Dedication */}
                <form onSubmit={handleNoteSubmit} className="rounded-xl bg-[#1e1e1e] p-3.5 space-y-2.5 border border-white/[0.07]">
                  <p className="text-xs font-bold text-white">
                    Send Song Note (&ldquo;Baad me tu bajana&rdquo;)
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      maxLength={200}
                      disabled={!e2eeReady}
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      placeholder="Iska chorus sunna..."
                      className="flex-1 px-3 py-2 rounded-xl bg-black/45 border border-white/15 text-xs text-white outline-none focus:border-[#ff6ea0] disabled:opacity-50"
                    />
                    <button
                      type="submit"
                      disabled={!e2eeReady || !noteInput.trim()}
                      className="px-3.5 py-2 rounded-xl bg-[#ff4d8d] text-white text-xs font-bold cursor-pointer disabled:opacity-45 shrink-0"
                    >
                      Send
                    </button>
                  </div>
                </form>

                {/* Sync Toggles */}
                <div className="rounded-xl bg-[#1e1e1e] divide-y divide-white/[0.07] border border-white/[0.07]">
                  <div className="px-3.5 py-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-white">Wait if partner is buffering</p>
                      <p className="text-[11px] text-[#a3a3a3]">Avoid jumping ahead on slow mobile net</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleWaitForPartner(!waitForPartner)}
                      className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                        waitForPartner ? 'bg-[#1ed760] text-black' : 'bg-white/10 text-white'
                      }`}
                    >
                      {waitForPartner ? 'ON' : 'OFF'}
                    </button>
                  </div>
                  <div className="px-3.5 py-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-white">Playback Controls</p>
                      <p className="text-[11px] text-[#a3a3a3]">
                        {session.control_mode === 'everyone'
                          ? 'Both Boyfriend & Girlfriend have full control'
                          : 'Only host can change playback'}
                      </p>
                    </div>
                    {isHost ? (
                      <button
                        type="button"
                        onClick={() =>
                          void onSetControlMode(
                            session.control_mode === 'everyone' ? 'host_only' : 'everyone'
                          )
                        }
                        className="px-3 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-bold cursor-pointer shrink-0"
                      >
                        {session.control_mode === 'everyone' ? 'Everyone' : 'Host Only'}
                      </button>
                    ) : (
                      <span className="text-[11px] text-[#b3b3b3] font-semibold">
                        {session.control_mode === 'everyone' ? 'Everyone' : 'Host Only'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}

            {tab === 'security' && (
              <div className="p-4 pb-[max(1.25rem,var(--tm-safe-bottom))] overflow-y-auto space-y-4">
                <div className="rounded-xl bg-[#11241a] border border-[#1ed760]/35 p-4 text-center space-y-2">
                  <Lock className="w-6 h-6 text-[#1ed760] mx-auto" />
                  <p className="text-sm font-bold text-white">End-to-End Encrypted Session</p>
                  {safetyCode ? (
                    <>
                      <p className="text-2xl tracking-[0.25em] py-1">{safetyCode.emojis}</p>
                      <p className="text-base font-mono font-bold tracking-[0.2em] text-[#1ed760]">
                        {safetyCode.digits}
                      </p>
                      <p className="text-[11px] text-[#c7c7c7]">
                        Compare this code with your partner to verify no one intercepted the room key.
                      </p>
                    </>
                  ) : (
                    <p className="text-xs text-[#b3b3b3]">
                      Safety code appears automatically once your partner joins.
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void copyText(shareUrl, 'link')}
                    className="flex-1 py-2.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {copiedState === 'link' ? <Check className="w-3.5 h-3.5 text-[#1ed760]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedState === 'link' ? 'Link Copied' : 'Copy Invite Link'}</span>
                  </button>
                  {isHost && (
                    <button
                      type="button"
                      onClick={() => void onRegenerateCode()}
                      className="flex-1 py-2.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>New Code</span>
                    </button>
                  )}
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void onLeaveSession()}
                    className="flex-1 py-2.5 rounded-full border border-white/20 hover:bg-white/10 text-xs font-bold cursor-pointer"
                  >
                    Leave Room
                  </button>
                  {isHost && (
                    <button
                      type="button"
                      onClick={() => void onEndSession()}
                      className="flex-1 py-2.5 rounded-full bg-rose-600 hover:bg-rose-500 text-xs font-bold cursor-pointer"
                    >
                      End for Both
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        {/* Voluntary Client-Side Report Modal (E2EE WhatsApp-Style) */}
        {reportingMsg && (
          <div
            onClick={() => setReportingMsg(null)}
            className="fixed inset-0 z-[240] bg-black/75 flex items-center justify-center p-4"
          >
            <form
              onSubmit={handleReportSubmit}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-2xl bg-[#1a1a1a] border border-white/15 p-4 space-y-3 text-white"
            >
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                <Flag className="w-4 h-4 text-rose-400" />
                Report Message to Admin
              </h3>
              <p className="text-[11px] text-[#b3b3b3] leading-relaxed">
                Because this chat is End-to-End Encrypted, admins cannot see messages unless you voluntarily submit this message + up to 5 recent context messages for review.
              </p>
              <div className="rounded-xl bg-black/45 p-2.5 text-xs text-white/90 border border-white/10">
                &ldquo;{reportingMsg.text}&rdquo;
              </div>
              <input
                type="text"
                maxLength={240}
                required
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Reason (e.g. harassment, spam)"
                className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white outline-none focus:border-rose-400"
              />
              {reportStatus && <p className="text-[11px] text-[#1ed760]">{reportStatus}</p>}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReportingMsg(null)}
                  className="px-3 py-1.5 rounded-full bg-white/10 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 rounded-full bg-rose-600 text-xs font-bold cursor-pointer"
                >
                  Submit Report
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
