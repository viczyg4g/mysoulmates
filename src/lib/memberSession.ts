/**
 * Member session helpers.
 *
 * The public site keeps its own anon client with no persistence
 * (`src/lib/supabase.ts`). The customer area uses `supabaseMember`,
 * which persists the session in localStorage so a member stays signed in.
 */

import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabaseMember, supabaseMemberConfigError } from './supabaseMember';

export const memberAuthUnavailable =
  !supabaseMember || Boolean(supabaseMemberConfigError);

/**
 * Remembers, on this device, that the visitor already created an account.
 * A returning member should land on the sign-in screen rather than the public
 * home page; brand-new visitors still get the home page and the quiz.
 */
const REGISTERED_KEY = 'mysoulmates:member-registered';

export function markMemberRegistered(): void {
  try {
    window.localStorage.setItem(REGISTERED_KEY, '1');
  } catch {
    // Private mode or full storage: the redirect is a convenience, not a gate.
  }
}

export function hasMemberRegistration(): boolean {
  try {
    return window.localStorage.getItem(REGISTERED_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearMemberRegistration(): void {
  try {
    window.localStorage.removeItem(REGISTERED_KEY);
  } catch {
    // Nothing to clean up if storage is unavailable.
  }
}

export interface AuthResult {
  ok: boolean;
  /** True when Supabase requires the member to confirm their email first. */
  needsConfirmation?: boolean;
  error?: string;
}

function friendlyAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'That email and password combination is not correct.';
  }
  if (lower.includes('already registered') || lower.includes('already been registered')) {
    return 'An account already exists for this email. Sign in instead.';
  }
  if (lower.includes('password should be at least')) {
    return 'Please use a password with at least 8 characters.';
  }
  if (lower.includes('unable to validate email') || lower.includes('invalid email')) {
    return 'Please enter a valid email address.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Please confirm your email address first — check your inbox for the link.';
  }
  if (lower.includes('rate limit') || lower.includes('too many')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (lower.includes('fetch') || lower.includes('network')) {
    return 'Network problem. Check your connection and try again.';
  }
  return message;
}

export async function signUpMember(email: string, password: string): Promise<AuthResult> {
  if (!supabaseMember) {
    return { ok: false, error: 'Member accounts are not configured.' };
  }

  const { data, error } = await supabaseMember.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
  });

  if (error) {
    return { ok: false, error: friendlyAuthError(error.message) };
  }

  // The account now exists, whether or not a confirmation email is pending.
  markMemberRegistered();

  // With email confirmation enabled Supabase returns a user but no session.
  if (!data.session) {
    return { ok: true, needsConfirmation: true };
  }

  return { ok: true };
}

export async function signInMember(email: string, password: string): Promise<AuthResult> {
  if (!supabaseMember) {
    return { ok: false, error: 'Member accounts are not configured.' };
  }

  const { data, error } = await supabaseMember.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });

  if (error) {
    return { ok: false, error: friendlyAuthError(error.message) };
  }

  if (!data.session) {
    return { ok: false, error: 'Could not start your session. Please try again.' };
  }

  markMemberRegistered();
  return { ok: true };
}

export async function signOutMember(): Promise<void> {
  if (!supabaseMember) return;
  await supabaseMember.auth.signOut();
}

export async function getMemberSession(): Promise<Session | null> {
  if (!supabaseMember) return null;
  const { data } = await supabaseMember.auth.getSession();
  return data.session ?? null;
}

/** Reactive session state for the header and guarded pages. */
export function useMemberSession(): { loading: boolean; session: Session | null } {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    if (!supabaseMember) {
      setLoading(false);
      return;
    }

    let active = true;

    supabaseMember.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session ?? null);
      setLoading(false);
    });

    const { data: subscription } = supabaseMember.auth.onAuthStateChange((_event, next) => {
      if (!active) return;
      setSession(next ?? null);
      setLoading(false);
    });

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  return { loading, session };
}
