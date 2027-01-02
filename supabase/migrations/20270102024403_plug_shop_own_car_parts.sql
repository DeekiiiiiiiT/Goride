-- A shop's page in Roam Plug shows only the parts on the person's own vehicle's list: the same ones Find a part shows.
-- p_item: the one part they tapped to get here stays, as a part that goes in another's place may not be on that list.
-- plug_find stays as it is for the app copies already on phones.
create function partners.plug_shop_parts(p_place text, p_query text, p_car uuid, p_year integer, p_label boolean, p_item uuid, p_after integer)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
 set plan_cache_mode to 'force_custom_plan'
as $function$
declare v_words text[] := array(select partners.like_words(w) from unnest((regexp_split_to_array(btrim(coalesce(p_query, '')), '\s+'))[1:8]) w where w <> '' order by length(w) desc);
  v_number text := partners.number_norm(p_query); v_mine uuid[] := '{}'; v_fits uuid[]; v_after integer := least(greatest(coalesce(p_after, 0), 0), 200); v_rows jsonb; v_more boolean;
begin
  if not exists (select 1 from partners.on_plug_shop s where s.place_id = p_place) then return null; end if;
  if length(v_number) < 3 then v_number := null; end if;
  if p_car is not null then v_mine := array(select distinct f.part_id from public.parts_for_vehicle(p_car, null, p_year) f); end if;
  v_fits := partners.car_parts(p_car, p_year, p_label);
  with hit as (
    select i as item, coalesce(i.part_master_id = any (v_fits), false) as fits, lower(i.name) as name, i.id from partners.on_plug_item i
      where i.place_id = p_place and (i.id = p_item or (i.part_master_id = any (v_mine)
        and (v_words[1] is null or (i.words ilike v_words[1] and i.words ilike all (v_words)) or i.part_number_norm like v_number || '%')))
      order by 2 desc, 3, 4 limit 200),
  numbered as (select h.item, row_number() over (order by h.fits desc, h.name, h.id) as n from hit h),
  page as materialized (select * from numbered where n > v_after and n <= v_after + 51)
  select (select coalesce(jsonb_agg(partners.plug_row(p.item, v_fits) order by p.n), '[]') from page p where p.n <= v_after + 50), exists (select 1 from page p where p.n > v_after + 50) into v_rows, v_more;
  return jsonb_build_object('rows', v_rows, 'next', case when v_more then v_after + 50 end);
end $function$;
revoke all on function partners.plug_shop_parts(text, text, uuid, integer, boolean, uuid, integer) from public, anon, authenticated;
grant execute on function partners.plug_shop_parts(text, text, uuid, integer, boolean, uuid, integer) to service_role;

notify pgrst, 'reload schema';
