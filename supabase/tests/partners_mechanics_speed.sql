-- 500 garages with 20 services each: every answer Roam Plug asks for in under 300 ms (docs/plans/plug-mechanics.md §12, test 34). Rolled back.
-- Rolled-back rows from an earlier run slow it down: run  vacuum analyze  on the partners tables after it.
-- Run on a test copy: docker exec -i supabase_db_Goride psql -U postgres -v ON_ERROR_STOP=1 -q < this file
begin;
insert into auth.users (instance_id, id, aud, role, email) values ('00000000-0000-0000-0000-000000000000', '51080000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'mech-speed@local.test');
insert into partners.business (id, name, parish, status, created_by, approved_at) values ('51080000-0000-4000-8000-000000000010', 'Mech speed', 'Kingston', 'approved', '51080000-0000-4000-8000-000000000001', now());
insert into partners.business_section (business_id, section, is_on, created_by, approved_at) values ('51080000-0000-4000-8000-000000000010', 'mechanics', true, '51080000-0000-4000-8000-000000000001', now());
with p as (insert into places.place (place_type, name, lat, lng, status, pin_state, origin_app) select 'mechanic_garage', 'Mech speed ' || n, 17.9 + n * 0.0005, -77.3 + n * 0.001, 'verified', 'confirmed', 'plug_partners' from generate_series(1, 500) n returning id, name, lat, lng)
insert into partners.location (business_id, name, parish, lat, lng, place_id, created_by, phone, hours, orders_on, orders_since, takes_problems, check_fee_jmd, cars_an_hour)
  select '51080000-0000-4000-8000-000000000010', p.name, 'Kingston', p.lat, p.lng, p.id, '51080000-0000-4000-8000-000000000001', '876-555-0101', '{"mon":["08:00","17:00"],"tue":["08:00","17:00"],"wed":["08:00","17:00"],"thu":["08:00","17:00"],"fri":["08:00","17:00"],"sat":["09:00","15:00"],"sun":null}', true, now(), true, 2000, 2 from p;
insert into partners.photo (business_id, big_key, small_key, width, height, bytes, request_key, request_print, created_by, stored_at, plug_answer, plug_answered_at)
  select l.business_id, 'partner-parts/' || l.business_id || '/' || l.id || '.webp', 'partner-parts/' || l.business_id || '/' || l.id || '-s.webp', 800, 600, 9000, 'mspeed-' || l.id, 'x', l.created_by, now(), 'yes', now() from partners.location l where l.business_id = '51080000-0000-4000-8000-000000000010';
insert into partners.shop_photo (location_id, business_id, photo_id) select substr(p.request_key, 8)::uuid, p.business_id, p.id from partners.photo p where p.request_key like 'mspeed-%';
insert into partners.shop_service (location_id, business_id, service, is_on, mode, car_jmd, suv_jmd, pickup_jmd, parts, updated_by)
  select l.id, l.business_id, k.code, true, 'set', 3000 + k.sort, 4000 + k.sort, 5000 + k.sort, 'included', l.created_by from partners.location l, partners.service_kind k where l.business_id = '51080000-0000-4000-8000-000000000010' and k.can_set_price;
analyze partners.photo; analyze partners.shop_photo; analyze partners.shop_service; analyze partners.location; analyze places.place;
create function pg_temp.took(p_label text, p_sql text, p_most integer default 300) returns void language plpgsql as $$
declare t timestamptz; ms numeric; best numeric := 1e9; j jsonb;
begin
  for n in 1..3 loop t := clock_timestamp(); execute p_sql into j; ms := round(extract(epoch from clock_timestamp() - t) * 1000); best := least(best, ms); end loop;
  raise warning '% ms  % (% letters)', best, p_label, length(j::text);
  if best > p_most then raise exception '% is too slow: % ms', p_label, best; end if;
end $$;
do $$
declare p text := (select id from places.place where name = 'Mech speed 7'); q text := '{"country":"JM","size":"car","lat":18.01,"lng":-77.1,"services":["oil_filter","brakes","battery"]}';
begin
  perform pg_temp.took('the services', $q$select partners.plug_services('JM')$q$);
  perform pg_temp.took('shops, near', format('select partners.plug_garages(%L)', q));
  perform pg_temp.took('shops, cheapest', format('select partners.plug_garages(%L::jsonb || %L)', q, '{"sort":"price"}'));
  perform pg_temp.took('shops, a later page', format('select partners.plug_garages(%L::jsonb || %L)', q, '{"after":480}'));
  perform pg_temp.took('something''s wrong', format('select partners.plug_garages(%L::jsonb || %L)', q, '{"services":[],"problem":true}'));
  perform pg_temp.took('one garage', format('select partners.plug_garage(%L)', p));
  perform pg_temp.took('its times', format('select partners.plug_times(%L, null)', p));
end $$;
rollback;
