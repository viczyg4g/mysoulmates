/**
 * Hides the floating bottom dock while the member reads downwards and brings it
 * back on any upward scroll, at the end of the page, or after half a breath at
 * rest in the top half.
 *
 * One passive scroll listener, one requestAnimationFrame per frame, and a
 * `data-hidden` attribute on the element — no React state, so scrolling never
 * re-renders the tree.
 */

import { useEffect, useRef } from 'react';

/** Below this the member is reading forwards, not nudging the page. */
const MIN_DELTA = 6;
/** The dock returns once the last content is this close to the bottom. */
const END_GAP = 96;
const IDLE_MS = 1500;

export function useAutoHideDock<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const dock = ref.current;
    if (!dock) return;

    let lastY = window.scrollY;
    let hidden = false;
    let ticking = false;
    let idleTimer = 0;

    const setHidden = (next: boolean) => {
      if (next === hidden) return;
      hidden = next;
      dock.dataset.hidden = next ? 'true' : 'false';
    };

    const update = () => {
      ticking = false;
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const delta = y - lastY;

      if (max - y < END_GAP || y <= 4) {
        setHidden(false);
        lastY = y;
        return;
      }

      if (Math.abs(delta) >= MIN_DELTA) {
        setHidden(delta > 0);
        lastY = y;
      }

      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        if (window.scrollY < max / 2) setHidden(false);
      }, IDLE_MS);
    };

    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(update);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.clearTimeout(idleTimer);
    };
  }, []);

  return ref;
}
