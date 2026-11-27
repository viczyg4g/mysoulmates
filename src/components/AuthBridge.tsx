/**
 * Keeps the session in the React Query cache and clears member data on logout.
 *
 * Mounted once at the app root. It never refetches the profile or plan — it
 * only mirrors Supabase's auth events into the cache, so a token refresh costs
 * nothing and a logout cannot leave another member's pages behind in memory.
 */

import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabaseMember } from '../lib/supabaseMember';
import { memberKeys } from '../lib/queryClient';
import { clearMemberCaches } from '../hooks/useMemberData';

export const AuthBridge: React.FC = () => {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!supabaseMember) return;

    let active = true;

    // The cached session is only a hint; this confirms or corrects it.
    void supabaseMember.auth.getSession().then(({ data }) => {
      if (!active) return;
      queryClient.setQueryData(memberKeys.session, data.session ?? null);
    });

    const { data } = supabaseMember.auth.onAuthStateChange((event, session) => {
      if (!active) return;

      const previous = queryClient.getQueryData<{ user?: { id?: string } } | null>(
        memberKeys.session
      );
      const previousUserId = previous?.user?.id ?? null;

      if (event === 'SIGNED_OUT' || (!session && previousUserId)) {
        // Nothing private may survive a logout — not in the query cache, not in
        // sessionStorage, so BACK cannot reveal the previous member's pages.
        clearMemberCaches();
        queryClient.setQueryData(memberKeys.session, null);
        return;
      }

      if (session && previousUserId && session.user.id !== previousUserId) {
        // A different member signed in on this tab.
        clearMemberCaches();
      }

      queryClient.setQueryData(memberKeys.session, session ?? null);
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [queryClient]);

  return null;
};
