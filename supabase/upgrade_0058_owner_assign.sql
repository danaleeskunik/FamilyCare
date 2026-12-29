-- 0058: מטפל assignment (Alon 29.12.2026, variant A).
-- leads.owner: 'alon' (default) / 'roy' / 'both', replacing the roy boolean
-- (kept in sync by the app and by the trigger below when it exists).
-- Run ONLY on the new Supabase project sibttbfvzleayisytvxa, together with
-- 0054 + 0057 if they have not run yet. Safe to run more than once.
-- RLS on leads already covers the new column (admin + office with leads).

alter table public.leads add column if not exists owner text not null default 'alon';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'leads_owner_check') then
    alter table public.leads add constraint leads_owner_check
      check (owner in ('alon', 'roy', 'both'));
  end if;
end $$;

-- Convert existing roy=true marks (0054) to owner='roy', and keep the old
-- boolean in sync for anything still reading it. Skipped if roy never ran.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'leads' and column_name = 'roy') then
    execute 'update public.leads set owner = ''roy'' where roy = true and owner = ''alon''';
    execute $fn$
      create or replace function public.sync_lead_roy() returns trigger
      language plpgsql as $body$
      begin
        new.roy := (new.owner <> 'alon');
        return new;
      end $body$
    $fn$;
    execute 'drop trigger if exists leads_sync_roy on public.leads';
    execute 'create trigger leads_sync_roy before insert or update of owner on public.leads
             for each row execute function public.sync_lead_roy()';
  end if;
end $$;

create index if not exists leads_owner_idx on public.leads (owner);

-- Verify
select owner, count(*) as cards from public.leads group by owner order by owner;
