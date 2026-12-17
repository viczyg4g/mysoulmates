import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Heart, Loader2, Lock, MapPin, Sparkles, UserRound, X } from 'lucide-react';
import { memberKeys } from '../../lib/queryClient';
import { useConnections, useMemberIdentity } from '../../hooks/useMemberData';
import { fetchContact, useConnection, whatsappUrl } from '../../services/interests';
import { BadgeCheck } from './BadgeCheck';
import {
  markPeekShown,
  markSuggestionsSlid,
  peekAllowed,
  readHintState,
} from '../../utils/onboardingHints';

/** One suggestion, as the Discover feed already provides it. */
export interface SuggestionMate {
  id: string;
  full_name: string;
  age: number;
  occupation: string;
  state_of_residence: string;
  photoUrl: string | null;
  verified?: boolean;
  badgeColor?: string | null;
  badgeCheckColor?: string | null;
  /** Whether this card is readable in full for this member right now. */
  unlocked?: boolean;
}

interface SuggestionsPagerProps {
  /** The connections rectangle — page 0, the default. */
  connectionsCard: React.ReactNode;
  /** Whether the connections card is collapsed. */
  collapsed?: boolean;
  suggestions: SuggestionMate[];
  onOpen: (mate: SuggestionMate) => void;
  /** Shown when a card is tapped but the member has no access left. */
  onLocked?: () => void;
  /** The admin "Onboarding hints" switch. */
  hintsEnabled: boolean;
}

const PER_SLIDE = 2;
const SLIDE_MS = 300;
/** The same curve the rest of the app uses for settling motion. */
const EASE = 'cubic-bezier(.22,.61,.36,1)';
/** Past this share of the slot, a release hooks forward instead of back. */
const HOOK_RATIO = 0.28;
const PEEK_PX = 32;
const IDLE_MS = 10_000;

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function firstWord(name: string): string {
  return (name || 'Member').split(' ')[0];
}

const resting = (page: number) => `translate3d(-${page * 100}%, 0, 0)`;

/**
 * The Discover suggestions slider.
 *
 * Only the connections rectangle's slot moves: page 0 is the existing card and
 * the slides beside it are today's suggestions. The finger moves the track 1:1
 * (a transform, no transition); on release it settles on the nearest page with
 * a short ease, and the first/last pages get a rubber band. Nothing below the
 * slot is part of the track, so the rest of Discover never moves.
 *
 * The hints (the teaching peek) are passive: they only ever move the track,
 * never the page, and stop for good once the member slides it themselves.
 */
export const SuggestionsPager: React.FC<SuggestionsPagerProps> = ({
  connectionsCard,
  collapsed = false,
  suggestions,
  onOpen,
  onLocked,
  hintsEnabled,
}) => {
  const identity = useMemberIdentity();
  const connections = useConnections();
  const queryClient = useQueryClient();

  const showSuggestions = !collapsed && suggestions.length >= 2;
  const suggestionSlides = showSuggestions ? Math.ceil(suggestions.length / PER_SLIDE) : 0;
  const pageCount = showSuggestions ? 2 + suggestionSlides : 1;

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const firstPageRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef(0);
  const animating = useRef(false);
  const busyRef = useRef(false);
  const peekTimers = useRef<number[]>([]);
  const suppressClickUntil = useRef(0);

  const [page, setPage] = useState(0);
  const [slotHeight, setSlotHeight] = useState<number | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [connected, setConnected] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  const applyTransform = useCallback((transform: string, transitionMs: number) => {
    const track = trackRef.current;
    if (!track) return;
    track.style.transition = transitionMs > 0 ? `transform ${transitionMs}ms ${EASE}` : 'none';
    track.style.transform = transform;
  }, []);

  const stopPeek = useCallback(() => {
    peekTimers.current.forEach((timer) => window.clearTimeout(timer));
    peekTimers.current = [];
    if (!animating.current && !busyRef.current) {
      applyTransform(resting(pageRef.current), 0);
    }
  }, [applyTransform]);

  const settleOn = useCallback(
    (target: number, animate: boolean) => {
      const duration = animate && !prefersReducedMotion() ? SLIDE_MS : 0;
      animating.current = true;
      applyTransform(resting(target), duration);
      window.setTimeout(() => {
        pageRef.current = target;
        setPage(target);
        animating.current = false;
        applyTransform(resting(target), 0);
      }, duration);
    },
    [applyTransform]
  );

  // The page 0 card keeps its natural height; every slide is clipped to it, so
  // paging never changes the slot's height and nothing below it moves.
  useEffect(() => {
    const element = firstPageRef.current;
    if (!element) return;
    const measure = () => setSlotHeight(element.offsetHeight || null);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (animating.current) return;
    applyTransform(resting(pageRef.current), 0);
  }, [applyTransform]);

  /* ------------------------------------------------------------------ drag */

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (pageCount < 2 || animating.current || busyRef.current) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    stopPeek();
    const state = drag.current;
    state.active = true;
    state.pointerId = event.pointerId;
    state.startX = event.clientX;
    state.startY = event.clientY;
    state.dx = 0;
    state.axis = null;
    state.moved = false;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* not fatal — the window listeners still finish the gesture */
    }
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state.active || event.pointerId !== state.pointerId) return;

    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;

    if (!state.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        // Vertical: the page scrolls and the pager stays out of the way.
        state.active = false;
        return;
      }
      state.axis = 'x';
    }

    state.dx = dx;
    state.moved = Math.abs(dx) > 6;

    // Rubber band at the two ends: the track still follows, heavily damped.
    const canMove =
      dx < 0 ? pageRef.current < pageCount - 1 : pageRef.current > 0;
    const distance = canMove ? dx : dx * 0.3;
    applyTransform(
      `translate3d(calc(-${pageRef.current * 100}% + ${distance}px), 0, 0)`,
      0
    );
  };

  const finishDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state.active || event.pointerId !== state.pointerId) return;
    state.active = false;
    if (state.axis !== 'x') return;
    if (state.moved) suppressClickUntil.current = Date.now() + 350;

    const width = viewportRef.current?.clientWidth ?? 1;
    const hook = width * HOOK_RATIO;
    const current = pageRef.current;
    let target = current;
    if (state.dx <= -hook && current < pageCount - 1) target = current + 1;
    else if (state.dx >= hook && current > 0) target = current - 1;

    if (target !== current) {
      // A real slide is what retires the teaching peek for good.
      markSuggestionsSlid();
    }
    settleOn(target, true);
  };

  const onClickCapture = (event: React.MouseEvent) => {
    if (Date.now() < suppressClickUntil.current) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  const drag = useRef({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    dx: 0,
    axis: null as null | 'x' | 'y',
    moved: false,
  });

  /* ------------------------------------------------------------- auto peek */

  useEffect(() => {
    if (!hintsEnabled || pageCount < 2 || !peekAllowed(readHintState())) return;
    if (prefersReducedMotion()) return;

    let cancelled = false;
    const later = (fn: () => void, ms: number) => {
      peekTimers.current.push(window.setTimeout(() => { if (!cancelled) fn(); }, ms));
    };

    later(() => {
      if (pageRef.current !== 0) return;
      markPeekShown();
      const sweep = (start: number) => {
        later(() => applyTransform(`translate3d(-${PEEK_PX}px, 0, 0)`, 420), start);
        later(() => applyTransform('translate3d(0, 0, 0)', 420), start + 820);
      };
      sweep(0);
      sweep(1300);
      later(() => applyTransform(resting(0), 0), 2620);
    }, 1000);

    return () => {
      cancelled = true;
      peekTimers.current.forEach((timer) => window.clearTimeout(timer));
      peekTimers.current = [];
      if (!animating.current) applyTransform(resting(pageRef.current), 0);
    };
  }, [hintsEnabled, pageCount, applyTransform]);

  /* --------------------------------------------------------- idle return */

  useEffect(() => {
    if (page === 0) return;
    const timer = window.setTimeout(() => settleOn(0, true), IDLE_MS);
    return () => window.clearTimeout(timer);
  }, [page, confirmId, settleOn]);

  /* ---------------------------------------------------------- connections */

  const connect = async (mate: SuggestionMate) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setConfirmId(null);
    setBusyId(mate.id);
    setError(null);

    const result = await useConnection(mate.id);
    busyRef.current = false;
    setBusyId(null);

    if (!result.ok) {
      if (result.error === 'limit_reached') {
        if (identity.userId) {
          await queryClient.invalidateQueries({ queryKey: memberKeys.plan(identity.userId) });
        }
        setError('You have used all your connections. Upgrade to keep connecting.');
        return;
      }
      setError('We could not connect you just now. Please try again.');
      return;
    }

    setConnected((current) => ({ ...current, [mate.id]: true }));
    if (identity.userId) {
      await queryClient.invalidateQueries({ queryKey: memberKeys.plan(identity.userId) });
    }

    const number = result.contact ?? (await fetchContact(mate.id));
    if (number) {
      window.open(whatsappUrl(number, firstWord(mate.full_name)), '_blank', 'noopener,noreferrer');
    }
  };

  const openWhatsApp = async (mate: SuggestionMate) => {
    const number = await fetchContact(mate.id);
    if (!number) {
      setError('That number is not available right now.');
      return;
    }
    window.open(whatsappUrl(number, firstWord(mate.full_name)), '_blank', 'noopener,noreferrer');
  };

  const outOfConnections =
    connections.known && !connections.unlimited && connections.left <= 0;

  const renderSuggestion = (mate: SuggestionMate, near: boolean) => {
    const isConnected = Boolean(connected[mate.id]);
    const openCard = () => {
      if (mate.unlocked) onOpen(mate);
      else onLocked?.();
    };
    return (
      <div
        key={mate.id}
        role="button"
        tabIndex={0}
        onClick={openCard}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openCard();
          }
        }}
        className="flex min-w-0 flex-1 cursor-pointer flex-col"
      >
        {/* Square photo tile — photo fills the box (cover). */}
        <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-sunken ring-1 ring-black/5">
          {near && mate.photoUrl ? (
            <img
              src={mate.photoUrl}
              alt=""
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
            />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-ink-faint">
              <UserRound className="h-6 w-6" />
            </span>
          )}

          {/* Small round connect button in the bottom-right corner. */}
          <div className="absolute bottom-2 right-2">
            {isConnected ? (
                              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  void openWhatsApp(mate);
                }}
                aria-label="Connected — open WhatsApp"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500 text-white shadow-raise"
              >
                <Check className="h-4 w-4" />
              </button>
            ) : confirmId === mate.id ? (
              <div className="flex items-center gap-1 rounded-full bg-raised/95 px-2 py-1 shadow-raise backdrop-blur-sm">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    void connect(mate);
                  }}
                  disabled={busyId === mate.id}
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-brand text-white disabled:opacity-60"
                >
                  {busyId === mate.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    setConfirmId(null);
                  }}
                  disabled={busyId === mate.id}
                  className="flex h-7 w-7 items-center justify-center rounded-full border border-hairline text-ink-soft"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : outOfConnections ? (
              <Link
                to="/plans"
                aria-label="Upgrade to connect"
                onClick={(event) => event.stopPropagation()}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-ink/70 text-white shadow-raise backdrop-blur-sm"
              >
                <Lock className="h-4 w-4" />
              </Link>
            ) : (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  setError(null);
                  setConfirmId(mate.id);
                }}
                aria-label={`Connect with ${mate.full_name}`}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-brand text-white shadow-raise"
              >
                <Heart className="h-4 w-4" fill="currentColor" />
              </button>
            )}
          </div>
        </div>

        {/* Name + age, then location BELOW the tile. */}
        <div className="mt-2 px-1">
          <p className="flex items-center gap-1 truncate text-[0.75rem] font-semibold text-ink">
            <span className="truncate">
              {firstWord(mate.full_name)}, {mate.age}
            </span>
            {mate.verified && (
              <BadgeCheck
                size={12}
                color={mate.badgeColor || '#3B82F6'}
                checkColor={mate.badgeCheckColor || '#FFFFFF'}
              />
            )}
          </p>
          <p className="mt-1 flex items-center gap-1 truncate text-[0.75rem] text-ink-muted">
            <MapPin className="h-3 w-3 shrink-0" />
            <span className="truncate">{mate.state_of_residence}</span>
          </p>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-2">
      <div
        ref={viewportRef}
        className="suggestions-viewport"
        style={slotHeight ? { height: slotHeight } : undefined}
        role="group"
        aria-label={
          pageCount > 1
            ? 'Connections and today’s suggestions — swipe sideways'
            : 'Connections'
        }
        tabIndex={pageCount > 1 ? 0 : -1}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onClickCapture={onClickCapture}
        onKeyDown={(event) => {
          if (pageCount < 2 || animating.current) return;
          if (event.key === 'ArrowRight' && pageRef.current < pageCount - 1) {
            event.preventDefault();
            markSuggestionsSlid();
            settleOn(pageRef.current + 1, true);
          } else if (event.key === 'ArrowLeft' && pageRef.current > 0) {
            event.preventDefault();
            settleOn(pageRef.current - 1, true);
          }
        }}
      >
        <div ref={trackRef} className="suggestions-track">
          <div ref={firstPageRef} className="suggestions-slide">
            {connectionsCard}
          </div>

          {showSuggestions && Array.from({ length: suggestionSlides }).map(
            (_, index) => {
              const pair = suggestions.slice(index * PER_SLIDE, index * PER_SLIDE + PER_SLIDE);
              const near = Math.abs(index + 1 - page) <= 1;
              return (
                <div
                  key={`suggestions-${index}`}
                  className="suggestions-slide"
                  style={slotHeight ? { height: slotHeight } : undefined}
                  aria-hidden={page !== index + 1}
                >
                  <div className="flex h-full flex-col rounded-2xl border border-hairline bg-sunken/40 p-2">
                    <p className="mb-2 flex items-center gap-1 px-1 text-[0.75rem] font-semibold uppercase tracking-[0.12em] text-ink-faint">
                      <Sparkles className="h-3 w-3 text-brand" />
                      Today’s suggestions
                    </p>
                    <div className="flex min-h-0 flex-1 gap-2">
                      {pair.map((mate) => renderSuggestion(mate, near))}
                    </div>
                  </div>
                </div>
              );
            }
          )}

          {showSuggestions && (
            <div
              className="suggestions-slide"
              style={slotHeight ? { height: slotHeight } : undefined}
              aria-hidden={page !== pageCount - 1}
            >
              <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-hairline-strong bg-raised px-4 text-center">
                <Sparkles className="h-5 w-5 text-brand" />
                <p className="mt-2 font-display text-[0.875rem] font-semibold text-ink">
                  That’s all for today
                </p>
                <p className="mt-1 text-[0.75rem] leading-snug text-ink-muted">
                  Come back tomorrow for new suggestions.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="px-1 text-[0.75rem] text-brand">
          {error}
        </p>
      )}
    </div>
  );
};
