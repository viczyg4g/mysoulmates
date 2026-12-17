import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Heart, LayoutGrid, MessageCircle, Sparkles, UserRound } from 'lucide-react';
import { sendWelcomeEmail } from '../../services/notify';
import { AnnouncementNotice } from './AnnouncementNotice';
import { ThemeToggle } from './ThemeToggle';
import { NotificationBell } from './NotificationBell';
import { ContactPreferenceDialog } from './ContactPreferenceDialog';
import { AccountMenuButton } from './AccountMenuButton';
import { ForegroundRefresh } from './ForegroundRefresh';
import { unlockNotificationSound } from '../../services/notifications';
import { useMemberIdentity } from '../../hooks/useMemberData';
import { touchPresence } from '../../services/presence';
import { useBadgeStatus, useBadgeLabel } from '../../hooks/useBadge';
import { useLikesOverview } from '../../hooks/useLikes';
import { useChatUnread } from '../../hooks/useChat';
import { BadgeCheck } from './BadgeCheck';
import { playTabTapSound, vibrateTabTap } from '../../services/tabFeedback';
import { LiquidNav, type LiquidTab } from './LiquidNav';

type MemberTab = 'discover' | 'likes' | 'plans' | 'profile' | 'verified' | 'chat';

/**
 * Every tab has exactly one route. The dock highlight is read from the URL, so
 * a page can never light the wrong tab, and only one tab is active at a time.
 */
const TAB_ROUTES: Record<string, MemberTab> = {
  '/dashboard': 'discover',
  '/likes': 'likes',
  '/chat': 'chat',
  '/plans': 'plans',
  '/me': 'profile',
  '/verified': 'verified',
};

function tabForPath(pathname: string): MemberTab | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  const exact = TAB_ROUTES[path];
  if (exact) return exact;
  // A chat thread is still the Chat tab. Nothing else inherits a tab: the page
  // keeps its own declared tab instead.
  if (path.startsWith('/chat/')) return 'chat';
  return null;
}

export interface MemberShellProps {
  children: React.ReactNode;
  /** Optional override; the shared member record is used otherwise. */
  displayName?: string;
  avatarUrl?: string | null;
  planLabel?: string | null;
  active?: 'discover' | 'likes' | 'plans' | 'profile' | 'verified' | 'chat';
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
  active: declaredActive = 'discover',
  showHeader = true,
}) => {
  const location = useLocation();
  // The route wins. `active` only covers member pages that are not a tab, such
  // as /mates/:id or /boost, which belong to Discover.
  const active: MemberTab = tabForPath(location.pathname) ?? declaredActive;
  const [needsPreference, setNeedsPreference] = useState(false);
  const [preferenceAsked, setPreferenceAsked] = useState(false);

  const identity = useMemberIdentity();
  const userId = identity.userId;
  const email = identity.email;
  const badgeStatus = useBadgeStatus(userId);
  const likesOverview = useLikesOverview();
  const unseenLikes = likesOverview.data?.unseen_count ?? 0;
  // Chat replaces the Verified item only while the master chat knob is on, so
  // the nav is unchanged for live members until an admin switches it on.
  const chat = useChatUnread();
  const chatEnabled = chat.data?.enabled ?? false;
  const chatUnread = chat.data?.unread ?? 0;
  const { data: badgeLabelData } = useBadgeLabel();
  const badgeLabel = badgeLabelData || 'Verified';
  const badgeColor = badgeStatus.data?.has_badge ? badgeStatus.data.badge_color || '#3B82F6' : '#3B82F6';
  const badgeCheck = badgeStatus.data?.has_badge ? badgeStatus.data.badge_check_color || '#FFFFFF' : '#FFFFFF';

  // Gentle tap feel on the dock: a short quiet tick and a light Android buzz.
  // The liquid bubble carries the visual feedback now.
  const onDockPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    const tab = (event.target as HTMLElement).closest('a');
    if (!tab) return;
    playTabTapSound();
    vibrateTabTap();
  };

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

  // Presence heartbeat: ~60s while the tab is visible, paused when hidden.
  useEffect(() => {
    if (!userId) return;
    let timer: number | null = null;
    const beat = () => {
      if (!document.hidden) void touchPresence();
    };
    const start = () => {
      if (timer) window.clearInterval(timer);
      timer = window.setInterval(beat, 60000);
    };
    const stop = () => {
      if (timer) {
        window.clearInterval(timer);
        timer = null;
      }
    };
    const onVisibility = () => {
      if (document.hidden) {
        stop();
      } else {
        beat();
        start();
      }
    };
    beat();
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [userId]);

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

  // Same five tabs, order and routes as before. Chat replaces Verified only
  // while the admin chat switch is on.
  const tabs: LiquidTab[] = [
    {
      key: 'discover',
      label: 'Discover',
      to: '/dashboard',
      icon: <LayoutGrid className="h-6 w-6" />,
    },
    {
      key: 'likes',
      label: unseenLikes > 0 ? `Likes, ${unseenLikes} new` : 'Likes',
      to: '/likes',
      icon: <Heart className="h-6 w-6" />,
      badge: unseenLikes > 0 ? unseenLikes : undefined,
    },
    chatEnabled
      ? {
          key: 'chat',
          label: chatUnread > 0 ? `Chat, ${chatUnread} unread` : 'Chat',
          to: '/chat',
          icon: <MessageCircle className="h-6 w-6" />,
          badge: chatUnread > 0 ? chatUnread : undefined,
        }
      : {
          key: 'verified',
          label: badgeLabel,
          to: '/verified',
          icon: (
            <span className="verified-pulse inline-flex h-6 w-6 items-center justify-center rounded-full">
              <BadgeCheck size={24} color={badgeColor} checkColor={badgeCheck} title={badgeLabel} />
            </span>
          ),
          activeIcon: (
            <span className="verified-pulse inline-flex h-6 w-6 items-center justify-center rounded-full">
              <BadgeCheck size={24} color="#FFFFFF" checkColor="#9B2348" title={badgeLabel} />
            </span>
          ),
        },
    {
      key: 'plans',
      label: 'Plans',
      to: '/plans',
      icon: <Sparkles className="h-6 w-6" />,
    },
    {
      key: 'profile',
      label: 'Profile',
      to: '/me',
      icon: <UserRound className="h-6 w-6" />,
    },
  ];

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
              className="group flex min-w-0 items-center gap-3 rounded-full py-1 pl-1 pr-3 transition-colors hover:bg-sunken"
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
                  <span className="flex h-full w-full items-center justify-center text-[0.75rem] font-semibold text-ink-muted">
                    {initials}
                  </span>
                )}
              </span>
              <div className="min-w-0">
                <p
                  data-testid="header-name"
                  className="max-w-[10rem] truncate text-[0.75rem] font-semibold leading-tight text-ink"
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
                  className="max-w-[10rem] truncate text-[0.75rem] leading-tight text-ink-faint"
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
                className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-[0.75rem] font-medium transition-colors ${
                  active === 'discover' ? 'bg-brand-soft text-brand' : 'text-ink-muted hover:bg-sunken hover:text-ink'
                }`}
              >
                <LayoutGrid className="h-4 w-4" />
                Discover
              </Link>
              <Link
                to="/likes"
                aria-label={unseenLikes > 0 ? `Likes, ${unseenLikes} new` : 'Likes'}
                className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-[0.75rem] font-medium transition-colors ${
                  active === 'likes' ? 'bg-brand-soft text-brand' : 'text-ink-muted hover:bg-sunken hover:text-ink'
                }`}
              >
                <Heart className="h-4 w-4" />
                Likes
                {unseenLikes > 0 && (
                  <span className="rounded-full bg-gold-soft px-2 text-[0.75rem] font-bold text-gold">
                    {unseenLikes > 9 ? '9+' : unseenLikes}
                  </span>
                )}
              </Link>
              {chatEnabled ? (
                <Link
                  to="/chat"
                  aria-label={chatUnread > 0 ? `Chat, ${chatUnread} unread` : 'Chat'}
                  className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-[0.75rem] font-medium transition-colors ${
                    active === 'chat'
                      ? 'bg-brand-soft text-brand'
                      : 'text-ink-muted hover:bg-sunken hover:text-ink'
                  }`}
                >
                  <MessageCircle className="h-4 w-4" />
                  Chat
                  {chatUnread > 0 && (
                    <span className="rounded-full bg-brand px-2 text-[0.75rem] font-bold text-white">
                      {chatUnread > 9 ? '9+' : chatUnread}
                    </span>
                  )}
                </Link>
              ) : (
                <Link
                  to="/verified"
                  className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-[0.75rem] font-medium transition-colors hover:bg-sunken hover:text-ink ${
                    active === 'verified' ? 'bg-brand-soft text-brand' : 'text-ink-muted'
                  }`}
                >
                  <span className="verified-pulse inline-flex h-6 w-6 items-center justify-center rounded-full">
                    <BadgeCheck size={24} color={badgeColor} checkColor={badgeCheck} title={badgeLabel} />
                  </span>
                  {badgeLabel}
                </Link>
              )}
              <Link
                to="/plans"
                className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-[0.75rem] font-medium transition-colors ${
                  active === 'plans' ? 'bg-brand-soft text-brand' : 'text-ink-muted hover:bg-sunken hover:text-ink'
                }`}
              >
                <Sparkles className="h-4 w-4" />
                Plans
              </Link>
              <Link
                to="/me"
                className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-[0.75rem] font-medium transition-colors ${
                  active === 'profile' ? 'bg-brand-soft text-brand' : 'text-ink-muted hover:bg-sunken hover:text-ink'
                }`}
              >
                <UserRound className="h-4 w-4" />
                My profile
              </Link>
            </nav>

            {/* Theme switch sits immediately left of the three-line account menu;
                both stay pinned to the far right of the bar. */}
            <div className="flex shrink-0 items-center gap-1 sm:gap-1">
              {userId && <NotificationBell userId={userId} />}
              <ThemeToggle />
              <AccountMenuButton />
            </div>
          </div>
        </header>
      )}

      {/* Clear space for the floating dock, its bump and the active bubble. */}
      <main className="flex-1 pb-[calc(env(safe-area-inset-bottom,0px)+112px)] md:pb-12">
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

      {/* Mobile bottom navigation: floating dark-glass dock with a sliding bubble. */}
      <LiquidNav tabs={tabs} activeKey={active} onPointerDown={onDockPointerDown} />
    </div>
  );
};
