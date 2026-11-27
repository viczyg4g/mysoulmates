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
import { sendWelcomeEmail } from '../../services/notify';
import { TELEGRAM_COMMUNITY_URL, getWhatsAppSupportUrl } from '../../config';
import { AnnouncementNotice } from './AnnouncementNotice';
import { ThemeToggle } from './ThemeToggle';
import { NotificationBell } from './NotificationBell';
import { ContactPreferenceDialog } from './ContactPreferenceDialog';
import { unlockNotificationSound } from '../../services/notifications';
import { useMemberIdentity } from '../../hooks/useMemberData';
import { useBackToClose } from '../../hooks/useBackToClose';
import { clearMemberCaches } from '../../hooks/useMemberData';

export interface MemberShellProps {
  children: React.ReactNode;
  /** Optional override; the shared member record is used otherwise. */
  displayName?: string;
  avatarUrl?: string | null;
  planLabel?: string | null;
  active?: 'discover' | 'plans' | 'profile';
}

/**
 * App shell for signed-in members: compact identity chip at the top-left, one
 * primary destination per tab, and an app-style dock on phones.
 *
 * Identity comes from the shared member cache, so moving between pages never
 * reloads the name, the photo or the plan — and the header can never fall back
 * to "Your account · Member" for a member it already knows.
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
  const [needsPreference, setNeedsPreference] = useState(false);
  const [preferenceAsked, setPreferenceAsked] = useState(false);

  const identity = useMemberIdentity();
  const userId = identity.userId;
  const email = identity.email;

  // Phone BACK closes the account menu before it leaves the page.
  useBackToClose(menuOpen, () => setMenuOpen(false));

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
    if (!email) return;
    sendWelcomeEmail(email);
  }, [email]);

  // Members who joined before contact preferences existed choose once here.
  // Closing the prompt keeps the protective default.
  useEffect(() => {
    if (preferenceAsked || !identity.profile) return;
    setPreferenceAsked(true);
    if (!identity.profile.contact_preference_set) setNeedsPreference(true);
  }, [identity.profile, preferenceAsked]);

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

  const handleSignOut = async () => {
    setMenuOpen(false);
    // Nothing private may be shown after BACK from the signed-out page.
    clearMemberCaches();
    await signOutMember();
    navigate('/', { replace: true });
  };

  const name = displayName || identity.name;
  const photo = avatarUrl !== undefined ? avatarUrl : identity.photoUrl;
  const plan = planLabel !== undefined ? planLabel : identity.planLabel;
  const emailHint = email ? email.split('@')[0] : null;

  const initials = (name || emailHint || 'M')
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
                  width={36}
                  height={36}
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
              <p
                data-testid="header-name"
                className="max-w-[8.5rem] truncate text-[0.82rem] font-semibold leading-tight text-ink"
              >
                {name ?? (
                  <span
                    aria-hidden
                    className="inline-block h-3 w-16 animate-pulse rounded bg-sunken"
                  />
                )}
              </p>
              <p
                data-testid="header-plan"
                className="max-w-[8.5rem] truncate text-[0.66rem] leading-tight text-ink-faint"
              >
                {plan ?? (
                  <span
                    aria-hidden
                    className="mt-1 inline-block h-2 w-12 animate-pulse rounded bg-sunken"
                  />
                )}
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
