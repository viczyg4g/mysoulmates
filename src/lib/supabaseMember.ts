import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { supabaseUrl, supabaseAnonKey, supabaseConfigError } from './supabase';

export const supabaseMemberConfigError = supabaseConfigError;

export const supabaseMember: SupabaseClient | null = supabaseMemberConfigError
  ? null
  : createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storageKey: 'mysoulmates-member-auth',
      },
    });
