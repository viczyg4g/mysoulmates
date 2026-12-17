-- ============================================================================
-- Feature 7 fix: make "Suggested for you today" cards report an `unlocked`
-- flag, computed exactly like mate_feed, so the client can open the profile
-- the same way the "This week" grid does (or show the subscribe prompt).
-- Additive only: replaces the daily_suggestions function, no tables changed.
-- ============================================================================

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
  v_used integer := 0;
  v_allowance integer := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select * into v_me from public.profiles where user_id = v_uid limit 1;
  if v_me.id is null then
    raise exception 'profile_required' using errcode = '22023';
  end if;

  select used, allowance into v_used, v_allowance from public.member_allowance
    where user_id = v_uid;
  v_used := coalesce(v_used, 0);
  v_allowance := coalesce(v_allowance, 0);

  return coalesce((
    with eligible as (
      select
        p.*,
        public.member_has_badge(p.user_id) as verified,
        exists (
          select 1 from public.member_unlocks u
          where u.user_id = v_uid and u.profile_id = p.id
        ) or exists (
          select 1 from public.member_connections c
          where c.user_id = v_uid and c.profile_id = p.id
        ) as opened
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
        'verified', s.verified,
        'opened', s.opened,
        'unlocked', (s.opened or v_used < v_allowance)
      )
      order by s.sort_key
    )
    from shuffled s
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.daily_suggestions(uuid[]) from public, anon;
grant execute on function public.daily_suggestions(uuid[]) to authenticated;