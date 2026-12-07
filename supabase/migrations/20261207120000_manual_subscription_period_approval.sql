create or replace function public.activate_subscription_payment_for_period(
  p_tx_ref text,
  p_transaction_id text,
  p_paid_at timestamptz,
  p_duration_months integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_payment public.subscription_payments%rowtype;
  v_sub public.store_subscriptions%rowtype;
  v_now timestamptz := now();
  v_start timestamptz;
  v_end timestamptz;
begin
  if p_duration_months is null or p_duration_months < 1 or p_duration_months > 24 then
    raise exception 'Subscription duration must be between 1 and 24 months';
  end if;

  select * into v_payment from public.subscription_payments where tx_ref = p_tx_ref for update;
  if not found then raise exception 'Payment reference not found'; end if;
  if v_payment.status = 'successful' then
    return jsonb_build_object('status', 'successful', 'already_processed', true);
  end if;
  if v_payment.amount <> (5000 * p_duration_months) then
    raise exception 'Payment amount does not match the selected subscription duration';
  end if;

  select * into v_sub from public.store_subscriptions where id = v_payment.subscription_id for update;
  if not found then raise exception 'Subscription not found'; end if;

  v_start := case when v_sub.ends_at is not null and v_sub.ends_at > v_now then v_sub.ends_at else v_now end;
  v_end := v_start + make_interval(months => p_duration_months);

  update public.subscription_payments
  set status = 'successful', provider_transaction_id = p_transaction_id,
      paid_at = coalesce(p_paid_at, v_now), updated_at = v_now
  where id = v_payment.id;

  update public.store_subscriptions
  set status = 'active',
      starts_at = case when v_sub.ends_at is not null and v_sub.ends_at > v_now then v_sub.starts_at else v_now end,
      ends_at = v_end, last_payment_at = coalesce(p_paid_at, v_now), updated_at = v_now
  where id = v_sub.id;

  return jsonb_build_object('status', 'successful', 'starts_at', v_start, 'ends_at', v_end, 'duration_months', p_duration_months);
end
$function$;

revoke all on function public.activate_subscription_payment_for_period(text, text, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.activate_subscription_payment_for_period(text, text, timestamptz, integer) to service_role;
