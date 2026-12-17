-- ============================================================================
-- Feature 7 FINAL: "Suggested for you today" slider.
--
-- A per-user, per-day set of up to 6 opposite-gender profiles:
--   4 = most recently registered (eligible)
--   2 = random earlier-registered (seeded per user per day)
-- Cross-state (no state filter), excluding the viewer, blocked pairs,
-- suspended/deleted accounts and (client-side) the local "This week" grid.
-- Additive only: one new RPC, no tables/columns changed.
-- ============================================================================

create schema if not exists backups;

-- Safety copy of profiles (additive, idempotent).
do $$
begin
  if to_regclass('backups.profiles_20261222') is null then
    execute 'create table backups.profiles_20261222 as select id, user_id, gender, status, submitted_at from public.profiles';
  end if;
end $$;

create or replace function public.daily_suggestions(p_exclude_ids uuid[] default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_seed text := auth.uid()::text || ':' || (current_date)::text;
  v_excluded uuid[] := coalesce(p_exclude_ids, array[]::uuid[]);
  v_recent_limit integer := 4;
  v_random_limit integer := 2;
  v_cap integer := 6;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    raise exception 'profile_required' using errcode = '22023';
  end if;

  -- Eligible pool: opposite gender, approved-ish, consented, not viewer,
  -- not blocked, not excluded (local grid), not suspended/deleted.
  -- "recent" first (by submitted_at desc), then seeded-random from the rest.

  return coalesce((
    with eligible as (
      select
        p.*,
        public.member_has_badge(p.user_id) as verified
      from public.profiles p
      where p.id <> v_me.id
        and p.gender <> v_me.gender
        and p.status in ('submitted', 'pending', 'approved')
        and p.consent_sharing is true
        and p.submitted_at is not null
        and not public.members_blocked(v_me.id, p.id)
        and not (p.id = any (v_excluded))
    ),
    recent as (
      select e.*
      from eligible e
      order by e.submitted_at desc, e.id desc
      limit v_recent_limit
    ),
    rest as (
      select e.*
      from eligible e
      where not exists (select 1 from recent r where r.id = e.id)
    ),
    random_pick as (
      select r.*
      from rest r
      order by hashtextextended(r.id::text || v_seed, 0)
      limit v_random_limit
    ),
    combined as (
      select * from recent
      union all
      select * from random_pick
    ),
    shuffled as (
      select c.*,
        hashtextextended(c.id::text || v_seed || ':order', 0) as sort_key
      from combined c
    )
    select jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'full_name', s.full_name,
        'age', s.age,
        'gender', s.gender,
        'state_of_residence', s.state_of_residence,
        'country_of_residence', s.country_of_residence,
        'occupation', s.occupation,
        'photo_path', s.photo_paths[1],
        'created_at', s.submitted_at,
        'verified', s.verified
      )
      order by s.sort_key
    )
    from shuffled s
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.daily_suggestions(uuid[]) from public, anon;
grant execute on function public.daily_suggestions(uuid[]) to authenticated;
