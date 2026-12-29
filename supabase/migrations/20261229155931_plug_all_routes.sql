-- Every route people can see now, for the website's route pages (docs/plans/plug-website.md §9).
-- Reads only what is already public in Roam Plug: published buses and taxi routes with their fares. One row for each route, not each way.
-- `line` is the shape on the map: the stops' places in order, [lat, lng], or the two towns for a taxi.
-- Undo: drop function places.plug_all_routes(text);
create function places.plug_all_routes(p_country text) returns jsonb language sql stable security definer set search_path = '' as $$
  with bus as (
    select b.id::text || '.ab' as id, b.number, b.kind, b.first_name as from_name, b.last_name as to_name, b.loop, b.currency, case when b.kind = 'premium' then b.card else coalesce(b.cash, b.card) end as fare, b.kind = 'premium' or b.cash is null as card,
      (select jsonb_agg(jsonb_build_array(round(k.lat::numeric, 5), round(k.lng::numeric, 5)) order by k.n) from places.bus_line k where k.route_id = b.id) as line
    from places.live_bus b where b.country = p_country),
  way as (select distinct on (w.route_id) w.*, t.short_name from places.live_way w join places.transport_type t on t.country = w.country and t.slug = w.type where w.country = p_country order by w.route_id, w.way),
  taxi as (
    select w.route_id::text || '.' || w.way as id, w.short_name as kind, f.name as from_name, z.name as to_name, w.currency, w.amount as fare,
      jsonb_build_array(jsonb_build_array(round(f.center_lat::numeric, 5), round(f.center_lng::numeric, 5)), jsonb_build_array(round(z.center_lat::numeric, 5), round(z.center_lng::numeric, 5))) as line
    from way w join geo.boundaries f on f.pcode = w.from_town and f.center_lat is not null and f.center_lng is not null join geo.boundaries z on z.pcode = w.to_town and z.center_lat is not null and z.center_lng is not null)
  select jsonb_build_object(
    'buses', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'number', number, 'kind', kind, 'from', from_name, 'to', to_name, 'loop', loop, 'currency', currency, 'fare', fare, 'card', card, 'line', line) order by nullif(regexp_replace(number, '\D', '', 'g'), '')::numeric nulls last, number, id), '[]'::jsonb) from bus),
    'taxis', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'from', from_name, 'to', to_name, 'currency', currency, 'fare', fare, 'line', line) order by from_name, to_name, id), '[]'::jsonb) from taxi));
$$;
revoke all on function places.plug_all_routes(text) from public, anon, authenticated;
grant execute on function places.plug_all_routes(text) to service_role;
