-- 0001: reference data and people.
-- Conventions: uuid primary keys (gen_random_uuid), text + CHECK instead of enums (easy to evolve),
-- timestamptz for moments, FKs indexed, every table gets RLS in 0007.

create table public.regions (
  id smallint generated always as identity primary key,
  name text not null unique
);

create table public.membership_plans (
  id text primary key,                     -- 'basic' | 'platinum' | 'top_platinum'
  name text not null,                      -- display name (Hebrew)
  monthly_price numeric(10,2) not null check (monthly_price >= 0),
  monthly_sessions int not null check (monthly_sessions > 0),
  hours_per_session numeric(3,1),
  sort_order int not null default 0
);

-- Single-row table holding the pricing rules from the business plan.
create table public.pricing_settings (
  id boolean primary key default true check (id),
  companion_hourly_wage numeric(8,2) not null default 70,      -- twice minimum wage
  social_cost_factor numeric(4,2) not null default 1.3,        -- social benefits + national insurance
  travel_per_workday numeric(8,2) not null default 30,
  availability_surcharge_pct numeric(5,2) not null default 10, -- on contractor work
  management_fee_pct numeric(5,2) not null default 10,          -- on contractor work
  rep_first_hour numeric(8,2) not null default 300,             -- representative escort at contractor visits
  rep_additional_hour numeric(8,2) not null default 250
);

-- One row per login. Created by an admin; role decides what RLS lets the user see.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('admin', 'companion', 'family')),
  full_name text not null default '',
  phone text,
  created_at timestamptz not null default now()
);

create table public.staff_members (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.profiles (id) on delete set null,
  full_name text not null,
  job_title text not null check (job_title in ('personal_companion', 'social_worker', 'student')),
  gender text check (gender in ('f', 'm')),               -- used for client gender preference matching
  phone text,
  languages text[] not null default '{}',
  hourly_wage numeric(8,2),                               -- null = use pricing_settings default
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.staff_regions (
  staff_id uuid not null references public.staff_members (id) on delete cascade,
  region_id smallint not null references public.regions (id) on delete cascade,
  primary key (staff_id, region_id)
);
create index on public.staff_regions (region_id);

create table public.staff_availability (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff_members (id) on delete cascade,
  day date not null,
  from_time time,
  to_time time,
  note text,
  check (to_time is null or from_time is null or to_time > from_time)
);
create index on public.staff_availability (staff_id, day);

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  birth_date date,
  gender text check (gender in ('f', 'm')),
  region_id smallint references public.regions (id),
  address text,
  phone text,
  building_code text,
  plan_id text references public.membership_plans (id),
  member_since date,
  trial_ends_on date,                                     -- non-null and in the future = "תקופת היכרות"
  status text not null default 'active' check (status in ('active', 'paused', 'ended')),
  case_manager_id uuid references public.profiles (id) on delete set null,
  regular_companion_id uuid references public.staff_members (id) on delete set null,
  dependency_level text check (dependency_level in ('independent', 'light', 'moderate', 'high')),
  mobility_notes text,
  cognitive_notes text,
  monthly_budget_cap numeric(10,2),                       -- family-set ceiling for extras beyond the membership fee
  card_last4 text check (card_last4 ~ '^[0-9]{4}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.clients (region_id);
create index on public.clients (plan_id);
create index on public.clients (regular_companion_id);

-- People around the client: family (with or without a login) and the treating physician.
create table public.family_contacts (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  profile_id uuid references public.profiles (id) on delete set null,   -- set when the person has a login
  contact_type text not null default 'family' check (contact_type in ('family', 'physician')),
  full_name text not null,
  relation text,                                          -- בת / בן / רופא מטפל …
  phone text,
  permission text not null default 'view_only' check (permission in ('full', 'view_only')),
  is_orderer boolean not null default false,              -- מזמין/ת השירות: orders services, receives invoices
  note text,
  created_at timestamptz not null default now()
);
create index on public.family_contacts (client_id);
create index on public.family_contacts (profile_id);
-- At most one orderer per client.
create unique index family_contacts_one_orderer on public.family_contacts (client_id) where is_orderer;
-- 0002: what we know about each client (medical, preferences, legal documents).

create table public.client_medications (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  name text not null,
  dose text,
  schedule text,                                          -- בוקר וערב / פעם בשבוע …
  notes text,
  created_at timestamptz not null default now()
);
create index on public.client_medications (client_id);

create table public.client_allergies (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  allergen text not null,
  severity text not null default 'medium' check (severity in ('low', 'medium', 'high')),
  created_at timestamptz not null default now(),
  unique (client_id, allergen)
);

create table public.client_preferences (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  category text not null check (category in ('food', 'culture', 'routine', 'companion')),
  title text not null,
  details text,
  created_at timestamptz not null default now()
);
create index on public.client_preferences (client_id, category);

-- Files live in Storage bucket 'client-documents'; this row is the index.
create table public.client_documents (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  kind text not null check (kind in ('power_of_attorney', 'medical_power_of_attorney', 'advance_directive', 'other')),
  title text not null,
  storage_path text not null,
  uploaded_by uuid references public.profiles (id) on delete set null,
  uploaded_at timestamptz not null default now()
);
create index on public.client_documents (client_id);
-- 0003: vetted contractors (ספקים ובעלי מקצוע).

create table public.vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  trade text not null,                                    -- אינסטלציה / מיזוג אוויר / הסעות …
  contact_name text,
  phone text,
  email text,
  website text,                                           -- link to the vendor's own site
  relationship_started_on date,                           -- when the vendor started working with the company
  notes text,                                             -- free text
  license_expires_on date,
  insurance_expires_on date,
  is_active boolean not null default true,                -- manual off switch, separate from auto-freeze
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.vendor_regions (
  vendor_id uuid not null references public.vendors (id) on delete cascade,
  region_id smallint not null references public.regions (id) on delete cascade,
  primary key (vendor_id, region_id)
);
create index on public.vendor_regions (region_id);

-- מחירון מוסכם: one row per agreed price ("ביקור 350", "שעה 280", "המתנה 111" …).
create table public.vendor_price_items (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors (id) on delete cascade,
  label text not null,
  amount numeric(10,2) not null check (amount >= 0),
  sort_order int not null default 0
);
create index on public.vendor_price_items (vendor_id);
-- 0004: day-to-day operations: tasks, requests, visit summaries, receipts, feedback, incidents.

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete restrict,
  scheduled_date date not null,
  start_time time not null,
  end_time time,
  title text not null,
  region_id smallint references public.regions (id),
  staff_id uuid references public.staff_members (id) on delete set null,   -- companion
  vendor_id uuid references public.vendors (id) on delete set null,        -- contractor / taxi
  -- both null = "ללא שיבוץ"
  status text not null default 'planned'
    check (status in ('planned', 'confirmed', 'in_progress', 'completed', 'cancelled')),
  checked_in_at timestamptz,
  checked_out_at timestamptz,
  notes text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_time is null or end_time > start_time),
  check (checked_out_at is null or checked_in_at is null or checked_out_at >= checked_in_at)
);
create index on public.tasks (scheduled_date);
create index on public.tasks (client_id, scheduled_date);
create index on public.tasks (staff_id, scheduled_date);
create index on public.tasks (vendor_id);
create index on public.tasks (region_id);

-- The checklist in the companion's visit briefing.
create table public.task_briefing_items (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  label text not null,
  is_done boolean not null default false,
  sort_order int not null default 0
);
create index on public.task_briefing_items (task_id);

-- "בקשות חדשות מהמשפחות": a family asks, an admin turns it into a task.
create table public.service_requests (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  requested_by uuid references public.family_contacts (id) on delete set null,
  description text not null,
  status text not null default 'new' check (status in ('new', 'converted', 'declined')),
  task_id uuid references public.tasks (id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.service_requests (client_id);
create index on public.service_requests (status);

-- Every service closes with a written summary; an admin approves before the family sees it.
create table public.visit_summaries (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null unique references public.tasks (id) on delete cascade,
  author_id uuid references public.staff_members (id) on delete set null,
  body text not null default '',
  status text not null default 'draft' check (status in ('draft', 'pending_approval', 'approved', 'sent')),
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status in ('draft', 'pending_approval') or approved_at is not null)
);
create index on public.visit_summaries (status);

-- Photos live in Storage bucket 'visit-photos'.
create table public.visit_summary_photos (
  id uuid primary key default gen_random_uuid(),
  summary_id uuid not null references public.visit_summaries (id) on delete cascade,
  storage_path text not null,
  created_at timestamptz not null default now()
);
create index on public.visit_summary_photos (summary_id);

-- Scanned receipts (ארנק דיגיטלי). No task and no client yet = "ממתינות לשיוך".
create table public.receipts (
  id uuid primary key default gen_random_uuid(),
  task_id uuid references public.tasks (id) on delete set null,
  client_id uuid references public.clients (id) on delete set null,
  uploaded_by uuid references public.staff_members (id) on delete set null,
  amount numeric(10,2) not null check (amount >= 0),
  receipt_date date not null default current_date,
  storage_path text,                                      -- Storage bucket 'receipts'
  created_at timestamptz not null default now()
);
create index on public.receipts (client_id);
create index on public.receipts (task_id);

-- Family ratings of a visit ("דירוג איכות ממוצע").
create table public.task_feedback (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  given_by uuid references public.family_contacts (id) on delete set null,
  rating numeric(2,1) not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now()
);
create index on public.task_feedback (task_id);

-- Companion or family rating of a contractor job ("משובי איכות").
create table public.vendor_reviews (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete set null,
  reviewer_type text not null check (reviewer_type in ('companion', 'family')),
  rating numeric(2,1) not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now()
);
create index on public.vendor_reviews (vendor_id);

-- "חריגות": a change in condition or a problem reported from the field.
create table public.incidents (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete set null,
  reported_by uuid references public.staff_members (id) on delete set null,
  description text not null,
  severity text not null default 'medium' check (severity in ('low', 'medium', 'high')),
  status text not null default 'open' check (status in ('open', 'investigating', 'closed')),
  family_notified boolean not null default false,
  reported_at timestamptz not null default now(),
  closed_at timestamptz
);
create index on public.incidents (client_id);
create index on public.incidents (status);
-- 0005: billing. One invoice per client per month, made of typed lines.

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete restrict,
  billed_to uuid references public.family_contacts (id) on delete set null,   -- the orderer
  period_month date not null check (extract(day from period_month) = 1),      -- first day of the billed month
  status text not null default 'draft' check (status in ('draft', 'pending', 'paid', 'card_declined')),
  issued_at timestamptz,
  paid_at timestamptz,
  external_ref text,                                                          -- iCount document number
  created_at timestamptz not null default now(),
  unique (client_id, period_month)
);
create index on public.invoices (period_month);
create index on public.invoices (billed_to);

create table public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id) on delete cascade,
  kind text not null check (kind in (
    'membership', 'companion_overage', 'vendor_cost', 'availability_surcharge',
    'management_fee', 'representative_escort', 'transport', 'other')),
  description text not null,
  task_id uuid references public.tasks (id) on delete set null,
  amount numeric(10,2) not null,                                              -- negative allowed (credits)
  created_at timestamptz not null default now()
);
create index on public.invoice_lines (invoice_id);
create index on public.invoice_lines (task_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id) on delete cascade,
  amount numeric(10,2) not null check (amount > 0),
  status text not null check (status in ('pending', 'succeeded', 'failed')),
  method text not null default 'card',
  provider_ref text,
  attempted_at timestamptz not null default now()
);
create index on public.payments (invoice_id);
-- 0006: business rules in the database, helpers, and read-only views.

-- Keep updated_at fresh.
create function public.set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger staff_members_updated before update on public.staff_members for each row execute function public.set_updated_at();
create trigger clients_updated before update on public.clients for each row execute function public.set_updated_at();
create trigger vendors_updated before update on public.vendors for each row execute function public.set_updated_at();
create trigger tasks_updated before update on public.tasks for each row execute function public.set_updated_at();
create trigger visit_summaries_updated before update on public.visit_summaries for each row execute function public.set_updated_at();

-- A vendor is frozen when its licence or insurance has expired (or it is switched off).
create function public.vendor_is_frozen(v public.vendors) returns boolean
language sql
stable
set search_path = ''
as $$
  select not v.is_active
      or coalesce(v.license_expires_on < current_date, false)
      or coalesce(v.insurance_expires_on < current_date, false);
$$;

-- Rule: frozen vendors cannot be assigned to a task.
create function public.tasks_block_frozen_vendor() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v public.vendors;
begin
  if new.vendor_id is not null and (tg_op = 'INSERT' or new.vendor_id is distinct from old.vendor_id) then
    select * into v from public.vendors where id = new.vendor_id;
    if found and public.vendor_is_frozen(v) then
      raise exception 'Vendor "%" is frozen (expired licence or insurance) and cannot be assigned', v.name
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;
create trigger tasks_block_frozen_vendor before insert or update of vendor_id on public.tasks
  for each row execute function public.tasks_block_frozen_vendor();

-- Rule: an approved summary needs an approver; stamp approval time automatically.
create function public.visit_summaries_stamp() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status in ('approved', 'sent') and new.approved_at is null then
    new.approved_at = now();
  end if;
  if new.status = 'sent' and new.sent_at is null then
    new.sent_at = now();
  end if;
  return new;
end;
$$;
create trigger visit_summaries_stamp before insert or update on public.visit_summaries
  for each row execute function public.visit_summaries_stamp();

-- Identity helpers for RLS. SECURITY DEFINER so they can read the tables their own policies protect.
create function public.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin');
$$;

create function public.my_staff_id() returns uuid
language sql stable security definer set search_path = ''
as $$
  select id from public.staff_members where profile_id = (select auth.uid()) limit 1;
$$;

-- Companion may see a client if they are the regular companion or have a task with them.
create function public.companion_sees_client(c uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.my_staff_id() is not null and (
    exists (select 1 from public.clients where id = c and regular_companion_id = public.my_staff_id())
    or exists (select 1 from public.tasks where client_id = c and staff_id = public.my_staff_id())
  );
$$;

create function public.is_family_of(c uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.family_contacts
    where client_id = c and profile_id = (select auth.uid()) and contact_type = 'family'
  );
$$;

create function public.family_can_request(c uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.family_contacts
    where client_id = c and profile_id = (select auth.uid()) and permission = 'full'
  );
$$;

create function public.task_client(t uuid) returns uuid
language sql stable security definer set search_path = ''
as $$
  select client_id from public.tasks where id = t;
$$;

-- Companion check-in / check-out. Companions cannot update tasks directly; these are their only write path.
create function public.check_in(p_task uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.tasks
     set checked_in_at = coalesce(checked_in_at, now()), status = 'in_progress'
   where id = p_task and staff_id = public.my_staff_id() and status in ('planned', 'confirmed', 'in_progress');
  if not found then
    raise exception 'Task not found or not assigned to you' using errcode = 'insufficient_privilege';
  end if;
end;
$$;

create function public.check_out(p_task uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.tasks
     set checked_out_at = now(), status = 'completed'
   where id = p_task and staff_id = public.my_staff_id() and checked_in_at is not null and checked_out_at is null;
  if not found then
    raise exception 'Task not found, not assigned to you, or not checked in' using errcode = 'insufficient_privilege';
  end if;
end;
$$;

-- Views run with the caller's RLS (security_invoker), so they never widen access.
create view public.vendors_overview with (security_invoker = true) as
select v.*,
       public.vendor_is_frozen(v) as is_frozen,
       (select round(avg(r.rating), 1) from public.vendor_reviews r where r.vendor_id = v.id) as avg_rating,
       (select count(*) from public.vendor_reviews r where r.vendor_id = v.id) as review_count
from public.vendors v;

create view public.invoice_totals with (security_invoker = true) as
select i.id as invoice_id, i.client_id, i.period_month, i.status,
       coalesce(sum(l.amount), 0)::numeric(10,2) as total,
       coalesce(sum(l.amount) filter (where l.kind = 'membership'), 0)::numeric(10,2) as membership_total
from public.invoices i
left join public.invoice_lines l on l.invoice_id = i.id
group by i.id;

-- Sessions used per client per month vs the plan quota ("מפגשים 5 / 8").
create view public.client_month_usage with (security_invoker = true) as
select c.id as client_id,
       date_trunc('month', t.scheduled_date)::date as month,
       count(*) filter (where t.status = 'completed' and t.staff_id is not null) as sessions_used,
       p.monthly_sessions as sessions_quota
from public.clients c
join public.tasks t on t.client_id = c.id
left join public.membership_plans p on p.id = c.plan_id
group by c.id, date_trunc('month', t.scheduled_date), p.monthly_sessions;

-- Companion hours per month ("שעות החודש") from check-in/out.
create view public.staff_month_hours with (security_invoker = true) as
select t.staff_id,
       date_trunc('month', t.scheduled_date)::date as month,
       round(sum(extract(epoch from (t.checked_out_at - t.checked_in_at)) / 3600)::numeric, 2) as hours
from public.tasks t
where t.staff_id is not null and t.checked_in_at is not null and t.checked_out_at is not null
group by t.staff_id, date_trunc('month', t.scheduled_date);
-- 0007: row level security. Default deny; anonymous users get nothing.
--   admin      : everything
--   companion  : only their assigned tasks / clients, their own summaries, receipts and incident reports
--   family     : only their own client's data, approved summaries, and (with full permission) new requests

do $$
declare t text;
begin
  foreach t in array array[
    'regions', 'membership_plans', 'pricing_settings', 'profiles', 'staff_members', 'staff_regions', 'staff_availability',
    'clients', 'family_contacts', 'client_medications', 'client_allergies', 'client_preferences', 'client_documents',
    'vendors', 'vendor_regions', 'vendor_price_items',
    'tasks', 'task_briefing_items', 'service_requests', 'visit_summaries', 'visit_summary_photos', 'receipts',
    'task_feedback', 'vendor_reviews', 'incidents', 'invoices', 'invoice_lines', 'payments'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('create policy "admin all" on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- Views: no access for anon.
revoke all on public.vendors_overview, public.invoice_totals, public.client_month_usage, public.staff_month_hours from anon;

-- Reference data is readable by any signed-in user.
create policy "read regions" on public.regions for select to authenticated using (true);
create policy "read plans" on public.membership_plans for select to authenticated using (true);

-- Everyone can read their own profile.
create policy "read own profile" on public.profiles for select to authenticated using (id = (select auth.uid()));

-- ---------- Companion ----------
create policy "companion own staff row" on public.staff_members for select to authenticated using (profile_id = (select auth.uid()));
create policy "companion own regions" on public.staff_regions for select to authenticated using (staff_id = public.my_staff_id());

create policy "companion clients" on public.clients for select to authenticated using (public.companion_sees_client(id));
create policy "companion client contacts" on public.family_contacts for select to authenticated using (public.companion_sees_client(client_id));
create policy "companion medications" on public.client_medications for select to authenticated using (public.companion_sees_client(client_id));
create policy "companion allergies" on public.client_allergies for select to authenticated using (public.companion_sees_client(client_id));
create policy "companion preferences" on public.client_preferences for select to authenticated using (public.companion_sees_client(client_id));

create policy "companion tasks" on public.tasks for select to authenticated using (staff_id = public.my_staff_id());
create policy "companion vendors on own tasks" on public.vendors for select to authenticated
  using (exists (select 1 from public.tasks t where t.vendor_id = vendors.id and t.staff_id = public.my_staff_id()));

create policy "companion briefing read" on public.task_briefing_items for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id and t.staff_id = public.my_staff_id()));
create policy "companion briefing tick" on public.task_briefing_items for update to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id and t.staff_id = public.my_staff_id()))
  with check (exists (select 1 from public.tasks t where t.id = task_id and t.staff_id = public.my_staff_id()));

-- Summaries: write only while draft / pending; approval is an admin action.
create policy "companion summaries read" on public.visit_summaries for select to authenticated using (author_id = public.my_staff_id());
create policy "companion summaries insert" on public.visit_summaries for insert to authenticated
  with check (author_id = public.my_staff_id() and status in ('draft', 'pending_approval')
              and exists (select 1 from public.tasks t where t.id = task_id and t.staff_id = public.my_staff_id()));
create policy "companion summaries update" on public.visit_summaries for update to authenticated
  using (author_id = public.my_staff_id() and status in ('draft', 'pending_approval'))
  with check (author_id = public.my_staff_id() and status in ('draft', 'pending_approval'));
create policy "companion summary photos" on public.visit_summary_photos for all to authenticated
  using (exists (select 1 from public.visit_summaries s where s.id = summary_id and s.author_id = public.my_staff_id() and s.status in ('draft', 'pending_approval')))
  with check (exists (select 1 from public.visit_summaries s where s.id = summary_id and s.author_id = public.my_staff_id() and s.status in ('draft', 'pending_approval')));

create policy "companion receipts read" on public.receipts for select to authenticated using (uploaded_by = public.my_staff_id());
create policy "companion receipts insert" on public.receipts for insert to authenticated with check (uploaded_by = public.my_staff_id());
create policy "companion incidents read" on public.incidents for select to authenticated using (reported_by = public.my_staff_id());
create policy "companion incidents insert" on public.incidents for insert to authenticated with check (reported_by = public.my_staff_id());

-- ---------- Family ----------
create policy "family client" on public.clients for select to authenticated using (public.is_family_of(id));
create policy "family contacts" on public.family_contacts for select to authenticated using (public.is_family_of(client_id));
create policy "family tasks" on public.tasks for select to authenticated using (public.is_family_of(client_id));
create policy "family summaries" on public.visit_summaries for select to authenticated
  using (status in ('approved', 'sent') and public.is_family_of(public.task_client(task_id)));
create policy "family summary photos" on public.visit_summary_photos for select to authenticated
  using (exists (select 1 from public.visit_summaries s
                 where s.id = summary_id and s.status in ('approved', 'sent') and public.is_family_of(public.task_client(s.task_id))));
create policy "family requests read" on public.service_requests for select to authenticated using (public.is_family_of(client_id));
create policy "family requests insert" on public.service_requests for insert to authenticated
  with check (public.family_can_request(client_id) and status = 'new' and task_id is null);
create policy "family invoices" on public.invoices for select to authenticated
  using (exists (select 1 from public.family_contacts f where f.id = billed_to and f.profile_id = (select auth.uid())));
create policy "family invoice lines" on public.invoice_lines for select to authenticated
  using (exists (select 1 from public.invoices i join public.family_contacts f on f.id = i.billed_to
                 where i.id = invoice_id and f.profile_id = (select auth.uid())));

-- Check-in/out RPCs are for signed-in users only.
revoke execute on function public.check_in(uuid), public.check_out(uuid) from public, anon;
grant execute on function public.check_in(uuid), public.check_out(uuid) to authenticated;
revoke execute on function public.is_admin(), public.my_staff_id(), public.companion_sees_client(uuid),
  public.is_family_of(uuid), public.family_can_request(uuid), public.task_client(uuid) from public, anon;
grant execute on function public.is_admin(), public.my_staff_id(), public.companion_sees_client(uuid),
  public.is_family_of(uuid), public.family_can_request(uuid), public.task_client(uuid) to authenticated;

-- ---------- Storage: private buckets, admin-only for now ----------
insert into storage.buckets (id, name, public) values
  ('client-documents', 'client-documents', false),
  ('visit-photos', 'visit-photos', false),
  ('receipts', 'receipts', false)
on conflict (id) do nothing;

create policy "admin storage" on storage.objects for all to authenticated
  using (bucket_id in ('client-documents', 'visit-photos', 'receipts') and public.is_admin())
  with check (bucket_id in ('client-documents', 'visit-photos', 'receipts') and public.is_admin());
-- 0008: notes and highlights for whoever accompanies the client.
-- kind 'highlight' = a point the companion must not miss (shown first); 'note' = general remark.

create table public.client_notes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  kind text not null default 'highlight' check (kind in ('highlight', 'note')),
  body text not null check (length(btrim(body)) > 0),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.client_notes (client_id, kind);

create trigger client_notes_updated before update on public.client_notes
  for each row execute function public.set_updated_at();

alter table public.client_notes enable row level security;
revoke all on public.client_notes from anon;

create policy "admin all" on public.client_notes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
-- A companion reads the notes of clients they work with (regular companion or assigned task).
create policy "companion notes" on public.client_notes for select to authenticated
  using (public.companion_sees_client(client_id));
-- 0009: recurring visit slots (what each client asked for), auto-generated tasks,
--       companion account linking, and moving billing fields out of `clients`.
-- Comments are ASCII on purpose (safe to paste anywhere).

-- ---------- Billing fields leave `clients` so companions (who may read clients) never see them ----------
create table public.client_billing (
  client_id uuid primary key references public.clients (id) on delete cascade,
  card_last4 text check (card_last4 ~ '^[0-9]{4}$'),
  monthly_budget_cap numeric(10,2) check (monthly_budget_cap >= 0)
);
insert into public.client_billing (client_id, card_last4, monthly_budget_cap)
select id, card_last4, monthly_budget_cap from public.clients
where card_last4 is not null or monthly_budget_cap is not null;
alter table public.clients drop column card_last4, drop column monthly_budget_cap;

-- ---------- Recurring slots ----------
create table public.client_visit_slots (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),          -- 0 = Sunday (same as Postgres dow / JS getDay)
  start_time time not null,
  end_time time,
  purpose text not null default '',
  staff_id uuid references public.staff_members (id) on delete set null,
  valid_from date not null default current_date,
  valid_to date,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_time is null or end_time > start_time),
  check (valid_to is null or valid_to >= valid_from)
);
create index on public.client_visit_slots (client_id);
create index on public.client_visit_slots (staff_id);
create trigger client_visit_slots_updated before update on public.client_visit_slots
  for each row execute function public.set_updated_at();

-- Dates an admin deleted on purpose, so generation does not bring them back.
create table public.slot_skips (
  slot_id uuid not null references public.client_visit_slots (id) on delete cascade,
  day date not null,
  primary key (slot_id, day)
);

alter table public.tasks add column slot_id uuid references public.client_visit_slots (id) on delete set null;
create unique index tasks_slot_day_unique on public.tasks (slot_id, scheduled_date) where slot_id is not null;

-- ---------- Generation (idempotent) ----------
create function public.generate_tasks_from_slots(p_from date default current_date, p_to date default current_date + 30)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare n int;
begin
  -- auth.uid() is null for the scheduled job (postgres); signed-in callers must be admins.
  if (select auth.uid()) is not null and not public.is_admin() then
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

-- Deleting a generated future task remembers the date (unless the slot itself is being changed).
create function public.tasks_remember_skip() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.slot_id is not null and old.scheduled_date >= current_date
     and coalesce(current_setting('app.slot_sync', true), '') <> '1' then
    insert into public.slot_skips (slot_id, day) values (old.slot_id, old.scheduled_date) on conflict do nothing;
  end if;
  return old;
end;
$$;
create trigger tasks_remember_skip before delete on public.tasks
  for each row execute function public.tasks_remember_skip();

-- Editing a slot updates its future planned tasks, but only the fields nobody changed by hand.
create function public.slots_propagate() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare old_title text := coalesce(nullif(btrim(old.purpose), ''), 'ביקור');
        new_title text := coalesce(nullif(btrim(new.purpose), ''), 'ביקור');
begin
  perform set_config('app.slot_sync', '1', true);

  if not new.is_active or new.weekday <> old.weekday then
    -- gone or moved to another weekday: drop future planned visits; regeneration re-creates the moved ones
    delete from public.tasks
     where slot_id = new.id and status = 'planned' and checked_in_at is null and scheduled_date >= current_date;
  elsif new.valid_to is not null and new.valid_to is distinct from old.valid_to then
    delete from public.tasks
     where slot_id = new.id and status = 'planned' and checked_in_at is null and scheduled_date > new.valid_to;
  end if;

  update public.tasks t set
    start_time = case when t.start_time = old.start_time then new.start_time else t.start_time end,
    end_time   = case when t.end_time is not distinct from old.end_time then new.end_time else t.end_time end,
    title      = case when t.title = old_title then new_title else t.title end,
    staff_id   = case when t.staff_id is not distinct from old.staff_id then new.staff_id else t.staff_id end
   where t.slot_id = new.id and t.status = 'planned' and t.scheduled_date >= current_date;

  perform set_config('app.slot_sync', '', true);
  return new;
end;
$$;
create trigger client_visit_slots_propagate after update on public.client_visit_slots
  for each row execute function public.slots_propagate();

-- Deleting a slot removes its future planned visits (past and in-progress ones stay as history).
create function public.slots_before_delete() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.slot_sync', '1', true);
  delete from public.tasks
   where slot_id = old.id and status = 'planned' and checked_in_at is null and scheduled_date >= current_date;
  perform set_config('app.slot_sync', '', true);
  return old;
end;
$$;
create trigger client_visit_slots_before_delete before delete on public.client_visit_slots
  for each row execute function public.slots_before_delete();

-- ---------- Companion accounts ----------
alter table public.profiles add column if not exists email text;

create function public.link_staff_account(p_staff uuid, p_email text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare u uuid; nm text; existing text;
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  select id into u from auth.users where lower(email) = lower(btrim(p_email));
  if u is null then
    raise exception 'No user with that email' using errcode = 'no_data_found';
  end if;
  select role into existing from public.profiles where id = u;
  if existing = 'admin' then
    raise exception 'That account is an admin account' using errcode = 'invalid_parameter_value';
  end if;
  if exists (select 1 from public.staff_members where profile_id = u and id <> p_staff) then
    raise exception 'That account is already linked to another companion' using errcode = 'unique_violation';
  end if;
  select full_name into nm from public.staff_members where id = p_staff;
  insert into public.profiles (id, role, full_name, email)
  values (u, 'companion', coalesce(nm, ''), lower(btrim(p_email)))
  on conflict (id) do update set role = 'companion', full_name = excluded.full_name, email = excluded.email;
  update public.staff_members set profile_id = u where id = p_staff;
end;
$$;

create function public.unlink_staff_account(p_staff uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  update public.staff_members set profile_id = null where id = p_staff;
end;
$$;

-- ---------- RLS ----------
alter table public.client_billing enable row level security;
alter table public.client_visit_slots enable row level security;
alter table public.slot_skips enable row level security;
revoke all on public.client_billing, public.client_visit_slots, public.slot_skips from anon;

create policy "admin all" on public.client_billing for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin all" on public.client_visit_slots for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin all" on public.slot_skips for all to authenticated using (public.is_admin()) with check (public.is_admin());
-- Companions read the recurring requests of the clients they work with.
create policy "companion slots" on public.client_visit_slots for select to authenticated
  using (public.companion_sees_client(client_id));

revoke execute on function public.generate_tasks_from_slots(date, date), public.link_staff_account(uuid, text),
  public.unlink_staff_account(uuid) from public, anon;
grant execute on function public.generate_tasks_from_slots(date, date), public.link_staff_account(uuid, text),
  public.unlink_staff_account(uuid) to authenticated;

-- ---------- Optional nightly generation (the app also generates whenever an admin opens it) ----------
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('generate-visit-tasks', '0 1 * * *',
    'select public.generate_tasks_from_slots(current_date, current_date + 30)');
exception when others then
  raise notice 'pg_cron not enabled (%); the app generates visits when an admin opens it.', sqlerrm;
end;
$$;
-- 0010: extra expenses a companion reports (e.g. bought food for themselves during a visit).
-- Companions add their own and see them; an admin approves or rejects. Approved ones count in payroll.

create table public.staff_expenses (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff_members (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete set null,
  expense_date date not null default current_date,
  amount numeric(10,2) not null check (amount > 0),
  description text not null check (length(btrim(description)) > 0),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.staff_expenses (staff_id, expense_date);

alter table public.staff_expenses enable row level security;
revoke all on public.staff_expenses from anon;

create policy "admin all" on public.staff_expenses for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "companion own expenses read" on public.staff_expenses for select to authenticated
  using (staff_id = public.my_staff_id());
create policy "companion own expenses insert" on public.staff_expenses for insert to authenticated
  with check (staff_id = public.my_staff_id() and status = 'pending' and reviewed_by is null and reviewed_at is null);
-- A companion may withdraw an expense only while it is still pending.
create policy "companion own expenses delete" on public.staff_expenses for delete to authenticated
  using (staff_id = public.my_staff_id() and status = 'pending');
-- 0011: planned vs actual visit time. Extra time beyond the plan (after a grace period) can be
-- billed to the client (an invoice line) or waived by an admin. The companion is always paid for
-- actual hours (payroll uses check-in/out), so no separate pay record is needed here.

alter table public.pricing_settings
  add column if not exists overtime_grace_minutes int not null default 15 check (overtime_grace_minutes >= 0),
  add column if not exists overtime_first_hour numeric(8,2) not null default 300,       -- same rates as the invoice "1 + 2" example
  add column if not exists overtime_additional_hour numeric(8,2) not null default 250;

create table public.visit_overtime (
  task_id uuid primary key references public.tasks (id) on delete cascade,
  decision text not null check (decision in ('billed', 'waived')),
  overtime_minutes int not null check (overtime_minutes > 0),
  client_charge numeric(10,2) not null default 0 check (client_charge >= 0),
  invoice_line_id uuid references public.invoice_lines (id) on delete set null,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz not null default now()
);

alter table public.visit_overtime enable row level security;
revoke all on public.visit_overtime from anon;
create policy "admin all" on public.visit_overtime for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Decide on a visit's overtime: p_bill = true bills the client (creates the month's draft invoice if needed).
create function public.decide_visit_overtime(p_task uuid, p_bill boolean) returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks;
  s public.pricing_settings;
  planned_min numeric;
  actual_min numeric;
  over_min numeric;
  charge numeric := 0;
  month_start date;
  inv public.invoices;
  line_id uuid;
  orderer uuid;
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  select * into t from public.tasks where id = p_task;
  if not found then raise exception 'Task not found' using errcode = 'no_data_found'; end if;
  if t.end_time is null or t.checked_in_at is null or t.checked_out_at is null then
    raise exception 'Visit has no planned end or no actual times' using errcode = 'invalid_parameter_value';
  end if;
  if exists (select 1 from public.visit_overtime where task_id = p_task) then
    raise exception 'Already decided' using errcode = 'unique_violation';
  end if;
  select * into s from public.pricing_settings where id;

  planned_min := extract(epoch from (t.end_time - t.start_time)) / 60;
  actual_min := extract(epoch from (t.checked_out_at - t.checked_in_at)) / 60;
  over_min := round(actual_min - planned_min);
  if over_min < s.overtime_grace_minutes or over_min <= 0 then
    raise exception 'No billable overtime' using errcode = 'invalid_parameter_value';
  end if;

  if p_bill then
    charge := round(least(over_min, 60) / 60 * s.overtime_first_hour
                    + greatest(over_min - 60, 0) / 60 * s.overtime_additional_hour, 2);
    month_start := date_trunc('month', t.scheduled_date)::date;
    select * into inv from public.invoices where client_id = t.client_id and period_month = month_start;
    if not found then
      select id into orderer from public.family_contacts where client_id = t.client_id and is_orderer limit 1;
      insert into public.invoices (client_id, billed_to, period_month, status)
      values (t.client_id, orderer, month_start, 'draft') returning * into inv;
    elsif inv.status = 'paid' then
      raise exception 'Invoice already paid' using errcode = 'check_violation';
    end if;
    insert into public.invoice_lines (invoice_id, kind, description, task_id, amount)
    values (inv.id, 'companion_overage',
            'תוספת זמן ביקור ' || to_char(t.scheduled_date, 'DD.MM') || ' — ' || over_min::int || ' דק׳',
            t.id, charge)
    returning id into line_id;
  end if;

  insert into public.visit_overtime (task_id, decision, overtime_minutes, client_charge, invoice_line_id, decided_by)
  values (p_task, case when p_bill then 'billed' else 'waived' end, over_min::int, charge, line_id, (select auth.uid()));
  return charge;
end;
$$;

-- Undo a decision (removes the invoice line it created, unless the invoice was already paid).
create function public.revert_visit_overtime(p_task uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare d public.visit_overtime; st text;
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  select * into d from public.visit_overtime where task_id = p_task;
  if not found then return; end if;
  if d.invoice_line_id is not null then
    select i.status into st from public.invoice_lines l join public.invoices i on i.id = l.invoice_id where l.id = d.invoice_line_id;
    if st = 'paid' then
      raise exception 'Invoice already paid' using errcode = 'check_violation';
    end if;
    delete from public.invoice_lines where id = d.invoice_line_id;
  end if;
  delete from public.visit_overtime where task_id = p_task;
end;
$$;

revoke execute on function public.decide_visit_overtime(uuid, boolean), public.revert_visit_overtime(uuid) from public, anon;
grant execute on function public.decide_visit_overtime(uuid, boolean), public.revert_visit_overtime(uuid) to authenticated;
-- 0012: the office planning board. Things the office must arrange well before a visit
-- (transport, tickets, a contractor, a doctor ...), with a status and who is handling it.

create table public.coordination_items (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete set null,       -- the visit it is for, if any
  vendor_id uuid references public.vendors (id) on delete set null,   -- the contractor / taxi company used
  kind text not null check (kind in ('transport', 'tickets', 'contractor', 'doctor', 'other')),
  title text not null check (length(btrim(title)) > 0),
  event_date date not null,                                           -- when it happens
  due_date date,                                                      -- office must finish arranging by then
  assignee_id uuid references public.profiles (id) on delete set null, -- office person handling it
  status text not null default 'new' check (status in ('new', 'in_progress', 'ordered', 'done', 'cancelled')),
  notes text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  check (due_date is null or due_date <= event_date)
);
create index on public.coordination_items (event_date);
create index on public.coordination_items (client_id);
create index on public.coordination_items (assignee_id);
create index on public.coordination_items (status);

create trigger coordination_items_updated before update on public.coordination_items
  for each row execute function public.set_updated_at();

alter table public.coordination_items enable row level security;
revoke all on public.coordination_items from anon;
create policy "admin all" on public.coordination_items for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---- reference data ----
-- Required reference data (regions, plans, pricing rules). Safe to re-run.
insert into public.regions (name) values
  ('רמת השרון'), ('הרצליה'), ('צפון ת"א'), ('רעננה')
on conflict (name) do nothing;

insert into public.membership_plans (id, name, monthly_price, monthly_sessions, hours_per_session, sort_order) values
  ('basic', 'בסיסי', 1600, 4, null, 1),
  ('platinum', 'פלטינום', 3500, 8, 3, 2),
  ('top_platinum', 'טופ פלטינום', 10000, 12, null, 3)
on conflict (id) do nothing;

insert into public.pricing_settings (id) values (true) on conflict (id) do nothing;

-- Leads: people / families the office is talking to before they join the club.
-- Private to admins (RLS). Landing-page capture can be added later through a security-definer function.

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  phone text,
  email text,
  source text not null default 'manual' check (source in ('manual', 'landing', 'whatsapp', 'referral', 'other')),
  status text not null default 'new' check (status in ('new', 'talked', 'meeting', 'joined', 'not_relevant')),
  notes text not null default '',
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.leads (status);
create index on public.leads (created_at desc);

create trigger leads_updated before update on public.leads
  for each row execute function public.set_updated_at();

alter table public.leads enable row level security;
revoke all on public.leads from anon;
create policy "admin all" on public.leads for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Office staff: a login that sees only the sections an admin gives it (today: "leads").
-- Admins keep everything. Access is enforced here in the database, not only by hiding tabs in the app.

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin', 'companion', 'family', 'office'));
alter table public.profiles add column if not exists sections text[] not null default '{}';

-- True when the signed-in user is office staff who was given this section.
create or replace function public.has_section(p_section text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select p.role = 'office' and p_section = any (p.sections) from public.profiles p where p.id = (select auth.uid())),
    false);
$$;
revoke execute on function public.has_section(text) from public, anon;
grant execute on function public.has_section(text) to authenticated;

-- Leads: admins and office staff with the "leads" section.
drop policy if exists "admin all" on public.leads;
drop policy if exists "leads access" on public.leads;
create policy "leads access" on public.leads for all to authenticated
  using (public.is_admin() or public.has_section('leads'))
  with check (public.is_admin() or public.has_section('leads'));

-- Admin tool: give an existing login (created in Supabase Authentication) office access to some sections.
create or replace function public.set_office_access(p_email text, p_name text, p_sections text[]) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid; existing text;
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from unnest(coalesce(p_sections, '{}')) s where s <> all (array['leads'])) then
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

create or replace function public.remove_office_access(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  delete from public.profiles where id = p_id and role = 'office';
end;
$$;

revoke execute on function public.set_office_access(text, text, text[]), public.remove_office_access(uuid) from public, anon;
grant execute on function public.set_office_access(text, text, text[]), public.remove_office_access(uuid) to authenticated;

-- 0015: (1) only the owner may delete clients, (2) a history of impressions per vendor.
-- Safe to run more than once.

-- ---------- 1. Owner ----------
alter table public.profiles add column if not exists is_owner boolean not null default false;

-- Alon Kunik is the owner.
update public.profiles p set is_owner = true
from auth.users u
where u.id = p.id and lower(u.email) = 'alonkunik@gmail.com';

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.is_owner and p.role = 'admin' from public.profiles p where p.id = (select auth.uid())), false);
$$;
revoke execute on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;

-- Clients: admins read, add and edit; only the owner deletes.
drop policy if exists "admin all" on public.clients;
drop policy if exists "admin read" on public.clients;
drop policy if exists "admin insert" on public.clients;
drop policy if exists "admin update" on public.clients;
drop policy if exists "owner delete" on public.clients;
create policy "admin read" on public.clients for select to authenticated using (public.is_admin());
create policy "admin insert" on public.clients for insert to authenticated with check (public.is_admin());
create policy "admin update" on public.clients for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "owner delete" on public.clients for delete to authenticated using (public.is_owner());

-- ---------- 2. Vendor impressions ----------
create table if not exists public.vendor_notes (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete set null,       -- the job it is about, if any
  rating smallint check (rating between 1 and 5),
  note text not null check (length(btrim(note)) > 0),
  author_id uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists vendor_notes_vendor_idx on public.vendor_notes (vendor_id, created_at desc);

alter table public.vendor_notes enable row level security;
revoke all on public.vendor_notes from anon;
drop policy if exists "admin all" on public.vendor_notes;
create policy "admin all" on public.vendor_notes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- 0016: the intake questionnaire ("שאלון קליטה, היכרות ומיפוי צרכים") per client, plus plan names as in the price sheet.
-- Safe to run more than once.

-- Answers that companions assigned to the client may read (life story, daily needs, home systems...).
create table if not exists public.client_intake (
  client_id uuid primary key references public.clients (id) on delete cascade,
  answers jsonb not null default '{}' check (jsonb_typeof(answers) = 'object'),
  updated_by uuid references public.profiles (id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now()
);

-- Sensitive answers (ID number, spare key location, payment method): admins only.
create table if not exists public.client_intake_private (
  client_id uuid primary key references public.clients (id) on delete cascade,
  answers jsonb not null default '{}' check (jsonb_typeof(answers) = 'object'),
  updated_by uuid references public.profiles (id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now()
);

drop trigger if exists client_intake_updated on public.client_intake;
create trigger client_intake_updated before update on public.client_intake
  for each row execute function public.set_updated_at();
drop trigger if exists client_intake_private_updated on public.client_intake_private;
create trigger client_intake_private_updated before update on public.client_intake_private
  for each row execute function public.set_updated_at();

alter table public.client_intake enable row level security;
alter table public.client_intake_private enable row level security;
revoke all on public.client_intake, public.client_intake_private from anon;

drop policy if exists "admin all" on public.client_intake;
create policy "admin all" on public.client_intake for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "companion intake" on public.client_intake;
create policy "companion intake" on public.client_intake for select to authenticated
  using (public.companion_sees_client(client_id));

drop policy if exists "admin all" on public.client_intake_private;
create policy "admin all" on public.client_intake_private for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Plan names and meeting length as in the price sheet (prices are left as they are).
update public.membership_plans set name = 'Business', hours_per_session = 2 where id = 'basic';
update public.membership_plans set name = 'Platinum', hours_per_session = 3 where id = 'platinum';
update public.membership_plans set name = 'Top Platinum', hours_per_session = 4 where id = 'top_platinum';

-- 0017: office staff can also be given the "materials" tab (the files themselves are public site assets; this only opens the admin tab).
-- Safe to run more than once.

create or replace function public.set_office_access(p_email text, p_name text, p_sections text[]) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid; existing text;
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from unnest(coalesce(p_sections, '{}')) s where s <> all (array['leads','materials'])) then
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

-- 0018: the client (family) portal. A family member signs in and sees only their own parent's data.
-- Safe to run more than once.

-- Companion photo, shown to the family. Files live in the public bucket "staff-photos"; only admins can write.
alter table public.staff_members add column if not exists photo_path text;
insert into storage.buckets (id, name, public) values ('staff-photos', 'staff-photos', true) on conflict (id) do nothing;
drop policy if exists "staff photos admin write" on storage.objects;
create policy "staff photos admin write" on storage.objects for all to authenticated
  using (bucket_id = 'staff-photos' and public.is_admin())
  with check (bucket_id = 'staff-photos' and public.is_admin());

-- Families read their visits only through portal_data(), which leaves out internal notes. Drop the broad direct policy from 0007.
drop policy if exists "family tasks" on public.tasks;

-- A request can carry a category and a preferred date.
alter table public.service_requests add column if not exists category text;
alter table public.service_requests add column if not exists preferred_date date;

-- Conversation between the company and a client's family. One thread per client.
create table if not exists public.client_messages (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  from_family boolean not null,
  sender_id uuid references public.profiles (id) on delete set null default auth.uid(),
  sender_name text,
  body text not null check (length(btrim(body)) > 0 and length(body) <= 4000),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists client_messages_client_idx on public.client_messages (client_id, created_at);
alter table public.client_messages enable row level security;
drop policy if exists "admin all" on public.client_messages;
create policy "admin all" on public.client_messages for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "family read thread" on public.client_messages;
create policy "family read thread" on public.client_messages for select to authenticated using (public.is_family_of(client_id));
drop policy if exists "family write thread" on public.client_messages;
create policy "family write thread" on public.client_messages for insert to authenticated
  with check (public.is_family_of(client_id) and from_family and sender_id = (select auth.uid()));

-- Admin: give a family contact a login (create the user in Supabase Authentication first), or take it away.
create or replace function public.set_family_access(p_email text, p_name text, p_contact_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid; existing text; contact_name text;
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  select full_name into contact_name from public.family_contacts where id = p_contact_id and contact_type = 'family';
  if contact_name is null then
    raise exception 'Unknown contact' using errcode = 'no_data_found';
  end if;
  select id into u from auth.users where lower(email) = lower(btrim(p_email));
  if u is null then
    raise exception 'No user with that email' using errcode = 'no_data_found';
  end if;
  select role into existing from public.profiles where id = u;
  if existing is not null and existing <> 'family' then
    raise exception 'That account already has another role' using errcode = 'invalid_parameter_value';
  end if;
  insert into public.profiles (id, role, full_name, email)
  values (u, 'family', coalesce(nullif(btrim(p_name), ''), contact_name), lower(btrim(p_email)))
  on conflict (id) do update set email = excluded.email;
  update public.family_contacts set profile_id = u where id = p_contact_id;
end;
$$;

create or replace function public.remove_family_access(p_contact_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare u uuid;
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  select profile_id into u from public.family_contacts where id = p_contact_id;
  update public.family_contacts set profile_id = null where id = p_contact_id;
  if u is not null and not exists (select 1 from public.family_contacts where profile_id = u)
     and exists (select 1 from public.profiles where id = u and role = 'family') then
    delete from public.profiles where id = u;
  end if;
end;
$$;

-- Everything the portal shows, in one call, limited to the caller's own clients and to fields a family may see
-- (no internal notes, no pay rates, no check-in times).
create or replace function public.portal_data() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare uid uuid := (select auth.uid()); res jsonb;
begin
  if uid is null then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(q.x order by q.x ->> 'name'), '[]'::jsonb) into res
  from (
    select jsonb_build_object(
      'id', c.id,
      'name', c.full_name,
      'plan_id', c.plan_id,
      'plan_name', mp.name,
      'plan_fee', mp.monthly_price,
      'plan_sessions', mp.monthly_sessions,
      'plan_hours', mp.hours_per_session,
      'trial_ends_on', c.trial_ends_on,
      'my_contact_id', fc.id,
      'my_name', fc.full_name,
      'can_request', fc.permission = 'full',
      'companion', case when s.id is null then null
                        else jsonb_build_object('name', s.full_name, 'phone', s.phone, 'photo', s.photo_path) end,
      'contacts', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', f.id, 'name', f.full_name, 'relation', f.relation, 'phone', f.phone,
                     'type', f.contact_type, 'orderer', f.is_orderer) order by f.is_orderer desc, f.full_name), '[]'::jsonb)
                   from public.family_contacts f where f.client_id = c.id),
      'visits', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', t.id, 'date', t.scheduled_date, 'start', t.start_time, 'end', t.end_time,
                   'title', t.title, 'status', t.status, 'who', st.full_name, 'summary', vs.body)
                   order by t.scheduled_date desc, t.start_time desc), '[]'::jsonb)
                 from public.tasks t
                 left join public.staff_members st on st.id = t.staff_id
                 left join public.visit_summaries vs on vs.task_id = t.id and vs.status in ('approved', 'sent')
                 where t.client_id = c.id and t.status <> 'cancelled' and t.scheduled_date >= current_date - 365),
      'requests', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', r.id, 'description', r.description, 'category', r.category, 'status', r.status,
                     'preferred_date', r.preferred_date, 'created_at', r.created_at) order by r.created_at desc), '[]'::jsonb)
                   from (select * from public.service_requests where client_id = c.id order by created_at desc limit 100) r),
      'invoices', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', i.id, 'month', i.period_month, 'status', i.status,
                     'total', (select coalesce(sum(l.amount), 0) from public.invoice_lines l where l.invoice_id = i.id)
                   ) order by i.period_month desc), '[]'::jsonb)
                   from public.invoices i where i.client_id = c.id and i.billed_to = fc.id and i.status <> 'draft')
    ) as x
    from public.family_contacts fc
    join public.clients c on c.id = fc.client_id
    left join public.membership_plans mp on mp.id = c.plan_id
    left join public.staff_members s on s.id = c.regular_companion_id
    where fc.profile_id = uid and fc.contact_type = 'family'
  ) q;
  return res;
end;
$$;

revoke execute on function public.set_family_access(text, text, uuid), public.remove_family_access(uuid), public.portal_data() from public, anon;
grant execute on function public.set_family_access(text, text, uuid), public.remove_family_access(uuid), public.portal_data() to authenticated;

-- 0022: "משימות לטיפול": a shared to-do list for the owner and managers. Admin only. Safe to run more than once.

create table if not exists public.admin_todos (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) > 0),
  details text,
  due_on date,
  done boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists admin_todos_open on public.admin_todos (done, due_on);

alter table public.admin_todos enable row level security;
revoke all on public.admin_todos from anon;
drop policy if exists "admin all" on public.admin_todos;
create policy "admin all" on public.admin_todos for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- 0023: "תצוגה כלקוח": an admin sees exactly what a client's family sees, read only. Every preview is logged. Safe to run more than once.

create table if not exists public.portal_preview_log (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references public.profiles (id) on delete set null,
  client_id uuid references public.clients (id) on delete cascade,
  viewed_at timestamptz not null default now()
);
alter table public.portal_preview_log enable row level security;
revoke all on public.portal_preview_log from anon;
drop policy if exists "admin read" on public.portal_preview_log;
create policy "admin read" on public.portal_preview_log for select to authenticated using (public.is_admin());

create or replace function public.portal_data_for(p_client_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare uid uuid := (select auth.uid()); res jsonb;
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  insert into public.portal_preview_log (admin_id, client_id) values (uid, p_client_id);
  select coalesce(jsonb_agg(q.x order by q.x ->> 'name'), '[]'::jsonb) into res
  from (
    select jsonb_build_object(
      'id', c.id,
      'name', c.full_name,
      'plan_id', c.plan_id,
      'plan_name', mp.name,
      'plan_fee', mp.monthly_price,
      'plan_sessions', mp.monthly_sessions,
      'plan_hours', mp.hours_per_session,
      'trial_ends_on', c.trial_ends_on,
      'my_contact_id', fc.id,
      'my_name', fc.full_name,
      'can_request', false,
      'companion', case when s.id is null then null
                        else jsonb_build_object('name', s.full_name, 'phone', s.phone, 'photo', s.photo_path) end,
      'contacts', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', f.id, 'name', f.full_name, 'relation', f.relation, 'phone', f.phone,
                     'type', f.contact_type, 'orderer', f.is_orderer) order by f.is_orderer desc, f.full_name), '[]'::jsonb)
                   from public.family_contacts f where f.client_id = c.id),
      'visits', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', t.id, 'date', t.scheduled_date, 'start', t.start_time, 'end', t.end_time,
                   'title', t.title, 'status', t.status, 'who', st.full_name, 'summary', vs.body)
                   order by t.scheduled_date desc, t.start_time desc), '[]'::jsonb)
                 from public.tasks t
                 left join public.staff_members st on st.id = t.staff_id
                 left join public.visit_summaries vs on vs.task_id = t.id and vs.status in ('approved', 'sent')
                 where t.client_id = c.id and t.status <> 'cancelled' and t.scheduled_date >= current_date - 365),
      'requests', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', r.id, 'description', r.description, 'category', r.category, 'status', r.status,
                     'preferred_date', r.preferred_date, 'created_at', r.created_at) order by r.created_at desc), '[]'::jsonb)
                   from (select * from public.service_requests where client_id = c.id order by created_at desc limit 100) r),
      'invoices', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', i.id, 'month', i.period_month, 'status', i.status,
                     'total', (select coalesce(sum(l.amount), 0) from public.invoice_lines l where l.invoice_id = i.id)
                   ) order by i.period_month desc), '[]'::jsonb)
                   from public.invoices i where i.client_id = c.id and i.billed_to = fc.id and i.status <> 'draft')
    ) as x
    from public.clients c
    join lateral (select f.* from public.family_contacts f where f.client_id = c.id and f.contact_type = 'family' order by f.is_orderer desc, f.created_at limit 1) fc on true
    left join public.membership_plans mp on mp.id = c.plan_id
    left join public.staff_members s on s.id = c.regular_companion_id
    where c.id = p_client_id
  ) q;
  return res;
end;
$$;

revoke execute on function public.portal_data_for(uuid) from public, anon;
grant execute on function public.portal_data_for(uuid) to authenticated;

-- 0024: where a meeting takes place (default: at home) + shown to the family in the portal. Safe to run more than once.

alter table public.tasks add column if not exists location text;

create or replace function public.portal_data() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare uid uuid := (select auth.uid()); res jsonb;
begin
  if uid is null then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(q.x order by q.x ->> 'name'), '[]'::jsonb) into res
  from (
    select jsonb_build_object(
      'id', c.id,
      'name', c.full_name,
      'plan_id', c.plan_id,
      'plan_name', mp.name,
      'plan_fee', mp.monthly_price,
      'plan_sessions', mp.monthly_sessions,
      'plan_hours', mp.hours_per_session,
      'trial_ends_on', c.trial_ends_on,
      'my_contact_id', fc.id,
      'my_name', fc.full_name,
      'can_request', fc.permission = 'full',
      'companion', case when s.id is null then null
                        else jsonb_build_object('name', s.full_name, 'phone', s.phone, 'photo', s.photo_path) end,
      'contacts', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', f.id, 'name', f.full_name, 'relation', f.relation, 'phone', f.phone,
                     'type', f.contact_type, 'orderer', f.is_orderer) order by f.is_orderer desc, f.full_name), '[]'::jsonb)
                   from public.family_contacts f where f.client_id = c.id),
      'visits', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', t.id, 'date', t.scheduled_date, 'start', t.start_time, 'end', t.end_time,
                   'title', t.title, 'status', t.status, 'who', st.full_name, 'summary', vs.body, 'location', t.location)
                   order by t.scheduled_date desc, t.start_time desc), '[]'::jsonb)
                 from public.tasks t
                 left join public.staff_members st on st.id = t.staff_id
                 left join public.visit_summaries vs on vs.task_id = t.id and vs.status in ('approved', 'sent')
                 where t.client_id = c.id and t.status <> 'cancelled' and t.scheduled_date >= current_date - 365),
      'requests', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', r.id, 'description', r.description, 'category', r.category, 'status', r.status,
                     'preferred_date', r.preferred_date, 'created_at', r.created_at) order by r.created_at desc), '[]'::jsonb)
                   from (select * from public.service_requests where client_id = c.id order by created_at desc limit 100) r),
      'invoices', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', i.id, 'month', i.period_month, 'status', i.status,
                     'total', (select coalesce(sum(l.amount), 0) from public.invoice_lines l where l.invoice_id = i.id)
                   ) order by i.period_month desc), '[]'::jsonb)
                   from public.invoices i where i.client_id = c.id and i.billed_to = fc.id and i.status <> 'draft')
    ) as x
    from public.family_contacts fc
    join public.clients c on c.id = fc.client_id
    left join public.membership_plans mp on mp.id = c.plan_id
    left join public.staff_members s on s.id = c.regular_companion_id
    where fc.profile_id = uid and fc.contact_type = 'family'
  ) q;
  return res;
end;
$$;

create or replace function public.portal_data_for(p_client_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare uid uuid := (select auth.uid()); res jsonb;
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  insert into public.portal_preview_log (admin_id, client_id) values (uid, p_client_id);
  select coalesce(jsonb_agg(q.x order by q.x ->> 'name'), '[]'::jsonb) into res
  from (
    select jsonb_build_object(
      'id', c.id,
      'name', c.full_name,
      'plan_id', c.plan_id,
      'plan_name', mp.name,
      'plan_fee', mp.monthly_price,
      'plan_sessions', mp.monthly_sessions,
      'plan_hours', mp.hours_per_session,
      'trial_ends_on', c.trial_ends_on,
      'my_contact_id', fc.id,
      'my_name', fc.full_name,
      'can_request', false,
      'companion', case when s.id is null then null
                        else jsonb_build_object('name', s.full_name, 'phone', s.phone, 'photo', s.photo_path) end,
      'contacts', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', f.id, 'name', f.full_name, 'relation', f.relation, 'phone', f.phone,
                     'type', f.contact_type, 'orderer', f.is_orderer) order by f.is_orderer desc, f.full_name), '[]'::jsonb)
                   from public.family_contacts f where f.client_id = c.id),
      'visits', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', t.id, 'date', t.scheduled_date, 'start', t.start_time, 'end', t.end_time,
                   'title', t.title, 'status', t.status, 'who', st.full_name, 'summary', vs.body, 'location', t.location)
                   order by t.scheduled_date desc, t.start_time desc), '[]'::jsonb)
                 from public.tasks t
                 left join public.staff_members st on st.id = t.staff_id
                 left join public.visit_summaries vs on vs.task_id = t.id and vs.status in ('approved', 'sent')
                 where t.client_id = c.id and t.status <> 'cancelled' and t.scheduled_date >= current_date - 365),
      'requests', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', r.id, 'description', r.description, 'category', r.category, 'status', r.status,
                     'preferred_date', r.preferred_date, 'created_at', r.created_at) order by r.created_at desc), '[]'::jsonb)
                   from (select * from public.service_requests where client_id = c.id order by created_at desc limit 100) r),
      'invoices', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', i.id, 'month', i.period_month, 'status', i.status,
                     'total', (select coalesce(sum(l.amount), 0) from public.invoice_lines l where l.invoice_id = i.id)
                   ) order by i.period_month desc), '[]'::jsonb)
                   from public.invoices i where i.client_id = c.id and i.billed_to = fc.id and i.status <> 'draft')
    ) as x
    from public.clients c
    join lateral (select f.* from public.family_contacts f where f.client_id = c.id and f.contact_type = 'family' order by f.is_orderer desc, f.created_at limit 1) fc on true
    left join public.membership_plans mp on mp.id = c.plan_id
    left join public.staff_members s on s.id = c.regular_companion_id
    where c.id = p_client_id
  ) q;
  return res;
end;
$$;

revoke execute on function public.portal_data() from public, anon;
grant execute on function public.portal_data() to authenticated;
revoke execute on function public.portal_data_for(uuid) from public, anon;
grant execute on function public.portal_data_for(uuid) to authenticated;

-- 0025: landing-page lead form
-- Landing-page lead form: anyone can leave details; the lead lands in public.leads (source 'landing')
-- and an email goes to the office. anon has no table access; it can only call submit_lead().

drop function if exists public.submit_lead(text, text, text, text, text);
create function public.submit_lead(
  p_first text, p_last text, p_phone text, p_email text default null, p_notes text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_first text := btrim(coalesce(p_first, ''));
  v_last text := btrim(coalesce(p_last, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_email text := nullif(btrim(coalesce(p_email, '')), '');
  v_notes text := btrim(coalesce(p_notes, ''));
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
begin
  if length(v_first) not between 1 and 60 or length(v_last) not between 1 and 60 then raise exception 'invalid_name'; end if;
  if length(v_digits) not between 7 and 15 or length(v_phone) > 30 then raise exception 'invalid_phone'; end if;
  if v_email is not null and (length(v_email) > 120 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then raise exception 'invalid_email'; end if;
  if length(v_notes) > 1000 then raise exception 'invalid_notes'; end if;

  -- Abuse guards: at most 20 landing leads an hour; the same phone twice in a day is accepted but not duplicated.
  if (select count(*) from public.leads where source = 'landing' and created_at > now() - interval '1 hour') >= 20 then raise exception 'rate_limited'; end if;
  if exists (select 1 from public.leads where source = 'landing' and regexp_replace(coalesce(phone, ''), '\D', '', 'g') = v_digits and created_at > now() - interval '1 day') then return; end if;

  insert into public.leads (name, phone, email, notes, source)
  values (v_first || ' ' || v_last, v_phone, v_email, v_notes, 'landing');
end $$;

revoke all on function public.submit_lead(text, text, text, text, text) from public;
grant execute on function public.submit_lead(text, text, text, text, text) to anon, authenticated;

-- Email to the office on every landing lead, sent by Resend through pg_net (async, never blocks the form).
-- The API key lives in Supabase Vault under the name resend_api_key. Without it the lead is still saved, no email is sent.
create extension if not exists pg_net;

create or replace function public.notify_new_lead() returns trigger
language plpgsql security definer set search_path = public, vault, net as $$
declare
  k text;
  esc text;
  rows_html text;
begin
  if new.source <> 'landing' then return new; end if;
  select decrypted_secret into k from vault.decrypted_secrets where name = 'resend_api_key' limit 1;
  if k is null then return new; end if;

  rows_html := format('<tr><td><b>שם</b></td><td>%s</td></tr><tr><td><b>טלפון</b></td><td dir="ltr" style="text-align:right">%s</td></tr><tr><td><b>מייל</b></td><td>%s</td></tr><tr><td><b>הערות</b></td><td>%s</td></tr>',
    replace(replace(replace(new.name, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
    replace(replace(replace(coalesce(new.phone, '-'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
    replace(replace(replace(coalesce(new.email, '-'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
    replace(replace(replace(coalesce(nullif(new.notes, ''), '-'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'));

  perform net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || k, 'Content-Type', 'application/json'),
    body := jsonb_build_object(
      'from', 'Family Care <leads@myfamilycareclub.com>',
      'to', jsonb_build_array('office@myfamilycareclub.com'),
      'subject', 'ליד חדש מהאתר: ' || new.name,
      'html', '<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px"><p>התקבלה פנייה חדשה מהאתר.</p><table cellpadding="6">' || rows_html || '</table><p>הליד נשמר ברשימת הלידים באפליקציה.</p></div>'
    ) || case when new.email is not null then jsonb_build_object('reply_to', new.email) else '{}'::jsonb end
  );
  return new;
exception when others then
  return new;  -- an email problem must never lose the lead
end $$;

drop trigger if exists leads_notify on public.leads;
create trigger leads_notify after insert on public.leads for each row execute function public.notify_new_lead();


-- ===== 0026_staff_hr.sql =====
-- 0026: HR file for each companion, admin only. Free-text meeting notes + uploaded documents
-- (personal interview form, signed work contract, other forms). Safe to run more than once.

create table if not exists public.staff_hr_notes (
  staff_id uuid primary key references public.staff_members (id) on delete cascade,
  meeting_notes text not null default '' check (length(meeting_notes) <= 20000),
  updated_at timestamptz not null default now()
);

create table if not exists public.staff_documents (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff_members (id) on delete cascade,
  kind text not null check (kind in ('interview', 'contract', 'other')),
  title text not null,
  storage_path text not null,
  uploaded_by uuid references public.profiles (id) on delete set null,
  uploaded_at timestamptz not null default now()
);
create index if not exists staff_documents_staff_idx on public.staff_documents (staff_id);

do $$
declare t text;
begin
  foreach t in array array['staff_hr_notes', 'staff_documents'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('drop policy if exists "admin all" on public.%I', t);
    execute format('create policy "admin all" on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- Private bucket, admin only. Files are opened through short-lived signed links.
insert into storage.buckets (id, name, public) values ('staff-documents', 'staff-documents', false) on conflict (id) do nothing;
drop policy if exists "staff documents admin" on storage.objects;
create policy "staff documents admin" on storage.objects for all to authenticated
  using (bucket_id = 'staff-documents' and public.is_admin())
  with check (bucket_id = 'staff-documents' and public.is_admin());


-- ===== 0027_access_log.sql =====
-- 0027: access log. Who opened or exported a client's file, and when. Admin only. Safe to run more than once.

create table if not exists public.access_log (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles (id) on delete set null default auth.uid(),
  client_id uuid references public.clients (id) on delete cascade,
  action text not null check (action in ('view', 'export')),
  at timestamptz not null default now()
);
create index if not exists access_log_client_idx on public.access_log (client_id, at desc);

alter table public.access_log enable row level security;
revoke all on public.access_log from anon;
drop policy if exists "admin all" on public.access_log;
create policy "admin all" on public.access_log for all to authenticated using (public.is_admin()) with check (public.is_admin());


-- ===== 0028_company_documents.sql =====
-- 0028: internal contracts and forms library (client agreement, companion agreement, NDA, ...). Admin only.
-- Files live in a private bucket and open through short-lived links, never from a public address. Safe to run more than once.

create table if not exists public.company_documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  storage_path text not null,
  uploaded_by uuid references public.profiles (id) on delete set null default auth.uid(),
  uploaded_at timestamptz not null default now()
);

alter table public.company_documents enable row level security;
revoke all on public.company_documents from anon;
drop policy if exists "admin all" on public.company_documents;
create policy "admin all" on public.company_documents for all to authenticated using (public.is_admin()) with check (public.is_admin());

insert into storage.buckets (id, name, public) values ('company-documents', 'company-documents', false) on conflict (id) do nothing;
drop policy if exists "company documents admin" on storage.objects;
create policy "company documents admin" on storage.objects for all to authenticated
  using (bucket_id = 'company-documents' and public.is_admin())
  with check (bucket_id = 'company-documents' and public.is_admin());

-- 0029: candidate interviews for companions. One row per interview; answers (incl. 1-5 ratings) are JSON.
-- Admin only. A candidate is not a staff member yet, so there is no foreign key. Safe to run more than once.

create table if not exists public.staff_interviews (
  id uuid primary key default gen_random_uuid(),
  candidate_name text not null default '',
  interviewed_on date,
  decision text not null default '',
  answers jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.staff_interviews enable row level security;
revoke all on public.staff_interviews from anon;
drop policy if exists "admin all" on public.staff_interviews;
create policy "admin all" on public.staff_interviews for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- 0030: remember which staff member an interview was turned into. Safe to run more than once.
alter table public.staff_interviews
  add column if not exists staff_id uuid references public.staff_members (id) on delete set null;

-- 0031: companion status: before_interview / suitable / unsuitable. Existing companions are "suitable".
-- Only suitable companions are offered when assigning visits. Safe to run more than once.
alter table public.staff_members
  add column if not exists status text not null default 'suitable';
alter table public.staff_members drop constraint if exists staff_members_status_check;
alter table public.staff_members add constraint staff_members_status_check check (status in ('before_interview', 'suitable', 'unsuitable'));

-- 0032: deleting a companion also deletes the interview that created it (it holds personal details). Safe to run more than once.
alter table public.staff_interviews drop constraint if exists staff_interviews_staff_id_fkey;
alter table public.staff_interviews add constraint staff_interviews_staff_id_fkey
  foreign key (staff_id) references public.staff_members (id) on delete cascade;

-- 0033: invoices / receipts collected for tax refunds. One row per scanned or uploaded document, file in a private bucket.
-- Admin only. captured_at (when it was scanned) drives the monthly grouping. Safe to run more than once.

create table if not exists public.expense_docs (
  id uuid primary key default gen_random_uuid(),
  captured_at timestamptz not null default now(),
  doc_date date,
  category text not null default 'לא מסווג',
  vendor text not null default '',
  amount numeric(12, 2),
  vat numeric(12, 2),
  note text not null default '' check (length(note) <= 2000),
  storage_path text not null,
  mime text,
  uploaded_by uuid default auth.uid() references public.profiles (id) on delete set null
);
create index if not exists expense_docs_captured_idx on public.expense_docs (captured_at desc);

alter table public.expense_docs enable row level security;
revoke all on public.expense_docs from anon;
drop policy if exists "admin all" on public.expense_docs;
create policy "admin all" on public.expense_docs for all to authenticated using (public.is_admin()) with check (public.is_admin());

insert into storage.buckets (id, name, public) values ('expense-docs', 'expense-docs', false) on conflict (id) do nothing;
drop policy if exists "expense docs admin" on storage.objects;
create policy "expense docs admin" on storage.objects for all to authenticated
  using (bucket_id = 'expense-docs' and public.is_admin())
  with check (bucket_id = 'expense-docs' and public.is_admin());

-- 0034: marks invoices whose details were filled in automatically (cleared once someone reviews and saves them). Safe to run more than once.
alter table public.expense_docs add column if not exists auto_read boolean not null default false;

-- 0035: companion visit report (structured details, expense receipt photo, external service request, own pay rates).
-- Safe to run more than once.

alter table public.visit_summaries add column if not exists details jsonb not null default '{}'::jsonb;

alter table public.staff_expenses add column if not exists category text;
alter table public.staff_expenses add column if not exists receipt_path text;
alter table public.staff_expenses add column if not exists client_id uuid references public.clients (id) on delete set null;

-- A companion uploads and reads receipt photos only inside a folder named after their own staff id.
drop policy if exists "companion receipts upload" on storage.objects;
create policy "companion receipts upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = public.my_staff_id()::text);
drop policy if exists "companion receipts read" on storage.objects;
create policy "companion receipts read" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = public.my_staff_id()::text);

-- A companion can open an external-service request for a client they work with.
drop policy if exists "companion requests insert" on public.service_requests;
create policy "companion requests insert" on public.service_requests for insert to authenticated
  with check (public.companion_sees_client(client_id) and requested_by is null and status = 'new');

-- The companion's own hourly wage and travel allowance, without opening the whole pricing table.
create or replace function public.my_pay_rates() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('wage', coalesce(s.hourly_wage, p.companion_hourly_wage), 'travel', p.travel_per_workday)
  from public.staff_members s cross join public.pricing_settings p
  where s.id = public.my_staff_id() and p.id
$$;
revoke execute on function public.my_pay_rates() from public, anon;
grant execute on function public.my_pay_rates() to authenticated;

-- 0036: orderer (family) screen: price quotes to approve, direct hints to the companion, companion background and live visit times.
-- Safe to run more than once.

create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete set null,
  title text not null check (length(btrim(title)) > 0),
  vendor_name text,
  amount numeric(10, 2) not null check (amount >= 0),
  note text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  decided_by uuid references public.family_contacts (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists quotes_client_idx on public.quotes (client_id, created_at desc);
alter table public.quotes enable row level security;
revoke all on public.quotes from anon;
drop policy if exists "admin all" on public.quotes;
create policy "admin all" on public.quotes for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "family read quotes" on public.quotes;
create policy "family read quotes" on public.quotes for select to authenticated using (public.is_family_of(client_id));

-- A family member with full permission approves or declines a quote (only while it is pending).
create or replace function public.decide_quote(p_quote uuid, p_approve boolean) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare q public.quotes; fc uuid;
begin
  select * into q from public.quotes where id = p_quote;
  if not found or q.status <> 'pending' then return false; end if;
  select f.id into fc from public.family_contacts f
    where f.client_id = q.client_id and f.profile_id = (select auth.uid()) and f.permission = 'full' and f.contact_type = 'family' limit 1;
  if fc is null then return false; end if;
  update public.quotes set status = case when p_approve then 'approved' else 'declined' end, decided_by = fc, decided_at = now() where id = p_quote;
  return true;
end;
$$;
revoke execute on function public.decide_quote(uuid, boolean) from public, anon;
grant execute on function public.decide_quote(uuid, boolean) to authenticated;

-- Direct hints from the family to the companion: general (no task) or for one visit.
create table if not exists public.family_hints (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete cascade,
  body text not null check (length(btrim(body)) > 0 and length(body) <= 2000),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists family_hints_client_idx on public.family_hints (client_id, created_at desc);
alter table public.family_hints enable row level security;
revoke all on public.family_hints from anon;
drop policy if exists "admin all" on public.family_hints;
create policy "admin all" on public.family_hints for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "family read hints" on public.family_hints;
create policy "family read hints" on public.family_hints for select to authenticated using (public.is_family_of(client_id));
drop policy if exists "family write hints" on public.family_hints;
create policy "family write hints" on public.family_hints for insert to authenticated
  with check (public.family_can_request(client_id) and created_by = (select auth.uid()));
drop policy if exists "companion read hints" on public.family_hints;
create policy "companion read hints" on public.family_hints for select to authenticated using (public.companion_sees_client(client_id));

create or replace function public.portal_data() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare uid uuid := (select auth.uid()); res jsonb;
begin
  if uid is null then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(q.x order by q.x ->> 'name'), '[]'::jsonb) into res
  from (
    select jsonb_build_object(
      'id', c.id,
      'name', c.full_name,
      'plan_id', c.plan_id,
      'plan_name', mp.name,
      'plan_fee', mp.monthly_price,
      'plan_sessions', mp.monthly_sessions,
      'plan_hours', mp.hours_per_session,
      'trial_ends_on', c.trial_ends_on,
      'my_contact_id', fc.id,
      'my_name', fc.full_name,
      'can_request', fc.permission = 'full',
      'companion', case when s.id is null then null
                        else jsonb_build_object('name', s.full_name, 'phone', s.phone, 'photo', s.photo_path, 'role', s.job_title) end,
      'contacts', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', f.id, 'name', f.full_name, 'relation', f.relation, 'phone', f.phone,
                     'type', f.contact_type, 'orderer', f.is_orderer) order by f.is_orderer desc, f.full_name), '[]'::jsonb)
                   from public.family_contacts f where f.client_id = c.id),
      'visits', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', t.id, 'date', t.scheduled_date, 'start', t.start_time, 'end', t.end_time,
                   'title', t.title, 'status', t.status, 'who', st.full_name, 'summary', vs.body, 'location', t.location, 'in_at', t.checked_in_at, 'out_at', t.checked_out_at)
                   order by t.scheduled_date desc, t.start_time desc), '[]'::jsonb)
                 from public.tasks t
                 left join public.staff_members st on st.id = t.staff_id
                 left join public.visit_summaries vs on vs.task_id = t.id and vs.status in ('approved', 'sent')
                 where t.client_id = c.id and t.status <> 'cancelled' and t.scheduled_date >= current_date - 365),
      'requests', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', r.id, 'description', r.description, 'category', r.category, 'status', r.status,
                     'preferred_date', r.preferred_date, 'created_at', r.created_at) order by r.created_at desc), '[]'::jsonb)
                   from (select * from public.service_requests where client_id = c.id order by created_at desc limit 100) r),
      'invoices', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', i.id, 'month', i.period_month, 'status', i.status,
                     'total', (select coalesce(sum(l.amount), 0) from public.invoice_lines l where l.invoice_id = i.id)
                   ) order by i.period_month desc), '[]'::jsonb)
                   from public.invoices i where i.client_id = c.id and i.billed_to = fc.id and i.status <> 'draft'),
      'quotes', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', qt.id, 'title', qt.title, 'vendor', qt.vendor_name, 'amount', qt.amount, 'note', qt.note,
                   'status', qt.status, 'created_at', qt.created_at, 'decided_at', qt.decided_at) order by qt.created_at desc), '[]'::jsonb)
                 from public.quotes qt where qt.client_id = c.id),
      'hints', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', h.id, 'body', h.body, 'task_id', h.task_id, 'created_at', h.created_at) order by h.created_at desc), '[]'::jsonb)
                from (select * from public.family_hints where client_id = c.id order by created_at desc limit 50) h)
    ) as x
    from public.family_contacts fc
    join public.clients c on c.id = fc.client_id
    left join public.membership_plans mp on mp.id = c.plan_id
    left join public.staff_members s on s.id = c.regular_companion_id
    where fc.profile_id = uid and fc.contact_type = 'family'
  ) q;
  return res;
end;
$$;

create or replace function public.portal_data_for(p_client_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare uid uuid := (select auth.uid()); res jsonb;
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  insert into public.portal_preview_log (admin_id, client_id) values (uid, p_client_id);
  select coalesce(jsonb_agg(q.x order by q.x ->> 'name'), '[]'::jsonb) into res
  from (
    select jsonb_build_object(
      'id', c.id,
      'name', c.full_name,
      'plan_id', c.plan_id,
      'plan_name', mp.name,
      'plan_fee', mp.monthly_price,
      'plan_sessions', mp.monthly_sessions,
      'plan_hours', mp.hours_per_session,
      'trial_ends_on', c.trial_ends_on,
      'my_contact_id', fc.id,
      'my_name', fc.full_name,
      'can_request', false,
      'companion', case when s.id is null then null
                        else jsonb_build_object('name', s.full_name, 'phone', s.phone, 'photo', s.photo_path, 'role', s.job_title) end,
      'contacts', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', f.id, 'name', f.full_name, 'relation', f.relation, 'phone', f.phone,
                     'type', f.contact_type, 'orderer', f.is_orderer) order by f.is_orderer desc, f.full_name), '[]'::jsonb)
                   from public.family_contacts f where f.client_id = c.id),
      'visits', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', t.id, 'date', t.scheduled_date, 'start', t.start_time, 'end', t.end_time,
                   'title', t.title, 'status', t.status, 'who', st.full_name, 'summary', vs.body, 'location', t.location, 'in_at', t.checked_in_at, 'out_at', t.checked_out_at)
                   order by t.scheduled_date desc, t.start_time desc), '[]'::jsonb)
                 from public.tasks t
                 left join public.staff_members st on st.id = t.staff_id
                 left join public.visit_summaries vs on vs.task_id = t.id and vs.status in ('approved', 'sent')
                 where t.client_id = c.id and t.status <> 'cancelled' and t.scheduled_date >= current_date - 365),
      'requests', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', r.id, 'description', r.description, 'category', r.category, 'status', r.status,
                     'preferred_date', r.preferred_date, 'created_at', r.created_at) order by r.created_at desc), '[]'::jsonb)
                   from (select * from public.service_requests where client_id = c.id order by created_at desc limit 100) r),
      'invoices', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', i.id, 'month', i.period_month, 'status', i.status,
                     'total', (select coalesce(sum(l.amount), 0) from public.invoice_lines l where l.invoice_id = i.id)
                   ) order by i.period_month desc), '[]'::jsonb)
                   from public.invoices i where i.client_id = c.id and i.billed_to = fc.id and i.status <> 'draft'),
      'quotes', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', qt.id, 'title', qt.title, 'vendor', qt.vendor_name, 'amount', qt.amount, 'note', qt.note,
                   'status', qt.status, 'created_at', qt.created_at, 'decided_at', qt.decided_at) order by qt.created_at desc), '[]'::jsonb)
                 from public.quotes qt where qt.client_id = c.id),
      'hints', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', h.id, 'body', h.body, 'task_id', h.task_id, 'created_at', h.created_at) order by h.created_at desc), '[]'::jsonb)
                from (select * from public.family_hints where client_id = c.id order by created_at desc limit 50) h)
    ) as x
    from public.clients c
    join lateral (select f.* from public.family_contacts f where f.client_id = c.id and f.contact_type = 'family' order by f.is_orderer desc, f.created_at limit 1) fc on true
    left join public.membership_plans mp on mp.id = c.plan_id
    left join public.staff_members s on s.id = c.regular_companion_id
    where c.id = p_client_id
  ) q;
  return res;
end;
$$;


revoke execute on function public.portal_data() from public, anon;
grant execute on function public.portal_data() to authenticated;
revoke execute on function public.portal_data_for(uuid) from public, anon;
grant execute on function public.portal_data_for(uuid) to authenticated;

-- 0037: a client's own login (is_self contact), smiley feedback from the family, and one-step visit report from the companion.
-- Safe to run more than once.

alter table public.family_contacts add column if not exists is_self boolean not null default false;

-- Family members (and the client) rate a visit; one row per person per visit is enforced by the app.
alter table public.task_feedback enable row level security;
drop policy if exists "family feedback insert" on public.task_feedback;
create policy "family feedback insert" on public.task_feedback for insert to authenticated
  with check (exists (select 1 from public.family_contacts f join public.tasks t on t.client_id = f.client_id
                      where t.id = task_id and f.id = given_by and f.profile_id = (select auth.uid())));
drop policy if exists "family feedback read" on public.task_feedback;
create policy "family feedback read" on public.task_feedback for select to authenticated
  using (exists (select 1 from public.family_contacts f where f.id = given_by and f.profile_id = (select auth.uid())));

-- The companion's end-of-visit report goes straight to the family and the office (no approval step).
create or replace function public.submit_visit_report(p_task uuid, p_body text, p_details jsonb) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare me uuid := public.my_staff_id();
begin
  if me is null or not exists (select 1 from public.tasks t where t.id = p_task and t.staff_id = me) then return false; end if;
  if length(btrim(coalesce(p_body, ''))) = 0 then return false; end if;
  insert into public.visit_summaries (task_id, author_id, body, details, status, approved_at, sent_at)
  values (p_task, me, p_body, coalesce(p_details, '{}'::jsonb), 'sent', now(), now())
  on conflict (task_id) do update set body = excluded.body, details = excluded.details, status = 'sent',
    approved_at = now(), sent_at = now(), updated_at = now()
  where public.visit_summaries.author_id = me;
  return true;
end;
$$;
revoke execute on function public.submit_visit_report(uuid, text, jsonb) from public, anon;
grant execute on function public.submit_visit_report(uuid, text, jsonb) to authenticated;

create or replace function public.portal_data() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare uid uuid := (select auth.uid()); res jsonb;
begin
  if uid is null then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(q.x order by q.x ->> 'name'), '[]'::jsonb) into res
  from (
    select jsonb_build_object(
      'id', c.id,
      'name', c.full_name,
      'plan_id', c.plan_id,
      'plan_name', mp.name,
      'plan_fee', mp.monthly_price,
      'plan_sessions', mp.monthly_sessions,
      'plan_hours', mp.hours_per_session,
      'trial_ends_on', c.trial_ends_on,
      'my_contact_id', fc.id,
      'my_name', fc.full_name,
      'can_request', fc.permission = 'full',
      'is_self', fc.is_self,
      'companion', case when s.id is null then null
                        else jsonb_build_object('name', s.full_name, 'phone', s.phone, 'photo', s.photo_path, 'role', s.job_title) end,
      'contacts', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', f.id, 'name', f.full_name, 'relation', f.relation, 'phone', f.phone,
                     'type', f.contact_type, 'orderer', f.is_orderer) order by f.is_orderer desc, f.full_name), '[]'::jsonb)
                   from public.family_contacts f where f.client_id = c.id),
      'visits', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', t.id, 'date', t.scheduled_date, 'start', t.start_time, 'end', t.end_time,
                   'title', t.title, 'status', t.status, 'who', st.full_name, 'summary', vs.body, 'location', t.location, 'in_at', t.checked_in_at, 'out_at', t.checked_out_at,
                   'rating', (select tf.rating from public.task_feedback tf where tf.task_id = t.id and tf.given_by = fc.id limit 1))
                   order by t.scheduled_date desc, t.start_time desc), '[]'::jsonb)
                 from public.tasks t
                 left join public.staff_members st on st.id = t.staff_id
                 left join public.visit_summaries vs on vs.task_id = t.id and vs.status in ('approved', 'sent')
                 where t.client_id = c.id and t.status <> 'cancelled' and t.scheduled_date >= current_date - 365),
      'requests', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', r.id, 'description', r.description, 'category', r.category, 'status', r.status,
                     'preferred_date', r.preferred_date, 'created_at', r.created_at) order by r.created_at desc), '[]'::jsonb)
                   from (select * from public.service_requests where client_id = c.id order by created_at desc limit 100) r),
      'invoices', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', i.id, 'month', i.period_month, 'status', i.status,
                     'total', (select coalesce(sum(l.amount), 0) from public.invoice_lines l where l.invoice_id = i.id)
                   ) order by i.period_month desc), '[]'::jsonb)
                   from public.invoices i where i.client_id = c.id and i.billed_to = fc.id and i.status <> 'draft'),
      'quotes', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', qt.id, 'title', qt.title, 'vendor', qt.vendor_name, 'amount', qt.amount, 'note', qt.note,
                   'status', qt.status, 'created_at', qt.created_at, 'decided_at', qt.decided_at) order by qt.created_at desc), '[]'::jsonb)
                 from public.quotes qt where qt.client_id = c.id),
      'hints', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', h.id, 'body', h.body, 'task_id', h.task_id, 'created_at', h.created_at) order by h.created_at desc), '[]'::jsonb)
                from (select * from public.family_hints where client_id = c.id order by created_at desc limit 50) h)
    ) as x
    from public.family_contacts fc
    join public.clients c on c.id = fc.client_id
    left join public.membership_plans mp on mp.id = c.plan_id
    left join public.staff_members s on s.id = c.regular_companion_id
    where fc.profile_id = uid and fc.contact_type = 'family'
  ) q;
  return res;
end;
$$;

create or replace function public.portal_data_for(p_client_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare uid uuid := (select auth.uid()); res jsonb;
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  insert into public.portal_preview_log (admin_id, client_id) values (uid, p_client_id);
  select coalesce(jsonb_agg(q.x order by q.x ->> 'name'), '[]'::jsonb) into res
  from (
    select jsonb_build_object(
      'id', c.id,
      'name', c.full_name,
      'plan_id', c.plan_id,
      'plan_name', mp.name,
      'plan_fee', mp.monthly_price,
      'plan_sessions', mp.monthly_sessions,
      'plan_hours', mp.hours_per_session,
      'trial_ends_on', c.trial_ends_on,
      'my_contact_id', fc.id,
      'my_name', fc.full_name,
      'can_request', false,
      'is_self', false,
      'companion', case when s.id is null then null
                        else jsonb_build_object('name', s.full_name, 'phone', s.phone, 'photo', s.photo_path, 'role', s.job_title) end,
      'contacts', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', f.id, 'name', f.full_name, 'relation', f.relation, 'phone', f.phone,
                     'type', f.contact_type, 'orderer', f.is_orderer) order by f.is_orderer desc, f.full_name), '[]'::jsonb)
                   from public.family_contacts f where f.client_id = c.id),
      'visits', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', t.id, 'date', t.scheduled_date, 'start', t.start_time, 'end', t.end_time,
                   'title', t.title, 'status', t.status, 'who', st.full_name, 'summary', vs.body, 'location', t.location, 'in_at', t.checked_in_at, 'out_at', t.checked_out_at,
                   'rating', (select tf.rating from public.task_feedback tf where tf.task_id = t.id and tf.given_by = fc.id limit 1))
                   order by t.scheduled_date desc, t.start_time desc), '[]'::jsonb)
                 from public.tasks t
                 left join public.staff_members st on st.id = t.staff_id
                 left join public.visit_summaries vs on vs.task_id = t.id and vs.status in ('approved', 'sent')
                 where t.client_id = c.id and t.status <> 'cancelled' and t.scheduled_date >= current_date - 365),
      'requests', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', r.id, 'description', r.description, 'category', r.category, 'status', r.status,
                     'preferred_date', r.preferred_date, 'created_at', r.created_at) order by r.created_at desc), '[]'::jsonb)
                   from (select * from public.service_requests where client_id = c.id order by created_at desc limit 100) r),
      'invoices', (select coalesce(jsonb_agg(jsonb_build_object(
                     'id', i.id, 'month', i.period_month, 'status', i.status,
                     'total', (select coalesce(sum(l.amount), 0) from public.invoice_lines l where l.invoice_id = i.id)
                   ) order by i.period_month desc), '[]'::jsonb)
                   from public.invoices i where i.client_id = c.id and i.billed_to = fc.id and i.status <> 'draft'),
      'quotes', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', qt.id, 'title', qt.title, 'vendor', qt.vendor_name, 'amount', qt.amount, 'note', qt.note,
                   'status', qt.status, 'created_at', qt.created_at, 'decided_at', qt.decided_at) order by qt.created_at desc), '[]'::jsonb)
                 from public.quotes qt where qt.client_id = c.id),
      'hints', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', h.id, 'body', h.body, 'task_id', h.task_id, 'created_at', h.created_at) order by h.created_at desc), '[]'::jsonb)
                from (select * from public.family_hints where client_id = c.id order by created_at desc limit 50) h)
    ) as x
    from public.clients c
    join lateral (select f.* from public.family_contacts f where f.client_id = c.id and f.contact_type = 'family' order by f.is_orderer desc, f.created_at limit 1) fc on true
    left join public.membership_plans mp on mp.id = c.plan_id
    left join public.staff_members s on s.id = c.regular_companion_id
    where c.id = p_client_id
  ) q;
  return res;
end;
$$;



revoke execute on function public.portal_data() from public, anon;
grant execute on function public.portal_data() to authenticated;
revoke execute on function public.portal_data_for(uuid) from public, anon;
grant execute on function public.portal_data_for(uuid) to authenticated;

-- 0038: the companion enters the real start and end time of the visit together with the summary.
-- The times feed the monthly hours and pay. Safe to run more than once.

drop function if exists public.submit_visit_report(uuid, text, jsonb);
create or replace function public.submit_visit_report(p_task uuid, p_body text, p_details jsonb, p_start text, p_end text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare me uuid := public.my_staff_id(); t public.tasks; s timestamptz; e timestamptz;
begin
  select * into t from public.tasks where id = p_task and staff_id = me;
  if me is null or not found then return false; end if;
  if length(btrim(coalesce(p_body, ''))) = 0 then return false; end if;
  s := (t.scheduled_date + p_start::time) at time zone 'Asia/Jerusalem';
  e := (t.scheduled_date + p_end::time) at time zone 'Asia/Jerusalem';
  if e <= s then return false; end if;
  update public.tasks set checked_in_at = s, checked_out_at = e, status = 'completed' where id = p_task;
  insert into public.visit_summaries (task_id, author_id, body, details, status, approved_at, sent_at)
  values (p_task, me, p_body, coalesce(p_details, '{}'::jsonb), 'sent', now(), now())
  on conflict (task_id) do update set body = excluded.body, details = excluded.details, status = 'sent',
    approved_at = now(), sent_at = now(), updated_at = now()
  where public.visit_summaries.author_id = me;
  return true;
end;
$$;
revoke execute on function public.submit_visit_report(uuid, text, jsonb, text, text) from public, anon;
grant execute on function public.submit_visit_report(uuid, text, jsonb, text, text) to authenticated;

-- 0039: one editable price sheet (plan fee, meetings, hours, extra-hour rate, evening/night %) that feeds the public site,
-- the client portal and the admin screens; plus travel per visit; plus monthly fixed expenses. Safe to run more than once.

create table if not exists public.price_sheet (
  id boolean primary key default true check (id),
  plans jsonb not null,
  evening_pct numeric(6, 1) not null default 130 check (evening_pct >= 100),
  night_pct numeric(6, 1) not null default 180 check (night_pct >= 100),
  updated_at timestamptz not null default now()
);
insert into public.price_sheet (id, plans) values (true, '[
  {"id":"basic","name":"Business","fee":2950,"meetings":4,"hours":2,"rate":368},
  {"id":"platinum","name":"Platinum","fee":8350,"meetings":8,"hours":3,"rate":347},
  {"id":"top_platinum","name":"Top Platinum","fee":15950,"meetings":12,"hours":4,"rate":332}
]'::jsonb) on conflict (id) do nothing;
alter table public.price_sheet enable row level security;
revoke all on public.price_sheet from anon;
drop policy if exists "admin all" on public.price_sheet;
create policy "admin all" on public.price_sheet for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- The public site and the portals read prices through this function only (no table access for anon).
create or replace function public.public_prices() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('plans', plans, 'evening_pct', evening_pct, 'night_pct', night_pct) from public.price_sheet where id
$$;
revoke execute on function public.public_prices() from public;
grant execute on function public.public_prices() to anon, authenticated;

-- Admin saves the whole sheet in one step. Keeps membership_plans and the pay settings in sync.
create or replace function public.save_price_sheet(p_plans jsonb, p_evening numeric, p_night numeric, p_wage numeric, p_travel numeric) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare r jsonb;
begin
  if not public.is_admin() then return false; end if;
  if jsonb_typeof(p_plans) <> 'array' or jsonb_array_length(p_plans) <> 3 then return false; end if;
  if p_evening < 100 or p_night < 100 or p_wage < 0 or p_travel < 0 then return false; end if;
  for r in select * from jsonb_array_elements(p_plans) loop
    if (r->>'fee')::numeric < 0 or (r->>'meetings')::numeric <= 0 or (r->>'hours')::numeric <= 0 or (r->>'rate')::numeric < 0 then return false; end if;
  end loop;
  update public.price_sheet set plans = p_plans, evening_pct = p_evening, night_pct = p_night, updated_at = now() where id;
  for r in select * from jsonb_array_elements(p_plans) loop
    update public.membership_plans set monthly_price = (r->>'fee')::numeric, monthly_sessions = (r->>'meetings')::int,
      hours_per_session = (r->>'hours')::numeric where id = r->>'id';
  end loop;
  update public.pricing_settings set companion_hourly_wage = p_wage, travel_per_workday = p_travel where id;
  return true;
end;
$$;
revoke execute on function public.save_price_sheet(jsonb, numeric, numeric, numeric, numeric) from public, anon;
grant execute on function public.save_price_sheet(jsonb, numeric, numeric, numeric, numeric) to authenticated;

-- Travel is now paid per visit: the starting value is 30 per visit.
update public.pricing_settings set travel_per_workday = 30 where travel_per_workday is null;

-- Monthly fixed expenses (refreshments, car, office, equipment, property tax, electricity, water, and free-text items).
create table if not exists public.fixed_expenses (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(name) between 1 and 120),
  amount numeric(12, 2) not null default 0 check (amount >= 0),
  created_at timestamptz not null default now()
);
alter table public.fixed_expenses enable row level security;
revoke all on public.fixed_expenses from anon;
drop policy if exists "admin all" on public.fixed_expenses;
create policy "admin all" on public.fixed_expenses for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- 0040: what the family pays on top of the membership in a month: billed extra hours, and approved expenses the companion
-- reported for this client (café, outings, purchases). Family of the client or an admin only. Safe to run more than once.

create or replace function public.portal_month_extras(p_client uuid, p_month date) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare m0 date := date_trunc('month', p_month)::date; m1 date := (date_trunc('month', p_month) + interval '1 month')::date;
begin
  if not (public.is_admin() or public.is_family_of(p_client)) then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  return jsonb_build_object(
    'hours', coalesce((select jsonb_agg(jsonb_build_object('date', t.scheduled_date, 'minutes', vo.overtime_minutes, 'charge', vo.client_charge) order by t.scheduled_date)
                       from public.visit_overtime vo join public.tasks t on t.id = vo.task_id
                       where t.client_id = p_client and vo.decision = 'billed' and t.scheduled_date >= m0 and t.scheduled_date < m1), '[]'::jsonb),
    'expenses', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'date', e.expense_date, 'text', e.description, 'amount', e.amount) order by e.expense_date)
                          from public.staff_expenses e
                          where e.client_id = p_client and e.status = 'approved' and e.expense_date >= m0 and e.expense_date < m1), '[]'::jsonb)
  );
end;
$$;
revoke execute on function public.portal_month_extras(uuid, date) from public, anon;
grant execute on function public.portal_month_extras(uuid, date) to authenticated;

-- 0041
-- 0041: work a companion did that was not planned as a scheduled visit (an extra escort, an errand with a client, etc.).
-- The companion reports it (pending); an admin approves or rejects. Approved hours count in the month's hours and pay.
-- Safe to run more than once.

create table if not exists public.staff_activities (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff_members (id) on delete cascade,
  client_id uuid references public.clients (id) on delete set null,
  work_date date not null,
  start_time time not null,
  end_time time not null,
  description text not null check (length(btrim(description)) > 0),
  travel boolean not null default false,                    -- a trip to the client is paid like a visit
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  check (end_time > start_time)
);
create index if not exists staff_activities_staff_date on public.staff_activities (staff_id, work_date);

alter table public.staff_activities enable row level security;
revoke all on public.staff_activities from anon;

drop policy if exists "admin all" on public.staff_activities;
create policy "admin all" on public.staff_activities for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "companion own activities read" on public.staff_activities;
create policy "companion own activities read" on public.staff_activities for select to authenticated using (staff_id = public.my_staff_id());
drop policy if exists "companion own activities insert" on public.staff_activities;
create policy "companion own activities insert" on public.staff_activities for insert to authenticated
  with check (staff_id = public.my_staff_id() and status = 'pending' and reviewed_by is null and reviewed_at is null
              and (client_id is null or public.companion_sees_client(client_id)));
-- A companion may withdraw a report only while it is still pending.
drop policy if exists "companion own activities delete" on public.staff_activities;
create policy "companion own activities delete" on public.staff_activities for delete to authenticated
  using (staff_id = public.my_staff_id() and status = 'pending');

-- 0042
-- 0042: every time a companion reports hours (an unplanned activity, or the start/end of a visit) the manager is alerted:
-- 1) a task in "משימות לטיפול" (always), 2) an email to the office through Resend (needs the resend_api_key secret in Vault; without it only the task is created).
-- Safe to run more than once.

create extension if not exists pg_net;

create or replace function public._html(t text) returns text language sql immutable set search_path = '' as $$
  select replace(replace(replace(coalesce(t, '-'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;')
$$;

create or replace function public.notify_hours(p_staff uuid, p_client uuid, p_date date, p_start text, p_end text, p_text text, p_kind text) returns void
language plpgsql security definer set search_path = public, vault, net as $$
declare
  who text; cl text; k text; label text; hrs text;
begin
  select full_name into who from public.staff_members where id = p_staff;
  select full_name into cl from public.clients where id = p_client;
  label := case p_kind when 'activity' then 'פעילות שלא תוכננה, לאישור' else 'שעות ביקור' end;
  hrs := left(p_start, 5) || '–' || left(p_end, 5);
  insert into public.admin_todos (title, details, due_on, created_by)
  values ('דיווח שעות: ' || coalesce(who, 'מלווה') || ' · ' || coalesce(cl, 'ללא לקוח') || ' · ' || to_char(p_date, 'DD/MM') || ' · ' || hrs,
          label || E'\n' || left(coalesce(p_text, ''), 400), current_date, null);
  begin
    select decrypted_secret into k from vault.decrypted_secrets where name = 'resend_api_key' limit 1;
    if k is not null then
      perform net.http_post(
        url := 'https://api.resend.com/emails',
        headers := jsonb_build_object('Authorization', 'Bearer ' || k, 'Content-Type', 'application/json'),
        body := jsonb_build_object(
          'from', 'Family Care <notifications@myfamilycareclub.com>',
          'to', jsonb_build_array('office@myfamilycareclub.com'),
          'subject', 'דיווח שעות: ' || coalesce(who, 'מלווה') || ' · ' || to_char(p_date, 'DD/MM'),
          'html', '<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px"><p>' || public._html(label) || '. נא לבדוק שהדיווח תקין.</p><table cellpadding="6">'
            || '<tr><td><b>מלווה</b></td><td>' || public._html(who) || '</td></tr>'
            || '<tr><td><b>לקוח/ה</b></td><td>' || public._html(coalesce(cl, '-')) || '</td></tr>'
            || '<tr><td><b>תאריך</b></td><td>' || to_char(p_date, 'DD/MM/YYYY') || '</td></tr>'
            || '<tr><td><b>שעות</b></td><td dir="ltr" style="text-align:right">' || hrs || '</td></tr>'
            || '<tr><td><b>תיאור</b></td><td>' || public._html(left(p_text, 600)) || '</td></tr></table>'
            || '<p><a href="https://myfamilycareclub.com/admin/staff/' || p_staff || '">לדוח של המלווה/ת</a></p></div>'
        )
      );
    end if;
  exception when others then null;  -- an email problem must never block the report
  end;
exception when others then null;
end $$;
revoke all on function public.notify_hours(uuid, uuid, date, text, text, text, text) from public, anon, authenticated;

create or replace function public.trg_activity_alert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.notify_hours(new.staff_id, new.client_id, new.work_date, new.start_time::text, new.end_time::text, new.description, 'activity');
  return new;
end $$;
revoke all on function public.trg_activity_alert() from public, anon, authenticated;
drop trigger if exists staff_activities_alert on public.staff_activities;
create trigger staff_activities_alert after insert on public.staff_activities for each row execute function public.trg_activity_alert();

-- Visit reports: same alert whenever the companion saves the start and end of a visit.
create or replace function public.submit_visit_report(p_task uuid, p_body text, p_details jsonb, p_start text, p_end text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare me uuid := public.my_staff_id(); t public.tasks; s timestamptz; e timestamptz;
begin
  select * into t from public.tasks where id = p_task and staff_id = me;
  if me is null or not found then return false; end if;
  if length(btrim(coalesce(p_body, ''))) = 0 then return false; end if;
  s := (t.scheduled_date + p_start::time) at time zone 'Asia/Jerusalem';
  e := (t.scheduled_date + p_end::time) at time zone 'Asia/Jerusalem';
  if e <= s then return false; end if;
  update public.tasks set checked_in_at = s, checked_out_at = e, status = 'completed' where id = p_task;
  insert into public.visit_summaries (task_id, author_id, body, details, status, approved_at, sent_at)
  values (p_task, me, p_body, coalesce(p_details, '{}'::jsonb), 'sent', now(), now())
  on conflict (task_id) do update set body = excluded.body, details = excluded.details, status = 'sent',
    approved_at = now(), sent_at = now(), updated_at = now()
  where public.visit_summaries.author_id = me;
  perform public.notify_hours(me, t.client_id, t.scheduled_date, p_start, p_end, p_body, 'visit');
  return true;
end;
$$;
revoke execute on function public.submit_visit_report(uuid, text, jsonb, text, text) from public, anon;
grant execute on function public.submit_visit_report(uuid, text, jsonb, text, text) to authenticated;

-- 0043
-- 0043: an admin can start, finish and report a visit on behalf of the companion who is assigned to it
-- (the "view as companion" screen). A companion still can only act on their own visits. Safe to run more than once.

create or replace function public.check_in(p_task uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.tasks
     set checked_in_at = coalesce(checked_in_at, now()), status = 'in_progress'
   where id = p_task and (staff_id = public.my_staff_id() or public.is_admin()) and status in ('planned', 'confirmed', 'in_progress');
  if not found then
    raise exception 'Task not found or not assigned to you' using errcode = 'insufficient_privilege';
  end if;
end;
$$;

create or replace function public.check_out(p_task uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.tasks
     set checked_out_at = now(), status = 'completed'
   where id = p_task and (staff_id = public.my_staff_id() or public.is_admin()) and checked_in_at is not null and checked_out_at is null;
  if not found then
    raise exception 'Task not found, not assigned to you, or not checked in' using errcode = 'insufficient_privilege';
  end if;
end;
$$;

create or replace function public.submit_visit_report(p_task uuid, p_body text, p_details jsonb, p_start text, p_end text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare me uuid := public.my_staff_id(); t public.tasks; s timestamptz; e timestamptz;
begin
  select * into t from public.tasks where id = p_task;
  if not found then return false; end if;
  if me is null and public.is_admin() then me := t.staff_id; end if;   -- an admin reports as the assigned companion
  if me is null or t.staff_id is distinct from me then return false; end if;
  if length(btrim(coalesce(p_body, ''))) = 0 then return false; end if;
  s := (t.scheduled_date + p_start::time) at time zone 'Asia/Jerusalem';
  e := (t.scheduled_date + p_end::time) at time zone 'Asia/Jerusalem';
  if e <= s then return false; end if;
  update public.tasks set checked_in_at = s, checked_out_at = e, status = 'completed' where id = p_task;
  insert into public.visit_summaries (task_id, author_id, body, details, status, approved_at, sent_at)
  values (p_task, me, p_body, coalesce(p_details, '{}'::jsonb), 'sent', now(), now())
  on conflict (task_id) do update set body = excluded.body, details = excluded.details, status = 'sent',
    approved_at = now(), sent_at = now(), updated_at = now()
  where public.visit_summaries.author_id = me;
  perform public.notify_hours(me, t.client_id, t.scheduled_date, p_start, p_end, p_body, 'visit');
  return true;
end;
$$;

-- 0044
-- 0044: the companion who is linked to a client (the client's regular companion) can read that client's service requests,
-- so a new request shows up in the companion's app. Read only. Safe to run more than once.

create or replace function public.is_regular_companion(c uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.my_staff_id() is not null
     and exists (select 1 from public.clients where id = c and regular_companion_id = public.my_staff_id())
$$;
revoke execute on function public.is_regular_companion(uuid) from public, anon;
grant execute on function public.is_regular_companion(uuid) to authenticated;

drop policy if exists "regular companion requests read" on public.service_requests;
create policy "regular companion requests read" on public.service_requests for select to authenticated
  using (public.is_regular_companion(client_id));

-- 0045
-- 0045: the alert task in "משימות לטיפול" links straight to the companion's report (where hours are approved).
-- Safe to run more than once.

alter table public.admin_todos add column if not exists link text;

create or replace function public.notify_hours(p_staff uuid, p_client uuid, p_date date, p_start text, p_end text, p_text text, p_kind text) returns void
language plpgsql security definer set search_path = public, vault, net as $$
declare
  who text; cl text; k text; label text; hrs text;
begin
  select full_name into who from public.staff_members where id = p_staff;
  select full_name into cl from public.clients where id = p_client;
  label := case p_kind when 'activity' then 'פעילות שלא תוכננה, לאישור' else 'שעות ביקור' end;
  hrs := left(p_start, 5) || '–' || left(p_end, 5);
  insert into public.admin_todos (title, details, due_on, created_by, link)
  values ('דיווח שעות: ' || coalesce(who, 'מלווה') || ' · ' || coalesce(cl, 'ללא לקוח') || ' · ' || to_char(p_date, 'DD/MM') || ' · ' || hrs,
          label || E'\n' || left(coalesce(p_text, ''), 400), current_date, null, '/admin/staff/' || p_staff);
  begin
    select decrypted_secret into k from vault.decrypted_secrets where name = 'resend_api_key' limit 1;
    if k is not null then
      perform net.http_post(
        url := 'https://api.resend.com/emails',
        headers := jsonb_build_object('Authorization', 'Bearer ' || k, 'Content-Type', 'application/json'),
        body := jsonb_build_object(
          'from', 'Family Care <notifications@myfamilycareclub.com>',
          'to', jsonb_build_array('office@myfamilycareclub.com'),
          'subject', 'דיווח שעות: ' || coalesce(who, 'מלווה') || ' · ' || to_char(p_date, 'DD/MM'),
          'html', '<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px"><p>' || public._html(label) || '. נא לבדוק שהדיווח תקין.</p><table cellpadding="6">'
            || '<tr><td><b>מלווה</b></td><td>' || public._html(who) || '</td></tr>'
            || '<tr><td><b>לקוח/ה</b></td><td>' || public._html(coalesce(cl, '-')) || '</td></tr>'
            || '<tr><td><b>תאריך</b></td><td>' || to_char(p_date, 'DD/MM/YYYY') || '</td></tr>'
            || '<tr><td><b>שעות</b></td><td dir="ltr" style="text-align:right">' || hrs || '</td></tr>'
            || '<tr><td><b>תיאור</b></td><td>' || public._html(left(p_text, 600)) || '</td></tr></table>'
            || '<p><a href="https://myfamilycareclub.com/admin/staff/' || p_staff || '">לדוח של המלווה/ת</a></p></div>'
        )
      );
    end if;
  exception when others then null;  -- an email problem must never block the report
  end;
exception when others then null;
end $$;
revoke all on function public.notify_hours(uuid, uuid, date, text, text, text, text) from public, anon, authenticated;

-- 0046
-- 0046: where a website lead came from: the visitor's own answer ("how did you hear about us") and the tagged link
-- or referring site of the visit. Shown per lead and summed by channel in the admin. Safe to run more than once.

alter table public.leads
  add column if not exists heard_from text,
  add column if not exists utm_source text,
  add column if not exists utm_medium text,
  add column if not exists utm_campaign text,
  add column if not exists referrer text;

drop function if exists public.submit_lead(text, text, text, text, text);
drop function if exists public.submit_lead(text, text, text, text, text, text, text, text, text, text);
create function public.submit_lead(
  p_first text, p_last text, p_phone text, p_email text default null, p_notes text default null,
  p_heard_from text default null, p_utm_source text default null, p_utm_medium text default null,
  p_utm_campaign text default null, p_referrer text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_first text := btrim(coalesce(p_first, ''));
  v_last text := btrim(coalesce(p_last, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_email text := nullif(btrim(coalesce(p_email, '')), '');
  v_notes text := btrim(coalesce(p_notes, ''));
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
begin
  if length(v_first) not between 1 and 60 or length(v_last) not between 1 and 60 then raise exception 'invalid_name'; end if;
  if length(v_digits) not between 7 and 15 or length(v_phone) > 30 then raise exception 'invalid_phone'; end if;
  if v_email is not null and (length(v_email) > 120 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then raise exception 'invalid_email'; end if;
  if length(v_notes) > 1000 then raise exception 'invalid_notes'; end if;

  -- Abuse guards: at most 20 landing leads an hour; the same phone twice in a day is accepted but not duplicated.
  if (select count(*) from public.leads where source = 'landing' and created_at > now() - interval '1 hour') >= 20 then raise exception 'rate_limited'; end if;
  if exists (select 1 from public.leads where source = 'landing' and regexp_replace(coalesce(phone, ''), '\D', '', 'g') = v_digits and created_at > now() - interval '1 day') then return; end if;

  -- the source fields are free text from the visitor's browser: trimmed and cut, never trusted
  insert into public.leads (name, phone, email, notes, source, heard_from, utm_source, utm_medium, utm_campaign, referrer)
  values (v_first || ' ' || v_last, v_phone, v_email, v_notes, 'landing',
    nullif(left(btrim(coalesce(p_heard_from, '')), 60), ''), nullif(left(btrim(coalesce(p_utm_source, '')), 60), ''),
    nullif(left(btrim(coalesce(p_utm_medium, '')), 60), ''), nullif(left(btrim(coalesce(p_utm_campaign, '')), 60), ''),
    nullif(left(btrim(coalesce(p_referrer, '')), 60), ''));
end $$;

revoke all on function public.submit_lead(text, text, text, text, text, text, text, text, text, text) from public;
grant execute on function public.submit_lead(text, text, text, text, text, text, text, text, text, text) to anon, authenticated;

-- The office email about a new lead now says where it came from.
create or replace function public.notify_new_lead() returns trigger
language plpgsql security definer set search_path = public, vault, net as $$
declare
  k text;
  esc text;
  rows_html text;
begin
  if new.source <> 'landing' then return new; end if;
  select decrypted_secret into k from vault.decrypted_secrets where name = 'resend_api_key' limit 1;
  if k is null then return new; end if;

  rows_html := format('<tr><td><b>שם</b></td><td>%s</td></tr><tr><td><b>טלפון</b></td><td dir="ltr" style="text-align:right">%s</td></tr><tr><td><b>מייל</b></td><td>%s</td></tr><tr><td><b>הערות</b></td><td>%s</td></tr><tr><td><b>איך שמעו</b></td><td>%s</td></tr><tr><td><b>מקור</b></td><td>%s</td></tr>',
    replace(replace(replace(new.name, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
    replace(replace(replace(coalesce(new.phone, '-'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
    replace(replace(replace(coalesce(new.email, '-'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
    replace(replace(replace(coalesce(nullif(new.notes, ''), '-'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
    replace(replace(replace(coalesce(new.heard_from, '-'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
    replace(replace(replace(coalesce(nullif(concat_ws(' / ', new.utm_source, new.utm_medium, new.utm_campaign), ''), new.referrer, '-'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'));

  perform net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || k, 'Content-Type', 'application/json'),
    body := jsonb_build_object(
      'from', 'Family Care <leads@myfamilycareclub.com>',
      'to', jsonb_build_array('office@myfamilycareclub.com'),
      'subject', 'ליד חדש מהאתר: ' || new.name,
      'html', '<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px"><p>התקבלה פנייה חדשה מהאתר.</p><table cellpadding="6">' || rows_html || '</table><p>הליד נשמר ברשימת הלידים באפליקציה.</p></div>'
    ) || case when new.email is not null then jsonb_build_object('reply_to', new.email) else '{}'::jsonb end
  );
  return new;
exception when others then
  return new;  -- an email problem must never lose the lead
end $$;

-- 0047: a fourth membership plan, the intro plan, shown on the site and edited in Finance like the others. Safe to run more than once.

insert into public.membership_plans (id, name, monthly_price, monthly_sessions, hours_per_session, sort_order)
values ('intro', 'הכרות', 1000, 2, 2, 0) on conflict (id) do nothing;

update public.price_sheet
set plans = '[{"id":"intro","name":"הכרות","fee":1000,"meetings":2,"hours":2,"rate":300}]'::jsonb || plans, updated_at = now()
where id and not plans @> '[{"id":"intro"}]'::jsonb;

create or replace function public.save_price_sheet(p_plans jsonb, p_evening numeric, p_night numeric, p_wage numeric, p_travel numeric) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare r jsonb;
begin
  if not public.is_admin() then return false; end if;
  if jsonb_typeof(p_plans) <> 'array' or jsonb_array_length(p_plans) not between 3 and 4 then return false; end if;
  if p_evening < 100 or p_night < 100 or p_wage < 0 or p_travel < 0 then return false; end if;
  for r in select * from jsonb_array_elements(p_plans) loop
    if (r->>'fee')::numeric < 0 or (r->>'meetings')::numeric <= 0 or (r->>'hours')::numeric <= 0 or (r->>'rate')::numeric < 0 then return false; end if;
  end loop;
  update public.price_sheet set plans = p_plans, evening_pct = p_evening, night_pct = p_night, updated_at = now() where id;
  for r in select * from jsonb_array_elements(p_plans) loop
    update public.membership_plans set monthly_price = (r->>'fee')::numeric, monthly_sessions = (r->>'meetings')::int,
      hours_per_session = (r->>'hours')::numeric where id = r->>'id';
  end loop;
  update public.pricing_settings set companion_hourly_wage = p_wage, travel_per_workday = p_travel where id;
  return true;
end;
$$;
revoke execute on function public.save_price_sheet(jsonb, numeric, numeric, numeric, numeric) from public, anon;
grant execute on function public.save_price_sheet(jsonb, numeric, numeric, numeric, numeric) to authenticated;

-- 0048: leads split into potential clients and other sources (banks, insurers), a follow-up date and a reason for "not relevant". Safe to run more than once.

alter table public.leads
  add column if not exists kind text not null default 'client' check (kind in ('client', 'partner')),
  add column if not exists follow_up_on date,
  add column if not exists lost_reason text check (length(lost_reason) <= 300);

alter table public.leads drop constraint if exists leads_status_check;
update public.leads set status = 'scheduled' where status = 'meeting';
alter table public.leads add constraint leads_status_check check (status in ('new', 'talked', 'scheduled', 'joined', 'not_relevant'));
-- 0049: business-development fields on leads (partner kind): area, audience, next step, contact date, org type. Safe to run more than once.

alter table public.leads
  add column if not exists area text,
  add column if not exists audience text,
  add column if not exists next_step text,
  add column if not exists contact_date date,
  add column if not exists org_type text;

-- 0053: lead details Alon asked for: short or long term, and whether the budget fits.
-- Safe to run more than once.

alter table public.leads
  add column if not exists term text,
  add column if not exists budget_ok text;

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
