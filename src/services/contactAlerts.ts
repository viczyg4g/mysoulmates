/**
 * First-contact email alerts (re-engagement).
 *
 * Fired at the moment a member sends a first message or shows interest.
 * The edge function decides first-time, dedup, the knob and sending.
 */

import { supabaseUrl, supabaseAnonKey } from '../lib/supabase';
import { supabaseMember } from '../lib/supabaseMember';

export type ContactAlertType = 'interest' | 'message';

export interface ContactAlertParams {
  type: ContactAlertType;
  /** Required for an interest alert. */
  receiverProfileId?: string;
  /** Required for a message alert. */
  threadId?: string;
}

export async function triggerContactAlert(params: ContactAlertParams): Promise<void> {
  if (!supabaseUrl || !supabaseAnonKey) return;
  try {
    const { data } = (await supabaseMember?.auth.getSession()) ?? { data: null };
    const token = data?.session?.access_token;
    if (!token) return;

    const body: Record<string, string> = { type: params.type };
    if (params.type === 'interest' && params.receiverProfileId) {
      body.receiver_profile_id = params.receiverProfileId;
    }
    if (params.type === 'message' && params.threadId) {
      body.thread_id = params.threadId;
    }

    await fetch(`${supabaseUrl}/functions/v1/contact-alert`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
  } catch {
    /* an alert email must never block the action that triggered it */
  }
}