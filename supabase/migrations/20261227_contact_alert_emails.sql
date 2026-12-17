-- ============================================================================
-- Feature 8 add-on: EMAIL ALERTS on first contact (re-engagement).
--
-- Reuses the existing Resend integration (same sender as Broadcast and the
-- welcome email). This migration:
--   * adds the `chat_email_alerts` knob (default ON) to app_settings and to
--     chat_settings() / admin_set_chat_setting;
--   * adds `contact_alerts`, the once-per-pair ledger that guarantees a
--     recipient is emailed at most once per event type, and that lets a later
--     first message cancel a still-scheduled interest email.
-- Additive only.
-- ============================================================================

-- 1. The knob.
insert into public.app_settings (key, value) values ('chat_email_alerts', 'true')
on conflict (key) do nothing;

-- 2. Self-healing knobs + expose email_alerts.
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
  v_notif text;
  v_email text;
begin
  insert into public.app_settings (key, value) values ('chat_enabled', 'false') on conflict (key) do nothing;
  insert into public.app_settings (key, value) values ('chat_follow_plan', 'true') on conflict (key) do nothing;
  insert into public.app_settings (key, value) values ('chat_free_days_men', '3') on conflict (key) do nothing;
  insert into public.app_settings (key, value) values ('chat_free_days_women', '1') on conflict (key) do nothing;
  insert into public.app_settings (key, value) values ('chat_show_online', 'false') on conflict (key) do nothing;
  insert into public.app_settings (key, value) values ('chat_media_enabled', 'false') on conflict (key) do nothing;
  insert into public.app_settings (key, value) values ('chat_whatsapp_paid', 'true') on conflict (key) do nothing;
  insert into public.app_settings (key, value) values ('chat_notifications', 'true') on conflict (key) do nothing;
  insert into public.app_settings (key, value) values ('chat_email_alerts', 'true') on conflict (key) do nothing;

  select value into v_enabled from public.app_settings where key = 'chat_enabled';
  select value into v_follow from public.app_settings where key = 'chat_follow_plan';
  select value into v_men from public.app_settings where key = 'chat_free_days_men';
  select value into v_women from public.app_settings where key = 'chat_free_days_women';
  select value into v_online from public.app_settings where key = 'chat_show_online';
  select value into v_media from public.app_settings where key = 'chat_media_enabled';
  select value into v_wa from public.app_settings where key = 'chat_whatsapp_paid';
  select value into v_notif from public.app_settings where key = 'chat_notifications';
  select value into v_email from public.app_settings where key = 'chat_email_alerts';

  return jsonb_build_object(
    'enabled', coalesce(v_enabled, 'false') = 'true',
    'follow_plan', coalesce(v_follow, 'true') = 'true',
    'free_days_men', coalesce(nullif(v_men, '')::integer, 3),
    'free_days_women', coalesce(nullif(v_women, '')::integer, 1),
    'show_online', coalesce(v_online, 'false') = 'true',
    'media_enabled', coalesce(v_media, 'false') = 'true',
    'whatsapp_paid', coalesce(v_wa, 'true') = 'true',
    'notifications', coalesce(v_notif, 'true') = 'true',
    'email_alerts', coalesce(v_email, 'true') = 'true'
  );
end;
$$;

revoke all on function public.chat_settings() from public, anon;
grant execute on function public.chat_settings() to authenticated;

-- 3. Admin knob list: allow chat_email_alerts.
create or replace function public.admin_set_chat_setting(p_key text, p_value text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := lower(trim(coalesce(p_key, '')));
  v_value text := lower(trim(coalesce(p_value, '')));
  v_stored text;
begin
  perform public.assert_admin();

  if v_key not in (
    'chat_enabled',
    'chat_follow_plan',
    'chat_free_days_men',
    'chat_free_days_women',
    'chat_show_online',
    'chat_media_enabled',
    'chat_whatsapp_paid',
    'chat_notifications',
    'chat_email_alerts'
  ) then
    return jsonb_build_object('ok', false, 'error', 'unknown_key');
  end if;

  if v_key in ('chat_free_days_men', 'chat_free_days_women') then
    v_stored := greatest(0, least(365, coalesce(nullif(v_value, '')::integer, 0)))::text;
  else
    v_stored := case when v_value in ('true', 'on', '1', 'yes') then 'true' else 'false' end;
  end if;

  insert into public.app_settings (key, value, updated_at, updated_by)
  values (v_key, v_stored, now(), coalesce(auth.jwt() ->> 'email', 'admin'))
  on conflict (key) do update
  set value = excluded.value,
      updated_at = now(),
      updated_by = excluded.updated_by;

  return jsonb_build_object('ok', true, 'key', v_key, 'value', v_stored);
end;
$$;

revoke all on function public.admin_set_chat_setting(text, text) from public, anon;
grant execute on function public.admin_set_chat_setting(text, text) to authenticated;

-- 4. First-contact alert ledger.
create table if not exists public.contact_alerts (
  id uuid primary key default gen_random_uuid(),
  sender_profile_id uuid not null references public.profiles (id) on delete cascade,
  receiver_profile_id uuid not null references public.profiles (id) on delete cascade,
  alert_type text not null check (alert_type in ('interest', 'message')),
  status text not null default 'sent'
    check (status in ('scheduled', 'sent', 'cancelled')),
  resend_email_id text,
  scheduled_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  constraint contact_alerts_pair_type_unique unique (sender_profile_id, receiver_profile_id, alert_type)
);

create index if not exists contact_alerts_receiver_idx
  on public.contact_alerts (receiver_profile_id, created_at desc);

alter table public.contact_alerts enable row level security;

-- No client policies: only the service role (edge function) reads/writes this.
revoke all on public.contact_alerts from anon, authenticated;

notify pgrst, 'reload schema';