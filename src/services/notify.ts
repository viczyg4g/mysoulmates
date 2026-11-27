/**
 * Welcome email trigger.
 *
 * The `member-notify` function only mails addresses that belong to a real
 * account and records each address, so calling this from signup *and* from the
 * app shell is harmless — the member is welcomed exactly once.
 */

import { supabaseUrl, supabaseAnonKey } from '../lib/supabase';
import { supabaseMember } from '../lib/supabaseMember';

const attempted = new Set<string>();

export async function sendWelcomeEmail(email: string | null | undefined): Promise<void> {
  const address = (email || '').trim().toLowerCase();
  if (!address || !address.includes('@')) return;
  if (attempted.has(address)) return;
  attempted.add(address);

  try {
    const { data } = (await supabaseMember?.auth.getSession()) ?? { data: null };
    const token = data?.session?.access_token;

    await fetch(`${supabaseUrl}/functions/v1/member-notify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ action: 'welcome', email: address }),
    });
  } catch {
    /* a welcome email must never block signup or a page render */
  }
}
