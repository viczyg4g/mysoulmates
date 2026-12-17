/**
 * The signed-in member, loaded once for the whole app.
 *
 * Before this, the header, the dashboard, the profile page, Interests and
 * Plans each read the session, the profile and the plan independently on every
 * mount. That is what produced "Your account · Member" flashes and the three
 * "Checking…" messages. Everything now comes from one set of queries that live
 * in the React Query cache for the life of the session, with a sessionStorage
 * snapshot so a hard refresh paints the real name and plan immediately.
 */

import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabaseMember } from '../lib/supabaseMember';
import { memberKeys } from '../lib/queryClient';
import { queryClient } from '../lib/queryClient';
import {
  clearSnapshot,
  readPersistedSession,
  readSnapshot,
  writeSnapshot,
} from '../lib/memberSnapshot';
import {
  FREE_CONNECTIONS,
  fetchMembershipStatus,
  fetchMyProfile,
  signedPhotoUrl,
  type MemberProfile,
  type MembershipStatus,
} from '../services/memberProfile';
import type { Session } from '@supabase/supabase-js';

/** Storage the member area owns; logout clears all of it. */
const MEMBER_STORAGE_KEYS = [
  'mysoulmates-member-snapshot-v2',
  'mysoulmates-identity-v1',
  'mysoulmates-photo-urls-v1',
  'mysoulmates:scroll-positions-v1',
];

export function clearMemberCaches(): void {
  queryClient.clear();
  clearSnapshot();
  try {
    for (const key of MEMBER_STORAGE_KEYS) sessionStorage.removeItem(key);
  } catch {
    /* storage disabled */
  }
}

export const PROFILE_MISSING = 'profile_missing';

export interface MemberIdentity {
  /** True only while nothing at all is known about the member yet. */
  loading: boolean;
  userId: string | null;
  email: string | null;
  session: Session | null;
  profile: MemberProfile | undefined;
  photoUrl: string | null;
  plan: MembershipStatus | undefined;
  /** Ready-to-print plan label, or null while it is still unknown. */
  planLabel: string | null;
  /** Name for the header: real name, cached name, else null (skeleton). */
  name: string | null;
  needsProfileSetup: boolean;
  error: string | null;
  refresh: () => void;
}

/**
 * The session query. Seeded from localStorage so the first render already
 * knows who the member is, then kept in step by `AuthBridge`.
 */
export function useSessionQuery() {
  return useQuery({
    queryKey: memberKeys.session,
    queryFn: async () => {
      if (!supabaseMember) return null;
      const { data } = await supabaseMember.auth.getSession();
      return data.session ?? null;
    },
    initialData: readPersistedSession() ?? undefined,
    staleTime: 60 * 1000,
    gcTime: 30 * 60 * 1000,
  });
}

export function useMemberIdentity(): MemberIdentity {
  const sessionQuery = useSessionQuery();
  const session = sessionQuery.data ?? null;
  const userId = session?.user?.id ?? null;
  const snapshot = userId ? readSnapshot(userId) : null;

  const profileQuery = useQuery({
    queryKey: memberKeys.profile(userId ?? 'anonymous'),
    queryFn: async () => {
      const { profile: mine, error } = await fetchMyProfile(userId!);
      if (error) throw new Error(error);
      if (!mine) throw new Error(PROFILE_MISSING);
      return mine;
    },
    enabled: Boolean(userId),
    // Last session's profile paints at once; the query still revalidates.
    placeholderData: snapshot?.profile,
    retry: 0,
  });

  const planQuery = useQuery({
    queryKey: memberKeys.plan(userId ?? 'anonymous'),
    queryFn: async () => {
      const status = await fetchMembershipStatus();
      if (status.error) throw new Error(status.error);
      return status;
    },
    enabled: Boolean(userId),
    placeholderData: snapshot?.plan ?? undefined,
    staleTime: 60 * 1000,
    retry: 0,
  });

  const profile = profileQuery.data;
  const plan = planQuery.data;
  const photoPath = profile?.photo_paths?.[0] ?? null;

  const photoQuery = useQuery({
    queryKey: memberKeys.photo(userId ?? 'anonymous', photoPath ?? 'none'),
    queryFn: async () => (await signedPhotoUrl(photoPath)) ?? null,
    enabled: Boolean(userId && photoPath),
    // Signed URLs live for an hour; the URL cache in memberProfile reuses them.
    staleTime: 50 * 60 * 1000,
    placeholderData: snapshot?.photoUrl ?? undefined,
    retry: 0,
  });

  const photoUrl = photoQuery.data ?? snapshot?.photoUrl ?? null;

  // Keep the snapshot in step with every successful read, so the next cold
  // start (or an offline one) still shows the real identity.
  useEffect(() => {
    if (!userId || !profile || !plan) return;
    writeSnapshot({
      userId,
      profile,
      photoUrl: photoUrl ?? null,
      plan,
      savedAt: Date.now(),
    });
  }, [userId, profile, plan, photoUrl]);

  const planLabel = plan
    ? plan.active
      ? plan.planName || 'Subscribed'
      : plan.allowance >= 2147483647
        ? 'Free member · Unlimited connections'
        : `Free member · ${plan.allowance} connections`
    : null;

  const profileError = profileQuery.error as Error | null;
  const needsProfileSetup = profileError?.message === PROFILE_MISSING;
  const error =
    profileError && !needsProfileSetup
      ? 'Your account details could not load.'
      : planQuery.error
        ? 'Your plan could not be checked just now.'
        : null;

  return {
    loading: sessionQuery.isPending || Boolean(userId && profileQuery.isPending),
    userId,
    email: session?.user?.email ?? null,
    session,
    profile,
    photoUrl,
    plan,
    planLabel,
    name: profile?.full_name ?? snapshot?.profile?.full_name ?? null,
    needsProfileSetup,
    error,
    refresh: () => {
      void profileQuery.refetch();
      void planQuery.refetch();
    },
  };
}

/** Connections used, left and whether the plan is unlimited. */
export function useConnections(): {
  used: number;
  allowance: number;
  left: number;
  unlimited: boolean;
  known: boolean;
} {
  const { plan } = useMemberIdentity();
  if (!plan) return { used: 0, allowance: FREE_CONNECTIONS, left: FREE_CONNECTIONS, unlimited: false, known: false };
  // 2147483647 is the allowance a plan (or a gender setting) uses for unlimited.
  const unlimited = plan.allowance >= 2147483647;
  return {
    used: plan.used,
    allowance: plan.allowance,
    left: Math.max(plan.allowance - plan.used, 0),
    unlimited,
    known: true,
  };
}

/**
 * Writes the connection count a profile read just reported back into the plan
 * cache. Opening a new profile is the only action that changes it, so the
 * dashboard meter and the header stay correct without a refetch.
 */
export function useApplyConnectionUsage() {
  const queryClientRef = useQueryClient();
  return (userId: string | null, usage: {
    used?: number;
    allowance?: number;
    active?: boolean;
  }) => {
    if (!userId) return;
    const key = memberKeys.plan(userId);
    const current = queryClientRef.getQueryData<MembershipStatus>(key);
    if (!current) return;
    if (typeof usage.used !== 'number') return;
    if (current.used === usage.used && current.allowance === usage.allowance) return;
    queryClientRef.setQueryData<MembershipStatus>(key, {
      ...current,
      used: usage.used,
      allowance: usage.allowance ?? current.allowance,
      active: usage.active ?? current.active,
    });
    // Mark it stale as well: the next screen revalidates quietly, so the
    // number is right even if this write happened before a screen subscribed.
    void queryClientRef.invalidateQueries({ queryKey: key, refetchType: 'none' });
  };
}
