-- 0050: opening-call fields on leads (client kind), matching the new-client form / intake
-- questionnaire so nothing is typed twice. area/next_step already added by 0049.
-- Safe to run more than once.

alter table public.leads
  add column if not exists contact_name text,
  add column if not exists contact_relation text,
  add column if not exists language text,
  add column if not exists mobility text,
  add column if not exists senses_memory text,
  add column if not exists why_now text,
  add column if not exists needs text,
  add column if not exists frequency text,
  add column if not exists parent_consents text,
  add column if not exists payer text,
  add column if not exists plan_fit text,
  add column if not exists start_when text;
