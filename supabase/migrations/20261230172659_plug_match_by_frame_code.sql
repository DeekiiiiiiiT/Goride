-- Roam Plug: know which car a chassis number is, or say nothing (docs/plans/plug-vehicle-verify.md §4 and §10).
-- A wrong car is worse than no car: match_cars now gives one car or none, never a list and never a guess.

-- 1. One car, many codes. The car itself stays one row in vehicle_catalog.
create table public.vehicle_catalog_code (
  id uuid primary key default gen_random_uuid(),
  vehicle_catalog_id uuid not null references public.vehicle_catalog (id) on delete cascade,
  code_type text not null check (code_type in ('frame', 'type', 'full_model', 'vin_pattern')),
  code text not null check (code ~ '^[A-Z0-9]{2,40}$'),
  make text not null,
  market text,
  source_kind text not null check (source_kind in ('catalogue', 'maker_recall', 'manual', 'parts_catalogue', 'owner_label')),
  source_note text check (length(source_note) <= 500),
  status text not null check (status in ('confirmed', 'needs_check', 'rejected')),
  serial_min smallint, serial_max smallint,
  by_rule boolean not null default false,
  decided_by uuid, decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (vehicle_catalog_id, code_type, code),
  check ((code_type in ('frame', 'type')) = (serial_min is not null and serial_max is not null and serial_min between 5 and 8 and serial_max between serial_min and 8))
);
create index vehicle_catalog_code_find on public.vehicle_catalog_code (code, code_type) where status = 'confirmed';
comment on table public.vehicle_catalog_code is 'The codes a car goes by. frame = what a chassis number starts with (ZRR80). type = the same with the body letter (ZRR80G). full_model = the whole code on the maker''s label. by_rule = made from the car''s own row and kept in step with it.';
alter table public.vehicle_catalog_code enable row level security;
revoke all on table public.vehicle_catalog_code from public, anon, authenticated;
grant select, insert, update, delete on table public.vehicle_catalog_code to service_role;

-- 2. What a car's own row says about its chassis numbers. Only makers that use a frame number get one.
create function private.car_frame_codes(p_make text, p_chassis text) returns table (code_type text, code text, source_kind text, source_note text, serial_min smallint, serial_max smallint)
language sql immutable set search_path = '' as $$
  with a as (select upper(btrim(p_make)) as make, regexp_replace(upper(coalesce(p_chassis, '')), '[^A-Z0-9]', '', 'g') as whole),
  b as (
    select a.*,
      -- Toyota's own cars drop the last body letter: type DBA-ZRR80G, frame ZRR80-0055660 (toyota.jp/recall/2020/0304.html).
      -- The ones Daihatsu builds start with one letter and keep it: M900A-0276453.
      (a.make in ('TOYOTA', 'LEXUS') and a.whole ~ '^[A-Z]{2,}[0-9]{2,3}[A-Z]$') as drops,
      case when a.make in ('TOYOTA', 'LEXUS', 'DAIHATSU', 'HONDA') then 7 when a.make in ('NISSAN', 'SUZUKI', 'MAZDA', 'SUBARU', 'MITSUBISHI', 'ISUZU', 'HINO') then 6 end as low,
      case when a.make in ('SUZUKI', 'MAZDA') or (a.make in ('NISSAN', 'SUBARU') and a.whole !~ '[A-Z]$') then 6 else 7 end as high
    from a
    -- A letter and a number, or it's only a name for the shape ("Optima", "4M", "GT").
    where a.whole ~ '^[A-Z]+[0-9]+[A-Z0-9]*$' and length(a.whole) between 3 and 12
  )
  select 'frame', case when drops then left(whole, -1) else whole end, case when drops then 'maker_recall' else 'catalogue' end,
    case when drops then 'Toyota recall pages: the frame number leaves out the last body letter' end, low::smallint, high::smallint from b where low is not null
  union all
  select 'type', whole, 'catalogue', null, low::smallint, high::smallint from b where low is not null and drops
$$;

create function private.keep_car_codes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_label text := regexp_replace(upper(coalesce(new.full_model_code, '')), '[^A-Z0-9]', '', 'g');
begin
  if tg_op = 'UPDATE' then
    delete from public.vehicle_catalog_code k where k.vehicle_catalog_id = new.id and k.by_rule
      -- One turned down is remembered, or putting the old code back would trust it again. A label code somebody checked stays too.
      and k.status <> 'rejected' and not (k.code_type = 'full_model' and k.status = 'confirmed')
      and not exists (select 1 from private.car_frame_codes(new.make, new.chassis_code) f where f.code_type = k.code_type and f.code = k.code)
      and not (k.code_type = 'full_model' and k.code = v_label);
    update public.vehicle_catalog_code k set make = new.make where k.vehicle_catalog_id = new.id and k.make is distinct from new.make;
  end if;
  insert into public.vehicle_catalog_code (vehicle_catalog_id, code_type, code, make, market, source_kind, source_note, status, serial_min, serial_max, by_rule)
  select new.id, f.code_type, f.code, new.make, new.market, f.source_kind, f.source_note, 'confirmed', f.serial_min, f.serial_max, true
  from private.car_frame_codes(new.make, new.chassis_code) f
  -- Another maker can use another number of digits.
  on conflict (vehicle_catalog_id, code_type, code) do update set serial_min = excluded.serial_min, serial_max = excluded.serial_max, source_kind = excluded.source_kind, source_note = excluded.source_note
    where vehicle_catalog_code.by_rule;
  insert into public.vehicle_catalog_code (vehicle_catalog_id, code_type, code, make, market, source_kind, source_note, status, by_rule)
  select new.id, 'full_model', v_label, new.make, new.market, 'catalogue', 'Copied from the car''s own row', 'needs_check', true where v_label ~ '^[A-Z0-9]{2,40}$'
  on conflict (vehicle_catalog_id, code_type, code) do nothing;
  return null;
end $$;
create trigger vehicle_catalog_keep_codes after insert or update of make, chassis_code, full_model_code on public.vehicle_catalog
  for each row execute function private.keep_car_codes();

insert into public.vehicle_catalog_code (vehicle_catalog_id, code_type, code, make, market, source_kind, source_note, status, serial_min, serial_max, by_rule)
select v.id, f.code_type, f.code, v.make, v.market, f.source_kind, f.source_note, 'confirmed', f.serial_min, f.serial_max, true
from public.vehicle_catalog v cross join lateral private.car_frame_codes(v.make, v.chassis_code) f;

-- The label codes already typed in. 130 of them cover more than one engine, so none is trusted until somebody checks it.
insert into public.vehicle_catalog_code (vehicle_catalog_id, code_type, code, make, market, source_kind, source_note, status, by_rule)
select v.id, 'full_model', regexp_replace(upper(v.full_model_code), '[^A-Z0-9]', '', 'g'), v.make, v.market, 'catalogue', 'Copied from the car''s own row', 'needs_check', true
from public.vehicle_catalog v
where regexp_replace(upper(coalesce(v.full_model_code, '')), '[^A-Z0-9]', '', 'g') ~ '^[A-Z0-9]{2,40}$';

-- 3. One car, or nothing. The first four are what the app's server sends today; the last two are what the papers also say.
drop function explorer.match_cars(text, text, text, integer);
create function explorer.match_cars(p_chassis text, p_make text, p_model text, p_year integer, p_cc integer default null, p_fuel text default null)
returns table (id uuid, make text, model text, from_year integer, to_year integer, cc integer, fuel text, body text, chassis_code text, trim_name text)
language sql stable security definer set search_path = '' as $$
  with said as (
    select regexp_replace(upper(coalesce(p_chassis, '')), '[^A-Z0-9]', '', 'g') as whole,
      case when p_chassis like '%-%' then regexp_replace(upper(regexp_replace(p_chassis, '-[^-]*$', '')), '[^A-Z0-9]', '', 'g') end as head,
      regexp_replace(upper(coalesce(p_make, '')), '[^A-Z0-9]', '', 'g') as make,
      regexp_replace(regexp_replace(upper(coalesce(p_model, '')), '\m(HYBRID|HEV|HV|E-?POWER)\M', '', 'g'), '[^A-Z0-9]', '', 'g') as model,
      concat_ws(' ', p_model, p_fuel) ~* '\m(hybrid|hev|hv|e-?power)\M' as hybrid,
      coalesce(p_fuel ~* 'diesel', false) as diesel, coalesce(p_fuel ~* 'petrol|gas|unlead', false) as petrol,
      coalesce(p_fuel ~* 'electric|^ev$' and p_fuel !~* 'petrol|gas|unlead|diesel|hybrid', false) as electric,
      -- Papers with no engine size say 0.
      nullif(p_cc, 0) as cc
  ), fits as (
    -- The chassis number is a code this maker uses, then only digits, as many as this maker uses. O and I in the digits are 0 and 1.
    select v.id as vehicle_catalog_id, k.code_type, k.code
    -- A 17-character VIN has no such code: only its first 8, and only when Dominion said which car they are.
    from said s join public.vehicle_catalog_code k on k.status = 'confirmed' and left(s.whole, length(k.code)) = k.code
      and case when length(s.whole) = 17 then k.code_type = 'vin_pattern' and length(k.code) = 8 and s.whole ~ '^[A-HJ-NPR-Z0-9]{17}$'
        else k.code_type in ('frame', 'type') and (s.head is null or s.head = k.code)
          and translate(substr(s.whole, length(k.code) + 1), 'OI', '01') ~ ('^[0-9]{' || k.serial_min || ',' || k.serial_max || '}$') end
    join public.vehicle_catalog o on o.id = k.vehicle_catalog_id
    -- A copy joined into another car: a code somebody added to it speaks for the kept car, unless it was turned down there.
    join public.vehicle_catalog v on v.id = case when k.by_rule then o.id else coalesce(o.merged_into_id, o.id) end
      and v.retired_at is null and coalesce(v.status, 'active') <> 'retired' and v.merged_into_id is null
      and not exists (select 1 from public.vehicle_catalog_code x where x.vehicle_catalog_id = v.id and x.code_type = k.code_type and x.code = k.code and x.status = 'rejected')
    where length(s.whole) between 8 and 17 and s.make <> '' and s.model <> ''
      and regexp_replace(upper(k.make), '[^A-Z0-9]', '', 'g') = s.make
  ), cars as (
    select v.*, regexp_replace(regexp_replace(upper(v.model), '\m(HYBRID|HEV|HV|E-?POWER)\M', '', 'g'), '[^A-Z0-9]', '', 'g') as named,
      (coalesce(v.fuel_type, '') ~* 'hybrid|petrol/electric' or v.transmission = 'eCVT' or coalesce(v.engine_code, '') ~* 'FX[ES]') as is_hybrid,
      coalesce(v.fuel_type, v.fuel) as burns
    from (select distinct vehicle_catalog_id from fits) f join public.vehicle_catalog v on v.id = f.vehicle_catalog_id
    -- Two different codes fit: the number was read wrong or our list is, so it is nobody's car.
    where (select count(distinct code) from fits) = 1
  ), agree as (
    -- What isn't written down never rules a car out. A car made after the paper's year can't be this one; one that stopped before can.
    select c.*, s.model like '%' || c.named || '%' as inside
    from cars c cross join said s
    where c.named <> '' and (s.model like '%' || c.named || '%' or c.named like '%' || s.model || '%')
      and (p_year is null or c.production_start_year is null or c.production_start_year <= p_year)
      and (s.cc is null or c.engine_displacement_cc is null or abs(c.engine_displacement_cc - s.cc) <= 60)
      and (not s.hybrid or c.is_hybrid)
      and (not s.diesel or s.petrol or c.burns is null or c.burns ~* 'diesel')
      and (not s.petrol or s.diesel or c.burns is null or c.burns !~* 'diesel|^electric$')
      and (not s.electric or c.burns is null or (c.burns ~* 'electric' and not c.is_hybrid))
      -- The start of a VIN is often shared by every engine of a model, so here the engine size must be written and agree.
      and (length(s.whole) <> 17 or (s.cc is not null and c.engine_displacement_cc is not null) or (s.electric and c.burns ~* '^electric$'))
  ), named as (
    -- "Corolla Axio" is the Axio and not the Corolla. "Corolla" alone could be the Corolla, the Axio or the Fielder.
    select a.*, max(length(a.named)) filter (where a.inside) over () as longest from agree a
  ), grouped as (
    -- The same car in another trim or another year counts once. A blank could be anything, so that row counts by itself.
    select n.*, case when n.engine_code is null or n.transmission is null or n.drivetrain is null or n.body_type is null then n.id::text
      else concat_ws('|', n.named, regexp_replace(upper(n.engine_code), '[^A-Z0-9]', '', 'g'), upper(n.transmission),
        case when n.drivetrain in ('FWD', '2WD', 'FF', '4x2') then 'front' when n.drivetrain in ('RWD', 'FR') then 'rear' when n.drivetrain in ('4WD', 'AWD') then 'all' else n.drivetrain end,
        case when n.body_type in ('Wagon', 'Station Wagon') then 'wagon' when n.body_type in ('Pickup', 'Pick up') then 'pickup' else lower(n.body_type) end) end as same
    from named n where not n.inside or length(n.named) = n.longest
  )
  select g.id, g.make, g.model, g.production_start_year::int, g.production_end_year::int, g.engine_displacement_cc::int, g.burns, g.body_type, g.chassis_code, null::text
  from grouped g where (select count(distinct same) from grouped) = 1
    -- A shorter word on the paper is only enough when the code has one model.
    and (g.inside or (select count(distinct c.named) from cars c) = 1)
  order by (p_year is not null and p_year <= coalesce(g.production_end_year, 9999)) desc,
    -- A hybrid entered twice, once as petrol: the one marked right.
    (g.is_hybrid = (coalesce(g.fuel_type, '') ~* 'hybrid|petrol/electric')) desc, g.production_start_year desc nulls last, g.created_at, g.id
  limit 1
$$;
comment on function explorer.match_cars(text, text, text, integer, integer, text) is 'The one car these papers can be, or no row. The trim is never given: only the maker''s label can prove it.';

-- 4. Adding a vehicle checks the car the same way the app was told, with the engine size and fuel.
do $$
declare v_old text := 'explorer.match_cars(p_car ->> ''chassis'', p_car ->> ''make'', p_car ->> ''model'', (p_car ->> ''year'')::int)'; v_def text;
begin
  select replace(pg_get_functiondef('explorer.add_vehicle(uuid, uuid, uuid, uuid, jsonb, uuid, numeric, text, uuid)'::regprocedure), chr(13), '') into v_def;
  if position(v_old in v_def) = 0 then raise exception 'add_vehicle is not the one this was written for'; end if;
  execute replace(v_def, v_old, 'explorer.match_cars(p_car ->> ''chassis'', p_car ->> ''make'', p_car ->> ''model'', (p_car ->> ''year'')::int, (p_car ->> ''cc'')::int, p_car ->> ''fuel'')');
end $$;

revoke all on function private.car_frame_codes(text, text) from public, anon, authenticated;
revoke all on function private.keep_car_codes() from public, anon, authenticated;
revoke all on function explorer.match_cars(text, text, text, integer, integer, text) from public, anon, authenticated;
grant execute on function explorer.match_cars(text, text, text, integer, integer, text) to service_role;

notify pgrst, 'reload schema';
