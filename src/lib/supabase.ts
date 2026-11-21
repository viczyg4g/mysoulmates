import { createClient, SupabaseClient } from '@supabase/supabase-js';

/**
 * Sanitizes the Supabase URL:
 * - Strips all whitespace and newlines
 * - Strips any trailing slashes
 * - Strips any mistakenly appended paths like /rest/v1 or /auth/v1 (Supabase JS library handles them automatically)
 * - Auto-corrects if a publishable key prefix was mistakenly passed as the domain name
 */
export function sanitizeSupabaseUrl(rawUrl: string | undefined, anonKey: string | undefined): string {
  if (!rawUrl) return '';
  let cleaned = rawUrl.replace(/\s+/g, '').trim();
  // Strip any accidental trailing slashes and /rest/v1 or /auth/v1 suffixes
  cleaned = cleaned.replace(/\/(rest|auth)\/v1\/?$/i, '');
  cleaned = cleaned.replace(/\/+$/, '');

  // If the URL mistakenly contains a publishable key (sb_publishable_...) instead of the project ref,
  // extract the real project ref from the JWT payload
  if (cleaned.includes('sb_publishable_') && anonKey) {
    try {
      const parts = anonKey.trim().split('.');
      if (parts.length === 3) {
        const payload = JSON.parse(
          typeof atob === 'function'
            ? atob(parts[1])
            : Buffer.from(parts[1], 'base64').toString('utf8')
        );
        if (payload?.ref) {
          cleaned = `https://${payload.ref}.supabase.co`;
        }
      }
    } catch {
      // ignore
    }
  }

  return cleaned;
}

const rawUrl = import.meta.env.VITE_SUPABASE_URL;
const rawAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabaseAnonKey = rawAnonKey?.trim() || '';
export const supabaseUrl = sanitizeSupabaseUrl(rawUrl, supabaseAnonKey);

export const supabaseConfigError: string | null = ((): string | null => {
  if (!supabaseUrl || supabaseUrl === '') {
    return 'Missing VITE_SUPABASE_URL in environment. Please add it to your .env file or AI Studio Secrets.';
  }
  if (!supabaseAnonKey || supabaseAnonKey === '') {
    return 'Missing VITE_SUPABASE_ANON_KEY in environment. Please add it to your .env file or AI Studio Secrets.';
  }
  return null;
})();

export const supabase: SupabaseClient | null = supabaseConfigError
  ? null
  : createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
