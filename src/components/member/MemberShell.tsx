import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LayoutGrid, Sparkles, UserRound } from 'lucide-react';
import { sendWelcomeEmail } from '../../services/notify';
import { AnnouncementNotice } from './AnnouncementNotice';
import { ThemeToggle } from './ThemeToggle';
import { NotificationBell } from './NotificationBell';
import { ContactPreferenceDialog } from './ContactPreferenceDialog';
import { AccountMenuButton } from './AccountMenuButton';
import { ForegroundRefresh } from './ForegroundRefresh';
import { unlockNotificationSound } from '../../services/notifications';
import { useMemberIdentity } from '../../hooks/useMemberData';
import { useAutoHideDock } from '../../hooks/useAutoHideDock';

export interface MemberShellProps {
  children: React.ReactNode;
  /** Optional override; the shared member record is used otherwise. */
  displayName?: string;
  avatarUrl?: string | null;
  planLabel?: string | null;
  active?: 'discover' | 'plans' | 'profile';
  /**
   * Draw the compact member bar at the top. Discover turns it off: its own
   * photo hero carries the same controls, so the app never shows two bars.
   */
  showHeader?: boolean;
}

/**
 * App shell for signed-in members: compact identity chip at the top-left, one
 * primary destination per tab, and a floating app-style dock on phones.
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
  showHeader = true,
}) => {
  const [needsPreference, setNeedsPreference] = useState(false);
  const [preferenceAsked, setPreferenceAsked] = useState(false);
  // The dock steps out of the way while the member reads downwards.
  const dockRef = useAutoHideDock<HTMLElement>();

  const identity = useMemberIdentity();
  const userId = identity.userId;
  const email = identity.email;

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

  return (
    <div className="app-shell bg-ivory text-ink">
      {showHeader && (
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
              <AccountMenuButton />
            </div>
          </div>
        </header>
      )}

      {/* The dock floats 1.5rem above the bottom edge and is 68px tall, so every
          page keeps at least that much clear space under its last control. */}
      <main className="flex-1 pb-[calc(env(safe-area-inset-bottom,0px)+9.5rem)] md:pb-10">
        {/* Fresh plan / notifications when the app comes back to the foreground. */}
        <ForegroundRefresh />
        <AnnouncementNotice />
        {children}
      </main>

      <ContactPreferenceDialog
        open={needsPreference}
        onClose={() => setNeedsPreference(false)}
        onSaved={() => setNeedsPreference(false)}
      />

      {/* Mobile dock: a floating glass bar, three destinations, thumb reach */}
      <nav
        ref={dockRef}
        data-hidden="false"
        className="md:hidden member-dock"
        aria-label="Member navigation"
      >
        <div className="flex h-full items-center justify-between gap-1 px-1.5">
          <Link
            to="/dashboard"
            aria-current={active === 'discover' ? 'page' : undefined}
            className={`flex min-h-[52px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-1 text-[0.68rem] font-semibold transition-colors ${
              active === 'discover' ? 'text-brand' : 'text-ink-muted'
            }`}
          >
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                active === 'discover' ? 'bg-brand text-white shadow-raise' : 'text-ink-muted'
              }`}
            >
              <LayoutGrid className="h-[1.15rem] w-[1.15rem]" />
            </span>
            Discover
          </Link>
          <Link
            to="/plans"
            aria-current={active === 'plans' ? 'page' : undefined}
            className={`flex min-h-[52px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-1 text-[0.68rem] font-semibold transition-colors ${
              active === 'plans' ? 'text-brand' : 'text-ink-muted'
            }`}
          >
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                active === 'plans' ? 'bg-brand text-white shadow-raise' : 'text-ink-muted'
              }`}
            >
              <Sparkles className="h-[1.15rem] w-[1.15rem]" />
            </span>
            Plans
          </Link>
          <Link
            to="/me"
            aria-current={active === 'profile' ? 'page' : undefined}
            className={`flex min-h-[52px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-1 text-[0.68rem] font-semibold transition-colors ${
              active === 'profile' ? 'text-brand' : 'text-ink-muted'
            }`}
          >
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                active === 'profile' ? 'bg-brand text-white shadow-raise' : 'text-ink-muted'
              }`}
            >
              <UserRound className="h-[1.15rem] w-[1.15rem]" />
            </span>
            My profile
          </Link>
        </div>
      </nav>
    </div>
  );
};
