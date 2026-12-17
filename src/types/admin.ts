/**
 * Admin data types for MySoulmates Admin Console.
 */

export type ProfileStatus = 'submitted' | 'approved' | 'needs_changes' | 'rejected';

export type FollowupStatus = 'new' | 'contacted' | 'replied' | 'not_interested' | 'converted';

export interface AdminUser {
  email: string;
  display_name: string;
}

export interface AdminOverview {
  leads_total: number;
  leads_paid: number;
  payments_paid: number;
  revenue_ngn: number;
  payments_needs_review: number;
  profiles_by_status: {
    submitted: number;
    approved: number;
    needs_changes: number;
    rejected: number;
  };
  last_7_days: {
    new_leads: number;
    new_paid: number;
    new_profiles: number;
  };
  // Stage 6B extended metrics
  unpaid_leads_7d: number;
  paid_pending_profile: number;
  conversion_30d: number;
  // Stage 8B extended metrics
  responses_pending?: number;
  reports_open?: number;
  // Stage 8C extended metrics
  mutual_ready?: number;
}

export interface ProfileListItem {
  id: string;
  full_name: string;
  age: number;
  gender: 'woman' | 'man';
  state_of_residence: string;
  genotype: string;
  religion: string;
  status: ProfileStatus;
  submitted_at: string;
  plan_name: string;
  photo_count: number;
}

export interface ProfileListResult {
  rows: ProfileListItem[];
  total: number;
  status_counts: {
    all: number;
    submitted: number;
    needs_changes: number;
    approved: number;
    rejected: number;
  };
  page: number;
  page_size: number;
}

export interface ProfileDetailResult {
  profile: {
    id: string;
    payment_id: string;
    lead_id: string;
    full_name: string;
    gender: 'woman' | 'man';
    age: number;
    state_of_origin: string;
    state_of_residence: string;
    country_of_residence: string;
    genotype: string;
    religion: string;
    denomination: string | null;
    education: string;
    occupation: string;
    bio: string;
    partner_preferences: {
      age_min: number;
      age_max: number;
      religion_pref: 'same' | 'any';
      genotype_compatibility_required: boolean;
      location_pref: string;
      notes?: string | null;
    };
    photo_paths: string[];
    consent_truthful: boolean;
    consent_sharing: boolean;
    status: ProfileStatus;
    admin_notes: string | null;
    submitted_at: string;
  };
  lead: {
    whatsapp: string;
    email: string | null;
    seeking_gender: string;
    quiz_answers: Record<string, any>;
    utm: Record<string, any> | null;
    created_at: string;
  } | null;
  payment: {
    plan_name: string;
    amount_ngn: number;
    paid_at: string | null;
  } | null;
  photo_urls: string[];
}

export interface LeadFollowup {
  lead_id: string;
  status: FollowupStatus;
  notes: string | null;
  contact_count: number;
  last_contacted_at: string | null;
  updated_at?: string;
}

export interface LeadListItem {
  id: string;
  full_name: string;
  whatsapp: string;
  seeking_gender: 'husband' | 'wife';
  created_at: string;
  status: 'lead' | 'paid' | 'profile_submitted';
  quiz_highlights: {
    timeline: string | null;
    hardest: string | null;
    readiness: string | null;
  };
  utm_source: string | null;
  utm_campaign: string | null;
  followup: {
    status: FollowupStatus;
    contact_count: number;
    last_contacted_at: string | null;
  };
  plan_name?: string;
  paid_at?: string | null;
}

export interface LeadListResult {
  rows: LeadListItem[];
  total: number;
  tab_counts: {
    unpaid: number;
    paid_pending_profile: number;
    all: number;
  };
  page: number;
  page_size: number;
}

export interface LeadDetailResult {
  lead: {
    id: string;
    created_at: string;
    seeking_gender: 'husband' | 'wife';
    quiz_answers: {
      age_range?: string;
      marital_status?: string;
      timeline?: string;
      tried?: string;
      hardest?: string;
      partner_priorities?: string[];
      readiness?: string;
      [key: string]: any;
    };
    full_name: string;
    whatsapp: string;
    email: string | null;
    consent: boolean;
    consented_at: string | null;
    utm: {
      utm_source?: string;
      utm_medium?: string;
      utm_campaign?: string;
      utm_term?: string;
      utm_content?: string;
      [key: string]: any;
    } | null;
    status: 'lead' | 'paid' | 'profile_submitted';
  };
  followup: LeadFollowup;
  payments: Array<{
    plan_name: string;
    amount_ngn: number;
    status: string;
    paid_at: string | null;
  }>;
  profile_submitted: boolean;
}

export interface CampaignStatItem {
  source: string;
  campaign: string;
  leads: number;
  paid: number;
  conversion_pct: number;
}

export interface CampaignStatsResult {
  period: '7d' | '30d';
  truncated: boolean;
  rows: CampaignStatItem[];
}

// =========================================================================
// STAGE 8A & 8B TYPES: Introductions & Matching
// =========================================================================

export type IntroductionStatus = 'shown' | 'interested' | 'declined' | 'withdrawn';
export type DeskStatus = 'pending' | 'forwarded' | 'dismissed';

export interface MemberEntitlement {
  plan_name: string;
  limit: number | null;
  used: number;
  remaining: number | null;
  weekly_cap: number | null;
  used_this_week: number;
  remaining_this_week: number | null;
  next_available_at: string | null;
  is_active: boolean;
  expires_at: string | null;
  blocked_reason: 'not_approved' | 'membership_expired' | 'limit_reached' | 'weekly_cap_reached' | null;
}

export interface MemberIntroduction {
  id: string;
  candidate_profile_id: string;
  candidate_name: string;
  candidate_age: number;
  status: IntroductionStatus;
  counts_toward_limit: boolean;
  admin_note: string | null;
  shown_at: string;
  responded_at: string | null;
  seen_at?: string | null;
  desk_status?: DeskStatus;
}

export interface MemberIntroductionsResult {
  entitlement: MemberEntitlement;
  introductions: MemberIntroduction[];
}

export interface CandidateCompat {
  age_ok: boolean;
  religion_ok: boolean;
  genotype_ok: boolean;
  location_ok: boolean;
}

export interface SuggestedCandidate {
  id: string;
  full_name: string;
  age: number;
  state_of_residence: string;
  country_of_residence: string;
  genotype: string;
  religion: string;
  denomination: string | null;
  education: string;
  occupation: string;
  bio: string;
  first_photo_url: string | null;
  score: number;
  compat: CandidateCompat;
  partner_preferences: {
    age_min: number;
    age_max: number;
    religion_pref: 'same' | 'any';
    genotype_compatibility_required: boolean;
    location_pref: string;
    notes?: string | null;
  };
  times_shown: number;
  submitted_at: string;
}

export interface SuggestedCandidatesResult {
  candidates: SuggestedCandidate[];
  total: number;
  page: number;
  page_size: number;
  entitlement?: MemberEntitlement;
}

// =========================================================================
// STAGE 8B TYPES: Admin Responses Queue & Reports
// =========================================================================

export interface AdminResponseItem {
  id: string;
  responded_at: string;
  desk_status: DeskStatus;
  admin_note: string | null;
  member: {
    id: string;
    full_name: string;
    age: number;
    gender: string;
  };
  candidate: {
    id: string;
    full_name: string;
    age: number;
    gender: string;
  };
  reverse: {
    exists: boolean;
    status: string | null;
  };
  mutual: boolean;
}

export interface AdminResponsesResult {
  rows: AdminResponseItem[];
  counts: {
    pending: number;
    all: number;
  };
  page: number;
  page_size: number;
}

export type ReportReason =
  | 'fake_profile'
  | 'inappropriate'
  | 'already_married'
  | 'asked_for_money'
  | 'other';

export interface AdminReportItem {
  id: string;
  reason: ReportReason;
  details: string | null;
  status: 'open' | 'reviewed';
  created_at: string;
  reporter: {
    id: string;
    full_name: string;
  };
  reported: {
    id: string;
    full_name: string;
  };
  introduction_id: string;
}

export interface AdminReportsResult {
  rows: AdminReportItem[];
  counts: {
    open: number;
    all: number;
  };
  page: number;
  page_size: number;
}

// =========================================================================
// STAGE 8C TYPES: Mutual Matches & Contact Release
// =========================================================================

export type MatchPairStatus =
  | 'ready'
  | 'released'
  | 'talking'
  | 'met'
  | 'not_continuing'
  | 'engaged_married';

export interface MatchPerson {
  profile_id: string;
  first_name: string;
  full_name: string;
  age: number;
  gender: string;
  state_of_residence: string;
  whatsapp: string;
  plan_name: string;
}

export interface MatchPairRow {
  id: string;
  status: MatchPairStatus;
  released_at: string | null;
  released_by: string | null;
  notes: string | null;
  a_message_sent_at: string | null;
  b_message_sent_at: string | null;
  open_reports: number;
  people: [MatchPerson, MatchPerson];
}

export interface MutualMatchesResult {
  rows: MatchPairRow[];
  counts: {
    ready: number;
    active: number;
    closed: number;
    all: number;
  };
  page: number;
  page_size: number;
}

// =========================================================================
// STAGE 6C TYPES: Plans Editor & Payments
// =========================================================================

export interface AdminPlan {
  id: string;
  slug: string;
  name: string;
  tagline: string | null;
  badge: string | null;
  headline: string;
  price_ngn: number;
  features: string[];
  fine_print: string | null;
  duration_days: number | null;
  match_limit: number | null;
  weekly_intro_cap: number | null;
  /** 1-hour Boosts included with the plan (stored on the plan row). */
  free_boosts: number;
  sort_order: number;
  is_featured: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
  paid_count: number;
  active_members: number;
}

export interface AdminPlansResult {
  ok: boolean;
  plans: AdminPlan[];
}

export interface ReorderPlansResult {
  ok: boolean;
}

export interface UpdatePlanInput {
  id: string;
  expected_updated_at: string;
  name: string;
  tagline: string | null;
  badge: string | null;
  headline: string;
  price_ngn: number;
  features: string[];
  fine_print: string | null;
  duration_days: number | null;
  match_limit: number | null;
  weekly_intro_cap: number | null;
  sort_order: number;
  is_featured: boolean;
  is_active: boolean;
}

export interface CreatePlanInput {
  name: string;
  tagline: string | null;
  badge: string | null;
  headline: string;
  price_ngn: number;
  features: string[];
  fine_print: string | null;
  duration_days: number | null;
  match_limit: number | null;
  weekly_intro_cap: number | null;
  sort_order: number;
  is_featured: boolean;
}

export type PaymentFilterStatus = 'all' | 'paid' | 'pending' | 'needs_review' | 'failed' | 'expired';
export type PaymentFilterPeriod = 'today' | '7d' | '30d' | 'all';

export interface AdminPaymentRow {
  id: string;
  created_at: string;
  status: 'paid' | 'pending' | 'needs_review' | 'failed' | 'expired';
  plan_name: string;
  amount_ngn: number;
  paid_amount: number | null;
  paid_at: string | null;
  note: string | null;
  bachs_checkout_id: string | null;
  bachs_charge_id: string | null;
  lead: {
    id: string;
    full_name: string;
    whatsapp: string;
  } | null;
}

export interface AdminPaymentsResult {
  ok: boolean;
  rows: AdminPaymentRow[];
  counts: {
    all: number;
    paid: number;
    pending: number;
    needs_review: number;
    failed: number;
    expired: number;
  };
  total: number;
  page: number;
  page_size: number;
}

export interface PlanRevenueStat {
  plan_name: string;
  paid_count: number;
  revenue_ngn: number;
}

export interface AdminPaymentsSummary {
  ok: boolean;
  paid_count: number;
  revenue_ngn: number;
  needs_review_count: number;
  pending_count: number;
  by_plan: PlanRevenueStat[];
  truncated: boolean;
}

// =========================================================================
// STAGE 9 TYPES: Member access, broadcast messages
// =========================================================================

export interface MemberManualGrant {
  plan_id: string;
  plan_name: string | null;
  granted_at: string;
  expires_at: string | null;
  revoked_at: string | null;
  granted_by: string | null;
  note: string | null;
  active: boolean;
}

export interface MemberAccessResult {
  has_account: boolean;
  email: string | null;
  manual: MemberManualGrant | null;
}

export interface AdminAnnouncement {
  id: string;
  title: string;
  body: string;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  deactivated_at: string | null;
}

export interface AdminAnnouncementsResult {
  ok: boolean;
  rows: AdminAnnouncement[];
}

export interface EmailBroadcast {
  id: string;
  subject: string;
  body: string;
  audience: string;
  recipients: number;
  sent_count: number;
  failed_count: number;
  status: 'sending' | 'sent' | 'partial' | 'failed';
  error: string | null;
  created_by: string | null;
  created_at: string;
  finished_at: string | null;
}

/** Who an email broadcast goes to: the whole list or one segment. */
export type EmailBroadcastSegment =
  | 'all'
  | 'men'
  | 'women'
  | 'paid'
  | 'unpaid'
  | 'men_paid'
  | 'men_unpaid'
  | 'women_paid'
  | 'women_unpaid';

export interface EmailBroadcastAudienceResult {
  ok: boolean;
  count: number;
  skipped_test: number;
  segment?: EmailBroadcastSegment;
}

export interface EmailBroadcastHistoryResult {
  ok: boolean;
  rows: EmailBroadcast[];
}

export interface EmailBroadcastSendResult {
  ok: boolean;
  recipients: number;
  sent: number;
  failed: number;
  skipped_test: number;
  status: string;
  broadcast: EmailBroadcast | null;
}

export interface SetMemberPasswordResult {
  ok: boolean;
  password: string;
  generated: boolean;
}

// =========================================================================
// STAGE 6D TYPES: Delete Tools
// =========================================================================

export interface DeletePreviewCounts {
  profiles: number;
  photos: number;
  payments: number;
  introductions: number;
  reports: number;
  match_pairs: number;
  followups: number;
}

export interface DeletePreviewResult {
  ok: boolean;
  first_name: string;
  counts: DeletePreviewCounts;
  has_paid_payment: boolean;
  in_released_pair: boolean;
}

export interface ResetProfileResult {
  ok: boolean;
  status: 'lead' | 'paid';
}

export interface DeletePersonResult {
  ok: boolean;
  deleted: {
    profiles: number;
    photos: number;
    payments: number;
    introductions: number;
    reports: number;
    match_pairs: number;
    followups: number;
    lead: number;
  };
}

export interface BulkDeletePeopleResult {
  ok: boolean;
  deleted_count: number;
  skipped_paid_count: number;
  error_count: number;
  results: Array<{
    lead_id: string;
    status: 'deleted' | 'skipped_paid' | 'error';
    error?: string;
  }>;
}



