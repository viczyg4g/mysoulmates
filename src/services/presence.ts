import { supabaseMember } from '../lib/supabaseMember';
import { supabaseAdmin } from '../lib/supabaseAdmin';
import { signedPhotoUrls, type MateFeedCard } from './memberProfile';

const db = supabaseMember as unknown as any;
const adminDb = supabaseAdmin as unknown as any;

export interface OnlineMember {
  id: string;
  full_name: string;
  gender: string;
  state: string;
  last_seen_at: string | null;
  status: 'online' | 'recent' | 'offline';
}

export async function touchPresence(): Promise<void> {
  if (!db) return;
  try {
    await db.rpc('touch_presence');
  } catch {
    /* presence is best-effort; never block the app */
  }
}

export async function fetchOnlineNowFeed(params: {
  state: string | null;
  verifiedOnly?: boolean;
  limit?: number;
}): Promise<{ cards: MateFeedCard[]; error: string | null }> {
  if (!db) return { cards: [], error: 'Member area is not configured.' };
  try {
    // "All of Nigeria" is the feed's own sentinel, not a state name.
    const stateFilter = params.state === '__all__' ? null : params.state;
    const { data, error } = await db.rpc('online_now_feed', {
      p_state: stateFilter,
      p_limit: params.limit ?? 20,
      p_verified_only: params.verifiedOnly === true,
    });
    if (error) return { cards: [], error: error.message };
    const cards = (data as MateFeedCard[]) || [];
    const urls = await signedPhotoUrls(cards.map((c) => c.photo_path));
    return {
      cards: cards.map((c) => ({ ...c, photoUrl: c.photo_path ? urls[c.photo_path] ?? null : null } as any)),
      error: null,
    };
  } catch (e) {
    return { cards: [], error: (e as Error)?.message || 'Could not load online members.' };
  }
}

export async function fetchAdminOnlineOverview(): Promise<{
  data: { enabled: boolean; online: number; activeToday: number; offline: number; total: number } | null;
  error: string | null;
}> {
  if (!adminDb) return { data: null, error: 'Admin console is not configured.' };
  try {
    const { data, error } = await adminDb.rpc('admin_online_overview');
    if (error || !data) return { data: null, error: error?.message || 'Could not read presence.' };
    const raw = data as any;
    return {
      data: {
        enabled: Boolean(raw.enabled),
        online: Number(raw.online ?? 0),
        activeToday: Number(raw.active_today ?? 0),
        offline: Number(raw.offline ?? 0),
        total: Number(raw.total ?? 0),
      },
      error: null,
    };
  } catch {
    return { data: null, error: 'Could not read presence.' };
  }
}

export async function fetchAdminOnlineMembers(params: {
  filter?: 'all' | 'online' | 'offline';
  search?: string;
}): Promise<{ members: OnlineMember[]; error: string | null }> {
  if (!adminDb) return { members: [], error: 'Admin console is not configured.' };
  try {
    const { data, error } = await adminDb.rpc('admin_online_members', {
      p_filter: params.filter ?? 'all',
      p_search: params.search?.trim() || null,
    });
    if (error || !Array.isArray(data)) return { members: [], error: error?.message || 'Could not read members.' };
    return {
      members: (data as any[]).map((row) => ({
        id: String(row.id),
        full_name: String(row.full_name || 'Member'),
        gender: String(row.gender || ''),
        state: String(row.state || ''),
        last_seen_at: row.last_seen_at ?? null,
        status: (row.status as OnlineMember['status']) || 'offline',
      })),
      error: null,
    };
  } catch {
    return { members: [], error: 'Could not read members.' };
  }
}

export async function setShowOnlineStatus(
  enabled: boolean
): Promise<{ ok: boolean; message?: string }> {
  if (!adminDb) return { ok: false, message: 'Admin console is not configured.' };
  try {
    const { data, error } = await adminDb.rpc('admin_set_show_online_status', { p_enabled: enabled });
    if (error) return { ok: false, message: error.message };
    return { ok: Boolean((data as any)?.ok), message: (data as any)?.error };
  } catch {
    return { ok: false, message: 'Could not save the setting.' };
  }
}

/** Rough "last seen" bucket for admin display, e.g. "5 min ago". */
export function formatLastSeen(iso: string | null): string {
  if (!iso) return 'Never';
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 0) return 'Just now';
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'Just now';
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} hour${hr === 1 ? '' : 's'} ago`;
  const day = Math.floor(hr / 24);
  if (day === 1) return 'yesterday';
  if (day < 7) return `${day} days ago`;
  return new Date(iso).toLocaleDateString();
}
