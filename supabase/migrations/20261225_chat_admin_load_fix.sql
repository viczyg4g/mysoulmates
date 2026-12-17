-- ============================================================================
-- Fix: Admin "Chat controls" panel failed to load.
--
-- Root cause on the client: the panel called the admin RPCs through the member
-- Supabase client, which carries no admin session, so PostgREST rejected the
-- call with "permission denied for function admin_chat_settings" (401). The
-- client now uses the admin client (see src/services/chat.ts). This migration
-- makes the server side self-healing too: admin_chat_settings (and chat_settings)
-- ensure every knob row exists with its default before reading, so a missing
-- row can never make the panel throw. It also seeds the chat_notifications key.
-- ============================================================================

-- Seed any missing knob rows with their defaults (idempotent).
insert into public.app_settings (key, value) values ('chat_enabled', 'false') on conflict (key) do nothing;
insert into public.app_settings (key, value) values ('chat_follow_plan', 'true') on conflict (key) do nothing;
insert into public.app_settings (key, value) values ('chat_free_days_men', '3') on conflict (key) do nothing;
insert into public.app_settings (key, value) values ('chat_free_days_women', '1') on conflict (key) do nothing;
insert into public.app_settings (key, value) values ('chat_show_online', 'false') on conflict (key) do nothing;
insert into public.app_settings (key, value) values ('chat_media_enabled', 'false') on conflict (key) do nothing;
insert into public.app_settings (key, value) values ('chat_whatsapp_paid', 'true') on conflict (key) do nothing;
insert into public.app_settings (key, value) values ('chat_notifications', 'true') on conflict (key) do nothing;

-- Self-healing read: create any missing knob with its default, then read.
create or replace function public.chat_settings()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_enabled text;
  v_follow text;
  v_men text;
  v_women text;
  v_online text;
  v_media text;
  v_wa text;
begin
  insert into public.app_settings (key, value) values ('chat_enabled', 'false') on conflict (key) do nothing;
  insert into public.app_settings (key, value) values ('chat_follow_plan', 'true') on conflict (key) do nothing;
  insert into public.app_settings (key, value) values ('chat_free_days_men', '3') on conflict (key) do nothing;
  insert into public.app_settings (key, value) values ('chat_free_days_women', '1') on conflict (key) do nothing;
  insert into public.app_settings (key, value) values ('chat_show_online', 'false') on conflict (key) do nothing;
  insert into public.app_settings (key, value) values ('chat_media_enabled', 'false') on conflict (key) do nothing;
  insert into public.app_settings (key, value) values ('chat_whatsapp_paid', 'true') on conflict (key) do nothing;
  insert into public.app_settings (key, value) values ('chat_notifications', 'true') on conflict (key) do nothing;

  select value into v_enabled from public.app_settings where key = 'chat_enabled';
  select value into v_follow from public.app_settings where key = 'chat_follow_plan';
  select value into v_men from public.app_settings where key = 'chat_free_days_men';
  select value into v_women from public.app_settings where key = 'chat_free_days_women';
  select value into v_online from public.app_settings where key = 'chat_show_online';
  select value into v_media from public.app_settings where key = 'chat_media_enabled';
  select value into v_wa from public.app_settings where key = 'chat_whatsapp_paid';

  return jsonb_build_object(
    'enabled', coalesce(v_enabled, 'false') = 'true',
    'follow_plan', coalesce(v_follow, 'true') = 'true',
    'free_days_men', coalesce(nullif(v_men, '')::integer, 3),
    'free_days_women', coalesce(nullif(v_women, '')::integer, 1),
    'show_online', coalesce(v_online, 'false') = 'true',
    'media_enabled', coalesce(v_media, 'false') = 'true',
    'whatsapp_paid', coalesce(v_wa, 'true') = 'true'
  );
end;
$$;

revoke all on function public.chat_settings() from public, anon;
grant execute on function public.chat_settings() to authenticated;

-- admin_chat_settings: assert admin, self-heal, then read.
create or replace function public.admin_chat_settings()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  -- self-heal missing rows
  perform public.chat_settings();
  return public.chat_settings();
end;
$$;

revoke all on function public.admin_chat_settings() from public, anon;
grant execute on function public.admin_chat_settings() to authenticated;

notify pgrst, 'reload schema';