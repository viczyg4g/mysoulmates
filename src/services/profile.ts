/**
 * Profile Service
 * Communicates with the token-gated profile-api Supabase Edge Function
 * and manages signed uploads to the private profile-photos storage bucket.
 */

import { supabase, supabaseUrl, supabaseAnonKey } from '../lib/supabase';
import { ProfileFormData } from '../types';

export interface ProfileStatusResult {
  valid: boolean;
  first_name?: string;
  plan_name?: string;
  gender_hint?: 'woman' | 'man' | null;
  profile_submitted?: boolean;
  profile_status?: string | null;
  membership_active?: boolean;
  error?: string;
}

export interface UploadUrlItem {
  path: string;
  token: string;
}

export interface RequestUploadUrlsResult {
  uploads?: UploadUrlItem[];
  error?: string;
  status?: number;
}

export interface SubmitProfileResult {
  ok?: boolean;
  error?: string;
  fields?: Record<string, string>;
  alreadySubmitted?: boolean;
}

// =========================================================================
// STAGE 8B: Member Matches Types & Interfaces
// =========================================================================

export interface CandidateMatch {
  full_name: string;
  age: number;
  state_of_residence: string;
  country_of_residence: string;
  religion: string;
  denomination: string | null;
  education: string;
  occupation: string;
  genotype: string;
  bio: string;
  photo_urls: string[];
}

export interface MemberMatchItem {
  id: string;
  status: 'shown' | 'interested' | 'declined';
  desk_locked: boolean;
  shown_at: string;
  candidate: CandidateMatch;
}

export type MemberMatchesState =
  | 'ok'
  | 'no_profile'
  | 'pending_review'
  | 'needs_changes'
  | 'rejected'
  | 'expired';

export interface MyMatchesResult {
  state: MemberMatchesState;
  first_name?: string;
  items?: MemberMatchItem[];
  error?: string;
}

function getFunctionUrl(functionName: string): string {
  return `${supabaseUrl}/functions/v1/${functionName}`;
}

function getAnonKey(): string {
  return supabaseAnonKey;
}

/**
 * Check token validity and profile submission status
 */
export async function fetchProfileStatus(token: string): Promise<ProfileStatusResult> {
  const url = getFunctionUrl('profile-api');
  const anonKey = getAnonKey();

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': anonKey,
      },
      body: JSON.stringify({
        action: 'status',
        token: token.trim(),
      }),
    });

    if (res.status === 403) {
      return { valid: false, error: 'invalid_token' };
    }

    if (!res.ok) {
      return { valid: false, error: 'server_error' };
    }

    const data = await res.json();
    return {
      valid: true,
      first_name: data.first_name,
      plan_name: data.plan_name,
      gender_hint: data.gender_hint,
      profile_submitted: Boolean(data.profile_submitted),
      profile_status: data.profile_status || null,
      membership_active: Boolean(data.membership_active),
    };
  } catch (err) {
    console.warn('Network issue checking profile status:', err);
    return { valid: false, error: 'network_error' };
  }
}

/**
 * Request signed upload URLs for photos
 */
export async function requestUploadUrls(
  token: string,
  count: number
): Promise<RequestUploadUrlsResult> {
  const url = getFunctionUrl('profile-api');
  const anonKey = getAnonKey();

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': anonKey,
      },
      body: JSON.stringify({
        action: 'upload-urls',
        token: token.trim(),
        count,
      }),
    });

    if (res.status === 409) {
      return { error: 'already_submitted', status: 409 };
    }

    if (res.status === 429) {
      return { error: 'Too many upload attempts. Please try again shortly.', status: 429 };
    }

    if (!res.ok) {
      const data = await res.json().catch(() => null);
      return { error: data?.error || 'Failed to prepare photo uploads.', status: res.status };
    }

    const data = await res.json();
    return { uploads: data.uploads || [] };
  } catch (err) {
    console.warn('Network issue requesting upload URLs:', err);
    return { error: 'Network connection issue. Please try again.' };
  }
}

/**
 * Upload single processed photo to signed URL
 */
export async function uploadPhotoToSignedPath(
  path: string,
  signedToken: string,
  blob: Blob
): Promise<{ error?: string }> {
  if (!supabase) {
    return { error: 'Supabase client is not available.' };
  }

  try {
    const { error } = await supabase.storage
      .from('profile-photos')
      .uploadToSignedUrl(path, signedToken, blob, {
        contentType: 'image/jpeg',
      });

    if (error) {
      console.error('Storage upload error:', error);
      return { error: error.message || 'Failed to upload photo.' };
    }

    return {};
  } catch (err: any) {
    console.error('Unexpected upload exception:', err);
    return { error: err?.message || 'Network error during photo upload.' };
  }
}

/**
 * Submit complete profile form data
 */
export async function submitProfileData(
  token: string,
  profile: ProfileFormData,
  photoPaths: string[]
): Promise<SubmitProfileResult> {
  const url = getFunctionUrl('profile-api');
  const anonKey = getAnonKey();

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': anonKey,
      },
      body: JSON.stringify({
        action: 'submit',
        token: token.trim(),
        profile,
        photo_paths: photoPaths,
      }),
    });

    if (res.status === 409) {
      return { alreadySubmitted: true, error: 'Your profile has already been submitted.' };
    }

    if (res.status === 400) {
      const data = await res.json().catch(() => null);
      return {
        error: 'validation',
        fields: data?.fields || {},
      };
    }

    if (!res.ok) {
      const data = await res.json().catch(() => null);
      return { error: data?.error || 'Unable to save profile. Please try again.' };
    }

    return { ok: true };
  } catch (err) {
    console.warn('Network issue submitting profile data:', err);
    return { error: 'Network error. Please check your connection and try again.' };
  }
}

// =========================================================================
// STAGE 8B: Member Introductions, Response & Reporting
// =========================================================================

/**
 * Load member's introductions with signed watermarked photo URLs
 */
export async function fetchMyMatches(token: string): Promise<MyMatchesResult> {
  const url = getFunctionUrl('profile-api');
  const anonKey = getAnonKey();

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': anonKey,
      },
      body: JSON.stringify({
        action: 'my-matches',
        token: token.trim(),
      }),
    });

    if (res.status === 403) {
      return { state: 'expired', error: 'invalid_token' };
    }

    const data = await res.json().catch(() => null);

    if (!res.ok) {
      return {
        state: 'ok',
        error: data?.error || 'Unable to load matches. Please refresh.',
      };
    }

    return {
      state: data.state || 'ok',
      first_name: data.first_name,
      items: data.items || [],
    };
  } catch (err) {
    console.warn('Network issue fetching member matches:', err);
    return {
      state: 'ok',
      error: 'Network connection issue. Please check your internet.',
    };
  }
}

/**
 * Member response: 'interested' or 'declined'
 */
export async function respondIntroduction(
  token: string,
  introduction_id: string,
  response: 'interested' | 'declined'
): Promise<{ ok: boolean; status?: string; error?: string; code?: number }> {
  const url = getFunctionUrl('profile-api');
  const anonKey = getAnonKey();

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': anonKey,
      },
      body: JSON.stringify({
        action: 'respond',
        token: token.trim(),
        introduction_id,
        response,
      }),
    });

    const data = await res.json().catch(() => null);

    if (!res.ok) {
      return {
        ok: false,
        error: data?.error || 'Failed to submit response.',
        code: res.status,
      };
    }

    return { ok: true, status: data.status };
  } catch (err) {
    console.warn('Network issue submitting introduction response:', err);
    return { ok: false, error: 'Network error. Please try again.' };
  }
}

/**
 * Report an introduction
 */
export async function reportIntroduction(
  token: string,
  introduction_id: string,
  reason: string,
  details?: string
): Promise<{ ok: boolean; error?: string; alreadyReported?: boolean }> {
  const url = getFunctionUrl('profile-api');
  const anonKey = getAnonKey();

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': anonKey,
      },
      body: JSON.stringify({
        action: 'report',
        token: token.trim(),
        introduction_id,
        reason,
        details: details || '',
      }),
    });

    if (res.status === 409) {
      return { ok: false, alreadyReported: true, error: 'You have already reported this profile.' };
    }

    const data = await res.json().catch(() => null);

    if (!res.ok) {
      return {
        ok: false,
        error: data?.error || 'Failed to submit report.',
      };
    }

    return { ok: true };
  } catch (err) {
    console.warn('Network issue submitting report:', err);
    return { ok: false, error: 'Network error. Please try again.' };
  }
}
