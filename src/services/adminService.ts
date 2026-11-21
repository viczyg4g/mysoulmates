/**
 * Admin Service
 * Handles communication with the admin-api Supabase Edge Function
 * using the authenticated admin's Supabase Auth JWT.
 */

import { supabaseAdmin } from '../lib/supabaseAdmin';
import { supabaseUrl, supabaseAnonKey } from '../lib/supabase';
import {
  AdminUser,
  AdminOverview,
  ProfileListResult,
  ProfileDetailResult,
  ProfileStatus,
  FollowupStatus,
  LeadListResult,
  LeadDetailResult,
  LeadFollowup,
  CampaignStatsResult,
  MemberEntitlement,
  MemberIntroduction,
  MemberIntroductionsResult,
  SuggestedCandidatesResult,
  AdminResponsesResult,
  AdminReportsResult,
  DeskStatus,
  MutualMatchesResult,
  MatchPairStatus,
  AdminPlan,
  AdminPlansResult,
  ReorderPlansResult,
  UpdatePlanInput,
  CreatePlanInput,
  PaymentFilterStatus,
  PaymentFilterPeriod,
  AdminPaymentsResult,
  AdminPaymentsSummary,
  DeletePreviewResult,
  ResetProfileResult,
  DeletePersonResult,
  BulkDeletePeopleResult
} from '../types/admin';

function getAdminFunctionUrl(): string {
  return `${supabaseUrl}/functions/v1/admin-api`;
}

function getAnonKey(): string {
  return supabaseAnonKey;
}

export interface ApiResult<T> {
  data: T | null;
  error: string | null;
  status: number;
}

export async function callAdminApi<T>(
  action: string,
  params: Record<string, any> = {}
): Promise<ApiResult<T>> {
  if (!supabaseAdmin) {
    return { data: null, error: 'Database client not initialized.', status: 500 };
  }

  const { data: sessionData } = await supabaseAdmin.auth.getSession();
  const token = sessionData?.session?.access_token;

  if (!token) {
    return { data: null, error: 'unauthorized', status: 401 };
  }

  const url = getAdminFunctionUrl();
  const anonKey = getAnonKey();

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
        'apikey': anonKey,
      },
      body: JSON.stringify({
        action,
        ...params,
      }),
    });

    if (res.status === 401) {
      await supabaseAdmin.auth.signOut().catch(() => {});
      return { data: null, error: 'unauthorized', status: 401 };
    }

    if (res.status === 403) {
      const errData = await res.json().catch(() => null);
      if (errData?.error === 'mfa_required') {
        window.location.href = '/admin';
        return { data: null, error: 'mfa_required', status: 403 };
      }
      await supabaseAdmin.auth.signOut().catch(() => {});
      return { data: null, error: errData?.error || 'forbidden', status: 403 };
    }

    const data = await res.json().catch(() => null);

    if (!res.ok) {
      return {
        data: null,
        error: data?.error || 'Request failed.',
        status: res.status,
      };
    }

    return { data: data as T, error: null, status: res.status };
  } catch (err) {
    console.warn('Network issue calling admin-api:', err);
    return { data: null, error: 'Network error. Please try again.', status: 0 };
  }
}

export async function getAdminWhoami(): Promise<ApiResult<AdminUser>> {
  return callAdminApi<AdminUser>('whoami');
}

export async function getAdminOverview(): Promise<ApiResult<AdminOverview>> {
  return callAdminApi<AdminOverview>('overview');
}

export async function listAdminProfiles(params: {
  status?: string;
  search?: string;
  page?: number;
  page_size?: number;
}): Promise<ApiResult<ProfileListResult>> {
  return callAdminApi<ProfileListResult>('list-profiles', params);
}

export async function getAdminProfile(id: string): Promise<ApiResult<ProfileDetailResult>> {
  return callAdminApi<ProfileDetailResult>('get-profile', { id });
}

export async function updateAdminProfile(
  id: string,
  status: ProfileStatus,
  adminNotes: string
): Promise<ApiResult<{ ok: boolean; status: ProfileStatus; admin_notes: string }>> {
  return callAdminApi<{ ok: boolean; status: ProfileStatus; admin_notes: string }>('update-profile', {
    id,
    status,
    admin_notes: adminNotes,
  });
}

// =========================================================================
// STAGE 6B ACTIONS: Leads Follow-up & Campaign Analytics
// =========================================================================

export async function listAdminLeads(params: {
  tab?: 'unpaid' | 'paid_pending_profile' | 'all';
  followup_status?: string;
  period?: 'today' | '7d' | '30d' | 'all';
  search?: string;
  page?: number;
  page_size?: number;
}): Promise<ApiResult<LeadListResult>> {
  return callAdminApi<LeadListResult>('list-leads', params);
}

export async function getAdminLead(id: string): Promise<ApiResult<LeadDetailResult>> {
  return callAdminApi<LeadDetailResult>('get-lead', { id });
}

export async function updateLeadFollowup(params: {
  lead_id: string;
  status: FollowupStatus;
  notes: string;
  mark_contacted?: boolean;
}): Promise<ApiResult<{ ok: boolean; followup: LeadFollowup }>> {
  return callAdminApi<{ ok: boolean; followup: LeadFollowup }>('update-followup', params);
}

export async function getLeadAccessLink(lead_id: string): Promise<ApiResult<{ link: string }>> {
  return callAdminApi<{ link: string }>('access-link', { lead_id });
}

export async function getAdminCampaignStats(
  period: '7d' | '30d' = '30d'
): Promise<ApiResult<CampaignStatsResult>> {
  return callAdminApi<CampaignStatsResult>('campaign-stats', { period });
}

// =========================================================================
// STAGE 8A ACTIONS: Introductions & Matching
// =========================================================================

export async function getMemberIntroductions(
  profile_id: string
): Promise<ApiResult<MemberIntroductionsResult>> {
  return callAdminApi<MemberIntroductionsResult>('member-introductions', { profile_id });
}

export async function getSuggestedCandidates(params: {
  profile_id: string;
  relax?: ('religion' | 'genotype' | 'location')[];
  page?: number;
  page_size?: number;
}): Promise<ApiResult<SuggestedCandidatesResult>> {
  return callAdminApi<SuggestedCandidatesResult>('suggest-candidates', params);
}

export async function introduceMember(params: {
  member_profile_id: string;
  candidate_profile_id: string;
  admin_note?: string;
}): Promise<ApiResult<{ ok: boolean; introduction: MemberIntroduction; entitlement: MemberEntitlement }>> {
  return callAdminApi<{ ok: boolean; introduction: MemberIntroduction; entitlement: MemberEntitlement }>(
    'introduce',
    params
  );
}

export async function withdrawIntroduction(
  id: string
): Promise<ApiResult<{ ok: boolean; entitlement: MemberEntitlement }>> {
  return callAdminApi<{ ok: boolean; entitlement: MemberEntitlement }>('withdraw-introduction', { id });
}

// =========================================================================
// STAGE 8B ACTIONS: Member Link, Responses Queue & Reports
// =========================================================================

export async function getMemberLink(profile_id: string): Promise<ApiResult<{ link: string }>> {
  return callAdminApi<{ link: string }>('member-link', { profile_id });
}

export async function listAdminResponses(params: {
  status?: 'pending' | 'all';
  page?: number;
  page_size?: number;
}): Promise<ApiResult<AdminResponsesResult>> {
  return callAdminApi<AdminResponsesResult>('list-responses', params);
}

export async function markAdminResponse(params: {
  introduction_id: string;
  desk_status: DeskStatus;
}): Promise<ApiResult<{ ok: boolean }>> {
  return callAdminApi<{ ok: boolean }>('mark-response', params);
}

export async function listAdminReports(params: {
  status?: 'open' | 'all';
  page?: number;
  page_size?: number;
}): Promise<ApiResult<AdminReportsResult>> {
  return callAdminApi<AdminReportsResult>('list-reports', params);
}

export async function resolveAdminReport(id: string): Promise<ApiResult<{ ok: boolean }>> {
  return callAdminApi<{ ok: boolean }>('resolve-report', { id });
}

// =========================================================================
// STAGE 8C ACTIONS: Mutual Matches & Contact Release
// =========================================================================

export async function listMutualMatches(params: {
  tab?: 'ready' | 'active' | 'closed' | 'all';
  page?: number;
  page_size?: number;
}): Promise<ApiResult<MutualMatchesResult>> {
  return callAdminApi<MutualMatchesResult>('mutual-matches', params);
}

export async function markContactSent(params: {
  pair_id: string;
  side: 'a' | 'b';
}): Promise<ApiResult<{ ok: boolean; status: MatchPairStatus; a_message_sent_at: string | null; b_message_sent_at: string | null }>> {
  return callAdminApi<{ ok: boolean; status: MatchPairStatus; a_message_sent_at: string | null; b_message_sent_at: string | null }>(
    'mark-contact-sent',
    params
  );
}

export async function updateMatch(params: {
  pair_id: string;
  status: MatchPairStatus;
  notes?: string;
}): Promise<ApiResult<{ ok: boolean; status: MatchPairStatus; notes: string | null }>> {
  return callAdminApi<{ ok: boolean; status: MatchPairStatus; notes: string | null }>(
    'update-match',
    params
  );
}

// =========================================================================
// STAGE 6C ACTIONS: Plans & Payments
// =========================================================================

export async function getAdminPlans(): Promise<ApiResult<AdminPlansResult>> {
  return callAdminApi<AdminPlansResult>('list-plans');
}

export async function updateAdminPlan(
  data: UpdatePlanInput
): Promise<ApiResult<{ ok: boolean; plan: AdminPlan }>> {
  return callAdminApi<{ ok: boolean; plan: AdminPlan }>('update-plan', data);
}

export async function createAdminPlan(
  data: CreatePlanInput
): Promise<ApiResult<{ ok: boolean; plan: AdminPlan }>> {
  return callAdminApi<{ ok: boolean; plan: AdminPlan }>('create-plan', data);
}

export async function reorderAdminPlans(
  orderedIds: string[]
): Promise<ApiResult<ReorderPlansResult>> {
  return callAdminApi<ReorderPlansResult>('reorder-plans', {
    ordered_ids: orderedIds,
  });
}

export async function getAdminPayments(params: {
  status?: PaymentFilterStatus;
  period?: PaymentFilterPeriod;
  search?: string;
  page?: number;
  page_size?: number;
}): Promise<ApiResult<AdminPaymentsResult>> {
  return callAdminApi<AdminPaymentsResult>('list-payments', params);
}

export async function getAdminPaymentsSummary(params?: {
  period?: '7d' | '30d' | 'all';
}): Promise<ApiResult<AdminPaymentsSummary>> {
  return callAdminApi<AdminPaymentsSummary>('payments-summary', params || {});
}

// =========================================================================
// STAGE 6D ACTIONS: Delete Tools
// =========================================================================

export async function getDeletePreview(lead_id: string): Promise<ApiResult<DeletePreviewResult>> {
  return callAdminApi<DeletePreviewResult>('delete-preview', { lead_id });
}

export async function resetProfile(
  profile_id: string,
  confirm: string = 'DELETE'
): Promise<ApiResult<ResetProfileResult>> {
  return callAdminApi<ResetProfileResult>('reset-profile', { profile_id, confirm });
}

export async function deletePerson(params: {
  lead_id: string;
  confirm: string;
  confirm_name?: string;
  include_paid?: boolean;
}): Promise<ApiResult<DeletePersonResult>> {
  return callAdminApi<DeletePersonResult>('delete-person', params);
}

export async function bulkDeletePeople(params: {
  lead_ids: string[];
  confirm: string;
  include_paid?: boolean;
}): Promise<ApiResult<BulkDeletePeopleResult>> {
  return callAdminApi<BulkDeletePeopleResult>('bulk-delete-people', params);
}



