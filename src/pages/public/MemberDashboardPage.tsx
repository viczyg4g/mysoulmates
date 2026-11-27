import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Lock, MapPin, Search, Sparkles, UserRound, X } from 'lucide-react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { MemberShell } from '../../components/member/MemberShell';
import { MateSearchBar } from '../../components/member/MateSearchBar';
import { memberKeys } from '../../lib/queryClient';
import { useMemberIdentity } from '../../hooks/useMemberData';
import { useBackToClose } from '../../hooks/useBackToClose';
import { NIGERIAN_STATES } from '../../constants/profileOptions';
import {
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

const PAGE_SIZE = 8;

function LockedTile({ mate, onOpen }: { mate: TileMate; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="Locked profile — subscribe to open"
      className="group relative block aspect-[4/5] w-full overflow-hidden rounded-lg border border-hairline bg-sunken text-left shadow-raise"
    >
      {mate.photoUrl ? (
        <img
          src={mate.photoUrl}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-ink-faint">
          <UserRound className="h-8 w-8" />
        </div>
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-scrim/60 via-scrim/5 to-transparent" />
      <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-scrim/70 px-2 py-0.5 text-[0.6rem] font-semibold text-white">
        <Lock className="h-2.5 w-2.5" /> Locked
      </span>
      <span className="absolute inset-x-2 bottom-2 text-[0.68rem] font-semibold text-white">
        Subscribe to open
      </span>
    </button>
  );
}

function MateTile({
  mate,
  onOpen,
  onPrefetch,
}: {
  mate: TileMate;
  onOpen: () => void;
  onPrefetch?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      onPointerEnter={onPrefetch}
      onTouchStart={onPrefetch}
      onFocus={onPrefetch}
      className="group overflow-hidden rounded-lg border border-hairline bg-raised text-left shadow-raise transition-shadow hover:shadow-lift"
    >
      <div className="relative aspect-[4/5] overflow-hidden bg-sunken">
        {mate.photoUrl ? (
          <img
            src={mate.photoUrl}
            alt={mate.full_name}
            width={400}
            height={500}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-ink-faint">
            <UserRound className="h-8 w-8" />
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-scrim/60 via-transparent to-transparent" />
        <div className="absolute inset-x-3 bottom-2.5 text-white">
          <p className="text-[0.9rem] font-semibold leading-tight">
            {mate.full_name.split(' ')[0]}, {mate.age}
          </p>
          <p className="text-[0.68rem] text-white/85">{mate.occupation}</p>
        </div>
      </div>
      <div className="flex items-center gap-1.5 px-3 py-2 text-[0.68rem] text-ink-muted">
        <MapPin className="h-3 w-3 text-ink-faint" />
        {mate.state_of_residence}
      </div>
    </button>
  );
}

/** Card placeholders that hold the grid's shape while the first feed loads. */
function CardSkeletons({ count = 8 }: { count?: number }) {
  return (
    <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-hidden>
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="overflow-hidden rounded-lg border border-hairline bg-raised">
          <div className="aspect-[4/5] animate-pulse bg-sunken" />
          <div className="px-3 py-2">
            <div className="h-2 w-16 animate-pulse rounded bg-sunken" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** "3 of 15 connections used" with the bar that shows what is left. */
function ConnectionMeter({
  used,
  allowance,
  unlimited,
}: {
  used: number;
  allowance: number;
  unlimited: boolean;
}) {
  if (unlimited) {
    return (
      <div className="mt-4 rounded-md border border-gold-line bg-gold-soft px-3.5 py-2.5 text-[0.78rem] text-ink-soft">
        <span className="font-semibold text-ink">Your plan has unlimited connections.</span> Tap
        any profile to open it.
      </div>
    );
  }

  const left = Math.max(allowance - used, 0);
  const percent = allowance > 0 ? Math.min(100, Math.round((used / allowance) * 100)) : 100;

  return (
    <div className="mt-4 rounded-md border border-hairline bg-raised px-3.5 py-3 shadow-raise">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-[0.82rem] font-semibold text-ink" data-testid="connections-used">
          {used} of {allowance} connections used
        </p>
        <p className="text-[0.75rem] text-ink-muted">
          {left > 0 ? `${left} left — tap any profile to open it` : 'All connections used'}
        </p>
      </div>
      <div
        className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-sunken"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={allowance}
        aria-valuenow={used}
        aria-label="Connections used"
      >
        <div
          className="h-full rounded-full bg-brand transition-[width] duration-500"
          style={{ width: `${percent}%` }}
        />
      </div>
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

  // The feed is cached per location, so coming BACK re-renders the same cards
  // in the same commit — no spinner, no refetch inside staleTime.
  const feedQuery = useQuery({
    queryKey: memberKeys.discover(feedState),
    queryFn: async () => {
      const { cards, error } = await fetchMateFeed(feedState);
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

  const page = Math.max(Number(searchParams.get('page') || '0') || 0, 0);
  const setPage = (next: number) => {
    const params = new URLSearchParams(searchParams);
    if (next <= 0) params.delete('page');
    else params.set('page', String(next));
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
  const pageMates = mates.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  const firstName = profile?.full_name?.split(' ')[0];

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

  return (
    <MemberShell active="discover">
      <div className="shell py-6 sm:py-9">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow">
              {feedState && feedState !== homeState ? `Discovering · ${feedState}` : 'Your matches'}
            </p>
            <h1 className="mt-1.5 font-serif text-[clamp(1.6rem,4.5vw,2.1rem)] font-semibold leading-tight tracking-[-0.02em] text-ink">
              {firstName ? `${firstName}, here are this week’s matches` : 'This week’s matches'}
            </h1>
            <p className="mt-2 max-w-md text-[0.88rem] leading-relaxed text-ink-muted">
              {subscribed === true ? (
                'Tap any profile to open it — each one you open uses a connection from your plan.'
              ) : subscribed === false ? (
                `Free members see ${FREE_MATE_LIMIT} profiles in full. Unlock the rest with a membership.`
              ) : (
                <span
                  aria-hidden
                  className="inline-block h-3 w-56 animate-pulse rounded bg-sunken"
                />
              )}
            </p>
          </div>

          {subscribed === false && (
            <Link to="/plans" className="btn-primary !min-h-[42px]">
              <Sparkles className="h-4 w-4" />
              View plans
            </Link>
          )}
        </header>

        {subscribed === true && (
          <ConnectionMeter used={used} allowance={allowance} unlimited={unlimited} />
        )}

        {/* Discovery follows where the member lives; other locations are one tap away. */}
        {profile && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[0.79rem] text-ink-muted">
              <MapPin className="h-3.5 w-3.5 text-ink-faint" />
              {feedState ? `People in ${feedState}` : 'People everywhere'}
            </span>
            <label htmlFor="feed-location" className="sr-only">
              Show people in
            </label>
            <select
              id="feed-location"
              value={feedState ?? ''}
              onChange={(event) => setLocation(event.target.value, view !== null)}
              className="rounded-sm border border-hairline bg-ivory px-2.5 py-1.5 text-[0.79rem] text-ink focus:border-brand-line focus:outline-none focus:ring-2 focus:ring-brand/15"
            >
              <option value="">Other locations (all)</option>
              {NIGERIAN_STATES.map((state) => (
                <option key={state} value={state}>
                  {state}
                </option>
              ))}
              <option value="Outside Nigeria">Outside Nigeria</option>
            </select>
            {homeState && feedState !== homeState && (
              <button type="button" onClick={() => setLocation('')} className="btn-quiet">
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to {homeState}
              </button>
            )}
          </div>
        )}

        {identity.error && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-hairline bg-sunken px-3.5 py-2.5 text-[0.78rem] text-ink-muted">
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
        />

        {view === null && !feedPending && mates.length > 0 && subscribed !== null && (
          <div className="mt-4 flex items-center gap-2 rounded-md border border-gold-line bg-gold-soft px-3.5 py-2.5 text-[0.78rem] text-ink-soft">
            <Lock className="h-3.5 w-3.5 shrink-0 text-gold" />
            <span>
              {subscribed === true && !unlimited ? (
                <>
                  {connectionsLeft > 0
                    ? `${connectionsLeft} of ${allowance} connections left — tap any profile to open it.`
                    : `All ${allowance} connections used. Upgrade to open more profiles.`}
                </>
              ) : (
                <>
                  Showing {unlockedCount} of {mates.length} available profiles in full
                  {lockedCount > 0 ? ` — ${lockedCount} locked.` : '.'}
                </>
              )}
            </span>
          </div>
        )}

        {matches !== null ? (
          <section className="mt-6 animate-fade-up" aria-live="polite">
            <p className="eyebrow">Match me</p>
            <h2 className="mt-1 font-serif text-lg font-semibold text-ink">
              {firstName ? `${firstName}, your best matches` : 'Your best matches'}
            </h2>
            <p className="mt-1 text-[0.8rem] text-ink-muted">
              Closest first — {seeking === 'man' ? 'men' : 'women'} who fit where you live,
              genotype safety, faith and age.
            </p>

            {matchError && (
              <p className="mt-3 rounded-md border border-hairline bg-sunken px-3.5 py-2.5 text-[0.78rem] text-ink-muted">
                We could not work out your matches: {matchError}
              </p>
            )}

            {matchQuery.isPending ? (
              <CardSkeletons count={4} />
            ) : matches.length === 0 ? (
              matchError ? null : (
                <div className="mt-4 rounded-lg border border-dashed border-hairline-strong bg-raised px-6 py-12 text-center">
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-sunken text-ink-faint">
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
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {matches.map((mate, index) => (
                    <div key={mate.id} className="flex flex-col">
                      <div className="mb-1.5 flex min-w-0 items-center gap-1.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[0.66rem] font-semibold text-brand">
                          {index + 1}
                        </span>
                        <span className="truncate text-[0.66rem] font-semibold uppercase tracking-[0.08em] text-ink-faint">
                          {index === 0 ? 'Best match' : 'Strong match'}
                        </span>
                      </div>

                      {mate.unlocked ? (
                        <MateTile
                          mate={mate}
                          onOpen={() => openMate(mate)}
                          onPrefetch={() => prefetchMate(mate)}
                        />
                      ) : (
                        <LockedTile mate={mate} onOpen={() => setLockedPrompt(true)} />
                      )}

                      <p className="mt-1.5 text-[0.68rem] leading-relaxed text-ink-muted">
                        {mate.reasons.length > 0
                          ? mate.reasons.slice(0, 2).join(' · ')
                          : 'Suggested for you'}
                      </p>
                    </div>
                  ))}
                </div>

                {matches.some((mate) => !mate.unlocked) && (
                  <div className="mt-4 flex items-center gap-2 rounded-md border border-gold-line bg-gold-soft px-3.5 py-2.5 text-[0.78rem] text-ink-soft">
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
                  Back to all profiles
                </button>
              </>
            )}
          </section>
        ) : searchResults !== null ? (
          <section className="mt-6" aria-live="polite">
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
              <p className="mt-3 rounded-md border border-hairline bg-sunken px-3.5 py-2.5 text-[0.78rem] text-ink-muted">
                We could not run that search: {searchError}
              </p>
            )}

            {searchQuery.isPending ? (
              <CardSkeletons />
            ) : searchResults.length === 0 ? (
              <div className="mt-4 rounded-lg border border-dashed border-hairline-strong bg-raised px-6 py-12 text-center">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-sunken text-ink-faint">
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
                      <LockedTile
                        key={mate.id}
                        mate={mate}
                        onOpen={() => setLockedPrompt(true)}
                      />
                    )
                  )}
                </div>

                {searchResults.some((mate) => !mate.unlocked) && (
                  <div className="mt-4 flex items-center gap-2 rounded-md border border-gold-line bg-gold-soft px-3.5 py-2.5 text-[0.78rem] text-ink-soft">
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
          <div className="mt-6 rounded-lg border border-hairline bg-raised px-6 py-12 text-center shadow-raise">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-sunken text-ink-faint">
              <X className="h-5 w-5" />
            </div>
            <h2 className="mt-3 font-serif text-lg font-semibold text-ink">
              These profiles did not load
            </h2>
            <p className="mx-auto mt-1.5 max-w-sm text-[0.85rem] leading-relaxed text-ink-muted">
              {feedError}
            </p>
            <button
              type="button"
              onClick={() => void feedQuery.refetch()}
              className="btn-primary mt-4"
            >
              Try again
            </button>
          </div>
        ) : mates.length === 0 ? (
          <div className="mt-8 rounded-lg border border-dashed border-hairline-strong bg-raised px-6 py-14 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-sunken text-ink-faint">
              <UserRound className="h-5 w-5" />
            </div>
            <h2 className="mt-3 font-serif text-lg font-semibold text-ink">
              No {seeking === 'man' ? 'men' : 'women'} in {feedState || 'your area'} yet
            </h2>
            <p className="mx-auto mt-1.5 max-w-sm text-[0.85rem] leading-relaxed text-ink-muted">
              Try another location above, or come back soon — new members are reviewed
              regularly.
            </p>
            {feedState && (
              <button type="button" onClick={() => setLocation('')} className="btn-secondary mt-4">
                Show all locations
              </button>
            )}
          </div>
        ) : (
          <>
            <div
              data-testid="discover-grid"
              className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
            >
              {pageMates.map((mate) =>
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

            {mates.length < FREE_MATE_LIMIT + 1 && (
              <p className="mt-4 text-center text-[0.75rem] leading-relaxed text-ink-faint">
                Only a few profiles are available right now. Be patient — more members will be
                added.
              </p>
            )}

            <div className="mt-5 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setPage(Math.max(page - 1, 0))}
                disabled={page === 0}
                className="btn-quiet disabled:opacity-40"
              >
                <ArrowLeft className="h-4 w-4" />
                Previous
              </button>
              <p className="text-[0.72rem] text-ink-faint">
                {page + 1} of {pageCount}
              </p>
              <button
                type="button"
                onClick={() => setPage(Math.min(page + 1, pageCount - 1))}
                disabled={page >= pageCount - 1}
                className="btn-secondary !min-h-[40px] disabled:opacity-40"
              >
                Next profiles
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </>
        )}

        {subscribed === false && mates.length > 0 && (
          <div className="mt-6 rounded-lg border border-hairline bg-raised p-5 shadow-raise sm:flex sm:items-center sm:justify-between sm:gap-6">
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
          <div className="mt-6 rounded-lg border border-hairline bg-raised p-5 shadow-raise sm:flex sm:items-center sm:justify-between sm:gap-6">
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
      </div>

      {lockedPrompt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lockedTitle}
          className="fixed inset-0 z-50 flex items-end justify-center bg-scrim/45 p-4 sm:items-center"
          onClick={() => setLockedPrompt(false)}
        >
          <div
            className="w-full max-w-sm animate-settle rounded-lg border border-hairline bg-raised p-5 text-center shadow-lift"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLockedPrompt(false)}
              aria-label="Close"
              className="ml-auto flex h-8 w-8 items-center justify-center rounded-full text-ink-faint hover:bg-sunken"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="mx-auto -mt-2 flex h-11 w-11 items-center justify-center rounded-full bg-gold-soft text-gold">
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
    </MemberShell>
  );
};
