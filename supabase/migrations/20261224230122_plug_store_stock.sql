-- Store stock in Roam Plug, slice 1: find a part in a shop near you.
-- Plan: docs/plans/plug-store-stock.md. Stock stays in the partners tables; the map gets one place for each shop Roam
-- checked. What a customer can see is decided in two views and nowhere else (partners.on_plug_shop, partners.on_plug_item):
-- never a count, a cost, a shelf spot, the store's own code, a supplier, a hold or a person.
-- Only the server can call the functions. Undo: drop what this file makes; the shops' places are the ones with
-- origin_app 'plug_partners'.

-- 1. The shop's side ------------------------------------------------------------------------------
alter table partners.location
  add column on_plug boolean not null default true,
  add column whatsapp text check (whatsapp ~ '^(876|658)[2-9][0-9]{6}$'),
  -- Exactly what Roam said yes or no to: the shop's name, its pin and the business's name (partners.plug_print).
  add column plug_checked_for text,
  add column plug_checked_at timestamptz,
  add column plug_checked_by uuid,
  add column plug_refused_for text,
  add column plug_refused_why text check (length(plug_refused_why) <= 200);
drop index partners.location_place_idx;
create unique index location_place_idx on partners.location (place_id) where place_id is not null;

alter table partners.admin_action drop constraint admin_action_action_check,
  add constraint admin_action_action_check check (action in ('approve', 'suspend', 'reopen', 'link', 'shop_ok', 'shop_no')),
  drop constraint admin_action_has_reason,
  add constraint admin_action_has_reason check (action not in ('suspend', 'reopen', 'shop_no') or nullif(btrim(reason), '') is not null);

alter table places.place drop constraint place_origin_app_check,
  add constraint place_origin_app_check check (origin_app in ('roam_fleet', 'roam_plug', 'manual', 'plug_partners'));

create index stock_move_shop_idx on partners.stock_move (location_id, created_at desc);
create index stock_item_words_idx on partners.stock_item using gin ((name || ' ' || coalesce(brand, '')) public.gin_trgm_ops) where archived_at is null;

create function partners.plug_print(l partners.location) returns text language sql stable set search_path = '' as $$
  select md5(concat_ws('|', l.name, l.lat, l.lng, (select b.name from partners.business b where b.id = l.business_id)));
$$;

-- off, paused (the business isn't approved), no_pin, no (Roam said no), waiting, showing.
-- While a new name or pin waits, or was refused, the checked one still shows: that's "shownAs".
create function partners.plug_json(l partners.location) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('on', l.on_plug, 'whatsapp', l.whatsapp, 'state', x.state, 'why', case when x.state = 'no' then l.plug_refused_why end,
    'shownAs', case when x.state in ('no', 'waiting', 'no_pin') then (select p.name from places.place p where p.id = l.place_id and p.status = 'verified') end)
  from (select case
      when not l.on_plug then 'off'
      when (select b.status from partners.business b where b.id = l.business_id) in ('suspended', 'closed') then 'paused'
      when l.lat is null then 'no_pin'
      when l.plug_refused_for = partners.plug_print(l) then 'no'
      when l.place_id is not null and l.plug_checked_for = partners.plug_print(l)
        and (select b.status from partners.business b where b.id = l.business_id) = 'approved' then 'showing'
      else 'waiting' end as state) x;
$$;

-- 2. The shop's place on the map ------------------------------------------------------------------
-- These places are written here only. Anyone else changing one is told where to change it.
create function partners.guard_place() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('partners.place_write', true), '') = 'on' then return coalesce(new, old); end if;
  if tg_op = 'DELETE' or (old.name, old.lat, old.lng, old.address, old.parish, old.phone, old.status, old.pin_state, old.place_type, old.origin_app, old.operator, old.duplicate_of)
      is distinct from (new.name, new.lat, new.lng, new.address, new.parish, new.phone, new.status, new.pin_state, new.place_type, new.origin_app, new.operator, new.duplicate_of) then
    raise exception 'This shop is kept in Roam Plug Partners. Change it there.' using errcode = 'PT409';
  end if;
  return new;
end $$;
create trigger place_kept_by_partners before update or delete on places.place
  for each row when (old.origin_app = 'plug_partners') execute function partners.guard_place();

-- The facts that change straight away, and whether it shows. The name and pin are what Roam checked: partners.check_shop.
create function partners.sync_place(p_shop uuid) returns void language plpgsql set search_path = '' as $$
declare l partners.location; v_show boolean;
begin
  select * into l from partners.location x where x.id = p_shop;
  if l.place_id is null then return; end if;
  v_show := l.on_plug and l.status = 'open' and exists (select 1 from partners.business b where b.id = l.business_id and b.status = 'approved');
  perform set_config('partners.place_write', 'on', true), set_config('app.reason', 'Roam Plug Partners', true);
  update places.place p set address = l.address, parish = l.parish, phone = l.phone, attributes = '{"partnerShop": true}',
    status = case when v_show then 'verified' else 'closed' end, updated_at = now()
  where p.id = l.place_id and (p.address, p.parish, p.phone, p.status) is distinct from (l.address, l.parish, l.phone, case when v_show then 'verified' else 'closed' end);
  perform set_config('partners.place_write', '', true);
end $$;

-- A shop's row went (the 12-month clean-up): its place goes too. If something else points at the place, it stays, empty.
create function partners.drop_place(p_place text) returns void language plpgsql set search_path = '' as $$
declare v_keep boolean;
begin
  perform set_config('partners.place_write', 'on', true), set_config('app.reason', 'Roam Plug Partners', true);
  v_keep := exists (select 1 from places.place_evidence e where e.place_id = p_place) or exists (select 1 from places.place_change_proposal c where c.place_id = p_place);
  if not v_keep then
    begin
      delete from places.place where id = p_place;
    exception when foreign_key_violation then v_keep := true;
    end;
  end if;
  if v_keep then
    update places.place set name = 'Deleted shop', operator = null, address = null, phone = null, website = null, attributes = '{}', legacy_payload = null, status = 'closed', updated_at = now() where id = p_place;
  end if;
  perform set_config('partners.place_write', '', true);
  -- The change log kept its name, phone and address.
  delete from fleet.master_change_log m where m.dataset = 'place' and m.record_id = p_place;
end $$;

create function partners.shop_changed() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'business' then
    perform partners.sync_place(l.id) from partners.location l where l.business_id = new.id and l.place_id is not null;
  elsif tg_op = 'DELETE' then perform partners.drop_place(old.place_id);
  else perform partners.sync_place(new.id);
  end if;
  return null;
end $$;
create trigger location_place_follows after update of address, parish, phone, status, on_plug on partners.location
  for each row when (new.place_id is not null) execute function partners.shop_changed();
create trigger location_place_goes after delete on partners.location
  for each row when (old.place_id is not null) execute function partners.shop_changed();
create trigger business_places_follow after update of status on partners.business
  for each row when (old.status is distinct from new.status) execute function partners.shop_changed();

-- 3. What a customer can see ----------------------------------------------------------------------
-- Days in Jamaica since the stock last moved or was counted. Null: never.
create function partners.stock_days(p_business uuid, p_shop uuid) returns integer language sql stable set search_path = '' as $$
  select (now() at time zone 'America/Jamaica')::date - (greatest(
    (select m.created_at from partners.stock_move m where m.location_id = p_shop order by m.created_at desc limit 1),
    (select max(c.ended_at) from partners.stock_count c where c.business_id = p_business and c.location_id = p_shop and c.status = 'finished')) at time zone 'America/Jamaica')::date;
$$;
-- The shops that show. "offset 0": the days are worked out once for each shop, not once for each part.
create view partners.on_plug_shop as
  select l.id as shop_id, l.place_id, p.name, p.operator as business, p.lat, p.lng, l.address, l.parish, l.phone, l.whatsapp, l.hours,
    partners.stock_days(l.business_id, l.id) as days
  from partners.location l
  join partners.business b on b.id = l.business_id and b.status = 'approved'
  join places.place p on p.id = l.place_id and p.status = 'verified' and p.origin_app = 'plug_partners'
  where l.on_plug and l.status = 'open'
  offset 0;
-- The parts that show: at least one that nobody is holding, in a shop whose stock changed in the last 60 days.
create view partners.on_plug_item as
  select i.id, i.part_master_id, i.name, i.brand, i.part_number, i.part_number_norm, i.condition, i.part_type, i.price_jmd,
    i.name || ' ' || coalesce(i.brand, '') as words, s.place_id, i.location_id,
    jsonb_build_object('place', s.place_id, 'name', s.name, 'address', s.address, 'parish', s.parish, 'lat', s.lat, 'lng', s.lng,
      'phone', s.phone, 'whatsapp', s.whatsapp, 'hours', s.hours, 'days', s.days) as shop
  from partners.stock_item i join partners.on_plug_shop s on s.shop_id = i.location_id
  where i.archived_at is null and i.on_hand > 0 and s.days <= 60
    and i.on_hand > coalesce((select sum(h.qty) from partners.hold h where h.stock_item_id = i.id and h.status = 'held' and h.until > now()), 0);
revoke all on partners.on_plug_shop, partners.on_plug_item from public, anon, authenticated, service_role;

-- The confirmed parts listed for this car and year. Null without a car.
create function partners.car_parts(p_car uuid, p_year integer) returns uuid[] language sql stable set search_path = '' as $$
  select case when p_car is not null then coalesce((select array_agg(distinct f.part_id) from public.parts_for_vehicle(p_car, null, p_year) f
    join public.part_master m on m.id = f.part_id and m.catalog_decision = 'confirmed' where f.match_status = 'live'), '{}') end;
$$;
-- "fits": yes, no answer (null), or null without a car. We never say a part doesn't fit.
create function partners.plug_row(i partners.on_plug_item, p_fits uuid[]) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', i.id, 'partId', i.part_master_id, 'name', i.name, 'brand', i.brand, 'number', i.part_number, 'condition', i.condition,
    'type', i.part_type, 'price', i.price_jmd, 'fits', case when i.part_master_id = any (p_fits) then true end, 'shop', i.shop);
$$;

-- 4. The public answers ---------------------------------------------------------------------------
-- A confirmed catalogue part, for a page opened without a car.
create function partners.plug_part(p_part uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('part_id', p.id, 'part_name', p.name, 'manufacturer', p.manufacturer, 'oem_part_number', p.oem_part_number, 'description', p.description)
  from public.part_master p where p.id = p_part and p.catalog_decision = 'confirmed';
$$;

-- For each part on this car's list that a shop has: how many shops, and the lowest price. The list also holds parts whose fit
-- is still being checked, so those count here too, though "fits your car" is never said of them.
create function partners.plug_car_stock(p_car uuid, p_year integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid[] := array(select distinct f.part_id from public.parts_for_vehicle(p_car, null, p_year) f);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('partId', x.part_master_id, 'shops', x.shops, 'price', x.price)), '[]')
    from (select i.part_master_id, count(distinct i.place_id) as shops, min(i.price_jmd) as price from partners.on_plug_item i
      where i.part_master_id = any (v) group by i.part_master_id) x);
end $$;

-- The shops that have a part, and the shops that have a swap Roam checked. 200 of each: the phone puts the nearest first.
create function partners.plug_part_shops(p_part uuid, p_car uuid, p_year integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_fits uuid[]; v_swaps uuid[];
begin
  if not exists (select 1 from public.part_master p where p.id = p_part and p.catalog_decision = 'confirmed') then return null; end if;
  v_fits := partners.car_parts(p_car, p_year);
  v_swaps := array(select public.part_swaps(p_part));
  return jsonb_build_object(
    'shops', (select coalesce(jsonb_agg(x.r order by x.price_jmd nulls last, x.id), '[]') from (
      select partners.plug_row(i, v_fits) as r, i.price_jmd, i.id from partners.on_plug_item i where i.part_master_id = p_part order by i.price_jmd nulls last, i.id limit 200) x),
    'swaps', (select coalesce(jsonb_agg(x.r order by x.price_jmd nulls last, x.id), '[]') from (
      select partners.plug_row(i, v_fits) as r, i.price_jmd, i.id from partners.on_plug_item i where i.part_master_id = any (v_swaps) order by i.price_jmd nulls last, i.id limit 200) x));
end $$;

-- Search across shops, or in one. Every word must be in the name or brand, or the whole thing starts the part number.
-- What fits the car comes first, then by name. 50 at a time, the first 200 only.
create function partners.plug_find(p_place text, p_query text, p_car uuid, p_year integer, p_after integer) returns jsonb
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare v_words text[] := array(select partners.like_words(w) from unnest((regexp_split_to_array(btrim(coalesce(p_query, '')), '\s+'))[1:8]) w where w <> '' order by length(w) desc);
  v_number text := partners.number_norm(p_query); v_fits uuid[]; v_after integer := least(greatest(coalesce(p_after, 0), 0), 200); v_rows jsonb; v_more boolean;
begin
  if p_place is not null and not exists (select 1 from partners.on_plug_shop s where s.place_id = p_place) then return null; end if;
  -- Two letters would read every shop's whole stock.
  if p_place is null and coalesce(length(v_words[1]), 0) < 5 and coalesce(length(v_number), 0) < 3 then return jsonb_build_object('rows', '[]'::jsonb, 'next', null); end if;
  if length(v_number) < 3 then v_number := null; end if;
  v_fits := partners.car_parts(p_car, p_year);
  with hit as (
    select i as item, coalesce(i.part_master_id = any (v_fits), false) as fits, lower(i.name) as name, i.id from partners.on_plug_item i
      where (p_place is null or i.place_id = p_place)
        and (v_words[1] is null or (i.words ilike v_words[1] and i.words ilike all (v_words)) or i.part_number_norm like v_number || '%')
      order by 2 desc, 3, 4 limit 200),
  page as (select partners.plug_row(h.item, v_fits) as r, row_number() over (order by h.fits desc, h.name, h.id) as n from hit h)
  select coalesce(jsonb_agg(p.r order by p.n) filter (where p.n <= v_after + 50), '[]'), coalesce(max(p.n) > v_after + 50, false) into v_rows, v_more from page p where p.n > v_after;
  return jsonb_build_object('rows', v_rows, 'next', case when v_more then v_after + 50 end);
end $$;

create function partners.plug_shop(p_place text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('place', s.place_id, 'name', s.name, 'business', s.business, 'address', s.address, 'parish', s.parish, 'lat', s.lat, 'lng', s.lng,
    'phone', s.phone, 'whatsapp', s.whatsapp, 'hours', s.hours, 'days', s.days) from partners.on_plug_shop s where s.place_id = p_place;
$$;

-- "Searched, nobody had it": the words, the car and the time, never who. Words that look like a phone or an email aren't kept.
create function partners.plug_nobody_had(p_query text, p_car uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v text := left(regexp_replace(btrim(coalesce(p_query, '')), '\s+', ' ', 'g'), 120); d text := regexp_replace(v, '\D', '', 'g');
begin
  if v = '' or v ~ '@' or v ~ '\+\s*\d' or d ~ '^1?(876|658)\d{7}' or v ~ '(^|\D)\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(\D|$)' or v ~ '^\s*\d{3}[\s.-]?\d{4}\s*$' then return; end if;
  insert into places.demand_search (query, variant_id) values (v, p_car);
end $$;

-- 5. The owner's switch, and what the store's own screens show ------------------------------------
create function partners.set_shop_plug(p_actor uuid, p_business uuid, p_shop uuid, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform partners.need_member(p_actor, p_business, 'owner');
  v := partners.claim_request(p_actor, p_key, 'set_shop_plug');
  if v is not null then return v; end if;
  perform 1 from partners.location l where l.id = p_shop and l.business_id = p_business for update;
  perform partners.need_open_location(p_business, p_shop);
  update partners.location l set on_plug = case when d ? 'on' then (d ->> 'on')::boolean else l.on_plug end,
    whatsapp = case when d ? 'whatsapp' then d ->> 'whatsapp' else l.whatsapp end where l.id = p_shop;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('shopId', p_shop));
end $$;

create or replace function partners.list_shops(p_actor uuid, p_business uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.read_role(p_actor, p_business);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'address', l.address, 'parish', l.parish, 'phone', l.phone,
      'hours', l.hours, 'lat', l.lat, 'lng', l.lng, 'status', l.status, 'plug', partners.plug_json(l),
      'items', (select count(*) from partners.stock_item i where i.location_id = l.id and i.archived_at is null)) order by l.created_at, l.id), '[]')
    from partners.location l where l.business_id = p_business);
end $$;

-- 6. Roam checks a shop's name and pin ------------------------------------------------------------
-- Parts stores already on the map within 60 metres that no other shop has.
create function partners.places_near(l partners.location) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('place', p.id, 'name', p.name, 'address', p.address, 'lat', p.lat, 'lng', p.lng, 'metres', round(x.m)) order by x.m, p.id), '[]')
  from places.place p cross join lateral (select public.st_distance(p.geog, public.st_setsrid(public.st_makepoint(l.lng, l.lat), 4326)::public.geography) as m) x
  where l.place_id is null and l.lat is not null and p.place_type = 'parts_store' and p.status in ('pending', 'learnt', 'verified', 'anomaly') and p.origin_app <> 'plug_partners'
    and public.st_dwithin(p.geog, public.st_setsrid(public.st_makepoint(l.lng, l.lat), 4326)::public.geography, 60)
    and not exists (select 1 from partners.location o where o.place_id = p.id);
$$;

-- Waiting shops of approved businesses, the longest waiting business first. For one business: also before it's approved.
create function partners.admin_shops_to_check(p_actor uuid, p_business uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.need_roam(p_actor, false);
  return (select coalesce(jsonb_agg(x.r order by x.at, x.id), '[]') from (
    select l.id, l.updated_at as at, jsonb_build_object('shopId', l.id, 'name', l.name, 'address', l.address, 'parish', l.parish, 'phone', l.phone, 'lat', l.lat, 'lng', l.lng,
      'businessId', b.id, 'business', b.name, 'seen', partners.plug_print(l), 'near', partners.places_near(l),
      'showing', (select jsonb_build_object('name', p.name, 'business', p.operator, 'lat', p.lat, 'lng', p.lng) from places.place p where p.id = l.place_id)) as r
    from partners.location l join partners.business b on b.id = l.business_id
    where l.status = 'open' and l.on_plug and l.lat is not null and (b.status = 'approved' or (b.id = p_business and b.status = 'waiting')) and (p_business is null or b.id = p_business)
      and l.plug_checked_for is distinct from partners.plug_print(l) and l.plug_refused_for is distinct from partners.plug_print(l)
    order by l.updated_at, l.id limit 100) x);
end $$;

-- ok: it's right (a new place, or the shop's own place changes). same: it's the parts store already on the map. no: with why.
create function partners.admin_check_shop(p_actor uuid, p_shop uuid, p_answer text, p_place text, p_seen text, p_reason text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; b partners.business; l partners.location; v_place text; v_why text := nullif(btrim(p_reason), '');
begin
  perform partners.need_roam(p_actor, true);
  v := partners.claim_request(p_actor, p_key, 'admin:check_shop');
  if v is not null then return v; end if;
  -- The business first, then the shop: the same order as every other change.
  select x.* into b from partners.business x where x.id = (select o.business_id from partners.location o where o.id = p_shop) for share;
  select * into l from partners.location x where x.id = p_shop for update;
  if l.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that shop.'); end if;
  if b.status <> 'approved' or l.status <> 'open' then perform partners.fail('409', 'not_open', 'This shop isn''t open for business now.'); end if;
  if l.lat is null or partners.plug_print(l) is distinct from p_seen then perform partners.fail('409', 'changed', 'The shop changed while you looked. Check it again.'); end if;
  if l.plug_checked_for = p_seen or l.plug_refused_for = p_seen then perform partners.fail('409', 'already_checked', 'Someone already checked this shop.'); end if;
  if p_answer = 'no' then
    if v_why is null then perform partners.fail('422', 'reason', 'Say why.'); end if;
    update partners.location set plug_refused_for = p_seen, plug_refused_why = v_why where id = l.id;
  else
    perform set_config('partners.place_write', 'on', true), set_config('app.reason', 'Roam Plug Partners', true);
    v_place := l.place_id;
    if p_answer = 'same' then
      if l.place_id is not null then perform partners.fail('409', 'has_place', 'This shop is on the map already.'); end if;
      select p.id into v_place from places.place p where p.id = p_place for update;
      if v_place is null or not exists (select 1 from jsonb_array_elements(partners.places_near(l)) n where n ->> 'place' = v_place) then
        perform partners.fail('409', 'place_taken', 'That place can''t be used now. Check the shop again.');
      end if;
    end if;
    if v_place is null then
      insert into places.place (place_type, name, operator, lat, lng, status, pin_state, origin_app)
        values ('parts_store', l.name, b.name, l.lat, l.lng, 'closed', 'confirmed', 'plug_partners') returning id into v_place;
    end if;
    -- pcode empties so the map works out the parish of the new pin.
    update places.place p set name = l.name, operator = b.name, brand_id = null, lat = l.lat, lng = l.lng, pcode = null, plus_code = null, pin_state = 'confirmed',
      origin_app = 'plug_partners', duplicate_of = null, verified_at = now(), verified_by = p_actor, updated_at = now() where p.id = v_place;
    update partners.location set place_id = v_place, plug_checked_for = p_seen, plug_checked_at = now(), plug_checked_by = p_actor, plug_refused_for = null, plug_refused_why = null where id = l.id;
    perform partners.sync_place(l.id);
  end if;
  insert into partners.admin_action (actor_id, action, business_id, reason) values (p_actor, case when p_answer = 'no' then 'shop_no' else 'shop_ok' end, b.id, case when p_answer = 'no' then v_why end);
  return partners.finish_request(p_actor, p_key, jsonb_build_object('shopId', l.id));
end $$;

create or replace function partners.admin_business(p_actor uuid, p_business uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  perform partners.need_roam(p_actor, false);
  select jsonb_build_object('id', b.id, 'name', b.name, 'phone', b.phone, 'parish', b.parish, 'status', b.status, 'statusReason', b.status_reason,
    'signedUpAt', b.created_at, 'approvedAt', b.approved_at, 'closedAt', b.closed_at, 'cleanup', partners.cleanup_json(b),
    'staff', (select count(*) from partners.member m where m.business_id = b.id and m.status = 'active'),
    'sections', (select coalesce(jsonb_object_agg(s.section, s.is_on), '{}') from partners.business_section s where s.business_id = b.id),
    'shops', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'address', l.address, 'parish', l.parish, 'phone', l.phone,
      'hours', l.hours, 'lat', l.lat, 'lng', l.lng, 'status', l.status, 'plug', partners.plug_json(l)) order by l.created_at, l.id), '[]') from partners.location l where l.business_id = b.id),
    'stock', partners.stock_summary(b.id)) into v from partners.business b where b.id = p_business;
  if v is null then perform partners.fail('404', 'not_found', 'We couldn''t find that business.'); end if;
  return v;
end $$;

-- 7. Only the server can call these ---------------------------------------------------------------
revoke all on function partners.plug_print(partners.location), partners.plug_json(partners.location), partners.guard_place(), partners.sync_place(uuid), partners.drop_place(text),
  partners.shop_changed(), partners.stock_days(uuid, uuid), partners.car_parts(uuid, integer), partners.plug_row(partners.on_plug_item, uuid[]), partners.plug_part(uuid),
  partners.plug_car_stock(uuid, integer), partners.plug_part_shops(uuid, uuid, integer), partners.plug_find(text, text, uuid, integer, integer), partners.plug_shop(text),
  partners.plug_nobody_had(text, uuid), partners.set_shop_plug(uuid, uuid, uuid, jsonb, text), partners.places_near(partners.location),
  partners.admin_shops_to_check(uuid, uuid), partners.admin_check_shop(uuid, uuid, text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function partners.plug_part(uuid), partners.plug_car_stock(uuid, integer), partners.plug_part_shops(uuid, uuid, integer),
  partners.plug_find(text, text, uuid, integer, integer), partners.plug_shop(text), partners.plug_nobody_had(text, uuid), partners.set_shop_plug(uuid, uuid, uuid, jsonb, text),
  partners.admin_shops_to_check(uuid, uuid), partners.admin_check_shop(uuid, uuid, text, text, text, text, text) to service_role;
notify pgrst, 'reload schema';
