/**
 * In-app text chat between two connected members.
 *
 * Every rule lives on the server (`chat_state`): the plan window, the free
 * window per gender, the women-free switch and the seven admin knobs. This file
 * only calls those functions, so a knob change needs no redeploy.
 */

import { supabaseMember } from '../lib/supabaseMember';
import { supabaseAdmin } from '../lib/supabaseAdmin';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseMember as unknown as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const adminDb = supabaseAdmin as unknown as any;

export type ChatLockReason =
  | 'feature_off'
  | 'no_profile'
  | 'plan'
  | 'open'
  | 'women_free'
  | 'plan_expired'
  | 'free_window'
  | 'free_ended';

export interface ChatAccess {
  enabled: boolean;
  allowed: boolean;
  reason: ChatLockReason;
  days_left: number | null;
  ends_at: string | null;
  plan_name: string | null;
  is_paid: boolean;
  show_online: boolean;
  media_enabled: boolean;
  whatsapp_allowed: boolean;
  window_days?: number | null;
}

export interface ChatConversation {
  thread_id: string;
  profile_id: string;
  full_name: string;
  photo_path: string | null;
  verified: boolean;
  last_message: string | null;
  last_at: string | null;
  last_mine: boolean | null;
  unread: number;
}

export interface ChatMessage {
  id: string;
  body: string;
  mine: boolean;
  created_at: string;
  read_at: string | null;
  /** True when the sender removed the text for both people. */
  deleted_for_all?: boolean;
}

export interface ChatThreadData {
  thread_id: string;
  access: ChatAccess;
  other: {
    profile_id: string;
    full_name: string;
    photo_path: string | null;
    verified: boolean;
  };
  messages: ChatMessage[];
}

export interface ChatStartResult {
  ok: boolean;
  error?: string;
  thread_id?: string;
  already_connected?: boolean;
  connections_used?: number;
  connections_total?: number;
  connections_left?: number;
  access?: ChatAccess;
}

export async function fetchChatAccess(): Promise<ChatAccess | null> {
  if (!db) return null;
  try {
    const { data, error } = await db.rpc('chat_access');
    if (error || !data) return null;
    return data as ChatAccess;
  } catch {
    return null;
  }
}

export async function fetchChatList(): Promise<{
  access: ChatAccess | null;
  items: ChatConversation[];
}> {
  if (!db) return { access: null, items: [] };
  try {
    const { data, error } = await db.rpc('chat_list');
    if (error || !data?.ok) {
      return { access: (data?.access as ChatAccess) ?? null, items: [] };
    }
    return {
      access: (data.access as ChatAccess) ?? null,
      items: Array.isArray(data.items) ? (data.items as ChatConversation[]) : [],
    };
  } catch {
    return { access: null, items: [] };
  }
}

export async function fetchChatThread(threadId: string): Promise<ChatThreadData | null> {
  if (!db || !threadId) return null;
  try {
    const { data, error } = await db.rpc('chat_thread', { p_thread_id: threadId });
    if (error || !data?.ok) return null;
    return data as ChatThreadData;
  } catch {
    return null;
  }
}

export async function sendChatMessage(
  threadId: string,
  body: string
): Promise<{ ok: boolean; error?: string; message?: ChatMessage; access?: ChatAccess }> {
  if (!db) return { ok: false, error: 'not_configured' };
  try {
    const { data, error } = await db.rpc('chat_send', {
      p_thread_id: threadId,
      p_body: body,
    });
    if (error) return { ok: false, error: error.message };
    return data as { ok: boolean; error?: string; message?: ChatMessage; access?: ChatAccess };
  } catch {
    return { ok: false, error: 'network' };
  }
}

/**
 * Removes a message without deleting the row.
 * `everyone` is refused by the server unless the caller sent the message.
 * `me` only hides it from the caller's own view.
 */
export async function deleteChatMessage(
  messageId: string,
  scope: 'everyone' | 'me'
): Promise<{ ok: boolean; error?: string }> {
  if (!db || !messageId) return { ok: false, error: 'not_configured' };
  try {
    const { data, error } = await db.rpc('chat_delete_message', {
      p_message_id: messageId,
      p_scope: scope,
    });
    if (error) return { ok: false, error: error.message };
    return (data as { ok: boolean; error?: string }) ?? { ok: false, error: 'unknown' };
  } catch {
    return { ok: false, error: 'network' };
  }
}

export async function setChatThreadPresence(threadId: string): Promise<void> {
  if (!db || !threadId) return;
  try {
    await db.from('chat_thread_presence').upsert(
      { user_id: (await db.auth.getUser()).data?.user?.id, thread_id: threadId, last_seen_at: new Date().toISOString() },
      { onConflict: 'user_id' }
    );
  } catch {
    /* best effort */
  }
}

export async function clearChatThreadPresence(): Promise<void> {
  if (!db) return;
  try {
    const uid = (await db.auth.getUser()).data?.user?.id;
    if (!uid) return;
    await db.from('chat_thread_presence').delete().eq('user_id', uid);
  } catch {
    /* best effort */
  }
}

export async function markChatRead(threadId: string): Promise<void> {
  if (!db || !threadId) return;
  try {
    await db.rpc('chat_mark_read', { p_thread_id: threadId });
  } catch {
    // a missed read receipt is harmless
  }
}

export async function fetchChatUnread(): Promise<{ enabled: boolean; unread: number }> {
  if (!db) return { enabled: false, unread: 0 };
  try {
    const { data, error } = await db.rpc('chat_unread_count');
    if (error || !data) return { enabled: false, unread: 0 };
    return { enabled: Boolean(data.enabled), unread: Number(data.unread ?? 0) };
  } catch {
    return { enabled: false, unread: 0 };
  }
}

export async function startChat(profileId: string): Promise<ChatStartResult> {
  if (!db) return { ok: false, error: 'not_configured' };
  try {
    const { data, error } = await db.rpc('chat_start', { p_profile_id: profileId });
    if (error) return { ok: false, error: error.message };
    return data as ChatStartResult;
  } catch {
    return { ok: false, error: 'network' };
  }
}

/* ------------------------------------------------------------------------- */
/* Admin console                                                              */
/* ------------------------------------------------------------------------- */

export interface AdminChatSettings {
  enabled: boolean;
  follow_plan: boolean;
  free_days_men: number;
  free_days_women: number;
  show_online: boolean;
  media_enabled: boolean;
  whatsapp_paid: boolean;
  notifications: boolean;
  email_alerts: boolean;
}

export type ChatSettingKey =
  | 'chat_enabled'
  | 'chat_follow_plan'
  | 'chat_free_days_men'
  | 'chat_free_days_women'
  | 'chat_show_online'
  | 'chat_media_enabled'
  | 'chat_whatsapp_paid'
  | 'chat_notifications'
  | 'chat_email_alerts';

export async function fetchAdminChatSettings(): Promise<AdminChatSettings | null> {
  if (!adminDb) return null;
  try {
    const { data, error } = await adminDb.rpc('admin_chat_settings');
    if (error) {
      console.error('admin_chat_settings failed', error);
      return null;
    }
    if (!data) {
      console.error('admin_chat_settings returned no data');
      return null;
    }
    return data as AdminChatSettings;
  } catch {
    return null;
  }
}

export async function setAdminChatSetting(
  key: ChatSettingKey,
  value: string
): Promise<{ ok: boolean; message?: string }> {
  if (!adminDb) return { ok: false, message: 'Admin console is not configured.' };
  try {
    const { data, error } = await adminDb.rpc('admin_set_chat_setting', {
      p_key: key,
      p_value: value,
    });
    if (error) return { ok: false, message: error.message };
    return { ok: Boolean(data?.ok), message: data?.error };
  } catch {
    return { ok: false, message: 'Could not save the setting.' };
  }
}
