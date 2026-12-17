import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Briefcase,
  ChevronLeft,
  ChevronRight,
  Dna,
  GraduationCap,
  HeartHandshake,
  Lock,
  MapPin,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { recordProfileView } from '../../services/profileViews';
import { MemberShell } from '../../components/member/MemberShell';
import { BadgeCheck } from '../../components/member/BadgeCheck';
import { VerifiedBadgeSheet } from '../../components/member/VerifiedBadgeSheet';
import { PullToRefresh } from '../../components/member/PullToRefresh';
import { BackButton } from '../../components/BackButton';
import { InterestActionCard } from '../../components/member/InterestActionCard';
import { memberKeys, queryClient } from '../../lib/queryClient';
import { useApplyConnectionUsage, useMemberIdentity } from '../../hooks/useMemberData';
import { useBackToClose } from '../../hooks/useBackToClose';
import { useBadgeColors } from '../../hooks/useBadge';
import {
  FREE_CONNECTIONS,
  fetchMateDetail,
  signedPhotoUrls,
  type MateDetail,
} from '../../services/memberProfile';
import { IntentionTag } from '../../components/member/IntentionTag';
import type { IntentionTagValue } from '../../services/intentions';

/** The tile data handed over by the dashboard, so the page paints instantly. */
interface MateCardSnapshot {
  id: string;
  full_name: string;
  age: number;
  occupation: string;
  state_of_residence: string;
  photoUrl: string | null;
  verified?: boolean;
  intention?: IntentionTagValue | null;
}

function DetailRow({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value?: string | null;
}) {
  if (!value) return null;
  return (
    <div className="flex items-start gap-3">
      <span className="mt-1 text-ink-faint">{icon}</span>
      <div className="min-w-0">
        <p className="text-[0.75rem] uppercase tracking-[0.08em] text-ink-faint">{label}</p>
        <p className="text-[0.875rem] leading-snug text-ink">{value}</p>
      </div>
    </div>
  );
}

/** Holds the hero's shape while the details arrive, without hiding the photo. */
function DetailSkeletons() {
  return (
    <div className="mt-4 space-y-3" aria-hidden>
      <div className="h-3 w-2/3 animate-pulse rounded bg-sunken" />
      <div className="h-3 w-1/2 animate-pulse rounded bg-sunken" />
      <div className="mt-6 grid grid-cols-1 gap-3 rounded-md bg-sunken p-4 sm:grid-cols-2">
        {Array.from({ length: 6 }).map((_, index) => (
          <div key={index} className="h-8 animate-pulse rounded bg-ivory" />
        ))}
      </div>
    </div>
  );
}

export const MateProfilePage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const identity = useMemberIdentity();
  const applyUsage = useApplyConnectionUsage();
  const badgeColors = useBadgeColors(id ? [id] : []);
  const badgeInfo = id ? badgeColors.data?.[id] : undefined;

  const [viewer, setViewer] = useState<number | null>(null);
  const [viewerShown, setViewerShown] = useState(false);
  const [viewerClosing, setViewerClosing] = useState(false);
  const [viewerDragY, setViewerDragY] = useState(0);
  const [viewerDragging, setViewerDragging] = useState(false);
  const viewerDragStart = useRef<{ x: number; y: number; t: number } | null>(null);
  const viewerDragAxis = useRef<null | 'x' | 'y'>(null);
  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [badgeSheetOpen, setBadgeSheetOpen] = useState(false);
  /** Index of the photo open in the full-screen viewer, or null. */

  // Phone BACK closes the photo viewer instead of leaving the profile.
  useBackToClose(viewer !== null, () => setViewer(null));

  useEffect(() => {
    if (viewer === null) {
      setViewerShown(false);
      return;
    }
    setViewerShown(false);
    setViewerClosing(false);
    setViewerDragY(0);
    const raf = requestAnimationFrame(() => setViewerShown(true));
    return () => cancelAnimationFrame(raf);
  }, [viewer]);

  useEffect(() => {
    document.title = 'Member profile | MySoulmates';
  }, []);

  useEffect(() => {
    if (identity.loading) return;
    if (identity.userId) return;
    navigate(`/login?next=/mates/${id ?? ''}`, { replace: true });
  }, [identity.loading, identity.userId, id, navigate]);

  useEffect(() => {
    if (!id) navigate('/dashboard', { replace: true });
  }, [id, navigate]);

  /**
   * The tile the member just tapped. Reading it from the cache means the photo
   * and the name are on screen in the same commit as the route change; only
   * the extra details wait for the network.
   */
  const card = id
    ? queryClient.getQueryData<MateCardSnapshot>(memberKeys.mateCard(id))
    : undefined;

  const mateQuery = useQuery({
    queryKey: memberKeys.mate(id ?? 'none'),
    queryFn: async () => {
      const { detail, error } = await fetchMateDetail(id!);
      if (error || !detail) throw new Error(error || 'unavailable');
      const paths = detail.photo_paths || [];
      const signed = await signedPhotoUrls(paths);
      return {
        detail,
        photos: paths
          .map((path) => signed[path])
          .filter((url): url is string => Boolean(url)),
      };
    },
    enabled: Boolean(id && identity.userId),
    // Opening the same profile again, or coming BACK to it, is instant and
    // never touches the connection allowance twice.
    staleTime: 5 * 60 * 1000,
    retry: 0,
  });

  const detail: MateDetail | undefined = mateQuery.data?.detail;
  const photos = mateQuery.data?.photos ?? (card?.photoUrl ? [card.photoUrl] : []);

  const closeViewer = useCallback(() => {
    setViewerShown(false);
    setViewerClosing(true);
    const delay = reducedMotion ? 0 : 220;
    window.setTimeout(() => {
      setViewer(null);
      setViewerClosing(false);
      setViewerDragY(0);
      viewerDragAxis.current = null;
    }, delay);
  }, [reducedMotion]);

  const onViewerPointerDown = useCallback((event: React.PointerEvent) => {
    viewerDragStart.current = { x: event.clientX, y: event.clientY, t: Date.now() };
    viewerDragAxis.current = null;
    setViewerDragging(true);
    try {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    } catch {
      // ignore
    }
  }, []);

  const onViewerPointerMove = useCallback((event: React.PointerEvent) => {
    const start = viewerDragStart.current;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!viewerDragAxis.current) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      viewerDragAxis.current = Math.abs(dy) > Math.abs(dx) ? 'y' : 'x';
    }
    if (viewerDragAxis.current === 'y') setViewerDragY(dy);
  }, []);

  const onViewerPointerUp = useCallback(
    (event: React.PointerEvent) => {
      const start = viewerDragStart.current;
      if (!start) {
        setViewerDragging(false);
        return;
      }
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      const axis = viewerDragAxis.current;
      const elapsed = Math.max(Date.now() - start.t, 1);
      const velocity = Math.abs(dy) / elapsed;
      viewerDragStart.current = null;
      setViewerDragging(false);
      if (axis === 'y') {
        if (dy > 100 || (dy > 40 && velocity > 0.5)) {
          closeViewer();
        } else {
          setViewerDragY(0);
        }
      } else if (axis === 'x' && photos.length > 1 && Math.abs(dx) > 50) {
        setViewer((current) => {
          if (current === null) return current;
          return dx < 0
            ? (current + 1) % photos.length
            : (current - 1 + photos.length) % photos.length;
        });
      }
      viewerDragAxis.current = null;
    },
    [closeViewer, photos.length]
  );

  // A profile read reports the plan's usage; mirror it so the dashboard meter
  // is already correct when the member goes back.
  useEffect(() => {
    if (!detail) return;
    applyUsage(identity.userId, {
      used: detail.unlocks_used,
      allowance: detail.unlocks_allowance,
      active: detail.subscription_active,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, identity.userId]);

  // One view per profile per visit of this screen. Fire-and-forget: the server
  // de-duplicates a pair inside 24 hours and the push is grouped there, so the
  // profile never waits on it.
  const recordedView = useRef<string | null>(null);
  useEffect(() => {
    if (!detail || !id || !identity.userId) return;
    if (recordedView.current === id) return;
    recordedView.current = id;
    void recordProfileView(id);
  }, [detail, id, identity.userId]);

  // Full-screen viewer: arrow keys step through photos, Escape closes, and the
  // page behind it does not scroll.
  useEffect(() => {
    if (viewer === null) return;

    const total = photos.length;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeViewer();
      if (event.key === 'ArrowRight' && total > 1) {
        setViewer((current) => (current === null ? current : (current + 1) % total));
      }
      if (event.key === 'ArrowLeft' && total > 1) {
        setViewer((current) => (current === null ? current : (current - 1 + total) % total));
      }
    };

    window.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [viewer, photos.length]);

  const firstName = detail?.full_name?.split(' ')[0] ?? card?.full_name?.split(' ')[0] ?? '';
  const unlocksUsed = detail?.unlocks_used ?? 0;
  const unlocksAllowance = detail?.unlocks_allowance ?? 0;
  const limitedPlan = Boolean(detail?.subscription_active) && unlocksAllowance < 2147483647;
  const connectionsLeft = limitedPlan ? Math.max(unlocksAllowance - unlocksUsed, 0) : 0;
  const mateError = mateQuery.error ? (mateQuery.error as Error).message : null;
  // The number is deliberately not part of the profile payload. The card asks
  // the server for it only when the member taps Connect.

  /** Reading the same profile again never spends a connection. */
  const refreshMate = useCallback(async () => {
    if (!id) return;
    await queryClient.refetchQueries({ queryKey: memberKeys.mate(id) });
  }, [id]);

  const heroPhoto = photos[0] ?? card?.photoUrl ?? null;
  const hasSomething = Boolean(detail || card);

  return (
    <MemberShell active="discover">
      <PullToRefresh onRefresh={refreshMate}>
      <div className="shell py-6 sm:py-8">
        <BackButton label="Back to matches" fallback="/dashboard" className="mb-4" />

        {!hasSomething && mateQuery.isPending ? (
          <div className="mx-auto max-w-2xl overflow-hidden rounded-lg border border-hairline bg-raised shadow-raise">
            <div className="aspect-[4/5] animate-pulse bg-sunken sm:aspect-[4/3]" />
            <div className="p-5">
              <div className="h-5 w-1/2 animate-pulse rounded bg-sunken" />
              <DetailSkeletons />
            </div>
          </div>
        ) : !hasSomething || mateError ? (
          <div className="rounded-lg border border-dashed border-hairline-strong bg-raised px-6 py-12 text-center">
            <h1 className="font-display text-lg font-semibold text-ink">Profile unavailable</h1>
            <p className="mx-auto mt-2 max-w-sm text-[0.875rem] leading-relaxed text-ink-muted">
              {mateError === 'profile_not_found'
                ? 'This profile is no longer available.'
                : mateError || 'We could not load this profile.'}
            </p>
            <Link to="/dashboard" className="btn-secondary mt-4">
              Back to matches
            </Link>
          </div>
        ) : (
          <div className="mx-auto max-w-2xl">
            <div className="overflow-hidden rounded-lg border border-hairline bg-raised shadow-raise">
              <div className="relative aspect-[4/5] bg-sunken sm:aspect-[4/3]">
                {heroPhoto ? (
                  <img
                    src={heroPhoto}
                    alt={detail?.full_name ?? card?.full_name ?? ''}
                    width={800}
                    height={1000}
                    decoding="async"
                    className={`h-full w-full object-cover ${detail?.locked ? 'blur-md' : ''}`}
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-ink-faint">
                    <UserRound className="h-10 w-10" />
                  </div>
                )}

                {detail && !detail.locked && photos[0] && (
                  <button
                    type="button"
                    onClick={() => setViewer(0)}
                    aria-label="Open photo full screen"
                    className="absolute inset-0 z-10 cursor-zoom-in"
                  />
                )}

                {detail?.locked && (
                  <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-scrim/35 px-6 text-center backdrop-blur-[2px]">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-raised text-ink-muted shadow-raise">
                      <Lock className="h-4 w-4" />
                    </span>
                    <p className="text-[0.875rem] font-semibold text-white">
                      This profile is locked
                    </p>
                  </div>
                )}
              </div>

              <div className="p-5">
                <h1
                  data-testid="mate-name"
                  className="font-display text-[clamp(1.4rem,4.5vw,1.85rem)] font-semibold leading-tight tracking-[-0.02em] text-ink"
                >
                  {detail?.full_name ?? card?.full_name}
                  {(detail?.online ?? (card as any)?.online) && (
                    <span
                      aria-label="Online now"
                      className="ml-2 inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500 align-middle"
                    />
                  )}
                  {(detail?.verified ?? card?.verified) && (
                    <BadgeCheck
                      size={20}
                      asButton
                      onClick={() => setBadgeSheetOpen(true)}
                      color={badgeInfo?.badge_color || '#3B82F6'}
                      checkColor={badgeInfo?.badge_check_color || '#FFFFFF'}
                      title={badgeInfo?.badge_name || 'Badge'}
                      className="ml-1"
                    />
                  )}
                  {(detail ? !detail.locked : true) && (
                    <span className="text-ink-muted">
                      , {detail?.age ?? card?.age}
                    </span>
                  )}
                </h1>

                {(detail?.intention ?? card?.intention)?.label && (
                  <div className="mt-2">
                    <IntentionTag intention={detail?.intention ?? card?.intention} tone="photo" />
                  </div>
                )}

                {!detail ? (
                  <>
                    <p className="mt-1 text-[0.875rem] text-ink-muted">
                      {card?.occupation}
                      {card?.state_of_residence ? ` · ${card.state_of_residence}` : ''}
                    </p>
                    <DetailSkeletons />
                  </>
                ) : detail.locked ? (
                  <div className="mt-4 rounded-md border border-gold-line bg-gold-soft p-4">
                    <p className="text-[0.875rem] font-semibold text-ink">No connections left</p>
                    <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
                      All {unlocksAllowance || FREE_CONNECTIONS} of your connections have been used,
                      so other profiles are locked. People you already connected with stay open —
                      renew or upgrade to connect with someone new.
                    </p>
                    <Link to="/plans" className="btn-primary mt-3 w-full">
                      <Sparkles className="h-4 w-4" />
                      View plans
                    </Link>
                  </div>
                ) : (
                  <>
                    <p className="mt-1 text-[0.875rem] text-ink-muted">
                      {detail.occupation}
                      {detail.state_of_residence ? ` · ${detail.state_of_residence}` : ''}
                    </p>

                    {limitedPlan && (
                      <div className="mt-4 rounded-md border border-hairline bg-ivory p-3">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                          <p
                            data-testid="connections-used"
                            className="text-[0.75rem] font-semibold text-ink"
                          >
                            {unlocksUsed} of {unlocksAllowance} connections used
                          </p>
                          <p className="text-[0.75rem] text-ink-muted">
                            {connectionsLeft > 0
                              ? `${connectionsLeft} left — browse freely, Connect only when you're sure`
                              : 'All connections used'}
                          </p>
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-sunken">
                          <div
                            className="h-full rounded-full bg-brand"
                            style={{
                              width: `${Math.min(
                                100,
                                Math.round((unlocksUsed / Math.max(unlocksAllowance, 1)) * 100)
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                    )}

                    {photos.length > 1 && (
                      <div className="mt-4">
                        <div className="grid grid-cols-3 gap-2">
                          {photos.slice(1, 4).map((url, index) => (
                            <button
                              key={url}
                              type="button"
                              onClick={() => setViewer(index + 1)}
                              aria-label={`Open ${detail.full_name}'s photo ${index + 2} of ${photos.length} full screen`}
                              className="aspect-square overflow-hidden rounded-md bg-sunken ring-1 ring-hairline transition-transform active:scale-[0.98]"
                            >
                              <img
                                src={url}
                                alt={`${detail.full_name} photo ${index + 2}`}
                                width={200}
                                height={200}
                                loading="lazy"
                                decoding="async"
                                className="h-full w-full object-cover"
                              />
                            </button>
                          ))}
                        </div>
                        <p className="mt-2 text-[0.75rem] text-ink-faint">
                          Tap a photo to view it full size
                        </p>
                      </div>
                    )}

                    {detail.bio && (
                      <div className="mt-6">
                        <p className="label-caps text-ink-faint">About {firstName}</p>
                        <p className="mt-2 whitespace-pre-line text-[0.875rem] leading-relaxed text-ink-soft">
                          {detail.bio}
                        </p>
                      </div>
                    )}

                    <div className="mt-6 grid grid-cols-1 gap-3 rounded-md bg-sunken p-4 sm:grid-cols-2">
                      <DetailRow
                        icon={<MapPin className="h-4 w-4" />}
                        label="Lives in"
                        value={[detail.state_of_residence, detail.country_of_residence]
                          .filter(Boolean)
                          .join(', ')}
                      />
                      <DetailRow
                        icon={<MapPin className="h-4 w-4" />}
                        label="From"
                        value={detail.state_of_origin}
                      />
                      <DetailRow
                        icon={<Briefcase className="h-4 w-4" />}
                        label="Occupation"
                        value={detail.occupation}
                      />
                      <DetailRow
                        icon={<GraduationCap className="h-4 w-4" />}
                        label="Education"
                        value={detail.education}
                      />
                      <DetailRow
                        icon={<HeartHandshake className="h-4 w-4" />}
                        label="Faith"
                        value={[detail.religion, detail.denomination].filter(Boolean).join(' · ')}
                      />
                      <DetailRow
                        icon={<Dna className="h-4 w-4" />}
                        label="Genotype"
                        value={detail.genotype}
                      />
                    </div>

                    <InterestActionCard
                      profileId={detail.id}
                      firstName={firstName}
                      contactPreference={detail.contact_preference ?? 'interest_first'}
                      hasAccount={Boolean(detail.has_account)}
                    />
                  </>
                )}
              </div>
            </div>

            {viewer !== null && photos[viewer] && (
              <div
                role="dialog"
                aria-modal="true"
                aria-label={`${detail?.full_name ?? card?.full_name ?? 'Profile'} photo ${viewer + 1} of ${photos.length}`}
                className={`fixed inset-0 z-[60] flex items-center justify-center bg-scrim/95 p-3 transition-opacity duration-200 ${viewerShown && !viewerClosing ? 'opacity-100' : 'opacity-0'}`}
                onClick={closeViewer}
                onPointerDown={onViewerPointerDown}
                onPointerMove={onViewerPointerMove}
                onPointerUp={onViewerPointerUp}
                onPointerCancel={onViewerPointerUp}
                style={{ touchAction: 'none' }}
              >
                <img
                  src={photos[viewer]}
                  alt={`${detail?.full_name ?? card?.full_name ?? 'Profile'} photo ${viewer + 1}`}
                  decoding="async"
                  onClick={(event) => event.stopPropagation()}
                  draggable={false}
                  className="max-h-[86svh] max-w-full rounded-md object-contain select-none"
                  style={{
                    transform: viewerDragging
                      ? `translate3d(0, ${viewerDragY}px, 0)`
                      : viewerClosing
                      ? 'translate3d(0, 40px, 0)'
                      : viewerShown
                      ? 'translate3d(0, 0, 0) scale(1)'
                      : 'translate3d(0, 0, 0) scale(0.9)',
                    opacity: viewerDragging
                      ? Math.max(0, 1 - Math.abs(viewerDragY) / 300)
                      : viewerShown
                      ? 1
                      : 0,
                    transition: viewerDragging
                      ? 'none'
                      : 'transform 220ms var(--ease-out-quint), opacity 220ms var(--ease-out-quint)',
                    willChange: 'transform, opacity',
                  }}
                />

                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    closeViewer();
                  }}
                  aria-label="Close photo"
                  className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm transition-colors hover:bg-white/25"
                >
                  <X className="h-5 w-5" />
                </button>

                {photos.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        setViewer((current) =>
                          current === null
                            ? current
                            : (current - 1 + photos.length) % photos.length
                        );
                      }}
                      aria-label="Previous photo"
                      className="absolute left-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm transition-colors hover:bg-white/25"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        setViewer((current) =>
                          current === null ? current : (current + 1) % photos.length
                        );
                      }}
                      aria-label="Next photo"
                      className="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm transition-colors hover:bg-white/25"
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                    <span className="absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full bg-white/15 px-3 py-1 text-[0.75rem] font-medium text-white backdrop-blur-sm">
                      {viewer + 1} / {photos.length}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      </PullToRefresh>
      <VerifiedBadgeSheet
        open={badgeSheetOpen}
        onClose={() => setBadgeSheetOpen(false)}
        kind="profile"
        firstName={firstName}
        badgeName={badgeInfo?.badge_name}
        badgeColor={badgeInfo?.badge_color}
        badgeCheckColor={badgeInfo?.badge_check_color}
        planName={badgeInfo?.plan_name}
      />
    </MemberShell>
  );
};
