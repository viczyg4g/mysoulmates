/**
 * Admin Service
 * Handles communication with the admin-api Supabase Edge Function
 * using the authenticated admin's Supabase Auth JWT.
 */

import { supabaseAdmin } from '../lib/supabaseAdmin';
import { supabaseUrl, supabaseAnonKey } from '../lib/supabase';
import {
  AdminUser,
  EmailBroadcast,
  EmailBroadcastAudienceResult,
  EmailBroadcastHistoryResult,
  EmailBroadcastSendResult,
  EmailBroadcastSegment,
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
  BulkDeletePeopleResult,
  MemberAccessResult,
  AdminAnnouncementsResult,
  AdminAnnouncement,
  SetMemberPasswordResult
} from '../types/admin';

function getAdminFunctionUrl(slug: string = 'admin-api'): string {
  return `${supabaseUrl}/functions/v1/${slug}`;
}

function getAnonKey(): string {
  return supabaseAnonKey;
}

export interface ApiResult<T> {
  data: T | null;
  error: string | null;
  status: number;
}

export async function callAdminFunction<T>(
  slug: string,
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

  const url = getAdminFunctionUrl(slug);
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
    console.warn(`Network issue calling ${slug}:`, err);
    return { data: null, error: 'Network error. Please try again.', status: 0 };
  }
}

export async function callAdminApi<T>(
  action: string,
  params: Record<string, any> = {}
): Promise<ApiResult<T>> {
  return callAdminFunction<T>('admin-api', action, params);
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

/**
 * Calls a SECURITY DEFINER admin RPC with the admin's own Supabase session.
 * The function itself checks `is_admin()`; the browser is never trusted.
 */
export async function callAdminRpc<T>(
  fn: string,
  params: Record<string, unknown> = {}
): Promise<ApiResult<T>> {
  if (!supabaseAdmin) {
    return { data: null, error: 'Database client not initialized.', status: 500 };
  }

  const { data, error } = await supabaseAdmin.rpc(fn, params);
  if (error) {
    return { data: null, error: error.message, status: 400 };
  }
  return { data: data as T, error: null, status: 200 };
}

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

export interface AdminBoostPackage {
  id: string;
  label: string;
  duration_minutes: number;
  price_ngn: number;
  is_active: boolean;
  sort_order: number;
  badge_text: string | null;
}

export interface AdminBoostPaymentRow {
  id: string;
  member: string;
  package_label: string;
  duration_minutes: number;
  amount_naira: number;
  status: 'pending' | 'paid' | 'failed' | 'refunded';
  payment_ref: string | null;
  created_at: string;
  paid_at: string | null;
}

export interface AdminBoostPaymentsResult {
  ok: boolean;
  rows: AdminBoostPaymentRow[];
  paid_total: number;
  refunded_total: number;
}

export interface AdminActiveBoost {
  id: string;
  member: string;
  state_of_residence: string | null;
  source: 'paid' | 'free_plan' | 'admin';
  starts_at: string;
  ends_at: string;
  minutes_left: number;
}

export interface AdminBoostCredit {
  id: string;
  member: string;
  state_of_residence: string | null;
  minutes: number;
  source: 'plan' | 'admin' | 'promo';
  expires_at: string | null;
  created_at: string;
}

export interface AdminMemberHit {
  id: string;
  full_name: string;
  state_of_residence: string | null;
  free_boosts_available?: number;
}

export async function getAdminBoostPackages(): Promise<ApiResult<AdminBoostPackage[]>> {
  return callAdminRpc<AdminBoostPackage[]>('admin_boost_packages');
}

export async function saveAdminBoostPackage(input: {
  id?: string | null;
  label: string;
  duration_minutes: number;
  price_naira: number;
  is_active: boolean;
  sort_order: number;
  badge_text?: string | null;
}): Promise<ApiResult<{ ok: boolean; id?: string; error?: string }>> {
  return callAdminRpc('admin_save_boost_package', {
    p_id: input.id ?? null,
    p_label: input.label,
    p_duration_minutes: input.duration_minutes,
    p_price_naira: input.price_naira,
    p_is_active: input.is_active,
    p_sort_order: input.sort_order,
    p_badge_text: input.badge_text ?? null,
  });
}

export async function deleteAdminBoostPackage(
  id: string
): Promise<ApiResult<{ ok: boolean }>> {
  return callAdminRpc('admin_delete_boost_package', { p_id: id });
}

export async function getAdminBoostPayments(params: {
  from?: string | null;
  to?: string | null;
  search?: string;
}): Promise<ApiResult<AdminBoostPaymentsResult>> {
  return callAdminRpc('admin_boost_payments', {
    p_from: params.from ?? null,
    p_to: params.to ?? null,
    p_search: params.search?.trim() || null,
  });
}

export async function getAdminActiveBoosts(): Promise<ApiResult<AdminActiveBoost[]>> {
  return callAdminRpc<AdminActiveBoost[]>('admin_active_boosts');
}

export async function getAdminBoostCredits(): Promise<ApiResult<AdminBoostCredit[]>> {
  return callAdminRpc<AdminBoostCredit[]>('admin_boost_credits');
}

export async function endAdminBoost(id: string): Promise<ApiResult<{ ok: boolean }>> {
  return callAdminRpc('admin_end_boost', { p_boost_id: id });
}

export async function findAdminMember(search: string): Promise<ApiResult<AdminMemberHit[]>> {
  return callAdminRpc<AdminMemberHit[]>('admin_find_member', { p_search: search });
}

export async function grantAdminBoost(
  profileId: string,
  minutes: number
): Promise<ApiResult<{ ok: boolean; error?: string }>> {
  return callAdminRpc('admin_grant_boost', { p_profile_id: profileId, p_minutes: minutes });
}

export async function setAdminPlanFreeBoosts(
  planId: string,
  freeBoosts: number
): Promise<ApiResult<{ ok: boolean; error?: string }>> {
  return callAdminRpc('admin_set_plan_free_boosts', {
    p_plan_id: planId,
    p_free_boosts: freeBoosts,
  });
}

export async function getAdminPaymentsSummary(params?: {
  period?: '7d' | '30d' | 'all';
}): Promise<ApiResult<AdminPaymentsSummary>> {
  return callAdminApi<AdminPaymentsSummary>('payments-summary', params || {});
}

// =========================================================================
// STAGE 6D ACTIONS: Delete Tools
// =========================================================================

/**
 * What a delete would remove. `profile_id` is the reliable key: every member
 * has a profile, but imported and self-service members may have no lead.
 */
export async function getDeletePreview(params: {
  profile_id?: string;
  lead_id?: string;
}): Promise<ApiResult<DeletePreviewResult>> {
  return callAdminApi<DeletePreviewResult>('delete-preview', params);
}

export async function resetProfile(
  profile_id: string,
  confirm: string = 'DELETE'
): Promise<ApiResult<ResetProfileResult>> {
  return callAdminApi<ResetProfileResult>('reset-profile', { profile_id, confirm });
}

export async function deletePerson(params: {
  profile_id?: string;
  lead_id?: string;
  confirm: string;
  confirm_name?: string;
  include_paid?: boolean;
}): Promise<ApiResult<DeletePersonResult>> {
  return callAdminApi<DeletePersonResult>('delete-person', params);
}

export async function bulkDeletePeople(params: {
  profile_ids?: string[];
  lead_ids?: string[];
  confirm: string;
  include_paid?: boolean;
}): Promise<ApiResult<BulkDeletePeopleResult>> {
  return callAdminApi<BulkDeletePeopleResult>('bulk-delete-people', params);
}

// =========================================================================
// STAGE 9 ACTIONS: Member access, password resets, broadcast messages
// =========================================================================

export async function getMemberAccess(
  profile_id: string
): Promise<ApiResult<MemberAccessResult>> {
  return callAdminApi<MemberAccessResult>('member-access', { profile_id });
}

export async function grantMembership(params: {
  profile_id: string;
  plan_id: string;
  days?: number;
  note?: string;
}): Promise<ApiResult<{ ok: boolean; membership: { plan_name: string; expires_at: string | null } }>> {
  return callAdminApi<{ ok: boolean; membership: { plan_name: string; expires_at: string | null } }>(
    'grant-membership',
    params
  );
}

export async function revokeMembership(
  profile_id: string
): Promise<ApiResult<{ ok: boolean }>> {
  return callAdminApi<{ ok: boolean }>('revoke-membership', { profile_id });
}

export async function setMemberPassword(
  profile_id: string,
  new_password?: string
): Promise<ApiResult<SetMemberPasswordResult>> {
  return callAdminApi<SetMemberPasswordResult>('set-member-password', {
    profile_id,
    ...(new_password ? { new_password } : {}),
  });
}

export async function listAnnouncements(): Promise<ApiResult<AdminAnnouncementsResult>> {
  return callAdminApi<AdminAnnouncementsResult>('list-announcements');
}

export async function createAnnouncement(
  title: string,
  body: string
): Promise<ApiResult<{ ok: boolean; announcement: AdminAnnouncement }>> {
  return callAdminApi<{ ok: boolean; announcement: AdminAnnouncement }>('create-announcement', {
    title,
    body,
  });
}

export async function deactivateAnnouncement(
  id: string
): Promise<ApiResult<{ ok: boolean }>> {
  return callAdminApi<{ ok: boolean }>('deactivate-announcement', { id });
}

// =========================================================================
// EMAIL BROADCAST: the inbox channel, separate from the in-app message
// =========================================================================

export async function getEmailBroadcastAudience(
  segment: EmailBroadcastSegment = 'all'
): Promise<ApiResult<EmailBroadcastAudienceResult>> {
  return callAdminFunction<EmailBroadcastAudienceResult>('email-broadcast', 'audience', {
    segment,
  });
}

export async function sendEmailBroadcast(
  subject: string,
  body: string,
  segment: EmailBroadcastSegment = 'all'
): Promise<ApiResult<EmailBroadcastSendResult>> {
  return callAdminFunction<EmailBroadcastSendResult>('email-broadcast', 'send', {
    subject,
    body,
    segment,
  });
}

export async function listEmailBroadcasts(): Promise<
  ApiResult<EmailBroadcastHistoryResult>
> {
  return callAdminFunction<EmailBroadcastHistoryResult>('email-broadcast', 'history');
}

export type { EmailBroadcast };



