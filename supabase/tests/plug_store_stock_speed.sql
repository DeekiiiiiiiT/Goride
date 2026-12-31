-- 200 shops, 100,000 parts, 100,000 photos and 20,000 searches: each stock answer under 300 ms, the store's results and
-- Roam's photo list under 500 ms (docs/plans/plug-store-stock.md §9, 28 and §15.7, 30). Rolled back.
-- Rolled-back rows from an earlier run slow it down: run  vacuum analyze  on the partners tables first.
-- Run on a test copy: docker exec -i supabase_db_Goride_b psql -U postgres -v ON_ERROR_STOP=1 -q < this file
begin;
alter table partners.stock_item disable trigger user; alter table partners.stock_move disable trigger user;
insert into auth.users (instance_id, id, aud, role, email) values ('00000000-0000-0000-0000-000000000000', '51070000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'plug-speed@local.test');
insert into partners.business (id, name, parish, status, created_by, approved_at) values ('51070000-0000-4000-8000-000000000010', 'Speed', 'Kingston', 'approved', '51070000-0000-4000-8000-000000000001', now());
insert into partners.business_section (business_id, section, is_on, created_by, approved_at) select b.id, 'auto_parts', true, b.created_by, now() from partners.business b where b.id in ('51070000-0000-4000-8000-000000000010');
with p as (insert into places.place (place_type, name, lat, lng, status, pin_state, origin_app) select 'parts_store', 'Speed ' || n, 17.9 + n * 0.0001, -77.3, 'verified', 'confirmed', 'plug_partners' from generate_series(1, 200) n returning id, name, lat, lng)
insert into partners.location (business_id, name, parish, lat, lng, place_id, created_by) select '51070000-0000-4000-8000-000000000010', p.name, 'Kingston', p.lat, p.lng, p.id, '51070000-0000-4000-8000-000000000001' from p;
create temp table part as select id, row_number() over () as n from public.part_master where catalog_decision = 'confirmed' limit 40;
insert into partners.stock_item (business_id, location_id, part_master_id, name, brand, part_number, sku, price_jmd, on_hand, created_by)
  select l.business_id, l.id, (select part.id from part where part.n = i and i <= 40),
    (array['Brake pad set', 'Oil filter', 'Shock absorber', 'Wheel bearing', 'Spark plug'])[1 + i % 5] || ' ' || md5(i::text), (array['Toyota', 'Akebono', 'NGK', 'KYB'])[1 + i % 4], 'SP-' || i || '-' || right(l.name, 3), 'S' || i, 1000 + i, 3, '51070000-0000-4000-8000-000000000001'
  from partners.location l, generate_series(1, 500) i where l.business_id = '51070000-0000-4000-8000-000000000010';
insert into partners.stock_move (business_id, location_id, stock_item_id, kind, qty_change, created_by)
  select i.business_id, i.location_id, i.id, 'received', 3, i.created_by from partners.stock_item i where i.business_id = '51070000-0000-4000-8000-000000000010';
insert into partners.photo (business_id, big_key, small_key, width, height, bytes, request_key, request_print, created_by, stored_at, plug_answer, plug_answered_at)
  select i.business_id, 'partner-parts/' || i.business_id || '/' || i.id || '.webp', 'partner-parts/' || i.business_id || '/' || i.id || '-s.webp', 800, 600, 9000, 'speed-' || i.id, 'x', i.created_by, now(),
    case when i.sku not like '%7' then 'yes' end, case when i.sku not like '%7' then now() end from partners.stock_item i where i.business_id = '51070000-0000-4000-8000-000000000010';
analyze partners.photo;
insert into partners.item_photo (stock_item_id, photo_id, business_id, place) select substr(p.request_key, 7)::uuid, p.id, p.business_id, 1 from partners.photo p where p.request_key like 'speed-%';
insert into partners.member (business_id, user_id, role, created_by) values ('51070000-0000-4000-8000-000000000010', '51070000-0000-4000-8000-000000000001', 'owner', '51070000-0000-4000-8000-000000000001');
insert into platform.user_roles (user_id, role_id, scope_type, status) select '51070000-0000-4000-8000-000000000001', r.id, 'global', 'active' from platform.roles r where r.name = 'platform_owner';
insert into places.demand_search (query, created_at) select (array['brake pads ', 'oil filter ', 'somebody ', 'SP-'])[1 + n % 4] || n % 5000, now() - n * interval '2 minutes' from generate_series(1, 20000) n;
analyze partners.item_photo; analyze places.demand_search; analyze partners.stock_item; analyze partners.stock_move; analyze partners.location; analyze places.place;
create function pg_temp.took(p_label text, p_sql text, p_most integer default 300) returns void language plpgsql as $$
declare t timestamptz; ms numeric; best numeric := 1e9; j jsonb;
begin
  for n in 1..3 loop t := clock_timestamp(); execute p_sql into j; ms := round(extract(epoch from clock_timestamp() - t) * 1000); best := least(best, ms); end loop;
  raise warning '% ms  % (% letters)', best, p_label, length(j::text);
  if best > p_most then raise exception '% is too slow: % ms', p_label, best; end if;
end $$;
do $$
declare p text := (select id from places.place where name = 'Speed 7'); part text := (select id from part where n = 1);
begin
  perform pg_temp.took('search a word every shop has', $q$select partners.plug_find(null, 'filter', null, null, null)$q$);
  perform pg_temp.took('search two words', $q$select partners.plug_find(null, 'toyota brake pad', null, null, null)$q$);
  perform pg_temp.took('search a number', $q$select partners.plug_find(null, 'SP-77-12', null, null, null)$q$);
  perform pg_temp.took('search 3 letters', $q$select partners.plug_find(null, 'pad', 'a7e5ca70-0000-4000-8000-000000000001', 2018, null)$q$);
  perform pg_temp.took('nothing found', $q$select partners.plug_find(null, 'zzqqxx', null, null, null)$q$);
  perform pg_temp.took('one shop', format('select partners.plug_find(%L, null, null, null, null)', p));
  perform pg_temp.took('a part in 200 shops', format('select partners.plug_part_shops(%L, null, null)', part));
  perform pg_temp.took('a car', $q$select partners.plug_car_stock('a7e5ca70-0000-4000-8000-000000000001', 2018)$q$);
  perform pg_temp.took('a shop', format('select partners.plug_shop(%L)', p));
  perform pg_temp.took('a part''s photos', format('select partners.plug_item_photos(%L, %L)', p, (select i.id from partners.stock_item i join partners.location l on l.id = i.location_id where l.place_id = p limit 1)));
  perform pg_temp.took('Roam''s photos to check', $q$select partners.admin_photos_to_check('51070000-0000-4000-8000-000000000001', null, null, null)$q$, 500);
  perform pg_temp.took('photos shown, one business', $q$select partners.admin_photos_to_check('51070000-0000-4000-8000-000000000001', '51070000-0000-4000-8000-000000000010', 'yes', null)$q$, 500);
  perform pg_temp.took('the store''s results', format('select partners.plug_results(%L, %L, %L, false)', '51070000-0000-4000-8000-000000000001', '51070000-0000-4000-8000-000000000010', (select l.id from partners.location l where l.place_id = p)), 500);
end $$;
rollback;
