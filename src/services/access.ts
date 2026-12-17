/**
 * The pay-before-access wall.
 *
 * `account_status` on the member's own profile is the one wall flag
 * (`free` / `awaiting_payment` / `active` / `expired`). The plan itself —
 * its name, allowance and used connections — still comes from
 * `member_membership` / `member_allowance`, so nothing is counted twice.
 *
 * A failed read never walls anybody: `known` is false and `allowed` is true,
 * because locking a paying member out is worse than a late wall.
 */

import { supabaseMember } from '../lib/supabaseMember';
import { supabaseAdmin } from '../lib/supabaseAdmin';
import { supabaseUrl, supabaseAnonKey } from '../lib/supabase';

const db = supabaseMember as unknown as any;
const adminDb = supabaseAdmin as unknown as any;

export type AccessStatus = 'free' | 'awaiting_payment' | 'active' | 'expired' | 'no_profile';

export interface MemberAccess {
  allowed: boolean;
  status: AccessStatus;
  planStartedAt: string | null;
  planExpiresAt: string | null;
  grandfathered: boolean;
  /** False when the wall state could not be read at all. */
  known: boolean;
}

const OPEN_ACCESS: MemberAccess = {
  allowed: true,
  status: 'free',
  planStartedAt: null,
  planExpiresAt: null,
  grandfathered: false,
  known: false,
};

export async function fetchMemberAccess(): Promise<MemberAccess> {
  if (!db) return OPEN_ACCESS;
  try {
    const { data, error } = await db.rpc('member_access_status');
    if (error || !data) return OPEN_ACCESS;
    return {
      allowed: Boolean((data as any).allowed),
      status: ((data as any).status as AccessStatus) || 'free',
      planStartedAt: (data as any).plan_started_at ?? null,
      planExpiresAt: (data as any).plan_expires_at ?? null,
      grandfathered: Boolean((data as any).grandfathered),
      known: true,
    };
  } catch {
    return OPEN_ACCESS;
  }
}

export interface CheckoutStartResult {
  status: 'redirect' | 'error';
  message?: string;
}

/**
 * Starts a membership payment for the signed-in member (the wall's checkout).
 * The price is read on the server; only the plan id is sent.
 */
export async function startMemberCheckout(planId: string): Promise<CheckoutStartResult> {
  if (!db || !supabaseUrl || !supabaseAnonKey) {
    return { status: 'error', message: 'Payments are not configured.' };
  }

  const { data: sessionData } = await supabaseMember!.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (!token) return { status: 'error', message: 'Please sign in again.' };

  try {
    const response = await fetch(`${supabaseUrl}/functions/v1/create-member-checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ plan_id: planId }),
    });

    const data = await response.json().catch(() => null);

    if (response.status === 409) {
      return {
        status: 'error',
        message:
          data?.error ||
          'Eternal Bond is fully booked this month. Please join the list next month.',
      };
    }

    if (response.status === 429) {
      return {
        status: 'error',
        message: 'Too many payment requests. Please wait a few minutes and try again.',
      };
    }

    if (!response.ok || !data?.checkout_url) {
      return {
        status: 'error',
        message: data?.error || 'Could not start the payment. Please try again.',
      };
    }

    try {
      sessionStorage.setItem('mysoulmates_last_payment_id', data.payment_id);
    } catch {
      // storage is a convenience only
    }

    window.location.assign(data.checkout_url);
    return { status: 'redirect' };
  } catch {
    return {
      status: 'error',
      message: 'Network problem. Check your connection and try again.',
    };
  }
}

/**
 * "I paid but I'm still locked": re-reads the member's own payments and
 * repairs a confirmed payment whose unlock was not stamped. Anything the desk
 * has to look at is logged server-side with the payment reference.
 */
export async function recheckMemberAccess(): Promise<{
  status: 'unlocked' | 'already_active' | 'pending' | 'error';
  message: string;
}> {
  if (!db || !supabaseUrl || !supabaseAnonKey) {
    return { status: 'error', message: 'Payments are not configured.' };
  }

  const { data: sessionData } = await supabaseMember!.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (!token) return { status: 'error', message: 'Please sign in again.' };

  try {
    const response = await fetch(`${supabaseUrl}/functions/v1/member-account`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: 'recheck' }),
    });

    const data = await response.json().catch(() => null);

    if (response.ok && data?.ok && data?.status === 'unlocked') {
      return {
        status: 'unlocked',
        message: 'Your payment is confirmed — your account is now unlocked.',
      };
    }

    if (response.ok && data?.status === 'already_active') {
      return { status: 'already_active', message: 'Your account is already unlocked.' };
    }

    if (response.ok && (data?.status === 'no_paid_payment' || data?.status === 'no_payment')) {
      return {
        status: 'pending',
        message:
          'We have not received a confirmed payment for this account yet. If your bank has debited you, message us on WhatsApp and we will fix it.',
      };
    }

    return {
      status: 'error',
      message: data?.error || 'We could not check your payment just now. Please try again.',
    };
  } catch {
    return {
      status: 'error',
      message: 'Network problem. Check your connection and try again.',
    };
  }
}

export interface PaymentPreview {
  membersNear: number;
  state: string | null;
  photos: string[];
  likedYou: number;
  headline: string;
  reason: string;
}

export async function fetchPaymentPreview(): Promise<PaymentPreview | null> {
  if (!db) return null;
  try {
    const { data, error } = await db.rpc('payment_page_preview');
    if (error || !data) return null;
    return {
      membersNear: Number((data as any).members_near ?? 0),
      state: (data as any).state ?? null,
      photos: Array.isArray((data as any).photos) ? ((data as any).photos as string[]) : [],
      likedYou: Number((data as any).liked_you ?? 0),
      headline: String((data as any).headline ?? ''),
      reason: String((data as any).reason ?? ''),
    };
  } catch {
    return null;
  }
}

export interface EternalBondStatus {
  limit: number;
  used: number;
  remaining: number;
  fullyBooked: boolean;
}

export async function fetchEternalBondStatus(): Promise<EternalBondStatus | null> {
  if (!db) return null;
  try {
    const { data, error } = await db.rpc('eternal_bond_status');
    if (error || !data) return null;
    return {
      limit: Number((data as any).limit ?? 10),
      used: Number((data as any).used ?? 0),
      remaining: Number((data as any).remaining ?? 0),
      fullyBooked: Boolean((data as any).fully_booked),
    };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------------- */
/* Admin console                                                              */
/* ------------------------------------------------------------------------- */

export interface AdminAccessPlan {
  id: string;
  slug: string;
  name: string;
  price_ngn: number;
  duration_days: number | null;
  match_limit: number | null;
  is_featured: boolean;
  is_active: boolean;
  free_boosts: number | null;
}

/** A whole number of connections, or unlimited (never runs out, never blurs). */
export type FreeConnectionValue = number | 'unlimited';

export interface FreeConnectionSettings {
  men: FreeConnectionValue;
  women: FreeConnectionValue;
  /** Members with no gender on their profile. */
  fallback: FreeConnectionValue;
}

const freeValueOf = (value: unknown): FreeConnectionValue =>
  String(value ?? '').trim().toLowerCase() === 'unlimited'
    ? 'unlimited'
    : Math.max(0, Math.floor(Number(value ?? 3)) || 0);

export interface AdminAccessSettings {
  mode: 'free_access' | 'payment_required';
  /** New-only switch: women register free while the master knob asks for payment. */
  womenFreeAccess: boolean;
  /** How many free connections a NEW member is granted, by gender. */
  freeConnections: FreeConnectionSettings;
  /** Editable default text for the admin "Message on WhatsApp" buttons. */
  whatsappMessage: string;
  /** The grouped "N people viewed your profile" bell row and its push. */
  profileViewNotifications: boolean;
  /** The Discover slide peek and the location shine/caption. */
  onboardingHints: boolean;
  /** Whether unlocking waiting members also emails them. */
  unlockEmailAlerts: boolean;
  paid: number;
  unpaid: number;
  free: number;
  expired: number;
  total: number;
  membersTotal: number;
  eternalBond: EternalBondStatus;
  plans: AdminAccessPlan[];
}

export async function fetchAdminAccessSettings(): Promise<{
  data: AdminAccessSettings | null;
  error: string | null;
}> {
  if (!adminDb) return { data: null, error: 'Admin console is not configured.' };
  try {
    const [{ data, error }, freeResult, viewResult, hintResult, unlockResult] = await Promise.all([
      adminDb.rpc('admin_access_settings'),
      adminDb.rpc('admin_free_connection_settings'),
      adminDb.rpc('admin_profile_view_notification_settings'),
      adminDb.rpc('admin_onboarding_hint_settings'),
      adminDb.from('app_settings').select('value').eq('key', 'unlock_email_alerts').maybeSingle(),
    ]);
    if (error || !data) {
      return { data: null, error: error?.message || 'Could not read the access settings.' };
    }
    const raw = data as any;
    const freeRaw = (freeResult?.data ?? {}) as any;
    const viewRaw = (viewResult?.data ?? {}) as any;
    const hintRaw = (hintResult?.data ?? {}) as any;
    const unlockRaw = (unlockResult?.data ?? {}) as any;
    const eternal = raw.eternal_bond || {};
    return {
      data: {
        mode: raw.mode === 'payment_required' ? 'payment_required' : 'free_access',
        womenFreeAccess: Boolean(raw.women_free_access),
        freeConnections: {
          men: freeValueOf(freeRaw.men),
          women: freeValueOf(freeRaw.women),
          fallback: freeValueOf(freeRaw.default),
        },
        profileViewNotifications: viewRaw.enabled !== false,
        onboardingHints: hintRaw.enabled !== false,
        unlockEmailAlerts: (unlockRaw.value ?? 'true') === 'true',
        whatsappMessage: String(raw.whatsapp_message ?? ''),
        paid: Number(raw.paid ?? 0),
        unpaid: Number(raw.unpaid ?? 0),
        free: Number(raw.free ?? 0),
        expired: Number(raw.expired ?? 0),
        total: Number(raw.total ?? 0),
        membersTotal: Number(raw.members_total ?? 0),
        eternalBond: {
          limit: Number(eternal.limit ?? 10),
          used: Number(eternal.used ?? 0),
          remaining: Number(eternal.remaining ?? 0),
          fullyBooked: Boolean(eternal.fully_booked),
        },
        plans: Array.isArray(raw.plans)
          ? (raw.plans as any[]).map((plan) => ({
              id: String(plan.id),
              slug: String(plan.slug || ''),
              name: String(plan.name || ''),
              price_ngn: Number(plan.price_ngn ?? 0),
              duration_days:
                plan.duration_days === null || plan.duration_days === undefined
                  ? null
                  : Number(plan.duration_days),
              match_limit:
                plan.match_limit === null || plan.match_limit === undefined
                  ? null
                  : Number(plan.match_limit),
              is_featured: Boolean(plan.is_featured),
              is_active: Boolean(plan.is_active),
              free_boosts: plan.free_boosts === null || plan.free_boosts === undefined
                ? null
                : Number(plan.free_boosts),
            }))
          : [],
      },
      error: null,
    };
  } catch {
    return { data: null, error: 'Could not read the access settings.' };
  }
}

export async function setWomenFreeAccess(
  enabled: boolean
): Promise<{ ok: boolean; message?: string }> {
  if (!adminDb) return { ok: false, message: 'Admin console is not configured.' };
  try {
    const { data, error } = await adminDb.rpc('admin_set_women_free_access', {
      p_enabled: enabled,
    });
    if (error) return { ok: false, message: error.message };
    return { ok: Boolean((data as any)?.ok), message: (data as any)?.error };
  } catch {
    return { ok: false, message: 'Could not save the setting.' };
  }
}

export async function setFreeConnections(
  values: FreeConnectionSettings
): Promise<{ ok: boolean; message?: string }> {
  if (!adminDb) return { ok: false, message: 'Admin console is not configured.' };
  const asText = (value: FreeConnectionValue) =>
    value === 'unlimited' ? 'unlimited' : String(Math.max(0, Math.floor(value)));
  try {
    const { data, error } = await adminDb.rpc('admin_set_free_connections', {
      p_men: asText(values.men),
      p_women: asText(values.women),
      p_default: asText(values.fallback),
    });
    if (error) return { ok: false, message: error.message };
    return { ok: Boolean((data as any)?.ok), message: (data as any)?.error };
  } catch {
    return { ok: false, message: 'Could not save the free connection amounts.' };
  }
}

export async function setProfileViewNotifications(
  enabled: boolean
): Promise<{ ok: boolean; message?: string }> {
  if (!adminDb) return { ok: false, message: 'Admin console is not configured.' };
  try {
    const { data, error } = await adminDb.rpc('admin_set_profile_view_notifications', {
      p_enabled: enabled,
    });
    if (error) return { ok: false, message: error.message };
    return { ok: Boolean((data as any)?.ok), message: (data as any)?.error };
  } catch {
    return { ok: false, message: 'Could not save the profile-view notification setting.' };
  }
}

export async function setOnboardingHints(
  enabled: boolean
): Promise<{ ok: boolean; message?: string }> {
  if (!adminDb) return { ok: false, message: 'Admin console is not configured.' };
  try {
    const { data, error } = await adminDb.rpc('admin_set_onboarding_hints', {
      p_enabled: enabled,
    });
    if (error) return { ok: false, message: error.message };
    return { ok: Boolean((data as any)?.ok), message: (data as any)?.error };
  } catch {
    return { ok: false, message: 'Could not save the onboarding hint setting.' };
  }
}

export async function setAdminWhatsappMessage(
  message: string
): Promise<{ ok: boolean; message?: string }> {
  if (!adminDb) return { ok: false, message: 'Admin console is not configured.' };
  try {
    const { data, error } = await adminDb.rpc('admin_set_whatsapp_message', {
      p_message: message,
    });
    if (error) return { ok: false, message: error.message };
    return { ok: Boolean((data as any)?.ok), message: (data as any)?.error };
  } catch {
    return { ok: false, message: 'Could not save the message.' };
  }
}

export async function setNewUserAccessMode(
  mode: 'free_access' | 'payment_required'
): Promise<{ ok: boolean; message?: string }> {
  if (!adminDb) return { ok: false, message: 'Admin console is not configured.' };
  try {
    const { data, error } = await adminDb.rpc('admin_set_new_user_access_mode', {
      p_mode: mode,
    });
    if (error) return { ok: false, message: error.message };
    return { ok: Boolean((data as any)?.ok), message: (data as any)?.error };
  } catch {
    return { ok: false, message: 'Could not save the setting.' };
  }
}

export async function unlockAllUnpaidUsers(): Promise<{
  ok: boolean;
  unlocked?: number;
  profileIds?: string[];
  message?: string;
}> {
  if (!adminDb) return { ok: false, message: 'Admin console is not configured.' };
  try {
    const { data, error } = await adminDb.rpc('admin_unlock_all_unpaid');
    if (error) return { ok: false, message: error.message };
    return {
      ok: Boolean((data as any)?.ok),
      unlocked: Number((data as any)?.unlocked ?? 0),
      profileIds: Array.isArray((data as any)?.profile_ids)
        ? ((data as any).profile_ids as any[]).map((id) => String(id))
        : [],
    };
  } catch {
    return { ok: false, message: 'Could not unlock the waiting members.' };
  }
}

export async function setUnlockEmailAlerts(
  enabled: boolean
): Promise<{ ok: boolean; message?: string }> {
  if (!adminDb) return { ok: false, message: 'Admin console is not configured.' };
  try {
    const { data, error } = await adminDb.rpc('admin_set_unlock_email_alerts', {
      p_enabled: enabled,
    });
    if (error) return { ok: false, message: error.message };
    return { ok: Boolean((data as any)?.ok), message: (data as any)?.error };
  } catch {
    return { ok: false, message: 'Could not save the unlock email setting.' };
  }
}

export async function sendUnlockAccessEmails(
  profileIds: string[]
): Promise<{ ok: boolean; sent?: number; message?: string }> {
  if (!adminDb || !supabaseAdmin || !supabaseUrl || !supabaseAnonKey) {
    return { ok: false, message: 'Admin console is not configured.' };
  }
  if (profileIds.length === 0) return { ok: true, sent: 0 };
  try {
    const { data: sessionData } = await supabaseAdmin.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (!token) return { ok: false, message: 'Not signed in as admin.' };
    const response = await fetch(`${supabaseUrl}/functions/v1/unlock-access-email`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ profile_ids: profileIds }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      return { ok: false, message: body?.error || body?.message || 'Could not send unlock emails.' };
    }
    return { ok: true, sent: Number(body?.sent ?? 0) };
  } catch {
    return { ok: false, message: 'Could not send unlock emails.' };
  }
}

export async function adminUpdatePlan(params: {
  planId: string;
  priceNgn: number;
  durationDays: number | null;
  matchLimit: number | null;
  isFeatured: boolean;
  isActive: boolean;
}): Promise<{ ok: boolean; message?: string }> {
  if (!adminDb) return { ok: false, message: 'Admin console is not configured.' };
  try {
    const { data, error } = await adminDb.rpc('admin_update_plan', {
      p_plan_id: params.planId,
      p_price_ngn: params.priceNgn,
      p_duration_days: params.durationDays,
      p_match_limit: params.matchLimit,
      p_is_featured: params.isFeatured,
      p_is_active: params.isActive,
    });
    if (error) return { ok: false, message: error.message };
    return { ok: Boolean((data as any)?.ok), message: (data as any)?.error };
  } catch {
    return { ok: false, message: 'Could not save the plan.' };
  }
}

export async function setEternalBondLimit(limit: number): Promise<{ ok: boolean; message?: string }> {
  if (!adminDb) return { ok: false, message: 'Admin console is not configured.' };
  try {
    const { data, error } = await adminDb.rpc('admin_set_eternal_bond_limit', { p_limit: limit });
    if (error) return { ok: false, message: error.message };
    return { ok: Boolean((data as any)?.ok), message: (data as any)?.error };
  } catch {
    return { ok: false, message: 'Could not save the limit.' };
  }
}

export async function setPaymentPageCopy(
  headline: string | null,
  reason: string | null
): Promise<{ ok: boolean; message?: string }> {
  if (!adminDb) return { ok: false, message: 'Admin console is not configured.' };
  try {
    const { data, error } = await adminDb.rpc('admin_set_payment_copy', {
      p_headline: headline,
      p_reason: reason,
    });
    if (error) return { ok: false, message: error.message };
    return { ok: Boolean((data as any)?.ok), message: (data as any)?.error };
  } catch {
    return { ok: false, message: 'Could not save the copy.' };
  }
}

/* ------------------------------------------------------------------------- */
/* WhatsApp from the admin desk                                               */
/* ------------------------------------------------------------------------- */

/** The text saved in admin settings, or the one shipped with the app. */
export const DEFAULT_ADMIN_WHATSAPP_MESSAGE =
  'Hi [Name], I saw you registered on MySoulmates but haven\'t gotten access yet. What could be the challenge you\'re facing — is it trust, payment, or something else? I\'m here to help. — Grace, MySoulmates';

/**
 * International digits only, the shape wa.me dials. Nigerian numbers are the
 * default: 0803… / 803… become 234803…, and anything already carrying a
 * country code is left alone.
 */
export function normalizeWhatsappNumber(raw: string | null | undefined): string | null {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return null;

  if (digits.startsWith('234') && digits.length >= 13) return digits;
  if (digits.startsWith('0') && digits.length === 11) return `234${digits.slice(1)}`;
  if (digits.length === 10 && /^[789]/.test(digits)) return `234${digits}`;
  if (digits.length >= 11 && digits.startsWith('0')) return `234${digits.slice(1)}`;
  if (digits.length >= 11) return digits;
  return null;
}

/** First name only, for the [Name] placeholder. */
export function firstNameOf(fullName: string | null | undefined): string {
  const first = String(fullName ?? '').trim().split(/\s+/)[0];
  return first || 'there';
}

/** The template with [Name] filled in. */
export function fillWhatsappMessage(template: string | null | undefined, fullName: string): string {
  const base = String(template ?? '').trim() || DEFAULT_ADMIN_WHATSAPP_MESSAGE;
  return base.replace(/\[Name\]/gi, firstNameOf(fullName));
}

/** wa.me link, or null when there is no usable number. */
export function buildWhatsappLink(params: {
  phone: string | null | undefined;
  fullName: string;
  template?: string | null;
}): string | null {
  const number = normalizeWhatsappNumber(params.phone);
  if (!number) return null;
  const message = fillWhatsappMessage(params.template, params.fullName);
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

export async function fetchAdminMemberContact(profileId: string): Promise<{
  data: { name: string; whatsapp: string | null } | null;
  error: string | null;
}> {
  if (!adminDb) return { data: null, error: 'Admin console is not configured.' };
  try {
    const { data, error } = await adminDb.rpc('admin_member_contact', { p_profile_id: profileId });
    if (error || !data || !(data as any).ok) {
      return { data: null, error: error?.message || 'Could not read the phone number.' };
    }
    return {
      data: {
        name: String((data as any).name || 'Member'),
        whatsapp: (data as any).whatsapp ?? null,
      },
      error: null,
    };
  } catch {
    return { data: null, error: 'Could not read the phone number.' };
  }
}

export interface RegisteredUser {
  id: string;
  name: string;
  gender: string;
  state: string;
  joinedAt: string | null;
  accountStatus: AccessStatus;
  planName: string | null;
  whatsapp: string | null;
}

export async function fetchRegisteredUsers(): Promise<{
  users: RegisteredUser[];
  error: string | null;
}> {
  if (!adminDb) return { users: [], error: 'Admin console is not configured.' };
  try {
    const { data, error } = await adminDb.rpc('admin_registered_users');
    if (error || !Array.isArray(data)) {
      return { users: [], error: error?.message || 'Could not read the members.' };
    }
    return {
      users: (data as any[]).map((row) => ({
        id: String(row.id),
        name: String(row.name || 'Member'),
        gender: String(row.gender || ''),
        state: String(row.state || ''),
        joinedAt: row.joined_at ?? null,
        accountStatus: (row.account_status as AccessStatus) || 'free',
        planName: row.plan_name ?? null,
        whatsapp: row.whatsapp ?? null,
      })),
      error: null,
    };
  } catch {
    return { users: [], error: 'Could not read the members.' };
  }
}
