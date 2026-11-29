/**
 * Swipe paging for the Discover grid.
 *
 * The pages either side of the current one are drawn up front and laid side by
 * side, so a gesture never has to build anything: the finger moves a single
 * `transform`, and the browser only composites. Nothing re-renders while the
 * finger is down — which also keeps the touch stream alive, since replacing the
 * element under a finger makes the browser cancel the gesture.
 *
 * A touch is only claimed once it is unmistakably horizontal and it never
 * starts within 24px of a screen edge (Android's system back gesture). Vertical
 * scrolling, pull-to-refresh and taps keep working, and the click that follows
 * a swipe is swallowed so it cannot open a profile.
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

const SWIPE_DISTANCE = 60;
const AXIS_RATIO = 1.5;
const AXIS_SLOP = 10;
const EDGE_GUARD = 24;
const SLIDE_MS = 250;
const SLIDE = `transform ${SLIDE_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
const SPRING = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)';
/** Content follows the finger almost exactly; edges get a heavier drag. */
const DRAG = 0.92;
const EDGE_DRAG = 0.3;

interface SwipePagerProps {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
  /** `warm` is false until the first page has painted — see the dashboard. */
  renderPage: (page: number, isCurrent: boolean, warm: boolean) => React.ReactNode;
  /** Neighbouring pages may load their photos only once the first page is up. */
  warm?: boolean;
  /** Off while a search or match view replaces the grid. */
  enabled?: boolean;
  label?: string;
  className?: string;
  /** Fired once a horizontal gesture is recognised (dismisses the hint). */
  onSwipe?: () => void;
}

export const SwipePager: React.FC<SwipePagerProps> = ({
  page,
  pageCount,
  onPageChange,
  renderPage,
  warm = true,
  enabled = true,
  label = 'Match pages',
  className = '',
  onSwipe,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [sliding, setSliding] = useState<{ to: number; dir: 1 | -1 } | null>(null);
  const animating = useRef(false);

  const latest = useRef({ page, pageCount, enabled, onPageChange, onSwipe });
  latest.current = { page, pageCount, enabled, onPageChange, onSwipe };

  const hasPrevious = page > 0;
  const hasNext = page + 1 < pageCount;
  const neighbours = [
    ...(hasPrevious ? [page - 1] : []),
    page,
    ...(hasNext ? [page + 1] : []),
  ];
  const currentIndex = hasPrevious ? 1 : 0;
  const baseOffset = -currentIndex * 100;

  // Resting position: the current page in the viewport, no transition.
  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track || animating.current) return;
    track.style.transition = '';
    track.style.transform = `translate3d(${baseOffset}%, 0, 0)`;
  }, [baseOffset, page]);

  useEffect(() => {
    if (!sliding) return;
    const track = trackRef.current;
    const target = baseOffset + sliding.dir * 100;
    const raf = window.requestAnimationFrame(() => {
      if (!track) return;
      track.style.transition = SLIDE;
      track.style.transform = `translate3d(${target}%, 0, 0)`;
    });

    const timer = window.setTimeout(() => {
      animating.current = false;
      setSliding(null);
      latest.current.onPageChange(sliding.to);
    }, SLIDE_MS);

    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [sliding, baseOffset]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const state = {
      startX: 0,
      startY: 0,
      tracking: false,
      axis: null as null | 'x' | 'y',
      dragging: false,
      distance: 0,
      raf: 0,
      suppressClickUntil: 0,
    };

    const paint = () => {
      state.raf = 0;
      const track = trackRef.current;
      if (!track) return;
      track.style.transform = `translate3d(calc(${baseOffset}% + ${state.distance}px), 0, 0)`;
    };

    const schedule = () => {
      if (state.raf) return;
      state.raf = window.requestAnimationFrame(paint);
    };

    const springBack = () => {
      if (state.raf) {
        window.cancelAnimationFrame(state.raf);
        state.raf = 0;
      }
      const track = trackRef.current;
      if (track) {
        track.style.transition = SPRING;
        track.style.transform = `translate3d(${baseOffset}%, 0, 0)`;
      }
      window.setTimeout(() => {
        if (track) track.style.transition = '';
      }, 260);
    };

    const onTouchStart = (event: TouchEvent) => {
      if (!latest.current.enabled || animating.current) return;
      if (event.touches.length !== 1) return;
      const touch = event.touches[0];
      if (document.querySelector('[aria-modal="true"]')) return;
      if (touch.clientX < EDGE_GUARD || touch.clientX > window.innerWidth - EDGE_GUARD) return;

      state.startX = touch.clientX;
      state.startY = touch.clientY;
      state.tracking = true;
      state.axis = null;
      state.dragging = false;
      state.distance = 0;
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!state.tracking) return;
      const touch = event.touches[0];
      if (!touch) return;

      const dx = touch.clientX - state.startX;
      const dy = touch.clientY - state.startY;

      if (!state.axis) {
        if (Math.abs(dx) < AXIS_SLOP && Math.abs(dy) < AXIS_SLOP) return;
        if (Math.abs(dx) > Math.abs(dy) * AXIS_RATIO) {
          state.axis = 'x';
          state.dragging = true;
          latest.current.onSwipe?.();
        } else if (Math.abs(dy) > Math.abs(dx)) {
          // Vertical: the page scrolls, the pager stays out of the way.
          state.tracking = false;
          return;
        } else {
          return;
        }
      }

      if (state.axis !== 'x') return;
      if (event.cancelable) event.preventDefault();

      const canMove = dx < 0 ? latest.current.page + 1 < latest.current.pageCount : latest.current.page > 0;
      state.distance = dx * (canMove ? DRAG : EDGE_DRAG);
      schedule();
    };

    const onTouchEnd = () => {
      if (!state.dragging) {
        state.tracking = false;
        state.axis = null;
        return;
      }

      const dx = state.distance;
      const reached = Math.abs(dx) >= SWIPE_DISTANCE;
      state.tracking = false;
      state.dragging = false;
      state.axis = null;
      state.suppressClickUntil = Date.now() + 400;

      const dir: 1 | -1 = dx < 0 ? 1 : -1;
      const { page: current, pageCount: total } = latest.current;
      const target = current + dir;
      if (!reached || target < 0 || target >= total) {
        springBack();
        return;
      }

      animating.current = true;
      setSliding({ to: target, dir });
    };

    const onClickCapture = (event: MouseEvent) => {
      if (Date.now() < state.suppressClickUntil) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    // The gesture starts inside the grid; the rest is followed on the window so
    // that nothing drawn over the grid can swallow the end of the swipe.
    viewport.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });
    viewport.addEventListener('click', onClickCapture, true);

    return () => {
      viewport.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      viewport.removeEventListener('click', onClickCapture, true);
      if (state.raf) window.cancelAnimationFrame(state.raf);
    };
  }, [baseOffset]);

  /** Desktop: the arrow keys page the grid, and nothing else does. */
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (animating.current) return;
    if (event.key === 'ArrowRight' && hasNext) {
      event.preventDefault();
      animating.current = true;
      setSliding({ to: page + 1, dir: 1 });
    } else if (event.key === 'ArrowLeft' && hasPrevious) {
      event.preventDefault();
      animating.current = true;
      setSliding({ to: page - 1, dir: -1 });
    }
  };

  return (
    <div
      ref={viewportRef}
      className={`swipe-viewport ${className}`}
      role="group"
      aria-label={`${label} — swipe or use the arrow keys`}
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      <div ref={trackRef} className="swipe-track">
        {neighbours.map((panelPage) => (
          <div
            key={panelPage}
            className="swipe-panel"
            aria-hidden={panelPage !== page}
            data-page={panelPage + 1}
          >
            {renderPage(panelPage, panelPage === page, warm)}
          </div>
        ))}
      </div>
    </div>
  );
};
