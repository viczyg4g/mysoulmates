/**
 * Admin activity feed and the login beacon.
 *
 * Every event is written by a database trigger, so a new code path cannot
 * forget to log it. The browser only records its own login, through an RPC
 * that accepts the single event name `login`.
 */

import { supabaseMember } from '../lib/supabaseMember';
import { supabaseAdmin } from '../lib/supabaseAdmin';
import { callAdminRpc } from './adminService';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const memberDb = supabaseMember as unknown as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const adminDb = supabaseAdmin as unknown as any;

export type ActivityEventType =
  | 'login'
  | 'signup'
  | 'interest_sent'
  | 'message_sent'
  | 'connection_used'
  | 'payment'
  | 'plan_change';

export type ActivityFilter = 'all' | 'logins' | 'messages' | 'interests' | 'signups' | 'payments';

export interface ActivityEvent {
  id: number;
  event_type: ActivityEventType;
  actor_id: string | null;
  actor_name: string | null;
  target_id: string | null;
  target_name: string | null;
  meta: Record<string, unknown>;
  created_at: string;
}

export interface ActivityViewer {
  profile_id: string;
  name: string;
  count: number;
}

export interface ActivityToday {
  active_users: number;
  logins: number;
  messages: number;
  interests: number;
  signups: number;
  payments_ngn: number;
  viewers: ActivityViewer[];
}

export interface ActivitySettings {
  logging: boolean;
}

const EMPTY_TODAY: ActivityToday = {
  active_users: 0,
  logins: 0,
  messages: 0,
  interests: 0,
  signups: 0,
  payments_ngn: 0,
  viewers: [],
};

export async function fetchActivityToday(): Promise<ActivityToday> {
  const res = await callAdminRpc<ActivityToday>('admin_activity_today');
  if (!res.data) return EMPTY_TODAY;
  return {
    active_users: Number(res.data.active_users ?? 0),
    logins: Number(res.data.logins ?? 0),
    messages: Number(res.data.messages ?? 0),
    interests: Number(res.data.interests ?? 0),
    signups: Number(res.data.signups ?? 0),
    payments_ngn: Number(res.data.payments_ngn ?? 0),
    viewers: Array.isArray(res.data.viewers) ? res.data.viewers : [],
  };
}

export async function fetchActivityFeed(filter: ActivityFilter): Promise<ActivityEvent[]> {
  const res = await callAdminRpc<ActivityEvent[]>('admin_activity_feed', {
    p_filter: filter,
    p_limit: 150,
  });
  return Array.isArray(res.data) ? res.data : [];
}

export async function fetchActivitySettings(): Promise<ActivitySettings | null> {
  const res = await callAdminRpc<ActivitySettings>('admin_activity_settings');
  return res.data ?? null;
}

export async function setActivityLogging(enabled: boolean): Promise<{ ok: boolean; message?: string }> {
  const res = await callAdminRpc<{ ok: boolean; logging: boolean }>('admin_set_activity_logging', {
    p_enabled: enabled,
  });
  if (res.error) return { ok: false, message: res.error };
  return { ok: Boolean(res.data?.ok) };
}

/** Fire-and-forget: a missed login row must never block sign-in. */
export async function logMemberLogin(): Promise<void> {
  if (!memberDb) return;
  try {
    await memberDb.rpc('log_member_activity', { p_event: 'login' });
  } catch {
    /* best effort */
  }
}

export async function logAdminLogin(): Promise<void> {
  if (!adminDb) return;
  try {
    await adminDb.rpc('log_member_activity', { p_event: 'login' });
  } catch {
    /* best effort */
  }
}
