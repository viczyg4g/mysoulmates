-- ============================================================================
-- Delete one member completely, by profile, so they can register again
--
-- The admin console could only delete "by lead". Self-service members (and some
-- imported profiles) have no lead row, the UI sent profile ids where lead ids
-- were expected, and the login was only removed when a `member_accounts` row
-- existed. The result: the delete button did nothing, and a deleted member's
-- email / WhatsApp number stayed claimed.
--
-- `admin_delete_member` removes, in one transaction:
--   * the profile (which cascades interests, blocks, unlocks, contacts,
--     notifications, introductions, match pairs, manual memberships)
--   * the person's payments (only with an explicit paid confirmation)
--   * the registration lead(s) tied to the profile or to the account email
--   * the `member_accounts` row
--   * the `auth.users` login, so the email can be used again
-- and frees `profiles.whatsapp` (the unique index) so the same number works.
--
-- It is executable only by `service_role`: the Edge Function checks the admin
-- session (email + active admins row + aal2) before calling it. Nothing else,
-- including signed-in members, can reach it.
-- ============================================================================

create or replace function public.admin_delete_member(
  p_profile_id uuid,
  p_include_paid boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_profile public.profiles;
  v_lead_ids uuid[] := '{}';
  v_paid integer := 0;
  v_payments integer := 0;
  v_intros integer := 0;
  v_reports integer := 0;
  v_pairs integer := 0;
  v_followups integer := 0;
  v_profiles integer := 0;
  v_leads integer := 0;
  v_accounts integer := 0;
  v_login boolean := false;
begin
  if p_profile_id is null then
    raise exception 'profile_required' using errcode = '22023';
  end if;

  select * into v_profile from public.profiles where id = p_profile_id;
  if v_profile.id is null then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;

  -- Every lead that belongs to this person: the one on the profile, plus any
  -- registration lead carrying the account's email.
  if v_profile.lead_id is not null then
    v_lead_ids := array_append(v_lead_ids, v_profile.lead_id);
  end if;

  if v_profile.user_id is not null then
    select coalesce(array_agg(distinct l.id), '{}')
      into v_lead_ids
      from public.leads l
      join auth.users u on lower(l.email) = lower(u.email)
     where u.id = v_profile.user_id;

    if v_profile.lead_id is not null and not (v_profile.lead_id = any (v_lead_ids)) then
      v_lead_ids := array_append(v_lead_ids, v_profile.lead_id);
    end if;
  end if;

  -- Financial guard: a paid payment is only removed with an explicit opt-in.
  select count(*) into v_paid
    from public.payments
   where lead_id = any (v_lead_ids)
     and status in ('paid', 'needs_review');

  if v_paid > 0 and not coalesce(p_include_paid, false) then
    raise exception 'paid_confirmation_required' using errcode = 'P0001';
  end if;

  -- Counts for the admin response / audit trail.
  select count(*) into v_payments from public.payments where lead_id = any (v_lead_ids);
  select count(*) into v_followups from public.lead_followups where lead_id = any (v_lead_ids);
  select count(*) into v_intros
    from public.introductions
   where member_profile_id = v_profile.id or candidate_profile_id = v_profile.id;
  select count(*) into v_reports
    from public.reports
   where reported_profile_id = v_profile.id or reporter_profile_id = v_profile.id;
  select count(*) into v_pairs
    from public.match_pairs
   where profile_a_id = v_profile.id or profile_b_id = v_profile.id;

  delete from public.payments where lead_id = any (v_lead_ids);

  delete from public.profiles where id = v_profile.id;
  get diagnostics v_profiles = row_count;

  delete from public.leads l
   where l.id = any (v_lead_ids)
     and not exists (select 1 from public.profiles p where p.lead_id = l.id);
  get diagnostics v_leads = row_count;

  delete from public.member_accounts ma
   where ma.lead_id = any (v_lead_ids)
      or (v_profile.user_id is not null and ma.user_id = v_profile.user_id);
  get diagnostics v_accounts = row_count;

  -- The login goes last: it cascades whatever per-user rows are left
  -- (notifications, push subscriptions, sessions) and frees the email.
  if v_profile.user_id is not null then
    delete from auth.users where id = v_profile.user_id;
    get diagnostics v_accounts = row_count;
    v_login := v_accounts > 0;
  end if;

  return jsonb_build_object(
    'ok', true,
    'profile_id', v_profile.id,
    'user_id', v_profile.user_id,
    'lead_id', v_profile.lead_id,
    'login_removed', v_login,
    'deleted', jsonb_build_object(
      'profiles', v_profiles,
      'photos', 0,
      'payments', v_payments,
      'introductions', v_intros,
      'reports', v_reports,
      'match_pairs', v_pairs,
      'followups', v_followups,
      'lead', v_leads
    )
  );
end;
$$;

revoke all on function public.admin_delete_member(uuid, boolean) from public, anon, authenticated;
grant execute on function public.admin_delete_member(uuid, boolean) to service_role;

-- Speed up the email-based lead lookup used above and by member_membership.
create index if not exists leads_email_lower_idx on public.leads (lower(email));
