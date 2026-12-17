/**
 * In-app notifications, the chime and Web Push.
 *
 * Notifications are written only by SECURITY DEFINER database functions, so a
 * member can never create one for somebody else. The browser subscribes to its
 * own rows over Supabase Realtime.
 */

import { supabaseMember } from '../lib/supabaseMember';
import { isStandalone, isIos } from '../lib/pwa';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseMember as unknown as any;

export interface AppNotification {
  id: string;
  type:
    | 'new_interest'
    | 'interest_accepted'
    | 'intro_request_received'
    | 'intro_approved'
    | 'admin_new_intro_request'
    | 'boost_started'
    | 'boost_ended'
    | 'new_connection'
    | 'badge_active'
    | 'profile_view'
    | 'chat_message';
  actor_profile_id: string | null;
  interest_id: string | null;
  title: string;
  body: string;
  url: string | null;
  is_read: boolean;
  created_at: string;
}

export async function fetchNotifications(limit = 30): Promise<AppNotification[]> {
  if (!db) return [];
  const { data, error } = await db
    .from('notifications')
    .select('id,type,actor_profile_id,interest_id,title,body,url,is_read,created_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) return [];
  return (data as AppNotification[]) ?? [];
}

export async function markNotificationRead(id: string): Promise<void> {
  if (!db) return;
  await db.from('notifications').update({ is_read: true }).eq('id', id);
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  if (!db) return;
  await db.from('notifications').update({ is_read: true }).eq('user_id', userId).eq('is_read', false);
}

/**
 * Subscribes to new notifications for one member. Returns an unsubscribe
 * function. Realtime respects the table's RLS, so only that member's rows are
 * delivered.
 */
export function subscribeToNotifications(
  userId: string,
  onInsert: (notification: AppNotification) => void
): () => void {
  if (!db) return () => {};

  const channel = db
    .channel(`notifications:${userId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      },
      (payload: { new: AppNotification }) => onInsert(payload.new)
    )
    .subscribe();

  return () => {
    try {
      db.removeChannel(channel);
    } catch {
      /* already removed */
    }
  };
}

/* -------------------------------------------------------------------------- */
/* Sound                                                                      */
/* -------------------------------------------------------------------------- */

const SOUND_PREF_KEY = 'mysoulmates:notification-sound';
let audioUnlocked = false;
let chime: HTMLAudioElement | null = null;

/** Browsers only allow audio after a gesture; call this from the first tap. */
export function unlockNotificationSound(): void {
  if (audioUnlocked) return;
  audioUnlocked = true;
  try {
    chime = new Audio('/sounds/notification.mp3');
    chime.preload = 'auto';
    chime.volume = 0.55;
    void chime.play().then(() => {
      chime?.pause();
      if (chime) chime.currentTime = 0;
    }).catch(() => {
      /* blocked until the next gesture — fail silently */
    });
  } catch {
    chime = null;
  }
}

export function soundPreference(): boolean {
  try {
    return localStorage.getItem(SOUND_PREF_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setSoundPreference(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_PREF_KEY, enabled ? 'on' : 'off');
  } catch {
    /* ignore */
  }
}

/** Short, soft two-note chime. Never throws. */
export function playNotificationSound(): void {
  if (!soundPreference()) return;
  try {
    if (chime) {
      chime.currentTime = 0;
      void chime.play().catch(() => {});
      return;
    }
    const AudioContextCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) return;
    const context = new AudioContextCtor();
    const now = context.currentTime;
    [880, 1174.7].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, now + index * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.16, now + index * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + index * 0.16 + 0.42);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(now + index * 0.16);
      oscillator.stop(now + index * 0.16 + 0.45);
    });
    window.setTimeout(() => void context.close().catch(() => {}), 900);
  } catch {
    /* blocked or unsupported — fail silently */
  }
}

/* -------------------------------------------------------------------------- */
/* Web Push                                                                   */
/* -------------------------------------------------------------------------- */

const VAPID_PUBLIC_KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) || '';
const PUSH_PROMPT_KEY = 'mysoulmates:push-prompt-dismissed';

export function pushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function pushPermission(): NotificationPermission | 'unsupported' {
  if (!pushSupported()) return 'unsupported';
  return Notification.permission;
}

export function isIosNeedingInstall(): boolean {
  return isIos() && !isStandalone();
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

export async function enablePush(userId: string): Promise<{ ok: boolean; error?: string }> {
  if (!pushSupported()) return { ok: false, error: 'unsupported' };
  if (!VAPID_PUBLIC_KEY) return { ok: false, error: 'not_configured' };

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return { ok: false, error: 'denied' };

  const registration = await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  const subscription =
    existing ||
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
    }));

  const json = subscription.toJSON() as {
    endpoint?: string;
    keys?: { p256dh?: string; auth?: string };
  };
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    return { ok: false, error: 'subscribe_failed' };
  }

  if (!db) return { ok: false, error: 'not_configured' };

  const { error } = await db.from('push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint: json.endpoint,
      p256dh: json.keys.p256dh,
      auth: json.keys.auth,
      user_agent: navigator.userAgent.slice(0, 300),
    },
    { onConflict: 'endpoint' }
  );

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function disablePush(): Promise<void> {
  if (!pushSupported()) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return;
    const endpoint = subscription.endpoint;
    if (db) await db.from('push_subscriptions').delete().eq('endpoint', endpoint);
    await subscription.unsubscribe();
  } catch {
    /* best effort */
  }
}

export function wasPushPromptDismissed(): boolean {
  try {
    const raw = localStorage.getItem(PUSH_PROMPT_KEY);
    if (!raw) return false;
    return Date.now() - Number(raw) < 7 * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

export function rememberPushPromptDismissed(): void {
  try {
    localStorage.setItem(PUSH_PROMPT_KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
}

export function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const seconds = Math.max(1, Math.floor((Date.now() - then) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  return new Date(iso).toLocaleDateString();
}
