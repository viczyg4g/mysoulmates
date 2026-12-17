import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Heart,
  LayoutGrid,
  Loader2,
  Lock,
  MapPin,
  Plus,
  Search,
  Sparkles,
  UserRound,
  X,
  Zap,
} from 'lucide-react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, m as motion, useReducedMotion } from 'motion/react';
import { MemberShell } from '../../components/member/MemberShell';
import { BadgeCheck } from '../../components/member/BadgeCheck';
import { VerifiedBadgeSheet } from '../../components/member/VerifiedBadgeSheet';
import { PullToRefresh } from '../../components/member/PullToRefresh';
import { MemberPhoto } from '../../components/member/MemberPhoto';
import { SwipePager } from '../../components/member/SwipePager';
import { SuggestionsPager, type SuggestionMate } from '../../components/member/SuggestionsPager';
import { LocationChip } from '../../components/member/LocationChip';
import { CountryChip } from '../../components/member/CountryChip';
import { IntentionFilterChip } from '../../components/member/IntentionFilterChip';
import { MotionLink } from '../../components/ui/motion-controls';
import { retireCountryTip } from '../../utils/countryTip';
import { IntentionPicker } from '../../components/member/IntentionPicker';
import { IntentionTag } from '../../components/member/IntentionTag';
import { ProfileCardViewer, type CardMate } from '../../components/member/ProfileCardViewer';
import { MateSearchBar } from '../../components/member/MateSearchBar';
import { NotificationBell } from '../../components/member/NotificationBell';
import { fetchBoostStatus, formatBoostClock } from '../../services/boost';
import { AccountMenuButton } from '../../components/member/AccountMenuButton';
import { useBadgeColors, useBadgeStatus } from '../../hooks/useBadge';
import { memberKeys } from '../../lib/queryClient';
import { useMemberIdentity } from '../../hooks/useMemberData';
import { useBackToClose } from '../../hooks/useBackToClose';
import {
  ALL_LOCATIONS,
  FREE_CONNECTIONS,
  fetchDailySuggestions,
  fetchMateFeed,
  invalidateProfileCache,
  matchMates,
  searchMates,
  signedPhotoUrls,
  type MateFeedCard,
  type MateMatchCard,
  type MateSearchCard,
} from '../../services/memberProfile';
import { fetchOnlineNowFeed } from '../../services/presence';
import {
  fetchIntentionFeed,
  intentionKeys,
  setMyIntention,
  useIntentionOptions,
  type IntentionTagValue,
} from '../../services/intentions';
import { EMPTY_MATE_SEARCH, type MateSearchValues } from '../../utils/mateSearch';
import { dayKey } from '../../utils/dailyShuffle';
import {
  beginHintSession,
  locationHintAllowed,
  markLocationOpened,
} from '../../utils/onboardingHints';
import { useOnboardingHintsEnabled } from '../../services/onboardingHints';

interface MateView extends MateFeedCard {
  photoUrl: string | null;
}

interface SearchResultView extends MateSearchCard {
  photoUrl: string | null;
}

interface MatchView extends MateMatchCard {
  photoUrl: string | null;
}

/** Only the fields a tile draws, so feed cards and search results share it. */
interface TileMate {
  id: string;
  full_name: string;
  age: number;
  occupation: string;
  state_of_residence: string;
  photoUrl: string | null;
  verified?: boolean;
  online?: boolean;
  badgeColor?: string | null;
  badgeCheckColor?: string | null;
  badgeName?: string | null;
  badgePlan?: string | null;
  intention?: IntentionTagValue | null;
}

/** Six cards a page: two columns of three on a phone, three by two above it. */
const PAGE_SIZE = 6;
/** Remembers the one-time "swipe to see more" hint. */
const SWIPE_HINT_KEY = 'mysoulmates:discover-swipe-hint';

/** The round glass controls that sit on top of the hero photo. */
const GLASS_BUTTON =
  'relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full glass-photo text-white transition-colors hover:bg-white/25';

function LockedTile({
  mate,
  onOpen,
  deferred = false,
}: {
  mate: TileMate;
  onOpen: () => void;
  deferred?: boolean;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.button
      type="button"
      onClick={onOpen}
      aria-label="Locked profile — subscribe to open"
      whileTap={reduce ? undefined : { y: -3, scale: 1.012 }}
      transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
      className="group relative block aspect-[7/10] w-full overflow-hidden rounded-[24px] bg-sunken text-left shadow-raise ring-1 ring-black/5"
    >
      <MemberPhoto
        src={mate.photoUrl}
        alt=""
        name={mate.full_name}
        deferred={deferred}
        className="scale-[1.04] blur-[3px] transition-transform duration-500 group-hover:scale-[1.07]"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-scrim/90 via-scrim/45 to-scrim/10" />
      <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full glass-photo-flat px-3 py-1 text-[0.75rem] font-semibold uppercase tracking-[0.08em]">
        <Lock className="h-3 w-3" /> Locked
      </span>
      <span className="absolute inset-x-3 bottom-3 flex items-center gap-2 text-[0.75rem] font-semibold text-white">
        <Lock className="h-3.5 w-3.5 shrink-0" />
        Subscribe to open
      </span>
    </motion.button>
  );
}

function MateTile({
  mate,
  onOpen,
  onPrefetch,
  onBadgeClick,
  delay = 0,
  eager = false,
  deferred = false,
  boosted = false,
}: {
  mate: TileMate;
  onOpen: () => void;
  onPrefetch?: () => void;
  onBadgeClick?: () => void;
  delay?: number;
  /** First visible row: fetched with high priority instead of lazily. */
  eager?: boolean;
  /** A page waiting off screen: hold the photo until the first page is up. */
  deferred?: boolean;
  /** A paid Boost: a thin gold border and glow, and nothing else. */
  boosted?: boolean;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.button
      type="button"
      onClick={onOpen}
      onPointerEnter={onPrefetch}
      onTouchStart={onPrefetch}
      onFocus={onPrefetch}
      data-boosted={boosted ? 'true' : undefined}
      initial={reduce ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      whileTap={reduce ? undefined : { y: -3, scale: 1.012 }}
      transition={{
        duration: 0.32,
        delay: delay / 1000,
        ease: [0.22, 1, 0.36, 1],
      }}
      className={`group relative block aspect-[7/10] w-full overflow-hidden rounded-[24px] bg-sunken text-left shadow-raise ${
        boosted ? 'boost-card' : 'ring-1 ring-black/5'
      }`}
    >
      <MemberPhoto
        src={mate.photoUrl}
        alt={mate.full_name}
        name={mate.full_name}
        eager={eager}
        deferred={deferred}
        className="transition-transform duration-500 group-hover:scale-[1.03]"
      />

      {mate.online && (
        <span
          aria-label="Online now"
          className="absolute right-3 top-3 z-10 flex h-3 w-3"
        >
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white" />
        </span>
      )}

      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-scrim via-scrim/55 to-transparent" />

      <div className="absolute inset-x-3 bottom-3 text-white">
        <p className="flex items-center gap-2 truncate font-display text-[1.05rem] font-semibold leading-tight tracking-[-0.01em]">
          {mate.full_name.split(' ')[0]}, {mate.age}
          {mate.verified && (
            <span
              role="button"
              tabIndex={0}
              aria-label={mate.badgeColor ? 'See this badge' : 'Verified badge'}
              onClick={(event) => {
                event.stopPropagation();
                onBadgeClick?.();
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  event.stopPropagation();
                  onBadgeClick?.();
                }
              }}
              className="inline-flex shrink-0 rounded-full"
            >
              <BadgeCheck
                size={14}
                color={mate.badgeColor || '#3B82F6'}
                checkColor={mate.badgeCheckColor || '#FFFFFF'}
              />
            </span>
          )}
        </p>
        <p className="mt-1 truncate text-[0.75rem] leading-snug text-white/80">{mate.occupation}</p>
        <span
          data-testid="card-state"
          className="mt-2 inline-flex max-w-full items-center gap-1 rounded-full glass-photo-flat px-2 py-1 text-[0.75rem] font-medium"
        >
          <MapPin className="h-3 w-3 shrink-0" />
          <span className="truncate">{mate.state_of_residence}</span>
        </span>
        {mate.intention?.label && (
          <div className="mt-1">
            <IntentionTag intention={mate.intention} tone="photo" />
          </div>
        )}
      </div>
    </motion.button>
  );
}

/** Card placeholders that hold the grid's shape while a feed loads. */
function CardSkeletons({ count = PAGE_SIZE }: { count?: number }) {
  return (
    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3" aria-hidden>
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          className="skeleton aspect-[7/10] w-full rounded-[24px] ring-1 ring-black/5"
        />
      ))}
    </div>
  );
}

/**
 * Connections, shown once: the number used, the bar, what is left. Free
 * members get their own line and the path to Plans in the same card.
 */
function ConnectionsCard({
  subscribed,
  used,
  allowance,
  unlimited,
  planName,
  expiresAt,
  collapsed,
  hintSeen,
  onToggle,
}: {
  subscribed: boolean | null;
  used: number;
  allowance: number;
  unlimited: boolean;
  planName?: string | null;
  expiresAt?: string | null;
  collapsed: boolean;
  hintSeen: boolean;
  onToggle: () => void;
}) {
  const reduce = useReducedMotion();
  const { userId: cardUserId } = useMemberIdentity();
  const left = Math.max(allowance - used, 0);

  // Boost status for the equal BOOST block.
  const boostQuery = useQuery({
    queryKey: ['boost-status', cardUserId ?? 'anonymous'],
    queryFn: fetchBoostStatus,
    enabled: Boolean(cardUserId),
    staleTime: 30 * 1000,
    refetchOnWindowFocus: true,
    retry: 0,
  });
  const boostStatus = boostQuery.data ?? null;
  const boostEndsAt = boostStatus?.ends_at ? new Date(boostStatus.ends_at).getTime() : null;
  const boostStartsAt = boostStatus?.starts_at ? new Date(boostStatus.starts_at).getTime() : null;
  const [boostNow, setBoostNow] = useState(() => Date.now());
  useEffect(() => {
    if (!boostStatus?.active || !boostEndsAt) return;
    const timer = window.setInterval(() => setBoostNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [boostStatus?.active, boostEndsAt]);
  const boostRemaining = boostEndsAt ? Math.max(boostEndsAt - boostNow, 0) : 0;
  const boostTotal = boostEndsAt && boostStartsAt ? Math.max(boostEndsAt - boostStartsAt, 1) : 1;
  const boostPercentLeft = Math.max(0, Math.min(100, Math.round((boostRemaining / boostTotal) * 100)));
  const boostRunning = Boolean(boostStatus?.active) && boostRemaining > 0;
  const boostPending = boostQuery.isPending;
  // Re-sync when the countdown reaches zero.
  useEffect(() => {
    if (!boostStatus?.active || !boostEndsAt || boostRemaining > 0) return;
    void boostQuery.refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boostRemaining, boostStatus?.active, boostEndsAt]);

  const toggle = onToggle;

  const planLabel = planName || (subscribed === false ? 'Free' : subscribed ? 'Member' : 'Free');

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (unlimited || subscribed === false || !expiresAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, [unlimited, subscribed, expiresAt]);

  const resetLabel = useMemo(() => {
    if (unlimited || subscribed === false || !expiresAt) return null;
    const ms = new Date(expiresAt).getTime() - now;
    if (ms <= 0) return null;
    const days = Math.floor(ms / 86400000);
    if (days >= 1) return `Resets in ${days}d`;
    const hours = Math.floor(ms / 3600000);
    if (hours >= 1) return `Resets in ${hours}h`;
    const mins = Math.max(1, Math.floor(ms / 60000));
    return `Resets in ${mins}m`;
  }, [unlimited, subscribed, expiresAt, now]);

  const value = unlimited ? 'Unlimited' : `${left} of ${allowance} left`;
  const barPercent = unlimited
    ? 100
    : allowance > 0
      ? Math.min(100, Math.round((left / allowance) * 100))
      : 0;

  return (
    <div className="glass relative w-full rounded-2xl p-4 shadow-raise sm:p-5">
      <button
        type="button"
        onClick={toggle}
        aria-label={collapsed ? 'Expand' : 'Collapse'}
        className="absolute right-2 top-2 z-10 flex h-11 w-11 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-sunken hover:text-ink focus-visible:ring-2 focus-visible:ring-brand/30"
      >
        {collapsed ? <ChevronDown className="h-5 w-5" /> : <ChevronUp className="h-5 w-5" />}
      </button>

      {!collapsed && !hintSeen && (
        <span className="absolute right-14 top-3 text-[0.75rem] text-ink-faint">tap to shrink</span>
      )}

      <motion.div
        className="overflow-hidden"
        initial={false}
        animate={{ height: collapsed ? 54 : 'auto' }}
        transition={reduce ? { duration: 0 } : { duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      >
        {collapsed ? (
          <div className="flex h-[54px] items-center gap-3 pr-12">
            <Link
              to="/plans"
              className="inline-flex min-h-[44px] items-center gap-1 text-[0.75rem] font-semibold text-ink"
            >
              ♡ {planLabel}
            </Link>
            <span className="text-ink-faint">·</span>
            <Link
              to="/boost"
              className="inline-flex min-h-[44px] items-center gap-1 text-[0.75rem] font-semibold text-brand"
            >
              ⚡ Boost
            </Link>
          </div>
        ) : (
          <div className="space-y-3 pr-10">
            {/* CONNECTIONS block */}
            {subscribed === null ? (
              <div className="space-y-2" aria-hidden>
                <div className="skeleton h-3 w-24 rounded-full" />
                <div className="skeleton h-7 w-16 rounded-md" />
              </div>
            ) : (
              <Link to="/plans" className="block rounded-xl transition-colors hover:bg-sunken/40">
                <p className="inline-flex items-center gap-2 text-[0.75rem] font-semibold uppercase tracking-[0.12em] text-ink-faint">
                  <Heart className="h-3.5 w-3.5 text-brand" />
                  CONNECTIONS
                  {subscribed === false && (
                    <span className="ml-1 rounded-full bg-sunken px-2 py-1 text-[0.75rem] font-semibold normal-case tracking-normal text-ink-muted">
                      Free
                    </span>
                  )}
                </p>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span
                    data-testid="connections-used"
                    className="font-display text-[1.5rem] font-semibold leading-none tracking-[-0.02em] text-ink"
                  >
                    {value}
                  </span>
                  <span className="text-ink-faint">›</span>
                </div>

                {!unlimited && (
                  <div
                    className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-sunken"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={allowance}
                    aria-valuenow={left}
                    aria-label="Connections left"
                  >
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-brand to-[#c8557a] transition-[width] duration-500"
                      style={{ width: `${barPercent}%` }}
                    />
                  </div>
                )}

                <p className="mt-2 text-[0.75rem] leading-snug text-ink-muted">
                  {unlimited
                    ? 'You have unlimited connections.'
                    : resetLabel
                      ? resetLabel
                      : left > 0
                        ? `${left} left · browse freely`
                        : 'All connections used. People you connected with stay open.'}
                </p>
              </Link>
            )}

            {/* BOOST block */}
            {boostPending ? (
              <div className="space-y-2" aria-hidden>
                <div className="skeleton h-3 w-16 rounded-full" />
                <div className="skeleton h-7 w-24 rounded-md" />
              </div>
            ) : (
              <Link to="/boost" className="block rounded-xl transition-colors hover:bg-sunken/40">
                <p className="inline-flex items-center gap-2 text-[0.75rem] font-semibold uppercase tracking-[0.12em] text-ink-faint">
                  <Zap className="h-3.5 w-3.5" style={{ color: '#F5B544' }} />
                  BOOST
                </p>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="font-display text-[1rem] font-semibold leading-none tracking-[-0.02em] text-brand">
                    {boostRunning ? `Boosted · ${formatBoostClock(boostRemaining)}` : 'Boost now'}
                  </span>
                  <span className="text-ink-faint text-[0.875rem]">›</span>
                </div>

                {boostRunning && (
                  <div
                    className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-sunken"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={boostPercentLeft}
                    aria-label="Boost time remaining"
                  >
                    <div
                      className="h-full rounded-full transition-[width] duration-1000 ease-linear"
                      style={{ width: `${boostPercentLeft}%`, backgroundColor: '#F5B544' }}
                    />
                  </div>
                )}

                {boostRunning && (
                  <p className="mt-2 text-[0.75rem] leading-snug text-ink-muted">
                    {boostPercentLeft}% left · shown first
                  </p>
                )}
              </Link>
            )}
          </div>
        )}
      </motion.div>
    </div>
  );
}

const FILTER_PARAMS = ['minAge', 'maxAge', 'state', 'genotype', 'q', 'verified'] as const;

/** The one-time "choose your intention" prompt, remembered per device. */
const INTENTION_PROMPT_KEY = 'mysoulmates:intention-prompted';

function filtersFrom(params: URLSearchParams): MateSearchValues {
  return {
    minAge: params.get('minAge') ?? '',
    maxAge: params.get('maxAge') ?? '',
    state: params.get('state') ?? '',
    genotype: params.get('genotype') ?? '',
    keywords: params.get('q') ?? '',
    verified: params.get('verified') === '1',
  };
}

function filterSignature(filters: MateSearchValues): string {
  return JSON.stringify([
    filters.minAge,
    filters.maxAge,
    filters.state,
    filters.genotype,
    filters.keywords,
    filters.verified,
  ]);
}

function toFilters(filters: MateSearchValues) {
  return {
    minAge: filters.minAge ? Number(filters.minAge) : null,
    maxAge: filters.maxAge ? Number(filters.maxAge) : null,
    states: filters.state ? [filters.state] : null,
    genotypes: filters.genotype ? [filters.genotype] : null,
    keywords: filters.keywords || null,
    verified: filters.verified,
  };
}

export const MemberDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const identity = useMemberIdentity();
  const profile = identity.profile;
  const ownBadge = useBadgeStatus(identity.userId);
  const reduceMotion = useReducedMotion();

  // Collapsible Connections/Boost card state, persisted per member.
  const memberUserId = identity.userId;
  const connectionsStorageKey = `mysoulmates:connections-collapsed:${memberUserId ?? 'anon'}`;
  const connectionsHintKey = `mysoulmates:connections-collapse-hint:${memberUserId ?? 'anon'}`;
  const [connectionsCollapsed, setConnectionsCollapsedState] = useState(() => {
    try {
      return window.localStorage.getItem(connectionsStorageKey) === '1';
    } catch {
      return false;
    }
  });
  const [connectionsHintSeen, setConnectionsHintSeen] = useState(() => {
    try {
      return window.localStorage.getItem(connectionsHintKey) === '1';
    } catch {
      return true;
    }
  });
  const connectionsCollapsedByScroll = useRef(false);

  const setConnectionsCollapsed = useCallback((next: boolean) => {
    setConnectionsCollapsedState(next);
    try {
      window.localStorage.setItem(connectionsStorageKey, next ? '1' : '0');
      if (next) window.localStorage.setItem(connectionsHintKey, '1');
    } catch {
      /* private mode */
    }
    if (next) setConnectionsHintSeen(true);
  }, [connectionsStorageKey, connectionsHintKey]);

  const toggleConnectionsCollapsed = useCallback(() => {
    connectionsCollapsedByScroll.current = false;
    setConnectionsCollapsed(!connectionsCollapsed);
  }, [connectionsCollapsed, setConnectionsCollapsed]);

  // Auto-collapse on scroll: collapse when browsing profiles, expand at top.
  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      if (y > 80) {
        if (!connectionsCollapsed) {
          connectionsCollapsedByScroll.current = true;
          setConnectionsCollapsed(true);
        }
      } else {
        if (connectionsCollapsedByScroll.current) {
          connectionsCollapsedByScroll.current = false;
          setConnectionsCollapsed(false);
        }
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [connectionsCollapsed, setConnectionsCollapsed]);

  // One-time "tap to shrink" hint auto-hides after a few seconds.
  useEffect(() => {
    if (connectionsCollapsed || connectionsHintSeen) return;
    const timer = window.setTimeout(() => setConnectionsHintSeen(true), 5000);
    return () => window.clearTimeout(timer);
  }, [connectionsCollapsed, connectionsHintSeen]);

  // The two onboarding cues: the suggestions peek (inside the pager) and the
  // location shine/caption. Both are retired locally once the member has
  // learned them, and by the admin switch for everybody.
  const hints = useOnboardingHintsEnabled();
  const [hintState] = useState(() => beginHintSession());
  const [locationShine, setLocationShine] = useState(
    () => locationHintAllowed(hintState)
  );
  const [locationCaption, setLocationCaption] = useState(
    () => locationHintAllowed(hintState)
  );

  useEffect(() => {
    if (hints.ready && !hints.enabled) {
      setLocationShine(false);
      setLocationCaption(false);
    }
  }, [hints.ready, hints.enabled]);

  // The caption is a one-time nudge, not a permanent label.
  useEffect(() => {
    if (!locationCaption) return;
    const timer = window.setTimeout(() => setLocationCaption(false), 7000);
    return () => window.clearTimeout(timer);
  }, [locationCaption]);

  const dismissLocationHint = useCallback(() => {
    markLocationOpened();
    setLocationShine(false);
    setLocationCaption(false);
  }, []);

  const [searchParams, setSearchParams] = useSearchParams();

  /** The results view lives in the URL, so a reload or BACK restores it. */
  const view = searchParams.get('view');
  const filters = useMemo(() => filtersFrom(searchParams), [searchParams]);
  const signature = useMemo(() => filterSignature(filters), [filters]);
  const hasFilters = useMemo(() => Object.values(filters).some(Boolean), [filters]);

  const [lockedPrompt, setLockedPrompt] = useState(false);
  const [intentionPrompt, setIntentionPrompt] = useState(false);
  const [promptDraft, setPromptDraft] = useState<string | null>(null);
  const [promptSaving, setPromptSaving] = useState(false);
  const [promptError, setPromptError] = useState<string | null>(null);
  const [badgeMate, setBadgeMate] = useState<TileMate | null>(null);
  useBackToClose(lockedPrompt, () => setLockedPrompt(false));

  useEffect(() => {
    document.title = 'Your matches | MySoulmates';
  }, []);

  // Signed out members go to the sign-in screen and come straight back.
  useEffect(() => {
    if (identity.loading) return;
    if (identity.userId) return;
    navigate('/login?next=/dashboard', { replace: true });
  }, [identity.loading, identity.userId, navigate]);

  useEffect(() => {
    if (identity.needsProfileSetup) navigate('/profile-setup', { replace: true });
  }, [identity.needsProfileSetup, navigate]);

  /** Where the feed looks: an explicit pick from the URL, else home state. */
  const homeState = profile?.state_of_residence?.trim() || '';
  const explicitLocation = searchParams.has('location');
  const feedState = explicitLocation ? searchParams.get('location') || '' : homeState;
  const feedReady = explicitLocation || Boolean(profile);
  /** "Other locations (all)": every state, same ranking, same paywall. */
  const allLocations = feedState === ALL_LOCATIONS;

  // The feed is cached per location, so coming BACK re-renders the same cards
  // in the same commit — no spinner, no refetch inside staleTime.
  const verifiedOnly = searchParams.get('verified') === '1';
  const feedQuery = useQuery({
    queryKey: memberKeys.discover(feedState, verifiedOnly),
    queryFn: async () => {
      const { cards, error } = await fetchMateFeed(feedState, 200, {
        planActive: identity.plan?.active === true,
        verifiedOnly,
      });
      if (error) throw new Error(error);
      const photoUrls = await signedPhotoUrls(cards.map((card) => card.photo_path));
      return cards.map((card) => ({
        ...card,
        photoUrl: card.photo_path ? photoUrls[card.photo_path] ?? null : null,
      })) as MateView[];
    },
    enabled: feedReady,
    placeholderData: keepPreviousData,
  });

  const mates = feedQuery.data ?? [];

  const onlineQuery = useQuery({
    queryKey: ['online-now', feedState, verifiedOnly],
    queryFn: async () => {
      const { cards, error } = await fetchOnlineNowFeed({
        state: feedState,
        verifiedOnly,
        limit: 20,
      });
      if (error) throw new Error(error);
      return cards;
    },
    enabled: feedReady,
    staleTime: 60 * 1000,
    refetchInterval: 60 * 1000,
  });
  const onlineMates = (onlineQuery.data ?? []) as MateView[];
  const badgeColors = useBadgeColors(mates.map((mate) => mate.id));
  const feedError = feedQuery.error ? (feedQuery.error as Error).message : null;
  /** True only when there is nothing cached at all to draw. */
  const feedPending = feedQuery.isPending;

  const searchQuery = useQuery({
    queryKey: memberKeys.search(signature),
    queryFn: async () => {
      const { results, error } = await searchMates(toFilters(filters));
      if (error) throw new Error(error);
      const urls = await signedPhotoUrls(results.map((card) => card.photo_path));
      return results.map((card) => ({
        ...card,
        photoUrl: card.photo_path ? urls[card.photo_path] ?? null : null,
      })) as SearchResultView[];
    },
    enabled: view === 'results' && hasFilters,
    placeholderData: keepPreviousData,
  });

  const matchQuery = useQuery({
    queryKey: memberKeys.match(signature),
    queryFn: async () => {
      const { matches: ranked, error } = await matchMates(toFilters(filters));
      if (error) throw new Error(error);
      const urls = await signedPhotoUrls(ranked.map((card) => card.photo_path));
      return ranked.map((card) => ({
        ...card,
        photoUrl: card.photo_path ? urls[card.photo_path] ?? null : null,
      })) as MatchView[];
    },
    enabled: view === 'match',
    placeholderData: keepPreviousData,
  });

  /*
   * Intention filtering. The choice lives in the URL (`?intention=<id>`), like
   * every other Discover filter, so BACK and a reload restore the same grid.
   */
  const intentions = useIntentionOptions();
  const intentionFilter = searchParams.get('intention');
  const activeIntention = intentionFilter
    ? intentions.options.find((option) => option.id === intentionFilter) ?? null
    : null;

  const intentionQuery = useQuery({
    queryKey: intentionKeys.feed(intentionFilter ?? '', feedState),
    queryFn: async () => {
      const { cards, error } = await fetchIntentionFeed(intentionFilter as string, feedState);
      if (error) throw new Error(error);
      const urls = await signedPhotoUrls(cards.map((card) => card.photo_path));
      return cards.map((card) => ({
        ...card,
        photoUrl: card.photo_path ? urls[card.photo_path] ?? null : null,
      })) as MateView[];
    },
    enabled: Boolean(intentionFilter) && feedReady,
    placeholderData: keepPreviousData,
  });

  const intentionMates = intentionQuery.data ?? [];

  /* A hidden intention leaves the pickers: drop a stale filter from the URL. */
  useEffect(() => {
    if (!intentionFilter || !intentions.ready) return;
    if (intentions.options.some((option) => option.id === intentionFilter)) return;
    const params = new URLSearchParams(searchParams);
    params.delete('intention');
    params.delete('page');
    setSearchParams(params, { replace: true });
  }, [intentionFilter, intentions.ready, intentions.options, searchParams, setSearchParams]);

  const setIntention = (id: string | null) => {
    const params = new URLSearchParams(searchParams);
    if (id) params.set('intention', id);
    else params.delete('intention');
    params.delete('page');
    params.delete('view');
    for (const key of FILTER_PARAMS) params.delete(key);
    setSearchParams(params, { replace: true });
  };

  /*
   * Members who joined before this feature have no tag. They are asked once on
   * their next visit; the prompt never comes back after a choice or a skip.
   */
  const dismissIntentionPrompt = () => {
    setIntentionPrompt(false);
    try {
      window.localStorage.setItem(INTENTION_PROMPT_KEY, '1');
    } catch {
      /* private mode: it may ask again next visit */
    }
  };

  const savePromptIntention = async () => {
    if (!promptDraft || promptSaving) return;
    setPromptSaving(true);
    setPromptError(null);

    const result = await setMyIntention(promptDraft);
    setPromptSaving(false);

    if (!result.ok) {
      setPromptError(result.error || 'Your intention could not be saved. Please try again.');
      return;
    }

    invalidateProfileCache();
    identity.refresh();
    dismissIntentionPrompt();
  };

  useEffect(() => {
    if (intentionPrompt) return;
    if (!profile || !intentions.ready || !intentions.enabled) return;
    if (intentions.options.length === 0 || profile.intention_id) return;
    try {
      if (window.localStorage.getItem(INTENTION_PROMPT_KEY) === '1') return;
    } catch {
      return;
    }
    setIntentionPrompt(true);
  }, [intentionPrompt, profile, intentions.ready, intentions.enabled, intentions.options.length]);

  /**
   * Page from the URL. Page 1 is the clean `/dashboard`; `?page=2` is the
   * second page. Stored 0-based internally, so the feed slice stays simple.
   */
  const rawPage = Math.max(Number(searchParams.get('page') || '1') || 1, 1) - 1;
  const setPage = (next: number) => {
    const params = new URLSearchParams(searchParams);
    if (next <= 0) params.delete('page');
    else params.set('page', String(next + 1));
    setSearchParams(params, { replace: true });
  };

  const setLocation = (value: string, keepFilters = false) => {
    const params = new URLSearchParams(keepFilters ? searchParams : {});
    if (value) params.set('location', value);
    params.delete('page');
    setSearchParams(params, { replace: true });
  };

  const openView = (kind: 'results' | 'match', values: MateSearchValues) => {
    const params = new URLSearchParams(searchParams);
    params.set('view', kind);
    params.delete('page');
    params.set('minAge', values.minAge);
    params.set('maxAge', values.maxAge);
    params.set('state', values.state);
    params.set('genotype', values.genotype);
    params.set('q', values.keywords);
    if (values.verified) params.set('verified', '1'); else params.delete('verified');
    for (const key of FILTER_PARAMS) if (!params.get(key)) params.delete(key);
    navigate({ search: params.toString() }, { state: { ...(history.state || {}), fromGrid: true } });
  };

  const closeView = () => {
    // A view opened from the grid pushed one entry; BACK pops it again.
    if ((history.state as { fromGrid?: boolean } | null)?.fromGrid) {
      navigate(-1);
      return;
    }
    const params = new URLSearchParams(searchParams);
    params.delete('view');
    for (const key of FILTER_PARAMS) params.delete(key);
    setSearchParams(params, { replace: true });
  };

  /**
   * The profile card overlay: the SAME ordered list the grid is showing, and
   * the person whose tile was tapped. Opening a card is a route change no
   * more — the grid stays exactly where it is behind the card.
   */
  const [deck, setDeck] = useState<{ mates: CardMate[]; startId: string } | null>(null);

  /** Put the tile in the cache and open its card over the grid at once. */
  const openMate = (mate: CardMate, list: CardMate[]) => {
    queryClient.setQueryData(memberKeys.mateCard(mate.id), mate);
    setDeck({ mates: list, startId: mate.id });
  };

  /**
   * Warming the tile data costs nothing. The full profile is deliberately NOT
   * prefetched: `member_mate_detail` is what consumes a connection, so only an
   * explicit tap may call it.
   */
  const prefetchMate = (mate: TileMate) => {
    if (queryClient.getQueryData(memberKeys.mateCard(mate.id))) return;
    queryClient.setQueryData(memberKeys.mateCard(mate.id), mate);
  };

  const plan = identity.plan;
  const subscribed: boolean | null = plan ? plan.active : null;
  const planName = plan?.planName ?? null;
  const allowance = plan?.allowance ?? FREE_CONNECTIONS;
  const used = plan?.used ?? 0;
  // A plan or a gender setting marked unlimited reports 2147483647.
  const unlimited = Boolean(plan) && allowance >= 2147483647;

  const seeking = useMemo<'woman' | 'man'>(
    () => (profile?.gender === 'woman' ? 'man' : 'woman'),
    [profile]
  );

  /** The grid on screen: the location feed, or the people with one intention. */
  const gridMates = intentionFilter ? intentionMates : mates;
  const gridPending = intentionFilter ? intentionQuery.isPending : feedPending;
  const gridError = intentionFilter
    ? intentionQuery.error
      ? (intentionQuery.error as Error).message
      : null
    : feedError;

  const unlockedCount = gridMates.filter((mate) => mate.unlocked).length;
  const lockedCount = Math.max(gridMates.length - unlockedCount, 0);
  const pageCount = Math.max(Math.ceil(gridMates.length / PAGE_SIZE), 1);
  const page = Math.min(rawPage, pageCount - 1);
  const pageMates = gridMates.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE).map((mate) => ({
    ...mate,
    online: mate.online,
    badgeColor: badgeColors.data?.[mate.id]?.badge_color,
    badgeCheckColor: badgeColors.data?.[mate.id]?.badge_check_color,
    badgeName: badgeColors.data?.[mate.id]?.badge_name,
    badgePlan: badgeColors.data?.[mate.id]?.plan_name,
  }));
  const firstName = profile?.full_name?.split(' ')[0];

  /** Today's cross-state suggestions: 4 newest + 2 random, fixed for the day. */
  const suggestionsQuery = useQuery({
    queryKey: ['daily-suggestions', identity.userId, dayKey(), mates.length],
    queryFn: async () => {
      const exclude = mates.map((mate) => mate.id);
      const { cards, error } = await fetchDailySuggestions(exclude);
      if (error) throw new Error(error);
      const urls = await signedPhotoUrls(cards.map((card) => card.photo_path));
      return cards.map((card) => ({
        id: card.id,
        full_name: card.full_name,
        age: card.age,
        occupation: card.occupation,
        state_of_residence: card.state_of_residence,
        photoUrl: card.photo_path ? urls[card.photo_path] ?? null : null,
        verified: card.verified,
        unlocked: card.unlocked,
      })) as SuggestionMate[];
    },
    enabled: feedReady && Boolean(identity.userId) && !feedQuery.isPending,
    staleTime: 5 * 60 * 1000,
    placeholderData: keepPreviousData,
  });
  const suggestions = suggestionsQuery.data ?? [];

  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const previousPage = useRef(page);
  const warmedPhotos = useRef(new Set<string>());
  const [hint, setHint] = useState<'hidden' | 'shown' | 'leaving'>('hidden');
  /** False until the first page has painted: nothing off-screen competes with it. */
  const [warm, setWarm] = useState(false);

  useEffect(() => {
    let timer = 0;
    const markWarm = () => {
      timer = window.setTimeout(() => setWarm(true), 250);
    };
    if (document.readyState === 'complete') markWarm();
    else window.addEventListener('load', markWarm, { once: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('load', markWarm);
    };
  }, []);

  const dismissHint = useCallback(() => {
    try {
      window.localStorage.setItem(SWIPE_HINT_KEY, '1');
    } catch {
      /* private mode — the hint simply shows again next visit */
    }
    setHint((stage) => (stage === 'shown' ? 'leaving' : stage));
  }, []);

  // A page past the end (a shorter feed after a refresh) falls back to the last.
  // Never while the feed is still loading: then every count is zero and a
  // direct `?page=3` link would be rewritten away before it could be honoured.
  useEffect(() => {
    if (feedQuery.isPending) return;
    if (rawPage <= pageCount - 1) return;
    const params = new URLSearchParams(searchParams);
    if (pageCount <= 1) params.delete('page');
    else params.set('page', String(pageCount));
    setSearchParams(params, { replace: true });
  }, [feedQuery.isPending, rawPage, pageCount, searchParams, setSearchParams]);

  // Changing page must never throw the member back to the hero: the grid stays
  // where it is, and only a section title that has scrolled out of view is
  // brought back gently.
  useEffect(() => {
    if (previousPage.current === page) return;
    previousPage.current = page;
    const title = titleRef.current;
    if (title && title.getBoundingClientRect().top < 72) {
      title.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [page]);

  // Warm the photos on the pages either side, so a swipe lands on finished
  // images. This only reads cards already in the cache: it never asks for a
  // profile, marks nothing as viewed and spends no connection.
  useEffect(() => {
    if (!warm || view !== null || pageCount < 2) return;
    const connection = (
      navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
    ).connection;
    const slow =
      Boolean(connection?.saveData) || /(^|-)2g$|3g$/.test(connection?.effectiveType ?? '');

    for (const target of slow ? [page + 1] : [page + 1, page - 1]) {
      if (target < 0 || target >= pageCount) continue;
      for (const mate of mates.slice(target * PAGE_SIZE, target * PAGE_SIZE + PAGE_SIZE)) {
        const url = mate.photoUrl;
        if (!url || warmedPhotos.current.has(url)) continue;
        warmedPhotos.current.add(url);
        const image = new Image();
        image.decoding = 'async';
        image.src = url;
      }
    }
  }, [warm, page, pageCount, mates, view]);

  // The one-time swipe hint: three seconds, or the first swipe.
  useEffect(() => {
    if (pageCount < 2) return;
    let seen = false;
    try {
      seen = window.localStorage.getItem(SWIPE_HINT_KEY) === '1';
    } catch {
      seen = true;
    }
    if (!seen) setHint('shown');
  }, [pageCount]);

  useEffect(() => {
    if (hint !== 'shown') return;
    const timer = window.setTimeout(dismissHint, 3000);
    return () => window.clearTimeout(timer);
  }, [hint, dismissHint]);

  useEffect(() => {
    if (hint !== 'leaving') return;
    const timer = window.setTimeout(() => setHint('hidden'), 320);
    return () => window.clearTimeout(timer);
  }, [hint]);

  const connectionsLeft = Math.max(allowance - used, 0);
  const lockedTitle = 'No connections left';

  const searchResults = view === 'results' ? searchQuery.data ?? null : null;
  const matches = view === 'match' ? matchQuery.data ?? null : null;
  const searchBusy = searchQuery.isFetching;
  const matchBusy = matchQuery.isFetching;
  const searchError = searchQuery.error ? (searchQuery.error as Error).message : null;
  const matchError = matchQuery.error ? (matchQuery.error as Error).message : null;
  const resultColors = useBadgeColors([
    ...(searchQuery.data ?? []).map((mate) => mate.id),
    ...(matchQuery.data ?? []).map((mate) => mate.id),
  ]);
  const colourOf = (mateId: string) => ({
    badgeColor: resultColors.data?.[mateId]?.badge_color,
    badgeCheckColor: resultColors.data?.[mateId]?.badge_check_color,
    badgeName: resultColors.data?.[mateId]?.badge_name,
    badgePlan: resultColors.data?.[mateId]?.plan_name,
  });

  const retryEverything = () => {
    identity.refresh();
    void feedQuery.refetch();
  };

  /** What the pull gesture refreshes: this list, with the filters it has. */
  const refreshFeed = useCallback(async () => {
    await queryClient.refetchQueries({ queryKey: ['discover'], type: 'active' });
  }, [queryClient]);

  /** Plan pill on the hero: the plan's name, "Free member", or a skeleton. */
  const planPill = plan ? (plan.active ? planName || 'Subscribed' : 'Free member') : null;
  const heroPhoto = identity.photoUrl;

  return (
    <MemberShell active="discover" showHeader={false}>
      <PullToRefresh onRefresh={refreshFeed}>
      {profile && (profile.photo_paths?.length ?? 0) === 0 && (
        <div className="shell pt-3">
          <Link
            to="/me"
            className="flex items-center justify-between gap-3 rounded-md bg-gold-soft px-3 py-2 text-[0.75rem] font-semibold text-gold"
          >
            <span>Add a photo from My Profile to start getting matches.</span>
            <span className="whitespace-nowrap underline underline-offset-2">Add photo</span>
          </Link>
        </div>
      )}
      {/* ------------------------------------------------------------------
          HERO — the member's own photo, the wordmark and the three controls,
          then the name over a dark gradient at the bottom.
         ------------------------------------------------------------------ */}
      <section className="relative isolate h-[min(clamp(300px,92vw,430px),45svh)] w-full overflow-hidden sm:h-[420px]">
        {heroPhoto ? (
          <img
            src={heroPhoto}
            alt=""
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover object-[center_18%]"
          />
        ) : (
          <div className="absolute inset-0 bg-[linear-gradient(155deg,#5c1226_0%,#3b1220_48%,#1b1714_100%)]">
            <div className="absolute inset-0 flex items-center justify-center text-white/15">
              <UserRound className="h-44 w-44" strokeWidth={0.7} />
            </div>
          </div>
        )}

        {/* Two scrims: one keeps the glass buttons legible at the top, one
            carries the name at the bottom. Both are dark in either theme. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-scrim/80 to-transparent"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[76%] bg-gradient-to-t from-scrim via-scrim/70 to-transparent"
        />

        {/* Top row: wordmark, desktop destinations, then bell / theme / menu. */}
        <div className="absolute inset-x-0 top-0 z-30">
          <div className="shell flex items-center justify-between gap-3 pt-[calc(env(safe-area-inset-top,0px)+0.7rem)]">
            <Link
              to="/dashboard"
              className="font-display text-[18px] font-semibold tracking-[-0.01em] text-white"
            >
              MySoulmates
            </Link>

            <nav className="hidden items-center gap-2 md:flex" aria-label="Member navigation">
              <Link
                to="/dashboard"
                aria-current="page"
                className="glass-photo inline-flex items-center gap-2 rounded-full px-4 py-2 text-[0.75rem] font-semibold"
              >
                <LayoutGrid className="h-4 w-4" />
                Discover
              </Link>
              <Link
                to="/plans"
                className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-[0.75rem] font-medium text-white/85 transition-colors hover:text-white"
              >
                <Sparkles className="h-4 w-4" />
                Plans
              </Link>
              <Link
                to="/me"
                className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-[0.75rem] font-medium text-white/85 transition-colors hover:text-white"
              >
                <UserRound className="h-4 w-4" />
                My profile
              </Link>
            </nav>

            <div className="flex shrink-0 items-center gap-2">
              {identity.userId && (
                <Link
                  to="/boost"
                  aria-label="Boost your profile"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full shadow-raise transition-transform active:scale-95"
                  style={{ backgroundColor: '#F5B544', color: '#241703' }}
                >
                  <Zap className="h-[18px] w-[18px]" fill="currentColor" />
                </Link>
              )}
              {identity.userId && (
                <NotificationBell userId={identity.userId} buttonClassName={GLASS_BUTTON} />
              )}
              <AccountMenuButton buttonClassName={GLASS_BUTTON} />
            </div>
          </div>

        </div>

        {/* Bottom of the hero: eyebrow, full name, one line of context. */}
        <div className="absolute inset-x-0 bottom-0 z-20 pb-24">
          <div className="shell">
            {!heroPhoto && (
              <Link
                to="/me"
                className="glass-photo mb-3 inline-flex items-center gap-2 rounded-full px-3 py-2 text-[0.75rem] font-semibold"
              >
                <Plus className="h-3.5 w-3.5" />
                Add your photo
              </Link>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {allLocations ? (
                <p className="text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-brand-on-photo">
                  Discovering · Nigeria
                </p>
              ) : feedState && feedState !== homeState ? (
                <p className="text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-brand-on-photo">
                  Discovering · {feedState}
                </p>
              ) : (
                <span
                  data-testid="header-plan"
                  className="glass-photo inline-flex h-7 max-w-[10rem] items-center gap-1 rounded-full px-3 text-[0.75rem] font-semibold text-white"
                >
                  <Sparkles className="h-3 w-3 shrink-0 text-brand-on-photo" />
                  <span className="truncate">
                    {planPill ?? (
                      <span aria-hidden className="inline-block h-2.5 w-16 rounded-full bg-white/25" />
                    )}
                  </span>
                </span>
              )}
            </div>

            {/* The name and the line under it are reserved at their final height:
                when the member's record arrives the hero must not move at all. */}
            <h1
              data-testid="header-name"
              className="mt-2 min-h-[2.4rem] font-display text-[clamp(2.2rem,9.2vw,2.9rem)] font-semibold leading-[1.03] tracking-[-0.02em] text-white"
            >
              {identity.name ?? (
                <span
                  aria-hidden
                  className="inline-block h-9 w-48 animate-pulse rounded-md bg-white/25"
                />
              )}
              {identity.name && ownBadge.data?.has_badge && (
                <Link to="/verified" aria-label={ownBadge.data.badge_name || 'Your badge'} className="ml-2 inline-flex align-middle">
                  <BadgeCheck
                    size={24}
                    color={ownBadge.data.badge_color || '#3B82F6'}
                    checkColor={ownBadge.data.badge_check_color || '#FFFFFF'}
                    title={ownBadge.data.badge_name || 'Badge'}
                  />
                </Link>
              )}
            </h1>

            <p className="mt-3 min-h-[3.6rem] max-w-md text-[0.875rem] leading-relaxed text-white/85">
              {subscribed !== null ? (
                'Browse freely. A connection is only used when you tap Connect.'
              ) : (
                <span aria-hidden className="inline-block h-3 w-56 animate-pulse rounded bg-white/25" />
              )}
            </p>
          </div>
        </div>
      </section>

      {/* Two glass cards lift off the hero: connections and one-tap match. */}
      <div className="shell relative z-20 -mt-14">
        {identity.error && (
          <div className="glass mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-[0.75rem] text-ink-muted">
            <span>{identity.error}</span>
            <button type="button" onClick={retryEverything} className="btn-quiet">
              Try again
            </button>
          </div>
        )}

        <MateSearchBar
          key={signature}
          initialValues={filters}
          busy={searchBusy}
          matchBusy={matchBusy}
          active={view !== null}
          seeking={seeking}
          onSearch={(values) => openView('results', values)}
          onMatch={(values) => openView('match', values)}
          onClear={closeView}
          intentionButton={
            <IntentionFilterChip
              variant="card"
              options={intentions.enabled ? intentions.options : []}
              value={activeIntention?.id ?? null}
              state={feedState}
              onChange={setIntention}
            />
          }
          leadingCard={
            <SuggestionsPager
              collapsed={connectionsCollapsed}
              connectionsCard={
                <ConnectionsCard
                  subscribed={subscribed}
                  used={used}
                  allowance={allowance}
                  unlimited={unlimited}
                  planName={planName}
                  expiresAt={plan?.expiresAt ?? null}
                  collapsed={connectionsCollapsed}
                  hintSeen={connectionsHintSeen}
                  onToggle={toggleConnectionsCollapsed}
                />
              }
              suggestions={suggestions}
              hintsEnabled={hints.ready && hints.enabled}
              onOpen={(mate) =>
                openMate(mate as unknown as CardMate, suggestions as unknown as CardMate[])
              }
              onLocked={() => setLockedPrompt(true)}
            />
          }
          chips={
            profile ? (
              <>
                <LocationChip
                  value={feedState ?? ''}
                  onChange={(value) =>
                    setLocation(value, view !== null || Boolean(intentionFilter))
                  }
                  subscribed={subscribed}
                  shine={hints.ready && hints.enabled && locationShine}
                  onOpened={dismissLocationHint}
                  onPicked={retireCountryTip}
                />

                <CountryChip
                  allStates={allLocations}
                  onViewAllStates={() =>
                    setLocation(ALL_LOCATIONS, view !== null || Boolean(intentionFilter))
                  }
                />

                {homeState && feedState !== homeState && (
                  <button
                    type="button"
                    onClick={() => setLocation('')}
                    className="glass inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-[0.75rem] font-medium text-ink-soft transition-colors hover:text-ink"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Back to {homeState}
                  </button>
                )}
                            </>
            ) : identity.loading ? (
              // Hold the location + country chips' place while the member record
              // loads, so "Search better" never slides sideways a second after paint.
              <>
                <div aria-hidden className="skeleton h-11 w-[7.25rem] shrink-0 rounded-full" />
                <div aria-hidden className="skeleton h-11 w-[6.5rem] shrink-0 rounded-full" />
              </>
            ) : null
          }
          chipsCaption={
            hints.ready && hints.enabled && locationCaption ? (
              <p
                role="note"
                className="inline-flex items-center gap-2 rounded-lg border border-hairline bg-raised px-3 py-2 text-[0.75rem] font-medium leading-snug text-ink shadow-raise"
              >
                <MapPin className="h-3.5 w-3.5 shrink-0 text-brand" />
                Tap to see people in other states.
              </p>
            ) : null
          }
        />
      </div>

      <div className="shell pb-8">
        {onlineMates.length > 0 && (
          <section className="mt-6" aria-label="Online now">
            <div className="flex items-end justify-between gap-3">
              <h2 className="font-display text-[1.1rem] font-semibold leading-tight tracking-[-0.01em] text-ink">
                Online now
              </h2>
              <p className="shrink-0 pb-1 text-[0.75rem] text-ink-faint">
                {onlineMates.length} {onlineMates.length === 1 ? 'person' : 'people'}
              </p>
            </div>
            <div className="mt-3 flex gap-3 overflow-x-auto pb-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {onlineMates.map((mate) => (
                <button
                  key={mate.id}
                  type="button"
                  onClick={() => openMate(mate as unknown as CardMate, onlineMates as unknown as CardMate[])}
                  className="flex shrink-0 flex-col items-center gap-2"
                >
                  <span className="relative">
                    <span className="block h-14 w-14 overflow-hidden rounded-full ring-2 ring-emerald-500">
                      <MemberPhoto
                        src={mate.photoUrl}
                        alt={mate.full_name}
                        name={mate.full_name}
                        className="h-full w-full"
                      />
                    </span>
                    <span className="absolute bottom-0 right-0 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-500 ring-2 ring-white">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                    </span>
                  </span>
                  <span className="max-w-[4rem] truncate text-[0.75rem] font-medium text-ink">
                    {mate.full_name.split(' ')[0]}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Section title for the grid below. */}
        <div className="mt-6 flex items-end justify-between gap-3">
          <h2
            ref={titleRef}
            data-testid="discover-title"
            className="font-display text-[1.35rem] font-semibold leading-tight tracking-[-0.01em] text-ink"
          >
            {intentionFilter
              ? activeIntention
                ? `${activeIntention.emoji} ${activeIntention.label}`
                : 'Intention'
              : allLocations
                ? gridPending
                  ? 'All of Nigeria'
                  : `All of Nigeria · ${gridMates.length} profiles`
                : feedState
                  ? `This week in ${feedState}`
                  : 'This week’s matches'}
          </h2>
          <p className="shrink-0 pb-1 text-[0.75rem] text-ink-faint">
            {!intentionFilter && allLocations
              ? null
              : gridMates.length > 0
                ? `${gridMates.length} profiles`
                : null}
          </p>
        </div>

        {matches !== null ? (
          <section className="mt-4 animate-fade-up" aria-live="polite">
            <p className="eyebrow">Match me</p>
            <h2 className="mt-1 font-display text-lg font-semibold text-ink">
              {firstName ? `${firstName}, your best matches` : 'Your best matches'}
            </h2>
            <p className="mt-1 text-[0.75rem] text-ink-muted">
              Closest first — {seeking === 'man' ? 'men' : 'women'} who fit where you live,
              genotype safety, faith and age.
            </p>

            {matchError && (
              <p className="mt-3 rounded-2xl border border-hairline bg-sunken px-4 py-3 text-[0.75rem] text-ink-muted">
                We could not work out your matches: {matchError}
              </p>
            )}

            {matchQuery.isPending ? (
              <CardSkeletons count={4} />
            ) : matches.length === 0 ? (
              matchError ? null : (
                <div className="glass mt-4 rounded-[24px] px-6 py-12 text-center">
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-brand-soft text-brand">
                    <Sparkles className="h-5 w-5" />
                  </div>
                  <h3 className="mt-3 font-display text-lg font-semibold text-ink">
                    No matches yet
                  </h3>
                  <p className="mx-auto mt-2 max-w-sm text-[0.875rem] leading-relaxed text-ink-muted">
                    Complete your profile — genotype, faith and where you live all sharpen the
                    match — or widen the filters and try again.
                  </p>
                </div>
              )
            ) : (
              <>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {matches.map((mate, index) => (
                    <div key={mate.id} className="flex flex-col">
                      <div className="mb-2 flex min-w-0 items-center gap-2">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand text-[0.75rem] font-semibold text-white">
                          {index + 1}
                        </span>
                        <span className="truncate text-[0.75rem] font-semibold uppercase tracking-[0.1em] text-ink-faint">
                          {index === 0 ? 'Best match' : 'Strong match'}
                        </span>
                      </div>

                      {mate.unlocked ? (
                        <MateTile
                          mate={{ ...mate, ...colourOf(mate.id) }}
                          boosted={mate.boosted}
                          onOpen={() => openMate(mate, matches)}
                          onPrefetch={() => prefetchMate(mate)}
                          onBadgeClick={() => setBadgeMate(mate)}
                        />
                      ) : (
                        <LockedTile mate={mate} onOpen={() => setLockedPrompt(true)} />
                      )}

                      <p className="mt-2 text-[0.75rem] leading-relaxed text-ink-muted">
                        {mate.reasons.length > 0
                          ? mate.reasons.slice(0, 2).join(' · ')
                          : 'Suggested for you'}
                      </p>
                    </div>
                  ))}
                </div>

                {matches.some((mate) => !mate.unlocked) && (
                  <div className="glass mt-4 flex items-center gap-2 rounded-2xl px-4 py-3 text-[0.75rem] text-ink-soft">
                    <Lock className="h-3.5 w-3.5 shrink-0 text-gold" />
                    <span>
                      {matches.some((mate) => mate.unlocked)
                        ? `${matches.filter((mate) => mate.unlocked).length} of ${
                            matches.length
                          } matches are open on your plan — the rest unlock with a membership.`
                        : 'These are your closest matches — a membership opens any profile you choose.'}
                    </span>
                  </div>
                )}

                <button type="button" onClick={closeView} className="btn-quiet mt-4">
                  <ArrowLeft className="h-4 w-4" />
                  Back to all profiles
                </button>
              </>
            )}
          </section>
        ) : searchResults !== null ? (
          <section className="mt-4" aria-live="polite">
            <p className="eyebrow">Search results</p>
            <h2 className="mt-1 font-display text-lg font-semibold text-ink">
              {searchQuery.isPending
                ? 'Searching…'
                : `${searchResults.length} ${
                    searchResults.length === 1 ? 'profile' : 'profiles'
                  } found`}
            </h2>
            <p className="mt-1 text-[0.75rem] text-ink-muted">
              Showing {seeking === 'man' ? 'men' : 'women'} that match your search.
            </p>

            {searchError && (
              <p className="mt-3 rounded-2xl border border-hairline bg-sunken px-4 py-3 text-[0.75rem] text-ink-muted">
                We could not run that search: {searchError}
              </p>
            )}

            {searchQuery.isPending ? (
              <CardSkeletons />
            ) : searchResults.length === 0 ? (
              <div className="glass mt-4 rounded-[24px] px-6 py-12 text-center">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-brand-soft text-brand">
                  <Search className="h-5 w-5" />
                </div>
                <h2 className="mt-3 font-display text-lg font-semibold text-ink">
                  No one matches yet
                </h2>
                <p className="mx-auto mt-2 max-w-sm text-[0.875rem] leading-relaxed text-ink-muted">
                  Try a wider age range, a nearby state, or leave the genotype blank — more
                  members join every week.
                </p>
              </div>
            ) : (
              <>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {searchResults.map((mate) =>
                    mate.unlocked ? (
                      <MateTile
                        key={mate.id}
                        mate={{ ...mate, ...colourOf(mate.id) }}
                        boosted={mate.boosted}
                        onOpen={() => openMate(mate, searchResults)}
                        onPrefetch={() => prefetchMate(mate)}
                        onBadgeClick={() => setBadgeMate(mate)}
                      />
                    ) : (
                      <LockedTile key={mate.id} mate={mate} onOpen={() => setLockedPrompt(true)} />
                    )
                  )}
                </div>

                {searchResults.some((mate) => !mate.unlocked) && (
                  <div className="glass mt-4 flex items-center gap-2 rounded-2xl px-4 py-3 text-[0.75rem] text-ink-soft">
                    <Lock className="h-3.5 w-3.5 shrink-0 text-gold" />
                    <span>
                      {searchResults.filter((mate) => mate.unlocked).length} of{' '}
                      {searchResults.length} results are open on your plan — the rest unlock with
                      a membership.
                    </span>
                  </div>
                )}
              </>
            )}
          </section>
        ) : gridPending ? (
          <CardSkeletons />
        ) : gridError ? (
          <div className="glass mt-4 rounded-[24px] px-6 py-12 text-center shadow-raise">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-sunken text-ink-faint">
              <X className="h-5 w-5" />
            </div>
            <h2 className="mt-3 font-display text-lg font-semibold text-ink">
              These profiles did not load
            </h2>
            <p className="mx-auto mt-2 max-w-sm text-[0.875rem] leading-relaxed text-ink-muted">
              {gridError}
            </p>
            <button
              type="button"
              onClick={() =>
                void (intentionFilter ? intentionQuery.refetch() : feedQuery.refetch())
              }
              className="btn-primary mt-4"
            >
              Try again
            </button>
          </div>
        ) : gridMates.length === 0 ? (
          <div className="glass mt-4 rounded-[24px] px-6 py-12 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-sunken text-ink-faint">
              <UserRound className="h-5 w-5" />
            </div>
            <h2 className="mt-3 font-display text-lg font-semibold text-ink">
              {intentionFilter
                ? `No one chose ${activeIntention?.label ?? 'this intention'} here yet`
                : `No ${seeking === 'man' ? 'men' : 'women'} ${
                    allLocations ? 'across Nigeria' : `in ${feedState || 'your area'}`
                  } yet`}
            </h2>
            <p className="mx-auto mt-2 max-w-sm text-[0.875rem] leading-relaxed text-ink-muted">
              Try another location above, or clear the intention filter — new members are
              reviewed regularly.
            </p>
            {intentionFilter && (
              <button
                type="button"
                onClick={() => setIntention(null)}
                className="btn-secondary mt-4"
              >
                Clear intention filter
              </button>
            )}
            {!intentionFilter && feedState && (
              <button type="button" onClick={() => setLocation('')} className="btn-secondary mt-4">
                Show all locations
              </button>
            )}
          </div>
        ) : (
          <>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`${intentionFilter ?? 'feed'}|${feedState}|${view ?? 'grid'}`}
                initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                className="relative mt-4"
              >
              <SwipePager
                page={page}
                pageCount={pageCount}
                warm={warm}
                onPageChange={setPage}
                onSwipe={dismissHint}
                renderPage={(panelPage, isCurrent, isWarm) => {
                  const panelMates = gridMates.slice(
                    panelPage * PAGE_SIZE,
                    panelPage * PAGE_SIZE + PAGE_SIZE
                  );
                  return (
                    <div
                      data-testid={isCurrent ? 'discover-grid' : undefined}
                      className="grid grid-cols-2 gap-3 sm:grid-cols-3"
                    >
                      {panelMates.map((mate, index) =>
                        mate.unlocked ? (
                          <MateTile
                            key={mate.id}
                            mate={mate}
                            boosted={mate.boosted}
                            eager={isCurrent && index < 3}
                            deferred={!isCurrent && !isWarm}
                            delay={index * 45}
                            onOpen={() => openMate(mate, gridMates)}
                            onPrefetch={() => prefetchMate(mate)}
                            onBadgeClick={() => setBadgeMate(mate)}
                          />
                        ) : (
                          <LockedTile
                            key={mate.id}
                            mate={mate}
                            deferred={!isCurrent && !isWarm}
                            onOpen={() => setLockedPrompt(true)}
                          />
                        )
                      )}
                      {/* Blank cells keep the stage exactly six cards tall on a
                          short last page, so the dots never move. */}
                      {Array.from({ length: PAGE_SIZE - panelMates.length }).map((_, index) => (
                        <div key={`pad-${index}`} aria-hidden className="aspect-[7/10] w-full" />
                      ))}
                    </div>
                  );
                }}
              />

              {hint !== 'hidden' && (
                <div
                  data-leaving={hint === 'leaving' ? 'true' : 'false'}
                  className="swipe-hint pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2"
                  aria-hidden
                >
                  <span className="glass inline-flex items-center gap-2 rounded-full px-3 py-2 text-[0.75rem] font-semibold text-ink shadow-raise">
                    Swipe to see more
                    <ArrowRight className="h-3.5 w-3.5 text-brand" />
                  </span>
                </div>
              )}
              </motion.div>
            </AnimatePresence>

            {gridMates.length < 7 && (
              <p className="mt-4 text-center text-[0.75rem] leading-relaxed text-ink-faint">
                Only a few profiles are available right now. Be patient — more members will be
                added.
              </p>
            )}

            {pageCount > 1 && (
              <div className="mt-6 flex items-center justify-center gap-2" aria-hidden>
                {pageCount <= 9 ? (
                  Array.from({ length: pageCount }).map((_, index) => (
                    <span
                      key={index}
                      className="page-dot"
                      data-current={index === page ? 'true' : 'false'}
                    />
                  ))
                ) : (
                  <div className="h-1.5 w-40 overflow-hidden rounded-full bg-sunken">
                    <div
                      className="h-full rounded-full bg-brand transition-[width] duration-300"
                      style={{ width: `${((page + 1) / pageCount) * 100}%` }}
                    />
                  </div>
                )}
              </div>
            )}

            <div className="mt-4 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setPage(Math.max(page - 1, 0))}
                disabled={page === 0}
                aria-label="Previous profiles"
                className="glass inline-flex h-10 items-center gap-1 rounded-full px-3 text-[0.75rem] font-semibold text-ink transition-colors hover:text-brand disabled:opacity-40"
              >
                <ArrowLeft className="h-4 w-4" />
                Previous
              </button>
              <p
                data-testid="page-status"
                aria-live="polite"
                className="text-center text-[0.75rem] font-medium text-ink-faint"
              >
                Page {page + 1} of {pageCount}
              </p>
              <button
                type="button"
                onClick={() => setPage(Math.min(page + 1, pageCount - 1))}
                disabled={page >= pageCount - 1}
                aria-label="Next profiles"
                className="btn-primary !min-h-[40px] !rounded-full !px-3 disabled:opacity-40 sm:!px-4"
              >
                <span className="hidden sm:inline">Next profiles</span>
                <span className="sm:hidden">Next</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </>
        )}

        {subscribed === false && gridMates.length > 0 && (
          <div className="glass mt-6 rounded-[24px] p-4 sm:flex sm:items-center sm:justify-between sm:gap-6 sm:p-5">
            <div>
              <h2 className="text-[0.875rem] font-semibold text-ink">
                Want to connect with everyone?
              </h2>
              <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
                You start with {unlimited ? 'unlimited' : allowance} free connections. A membership
                adds more, and a connection is only used when you tap Connect.
              </p>
            </div>
            <MotionLink to="/plans" glow className="btn-primary mt-3 w-full sm:mt-0 sm:w-auto">
              <Sparkles className="h-4 w-4" />
              See plans
            </MotionLink>
          </div>
        )}

        {!unlimited && connectionsLeft === 0 && subscribed !== null && (
          <div className="glass mt-6 rounded-[24px] p-4 sm:flex sm:items-center sm:justify-between sm:gap-6 sm:p-5">
            <div>
              <h2 className="text-[0.875rem] font-semibold text-ink">
                You have used all {allowance} connections
              </h2>
              <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
                The people you connected with stay open. Upgrade to connect with someone new.
              </p>
            </div>
            <MotionLink to="/plans" glow className="btn-primary mt-3 w-full sm:mt-0 sm:w-auto">
              <Sparkles className="h-4 w-4" />
              Upgrade plan
            </MotionLink>
          </div>
        )}

        {view === null && !gridPending && gridMates.length > 0 && subscribed !== null && lockedCount > 0 && (
          <p className="mt-6 flex items-center justify-center gap-2 text-center text-[0.75rem] text-ink-faint">
            <Lock className="h-3.5 w-3.5" />
            {connectionsLeft > 0
              ? `${connectionsLeft} of ${allowance} connections left — browse freely, Connect only when you're sure.`
              : `${lockedCount} ${lockedCount === 1 ? 'profile is' : 'profiles are'} locked. People you connected with stay open.`}
          </p>
        )}
      </div>

      <VerifiedBadgeSheet
        open={badgeMate !== null}
        onClose={() => setBadgeMate(null)}
        kind="profile"
        firstName={badgeMate?.full_name?.split(' ')[0]}
        badgeColor={badgeMate?.badgeColor}
        badgeCheckColor={badgeMate?.badgeCheckColor}
        planName={badgeMate?.badgePlan}
        badgeName={badgeMate?.badgeName}
      />

      <ProfileCardViewer
        open={deck !== null}
        mates={deck?.mates ?? []}
        startId={deck?.startId ?? ''}
        onClose={() => setDeck(null)}
      />

      {lockedPrompt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lockedTitle}
          className="fixed inset-0 z-50 flex items-end justify-center bg-scrim/55 p-4 sm:items-center"
          onClick={() => setLockedPrompt(false)}
        >
          <div
            className="w-full max-w-sm animate-settle rounded-[24px] border border-hairline bg-raised p-4 text-center shadow-lift sm:p-5"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLockedPrompt(false)}
              aria-label="Close"
              className="ml-auto flex h-9 w-9 items-center justify-center rounded-full text-ink-faint hover:bg-sunken"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="mx-auto -mt-2 flex h-12 w-12 items-center justify-center rounded-full bg-brand-soft text-brand">
              <Lock className="h-5 w-5" />
            </div>
            <h2 className="mt-3 font-display text-lg font-semibold text-ink">{lockedTitle}</h2>
            <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-muted">
              All {allowance} connections have been used. The people you already connected with stay
              open forever — renew or upgrade to connect with someone new.
            </p>
            <MotionLink to="/plans" glow className="btn-primary mt-4 w-full">
              <Sparkles className="h-4 w-4" />
              {subscribed === true ? 'Upgrade plan' : 'View plans'}
            </MotionLink>
            <button
              type="button"
              onClick={() => setLockedPrompt(false)}
              className="mt-2 w-full py-2 text-[0.75rem] font-medium text-ink-muted"
            >
              Not now
            </button>
          </div>
        </div>
      )}
      {intentionPrompt && intentions.enabled && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="What are you looking for?"
          className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center"
        >
          <button
            type="button"
            aria-label="Close intention prompt"
            onClick={dismissIntentionPrompt}
            className="absolute inset-0 cursor-default bg-scrim/55 backdrop-blur-[2px]"
          />

          <div className="relative max-h-[88dvh] w-full max-w-md animate-settle overflow-y-auto overscroll-contain rounded-t-[24px] border border-hairline bg-raised p-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.25rem)] shadow-lift sm:rounded-[26px] sm:pb-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="eyebrow">One quick thing</p>
                <h2 className="mt-1 font-display text-lg font-semibold text-ink">
                  What are you looking for?
                </h2>
              </div>
              <button
                type="button"
                onClick={dismissIntentionPrompt}
                aria-label="Close intention prompt"
                className="tap-target rounded-full text-ink-faint transition-colors hover:bg-sunken hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
              Pick one. It shows as a small tag on your profile so members know what you want.
            </p>

            <div className="mt-3">
              <IntentionPicker
                options={intentions.options}
                value={promptDraft}
                onChange={setPromptDraft}
                name="intention-prompt"
                disabled={promptSaving}
              />
            </div>

            {promptError && (
              <p
                role="alert"
                className="mt-3 rounded-sm bg-brand-soft px-3 py-2 text-[0.75rem] text-brand"
              >
                {promptError}
              </p>
            )}

            <button
              type="button"
              onClick={() => void savePromptIntention()}
              disabled={!promptDraft || promptSaving}
              className="btn-primary mt-4 w-full disabled:opacity-60"
            >
              {promptSaving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Saving…
                </>
              ) : (
                'Save my intention'
              )}
            </button>
            <button
              type="button"
              onClick={dismissIntentionPrompt}
              disabled={promptSaving}
              className="mt-2 w-full py-2 text-[0.75rem] font-medium text-ink-muted"
            >
              Choose later
            </button>
          </div>
        </div>
      )}
      </PullToRefresh>
    </MemberShell>
  );
};
