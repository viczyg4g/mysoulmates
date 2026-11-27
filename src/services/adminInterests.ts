/** Admin introduction-request and report actions (through admin-api). */
import { callAdminApi, type ApiResult } from './adminService';
import { supabaseAdmin } from '../lib/supabaseAdmin';

export interface IntroRequestPerson {
  id: string;
  full_name: string;
  age: number | null;
  gender: string | null;
  occupation: string | null;
  state_of_residence: string | null;
  state_of_origin: string | null;
  status: string;
  contact_preference: string;
  photo_path: string | null;
}

export interface IntroRequest {
  id: string;
  note: string | null;
  status: 'admin_reviewing' | 'pending' | 'accepted' | 'admin_approved' | 'admin_rejected' | 'declined' | 'expired';
  created_at: string;
  responded_at: string | null;
  expires_at: string;
  sender: IntroRequestPerson | null;
  receiver: IntroRequestPerson | null;
  sender_recent_interests: number;
  sender_open_reports: number;
}

export interface ProfileReport {
  id: string;
  reason: string;
  details: string | null;
  status: string;
  created_at: string;
  reporter: IntroRequestPerson | null;
  reported: IntroRequestPerson | null;
}

// ---------------------------------------------------------------------------
// Member interests (every interest shown in another member)
// ---------------------------------------------------------------------------

export interface InterestPerson {
  id: string;
  full_name: string;
  age: number | null;
  gender: string | null;
  occupation: string | null;
  state_of_residence: string | null;
  status: string;
  contact_preference: string;
  photo_path: string | null;
}

export type MemberInterestStatus =
  | 'pending'
  | 'accepted'
  | 'declined'
  | 'expired'
  | 'admin_reviewing'
  | 'admin_approved'
  | 'admin_rejected';

export interface MemberInterest {
  id: string;
  type: 'interest' | 'intro_request';
  status: MemberInterestStatus;
  note: string | null;
  created_at: string;
  responded_at: string | null;
  expires_at: string;
  sender_whatsapp: string | null;
  receiver_whatsapp: string | null;
  sender: InterestPerson | null;
  receiver: InterestPerson | null;
}

export interface InterestCounts {
  awaiting: number;
  accepted: number;
  declined: number;
  expired: number;
  all: number;
}

export interface MemberInterestFeed {
  rows: MemberInterest[];
  counts: InterestCounts;
}

export type InterestFilter = 'awaiting' | 'accepted' | 'declined' | 'expired' | 'all';

/**
 * Reads the admin-only RPC. The function itself refuses anyone who is not an
 * admin (public.is_admin()), so the browser cannot widen this.
 */
export async function listMemberInterests(
  filter: InterestFilter = 'all'
): Promise<ApiResult<MemberInterestFeed>> {
  if (!supabaseAdmin) {
    return { data: null, error: 'Database client not initialized.', status: 500 };
  }
  const { data, error } = await supabaseAdmin.rpc('admin_interest_feed', {
    p_status: filter === 'all' ? null : filter,
    p_limit: 500,
  });
  if (error) {
    const forbidden = error.code === '42501';
    return {
      data: null,
      error: forbidden ? 'Your admin session has expired. Sign in again.' : error.message,
      status: forbidden ? 403 : 500,
    };
  }
  const payload = (data ?? {}) as Partial<MemberInterestFeed>;
  return {
    data: {
      rows: payload.rows ?? [],
      counts: payload.counts ?? { awaiting: 0, accepted: 0, declined: 0, expired: 0, all: 0 },
    },
    error: null,
    status: 200,
  };
}

/** Just the counters, for the nav badge and the dashboard cards. */
export async function getMemberInterestCounts(): Promise<ApiResult<InterestCounts>> {
  const res = await listMemberInterests('all');
  if (res.error || !res.data) {
    return { data: null, error: res.error, status: res.status };
  }
  return { data: res.data.counts, error: null, status: 200 };
}

export function listIntroRequests(): Promise<ApiResult<{ requests: IntroRequest[] }>> {
  return callAdminApi('list-intro-requests');
}

export function forwardIntroRequest(interestId: string): Promise<ApiResult<{ ok: boolean; status: string }>> {
  return callAdminApi('forward-intro-request', { interest_id: interestId });
}

export function rejectIntroRequest(interestId: string): Promise<ApiResult<{ ok: boolean; status: string }>> {
  return callAdminApi('reject-intro-request', { interest_id: interestId });
}

export function adminContact(profileId: string): Promise<ApiResult<{ whatsapp: string | null }>> {
  return callAdminApi('admin-contact', { profile_id: profileId });
}

export function listProfileReports(): Promise<ApiResult<{ reports: ProfileReport[] }>> {
  return callAdminApi('list-profile-reports');
}

export function resolveProfileReport(
  reportId: string,
  status: 'reviewing' | 'dismissed' | 'actioned'
): Promise<ApiResult<{ ok: boolean }>> {
  return callAdminApi('resolve-profile-report', { report_id: reportId, status });
}
