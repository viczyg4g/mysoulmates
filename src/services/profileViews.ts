/**
 * "Who viewed your profile".
 *
 * Recording is fire-and-forget: the server de-duplicates one pair per rolling
 * 24 hours and only then groups a notification, so opening a profile never
 * waits on any of this. The list itself never carries an exact timestamp —
 * only the rough bucket the database computed.
 */

import { supabaseMember } from '../lib/supabaseMember';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseMember as unknown as any;

export interface ProfileViewer {
  profile_id: string;
  full_name: string;
  age: number | null;
  occupation: string | null;
  state_of_residence: string | null;
  country_of_residence: string | null;
  photo_path: string | null;
  /** "2h ago", "Yesterday", … never a real time. */
  viewed_label: string;
  verified?: boolean;
  connected?: boolean;
}

export interface MyProfileViews {
  unseen_count: number;
  count_7d: number;
  total: number;
  viewers: ProfileViewer[];
}

const EMPTY: MyProfileViews = { unseen_count: 0, count_7d: 0, total: 0, viewers: [] };

/** Fire-and-forget. Never throws, never blocks the profile screen. */
export async function recordProfileView(profileId: string): Promise<void> {
  if (!db || !profileId) return;
  try {
    await db.rpc('record_profile_view', { p_viewed: profileId });
  } catch {
    // A missed view is not worth an error on somebody's profile.
  }
}

export async function fetchMyProfileViews(): Promise<MyProfileViews> {
  if (!db) return EMPTY;
  const { data, error } = await db.rpc('my_profile_views');
  if (error || !data) return EMPTY;
  const raw = data as Partial<MyProfileViews>;
  return {
    unseen_count: Number(raw.unseen_count ?? 0),
    count_7d: Number(raw.count_7d ?? 0),
    total: Number(raw.total ?? 0),
    viewers: Array.isArray(raw.viewers) ? (raw.viewers as ProfileViewer[]) : [],
  };
}

export async function markProfileViewsSeen(): Promise<void> {
  if (!db) return;
  try {
    await db.rpc('mark_profile_views_seen');
  } catch {
    // Opening the list already succeeded; the count will clear next time.
  }
}
