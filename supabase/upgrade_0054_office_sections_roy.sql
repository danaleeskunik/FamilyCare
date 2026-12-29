-- 0054: office staff can be given the clients, staff, vendors and todos sections
-- (in addition to leads and materials), e.g. Roy. Access is enforced here in the
-- database via has_section(); existing admin/companion/family policies are untouched.
-- profiles is deliberately not opened, so a companion's email shows empty for office staff.
-- Safe to run more than once.

-- 1. Allow the new section names when an admin grants office access (as in 0017).
create or replace function public.set_office_access(p_email text, p_name text, p_sections text[]) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid; existing text;
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from unnest(coalesce(p_sections, '{}')) s where s <> all (array['clients','staff','vendors','todos','leads','materials'])) then
    raise exception 'Unknown section' using errcode = 'invalid_parameter_value';
  end if;
  select id into u from auth.users where lower(email) = lower(btrim(p_email));
  if u is null then
    raise exception 'No user with that email' using errcode = 'no_data_found';
  end if;
  select role into existing from public.profiles where id = u;
  if existing is not null and existing <> 'office' then
    raise exception 'That account already has another role' using errcode = 'invalid_parameter_value';
  end if;
  insert into public.profiles (id, role, full_name, email, sections)
  values (u, 'office', btrim(coalesce(p_name, '')), lower(btrim(p_email)), coalesce(p_sections, '{}'))
  on conflict (id) do update
    set sections = excluded.sections,
        full_name = case when btrim(excluded.full_name) = '' then public.profiles.full_name else excluded.full_name end;
end;
$$;
revoke execute on function public.set_office_access(text, text, text[]) from public, anon;
grant execute on function public.set_office_access(text, text, text[]) to authenticated;

-- 2. Mark leads that belong to Roy.
alter table public.leads add column if not exists roy boolean not null default false;

-- 3. Section policies (added alongside the existing policies, none removed).

-- clients: the client file and everything around it.

drop policy if exists "office clients family_contacts" on public.family_contacts;
create policy "office clients family_contacts" on public.family_contacts for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients client_medications" on public.client_medications;
create policy "office clients client_medications" on public.client_medications for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients client_allergies" on public.client_allergies;
create policy "office clients client_allergies" on public.client_allergies for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients client_preferences" on public.client_preferences;
create policy "office clients client_preferences" on public.client_preferences for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients client_documents" on public.client_documents;
create policy "office clients client_documents" on public.client_documents for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients incidents" on public.incidents;
create policy "office clients incidents" on public.incidents for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients client_notes" on public.client_notes;
create policy "office clients client_notes" on public.client_notes for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients client_intake" on public.client_intake;
create policy "office clients client_intake" on public.client_intake for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients client_intake_private" on public.client_intake_private;
create policy "office clients client_intake_private" on public.client_intake_private for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients quotes" on public.quotes;
create policy "office clients quotes" on public.quotes for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients family_hints" on public.family_hints;
create policy "office clients family_hints" on public.family_hints for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients service_requests" on public.service_requests;
create policy "office clients service_requests" on public.service_requests for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients client_messages" on public.client_messages;
create policy "office clients client_messages" on public.client_messages for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients client_billing" on public.client_billing;
create policy "office clients client_billing" on public.client_billing for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients tasks" on public.tasks;
create policy "office clients tasks" on public.tasks for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients client_visit_slots" on public.client_visit_slots;
create policy "office clients client_visit_slots" on public.client_visit_slots for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients slot_skips" on public.slot_skips;
create policy "office clients slot_skips" on public.slot_skips for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients visit_summaries" on public.visit_summaries;
create policy "office clients visit_summaries" on public.visit_summaries for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients task_feedback" on public.task_feedback;
create policy "office clients task_feedback" on public.task_feedback for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients task_briefing_items" on public.task_briefing_items;
create policy "office clients task_briefing_items" on public.task_briefing_items for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients visit_summary_photos" on public.visit_summary_photos;
create policy "office clients visit_summary_photos" on public.visit_summary_photos for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));
drop policy if exists "office clients coordination_items" on public.coordination_items;
create policy "office clients coordination_items" on public.coordination_items for all to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));

-- clients itself: read, add and edit, but deleting a client stays owner-only (0015).

drop policy if exists "office clients clients select" on public.clients;
create policy "office clients clients select" on public.clients for select to authenticated
  using (public.has_section('clients'));
drop policy if exists "office clients clients insert" on public.clients;
create policy "office clients clients insert" on public.clients for insert to authenticated
  with check (public.has_section('clients'));
drop policy if exists "office clients clients update" on public.clients;
create policy "office clients clients update" on public.clients for update to authenticated
  using (public.has_section('clients'))
  with check (public.has_section('clients'));

-- clients: billing and the access log are read-only for office staff.

drop policy if exists "office clients invoices select" on public.invoices;
create policy "office clients invoices select" on public.invoices for select to authenticated
  using (public.has_section('clients'));
drop policy if exists "office clients invoice_lines select" on public.invoice_lines;
create policy "office clients invoice_lines select" on public.invoice_lines for select to authenticated
  using (public.has_section('clients'));
drop policy if exists "office clients access_log select" on public.access_log;
create policy "office clients access_log select" on public.access_log for select to authenticated
  using (public.has_section('clients'));

-- staff: companions and their HR file.

drop policy if exists "office staff staff_members" on public.staff_members;
create policy "office staff staff_members" on public.staff_members for all to authenticated
  using (public.has_section('staff'))
  with check (public.has_section('staff'));
drop policy if exists "office staff staff_regions" on public.staff_regions;
create policy "office staff staff_regions" on public.staff_regions for all to authenticated
  using (public.has_section('staff'))
  with check (public.has_section('staff'));
drop policy if exists "office staff staff_availability" on public.staff_availability;
create policy "office staff staff_availability" on public.staff_availability for all to authenticated
  using (public.has_section('staff'))
  with check (public.has_section('staff'));
drop policy if exists "office staff staff_hr_notes" on public.staff_hr_notes;
create policy "office staff staff_hr_notes" on public.staff_hr_notes for all to authenticated
  using (public.has_section('staff'))
  with check (public.has_section('staff'));
drop policy if exists "office staff staff_documents" on public.staff_documents;
create policy "office staff staff_documents" on public.staff_documents for all to authenticated
  using (public.has_section('staff'))
  with check (public.has_section('staff'));
drop policy if exists "office staff staff_interviews" on public.staff_interviews;
create policy "office staff staff_interviews" on public.staff_interviews for all to authenticated
  using (public.has_section('staff'))
  with check (public.has_section('staff'));

-- staff: expenses and activities can be read and approved/rejected (update), not created or deleted.

drop policy if exists "office staff staff_expenses select" on public.staff_expenses;
create policy "office staff staff_expenses select" on public.staff_expenses for select to authenticated
  using (public.has_section('staff'));
drop policy if exists "office staff staff_expenses update" on public.staff_expenses;
create policy "office staff staff_expenses update" on public.staff_expenses for update to authenticated
  using (public.has_section('staff'))
  with check (public.has_section('staff'));
drop policy if exists "office staff staff_activities select" on public.staff_activities;
create policy "office staff staff_activities select" on public.staff_activities for select to authenticated
  using (public.has_section('staff'));
drop policy if exists "office staff staff_activities update" on public.staff_activities;
create policy "office staff staff_activities update" on public.staff_activities for update to authenticated
  using (public.has_section('staff'))
  with check (public.has_section('staff'));

-- staff: overtime decisions are read-only.

drop policy if exists "office staff visit_overtime select" on public.visit_overtime;
create policy "office staff visit_overtime select" on public.visit_overtime for select to authenticated
  using (public.has_section('staff'));

-- staff: StaffReport shows pay from pricing_settings (via the store), so it must be readable.

drop policy if exists "office staff pricing_settings select" on public.pricing_settings;
create policy "office staff pricing_settings select" on public.pricing_settings for select to authenticated
  using (public.has_section('staff'));

-- vendors.

drop policy if exists "office vendors vendors" on public.vendors;
create policy "office vendors vendors" on public.vendors for all to authenticated
  using (public.has_section('vendors'))
  with check (public.has_section('vendors'));
drop policy if exists "office vendors vendor_regions" on public.vendor_regions;
create policy "office vendors vendor_regions" on public.vendor_regions for all to authenticated
  using (public.has_section('vendors'))
  with check (public.has_section('vendors'));
drop policy if exists "office vendors vendor_price_items" on public.vendor_price_items;
create policy "office vendors vendor_price_items" on public.vendor_price_items for all to authenticated
  using (public.has_section('vendors'))
  with check (public.has_section('vendors'));
drop policy if exists "office vendors vendor_reviews" on public.vendor_reviews;
create policy "office vendors vendor_reviews" on public.vendor_reviews for all to authenticated
  using (public.has_section('vendors'))
  with check (public.has_section('vendors'));
drop policy if exists "office vendors vendor_notes" on public.vendor_notes;
create policy "office vendors vendor_notes" on public.vendor_notes for all to authenticated
  using (public.has_section('vendors'))
  with check (public.has_section('vendors'));

-- todos.

drop policy if exists "office todos admin_todos" on public.admin_todos;
create policy "office todos admin_todos" on public.admin_todos for all to authenticated
  using (public.has_section('todos'))
  with check (public.has_section('todos'));

-- 4. Storage: the same sections open the matching buckets (names/format as in 0007, 0018, 0026).
drop policy if exists "office clients client-documents" on storage.objects;
create policy "office clients client-documents" on storage.objects for all to authenticated
  using (bucket_id = 'client-documents' and public.has_section('clients'))
  with check (bucket_id = 'client-documents' and public.has_section('clients'));
drop policy if exists "office clients visit-photos" on storage.objects;
create policy "office clients visit-photos" on storage.objects for all to authenticated
  using (bucket_id = 'visit-photos' and public.has_section('clients'))
  with check (bucket_id = 'visit-photos' and public.has_section('clients'));
drop policy if exists "office staff staff-documents" on storage.objects;
create policy "office staff staff-documents" on storage.objects for all to authenticated
  using (bucket_id = 'staff-documents' and public.has_section('staff'))
  with check (bucket_id = 'staff-documents' and public.has_section('staff'));
drop policy if exists "office staff staff-photos" on storage.objects;
create policy "office staff staff-photos" on storage.objects for all to authenticated
  using (bucket_id = 'staff-photos' and public.has_section('staff'))
  with check (bucket_id = 'staff-photos' and public.has_section('staff'));

-- 5. Visit generation (0009, body unchanged): office staff with the clients section may also run it.
create or replace function public.generate_tasks_from_slots(p_from date default current_date, p_to date default current_date + 30)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare n int;
begin
  -- auth.uid() is null for the scheduled job (postgres); signed-in callers must be admins or office clients staff.
  if (select auth.uid()) is not null and not (public.is_admin() or public.has_section('clients')) then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  if p_to < p_from or p_to > p_from + 62 then
    raise exception 'Invalid range' using errcode = 'invalid_parameter_value';
  end if;

  with ins as (
    insert into public.tasks (client_id, scheduled_date, start_time, end_time, title, region_id, staff_id, status, slot_id)
    select s.client_id, d.day, s.start_time, s.end_time,
           coalesce(nullif(btrim(s.purpose), ''), 'ביקור'), c.region_id, s.staff_id, 'planned', s.id
    from public.client_visit_slots s
    join public.clients c on c.id = s.client_id and c.status = 'active'
    cross join lateral (select (p_from + g.i) as day from generate_series(0, p_to - p_from) as g(i)) d
    where s.is_active
      and extract(dow from d.day) = s.weekday
      and d.day >= s.valid_from
      and (s.valid_to is null or d.day <= s.valid_to)
      and not exists (select 1 from public.slot_skips k where k.slot_id = s.id and k.day = d.day)
    on conflict (slot_id, scheduled_date) where slot_id is not null do nothing
    returning 1
  )
  select count(*) into n from ins;
  return n;
end;
$$;
revoke execute on function public.generate_tasks_from_slots(date, date) from public, anon;
grant execute on function public.generate_tasks_from_slots(date, date) to authenticated;
