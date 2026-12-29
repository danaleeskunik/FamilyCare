-- Free-text work area (companions) and residence (clients), Alon 29.12.2026.
-- Existing region links/values are preserved and backfilled into the text fields.
alter table public.staff_members add column if not exists work_area text;
alter table public.clients add column if not exists residence text;

update public.staff_members s
set work_area = sub.names
from (
  select sr.staff_id, string_agg(r.name, ', ' order by r.name) as names
  from public.staff_regions sr join public.regions r on r.id = sr.region_id
  group by sr.staff_id
) sub
where sub.staff_id = s.id and (s.work_area is null or s.work_area = '');

update public.clients c
set residence = r.name
from public.regions r
where r.id = c.region_id and (c.residence is null or c.residence = '');
