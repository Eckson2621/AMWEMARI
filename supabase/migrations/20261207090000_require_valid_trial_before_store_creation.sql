create or replace function private.has_valid_amwemari_trial()
returns boolean
language sql
stable
security definer
set search_path = 'pg_catalog'
as $function$
  select auth.uid() is not null and exists (
    select 1
    from public.amwemari_account_access a
    where a.user_id = auth.uid()
      and a.status = 'trial'
      and a.trial_starts_at is not null
      and a.trial_starts_at <= now()
      and a.trial_ends_at is not null
      and a.trial_ends_at > now()
  );
$function$;

revoke all on function private.has_valid_amwemari_trial() from public;
grant execute on function private.has_valid_amwemari_trial() to authenticated;

drop policy if exists stores_insert_owner on public.stores;
create policy stores_insert_owner
on public.stores
for insert
to authenticated
with check (
  owner_id = (select auth.uid())
  and (select private.has_valid_amwemari_trial())
);
