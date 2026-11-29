/**
 * Boost: a paid, time-based spotlight.
 *
 * Everything authoritative is server-side. The browser only reads the
 * packages, asks for the status (which carries the server's `ends_at`) and
 * starts a checkout. A boost exists only after the webhook confirms a payment.
 */

import { supabaseMember } from '../lib/supabaseMember';
import { supabaseUrl, supabaseAnonKey } from '../lib/supabase';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseMember as unknown as any;

export interface BoostPackage {
  id: string;
  label: string;
  duration_minutes: number;
  price_ngn: number;
  is_active: boolean;
  sort_order: number;
  badge_text: string | null;
}

export interface BoostCredit {
  id: string;
  minutes: number;
  expires_at: string | null;
}

export interface BoostStatus {
  active: boolean;
  boost_id: string | null;
  starts_at: string | null;
  ends_at: string | null;
  source: 'paid' | 'free_plan' | 'admin' | null;
  duration_minutes: number | null;
  credits: BoostCredit[];
  free_boost_minutes: number | null;
  cheapest_price_naira: number;
  server_now: string;
}

export async function fetchBoostPackages(): Promise<BoostPackage[]> {
  if (!db) return [];
  const { data, error } = await db
    .from('boost_packages')
    .select('id,label,duration_minutes,price_naira,is_active,sort_order,badge_text')
    .eq('is_active', true)
    .order('sort_order', { ascending: true })
    .order('duration_minutes', { ascending: true });

  if (error || !Array.isArray(data)) return [];

  return data.map((row: Record<string, unknown>) => ({
    id: String(row.id),
    label: String(row.label ?? ''),
    duration_minutes: Number(row.duration_minutes ?? 60),
    // The admin table stores `price_naira`; accept both spellings.
    price_ngn: Number(row.price_ngn ?? row.price_naira ?? 0),
    is_active: Boolean(row.is_active),
    sort_order: Number(row.sort_order ?? 0),
    badge_text: row.badge_text ? String(row.badge_text) : null,
  }));
}

export async function fetchBoostStatus(): Promise<BoostStatus | null> {
  if (!db) return null;
  const { data, error } = await db.rpc('my_boost_status');
  if (error || !data) return null;
  return data as BoostStatus;
}

export async function useFreeBoost(): Promise<{
  ok: boolean;
  error?: string;
  status?: BoostStatus | null;
}> {
  if (!db) return { ok: false, error: 'not_configured' };
  const { data, error } = await db.rpc('use_free_boost');
  if (error) return { ok: false, error: error.message };
  if (!data?.ok) return { ok: false, error: data?.error || 'unknown' };
  return { ok: true, status: data as BoostStatus };
}

export async function startBoostCheckout(
  packageId: string
): Promise<{ status: 'redirect' | 'error'; message?: string }> {
  if (!db) return { status: 'error', message: 'Boost is not available right now.' };

  const { data: sessionData } = await supabaseMember!.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (!token) return { status: 'error', message: 'Please sign in again.' };

  try {
    const response = await fetch(`${supabaseUrl}/functions/v1/create-boost-checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ package_id: packageId }),
    });

    const data = await response.json().catch(() => null);

    if (response.status === 429) {
      return {
        status: 'error',
        message: 'Too many boost requests. Please wait a few minutes and try again.',
      };
    }

    if (!response.ok || !data?.checkout_url) {
      return {
        status: 'error',
        message: data?.error || 'Unable to start the boost payment. Please try again.',
      };
    }

    window.location.assign(data.checkout_url);
    return { status: 'redirect' };
  } catch {
    return {
      status: 'error',
      message: 'Network problem. Please check your connection and try again.',
    };
  }
}

/** "1h 12m 10s" for the live timer. */
export function formatBoostClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

export function formatBoostLength(minutes: number | null): string {
  if (!minutes || minutes <= 0) return '0 minutes';
  if (minutes % 60 === 0) return minutes === 60 ? '1 hour' : `${minutes / 60} hours`;
  if (minutes > 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return `${minutes} minutes`;
}

export function naira(value: number): string {
  return `₦${Number(value).toLocaleString('en-NG')}`;
}
