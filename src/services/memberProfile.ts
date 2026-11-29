/**
 * Member data access.
 *
 * The member area reads through this module only, so the schema it depends on
 * is declared in one place: `public.profiles` (now account-linked via
 * `user_id`) and the `public.mate_cards` view shipped in
 * `supabase/migrations/20261122_member_accounts.sql`.
 */

import { supabaseMember } from '../lib/supabaseMember';
import { ALL_LOCATIONS_REQUIRES_PAID_PLAN } from '../config';
import { compressPhotoForUpload } from '../utils/image';
import type { ContactPreference } from './interests';

/** Untyped handle: the generated types predate the account columns. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseMember as unknown as any;

export interface MemberProfile {
  id: string;
  user_id: string;
  lead_id: string | null;
  full_name: string;
  gender: string;
  age: number;
  state_of_origin: string;
  state_of_residence: string;
  country_of_residence: string;
  genotype: string;
  religion: string;
  denomination: string | null;
  education: string;
  occupation: string;
  bio: string;
  whatsapp: string | null;
  photo_paths: string[];
  status: string;
  submitted_at: string;
  contact_preference: ContactPreference;
  contact_preference_set: boolean;
  notify_sound: boolean;
  notify_push: boolean;
}

export interface MateCard {
  id: string;
  full_name: string;
  age: number;
  gender: string;
  state_of_residence: string;
  occupation: string;
  photo_path: string | null;
  created_at: string;
}

export interface NewMemberProfile {
  full_name: string;
  gender: 'woman' | 'man';
  age: number;
  state_of_origin: string;
  state_of_residence: string;
  country_of_residence: string;
  genotype: string;
  religion: string;
  denomination: string | null;
  education: string;
  occupation: string;
  bio: string;
  whatsapp: string;
  lead_id: string | null;
  consent_truthful: boolean;
  consent_sharing: boolean;
  photo_paths: string[];
  contact_preference?: ContactPreference;
  contact_preference_set?: boolean;
  notify_sound?: boolean;
  notify_push?: boolean;
}

const PROFILE_COLUMNS =
  'id,user_id,lead_id,full_name,gender,age,state_of_origin,state_of_residence,country_of_residence,genotype,religion,denomination,education,occupation,bio,whatsapp,photo_paths,status,submitted_at,contact_preference,contact_preference_set,notify_sound,notify_push';

const BUCKET = 'profile-photos';

/**
 * The signed-in member's own profile is read by the page and by the app shell
 * on every route, so successful reads are memoised briefly. Any write below
 * invalidates the entry.
 */
const PROFILE_CACHE_MS = 60 * 1000;
const profileCache = new Map<string, { profile: MemberProfile | null; expiresAt: number }>();

/**
 * Supabase requests carry no client-side deadline, so a stalled connection used
 * to leave a spinner running forever. Every member read now fails loudly and
 * quickly enough for the screen to offer a retry.
 */
const REQUEST_TIMEOUT_MS = 12_000;

function withTimeout<T>(work: PromiseLike<T>, ms = REQUEST_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The request timed out.')), ms);
    Promise.resolve(work).then(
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

function timeoutMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : 'Network problem.';
  return message === 'The request timed out.'
    ? 'The server took too long to answer. Please try again.'
    : message;
}

function clearProfileCache() {
  profileCache.clear();
}

/**
 * A pull-to-refresh or a return to the foreground asks for the profile on
 * purpose, so the short in-memory read cache is dropped first. Ordinary
 * navigation still reuses it.
 */
export function invalidateProfileCache(): void {
  clearProfileCache();
}

export async function fetchMyProfile(userId: string): Promise<{
  profile: MemberProfile | null;
  error: string | null;
}> {
  if (!db) return { profile: null, error: 'Member area is not configured.' };

  const cached = profileCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) {
    return { profile: cached.profile, error: null };
  }

  let result: { data: unknown; error: { message: string } | null };
  try {
    result =   await withTimeout<any>(
      db.from('profiles').select(PROFILE_COLUMNS).eq('user_id', userId).maybeSingle()
    );
  } catch (error) {
    // Never cached: a failed read must be retried, not remembered as "no profile".
    return { profile: null, error: timeoutMessage(error) };
  }

  const { data, error } = result;
  if (error) return { profile: null, error: error.message };

  const profile = (data as MemberProfile) || null;
  profileCache.set(userId, { profile, expiresAt: Date.now() + PROFILE_CACHE_MS });
  return { profile, error: null };
}

export async function uploadMemberPhoto(userId: string, file: File): Promise<{
  path: string | null;
  error: string | null;
}> {
  if (!db) return { path: null, error: 'Member area is not configured.' };

  // Re-encode on the device first: a 12MB camera photo lands in the bucket as
  // a few hundred KB with no visible loss, and the upload itself is quicker.
  const optimised = await compressPhotoForUpload(file);
  const extension = (optimised.name.split('.').pop() || 'jpg').toLowerCase();
  const path = `${userId}/${Date.now()}.${extension}`;

  // A member's photo path never changes once uploaded, so the browser and the
  // CDN may keep it indefinitely: revisiting Discover then costs no photo
  // traffic at all.
  const { error } = await supabaseMember!.storage.from(BUCKET).upload(path, optimised, {
    cacheControl: '31536000',
    upsert: false,
    contentType: optimised.type || 'image/jpeg',
  });

  if (error) return { path: null, error: error.message };
  return { path, error: null };
}

/**
 * Removes a photo the member no longer uses (the one they just replaced, or
 * their whole folder when they delete the account). Best effort: a failed
 * delete must never block the action that triggered it.
 */
export async function deleteMemberPhoto(path: string | null | undefined): Promise<void> {
  if (!path || !supabaseMember) return;
  try {
    await supabaseMember.storage.from(BUCKET).remove([path]);
    photoUrlCache.delete(path);
  } catch {
    /* storage cleanup is best effort */
  }
}

export async function createMemberProfile(payload: NewMemberProfile): Promise<{
  ok: boolean;
  error: string | null;
}> {
  if (!db) return { ok: false, error: 'Member area is not configured.' };

  const { data: auth } = await supabaseMember!.auth.getUser();
  const userId = auth?.user?.id;
  if (!userId) return { ok: false, error: 'Your session has expired. Please sign in again.' };

  const { error } = await db.from('profiles').insert({
    ...payload,
    user_id: userId,
    status: 'pending',
    submitted_at: new Date().toISOString(),
  });

  clearProfileCache();
  if (error) {
    // One account per person: the database enforces a single profile per
    // WhatsApp number (profiles_whatsapp_unique).
    const code = (error as { code?: string }).code;
    if (code === '23505') {
      return {
        ok: false,
        error:
          'This WhatsApp number is already registered to another account. Each member may have only one account — sign in with your existing login, or message us on WhatsApp if it is not yours.',
      };
    }
    return { ok: false, error: error.message };
  }
  return { ok: true, error: null };
}

export async function updateMyProfile(
  userId: string,
  patch: Partial<NewMemberProfile>
): Promise<{ ok: boolean; error: string | null }> {
  if (!db) return { ok: false, error: 'Member area is not configured.' };

  const { error } = await db.from('profiles').update(patch).eq('user_id', userId);
  clearProfileCache();
  if (error) return { ok: false, error: error.message };
  return { ok: true, error: null };
}

export interface MateFeedCard extends MateCard {
  country_of_residence: string | null;
  religion: string | null;
  /** Retired: free members now hold a balance instead of a fixed gift list. */
  gift: boolean;
  /** A profile this member has already spent a connection on, or opened. */
  opened: boolean;
  /** True while the member is paying for a Boost (no label is drawn). */
  boosted: boolean;
  /** Whether this card is readable in full for this member right now. */
  unlocked: boolean;
}

/**
 * The Discover feed value that means "every state", not a real state name.
 * Kept apart from a blank value, which means "where I live".
 */
export const ALL_LOCATIONS = '__all__';

/**
 * Discovery feed for the signed-in member.
 *
 * `state` is where the member actually lives. Every member with connections
 * left can read every profile; once the balance is used up only the people
 * they connected with stay open. `mate_feed` decides `unlocked` (and `boosted`)
 * itself, so a card never lies about what tapping it will do.
 *
 * `ALL_LOCATIONS` asks the same query for every state at once: the RPC takes
 * no state filter, which is how it already treats an unknown location, and it
 * keeps its own ranking and its paywall flags. The plan gate lives here as
 * well as in the UI, so `ALL_LOCATIONS_REQUIRES_PAID_PLAN` cannot be bypassed
 * by calling the service directly.
 */
export async function fetchMateFeed(
  state: string | null,
  limit = 200,
  options: { planActive?: boolean } = {}
): Promise<{
  cards: MateFeedCard[];
  error: string | null;
}> {
  if (!db) return { cards: [], error: 'Member area is not configured.' };

  const allLocations = state === ALL_LOCATIONS;
  if (allLocations && ALL_LOCATIONS_REQUIRES_PAID_PLAN && options.planActive !== true) {
    return { cards: [], error: 'all_locations_requires_plan' };
  }

  const stateFilter = allLocations ? null : state && state.trim() ? state.trim() : null;

  try {
    const { data, error } =   await withTimeout<any>(
      db.rpc('mate_feed', {
        p_state: stateFilter,
        p_limit: limit,
      })
    );

    if (error) return { cards: [], error: error.message };
    return { cards: (data as MateFeedCard[]) || [], error: null };
  } catch (error) {
    return { cards: [], error: timeoutMessage(error) };
  }
}

export interface MateSearchFilters {
  minAge?: number | null;
  maxAge?: number | null;
  states?: string[] | null;
  genotypes?: string[] | null;
  religion?: string | null;
  keywords?: string | null;
}

export interface MateSearchCard extends MateCard {
  country_of_residence: string | null;
  religion: string | null;
  /** Paid detail: only present on cards the member can read in full. */
  genotype: string | null;
  /** Whether this card is readable in full for this member right now. */
  unlocked: boolean;
  /** True while the member is paying for a Boost. */
  boosted: boolean;
}

/**
 * Filtered discovery. The database resolves the opposite gender itself and
 * applies the same paywall rank as `member_mate_detail`, so the returned
 * `unlocked` flag matches what opening the profile will do.
 */
export async function searchMates(
  filters: MateSearchFilters,
  limit = 60
): Promise<{ results: MateSearchCard[]; error: string | null }> {
  if (!db) return { results: [], error: 'Member area is not configured.' };

  try {
    const { data, error } =   await withTimeout<any>(
      db.rpc('search_mates', {
        p_min_age: filters.minAge ?? null,
        p_max_age: filters.maxAge ?? null,
        p_states: filters.states && filters.states.length > 0 ? filters.states : null,
        p_genotypes: filters.genotypes && filters.genotypes.length > 0 ? filters.genotypes : null,
        p_religion: filters.religion?.trim() || null,
        p_keywords: filters.keywords?.trim() || null,
        p_limit: limit,
      })
    );

    if (error) return { results: [], error: error.message };
    return { results: (data as MateSearchCard[]) || [], error: null };
  } catch (error) {
    return { results: [], error: timeoutMessage(error) };
  }
}

export interface MateMatchCard extends MateSearchCard {
  /** Compatibility score used only for ordering; higher fits better. */
  score: number;
  /** Human-readable reasons, already safe for locked cards. */
  reasons: string[];
}

/**
 * The member's best-fitting profiles, closest first.
 *
 * The database scores state of residence/origin, genotype safety, faith,
 * denomination and age from both profiles. Filters set in the search panel are
 * passed as soft preferences, so they lift matches without hiding everyone
 * else. The paywall flags come from the same rule as the feed.
 */
export async function matchMates(
  preferences: MateSearchFilters = {},
  limit = 4
): Promise<{ matches: MateMatchCard[]; error: string | null }> {
  if (!db) return { matches: [], error: 'Member area is not configured.' };

  try {
    const { data, error } =   await withTimeout<any>(
      db.rpc('mate_match', {
        p_limit: limit,
        p_state: preferences.states?.[0] ?? null,
        p_genotype: preferences.genotypes?.[0] ?? null,
        p_min_age: preferences.minAge ?? null,
        p_max_age: preferences.maxAge ?? null,
      })
    );

    if (error) return { matches: [], error: error.message };
    return { matches: (data as MateMatchCard[]) || [], error: null };
  } catch (error) {
    return { matches: [], error: timeoutMessage(error) };
  }
}

/*
 * Signed photo URLs
 *
 * Every signature used to be requested one at a time, which meant a network
 * round trip per photo and a brand new URL (and therefore a fresh image
 * download) on every page view. Instead we sign in batches and keep the URLs
 * for their full lifetime — in memory and in sessionStorage — so repeat views
 * reuse the same URL and the browser serves the photo from its cache.
 */
const PHOTO_URL_TTL_SECONDS = 60 * 60;
const PHOTO_URL_SAFETY_MS = 5 * 60 * 1000;
/** Storage refuses more than 100 paths per signing request. */
const PHOTO_SIGN_BATCH = 100;
const PHOTO_URL_CACHE_KEY = 'mysoulmates-photo-urls-v1';
const PHOTO_URL_CACHE_MAX = 150;

interface PhotoUrlEntry {
  url: string;
  expiresAt: number;
}

const photoUrlCache = new Map<string, PhotoUrlEntry>();
let photoUrlCacheLoaded = false;

function loadPhotoUrlCache() {
  if (photoUrlCacheLoaded) return;
  photoUrlCacheLoaded = true;
  try {
    const raw = sessionStorage.getItem(PHOTO_URL_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, PhotoUrlEntry>;
    const now = Date.now();
    for (const [path, entry] of Object.entries(parsed)) {
      if (entry?.url && entry.expiresAt > now) photoUrlCache.set(path, entry);
    }
  } catch {
    /* private mode / storage disabled — the in-memory cache still works */
  }
}

function persistPhotoUrlCache() {
  try {
    const now = Date.now();
    const live = [...photoUrlCache.entries()].filter(([, entry]) => entry.expiresAt > now);
    const trimmed = live.slice(-PHOTO_URL_CACHE_MAX);
    sessionStorage.setItem(PHOTO_URL_CACHE_KEY, JSON.stringify(Object.fromEntries(trimmed)));
  } catch {
    /* ignore quota / disabled storage */
  }
}

function createSignedUrlsFor(batch: string[]) {
  return supabaseMember!.storage.from(BUCKET).createSignedUrls(batch, PHOTO_URL_TTL_SECONDS);
}

/** Sign many photos with at most one network request, reusing cached URLs. */
export async function signedPhotoUrls(
  paths: (string | null | undefined)[]
): Promise<Record<string, string>> {
  loadPhotoUrlCache();

  const unique = Array.from(new Set(paths.filter((path): path is string => Boolean(path))));
  const urls: Record<string, string> = {};
  const missing: string[] = [];
  const now = Date.now();

  for (const path of unique) {
    const cached = photoUrlCache.get(path);
    if (cached && cached.expiresAt > now) urls[path] = cached.url;
    else missing.push(path);
  }

  if (missing.length === 0 || !supabaseMember) return urls;

  // A full feed can reference a few hundred photos, so sign in batches of 100
  // (the storage API's limit) and run the batches together.
  const batches: string[][] = [];
  for (let index = 0; index < missing.length; index += PHOTO_SIGN_BATCH) {
    batches.push(missing.slice(index, index + PHOTO_SIGN_BATCH));
  }

  let responses: Awaited<ReturnType<typeof createSignedUrlsFor>>[];
  try {
    responses =   await withTimeout<any>(
      Promise.all(batches.map((batch) => createSignedUrlsFor(batch)))
    );
  } catch {
    // A photo is decoration: signing trouble must never block the page.
    return urls;
  }

  const expiresAt = now + PHOTO_URL_TTL_SECONDS * 1000 - PHOTO_URL_SAFETY_MS;
  for (const { data } of responses) {
    for (const item of data ?? []) {
      if (!item?.path || !item.signedUrl) continue;
      urls[item.path] = item.signedUrl;
      photoUrlCache.set(item.path, { url: item.signedUrl, expiresAt });
    }
  }

  persistPhotoUrlCache();
  return urls;
}

export async function signedPhotoUrl(path: string | null): Promise<string | null> {
  if (!path) return null;
  const urls = await signedPhotoUrls([path]);
  return urls[path] ?? null;
}

/**
 * The member's plan and how much of it they have used.
 *
 * `allowance` is the number of profiles the plan can open (free members: the
 * four gift profiles). `used` counts distinct profiles opened in the current
 * paid period, so a renewal starts a fresh allowance.
 */
export interface MembershipStatus {
  active: boolean;
  planName: string | null;
  /** `null` means unlimited connections. */
  matchLimit: number | null;
  /** Connections available in the current period (plan, or the free 3). */
  allowance: number;
  used: number;
  /** End of the current paid period, when the plan has one. */
  expiresAt: string | null;
  error: string | null;
}

/**
 * The member's plan and how much of it they have used.
 *
 * A failed read reports `error` and keeps `active` false, but callers must not
 * treat that as "free": the account screen keeps its last known plan and shows
 * a retry instead. Only a successful answer says anything about the plan.
 */
export async function fetchMembershipStatus(): Promise<MembershipStatus> {
  const unknown = {
    active: false,
    planName: null,
    matchLimit: null,
    allowance: FREE_CONNECTIONS,
    used: 0,
    expiresAt: null,
  };

  if (!db) return { ...unknown, error: 'Member area is not configured.' };

    const read = () =>
    withTimeout<any>(
      db.from('member_allowance').select('plan_name,active,allowance,used,expires_at').maybeSingle()
    );

  let result: { data: unknown; error: { message: string } | null };
  try {
    result = await read();
    if (result.error) {
      // One quiet retry: plan reads are what stop a paying member from being
      // relabelled "free", so a single blip should not surface to them.
      await new Promise((resolve) => setTimeout(resolve, 1200));
      result = await read();
    }
  } catch (error) {
    return { ...unknown, error: timeoutMessage(error) };
  }

  const { data, error } = result;
  if (error) return { ...unknown, error: error.message };
  if (!data) return { ...unknown, error: null };

  const row = data as {
    plan_name?: string | null;
    active?: boolean | null;
    allowance?: number | null;
    used?: number | null;
    expires_at?: string | null;
  };

  const allowance = Number(row.allowance ?? FREE_CONNECTIONS);
  return {
    active: Boolean(row.active),
    planName: row.plan_name ?? null,
    // `null` keeps meaning unlimited for the UI.
    matchLimit: allowance >= 2147483647 ? null : allowance,
    allowance,
    used: Number(row.used ?? 0),
    expiresAt: row.expires_at ?? null,
    error: null,
  };
}

/**
 * Free connections every account receives once. The real balance is stored on
 * the server (`connection_grants`); this constant is only used for copy and as
 * the last-resort value while the balance loads.
 */
export const FREE_CONNECTIONS = 3;

export interface MateDetail {
  locked: boolean;
  id: string;
  full_name: string;
  age: number;
  occupation: string;
  gender?: string;
  state_of_origin?: string;
  state_of_residence: string;
  country_of_residence: string;
  religion?: string;
  denomination?: string | null;
  education?: string;
  genotype?: string;
  bio?: string;
  photo_paths: string[];
  contact_preference?: ContactPreference;
  has_account?: boolean;
  created_at?: string;
  /** Distinct profiles opened in the current paid period. */
  unlocks_used?: number;
  unlocks_allowance?: number;
  subscription_active?: boolean;
}

/** Full profile + contact, unlocked only when within the member's allowance. */
export async function fetchMateDetail(id: string): Promise<{
  detail: MateDetail | null;
  error: string | null;
}> {
  if (!db) return { detail: null, error: 'Member area is not configured.' };

  try {
    const { data, error } =   await withTimeout<any>(db.rpc('member_mate_detail', { p_profile_id: id }));

    if (error) return { detail: null, error: error.message };
    return { detail: (data as MateDetail) ?? null, error: null };
  } catch (error) {
    return { detail: null, error: timeoutMessage(error) };
  }
}
