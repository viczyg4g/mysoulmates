/**
 * The full-screen profile card that opens OVER Discover.
 *
 * It replaces the old "Back to matches" profile page for members who tap a
 * tile: the card is an overlay, so the grid behind it keeps its data, its page
 * and its scroll position, and the phone's BACK button closes the card.
 *
 * The card belongs to the SAME ordered list the member was browsing (same
 * filters, same ranking), so moving left/right walks that list in place. The
 * list is handed over whole, with the id that was tapped, and every step only
 * changes an index — no navigation, no reload, no jump to the top.
 *
 * Nothing here spends a connection by itself. The heart is the only control
 * that does: it calls the existing `use_connection` and lets the server keep
 * the same person from costing a second connection. Pass and the arrows never
 * spend anything. There is no hide-on-pass table for Discover, so pass is
 * view-only for now — it just moves on.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Briefcase,
  ChevronLeft,
  ChevronRight,
  Dna,
  Flag,
  GraduationCap,
  Heart,
  HeartHandshake,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  ShieldBan,
  ShieldCheck,
  Sparkles,
  UserRound,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MemberPhoto } from './MemberPhoto';
import { BadgeCheck } from './BadgeCheck';
import { ChatActions } from './ChatActions';
import { IntentionTag } from './IntentionTag';
import type { IntentionTagValue } from '../../services/intentions';
import { VerifiedBadgeSheet } from './VerifiedBadgeSheet';
import { useBackToClose } from '../../hooks/useBackToClose';
import { useBadgeColors } from '../../hooks/useBadge';
import { memberKeys } from '../../lib/queryClient';
import { m as motion } from 'motion/react';
import { useApplyConnectionUsage, useMemberIdentity } from '../../hooks/useMemberData';
import {
  MIGRATED_WHATSAPP_MESSAGE,
  blockProfile,
  fetchContact,
  fetchInterestState,
  reportProfile,
  useConnection,
  whatsappUrl,
  type InterestState,
} from '../../services/interests';
import {
  FREE_CONNECTIONS,
  fetchMateDetail,
  signedPhotoUrls,
  type MateDetail,
} from '../../services/memberProfile';

/** Everything a Discover tile already holds, plus who it belongs to. */
export interface CardMate {
  id: string;
  full_name: string;
  age: number;
  occupation: string;
  state_of_residence: string;
  photoUrl: string | null;
  verified?: boolean;
  badgeColor?: string | null;
  badgeCheckColor?: string | null;
  badgeName?: string | null;
  badgePlan?: string | null;
  boosted?: boolean;
  /** A profile this member can read in full right now. */
  unlocked?: boolean;
  /** The member's intention tag, when the feature is on and they chose one. */
  intention?: IntentionTagValue | null;
}

interface ProfileCardViewerProps {
  /** Kept mounted always, so the history entry it pushes can always unwind. */
  open: boolean;
  /** The SAME ordered list Discover was showing, in its ranking order. */
  mates: CardMate[];
  /** The person whose tile was tapped. */
  startId: string;
  onClose: () => void;
}

/** The three preferences the profile field can hold. */
type CardPreference = 'interest_first' | 'direct_whatsapp' | 'admin_intro';

const SWIPE_DISTANCE = 60;
const AXIS_SLOP = 10;
const AXIS_RATIO = 1.5;
/** Leave Android's system back gesture along the screen edges alone. */
const EDGE_GUARD = 24;

const REPORT_REASONS = [
  'Fake profile or photos',
  'Inappropriate messages',
  'Harassment or abuse',
  'Something else',
];

const SAFETY =
  'Take your time, meet in a public place first, and never send money to anyone you meet here.';

const PREFERENCE_TAGS: Record<CardPreference, { label: string; Icon: LucideIcon }> = {
  direct_whatsapp: { label: 'Open on WhatsApp', Icon: MessageCircle },
  admin_intro: { label: 'Admin introduction', Icon: ShieldCheck },
  interest_first: { label: 'Tap to show interest', Icon: Heart },
};

/** The profile's own field, read exactly as it is stored. */
function preferenceOf(value: string | null | undefined): CardPreference {
  if (value === 'direct_whatsapp') return 'direct_whatsapp';
  if (value === 'admin_intro') return 'admin_intro';
  return 'interest_first';
}

function firstNameOf(name: string | null | undefined): string {
  return (name ?? '').split(' ')[0] || 'this member';
}

function Chip({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <span className="inline-flex max-w-full items-center gap-2 rounded-full border border-white/15 bg-white/[0.08] px-3 py-2 text-[0.75rem] font-medium text-night-ink">
      <Icon className="h-3.5 w-3.5 shrink-0 text-brand-on-photo" aria-hidden />
      <span className="truncate">{label}</span>
    </span>
  );
}

export const ProfileCardViewer: React.FC<ProfileCardViewerProps> = ({
  open,
  mates,
  startId,
  onClose,
}) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const identity = useMemberIdentity();
  const applyUsage = useApplyConnectionUsage();

  const scroller = useRef<HTMLDivElement | null>(null);
  const bodyOverflow = useRef<string>('');

  /** The virtual last stop: a gentle "that's all" card, never a crash. */
  const endIndex = mates.length;
  const startIndex = useMemo(() => {
    const found = mates.findIndex((mate) => mate.id === startId);
    return found < 0 ? 0 : found;
  }, [mates, startId]);

  const [index, setIndex] = useState(startIndex);
  const [slide, setSlide] = useState<'next' | 'prev' | null>(null);
  /** True once the card itself has scrolled away and the details are being read. */
  const [reading, setReading] = useState(false);

  // Panels that belong to one person, never carried to the next.
  const [confirmSpend, setConfirmSpend] = useState(false);
  const [spendBusy, setSpendBusy] = useState(false);
  const [spendError, setSpendError] = useState<string | null>(null);
  const [sentStatus, setSentStatus] = useState<string | null>(null);
  const [menuMode, setMenuMode] = useState<null | 'menu' | 'block' | 'report' | 'reported'>(null);
  const [badgeSheetOpen, setBadgeSheetOpen] = useState(false);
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
  const [match, setMatch] = useState<{
    preference: CardPreference;
    left: number;
    whatsappBusy: boolean;
    whatsappError: string | null;
  } | null>(null);

  const atEnd = index >= endIndex;
  const mate = atEnd ? null : mates[index] ?? null;

  // Opening (or tapping a different person) starts at that person.
  useEffect(() => {
    if (!open) return;
    setIndex(startIndex);
    setSlide(null);
    setConfirmSpend(false);
    setSpendError(null);
    setSentStatus(null);
    setMenuMode(null);
    setMatch(null);
    setViewer(null);
    setViewerShown(false);
    setViewerClosing(false);
    setViewerDragY(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, startId]);

  // BACK closes the card first; the grid keeps its data and scroll.
  useBackToClose(open, onClose);

  // The page behind the card stays put; only the card scrolls.
  useEffect(() => {
    if (!open) return;
    bodyOverflow.current = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = bodyOverflow.current;
    };
  }, [open]);

  const step = useCallback(
    (direction: 1 | -1) => {
      setIndex((current) => {
        const next = current + direction;
        if (next < 0) return current;
        if (next > endIndex) return current;
        return next;
      });
      setSlide(direction === 1 ? 'next' : 'prev');
      setConfirmSpend(false);
      setSpendError(null);
      setSentStatus(null);
      setMenuMode(null);
      setMatch(null);
      setViewer(null);
      setViewerShown(false);
      setViewerClosing(false);
      setViewerDragY(0);
    },
    [endIndex]
  );

  // A new person starts at the top of the card — never mid-scroll.
  useEffect(() => {
    const element = scroller.current;
    if (element) element.scrollTop = 0;
    setReading(false);
  }, [index]);

  // The sticky bar is for reading the details; the round buttons own the card.
  const onScroll = () => {
    const element = scroller.current;
    if (!element) return;
    // The details sit right under the card, so any real scroll means reading.
    const next = element.scrollTop > Math.min(element.clientHeight * 0.12, 96);
    setReading((current) => (current === next ? current : next));
  };

  const lockedByFeed = mate ? mate.unlocked === false : false;

  /**
   * The full profile, from the same read the existing profile page uses.
   * Reading a profile never spends a connection — only `use_connection` does —
   * and the answer is shared with that page through the same query key.
   */
  const detailQuery = useQuery({
    queryKey: memberKeys.mate(mate?.id ?? 'none'),
    queryFn: async () => {
      const { detail, error } = await fetchMateDetail(mate!.id);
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
    enabled: Boolean(open && mate && !lockedByFeed),
    staleTime: 5 * 60 * 1000,
    retry: 0,
  });

  /**
   * Who is interested in whom, in the existing read the Connect card uses.
   * It reports the balance, an incoming interest (a mutual), and whether the
   * two of you are already connected.
   */
  const interestQuery = useQuery({
    queryKey: ['mateInterest', mate?.id ?? 'none'],
    queryFn: () => fetchInterestState(mate!.id),
    enabled: Boolean(open && mate && !lockedByFeed),
    staleTime: 30 * 1000,
  });

  const badgeColors = useBadgeColors(mate ? [mate.id] : []);
  const badgeInfo = mate ? badgeColors.data?.[mate.id] : undefined;

  const detail: MateDetail | undefined = detailQuery.data?.detail;
  const photos = detailQuery.data?.photos ?? (mate?.photoUrl ? [mate.photoUrl] : []);

  const openPhotoViewer = useCallback((photoIndex: number) => {
    setViewer(photoIndex);
    setViewerShown(false);
    setViewerClosing(false);
    setViewerDragY(0);
    viewerDragAxis.current = null;
    requestAnimationFrame(() => setViewerShown(true));
  }, []);

  const closePhotoViewer = useCallback(() => {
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
    viewerDragStart.current = {
      x: event.clientX,
      y: event.clientY,
      t: Date.now(),
    };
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
    if (viewerDragAxis.current === 'y') {
      setViewerDragY(dy);
    }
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
          closePhotoViewer();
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
    [closePhotoViewer, photos.length]
  );
  const isLocked = lockedByFeed || detail?.locked === true;

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (viewer !== null) {
        if (event.key === 'Escape') {
          event.preventDefault();
          closePhotoViewer();
        }
        if (event.key === 'ArrowLeft' && photos.length > 1) {
          setViewer((current) =>
            current === null ? current : (current - 1 + photos.length) % photos.length
          );
        }
        if (event.key === 'ArrowRight' && photos.length > 1) {
          setViewer((current) =>
            current === null ? current : (current + 1) % photos.length
          );
        }
        return;
      }
      if (event.key === 'Escape') {
        if (confirmSpend) {
          setConfirmSpend(false);
          return;
        }
        if (menuMode !== null) {
          setMenuMode(null);
          return;
        }
        if (match) {
          setMatch(null);
          return;
        }
        onClose();
        return;
      }
      if (match) return;
      if (event.key === 'ArrowLeft') step(-1);
      if (event.key === 'ArrowRight') step(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, step, onClose, viewer, confirmSpend, menuMode, match, closePhotoViewer, photos.length]);

  // A profile read reports the plan's usage; mirror it, exactly as the
  // existing profile page does, so the dashboard meter is already right.
  useEffect(() => {
    if (!detail) return;
    applyUsage(identity.userId, {
      used: detail.unlocks_used,
      allowance: detail.unlocks_allowance,
      active: detail.subscription_active,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, identity.userId]);

  // Photos the next swipe will need are fetched while the card is readable.
  useEffect(() => {
    if (!open || atEnd) return;
    const connection = (
      navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
    ).connection;
    const slow =
      Boolean(connection?.saveData) || /(^|-)2g$|3g$/.test(connection?.effectiveType ?? '');
    for (const offset of slow ? [1] : [1, 2, -1]) {
      const next = mates[index + offset];
      if (!next?.photoUrl) continue;
      const image = new Image();
      image.decoding = 'async';
      image.src = next.photoUrl;
    }
  }, [open, atEnd, index, mates]);

  const plan = identity.plan;
  const allowance = detail?.unlocks_allowance || plan?.allowance || FREE_CONNECTIONS;
  const usedCount = detail?.unlocks_used ?? plan?.used ?? 0;
  const subscribed = detail?.subscription_active ?? plan?.active ?? false;
  const unlimited = allowance >= 2147483647;
  const left = Math.max(allowance - usedCount, 0);

  const state: InterestState | null | undefined = interestQuery.data;
  const firstName = firstNameOf(detail?.full_name ?? mate?.full_name);
  const preference = preferenceOf(detail?.contact_preference);
  const alreadyConnected = Boolean(state?.connected || state?.already_connected);
  const connectionsLeft = state?.connections_left ?? left;
  const outOfConnections = !alreadyConnected && connectionsLeft <= 0;

  const openWhatsApp = useCallback(
    async (number?: string | null) => {
      const digits = number ?? (await fetchContact(mate?.id ?? ''));
      if (!digits) {
        setSpendError("This number isn't available yet. Connect first, then try again.");
        return;
      }
      window.open(whatsappUrl(digits, firstName), '_blank', 'noopener,noreferrer');
    },
    [mate?.id, firstName]
  );

  /** The heart: the only control that can spend a connection. */
  const onHeart = useCallback(() => {
    if (!mate) return;
    if (isLocked) {
      navigate('/plans');
      return;
    }
    setSpendError(null);
    if (alreadyConnected) {
      void openWhatsApp();
      return;
    }
    // The existing plans page is where a member gets more connections.
    if (outOfConnections) {
      navigate('/plans');
      return;
    }
    setConfirmSpend(true);
  }, [mate, isLocked, alreadyConnected, outOfConnections, navigate, openWhatsApp]);

  /** "Yes, connect": the one existing call that spends. */
  const spend = useCallback(async () => {
    if (!mate) return;
    const target = mate;
    const mutual = Boolean(state?.incoming_interest_id);
    setConfirmSpend(false);
    setSpendBusy(true);
    setSpendError(null);

    const result = await useConnection(target.id);
    setSpendBusy(false);

    if (typeof result.connections_used === 'number') {
      applyUsage(identity.userId, {
        used: result.connections_used,
        allowance: result.connections_total,
      });
    }

    if (!result.ok) {
      if (result.error === 'limit_reached') {
        navigate('/plans');
        return;
      }
      if (result.error === 'profile_incomplete') {
        setSpendError('Add a photo and an About me to your profile first.');
        return;
      }
      if (result.error === 'cooldown') {
        setSpendError('You reached out recently. You can try again after 30 days.');
        return;
      }
      if (result.error === 'no_whatsapp') {
        setSpendError("This member can't be contacted on WhatsApp yet.");
        return;
      }
      if (result.error === 'blocked' || result.error === 'profile_not_found') {
        setSpendError('You cannot connect with this member.');
        return;
      }
      setSpendError('We could not complete that just now. Please try again.');
      return;
    }

    void queryClient.invalidateQueries({ queryKey: ['mateInterest', target.id] });

    if (result.action === 'whatsapp') {
      if (result.contact) {
        window.open(
          whatsappUrl(
            result.contact,
            firstName,
            result.migrated ? MIGRATED_WHATSAPP_MESSAGE : undefined
          ),
          '_blank',
          'noopener,noreferrer'
        );
      }
      setSentStatus('accepted');
      return;
    }

    setSentStatus(result.status ?? 'pending');

    // They were already interested: this is the existing "It's a match!".
    if (mutual) {
      setMatch({
        preference,
        left: result.connections_left ?? 0,
        whatsappBusy: false,
        whatsappError: null,
      });
    }
  }, [
    mate,
    state?.incoming_interest_id,
    identity.userId,
    applyUsage,
    navigate,
    queryClient,
    firstName,
    preference,
  ]);

  const sayHello = useCallback(async () => {
    setMatch((current) =>
      current ? { ...current, whatsappBusy: true, whatsappError: null } : current
    );
    const number = await fetchContact(mate?.id ?? '');
    if (!number) {
      setMatch((current) =>
        current
          ? { ...current, whatsappBusy: false, whatsappError: 'That number is not available right now.' }
          : current
      );
      return;
    }
    window.open(whatsappUrl(number, firstName), '_blank', 'noopener,noreferrer');
    setMatch((current) => (current ? { ...current, whatsappBusy: false } : current));
  }, [mate?.id, firstName]);

  const doBlock = useCallback(async () => {
    if (!mate) return;
    await blockProfile(mate.id);
    setMenuMode(null);
    onClose();
  }, [mate, onClose]);

  const doReport = useCallback(
    async (reason: string) => {
      if (!mate) return;
      await reportProfile(mate.id, reason);
      setMenuMode('reported');
    },
    [mate]
  );

  // Gesture state: a swipe is only claimed once it is unmistakably horizontal.
  const drag = useRef({ x: 0, y: 0, axis: null as null | 'x' | 'y', dx: 0 });

  const onTouchStart = (event: React.TouchEvent) => {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    if (touch.clientX < EDGE_GUARD || touch.clientX > window.innerWidth - EDGE_GUARD) return;
    drag.current = { x: touch.clientX, y: touch.clientY, axis: null, dx: 0 };
  };

  const onTouchMove = (event: React.TouchEvent) => {
    const touch = event.touches[0];
    if (!touch) return;
    const dx = touch.clientX - drag.current.x;
    const dy = touch.clientY - drag.current.y;
    if (!drag.current.axis) {
      if (Math.abs(dx) < AXIS_SLOP && Math.abs(dy) < AXIS_SLOP) return;
      drag.current.axis = Math.abs(dx) > Math.abs(dy) * AXIS_RATIO ? 'x' : 'y';
    }
    if (drag.current.axis === 'x') drag.current.dx = dx;
  };

  const onTouchEnd = () => {
    const axis = drag.current.axis;
    const dx = drag.current.dx;
    drag.current.axis = null;
    drag.current.dx = 0;
    if (axis !== 'x' || Math.abs(dx) < SWIPE_DISTANCE) return;
    step(dx < 0 ? 1 : -1);
  };

  const cardName = mate?.full_name ?? '';
  const badgeColor = badgeInfo?.badge_color ?? mate?.badgeColor ?? '#3B82F6';
  const badgeCheckColor = badgeInfo?.badge_check_color ?? mate?.badgeCheckColor ?? '#FFFFFF';
  const badgeName = badgeInfo?.badge_name ?? mate?.badgeName ?? 'Badge';
  const badgePlan = badgeInfo?.plan_name ?? mate?.badgePlan;
  const preferenceTag = PREFERENCE_TAGS[preference];

  if (!open) return null;

  const percent =
    allowance > 0 ? Math.min(100, Math.round((usedCount / Math.max(allowance, 1)) * 100)) : 100;

  return (
    <div
      ref={scroller}
      role="dialog"
      aria-modal="true"
      aria-label="Profile card"
      data-testid="profile-card"
      onScroll={onScroll}
      className="fixed inset-0 z-[70] overflow-y-auto overscroll-contain bg-night text-night-ink"
    >
      <div className="mx-auto flex min-h-full w-full max-w-md flex-col">
        {atEnd || !mate ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-gold">
              <Sparkles className="h-5 w-5" />
            </div>
            <h2 className="mt-4 font-display text-xl font-semibold">That’s all for now</h2>
            <p className="mt-2 max-w-xs text-[0.875rem] leading-relaxed text-white/70">
              You have seen everyone in this list. New members are reviewed regularly — come
              back soon, or widen your search.
            </p>
            <button type="button" onClick={onClose} className="btn-primary mt-6 w-full max-w-xs">
              Back to Discover
            </button>
            <button
              type="button"
              onClick={() => step(-1)}
              className="mt-2 w-full max-w-xs py-2 text-[0.75rem] font-medium text-white/70"
            >
              ‹ Previous profile
            </button>
          </div>
        ) : (
          <>
            {/* The card: the photo, then who they are. */}
            <div
              key={mate.id}
              data-testid="profile-card-stage"
              onTouchStart={onTouchStart}
              onTouchMove={onTouchMove}
              onTouchEnd={onTouchEnd}
              onTouchCancel={onTouchEnd}
              style={
                slide
                  ? {
                      animation: `${
                        slide === 'next' ? 'card-in-next' : 'card-in-prev'
                      } 240ms var(--ease-out-quint) both`,
                    }
                  : undefined
              }
              className="relative isolate w-full"
            >
              <div className="relative isolate aspect-[3/4] w-full overflow-hidden bg-sunken sm:aspect-[4/5]">
                <MemberPhoto
                  key={photos[0] ?? 'none'}
                  src={photos[0] ?? mate.photoUrl}
                  alt={mate.full_name}
                  name={mate.full_name}
                  eager
                  width={720}
                  height={960}
                  className={isLocked ? 'scale-[1.04] blur-md' : ''}
                />

                {/* Tap the photo to open it full-screen. */}
                <button
                  type="button"
                  onClick={() => openPhotoViewer(0)}
                  aria-label="View photo full screen"
                  className="absolute inset-0 z-[1] cursor-zoom-in"
                />

                {/* One dark gradient at the bottom carries the name. */}
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-[72%] bg-gradient-to-t from-scrim via-scrim/80 to-transparent"
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-scrim/70 to-transparent"
                />

                {/* Top controls: close on the left, the menu on the right. */}
                <div
                  className="absolute inset-x-0 top-0 z-20 flex items-center justify-between px-4"
                  style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 0.7rem)' }}
                >
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Back to Discover"
                    className="flex h-10 w-10 items-center justify-center rounded-full glass-photo text-white"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMenuMode('menu')}
                    aria-label="Profile options"
                    className="flex h-10 w-10 items-center justify-center rounded-full glass-photo text-white"
                  >
                    <MoreHorizontal className="h-5 w-5" />
                  </button>
                </div>

                {isLocked ? (
                  <div
                    className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 px-6 text-center"
                    onClick={() => openPhotoViewer(0)}
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white">
                      <Lock className="h-5 w-5" />
                    </span>
                    <p className="text-[0.875rem] font-semibold text-white">This profile is locked</p>
                    <p className="max-w-[16rem] text-[0.75rem] leading-relaxed text-white/75">
                      The people you already connected with stay open. Renew or upgrade to open
                      someone new.
                    </p>
                    <motion.button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        navigate('/plans');
                      }}
                      whileTap={reducedMotion ? undefined : { scale: 0.97 }}
                      transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                      className="btn-primary btn-glow mt-1 !min-h-[40px] !text-[0.75rem]"
                    >
                      <Sparkles className="h-4 w-4" /> View plans
                    </motion.button>
                  </div>
                ) : (
                  <div
                    className="absolute inset-x-0 bottom-0 z-10 px-4 pb-4"
                    onClick={() => openPhotoViewer(0)}
                  >
                    <h1
                      data-testid="profile-card-name"
                      className="flex items-center gap-2 font-display text-[clamp(1.35rem,5.2vw,1.7rem)] font-semibold leading-tight tracking-[-0.02em] text-white"
                    >
                      <span className="truncate">{mate.full_name}</span>
                      {mate.verified && (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            setBadgeSheetOpen(true);
                          }}
                          aria-label={badgeName}
                          className="inline-flex shrink-0 rounded-full"
                        >
                          <BadgeCheck size={18} color={badgeColor} checkColor={badgeCheckColor} />
                        </button>
                      )}
                    </h1>

                    <p className="mt-1 truncate text-[0.875rem] text-white/80">
                      {mate.occupation}
                      {mate.state_of_residence ? ` · ${mate.state_of_residence}` : ''}
                    </p>

                    {mate.intention?.label && (
                      <div className="mt-2">
                        <IntentionTag intention={mate.intention} tone="photo" />
                      </div>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <span className="inline-flex max-w-full items-center gap-2 rounded-full glass-photo px-3 py-1 text-[0.75rem] font-semibold text-white">
                        <preferenceTag.Icon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{preferenceTag.label}</span>
                      </span>
                      {mate.state_of_residence && (
                        <span className="inline-flex max-w-full items-center gap-1 rounded-full glass-photo px-3 py-1 text-[0.75rem] font-medium text-white">
                          <MapPin className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{mate.state_of_residence}</span>
                        </span>
                      )}
                    </div>

                    <p className="mt-2 text-[0.75rem] font-medium text-white/60">
                      Swipe or tap › for the next person
                    </p>
                  </div>
                )}
              </div>

              {/* Below the card: everything the old page showed, re-laid-out. */}
              <div className="px-5 pb-40 pt-6">
                {!isLocked && (
                  <>
                    {!detail ? (
                      <div className="space-y-3" aria-hidden>
                        <div className="h-16 animate-pulse rounded-2xl bg-white/10" />
                        <div className="h-3 w-2/3 animate-pulse rounded bg-white/10" />
                        <div className="h-3 w-1/2 animate-pulse rounded bg-white/10" />
                      </div>
                    ) : (
                      <>
                        {!unlimited && (
                          <div className="rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3">
                            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                              <p
                                data-testid="connections-used"
                                className="text-[0.75rem] font-semibold text-night-ink"
                              >
                                {usedCount} of {allowance} connections used
                              </p>
                              <p className="text-[0.75rem] text-white/60">
                                {left > 0 ? `${left} left` : 'All connections used'}
                              </p>
                            </div>
                            <div
                              className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/15"
                              role="progressbar"
                              aria-valuemin={0}
                              aria-valuemax={allowance}
                              aria-valuenow={usedCount}
                              aria-label="Connections used"
                            >
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-brand to-[#c8557a]"
                                style={{ width: `${percent}%` }}
                              />
                            </div>
                            <p className="mt-2 text-[0.75rem] leading-relaxed text-white/60">
                              A connection is only used when you tap I’m interested.
                            </p>
                          </div>
                        )}

                        {detail.bio && (
                          <div className="mt-6">
                            <p className="label-caps text-white/50">About {firstName}</p>
                            <p className="mt-2 whitespace-pre-line text-[0.875rem] leading-relaxed text-white/85">
                              {detail.bio}
                            </p>
                          </div>
                        )}

                        <div className="mt-6">
                          <p className="label-caps text-white/50">Details</p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {detail.intention?.label && (
                              <IntentionTag intention={detail.intention} tone="photo" />
                            )}
                            {detail.genotype && (
                              <Chip icon={Dna} label={`Genotype ${detail.genotype}`} />
                            )}
                            {(detail.religion || detail.denomination) && (
                              <Chip
                                icon={HeartHandshake}
                                label={[detail.religion, detail.denomination]
                                  .filter(Boolean)
                                  .join(' · ')}
                              />
                            )}
                            <Chip icon={UserRound} label={`${detail.age} years`} />
                            {detail.occupation && (
                              <Chip icon={Briefcase} label={detail.occupation} />
                            )}
                            {detail.state_of_residence && (
                              <Chip icon={MapPin} label={detail.state_of_residence} />
                            )}
                            {detail.education && (
                              <Chip icon={GraduationCap} label={detail.education} />
                            )}
                          </div>
                        </div>

                        {photos.length > 1 && (
                          <div className="mt-6">
                            <p className="label-caps text-white/50">
                              Photos · {photos.length}
                            </p>
                            <div className="mt-2 grid grid-cols-3 gap-2">
                              {photos.slice(1, 7).map((url, position) => (
                                <button
                                  key={url}
                                  type="button"
                                  onClick={() => openPhotoViewer(position + 1)}
                                  aria-label={`Open photo ${position + 2} of ${photos.length}`}
                                  className="aspect-square overflow-hidden rounded-lg bg-white/10"
                                >
                                  <img
                                    src={url}
                                    alt={`${mate.full_name} photo ${position + 2}`}
                                    width={220}
                                    height={220}
                                    loading="lazy"
                                    decoding="async"
                                    className="h-full w-full object-cover"
                                  />
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        <p className="mt-6 text-[0.75rem] leading-relaxed text-white/45">{SAFETY}</p>
                      </>
                    )}
                  </>
                )}

                {/* The sticky action bar: reachable without scrolling back up. */}
                {reading && (
                <div
                  className="sticky z-20 mt-6 rounded-2xl border border-white/12 bg-night/95 px-3 py-2 shadow-lift backdrop-blur"
                  style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 7rem)' }}
                >
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => step(-1)}
                      disabled={index === 0}
                      aria-label="Go to the previous profile"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full glass-photo text-white disabled:opacity-35"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <motion.button
                      type="button"
                      onClick={onHeart}
                      disabled={spendBusy}
                      whileTap={reducedMotion ? undefined : { scale: 0.97 }}
                      transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                      className="btn-primary btn-glow flex-1 !min-h-[42px] !text-[0.75rem] disabled:opacity-60"
                    >
                      {spendBusy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : isLocked ? (
                        <Lock className="h-4 w-4" />
                      ) : (
                        <Heart className="h-4 w-4" />
                      )}
                      {isLocked ? 'View plans' : 'I’m interested'}
                    </motion.button>
                    <button
                      type="button"
                      onClick={() => step(1)}
                      aria-label="Go to the next profile"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full glass-photo text-white"
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  </div>
                </div>
                )}
              </div>
            </div>

          </>
        )}
      </div>

      {/* Actions — the round buttons, always within reach. */}
      {!atEnd && mate && (
        <div
          className="fixed inset-x-0 bottom-0 z-10 bg-gradient-to-t from-night via-night/95 to-transparent pt-8"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 0.9rem)' }}
        >
          <div className="mx-auto w-full max-w-md px-5">
            <ChatActions profileId={mate.id} firstName={firstName} compact />
          </div>
          <div className="mx-auto flex w-full max-w-md items-center justify-center gap-3 px-5">
            <button
              type="button"
              onClick={() => step(-1)}
              disabled={index === 0}
              aria-label="Previous profile"
              className="flex h-12 w-12 items-center justify-center rounded-full glass-photo text-white disabled:opacity-35"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => step(1)}
              aria-label="Pass and see the next profile"
              className="flex h-12 w-12 items-center justify-center rounded-full glass-photo text-white"
            >
              <X className="h-5 w-5" />
            </button>
            <motion.button
              type="button"
              onClick={onHeart}
              disabled={spendBusy}
              aria-label={isLocked ? 'View plans' : "I'm interested"}
              whileTap={reducedMotion ? undefined : { scale: 0.9 }}
              transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
              className="btn-glow flex h-14 w-14 items-center justify-center rounded-full bg-brand text-white shadow-lift disabled:opacity-60"
            >
              {spendBusy ? (
                <Loader2 className="h-6 w-6 animate-spin" />
              ) : isLocked ? (
                <Lock className="h-6 w-6" />
              ) : (
                <Heart className="h-6 w-6" />
              )}
            </motion.button>
            <button
              type="button"
              onClick={() => step(1)}
              aria-label="Next profile"
              className="flex h-12 w-12 items-center justify-center rounded-full glass-photo text-white"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>

          {sentStatus && (
            <p className="mx-auto mt-2 max-w-md px-5 text-center text-[0.75rem] leading-snug text-white/70">
              {sentStatus === 'accepted'
                ? 'You’re connected — say hello on WhatsApp.'
                : `Interest sent ✓ — waiting for ${firstName}`}
            </p>
          )}
          {spendError && (
            <p
              role="alert"
              className="mx-auto mt-2 max-w-md px-5 text-center text-[0.75rem] leading-snug text-brand-on-photo"
            >
              {spendError}
            </p>
          )}
        </div>
      )}

      {/* The existing confirmation before a connection is spent. */}
      {confirmSpend && mate && (
        <div className="fixed inset-0 z-[75] flex items-end justify-center bg-scrim/60 p-3 sm:items-center">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirm connection"
            className="w-full max-w-sm rounded-[22px] border border-hairline bg-raised p-5 text-ink shadow-lift"
          >
            <p className="text-[0.875rem] font-semibold leading-relaxed">
              Use 1 of your {Math.max(connectionsLeft, 1)} connections to connect with{' '}
              {firstName}?
            </p>
            <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted">
              You have {connectionsLeft} of {allowance} left. A connection is only used when you
              tap I’m interested.
            </p>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <motion.button
                type="button"
                onClick={() => void spend()}
                disabled={spendBusy}
                whileTap={reducedMotion ? undefined : { scale: 0.97 }}
                transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                className="btn-primary btn-glow flex-1 !min-h-[44px] !text-[0.875rem] disabled:opacity-60"
              >
                {spendBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Heart className="h-4 w-4" />
                )}
                Yes, connect
              </motion.button>
              <button
                type="button"
                onClick={() => setConfirmSpend(false)}
                className="btn-quiet flex-1 !min-h-[44px] !text-[0.875rem]"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* The existing "It's a match!" for a mutual interest. */}
      {match && mate && (
        <motion.div
          data-testid="match-moment"
          initial={reducedMotion ? false : { opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-[76] flex flex-col items-center justify-center overflow-y-auto bg-[linear-gradient(165deg,#3b1220_0%,#1b1714_100%)] px-5 py-8 text-white"
        >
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
                src={mate.photoUrl}
                alt={mate.full_name}
                name={mate.full_name}
                width={200}
                height={280}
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
            You and {firstName} are both interested in each other.
          </p>

          {!unlimited && (
            <p className="mt-3 text-[0.75rem] text-white/60">
              1 connection used · {match.left} left
            </p>
          )}

          {match.whatsappError && (
            <p className="mt-3 text-[0.75rem] text-brand-on-photo">{match.whatsappError}</p>
          )}

          <motion.button
            type="button"
            onClick={() => {
              if (match.preference === 'direct_whatsapp') {
                void sayHello();
                return;
              }
              setMatch(null);
              onClose();
              navigate(match.preference === 'admin_intro' ? '/interests' : '/interests?tab=connected');
            }}
            disabled={match.whatsappBusy}
            whileTap={reducedMotion ? undefined : { scale: 0.97 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            className="btn-glow mt-6 inline-flex w-full max-w-xs items-center justify-center gap-2 rounded-full bg-brand px-5 py-3 text-[0.875rem] font-semibold text-white disabled:opacity-60"
          >
            {match.whatsappBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <MessageCircle className="h-4 w-4" />
            )}
            {match.preference === 'direct_whatsapp'
              ? 'Say hello on WhatsApp'
              : match.preference === 'admin_intro'
                ? 'Ask admin to introduce us'
                : 'Keep the conversation going'}
          </motion.button>
          <button
            type="button"
            onClick={() => setMatch(null)}
            className="mt-2 w-full max-w-xs rounded-full border border-white/25 px-5 py-3 text-[0.875rem] font-semibold text-white/85"
          >
            Keep browsing
          </button>
        </motion.div>
      )}

      {/* The "..." menu: the same report and block options as the old page. */}
      {menuMode !== null && mate && (
        <div
          className="fixed inset-0 z-[75] flex items-end justify-center bg-scrim/60 sm:items-center sm:p-4"
          onClick={() => setMenuMode(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Profile options"
            className="w-full max-w-md rounded-t-[24px] bg-raised p-5 text-ink sm:rounded-[24px]"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <p className="font-display text-lg font-semibold">
                {menuMode === 'reported' ? 'Thank you' : firstName}
              </p>
              <button
                type="button"
                onClick={() => setMenuMode(null)}
                aria-label="Close"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-sunken text-ink-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {menuMode === 'menu' && (
              <div className="mt-3 space-y-2">
                <button
                  type="button"
                  onClick={() => setMenuMode('report')}
                  className="flex w-full items-center gap-3 rounded-lg border border-hairline px-3 py-3 text-left text-[0.875rem] font-medium text-ink hover:bg-ivory"
                >
                  <Flag className="h-4 w-4 text-ink-faint" /> Report profile
                </button>
                <button
                  type="button"
                  onClick={() => setMenuMode('block')}
                  className="flex w-full items-center gap-3 rounded-lg border border-hairline px-3 py-3 text-left text-[0.875rem] font-medium text-ink hover:bg-ivory"
                >
                  <ShieldBan className="h-4 w-4 text-ink-faint" /> Block {firstName}
                </button>
              </div>
            )}

            {menuMode === 'block' && (
              <>
                <p className="mt-2 text-[0.75rem] leading-relaxed text-ink-muted">
                  You will no longer see or contact each other.
                </p>
                <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => void doBlock()}
                    className="btn-primary flex-1 !min-h-[44px] !text-[0.875rem]"
                  >
                    Yes, block
                  </button>
                  <button
                    type="button"
                    onClick={() => setMenuMode(null)}
                    className="btn-quiet flex-1 !min-h-[44px] !text-[0.875rem]"
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}

            {menuMode === 'report' && (
              <>
                <p className="mt-2 text-[0.75rem] font-semibold">
                  Why are you reporting this profile?
                </p>
                <div className="mt-2 space-y-2">
                  {REPORT_REASONS.map((reason) => (
                    <button
                      key={reason}
                      type="button"
                      onClick={() => void doReport(reason)}
                      className="block w-full rounded-md border border-hairline px-3 py-3 text-left text-[0.75rem] text-ink hover:bg-ivory"
                    >
                      {reason}
                    </button>
                  ))}
                </div>
              </>
            )}

            {menuMode === 'reported' && (
              <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-muted">
                Report sent to our team. We look at every report.
              </p>
            )}
          </div>
        </div>
      )}

      <VerifiedBadgeSheet
        open={badgeSheetOpen}
        onClose={() => setBadgeSheetOpen(false)}
        kind="profile"
        firstName={firstName}
        badgeName={badgeName}
        badgeColor={badgeColor}
        badgeCheckColor={badgeCheckColor}
        planName={badgePlan}
      />

      {/* Full-size photo viewer (lightbox). */}
      {viewer !== null && photos[viewer] && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Photo ${viewer + 1} of ${photos.length}`}
          className={`fixed inset-0 z-[80] flex items-center justify-center bg-scrim/95 p-3 transition-opacity duration-200 ${viewerShown && !viewerClosing ? 'opacity-100' : 'opacity-0'}`}
          onClick={closePhotoViewer}
          onPointerDown={onViewerPointerDown}
          onPointerMove={onViewerPointerMove}
          onPointerUp={onViewerPointerUp}
          onPointerCancel={onViewerPointerUp}
          style={{ touchAction: 'none' }}
        >
          <img
            src={photos[viewer]}
            alt={`${cardName} photo ${viewer + 1}`}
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
              closePhotoViewer();
            }}
            aria-label="Close photo"
            className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm"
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
                    current === null ? current : (current - 1 + photos.length) % photos.length
                  );
                }}
                aria-label="Previous photo"
                className="absolute left-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  setViewer((current) => (current === null ? current : (current + 1) % photos.length));
                }}
                aria-label="Next photo"
                className="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
