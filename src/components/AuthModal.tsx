import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Mail,
  Lock,
  LogOut,
  Loader2,
  RefreshCw,
  Check,
  Users,
  Sparkles,
  SlidersHorizontal,
  AudioWaveform,
  Smartphone,
} from 'lucide-react';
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
  initialMode?: 'signin' | 'signup';
  forceAuthForm?: boolean;
  notice?: string | null;
  onNavigateMenu?: (
    type:
      | 'profile'
      | 'stats'
      | 'recents'
      | 'updates'
      | 'settings'
      | 'liked'
      | 'admin'
      | 'tools'
      | 'taste'
      | 'moods'
  ) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  user,
  initialMode = 'signin',
  forceAuthForm = false,
  notice,
  onNavigateMenu,
}) => {
  const [mode, setMode] = useState<'signin' | 'signup'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordStep, setPasswordStep] = useState(false);
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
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

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setPasswordStep(false);
      setErrorMsg(null);
      setInfoMsg(null);
    }
  }, [isOpen, initialMode]);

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
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMsg('Please enter a valid email address.');
      emailInputRef.current?.focus();
      return;
    }
    if (!passwordStep) {
      setPasswordStep(true);
      window.requestAnimationFrame(() => passwordInputRef.current?.focus());
      return;
    }
    if (password.length < 6) {
      setErrorMsg('Please enter a password with at least 6 characters.');
      passwordInputRef.current?.focus();
      return;
    }
    setLoading(true);
    try {
      if (mode === 'signin') {
        await signInWithEmail(trimmedEmail, password);
        onClose();
      } else {
        await signUpWithEmail(trimmedEmail, password);
        setInfoMsg('Account created! If email confirmation is enabled, please check your inbox.');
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

  if (user && !forceAuthForm) {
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
                  <button
                    type="button"
                    onClick={() => {
                      onNavigateMenu?.('moods');
                      onClose();
                    }}
                    className="w-full py-1.5 px-2.5 rounded bg-white/5 hover:bg-white/15 text-white/85 font-semibold text-left cursor-pointer"
                  >
                    Travel Moods Wallpapers Mode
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
      className="fixed inset-0 z-[110] bg-black/85 backdrop-blur-md flex items-center justify-center p-4 pt-[max(1rem,var(--tm-safe-top))] pb-[max(1rem,var(--tm-safe-bottom))] overflow-y-auto"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'signin' ? 'Welcome back' : 'Sign up free'}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[420px] rounded-2xl bg-[#121212] border border-white/10 px-6 py-7 sm:px-8 sm:py-8 text-white shadow-[0_24px_72px_rgba(0,0,0,0.85)] space-y-5 my-auto"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close auth modal"
          className="absolute top-4 right-4 p-2 rounded-full text-[#a7a7a7] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Centered Brand Emblem & Spotify Accounts-style Headline */}
        <div className="flex flex-col items-center text-center space-y-3 pt-1">
          <div className="w-11 h-11 rounded-full bg-white text-black flex items-center justify-center shadow-lg">
            <AudioWaveform className="w-5 h-5" strokeWidth={2.5} />
          </div>
          <h2 className="text-2xl sm:text-[32px] font-black tracking-tight leading-tight font-['Poppins',sans-serif]">
            {forceAuthForm && user
              ? 'Add account'
              : mode === 'signin'
              ? 'Welcome back'
              : 'Sign up free'}
          </h2>
          {forceAuthForm && user && (
            <p className="text-xs text-[#b3b3b3]">
              Currently signed in as <span className="text-[#1ed760] font-mono">@{username || user.email}</span>. Sign in below to switch accounts.
            </p>
          )}
        </div>

        {notice && (
          <div className="px-3.5 py-2.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-xs font-medium text-amber-200">
            {notice}
          </div>
        )}

        <form onSubmit={handleEmailSubmit} autoComplete="on" className="space-y-3">
          <div className="space-y-1.5 text-left">
            <label htmlFor="auth-username" className="block text-xs font-bold text-white">
              Email
            </label>
            <input
              ref={emailInputRef}
              id="auth-username"
              name="username"
              type="email"
              inputMode="email"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="name@domain.com"
              className="w-full px-3.5 py-3 rounded-md bg-[#121212] border border-[#727272] hover:border-white focus:border-white text-sm text-white placeholder:text-[#7c7c7c] focus:outline-none transition-colors"
            />
          </div>

          {passwordStep && (
            <div className="space-y-1.5 text-left">
              <div className="flex items-center justify-between">
                <label htmlFor="auth-password" className="block text-xs font-bold text-white">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setPasswordStep(false);
                    setPassword('');
                    setErrorMsg(null);
                  }}
                  className="text-[11px] font-semibold text-[#a7a7a7] hover:text-white underline cursor-pointer"
                >
                  Change
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#7c7c7c] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={passwordInputRef}
                  id="auth-password"
                  name="password"
                  type="password"
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder="Password (min 6 chars)"
                  className="w-full pl-10 pr-3.5 py-3 rounded-md bg-[#121212] border border-[#727272] hover:border-white focus:border-white text-sm text-white placeholder:text-[#7c7c7c] focus:outline-none transition-colors"
                />
              </div>
            </div>
          )}

          {errorMsg && <p className="text-xs text-red-400 font-medium">{errorMsg}</p>}
          {infoMsg && <p className="text-xs text-[#1ed760] font-medium">{infoMsg}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] active:scale-[0.98] text-black font-extrabold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {!passwordStep
                ? 'Continue'
                : mode === 'signin'
                ? 'Log in'
                : 'Create account'}
            </span>
          </button>
        </form>

        <div className="flex items-center gap-3 text-xs font-bold text-[#a7a7a7]">
          <span className="flex-1 h-px bg-white/15" />
          <span>or</span>
          <span className="flex-1 h-px bg-white/15" />
        </div>

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={handleGoogle}
            disabled={loading}
            className="relative w-full py-2.5 px-5 rounded-full border border-[#727272] hover:border-white bg-transparent text-white font-bold text-sm flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="w-4 h-4 absolute left-4"
            >
              <path
                fill="#EA4335"
                d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.6-2.5C16.8 3.5 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.8 9.1-9.2 0-.6-.1-1.1-.2-1.6H12z"
              />
              <path
                fill="#34A853"
                d="M3.6 7.4l3.2 2.3C7.7 7.8 9.7 6.5 12 6.5c1.9 0 3.1.8 3.9 1.5l2.6-2.5C16.8 3.5 14.6 2.5 12 2.5c-3.7 0-6.9 2.1-8.4 4.9z"
              />
              <path
                fill="#FBBC05"
                d="M12 21.5c2.5 0 4.7-.8 6.2-2.3l-2.9-2.4c-.8.6-1.9 1-3.3 1-2.5 0-4.7-1.7-5.5-4l-3.2 2.5c1.6 3.1 4.9 5.2 8.7 5.2z"
              />
              <path
                fill="#4285F4"
                d="M21.1 12.3c0-.6-.1-1.1-.2-1.6H12v3.9h5.5c-.3 1.4-1.1 2.5-2.2 3.2l2.9 2.4c1.7-1.6 2.9-4 2.9-7.9z"
              />
            </svg>
            <span>Continue with Google</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setPasswordStep(true);
              setErrorMsg(null);
              window.requestAnimationFrame(() => {
                if (!email.trim()) {
                  emailInputRef.current?.focus();
                } else {
                  passwordInputRef.current?.focus();
                }
              });
            }}
            disabled={loading}
            className="relative w-full py-2.5 px-5 rounded-full border border-[#727272] hover:border-white bg-transparent text-white font-bold text-sm flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
          >
            {email ? (
              <Mail className="w-4 h-4 absolute left-4 text-white/90" />
            ) : (
              <Smartphone className="w-4 h-4 absolute left-4 text-white/90" />
            )}
            <span>Continue with Email / Phone</span>
          </button>
        </div>

        <div className="pt-2 border-t border-white/10 text-center space-y-2.5">
          <p className="text-xs text-[#a7a7a7]">
            {mode === 'signin' ? "Don't have an account? " : 'Already have an account? '}
            <button
              type="button"
              onClick={() => {
                setMode((prev) => (prev === 'signin' ? 'signup' : 'signin'));
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className="text-white font-bold underline underline-offset-4 hover:text-[#1ed760] cursor-pointer"
            >
              {mode === 'signin' ? 'Sign up free' : 'Log in'}
            </button>
          </p>

          <div className="flex items-center justify-center gap-4 text-xs">
            <button
              type="button"
              onClick={onClose}
              className="text-[#a7a7a7] hover:text-white font-semibold underline underline-offset-4 cursor-pointer"
            >
              Continue as Guest
            </button>
            {onNavigateMenu && (
              <button
                type="button"
                onClick={() => {
                  onNavigateMenu('tools');
                  onClose();
                }}
                className="inline-flex items-center gap-1 text-[#1ed760] hover:underline font-semibold cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Tools &amp; EQ</span>
              </button>
            )}
          </div>

          <p className="text-[11px] text-[#7c7c7c] leading-relaxed">
            Travel Moods — Personal Music Player •{' '}
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#a7a7a7] hover:text-white underline underline-offset-2"
            >
              GitHub
            </a>
          </p>
        </div>
      </div>
    </div>
  );
};
