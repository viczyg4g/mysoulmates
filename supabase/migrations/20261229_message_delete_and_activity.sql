-- ============================================================================
-- Two additive features:
--   1. Soft delete for chat messages ("Delete for everyone" / "Delete for me").
--   2. An admin activity log with today's counters, a 90-day retention sweep
--      and an on/off knob.
--
-- Nothing is dropped except the chat_messages body CHECK, which is recreated
-- with the same rule plus one exception for soft-deleted rows. No existing
-- row is rewritten.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Safety copies
-- ----------------------------------------------------------------------------
create schema if not exists backups;

do $$
begin
  if to_regclass('backups.chat_messages_20261229') is null then
    execute 'create table backups.chat_messages_20261229 as select * from public.chat_messages';
  end if;
  if to_regclass('backups.app_settings_20261229') is null then
    execute 'create table backups.app_settings_20261229 as select * from public.app_settings';
  end if;
end $$;

-- ============================================================================
-- PART 1 — MESSAGE DELETE
-- ============================================================================

alter table public.chat_messages
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_for_all boolean not null default false,
  add column if not exists hidden_for uuid[] not null default '{}';

-- The old rule required 1..2000 characters. A soft-deleted row keeps its row
-- but clears the text, so the rule now allows an empty body only when the row
-- is marked deleted.
alter table public.chat_messages drop constraint if exists chat_messages_body_check;
alter table public.chat_messages
  add constraint chat_messages_body_check
  check (deleted_at is not null or char_length(body) between 1 and 2000);

create index if not exists chat_messages_thread_live_idx
  on public.chat_messages (thread_id, created_at)
  where deleted_at is null;

-- ----------------------------------------------------------------------------
-- 1. Delete one message, for everyone or only for the caller.
--    'everyone' is allowed only for the sender. The row is never removed.
-- ----------------------------------------------------------------------------
create or replace function public.chat_delete_message(p_message_id uuid, p_scope text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_scope text := lower(trim(coalesce(p_scope, '')));
  v_message public.chat_messages;
  v_thread public.chat_threads;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if v_scope not in ('everyone', 'me') then
    return jsonb_build_object('ok', false, 'error', 'bad_scope');
  end if;

  select * into v_message from public.chat_messages where id = p_message_id;
  if v_message.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  select * into v_thread from public.chat_threads where id = v_message.thread_id;
  if v_thread.id is null or (v_thread.user_a <> v_uid and v_thread.user_b <> v_uid) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  if v_scope = 'everyone' then
    if v_message.sender_id <> v_uid then
      return jsonb_build_object('ok', false, 'error', 'not_sender');
    end if;

    if not v_message.deleted_for_all then
      update public.chat_messages
         set body = '',
             deleted_at = now(),
             deleted_for_all = true
       where id = v_message.id;
    end if;

    return jsonb_build_object('ok', true, 'scope', 'everyone');
  end if;

  if not (v_uid = any(v_message.hidden_for)) then
    update public.chat_messages
       set hidden_for = array_append(hidden_for, v_uid)
     where id = v_message.id;
  end if;

  return jsonb_build_object('ok', true, 'scope', 'me');
end;
$$;

revoke all on function public.chat_delete_message(uuid, text) from public, anon;
grant execute on function public.chat_delete_message(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 2. The thread now hides "deleted for me" rows and flags the placeholder.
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
          'body', case when m.deleted_for_all then '' else m.body end,
          'mine', m.sender_id = v_uid,
          'created_at', m.created_at,
          'read_at', m.read_at,
          'deleted_for_all', m.deleted_for_all
        )
        order by m.created_at asc
      )
      from public.chat_messages m
      where m.thread_id = v_thread.id
        and not (v_uid = any(m.hidden_for))
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.chat_thread(uuid) from public, anon;
grant execute on function public.chat_thread(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 3. The conversation list: last message respects both delete modes.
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
            'last_message', case
              when lm.id is null then null
              when lm.deleted_for_all then 'This message was deleted'
              else lm.body
            end,
            'last_at', lm.created_at,
            'last_mine', lm.sender_id = v_uid,
            'last_deleted', coalesce(lm.deleted_for_all, false),
            'unread', (
              select count(*)
              from public.chat_messages m
              where m.thread_id = t.id
                and m.sender_id <> v_uid
                and m.read_at is null
                and not m.deleted_for_all
                and not (v_uid = any(m.hidden_for))
            )
          ) as item,
          coalesce(lm.created_at, t.created_at) as sort_at
        from public.chat_threads t
        join public.profiles other
          on other.user_id = case when t.user_a = v_uid then t.user_b else t.user_a end
        left join lateral (
          select m.id, m.body, m.created_at, m.sender_id, m.deleted_for_all
          from public.chat_messages m
          where m.thread_id = t.id
            and not (v_uid = any(m.hidden_for))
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
-- 4. Unread badge ignores deleted placeholders.
-- ----------------------------------------------------------------------------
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
    and m.read_at is null
    and not m.deleted_for_all
    and not (v_uid = any(m.hidden_for));

  return jsonb_build_object('enabled', true, 'unread', v_count);
end;
$$;

revoke all on function public.chat_unread_count() from public, anon;
grant execute on function public.chat_unread_count() to authenticated;

-- ============================================================================
-- PART 2 — ACTIVITY LOG
-- ============================================================================

insert into public.app_settings (key, value) values ('activity_logging', 'on')
on conflict (key) do nothing;

create table if not exists public.activity_log (
  id bigserial primary key,
  event_type text not null check (event_type in (
    'login', 'signup', 'interest_sent', 'message_sent',
    'connection_used', 'payment', 'plan_change'
  )),
  actor_id uuid,
  actor_name text,
  target_id uuid,
  target_name text,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists activity_log_created_idx
  on public.activity_log (created_at desc);
create index if not exists activity_log_type_created_idx
  on public.activity_log (event_type, created_at desc);

alter table public.activity_log enable row level security;
revoke all on public.activity_log from anon, authenticated;

-- One row per member per viewed profile per day. Profile views never become
-- individual feed rows.
create table if not exists public.profile_view_daily (
  viewer_id uuid not null references public.profiles (id) on delete cascade,
  viewed_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  created_at timestamptz not null default now(),
  primary key (viewer_id, viewed_id, day)
);

create index if not exists profile_view_daily_day_idx
  on public.profile_view_daily (day, viewer_id);

alter table public.profile_view_daily enable row level security;
revoke all on public.profile_view_daily from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. The knob and the single writer
-- ----------------------------------------------------------------------------
create or replace function public.activity_logging_on()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select value from public.app_settings where key = 'activity_logging') = 'on',
    true
  );
$$;

revoke all on function public.activity_logging_on() from public, anon;
grant execute on function public.activity_logging_on() to authenticated;

create or replace function public.log_activity(
  p_event text,
  p_actor uuid,
  p_actor_name text,
  p_target uuid,
  p_target_name text,
  p_meta jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.activity_logging_on() then
    return;
  end if;

  insert into public.activity_log (event_type, actor_id, actor_name, target_id, target_name, meta)
  values (
    p_event,
    p_actor,
    nullif(trim(coalesce(p_actor_name, '')), ''),
    p_target,
    nullif(trim(coalesce(p_target_name, '')), ''),
    coalesce(p_meta, '{}'::jsonb)
  );
end;
$$;

revoke all on function public.log_activity(text, uuid, text, uuid, text, jsonb) from public, anon;

-- Members record their own login. The server resolves the name; the browser
-- can never choose an event type or another member.
create or replace function public.log_member_activity(p_event text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_name text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if lower(trim(coalesce(p_event, ''))) <> 'login' then
    return jsonb_build_object('ok', false, 'error', 'unknown_event');
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  v_name := coalesce(v_me.full_name, nullif(auth.jwt() ->> 'email', ''), 'A member');

  perform public.log_activity('login', v_uid, v_name, null, null, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.log_member_activity(text) from public, anon;
grant execute on function public.log_member_activity(text) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. Events fire from triggers, so no existing code path can forget them.
-- ----------------------------------------------------------------------------
create or replace function public.activity_on_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor text;
  v_target text;
  v_thread public.chat_threads;
  v_target_uid uuid;
begin
  begin
    select * into v_thread from public.chat_threads where id = new.thread_id;
    v_target_uid := case when v_thread.user_a = new.sender_id then v_thread.user_b else v_thread.user_a end;

    select full_name into v_actor from public.profiles where user_id = new.sender_id limit 1;
    select full_name into v_target from public.profiles where user_id = v_target_uid limit 1;

    perform public.log_activity(
      'message_sent', new.sender_id, v_actor, v_target_uid, v_target,
      jsonb_build_object('thread_id', new.thread_id, 'message_id', new.id)
    );
  exception when others then
    null;
  end;
  return new;
end;
$$;

drop trigger if exists activity_message_sent on public.chat_messages;
create trigger activity_message_sent
  after insert on public.chat_messages
  for each row execute function public.activity_on_message();

create or replace function public.activity_on_interest()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor text;
  v_target text;
begin
  begin
    select full_name into v_actor from public.profiles where id = new.sender_profile_id limit 1;
    select full_name into v_target from public.profiles where id = new.receiver_profile_id limit 1;

    perform public.log_activity(
      'interest_sent', new.sender_profile_id, v_actor,
      new.receiver_profile_id, v_target,
      jsonb_build_object('interest_id', new.id, 'type', new.type)
    );
  exception when others then
    null;
  end;
  return new;
end;
$$;

drop trigger if exists activity_interest_sent on public.interests;
create trigger activity_interest_sent
  after insert on public.interests
  for each row execute function public.activity_on_interest();

create or replace function public.activity_on_connection()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor text;
  v_target text;
  v_actor_profile uuid;
begin
  begin
    select id, full_name into v_actor_profile, v_actor
    from public.profiles where user_id = new.user_id limit 1;
    select full_name into v_target from public.profiles where id = new.profile_id limit 1;

    perform public.log_activity(
      'connection_used', v_actor_profile, v_actor,
      new.profile_id, v_target,
      jsonb_build_object('connection_id', new.id)
    );
  exception when others then
    null;
  end;
  return new;
end;
$$;

drop trigger if exists activity_connection_used on public.member_connections;
create trigger activity_connection_used
  after insert on public.member_connections
  for each row execute function public.activity_on_connection();

create or replace function public.activity_on_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    if new.user_id is not null then
      perform public.log_activity(
        'signup', new.user_id, new.full_name, null, null,
        jsonb_build_object(
          'profile_id', new.id,
          'state', new.state_of_residence,
          'gender', new.gender
        )
      );
    end if;
  exception when others then
    null;
  end;
  return new;
end;
$$;

drop trigger if exists activity_signup on public.profiles;
create trigger activity_signup
  after insert on public.profiles
  for each row execute function public.activity_on_signup();

create or replace function public.activity_on_payment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles;
  v_amount numeric;
  v_plan_name text;
begin
  begin
    if new.status = 'paid' and (tg_op = 'INSERT' or old.status is distinct from 'paid') then
      select * into v_profile from public.profiles where lead_id = new.lead_id limit 1;
      v_amount := coalesce(new.paid_amount, new.amount_ngn, 0);
      v_plan_name := coalesce(new.plan_name, 'a plan');

      perform public.log_activity(
        'payment',
        v_profile.user_id,
        coalesce(v_profile.full_name, 'A member'),
        null,
        null,
        jsonb_build_object(
          'payment_id', new.id,
          'plan_id', new.plan_id,
          'plan_name', v_plan_name,
          'amount_ngn', v_amount
        )
      );

      perform public.log_activity(
        'plan_change',
        v_profile.user_id,
        coalesce(v_profile.full_name, 'A member'),
        null,
        null,
        jsonb_build_object(
          'plan_id', new.plan_id,
          'plan_name', v_plan_name,
          'source', 'payment'
        )
      );
    end if;
  exception when others then
    null;
  end;
  return new;
end;
$$;

drop trigger if exists activity_payment_paid on public.payments;
create trigger activity_payment_paid
  after insert or update of status on public.payments
  for each row execute function public.activity_on_payment();

create or replace function public.activity_on_manual_membership()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles;
  v_plan_name text;
begin
  begin
    select * into v_profile from public.profiles where id = new.profile_id limit 1;
    select name into v_plan_name from public.plans where id = new.plan_id;

    if coalesce(new.revoked_at, null) is null then
      perform public.log_activity(
        'plan_change',
        v_profile.user_id,
        coalesce(new.granted_by, 'Admin'),
        v_profile.id,
        coalesce(v_profile.full_name, 'A member'),
        jsonb_build_object(
          'plan_id', new.plan_id,
          'plan_name', v_plan_name,
          'source', 'admin'
        )
      );
    end if;
  exception when others then
    null;
  end;
  return new;
end;
$$;

drop trigger if exists activity_manual_membership on public.manual_memberships;
create trigger activity_manual_membership
  after insert on public.manual_memberships
  for each row execute function public.activity_on_manual_membership();

-- Profile views: one small row per member/profile/day, never a feed row.
create or replace function public.activity_on_profile_view()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    if new.last_viewed_at is not null then
      insert into public.profile_view_daily (viewer_id, viewed_id, day)
      values (
        new.viewer_id,
        new.viewed_id,
        (new.last_viewed_at at time zone 'Africa/Lagos')::date
      )
      on conflict (viewer_id, viewed_id, day) do nothing;
    end if;
  exception when others then
    null;
  end;
  return new;
end;
$$;

drop trigger if exists activity_profile_view on public.profile_views;
create trigger activity_profile_view
  after insert or update of last_viewed_at on public.profile_views
  for each row execute function public.activity_on_profile_view();

-- Seed today's counts from the views already recorded.
insert into public.profile_view_daily (viewer_id, viewed_id, day)
select viewer_id, viewed_id, (last_viewed_at at time zone 'Africa/Lagos')::date
from public.profile_views
where last_viewed_at >= date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos'
on conflict (viewer_id, viewed_id, day) do nothing;

-- ----------------------------------------------------------------------------
-- 7. Retention: 90 days, for both the feed and the daily view counts.
-- ----------------------------------------------------------------------------
create or replace function public.purge_activity_log()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer := 0;
begin
  delete from public.activity_log
  where created_at < now() - interval '90 days';
  get diagnostics v_deleted = row_count;

  delete from public.profile_view_daily
  where day < (now() at time zone 'Africa/Lagos')::date - 90;

  return v_deleted;
end;
$$;

revoke all on function public.purge_activity_log() from public, anon;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.unschedule('purge-activity-log');
    exception when others then
      null;
    end;
    begin
      perform cron.schedule('purge-activity-log', '30 2 * * *', 'select public.purge_activity_log();');
    exception when others then
      null;
    end;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 8. Admin readers and the knob
-- ----------------------------------------------------------------------------
create or replace function public.admin_activity_settings()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  return jsonb_build_object('logging', public.activity_logging_on());
end;
$$;

revoke all on function public.admin_activity_settings() from public, anon;
grant execute on function public.admin_activity_settings() to authenticated;

create or replace function public.admin_set_activity_logging(p_enabled boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();

  insert into public.app_settings (key, value, updated_at, updated_by)
  values (
    'activity_logging',
    case when coalesce(p_enabled, true) then 'on' else 'off' end,
    now(),
    coalesce(auth.jwt() ->> 'email', 'admin')
  )
  on conflict (key) do update
  set value = excluded.value,
      updated_at = now(),
      updated_by = excluded.updated_by;

  return jsonb_build_object('ok', true, 'logging', coalesce(p_enabled, true));
end;
$$;

revoke all on function public.admin_set_activity_logging(boolean) from public, anon;
grant execute on function public.admin_set_activity_logging(boolean) to authenticated;

create or replace function public.admin_activity_today()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_start timestamptz;
  v_lagos_today date;
  v_active integer := 0;
  v_logins integer := 0;
  v_messages integer := 0;
  v_interests integer := 0;
  v_signups integer := 0;
  v_payments numeric := 0;
begin
  perform public.assert_admin();
  perform public.purge_activity_log();

  v_lagos_today := (now() at time zone 'Africa/Lagos')::date;
  v_start := v_lagos_today::timestamp at time zone 'Africa/Lagos';

  select count(distinct uid) into v_active
  from (
    select actor_id as uid from public.activity_log
    where created_at >= v_start and actor_id is not null
    union
    select viewer_id as uid from public.profile_view_daily
    where day = v_lagos_today
  ) people;

  select count(*) into v_logins from public.activity_log
  where event_type = 'login' and created_at >= v_start;

  select count(*) into v_messages from public.activity_log
  where event_type = 'message_sent' and created_at >= v_start;

  select count(*) into v_interests from public.activity_log
  where event_type = 'interest_sent' and created_at >= v_start;

  select count(*) into v_signups from public.activity_log
  where event_type = 'signup' and created_at >= v_start;

  select coalesce(sum(coalesce(paid_amount, amount_ngn, 0)), 0) into v_payments
  from public.payments
  where status = 'paid' and paid_at >= v_start;

  return jsonb_build_object(
    'active_users', v_active,
    'logins', v_logins,
    'messages', v_messages,
    'interests', v_interests,
    'signups', v_signups,
    'payments_ngn', v_payments,
    'viewers', coalesce((
      select jsonb_agg(row_data order by row_data -> 'count' desc, row_data -> 'name' asc)
      from (
        select jsonb_build_object(
          'profile_id', d.viewer_id,
          'name', coalesce(p.full_name, 'A member'),
          'count', count(distinct d.viewed_id)
        ) as row_data
        from public.profile_view_daily d
        left join public.profiles p on p.id = d.viewer_id
        where d.day = v_lagos_today
        group by d.viewer_id, p.full_name
      ) viewer_rows
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.admin_activity_today() from public, anon;
grant execute on function public.admin_activity_today() to authenticated;

create or replace function public.admin_activity_feed(p_filter text default 'all', p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_filter text := lower(trim(coalesce(p_filter, 'all')));
  v_limit integer := greatest(1, least(coalesce(p_limit, 100), 300));
  v_types text[];
begin
  perform public.assert_admin();
  perform public.purge_activity_log();

  v_types := case v_filter
    when 'logins' then array['login']
    when 'messages' then array['message_sent']
    when 'interests' then array['interest_sent']
    when 'signups' then array['signup']
    when 'payments' then array['payment', 'plan_change']
    else null
  end;

  return coalesce((
    select jsonb_agg(row_data order by created_at desc)
    from (
      select
        jsonb_build_object(
          'id', a.id,
          'event_type', a.event_type,
          'actor_id', a.actor_id,
          'actor_name', a.actor_name,
          'target_id', a.target_id,
          'target_name', a.target_name,
          'meta', a.meta,
          'created_at', a.created_at
        ) as row_data,
        a.created_at
      from public.activity_log a
      where v_types is null or a.event_type = any(v_types)
      order by a.created_at desc
      limit v_limit
    ) rows
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_activity_feed(text, integer) from public, anon;
grant execute on function public.admin_activity_feed(text, integer) to authenticated;

notify pgrst, 'reload schema';
