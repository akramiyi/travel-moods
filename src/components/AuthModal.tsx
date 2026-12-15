import React, { useState, useEffect } from 'react';
import { X, Mail, Lock, LogOut, Loader2, User as UserIcon, RefreshCw, Check } from 'lucide-react';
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
} from '../utils/supabaseClient';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  notice?: string | null;
}

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose, user, notice }) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [username, setUsername] = useState<string>(() => getDisplayUsername(user));
  const [editingUsername, setEditingUsername] = useState(false);
  const [usernameDraft, setUsernameDraft] = useState('');

  useEffect(() => {
    if (!user) {
      setUsername('');
      return;
    }
    const local = getDisplayUsername(user);
    if (local) {
      setUsername(local);
    } else {
      getOrCreateUsername(user).then((u) => setUsername(u));
    }
  }, [user]);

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
    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-slate-950 border border-white/15 p-6 text-white shadow-2xl space-y-5"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <UserIcon className="w-5 h-5 text-emerald-400" />
            <h2 className="text-lg font-bold">
              {user ? 'Your Account' : mode === 'signin' ? 'Sign In to Travel Moods' : 'Create Account'}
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

        {!user && notice && (
          <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/15 border border-amber-400/35 text-xs font-medium text-amber-200">
            {notice}
          </div>
        )}

        {user ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-white/5 border border-white/10 flex items-center gap-3">
              {user.user_metadata?.avatar_url ? (
                <img
                  src={user.user_metadata.avatar_url}
                  alt="Avatar"
                  className="w-11 h-11 rounded-full object-cover"
                />
              ) : (
                <div className="w-11 h-11 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center font-bold">
                  {(user.email || 'U')[0].toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold truncate">
                  {user.user_metadata?.full_name || 'Travel Moods Listener'}
                </p>
                <p className="text-xs text-emerald-400 font-mono truncate">
                  @{username || 'listener'}
                </p>
                <p className="text-xs text-slate-400 truncate">{user.email}</p>
              </div>
            </div>

            {editingUsername ? (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={usernameDraft}
                  onChange={(e) => setUsernameDraft(e.target.value)}
                  placeholder="your_username"
                  className="flex-1 px-3 py-2 rounded-xl bg-white/5 border border-white/15 text-xs font-mono text-white focus:outline-none focus:border-emerald-400"
                />
                <button
                  type="button"
                  onClick={() =>
                    setUsernameDraft(
                      generateRandomUsername(user.user_metadata?.full_name || user.email?.split('@')[0])
                    )
                  }
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                  title="Random username"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleSaveUsername}
                  disabled={loading}
                  className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-bold cursor-pointer flex items-center gap-1"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-emerald-300/90">
                  Liked Songs &amp; Playlists sync + Share as <span className="font-mono">@{username || 'listener'}</span>
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setUsernameDraft(username);
                    setEditingUsername(true);
                  }}
                  className="text-xs font-semibold text-white/80 hover:text-white underline shrink-0 cursor-pointer"
                >
                  Edit @handle
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleSignOut}
              disabled={loading}
              className="w-full py-2.5 rounded-xl bg-red-600/85 hover:bg-red-500 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
              <span>Sign Out</span>
            </button>
          </div>
        ) : (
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

            <form onSubmit={handleEmailSubmit} className="space-y-3">
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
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
                  type="password"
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
          </div>
        )}
      </div>
    </div>
  );
};
