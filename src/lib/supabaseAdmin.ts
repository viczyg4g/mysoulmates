import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { supabaseUrl, supabaseAnonKey, supabaseConfigError } from './supabase';

export const supabaseAdminConfigError = supabaseConfigError;

export const supabaseAdmin: SupabaseClient | null = supabaseAdminConfigError
  ? null
  : createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storageKey: 'mysoulmates-admin-auth',
      },
    });
