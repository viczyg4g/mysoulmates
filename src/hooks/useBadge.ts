import { useQuery } from '@tanstack/react-query';
import {
  fetchBadgeStatus,
  fetchBadgeName,
  fetchBadgeLabel,
  fetchBadgeColors,
  NO_BADGE,
} from '../services/badge';

export function useBadgeStatus(userId: string | null | undefined) {
  return useQuery({
    queryKey: ['badge', 'status', userId ?? null],
    queryFn: () => fetchBadgeStatus(userId),
    enabled: !!userId,
    staleTime: 60 * 1000,
  });
}

export function useBadgeName() {
  return useQuery({
    queryKey: ['badge', 'name'],
    queryFn: fetchBadgeName,
    staleTime: 5 * 60 * 1000,
  });
}

export function useBadgeLabel() {
  return useQuery({
    queryKey: ['badge', 'label'],
    queryFn: fetchBadgeLabel,
    staleTime: 5 * 60 * 1000,
  });
}

/** One colour lookup for a whole page of profiles. */
export function useBadgeColors(profileIds: string[]) {
  const ids = [...profileIds].filter(Boolean).sort();
  return useQuery({
    queryKey: ['badge', 'colors', ids.join(',')],
    queryFn: () => fetchBadgeColors(ids),
    enabled: ids.length > 0,
    staleTime: 60 * 1000,
    placeholderData: {} as Record<string, never>,
  });
}

export { NO_BADGE };
