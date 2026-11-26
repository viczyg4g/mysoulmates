import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  LayoutGrid,
  Sparkles,
  LogOut,
  Menu,
  MessageCircle,
  Send,
  UserRound,
} from 'lucide-react';
import { signOutMember } from '../../lib/memberSession';
import { supabaseMember } from '../../lib/supabaseMember';
import { fetchMembershipStatus, fetchMyProfile, signedPhotoUrl } from '../../services/memberProfile';
import { sendWelcomeEmail } from '../../services/notify';
import { TELEGRAM_COMMUNITY_URL, getWhatsAppSupportUrl } from '../../config';
import { AnnouncementNotice } from './AnnouncementNotice';
import { ThemeToggle } from './ThemeToggle';
import { NotificationBell } from './NotificationBell';
import { ContactPreferenceDialog } from './ContactPreferenceDialog';
import { unlockNotificationSound } from '../../services/notifications';

/**
 * The last identity this tab drew. A failed or slow profile read must not turn a
 * member into "Your account" with no name, so the header falls back to it.
 */
const IDENTITY_CACHE_KEY = 'mysoulmates-identity-v1';

function readIdentityCache(userId: string): { name: string; photo: string | null } | null {
  try {
    const raw = sessionStorage.getItem(IDENTITY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { userId?: string; name?: string; photo?: string | null };
    if (parsed?.userId !== userId || !parsed.name) return null;
    return { name: parsed.name, photo: parsed.photo ?? null };
  } catch {
    return null;
  }
}

function writeIdentityCache(userId: string, name: string, photo: string | null) {
  try {
    sessionStorage.setItem(IDENTITY_CACHE_KEY, JSON.stringify({ userId, name, photo }));
  } catch {
    /* storage disabled: the fallback is a nicety */
  }
}

export interface MemberShellProps {
  children: React.ReactNode;
  displayName?: string;
  avatarUrl?: string | null;
  planLabel?: string | null;
  active?: 'discover' | 'plans' | 'profile';
}

/**
 * App shell for signed-in members: compact identity chip top-right, one
 * primary destination per tab, and an app-style dock on phones.
 */
export const MemberShell: React.FC<MemberShellProps> = ({
  children,
  displayName,
  avatarUrl,
  planLabel,
  active = 'discover',
}) => {
  const navigate = useNavigate();
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [needsPreference, setNeedsPreference] = useState(false);

  // Browsers only allow audio after a gesture; the first tap anywhere unlocks
  // the soft chime used for a new interest.
  useEffect(() => {
    const unlock = () => unlockNotificationSound();
    document.addEventListener('pointerdown', unlock, { once: true });
    return () => document.removeEventListener('pointerdown', unlock);
  }, []);

  // Safety net: members who confirmed their email before the signup screen
  // finished are welcomed on their first visit to the member area. The server
  // sends each address one welcome, ever.
  useEffect(() => {
    let active = true;
    supabaseMember?.auth.getUser().then(({ data }) => {
      if (!active) return;
      setUserId(data?.user?.id ?? null);
      sendWelcomeEmail(data?.user?.email);
    });
    return () => {
      active = false;
    };
  }, []);

  // Members who joined before contact preferences existed choose once here.
  // Closing the prompt keeps the protective default.
  useEffect(() => {
    if (!userId) return;
    let active = true;
    fetchMyProfile(userId).then(({ profile }) => {
      if (active && profile && !profile.contact_preference_set) setNeedsPreference(true);
    });
    return () => {
      active = false;
    };
  }, [userId]);

  // Close the account menu on an outside tap or Escape, so it behaves like
  // every other popover on the site.
  useEffect(() => {
    if (!menuOpen) return;

    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  // Pages that only know the member by session still get the real photo and
  // name in the header, so the identity chip always opens the same profile.
  const [identity, setIdentity] = useState<{ name: string; photo: string | null } | null>(null);
  /** Resolved here when a page does not already know the plan. */
  const [ownPlan, setOwnPlan] = useState<string | null>(null);

  useEffect(() => {
    if (displayName && avatarUrl !== undefined) return;

    let active = true;
    (async () => {
      const { data } = await supabaseMember!.auth.getUser();
      const userId = data?.user?.id;
      if (!userId) return;

      // Show the last known identity immediately, so a slow read never blanks
      // the name, then refresh it in the background.
      const cached = readIdentityCache(userId);
      if (active && cached) setIdentity(cached);

      const { profile } = await fetchMyProfile(userId);
      if (!active || !profile) return;

      const photo = await signedPhotoUrl(profile.photo_paths?.[0] ?? null);
      if (!active) return;
      setIdentity({ name: profile.full_name, photo });
      writeIdentityCache(userId, profile.full_name, photo);
    })();

    return () => {
      active = false;
    };
  }, [displayName, avatarUrl]);

  // Pages that only pass a name still get the real plan, so a paid member is
  // never labelled "Free member" in the header of another screen.
  useEffect(() => {
    if (planLabel !== undefined) return;

    let active = true;
    fetchMembershipStatus().then((status) => {
      if (!active || status.error) return;
      setOwnPlan(status.active ? status.planName || 'Subscribed' : 'Free member');
    });

    return () => {
      active = false;
    };
  }, [planLabel]);

  const handleSignOut = async () => {
    setMenuOpen(false);
    try {
      sessionStorage.removeItem(IDENTITY_CACHE_KEY);
    } catch {
      /* storage disabled */
    }
    await signOutMember();
    navigate('/', { replace: true });
  };

  const name = displayName || identity?.name;
  const photo = avatarUrl !== undefined ? avatarUrl : (identity?.photo ?? null);

  const initials = (name || 'Member')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

  const menuItemClass =
    'flex w-full items-center gap-2.5 rounded-md px-3 py-2.5 text-left text-[0.85rem] font-medium text-ink transition-colors hover:bg-sunken';

  return (
    <div className="app-shell bg-ivory text-ink">
      <header className="app-bar">
        <div className="shell flex h-16 items-center justify-between gap-3">
          {/* Identity chip — photo, name and plan at the far left of the bar.
              Tapping it opens the member's profile. */}
          <Link
            to="/me"
            aria-label="My profile and account"
            className="group flex min-w-0 items-center gap-2.5 rounded-full py-1 pl-1 pr-2.5 transition-colors hover:bg-sunken"
          >
            <span className="relative h-9 w-9 shrink-0 overflow-hidden rounded-full bg-sunken ring-1 ring-hairline transition-shadow group-hover:ring-brand/40">
              {photo ? (
                <img
                  src={photo}
                  alt=""
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-[0.7rem] font-semibold text-ink-muted">
                  {initials}
                </span>
              )}
            </span>
            <div className="min-w-0">
              <p className="max-w-[8.5rem] truncate text-[0.82rem] font-semibold leading-tight text-ink">
                {name || 'Your account'}
              </p>
              <p className="max-w-[8.5rem] truncate text-[0.66rem] leading-tight text-ink-faint">
                {planLabel ?? ownPlan ?? 'Member'}
              </p>
            </div>
          </Link>

          {/* On tablet and up the phone dock is gone, so the same three
              destinations live in the bar — nothing becomes unreachable. */}
          <nav className="hidden items-center gap-1 md:flex" aria-label="Member navigation">
            <Link
              to="/dashboard"
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[0.8rem] font-medium transition-colors ${
                active === 'discover' ? 'bg-brand-soft text-brand' : 'text-ink-muted hover:bg-sunken hover:text-ink'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
              Discover
            </Link>
            <Link
              to="/plans"
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[0.8rem] font-medium transition-colors ${
                active === 'plans' ? 'bg-brand-soft text-brand' : 'text-ink-muted hover:bg-sunken hover:text-ink'
              }`}
            >
              <Sparkles className="h-4 w-4" />
              Plans
            </Link>
            <Link
              to="/me"
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[0.8rem] font-medium transition-colors ${
                active === 'profile' ? 'bg-brand-soft text-brand' : 'text-ink-muted hover:bg-sunken hover:text-ink'
              }`}
            >
              <UserRound className="h-4 w-4" />
              My profile
            </Link>
          </nav>

          {/* Theme switch sits immediately left of the three-line account menu;
              both stay pinned to the far right of the bar. */}
          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            {userId && <NotificationBell userId={userId} />}
            <ThemeToggle />

            <div ref={menuRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setMenuOpen((open) => !open)}
                aria-label="Account menu"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                className="tap-target rounded-full text-ink-muted transition-colors hover:bg-sunken hover:text-ink"
              >
                <Menu className="h-5 w-5" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  aria-label="Account"
                  className="absolute right-0 top-full z-50 mt-1.5 w-56 overflow-hidden rounded-lg border border-hairline bg-raised p-1 shadow-raise"
                >
                  <a
                    role="menuitem"
                    href={getWhatsAppSupportUrl(
                      'Hello MySoulmates team, I need help with my account.'
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setMenuOpen(false)}
                    className={menuItemClass}
                  >
                    <MessageCircle className="h-4 w-4 text-trust" />
                    Contact admin
                  </a>
                  <a
                    role="menuitem"
                    href={TELEGRAM_COMMUNITY_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setMenuOpen(false)}
                    className={menuItemClass}
                  >
                    <Send className="h-4 w-4 text-blue-600" />
                    Join Telegram
                  </a>
                  <div className="my-1 h-px bg-hairline" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleSignOut}
                    className={`${menuItemClass} text-brand hover:bg-brand-soft`}
                  >
                    <LogOut className="h-4 w-4" />
                    Log out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 pb-24 md:pb-10">
        <AnnouncementNotice />
        {children}
      </main>

      <ContactPreferenceDialog
        open={needsPreference}
        onClose={() => setNeedsPreference(false)}
        onSaved={() => setNeedsPreference(false)}
      />

      {/* Mobile dock: three destinations, thumb reach */}
      <nav className="md:hidden mobile-dock" aria-label="Member navigation">
        <div className="mx-auto flex w-full max-w-md items-center gap-2">
          <Link
            to="/dashboard"
            className={`flex flex-1 flex-col items-center gap-1 rounded-md py-1.5 text-[0.65rem] font-medium ${
              active === 'discover' ? 'text-brand' : 'text-ink-faint'
            }`}
          >
            <LayoutGrid className="h-[1.15rem] w-[1.15rem]" />
            Discover
          </Link>
          <Link
            to="/plans"
            className={`flex flex-1 flex-col items-center gap-1 rounded-md py-1.5 text-[0.65rem] font-medium ${
              active === 'plans' ? 'text-brand' : 'text-ink-faint'
            }`}
          >
            <Sparkles className="h-[1.15rem] w-[1.15rem]" />
            Plans
          </Link>
          <Link
            to="/me"
            className={`flex flex-1 flex-col items-center gap-1 rounded-md py-1.5 text-[0.65rem] font-medium ${
              active === 'profile' ? 'text-brand' : 'text-ink-faint'
            }`}
          >
            <UserRound className="h-[1.15rem] w-[1.15rem]" />
            My profile
          </Link>
        </div>
      </nav>
    </div>
  );
};
