-- ============================================================================
-- "Likes" tab — who tapped "I'm interested" on me
--
-- ADD-ONLY. A "like" is an existing row in public.interests that someone sent
-- TO me; this migration never creates a second likes system and never changes
-- send_interest / use_connection / respond_interest / get_contact / the
-- connection counters / Boost / plans / payments / the badge.
--
-- New objects only:
--   * public.likes_passed  — people I passed on; hidden from my Likes list
--   * public.likes_seen    — when I last opened the Likes page (unseen count)
--   * two app_settings rows (women_see_likes_free, newest_like_free)
--   * get_my_likes(), get_my_matches(), my_likes_count(), mark_my_likes_seen(),
--     pass_like(), notify_like_match(), admin_likes_settings(),
--     admin_set_likes_settings()
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. People I passed on
--    The sender is never told: nothing is written to their row and no
--    notification is sent. The pair simply stops appearing in my Likes list.
-- ----------------------------------------------------------------------------
create table if not exists public.likes_passed (
  user_id uuid not null references auth.users (id) on delete cascade,
  passed_user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, passed_user_id)
);

create index if not exists likes_passed_user_idx
  on public.likes_passed (user_id, created_at desc);

alter table public.likes_passed enable row level security;

drop policy if exists "members read own passes" on public.likes_passed;
create policy "members read own passes"
  on public.likes_passed for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "members add own passes" on public.likes_passed;
create policy "members add own passes"
  on public.likes_passed for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "members remove own passes" on public.likes_passed;
create policy "members remove own passes"
  on public.likes_passed for delete
  to authenticated
  using (user_id = auth.uid());

revoke all on public.likes_passed from anon;
grant select, insert, delete on public.likes_passed to authenticated;

-- ----------------------------------------------------------------------------
-- 2. When I last opened the Likes page
-- ----------------------------------------------------------------------------
create table if not exists public.likes_seen (
  user_id uuid primary key references auth.users (id) on delete cascade,
  seen_at timestamptz not null default now()
);

alter table public.likes_seen enable row level security;

drop policy if exists "members read own likes marker" on public.likes_seen;
create policy "members read own likes marker"
  on public.likes_seen for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "members write own likes marker" on public.likes_seen;
create policy "members write own likes marker"
  on public.likes_seen for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "members update own likes marker" on public.likes_seen;
create policy "members update own likes marker"
  on public.likes_seen for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.likes_seen from anon;
grant select, insert, update on public.likes_seen to authenticated;

-- ----------------------------------------------------------------------------
-- 3. The two settings (app_settings already exists; rows are new)
--    women_see_likes_free: OFF by default
--    newest_like_free:     ON  by default
-- ----------------------------------------------------------------------------
insert into public.app_settings (key, value)
values ('women_see_likes_free', 'false'), ('newest_like_free', 'true')
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- 4. Who sent me interest — the one read the Likes page uses
--    "Unlocked" = any active paid plan (the same check the verified badge
--    uses), or the viewer is a woman and women see likes free is ON.
--    Locked rows carry ONLY age, state and a row key: no name, no photo
--    path, no profile id and no user id.
-- ----------------------------------------------------------------------------
create or replace function public.get_my_likes()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_female boolean := false;
  v_women_free boolean := false;
  v_newest_free boolean := true;
  v_paid boolean := false;
  v_unlocked boolean := false;
  v_seen timestamptz;
  v_total integer := 0;
  v_unseen integer := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    return jsonb_build_object(
      'ok', false,
      'error', 'profile_required',
      'rows', '[]'::jsonb,
      'total_count', 0,
      'unseen_count', 0,
      'unlocked', false,
      'viewer_is_woman', false,
      'women_see_likes_free', false,
      'newest_like_free', true
    );
  end if;

  v_women_free := coalesce(
    (select lower(trim(s.value)) = 'true'
       from public.app_settings s where s.key = 'women_see_likes_free'),
    false
  );
  v_newest_free := coalesce(
    (select lower(trim(s.value)) = 'true'
       from public.app_settings s where s.key = 'newest_like_free'),
    true
  );

  v_female := v_me.gender = 'woman';
  v_paid := coalesce((public.badge_status(v_uid) ->> 'has_paid_plan')::boolean, false);
  v_unlocked := v_paid or (v_women_free and v_female);
  v_seen := (select k.seen_at from public.likes_seen k where k.user_id = v_uid);

  with base as (
    select
      i.id as interest_id,
      i.created_at,
      i.type,
      p.id as profile_id,
      p.user_id as sender_user_id,
      p.full_name,
      p.age,
      p.occupation,
      p.state_of_residence,
      p.photo_paths,
      p.contact_preference,
      exists (
        select 1
        from public.boosts b
        where b.user_id = p.user_id
          and b.status = 'active'
          and b.ends_at > now()
      ) as boosted,
      bs.s as badge
    from public.interests i
    join public.profiles p on p.id = i.sender_profile_id
    cross join lateral (select public.badge_status(p.user_id) as s) bs
    where i.receiver_profile_id = v_me.id
      and i.status in ('pending', 'admin_reviewing')
      and p.id <> v_me.id
      and p.user_id is not null
      and p.gender <> v_me.gender
      and p.status in ('submitted', 'pending', 'approved')
      and p.consent_sharing is true
      and p.submitted_at is not null
      and not public.members_blocked(v_me.id, p.id)
      and not public.members_connected(v_me.id, p.id)
      -- A mutual pair is a match, not a like waiting for an answer.
      and not exists (
        select 1 from public.interests j
        where j.sender_profile_id = v_me.id
          and j.receiver_profile_id = p.id
          and j.status in ('pending', 'accepted', 'admin_reviewing', 'admin_approved')
      )
      and not exists (
        select 1 from public.likes_passed lp
        where lp.user_id = v_uid and lp.passed_user_id = p.user_id
      )
  ),
  ranked as (
    select
      b.*,
      row_number() over (order by b.created_at desc, b.interest_id desc) as newest_rank
    from base b
  ),
  shown as (
    select
      r.*,
      (v_unlocked or (v_newest_free and r.newest_rank = 1)) as reveal
    from ranked r
  ),
  counters as (
    select
      count(*)::integer as total_count,
      count(*) filter (
        where r.created_at > coalesce(v_seen, 'epoch'::timestamptz)
      )::integer as unseen_count
    from ranked r
  )
  select
    coalesce((
      -- A locked row contains only age, state and its row key. The name,
      -- photo path, profile id and user id are not "null": the keys are not
      -- in the JSON at all, so nothing can be read from the network payload.
      select jsonb_agg(
        jsonb_build_object(
          'row_key', s.interest_id,
          'age', s.age,
          'state', s.state_of_residence,
          'boosted', s.boosted,
          'newest', s.newest_rank = 1,
          'revealed', s.reveal,
          'created_at', s.created_at
        ) || case when s.reveal then jsonb_build_object(
          'id', s.profile_id,
          'first_name', split_part(coalesce(nullif(trim(s.full_name), ''), 'Member'), ' ', 1),
          'full_name', s.full_name,
          'occupation', s.occupation,
          'photo_path', s.photo_paths[1],
          'contact_preference', s.contact_preference,
          'has_badge', coalesce((s.badge ->> 'has_badge')::boolean, false),
          'badge_color', s.badge ->> 'badge_color',
          'badge_check_color', s.badge ->> 'badge_check_color',
          'badge_name', s.badge ->> 'badge_name',
          'plan_name', s.badge ->> 'plan_name'
        ) else '{}'::jsonb end
        order by s.boosted desc, s.created_at desc, s.interest_id desc
      )
      from shown s
    ), '[]'::jsonb),
    c.total_count,
    c.unseen_count
  into v_rows, v_total, v_unseen
  from counters c;

  return jsonb_build_object(
    'ok', true,
    'rows', v_rows,
    'total_count', v_total,
    'unseen_count', v_unseen,
    'unlocked', v_unlocked,
    'viewer_is_woman', v_female,
    'women_see_likes_free', v_women_free,
    'newest_like_free', v_newest_free
  );
end;
$$;

revoke all on function public.get_my_likes() from public, anon;
grant execute on function public.get_my_likes() to authenticated;

-- ----------------------------------------------------------------------------
-- 5. The cheap count for the bottom-nav bubble
-- ----------------------------------------------------------------------------
create or replace function public.my_likes_count()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_seen timestamptz;
  v_total integer := 0;
  v_unseen integer := 0;
begin
  if v_uid is null then
    return jsonb_build_object('total_count', 0, 'unseen_count', 0);
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    return jsonb_build_object('total_count', 0, 'unseen_count', 0);
  end if;

  v_seen := (select k.seen_at from public.likes_seen k where k.user_id = v_uid);

  select
    count(*)::integer,
    count(*) filter (where i.created_at > coalesce(v_seen, 'epoch'::timestamptz))::integer
  into v_total, v_unseen
  from public.interests i
  join public.profiles p on p.id = i.sender_profile_id
  where i.receiver_profile_id = v_me.id
    and i.status in ('pending', 'admin_reviewing')
    and p.id <> v_me.id
    and p.user_id is not null
    and p.gender <> v_me.gender
    and p.status in ('submitted', 'pending', 'approved')
    and p.consent_sharing is true
    and p.submitted_at is not null
    and not public.members_blocked(v_me.id, p.id)
    and not public.members_connected(v_me.id, p.id)
    and not exists (
      select 1 from public.interests j
      where j.sender_profile_id = v_me.id
        and j.receiver_profile_id = p.id
        and j.status in ('pending', 'accepted', 'admin_reviewing', 'admin_approved')
    )
    and not exists (
      select 1 from public.likes_passed lp
      where lp.user_id = v_uid and lp.passed_user_id = p.user_id
    );

  return jsonb_build_object('total_count', v_total, 'unseen_count', v_unseen);
end;
$$;

revoke all on function public.my_likes_count() from public, anon;
grant execute on function public.my_likes_count() to authenticated;

-- ----------------------------------------------------------------------------
-- 6. People where the interest is mutual (both sent to each other)
-- ----------------------------------------------------------------------------
create or replace function public.get_my_matches()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_rows jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    return jsonb_build_object('ok', false, 'rows', '[]'::jsonb);
  end if;

  select coalesce(jsonb_agg(entry.row order by entry.last_at desc), '[]'::jsonb)
  into v_rows
  from (
    select
      greatest(
        coalesce((
          select max(i.created_at) from public.interests i
          where i.sender_profile_id = v_me.id and i.receiver_profile_id = p.id
        ), 'epoch'::timestamptz),
        coalesce((
          select max(i.created_at) from public.interests i
          where i.sender_profile_id = p.id and i.receiver_profile_id = v_me.id
        ), 'epoch'::timestamptz)
      ) as last_at,
      jsonb_build_object(
        'row_key', p.id,
        'profile_id', p.id,
        'revealed', true,
        'full_name', p.full_name,
        'first_name', split_part(coalesce(nullif(trim(p.full_name), ''), 'Member'), ' ', 1),
        'age', p.age,
        'occupation', p.occupation,
        'state', p.state_of_residence,
        'photo_path', p.photo_paths[1],
        'contact_preference', p.contact_preference,
        'has_badge', coalesce((bs.s ->> 'has_badge')::boolean, false),
        'badge_color', bs.s ->> 'badge_color',
        'badge_check_color', bs.s ->> 'badge_check_color',
        'badge_name', bs.s ->> 'badge_name',
        'plan_name', bs.s ->> 'plan_name'
      ) as row
    from public.profiles p
    cross join lateral (select public.badge_status(p.user_id) as s) bs
    where p.id <> v_me.id
      and p.user_id is not null
      and p.status in ('submitted', 'pending', 'approved')
      and not public.members_blocked(v_me.id, p.id)
      and exists (
        select 1 from public.interests i
        where i.sender_profile_id = v_me.id
          and i.receiver_profile_id = p.id
          and i.status in ('pending', 'accepted', 'admin_reviewing', 'admin_approved')
      )
      and exists (
        select 1 from public.interests i
        where i.sender_profile_id = p.id
          and i.receiver_profile_id = v_me.id
          and i.status in ('pending', 'accepted', 'admin_reviewing', 'admin_approved')
      )
  ) entry;

  return jsonb_build_object('ok', true, 'rows', v_rows);
end;
$$;

revoke all on function public.get_my_matches() from public, anon;
grant execute on function public.get_my_matches() to authenticated;

-- ----------------------------------------------------------------------------
-- 7. Opening the page marks the likes as seen
-- ----------------------------------------------------------------------------
create or replace function public.mark_my_likes_seen()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  insert into public.likes_seen (user_id, seen_at)
  values (v_uid, now())
  on conflict (user_id) do update set seen_at = now();

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.mark_my_likes_seen() from public, anon;
grant execute on function public.mark_my_likes_seen() to authenticated;

-- ----------------------------------------------------------------------------
-- 8. Passing: hides the sender from my Likes list, silently
-- ----------------------------------------------------------------------------
create or replace function public.pass_like(p_profile_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_target public.profiles;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_target from public.profiles where id = p_profile_id;
  if v_target.id is null
     or v_target.user_id is null
     or v_target.user_id = v_uid then
    return jsonb_build_object('ok', false, 'error', 'profile_not_found');
  end if;

  insert into public.likes_passed (user_id, passed_user_id)
  values (v_uid, v_target.user_id)
  on conflict (user_id, passed_user_id) do nothing;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.pass_like(uuid) from public, anon;
grant execute on function public.pass_like(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 9. "It's a match!" on the other member's bell (and push)
--    Reuses the existing notify_user writer and the existing
--    interest_accepted notification type. Sent once per pair.
-- ----------------------------------------------------------------------------
create or replace function public.notify_like_match(p_profile_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_target public.profiles;
  v_first text;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  select * into v_target from public.profiles where id = p_profile_id;
  if v_me.id is null or v_target.user_id is null or v_target.id = v_me.id then
    return jsonb_build_object('ok', false);
  end if;

  if exists (
    select 1 from public.notifications n
    where n.user_id = v_target.user_id
      and n.type = 'interest_accepted'
      and n.actor_profile_id = v_me.id
  ) then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  v_first := split_part(coalesce(nullif(trim(v_me.full_name), ''), 'A member'), ' ', 1);

  perform public.notify_user(
    v_target.user_id,
    'interest_accepted',
    'It''s a match! 🎉',
    v_first || ' is interested too. You can now connect on WhatsApp.',
    v_me.id,
    null,
    '/interests'
  );

  return jsonb_build_object('ok', true, 'sent', true);
end;
$$;

revoke all on function public.notify_like_match(uuid) from public, anon;
grant execute on function public.notify_like_match(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 10. Admin switches (admin settings screen)
-- ----------------------------------------------------------------------------
create or replace function public.admin_likes_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'ok', true,
    'women_see_likes_free', coalesce(
      (select lower(trim(s.value)) = 'true'
         from public.app_settings s where s.key = 'women_see_likes_free'), false),
    'newest_like_free', coalesce(
      (select lower(trim(s.value)) = 'true'
         from public.app_settings s where s.key = 'newest_like_free'), true)
  );
end;
$$;

revoke all on function public.admin_likes_settings() from public, anon;
grant execute on function public.admin_likes_settings() to authenticated;

create or replace function public.admin_set_likes_settings(
  p_women_free boolean,
  p_newest_free boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := auth.jwt() ->> 'email';
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  insert into public.app_settings (key, value, updated_at, updated_by)
  values (
    'women_see_likes_free',
    case when coalesce(p_women_free, false) then 'true' else 'false' end,
    now(),
    v_email
  )
  on conflict (key) do update
    set value = excluded.value,
        updated_at = now(),
        updated_by = excluded.updated_by;

  insert into public.app_settings (key, value, updated_at, updated_by)
  values (
    'newest_like_free',
    case when coalesce(p_newest_free, true) then 'true' else 'false' end,
    now(),
    v_email
  )
  on conflict (key) do update
    set value = excluded.value,
        updated_at = now(),
        updated_by = excluded.updated_by;

  return jsonb_build_object(
    'ok', true,
    'women_see_likes_free', coalesce(p_women_free, false),
    'newest_like_free', coalesce(p_newest_free, true)
  );
end;
$$;

revoke all on function public.admin_set_likes_settings(boolean, boolean) from public, anon;
grant execute on function public.admin_set_likes_settings(boolean, boolean) to authenticated;
