-- 200 shops and 100,000 parts: each stock answer under 300 ms (docs/plans/plug-store-stock.md §9, 28). Rolled back.
-- Run on a test copy: docker exec -i supabase_db_Goride_b psql -U postgres -v ON_ERROR_STOP=1 -q < this file
begin;
alter table partners.stock_item disable trigger user; alter table partners.stock_move disable trigger user;
insert into auth.users (instance_id, id, aud, role, email) values ('00000000-0000-0000-0000-000000000000', '51070000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'plug-speed@local.test');
insert into partners.business (id, name, parish, status, created_by, approved_at) values ('51070000-0000-4000-8000-000000000010', 'Speed', 'Kingston', 'approved', '51070000-0000-4000-8000-000000000001', now());
with p as (insert into places.place (place_type, name, lat, lng, status, pin_state, origin_app) select 'parts_store', 'Speed ' || n, 17.9 + n * 0.0001, -77.3, 'verified', 'confirmed', 'plug_partners' from generate_series(1, 200) n returning id, name, lat, lng)
insert into partners.location (business_id, name, parish, lat, lng, place_id, created_by) select '51070000-0000-4000-8000-000000000010', p.name, 'Kingston', p.lat, p.lng, p.id, '51070000-0000-4000-8000-000000000001' from p;
create temp table part as select id, row_number() over () as n from public.part_master where catalog_decision = 'confirmed' limit 40;
insert into partners.stock_item (business_id, location_id, part_master_id, name, brand, part_number, sku, price_jmd, on_hand, created_by)
  select l.business_id, l.id, (select part.id from part where part.n = i and i <= 40),
    (array['Brake pad set', 'Oil filter', 'Shock absorber', 'Wheel bearing', 'Spark plug'])[1 + i % 5] || ' ' || md5(i::text), (array['Toyota', 'Akebono', 'NGK', 'KYB'])[1 + i % 4], 'SP-' || i || '-' || right(l.name, 3), 'S' || i, 1000 + i, 3, '51070000-0000-4000-8000-000000000001'
  from partners.location l, generate_series(1, 500) i where l.business_id = '51070000-0000-4000-8000-000000000010';
insert into partners.stock_move (business_id, location_id, stock_item_id, kind, qty_change, created_by)
  select i.business_id, i.location_id, i.id, 'received', 3, i.created_by from partners.stock_item i where i.business_id = '51070000-0000-4000-8000-000000000010';
analyze partners.stock_item; analyze partners.stock_move; analyze partners.location; analyze places.place;
create function pg_temp.took(p_label text, p_sql text) returns void language plpgsql as $$
declare t timestamptz; ms numeric; best numeric := 1e9; j jsonb;
begin
  for n in 1..3 loop t := clock_timestamp(); execute p_sql into j; ms := round(extract(epoch from clock_timestamp() - t) * 1000); best := least(best, ms); end loop;
  raise warning '% ms  % (% letters)', best, p_label, length(j::text);
  if best > 300 then raise exception '% is too slow: % ms', p_label, best; end if;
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
end $$;
rollback;
