-- ============================================================================
-- Membership must follow the account, not a registration lead
--
-- Root cause of "paid member shown as Free member · 4 profiles" and of the
-- plans page never offering "Current plan"/"Renew":
--
--   * `member_membership` only found a payment through `profiles.lead_id`.
--   * Self-service signup stores no lead on the profile, and `/plans` creates a
--     brand-new lead at checkout, so the payment was never joined back to the
--     account. The member paid and the app kept treating them as free.
--
-- This migration is additive: it backfills the missing link where one can be
-- proven (same email on the lead and the account), teaches the view to match
-- payments by account email as well, and exposes the expiry date the plans page
-- needs. No row is deleted and no column is dropped.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Indexes the join and the discovery query actually use
-- ----------------------------------------------------------------------------
create index if not exists leads_email_lower_idx
  on public.leads (lower(email));

create index if not exists profiles_state_submitted_idx
  on public.profiles (state_of_residence, submitted_at desc);

create index if not exists profiles_state_key_idx
  on public.profiles (public.mate_state_key(state_of_residence));

create index if not exists profiles_feed_pool_idx
  on public.profiles (gender, submitted_at desc)
  where status in ('submitted', 'pending', 'approved')
    and consent_sharing is true
    and submitted_at is not null;

create index if not exists notifications_unread_idx
  on public.notifications (user_id, created_at desc)
  where is_read is false;

create index if not exists interests_expiry_idx
  on public.interests (expires_at)
  where status = 'pending';

-- ----------------------------------------------------------------------------
-- 2. Backfill the account ↔ lead link where the email proves it
--    Prefer a paid payment, then the newest one. Only fills blanks.
-- ----------------------------------------------------------------------------
update public.profiles p
   set lead_id = src.lead_id
  from (
    select distinct on (u.id)
           u.id as user_id,
           pay.lead_id
      from auth.users u
      join public.leads l on lower(l.email) = lower(u.email)
      join public.payments pay on pay.lead_id = l.id
     where u.email is not null
       and pay.lead_id is not null
     order by u.id, (pay.status = 'paid') desc, pay.created_at desc
  ) src
 where p.user_id = src.user_id
   and p.lead_id is null;

-- ----------------------------------------------------------------------------
-- 3. Membership: manual grant first, then any payment tied to the account
--    (by profile lead, or by the email on the lead). `expires_at` is appended
--    so the plans page can say "expired" without a second request.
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

  -- The account paid through a checkout that used a freshly created lead.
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
  join auth.users u on u.id = p.user_id
  join public.leads l on lower(l.email) = lower(u.email)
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
-- 4. Allowance carries the same expiry so one request drives the plans page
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
  ), 0)::integer as used,
  m.expires_at
from public.profiles p
left join public.member_membership m on m.user_id = p.user_id
where p.user_id = auth.uid();

revoke all on public.member_allowance from anon;
grant select on public.member_allowance to authenticated;
