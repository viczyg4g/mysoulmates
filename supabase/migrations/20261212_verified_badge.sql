-- ============================================================================
-- Verified badge: automatic with every paid plan, for as long as the plan lasts
--
-- Additive only. Affected tables are copied into `backups` first. No row is
-- deleted. The badge is never decided in the browser: `badge_status` is the one
-- server-side source of truth, and "paid" comes from the plan's price, never
-- from a plan name or a hard-coded list.
-- ============================================================================

create schema if not exists backups;

do $$
begin
  if to_regclass('backups.plans_20261212') is null then
    execute 'create table backups.plans_20261212 as select * from public.plans';
  end if;
  if to_regclass('backups.payments_20261212') is null then
    execute 'create table backups.payments_20261212 as select * from public.payments';
  end if;
  if to_regclass('backups.manual_memberships_20261212') is null then
    execute 'create table backups.manual_memberships_20261212 as select * from public.manual_memberships';
  end if;
  if to_regclass('backups.notifications_20261212') is null then
    execute 'create table backups.notifications_20261212 as select * from public.notifications';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 1. What counts as a paid plan, and the editable badge name
-- ----------------------------------------------------------------------------
-- Derived, so a plan added in admin is paid (and carries the badge) the moment
-- its price is above zero. Nobody has to remember a flag.
alter table public.plans
  add column if not exists is_paid boolean generated always as (price_ngn > 0) stored;

create table if not exists public.app_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

insert into public.app_settings (key, value)
values ('badge_name', 'Verified member')
on conflict (key) do nothing;

alter table public.app_settings enable row level security;

drop policy if exists "members read app settings" on public.app_settings;
create policy "members read app settings"
  on public.app_settings for select
  to authenticated
  using (true);

revoke all on public.app_settings from anon;
grant select on public.app_settings to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Admin overrides: hide a badge, restore it, or move the plan end date
-- ----------------------------------------------------------------------------
create table if not exists public.member_badge_overrides (
  user_id uuid primary key references auth.users (id) on delete cascade,
  hidden boolean not null default false,
  hidden_at timestamptz,
  hidden_by text,
  ends_at_overridden boolean not null default false,
  plan_ends_at timestamptz,
  ends_at_updated_at timestamptz,
  ends_at_updated_by text,
  updated_at timestamptz not null default now()
);

alter table public.member_badge_overrides enable row level security;

drop policy if exists "members read own badge override" on public.member_badge_overrides;
create policy "members read own badge override"
  on public.member_badge_overrides for select
  to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

revoke all on public.member_badge_overrides from anon;
grant select on public.member_badge_overrides to authenticated;

-- ----------------------------------------------------------------------------
-- 3. The one badge decision, used by every screen and by the feed
-- ----------------------------------------------------------------------------
create or replace function public.badge_status(p_user_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller uuid := auth.uid();
  v_target uuid := coalesce(p_user_id, auth.uid());
  v_profile public.profiles;
  v_self boolean := false;
  v_hidden boolean := false;
  v_ends_overridden boolean := false;
  v_override_ends timestamptz;
  v_started timestamptz;
  v_ends timestamptz;
  v_plan text;
  v_total integer;
  v_days integer;
begin
  if v_target is null then
    return jsonb_build_object(
      'has_badge', false,
      'plan_name', null,
      'starts_at', null,
      'ends_at', null,
      'days_left', null,
      'total_days', null,
      'hidden_by_admin', false,
      'has_paid_plan', false
    );
  end if;

  v_self := v_caller is not null and v_caller = v_target;

  select * into v_profile from public.profiles where user_id = v_target limit 1;

  select o.hidden, o.ends_at_overridden, o.plan_ends_at
  into v_hidden, v_ends_overridden, v_override_ends
  from public.member_badge_overrides o
  where o.user_id = v_target;

  v_hidden := coalesce(v_hidden, false);
  v_ends_overridden := coalesce(v_ends_overridden, false);

  -- The member's own paid subscription, decided from the plan's data:
  --   * paid transaction (status paid), plan price above zero
  --   * still inside its own end date, or a plan with no fixed end
  --   * a plan with no fixed number of days stays active with no countdown
  select c.started_at, c.ends_at, c.plan_name, c.duration_days
  into v_started, v_ends, v_plan, v_total
  from (
    select
      pay.paid_at as started_at,
      case
        when v_ends_overridden then v_override_ends
        when pl.duration_days is null then null
        else pay.paid_at + make_interval(days => pl.duration_days)
      end as ends_at,
      pl.name as plan_name,
      pl.duration_days
    from public.payments pay
    join public.plans pl on pl.id = pay.plan_id
    where pay.status = 'paid'
      and pay.paid_at is not null
      and coalesce(pl.is_paid, pl.price_ngn > 0)
      and (
        (v_profile.payment_id is not null and pay.id = v_profile.payment_id)
        or (v_profile.lead_id is not null and pay.lead_id = v_profile.lead_id)
        or (
          v_self
          and exists (
            select 1
            from public.leads l
            where l.id = pay.lead_id
              and lower(l.email) = lower(nullif(auth.jwt() ->> 'email', ''))
          )
        )
      )

    union all

    select
      mm.granted_at,
      case when v_ends_overridden then v_override_ends else mm.expires_at end,
      pl.name,
      pl.duration_days
    from public.manual_memberships mm
    join public.profiles p on p.id = mm.profile_id
    join public.plans pl on pl.id = mm.plan_id
    where p.user_id = v_target
      and mm.revoked_at is null
      and coalesce(pl.is_paid, pl.price_ngn > 0)
  ) c
  where (c.ends_at is null or c.ends_at > now())
    and not v_hidden
  order by c.ends_at desc nulls first, c.started_at desc nulls last
  limit 1;

  if v_plan is not null and v_ends is not null then
    v_days := greatest(ceiling(extract(epoch from (v_ends - now())) / 86400.0)::integer, 0);
  else
    v_days := null;
  end if;

  return jsonb_build_object(
    'has_badge', v_plan is not null,
    'plan_name', case when v_self or public.is_admin() then v_plan else null end,
    'starts_at', v_started,
    'ends_at', v_ends,
    'days_left', case when v_plan is not null then v_days else null end,
    'total_days', case when v_plan is not null then v_total else null end,
    'hidden_by_admin', v_hidden,
    'has_paid_plan', v_plan is not null
  );
end;
$$;

revoke all on function public.badge_status(uuid) from public, anon;
grant execute on function public.badge_status(uuid) to authenticated;

-- Cheap boolean for feeds and lists (never exposes the plan name).
create or replace function public.member_has_badge(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((public.badge_status(p_user_id) ->> 'has_badge')::boolean, false)
$$;

revoke all on function public.member_has_badge(uuid) from public, anon;
grant execute on function public.member_has_badge(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. Admin functions (is_admin() is checked on the server, never trusted here)
-- ----------------------------------------------------------------------------
create or replace function public.admin_set_badge_name(p_name text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text := nullif(trim(coalesce(p_name, '')), '');
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  if v_name is null or char_length(v_name) > 40 then
    return jsonb_build_object('ok', false, 'error', 'invalid_name');
  end if;

  insert into public.app_settings (key, value, updated_at, updated_by)
  values ('badge_name', v_name, now(), auth.jwt() ->> 'email')
  on conflict (key) do update
    set value = excluded.value,
        updated_at = now(),
        updated_by = excluded.updated_by;

  return jsonb_build_object('ok', true, 'badge_name', v_name);
end;
$$;

revoke all on function public.admin_set_badge_name(text) from public, anon;
grant execute on function public.admin_set_badge_name(text) to authenticated;

create or replace function public.admin_badge_overview(p_profile_ids uuid[] default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(entry.row order by entry.full_name)
    from (
      select
        p.full_name,
        jsonb_build_object(
          'profile_id', p.id,
          'user_id', p.user_id,
          'full_name', p.full_name,
          'has_badge', coalesce((b.s ->> 'has_badge')::boolean, false),
          'plan_name', b.s ->> 'plan_name',
          'ends_at', b.s ->> 'ends_at',
          'days_left', (b.s ->> 'days_left')::integer,
          'total_days', (b.s ->> 'total_days')::integer,
          'hidden_by_admin', coalesce((b.s ->> 'hidden_by_admin')::boolean, false),
          'has_paid_plan', coalesce((b.s ->> 'has_paid_plan')::boolean, false)
        ) as row
      from public.profiles p
      cross join lateral (select public.badge_status(p.user_id) as s) b
      where p.user_id is not null
        and (p_profile_ids is null or p.id = any (p_profile_ids))
    ) entry
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_badge_overview(uuid[]) from public, anon;
grant execute on function public.admin_badge_overview(uuid[]) to authenticated;

create or replace function public.admin_set_member_badge(p_user_id uuid, p_hidden boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  if p_user_id is null then
    return jsonb_build_object('ok', false, 'error', 'missing_user');
  end if;

  insert into public.member_badge_overrides (user_id, hidden, hidden_at, hidden_by, updated_at)
  values (p_user_id, coalesce(p_hidden, false), case when coalesce(p_hidden, false) then now() end, auth.jwt() ->> 'email', now())
  on conflict (user_id) do update
    set hidden = excluded.hidden,
        hidden_at = case when excluded.hidden then now() else null end,
        hidden_by = excluded.hidden_by,
        updated_at = now();

  return jsonb_build_object('ok', true, 'hidden', coalesce(p_hidden, false));
end;
$$;

revoke all on function public.admin_set_member_badge(uuid, boolean) from public, anon;
grant execute on function public.admin_set_member_badge(uuid, boolean) to authenticated;

create or replace function public.admin_set_member_plan_end(
  p_user_id uuid,
  p_ends_at timestamptz default null,
  p_clear boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  if p_user_id is null then
    return jsonb_build_object('ok', false, 'error', 'missing_user');
  end if;

  insert into public.member_badge_overrides (
    user_id, ends_at_overridden, plan_ends_at, ends_at_updated_at, ends_at_updated_by, updated_at
  ) values (
    p_user_id,
    not coalesce(p_clear, false),
    case when coalesce(p_clear, false) then null else p_ends_at end,
    now(),
    auth.jwt() ->> 'email',
    now()
  )
  on conflict (user_id) do update
    set ends_at_overridden = excluded.ends_at_overridden,
        plan_ends_at = excluded.plan_ends_at,
        ends_at_updated_at = now(),
        ends_at_updated_by = excluded.ends_at_updated_by,
        updated_at = now();

  return jsonb_build_object('ok', true, 'badge', public.badge_status(p_user_id));
end;
$$;

revoke all on function public.admin_set_member_plan_end(uuid, timestamptz, boolean) from public, anon;
grant execute on function public.admin_set_member_plan_end(uuid, timestamptz, boolean) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. Discovery: boosted first, then badge members, then everyone else
--    Every eligibility rule (opposite gender, blocks, status, consent) is
--    untouched; only the ordering and an optional "verified only" filter are new.
-- ----------------------------------------------------------------------------
drop function if exists public.mate_feed(text, integer);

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
          'photo_path', f.photo_paths[1],
          'created_at', f.submitted_at,
          'gift', false,
          'opened', f.opened,
          'boosted', f.boosted,
          'verified', f.verified,
          'unlocked', (f.opened or f.connected or v_used < v_allowance)
        ) as card,
        f.boosted,
        f.boost_rank,
        f.verified,
        f.submitted_at,
        f.id as profile_id
      from (
        select
          s.*,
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

drop function if exists public.search_mates(integer, integer, text[], text[], text, text, integer);

create or replace function public.search_mates(
  p_min_age integer default null,
  p_max_age integer default null,
  p_states text[] default null,
  p_genotypes text[] default null,
  p_religion text default null,
  p_keywords text default null,
  p_limit integer default 60,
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
  v_keywords text[];
  v_limit integer := least(greatest(coalesce(p_limit, 60), 1), 120);
  v_bucket text := (floor(extract(epoch from clock_timestamp()) / 300))::bigint::text;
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

  if coalesce(trim(p_keywords), '') <> '' then
    select array_agg(lower(token))
    into v_keywords
    from unnest(regexp_split_to_array(trim(p_keywords), '\s+')) as token
    where length(trim(token)) > 1;
  end if;

  return coalesce((
    select jsonb_agg(
      entry.card
      order by entry.boosted desc, entry.boost_rank, entry.verified desc, entry.submitted_at desc, entry.profile_id desc
    )
    from (
      select
        jsonb_build_object(
          'id', r.id,
          'full_name', r.full_name,
          'age', r.age,
          'gender', r.gender,
          'state_of_residence', r.state_of_residence,
          'country_of_residence', r.country_of_residence,
          'occupation', r.occupation,
          'religion', r.religion,
          'photo_path', r.photo_paths[1],
          'created_at', r.submitted_at,
          'opened', r.opened,
          'boosted', r.boosted,
          'verified', r.verified,
          'unlocked', (r.opened or v_used < v_allowance),
          'genotype', case when (r.opened or v_used < v_allowance) then r.genotype end
        ) as card,
        r.boosted,
        r.boost_rank,
        r.verified,
        r.submitted_at,
        r.id as profile_id
      from (
        select
          ranked.*,
          exists (
            select 1 from public.member_unlocks u
            where u.user_id = v_uid and u.profile_id = ranked.id
          ) or exists (
            select 1 from public.member_connections c
            where c.user_id = v_uid and c.profile_id = ranked.id
          ) as opened,
          (
            coalesce(array_length(ranked.photo_paths, 1), 0) > 0
            and coalesce(trim(ranked.bio), '') <> ''
            and exists (
              select 1 from public.boosts b
              where b.user_id = ranked.user_id
                and b.status = 'active'
                and b.starts_at <= now()
                and b.ends_at > now()
            )
          ) as boosted,
          case
            when exists (
              select 1 from public.boosts b
              where b.user_id = ranked.user_id
                and b.status = 'active'
                and b.starts_at <= now()
                and b.ends_at > now()
            ) then abs(hashtextextended(ranked.id::text || v_bucket, 0))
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
            and (p_min_age is null or p.age >= p_min_age)
            and (p_max_age is null or p.age <= p_max_age)
            and (
              p_states is null or cardinality(p_states) = 0
              or exists (
                select 1
                from unnest(p_states) as wanted(value)
                where public.mate_state_key(p.state_of_residence) = public.mate_state_key(wanted.value)
              )
            )
            and (
              p_genotypes is null or cardinality(p_genotypes) = 0
              or p.genotype = any (p_genotypes)
            )
            and (
              coalesce(trim(p_religion), '') = ''
              or lower(coalesce(p.religion, '')) = lower(trim(p_religion))
            )
            and (
              v_keywords is null
              or not exists (
                select 1
                from unnest(v_keywords) as kw(term)
                where not (
                  lower(p.full_name) like '%' || kw.term || '%'
                  or lower(coalesce(p.occupation, '')) like '%' || kw.term || '%'
                  or lower(coalesce(p.bio, '')) like '%' || kw.term || '%'
                  or lower(coalesce(p.education, '')) like '%' || kw.term || '%'
                  or lower(coalesce(p.state_of_origin, '')) like '%' || kw.term || '%'
                  or lower(coalesce(p.denomination, '')) like '%' || kw.term || '%'
                )
              )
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
        ) ranked
      ) r
    ) entry
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.search_mates(integer, integer, text[], text[], text, text, integer, boolean) from public, anon;
grant execute on function public.search_mates(integer, integer, text[], text[], text, text, integer, boolean) to authenticated;

create or replace function public.mate_match(
  p_limit integer default 4,
  p_state text default null,
  p_genotype text default null,
  p_min_age integer default null,
  p_max_age integer default null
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
  v_limit integer := least(greatest(coalesce(p_limit, 4), 1), 12);
  v_pref_state text := nullif(trim(coalesce(p_state, '')), '');
  v_pref_genotype text := nullif(upper(trim(coalesce(p_genotype, ''))), '');
  v_bucket text := (floor(extract(epoch from clock_timestamp()) / 300))::bigint::text;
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

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'full_name', s.full_name,
        'age', s.age,
        'gender', s.gender,
        'state_of_residence', s.state_of_residence,
        'country_of_residence', s.country_of_residence,
        'occupation', s.occupation,
        'religion', s.religion,
        'photo_path', s.photo_paths[1],
        'created_at', s.submitted_at,
        'score', s.score,
        'reasons', s.reasons,
        'opened', s.opened,
        'boosted', s.boosted,
        'verified', s.verified,
        'unlocked', (s.opened or v_used < v_allowance),
        'genotype', case when (s.opened or v_used < v_allowance) then s.genotype end
      )
      order by s.boosted desc, s.boost_rank, s.verified desc, s.score desc, s.submitted_at desc, s.id desc
    )
    from (
      select
        r.*,
        exists (
          select 1 from public.member_unlocks u
          where u.user_id = v_uid and u.profile_id = r.id
        ) or exists (
          select 1 from public.member_connections c
          where c.user_id = v_uid and c.profile_id = r.id
        ) as opened
      from (
        select
          c.*,
          (
            case
              when public.mate_state_key(c.state_of_residence) = public.mate_state_key(v_me.state_of_residence)
                then 40 else 0
            end
            + case
                when public.mate_state_key(c.state_of_origin) = public.mate_state_key(v_me.state_of_residence)
                  then 12 else 0
              end
            + public.mate_genotype_score(v_me.genotype, c.genotype)
            + case
                when lower(coalesce(c.religion, '')) <> ''
                  and lower(coalesce(c.religion, '')) = lower(coalesce(v_me.religion, ''))
                  then 14 else 0
              end
            + case
                when lower(coalesce(c.denomination, '')) <> ''
                  and lower(coalesce(c.denomination, '')) = lower(coalesce(v_me.denomination, ''))
                  then 6 else 0
              end
            + greatest(0, 14 - least(abs(c.age - v_me.age), 14))
            + case
                when v_pref_state is not null
                  and public.mate_state_key(c.state_of_residence) = public.mate_state_key(v_pref_state)
                  then 30 else 0
              end
            + case
                when v_pref_genotype is not null
                  and upper(coalesce(c.genotype, '')) = v_pref_genotype
                  then 18 else 0
              end
            + case
                when p_min_age is null and p_max_age is null then 0
                when c.age >= coalesce(p_min_age, 18) and c.age <= coalesce(p_max_age, 120) then 12
                else -10
              end
          )::integer as score,
          coalesce((
            select jsonb_agg(entry.reason order by entry.ord)
            from (values
              (1, case
                    when public.mate_state_key(c.state_of_residence) = public.mate_state_key(v_me.state_of_residence)
                      then 'Lives in ' || c.state_of_residence
                  end),
              (2, case
                    when public.mate_state_key(c.state_of_origin) = public.mate_state_key(v_me.state_of_residence)
                      then 'Also from ' || c.state_of_origin
                  end),
              (3, case
                    when public.mate_genotype_score(v_me.genotype, c.genotype) = 28
                      then 'Genotype-safe pair'
                  end),
              (4, case
                    when lower(coalesce(c.religion, '')) <> ''
                      and lower(coalesce(c.religion, '')) = lower(coalesce(v_me.religion, ''))
                      then 'Shares your faith'
                  end),
              (5, case
                    when abs(c.age - v_me.age) <= 4 then 'Close in age'
                  end),
              (6, case
                    when v_pref_state is not null
                      and public.mate_state_key(c.state_of_residence) = public.mate_state_key(v_pref_state)
                      then 'In ' || c.state_of_residence
                  end)
            ) as entry(ord, reason)
            where entry.reason is not null
          ), '[]'::jsonb) as reasons,
          (
            coalesce(array_length(c.photo_paths, 1), 0) > 0
            and coalesce(trim(c.bio), '') <> ''
            and exists (
              select 1 from public.boosts b
              where b.user_id = c.user_id
                and b.status = 'active'
                and b.starts_at <= now()
                and b.ends_at > now()
            )
          ) as boosted,
          case
            when exists (
              select 1 from public.boosts b
              where b.user_id = c.user_id
                and b.status = 'active'
                and b.starts_at <= now()
                and b.ends_at > now()
            ) then abs(hashtextextended(c.id::text || v_bucket, 0))
            else 0
          end as boost_rank,
          public.member_has_badge(c.user_id) as verified
        from public.profiles c
        where c.id <> v_me.id
          and c.gender <> v_me.gender
          and c.status in ('submitted', 'pending', 'approved')
          and c.consent_sharing is true
          and c.submitted_at is not null
          and not public.members_blocked(v_me.id, c.id)
        order by boosted desc, boost_rank, verified desc, score desc, c.submitted_at desc, c.id desc
        limit v_limit
      ) r
    ) s
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.mate_match(integer, text, text, integer, integer) from public, anon;
grant execute on function public.mate_match(integer, text, text, integer, integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. The badge travels with every profile payload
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
    'created_at', v_target.submitted_at,
    'unlocks_used', v_used,
    'unlocks_allowance', v_allowance,
    'subscription_active', exists (select 1 from public.member_membership where active)
  );
end;
$function$;

revoke all on function public.member_mate_detail(uuid) from public, anon;
grant execute on function public.member_mate_detail(uuid) to authenticated;

create or replace function public.my_interests()
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_uid uuid := auth.uid();
  v_me uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  v_me := public.my_profile_id();
  if v_me is null then
    return jsonb_build_object('received', '[]'::jsonb, 'sent', '[]'::jsonb, 'connected', '[]'::jsonb);
  end if;

  update public.interests
  set status = 'expired'
  where status = 'pending' and expires_at < now();

  return jsonb_build_object(
    'received', coalesce((
      select jsonb_agg(item order by item->>'created_at' desc)
      from (
        select jsonb_build_object(
          'interest_id', i.id,
          'status', i.status,
          'type', i.type,
          'note', i.note,
          'created_at', i.created_at,
          'profile_id', p.id,
          'full_name', p.full_name,
          'age', p.age,
          'occupation', p.occupation,
          'state_of_residence', p.state_of_residence,
          'photo_path', p.photo_paths[1],
          'contact_preference', p.contact_preference,
          'verified', public.member_has_badge(p.user_id)
        ) as item
        from public.interests i
        join public.profiles p on p.id = i.sender_profile_id
        where i.receiver_profile_id = v_me
          and i.status in ('pending', 'accepted', 'expired', 'admin_approved')
        order by i.created_at desc
        limit 100
      ) received
    ), '[]'::jsonb),
    'sent', coalesce((
      select jsonb_agg(item order by item->>'created_at' desc)
      from (
        select jsonb_build_object(
          'interest_id', i.id,
          'status', i.status,
          'type', i.type,
          'note', i.note,
          'created_at', i.created_at,
          'profile_id', p.id,
          'full_name', p.full_name,
          'age', p.age,
          'occupation', p.occupation,
          'state_of_residence', p.state_of_residence,
          'photo_path', p.photo_paths[1],
          'contact_preference', p.contact_preference,
          'verified', public.member_has_badge(p.user_id)
        ) as item
        from public.interests i
        join public.profiles p on p.id = i.receiver_profile_id
        where i.sender_profile_id = v_me
          and i.status in ('pending', 'accepted', 'expired', 'admin_reviewing', 'admin_approved', 'admin_rejected')
        order by i.created_at desc
        limit 100
      ) sent
    ), '[]'::jsonb),
    'connected', coalesce((
      select jsonb_agg(item order by item->>'created_at' desc)
      from (
        select distinct on (p.id) jsonb_build_object(
          'interest_id', src.row_id,
          'status', src.status,
          'type', src.type,
          'created_at', src.created_at,
          'profile_id', p.id,
          'full_name', p.full_name,
          'age', p.age,
          'occupation', p.occupation,
          'state_of_residence', p.state_of_residence,
          'photo_path', p.photo_paths[1],
          'contact_preference', p.contact_preference,
          'verified', public.member_has_badge(p.user_id)
        ) as item
        from (
          select
            i.id as row_id,
            i.status,
            i.type,
            i.responded_at as created_at,
            case when i.sender_profile_id = v_me then i.receiver_profile_id else i.sender_profile_id end as other_id
          from public.interests i
          where i.status in ('accepted', 'admin_approved')
            and (i.sender_profile_id = v_me or i.receiver_profile_id = v_me)
          union all
          select
            c.id,
            'accepted',
            'interest',
            c.created_at,
            c.profile_id
          from public.member_connections c
          where c.user_id = v_uid
        ) src
        join public.profiles p on p.id = src.other_id
        order by p.id, src.created_at desc nulls last
      ) connected
    ), '[]'::jsonb)
  );
end;
$function$;

revoke all on function public.my_interests() from public, anon;
grant execute on function public.my_interests() to authenticated;

-- ----------------------------------------------------------------------------
-- 7. Notifications: badge active, and one day before it ends
-- ----------------------------------------------------------------------------
create table if not exists public.badge_notices (
  user_id uuid not null references auth.users (id) on delete cascade,
  ends_at timestamptz not null,
  kind text not null default 'ending',
  sent_at timestamptz not null default now(),
  primary key (user_id, ends_at, kind)
);

alter table public.badge_notices enable row level security;
revoke all on public.badge_notices from anon, authenticated;

create or replace function public.badge_name()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((select value from public.app_settings where key = 'badge_name'), 'Verified member')
$$;

create or replace function public.badge_notify_paid_plan()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid;
  v_plan text;
  v_days integer;
  v_body text;
begin
  if new.status <> 'paid' or (tg_op = 'UPDATE' and old.status = 'paid') then
    return new;
  end if;

  select p.user_id, pl.name, pl.duration_days
  into v_user, v_plan, v_days
  from public.profiles p
  join public.plans pl on pl.id = new.plan_id
  where (p.lead_id = new.lead_id or p.payment_id = new.id)
    and p.user_id is not null
  limit 1;

  if v_user is null then
    return new;
  end if;

  v_body := case
    when v_days is null then 'Your ' || public.badge_name() || ' is now active with your ' || coalesce(v_plan, 'paid') || ' plan.'
    else 'Your ' || public.badge_name() || ' is now active for ' || v_days || ' days with your ' || coalesce(v_plan, 'paid') || ' plan.'
  end;

  perform public.notify_user(
    v_user,
    'badge_active',
    'Your ' || public.badge_name() || ' is now active',
    v_body,
    null,
    null,
    '/me'
  );

  return new;
end;
$$;

drop trigger if exists payments_badge_notice on public.payments;
create trigger payments_badge_notice
  after insert or update of status on public.payments
  for each row execute function public.badge_notify_paid_plan();

create or replace function public.badge_send_expiry_notices()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer := 0;
  r record;
begin
  for r in
    with candidates as (
      select
        p.user_id,
        case
          when o.ends_at_overridden then o.plan_ends_at
          when pl.duration_days is null then null
          else pay.paid_at + make_interval(days => pl.duration_days)
        end as ends_at
      from public.payments pay
      join public.plans pl on pl.id = pay.plan_id
      join public.profiles p on p.lead_id = pay.lead_id or p.payment_id = pay.id
      left join public.member_badge_overrides o on o.user_id = p.user_id
      where pay.status = 'paid'
        and pay.paid_at is not null
        and pl.duration_days is not null
        and coalesce(pl.is_paid, pl.price_ngn > 0)
        and p.user_id is not null
        and coalesce(o.hidden, false) = false
    ),
    due as (
      select distinct on (user_id) user_id, ends_at
      from candidates
      where ends_at > now() + interval '18 hours'
        and ends_at <= now() + interval '44 hours'
      order by user_id, ends_at desc
    ),
    inserted as (
      insert into public.badge_notices (user_id, ends_at, kind)
      select user_id, ends_at, 'ending' from due
      on conflict do nothing
      returning user_id
    )
    select user_id from inserted
  loop
    perform public.notify_user(
      r.user_id,
      'badge_ending',
      'Your ' || public.badge_name() || ' and plan end tomorrow',
      'Renew your plan to keep your ' || public.badge_name() || ' and your connections.',
      null,
      null,
      '/plans'
    );
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.badge_send_expiry_notices() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule('badge-ending-notices')
  where exists (select 1 from cron.job where jobname = 'badge-ending-notices');
exception when others then
  null;
end $$;

select cron.schedule(
  'badge-ending-notices',
  '0 9 * * *',
  $$select public.badge_send_expiry_notices()$$
);
