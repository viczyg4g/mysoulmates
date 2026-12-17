-- ============================================================================
-- Feature 8 add-on: STRONG CHAT NOTIFICATIONS.
--
-- Reuses the existing Web Push / in-app notification pipeline:
--   INSERT into public.notifications  ->  DB webhook  ->  send-push edge fn.
-- This migration:
--   * adds 'chat_message' to the notification type allow-list;
--   * surfaces the chat_notifications knob in chat_settings() + admin;
--   * adds chat_thread_presence so a message never pushes while the recipient
--     already has that thread open;
--   * rewrites chat_send to insert (or group into) a notification for the
--     recipient, respecting the chat_notifications knob.
-- Additive only.
-- ============================================================================

-- 1. Allow the new notification type.
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications
  add constraint notifications_type_check
  check (type in (
    'new_interest',
    'interest_accepted',
    'intro_request_received',
    'intro_approved',
    'admin_new_intro_request',
    'boost_started',
    'boost_ended',
    'new_connection',
    'badge_active',
    'profile_view',
    'chat_message'
  ));

-- 2. Presence: which thread a member currently has open.
create table if not exists public.chat_thread_presence (
  user_id uuid primary key references auth.users (id) on delete cascade,
  thread_id uuid not null references public.chat_threads (id) on delete cascade,
  last_seen_at timestamptz not null default now()
);

alter table public.chat_thread_presence enable row level security;

drop policy if exists "members manage own chat presence" on public.chat_thread_presence;
create policy "members manage own chat presence"
  on public.chat_thread_presence
  for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.chat_thread_presence from anon;
grant select, insert, update, delete on public.chat_thread_presence to authenticated;

-- 3. Self-healing knobs + expose chat_notifications.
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
  select value into v_notif from public.app_settings where key = 'chat_notifications';

  return jsonb_build_object(
    'enabled', coalesce(v_enabled, 'false') = 'true',
    'follow_plan', coalesce(v_follow, 'true') = 'true',
    'free_days_men', coalesce(nullif(v_men, '')::integer, 3),
    'free_days_women', coalesce(nullif(v_women, '')::integer, 1),
    'show_online', coalesce(v_online, 'false') = 'true',
    'media_enabled', coalesce(v_media, 'false') = 'true',
    'whatsapp_paid', coalesce(v_wa, 'true') = 'true',
    'notifications', coalesce(v_notif, 'true') = 'true'
  );
end;
$$;

revoke all on function public.chat_settings() from public, anon;
grant execute on function public.chat_settings() to authenticated;

-- 4. Admin knob list: allow chat_notifications.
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
    'chat_notifications'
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

-- 5. Rewrite chat_send to notify the recipient.
create or replace function public.chat_send(p_thread_id uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_thread public.chat_threads;
  v_state jsonb;
  v_body text := nullif(trim(coalesce(p_body, '')), '');
  v_id uuid;
  v_created timestamptz;
  v_recipient_uid uuid;
  v_sender_profile_id uuid;
  v_sender_name text;
  v_notif_enabled boolean;
  v_thread_open boolean := false;
  v_recent_id uuid;
  v_unread_count integer := 0;
  v_preview text;
  v_url text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  v_state := public.chat_state();
  if not coalesce((v_state ->> 'enabled')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'feature_off');
  end if;
  if not coalesce((v_state ->> 'allowed')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'chat_locked', 'access', v_state);
  end if;

  if v_body is null then
    return jsonb_build_object('ok', false, 'error', 'empty');
  end if;
  if char_length(v_body) > 2000 then
    return jsonb_build_object('ok', false, 'error', 'too_long');
  end if;

  select * into v_thread from public.chat_threads where id = p_thread_id;
  if v_thread.id is null or (v_thread.user_a <> v_uid and v_thread.user_b <> v_uid) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  insert into public.chat_messages (thread_id, sender_id, body)
  values (v_thread.id, v_uid, v_body)
  returning id, created_at into v_id, v_created;

  -- Notify the recipient (never the sender).
  v_recipient_uid := case when v_thread.user_a = v_uid then v_thread.user_b else v_thread.user_a end;
  v_url := '/chat/' || v_thread.id::text;
  v_preview := left(v_body, 140);

  select id, full_name into v_sender_profile_id, v_sender_name
  from public.profiles where user_id = v_uid limit 1;

  v_notif_enabled := coalesce((public.chat_settings() ->> 'notifications')::boolean, true);

  if v_notif_enabled then
    select exists (
      select 1 from public.chat_thread_presence
      where user_id = v_recipient_uid
        and thread_id = v_thread.id
        and last_seen_at > now() - interval '20 seconds'
    ) into v_thread_open;

    if not v_thread_open then
      -- Group into an existing unread notification for this thread (if recent).
      select id into v_recent_id
      from public.notifications
      where user_id = v_recipient_uid
        and type = 'chat_message'
        and url = v_url
        and is_read = false
        and created_at > now() - interval '5 minutes'
      order by created_at desc
      limit 1;

      if v_recent_id is not null then
        select count(*) into v_unread_count
        from public.chat_messages m
        where m.thread_id = v_thread.id
          and m.sender_id = v_uid
          and m.read_at is null;

        if v_unread_count < 1 then v_unread_count := 1; end if;

        update public.notifications
        set title = '💬 ' || coalesce(v_sender_name, 'Someone') ||
                    ' sent you ' || v_unread_count || ' message' ||
                    case when v_unread_count = 1 then '' else 's' end,
            body = v_preview,
            created_at = now()
        where id = v_recent_id;
      else
        insert into public.notifications (user_id, type, title, body, actor_profile_id, url)
        values (
          v_recipient_uid,
          'chat_message',
          '💬 ' || coalesce(v_sender_name, 'Someone') || ' sent you a message',
          v_preview,
          v_sender_profile_id,
          v_url
        );
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'message', jsonb_build_object(
      'id', v_id,
      'body', v_body,
      'mine', true,
      'created_at', v_created,
      'read_at', null
    )
  );
end;
$$;

revoke all on function public.chat_send(uuid, text) from public, anon;
grant execute on function public.chat_send(uuid, text) to authenticated;

notify pgrst, 'reload schema';