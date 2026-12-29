-- 0059: vendors by category (Alon 29.12.2026, approved with recommended).
-- Run ONLY on the new Supabase project sibttbfvzleayisytvxa. Safe to run more than once.
-- Existing vendors RLS (incl. office with vendors section from 0054) covers the new columns.

alter table public.vendors add column if not exists category text not null default 'other';
alter table public.vendors add column if not exists sub_trade text;
alter table public.vendors add column if not exists owner text not null default 'alon';
alter table public.vendors add column if not exists recommended boolean not null default false;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'vendors_category_check') then
    alter table public.vendors add constraint vendors_category_check
      check (category in ('home','lawyer','social_worker','senior_advisor','family_office','doctor','insurance','sheltered_housing','other'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'vendors_owner_check') then
    alter table public.vendors add constraint vendors_owner_check
      check (owner in ('alon','roy','both'));
  end if;
end $$;

-- One-time mapping from the existing free-text trade (only rows still 'other').
update public.vendors set category = 'home', sub_trade = case
    when trade ~ 'אינסטל|שרברב' then 'אינסטלטור'
    when trade ~ 'מזגן|מיזוג' then 'מזגן'
    when trade ~ 'חשמלאי' then 'חשמלאי'
    when trade ~ 'מנעולן' then 'מנעולן'
    when trade ~ 'שיפוצ' then 'שיפוצים'
    when trade ~ 'גינון|גנן' then 'גינון'
    when trade ~ 'ניקיון' then 'ניקיון'
    when trade ~ 'הדברה' then 'הדברה'
    when trade ~ 'צבעי' then 'צבעי'
    when trade ~ 'נגר' then 'נגר'
    when trade ~ 'תריסים|חלונות' then 'תריסים / חלונות'
    else 'אחר' end
  where category = 'other' and trade ~ 'אינסטל|שרברב|מזגן|מיזוג|חשמלאי|מנעולן|שיפוצ|גינון|גנן|ניקיון|הדברה|צבעי|נגר|תריסים|חלונות|אחזק|תיקונ';
update public.vendors set category = 'lawyer' where category = 'other' and trade ~ 'עו"ד|עורך דין|עורכת דין|משפט';
update public.vendors set category = 'social_worker' where category = 'other' and trade ~ 'עו"ס|סוציאל|גרונטולוג';
update public.vendors set category = 'senior_advisor' where category = 'other' and trade ~ 'גיל שלישי';
update public.vendors set category = 'family_office' where category = 'other' and trade ~* 'family office|פמילי אופיס|ניהול הון';
update public.vendors set category = 'doctor' where category = 'other' and trade ~ 'רופא|גריאטר|בריאות|אחות|פיזיותרפ';
update public.vendors set category = 'insurance' where category = 'other' and trade ~ 'ביטוח|פנסי';
update public.vendors set category = 'sheltered_housing' where category = 'other' and trade ~ 'דיור מוגן|בית אבות';

create index if not exists vendors_category_idx on public.vendors (category);
create index if not exists vendors_owner_idx on public.vendors (owner);

-- Verify
select category, count(*) as vendors from public.vendors group by category order by category;
