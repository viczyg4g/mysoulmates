/**
 * The Likes count for the bottom-nav bubble.
 *
 * One cheap count per member, shared through the query cache so opening Likes
 * never fires a second request. The count also refreshes when the app returns
 * to the foreground, which is the app's answer to a realtime subscription.
 */

import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useMemberIdentity } from './useMemberData';
import { fetchLikesOverview, type LikesOverview } from '../services/likes';

export const likesKeys = {
  overview: ['likes', 'overview'] as const,
  page: ['likes', 'page'] as const,
};

export function useLikesOverview() {
  const identity = useMemberIdentity();
  const userId = identity.userId;

  const query = useQuery<LikesOverview>({
    queryKey: likesKeys.overview,
    queryFn: fetchLikesOverview,
    enabled: Boolean(userId),
    staleTime: 45 * 1000,
    refetchOnMount: false,
  });

  useEffect(() => {
    if (!userId) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') void query.refetch();
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [userId, query.refetch]);

  return query;
}
