/**
 * The admin's live broadcast message, as a member sees it.
 *
 * `announcements` is readable by any signed-in member while it is active, and
 * `announcement_reads` keeps one receipt per account so a member is notified
 * once — not on every device and not on every page view.
 */

import { supabaseMember } from '../lib/supabaseMember';

/** Untyped handle: the generated types predate these tables. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseMember as unknown as any;

export interface MemberAnnouncement {
  id: string;
  title: string;
  body: string;
  created_at: string;
}

export async function fetchActiveAnnouncement(): Promise<{
  announcement: MemberAnnouncement | null;
  seen: boolean;
  error: string | null;
}> {
  if (!db) return { announcement: null, seen: true, error: null };

  const { data, error } = await db
    .from('announcements')
    .select('id,title,body,created_at')
    .eq('is_active', true)
    .order('created_at', { ascending: false })
    .limit(1);

  if (error) return { announcement: null, seen: true, error: error.message };

  const announcement = ((data as MemberAnnouncement[]) || [])[0] ?? null;
  if (!announcement) return { announcement: null, seen: true, error: null };

  const { data: receipt } = await db
    .from('announcement_reads')
    .select('announcement_id')
    .eq('announcement_id', announcement.id)
    .maybeSingle();

  return { announcement, seen: Boolean(receipt), error: null };
}

export async function markAnnouncementSeen(announcementId: string): Promise<void> {
  if (!db || !supabaseMember) return;

  const { data } = await supabaseMember.auth.getUser();
  const userId = data?.user?.id;
  if (!userId) return;

  // Insert-only policy: a repeat visit simply hits the primary key and is
  // ignored, which is exactly what we want.
  try {
    await db
      .from('announcement_reads')
      .insert({ announcement_id: announcementId, user_id: userId });
  } catch {
    /* receipt is best effort */
  }
}
