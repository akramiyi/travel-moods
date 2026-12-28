import React, { useEffect, useState } from 'react';
import {
  BarChart2,
  Clock,
  Megaphone,
  Settings,
  Plus,
  LogOut,
  Users,
  User as UserIcon,
} from 'lucide-react';
import { User, isAdminEmail, signOutUser } from '../utils/supabaseClient';

export type ProfileDrawerRoute = 'profile' | 'stats' | 'recents' | 'updates' | 'settings' | 'admin';

interface ProfileDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  user?: User | null;
  username?: string;
  displayName?: string;
  activeRoute?: ProfileDrawerRoute | null;
  hasUpdatesBadge?: boolean;
  onNavigate: (route: ProfileDrawerRoute) => void;
  onAddAccount: () => void;
}

export const ProfileDrawer: React.FC<ProfileDrawerProps> = ({
  isOpen,
  onClose,
  user,
  username,
  displayName,
  activeRoute = null,
  hasUpdatesBadge = false,
  onNavigate,
  onAddAccount,
}) => {
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setConfirmLogout(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const resolvedName =
    displayName ||
    user?.user_metadata?.full_name ||
    (username ? `@${username}` : user?.email?.split('@')[0]) ||
    'Guest Listener';

  const avatarUrl = user?.user_metadata?.avatar_url;
  const initialChar = (resolvedName || user?.email || 'U')[0]?.toUpperCase() || 'U';

  const handleClose = () => {
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    onClose();
  };

  const handleNav = (route: ProfileDrawerRoute) => {
    handleClose();
    onNavigate(route);
  };

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await signOutUser();
    } finally {
      setSigningOut(false);
      setConfirmLogout(false);
      handleClose();
    }
  };

  const menuItems: Array<{
    id: ProfileDrawerRoute;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: boolean;
  }> = [
    { id: 'stats', label: 'Listening stats', icon: BarChart2 },
    { id: 'recents', label: 'Recents', icon: Clock },
    { id: 'updates', label: 'Your Updates', icon: Megaphone, badge: hasUpdatesBadge },
    { id: 'settings', label: 'Settings and privacy', icon: Settings },
  ];

  return (
    <div
      aria-hidden={!isOpen}
      {...(!isOpen ? ({ inert: '' } as React.HTMLAttributes<HTMLDivElement>) : {})}
      className={`lg:hidden fixed inset-0 z-[75] transition-opacity duration-300 ease-out ${
        isOpen ? 'opacity-100 pointer-events-auto visible' : 'opacity-0 pointer-events-none invisible'
      }`}
    >
      {/* Solid-tint dark backdrop (no backdrop-blur per Spotify drawer spec) */}
      <div
        data-tm-profile-drawer-overlay="true"
        onClick={handleClose}
        style={{ backgroundColor: 'rgba(0, 0, 0, 0.6)' }}
        className="absolute inset-0"
      />

      {/* Left Slide-in Drawer (~82% width on mobile, capped cleanly for larger screens) */}
      <aside
        role="dialog"
        aria-modal={isOpen}
        aria-label="Account and profile navigation"
        data-tm-profile-drawer="true"
        onClick={(e) => e.stopPropagation()}
        className={`relative h-full w-[82vw] max-w-[340px] bg-[#121212] border-r border-white/[0.08] shadow-[16px_0_48px_rgba(0,0,0,0.8)] flex flex-col justify-between overflow-y-auto no-scrollbar pt-[max(1rem,var(--tm-safe-top))] pb-[max(1.25rem,var(--tm-safe-bottom))] pl-[max(0.875rem,var(--tm-safe-left))] pr-3.5 text-white transition-transform duration-300 ease-out ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="space-y-4">
          {/* Spotify-style Grouped Profile + Add Account Card */}
          <div className="rounded-xl bg-[#1f1f1f] border border-white/[0.06] overflow-hidden">
            <button
              type="button"
              onClick={() => {
                if (user) {
                  handleNav('profile');
                } else {
                  handleClose();
                  onAddAccount();
                }
              }}
              className={`w-full p-3.5 flex items-center gap-3.5 text-left transition-all duration-200 cursor-pointer hover:bg-white/10 active:bg-white/15 ${
                activeRoute === 'profile' ? 'bg-white/10' : ''
              }`}
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={resolvedName}
                  referrerPolicy="no-referrer"
                  className="w-14 h-14 rounded-full object-cover shrink-0 bg-[#282828]"
                />
              ) : user ? (
                <div className="w-14 h-14 rounded-full bg-[#1ed760] text-black font-black text-xl flex items-center justify-center shrink-0">
                  {initialChar}
                </div>
              ) : (
                <div className="w-14 h-14 rounded-full bg-[#2a2a2a] text-white/85 flex items-center justify-center shrink-0">
                  <UserIcon className="w-7 h-7" />
                </div>
              )}
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-base font-bold text-white truncate leading-tight">
                  {resolvedName}
                </p>
                <p className="text-xs font-medium text-[#1ed760] hover:underline truncate">
                  {user ? 'View profile' : 'Sign in or create free account'}
                </p>
              </div>
            </button>

            <div className="border-t border-white/[0.08]">
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onAddAccount();
                }}
                className="w-full px-3.5 py-3 bg-white/5 hover:bg-white/10 transition-all duration-200 flex items-center gap-3.5 text-left cursor-pointer"
              >
                <span className="w-8 h-8 rounded-full bg-[#2c2c2c] text-white/90 flex items-center justify-center shrink-0">
                  <Plus className="w-4 h-4 stroke-[2.2]" />
                </span>
                <span className="text-sm font-medium text-white">
                  {user ? 'Add account' : 'Log in / Sign up'}
                </span>
              </button>
            </div>
          </div>

          {/* Drawer Navigation Items */}
          <nav aria-label="Profile drawer menu" className="space-y-1">
            {menuItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeRoute === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  className={`w-full px-3 py-3.5 rounded-lg flex items-center justify-between gap-3 text-left transition-all duration-200 cursor-pointer ${
                    isActive
                      ? 'bg-white/10 text-white font-semibold'
                      : 'text-white/95 hover:bg-white/10 font-medium'
                  }`}
                >
                  <span className="flex items-center gap-4 min-w-0">
                    <Icon className="w-6 h-6 text-white shrink-0" />
                    <span className="text-[15px] truncate">{item.label}</span>
                  </span>
                  {item.badge && (
                    <span className="w-2 h-2 rounded-full bg-[#1ed760] shrink-0" />
                  )}
                </button>
              );
            })}

            {user && isAdminEmail(user.email) && (
              <button
                type="button"
                onClick={() => handleNav('admin')}
                className={`w-full px-3 py-3.5 rounded-lg flex items-center justify-between gap-3 text-left transition-all duration-200 cursor-pointer ${
                  activeRoute === 'admin'
                    ? 'bg-white/10 text-[#1ed760] font-semibold'
                    : 'text-[#1ed760] hover:bg-white/10 font-medium'
                }`}
              >
                <span className="flex items-center gap-4 min-w-0">
                  <Users className="w-6 h-6 shrink-0" />
                  <span className="text-[15px] truncate">Status of All Users</span>
                </span>
                <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#1ed760]/15 text-[#1ed760]">
                  Admin
                </span>
              </button>
            )}
          </nav>
        </div>

        {/* Bottom Footer: Logout (when signed in) or Quick Sign-in Info */}
        <div className="pt-4 mt-4 border-t border-white/[0.08]">
          {user ? (
            confirmLogout ? (
              <div className="p-3 rounded-xl bg-[#1f1f1f] space-y-2.5">
                <p className="text-xs font-semibold text-white">
                  Log out of {username ? `@${username}` : 'Travel Moods'}?
                </p>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={() => setConfirmLogout(false)}
                    className="px-3 py-1.5 rounded-full text-xs font-semibold text-[#b3b3b3] hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={handleLogout}
                    className="px-3.5 py-1.5 rounded-full bg-red-600 hover:bg-red-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {signingOut ? 'Logging out...' : 'Log out'}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmLogout(true)}
                className="w-full px-3 py-3 rounded-lg flex items-center gap-3.5 text-sm font-medium text-[#b3b3b3] hover:text-white hover:bg-white/10 transition-all duration-200 cursor-pointer"
              >
                <LogOut className="w-5 h-5 shrink-0" />
                <span>Log out</span>
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={() => {
                handleClose();
                onAddAccount();
              }}
              className="w-full py-2.5 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] text-black text-sm font-bold transition-all duration-200 cursor-pointer"
            >
              Log in / Sign up free
            </button>
          )}
        </div>
      </aside>
    </div>
  );
};
