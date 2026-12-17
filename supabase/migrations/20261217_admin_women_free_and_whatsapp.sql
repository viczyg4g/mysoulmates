-- ============================================================================
-- Admin additions: WhatsApp a registered member, "women get free access",
-- editable WhatsApp message template.
--
-- Additive only. Nothing is dropped, no existing row is rewritten, and every
-- new switch ships OFF / at its default, so the site behaves exactly as it does
-- today until an admin turns something on.
--
-- What changes, in one place:
--   * app_settings gains two keys: `women_free_access` ('false') and
--     `admin_whatsapp_message` (the editable default WhatsApp text).
--   * `stamp_new_account_status()` reads the new women switch at registration
--     time, exactly like the master pay-first knob: when pay-first is ON, the
--     women switch is ON and the registrant is a woman, the account is stamped
--     'free' (the normal 3-connection free tier) instead of 'awaiting_payment'.
--     Accounts that already exist are never touched — the trigger only runs on
--     INSERT.
--   * `admin_access_settings()` also returns the two new values.
--   * New admin RPCs: admin_set_women_free_access, admin_set_whatsapp_message
--     and admin_member_contact (best phone for a profile, for the WhatsApp
--     button on the member detail view).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Safety copy of the table this migration writes to
-- ----------------------------------------------------------------------------
create schema if not exists backups;

do $$
begin
  if to_regclass('backups.app_settings_20261217') is null then
    execute 'create table backups.app_settings_20261217 as select * from public.app_settings';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 1. The two new settings, at their defaults
-- ----------------------------------------------------------------------------
insert into public.app_settings (key, value)
values ('women_free_access', 'false')
on conflict (key) do nothing;

insert into public.app_settings (key, value)
values (
  'admin_whatsapp_message',
  'Hi [Name], I saw you registered on MySoulmates but haven''t gotten access yet. What could be the challenge you''re facing — is it trust, payment, or something else? I''m here to help. — Grace, MySoulmates'
)
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- 2. Registration stamp: the women switch, read once per new account
--    The body below is the 20261215 version plus the women branch, untouched
--    everywhere else.
-- ----------------------------------------------------------------------------
create or replace function public.stamp_new_account_status()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_mode text;
  v_women_free text;
  v_email text;
  v_paid record;
begin
  -- An account created after a confirmed payment (quiz → pay → profile) is
  -- already paid for, so it must not be walled when the knob is on.
  select u.email into v_email from auth.users u where u.id = new.user_id;

  select pay.id as payment_id, pay.plan_name, pay.paid_at,
         pl.duration_days, pl.sort_order, coalesce(pl.free_boosts, 0) as free_boosts
  into v_paid
  from public.payments pay
  join public.plans pl on pl.id = pay.plan_id
  where pay.status = 'paid'
    and pay.paid_at is not null
    and (
      (new.lead_id is not null and pay.lead_id = new.lead_id)
      or (
        v_email is not null
        and exists (
          select 1 from public.leads l
          where l.id = pay.lead_id and lower(l.email) = lower(v_email)
        )
      )
    )
  order by pay.paid_at desc
  limit 1;

  if v_paid.payment_id is not null then
    new.account_status := 'active';
    new.plan_started_at := v_paid.paid_at;
    new.plan_expires_at := case
      when v_paid.duration_days is null then null
      else v_paid.paid_at + make_interval(days => v_paid.duration_days)
    end;
    new.plan_rank := coalesce(v_paid.sort_order, 0);

    if v_paid.free_boosts > 0 then
      insert into public.boost_credits (
        user_id, minutes, source, expires_at, plan_period_start, plan_payment_id
      )
      select new.user_id, 60 * v_paid.free_boosts, 'plan',
             new.plan_expires_at, v_paid.paid_at, v_paid.payment_id
      where not exists (
        select 1 from public.boost_credits c
        where c.user_id = new.user_id and c.plan_payment_id = v_paid.payment_id
      );
    end if;

    return new;
  end if;

  -- Grandfathered accounts never reach a trigger again, but keep the guard.
  if coalesce(new.access_grandfathered, false) then
    new.account_status := 'free';
    return new;
  end if;

  select value into v_mode from public.app_settings where key = 'new_user_access_mode';
  select value into v_women_free from public.app_settings where key = 'women_free_access';

  -- Women get free access: a separate switch, only meaningful while the
  -- master knob asks for payment. Same 3-connection free tier as free_access.
  if coalesce(v_mode, 'free_access') = 'payment_required'
     and coalesce(v_women_free, 'false') = 'true'
     and lower(coalesce(new.gender, '')) in ('woman', 'women', 'female', 'f') then
    new.account_status := 'free';
    return new;
  end if;

  if coalesce(v_mode, 'free_access') = 'payment_required' then
    new.account_status := 'awaiting_payment';
  else
    new.account_status := 'free';
  end if;

  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Admin RPCs
-- ----------------------------------------------------------------------------
create or replace function public.admin_set_women_free_access(p_enabled boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_value text := case when coalesce(p_enabled, false) then 'true' else 'false' end;
begin
  perform public.assert_admin();

  insert into public.app_settings (key, value, updated_at, updated_by)
  values ('women_free_access', v_value, now(), coalesce(auth.jwt() ->> 'email', 'admin'))
  on conflict (key) do update
  set value = excluded.value,
      updated_at = now(),
      updated_by = excluded.updated_by;

  return jsonb_build_object('ok', true, 'women_free_access', v_value = 'true');
end;
$$;

revoke all on function public.admin_set_women_free_access(boolean) from public, anon;
grant execute on function public.admin_set_women_free_access(boolean) to authenticated;

create or replace function public.admin_set_whatsapp_message(p_message text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_message text := nullif(trim(coalesce(p_message, '')), '');
begin
  perform public.assert_admin();

  if v_message is null then
    return jsonb_build_object('ok', false, 'error', 'message_required');
  end if;

  insert into public.app_settings (key, value, updated_at, updated_by)
  values ('admin_whatsapp_message', left(v_message, 2000), now(), coalesce(auth.jwt() ->> 'email', 'admin'))
  on conflict (key) do update
  set value = excluded.value,
      updated_at = now(),
      updated_by = excluded.updated_by;

  return jsonb_build_object('ok', true, 'message', left(v_message, 2000));
end;
$$;

revoke all on function public.admin_set_whatsapp_message(text) from public, anon;
grant execute on function public.admin_set_whatsapp_message(text) to authenticated;

-- Best phone for one member: the number they entered at registration first,
-- then the lead's number. Read-only and admin-only.
create or replace function public.admin_member_contact(p_profile_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles;
  v_lead_phone text;
begin
  perform public.assert_admin();

  select * into v_profile from public.profiles where id = p_profile_id limit 1;
  if v_profile.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  if v_profile.lead_id is not null then
    select l.whatsapp into v_lead_phone from public.leads l where l.id = v_profile.lead_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'id', v_profile.id,
    'name', v_profile.full_name,
    'gender', v_profile.gender,
    'account_status', v_profile.account_status,
    'whatsapp', coalesce(nullif(trim(v_profile.whatsapp), ''), nullif(trim(v_lead_phone), ''))
  );
end;
$$;

revoke all on function public.admin_member_contact(uuid) from public, anon;
grant execute on function public.admin_member_contact(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. The access board also reports the two new settings (everything else in
--    the returned object is unchanged).
-- ----------------------------------------------------------------------------
create or replace function public.admin_access_settings()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_women_free text;
  v_whatsapp_message text;
  v_counts record;
  v_plans jsonb;
begin
  perform public.assert_admin();

  select value into v_mode from public.app_settings where key = 'new_user_access_mode';
  select value into v_women_free from public.app_settings where key = 'women_free_access';
  select value into v_whatsapp_message from public.app_settings where key = 'admin_whatsapp_message';

  select
    count(*) filter (where status in ('submitted', 'pending', 'approved')) as visible,
    count(*) filter (where account_status = 'active') as paid,
    count(*) filter (where account_status = 'awaiting_payment') as unpaid,
    count(*) filter (where account_status = 'free') as free,
    count(*) filter (where account_status = 'expired') as expired,
    count(*) as total
  into v_counts
  from public.profiles;

  select coalesce(jsonb_agg(entry.plan order by entry.sort_order, entry.name), '[]'::jsonb)
  into v_plans
  from (
    select
      jsonb_build_object(
        'id', p.id,
        'slug', p.slug,
        'name', p.name,
        'price_ngn', p.price_ngn,
        'duration_days', p.duration_days,
        'match_limit', p.match_limit,
        'is_featured', p.is_featured,
        'is_active', p.is_active,
        'free_boosts', p.free_boosts
      ) as plan,
      p.sort_order,
      p.name
    from public.plans p
  ) entry;

  return jsonb_build_object(
    'mode', coalesce(v_mode, 'free_access'),
    'women_free_access', coalesce(v_women_free, 'false') = 'true',
    'whatsapp_message', coalesce(v_whatsapp_message, ''),
    'paid', v_counts.paid,
    'unpaid', v_counts.unpaid,
    'free', v_counts.free,
    'expired', v_counts.expired,
    'total', v_counts.total,
    'members_total', v_counts.visible,
    'eternal_bond', public.eternal_bond_status(),
    'plans', v_plans
  );
end;
$$;

revoke all on function public.admin_access_settings() from public, anon;
grant execute on function public.admin_access_settings() to authenticated;
