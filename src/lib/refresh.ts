/**
 * One refresh path for the whole member area.
 *
 * The pull gesture, the "Refresh" item in the account menu and the automatic
 * foreground refresh all end up here: shared member data (session, profile,
 * plan, connections, interests, notifications) is refetched first, then the
 * page's own handler refreshes only that screen's queries with the filters it
 * already has.
 *
 * Nothing here calls a database function that spends a connection.
 */

import type { Session } from '@supabase/supabase-js';
import { memberKeys, queryClient } from './queryClient';
import { applyUpdate, checkForUpdate } from './appUpdates';
import { invalidateProfileCache } from '../services/memberProfile';

export type RefreshPhase = 'idle' | 'refreshing' | 'done' | 'failed';

const REFRESH_DEADLINE_MS = 10_000;

let phase: RefreshPhase = 'idle';
const phaseListeners = new Set<(phase: RefreshPhase) => void>();

function setPhase(next: RefreshPhase) {
  if (phase === next) return;
  phase = next;
  phaseListeners.forEach((listener) => {
    try {
      listener(phase);
    } catch {
      /* ignore a broken subscriber */
    }
  });
}

export function getRefreshPhase(): RefreshPhase {
  return phase;
}

export function subscribeRefreshPhase(listener: (phase: RefreshPhase) => void): () => void {
  phaseListeners.add(listener);
  listener(phase);
  return () => phaseListeners.delete(listener);
}

/** The screen currently on show registers what "its data" means. */
let pageHandler: (() => Promise<unknown> | unknown) | null = null;

export function registerPageRefresh(handler: (() => Promise<unknown> | unknown) | null): () => void {
  pageHandler = handler;
  return () => {
    if (pageHandler === handler) pageHandler = null;
  };
}

/**
 * Refetches the data every member screen shares. `['me']` covers profile,
 * plan, connections and the signed photo URL; notifications and interests are
 * keyed on their own roots.
 */
export async function refreshMemberData(): Promise<void> {
  const session = queryClient.getQueryData<Session>(memberKeys.session);
  if (!session?.user?.id) return;

  // The profile read keeps a one-minute memory cache; a pull must bypass it.
  invalidateProfileCache();

  await Promise.all(
    [['session'], ['me'], ['notifications'], ['interests']].map((queryKey) =>
      queryClient.refetchQueries({ queryKey, type: 'active' }).catch(() => undefined)
    )
  );
}

function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('refresh_timeout')), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

const MIN_SPIN_MS = 450;

let inFlight: Promise<boolean> | null = null;

/**
 * Runs one refresh. Resolves true when the data (or a new version) arrived and
 * false when it timed out or failed.
 */
export function refreshNow(): Promise<boolean> {
  if (inFlight) return inFlight;

  inFlight = (async () => {
    setPhase('refreshing');
    const started = Date.now();

    // A new build wins: it reloads this same page, so the member sees the
    // update instead of stale code.
    const updateReady = await withDeadline(checkForUpdate(), 3000).catch(() => false);
    if (updateReady) {
      applyUpdate();
      return true;
    }

    try {
      await withDeadline(
        (async () => {
          await refreshMemberData();
          await pageHandler?.();
        })(),
        REFRESH_DEADLINE_MS
      );
      const elapsed = Date.now() - started;
      if (elapsed < MIN_SPIN_MS) {
        await new Promise((resolve) => setTimeout(resolve, MIN_SPIN_MS - elapsed));
      }
      setPhase('done');
      window.setTimeout(() => setPhase('idle'), 900);
      return true;
    } catch {
      setPhase('failed');
      window.setTimeout(() => setPhase('idle'), 2400);
      return false;
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
}

/** Short haptic tap on the devices that support it. Never throws. */
export function hapticTap(): void {
  try {
    navigator.vibrate?.(10);
  } catch {
    /* unsupported or blocked */
  }
}
