/**
 * Pull to refresh.
 *
 * A one-finger drag downwards at the very top of the page moves the content
 * with the finger (rubber-banded), turns a burgundy spinner under the header
 * and, past the threshold, runs the shared refresh. Everything the gesture
 * touches is a `transform` written inside one requestAnimationFrame per touch
 * frame, and no React state changes while the finger moves, so the page keeps
 * its 60fps and never re-renders mid-pull.
 *
 * Nothing happens when the page is scrolled down, when the drag starts
 * sideways (the chip rows) or when it starts inside an open dialog, menu,
 * sheet or form control.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  getRefreshPhase,
  hapticTap,
  refreshNow,
  registerPageRefresh,
  subscribeRefreshPhase,
} from '../../lib/refresh';

interface PullToRefreshProps {
  children: React.ReactNode;
  /** Refreshes only this screen's queries; shared data is always refreshed. */
  onRefresh?: () => Promise<unknown> | unknown;
}

const THRESHOLD = 70;
const MAX_PULL = 110;
const RESISTANCE = 0.7;
/** Where the content rests while the refresh runs. */
const HOLD = 52;
const SPRING = 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';

const NO_PULL_SELECTOR =
  '[role="dialog"], [role="menu"], [role="listbox"], [data-no-pull], select, input, textarea, [contenteditable="true"]';

export const PullToRefresh: React.FC<PullToRefreshProps> = ({ children, onRefresh }) => {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const indicatorRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<HTMLSpanElement | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [failure, setFailure] = useState(false);

  // The page registers what "refresh this screen" means while it is mounted.
  useEffect(() => {
    if (!onRefresh) return;
    return registerPageRefresh(onRefresh);
  }, [onRefresh]);

  // The spinner and the live region follow the one shared refresh phase, so a
  // refresh started from the account menu looks exactly like a pull.
  useEffect(() => {
    const content = contentRef.current;
    const indicator = indicatorRef.current;

    const hold = () => {
      if (!content || !indicator) return;
      content.style.transition = SPRING;
      content.style.transform = `translate3d(0, ${HOLD}px, 0)`;
      indicator.dataset.visible = 'true';
      indicator.dataset.spinning = 'true';
      indicator.style.transform = 'translate3d(0, 0, 0) scale(1)';
      if (ringRef.current) ringRef.current.style.transform = '';
    };

    const collapse = () => {
      if (!content || !indicator) return;
      content.style.transition = SPRING;
      content.style.transform = 'translate3d(0, 0, 0)';
      indicator.dataset.spinning = 'false';
      indicator.dataset.visible = 'false';
      window.setTimeout(() => {
        if (!content) return;
        content.style.transition = '';
        content.style.transform = '';
        indicator.style.transform = '';
        if (ringRef.current) ringRef.current.style.transform = '';
      }, 340);
    };

    return subscribeRefreshPhase((phase) => {
      if (phase === 'refreshing') {
        setFailure(false);
        setAnnouncement('Refreshing…');
        hold();
        return;
      }
      if (phase === 'done') {
        collapse();
        setAnnouncement('Updated');
        return;
      }
      if (phase === 'failed') {
        collapse();
        setFailure(true);
        setAnnouncement("Couldn't refresh. Check your connection.");
        return;
      }
      setAnnouncement('');
    });
  }, []);

  useEffect(() => {
    const content = contentRef.current;
    const indicator = indicatorRef.current;
    const ring = ringRef.current;
    if (!content || !indicator || !ring) return;

    const state = {
      startX: 0,
      startY: 0,
      tracking: false,
      axis: null as null | 'x' | 'y',
      pulling: false,
      distance: 0,
      raf: 0,
    };

    const paint = () => {
      state.raf = 0;
      const distance = state.distance;
      content.style.transform = distance > 0 ? `translate3d(0, ${distance}px, 0)` : '';
      indicator.dataset.visible = distance > 2 ? 'true' : 'false';
      indicator.dataset.spinning = 'false';
      indicator.style.transform = `translate3d(0, ${Math.min(distance * 0.35, 26)}px, 0) scale(${
        0.72 + Math.min(distance / THRESHOLD, 1) * 0.28
      })`;
      ring.style.transform = `rotate(${distance * 2.6}deg)`;
    };

    const schedule = () => {
      if (state.raf) return;
      state.raf = window.requestAnimationFrame(paint);
    };

    const settle = () => {
      if (state.raf) {
        window.cancelAnimationFrame(state.raf);
        state.raf = 0;
      }
      state.distance = 0;
      content.style.transition = SPRING;
      content.style.transform = 'translate3d(0, 0, 0)';
      indicator.dataset.visible = 'false';
      indicator.style.transform = '';
      ring.style.transform = '';
      window.setTimeout(() => {
        content.style.transition = '';
        content.style.transform = '';
      }, 340);
    };

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) return;
      if (getRefreshPhase() === 'refreshing') return;
      const scrollTop = document.scrollingElement?.scrollTop ?? window.scrollY;
      if (scrollTop > 0) return;

      const target = event.target as Element | null;
      if (target?.closest?.(NO_PULL_SELECTOR)) return;
      if (document.querySelector('[aria-modal="true"]')) return;

      const touch = event.touches[0];
      state.startX = touch.clientX;
      state.startY = touch.clientY;
      state.tracking = true;
      state.axis = null;
      state.pulling = false;
      state.distance = 0;
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!state.tracking) return;
      const touch = event.touches[0];
      if (!touch) return;

      const dx = touch.clientX - state.startX;
      const dy = touch.clientY - state.startY;

      if (!state.axis) {
        // A sideways drag belongs to the chip row or the photo carousel.
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
          state.tracking = false;
          return;
        }
        if (dy <= 4 || Math.abs(dy) <= Math.abs(dx)) return;
        if ((document.scrollingElement?.scrollTop ?? window.scrollY) > 0) {
          state.tracking = false;
          return;
        }
        state.axis = 'y';
        state.pulling = true;
      }

      if (state.axis !== 'y') return;

      if (dy <= 0) {
        state.distance = 0;
        schedule();
        return;
      }

      // The gesture owns the touch now: stop the page's own overscroll and the
      // browser's pull-to-refresh from firing underneath it.
      if (event.cancelable) event.preventDefault();
      state.distance = Math.min(MAX_PULL, dy * RESISTANCE);
      schedule();
    };

    const onTouchEnd = () => {
      const wasPulling = state.pulling;
      state.tracking = false;
      state.pulling = false;
      state.axis = null;
      if (!wasPulling) return;

      const distance = state.distance;
      if (distance >= THRESHOLD) {
        hapticTap();
        void refreshNow();
        return;
      }
      settle();
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      if (state.raf) window.cancelAnimationFrame(state.raf);
    };
  }, []);

  return (
    <>
      <div ref={contentRef} className="ptr-content">
        {children}
      </div>

      <div
        ref={indicatorRef}
        className="ptr-indicator"
        data-visible="false"
        data-spinning="false"
        aria-hidden="true"
      >
        <span ref={ringRef} className="ptr-ring" />
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>

      {failure && (
        <div
          role="alert"
          className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+7rem)] left-1/2 z-[70] w-[min(20rem,calc(100vw-2rem))] -translate-x-1/2 rounded-full border border-hairline bg-raised px-4 py-3 text-center text-[0.75rem] font-medium text-ink shadow-raise md:bottom-6"
        >
          Couldn't refresh. Check your connection.
        </div>
      )}
    </>
  );
};

