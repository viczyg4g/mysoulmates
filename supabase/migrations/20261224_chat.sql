-- ============================================================================
-- Feature 8: in-app text chat between two connected members.
--
-- Additive only. Nothing is dropped, no existing row is rewritten, and the
-- master knob ships OFF: until an admin turns `chat_enabled` on, no member sees
-- a chat screen and every existing flow (Discover, connections, Boost, plans,
-- payments, Likes, online, who-viewed, suggestions, admin) behaves as it does
-- today.
--
-- What this adds, in one place:
--   * app_settings keys for the seven chat knobs.
--   * chat_threads / chat_messages (text only — there is no media column).
--   * chat_state(): the one place that decides whether a member may chat now.
--     It follows the member's plan window, the per-gender free window, and the
--     "women get free access" switch that already exists.
--   * chat_start / chat_list / chat_thread / chat_send / chat_mark_read /
--     chat_unread_count for the member screens.
--   * admin_chat_settings / admin_set_chat_setting for the admin console.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Safety copy of the settings table this migration writes to
-- ----------------------------------------------------------------------------
create schema if not exists backups;

do $$
begin
  if to_regclass('backups.app_settings_20261224') is null then
    execute 'create table backups.app_settings_20261224 as select * from public.app_settings';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 1. The knobs, at their defaults. Every one is read at request time, so a
--    change in the admin console takes effect with no redeploy.
-- ----------------------------------------------------------------------------
insert into public.app_settings (key, value) values ('chat_enabled', 'false')
on conflict (key) do nothing;

insert into public.app_settings (key, value) values ('chat_follow_plan', 'true')
on conflict (key) do nothing;

insert into public.app_settings (key, value) values ('chat_free_days_men', '3')
on conflict (key) do nothing;

insert into public.app_settings (key, value) values ('chat_free_days_women', '1')
on conflict (key) do nothing;

insert into public.app_settings (key, value) values ('chat_show_online', 'false')
on conflict (key) do nothing;

insert into public.app_settings (key, value) values ('chat_media_enabled', 'false')
on conflict (key) do nothing;

insert into public.app_settings (key, value) values ('chat_whatsapp_paid', 'true')
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- 2. Threads and messages. Text only: `body` is the whole message.
-- ----------------------------------------------------------------------------
create table if not exists public.chat_threads (
  id uuid primary key default gen_random_uuid(),
  /** Canonical pair: user_a < user_b, so one pair can only ever have one row. */
  user_a uuid not null references auth.users (id) on delete cascade,
  user_b uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint chat_threads_pair_order check (user_a < user_b),
  constraint chat_threads_pair_unique unique (user_a, user_b)
);

create index if not exists chat_threads_user_a_idx on public.chat_threads (user_a);
create index if not exists chat_threads_user_b_idx on public.chat_threads (user_b);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.chat_threads (id) on delete cascade,
  sender_id uuid not null references auth.users (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists chat_messages_thread_time_idx
  on public.chat_messages (thread_id, created_at desc);

alter table public.chat_threads enable row level security;
alter table public.chat_messages enable row level security;

-- No policies: every read and write goes through the functions below, which
-- check that the caller is one of the two members of the thread.
revoke all on public.chat_threads from anon, authenticated;
revoke all on public.chat_messages from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. The knobs, as one object
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 4. May this member chat right now, and for how long?
--    One function, so the list, the thread and the send path can never disagree.
-- ----------------------------------------------------------------------------
create or replace function public.chat_state()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_settings jsonb;
  v_enabled boolean;
  v_follow boolean;
  v_show_online boolean;
  v_media boolean;
  v_wa_paid boolean;
  v_women_free boolean;
  v_is_woman boolean;
  v_paid boolean := false;
  v_allowed boolean := false;
  v_reason text := 'feature_off';
  v_days integer := 0;
  v_start timestamptz;
  v_end timestamptz;
  v_days_left integer := null;
  v_window_days integer := null;
  v_plan_name text;
  v_wa_allowed boolean := true;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  v_settings := public.chat_settings();
  v_enabled := coalesce((v_settings ->> 'enabled')::boolean, false);
  v_follow := coalesce((v_settings ->> 'follow_plan')::boolean, true);
  v_show_online := coalesce((v_settings ->> 'show_online')::boolean, false);
  v_media := coalesce((v_settings ->> 'media_enabled')::boolean, false);
  v_wa_paid := coalesce((v_settings ->> 'whatsapp_paid')::boolean, true);

  select * into v_me from public.profiles where user_id = v_uid limit 1;

  if not v_enabled then
    return jsonb_build_object(
      'enabled', false,
      'allowed', false,
      'reason', 'feature_off',
      'days_left', null,
      'ends_at', null,
      'window_days', null,
      'plan_name', null,
      'is_paid', false,
      'show_online', false,
      'media_enabled', false,
      'whatsapp_allowed', true
    );
  end if;

  if v_me.id is null then
    return jsonb_build_object(
      'enabled', true,
      'allowed', false,
      'reason', 'no_profile',
      'days_left', null,
      'ends_at', null,
      'window_days', null,
      'plan_name', null,
      'is_paid', false,
      'show_online', v_show_online,
      'media_enabled', v_media,
      'whatsapp_allowed', true
    );
  end if;

  select value into v_women_free from public.app_settings where key = 'women_free_access';
  v_women_free := coalesce(v_women_free, 'false') = 'true';
  v_is_woman := lower(coalesce(v_me.gender, '')) in ('woman', 'women', 'female', 'f');

  v_paid := v_me.account_status = 'active'
    and (v_me.plan_expires_at is null or v_me.plan_expires_at > now());

  select plan_name into v_plan_name from public.member_membership limit 1;

  if v_paid then
    v_allowed := true;
    v_reason := 'plan';
    v_end := v_me.plan_expires_at;
    v_days_left := case
      when v_end is null then null
      else greatest(0, ceil(extract(epoch from (v_end - now())) / 86400.0)::integer)
    end;
    v_window_days := case
      when v_me.plan_started_at is not null and v_end is not null
        then greatest(1, ceil(extract(epoch from (v_end - v_me.plan_started_at)) / 86400.0)::integer)
      else null
    end;
  elsif not v_follow then
    -- The admin turned "follow plan time frame" off: chat is open to everyone.
    v_allowed := true;
    v_reason := 'open';
  elsif v_women_free and v_is_woman then
    -- The existing "women get free access" switch wins over the free window.
    v_allowed := true;
    v_reason := 'women_free';
  elsif v_me.account_status = 'expired' then
    v_allowed := false;
    v_reason := 'plan_expired';
    v_days_left := 0;
  else
    v_days := case
      when v_is_woman then coalesce((v_settings ->> 'free_days_women')::integer, 1)
      else coalesce((v_settings ->> 'free_days_men')::integer, 3)
    end;
    v_start := coalesce(v_me.plan_started_at, v_me.submitted_at, now());
    v_end := v_start + make_interval(days => v_days);
    v_window_days := v_days;

    if now() < v_end then
      v_allowed := true;
      v_reason := 'free_window';
      v_days_left := greatest(0, ceil(extract(epoch from (v_end - now())) / 86400.0)::integer);
    else
      v_allowed := false;
      v_reason := 'free_ended';
      v_days_left := 0;
    end if;
  end if;

  -- "WhatsApp hand-off (paid)": only a member inside a plan (or a woman on the
  -- existing free-access switch) may open WhatsApp. Free members are prompted
  -- to upgrade instead.
  v_wa_allowed := (not v_wa_paid) or v_paid or (v_women_free and v_is_woman);

  return jsonb_build_object(
    'enabled', true,
    'allowed', v_allowed,
    'reason', v_reason,
    'days_left', v_days_left,
    'ends_at', v_end,
    'window_days', v_window_days,
    'plan_name', v_plan_name,
    'is_paid', v_paid,
    'show_online', v_show_online,
    'media_enabled', v_media,
    'whatsapp_allowed', v_wa_allowed
  );
end;
$$;

revoke all on function public.chat_state() from public, anon;
grant execute on function public.chat_state() to authenticated;

create or replace function public.chat_access()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.chat_state();
end;
$$;

revoke all on function public.chat_access() from public, anon;
grant execute on function public.chat_access() to authenticated;

-- ----------------------------------------------------------------------------
-- 5. Start (or reopen) a chat. A new connection costs 1 connection, exactly
--    like the existing Connect button; an existing connection costs nothing.
-- ----------------------------------------------------------------------------
create or replace function public.chat_start(p_profile_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_target public.profiles;
  v_state jsonb;
  v_used integer := 0;
  v_allowance integer := 0;
  v_connection public.member_connections;
  v_thread uuid;
  v_a uuid;
  v_b uuid;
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

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    return jsonb_build_object('ok', false, 'error', 'profile_required');
  end if;

  select * into v_target from public.profiles where id = p_profile_id;
  if v_target.id is null
     or v_target.id = v_me.id
     or v_target.gender = v_me.gender
     or v_target.status not in ('submitted', 'pending', 'approved')
     or v_target.consent_sharing is not true
     or v_target.submitted_at is null then
    return jsonb_build_object('ok', false, 'error', 'profile_not_found');
  end if;

  if v_target.user_id is null then
    return jsonb_build_object('ok', false, 'error', 'no_account');
  end if;

  if public.members_blocked(v_me.id, v_target.id) then
    return jsonb_build_object('ok', false, 'error', 'blocked');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));

  select * into v_connection
  from public.member_connections
  where user_id = v_uid and profile_id = v_target.id;

  if v_connection.id is null then
    if coalesce(array_length(v_me.photo_paths, 1), 0) = 0
       or coalesce(trim(v_me.bio), '') = '' then
      return jsonb_build_object('ok', false, 'error', 'profile_incomplete');
    end if;

    select used, allowance into v_used, v_allowance from public.member_allowance;
    v_used := coalesce(v_used, 0);
    v_allowance := coalesce(v_allowance, 0);

    if v_used >= v_allowance then
      return jsonb_build_object(
        'ok', false,
        'error', 'limit_reached',
        'connections_used', v_used,
        'connections_total', v_allowance,
        'connections_left', 0
      );
    end if;

    insert into public.member_connections (user_id, profile_id, contact_preference)
    values (v_uid, v_target.id, v_target.contact_preference);

    insert into public.member_unlocks (user_id, profile_id)
    values (v_uid, v_target.id)
    on conflict (user_id, profile_id) do nothing;

    v_used := v_used + 1;
  end if;

  v_a := least(v_uid, v_target.user_id);
  v_b := greatest(v_uid, v_target.user_id);

  insert into public.chat_threads (user_a, user_b)
  values (v_a, v_b)
  on conflict (user_a, user_b) do nothing;

  select id into v_thread from public.chat_threads where user_a = v_a and user_b = v_b;

  return jsonb_build_object(
    'ok', true,
    'thread_id', v_thread,
    'already_connected', v_connection.id is not null,
    'connections_used', v_used,
    'connections_total', v_allowance,
    'connections_left', greatest(v_allowance - v_used, 0)
  );
end;
$$;

revoke all on function public.chat_start(uuid) from public, anon;
grant execute on function public.chat_start(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. The conversation list
-- ----------------------------------------------------------------------------
create or replace function public.chat_list()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_state jsonb;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  v_state := public.chat_state();
  if not coalesce((v_state ->> 'enabled')::boolean, false) then
    return jsonb_build_object('ok', false, 'error', 'feature_off', 'access', v_state, 'items', '[]'::jsonb);
  end if;

  return jsonb_build_object(
    'ok', true,
    'access', v_state,
    'items', coalesce((
      select jsonb_agg(entry.item order by entry.sort_at desc nulls last)
      from (
        select
          jsonb_build_object(
            'thread_id', t.id,
            'profile_id', other.id,
            'full_name', other.full_name,
            'photo_path', other.photo_paths[1],
            'verified', public.member_has_badge(other.user_id),
            'last_message', lm.body,
            'last_at', lm.created_at,
            'last_mine', lm.sender_id = v_uid,
            'unread', (
              select count(*)
              from public.chat_messages m
              where m.thread_id = t.id
                and m.sender_id <> v_uid
                and m.read_at is null
            )
          ) as item,
          coalesce(lm.created_at, t.created_at) as sort_at
        from public.chat_threads t
        join public.profiles other
          on other.user_id = case when t.user_a = v_uid then t.user_b else t.user_a end
        left join lateral (
          select m.body, m.created_at, m.sender_id
          from public.chat_messages m
          where m.thread_id = t.id
          order by m.created_at desc
          limit 1
        ) lm on true
        where t.user_a = v_uid or t.user_b = v_uid
      ) entry
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.chat_list() from public, anon;
grant execute on function public.chat_list() to authenticated;

-- ----------------------------------------------------------------------------
-- 7. One thread, with its messages
-- ----------------------------------------------------------------------------
create or replace function public.chat_thread(p_thread_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_thread public.chat_threads;
  v_other public.profiles;
  v_state jsonb;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_thread from public.chat_threads where id = p_thread_id;
  if v_thread.id is null or (v_thread.user_a <> v_uid and v_thread.user_b <> v_uid) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  select * into v_other
  from public.profiles
  where user_id = case when v_thread.user_a = v_uid then v_thread.user_b else v_thread.user_a end
  limit 1;

  v_state := public.chat_state();

  return jsonb_build_object(
    'ok', true,
    'thread_id', v_thread.id,
    'access', v_state,
    'other', jsonb_build_object(
      'profile_id', v_other.id,
      'full_name', v_other.full_name,
      'photo_path', v_other.photo_paths[1],
      'verified', public.member_has_badge(v_other.user_id)
    ),
    'messages', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', m.id,
          'body', m.body,
          'mine', m.sender_id = v_uid,
          'created_at', m.created_at,
          'read_at', m.read_at
        )
        order by m.created_at asc
      )
      from public.chat_messages m
      where m.thread_id = v_thread.id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.chat_thread(uuid) from public, anon;
grant execute on function public.chat_thread(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 8. Send one text message
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 9. Read receipts and the nav badge
-- ----------------------------------------------------------------------------
create or replace function public.chat_mark_read(p_thread_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_thread public.chat_threads;
  v_count integer := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_thread from public.chat_threads where id = p_thread_id;
  if v_thread.id is null or (v_thread.user_a <> v_uid and v_thread.user_b <> v_uid) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  update public.chat_messages
  set read_at = now()
  where thread_id = v_thread.id
    and sender_id <> v_uid
    and read_at is null;

  get diagnostics v_count = row_count;
  return jsonb_build_object('ok', true, 'marked', v_count);
end;
$$;

revoke all on function public.chat_mark_read(uuid) from public, anon;
grant execute on function public.chat_mark_read(uuid) to authenticated;

create or replace function public.chat_unread_count()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_enabled boolean;
  v_count integer := 0;
begin
  if v_uid is null then
    return jsonb_build_object('enabled', false, 'unread', 0);
  end if;

  v_enabled := coalesce((public.chat_settings() ->> 'enabled')::boolean, false);
  if not v_enabled then
    return jsonb_build_object('enabled', false, 'unread', 0);
  end if;

  select count(*) into v_count
  from public.chat_messages m
  join public.chat_threads t on t.id = m.thread_id
  where (t.user_a = v_uid or t.user_b = v_uid)
    and m.sender_id <> v_uid
    and m.read_at is null;

  return jsonb_build_object('enabled', true, 'unread', v_count);
end;
$$;

revoke all on function public.chat_unread_count() from public, anon;
grant execute on function public.chat_unread_count() to authenticated;

-- ----------------------------------------------------------------------------
-- 10. Admin console: read and write every chat knob
-- ----------------------------------------------------------------------------
create or replace function public.admin_chat_settings()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  return public.chat_settings();
end;
$$;

revoke all on function public.admin_chat_settings() from public, anon;
grant execute on function public.admin_chat_settings() to authenticated;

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
    'chat_whatsapp_paid'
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

-- ----------------------------------------------------------------------------
-- 11. PostgREST sees the new functions immediately
-- ----------------------------------------------------------------------------
notify pgrst, 'reload schema';
