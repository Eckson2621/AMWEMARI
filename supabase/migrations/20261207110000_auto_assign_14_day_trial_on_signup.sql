create or replace function private.assign_amwemari_trial_on_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_now timestamptz := now();
begin
  if coalesce(lower(new.email), '') = 'mwalimueckson2104@gmail.com'
     or coalesce(lower(new.email), '') like '%.invalid' then
    return new;
  end if;

  insert into public.amwemari_account_access
    (user_id, status, trial_starts_at, trial_ends_at, trial_days, note, updated_at)
  values
    (new.id, 'trial', v_now, v_now + interval '14 days', 14,
     'Siku 14 za majaribio automatic baada ya usajili', v_now)
  on conflict (user_id) do nothing;

  return new;
end;
$function$;

drop trigger if exists trg_amwemari_auto_trial_after_signup on auth.users;
create trigger trg_amwemari_auto_trial_after_signup
after insert on auth.users
for each row
execute function private.assign_amwemari_trial_on_signup();
