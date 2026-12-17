-- ============================================================================
-- Online presence: last_seen_at + "show online status to members" knob (OFF).
-- Additive only. No existing column/policy/function is dropped; mate_feed and
-- member_mate_detail gain one boolean field, and the new RPCs are additive.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Safety copy
-- ----------------------------------------------------------------------------
create schema if not exists backups;

do $$
begin
  if to_regclass('backups.profiles_last_seen_20261218') is null then
    execute 'create table backups.profiles_last_seen_20261218 as select id, user_id from public.profiles';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 1. Column + index
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists last_seen_at timestamptz;

create index if not exists profiles_last_seen_at_idx
  on public.profiles (last_seen_at desc);

-- ----------------------------------------------------------------------------
-- 2. Knob (ships OFF)
-- ----------------------------------------------------------------------------
insert into public.app_settings (key, value)
values ('show_online_status_to_members', 'false')
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- 3. Member writes only their own last_seen_at, via this RPC
-- ----------------------------------------------------------------------------
create or replace function public.touch_presence()
returns void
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
  update public.profiles
     set last_seen_at = now()
   where user_id = v_uid;
end;
$$;

revoke all on function public.touch_presence() from public, anon;
grant execute on function public.touch_presence() to authenticated;

-- ----------------------------------------------------------------------------
-- 4. Member-facing online feed (gated by the knob; empty when OFF)
-- ----------------------------------------------------------------------------
create or replace function public.online_now_feed(
  p_state text,
  p_limit integer,
  p_verified_only boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_enabled boolean := false;
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 60);
  v_state text := nullif(trim(coalesce(p_state, '')), '');
begin
  perform public.assert_member_access();

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    raise exception 'profile_required' using errcode = '22023';
  end if;

  select (value = 'true') into v_enabled
    from public.app_settings where key = 'show_online_status_to_members';
  if not coalesce(v_enabled, false) then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id,
      'full_name', p.full_name,
      'age', p.age,
      'gender', p.gender,
      'state_of_residence', p.state_of_residence,
      'country_of_residence', p.country_of_residence,
      'occupation', p.occupation,
      'photo_path', p.photo_paths[1],
      'created_at', p.submitted_at,
      'gift', false,
      'opened', true,
      'boosted', false,
      'verified', public.member_has_badge(p.user_id),
      'unlocked', true,
      'online', true
    ) order by p.last_seen_at desc nulls last)
    from public.profiles p
    where p.id <> v_me.id
      and p.gender <> v_me.gender
      and p.status in ('submitted', 'pending', 'approved')
      and p.consent_sharing is true
      and p.submitted_at is not null
      and p.last_seen_at is not null
      and p.last_seen_at > now() - interval '2 minutes'
      and not public.members_blocked(v_me.id, p.id)
      and (v_state is null or public.mate_state_key(p.state_of_residence) = public.mate_state_key(v_state))
      and (p_verified_only is not true or public.member_has_badge(p.user_id))
    limit v_limit
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.online_now_feed(text, integer, boolean) from public, anon;
grant execute on function public.online_now_feed(text, integer, boolean) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. mate_feed gains an `online` boolean (knob-gated; no exact timestamp)
-- ----------------------------------------------------------------------------
create or replace function public.mate_feed(
  p_state text default null,
  p_limit integer default 200,
  p_verified_only boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_used integer := 0;
  v_allowance integer := 0;
  v_limit integer := least(greatest(coalesce(p_limit, 200), 1), 400);
  v_state text := nullif(trim(coalesce(p_state, '')), '');
  v_bucket text := (floor(extract(epoch from clock_timestamp()) / 300))::bigint::text;
  v_online_enabled boolean := false;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    raise exception 'profile_required' using errcode = '22023';
  end if;

  select used, allowance into v_used, v_allowance from public.member_allowance;
  v_used := coalesce(v_used, 0);
  v_allowance := coalesce(v_allowance, 0);

  select (value = 'true') into v_online_enabled
    from public.app_settings where key = 'show_online_status_to_members';

  return coalesce((
    select jsonb_agg(
      entry.card
      order by entry.boosted desc, entry.boost_rank, entry.verified desc, entry.submitted_at desc, entry.profile_id desc
    )
    from (
      select
        jsonb_build_object(
          'id', f.id,
          'full_name', f.full_name,
          'age', f.age,
          'gender', f.gender,
          'state_of_residence', f.state_of_residence,
          'country_of_residence', f.country_of_residence,
          'occupation', f.occupation,
          'religion', f.religion,
          'photo_path', f.photo_path,
          'created_at', f.submitted_at,
          'gift', false,
          'opened', f.opened,
          'boosted', f.boosted,
          'verified', f.verified,
          'unlocked', (f.opened or f.connected or v_used < v_allowance),
          'online', (coalesce(v_online_enabled, false) and f.last_seen_at is not null and f.last_seen_at > now() - interval '2 minutes')
        ) as card,
        f.boosted,
        f.boost_rank,
        f.verified,
        f.submitted_at,
        f.id as profile_id,
        f.last_seen_at
      from (
        select
          s.*,
          s.photo_paths[1] as photo_path,
          exists (
            select 1 from public.member_unlocks u
            where u.user_id = v_uid and u.profile_id = s.id
          ) or exists (
            select 1 from public.member_connections c
            where c.user_id = v_uid and c.profile_id = s.id
          ) as opened,
          exists (
            select 1 from public.member_connections c
            where c.user_id = v_uid and c.profile_id = s.id
          ) as connected,
          (
            coalesce(array_length(s.photo_paths, 1), 0) > 0
            and coalesce(trim(s.bio), '') <> ''
            and exists (
              select 1 from public.boosts b
              where b.user_id = s.user_id
                and b.status = 'active'
                and b.starts_at <= now()
                and b.ends_at > now()
            )
          ) as boosted,
          case
            when exists (
              select 1 from public.boosts b
              where b.user_id = s.user_id
                and b.status = 'active'
                and b.starts_at <= now()
                and b.ends_at > now()
            ) then abs(hashtextextended(s.id::text || v_bucket, 0))
            else 0
          end as boost_rank
        from (
          select p.*, public.member_has_badge(p.user_id) as verified
          from public.profiles p
          where p.id <> v_me.id
            and p.gender <> v_me.gender
            and p.status in ('submitted', 'pending', 'approved')
            and p.consent_sharing is true
            and p.submitted_at is not null
            and not public.members_blocked(v_me.id, p.id)
            and (
              v_state is null
              or public.mate_state_key(p.state_of_residence) = public.mate_state_key(v_state)
            )
            and (p_verified_only is not true or public.member_has_badge(p.user_id))
          order by
            exists (
              select 1 from public.boosts b
              where b.user_id = p.user_id
                and b.status = 'active'
                and b.starts_at <= now()
                and b.ends_at > now()
            ) desc,
            public.member_has_badge(p.user_id) desc,
            p.submitted_at desc,
            p.id desc
          limit v_limit
        ) s
      ) f
    ) entry
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.mate_feed(text, integer, boolean) from public, anon;
grant execute on function public.mate_feed(text, integer, boolean) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. member_mate_detail gains an `online` boolean
-- ----------------------------------------------------------------------------
create or replace function public.member_mate_detail(p_profile_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_target record;
  v_used integer := 0;
  v_allowance integer := 0;
  v_open boolean := false;
  v_online_enabled boolean := false;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    raise exception 'profile_required' using errcode = '22023';
  end if;

  select p.*
  into v_target
  from public.profiles p
  where p.id = p_profile_id
    and p.id <> v_me.id
    and p.status in ('submitted', 'pending', 'approved')
    and p.consent_sharing is true
    and p.gender <> v_me.gender
    and p.submitted_at is not null
    and not public.members_blocked(v_me.id, p.id)
  limit 1;

  if v_target.id is null then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;

  select used, allowance into v_used, v_allowance from public.member_allowance;
  v_used := coalesce(v_used, 0);
  v_allowance := coalesce(v_allowance, 0);

  v_open := public.member_can_open(v_uid, v_target.id);

  select (value = 'true') into v_online_enabled
    from public.app_settings where key = 'show_online_status_to_members';

  if not v_open then
    return jsonb_build_object(
      'locked', true,
      'id', v_target.id,
      'full_name', v_target.full_name,
      'age', v_target.age,
      'occupation', v_target.occupation,
      'state_of_residence', v_target.state_of_residence,
      'country_of_residence', v_target.country_of_residence,
      'photo_paths', to_jsonb(v_target.photo_paths),
      'contact_preference', v_target.contact_preference,
      'has_account', v_target.user_id is not null,
      'verified', public.member_has_badge(v_target.user_id),
      'online', (coalesce(v_online_enabled, false) and v_target.last_seen_at is not null and v_target.last_seen_at > now() - interval '2 minutes'),
      'unlocks_used', v_used,
      'unlocks_allowance', v_allowance,
      'subscription_active', exists (select 1 from public.member_membership where active)
    );
  end if;

  return jsonb_build_object(
    'locked', false,
    'id', v_target.id,
    'full_name', v_target.full_name,
    'age', v_target.age,
    'gender', v_target.gender,
    'occupation', v_target.occupation,
    'state_of_origin', v_target.state_of_origin,
    'state_of_residence', v_target.state_of_residence,
    'country_of_residence', v_target.country_of_residence,
    'religion', v_target.religion,
    'denomination', v_target.denomination,
    'education', v_target.education,
    'genotype', v_target.genotype,
    'bio', v_target.bio,
    'photo_paths', to_jsonb(v_target.photo_paths),
    'contact_preference', v_target.contact_preference,
    'has_account', v_target.user_id is not null,
    'verified', public.member_has_badge(v_target.user_id),
    'online', (coalesce(v_online_enabled, false) and v_target.last_seen_at is not null and v_target.last_seen_at > now() - interval '2 minutes'),
    'created_at', v_target.submitted_at,
    'unlocks_used', v_used,
    'unlocks_allowance', v_allowance,
    'subscription_active', exists (select 1 from public.member_membership where active)
  );
end;
$function$;

revoke all on function public.member_mate_detail(uuid) from public, anon;
grant execute on function public.member_mate_detail(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. Admin RPCs
-- ----------------------------------------------------------------------------
create or replace function public.admin_set_show_online_status(p_enabled boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.assert_admin();
  insert into public.app_settings (key, value, updated_at, updated_by)
  values ('show_online_status_to_members', case when p_enabled then 'true' else 'false' end, now(), auth.jwt() ->> 'email')
  on conflict (key) do update
    set value = excluded.value,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.admin_set_show_online_status(boolean) from public, anon;
grant execute on function public.admin_set_show_online_status(boolean) to authenticated;

create or replace function public.admin_online_overview()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_enabled boolean := false;
begin
  perform public.assert_admin();
  select (value = 'true') into v_enabled from public.app_settings where key = 'show_online_status_to_members';
  return jsonb_build_object(
    'enabled', coalesce(v_enabled, false),
    'online', (select count(*) from public.profiles where last_seen_at > now() - interval '2 minutes'),
    'active_today', (select count(*) from public.profiles where last_seen_at > now() - interval '1 day'),
    'offline', (select count(*) from public.profiles where last_seen_at is null or last_seen_at <= now() - interval '2 minutes'),
    'total', (select count(*) from public.profiles)
  );
end;
$$;

revoke all on function public.admin_online_overview() from public, anon;
grant execute on function public.admin_online_overview() to authenticated;

create or replace function public.admin_online_members(p_filter text, p_search text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_filter text := coalesce(nullif(trim(p_filter), ''), 'all');
  v_search text := nullif(trim(coalesce(p_search, '')), '');
begin
  perform public.assert_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id,
      'full_name', p.full_name,
      'gender', p.gender,
      'state', p.state_of_residence,
      'last_seen_at', p.last_seen_at,
      'status', case
        when p.last_seen_at > now() - interval '2 minutes' then 'online'
        when p.last_seen_at > now() - interval '1 hour' then 'recent'
        else 'offline'
      end
    ) order by p.last_seen_at desc nulls last)
    from public.profiles p
    where
      (v_filter = 'all'
       or (v_filter = 'online' and p.last_seen_at > now() - interval '2 minutes')
       or (v_filter = 'offline' and (p.last_seen_at is null or p.last_seen_at <= now() - interval '2 minutes')))
      and (v_search is null
           or p.full_name ilike '%' || v_search || '%'
           or p.state_of_residence ilike '%' || v_search || '%')
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_online_members(text, text) from public, anon;
grant execute on function public.admin_online_members(text, text) to authenticated;
