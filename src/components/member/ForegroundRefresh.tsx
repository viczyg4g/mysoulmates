import { useEffect } from 'react';
import { queryClient } from '../../lib/queryClient';

/**
 * Data freshness when the app comes back to the foreground.
 *
 * A member who returns to the app after a while should see a new interest, a
 * new notification or an activated plan without doing anything — but the
 * Discover list is deliberately left alone, so the grid never jumps under a
 * thumb that was already on a card.
 */
export const ForegroundRefresh: React.FC = () => {
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      void queryClient.refetchQueries({ queryKey: ['me'], type: 'active' }).catch(() => undefined);
      void queryClient
        .refetchQueries({ queryKey: ['notifications'], type: 'active' })
        .catch(() => undefined);
      void queryClient.refetchQueries({ queryKey: ['session'], type: 'active' }).catch(() => undefined);
    };

    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  return null;
};
