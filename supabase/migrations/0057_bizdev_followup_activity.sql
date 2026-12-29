-- 0057: bizdev follow-up logic (Alon 29.12.2026).
-- lead_activity = timeline per card (email sent with full body, reply received,
-- we replied, scheduled next, call/WhatsApp/note/bounce). leads.follow_up_at =
-- follow-up date+time (follow_up_on stays in sync from the app for 0052 reminders).
-- Run ONLY on the new Supabase project sibttbfvzleayisytvxa, together with 0054.
-- Safe to run more than once.

alter table public.leads add column if not exists follow_up_at timestamptz;

-- Backfill: existing follow-up dates become 09:00 Israel time.
update public.leads
set follow_up_at = (follow_up_on::timestamp + interval '9 hours') at time zone 'Asia/Jerusalem'
where follow_up_on is not null and follow_up_at is null;

create table if not exists public.lead_activity (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  kind text not null check (kind in ('email_sent','reply_received','we_replied','scheduled','call','whatsapp','note','bounce')),
  happened_at timestamptz not null default now(),
  title text,
  body text,
  to_email text,
  from_email text,
  scheduled_for timestamptz,
  external_id text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists lead_activity_lead_idx on public.lead_activity (lead_id, happened_at);
create unique index if not exists lead_activity_external_idx
  on public.lead_activity (external_id) where external_id is not null;

alter table public.lead_activity enable row level security;
revoke all on public.lead_activity from anon;
grant select, insert, update, delete on public.lead_activity to authenticated;
drop policy if exists "lead activity access" on public.lead_activity;
create policy "lead activity access" on public.lead_activity for all to authenticated
  using (public.is_admin() or public.has_section('leads'))
  with check (public.is_admin() or public.has_section('leads'));

-- Verify
select count(*) as lead_activity_rows from public.lead_activity;
