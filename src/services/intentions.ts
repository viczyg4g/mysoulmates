/**
 * "Intention" — what a member is looking for.
 *
 * Members read the active list and save one choice through `supabaseMember`;
 * the admin console reads and edits the same list through `supabaseAdmin`. All
 * reads and writes go through SECURITY DEFINER functions, so the browser never
 * touches the table directly.
 */

import { useQuery } from '@tanstack/react-query';
import { supabaseMember } from '../lib/supabaseMember';
import { supabaseAdmin } from '../lib/supabaseAdmin';

// Untyped handle: the generated types predate this table.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseMember as unknown as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const adminDb = supabaseAdmin as unknown as any;

export interface IntentionOption {
  id: string;
  label: string;
  emoji: string;
  sort_order: number;
}

/** What a card or a profile carries: enough to draw the tag. */
export interface IntentionTagValue {
  id: string;
  label: string;
  emoji: string;
}

export interface IntentionCount extends IntentionOption {
  count: number;
}

export interface AdminIntentionRow extends IntentionOption {
  active: boolean;
  members: number;
}

export interface AdminIntentionsOverview {
  enabled: boolean;
  rows: AdminIntentionRow[];
}

export const intentionKeys = {
  options: ['intentions', 'options'] as const,
  counts: (state: string) => ['intentions', 'counts', state] as const,
  feed: (id: string, state: string) => ['intentions', 'feed', id, state] as const,
  admin: ['intentions', 'admin'] as const,
};

/** The picker list. Hidden choices are already gone; a switched-off feature is empty. */
export async function fetchIntentionOptions(): Promise<{
  enabled: boolean;
  mine: IntentionTagValue | null;
  options: IntentionOption[];
  error: string | null;
}> {
  if (!db)
    return { enabled: false, mine: null, options: [], error: 'Member area is not configured.' };

  try {
    const { data, error } = await db.rpc('intention_options');
    if (error) return { enabled: false, mine: null, options: [], error: error.message };
    const payload = (data ?? {}) as {
      enabled?: boolean;
      mine?: IntentionTagValue | null;
      options?: IntentionOption[];
    };
    return {
      enabled: payload.enabled === true,
      mine: payload.mine ?? null,
      options: Array.isArray(payload.options) ? payload.options : [],
      error: null,
    };
  } catch (error) {
    return {
      enabled: false,
      mine: null,
      options: [],
      error: error instanceof Error ? error.message : 'Network problem.',
    };
  }
}

/**
 * One shared list for every screen. It refreshes on its own so an admin
 * rename, reorder or hide shows up for members without a reload.
 */
export function useIntentionOptions() {
  const query = useQuery({
    queryKey: intentionKeys.options,
    queryFn: fetchIntentionOptions,
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
    retry: 1,
  });

  return {
    ready: query.data !== undefined || query.isError,
    enabled: query.data?.enabled === true,
    // The member's current tag, kept even when its choice is hidden.
    mine: query.data?.mine ?? null,
    options: query.data?.options ?? [],
    refetch: query.refetch,
  };
}

export async function setMyIntention(intentionId: string): Promise<{
  ok: boolean;
  intention: IntentionTagValue | null;
  error: string | null;
}> {
  if (!db) return { ok: false, intention: null, error: 'Member area is not configured.' };

  try {
    const { data, error } = await db.rpc('set_my_intention', { p_intention_id: intentionId });
    if (error) return { ok: false, intention: null, error: error.message };
    const payload = (data ?? {}) as { ok?: boolean; intention?: IntentionTagValue };
    return {
      ok: payload.ok === true,
      intention: payload.intention ?? null,
      error: payload.ok === true ? null : 'Your intention could not be saved.',
    };
  } catch (error) {
    return {
      ok: false,
      intention: null,
      error: error instanceof Error ? error.message : 'Network problem.',
    };
  }
}

/** Live counts for the Discover sheet, respecting location and opposite gender. */
export async function fetchIntentionCounts(state: string | null): Promise<{
  counts: IntentionCount[];
  error: string | null;
}> {
  if (!db) return { counts: [], error: 'Member area is not configured.' };

  try {
    const { data, error } = await db.rpc('intention_filter_counts', { p_state: state });
    if (error) return { counts: [], error: error.message };
    return { counts: Array.isArray(data) ? (data as IntentionCount[]) : [], error: null };
  } catch (error) {
    return {
      counts: [],
      error: error instanceof Error ? error.message : 'Network problem.',
    };
  }
}

export async function fetchIntentionFeed(
  intentionId: string,
  state: string | null,
  limit = 200
): Promise<{
  cards: Array<{
    id: string;
    full_name: string;
    age: number;
    gender: string;
    state_of_residence: string;
    country_of_residence: string | null;
    occupation: string;
    religion: string | null;
    photo_path: string | null;
    created_at: string;
    opened: boolean;
    boosted: boolean;
    verified?: boolean;
    online?: boolean;
    unlocked: boolean;
    intention?: IntentionTagValue | null;
  }>;
  error: string | null;
}> {
  if (!db) return { cards: [], error: 'Member area is not configured.' };

  try {
    const { data, error } = await db.rpc('intention_feed', {
      p_intention_id: intentionId,
      p_state: state,
      p_limit: limit,
    });
    if (error) return { cards: [], error: error.message };
    return { cards: Array.isArray(data) ? data : [], error: null };
  } catch (error) {
    return {
      cards: [],
      error: error instanceof Error ? error.message : 'Network problem.',
    };
  }
}

/* ------------------------------------------------------------------ admin -- */

export async function adminFetchIntentions(): Promise<{
  data: AdminIntentionsOverview | null;
  error: string | null;
}> {
  if (!adminDb) return { data: null, error: 'Database client not initialized.' };

  const { data, error } = await adminDb.rpc('admin_intentions_overview');
  if (error) return { data: null, error: error.message };

  const payload = (data ?? {}) as Partial<AdminIntentionsOverview>;
  return {
    data: { enabled: payload.enabled === true, rows: payload.rows ?? [] },
    error: null,
  };
}

export async function adminSaveIntention(input: {
  id?: string | null;
  label: string;
  emoji: string;
  sortOrder?: number | null;
}): Promise<{ ok: boolean; error: string | null }> {
  if (!adminDb) return { ok: false, error: 'Database client not initialized.' };

  const { error } = await adminDb.rpc('admin_save_intention', {
    p_id: input.id ?? null,
    p_label: input.label,
    p_emoji: input.emoji,
    p_sort_order: input.sortOrder ?? null,
  });
  return { ok: !error, error: error?.message ?? null };
}

/** Hide (remove) or put back. The row and every member's choice stay. */
export async function adminSetIntentionActive(
  id: string,
  active: boolean
): Promise<{ ok: boolean; error: string | null }> {
  if (!adminDb) return { ok: false, error: 'Database client not initialized.' };

  const { error } = await adminDb.rpc('admin_set_intention_active', {
    p_id: id,
    p_active: active,
  });
  return { ok: !error, error: error?.message ?? null };
}

export async function adminReorderIntentions(
  ids: string[]
): Promise<{ ok: boolean; error: string | null }> {
  if (!adminDb) return { ok: false, error: 'Database client not initialized.' };

  const { error } = await adminDb.rpc('admin_reorder_intentions', { p_ids: ids });
  return { ok: !error, error: error?.message ?? null };
}

export async function adminSetIntentionFeature(
  enabled: boolean
): Promise<{ ok: boolean; error: string | null }> {
  if (!adminDb) return { ok: false, error: 'Database client not initialized.' };

  const { error } = await adminDb.rpc('admin_set_intention_feature', { p_enabled: enabled });
  return { ok: !error, error: error?.message ?? null };
}
