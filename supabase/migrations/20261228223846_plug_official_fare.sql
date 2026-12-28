-- Roam Plug shows the official fare under the usual one (docs/plans/transport-authority-updates.md). Only the way it was printed for, and never a price that still needs a look.
-- Undo: put places.plug_trip back from 20261227175652.
create or replace function places.plug_trip(p_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with asked as (
    select split_part(leg, '.', 1)::uuid as route_id, split_part(leg, '.', 2) as way, n
    from unnest(case when p_id ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(ab|ba)(~[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(ab|ba))?$' then string_to_array(p_id, '~') else '{}'::text[] end) with ordinality t (leg, n)
  ),
  leg as (select w.*, a.n from asked a join places.live_way w using (route_id, way)),
  sums as (select count(*) as legs, sum(amount) as total, min(country) as country, count(distinct currency) as currencies, min(currency) as currency,
      min(from_town) filter (where n = 1) as starts, min(to_town) filter (where n = 1) as first_stop, min(from_town) filter (where n = 2) as second_start, min(to_town) filter (where n = 2) as ends
    from leg),
  back as (select string_agg(w.route_id || '.' || w.way, '~' order by l.n desc) as id, count(*) as legs
    from leg l join places.live_way w on w.route_id = l.route_id and w.way <> l.way)
  select jsonb_build_object('id', p_id, 'country', s.country, 'total', s.total, 'currency', s.currency, 'back', case when b.legs = s.legs then b.id end,
    'legs', (select jsonb_agg(jsonb_build_object('route', l.route_id, 'way', l.way, 'type', t.short_name, 'icon', t.icon, 'via', l.via, 'fare', l.amount, 'checked', l.checked_on, 'official', case when l.source = 'official' then l.source_start end,
        'officialFare', (select x.official_fare from places.route_way x where x.route_id = l.route_id and x.way = l.way and x.official_fare > 0
          and not exists (select 1 from places.ta_item i where i.route_id = x.route_id and i.way = x.way and i.why = 'odd' and i.state in ('waiting', 'not_now'))),
        'from', geo.plug_town(l.from_town), 'to', geo.plug_town(l.to_town), 'stands', places.route_stands(l.route_id, l.from_end), 'arrives', places.route_stands(l.route_id, l.to_end)) order by l.n)
      from leg l join places.transport_type t on t.country = l.country and t.slug = l.type))
  from sums s cross join back b
  where s.legs > 0 and s.legs = (select count(*) from asked) and s.currencies = 1
    and (s.legs = 1 or (s.first_stop = s.second_start and s.ends <> s.starts));
$$;
