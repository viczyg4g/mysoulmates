-- ============================================================================
-- Plan quota instead of rank, and a residence-first feed
--
-- Members complained about two things:
--   1. A paid plan opened the N newest profiles and locked everything else, so
--      a member could not choose *which* N profiles to open.
--   2. Discovery ignored where the member said they live.
--
-- This migration makes a paid plan a quota of distinct profiles the member can
-- open in any order, and makes the dashboard feed default to the member's
-- state of residence. Additive only: new table + new views/functions; no
-- existing column, row or policy is changed.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Which profiles a member has actually opened
-- ----------------------------------------------------------------------------
create table if not exists public.member_unlocks (
  user_id uuid not null references auth.users (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  unlocked_at timestamptz not null default now(),
  primary key (user_id, profile_id)
);

create index if not exists member_unlocks_user_time_idx
  on public.member_unlocks (user_id, unlocked_at desc);

alter table public.member_unlocks enable row level security;

drop policy if exists "members read own unlocks" on public.member_unlocks;
create policy "members read own unlocks"
  on public.member_unlocks for select
  to authenticated
  using (user_id = auth.uid());

revoke all on public.member_unlocks from anon;
grant select on public.member_unlocks to authenticated;

-- ----------------------------------------------------------------------------
-- 2. The caller's allowance for the current paid period
--    Free members get the four-newest gift (allowance 4, used ignored).
--    A paid member gets plan.match_limit (null = unlimited) fresh opens since
--    the payment/grant that started the current period.
-- ----------------------------------------------------------------------------
create or replace view public.member_allowance
with (security_invoker = false) as
select
  p.user_id,
  m.plan_name,
  coalesce(m.active, false) as active,
  case when coalesce(m.active, false) then coalesce(m.match_limit, 2147483647) else 4 end as allowance,
  m.paid_at as period_start,
  coalesce((
    select count(*)
    from public.member_unlocks u
    where u.user_id = p.user_id
      and (m.paid_at is null or u.unlocked_at >= m.paid_at)
  ), 0)::integer as used
from public.profiles p
left join public.member_membership m on m.user_id = p.user_id
where p.user_id = auth.uid();

revoke all on public.member_allowance from anon;
grant select on public.member_allowance to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Opening one profile
--    Paid: already opened, or a fresh open while the quota lasts -> consume.
--    Free: the four newest profiles stay the gift, as before.
--    Contact details are only ever returned for an opened profile.
-- ----------------------------------------------------------------------------
create or replace function public.member_mate_detail(p_profile_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_target record;
  v_active boolean := false;
  v_allowance integer := 4;
  v_used integer := 0;
  v_open boolean := false;
  v_rank integer := 0;
  v_already boolean := false;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    raise exception 'profile_required' using errcode = '22023';
  end if;

  select
    p.*,
    coalesce(p.whatsapp, l.whatsapp) as contact_whatsapp
  into v_target
  from public.profiles p
  left join public.leads l on l.id = p.lead_id
  where p.id = p_profile_id
    and p.id <> v_me.id
    and p.status in ('submitted', 'pending', 'approved')
    and p.consent_sharing is true
    and p.gender <> v_me.gender
    and p.submitted_at is not null
  limit 1;

  if v_target.id is null then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;

  select coalesce(active, false), allowance, used
  into v_active, v_allowance, v_used
  from public.member_allowance;

  v_active := coalesce(v_active, false);
  v_allowance := coalesce(v_allowance, 4);
  v_used := coalesce(v_used, 0);

  v_already := exists (
    select 1 from public.member_unlocks u
    where u.user_id = v_uid and u.profile_id = v_target.id
  );

  if v_active then
    -- Serialise opens for one member so two tabs racing cannot overshoot the
    -- plan allowance.
    perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));
    select used into v_used from public.member_allowance;
    v_used := coalesce(v_used, 0);

    if v_already then
      v_open := true;
    elsif v_used < v_allowance then
      insert into public.member_unlocks (user_id, profile_id)
      values (v_uid, v_target.id)
      on conflict (user_id, profile_id) do nothing;
      v_open := true;
    end if;
  else
    select count(*)
    into v_rank
    from public.profiles p
    where p.gender <> v_me.gender
      and p.status in ('submitted', 'pending', 'approved')
      and p.consent_sharing is true
      and p.submitted_at is not null
      and (p.submitted_at, p.id) > (v_target.submitted_at, v_target.id);
    v_open := v_rank < v_allowance;
  end if;

  select used into v_used from public.member_allowance;
  v_used := coalesce(v_used, 0);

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
      'unlocks_used', v_used,
      'unlocks_allowance', v_allowance,
      'subscription_active', v_active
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
    'whatsapp', v_target.contact_whatsapp,
    'created_at', v_target.submitted_at,
    'unlocks_used', v_used,
    'unlocks_allowance', v_allowance,
    'subscription_active', v_active
  );
end;
$$;

revoke all on function public.member_mate_detail(uuid) from public, anon;
grant execute on function public.member_mate_detail(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. Dashboard feed
--    Paid members: profiles in the requested state, newest first — any of them
--    can be opened while the quota lasts.
--    Free members: the four-newest gift first, then profiles in their state.
-- ----------------------------------------------------------------------------
create or replace function public.mate_feed(p_state text default null, p_limit integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_active boolean := false;
  v_allowance integer := 4;
  v_used integer := 0;
  v_limit integer := least(greatest(coalesce(p_limit, 200), 1), 400);
  v_state text := nullif(trim(coalesce(p_state, '')), '');
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    raise exception 'profile_required' using errcode = '22023';
  end if;

  select coalesce(active, false), allowance, used
  into v_active, v_allowance, v_used
  from public.member_allowance;

  v_active := coalesce(v_active, false);
  v_allowance := coalesce(v_allowance, 4);
  v_used := coalesce(v_used, 0);

  return coalesce((
    select jsonb_agg(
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
        'gift', f.gift,
        'opened', f.opened,
        'unlocked', case when v_active then (f.opened or v_used < v_allowance) else f.gift end
      )
      order by f.gift desc, f.submitted_at desc, f.id desc
    )
    from (
      select
        s.*,
        (not v_active and s.rn <= 4) as gift,
        exists (
          select 1 from public.member_unlocks u
          where u.user_id = v_uid and u.profile_id = s.id
        ) as opened
      from (
        select v.*
        from (
          select
            p.*,
            row_number() over (order by p.submitted_at desc, p.id desc) as rn
          from public.profiles p
          where p.id <> v_me.id
            and p.gender <> v_me.gender
            and p.status in ('submitted', 'pending', 'approved')
            and p.consent_sharing is true
            and p.submitted_at is not null
        ) v
        where case
          when v_active then (
            v_state is null
            or public.mate_state_key(v.state_of_residence) = public.mate_state_key(v_state)
          )
          else (
            v.rn <= 4
            or v_state is null
            or public.mate_state_key(v.state_of_residence) = public.mate_state_key(v_state)
          )
        end
        order by
          case when not v_active then v.rn <= 4 else false end desc,
          v.submitted_at desc,
          v.id desc
        limit v_limit
      ) s
    ) f
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.mate_feed(text, integer) from public, anon;
grant execute on function public.mate_feed(text, integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. Search keeps its filters; the lock flag follows the same quota rule so a
--    paid member can open a search result from any page.
-- ----------------------------------------------------------------------------
create or replace function public.search_mates(
  p_min_age integer default null,
  p_max_age integer default null,
  p_states text[] default null,
  p_genotypes text[] default null,
  p_religion text default null,
  p_keywords text default null,
  p_limit integer default 60
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_active boolean := false;
  v_allowance integer := 4;
  v_used integer := 0;
  v_keywords text[];
  v_limit integer := least(greatest(coalesce(p_limit, 60), 1), 120);
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    raise exception 'profile_required' using errcode = '22023';
  end if;

  select coalesce(active, false), allowance, used
  into v_active, v_allowance, v_used
  from public.member_allowance;

  v_active := coalesce(v_active, false);
  v_allowance := coalesce(v_allowance, 4);
  v_used := coalesce(v_used, 0);

  if coalesce(trim(p_keywords), '') <> '' then
    select array_agg(lower(token))
    into v_keywords
    from unnest(regexp_split_to_array(trim(p_keywords), '\s+')) as token
    where length(trim(token)) > 1;
  end if;

  return coalesce((
    select jsonb_agg(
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
        'unlocked', r.unlocked,
        'genotype', case when r.unlocked then r.genotype end
      )
      order by r.submitted_at desc, r.id desc
    )
    from (
      select
        ranked.*,
        (
          exists (
            select 1 from public.member_unlocks u
            where u.user_id = v_uid and u.profile_id = ranked.id
          )
        ) as opened,
        case
          when v_active then (
            exists (
              select 1 from public.member_unlocks u
              where u.user_id = v_uid and u.profile_id = ranked.id
            )
            or v_used < v_allowance
          )
          else ranked.rank < 4
        end as unlocked
      from (
        select
          p.*,
          (
            select count(*)
            from public.profiles q
            where q.gender <> v_me.gender
              and q.status in ('submitted', 'pending', 'approved')
              and q.consent_sharing is true
              and q.submitted_at is not null
              and (q.submitted_at, q.id) > (p.submitted_at, p.id)
          ) as rank
        from public.profiles p
        where p.id <> v_me.id
          and p.gender <> v_me.gender
          and p.status in ('submitted', 'pending', 'approved')
          and p.consent_sharing is true
          and p.submitted_at is not null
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
        order by p.submitted_at desc, p.id desc
        limit v_limit
      ) as ranked
    ) as r
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.search_mates(integer, integer, text[], text[], text, text, integer) from public, anon;
grant execute on function public.search_mates(integer, integer, text[], text[], text, text, integer) to authenticated;
