/**
 * One React Query client for the whole site.
 *
 * The member area used to refetch the profile, plan, connections and feed on
 * every mount, so returning to a page always started from a spinner. Every
 * screen now reads from this cache: data paints immediately, and a background
 * revalidation only happens once it is older than `staleTime`.
 */

import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Lists and profiles stay fresh for five minutes; the connection count
      // and notifications are shorter-lived and override this per query.
      staleTime: 5 * 60 * 1000,
      gcTime: 30 * 60 * 1000,
      // Members keep the tab open for a long time; refocusing a tab must not
      // produce a visible reload. Staleness is handled on navigation instead.
      refetchOnWindowFocus: false,
      retry: 1,
      retryDelay: 700,
    },
  },
});

/** Query keys, in one place so an invalidation can never miss a consumer. */
export const memberKeys = {
  session: ['session'] as const,
  profile: (userId: string) => ['me', 'profile', userId] as const,
  plan: (userId: string) => ['me', 'plan', userId] as const,
  /** Connections used/left, kept in step with the plan row. */
  connections: (userId: string) => ['me', 'connections', userId] as const,
  photo: (userId: string, path: string) => ['me', 'photo', userId, path] as const,
  discover: (state: string, verifiedOnly?: boolean) => ['discover', state, verifiedOnly ? 'verified' : 'all'] as const,
  search: (signature: string) => ['discover', 'search', signature] as const,
  match: (signature: string) => ['discover', 'match', signature] as const,
  mate: (profileId: string) => ['mate', profileId] as const,
  /** The tile data for a profile, kept apart so it can be shown while the
   *  full profile loads. Never triggers a connection. */
  mateCard: (profileId: string) => ['mateCard', profileId] as const,
  interests: ['interests'] as const,
  /** Who viewed your profile — the list the bell's grouped row opens. */
  profileViews: ['me', 'profileViews'] as const,
  notifications: (userId: string) => ['notifications', userId] as const,
  plans: ['plans'] as const,
};
