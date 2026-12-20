-- 0049: business-development fields on leads (partner kind): area, audience, next step, contact date, org type. Safe to run more than once.

alter table public.leads
  add column if not exists area text,
  add column if not exists audience text,
  add column if not exists next_step text,
  add column if not exists contact_date date,
  add column if not exists org_type text;
