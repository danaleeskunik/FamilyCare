-- 0048: leads split into potential clients and other sources (banks, insurers), a follow-up date and a reason for "not relevant". Safe to run more than once.

alter table public.leads
  add column if not exists kind text not null default 'client' check (kind in ('client', 'partner')),
  add column if not exists follow_up_on date,
  add column if not exists lost_reason text check (length(lost_reason) <= 300);

alter table public.leads drop constraint if exists leads_status_check;
update public.leads set status = 'scheduled' where status = 'meeting';
alter table public.leads add constraint leads_status_check check (status in ('new', 'talked', 'scheduled', 'joined', 'not_relevant'));
