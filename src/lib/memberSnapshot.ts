/**
 * The last known member state, kept in sessionStorage.
 *
 * A full page refresh (or a cold app start from the home screen) used to show
 * "Your account" and "Checking your plan…" until Supabase answered. The
 * snapshot gives the header the real name, photo and plan on the very first
 * paint; the network revalidation then replaces it quietly.
 *
 * Everything here is best effort: private mode or a full quota must never
 * break the app, so every read and write is wrapped.
 */

import type { Session } from '@supabase/supabase-js';
import type { MemberProfile, MembershipStatus } from '../services/memberProfile';

const SNAPSHOT_KEY = 'mysoulmates-member-snapshot-v2';
/** Matches `storageKey` in `supabaseMember`. */
const AUTH_STORAGE_KEY = 'mysoulmates-member-auth';

export interface MemberSnapshot {
  userId: string;
  profile: MemberProfile;
  photoUrl: string | null;
  plan: MembershipStatus | null;
  savedAt: number;
}

let parsedCache: { raw: string; value: MemberSnapshot | null } | null = null;

export function readSnapshot(userId: string | null | undefined): MemberSnapshot | null {
  if (!userId) return null;
  try {
    const raw = sessionStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    // The header and the page both ask for this on every render; parse once.
    if (parsedCache?.raw === raw) {
      return parsedCache.value?.userId === userId ? parsedCache.value : null;
    }
    const parsed = JSON.parse(raw) as MemberSnapshot;
    parsedCache = { raw, value: parsed };
    if (parsed?.userId !== userId || !parsed.profile?.id) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeSnapshot(snapshot: MemberSnapshot): void {
  try {
    const raw = JSON.stringify(snapshot);
    sessionStorage.setItem(SNAPSHOT_KEY, raw);
    parsedCache = { raw, value: snapshot };
  } catch {
    /* storage disabled or full — the in-memory cache still applies */
  }
}

export function clearSnapshot(): void {
  parsedCache = null;
  try {
    sessionStorage.removeItem(SNAPSHOT_KEY);
  } catch {
    /* nothing to clean up */
  }
}

/**
 * Reads the persisted Supabase session synchronously.
 *
 * `supabase.auth.getSession()` is asynchronous, which meant every cold start
 * painted a signed-out header for a frame or two. Supabase stores the session
 * as JSON in localStorage, so reading it here lets the first render already
 * know who the member is. It is only a hint: `onAuthStateChange`/`getSession`
 * correct it immediately if the token is gone or revoked.
 */
export function readPersistedSession(): Session | null {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;

    const json = raw.startsWith('base64-') ? atob(raw.slice('base64-'.length)) : raw;
    const parsed = JSON.parse(json) as Session & { currentSession?: Session };
    // Older builds nested the session; newer ones store it directly.
    const session = (parsed as { currentSession?: Session }).currentSession ?? parsed;
    if (!session?.access_token || !session?.user?.id) return null;
    return session;
  } catch {
    return null;
  }
}
