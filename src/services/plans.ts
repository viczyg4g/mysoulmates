/**
 * Plans Service (Database-Driven)
 * Fetches active membership plans from Supabase public.plans.
 * No hardcoded fallback prices or plans.
 */

import { supabase, supabaseConfigError } from '../lib/supabase';
import { Plan } from '../types';

let memoryCachedPlans: Plan[] | null = null;

export function clearPlansCache(): void {
  memoryCachedPlans = null;
}

export async function fetchPlans(): Promise<{
  data: Plan[];
  error: string | null;
}> {
  // Return memory cached plans for the session if already fetched
  if (memoryCachedPlans && memoryCachedPlans.length > 0) {
    return { data: memoryCachedPlans, error: null };
  }

  if (supabaseConfigError || !supabase) {
    return {
      data: [],
      error: supabaseConfigError || 'Database connection is not configured.'
    };
  }

  try {
    const { data, error } = await supabase
      .from('plans')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', { ascending: true });

    if (error) {
      console.error('Error fetching plans from Supabase:', error);
      return {
        data: [],
        error: 'Unable to load membership plans at this moment. Please check your internet connection.'
      };
    }

    if (!data || !Array.isArray(data)) {
      return { data: [], error: null };
    }

    // Validate each row strictly; skip and log any malformed rows
    const validatedPlans: Plan[] = [];

    for (const row of data) {
      if (!row || typeof row !== 'object') {
        console.warn('[Plans Service] Skipping non-object row:', row);
        continue;
      }

      if (!row.id || typeof row.id !== 'string') {
        console.warn('[Plans Service] Skipping row missing valid id:', row);
        continue;
      }

      if (!row.name || typeof row.name !== 'string') {
        console.warn('[Plans Service] Skipping row missing valid name:', row);
        continue;
      }

      const parsedPrice = Number(row.price_ngn);
      if (isNaN(parsedPrice) || parsedPrice < 0) {
        console.warn('[Plans Service] Skipping row with invalid price_ngn:', row);
        continue;
      }

      // Features must be an array of strings
      if (
        !row.features ||
        !Array.isArray(row.features) ||
        !row.features.every((f: any) => typeof f === 'string')
      ) {
        console.warn('[Plans Service] Skipping row with invalid features array:', row);
        continue;
      }

      validatedPlans.push({
        id: row.id,
        slug: String(row.slug || ''),
        name: String(row.name),
        tagline: row.tagline ? String(row.tagline) : null,
        badge: row.badge ? String(row.badge) : null,
        headline: String(row.headline || ''),
        price_ngn: parsedPrice,
        features: row.features as string[],
        fine_print: row.fine_print ? String(row.fine_print) : null,
        duration_days:
          row.duration_days !== null && row.duration_days !== undefined
            ? Number(row.duration_days)
            : null,
        match_limit:
          row.match_limit !== null && row.match_limit !== undefined
            ? Number(row.match_limit)
            : null,
        sort_order: Number(row.sort_order ?? 0),
        is_featured: Boolean(row.is_featured),
        is_active: Boolean(row.is_active),
        is_paid: row.is_paid ?? parsedPrice > 0,
        badge_color: row.badge_color ? String(row.badge_color) : null,
        badge_check_color: row.badge_check_color ? String(row.badge_check_color) : null,
        badge_name: row.badge_name ? String(row.badge_name) : null,
        created_at: row.created_at ? String(row.created_at) : undefined
      });
    }

    // Cache valid plans in memory
    memoryCachedPlans = validatedPlans;
    return { data: validatedPlans, error: null };
  } catch (err: any) {
    console.error('Unexpected error fetching plans:', err);
    return {
      data: [],
      error: 'Network error loading plans. Please tap retry.'
    };
  }
}
