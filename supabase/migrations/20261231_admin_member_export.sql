-- Flexible admin member export.
-- Additive only: adds one admin-only RPC. No existing table, view or function
-- is changed. Emails and last sign-in live in auth.users, so the read has to
-- happen inside a SECURITY DEFINER function that checks assert_admin().

create or replace function public.admin_export_members()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  result jsonb;
begin
  perform public.assert_admin();

  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.joined_at desc nulls last), '[]'::jsonb)
  into result
  from (
    select
      u.id as user_id,
      lower(coalesce(u.email, '')) as email,
      coalesce(
        nullif(btrim(p.full_name), ''),
        nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
        ''
      ) as name,
      coalesce(
        nullif(btrim(p.whatsapp), ''),
        nullif(btrim(l.whatsapp), ''),
        nullif(btrim(u.phone), ''),
        ''
      ) as phone,
      coalesce(u.created_at, p.submitted_at) as joined_at,
      coalesce(p.account_status, 'free') as account_status,
      coalesce(
        (
          select pl.name
          from public.payments pay
          join public.plans pl on pl.id = pay.plan_id
          where pay.status = 'paid'
            and (
              pay.lead_id = p.lead_id
              or lower((select l2.email from public.leads l2 where l2.id = pay.lead_id))
                 = lower(coalesce(u.email, ''))
            )
          order by pay.paid_at desc nulls last
          limit 1
        ),
        (
          select pl.name
          from public.manual_memberships mm
          join public.plans pl on pl.id = mm.plan_id
          where mm.profile_id = p.id
            and mm.revoked_at is null
          order by mm.granted_at desc
          limit 1
        )
      ) as plan_name,
      coalesce(p.state_of_residence, '') as state,
      greatest(u.last_sign_in_at, p.last_seen_at) as last_active_at
    from auth.users u
    left join public.profiles p on p.user_id = u.id
    left join public.leads l on l.id = p.lead_id
    where not exists (
      select 1 from public.admins a
      where lower(a.email) = lower(coalesce(u.email, ''))
    )
      and coalesce(u.email, '') not ilike '%@mysoulmates-test.invalid'
  ) t;

  return result;
end;
$$;

revoke all on function public.admin_export_members() from public, anon;
grant execute on function public.admin_export_members() to authenticated;
