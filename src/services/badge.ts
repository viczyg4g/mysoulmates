import { supabaseMember } from '../lib/supabaseMember';

const db = supabaseMember as any;

export interface BadgeStatus {
  has_badge: boolean;
  plan_id: string | null;
  plan_name: string | null;
  badge_name: string | null;
  badge_color: string | null;
  badge_check_color: string | null;
  starts_at: string | null;
  ends_at: string | null;
  days_left: number | null;
  total_days: number | null;
  hidden_by_admin: boolean;
  has_paid_plan: boolean;
}

export const NO_BADGE: BadgeStatus = {
  has_badge: false,
  plan_id: null,
  plan_name: null,
  badge_name: null,
  badge_color: null,
  badge_check_color: null,
  starts_at: null,
  ends_at: null,
  days_left: null,
  total_days: null,
  hidden_by_admin: false,
  has_paid_plan: false,
};

export async function fetchBadgeStatus(userId?: string | null): Promise<BadgeStatus> {
  if (!db) return NO_BADGE;
  try {
    const { data, error } = await db.rpc('badge_status', userId ? { p_user_id: userId } : {});
    if (error || !data) return NO_BADGE;
    return { ...NO_BADGE, ...(data as any) };
  } catch {
    return NO_BADGE;
  }
}

export async function fetchBadgeName(): Promise<string> {
  if (!db) return 'Verified member';
  try {
    const { data, error } = await db.rpc('badge_name');
    if (error || !data) return 'Verified member';
    return String(data);
  } catch {
    return 'Verified member';
  }
}

/** Global nav/title label (BADGE_LABEL), default "Verified". */
export async function fetchBadgeLabel(): Promise<string> {
  if (!db) return 'Verified';
  try {
    const { data, error } = await db.rpc('badge_label');
    if (error || !data) return 'Verified';
    return String(data);
  } catch {
    return 'Verified';
  }
}

export interface BadgeColorInfo {
  profile_id: string;
  has_badge: boolean;
  plan_name: string | null;
  badge_name: string | null;
  badge_color: string | null;
  badge_check_color: string | null;
}

/** Colours for a page of profiles in one round trip. */
export async function fetchBadgeColors(profileIds: string[]): Promise<Record<string, BadgeColorInfo>> {
  if (!db || profileIds.length === 0) return {};
  try {
    const { data, error } = await db.rpc('member_badge_colors', { p_profile_ids: profileIds });
    if (error || !Array.isArray(data)) return {};
    const map: Record<string, BadgeColorInfo> = {};
    (data as BadgeColorInfo[]).forEach((row) => {
      map[row.profile_id] = row;
    });
    return map;
  } catch {
    return {};
  }
}

export interface AdminBadgeOverviewRow {
  profile_id: string;
  user_id: string | null;
  full_name: string;
  has_badge: boolean;
  plan_name: string | null;
  badge_name: string | null;
  badge_color: string | null;
  badge_check_color: string | null;
  ends_at: string | null;
  days_left: number | null;
  total_days: number | null;
  hidden_by_admin: boolean;
  has_paid_plan: boolean;
}

export async function adminBadgeOverview(profileIds?: string[]): Promise<AdminBadgeOverviewRow[]> {
  if (!db) return [];
  try {
    const { data, error } = await db.rpc('admin_badge_overview', {
      p_profile_ids: profileIds && profileIds.length ? profileIds : null,
    });
    if (error || !data) return [];
    return (data as AdminBadgeOverviewRow[]) || [];
  } catch {
    return [];
  }
}

export async function adminSetMemberBadgeHidden(userId: string, hidden: boolean): Promise<boolean> {
  if (!db) return false;
  try {
    const { data, error } = await db.rpc('admin_set_member_badge', {
      p_user_id: userId,
      p_hidden: hidden,
    });
    if (error) return false;
    return !!(data && (data as any).ok);
  } catch {
    return false;
  }
}

export async function adminSetMemberPlanEnd(
  userId: string,
  endsAt: string | null,
  clear = false
): Promise<boolean> {
  if (!db) return false;
  try {
    const { data, error } = await db.rpc('admin_set_member_plan_end', {
      p_user_id: userId,
      p_ends_at: endsAt,
      p_clear: clear,
    });
    if (error) return false;
    return !!(data && (data as any).ok);
  } catch {
    return false;
  }
}

export async function adminSetBadgeLabel(label: string): Promise<{ ok: boolean; badge_label?: string }> {
  if (!db) return { ok: false };
  try {
    const { data, error } = await db.rpc('admin_set_badge_label', { p_label: label });
    if (error) return { ok: false };
    return (data as any) || { ok: false };
  } catch {
    return { ok: false };
  }
}

export async function adminSetPlanBadge(
  planId: string,
  badgeName: string,
  badgeColor: string,
  badgeCheckColor: string
): Promise<{ ok: boolean; error?: string }> {
  if (!db) return { ok: false };
  try {
    const { data, error } = await db.rpc('admin_set_plan_badge', {
      p_plan_id: planId,
      p_badge_name: badgeName,
      p_badge_color: badgeColor,
      p_badge_check_color: badgeCheckColor,
    });
    if (error) return { ok: false, error: error.message };
    return (data as any) || { ok: false };
  } catch {
    return { ok: false };
  }
}

export async function adminSetBadgeName(name: string): Promise<{ ok: boolean; badge_name?: string }> {
  if (!db) return { ok: false };
  try {
    const { data, error } = await db.rpc('admin_set_badge_name', { p_name: name });
    if (error) return { ok: false };
    return (data as any) || { ok: false };
  } catch {
    return { ok: false };
  }
}
