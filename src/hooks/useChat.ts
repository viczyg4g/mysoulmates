import { useQuery } from '@tanstack/react-query';
import { fetchChatAccess, fetchChatUnread } from '../services/chat';

/** The nav badge. Cheap, and it reports whether the feature is on at all. */
export function useChatUnread() {
  return useQuery({
    queryKey: ['chat', 'unread'],
    queryFn: fetchChatUnread,
    staleTime: 20 * 1000,
    refetchInterval: 30 * 1000,
  });
}

export function useChatAccess() {
  return useQuery({
    queryKey: ['chat', 'access'],
    queryFn: fetchChatAccess,
    staleTime: 30 * 1000,
  });
}
