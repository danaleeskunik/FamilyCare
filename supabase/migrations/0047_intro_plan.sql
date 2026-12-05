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
