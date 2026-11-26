-- ============================================================================
-- Security hardening from the Supabase advisors
--
-- 1. `contact_number(profile_id)` was executable by `anon`. It is a SECURITY
--    DEFINER function that returns a member's WhatsApp number, so anyone who
--    learned a profile id could read a phone number without consent. It is now
--    callable only from inside the definer functions that need it.
-- 2. `member_membership` joined `auth.users` (advisor: "Exposed Auth Users").
--    It now reads the caller's email from the JWT claim instead.
-- 3. Trigger-only helpers are no longer exposed as RPC endpoints.
-- 4. RLS policies call `(select auth.uid())` once per statement instead of once
--    per row (advisor: "Auth RLS Initialization Plan").
-- 5. Missing foreign-key indexes added.
-- 6. Two immutable helpers get a fixed search_path.
--
-- Additive only: no column, row, policy name or grant the app uses is removed.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Anonymous callers may not run member helpers
-- ----------------------------------------------------------------------------
revoke all on function public.contact_number(uuid) from public, anon, authenticated;
revoke all on function public.sync_my_contact() from public, anon, authenticated;
revoke all on function public.notifications_send_push() from public, anon, authenticated;
revoke all on function public.notify_user(uuid, text, text, text, uuid, uuid, text)
  from public, anon, authenticated;
revoke all on function public.notify_admins(text, text, uuid, uuid, text)
  from public, anon, authenticated;

-- Helpers used by RLS policies keep their signed-in grant, and lose the
-- anonymous one.
revoke all on function public.is_admin() from public, anon;
revoke all on function public.my_profile_id() from public, anon;
revoke all on function public.member_can_open(uuid, uuid) from public, anon;
revoke all on function public.members_blocked(uuid, uuid) from public, anon;
revoke all on function public.members_connected(uuid, uuid) from public, anon;

grant execute on function public.is_admin() to authenticated;
grant execute on function public.my_profile_id() to authenticated;
grant execute on function public.member_can_open(uuid, uuid) to authenticated;
grant execute on function public.members_blocked(uuid, uuid) to authenticated;
grant execute on function public.members_connected(uuid, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Membership no longer reads auth.users
-- ----------------------------------------------------------------------------
create or replace view public.member_membership
with (security_invoker = false) as
with candidates as (
  select
    p.user_id,
    pl.name as plan_name,
    (mm.revoked_at is null and (mm.expires_at is null or mm.expires_at > now())) as active,
    pl.match_limit,
    pl.duration_days,
    mm.granted_at as paid_at,
    mm.expires_at,
    0 as source_rank
  from public.manual_memberships mm
  join public.profiles p on p.id = mm.profile_id
  join public.plans pl on pl.id = mm.plan_id
  where p.user_id = auth.uid()

  union all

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
    pay.paid_at,
    case
      when pay.paid_at is not null and pl.duration_days is not null
        then pay.paid_at + make_interval(days => pl.duration_days)
      else null
    end as expires_at,
    1 as source_rank
  from public.profiles p
  join public.payments pay on pay.lead_id = p.lead_id
  join public.plans pl on pl.id = pay.plan_id
  where p.user_id = auth.uid()

  union all

  -- The account paid through a checkout that used a freshly created lead; the
  -- caller's own email is the proof, read from the verified JWT claim.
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
    pay.paid_at,
    case
      when pay.paid_at is not null and pl.duration_days is not null
        then pay.paid_at + make_interval(days => pl.duration_days)
      else null
    end as expires_at,
    1 as source_rank
  from public.profiles p
  join public.leads l
    on lower(l.email) = lower(nullif(auth.jwt() ->> 'email', ''))
  join public.payments pay on pay.lead_id = l.id
  join public.plans pl on pl.id = pay.plan_id
  where p.user_id = auth.uid()
)
select user_id, plan_name, active, match_limit, duration_days, paid_at, expires_at
from candidates
order by active desc, source_rank, paid_at desc nulls last
limit 1;

revoke all on public.member_membership from anon;
grant select on public.member_membership to authenticated;

-- ----------------------------------------------------------------------------
-- 3. RLS policies evaluate auth.uid() once per statement
-- ----------------------------------------------------------------------------
drop policy if exists "members can read own profile" on public.profiles;
create policy "members can read own profile"
  on public.profiles for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "members can insert own profile" on public.profiles;
create policy "members can insert own profile"
  on public.profiles for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "members can update own profile" on public.profiles;
create policy "members can update own profile"
  on public.profiles for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "members read own unlocks" on public.member_unlocks;
create policy "members read own unlocks"
  on public.member_unlocks for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "members read own notifications" on public.notifications;
create policy "members read own notifications"
  on public.notifications for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "members update own notifications" on public.notifications;
create policy "members update own notifications"
  on public.notifications for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "owners read own contact" on public.private_contacts;
create policy "owners read own contact"
  on public.private_contacts for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "owners write own contact" on public.private_contacts;
create policy "owners write own contact"
  on public.private_contacts for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "owners update own contact" on public.private_contacts;
create policy "owners update own contact"
  on public.private_contacts for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "members read own announcement receipts" on public.announcement_reads;
create policy "members read own announcement receipts"
  on public.announcement_reads for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "members record own announcement receipt" on public.announcement_reads;
create policy "members record own announcement receipt"
  on public.announcement_reads for insert
  to authenticated
  with check (user_id = (select auth.uid()));

-- ----------------------------------------------------------------------------
-- 4. Foreign-key indexes the advisors flagged
-- ----------------------------------------------------------------------------
create index if not exists blocks_blocked_idx on public.blocks (blocked_id);
create index if not exists interests_sender_user_idx on public.interests (sender_id);
create index if not exists member_unlocks_profile_idx on public.member_unlocks (profile_id);
create index if not exists notifications_actor_idx on public.notifications (actor_profile_id);
create index if not exists notifications_interest_idx on public.notifications (interest_id);
create index if not exists payments_plan_idx on public.payments (plan_id);
create index if not exists profiles_lead_idx on public.profiles (lead_id);
create index if not exists reports_reported_idx on public.reports (reported_profile_id);
create index if not exists reports_reporter_idx on public.reports (reporter_id);
create index if not exists reports_reporter_profile_idx on public.reports (reporter_profile_id);
create index if not exists manual_memberships_plan_idx on public.manual_memberships (plan_id);
create index if not exists manual_memberships_profile_idx on public.manual_memberships (profile_id);
create index if not exists match_pairs_profile_b_idx on public.match_pairs (profile_b_id);
create index if not exists announcement_reads_user_idx on public.announcement_reads (user_id);
create index if not exists introduction_reports_reporter_idx
  on public.introduction_reports (reporter_profile_id);

-- ----------------------------------------------------------------------------
-- 5. Fixed search_path on the immutable helpers
-- ----------------------------------------------------------------------------
alter function public.mate_state_key(text) set search_path = public, pg_temp;
alter function public.mate_genotype_score(text, text) set search_path = public, pg_temp;
