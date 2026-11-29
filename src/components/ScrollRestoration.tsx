/**
 * Scroll restoration keyed by React Router's `location.key`.
 *
 * React Router's built-in `<ScrollRestoration />` only exists on the data
 * router, and this app uses `<BrowserRouter>`. This component does the same
 * job: it remembers the scroll offset of every history entry and puts the
 * member back exactly where they were when they press BACK, while a new
 * forward navigation still starts at the top.
 */

import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const STORE_KEY = 'mysoulmates:scroll-positions-v1';
const MAX_ENTRIES = 60;

const positions = new Map<string, number>();
let loaded = false;
let persistTimer: number | undefined;

function load() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = sessionStorage.getItem(STORE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, number>;
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'number' && Number.isFinite(value)) positions.set(key, value);
    }
  } catch {
    /* storage disabled — in-memory restoration still works */
  }
}

function persistNow() {
  try {
    const entries = [...positions.entries()].slice(-MAX_ENTRIES);
    sessionStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* ignore quota */
  }
}

function persistSoon() {
  if (persistTimer !== undefined) window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(persistNow, 200);
}

/**
 * The site opts into `scroll-behavior: smooth`, which would turn every restore
 * into a long animation that the next frame interrupts. Restoration has to be
 * instant.
 */
function jumpTo(y: number) {
  window.scrollTo({ top: y, left: 0, behavior: 'instant' as ScrollBehavior });
}

function restoreScroll(target: number) {
  if (target <= 0) {
    jumpTo(0);
    return;
  }

  /*
   * The page being left can free enough height, a moment after the restore,
   * for the browser to clamp the offset to 0 — most visibly in Safari. So the
   * offset is re-applied for a short, bounded window until the document has
   * held it long enough to be the real layout. A genuine scroll input from the
   * member cancels the whole thing immediately.
   */
  let frames = 0;
  let settled = 0;
  let cancelled = false;
  const cleanups: Array<() => void> = [];

  const stop = () => {
    cancelled = true;
    for (const off of cleanups) off();
  };

  const cancel = (event: Event) => {
    if (event.isTrusted) stop();
  };
  for (const name of ['wheel', 'touchstart', 'keydown', 'mousedown'] as const) {
    window.addEventListener(name, cancel, { passive: true });
    cleanups.push(() => window.removeEventListener(name, cancel));
  }

  /** Applies the offset, clamped to whatever the page can currently scroll. */
  const apply = () => {
    if (cancelled) return;
    const max = Math.max(document.documentElement.scrollHeight - window.innerHeight, 0);
    const y = Math.min(target, max);
    if (Math.abs(window.scrollY - y) > 2) {
      jumpTo(y);
      settled = 0;
    } else {
      settled += 1;
    }
    return max;
  };

  // The first attempt is synchronous: Safari throttles animation frames while
  // it finishes a history traversal, and waiting for one there loses the
  // restore entirely.
  apply();

  const step = () => {
    if (cancelled) return;
    const max = apply();
    frames += 1;

    // A dozen quiet frames at the full height: the layout has stopped moving.
    if ((settled >= 12 && (max ?? 0) >= target) || frames > 90) {
      stop();
      return;
    }
    window.requestAnimationFrame(step);
  };
  window.requestAnimationFrame(step);

  // A couple of late re-checks for engines whose frames are paused during the
  // traversal: the page being left can also free height and clamp the offset.
  for (const delay of [50, 150, 400]) {
    const timer = window.setTimeout(() => {
      if (!cancelled) apply();
    }, delay);
    cleanups.push(() => window.clearTimeout(timer));
  }
}

export const ScrollRestoration: React.FC = () => {
  const location = useLocation();
  const navigationType = useNavigationType();
  const previousKey = useRef<string | null>(null);
  const latestY = useRef(0);
  const previousPath = useRef<string | null>(null);
  const previousSearch = useRef<string>('');

  // Our own restoration must win over the browser's own guess.
  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
  }, []);

  useEffect(() => {
    const onScroll = () => {
      latestY.current = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // The position of the page being left is captured at click time and on
  // popstate. Reading it again when React re-renders is too late: by then the
  // new page has usually clamped the window to its own (shorter) height, which
  // used to save 0 instead of where the member actually was.
  useEffect(() => {
    const onClick = () => {
      if (previousKey.current) positions.set(previousKey.current, window.scrollY);
    };
    window.addEventListener('click', onClick, true);
    const onPopState = () => {
      if (previousKey.current) positions.set(previousKey.current, window.scrollY);
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('click', onClick, true);
    };
  }, []);

  useLayoutEffect(() => {
    load();

    const samePage = previousPath.current === location.pathname;
    const previousParams = new URLSearchParams(previousSearch.current);
    const nextParams = new URLSearchParams(location.search);
    // Paging is a `replace` on the same page: it must leave the member exactly
    // where they are. Any other query change (a new filter, a search view) is
    // still a fresh view and starts at the top.
    previousParams.delete('page');
    nextParams.delete('page');
    const pageOnly = samePage && previousParams.toString() === nextParams.toString();

    previousKey.current = location.key;
    previousPath.current = location.pathname;
    previousSearch.current = location.search;

    if (navigationType === 'POP') {
      const target = positions.get(location.key) ?? 0;
      latestY.current = target;
      restoreScroll(target);
    } else if (pageOnly) {
      // Carry the offset onto the replaced entry so BACK still restores it.
      positions.set(location.key, window.scrollY);
    } else {
      latestY.current = 0;
      positions.set(location.key, 0);
      jumpTo(0);
    }

    persistSoon();
  }, [location.key, location.pathname, location.search, navigationType]);

  // A phone that backgrounds the tab may never fire another scroll event;
  // saving on pagehide keeps the last position.
  useEffect(() => {
    const onHide = () => {
      if (previousKey.current) positions.set(previousKey.current, window.scrollY);
      persistNow();
    };
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, []);

  return null;
};
