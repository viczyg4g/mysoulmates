-- ============================================================================
-- Admin email broadcasts: the email channel, separate from the in-app
-- "general message" (announcements).
--
-- Additive only: one new table, no existing object is touched.
-- Written and read exclusively by the email-broadcast function's service role,
-- so there are deliberately no RLS policies.
-- ============================================================================

create table if not exists public.email_broadcasts (
  id uuid primary key default gen_random_uuid(),
  subject text not null check (char_length(subject) between 1 and 160),
  body text not null check (char_length(body) between 1 and 4000),
  audience text not null default 'all',
  recipients integer not null default 0,
  sent_count integer not null default 0,
  failed_count integer not null default 0,
  status text not null default 'sending'
    check (status in ('sending', 'sent', 'partial', 'failed')),
  error text,
  created_by text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists email_broadcasts_created_at_idx
  on public.email_broadcasts (created_at desc);

alter table public.email_broadcasts enable row level security;
-- No policies: only the service role (email-broadcast) may touch this table.
