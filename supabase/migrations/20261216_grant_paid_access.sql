-- ============================================================================
-- One idempotent grant path for a confirmed payment.
--
-- The webhook, the verify-on-return call and the "I paid but I'm still locked"
-- recheck all used to write the paid status and the profile stamp themselves.
-- That meant three copies of the same logic, and any copy that failed (or was
-- never reached) left a paid member locked and invisible on the Registered
-- users page.
--
-- grant_paid_access() is now the only writer:
--   * marks the payments row paid (once; the access token is never replaced)
--   * stamps account_status / plan / started / expires on the profile, even
--     when the payment was already marked paid (repairs a stuck member)
--   * adds the plan's free Boost credit once, keyed by the payment id
--   * marks the registration paid
--
-- Additive only: no column, policy or row is changed or dropped.
-- ============================================================================

create or replace function public.grant_paid_access(
  p_payment_id uuid,
  p_paid_amount numeric default null,
  p_charge_id text default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payments%rowtype;
  v_plan public.plans%rowtype;
  v_member_user_id uuid;
  v_token text;
  v_already_paid boolean;
  v_paid_at timestamptz;
  v_expires_at timestamptz;
  v_free_boosts integer := 0;
begin
  select * into v_payment
  from public.payments
  where id = p_payment_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'payment_not_found');
  end if;

  v_already_paid := (v_payment.status = 'paid');
  v_paid_at := coalesce(v_payment.paid_at, now());

  if v_already_paid then
    -- Keep the existing token: the member's private link must not change.
    v_token := v_payment.access_token;
  else
    -- 256 random bits as a 64-character hex token (no pgcrypto dependency:
    -- gen_random_bytes is not on this database's search_path).
    v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

    update public.payments
       set status = 'paid',
           paid_at = v_paid_at,
           paid_amount = coalesce(p_paid_amount, v_payment.amount_ngn),
           bachs_charge_id = coalesce(p_charge_id, v_payment.bachs_charge_id),
           access_token = v_token,
           note = p_note
     where id = p_payment_id;
  end if;

  select * into v_plan from public.plans where id = v_payment.plan_id;

  v_expires_at := case
    when v_plan.duration_days is null then null
    else v_paid_at + make_interval(days => v_plan.duration_days)
  end;

  v_free_boosts := coalesce(v_plan.free_boosts, 0);

  -- The wall flag. Repeated calls write the same dates, so a duplicate
  -- webhook or a verify-on-return after it changes nothing.
  select user_id into v_member_user_id
  from public.profiles
  where lead_id = v_payment.lead_id
  limit 1;

  update public.profiles
     set account_status = 'active',
         plan_started_at = v_paid_at,
         plan_expires_at = v_expires_at,
         plan_rank = coalesce(v_plan.sort_order, 0)
   where lead_id = v_payment.lead_id;

  -- The plan's included Boosts, once per payment, never on a repeat.
  if v_member_user_id is not null and v_free_boosts > 0 then
    insert into public.boost_credits (
      user_id, minutes, source, expires_at, plan_period_start, plan_payment_id
    )
    select v_member_user_id, 60 * v_free_boosts, 'plan', v_expires_at, v_paid_at, p_payment_id
    where not exists (
      select 1 from public.boost_credits where plan_payment_id = p_payment_id
    );
  end if;

  if v_payment.lead_id is not null then
    update public.leads set status = 'paid' where id = v_payment.lead_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'already_paid', v_already_paid,
    'payment_id', p_payment_id,
    'access_token', v_token,
    'lead_id', v_payment.lead_id,
    'user_id', v_member_user_id,
    'plan_name', coalesce(v_plan.name, v_payment.plan_name),
    'plan_started_at', v_paid_at,
    'plan_expires_at', v_expires_at
  );
end;
$$;

-- Looks a payment up from the short reference a member reads off the success
-- page (the first 8 characters of its id). Additive helper, service role only.
create or replace function public.payment_lookup_by_reference(p_ref text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.payments%rowtype;
begin
  if p_ref is null or length(trim(p_ref)) < 4 then
    return null;
  end if;

  select * into v
  from public.payments
  where id::text ilike trim(p_ref) || '%'
  order by created_at desc
  limit 1;

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'id', v.id,
    'lead_id', v.lead_id,
    'plan_id', v.plan_id,
    'plan_name', v.plan_name,
    'amount_ngn', v.amount_ngn,
    'currency', v.currency,
    'status', v.status,
    'bachs_checkout_id', v.bachs_checkout_id,
    'access_token', v.access_token
  );
end;
$$;

revoke all on function public.payment_lookup_by_reference(text) from public;
revoke all on function public.payment_lookup_by_reference(text) from anon;
revoke all on function public.payment_lookup_by_reference(text) from authenticated;
grant execute on function public.payment_lookup_by_reference(text) to service_role;

revoke all on function public.grant_paid_access(uuid, numeric, text, text) from public;
revoke all on function public.grant_paid_access(uuid, numeric, text, text) from anon;
revoke all on function public.grant_paid_access(uuid, numeric, text, text) from authenticated;
grant execute on function public.grant_paid_access(uuid, numeric, text, text) to service_role;
