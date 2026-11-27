import { supabaseUrl, supabaseAnonKey, supabaseConfigError } from '../lib/supabase';
import { supabaseMember } from '../lib/supabaseMember';
import { clearMemberRegistration } from '../lib/memberSession';

export type MemberAccountErrorCode =
  | 'invalid_token'
  | 'invalid_email'
  | 'weak_password'
  | 'account_exists'
  | 'email_taken'
  | 'no_membership'
  | 'unauthorized'
  | 'network_error'
  | 'config_error'
  | 'server_error';

export interface MemberLinkStatusResult {
  ok: boolean;
  has_account: boolean;
  email_hint: string | null;
  status?: number;
  error?: MemberAccountErrorCode;
  message?: string;
}

export interface ClaimMemberAccountResult {
  ok: boolean;
  status?: number;
  error?: MemberAccountErrorCode;
  message?: string;
}

export interface DeleteMemberAccountResult {
  ok: boolean;
  message?: string;
}

export interface MemberSessionTokenResult {
  ok: boolean;
  token?: string;
  status?: number;
  error?: MemberAccountErrorCode;
  message?: string;
}

/**
 * Permanently deletes the signed-in member's account.
 *
 * The database function acts on `auth.uid()` only, so the browser never picks
 * which account disappears: it removes the member's profile row and then the
 * login, which frees the email for a fresh registration.
 */
export async function deleteMemberAccount(): Promise<DeleteMemberAccountResult> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabaseMember as unknown as any;
  if (!db) {
    return { ok: false, message: 'Member accounts are not configured.' };
  }

  // Remove the member's photo files first: the account row can be recreated,
  // but an orphaned photo in storage would be paid for forever. Best effort —
  // the account deletion below is never blocked by a storage hiccup.
  try {
    const { data: auth } = await supabaseMember!.auth.getUser();
    const userId = auth?.user?.id;
    if (userId) {
      const { data: profile } = await db
        .from('profiles')
        .select('photo_paths')
        .eq('user_id', userId)
        .maybeSingle();
      const paths = Array.isArray(profile?.photo_paths)
        ? (profile.photo_paths as string[]).filter(Boolean)
        : [];
      if (paths.length > 0) {
        await supabaseMember!.storage.from('profile-photos').remove(paths);
      }
    }
  } catch {
    /* storage cleanup is best effort */
  }

  const { error } = await db.rpc('delete_my_account');

  if (error) {
    const lower = String(error.message || '').toLowerCase();
    if (lower.includes('not_authenticated') || error.code === '28000') {
      return { ok: false, message: 'Your session has ended. Please sign in again.' };
    }
    return {
      ok: false,
      message: 'We could not delete your account right now. Please try again.',
    };
  }

  // The account is gone, so this device is a brand-new visitor again and should
  // get the home page rather than being sent to a sign-in screen.
  clearMemberRegistration();
  return { ok: true };
}

function getEndpointUrl(): string {
  return `${supabaseUrl}/functions/v1/member-account`;
}

async function postMemberAccount<T = Record<string, unknown>>(
  payload: Record<string, unknown>,
  accessToken?: string
): Promise<{ ok: boolean; status: number; data: T | null; networkError?: boolean }> {
  if (supabaseConfigError || !supabaseUrl || !supabaseAnonKey) {
    return { ok: false, status: 0, data: null };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: supabaseAnonKey,
  };

  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  try {
    const response = await fetch(getEndpointUrl(), {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    let data: T | null = null;
    try {
      data = (await response.json()) as T;
    } catch {
      data = null;
    }

    return {
      ok: response.ok,
      status: response.status,
      data,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      data: null,
      networkError: true,
    };
  }
}

export async function getMemberLinkStatus(token: string): Promise<MemberLinkStatusResult> {
  if (supabaseConfigError || !supabaseUrl || !supabaseAnonKey) {
    return {
      ok: false,
      has_account: false,
      email_hint: null,
      error: 'config_error',
      message: supabaseConfigError || 'Supabase configuration is missing.',
    };
  }

  const trimmedToken = token.trim();
  if (!trimmedToken) {
    return {
      ok: false,
      has_account: false,
      email_hint: null,
      status: 403,
      error: 'invalid_token',
      message: 'This private access link is invalid.',
    };
  }

  const res = await postMemberAccount<{
    has_account?: boolean;
    email_hint?: string | null;
    error?: string;
    message?: string;
  }>({
    action: 'link-status',
    token: trimmedToken,
  });

  if (res.networkError) {
    return {
      ok: false,
      has_account: false,
      email_hint: null,
      status: 0,
      error: 'network_error',
      message: 'Unable to reach the server. Please check your connection and try again.',
    };
  }

  if (res.ok && res.data) {
    return {
      ok: true,
      has_account: Boolean(res.data.has_account),
      email_hint: typeof res.data.email_hint === 'string' ? res.data.email_hint : null,
      status: res.status,
    };
  }

  if (res.status === 403 || res.data?.error === 'invalid_token') {
    return {
      ok: false,
      has_account: false,
      email_hint: null,
      status: res.status || 403,
      error: 'invalid_token',
      message: res.data?.message || 'This private access link is no longer valid.',
    };
  }

  return {
    ok: false,
    has_account: false,
    email_hint: null,
    status: res.status,
    error: 'server_error',
    message: res.data?.message || 'Could not check login status right now. Please try again.',
  };
}

export async function claimMemberAccount(params: {
  token: string;
  email: string;
  password: string;
}): Promise<ClaimMemberAccountResult> {
  if (supabaseConfigError || !supabaseUrl || !supabaseAnonKey) {
    return {
      ok: false,
      error: 'config_error',
      message: supabaseConfigError || 'Supabase configuration is missing.',
    };
  }

  const res = await postMemberAccount<{
    ok?: boolean;
    error?: string;
    message?: string;
  }>({
    action: 'claim',
    token: params.token.trim(),
    email: params.email.trim(),
    password: params.password,
  });

  if (res.networkError) {
    return {
      ok: false,
      status: 0,
      error: 'network_error',
      message: 'Unable to reach the server. Please check your connection and try again.',
    };
  }

  if (res.ok && res.data?.ok) {
    return {
      ok: true,
      status: res.status,
    };
  }

  const serverError = res.data?.error;
  if (serverError === 'invalid_email' || serverError === 'weak_password') {
    return {
      ok: false,
      status: res.status || 400,
      error: serverError,
      message:
        res.data?.message ||
        (serverError === 'invalid_email'
          ? 'Please enter a valid email address.'
          : 'Please choose a stronger password (at least 8 characters, no easy passwords).'),
    };
  }

  if (serverError === 'account_exists' || serverError === 'email_taken') {
    return {
      ok: false,
      status: res.status || 409,
      error: serverError,
      message:
        res.data?.message ||
        (serverError === 'account_exists'
          ? 'A login has already been created for this membership.'
          : 'This email address is already in use.'),
    };
  }

  if (res.status === 403 || serverError === 'invalid_token') {
    return {
      ok: false,
      status: res.status || 403,
      error: 'invalid_token',
      message: res.data?.message || 'This private access link is invalid or expired.',
    };
  }

  return {
    ok: false,
    status: res.status || 500,
    error: 'server_error',
    message: res.data?.message || 'Unable to create your login right now. Please try again.',
  };
}

export async function getMemberSessionToken(
  accessToken: string
): Promise<MemberSessionTokenResult> {
  if (supabaseConfigError || !supabaseUrl || !supabaseAnonKey) {
    return {
      ok: false,
      error: 'config_error',
      message: supabaseConfigError || 'Supabase configuration is missing.',
    };
  }

  const res = await postMemberAccount<{
    token?: string;
    error?: string;
    message?: string;
  }>({ action: 'session' }, accessToken);

  if (res.networkError) {
    return {
      ok: false,
      status: 0,
      error: 'network_error',
      message: 'Unable to reach the server. Please check your connection and try again.',
    };
  }

  if (res.ok && typeof res.data?.token === 'string' && res.data.token.trim().length > 0) {
    return {
      ok: true,
      token: res.data.token.trim(),
      status: res.status,
    };
  }

  if (res.status === 404 || res.data?.error === 'no_membership') {
    return {
      ok: false,
      status: 404,
      error: 'no_membership',
      message:
        res.data?.message ||
        'No active membership found for this login. Contact us on WhatsApp.',
    };
  }

  if (res.status === 401 || res.status === 403) {
    return {
      ok: false,
      status: res.status,
      error: 'unauthorized',
      message: res.data?.message || 'Your session is no longer active. Please sign in again.',
    };
  }

  return {
    ok: false,
    status: res.status || 500,
    error: 'server_error',
    message: res.data?.message || 'Could not load your membership right now. Please try again.',
  };
}
