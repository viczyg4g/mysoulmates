import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Loader2,
  Lock,
  MapPin,
  Search,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react';
import { MemberShell } from '../../components/member/MemberShell';
import { MateSearchBar } from '../../components/member/MateSearchBar';
import { useMemberSession } from '../../lib/memberSession';
import { NIGERIAN_STATES } from '../../constants/profileOptions';
import {
  FREE_MATE_LIMIT,
  fetchMateFeed,
  fetchMembershipStatus,
  fetchMyProfile,
  matchMates,
  searchMates,
  signedPhotoUrl,
  signedPhotoUrls,
  type MateFeedCard,
  type MateMatchCard,
  type MateSearchCard,
  type MemberProfile,
} from '../../services/memberProfile';
import type { MateSearchValues } from '../../utils/mateSearch';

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

function MateTile({ mate, onOpen }: { mate: TileMate; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group overflow-hidden rounded-lg border border-hairline bg-raised text-left shadow-raise transition-shadow hover:shadow-lift"
    >
      <div className="relative aspect-[4/5] overflow-hidden bg-sunken">
        {mate.photoUrl ? (
          <img
            src={mate.photoUrl}
            alt={mate.full_name}
            loading="lazy"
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
        <p className="text-[0.82rem] font-semibold text-ink">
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
        <div className="h-full rounded-full bg-brand transition-[width] duration-500" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

export const MemberDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { loading, session } = useMemberSession();

  const [profile, setProfile] = useState<MemberProfile | null>(null);
  const [mates, setMates] = useState<MateView[]>([]);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [planName, setPlanName] = useState<string | null>(null);
  const [matchLimit, setMatchLimit] = useState<number | null>(null);
  const [used, setUsed] = useState(0);
  const [allowance, setAllowance] = useState(FREE_MATE_LIMIT);
  /** `null` until the database has answered — the UI never guesses "free". */
  const [subscribed, setSubscribed] = useState<boolean | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [feedAttempt, setFeedAttempt] = useState(0);
  const [busy, setBusy] = useState(true);
  const [page, setPage] = useState(0);
  const [lockedPrompt, setLockedPrompt] = useState(false);
  /** Where the feed is looking; null until the member's profile has loaded. */
  const [feedState, setFeedState] = useState<string | null>(null);

  // Search is a separate mode from the weekly match grid: `null` means the
  // default grid, an array (including an empty one) means search results.
  const [searchResults, setSearchResults] = useState<SearchResultView[] | null>(null);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // "Find my match" is a third mode: `null` means not showing, otherwise the
  // ranked shortlist (best fit first).
  const [matches, setMatches] = useState<MatchView[] | null>(null);
  const [matchBusy, setMatchBusy] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);

  // Supabase re-emits the session on token refresh; the identity load must not
  // run (or toggle the feed's loading flag) again for the same member.
  const loadedUserId = useRef<string | null>(null);

  /** Bumped to force a reload of the profile and feed after a frozen page wakes. */
  const [feedReload, setFeedReload] = useState(0);
  /** True while a search/match result view owns the current history entry. */
  const resultViewPushed = useRef(false);
  /** Only the newest search or match request may write results. */
  const requestId = useRef(0);

  const seeking = useMemo<'woman' | 'man'>(
    () => (profile?.gender === 'woman' ? 'man' : 'woman'),
    [profile]
  );

  const homeState = profile?.state_of_residence?.trim() || '';
  const unlimited = subscribed === true && matchLimit === null;

  useEffect(() => {
    document.title = 'Your matches | MySoulmates';
  }, []);

  // Identity, plan and allowance. The feed itself is loaded by the effect below
  // so changing the location re-queries without reloading the profile.
  useEffect(() => {
    if (loading) return;
    if (!session) {
      navigate('/login?next=/dashboard', { replace: true });
      return;
    }
    if (loadedUserId.current === session.user.id) return;
    loadedUserId.current = session.user.id;

    let active = true;
    (async () => {
      try {
        const { profile: mine, error } = await fetchMyProfile(session.user.id);

        if (!active) return;

        // A failed read is not "you have no profile". Keep the latch open so the
        // retry can load it again instead of bouncing a paid member to setup.
        if (error) {
          loadedUserId.current = null;
          setDataError('Your account details could not load.');
          setBusy(false);
          return;
        }

        if (!mine) {
          navigate('/profile-setup', { replace: true });
          return;
        }

        setProfile(mine);
        setDataError(null);

        // Start discovery as soon as the feed's location is known: a slow photo
        // signature or plan check must never hold the profiles back.
        setFeedState(mine.state_of_residence?.trim() || '');

        const [photo, membership] = await Promise.all([
          signedPhotoUrl(mine.photo_paths?.[0] ?? null),
          fetchMembershipStatus(),
        ]);

        if (!active) return;
        setAvatarUrl(photo);

        // Only a successful answer may change the plan. On failure the last
        // known plan stays on screen and the banner offers a retry, so a paying
        // member is never relabelled "Free member".
        if (membership.error) {
          setDataError('Your plan could not be checked just now.');
        } else {
          setSubscribed(membership.active);
          setPlanName(membership.planName);
          setMatchLimit(membership.matchLimit);
          setAllowance(membership.allowance);
          setUsed(membership.used);
        }
      } catch {
        // A dropped connection must not leave the page loading forever.
        if (!active) return;
        loadedUserId.current = null;
        setBusy(false);
        setDataError('Your account details could not load.');
      }
    })();

    return () => {
      active = false;
    };
  }, [loading, session, navigate, feedReload]);

  useEffect(() => {
    if (feedState === null) return;

    let active = true;
    (async () => {
      setBusy(true);
      setFeedError(null);
      try {
        const { cards, error } = await fetchMateFeed(feedState);

        if (!active) return;

        if (error) {
          // The feed shows the reason with a retry; the plan is not touched.
          setFeedError(error);
          setMates([]);
          return;
        }

        setMates(cards.map((card) => ({ ...card, photoUrl: null })));
        setPage(0);

        const photoUrls = await signedPhotoUrls(cards.map((card) => card.photo_path));
        if (!active) return;
        setMates(
          cards.map((card) => ({
            ...card,
            photoUrl: card.photo_path ? photoUrls[card.photo_path] ?? null : null,
          }))
        );
      } catch {
        if (!active) return;
        setFeedError('These profiles could not load. Please try again.');
      } finally {
        if (active) setBusy(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [feedState, feedReload, feedAttempt]);

  /** Reload identity and feed in place, without a full page refresh. */
  const retryEverything = () => {
    loadedUserId.current = null;
    setDataError(null);
    setFeedError(null);
    setBusy(true);
    setFeedReload((count) => count + 1);
  };

  // A results view gets its own history entry, so the phone's back button
  // returns to the profile grid instead of leaving the dashboard mid-request.
  const openResultView = () => {
    if (resultViewPushed.current) return;
    resultViewPushed.current = true;
    try {
      window.history.pushState(
        { mateResults: true },
        '',
        `${window.location.pathname}?view=results`
      );
    } catch {
      // History is a nicety; the views still work without it.
    }
  };

  const resetResultViews = () => {
    requestId.current += 1;
    setMatches(null);
    setMatchError(null);
    setMatchBusy(false);
    setSearchResults(null);
    setSearchError(null);
    setSearchBusy(false);
  };

  /** Close a results view; going back through history keeps the stack clean. */
  const closeResultView = (fromHistory = false) => {
    resetResultViews();
    if (resultViewPushed.current) {
      resultViewPushed.current = false;
      if (!fromHistory) window.history.back();
    }
  };

  useEffect(() => {
    const onPopState = () => {
      // Back after "Find my match" lands here: drop the results and show the grid.
      if (!resultViewPushed.current) return;
      resultViewPushed.current = false;
      resetResultViews();
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // A tab restored from the back/forward cache keeps its old React state,
  // including a spinner whose request died while the page was frozen. Reload
  // everything so the dashboard never sits on a loader with no result.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      loadedUserId.current = null;
      resetResultViews();
      setBusy(true);
      setFeedReload((count) => count + 1);
    };

    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  // A reload while the results URL is open starts from the grid, not a stale view.
  useEffect(() => {
    if (!window.location.search.includes('view=results')) return;
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);

  const handleSearch = async (values: MateSearchValues) => {
    const id = ++requestId.current;
    openResultView();
    setSearchBusy(true);
    setSearchError(null);
    setMatches(null);

    try {
      const { results, error } = await searchMates({
        minAge: values.minAge ? Number(values.minAge) : null,
        maxAge: values.maxAge ? Number(values.maxAge) : null,
        states: values.state ? [values.state] : null,
        genotypes: values.genotype ? [values.genotype] : null,
        keywords: values.keywords || null,
      });

      if (requestId.current !== id) return;

      if (error) {
        setSearchError(error);
        setSearchResults([]);
        return;
      }

      setSearchResults(results.map((card) => ({ ...card, photoUrl: null })));

      const urls = await signedPhotoUrls(results.map((card) => card.photo_path));
      if (requestId.current !== id) return;
      setSearchResults(
        results.map((card) => ({
          ...card,
          photoUrl: card.photo_path ? urls[card.photo_path] ?? null : null,
        }))
      );
    } catch {
      if (requestId.current !== id) return;
      setSearchError('That search could not run. Please try again.');
      setSearchResults([]);
    } finally {
      if (requestId.current === id) setSearchBusy(false);
    }
  };

  /**
   * The compatibility shortlist. The database ranks the visible pool from both
   * profiles; any filters the member set are passed as soft preferences.
   */
  const handleMatch = async (values: MateSearchValues) => {
    const id = ++requestId.current;
    openResultView();
    setMatches([]);
    setMatchBusy(true);
    setMatchError(null);
    setSearchResults(null);
    setSearchError(null);

    try {
      const { matches: ranked, error } = await matchMates({
        minAge: values.minAge ? Number(values.minAge) : null,
        maxAge: values.maxAge ? Number(values.maxAge) : null,
        states: values.state ? [values.state] : null,
        genotypes: values.genotype ? [values.genotype] : null,
      });

      if (requestId.current !== id) return;

      if (error) {
        setMatchError(error);
        return;
      }

      setMatches(ranked.map((card) => ({ ...card, photoUrl: null })));

      const urls = await signedPhotoUrls(ranked.map((card) => card.photo_path));
      if (requestId.current !== id) return;
      setMatches(
        ranked.map((card) => ({
          ...card,
          photoUrl: card.photo_path ? urls[card.photo_path] ?? null : null,
        }))
      );
    } catch {
      if (requestId.current !== id) return;
      setMatchError('Your matches could not load just now. Please try again.');
    } finally {
      if (requestId.current === id) setMatchBusy(false);
    }
  };

  const clearSearch = () => closeResultView();

  const unlockedCount = mates.filter((mate) => mate.unlocked).length;
  const lockedCount = Math.max(mates.length - unlockedCount, 0);
  const pageCount = Math.max(Math.ceil(mates.length / PAGE_SIZE), 1);
  const pageMates = mates.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  const firstName = profile?.full_name?.split(' ')[0];

  const planLabel =
    subscribed === null
      ? 'Checking your plan…'
      : subscribed
        ? planName || 'Subscribed'
        : `Free member · ${FREE_MATE_LIMIT} profiles`;

  const connectionsLeft = Math.max(allowance - used, 0);
  const lockedTitle =
    subscribed === true ? 'All connections used' : 'Subscribe to open other profiles';

  return (
    <MemberShell
      displayName={profile?.full_name}
      avatarUrl={avatarUrl}
      planLabel={planLabel}
      active="discover"
    >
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
              {subscribed === true
                ? 'Tap any profile to open it — each one you open uses a connection from your plan.'
                : subscribed === false
                  ? `Free members see ${FREE_MATE_LIMIT} profiles in full. Unlock the rest with a membership.`
                  : 'Checking what your plan can open…'}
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
              onChange={(event) => {
                setFeedState(event.target.value);
                setPage(0);
              }}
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
              <button
                type="button"
                onClick={() => {
                  setFeedState(homeState);
                  setPage(0);
                }}
                className="btn-quiet"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to {homeState}
              </button>
            )}
          </div>
        )}

        {dataError && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-hairline bg-sunken px-3.5 py-2.5 text-[0.78rem] text-ink-muted">
            <span>{dataError}</span>
            <button type="button" onClick={retryEverything} className="btn-quiet">
              Try again
            </button>
          </div>
        )}

        <MateSearchBar
          busy={searchBusy}
          matchBusy={matchBusy}
          active={searchResults !== null || matches !== null}
          seeking={seeking}
          onSearch={handleSearch}
          onMatch={handleMatch}
          onClear={clearSearch}
        />

        {searchResults === null && matches === null && !busy && mates.length > 0 && (
          <div className="mt-4 flex items-center gap-2 rounded-md border border-gold-line bg-gold-soft px-3.5 py-2.5 text-[0.78rem] text-ink-soft">
            <Lock className="h-3.5 w-3.5 shrink-0 text-gold" />
            <span>
              {subscribed === true && !unlimited ? (
                <>
                  {connectionsLeft > 0
                    ? `${connectionsLeft} of ${allowance} connections left — tap any profile to open it.`
                    : `All ${allowance} connections used. Upgrade to open more profiles.`}
                </>
              ) : subscribed === false ? (
                <>
                  Showing {unlockedCount} of {mates.length} available profiles in full
                  {lockedCount > 0 ? ` — ${lockedCount} locked.` : '.'}
                </>
              ) : (
                <>Checking your connections…</>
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

            {matchBusy ? (
              <div className="flex items-center justify-center py-20">
                <Loader2 className="h-6 w-6 animate-spin text-brand" />
              </div>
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
                        <MateTile mate={mate} onOpen={() => navigate(`/mates/${mate.id}`)} />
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

                <button type="button" onClick={() => closeResultView()} className="btn-quiet mt-4">
                  Back to all profiles
                </button>
              </>
            )}
          </section>
        ) : searchResults !== null ? (
          <section className="mt-6" aria-live="polite">
            <p className="eyebrow">Search results</p>
            <h2 className="mt-1 font-serif text-lg font-semibold text-ink">
              {searchBusy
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

            {searchBusy ? (
              <div className="flex items-center justify-center py-20">
                <Loader2 className="h-6 w-6 animate-spin text-brand" />
              </div>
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
                        onOpen={() => navigate(`/mates/${mate.id}`)}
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
        ) : busy ? (
          <div className="flex items-center justify-center py-24">
            <Loader2 className="h-6 w-6 animate-spin text-brand" />
          </div>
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
              onClick={() => setFeedAttempt((count) => count + 1)}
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
              <button
                type="button"
                onClick={() => {
                  setFeedState('');
                  setPage(0);
                }}
                className="btn-secondary mt-4"
              >
                Show all locations
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {pageMates.map((mate) =>
                mate.unlocked ? (
                  <MateTile
                    key={mate.id}
                    mate={mate}
                    onOpen={() => navigate(`/mates/${mate.id}`)}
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

            {mates.length < FREE_MATE_LIMIT + 1 && (
              <p className="mt-4 text-center text-[0.75rem] leading-relaxed text-ink-faint">
                Only a few profiles are available right now. Be patient — more members will be
                added.
              </p>
            )}

            <div className="mt-5 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setPage((current) => Math.max(current - 1, 0))}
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
                onClick={() => setPage((current) => Math.min(current + 1, pageCount - 1))}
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
