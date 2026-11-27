-- ============================================================================
-- Legacy profiles in discovery
--
-- Members who joined through the original paid funnel are approved profiles
-- with no `user_id` (they predate self-service accounts). They were invisible
-- to the dashboard because both discovery paths required an account link.
--
-- Additive only: `profiles` is untouched; the view keeps the same columns and
-- the RPC keeps the same signature and payload. The strict opposite-gender
-- gate is unchanged — a member only ever sees the other gender.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Mate cards: every approved/submitted profile that consented to sharing,
--    whether or not it is linked to a self-service account.
-- ----------------------------------------------------------------------------
create or replace view public.mate_cards
with (security_invoker = false) as
select
  p.id,
  p.full_name,
  p.age,
  p.gender,
  p.state_of_residence,
  p.country_of_residence,
  p.occupation,
  p.religion,
  p.bio,
  p.photo_paths[1] as photo_path,
  p.user_id,
  p.submitted_at as created_at
from public.profiles p
where p.status in ('submitted', 'pending', 'approved')
  and p.consent_sharing is true;

revoke all on public.mate_cards from anon;
grant select on public.mate_cards to authenticated;

-- ----------------------------------------------------------------------------
-- 2. One profile, gated by the caller's allowance.
--    Only the caller's own row is excluded; there is no account-link filter,
--    so legacy profiles are ranked and unlocked exactly like new ones.
--    Contact details still resolve through the registration lead for older
--    profiles that never stored a `whatsapp` column value.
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
    and p.id <> v_me.id
    and p.status in ('submitted', 'pending', 'approved')
    and p.consent_sharing is true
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
