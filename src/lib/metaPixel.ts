/**
 * Meta Pixel helpers.
 *
 * The pixel base code lives in `index.html`, so `window.fbq` already exists on
 * every page before React mounts. It is a queue, not the real SDK, which means
 * events fired here before `fbevents.js` finishes downloading are buffered and
 * sent as soon as it arrives — nothing is lost on slow mobile data.
 *
 * No keys or tokens live here: the pixel ID is public by design and is set in
 * the base code only.
 */

type FbqFunction = (...args: unknown[]) => void;

declare global {
  interface Window {
    fbq?: FbqFunction;
  }
}

/** Queues one standard event. Silently does nothing if an extension blocked the pixel. */
export function trackMetaEvent(event: string, params?: Record<string, unknown>): void {
  if (typeof window === 'undefined') return;
  const fbq = window.fbq;
  if (typeof fbq !== 'function') return;

  if (params) {
    fbq('track', event, params);
  } else {
    fbq('track', event);
  }
}

/**
 * Fires a custom event (`fbq('trackCustom', …)`) — used for events Meta has no
 * standard name for, such as the app install prompt and its confirmation.
 */
export function trackMetaCustom(event: string, params?: Record<string, unknown>): void {
  if (typeof window === 'undefined') return;
  const fbq = window.fbq;
  if (typeof fbq !== 'function') return;

  if (params) {
    fbq('trackCustom', event, params);
  } else {
    fbq('trackCustom', event);
  }
}

/** Fires the standard PageView for the current route. */
export function trackMetaPageView(): void {
  trackMetaEvent('PageView');
}
