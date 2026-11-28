import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Heart,
  LayoutGrid,
  Lock,
  MapPin,
  Plus,
  Search,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { MemberShell } from '../../components/member/MemberShell';
import { PullToRefresh } from '../../components/member/PullToRefresh';
import { MemberPhoto } from '../../components/member/MemberPhoto';
import { SwipePager } from '../../components/member/SwipePager';
import { ALL_LOCATIONS_REQUIRES_PAID_PLAN } from '../../config';
import { MateSearchBar } from '../../components/member/MateSearchBar';
import { NotificationBell } from '../../components/member/NotificationBell';
import { ThemeToggle } from '../../components/member/ThemeToggle';
import { AccountMenuButton } from '../../components/member/AccountMenuButton';
import { memberKeys } from '../../lib/queryClient';
import { useMemberIdentity } from '../../hooks/useMemberData';
import { useBackToClose } from '../../hooks/useBackToClose';
import { NIGERIAN_STATES } from '../../constants/profileOptions';
import {
  ALL_LOCATIONS,
  FREE_MATE_LIMIT,
  fetchMateFeed,
  matchMates,
  searchMates,
  signedPhotoUrls,
  type MateFeedCard,
  type MateMatchCard,
  type MateSearchCard,
} from '../../services/memberProfile';
import { EMPTY_MATE_SEARCH, type MateSearchValues } from '../../utils/mateSearch';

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
}

/** Six cards a page: two columns of three on a phone, three by two above it. */
const PAGE_SIZE = 6;
/** Remembers the one-time "swipe to see more" hint. */
const SWIPE_HINT_KEY = 'mysoulmates:discover-swipe-hint';

/** The round glass controls that sit on top of the hero photo. */
const GLASS_BUTTON =
  'relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full glass-photo text-white transition-colors hover:bg-white/25';

function LockedTile({
  mate,
  onOpen,
  deferred = false,
}: {
  mate: TileMate;
  onOpen: () => void;
  deferred?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="Locked profile — subscribe to open"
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
      <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full glass-photo-flat px-2.5 py-1 text-[0.6rem] font-semibold uppercase tracking-[0.08em]">
        <Lock className="h-3 w-3" /> Locked
      </span>
      <span className="absolute inset-x-3 bottom-3 flex items-center gap-1.5 text-[0.7rem] font-semibold text-white">
        <Lock className="h-3.5 w-3.5 shrink-0" />
        Subscribe to open
      </span>
    </button>
  );
}

function MateTile({
  mate,
  onOpen,
  onPrefetch,
  delay = 0,
  eager = false,
  deferred = false,
}: {
  mate: TileMate;
  onOpen: () => void;
  onPrefetch?: () => void;
  delay?: number;
  /** First visible row: fetched with high priority instead of lazily. */
  eager?: boolean;
  /** A page waiting off screen: hold the photo until the first page is up. */
  deferred?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      onPointerEnter={onPrefetch}
      onTouchStart={onPrefetch}
      onFocus={onPrefetch}
      style={delay ? { animationDelay: `${delay}ms` } : undefined}
      className="group relative block aspect-[7/10] w-full overflow-hidden rounded-[24px] bg-sunken text-left shadow-raise ring-1 ring-black/5 transition-transform duration-300 animate-fade-up active:scale-[0.995]"
    >
      <MemberPhoto
        src={mate.photoUrl}
        alt={mate.full_name}
        name={mate.full_name}
        eager={eager}
        deferred={deferred}
        className="transition-transform duration-500 group-hover:scale-[1.03]"
      />

      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-scrim via-scrim/55 to-transparent" />

      <div className="absolute inset-x-3 bottom-3 text-white">
        <p className="truncate font-serif text-[1.05rem] font-semibold leading-tight tracking-[-0.01em]">
          {mate.full_name.split(' ')[0]}, {mate.age}
        </p>
        <p className="mt-0.5 truncate text-[0.68rem] leading-snug text-white/80">{mate.occupation}</p>
        <span className="mt-1.5 inline-flex max-w-full items-center gap-1 rounded-full glass-photo-flat px-2 py-0.5 text-[0.62rem] font-medium">
          <MapPin className="h-3 w-3 shrink-0" />
          <span className="truncate">{mate.state_of_residence}</span>
        </span>
      </div>
    </button>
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
  unlockedCount,
  totalCount,
}: {
  subscribed: boolean | null;
  used: number;
  allowance: number;
  unlimited: boolean;
  unlockedCount: number;
  totalCount: number;
}) {
  const left = Math.max(allowance - used, 0);
  const percent = allowance > 0 ? Math.min(100, Math.round((used / allowance) * 100)) : 100;
  const lockedCount = Math.max(totalCount - unlockedCount, 0);

  return (
    <div className="glass flex min-h-[144px] flex-col justify-between rounded-[22px] p-4 shadow-raise">
      <p className="inline-flex items-center gap-1.5 text-[0.6rem] font-semibold uppercase tracking-[0.12em] text-ink-faint">
        <Heart className="h-3.5 w-3.5 text-brand" />
        Connections
      </p>

      {subscribed === null ? (
        <div className="mt-3 space-y-2" aria-hidden>
          <div className="skeleton h-7 w-16 rounded-md" />
          <div className="skeleton h-1.5 w-full rounded-full" />
        </div>
      ) : subscribed && unlimited ? (
        <>
          <p className="mt-2 font-serif text-[1.4rem] font-semibold leading-tight text-ink">
            Unlimited
          </p>
          <p className="mt-1 text-[0.68rem] leading-snug text-ink-muted">
            Your plan has unlimited connections. Tap any profile to open it.
          </p>
        </>
      ) : subscribed ? (
        <>
          <p
            data-testid="connections-used"
            className="mt-2 flex flex-wrap items-baseline gap-x-1 text-ink"
          >
            <span className="font-serif text-[2.1rem] font-semibold leading-none tracking-[-0.02em]">
              {used}
            </span>
            <span className="text-[0.72rem] font-medium text-ink-muted"> of {allowance} used</span>
          </p>

          <div
            className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-sunken"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={allowance}
            aria-valuenow={used}
            aria-label="Connections used"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-brand to-[#c8557a] transition-[width] duration-500"
              style={{ width: `${percent}%` }}
            />
          </div>

          <p className="mt-2 text-[0.68rem] leading-snug text-ink-muted">
            {left > 0 ? `${left} left this plan` : 'All connections used'}
          </p>
        </>
      ) : (
        <>
          <p className="mt-2 font-serif text-[1.05rem] font-semibold leading-tight text-ink">
            Free member
          </p>
          <p className="mt-1 text-[0.68rem] leading-snug text-ink-muted">
            Showing {unlockedCount} of {totalCount} available profiles in full
            {lockedCount > 0 ? ` — ${lockedCount} locked.` : '.'}
          </p>
          <Link
            to="/plans"
            className="mt-2.5 inline-flex items-center gap-1 self-start text-[0.72rem] font-semibold text-brand hover:underline"
          >
            View plans
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </>
      )}
    </div>
  );
}

const FILTER_PARAMS = ['minAge', 'maxAge', 'state', 'genotype', 'q'] as const;

function filtersFrom(params: URLSearchParams): MateSearchValues {
  return {
    minAge: params.get('minAge') ?? '',
    maxAge: params.get('maxAge') ?? '',
    state: params.get('state') ?? '',
    genotype: params.get('genotype') ?? '',
    keywords: params.get('q') ?? '',
  };
}

function filterSignature(filters: MateSearchValues): string {
  return JSON.stringify([
    filters.minAge,
    filters.maxAge,
    filters.state,
    filters.genotype,
    filters.keywords,
  ]);
}

function toFilters(filters: MateSearchValues) {
  return {
    minAge: filters.minAge ? Number(filters.minAge) : null,
    maxAge: filters.maxAge ? Number(filters.maxAge) : null,
    states: filters.state ? [filters.state] : null,
    genotypes: filters.genotype ? [filters.genotype] : null,
    keywords: filters.keywords || null,
  };
}

export const MemberDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const identity = useMemberIdentity();
  const profile = identity.profile;

  const [searchParams, setSearchParams] = useSearchParams();

  /** The results view lives in the URL, so a reload or BACK restores it. */
  const view = searchParams.get('view');
  const filters = useMemo(() => filtersFrom(searchParams), [searchParams]);
  const signature = useMemo(() => filterSignature(filters), [filters]);
  const hasFilters = useMemo(() => Object.values(filters).some(Boolean), [filters]);

  const [lockedPrompt, setLockedPrompt] = useState(false);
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
  const feedQuery = useQuery({
    queryKey: memberKeys.discover(feedState),
    queryFn: async () => {
      const { cards, error } = await fetchMateFeed(feedState, 200, {
        planActive: identity.plan?.active === true,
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

  /** Put the tile in the cache and open the profile — the page paints at once. */
  const openMate = (mate: TileMate) => {
    queryClient.setQueryData(memberKeys.mateCard(mate.id), mate);
    navigate(`/mates/${mate.id}`);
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
  const allowance = plan?.allowance ?? FREE_MATE_LIMIT;
  const used = plan?.used ?? 0;
  const unlimited = Boolean(plan?.active) && plan?.matchLimit === null;

  const seeking = useMemo<'woman' | 'man'>(
    () => (profile?.gender === 'woman' ? 'man' : 'woman'),
    [profile]
  );

  const unlockedCount = mates.filter((mate) => mate.unlocked).length;
  const lockedCount = Math.max(mates.length - unlockedCount, 0);
  const pageCount = Math.max(Math.ceil(mates.length / PAGE_SIZE), 1);
  const page = Math.min(rawPage, pageCount - 1);
  const pageMates = mates.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  const firstName = profile?.full_name?.split(' ')[0];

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
  const lockedTitle =
    subscribed === true ? 'All connections used' : 'Subscribe to open other profiles';

  const searchResults = view === 'results' ? searchQuery.data ?? null : null;
  const matches = view === 'match' ? matchQuery.data ?? null : null;
  const searchBusy = searchQuery.isFetching;
  const matchBusy = matchQuery.isFetching;
  const searchError = searchQuery.error ? (searchQuery.error as Error).message : null;
  const matchError = matchQuery.error ? (matchQuery.error as Error).message : null;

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
      {/* ------------------------------------------------------------------
          HERO — the member's own photo, the wordmark and the three controls,
          then the name over a dark gradient at the bottom.
         ------------------------------------------------------------------ */}
      <section className="relative isolate h-[520px] w-full overflow-hidden sm:h-[560px]">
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
              className="font-serif text-[1.05rem] font-semibold tracking-[-0.01em] text-white"
            >
              MySoulmates
            </Link>

            <nav className="hidden items-center gap-1.5 md:flex" aria-label="Member navigation">
              <Link
                to="/dashboard"
                aria-current="page"
                className="glass-photo inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[0.78rem] font-semibold"
              >
                <LayoutGrid className="h-4 w-4" />
                Discover
              </Link>
              <Link
                to="/plans"
                className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[0.78rem] font-medium text-white/85 transition-colors hover:text-white"
              >
                <Sparkles className="h-4 w-4" />
                Plans
              </Link>
              <Link
                to="/me"
                className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[0.78rem] font-medium text-white/85 transition-colors hover:text-white"
              >
                <UserRound className="h-4 w-4" />
                My profile
              </Link>
            </nav>

            <div className="flex shrink-0 items-center gap-1.5">
              {identity.userId && (
                <NotificationBell userId={identity.userId} buttonClassName={GLASS_BUTTON} />
              )}
              <ThemeToggle className={GLASS_BUTTON} />
              <AccountMenuButton buttonClassName={GLASS_BUTTON} />
            </div>
          </div>

          {/* Plan pill, directly under the controls. */}
          <div className="shell mt-3">
            <span
              data-testid="header-plan"
              className="glass-photo inline-flex h-8 max-w-full items-center gap-1.5 rounded-full px-3 text-[0.7rem] font-semibold"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-brand-on-photo" />
              <span className="truncate">
                {planPill ?? (
                  <span
                    aria-hidden
                    className="inline-block h-2.5 w-20 rounded-full bg-white/25"
                  />
                )}
              </span>
            </span>
          </div>
        </div>

        {/* Bottom of the hero: eyebrow, full name, one line of context. */}
        <div className="absolute inset-x-0 bottom-0 z-20 pb-24">
          <div className="shell">
            {!heroPhoto && (
              <Link
                to="/me"
                className="glass-photo mb-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[0.72rem] font-semibold"
              >
                <Plus className="h-3.5 w-3.5" />
                Add your photo
              </Link>
            )}

            <p className="text-[0.66rem] font-semibold uppercase tracking-[0.16em] text-brand-on-photo">
              {allLocations
                ? 'Discovering · Nigeria'
                : feedState && feedState !== homeState
                  ? `Discovering · ${feedState}`
                  : 'Your matches'}
            </p>

            {/* The name and the line under it are reserved at their final height:
                when the member's record arrives the hero must not move at all. */}
            <h1
              data-testid="header-name"
              className="mt-1.5 min-h-[2.4rem] font-serif text-[clamp(2.2rem,9.2vw,2.9rem)] font-semibold leading-[1.03] tracking-[-0.02em] text-white"
            >
              {identity.name ?? (
                <span
                  aria-hidden
                  className="inline-block h-9 w-48 animate-pulse rounded-md bg-white/25"
                />
              )}
            </h1>

            <p className="mt-2.5 min-h-[3.6rem] max-w-md text-[0.83rem] leading-relaxed text-white/85">
              {subscribed === true ? (
                'Here are this week’s matches. Each profile you open uses a connection from your plan.'
              ) : subscribed === false ? (
                `Free members see ${FREE_MATE_LIMIT} profiles in full. Unlock the rest with a membership.`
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
          <div className="glass mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-[0.78rem] text-ink-muted">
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
          leadingCard={
            <ConnectionsCard
              subscribed={subscribed}
              used={used}
              allowance={allowance}
              unlimited={unlimited}
              unlockedCount={unlockedCount}
              totalCount={mates.length}
            />
          }
          chips={
            profile ? (
              <>
                <div className="relative shrink-0">
                  <label htmlFor="feed-location" className="sr-only">
                    Show people in
                  </label>
                  <select
                    id="feed-location"
                    value={feedState ?? ''}
                    onChange={(event) => setLocation(event.target.value, view !== null)}
                    className="glass h-11 min-w-[9.25rem] max-w-[13rem] appearance-none truncate rounded-full pl-10 pr-9 text-[0.8rem] font-semibold text-ink focus:outline-none focus:ring-2 focus:ring-brand/25"
                  >
                    <option value={ALL_LOCATIONS} disabled={ALL_LOCATIONS_REQUIRES_PAID_PLAN && subscribed !== true}>Other locations (all)</option>
                    {NIGERIAN_STATES.map((state) => (
                      <option key={state} value={state}>
                        {state}
                      </option>
                    ))}
                    <option value="Outside Nigeria">Outside Nigeria</option>
                  </select>
                  {/* Icons after the select: a native picker paints over
                      anything rendered before it. */}
                  <MapPin className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-brand" />
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                </div>

                {homeState && feedState !== homeState && (
                  <button
                    type="button"
                    onClick={() => setLocation('')}
                    className="glass inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[0.8rem] font-medium text-ink-soft transition-colors hover:text-ink"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Back to {homeState}
                  </button>
                )}
                            </>
            ) : identity.loading ? (
              // Hold the location chip's place while the member record loads, so
              // "Search better" never slides sideways a second after paint.
              <div aria-hidden className="skeleton h-11 w-[9.25rem] shrink-0 rounded-full" />
            ) : null
          }
        />
      </div>

      <div className="shell pb-10">
        {/* Section title for the grid below. */}
        <div className="mt-7 flex items-end justify-between gap-3">
          <h2
            ref={titleRef}
            data-testid="discover-title"
            className="font-serif text-[1.35rem] font-semibold leading-tight tracking-[-0.01em] text-ink"
          >
            {allLocations ? 'Across Nigeria' : feedState ? `This week in ${feedState}` : 'This week’s matches'}
          </h2>
          <p className="shrink-0 pb-0.5 text-[0.7rem] text-ink-faint">
            {mates.length > 0 ? `${mates.length} profiles` : null}
          </p>
        </div>

        {matches !== null ? (
          <section className="mt-4 animate-fade-up" aria-live="polite">
            <p className="eyebrow">Match me</p>
            <h2 className="mt-1 font-serif text-lg font-semibold text-ink">
              {firstName ? `${firstName}, your best matches` : 'Your best matches'}
            </h2>
            <p className="mt-1 text-[0.8rem] text-ink-muted">
              Closest first — {seeking === 'man' ? 'men' : 'women'} who fit where you live,
              genotype safety, faith and age.
            </p>

            {matchError && (
              <p className="mt-3 rounded-2xl border border-hairline bg-sunken px-4 py-2.5 text-[0.78rem] text-ink-muted">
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
                  <h3 className="mt-3 font-serif text-lg font-semibold text-ink">
                    No matches yet
                  </h3>
                  <p className="mx-auto mt-1.5 max-w-sm text-[0.85rem] leading-relaxed text-ink-muted">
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
                      <div className="mb-1.5 flex min-w-0 items-center gap-1.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand text-[0.66rem] font-semibold text-white">
                          {index + 1}
                        </span>
                        <span className="truncate text-[0.62rem] font-semibold uppercase tracking-[0.1em] text-ink-faint">
                          {index === 0 ? 'Best match' : 'Strong match'}
                        </span>
                      </div>

                      {mate.unlocked ? (
                        <MateTile mate={mate} onOpen={() => openMate(mate)} onPrefetch={() => prefetchMate(mate)} />
                      ) : (
                        <LockedTile mate={mate} onOpen={() => setLockedPrompt(true)} />
                      )}

                      <p className="mt-1.5 text-[0.66rem] leading-relaxed text-ink-muted">
                        {mate.reasons.length > 0
                          ? mate.reasons.slice(0, 2).join(' · ')
                          : 'Suggested for you'}
                      </p>
                    </div>
                  ))}
                </div>

                {matches.some((mate) => !mate.unlocked) && (
                  <div className="glass mt-4 flex items-center gap-2 rounded-2xl px-4 py-2.5 text-[0.78rem] text-ink-soft">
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
            <h2 className="mt-1 font-serif text-lg font-semibold text-ink">
              {searchQuery.isPending
                ? 'Searching…'
                : `${searchResults.length} ${
                    searchResults.length === 1 ? 'profile' : 'profiles'
                  } found`}
            </h2>
            <p className="mt-1 text-[0.8rem] text-ink-muted">
              Showing {seeking === 'man' ? 'men' : 'women'} that match your search.
            </p>

            {searchError && (
              <p className="mt-3 rounded-2xl border border-hairline bg-sunken px-4 py-2.5 text-[0.78rem] text-ink-muted">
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
                <h2 className="mt-3 font-serif text-lg font-semibold text-ink">
                  No one matches yet
                </h2>
                <p className="mx-auto mt-1.5 max-w-sm text-[0.85rem] leading-relaxed text-ink-muted">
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
                        mate={mate}
                        onOpen={() => openMate(mate)}
                        onPrefetch={() => prefetchMate(mate)}
                      />
                    ) : (
                      <LockedTile key={mate.id} mate={mate} onOpen={() => setLockedPrompt(true)} />
                    )
                  )}
                </div>

                {searchResults.some((mate) => !mate.unlocked) && (
                  <div className="glass mt-4 flex items-center gap-2 rounded-2xl px-4 py-2.5 text-[0.78rem] text-ink-soft">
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
        ) : feedPending ? (
          <CardSkeletons />
        ) : feedError ? (
          <div className="glass mt-4 rounded-[24px] px-6 py-12 text-center shadow-raise">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-sunken text-ink-faint">
              <X className="h-5 w-5" />
            </div>
            <h2 className="mt-3 font-serif text-lg font-semibold text-ink">
              These profiles did not load
            </h2>
            <p className="mx-auto mt-1.5 max-w-sm text-[0.85rem] leading-relaxed text-ink-muted">
              {feedError}
            </p>
            <button type="button" onClick={() => void feedQuery.refetch()} className="btn-primary mt-4">
              Try again
            </button>
          </div>
        ) : mates.length === 0 ? (
          <div className="glass mt-4 rounded-[24px] px-6 py-14 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-sunken text-ink-faint">
              <UserRound className="h-5 w-5" />
            </div>
            <h2 className="mt-3 font-serif text-lg font-semibold text-ink">
              No {seeking === 'man' ? 'men' : 'women'} {allLocations ? 'across Nigeria' : `in ${feedState || 'your area'}`} yet
            </h2>
            <p className="mx-auto mt-1.5 max-w-sm text-[0.85rem] leading-relaxed text-ink-muted">
              Try another location above, or come back soon — new members are reviewed regularly.
            </p>
            {feedState && (
              <button type="button" onClick={() => setLocation('')} className="btn-secondary mt-4">
                Show all locations
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="relative mt-4">
              <SwipePager
                page={page}
                pageCount={pageCount}
                warm={warm}
                onPageChange={setPage}
                onSwipe={dismissHint}
                renderPage={(panelPage, isCurrent, isWarm) => {
                  const panelMates = mates.slice(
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
                            eager={isCurrent && index < 3}
                            deferred={!isCurrent && !isWarm}
                            delay={index * 45}
                            onOpen={() => openMate(mate)}
                            onPrefetch={() => prefetchMate(mate)}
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
                  <span className="glass inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[0.72rem] font-semibold text-ink shadow-raise">
                    Swipe to see more
                    <ArrowRight className="h-3.5 w-3.5 text-brand" />
                  </span>
                </div>
              )}
            </div>

            {mates.length < FREE_MATE_LIMIT + 1 && (
              <p className="mt-4 text-center text-[0.75rem] leading-relaxed text-ink-faint">
                Only a few profiles are available right now. Be patient — more members will be
                added.
              </p>
            )}

            {pageCount > 1 && (
              <div className="mt-5 flex items-center justify-center gap-1.5" aria-hidden>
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
                className="glass inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-[0.8rem] font-semibold text-ink transition-colors hover:text-brand disabled:opacity-40"
              >
                <ArrowLeft className="h-4 w-4" />
                Previous
              </button>
              <p
                data-testid="page-status"
                aria-live="polite"
                className="text-center text-[0.72rem] font-medium text-ink-faint"
              >
                Page {page + 1} of {pageCount}
              </p>
              <button
                type="button"
                onClick={() => setPage(Math.min(page + 1, pageCount - 1))}
                disabled={page >= pageCount - 1}
                aria-label="Next profiles"
                className="btn-primary !min-h-[44px] !rounded-full disabled:opacity-40"
              >
                Next profiles
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </>
        )}

        {subscribed === false && mates.length > 0 && (
          <div className="glass mt-6 rounded-[24px] p-5 sm:flex sm:items-center sm:justify-between sm:gap-6">
            <div>
              <h2 className="text-[0.95rem] font-semibold text-ink">
                Want to connect with everyone?
              </h2>
              <p className="mt-1 text-[0.82rem] leading-relaxed text-ink-muted">
                A membership lets you open any profile you choose — the number in your plan is how
                many you can open, in whatever order you like.
              </p>
            </div>
            <Link to="/plans" className="btn-primary mt-3 w-full sm:mt-0 sm:w-auto">
              Subscribe to connect
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        )}

        {subscribed === true && !unlimited && connectionsLeft === 0 && (
          <div className="glass mt-6 rounded-[24px] p-5 sm:flex sm:items-center sm:justify-between sm:gap-6">
            <div>
              <h2 className="text-[0.95rem] font-semibold text-ink">
                You have used all {allowance} connections
              </h2>
              <p className="mt-1 text-[0.82rem] leading-relaxed text-ink-muted">
                Upgrade your plan to open more profiles and keep the conversations going.
              </p>
            </div>
            <Link to="/plans" className="btn-primary mt-3 w-full sm:mt-0 sm:w-auto">
              <Sparkles className="h-4 w-4" />
              Upgrade plan
            </Link>
          </div>
        )}

        {view === null && !feedPending && mates.length > 0 && subscribed !== null && lockedCount > 0 && (
          <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-[0.72rem] text-ink-faint">
            <Lock className="h-3.5 w-3.5" />
            {subscribed === true && !unlimited
              ? connectionsLeft > 0
                ? `${connectionsLeft} of ${allowance} connections left — tap any profile to open it.`
                : `All ${allowance} connections used. Upgrade to open more profiles.`
              : `${lockedCount} ${lockedCount === 1 ? 'profile is' : 'profiles are'} locked.`}
          </p>
        )}
      </div>

      {lockedPrompt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lockedTitle}
          className="fixed inset-0 z-50 flex items-end justify-center bg-scrim/55 p-4 sm:items-center"
          onClick={() => setLockedPrompt(false)}
        >
          <div
            className="w-full max-w-sm animate-settle rounded-[26px] border border-hairline bg-raised p-5 text-center shadow-lift"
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
            <h2 className="mt-3 font-serif text-lg font-semibold text-ink">{lockedTitle}</h2>
            <p className="mt-1.5 text-[0.83rem] leading-relaxed text-ink-muted">
              {subscribed === true
                ? `Your plan opens ${allowance} profiles and all of them have been used. Upgrade to open more profiles, or wait for your next plan.`
                : `Your free plan includes ${FREE_MATE_LIMIT} profiles in full. A membership opens any profile you choose, up to the number in your plan.`}
            </p>
            <Link to="/plans" className="btn-primary mt-4 w-full">
              <Sparkles className="h-4 w-4" />
              {subscribed === true ? 'Upgrade plan' : 'View plans'}
            </Link>
            <button
              type="button"
              onClick={() => setLockedPrompt(false)}
              className="mt-2 w-full py-2 text-[0.8rem] font-medium text-ink-muted"
            >
              Not now
            </button>
          </div>
        </div>
      )}
      </PullToRefresh>
    </MemberShell>
  );
};
