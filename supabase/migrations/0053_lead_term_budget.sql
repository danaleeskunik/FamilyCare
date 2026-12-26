-- 0053: lead details Alon asked for: short or long term, and whether the budget fits.
-- Safe to run more than once.

alter table public.leads
  add column if not exists term text,
  add column if not exists budget_ok text;
