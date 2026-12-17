/**
 * Consent-based interests.
 *
 * Every phone number stays on the server: the only way the browser receives
 * one is `get_contact()`, which the database answers with the target's number
 * only when their preference or an accepted connection allows it.
 */

import { supabaseMember } from '../lib/supabaseMember';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseMember as unknown as any;

export type ContactPreference = 'interest_first' | 'direct_whatsapp';

export const CONTACT_PREFERENCES: {
  value: ContactPreference;
  emoji: string;
  title: string;
  description: string;
  recommended?: boolean;
}[] = [
  {
    value: 'interest_first',
    emoji: '🔒',
    title: 'Send me an interest first',
    description:
      "People tap “I'm interested.” You see their profile and decide. Your WhatsApp is shared only if you say yes.",
    recommended: true,
  },
  {
    value: 'direct_whatsapp',
    emoji: '💬',
    title: 'Contact me directly on WhatsApp',
    description: 'Anyone who views your profile can message you on WhatsApp straight away.',
  },
];

export interface InterestState {
  ok: boolean;
  contact_preference: ContactPreference;
  preference_set: boolean;
  has_account: boolean;
  connected: boolean;
  blocked: boolean;
  i_blocked_them: boolean;
  my_status:
    | 'pending'
    | 'accepted'
    | 'declined'
    | 'expired'
    | 'admin_reviewing'
    | 'admin_approved'
    | 'admin_rejected'
    | null;
  my_interest_id: string | null;
  my_type: 'interest' | 'intro_request' | null;
  incoming_interest_id: string | null;
  incoming_type: 'interest' | 'intro_request' | null;
  cooldown: boolean;
  profile_complete: boolean;
  limit_reached: boolean;
  /** Connections this member can still spend right now. */
  connections_used: number;
  connections_total: number;
  connections_left: number;
  already_connected: boolean;
}

export interface UseConnectionResult {
  ok: boolean;
  error?: string;
  /** What the server actually did with the connection. */
  action?: 'whatsapp' | 'interest';
  /** True when the other member has no login here yet (migrated profile). */
  migrated?: boolean;
  status?: string;
  type?: string;
  interest_id?: string;
  already?: boolean;
  contact?: string | null;
  connections_used?: number;
  connections_total?: number;
  connections_left?: number;
}

export interface InterestItem {
  interest_id: string;
  status: InterestState['my_status'];
  type: 'interest' | 'intro_request';
  note: string | null;
  created_at: string | null;
  profile_id: string;
  full_name: string;
  age: number | null;
  occupation: string | null;
  state_of_residence: string | null;
  photo_path: string | null;
  verified?: boolean;
  contact_preference: ContactPreference;
}

export interface MyInterests {
  received: InterestItem[];
  sent: InterestItem[];
  connected: InterestItem[];
}

export type SendInterestResult = {
  ok: boolean;
  error?: string;
  status?: string;
  interest_id?: string;
  type?: string;
  already?: boolean;
  contact_preference?: ContactPreference;
};

export async function fetchInterestState(profileId: string): Promise<InterestState | null> {
  if (!db) return null;
  const { data, error } = await db.rpc('profile_interest_state', { p_profile_id: profileId });
  if (error || !data?.ok) return null;
  return data as InterestState;
}

/**
 * The only call that spends a connection.
 *
 * It checks the balance, records the pair, decreases the balance and performs
 * the contact action in one server transaction. Repeating it for the same
 * person never spends a second connection.
 */
export async function useConnection(
  profileId: string,
  note?: string | null
): Promise<UseConnectionResult> {
  if (!db) return { ok: false, error: 'not_configured' };
  const { data, error } = await db.rpc('use_connection', {
    p_profile_id: profileId,
    p_note: note?.trim() ? note.trim().slice(0, 300) : null,
  });
  if (error) return { ok: false, error: error.message };
  return (data as UseConnectionResult) ?? { ok: false, error: 'unknown' };
}

export async function sendInterest(
  profileId: string,
  note?: string | null
): Promise<SendInterestResult> {
  if (!db) return { ok: false, error: 'not_configured' };
  const { data, error } = await db.rpc('send_interest', {
    p_profile_id: profileId,
    p_note: note?.trim() ? note.trim().slice(0, 300) : null,
  });
  if (error) return { ok: false, error: error.message };
  return (data as SendInterestResult) ?? { ok: false, error: 'unknown' };
}

export async function respondToInterest(
  interestId: string,
  accept: boolean
): Promise<{ ok: boolean; error?: string; status?: string }> {
  if (!db) return { ok: false, error: 'not_configured' };
  const { data, error } = await db.rpc('respond_interest', {
    p_interest_id: interestId,
    p_accept: accept,
  });
  if (error) return { ok: false, error: error.message };
  return data ?? { ok: false, error: 'unknown' };
}

export async function fetchMyInterests(): Promise<MyInterests> {
  if (!db) return { received: [], sent: [], connected: [] };
  const { data, error } = await db.rpc('my_interests');
  if (error || !data) return { received: [], sent: [], connected: [] };
  return {
    received: (data.received ?? []) as InterestItem[],
    sent: (data.sent ?? []) as InterestItem[],
    connected: (data.connected ?? []) as InterestItem[],
  };
}

export async function fetchContact(profileId: string): Promise<string | null> {
  if (!db) return null;
  const { data, error } = await db.rpc('get_contact', { p_profile_id: profileId });
  if (error) return null;
  return typeof data === 'string' && data.trim() ? data.trim() : null;
}

/** The iceless message used when connecting with a migrated member. */
export const MIGRATED_WHATSAPP_MESSAGE =
  'Hi, I found your profile on MySoulmates and would love to connect.';

/** International digits only, so wa.me can dial a Nigerian local number too. */
export function whatsappDigits(number: string): string {
  const digits = number.replace(/[^0-9]/g, '');
  if (/^234[0-9]{10}$/.test(digits)) return digits;
  if (/^2340[0-9]{10}$/.test(digits)) return `234${digits.slice(4)}`;
  if (/^0[789][0-9]{9}$/.test(digits)) return `234${digits.slice(1)}`;
  if (/^[789][0-9]{9}$/.test(digits)) return `234${digits}`;
  return digits;
}

export function whatsappUrl(number: string, firstName: string, message?: string): string {
  const digits = whatsappDigits(number);
  const text =
    message ??
    `Hello ${firstName}, I saw your profile on MySoulmates and I'd like to know you better.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/**
 * "Send interest instead" for a migrated member with no WhatsApp number.
 * Records a normal interest; it spends no connection and creates no Match
 * Desk request.
 */
export async function sendMigratedInterest(
  profileId: string,
  note?: string | null
): Promise<SendInterestResult> {
  if (!db) return { ok: false, error: 'not_configured' };
  const { data, error } = await db.rpc('send_migrated_interest', {
    p_profile_id: profileId,
    p_note: note?.trim() ? note.trim().slice(0, 300) : null,
  });
  if (error) return { ok: false, error: error.message };
  return (data as SendInterestResult) ?? { ok: false, error: 'unknown' };
}

export async function updateContactPreference(
  preference: ContactPreference
): Promise<{ ok: boolean; error?: string }> {
  if (!db) return { ok: false, error: 'not_configured' };
  const { error } = await db.rpc('set_contact_preference', { p_preference: preference });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function blockProfile(profileId: string): Promise<{ ok: boolean; error?: string }> {
  if (!db) return { ok: false, error: 'not_configured' };
  const { data, error } = await db.rpc('block_profile', { p_profile_id: profileId });
  if (error) return { ok: false, error: error.message };
  return data ?? { ok: false };
}

export async function unblockProfile(profileId: string): Promise<{ ok: boolean; error?: string }> {
  if (!db) return { ok: false, error: 'not_configured' };
  const { data, error } = await db.rpc('unblock_profile', { p_profile_id: profileId });
  if (error) return { ok: false, error: error.message };
  return data ?? { ok: false };
}

export async function reportProfile(
  profileId: string,
  reason: string,
  details?: string
): Promise<{ ok: boolean; error?: string }> {
  if (!db) return { ok: false, error: 'not_configured' };
  const { data, error } = await db.rpc('report_profile', {
    p_profile_id: profileId,
    p_reason: reason,
    p_details: details?.trim() || null,
  });
  if (error) return { ok: false, error: error.message };
  return data ?? { ok: false };
}
