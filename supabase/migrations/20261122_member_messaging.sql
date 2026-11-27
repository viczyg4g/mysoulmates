-- ============================================================================
-- Member messaging, manual access grants, and one-account-per-person guard.
--
-- Additive only: new tables, new constraints on new columns, and a view
-- replacement that keeps the same column names in the same order.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Admin broadcast messages ("general message" shown to every member)
--    Only one message is live at a time; publishing a new one retires the old.
-- ----------------------------------------------------------------------------
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  body text not null check (char_length(body) between 1 and 2000),
  is_active boolean not null default true,
  created_by text,
  created_at timestamptz not null default now(),
  deactivated_at timestamptz
);

create unique index if not exists announcements_one_active_key
  on public.announcements (is_active)
  where is_active;

alter table public.announcements enable row level security;

drop policy if exists "members read the live announcement" on public.announcements;
create policy "members read the live announcement"
  on public.announcements for select
  to authenticated
  using (is_active);

revoke all on public.announcements from anon;
grant select on public.announcements to authenticated;

-- Per-account read receipts, so a member is not re-notified on every device.
create table if not exists public.announcement_reads (
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  seen_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

alter table public.announcement_reads enable row level security;

drop policy if exists "members read own announcement receipts" on public.announcement_reads;
create policy "members read own announcement receipts"
  on public.announcement_reads for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "members record own announcement receipt" on public.announcement_reads;
create policy "members record own announcement receipt"
  on public.announcement_reads for insert
  to authenticated
  with check (user_id = auth.uid());

revoke all on public.announcement_reads from anon;
grant select, insert on public.announcement_reads to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Manual membership grants (admin upgrades a member without a payment)
--    Written only by the admin-api service role; never exposed to members.
-- ----------------------------------------------------------------------------
create table if not exists public.manual_memberships (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null unique references public.profiles (id) on delete cascade,
  plan_id uuid not null references public.plans (id),
  granted_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  granted_by text,
  note text
);

alter table public.manual_memberships enable row level security;
-- No policies: only the service role (admin-api) may touch this table.

-- ----------------------------------------------------------------------------
-- 3. Welcome email ledger: one welcome per address, ever
-- ----------------------------------------------------------------------------
create table if not exists public.member_welcome_emails (
  email text primary key,
  user_id uuid,
  sent_at timestamptz not null default now()
);

alter table public.member_welcome_emails enable row level security;
-- No policies: service role only.

-- ----------------------------------------------------------------------------
-- 4. Membership view: a live manual grant outranks payment history, so an
--    admin upgrade takes effect on the member's account immediately.
--    Column names and order must stay exactly as they are.
-- ----------------------------------------------------------------------------
create or replace view public.member_membership
with (security_invoker = false) as
with candidates as (
  select
    p.user_id,
    pl.name as plan_name,
    (
      mm.revoked_at is null
      and (mm.expires_at is null or mm.expires_at > now())
    ) as active,
    pl.match_limit,
    pl.duration_days,
    mm.granted_at as paid_at,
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
    1 as source_rank
  from public.profiles p
  join public.payments pay on pay.lead_id = p.lead_id
  join public.plans pl on pl.id = pay.plan_id
  where p.user_id = auth.uid()
)
select user_id, plan_name, active, match_limit, duration_days, paid_at
from candidates
order by active desc, source_rank asc, paid_at desc nulls last
limit 1;

revoke all on public.member_membership from anon;
grant select on public.member_membership to authenticated;

-- ----------------------------------------------------------------------------
-- 5. One account per person: a WhatsApp number can belong to one profile only.
--    No existing rows collide (checked before applying).
-- ----------------------------------------------------------------------------
create unique index if not exists profiles_whatsapp_unique
  on public.profiles (whatsapp)
  where whatsapp is not null;
