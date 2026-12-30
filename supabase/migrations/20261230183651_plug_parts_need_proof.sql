-- Roam Plug: a part is said to fit only when that's proved (docs/plans/plug-vehicle-verify.md §6 and slice 5).
-- The papers name a car, not its version, and versions of one car can take different brakes, tyres or lights. The ID label names the version.

/* The versions of this car that its papers can't tell apart, this one included. */
create function private.versions_like(p_car uuid, p_year integer default null) returns table (id uuid, version text)
language sql stable security definer set search_path = '' as $$
  with c as (select v.*, regexp_replace(upper(v.model), '[^A-Z0-9]|HYBRID', '', 'g') as name from public.vehicle_catalog v where v.id = p_car),
  codes as (select k.vehicle_catalog_id, k.code from public.vehicle_catalog_code k where k.code_type = 'frame' and k.status = 'confirmed')
  select v.id, upper(btrim(coalesce(nullif(v.catalog_trim, ''), nullif(v.trim_series, ''), ''))) from c join public.vehicle_catalog v on v.id = c.id or (
    private.flat(v.make) = private.flat(c.make) and regexp_replace(upper(v.model), '[^A-Z0-9]|HYBRID', '', 'g') = c.name
    and v.merged_into_id is null and v.retired_at is null and coalesce(v.status, 'active') <> 'retired'
    and (v.engine_displacement_cc is null or c.engine_displacement_cc is null or abs(v.engine_displacement_cc - c.engine_displacement_cc) <= 60)
    and coalesce(v.production_start_year, 0) <= coalesce(p_year, c.production_end_year, 9999) and coalesce(v.production_end_year, 9999) >= coalesce(p_year, c.production_start_year, 0)
    -- A car with no code of its own can't be told apart by one.
    and (exists (select 1 from codes a join codes b on b.code = a.code where a.vehicle_catalog_id = c.id and b.vehicle_catalog_id = v.id)
      or not exists (select 1 from codes a where a.vehicle_catalog_id = c.id) or not exists (select 1 from codes b where b.vehicle_catalog_id = v.id)))
$$;

/* Listed for this very version, or its own maker number matched it. The shared list also lends a part from one version to the others with the
   same chassis code, and that is no proof: it is how a version ends up with another one's brakes. */
create function private.part_is_for(p_car uuid, p_group uuid, p_year integer) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.part_listing l where l.vehicle_catalog_id = p_car and l.interchange_group_id = p_group and (p_year is null or p_year between coalesce(l.year_from, p_year) and coalesce(l.year_to, p_year)))
    or exists (select 1 from public.part_fit_derived d where d.vehicle_catalog_id = p_car and d.interchange_group_id = p_group and d.status = 'live' and (p_year is null or p_year between coalesce(d.year_from, p_year) and coalesce(d.year_to, p_year)))
$$;

/* The parts we can say fit. With the label: the ones checked for this version. Without it: only those checked for every version it could be,
   and only when we list more than one. A single version in our list doesn't show there are no others. */
drop function partners.car_parts(uuid, integer);
create function partners.car_parts(p_car uuid, p_year integer, p_label boolean) returns uuid[]
language sql stable set search_path = '' as $$
  with v as (select x.id, x.version from private.versions_like(p_car, p_year) x where not coalesce(p_label, false) or x.id = p_car),
  f as (select distinct v.id, p.part_id from v cross join lateral public.parts_for_vehicle(v.id, null, p_year) p join public.part_master m on m.id = p.part_id and m.catalog_decision = 'confirmed' where p.match_status = 'live'
    and private.part_is_for(v.id, p.interchange_group_id, coalesce(p_year, (select c.production_start_year::int from public.vehicle_catalog c where c.id = v.id))))
  select case when p_car is not null then coalesce((select array_agg(s.part_id) from (select f.part_id from f group by f.part_id having count(*) = (select count(*) from v)) s
    where p_label or (select count(distinct v.version) from v) > 1), '{}') end
$$;
create function partners.plug_sure_parts(p_car uuid, p_year integer, p_label boolean default false) returns uuid[]
language sql stable security definer set search_path = '' as $$ select partners.car_parts(p_car, p_year, p_label) $$;

-- The same two answers as before, told whether the label is in. A copy of the app that doesn't say gets the careful answer.
drop function partners.plug_find(text, text, uuid, integer, integer);
create function partners.plug_find(p_place text, p_query text, p_car uuid, p_year integer, p_after integer, p_label boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare v_words text[] := array(select partners.like_words(w) from unnest((regexp_split_to_array(btrim(coalesce(p_query, '')), '\s+'))[1:8]) w where w <> '' order by length(w) desc);
  v_number text := partners.number_norm(p_query); v_fits uuid[]; v_after integer := least(greatest(coalesce(p_after, 0), 0), 200); v_rows jsonb; v_more boolean;
begin
  if p_place is not null and not exists (select 1 from partners.on_plug_shop s where s.place_id = p_place) then return null; end if;
  -- Two letters would read every shop's whole stock.
  if p_place is null and coalesce(length(v_words[1]), 0) < 5 and coalesce(length(v_number), 0) < 3 then return jsonb_build_object('rows', '[]'::jsonb, 'next', null); end if;
  if length(v_number) < 3 then v_number := null; end if;
  v_fits := partners.car_parts(p_car, p_year, p_label);
  with hit as (
    select i as item, coalesce(i.part_master_id = any (v_fits), false) as fits, lower(i.name) as name, i.id from partners.on_plug_item i
      where (p_place is null or i.place_id = p_place)
        and (v_words[1] is null or (i.words ilike v_words[1] and i.words ilike all (v_words)) or i.part_number_norm like v_number || '%')
      order by 2 desc, 3, 4 limit 200),
  numbered as (select h.item, row_number() over (order by h.fits desc, h.name, h.id) as n from hit h),
  page as materialized (select * from numbered where n > v_after and n <= v_after + 51)
  select (select coalesce(jsonb_agg(partners.plug_row(p.item, v_fits) order by p.n), '[]') from page p where p.n <= v_after + 50), exists (select 1 from page p where p.n > v_after + 50) into v_rows, v_more;
  return jsonb_build_object('rows', v_rows, 'next', case when v_more then v_after + 50 end);
end $function$;
drop function partners.plug_part_shops(uuid, uuid, integer);
create function partners.plug_part_shops(p_part uuid, p_car uuid, p_year integer, p_label boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_fits uuid[]; v_swaps uuid[];
begin
  if not exists (select 1 from public.part_master p where p.id = p_part and p.catalog_decision = 'confirmed') then return null; end if;
  v_fits := partners.car_parts(p_car, p_year, p_label);
  v_swaps := array(select public.part_swaps(p_part));
  return jsonb_build_object(
    'shops', (select coalesce(jsonb_agg(x.r order by x.price_jmd nulls last, x.id), '[]') from (
      select partners.plug_row(i, v_fits) as r, i.price_jmd, i.id from partners.on_plug_item i where i.part_master_id = p_part order by i.price_jmd nulls last, i.id limit 200) x),
    'swaps', (select coalesce(jsonb_agg(x.r order by x.price_jmd nulls last, x.id), '[]') from (
      select partners.plug_row(i, v_fits) as r, i.price_jmd, i.id from partners.on_plug_item i where i.part_master_id = any (v_swaps) order by i.price_jmd nulls last, i.id limit 200) x));
end $function$;

revoke all on function private.versions_like(uuid, integer) from public, anon, authenticated;
revoke all on function private.part_is_for(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function partners.car_parts(uuid, integer, boolean) from public, anon, authenticated;
revoke all on function partners.plug_sure_parts(uuid, integer, boolean) from public, anon, authenticated;
revoke all on function partners.plug_find(text, text, uuid, integer, integer, boolean) from public, anon, authenticated;
revoke all on function partners.plug_part_shops(uuid, uuid, integer, boolean) from public, anon, authenticated;
grant execute on function partners.plug_sure_parts(uuid, integer, boolean) to service_role;
grant execute on function partners.plug_find(text, text, uuid, integer, integer, boolean) to service_role;
grant execute on function partners.plug_part_shops(uuid, uuid, integer, boolean) to service_role;

notify pgrst, 'reload schema';
