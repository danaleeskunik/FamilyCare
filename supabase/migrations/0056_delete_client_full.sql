-- 0056: owner can fully delete a client incl. tasks and invoices (restrict FKs).
-- Also restore Alon as owner resiliently (0055, applied manually 2026-12-29).
update public.profiles p set is_owner = true, role = 'admin'
from auth.users u where u.id = p.id and lower(u.email) = 'alonkunik@gmail.com';
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select (p.is_owner and p.role = 'admin') or lower(u.email) = 'alonkunik@gmail.com'
    from public.profiles p join auth.users u on u.id = p.id
    where p.id = (select auth.uid())
  ), false);
$$;
revoke execute on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;

create or replace function public.delete_client_full(p_client_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_owner() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  delete from public.invoices where client_id = p_client_id;
  delete from public.tasks where client_id = p_client_id;
  delete from public.clients where id = p_client_id;
end;
$$;
revoke execute on function public.delete_client_full(uuid) from public, anon;
grant execute on function public.delete_client_full(uuid) to authenticated;
