import React from 'react';
import { Navigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useMemberIdentity } from '../../hooks/useMemberData';
import { fetchMemberAccess } from '../../services/access';

/**
 * The client half of the wall.
 *
 * A member whose `account_status` is `awaiting_payment` or `expired` is sent to
 * `/plans` before the page they asked for renders. Free and active members —
 * and anybody whose state could not be read — pass straight through, so a failed
 * check can never lock a paying member out on its own.
 */
export const MemberAccessGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const identity = useMemberIdentity();
  const userId = identity.userId;

  const accessQuery = useQuery({
    queryKey: ['member', 'access', userId ?? 'anonymous'],
    queryFn: fetchMemberAccess,
    enabled: Boolean(userId),
    staleTime: 60 * 1000,
    retry: 0,
  });

  if (identity.loading) return <>{children}</>;
  if (!userId) return <Navigate to="/login" replace />;
  // No profile yet: the member belongs on the profile form, never on the
  // paywall. This reads the profile directly, so it does not wait for the wall.
  if (identity.needsProfileSetup) return <Navigate to="/profile-setup" replace />;
  if (accessQuery.isPending || !accessQuery.data) return <>{children}</>;
  if (!accessQuery.data.allowed) {
    // A member without a profile belongs on the profile form. /plans is the
    // paywall for a finished profile, so it must never be their landing page.
    const to = accessQuery.data.status === 'no_profile' ? '/profile-setup' : '/plans';
    return <Navigate to={to} replace />;
  }

  return <>{children}</>;
};
