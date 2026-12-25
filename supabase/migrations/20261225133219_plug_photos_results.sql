-- Roam Plug: photos customers can see once Roam has checked them, and the store's own results.
-- Plan: docs/plans/plug-store-stock.md §15, rules R22 to R40.
-- Undo: put the replaced functions back (start_photo, photos_json, get_item, take_unused_photos, drop_photos and the photo clean-up's
-- check are in 20261223030735; clean_up in 20261223022544; clean_business in 20261224204727; plug_row, plug_find, plug_shop, list_shops
-- in 20261224230122), then drop the new functions, tables and columns.

-- 1. Roam's answer on a photo ---------------------------------------------------------------------
-- One answer for one photo, for good, wherever it's used. Empty: waiting.
alter table partners.photo
  add column plug_answer text check (plug_answer in ('yes', 'no')),
  add column plug_why text check (length(plug_why) <= 200),
  add column plug_answered_at timestamptz,
  add column plug_answered_by uuid,
  add constraint photo_no_has_why check ((plug_answer is not distinct from 'no') = (plug_why is not null)),
  add constraint photo_answer_has_time check ((plug_answer is null) = (plug_answered_at is null));
create index photo_plug_waiting_idx on partners.photo (created_at, id) where plug_answer is null and stored_at is not null;
create index photo_plug_answered_idx on partners.photo (business_id, plug_answer, plug_answered_at desc, id) where plug_answer is not null;

-- The shop's front. One a shop; the picture is a row of partners.photo like any other.
create table partners.shop_photo (
  location_id uuid primary key references partners.location (id),
  photo_id uuid not null,
  business_id uuid not null,
  foreign key (photo_id, business_id) references partners.photo (id, business_id)
);
create index shop_photo_photo_idx on partners.shop_photo (photo_id);

-- What people did, as totals. Never who, which phone or where from.
create table partners.plug_week (
  location_id uuid not null references partners.location (id),
  business_id uuid not null references partners.business (id),
  week date not null check (extract(isodow from week) = 1), -- its Monday, in Jamaica
  kind text not null check (kind in ('look', 'call', 'whatsapp', 'directions')),
  count integer not null check (count > 0),
  primary key (location_id, week, kind)
);
create index plug_week_business_idx on partners.plug_week (business_id);
create index plug_week_age_idx on partners.plug_week (week);
alter table partners.shop_photo enable row level security;
alter table partners.plug_week enable row level security;
revoke all on partners.shop_photo, partners.plug_week from public, anon, authenticated, service_role;

alter table places.demand_search add column part_id uuid references public.part_master (id) on delete set null; -- empty: typed words
create index demand_search_age_idx on places.demand_search (created_at);
create index demand_search_part_idx on places.demand_search (part_id) where part_id is not null;

alter table partners.admin_action drop constraint admin_action_action_check,
  add constraint admin_action_action_check check (action in ('approve', 'suspend', 'reopen', 'link', 'shop_ok', 'shop_no', 'photo_ok', 'photo_no')),
  drop constraint admin_action_has_reason,
  add constraint admin_action_has_reason check (action not in ('suspend', 'reopen', 'shop_no', 'photo_no') or nullif(btrim(reason), '') is not null);

-- 2. Adding a photo: the first step, now shared by parts and shop fronts --------------------------
-- p_item: the part it's for, or empty for a shop front. Answers with the photo; stored_at is set when this tap already worked.
create function partners.claim_photo(p_actor uuid, p_business uuid, p_item uuid, p jsonb, p_key text) returns partners.photo language plpgsql set search_path = '' as $$
declare o partners.photo; v_id uuid := gen_random_uuid(); v_key text := split_part(p_key, '|', 1); v_folder text := 'partner-parts/' || p_business || '/';
begin
  if p_key is null or length(v_key) not between 8 and 100 then perform partners.fail('422', 'request_key', 'Something went wrong. Close this and try again.'); end if;
  select * into o from partners.photo x where x.created_by = p_actor and x.request_key = v_key;
  if o.id is not null then
    if o.business_id <> p_business or o.request_print <> split_part(p_key, '|', 2) then perform partners.fail('409', 'request_key_reused', 'Something went wrong. Close this and try again.'); end if;
    if o.stored_at is not null then return o; end if;
  end if;
  if p_item is not null then perform partners.need_photo_room(p_item); end if;
  if o.id is null then
    insert into partners.photo (id, business_id, big_key, small_key, width, height, bytes, request_key, request_print, created_by)
      values (v_id, p_business, v_folder || v_id || '.' || (p ->> 'big'), v_folder || v_id || '-s.' || (p ->> 'small'), (p ->> 'width')::integer, (p ->> 'height')::integer, (p ->> 'bytes')::integer,
        v_key, split_part(p_key, '|', 2), p_actor) returning * into o;
  else
    update partners.photo set created_at = now() where id = o.id; -- the clean-up leaves it alone while it's being tried again
  end if;
  return o;
end $$;
create or replace function partners.start_photo(p_actor uuid, p_business uuid, p_item uuid, p jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare i partners.stock_item; o partners.photo;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  i := partners.lock_photo_item(p_business, p_item);
  o := partners.claim_photo(p_actor, p_business, i.id, p, p_key);
  if o.stored_at is not null then return jsonb_build_object('done', true, 'photos', partners.photos_json(i.id)); end if;
  return jsonb_build_object('done', false, 'photoId', o.id, 'big', o.big_key, 'small', o.small_key);
end $$;

-- 3. The shop's front photo -----------------------------------------------------------------------
create function partners.photo_json(p partners.photo) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'key', p.big_key, 'small', p.small_key, 'width', p.width, 'height', p.height, 'plug', coalesce(p.plug_answer, 'waiting'), 'why', p.plug_why);
$$;
create or replace function partners.photos_json(p_item uuid) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(partners.photo_json(p) order by ip.place), '[]')
    from partners.item_photo ip join partners.photo p on p.id = ip.photo_id where ip.stock_item_id = p_item;
$$;
create function partners.shop_photo_json(p_shop uuid) returns jsonb language sql stable set search_path = '' as $$
  select partners.photo_json(p) from partners.shop_photo s join partners.photo p on p.id = s.photo_id where s.location_id = p_shop;
$$;
create function partners.lock_shop(p_business uuid, p_shop uuid) returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from partners.location l where l.id = p_shop and l.business_id = p_business for update;
  perform partners.need_open_location(p_business, p_shop);
end $$;
create function partners.start_shop_photo(p_actor uuid, p_business uuid, p_shop uuid, p jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare o partners.photo;
begin
  perform partners.need_member(p_actor, p_business, 'owner');
  perform partners.lock_shop(p_business, p_shop);
  o := partners.claim_photo(p_actor, p_business, null, p, p_key);
  if o.stored_at is not null then return jsonb_build_object('done', true, 'photo', partners.shop_photo_json(p_shop)); end if;
  return jsonb_build_object('done', false, 'photoId', o.id, 'big', o.big_key, 'small', o.small_key);
end $$;
-- Both files are in: it replaces the old one at once. The old picture goes with the night clean-up.
create function partners.finish_shop_photo(p_actor uuid, p_business uuid, p_shop uuid, p_photo uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare o partners.photo;
begin
  perform partners.need_member(p_actor, p_business, 'owner');
  perform partners.lock_shop(p_business, p_shop);
  select * into o from partners.photo x where x.id = p_photo and x.business_id = p_business and x.created_by = p_actor for update;
  if o.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that photo.'); end if;
  if o.stored_at is null then
    insert into partners.shop_photo (location_id, photo_id, business_id) values (p_shop, o.id, p_business) on conflict (location_id) do update set photo_id = excluded.photo_id;
    update partners.photo set stored_at = now() where id = o.id;
  end if;
  return jsonb_build_object('photo', partners.shop_photo_json(p_shop));
end $$;
create function partners.delete_shop_photo(p_actor uuid, p_business uuid, p_shop uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform partners.need_member(p_actor, p_business, 'owner');
  v := partners.claim_request(p_actor, p_key, 'delete_shop_photo');
  if v is not null then return v; end if;
  perform partners.lock_shop(p_business, p_shop);
  delete from partners.shop_photo s where s.location_id = p_shop;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('photo', null));
end $$;

-- Counter staff see the photos, not what Roam said about them.
create or replace function partners.get_item(p_actor uuid, p_business uuid, p_item uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_role text; i partners.stock_item;
begin
  v_role := partners.read_role(p_actor, p_business);
  select * into i from partners.stock_item x where x.id = p_item and x.business_id = p_business;
  if i.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that part.'); end if;
  return partners.item_json(i, v_role <> 'staff') || jsonb_build_object('photos', case when v_role <> 'staff' then partners.photos_json(i.id)
      else (select coalesce(jsonb_agg(p - 'plug' - 'why' order by n), '[]') from jsonb_array_elements(partners.photos_json(i.id)) with ordinality x (p, n)) end, 'part', (
    select jsonb_build_object('id', p.id, 'name', p.name, 'manufacturer', p.manufacturer, 'partNumber', p.oem_part_number)
    from public.part_master p where p.id = i.part_master_id))
    || case when v_role <> 'staff' and i.part_master_id is null then jsonb_build_object('ask', partners.asks_json(p_business, i.id) -> 0) else '{}' end;
end $$;
create or replace function partners.list_shops(p_actor uuid, p_business uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_role text := partners.read_role(p_actor, p_business);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'address', l.address, 'parish', l.parish, 'phone', l.phone,
      'hours', l.hours, 'lat', l.lat, 'lng', l.lng, 'status', l.status, 'plug', partners.plug_json(l),
      'front', case when v_role <> 'staff' then partners.shop_photo_json(l.id) end,
      'items', (select count(*) from partners.stock_item i where i.location_id = l.id and i.archived_at is null)) order by l.created_at, l.id), '[]')
    from partners.location l where l.business_id = p_business);
end $$;

-- 4. The night clean-up ---------------------------------------------------------------------------
create function partners.photo_used(p_photo uuid) returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from partners.item_photo ip where ip.photo_id = p_photo) or exists (select 1 from partners.shop_photo s where s.photo_id = p_photo);
$$;
create or replace function partners.take_unused_photos(p_max integer) returns jsonb language sql security definer set search_path = '' as $$
  with t as (
    select p.id from partners.photo p where p.created_at < now() - interval '24 hours' and (p.clean_tried_at is null or p.clean_tried_at < now() - interval '12 hours')
      and not partners.photo_used(p.id) order by p.clean_tried_at nulls first, p.created_at limit p_max for update skip locked),
  u as (update partners.photo p set clean_tried_at = now() from t where p.id = t.id returning p.id, p.big_key, p.small_key)
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'keys', jsonb_build_array(u.big_key, u.small_key))), '[]') from u;
$$;
create or replace function partners.drop_photos(p_ids uuid[]) returns integer language sql security definer set search_path = '' as $$
  with d as (delete from partners.photo p where p.id = any (p_ids) and not partners.photo_used(p.id) returning 1) select count(*)::integer from d;
$$;
create or replace function private.invoke_partners_photo_clean_up() returns bigint
language plpgsql security definer set search_path to 'public', 'extensions', 'net', 'private' as $$
declare secret text; req_id bigint;
begin
  if not exists (select 1 from partners.photo p where p.created_at < now() - interval '24 hours' and not partners.photo_used(p.id)) then return null; end if;
  select value into secret from private.fleet_ops_secrets where name = 'fleet_cron_secret';
  if secret is null or length(secret) < 8 then raise exception 'fleet_cron_secret missing'; end if;
  select net.http_post(
    url := 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1/partners/jobs/photo-clean-up',
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Fleet-Cron-Secret', secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  ) into req_id;
  return req_id;
end $$;

create or replace function partners.clean_up() returns void language sql security definer set search_path = '' as $$
  delete from partners.request_log where created_at < now() - interval '7 days';
  -- "10 a week from one connection" (partners.plug_count) needs its week. Everything else goes after 2 days.
  delete from partners.rate_count where window_start < now() - interval '2 days' and (key not like 'plug-week:%' or window_start < now() - interval '8 days');
  delete from partners.morning_email where created_at < now() - interval '30 days';
  -- Files that were checked but never loaded.
  delete from partners.upload_row r using partners.upload_batch b
    where b.id = r.batch_id and b.status in ('receiving', 'checked') and b.updated_at < now() - interval '7 days';
  update partners.upload_batch set status = 'failed' where status in ('receiving', 'checked') and updated_at < now() - interval '7 days';
  -- The numbers of a count that was thrown away.
  delete from partners.stock_count_line l using partners.stock_count c where c.id = l.count_id and c.status = 'thrown_away' and c.ended_at < now() - interval '30 days';
  -- A customer's name and phone go once their hold is over; what was held stays 90 days.
  update partners.hold h set status = 'ran_out', customer_name = null, customer_phone = null, ended_at = now()
    where h.status = 'held' and (h.until < now() - interval '24 hours' or exists (select 1 from partners.business b where b.id = h.business_id and b.status = 'closed'));
  delete from partners.hold where status <> 'held' and ended_at < now() - interval '90 days';
  -- What Roam Plug brought, and what nobody had: 12 months.
  delete from partners.plug_week where week < (now() - interval '12 months')::date;
  delete from places.demand_search where created_at < now() - interval '12 months';
$$;

create or replace function partners.clean_business(p_business uuid, p_max integer) returns integer language plpgsql security definer set search_path = '' as $$
declare v_left integer := p_max; n integer; r record; v_requests uuid[];
begin
  -- What it asked Roam for. A number nobody else asks for goes too.
  with q as (delete from partners.part_request q where q.stock_item_id in (select x.stock_item_id from partners.part_request x where x.business_id = p_business order by x.stock_item_id limit v_left) returning q.request_id)
  select array_agg(distinct q.request_id), count(*) into v_requests, n from q;
  v_left := v_left - n;
  perform partners.drop_lonely_request(x) from unnest(v_requests) x;
  -- Table, its own key, what goes first. Moves point back at older moves, and price changes at older ones: newest first.
  for r in select * from (values
      (1, 'cleanup_notice', 'id', 'id'), (2, 'morning_email', 'id', 'id'), (3, 'hold', 'id', 'id'),
      (4, 'item_photo', '(stock_item_id, photo_id)', 'stock_item_id'), -- the photos' files and rows go with the photo clean-up
      (5, 'stock_count_line', '(count_id, stock_item_id)', 'count_id'), (6, 'price_log', 'id', 'id'), (7, 'stock_move', 'id', 'seq desc'),
      (8, 'late_sale', 'id', 'id'), (9, 'sale', 'id', 'id'), (10, 'price_change', 'id', 'created_at desc, id desc'), (11, 'stock_count', 'id', 'id'),
      (12, 'upload_row', '', ''), (13, 'upload_batch', 'id', 'id'), (14, 'stock_item', 'id', 'id'), (15, 'supplier', 'id', 'id'),
      (16, 'invite', 'id', 'id'), (17, 'member', 'id', 'id'), (18, 'business_section', '(business_id, section)', 'section'),
      (19, 'shop_photo', 'location_id', 'location_id'), (20, 'plug_week', '(location_id, week, kind)', 'week'), (21, 'location', 'id', 'id')
    ) t(step, tbl, k, o) order by step loop
    exit when v_left <= 0;
    if r.tbl = 'upload_row' then
      delete from partners.upload_row d where (d.batch_id, d.row_no) in (select x.batch_id, x.row_no from partners.upload_row x join partners.upload_batch b on b.id = x.batch_id where b.business_id = p_business limit v_left);
    else
      -- Roam's actions keep their dates; the part they were about goes.
      if r.tbl = 'stock_item' then
        update partners.admin_action a set stock_item_id = null, reason = case when a.reason is not null then 'Removed' end
          where a.business_id = p_business and (a.stock_item_id is not null or a.reason <> 'Removed');
      end if;
      execute format('delete from partners.%I where %s in (select %s from partners.%I where business_id = $1 order by %s limit $2)', r.tbl, r.k, trim(both '()' from r.k), r.tbl, r.o) using p_business, v_left;
    end if;
    get diagnostics n = row_count;
    v_left := v_left - n;
  end loop;
  return p_max - v_left;
end $$;

-- 5. What customers see ---------------------------------------------------------------------------
-- The part's first checked photo, small. Only for rows already picked: it reads the photos of one part.
create function partners.plug_photo(p_item uuid) returns text language sql stable set search_path = '' as $$
  select p.small_key from partners.item_photo ip join partners.photo p on p.id = ip.photo_id where ip.stock_item_id = p_item and p.plug_answer = 'yes' order by ip.place limit 1;
$$;
create or replace function partners.plug_row(i partners.on_plug_item, p_fits uuid[]) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', i.id, 'partId', i.part_master_id, 'name', i.name, 'brand', i.brand, 'number', i.part_number, 'condition', i.condition,
    'type', i.part_type, 'price', i.price_jmd, 'fits', case when i.part_master_id = any (p_fits) then true end, 'photo', partners.plug_photo(i.id), 'shop', i.shop);
$$;
-- As before, but only the rows being sent are put together (it was all 200 found).
create or replace function partners.plug_find(p_place text, p_query text, p_car uuid, p_year integer, p_after integer) returns jsonb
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
  numbered as (select h.item, row_number() over (order by h.fits desc, h.name, h.id) as n from hit h),
  page as materialized (select * from numbered where n > v_after and n <= v_after + 51)
  select (select coalesce(jsonb_agg(partners.plug_row(p.item, v_fits) order by p.n), '[]') from page p where p.n <= v_after + 50), exists (select 1 from page p where p.n > v_after + 50) into v_rows, v_more;
  return jsonb_build_object('rows', v_rows, 'next', case when v_more then v_after + 50 end);
end $$;
create or replace function partners.plug_shop(p_place text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('place', s.place_id, 'name', s.name, 'business', s.business, 'address', s.address, 'parish', s.parish, 'lat', s.lat, 'lng', s.lng,
    'phone', s.phone, 'whatsapp', s.whatsapp, 'hours', s.hours, 'days', s.days,
    'photo', (select jsonb_build_object('big', p.big_key, 'small', p.small_key, 'width', p.width, 'height', p.height)
      from partners.shop_photo f join partners.photo p on p.id = f.photo_id where f.location_id = s.shop_id and p.plug_answer = 'yes')) from partners.on_plug_shop s where s.place_id = p_place;
$$;
-- The checked photos of one part that shows, in that shop. Null when it isn't showing.
create function partners.plug_item_photos(p_place text, p_item uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select (select coalesce(jsonb_agg(jsonb_build_object('big', p.big_key, 'small', p.small_key, 'width', p.width, 'height', p.height) order by ip.place), '[]')
    from partners.item_photo ip join partners.photo p on p.id = ip.photo_id where ip.stock_item_id = i.id and p.plug_answer = 'yes')
  from partners.on_plug_item i where i.id = p_item and i.place_id = p_place;
$$;

-- 6. Counting -------------------------------------------------------------------------------------
create function partners.plug_monday(p_at timestamptz) returns date language sql immutable set search_path = '' as $$
  select date_trunc('week', p_at at time zone 'America/Jamaica')::date;
$$;
-- One more this week. p_who is scrambled together with the shop and the kind before it gets here, so what's kept can't
-- say that one connection looked at two shops. The 11th from one connection isn't counted, and nobody is told.
create function partners.plug_count(p_place text, p_kind text, p_who text) returns void language plpgsql security definer set search_path = '' as $$
declare l partners.location; v_week date := partners.plug_monday(now()); v_n integer;
begin
  if p_kind not in ('look', 'call', 'whatsapp', 'directions') then return; end if;
  select x.* into l from partners.location x join partners.business b on b.id = x.business_id and b.status = 'approved' join places.place p on p.id = x.place_id and p.status = 'verified'
    where x.place_id = p_place and x.on_plug and x.status = 'open';
  if l.id is null then return; end if;
  insert into partners.rate_count as c (key, window_start, count) values ('plug-week:' || p_who, v_week::timestamp at time zone 'America/Jamaica', 1)
    on conflict (key, window_start) do update set count = c.count + 1 returning count into v_n;
  if v_n > 10 then return; end if;
  insert into partners.plug_week as w (location_id, business_id, week, kind, count) values (l.id, l.business_id, v_week, p_kind, 1)
    on conflict (location_id, week, kind) do update set count = w.count + 1;
end $$;
-- A part's page that no shop had. The words version is partners.plug_nobody_had.
create function partners.plug_nobody_had_part(p_part uuid, p_car uuid) returns void language sql security definer set search_path = '' as $$
  insert into places.demand_search (query, variant_id, part_id)
    select left(p.name, 120), (select v.id from public.vehicle_catalog v where v.id = p_car), p.id from public.part_master p where p.id = p_part and p.catalog_decision = 'confirmed';
$$;

-- 7. Which searches a store may read --------------------------------------------------------------
-- One word, the way it's compared. The last s goes from words only: in a part number it's part of the number.
create function partners.word_key(p text) returns text language sql immutable set search_path = '' as $$
  select case when length(x.w) > 3 and x.w !~ '\d' and x.w like '%s' and x.w not like '%ss' then left(x.w, -1) else x.w end
  from (select regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]', '', 'g') as w) x;
$$;
-- Looks like a part number, and not like a phone, a tax number, a number plate, a car's own number, or a name with digits after it.
create function partners.number_like(p text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(length(x.n) between 5 and 16 and x.n ~ '\d' and x.n !~ '^\d{4}[A-Z]{2}$' and x.n !~ '^[A-Z]{4}'
    and not (x.n ~ '^\d+$' and (length(x.n) in (7, 9) or length(x.n) >= 11 or (length(x.n) = 10 and x.n ~ '^[2-9]' and p !~ '^\d{5}-\d{5}$'))), false)
  from (select partners.number_norm(p) as n) x;
$$;
-- Of these searches, the ones made only of words Roam's catalogue knows, or part numbers. People type names, addresses and
-- worse into a search box: those are left out. key: the same want written differently has the same key. A year is dropped.
create function partners.known_words(p_queries text[]) returns table (query text, key text, shown text, words text[]) language sql stable set search_path = '' as $$
  with src as (
    select m.name as t from public.part_master m where m.catalog_decision = 'confirmed'
    union select m.manufacturer from public.part_master m where m.catalog_decision = 'confirmed'
    union select unnest(array[c.name, c.plain_name, c.trade_term]) from public.maintenance_service_categories c where c.is_part and c.status = 'active'
    union select s.term from public.part_term_synonym s
    union select a.brand from public.brand_alias a
    union select v.make from public.vehicle_catalog v union select v.model from public.vehicle_catalog v),
  known as (select distinct partners.word_key(w) as k from src cross join lateral (
      select regexp_split_to_table(src.t, '\s+') as w union all select regexp_split_to_table(src.t, '[^A-Za-z0-9]+')) x),
  part as materialized (
    select q.query, w.n, w.w from (select distinct unnest(p_queries) as query) q cross join lateral regexp_split_to_table(btrim(q.query), '\s+') with ordinality w (w, n)
    where q.query ~ '^[A-Za-z0-9 ./&()-]+$'),
  -- Each different word is looked at once.
  word as materialized (select x.w, partners.word_key(x.w) as k from (select distinct p.w from part p) x),
  told as (
    select p.query, p.n, p.w, w.k, w.is_number, w.w ~ '^(19|20)\d\d$' or w.k = '' as skip, w.k in ('for', 'and', 'the', 'a', 'of', 'with', 'in', 'on', 'to') as small, w.is_known, w.our_number
    from part p join (select word.w, word.k, word.k in (select known.k from known) as is_known, word.k ~ '\d' and partners.number_like(word.w) as is_number,
      word.k ~ '\d' and exists (select 1 from public.part_master m where m.catalog_decision = 'confirmed' and m.oem_part_number_norm = partners.number_norm(word.w)) as our_number from word) w on w.w = p.w)
  select t.query, string_agg(t.k, '' order by t.n) filter (where not t.skip and not t.small),
    string_agg(case when t.is_number or t.our_number then upper(t.w) else t.w end, ' ' order by t.n) filter (where not t.skip),
    array_agg(t.k order by t.n) filter (where not t.skip and not t.small)
  from told t group by t.query
  having bool_and(t.skip or t.small or t.is_known or t.is_number or t.our_number) and bool_or(not t.skip and not t.small and length(t.k) > 2);
$$;

-- 8. The store's own results ----------------------------------------------------------------------
create function partners.plug_results(p_actor uuid, p_business uuid, p_shop uuid, p_last boolean) returns jsonb language plpgsql stable security definer set search_path = '' as $$
-- "have": is it on this store's own shelves now. The longest word goes first, so the index on names is used.
declare l partners.location; v_week date := partners.plug_monday(now()) - case when p_last then 7 else 0 end; v_wanted jsonb;
begin
  perform partners.need_reports(p_actor, p_business);
  select * into l from partners.location x where x.id = p_shop and x.business_id = p_business;
  if l.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that shop.'); end if;
  with d as materialized (
    select s.query, s.part_id, v.make, v.model, count(*) as c from places.demand_search s left join public.vehicle_catalog v on v.id = s.variant_id
      where s.created_at > now() - interval '30 days' group by 1, 2, 3, 4),
  w as materialized (select * from partners.known_words(array(select d.query from d where d.part_id is null group by d.query order by sum(d.c) desc, d.query limit 5000))),
  want as (
    select 'part:' || d.part_id as k, d.part_id, m.name as shown, m.oem_part_number as number, m.manufacturer as maker, null::text[] as words, d.make, d.model, d.c
      from d join public.part_master m on m.id = d.part_id and m.catalog_decision = 'confirmed'
    union all
    select w.key, null, w.shown, null, null, w.words, d.make, d.model, d.c from d join w on w.query = d.query where d.part_id is null),
  top as (
    select want.k, want.part_id, (array_agg(want.shown order by want.c desc, length(want.shown) desc, want.shown collate "C" desc))[1] as shown, max(want.number) as number, max(want.maker) as maker, max(want.words) as words, want.make, want.model, sum(want.c) as c
      from want group by want.k, want.part_id, want.make, want.model order by sum(want.c) desc, 3, want.k, want.make, want.model limit 50)
  select coalesce(jsonb_agg(jsonb_build_object('key', concat_ws('|', t.k, t.make, t.model), 'name', upper(left(t.shown, 1)) || substr(t.shown, 2), 'number', t.number, 'maker', t.maker, 'make', t.make, 'model', t.model, 'count', t.c,
      'have', exists (select 1 from partners.stock_item i where i.business_id = p_business and i.archived_at is null and i.on_hand > 0
        and i.part_master_id = t.part_id)
      or exists (select 1 from partners.stock_item i where i.business_id = p_business and i.archived_at is null and i.on_hand > 0 and i.part_number_norm = upper(t.k))
      or exists (select 1 from partners.stock_item i where i.business_id = p_business and i.archived_at is null and i.on_hand > 0 and i.part_number_norm = any (t.numbers)
        and concat_ws(' ', i.name, i.brand, i.part_number_norm) ilike all (t.likes))
      or exists (select 1 from partners.stock_item i where i.business_id = p_business and i.archived_at is null and i.on_hand > 0
        and (i.name || ' ' || coalesce(i.brand, '')) ilike t.longest and (i.name || ' ' || coalesce(i.brand, '')) ilike all (t.likes))) order by t.c desc, t.shown, t.k, t.make, t.model), '[]')
    into v_wanted from (select top.*, (select '%' || x || '%' from unnest(top.words) x order by length(x) desc limit 1) as longest, array(select '%' || x || '%' from unnest(top.words) x) as likes,
      array(select upper(x) from unnest(top.words) x where x ~ '\d') as numbers from top) t;
  return jsonb_build_object('shopId', l.id, 'plug', partners.plug_json(l), 'place', case when partners.plug_json(l) ->> 'state' = 'showing' and l.status = 'open' then l.place_id end, 'open', l.status = 'open', 'from', v_week, 'to', v_week + 6,
    'counts', (select jsonb_build_object('look', coalesce(max(w.count) filter (where w.kind = 'look'), 0), 'call', coalesce(max(w.count) filter (where w.kind = 'call'), 0),
      'whatsapp', coalesce(max(w.count) filter (where w.kind = 'whatsapp'), 0), 'directions', coalesce(max(w.count) filter (where w.kind = 'directions'), 0)) from partners.plug_week w where w.location_id = l.id and w.week = v_week),
    'waiting', (select count(*) from (select ip.photo_id from partners.item_photo ip join partners.stock_item i on i.id = ip.stock_item_id and i.location_id = l.id and i.archived_at is null
      union select s.photo_id from partners.shop_photo s where s.location_id = l.id) x join partners.photo p on p.id = x.photo_id and p.plug_answer is null and p.stored_at is not null),
    'refused', (select coalesce(jsonb_agg(jsonb_build_object('photoId', x.id, 'small', x.small_key, 'why', x.plug_why, 'itemId', x.item, 'name', x.name) order by x.plug_answered_at desc, x.id), '[]') from (
      select p.*, r.item, r.name from (select ip.photo_id, i.id as item, i.name from partners.item_photo ip join partners.stock_item i on i.id = ip.stock_item_id and i.location_id = l.id and i.archived_at is null
        union all select s.photo_id, null, null from partners.shop_photo s where s.location_id = l.id) r join partners.photo p on p.id = r.photo_id and p.plug_answer = 'no'
      order by p.plug_answered_at desc, p.id limit 100) x),
    'wanted', v_wanted);
end $$;

-- 9. Roam checks photos ---------------------------------------------------------------------------
-- What a photo is of. could_show: the business is approved, the shop open and switched on, the part not archived.
create function partners.photo_about(p_photo uuid) returns table (could_show boolean, item_id uuid, name text, brand text, number text, condition text, shop text, business text) language sql stable set search_path = '' as $$
  select b.status = 'approved' and l.status = 'open' and l.on_plug and x.live, x.item_id, x.name, x.brand, x.number, x.condition, l.name, b.name from (
    select i.location_id, i.archived_at is null as live, i.id as item_id, i.name, i.brand, i.part_number as number, i.condition from partners.item_photo ip join partners.stock_item i on i.id = ip.stock_item_id where ip.photo_id = p_photo
    union all select s.location_id, true, null, null, null, null, null from partners.shop_photo s where s.photo_id = p_photo) x
  join partners.location l on l.id = x.location_id join partners.business b on b.id = l.business_id
  order by 1 desc, l.created_at, l.id limit 1;
$$;
-- 24 at a time. p_answer empty: what waits, oldest first. yes or no, with a business: what was answered there, newest first.
create function partners.admin_photos_to_check(p_actor uuid, p_business uuid, p_answer text, p_after integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_after integer := least(greatest(coalesce(p_after, 0), 0), 100000);
begin
  perform partners.need_roam(p_actor, false);
  if p_answer is null then
    return jsonb_build_object('waiting', (select count(*) from (select 1 from partners.photo p cross join lateral partners.photo_about(p.id) a
        where p.plug_answer is null and p.stored_at is not null and a.could_show and (p_business is null or p.business_id = p_business) limit 1000) x),
      'photos', (select coalesce(jsonb_agg(x.r order by x.created_at, x.id), '[]') from (
        select p.created_at, p.id, partners.photo_json(p) || jsonb_build_object('businessId', p.business_id) || to_jsonb(a) - 'could_show' as r from partners.photo p cross join lateral partners.photo_about(p.id) a
          where p.plug_answer is null and p.stored_at is not null and a.could_show and (p_business is null or p.business_id = p_business) order by p.created_at, p.id limit 24) x), 'next', null);
  end if;
  return (with page as (
      select p, a from partners.photo p cross join lateral partners.photo_about(p.id) a where p.business_id = p_business and p.plug_answer = p_answer order by p.plug_answered_at desc, p.id limit 25 offset v_after),
    r as (select partners.photo_json(page.p) || jsonb_build_object('businessId', p_business) || to_jsonb(page.a) - 'could_show' as r, v_after + row_number() over (order by (page.p).plug_answered_at desc, (page.p).id) as n from page)
    select jsonb_build_object('photos', coalesce(jsonb_agg(r.r order by r.n) filter (where r.n <= v_after + 24), '[]'), 'next', case when max(r.n) > v_after + 24 then v_after + 24 end) from r);
end $$;
-- answers: [{ id, yes, why, was }]. was: the answer the person saw (empty when it was waiting). Someone else's answer stays.
create function partners.admin_check_photos(p_actor uuid, p_answers jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; r record; o partners.photo; v_saved integer := 0; v_gone integer := 0; v_already integer := 0; v_item uuid;
begin
  perform partners.need_roam(p_actor, true);
  v := partners.claim_request(p_actor, p_key, 'admin:check_photos');
  if v is not null then return v; end if;
  for r in select x.id, x.yes, nullif(btrim(x.why), '') as why, x.was from jsonb_to_recordset(p_answers) x (id uuid, yes boolean, why text, was text) order by x.id loop
    if not r.yes and r.why is null then perform partners.fail('422', 'reason', 'Say why.'); end if;
    select * into o from partners.photo p where p.id = r.id for update;
    if o.id is null or o.stored_at is null or not partners.photo_used(o.id) then v_gone := v_gone + 1; continue; end if;
    if o.plug_answer is distinct from r.was then v_already := v_already + 1; continue; end if;
    update partners.photo set plug_answer = case when r.yes then 'yes' else 'no' end, plug_why = case when not r.yes then r.why end, plug_answered_at = now(), plug_answered_by = p_actor where id = o.id;
    select a.item_id into v_item from partners.photo_about(o.id) a;
    insert into partners.admin_action (actor_id, action, business_id, stock_item_id, reason) values (p_actor, case when r.yes then 'photo_ok' else 'photo_no' end, o.business_id, v_item, case when not r.yes then r.why end);
    v_saved := v_saved + 1;
  end loop;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('saved', v_saved, 'gone', v_gone, 'already', v_already));
end $$;

-- 10. Only the server can call these --------------------------------------------------------------
revoke all on function partners.claim_photo(uuid, uuid, uuid, jsonb, text), partners.photo_json(partners.photo), partners.shop_photo_json(uuid), partners.lock_shop(uuid, uuid),
  partners.start_shop_photo(uuid, uuid, uuid, jsonb, text), partners.finish_shop_photo(uuid, uuid, uuid, uuid), partners.delete_shop_photo(uuid, uuid, uuid, text), partners.photo_used(uuid),
  partners.plug_photo(uuid), partners.plug_item_photos(text, uuid), partners.plug_monday(timestamptz), partners.plug_count(text, text, text), partners.plug_nobody_had_part(uuid, uuid),
  partners.word_key(text), partners.number_like(text), partners.known_words(text[]), partners.plug_results(uuid, uuid, uuid, boolean), partners.photo_about(uuid),
  partners.admin_photos_to_check(uuid, uuid, text, integer), partners.admin_check_photos(uuid, jsonb, text)
  from public, anon, authenticated, service_role;
grant execute on function partners.start_shop_photo(uuid, uuid, uuid, jsonb, text), partners.finish_shop_photo(uuid, uuid, uuid, uuid), partners.delete_shop_photo(uuid, uuid, uuid, text),
  partners.plug_item_photos(text, uuid), partners.plug_count(text, text, text), partners.plug_nobody_had_part(uuid, uuid), partners.plug_results(uuid, uuid, uuid, boolean),
  partners.admin_photos_to_check(uuid, uuid, text, integer), partners.admin_check_photos(uuid, jsonb, text) to service_role;
notify pgrst, 'reload schema';
