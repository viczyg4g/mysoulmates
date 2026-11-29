import { useCallback, useEffect, useState } from 'react';

/**
 * One theme for the whole product.
 *
 * The theme is an attribute on <html> (`data-theme`), never a class sprinkled
 * through components: index.css re-points the design tokens from that single
 * attribute, so every surface, control and icon follows along. The choice is
 * persisted in localStorage and applied by a tiny inline script in index.html
 * before the first paint, so a returning member never sees the wrong theme
 * flash past.
 */

export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'mysoulmates:theme';
/** Fired after the attribute changes, so every mounted toggle stays in sync. */
export const THEME_EVENT = 'mysoulmates:theme-change';

/** Light is the product's own default; dark is only used when chosen. */
const DEFAULT_THEME: Theme = 'light';

function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark';
}

export function readStoredTheme(): Theme {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isTheme(stored) ? stored : DEFAULT_THEME;
  } catch {
    // Private mode or blocked storage: fall back to the default, never throw.
    return DEFAULT_THEME;
  }
}

export function activeTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

let transitionTimer: number | undefined;

export function applyTheme(
  theme: Theme,
  options: { persist?: boolean; animate?: boolean } = {}
): void {
  const { persist = true, animate = false } = options;
  const root = document.documentElement;

  // Colour transitions are enabled only for the swap itself, so they can never
  // slow down hover feedback or the page's other animations.
  const motionAllowed = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (animate && motionAllowed) {
    root.classList.add('theme-transition');
    window.clearTimeout(transitionTimer);
    transitionTimer = window.setTimeout(() => {
      root.classList.remove('theme-transition');
    }, 420);
  }

  root.dataset.theme = theme;
  root.style.colorScheme = theme;

  // The browser chrome (mobile address bar) should match the page, not clash.
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'dark' ? '#131110' : '#7A1B33');

  if (persist) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // A blocked store only means the choice lasts for this visit.
    }
  }

  window.dispatchEvent(new CustomEvent<Theme>(THEME_EVENT, { detail: theme }));
}

/** Applies the saved theme at startup (the inline script has usually done it). */
export function initTheme(): void {
  applyTheme(readStoredTheme(), { persist: false });
}

export function useTheme(): { theme: Theme; isDark: boolean; toggleTheme: () => void } {
  const [theme, setTheme] = useState<Theme>(() => activeTheme());

  useEffect(() => {
    const sync = () => setTheme(activeTheme());

    // Another tab may switch theme while this one is open.
    const onStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) return;
      applyTheme(isTheme(event.newValue) ? event.newValue : DEFAULT_THEME, {
        persist: false,
        animate: true,
      });
    };

    window.addEventListener(THEME_EVENT, sync);
    window.addEventListener('storage', onStorage);
    sync();

    return () => {
      window.removeEventListener(THEME_EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const toggleTheme = useCallback(() => {
    applyTheme(activeTheme() === 'dark' ? 'light' : 'dark', { animate: true });
  }, []);

  return { theme, isDark: theme === 'dark', toggleTheme };
}
