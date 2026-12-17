/**
 * The "Likes" tab — people who sent me an interest.
 *
 * A like is an existing row in `interests` sent TO me; nothing here creates a
 * second likes system. The server decides what may be shown: a locked row never
 * carries a name, a photo or a profile id, so nothing can be read from the
 * network response alone.
 */

import { supabaseMember } from '../lib/supabaseMember';
import { signedPhotoUrls } from './memberProfile';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseMember as unknown as any;

export type LikeContactPreference = 'interest_first' | 'direct_whatsapp' | 'admin_intro';

export interface LikeCard {
  /** Stable key for the row; for a locked row this is the only identifier. */
  row_key: string;
  age: number | null;
  state: string | null;
  boosted: boolean;
  /** The single newest like — the one a free account may see. */
  newest: boolean;
  /** True when the server sent the card in full. */
  revealed: boolean;
  created_at?: string | null;
  id?: string | null;
  first_name?: string | null;
  full_name?: string | null;
  occupation?: string | null;
  photo_path?: string | null;
  /** Signed URL, filled in by this service. */
  photoUrl?: string | null;
  contact_preference?: LikeContactPreference | string | null;
  has_badge?: boolean | null;
  badge_color?: string | null;
  badge_check_color?: string | null;
  badge_name?: string | null;
  plan_name?: string | null;
}

export interface LikesSettings {
  women_see_likes_free: boolean;
  newest_like_free: boolean;
}

export interface LikesOverview extends LikesSettings {
  total_count: number;
  unseen_count: number;
}

export interface LikesResult {
  rows: LikeCard[];
  total: number;
  unlocked: boolean;
  viewerIsWoman: boolean;
  settings: LikesSettings;
}

/** The nav bubble: two counts, nothing else. */
export async function fetchLikesOverview(): Promise<LikesOverview> {
  const empty: LikesOverview = {
    total_count: 0,
    unseen_count: 0,
    women_see_likes_free: false,
    newest_like_free: true,
  };
  if (!db) return empty;
  try {
    const { data, error } = await db.rpc('my_likes_count');
    if (error || !data) return empty;
    return {
      ...empty,
      total_count: Number(data.total_count) || 0,
      unseen_count: Number(data.unseen_count) || 0,
    };
  } catch {
    return empty;
  }
}

/** Sign the photos the server revealed; locked rows have no path at all. */
async function withPhotos(rows: LikeCard[]): Promise<LikeCard[]> {
  const paths = rows.map((row) => row.photo_path).filter((path): path is string => Boolean(path));
  const urls = paths.length ? await signedPhotoUrls(paths) : {};
  return rows.map((row) => ({
    ...row,
    photoUrl: row.photo_path ? urls[row.photo_path] ?? null : null,
  }));
}

export async function fetchLikes(): Promise<LikesResult> {
  const empty: LikesResult = {
    rows: [],
    total: 0,
    unlocked: false,
    viewerIsWoman: false,
    settings: { women_see_likes_free: false, newest_like_free: true },
  };
  if (!db) return empty;

  const { data, error } = await db.rpc('get_my_likes');
  if (error || !data?.ok) throw new Error(error?.message || 'likes_failed');

  const rows = Array.isArray(data.rows) ? (data.rows as LikeCard[]) : [];
  return {
    rows: await withPhotos(rows),
    total: Number(data.total_count) || rows.length,
    unlocked: Boolean(data.unlocked),
    viewerIsWoman: Boolean(data.viewer_is_woman),
    settings: {
      women_see_likes_free: Boolean(data.women_see_likes_free),
      newest_like_free: data.newest_like_free !== false,
    },
  };
}

/** People where the interest is mutual (both sent to each other). */
export async function fetchMatches(): Promise<LikeCard[]> {
  if (!db) return [];
  const { data, error } = await db.rpc('get_my_matches');
  if (error || !data?.ok) return [];
  const rows = Array.isArray(data.rows) ? (data.rows as LikeCard[]) : [];
  return withPhotos(rows.map((row) => ({ ...row, revealed: true, row_key: row.row_key || row.id || '' })));
}

/** Opening the page clears the unseen count. */
export async function markLikesSeen(): Promise<boolean> {
  if (!db) return false;
  try {
    const { data, error } = await db.rpc('mark_my_likes_seen');
    return !error && Boolean(data?.ok);
  } catch {
    return false;
  }
}

/** Hides the sender from my Likes list; they are never told. */
export async function passLike(profileId: string): Promise<boolean> {
  if (!db || !profileId) return false;
  try {
    const { data, error } = await db.rpc('pass_like', { p_profile_id: profileId });
    return !error && Boolean(data?.ok);
  } catch {
    return false;
  }
}

/** The other member's bell: "It's a match!". Existing notification writer. */
export async function notifyLikeMatch(profileId: string): Promise<void> {
  if (!db || !profileId) return;
  try {
    await db.rpc('notify_like_match', { p_profile_id: profileId });
  } catch {
    /* the match is already saved; the bell can be missed quietly */
  }
}

/* -------------------------------------------------------------------------- */
/* Admin switches                                                             */
/* -------------------------------------------------------------------------- */

export async function fetchAdminLikesSettings(): Promise<LikesSettings | null> {
  if (!db) return null;
  try {
    const { data, error } = await db.rpc('admin_likes_settings');
    if (error || !data?.ok) return null;
    return {
      women_see_likes_free: Boolean(data.women_see_likes_free),
      newest_like_free: data.newest_like_free !== false,
    };
  } catch {
    return null;
  }
}

export async function saveAdminLikesSettings(
  settings: LikesSettings
): Promise<{ ok: boolean; error?: string }> {
  if (!db) return { ok: false, error: 'not_configured' };
  try {
    const { data, error } = await db.rpc('admin_set_likes_settings', {
      p_women_free: settings.women_see_likes_free,
      p_newest_free: settings.newest_like_free,
    });
    if (error) return { ok: false, error: error.message };
    return { ok: Boolean(data?.ok), error: data?.ok ? undefined : 'not_saved' };
  } catch {
    return { ok: false, error: 'not_saved' };
  }
}
