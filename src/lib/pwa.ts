/**
 * Install prompt plumbing.
 *
 * `beforeinstallprompt` fires at most once, often before React has mounted, so
 * the event is captured at module load and components subscribe to it.
 */

import { trackMetaCustom } from './metaPixel';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
const subscribers = new Set<() => void>();

function notify() {
  subscribers.forEach((listener) => {
    try {
      listener();
    } catch {
      /* a broken subscriber must not break the rest */
    }
  });
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notify();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    rememberAppInstalled();
    try {
      localStorage.removeItem(INSTALL_DISMISSED_KEY);
    } catch {
      /* ignore */
    }
    // The browser has confirmed the install — the only trustworthy signal.
    trackMetaCustom('AppInstalled');
    notify();
  });
}

export const INSTALL_DISMISSED_KEY = 'mysoulmates-install-prompt-dismissed';
/** Set once the browser confirms an install, so no surface offers it again. */
const INSTALLED_KEY = 'mysoulmates-app-installed';
const DISMISS_DAYS = 7;

export function subscribeToInstallPrompt(listener: () => void): () => void {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}

export function getInstallPrompt(): BeforeInstallPromptEvent | null {
  return deferredPrompt;
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true || iosStandalone === true
  );
}

/** iOS Safari cannot be prompted programmatically — it needs manual steps. */
export function isIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

/** iPhone, iPad or iPod — including iPadOS 13+, which reports itself as a Mac. */
export function isAppleMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  if (/iphone|ipad|ipod/i.test(ua)) return true;
  return /macintosh/i.test(ua) && navigator.maxTouchPoints > 1;
}

/** Safari on iPhone/iPad is the only Apple browser that can add to the Home Screen. */
export function isIosSafari(): boolean {
  if (!isAppleMobile()) return false;
  return !/crios|fxios|edgios|opios|mercury/i.test(navigator.userAgent);
}

/** Already installed: running as the app now, or installed from this browser before. */
export function isAppInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  if (isStandalone()) return true;
  try {
    return localStorage.getItem(INSTALLED_KEY) === '1';
  } catch {
    return false;
  }
}

export function rememberAppInstalled(): void {
  try {
    localStorage.setItem(INSTALLED_KEY, '1');
  } catch {
    /* ignore */
  }
}

/** Android/iOS browser tab vs. an already-installed home-screen app. */
export function isMobileBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent);
}

export function wasInstallPromptDismissed(): boolean {
  try {
    const raw = localStorage.getItem(INSTALL_DISMISSED_KEY);
    if (!raw) return false;
    const dismissedAt = Number(raw);
    if (!Number.isFinite(dismissedAt)) return false;
    return Date.now() - dismissedAt < DISMISS_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

export function rememberInstallPromptDismissed() {
  try {
    localStorage.setItem(INSTALL_DISMISSED_KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
}

let pendingPrompt: Promise<'accepted' | 'dismissed' | 'unavailable'> | null = null;

export function hasInstallPrompt(): boolean {
  return deferredPrompt !== null;
}

/**
 * Opens the browser's install sheet.
 *
 * `beforeinstallprompt` can be answered only once, so the captured event is
 * released after the first attempt whether the visitor installs or not; the
 * banner then falls back to manual Add-to-Home-Screen steps. Concurrent
 * callers share one attempt so a tap cannot open the sheet twice.
 */
export function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (pendingPrompt) return pendingPrompt;

  const event = deferredPrompt;
  if (!event) return Promise.resolve('unavailable');

  // Released up front: from here on this event is spent.
  deferredPrompt = null;

  pendingPrompt = (async () => {
    try {
      await event.prompt();
      const choice = await event.userChoice;
      if (choice.outcome === 'accepted') return 'accepted' as const;
      return 'dismissed' as const;
    } catch {
      return 'unavailable' as const;
    } finally {
      pendingPrompt = null;
      notify();
    }
  })();

  return pendingPrompt;
}

/** Registered from main.tsx after first paint in production builds. */
export function registerServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  if (import.meta.env.DEV) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* installability degrades gracefully if registration fails */
    });
  });
}
