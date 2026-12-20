-- 0051: business-development call fields on leads (partner kind).
-- Until this runs, the app stores these as labelled lines in notes and parses them back.
-- Safe to run more than once.

alter table public.leads
  add column if not exists contact_person text,
  add column if not exists website text,
  add column if not exists need text,
  add column if not exists objection text,
  add column if not exists send_material text,
  add column if not exists result text;
