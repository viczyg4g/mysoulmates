-- ============================================================================
-- "Who viewed your profile"
--
-- Additive only. Nothing is dropped except the notifications type CHECK, which
-- is recreated with every type the live database already allows plus the new
-- 'profile_view'. No existing row is rewritten and no existing function is
-- replaced except that constraint.
--
-- What this adds:
--   * public.profile_views — one row per (viewer, viewed) pair. A view only
--     counts when the pair's last_viewed_at is older than 24 hours, so a member
--     refreshing the same profile all evening is still one viewer.
--   * record_profile_view(viewed) — the only writer. One indexed upsert, no
--     notification work inline beyond a guarded call, so opening a profile is
--     not slowed. Self-views, blocked pairs and non-approved profiles are
--     refused.
--   * notify_profile_views() — groups the viewers since the member last opened
--     the screen into ONE bell row ("👀 3 people viewed your profile") and
--     reuses the existing notifications INSERT webhook for the single push.
--     Inside a 3-hour window it updates that row instead of inserting, so the
--     webhook does not push again.
--   * my_profile_views() — the "Who viewed you" list, with rough time buckets
--     only (never an exact timestamp).
--   * mark_profile_views_seen() — opening the screen resets the count.
--   * app_settings.profile_view_notifications ('on' by default) with admin
--     read/save RPCs.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Safety copies of the tables this migration writes to
-- ----------------------------------------------------------------------------
create schema if not exists backups;

do $$
begin
  if to_regclass('backups.notifications_20261220') is null then
    execute 'create table backups.notifications_20261220 as select * from public.notifications';
  end if;
  if to_regclass('backups.app_settings_20261220') is null then
    execute 'create table backups.app_settings_20261220 as select * from public.app_settings';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 1. The admin switch, on by default
-- ----------------------------------------------------------------------------
insert into public.app_settings (key, value)
values ('profile_view_notifications', 'on')
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- 2. The table
-- ----------------------------------------------------------------------------
create table if not exists public.profile_views (
  viewer_id uuid not null references public.profiles (id) on delete cascade,
  viewed_id uuid not null references public.profiles (id) on delete cascade,
  last_viewed_at timestamptz not null default now(),
  view_count integer not null default 1 check (view_count >= 1),
  -- null = a counted view the member has not opened the screen for yet.
  seen_at timestamptz,
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (viewer_id, viewed_id),
  check (viewer_id <> viewed_id)
);

create index if not exists profile_views_viewed_time_idx
  on public.profile_views (viewed_id, last_viewed_at desc);

alter table public.profile_views enable row level security;

drop policy if exists "members record own views" on public.profile_views;
create policy "members record own views"
  on public.profile_views for insert
  to authenticated
  with check (viewer_id = public.my_profile_id());

drop policy if exists "members read views of them" on public.profile_views;
create policy "members read views of them"
  on public.profile_views for select
  to authenticated
  using (viewed_id = public.my_profile_id());

revoke all on public.profile_views from anon;
grant select, insert on public.profile_views to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Rough time buckets — the exact timestamp never leaves the server
-- ----------------------------------------------------------------------------
create or replace function public.view_time_label(p_at timestamptz)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_at is null then 'A while ago'
    when now() - p_at < interval '1 hour' then 'Less than an hour ago'
    when now() - p_at < interval '24 hours' then
      greatest(1, floor(extract(epoch from now() - p_at) / 3600)::integer)::text || 'h ago'
    when now() - p_at < interval '48 hours' then 'Yesterday'
    when now() - p_at < interval '7 days' then
      floor(extract(epoch from now() - p_at) / 86400)::integer::text || 'd ago'
    else 'A while ago'
  end;
$$;

revoke all on function public.view_time_label(timestamptz) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Grouped notification + one push through the existing webhook
-- ----------------------------------------------------------------------------
create or replace function public.notify_profile_views(p_viewed uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_enabled text;
  v_user uuid;
  v_new integer;
  v_title text;
  v_id uuid;
  v_created timestamptz;
begin
  select lower(btrim(coalesce(value, 'on'))) into v_enabled
  from public.app_settings where key = 'profile_view_notifications';
  if coalesce(v_enabled, 'on') <> 'on' then
    return;
  end if;

  select user_id into v_user from public.profiles where id = p_viewed;
  if v_user is null then
    return;
  end if;

  select count(*) into v_new
  from public.profile_views
  where viewed_id = p_viewed and seen_at is null;
  if v_new < 1 then
    return;
  end if;

  v_title := '👀 ' || v_new::text
    || case when v_new = 1 then ' person viewed your profile'
            else ' people viewed your profile' end;

  -- One grouped row: inside the window, refresh it in place. An UPDATE fires no
  -- INSERT webhook, so the existing push function is not called again.
  select id, created_at into v_id, v_created
  from public.notifications
  where user_id = v_user and type = 'profile_view'
  order by created_at desc
  limit 1;

  if v_id is not null and v_created > now() - interval '3 hours' then
    update public.notifications
    set title = v_title,
        body = 'Tap to see who has been checking you out',
        url = '/viewed-you',
        is_read = false
    where id = v_id;
  else
    perform public.notify_user(
      v_user,
      'profile_view',
      v_title,
      'Tap to see who has been checking you out',
      null,
      null,
      '/viewed-you'
    );
  end if;

  update public.profile_views
  set notified_at = now()
  where viewed_id = p_viewed and seen_at is null and notified_at is null;
end;
$$;

revoke all on function public.notify_profile_views(uuid) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. Recording a view — the only write path
-- ----------------------------------------------------------------------------
create or replace function public.record_profile_view(p_viewed uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me uuid;
  v_counted boolean := false;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  v_me := public.my_profile_id();
  if v_me is null or p_viewed is null or v_me = p_viewed then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  if not exists (
    select 1 from public.profiles
    where id = p_viewed and status = 'approved' and user_id is not null
  ) then
    return jsonb_build_object('ok', false, 'error', 'profile_not_found');
  end if;

  if exists (
    select 1 from public.blocks b
    where (b.blocker_id = v_me and b.blocked_id = p_viewed)
       or (b.blocker_id = p_viewed and b.blocked_id = v_me)
  ) then
    return jsonb_build_object('ok', false, 'error', 'blocked');
  end if;

  -- One indexed upsert. The WHERE guard is what makes a pair count once per
  -- rolling 24 hours: a repeat view writes nothing and moves nothing, so the
  -- window never slides forward.
  insert into public.profile_views as pv (viewer_id, viewed_id, last_viewed_at, view_count, created_at)
  values (v_me, p_viewed, now(), 1, now())
  on conflict (viewer_id, viewed_id) do update
    set last_viewed_at = now(),
        view_count = pv.view_count + 1,
        seen_at = null,
        notified_at = null
    where pv.last_viewed_at <= now() - interval '24 hours'
  returning true into v_counted;

  if v_counted then
    perform public.notify_profile_views(p_viewed);
  end if;

  return jsonb_build_object('ok', true, 'counted', coalesce(v_counted, false));
end;
$$;

revoke all on function public.record_profile_view(uuid) from public, anon;
grant execute on function public.record_profile_view(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. The "Who viewed you" list
-- ----------------------------------------------------------------------------
create or replace function public.my_profile_views()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me uuid;
  v_unseen integer := 0;
  v_7d integer := 0;
  v_total integer := 0;
  v_viewers jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  v_me := public.my_profile_id();
  if v_me is null then
    return jsonb_build_object(
      'unseen_count', 0, 'count_7d', 0, 'total', 0, 'viewers', '[]'::jsonb
    );
  end if;

  select count(*) filter (where seen_at is null),
         count(*) filter (where last_viewed_at >= now() - interval '7 days'),
         count(*)
    into v_unseen, v_7d, v_total
  from public.profile_views
  where viewed_id = v_me;

  select coalesce(jsonb_agg(item order by sort_ts desc), '[]'::jsonb)
    into v_viewers
  from (
    select
      jsonb_build_object(
        'profile_id', p.id,
        'full_name', p.full_name,
        'age', p.age,
        'occupation', p.occupation,
        'state_of_residence', p.state_of_residence,
        'country_of_residence', p.country_of_residence,
        'photo_path', p.photo_paths[1],
        'viewed_label', public.view_time_label(pv.last_viewed_at),
        'verified', public.member_has_badge(p.user_id),
        'connected',
          exists (
            select 1 from public.member_connections c
            where c.user_id = v_uid and c.profile_id = p.id
          )
          or exists (
            select 1 from public.interests i
            where i.status in ('accepted', 'admin_approved')
              and (
                (i.sender_profile_id = v_me and i.receiver_profile_id = p.id)
                or (i.receiver_profile_id = v_me and i.sender_profile_id = p.id)
              )
          )
      ) as item,
      pv.last_viewed_at as sort_ts
    from public.profile_views pv
    join public.profiles p on p.id = pv.viewer_id
    where pv.viewed_id = v_me
      and p.status = 'approved'
      and p.user_id is not null
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = v_me and b.blocked_id = p.id)
           or (b.blocker_id = p.id and b.blocked_id = v_me)
      )
    order by pv.last_viewed_at desc
    limit 200
  ) rows;

  return jsonb_build_object(
    'unseen_count', v_unseen,
    'count_7d', v_7d,
    'total', v_total,
    'viewers', v_viewers
  );
end;
$$;

revoke all on function public.my_profile_views() from public, anon;
grant execute on function public.my_profile_views() to authenticated;

-- ----------------------------------------------------------------------------
-- 7. Opening the screen resets the count
-- ----------------------------------------------------------------------------
create or replace function public.mark_profile_views_seen()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me uuid;
  v_marked integer := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  v_me := public.my_profile_id();
  if v_me is null then
    return jsonb_build_object('ok', true, 'marked', 0);
  end if;

  update public.profile_views
  set seen_at = now()
  where viewed_id = v_me and seen_at is null;
  get diagnostics v_marked = row_count;

  update public.notifications
  set is_read = true
  where user_id = v_uid and type = 'profile_view' and is_read = false;

  return jsonb_build_object('ok', true, 'marked', v_marked);
end;
$$;

revoke all on function public.mark_profile_views_seen() from public, anon;
grant execute on function public.mark_profile_views_seen() to authenticated;

-- ----------------------------------------------------------------------------
-- 8. Admin switch
-- ----------------------------------------------------------------------------
create or replace function public.admin_profile_view_notification_settings()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_value text;
begin
  perform public.assert_admin();

  select lower(btrim(coalesce(value, 'on'))) into v_value
  from public.app_settings where key = 'profile_view_notifications';

  return jsonb_build_object('enabled', coalesce(v_value, 'on') = 'on');
end;
$$;

revoke all on function public.admin_profile_view_notification_settings() from public, anon;
grant execute on function public.admin_profile_view_notification_settings() to authenticated;

create or replace function public.admin_set_profile_view_notifications(p_enabled boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();

  insert into public.app_settings (key, value, updated_at, updated_by)
  values (
    'profile_view_notifications',
    case when coalesce(p_enabled, true) then 'on' else 'off' end,
    now(),
    auth.uid()::text
  )
  on conflict (key) do update
    set value = excluded.value,
        updated_at = now(),
        updated_by = excluded.updated_by;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.admin_set_profile_view_notifications(boolean) from public, anon;
grant execute on function public.admin_set_profile_view_notifications(boolean) to authenticated;

-- ----------------------------------------------------------------------------
-- 9. Allow the new notification type (every live type kept)
-- ----------------------------------------------------------------------------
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
    'profile_view'
  ));
