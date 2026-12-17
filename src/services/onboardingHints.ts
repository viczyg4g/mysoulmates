/**
 * The site-wide "onboarding hints" switch, plus the browser's local hint
 * memory. The switch is read once and cached; a failed read keeps the hints on
 * (they stop themselves locally after the first few visits anyway).
 */

import { useQuery } from '@tanstack/react-query';
import { supabaseMember } from '../lib/supabaseMember';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseMember as unknown as any;

export async function fetchOnboardingHintsEnabled(): Promise<boolean> {
  if (!db) return true;
  const { data, error } = await db.rpc('onboarding_hint_settings');
  if (error || !data) return true;
  const raw = data as { enabled?: boolean };
  return raw.enabled !== false;
}

export const onboardingHintKeys = {
  settings: ['onboarding-hints'] as const,
};

export function useOnboardingHintsEnabled(): { enabled: boolean; ready: boolean } {
  const query = useQuery({
    queryKey: onboardingHintKeys.settings,
    queryFn: fetchOnboardingHintsEnabled,
    staleTime: 5 * 60 * 1000,
    retry: 0,
  });
  return {
    enabled: query.data !== false,
    // The peek must not start before the switch is known, or a disabled hint
    // would play once on every cold load.
    ready: query.isSuccess || query.isError,
  };
}
