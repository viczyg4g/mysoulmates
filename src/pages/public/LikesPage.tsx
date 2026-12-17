import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Heart,
  Loader2,
  Lock,
  MessageCircle,
  Sparkles,
  UserRound,
  X,
  Zap,
} from 'lucide-react';
import { MemberShell } from '../../components/member/MemberShell';
import { MemberPhoto } from '../../components/member/MemberPhoto';
import { PullToRefresh } from '../../components/member/PullToRefresh';
import { BadgeCheck } from '../../components/member/BadgeCheck';
import { useBackToClose } from '../../hooks/useBackToClose';
import { useLikesOverview, likesKeys } from '../../hooks/useLikes';
import { useMemberIdentity } from '../../hooks/useMemberData';
import { memberKeys } from '../../lib/queryClient';
import {
  fetchMatches,
  fetchLikes,
  markLikesSeen,
  notifyLikeMatch,
  passLike,
  type LikeCard,
  type LikesOverview,
  type LikesResult,
} from '../../services/likes';
import { fetchContact, useConnection, whatsappUrl } from '../../services/interests';
import { fetchPlans } from '../../services/plans';
import { startCheckoutForLead } from '../../services/checkout';
import { submitLead } from '../../services/leadService';
import { updateMyProfile } from '../../services/memberProfile';
import { storageService } from '../../services/storage';
import type { Plan } from '../../types';

const naira = new Intl.NumberFormat('en-NG', {
  style: 'currency',
  currency: 'NGN',
  maximumFractionDigits: 0,
});

type Tab = 'likes' | 'matches';

interface PageData {
  likes: LikesResult;
  matches: LikeCard[];
}

/** A gold Boost border and glow only — never the word "Boosted". */
function tileShell(card: LikeCard) {
  return `relative aspect-[3/4] w-full overflow-hidden rounded-[24px] bg-sunken text-left shadow-raise transition-transform active:scale-[0.995] ${
    card.boosted ? 'boost-card' : 'ring-1 ring-black/5'
  }`;
}

const LikeTile: React.FC<{
  card: LikeCard;
  busy: boolean;
  newestFree: boolean;
  onPass: (card: LikeCard) => void;
  onLike: (card: LikeCard) => void;
  onLocked: () => void;
}> = ({ card, busy, newestFree, onPass, onLike, onLocked }) => {
  const newestTag = card.newest && newestFree;

  if (!card.revealed) {
    return (
      <button
        type="button"
        onClick={onLocked}
        aria-label={`${card.age ?? 'A member'} · ${card.state ?? 'Nigeria'} — tap to see who`}
        className={tileShell(card)}
      >
        <div className="absolute inset-0 bg-[linear-gradient(155deg,#40202a_0%,#2a1a20_52%,#1b1714_100%)]" />
        <div className="absolute inset-0 opacity-40 blur-[7px]">
          <MemberPhoto src={null} alt="" name="" className="scale-110" />
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-scrim/95 via-scrim/55 to-scrim/20" />
        {newestTag && (
          <span className="absolute left-2 top-2 rounded-full bg-gold px-2 py-1 text-[0.75rem] font-bold uppercase tracking-[0.08em] text-[#241703]">
            Newest · Free
          </span>
        )}
        <span className="absolute right-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur">
          <Lock className="h-4 w-4" />
        </span>
        <span className="absolute inset-x-3 bottom-3 text-white">
          <span className="block truncate font-display text-[1rem] font-semibold leading-tight">
            {card.age ? `${card.age}` : 'Member'}
            {card.state ? ` · ${card.state}` : ''}
          </span>
          <span className="mt-1 block text-[0.75rem] font-medium text-white/80">Tap to see who</span>
        </span>
      </button>
    );
  }

  return (
    <div className={tileShell(card)}>
      <MemberPhoto
        src={card.photoUrl ?? null}
        alt={card.full_name || ''}
        name={card.full_name || ''}
        className="transition-transform duration-500"
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-scrim via-scrim/45 to-transparent" />

      {newestTag && (
        <span className="absolute left-2 top-2 rounded-full bg-gold px-2 py-1 text-[0.75rem] font-bold uppercase tracking-[0.08em] text-[#241703]">
          Newest · Free
        </span>
      )}

      <div className="absolute right-2 top-2 flex flex-col gap-2">
        <button
          type="button"
          onClick={() => onPass(card)}
          disabled={busy}
          aria-label="Pass — hide this profile from my likes"
          className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/20 text-white backdrop-blur transition-colors hover:bg-white/30 disabled:opacity-60"
        >
          <X className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => onLike(card)}
          disabled={busy}
          aria-label="Like back"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-brand text-white shadow-raise transition-transform active:scale-95 disabled:opacity-60"
        >
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Heart className="h-4 w-4" fill="currentColor" />
          )}
        </button>
      </div>

      <Link
        to={card.id ? `/mates/${card.id}` : '/likes'}
        className="absolute inset-x-3 bottom-3 block text-white"
      >
        <span className="flex items-center gap-2 truncate font-display text-[1rem] font-semibold leading-tight">
          {card.first_name || card.full_name}
          {card.age ? `, ${card.age}` : ''}
          {card.has_badge && (
            <BadgeCheck
              size={14}
              color={card.badge_color || '#3B82F6'}
              checkColor={card.badge_check_color || '#FFFFFF'}
              title={card.badge_name || 'Verified'}
            />
          )}
        </span>
        <span className="mt-1 block truncate text-[0.75rem] text-white/80">
          {[card.occupation, card.state].filter(Boolean).join(' · ')}
        </span>
      </Link>
    </div>
  );
};

const PageSkeleton = () => (
  <div className="grid grid-cols-2 gap-3" aria-hidden>
    {Array.from({ length: 4 }).map((_, index) => (
      <div key={index} className="skeleton aspect-[3/4] w-full rounded-[24px]" />
    ))}
  </div>
);

export const LikesPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const identity = useMemberIdentity();
  const overview = useLikesOverview();

  const [tab, setTab] = useState<Tab>('likes');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<string | null>(null);
  const [checkoutBusy, setCheckoutBusy] = useState<string | null>(null);
  const [match, setMatch] = useState<{
    card: LikeCard;
    used: number;
    total: number;
    left: number;
    whatsappBusy: boolean;
    whatsappError: string | null;
  } | null>(null);

  useBackToClose(sheetOpen, () => setSheetOpen(false));
  useBackToClose(Boolean(match), () => setMatch(null));

  useEffect(() => {
    document.title = 'Likes | MySoulmates';
  }, []);

  useEffect(() => {
    if (identity.loading) return;
    if (!identity.userId) navigate('/login?next=/likes', { replace: true });
  }, [identity.loading, identity.userId, navigate]);

  const pageQuery = useQuery<PageData>({
    queryKey: likesKeys.page,
    queryFn: async () => {
      const [likes, matches] = await Promise.all([fetchLikes(), fetchMatches()]);
      return { likes, matches };
    },
    enabled: Boolean(identity.userId),
    staleTime: 60 * 1000,
    placeholderData: (previous) => previous,
  });

  const plansQuery = useQuery({
    queryKey: memberKeys.plans,
    queryFn: () => fetchPlans(),
    staleTime: 5 * 60 * 1000,
  });

  const likes = pageQuery.data?.likes.rows ?? [];
  const matches = pageQuery.data?.matches ?? [];
  const settings = pageQuery.data?.likes.settings ?? {
    women_see_likes_free: false,
    newest_like_free: true,
  };
  const unlocked = pageQuery.data?.likes.unlocked ?? false;
  const total = pageQuery.data?.likes.total ?? likes.length;

  const plans = (plansQuery.data?.data ?? []).filter((plan) => plan.price_ngn > 0);
  const cheapest = plans.length ? Math.min(...plans.map((plan) => plan.price_ngn)) : null;
  const featured = plans.find((plan) => plan.is_featured) ?? plans[0] ?? null;

  // The sheet opens on the MOST POPULAR plan.
  useEffect(() => {
    if (!sheetOpen) return;
    setSelectedPlan((current) => current ?? featured?.id ?? null);
  }, [sheetOpen, featured?.id]);

  const selected = plans.find((plan) => plan.id === selectedPlan) ?? featured;

  // Opening the page marks the likes as seen; the bubble drops to zero.
  useEffect(() => {
    if (!identity.userId) return;
    let alive = true;
    void markLikesSeen().then((ok) => {
      if (!alive || !ok) return;
      queryClient.setQueryData<LikesOverview>(likesKeys.overview, (current) =>
        current ? { ...current, unseen_count: 0 } : current
      );
    });
    return () => {
      alive = false;
    };
  }, [identity.userId, queryClient]);

  const refresh = useCallback(async () => {
    await queryClient.refetchQueries({ queryKey: likesKeys.page });
    await queryClient.refetchQueries({ queryKey: likesKeys.overview });
  }, [queryClient]);

  const pass = async (card: LikeCard) => {
    if (!card.id) return;
    setError(null);
    setBusyKey(card.row_key);
    const ok = await passLike(card.id);
    setBusyKey(null);
    if (!ok) {
      setError('We could not hide that profile just now. Please try again.');
      return;
    }
    queryClient.setQueryData<PageData>(likesKeys.page, (current) => {
      if (!current) return current;
      const rows = current.likes.rows.filter((row) => row.row_key !== card.row_key);
      return {
        ...current,
        likes: { ...current.likes, rows, total: Math.max(current.likes.total - 1, 0) },
      };
    });
    void queryClient.invalidateQueries({ queryKey: likesKeys.overview });
  };

  const likeBack = async (card: LikeCard) => {
    if (!card.id) return;
    setError(null);
    setBusyKey(card.row_key);
    // The one existing call that spends a connection.
    const result = await useConnection(card.id);
    setBusyKey(null);

    if (!result.ok) {
      if (result.error === 'limit_reached') {
        setSheetOpen(true);
        return;
      }
      setError(
        result.error === 'profile_incomplete'
          ? 'Add a photo and an About me to your profile first.'
          : 'We could not connect you just now. Please try again.'
      );
      return;
    }

    void notifyLikeMatch(card.id);
    void queryClient.invalidateQueries({ queryKey: likesKeys.page });
    void queryClient.invalidateQueries({ queryKey: likesKeys.overview });
    void queryClient.invalidateQueries({ queryKey: memberKeys.connections(identity.userId ?? '') });

    setMatch({
      card,
      used: result.connections_used ?? 0,
      total: result.connections_total ?? 0,
      left: result.connections_left ?? 0,
      whatsappBusy: false,
      whatsappError: null,
    });
  };

  /** "Say hello on WhatsApp" — the existing contact path, never cached here. */
  const sayHello = async () => {
    if (!match?.card.id) return;
    setMatch((current) =>
      current ? { ...current, whatsappBusy: true, whatsappError: null } : current
    );
    const number = await fetchContact(match.card.id);
    if (!number) {
      setMatch((current) =>
        current
          ? {
              ...current,
              whatsappBusy: false,
              whatsappError: 'That number is not available right now.',
            }
          : current
      );
      return;
    }
    window.open(
      whatsappUrl(number, match.card.first_name || match.card.full_name || 'there'),
      '_blank',
      'noopener,noreferrer'
    );
    setMatch((current) => (current ? { ...current, whatsappBusy: false } : current));
  };

  /** The existing checkout, for the plan chosen in the sheet. */
  const choosePlan = async (plan: Plan) => {
    if (!identity.session) {
      navigate('/login?next=/likes');
      return;
    }
    setCheckoutBusy(plan.id);
    setError(null);

    const source = identity.profile;
    let registrationId = source?.lead_id ?? '';

    if (!registrationId) {
      if (!source) {
        setCheckoutBusy(null);
        setError('Your profile is still loading. Please try again in a moment.');
        return;
      }
      const created = await submitLead({
        fullName: source.full_name ?? '',
        whatsapp: source.whatsapp ?? '',
        email: identity.session.user.email ?? null,
        consent: true,
        seekingGender: source.gender === 'woman' ? 'husband' : 'wife',
        quizAnswers: storageService.getQuizAnswers(),
        utm: storageService.getUtm(),
      });
      if (!created.success || !created.leadId) {
        setCheckoutBusy(null);
        setError(created.error || 'Could not prepare your checkout. Please try again.');
        return;
      }
      registrationId = created.leadId;
      void updateMyProfile(identity.session.user.id, { lead_id: registrationId });
    }

    const result = await startCheckoutForLead({ planId: plan.id, leadId: registrationId });
    if (result.status === 'error') {
      setCheckoutBusy(null);
      setError(result.message || 'Could not start checkout. Please try again.');
    }
  };

  const planLabel = identity.plan
    ? identity.plan.active
      ? identity.plan.planName || 'Subscribed'
      : 'Free account'
    : 'Free account';

  const matchPreference = match?.card.contact_preference ?? 'interest_first';
  const unpaid = !identity.plan?.active;

  const upgradeHint = useMemo(() => {
    if (cheapest === null) return 'Any plan unlocks them';
    return `Any plan from ${naira.format(cheapest)} unlocks them`;
  }, [cheapest]);

  return (
    <MemberShell active="likes">
      <PullToRefresh onRefresh={refresh}>
        <div className="shell py-6 sm:py-8">
          <div className="mx-auto max-w-2xl pb-24">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-[clamp(1.6rem,5vw,2rem)] font-semibold leading-tight tracking-[-0.02em] text-ink">
                Likes
              </h1>
              <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-3 py-1 text-[0.75rem] font-semibold text-brand">
                <Sparkles className="h-3 w-3" />
                {planLabel}
              </span>
            </div>

            <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-muted">
              {total === 0
                ? 'No one has tapped “I’m interested” on you yet.'
                : `${total} ${total === 1 ? 'person tapped' : 'people tapped'} “I’m interested” on you`}
            </p>

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setTab('likes')}
                aria-pressed={tab === 'likes'}
                className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-[0.75rem] font-semibold transition-colors ${
                  tab === 'likes'
                    ? 'bg-brand text-white'
                    : 'border border-hairline bg-raised text-ink-muted hover:text-ink'
                }`}
              >
                <Heart className="h-3.5 w-3.5" fill={tab === 'likes' ? 'currentColor' : 'none'} />
                Interested in you · {total}
              </button>
              <button
                type="button"
                onClick={() => setTab('matches')}
                aria-pressed={tab === 'matches'}
                className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-[0.75rem] font-semibold transition-colors ${
                  tab === 'matches'
                    ? 'bg-brand text-white'
                    : 'border border-hairline bg-raised text-ink-muted hover:text-ink'
                }`}
              >
                <MessageCircle className="h-3.5 w-3.5" />
                Matches · {matches.length}
              </button>
            </div>

            {error && (
              <p role="alert" className="mt-3 rounded-sm bg-brand-soft px-3 py-2 text-[0.75rem] text-brand">
                {error}
              </p>
            )}

            <div className="mt-4">
              {pageQuery.isPending ? (
                <PageSkeleton />
              ) : pageQuery.error ? (
                <div className="rounded-lg border border-dashed border-hairline-strong bg-raised px-5 py-8 text-center">
                  <p className="text-[0.875rem] font-semibold text-ink">Your likes did not load</p>
                  <button type="button" onClick={() => void pageQuery.refetch()} className="btn-secondary mt-3">
                    Try again
                  </button>
                </div>
              ) : tab === 'matches' ? (
                matches.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-hairline-strong bg-raised px-5 py-12 text-center">
                    <p className="text-[0.875rem] font-semibold text-ink">No matches yet</p>
                    <p className="mx-auto mt-1 max-w-xs text-[0.75rem] leading-relaxed text-ink-muted">
                      When you and another member are both interested in each other, you appear here.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    {matches.map((card) => (
                      <div key={card.row_key} className={tileShell(card)}>
                        <MemberPhoto
                          src={card.photoUrl ?? null}
                          alt={card.full_name || ''}
                          name={card.full_name || ''}
                        />
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-scrim via-scrim/45 to-transparent" />
                        <Link to={card.id ? `/mates/${card.id}` : '/likes'} className="absolute inset-x-3 bottom-3 block text-white">
                          <span className="flex items-center gap-2 truncate font-display text-[1rem] font-semibold leading-tight">
                            {card.first_name || card.full_name}
                            {card.age ? `, ${card.age}` : ''}
                            {card.has_badge && (
                              <BadgeCheck
                                size={14}
                                color={card.badge_color || '#3B82F6'}
                                checkColor={card.badge_check_color || '#FFFFFF'}
                                title={card.badge_name || 'Verified'}
                              />
                            )}
                          </span>
                          <span className="mt-1 block truncate text-[0.75rem] text-white/80">
                            {[card.occupation, card.state].filter(Boolean).join(' · ')}
                          </span>
                        </Link>
                      </div>
                    ))}
                  </div>
                )
              ) : likes.length === 0 ? (
                <div className="rounded-lg border border-dashed border-hairline-strong bg-raised px-5 py-12 text-center">
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-brand-soft text-brand">
                    <Heart className="h-5 w-5" />
                  </div>
                  <p className="mt-3 text-[0.875rem] font-semibold text-ink">No likes yet</p>
                  <p className="mx-auto mt-1 max-w-xs text-[0.75rem] leading-relaxed text-ink-muted">
                    Complete your profile and try a Boost to get seen.
                  </p>
                  <Link to="/boost" className="btn-primary mt-4">
                    <Zap className="h-4 w-4" /> Boost my profile
                  </Link>
                </div>
              ) : (
                <div data-testid="likes-grid" className="grid grid-cols-2 gap-3">
                  {likes.map((card) => (
                    <LikeTile
                      key={card.row_key}
                      card={card}
                      busy={busyKey === card.row_key}
                      newestFree={settings.newest_like_free}
                      onPass={pass}
                      onLike={likeBack}
                      onLocked={() => setSheetOpen(true)}
                    />
                  ))}
                </div>
              )}
            </div>

            {settings.women_see_likes_free && pageQuery.data?.likes.viewerIsWoman && (
              <p className="mt-4 rounded-sm bg-trust-soft px-3 py-2 text-[0.75rem] leading-relaxed text-trust">
                Free for women: you can see everyone who’s interested in you. Liking back still uses
                a connection.
              </p>
            )}

            <p className="mt-6 text-[0.75rem] leading-relaxed text-ink-faint">
              Boosted members who like you appear first. Every like here is from a real member.
            </p>
          </div>
        </div>
      </PullToRefresh>

      {/* Locked viewers: one sticky gold bar above the bottom nav. */}
      {!unlocked && total > 0 && (
        <div
          className="fixed inset-x-0 z-40 px-3"
          style={{ bottom: 'calc(112px + env(safe-area-inset-bottom, 0px))' }}
        >
          <div className="mx-auto flex max-w-2xl items-center gap-3 rounded-2xl border-2 border-gold bg-[#241a0c]/95 px-4 py-3 text-white shadow-[0_0_18px_rgba(245,181,68,0.35)] backdrop-blur md:hidden">
            <p className="min-w-0 flex-1 text-[0.75rem] leading-snug">
              See all {total} who like you · {upgradeHint}
            </p>
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              className="shrink-0 rounded-full bg-gold px-3 py-2 text-[0.75rem] font-bold text-[#241703]"
            >
              Upgrade
            </button>
          </div>
        </div>
      )}

      {/* Upgrade sheet */}
      {sheetOpen && (
        <div className="fixed inset-0 z-[55] flex items-end justify-center bg-scrim/60 p-0 sm:items-center sm:p-4">
          <button
            type="button"
            aria-label="Close"
            onClick={() => setSheetOpen(false)}
            className="absolute inset-0 h-full w-full cursor-default"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Unlock your likes"
            className="relative w-full max-w-md rounded-t-[24px] bg-raised p-5 shadow-raise sm:rounded-[24px]"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Upgrade</p>
                <h2 className="mt-1 font-display text-lg font-semibold text-ink">
                  {total} {total === 1 ? 'person is' : 'people are'} interested in you
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                aria-label="Close"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-sunken text-ink-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-2 text-[0.75rem] leading-relaxed text-ink-muted">
              Any paid plan shows exactly who they are — and includes the verified badge for as long
              as the plan lasts.
            </p>

            <div className="mt-4 space-y-2">
              {plans.map((plan) => {
                const activeChoice = selected?.id === plan.id;
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setSelectedPlan(plan.id)}
                    aria-pressed={activeChoice}
                    className={`flex w-full items-center gap-3 rounded-lg border px-3 py-3 text-left transition-colors ${
                      activeChoice
                        ? 'border-brand bg-brand-soft'
                        : 'border-hairline bg-raised hover:bg-ivory'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: plan.badge_color || '#3B82F6' }}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-[0.875rem] font-semibold text-ink">{plan.name}</span>
                        {plan.is_featured && (
                          <span className="shrink-0 rounded-full bg-gold-soft px-2 py-1 text-[0.75rem] font-bold uppercase tracking-[0.08em] text-gold">
                            Most popular
                          </span>
                        )}
                      </span>
                      <span className="block truncate text-[0.75rem] text-ink-faint">
                        {plan.duration_days ? `${plan.duration_days} days` : 'No fixed end'}
                      </span>
                    </span>
                    <span className="shrink-0 text-[0.75rem] font-semibold text-ink">
                      {naira.format(plan.price_ngn)}
                    </span>
                  </button>
                );
              })}
            </div>

            {error && (
              <p role="alert" className="mt-3 text-[0.75rem] text-brand">
                {error}
              </p>
            )}

            <button
              type="button"
              disabled={!selected || Boolean(checkoutBusy)}
              onClick={() => selected && void choosePlan(selected)}
              className="btn-primary mt-4 w-full disabled:opacity-60"
            >
              {checkoutBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : null}
              {selected
                ? `See who likes me · ${naira.format(selected.price_ngn)}`
                : 'Choose a plan'}
            </button>
            <button
              type="button"
              onClick={() => setSheetOpen(false)}
              className="btn-quiet mt-2 w-full"
            >
              Not now
            </button>
          </div>
        </div>
      )}

      {/* "It's a match!" */}
      {match && (
        <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center overflow-y-auto bg-[linear-gradient(165deg,#3b1220_0%,#1b1714_100%)] px-5 py-8 text-white">
          <div className="flex items-end justify-center">
            <div className="relative -mr-4 h-32 w-24 -rotate-6 overflow-hidden rounded-[20px] border-2 border-white/20 bg-white/10 shadow-raise">
              {identity.photoUrl ? (
                <img src={identity.photoUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-white/40">
                  <UserRound className="h-8 w-8" />
                </span>
              )}
            </div>
            <div className="relative -ml-4 h-32 w-24 rotate-6 overflow-hidden rounded-[20px] border-2 border-white/20 bg-white/10 shadow-raise">
              <MemberPhoto
                src={match.card.photoUrl ?? null}
                alt={match.card.full_name || ''}
                name={match.card.full_name || ''}
              />
            </div>
            <Heart
              className="match-heart absolute z-10 h-12 w-12 text-brand-on-photo"
              fill="currentColor"
              aria-hidden
            />
          </div>

          <h2 className="mt-6 font-display text-[1.7rem] font-semibold">It’s a match!</h2>
          <p className="mt-2 max-w-xs text-center text-[0.875rem] leading-relaxed text-white/80">
            You and {match.card.first_name || match.card.full_name} are both interested in each
            other.
          </p>

          {unpaid && (
            <p className="mt-3 text-[0.75rem] text-white/60">
              1 connection used · {match.left} left
            </p>
          )}

          {match.whatsappError && (
            <p className="mt-3 text-[0.75rem] text-brand-on-photo">{match.whatsappError}</p>
          )}

          <button
            type="button"
            onClick={() => {
              if (matchPreference === 'direct_whatsapp') {
                void sayHello();
                return;
              }
              setMatch(null);
              navigate(matchPreference === 'admin_intro' ? '/interests' : '/interests?tab=connected');
            }}
            disabled={match.whatsappBusy}
            className="mt-6 inline-flex w-full max-w-xs items-center justify-center gap-2 rounded-full bg-brand px-5 py-3 text-[0.875rem] font-semibold text-white disabled:opacity-60"
          >
            {match.whatsappBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <MessageCircle className="h-4 w-4" />
            )}
            {matchPreference === 'direct_whatsapp'
              ? 'Say hello on WhatsApp'
              : matchPreference === 'admin_intro'
                ? 'Ask admin to introduce us'
                : 'Keep the conversation going'}
          </button>
          <button
            type="button"
            onClick={() => setMatch(null)}
            className="mt-2 w-full max-w-xs rounded-full border border-white/25 px-5 py-3 text-[0.875rem] font-semibold text-white/85"
          >
            Keep browsing likes
          </button>
        </div>
      )}

    </MemberShell>
  );
};
