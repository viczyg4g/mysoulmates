/**
 * App version checks.
 *
 * A signed-in member keeps the app open for hours, and on a phone it lives in
 * its own window with no reload button. `version.json` is emitted by the build
 * with a fresh id, so the running app can tell that a newer deployment exists
 * and either offer the update or apply it during a pull-to-refresh.
 */

/** Replaced at build time by Vite; `dev` in a development server. */
const BUILD_ID = typeof __BUILD_ID__ === 'string' && __BUILD_ID__ ? __BUILD_ID__ : 'dev';

const VERSION_URL = '/version.json';
const CHECK_INTERVAL_MS = 30 * 60 * 1000;

export type UpdateState = 'idle' | 'available' | 'applying';

let state: UpdateState = 'idle';
const listeners = new Set<(state: UpdateState) => void>();

function setState(next: UpdateState) {
  if (state === next) return;
  state = next;
  listeners.forEach((listener) => {
    try {
      listener(state);
    } catch {
      /* a broken subscriber must not stop an update */
    }
  });
}

export function getUpdateState(): UpdateState {
  return state;
}

export function subscribeToUpdateState(listener: (state: UpdateState) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Asks the server for the current build id. Resolves true when a newer build
 * is published. Never throws and never blocks for long.
 */
export async function checkForUpdate(): Promise<boolean> {
  if (import.meta.env.DEV || typeof navigator === 'undefined') return false;

  // Ask the browser to look for a new service worker at the same time, so a
  // newly deployed worker is picked up too.
  void navigator.serviceWorker?.getRegistration?.().then((registration) => registration?.update());

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${VERSION_URL}?t=${Date.now()}`, {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) return false;
    const data = (await response.json()) as { id?: string };
    if (!data?.id || data.id === BUILD_ID) return false;
    setState('available');
    return true;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Brings the running page onto the new build: a waiting service worker is told
 * to take over (and the page reloads once it does), otherwise the page reloads
 * directly. The URL is untouched, so the member lands on the same page.
 */
export function applyUpdate(): void {
  setState('applying');
  if (typeof window === 'undefined') return;

  let reloaded = false;
  const reload = () => {
    if (reloaded) return;
    reloaded = true;
    window.location.reload();
  };

  const registration = navigator.serviceWorker?.getRegistration
    ? navigator.serviceWorker.getRegistration()
    : Promise.resolve(undefined);

  registration
    .then((reg) => {
      if (!reg?.waiting) {
        reload();
        return;
      }
      navigator.serviceWorker.addEventListener('controllerchange', reload, { once: true });
      reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      // Safety net: some engines do not fire `controllerchange` for a page
      // that was never controlled by a worker.
      window.setTimeout(reload, 2500);
    })
    .catch(reload);
}

/**
 * Checks on app open, whenever the app returns to the foreground, every 30
 * minutes while it stays open, and whenever the network comes back.
 * Returns a cleanup function.
 */
export function startUpdateChecks(): () => void {
  if (import.meta.env.DEV) return () => {};

  const check = () => {
    if (document.visibilityState === 'hidden') return;
    void checkForUpdate();
  };

  check();

  const interval = window.setInterval(check, CHECK_INTERVAL_MS);
  const onVisible = () => {
    if (document.visibilityState === 'visible') check();
  };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', check);

  return () => {
    window.clearInterval(interval);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', check);
  };
}
