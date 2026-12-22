import React, { useState, useEffect } from 'react';
import { X, Mail, Lock, LogOut, Loader2, User as UserIcon, RefreshCw, Check, Users, Sparkles, SlidersHorizontal } from 'lucide-react';
import {
  User,
  signInWithGoogle,
  signInWithEmail,
  signUpWithEmail,
  signOutUser,
  getDisplayUsername,
  getOrCreateUsername,
  updateUsername,
  generateRandomUsername,
  checkUsernameAvailable,
  isAdminEmail,
} from '../utils/supabaseClient';
import { GITHUB_REPO_URL } from '../utils/capacitorAudio';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  notice?: string | null;
  onNavigateMenu?: (type: 'profile' | 'recents' | 'liked' | 'admin' | 'tools' | 'taste') => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose, user, notice, onNavigateMenu }) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [username, setUsername] = useState<string>(() => getDisplayUsername(user));
  const [editingUsername, setEditingUsername] = useState(false);
  const [usernameDraft, setUsernameDraft] = useState('');
  const [showSettingsInfo, setShowSettingsInfo] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [handleStatus, setHandleStatus] = useState<{
    checking: boolean;
    available: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!editingUsername || !user) {
      setHandleStatus(null);
      return;
    }
    const trimmed = usernameDraft.trim();
    if (!trimmed) {
      setHandleStatus(null);
      return;
    }
    setHandleStatus({ checking: true, available: true, message: 'Checking...' });
    const timer = window.setTimeout(async () => {
      const res = await checkUsernameAvailable(trimmed, user.id);
      setHandleStatus({
        checking: false,
        available: res.available,
        message: res.available
          ? `@${res.normalized} is available`
          : res.reason || `@${res.normalized} is unavailable`,
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [usernameDraft, editingUsername, user]);

  useEffect(() => {
    const onAuthErr = (e: Event) => {
      const msg = (e as CustomEvent<string>).detail;
      setLoading(false);
      if (msg) setErrorMsg(msg);
    };
    const onAuthDone = () => {
      setLoading(false);
    };
    window.addEventListener('travel-moods-auth-error', onAuthErr);
    window.addEventListener('travel-moods-auth-finished', onAuthDone);
    return () => {
      window.removeEventListener('travel-moods-auth-error', onAuthErr);
      window.removeEventListener('travel-moods-auth-finished', onAuthDone);
    };
  }, []);

  const wasSignedOutWhileOpenRef = React.useRef(false);
  useEffect(() => {
    if (isOpen && !user) {
      wasSignedOutWhileOpenRef.current = true;
    } else if (!isOpen) {
      wasSignedOutWhileOpenRef.current = false;
    }
  }, [isOpen, user]);

  useEffect(() => {
    if (!user) {
      setUsername('');
      return;
    }
    setLoading(false);
    setErrorMsg(null);
    if (wasSignedOutWhileOpenRef.current && isOpen) {
      wasSignedOutWhileOpenRef.current = false;
      onClose();
    }
    const local = getDisplayUsername(user);
    if (local) {
      setUsername(local);
    } else {
      getOrCreateUsername(user).then((u) => setUsername(u));
    }
  }, [user, isOpen, onClose]);

  if (!isOpen) return null;

  const handleSaveUsername = async () => {
    if (!user) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const saved = await updateUsername(user, usernameDraft);
      setUsername(saved);
      setEditingUsername(false);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not update username');
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    if (!email.trim() || password.length < 6) {
      setErrorMsg('Valid email aur kam se kam 6-character password daalein.');
      return;
    }
    setLoading(true);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email.trim(), password);
        onClose();
      } else {
        await signUpWithEmail(email.trim(), password);
        setInfoMsg('Account created! Agar email confirmation ON hai toh apna inbox check karein.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setErrorMsg(null);
    setLoading(true);
    try {
      await signInWithGoogle();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Google login failed');
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    setLoading(true);
    await signOutUser();
    setLoading(false);
    setConfirmSignOut(false);
    onClose();
  };

  if (user) {
    return (
      <div
        onClick={() => {
          setConfirmSignOut(false);
          onClose();
        }}
        className="fixed inset-0 z-[110]"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed top-14 sm:top-16 right-3 sm:right-6 w-64 rounded-lg bg-[#282828] border border-white/10 shadow-2xl p-1.5 text-white"
        >
          {/* User Identity Header */}
          <div className="px-3 py-2.5 flex items-center gap-2.5 border-b border-white/10">
            {user.user_metadata?.avatar_url ? (
              <img
                src={user.user_metadata.avatar_url}
                alt="Avatar"
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-full object-cover shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-[#1ed760] text-black flex items-center justify-center font-bold text-xs shrink-0">
                {(user.email || 'U')[0].toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-white truncate">
                {user.user_metadata?.full_name || 'Travel Moods'}
              </p>
              <p className="text-xs text-[#1ed760] font-mono truncate">
                @{username || 'listener'}
              </p>
            </div>
          </div>

          {editingUsername ? (
            <div className="p-2 space-y-2 border-b border-white/10">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  autoComplete="off"
                  value={usernameDraft}
                  onChange={(e) => setUsernameDraft(e.target.value)}
                  placeholder="your_username"
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded bg-[#1f1f1f] border border-white/15 text-xs font-mono text-white focus:outline-none focus:border-[#1ed760]"
                />
                <button
                  type="button"
                  onClick={() =>
                    setUsernameDraft(
                      generateRandomUsername(user.user_metadata?.full_name || user.email?.split('@')[0])
                    )
                  }
                  className="p-1.5 rounded bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                  title="Random username"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
              {handleStatus && (
                <p
                  className={`text-[11px] font-mono ${
                    handleStatus.checking
                      ? 'text-[#b3b3b3]'
                      : handleStatus.available
                      ? 'text-[#1ed760]'
                      : 'text-red-400'
                  }`}
                >
                  {handleStatus.message}
                </p>
              )}
              {errorMsg && <p className="text-[11px] text-red-400">{errorMsg}</p>}
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditingUsername(false);
                    setErrorMsg(null);
                  }}
                  className="px-2.5 py-1 rounded text-xs text-[#b3b3b3] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveUsername}
                  disabled={loading || Boolean(handleStatus && !handleStatus.available)}
                  className="px-3 py-1 rounded bg-[#1ed760] text-black text-xs font-bold cursor-pointer flex items-center gap-1 disabled:opacity-40"
                >
                  <Check className="w-3 h-3" />
                  <span>Save</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="py-1 border-b border-white/10 space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setUsernameDraft(username);
                  setEditingUsername(true);
                }}
                className="w-full px-3 py-2 rounded text-left text-sm text-white/90 hover:bg-white/10 flex items-center justify-between cursor-pointer"
              >
                <span>Account</span>
                <span className="text-[11px] font-mono text-[#1ed760]">Edit @handle</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onNavigateMenu?.('profile');
                  onClose();
                }}
                className="w-full px-3 py-2 rounded text-left text-sm text-white/90 hover:bg-white/10 cursor-pointer"
              >
                Profile
              </button>
              <button
                type="button"
                onClick={() => {
                  onNavigateMenu?.('recents');
                  onClose();
                }}
                className="w-full px-3 py-2 rounded text-left text-sm text-white/90 hover:bg-white/10 cursor-pointer"
              >
                Recents
              </button>
              <button
                type="button"
                onClick={() => {
                  onNavigateMenu?.('liked');
                  onClose();
                }}
                className="w-full px-3 py-2 rounded text-left text-sm text-white/90 hover:bg-white/10 cursor-pointer"
              >
                Liked Songs
              </button>
              <button
                type="button"
                onClick={() => {
                  onNavigateMenu?.('taste');
                  onClose();
                }}
                className="w-full px-3 py-2 rounded text-left text-sm text-white/90 hover:bg-white/10 flex items-center justify-between cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-[#1ed760] shrink-0" />
                  <span>Edit Music Taste</span>
                </span>
                <span className="text-[10px] font-mono text-[#1ed760]">Tune</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onNavigateMenu?.('tools');
                  onClose();
                }}
                className="w-full px-3 py-2 rounded text-left text-sm text-white/90 hover:bg-white/10 flex items-center justify-between cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#1ed760] shrink-0" />
                  <span>Features &amp; Tools</span>
                </span>
                <span className="text-[10px] font-mono text-[#1ed760]">Unlimited</span>
              </button>
              {isAdminEmail(user.email) && (
                <button
                  type="button"
                  onClick={() => {
                    onNavigateMenu?.('admin');
                    onClose();
                  }}
                  className="w-full px-3 py-2 rounded text-left text-sm font-semibold text-[#1ed760] hover:bg-[#1ed760]/15 flex items-center justify-between cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Users className="w-4 h-4 shrink-0" />
                    <span>Status of All Users</span>
                  </span>
                  <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#1ed760]/20 text-[#1ed760]">
                    Admin
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowSettingsInfo((p) => !p)}
                className="w-full px-3 py-2 rounded text-left text-sm text-white/90 hover:bg-white/10 flex items-center justify-between cursor-pointer"
              >
                <span>Settings</span>
                <span className="text-[10px] font-mono text-[#b3b3b3]">320kbps</span>
              </button>
              {showSettingsInfo && (
                <div className="mx-2 my-1 p-2.5 rounded bg-[#1f1f1f] text-[11px] text-[#b3b3b3] space-y-1.5">
                  <p className="text-white font-semibold">Playback &amp; Sync</p>
                  <p>• Audio Quality: High (320kbps AAC)</p>
                  <p>• Cloud Sync: Active ({user.email})</p>
                  <button
                    type="button"
                    onClick={() => {
                      onNavigateMenu?.('taste');
                      onClose();
                    }}
                    className="mt-1 w-full py-1.5 px-2.5 rounded bg-white/10 hover:bg-white/15 text-[#1ed760] font-semibold text-left cursor-pointer"
                  >
                    Edit Music Taste (Languages &amp; Artists)
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="pt-1 border-b border-white/10 pb-1">
            {confirmSignOut ? (
              <div className="mx-1.5 my-1 p-2.5 rounded bg-[#1f1f1f] space-y-2">
                <p className="text-xs font-semibold text-white">
                  Log out of Travel Moods?
                </p>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmSignOut(false)}
                    disabled={loading}
                    className="px-2.5 py-1 rounded text-xs text-[#b3b3b3] hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    disabled={loading}
                    className="px-3 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-xs font-bold cursor-pointer flex items-center gap-1 disabled:opacity-50"
                  >
                    {loading && <Loader2 className="w-3 h-3 animate-spin" />}
                    <span>Yes, Log out</span>
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmSignOut(true)}
                disabled={loading}
                className="w-full px-3 py-2 rounded text-left text-sm text-white hover:bg-white/10 flex items-center justify-between cursor-pointer disabled:opacity-50"
              >
                <span>Log out</span>
                <LogOut className="w-4 h-4 text-[#b3b3b3]" />
              </button>
            )}
          </div>

          {/* Spotify-style "Your Updates" Footer */}
          <div className="px-3 py-2.5 space-y-0.5">
            <p className="text-xs font-bold text-white">Your Updates</p>
            <p className="text-[11px] text-[#b3b3b3]">You&apos;re all caught up</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[110] bg-black/75 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-[#121212] border border-white/15 p-6 text-white shadow-2xl space-y-5"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <UserIcon className="w-5 h-5 text-[#1ed760]" />
            <h2 className="text-lg font-bold">
              {mode === 'signin' ? 'Sign In to Travel Moods' : 'Create Account'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close auth modal"
            className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {notice && (
          <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/15 border border-amber-400/35 text-xs font-medium text-amber-200">
            {notice}
          </div>
        )}

        {(
          <div className="space-y-4">
            <button
              type="button"
              onClick={handleGoogle}
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-xl bg-white text-black hover:bg-slate-200 font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
            >
              <span>Continue with Google</span>
            </button>

            <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500">
              <span className="flex-1 h-px bg-white/10" />
              <span>OR EMAIL</span>
              <span className="flex-1 h-px bg-white/10" />
            </div>

            <div className="flex rounded-xl bg-white/5 p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setErrorMsg(null);
                }}
                className={`flex-1 py-1.5 rounded-lg cursor-pointer ${
                  mode === 'signin' ? 'bg-white/15 text-white' : 'text-slate-400'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setErrorMsg(null);
                }}
                className={`flex-1 py-1.5 rounded-lg cursor-pointer ${
                  mode === 'signup' ? 'bg-white/15 text-white' : 'text-slate-400'
                }`}
              >
                Sign Up
              </button>
            </div>

            <form onSubmit={handleEmailSubmit} autoComplete="on" className="space-y-3">
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-username"
                  name="username"
                  type="email"
                  inputMode="email"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-white/5 border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                />
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-password"
                  name="password"
                  type="password"
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password (min 6 chars)"
                  className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-white/5 border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                />
              </div>

              {errorMsg && <p className="text-xs text-red-400">{errorMsg}</p>}
              {infoMsg && <p className="text-xs text-emerald-400">{infoMsg}</p>}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{mode === 'signin' ? 'Sign In' : 'Create Account'}</span>
              </button>
            </form>

            {onNavigateMenu && (
              <button
                type="button"
                onClick={() => {
                  onNavigateMenu('tools');
                  onClose();
                }}
                className="w-full py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-white flex items-center justify-between cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#1ed760]" />
                  <span>Travel Moods Unlimited • Features &amp; Tools</span>
                </span>
                <span className="text-[10px] font-mono text-[#1ed760]">Open</span>
              </button>
            )}
            <p className="text-[11px] text-slate-400 text-center pt-1 leading-relaxed">
              Travel Moods — Personal Music Player. Google &amp; email sign-in via Supabase Auth syncs your playlists &amp; likes.{' '}
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-white/80 hover:text-white underline underline-offset-2"
              >
                GitHub
              </a>
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
