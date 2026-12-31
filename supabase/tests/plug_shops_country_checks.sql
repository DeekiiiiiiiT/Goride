-- A store's own country: clock, week, areas, pin and phone numbers. Test copy only; leaves nothing behind.
begin;
create function pg_temp.refused(p_sql text, p_code text) returns void language plpgsql as $$
declare d text;
begin
  begin execute p_sql;
  exception when others then
    get stacked diagnostics d = pg_exception_detail;
    if coalesce(nullif(d, ''), '{}')::jsonb ->> 'code' is distinct from p_code then raise exception 'wrong refusal for %: % / %', p_sql, sqlerrm, d; end if;
    return;
  end;
  raise exception 'was allowed: %', p_sql;
end $$;
do $$
declare
  u uuid := '51090000-0000-4000-8000-000000000001'; j uuid := '51090000-0000-4000-8000-000000000010'; z uuid := '51090000-0000-4000-8000-000000000020';
  js uuid := '51090000-0000-4000-8000-000000000011'; zs uuid := '51090000-0000-4000-8000-000000000021'; w text; h uuid; i uuid; f text;
begin
  insert into auth.users (instance_id, id, aud, role, email) values ('00000000-0000-0000-0000-000000000000', u, 'authenticated', 'authenticated', 'shop-country-check@local.test');
  insert into geo.country (code, name, min_lat, max_lat, min_lng, max_lng, has_land_border, currency, money_sign, time_zone, week_starts_on, area_name, area_name_plural, areas, dial_code, phone_pattern, phone_example)
    values ('ZZ', 'Testland', 49, 53, 9, 13, false, 'EUR', '€', 'Pacific/Auckland', 7, 'County', 'Counties', array['North County', 'South County'], '49', '^1[0-9]{9,10}$', '1512 3456789');
  insert into partners.business (id, name, parish, status, created_by, approved_at) values (j, 'Jam Check Auto', 'Kingston', 'approved', u, now());
  insert into partners.business (id, name, parish, country, status, created_by, approved_at) values (z, 'Zed Check Auto', 'North County', 'ZZ', 'approved', u, now());
  insert into partners.business_section (business_id, section, is_on, created_by, approved_at) select b.id, 'auto_parts', true, b.created_by, now() from partners.business b where b.id in (j, z);
  insert into partners.member (business_id, user_id, role, created_by) values (j, u, 'owner', u), (z, u, 'owner', u);
  assert (select country from partners.business where id = j) = 'JM', 'a store is in Jamaica unless said';

  -- The clock and the week.
  assert partners.tz(j) = 'America/Jamaica' and partners.tz(z) = 'Pacific/Auckland', 'the clocks';
  assert partners.today(j) = partners.today(), 'today in Jamaica is as it was';
  assert partners.today(z) = (now() at time zone 'Pacific/Auckland')::date, 'today there';
  assert partners.day_start('2026-12-25', partners.tz(j)) = partners.day_start('2026-12-25'), 'midnight in Jamaica is as it was';
  assert partners.day_start('2026-12-25', partners.tz(z)) = '2026-12-24 11:00+00', 'midnight there';
  assert partners.week_start('2026-12-28 04:59+00', j) = '2026-12-21' and partners.week_start('2026-12-28 05:01+00', j) = '2026-12-28', 'Jamaica''s week starts on Monday';
  assert partners.week_start('2026-12-26 10:59+00', z) = '2026-12-20' and partners.week_start('2026-12-26 11:01+00', z) = '2026-12-27', 'the week there starts on Sunday';

  -- Areas and pins.
  perform pg_temp.refused(format('insert into partners.business (name, parish, created_by) values (%L, %L, %L)', 'Nope', 'Miami', u), 'parish');
  perform pg_temp.refused(format('insert into partners.business (name, parish, country, created_by) values (%L, %L, %L, %L)', 'Nope', 'Kingston', 'ZZ', u), 'parish');
  insert into partners.location (id, business_id, name, parish, lat, lng, created_by) values (js, j, 'Jam shop', 'Kingston', 18.0179, -76.8099, u), (zs, z, 'Zed shop', 'South County', 51, 11, u);
  perform pg_temp.refused(format('update partners.location set lat = 51, lng = 11 where id = %L', js), 'lat');
  perform pg_temp.refused(format('update partners.location set lat = 18.0179, lng = -76.8099 where id = %L', zs), 'lat');
  perform pg_temp.refused(format('update partners.location set parish = %L where id = %L', 'Kingston', zs), 'parish');
  perform pg_temp.refused(format('update partners.business set country = %L, parish = %L where id = %L', 'JM', 'Kingston', z), 'has_shops');

  -- WhatsApp: every way of typing it is one number, kept without the country code.
  foreach w in array array['876-555-0100', '(876) 555 0100', '+1 876 555 0100', '555-0100'] loop
    update partners.location set whatsapp = null where id = js; update partners.location set whatsapp = w where id = js;
    assert (select whatsapp from partners.location where id = js) = '8765550100', w;
  end loop;
  update partners.location set whatsapp = '+49 1512 3456789' where id = zs;
  assert (select whatsapp from partners.location where id = zs) = '15123456789', 'a number there';
  foreach w in array array['305-555-0100', '876-155-0100', '+49 1512 3456789'] loop perform pg_temp.refused(format('update partners.location set whatsapp = %L where id = %L', w, js), 'whatsapp'); end loop;
  perform pg_temp.refused(format('update partners.location set whatsapp = %L where id = %L', '876-555-0100', zs), 'whatsapp');

  -- A phone number hidden in words.
  assert partners.says_who(j, 'ring 876-555-0100', false) and partners.says_who(j, '876 555-0100', true) and not partners.says_who(j, '8765550100', true) and not partners.says_who(j, '150-2009', false), 'Jamaica as it was';
  assert partners.says_who(z, 'ring +49 1512 3456789', false) and partners.says_who(z, '+49 1512 3456789', true) and not partners.says_who(z, '04465-0K240', true) and not partners.says_who(z, 'pads 150-2009', false), 'there';

  -- "Until that day" is the end of the day where the shop is.
  foreach i in array array[j, z] loop
    h := (partners.create_item(u, i, case when i = j then js else zs end, '{"name":"Clock check pads","price":10}', 5, 'shop-country-' || i) ->> 'itemId')::uuid;
    h := (partners.save_hold(u, i, null, jsonb_build_object('itemId', h, 'qty', 1, 'name', 'A', 'day', partners.today(i) + 2), 'shop-country-hold-' || i) ->> 'holdId')::uuid;
    assert (select x.until from partners.hold x where x.id = h) = partners.day_start(partners.today(i) + 3, partners.tz(i)), 'the end of that day, on the shop''s clock';
  end loop;

  -- A phone number is never kept as something people looked for. A part number that only starts like one is, whatever countries are on.
  update geo.country set phone_pattern = '^[0-9]{7}$', phone_example = '1512345' where code = 'ZZ';
  delete from places.demand_search;
  foreach f in array array['9091510003', '04465B1010', '90915100032'] loop perform partners.plug_nobody_had(f, null); end loop;
  assert (select count(*) from places.demand_search) = 3, 'part numbers are kept while that country is being built';
  update geo.country set status = 'live' where code = 'ZZ'; delete from places.demand_search;
  foreach f in array array['9091510003', '04465B1010', '90915100032'] loop perform partners.plug_nobody_had(f, null); end loop;
  assert (select count(*) from places.demand_search) = 3, 'and once it is on';
  delete from places.demand_search;
  foreach f in array array['8765550100', '18765550100', 'pads 8765550100 x2', 'call 1512345 now', '49 1512345', '876 555 0100'] loop perform partners.plug_nobody_had(f, null); end loop;
  assert not exists (select 1 from places.demand_search), 'phone numbers are not';

  -- Nothing with a store in it still has Jamaica written in, bar Roam's own admin log and its morning run.
  select string_agg(p.proname, ', ' order by p.proname) into f from pg_proc p where p.pronamespace = 'partners'::regnamespace and p.prosrc ~ 'America/Jamaica' and p.proname not in ('admin_log', 'today', 'day_start');
  assert f is null, format('Jamaica''s clock is still written in: %s', f);
  raise notice 'plug shops country: all passed';
end $$;
rollback;
