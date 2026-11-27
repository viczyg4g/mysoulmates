-- ============================================================================
-- Mate unlock: free 4 profiles, subscription opens the plan's match_limit
--
-- Additive only. Existing rows keep working: `whatsapp` is nullable and the
-- view only gains trailing columns.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Contact number members can be reached on
--    New self-service profiles provide this; older profiles still resolve
--    through their registration lead (see member_mate_detail below).
-- ----------------------------------------------------------------------------
alter table public.profiles add column if not exists whatsapp text;

alter table public.profiles drop constraint if exists profiles_whatsapp_check;
alter table public.profiles add constraint profiles_whatsapp_check
  check (whatsapp is null or whatsapp ~ '^234[0-9]{10}$');

-- ----------------------------------------------------------------------------
-- 2. Membership view now carries the plan's profile allowance.
--    `match_limit` null means unlimited.
-- ----------------------------------------------------------------------------
create or replace view public.member_membership
with (security_invoker = false) as
select
  p.user_id,
  pl.name as plan_name,
  (
    pay.status = 'paid'
    and pl.duration_days is not null
    and pay.paid_at is not null
    and pay.paid_at + make_interval(days => pl.duration_days) > now()
  ) as active,
  pl.match_limit,
  pl.duration_days,
  pay.paid_at
from public.profiles p
join public.payments pay on pay.lead_id = p.lead_id
join public.plans pl on pl.id = pay.plan_id
where p.user_id = auth.uid()
order by pay.paid_at desc nulls last
limit 1;

revoke all on public.member_membership from anon;
grant select on public.member_membership to authenticated;

-- ----------------------------------------------------------------------------
-- 3. One profile, gated by the caller's allowance.
--    Free members unlock the 4 newest opposite-gender profiles; a paid member
--    unlocks as many as their plan's match_limit (null = all). Contact details
--    are only ever returned for an unlocked profile.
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
  v_allowance integer;
  v_rank integer;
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
    and p.status in ('submitted', 'pending', 'approved')
    and p.consent_sharing is true
    and p.user_id is not null
    and p.user_id <> v_uid
    and p.gender <> v_me.gender
    and p.submitted_at is not null
  limit 1;

  if v_target.id is null then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;

  select case
    when exists (select 1 from public.member_membership where active)
      then coalesce((select match_limit from public.member_membership where active), 2147483647)
    else 4
  end
  into v_allowance;

  -- Same ordering the dashboard uses: newest first, id as tie-breaker.
  select count(*)
  into v_rank
  from public.profiles p
  where p.gender <> v_me.gender
    and p.status in ('submitted', 'pending', 'approved')
    and p.consent_sharing is true
    and p.user_id is not null
    and p.submitted_at is not null
    and (p.submitted_at, p.id) > (v_target.submitted_at, v_target.id);

  if v_rank >= v_allowance then
    return jsonb_build_object(
      'locked', true,
      'id', v_target.id,
      'full_name', v_target.full_name,
      'age', v_target.age,
      'occupation', v_target.occupation,
      'state_of_residence', v_target.state_of_residence,
      'country_of_residence', v_target.country_of_residence,
      'photo_paths', to_jsonb(v_target.photo_paths)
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
    'created_at', v_target.submitted_at
  );
end;
$$;

revoke all on function public.member_mate_detail(uuid) from public, anon;
grant execute on function public.member_mate_detail(uuid) to authenticated;
