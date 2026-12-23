-- Roam Plug Partners: photos of parts.
-- Plan: docs/plans/plug-partners-auto-parts.md §16.16, rules P1-68 to P1-78.
-- Everything new is extra, so the live app and server keep working until theirs are out.
-- Undo: put the replaced functions back (their earlier text is in 20261223022544 (item_json, count_parts, list_holds, transfer),
-- 20261223014354 (list_stock, price_parts) and 20261222155044 (get_item)), unschedule 'partners-photo-clean-up', then drop
-- the new functions and partners.item_photo, partners.photo. The stored files are under partner-parts/ in the public storage.

-- 1. The photos -----------------------------------------------------------------------------------
-- One stored picture in two sizes. Names only, never an address. A photo no part uses is deleted by the night clean-up.
create table partners.photo (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references partners.business (id),
  big_key text not null check (big_key ~ '^partner-parts/[0-9a-f-]{36}/[0-9a-f-]{36}\.(webp|jpg|png)$'),
  small_key text not null check (small_key ~ '^partner-parts/[0-9a-f-]{36}/[0-9a-f-]{36}-s\.(webp|jpg|png)$'),
  width integer not null check (width between 1 and 1600),
  height integer not null check (height between 1 and 1600),
  bytes integer not null check (bytes between 1 and 1572864),
  -- The tap that sent it, so a repeat finds the same photo.
  request_key text not null,
  request_print text not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  stored_at timestamptz, -- empty until both files are in
  clean_tried_at timestamptz,
  unique (id, business_id),
  unique (created_by, request_key)
);
create index photo_business_idx on partners.photo (business_id);
-- Which part shows which photos. One photo can be on the same part in two shops.
create table partners.item_photo (
  stock_item_id uuid not null references partners.stock_item (id),
  photo_id uuid not null,
  business_id uuid not null,
  place smallint not null check (place between 1 and 4),
  primary key (stock_item_id, photo_id),
  unique (stock_item_id, place) deferrable initially deferred,
  foreign key (photo_id, business_id) references partners.photo (id, business_id)
);
create index item_photo_photo_idx on partners.item_photo (photo_id);
alter table partners.photo enable row level security;
alter table partners.item_photo enable row level security;
revoke all on partners.photo, partners.item_photo from public, anon, authenticated, service_role;

-- 2. Reading --------------------------------------------------------------------------------------
-- Roam's own ready picture of a catalogue part. The only thing Partners reads from that table.
create function partners.catalogue_picture(p_part uuid) returns text language sql stable set search_path = '' as $$
  select pp.r2_key from public.part_master pm join public.part_picture pp on pp.interchange_group_id = pm.interchange_group_id
    where pm.id = p_part and pp.status = 'ready';
$$;
-- The picture for lists: the shop's main photo, else Roam's, marked as an example.
create function partners.item_picture(p_item uuid, p_part uuid) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('key', p.small_key, 'example', false) from partners.item_photo ip join partners.photo p on p.id = ip.photo_id
      where ip.stock_item_id = p_item order by ip.place limit 1),
    (select jsonb_build_object('key', c.key, 'example', true) from (select partners.catalogue_picture(p_part) as key) c where c.key is not null));
$$;
create function partners.photos_json(p_item uuid) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'key', p.big_key, 'small', p.small_key, 'width', p.width, 'height', p.height) order by ip.place), '[]')
    from partners.item_photo ip join partners.photo p on p.id = ip.photo_id where ip.stock_item_id = p_item;
$$;

-- 3. Adding, in two steps: the files are stored in between ----------------------------------------
-- The part, locked. Its shop must be open and the part not archived, as with its other details.
create function partners.lock_photo_item(p_business uuid, p_item uuid) returns partners.stock_item language plpgsql set search_path = '' as $$
begin
  perform partners.need_open_location(p_business, x.location_id) from partners.stock_item x where x.id = p_item and x.business_id = p_business;
  return partners.lock_item(p_business, p_item);
end $$;
create function partners.need_photo_room(p_item uuid) returns void language plpgsql stable set search_path = '' as $$
begin
  if (select count(*) from partners.item_photo ip where ip.stock_item_id = p_item) >= 4 then
    perform partners.fail('409', 'too_many_photos', '4 photos at most. Delete one first.', jsonb_build_object('itemId', p_item));
  end if;
end $$;
-- p: { big, small (file types), width, height, bytes }. Answers with the two names to store under, or done when this tap already worked.
create function partners.start_photo(p_actor uuid, p_business uuid, p_item uuid, p jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare i partners.stock_item; o partners.photo; v_id uuid := gen_random_uuid(); v_key text := split_part(p_key, '|', 1); v_folder text := 'partner-parts/' || p_business || '/';
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  if p_key is null or length(v_key) not between 8 and 100 then perform partners.fail('422', 'request_key', 'Something went wrong. Close this and try again.'); end if;
  i := partners.lock_photo_item(p_business, p_item);
  select * into o from partners.photo x where x.created_by = p_actor and x.request_key = v_key;
  if o.id is not null then
    if o.business_id <> p_business or o.request_print <> split_part(p_key, '|', 2) then perform partners.fail('409', 'request_key_reused', 'Something went wrong. Close this and try again.'); end if;
    if o.stored_at is not null then return jsonb_build_object('done', true, 'photos', partners.photos_json(i.id)); end if;
  end if;
  perform partners.need_photo_room(i.id);
  if o.id is null then
    insert into partners.photo (id, business_id, big_key, small_key, width, height, bytes, request_key, request_print, created_by)
      values (v_id, p_business, v_folder || v_id || '.' || (p ->> 'big'), v_folder || v_id || '-s.' || (p ->> 'small'), (p ->> 'width')::integer, (p ->> 'height')::integer, (p ->> 'bytes')::integer,
        v_key, split_part(p_key, '|', 2), p_actor) returning * into o;
  else
    update partners.photo set created_at = now() where id = o.id; -- the clean-up leaves it alone while it's being tried again
  end if;
  return jsonb_build_object('done', false, 'photoId', o.id, 'big', o.big_key, 'small', o.small_key);
end $$;
-- Both files are in: now it's on the part.
create function partners.finish_photo(p_actor uuid, p_business uuid, p_item uuid, p_photo uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare i partners.stock_item; o partners.photo;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  i := partners.lock_photo_item(p_business, p_item);
  select * into o from partners.photo x where x.id = p_photo and x.business_id = p_business and x.created_by = p_actor for update;
  if o.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that photo.'); end if;
  if o.stored_at is null then
    perform partners.need_photo_room(i.id);
    insert into partners.item_photo (stock_item_id, photo_id, business_id, place)
      select i.id, o.id, p_business, coalesce(max(ip.place), 0) + 1 from partners.item_photo ip where ip.stock_item_id = i.id;
    update partners.photo set stored_at = now() where id = o.id;
  end if;
  return jsonb_build_object('photos', partners.photos_json(i.id));
end $$;

-- 4. Order and delete -----------------------------------------------------------------------------
create function partners.order_photos(p_actor uuid, p_business uuid, p_item uuid, p_photos uuid[], p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; i partners.stock_item;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'order_photos');
  if v is not null then return v; end if;
  i := partners.lock_photo_item(p_business, p_item);
  if (select array_agg(x order by x) from unnest(p_photos) x) is distinct from (select array_agg(ip.photo_id order by ip.photo_id) from partners.item_photo ip where ip.stock_item_id = i.id) then
    perform partners.fail('409', 'photos_changed', 'The photos changed just now. Look again.', jsonb_build_object('itemId', i.id));
  end if;
  update partners.item_photo ip set place = x.n from unnest(p_photos) with ordinality x(id, n) where ip.stock_item_id = i.id and ip.photo_id = x.id;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('photos', partners.photos_json(i.id)));
end $$;
create function partners.delete_photo(p_actor uuid, p_business uuid, p_item uuid, p_photo uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; i partners.stock_item;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'delete_photo');
  if v is not null then return v; end if;
  i := partners.lock_photo_item(p_business, p_item);
  delete from partners.item_photo ip where ip.stock_item_id = i.id and ip.photo_id = p_photo;
  if not found then perform partners.fail('409', 'photos_changed', 'The photos changed just now. Look again.', jsonb_build_object('itemId', i.id)); end if;
  update partners.item_photo ip set place = x.n from (select o.photo_id, row_number() over (order by o.place) as n from partners.item_photo o where o.stock_item_id = i.id) x
    where ip.stock_item_id = i.id and ip.photo_id = x.photo_id;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('photos', partners.photos_json(i.id)));
end $$;

-- 5. The night clean-up ---------------------------------------------------------------------------
-- Files no part uses, a day old or more. One that just failed waits for the next night.
create function partners.take_unused_photos(p_max integer) returns jsonb language sql security definer set search_path = '' as $$
  with t as (
    select p.id from partners.photo p where p.created_at < now() - interval '24 hours' and (p.clean_tried_at is null or p.clean_tried_at < now() - interval '12 hours')
      and not exists (select 1 from partners.item_photo ip where ip.photo_id = p.id) order by p.clean_tried_at nulls first, p.created_at limit p_max for update skip locked),
  u as (update partners.photo p set clean_tried_at = now() from t where p.id = t.id returning p.id, p.big_key, p.small_key)
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'keys', jsonb_build_array(u.big_key, u.small_key))), '[]') from u;
$$;
create function partners.drop_photos(p_ids uuid[]) returns integer language sql security definer set search_path = '' as $$
  with d as (delete from partners.photo p where p.id = any (p_ids) and not exists (select 1 from partners.item_photo ip where ip.photo_id = p.id) returning 1) select count(*)::integer from d;
$$;
-- Once a night, only when there is something to delete.
create function private.invoke_partners_photo_clean_up() returns bigint
language plpgsql security definer set search_path to 'public', 'extensions', 'net', 'private' as $$
declare secret text; req_id bigint;
begin
  if not exists (select 1 from partners.photo p where p.created_at < now() - interval '24 hours' and not exists (select 1 from partners.item_photo ip where ip.photo_id = p.id)) then return null; end if;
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
alter function private.invoke_partners_photo_clean_up() owner to postgres;
revoke all on function private.invoke_partners_photo_clean_up() from public, anon, authenticated, service_role;
grant execute on function private.invoke_partners_photo_clean_up() to postgres;
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron missing; the photo clean-up is not scheduled';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'partners-photo-clean-up';
  perform cron.schedule('partners-photo-clean-up', '20 8 * * *', 'select private.invoke_partners_photo_clean_up()'); -- 3:20 am in Jamaica
end $$;

-- 6. Functions that now know about photos ---------------------------------------------------------
create or replace function partners.item_json(i partners.stock_item, p_cost boolean) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', i.id, 'shopId', i.location_id, 'name', i.name, 'brand', i.brand, 'partNumber', i.part_number,
    'condition', i.condition, 'partType', i.part_type, 'price', i.price_jmd, 'shelfSpot', i.shelf_spot, 'sku', i.sku, 'barcode', i.barcode,
    'lowStockAt', i.low_stock_at, 'onHand', i.on_hand, 'faulty', i.faulty_on_hand, 'held', partners.held_qty(i.id), 'linked', i.part_master_id is not null,
    'archived', i.archived_at is not null, 'updatedAt', i.updated_at, 'photo', partners.item_picture(i.id, i.part_master_id),
    'supplier', (select jsonb_build_object('id', s.id, 'name', s.name) from partners.supplier s where s.id = i.supplier_id), 'reorder', not i.reorder_off,
    'ordered', case when i.ordered_qty is not null then jsonb_build_object('qty', i.ordered_qty, 'at', i.ordered_at) end)
    || case when p_cost then jsonb_build_object('cost', i.cost_jmd) else '{}' end;
$$;
create or replace function partners.get_item(p_actor uuid, p_business uuid, p_item uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_role text; i partners.stock_item;
begin
  v_role := partners.read_role(p_actor, p_business);
  select * into i from partners.stock_item x where x.id = p_item and x.business_id = p_business;
  if i.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that part.'); end if;
  return partners.item_json(i, v_role <> 'staff') || jsonb_build_object('photos', partners.photos_json(i.id), 'part', (
    select jsonb_build_object('id', p.id, 'name', p.name, 'manufacturer', p.manufacturer, 'partNumber', p.oem_part_number)
    from public.part_master p where p.id = i.part_master_id));
end $$;
create or replace function partners.list_stock(p_actor uuid, p_business uuid, f jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_role text; v_key text; v_type text; v_cmp text := '>'; v_dir text := 'asc'; v_rows jsonb; v_next jsonb; v_exact uuid[];
  v_q text := nullif(btrim(f ->> 'q'), ''); v_shop uuid := (f ->> 'shop')::uuid; v_limit int := least(greatest(coalesce((f ->> 'limit')::int, 50), 1), 100);
begin
  v_role := partners.read_role(p_actor, p_business);
  case coalesce(f ->> 'sort', 'name')
    when 'count' then v_key := 'i.on_hand'; v_type := 'integer';
    when 'recent' then v_key := 'i.updated_at'; v_type := 'timestamptz'; v_cmp := '<'; v_dir := 'desc';
    else v_key := 'lower(i.name)'; v_type := 'text';
  end case;
  execute format($q$
    with r as (
      select i as item, %1$s as k, i.id as id, row_number() over (order by %1$s %3$s, i.id %3$s) as n
      from partners.stock_item i
      where i.business_id = $1 and ($2 is null or i.location_id = $2)
        and (i.archived_at is not null) = coalesce(($3 ->> 'archived')::boolean, false)
        and ($4 is null or i.name ilike partners.like_words($4) or i.brand ilike partners.like_words($4) or i.sku ilike partners.like_words($4)
             or i.barcode = $4 or i.part_number_norm like partners.number_norm($4) || '%%')
        and (not coalesce(($3 ->> 'low')::boolean, false) or (i.on_hand > 0 and i.on_hand <= i.low_stock_at))
        and (not coalesce(($3 ->> 'out')::boolean, false) or i.on_hand = 0)
        and (not coalesce(($3 ->> 'notLinked')::boolean, false) or i.part_master_id is null)
        and (not coalesce(($3 ->> 'faulty')::boolean, false) or i.faulty_on_hand > 0)
        and (not coalesce(($3 ->> 'noPhoto')::boolean, false) or not exists (select 1 from partners.item_photo ip where ip.stock_item_id = i.id))
        and ($3 ->> 'condition' is null or i.condition = $3 ->> 'condition')
        and ($3 ->> 'partType' is null or i.part_type = $3 ->> 'partType')
        and ($3 ->> 'supplier' is null or i.supplier_id = ($3 ->> 'supplier')::uuid)
        and (not coalesce(($3 ->> 'openOnly')::boolean, false) or exists (select 1 from partners.location l where l.id = i.location_id and l.status = 'open'))
        and ($3 ->> 'afterId' is null or (%1$s, i.id) %2$s (($3 ->> 'afterKey')::%4$s, ($3 ->> 'afterId')::uuid))
      order by %1$s %3$s, i.id %3$s limit $5 + 1)
    select coalesce(jsonb_agg(partners.item_json(r.item, $6) order by r.n) filter (where r.n <= $5), '[]'),
      case when max(r.n) > $5 then (jsonb_agg(jsonb_build_object('afterKey', r.k::text, 'afterId', r.id)) filter (where r.n = $5)) -> 0 end
    from r $q$, v_key, v_cmp, v_dir, v_type)
    into v_rows, v_next using p_business, v_shop, f, v_q, v_limit, v_role <> 'staff';
  -- A scanned barcode or a typed SKU opens its item straight away.
  if v_q is not null then
    select array_agg(i.id) into v_exact from partners.stock_item i
      where i.business_id = p_business and (v_shop is null or i.location_id = v_shop) and i.archived_at is null
        and (upper(i.sku) = upper(v_q) or i.barcode = v_q);
  end if;
  return jsonb_build_object('items', v_rows, 'next', v_next, 'exactId', case when cardinality(v_exact) = 1 then v_exact[1] end);
end $$;
create or replace function partners.price_parts(p_actor uuid, p_business uuid, p_ids uuid[], f jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_total bigint; v_q text := nullif(btrim(f ->> 'q'), ''); v_like text := partners.like_words(v_q); v_number text := partners.number_norm(v_q) || '%';
begin
  perform partners.need_reports(p_actor, p_business);
  with hit as (
    select i.id, i.name, i.brand, i.part_number, i.location_id, i.price_jmd, i.cost_jmd, row_number() over (order by lower(i.name), i.id) as n, count(*) over () as total
    from partners.stock_item i join partners.location l on l.id = i.location_id and l.status = 'open'
    where i.business_id = p_business and i.archived_at is null and (p_ids is null or i.id = any (p_ids))
      and (f ->> 'shop' is null or i.location_id = (f ->> 'shop')::uuid)
      and (v_q is null or i.name ilike v_like or i.brand ilike v_like or i.sku ilike v_like or i.barcode = v_q or i.part_number_norm like v_number)
      and (not coalesce((f ->> 'low')::boolean, false) or (i.on_hand > 0 and i.on_hand <= i.low_stock_at))
      and (not coalesce((f ->> 'out')::boolean, false) or i.on_hand = 0)
      and (not coalesce((f ->> 'notLinked')::boolean, false) or i.part_master_id is null)
      and (not coalesce((f ->> 'faulty')::boolean, false) or i.faulty_on_hand > 0)
      and (not coalesce((f ->> 'noPhoto')::boolean, false) or not exists (select 1 from partners.item_photo ip where ip.stock_item_id = i.id))
      and (f ->> 'condition' is null or i.condition = f ->> 'condition')
      and (f ->> 'partType' is null or i.part_type = f ->> 'partType')
      and (f ->> 'supplier' is null or i.supplier_id = (f ->> 'supplier')::uuid)
    order by lower(i.name), i.id limit 5000)
  select case when p_ids is null then coalesce(jsonb_agg(h.id order by h.n), '[]') else coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'brand', h.brand, 'partNumber', h.part_number, 'shopId', h.location_id,
      'price', h.price_jmd, 'cost', h.cost_jmd) order by h.n), '[]') end, coalesce(max(h.total), 0) into v_rows, v_total from hit h;
  return jsonb_build_object(case when p_ids is null then 'ids' else 'parts' end, v_rows, 'total', v_total);
end $$;
create or replace function partners.count_parts(p_actor uuid, p_business uuid, p_count uuid, f jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c partners.stock_count; v_rows jsonb; v_n bigint; v_left bigint; v_after int := coalesce((f ->> 'after')::int, 0);
  v_shelf text := case when coalesce((f ->> 'noShelf')::boolean, false) then '' when f ? 'shelf' then partners.shelf_key(f ->> 'shelf') end;
begin
  perform partners.read_role(p_actor, p_business);
  select * into c from partners.stock_count x where x.id = p_count and x.business_id = p_business;
  if c.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that count.'); end if;
  with hit as (
    select i.id, i.part_master_id, i.name, i.brand, i.part_number, i.faulty_on_hand, i.shelf_spot, l.qty, l.counted_by, l.counted_at,
      row_number() over (order by l.qty is not null, l.counted_at, lower(i.name), i.id) as n
    from partners.stock_item i left join partners.stock_count_line l on l.count_id = c.id and l.stock_item_id = i.id
    where i.location_id = c.location_id and i.business_id = p_business and i.archived_at is null
      and (v_shelf is null or partners.shelf_key(i.shelf_spot) = v_shelf) and (f ->> 'item' is null or i.id = (f ->> 'item')::uuid)
      and (not coalesce((f ->> 'left')::boolean, false) or l.qty is null))
  select coalesce(jsonb_agg(jsonb_build_object('itemId', h.id, 'name', h.name, 'brand', h.brand, 'partNumber', h.part_number, 'photo', partners.item_picture(h.id, h.part_master_id), 'faulty', h.faulty_on_hand, 'held', partners.held_qty(h.id),
      'shelf', nullif(btrim(h.shelf_spot), ''), 'qty', h.qty, 'by', case when h.qty is not null then partners.person_name(h.counted_by) end, 'at', h.counted_at) order by h.n)
      filter (where h.n > v_after and h.n <= v_after + 100), '[]'), count(*), count(*) filter (where h.qty is null)
    into v_rows, v_n, v_left from hit h;
  return jsonb_build_object('status', c.status, 'items', v_rows, 'parts', v_n, 'left', v_left, 'next', case when v_n > v_after + 100 then v_after + 100 end);
end $$;
create or replace function partners.list_holds(p_actor uuid, p_business uuid, p_shop uuid, p_item uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.read_role(p_actor, p_business);
  return jsonb_build_object('holds', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'itemId', i.id, 'name', i.name, 'brand', i.brand, 'partNumber', i.part_number, 'photo', partners.item_picture(i.id, i.part_master_id),
      'shopId', h.location_id, 'qty', h.qty, 'price', h.price_jmd, 'customer', h.customer_name, 'phone', h.customer_phone, 'until', h.until, 'ranOut', h.until <= now(),
      'at', h.created_at, 'who', partners.person_name(h.created_by), 'onHand', i.on_hand, 'held', partners.held_qty(i.id)) order by h.until, h.created_at, h.id), '[]')
    from partners.hold h join partners.stock_item i on i.id = h.stock_item_id
    where h.business_id = p_business and (p_shop is null or h.location_id = p_shop) and (p_item is null or h.stock_item_id = p_item)
      and h.status = 'held' and h.until > now() - interval '24 hours'));
end $$;
create or replace function partners.transfer(p_actor uuid, p_business uuid, p_item uuid, p_to_location uuid, p_qty integer, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; f partners.stock_item; t partners.stock_item; m partners.stock_move; v_target uuid; v_pair uuid := gen_random_uuid(); v_l uuid; v_id uuid;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'transfer');
  if v is not null then return v; end if;
  perform partners.need_qty(p_qty);
  select * into f from partners.stock_item where id = p_item and business_id = p_business;
  if f.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that part.'); end if;
  if p_to_location is null or f.location_id = p_to_location then perform partners.fail('422', 'same_shop', 'Pick a different shop.'); end if;
  for v_l in select x from unnest(array[f.location_id, p_to_location]) x order by x loop
    perform partners.need_open_location(p_business, v_l);
  end loop;
  perform partners.lock_new_items(p_to_location);
  -- The same part there: same SKU first, then the same catalogue part; always the same condition.
  select i.id into v_target from partners.stock_item i
    where i.location_id = p_to_location and i.condition = f.condition
      and (upper(i.sku) = upper(f.sku) or i.part_master_id = f.part_master_id)
    order by (upper(i.sku) = upper(f.sku)) desc, i.archived_at is not null, i.created_at, i.id limit 1;
  if v_target is null then
    insert into partners.stock_item (business_id, location_id, part_master_id, name, brand, part_number, condition, part_type,
      price_jmd, cost_jmd, sku, barcode, low_stock_at, supplier_id, created_by)
    values (p_business, p_to_location, f.part_master_id, f.name, f.brand, f.part_number, f.condition, f.part_type,
      f.price_jmd, f.cost_jmd,
      case when exists (select 1 from partners.stock_item x where x.location_id = p_to_location and upper(x.sku) = upper(f.sku))
        then partners.new_sku(p_to_location) else f.sku end,
      case when exists (select 1 from partners.stock_item x where x.location_id = p_to_location and x.barcode = f.barcode)
        then null else f.barcode end,
      f.low_stock_at, f.supplier_id, p_actor)
    returning id into v_target;
  end if;
  for v_id in select x from unnest(array[f.id, v_target]) x order by x loop
    perform 1 from partners.stock_item where id = v_id for update;
  end loop;
  f := partners.lock_item(p_business, f.id);
  if p_qty <= f.on_hand and p_qty > f.on_hand - partners.held_qty(f.id) then
    perform partners.fail('409', 'held', format('%s free to move. %s held for customers.', greatest(0, f.on_hand - partners.held_qty(f.id)), partners.held_qty(f.id)),
      jsonb_build_object('itemId', f.id, 'onHand', f.on_hand, 'held', partners.held_qty(f.id)));
  end if;
  update partners.stock_item set archived_at = null where id = v_target and archived_at is not null;
  -- The part there gets the same photos, unless it has its own.
  insert into partners.item_photo (stock_item_id, photo_id, business_id, place) select v_target, p.photo_id, p.business_id, p.place from partners.item_photo p
    where p.stock_item_id = f.id and not exists (select 1 from partners.item_photo o where o.stock_item_id = v_target);
  m.stock_item_id := f.id; m.kind := 'transfer_out'; m.bucket := 'for_sale'; m.qty_change := -p_qty; m.pair_id := v_pair;
  m.unit_cost_jmd := f.cost_jmd; m.created_by := p_actor;
  perform partners.post_move(m);
  m.stock_item_id := v_target; m.kind := 'transfer_in'; m.qty_change := p_qty;
  perform partners.post_move(m);
  return partners.finish_request(p_actor, p_key,
    jsonb_build_object('from', partners.counts_json(f.id), 'to', partners.counts_json(v_target), 'pairId', v_pair));
end $$;

-- 7. Only the server can call these ---------------------------------------------------------------
revoke all on function partners.catalogue_picture(uuid), partners.item_picture(uuid, uuid), partners.photos_json(uuid), partners.need_photo_room(uuid), partners.lock_photo_item(uuid, uuid),
  partners.start_photo(uuid, uuid, uuid, jsonb, text), partners.finish_photo(uuid, uuid, uuid, uuid), partners.order_photos(uuid, uuid, uuid, uuid[], text),
  partners.delete_photo(uuid, uuid, uuid, uuid, text), partners.take_unused_photos(integer), partners.drop_photos(uuid[])
  from public, anon, authenticated, service_role;
grant execute on function partners.start_photo(uuid, uuid, uuid, jsonb, text), partners.finish_photo(uuid, uuid, uuid, uuid), partners.order_photos(uuid, uuid, uuid, uuid[], text),
  partners.delete_photo(uuid, uuid, uuid, uuid, text), partners.take_unused_photos(integer), partners.drop_photos(uuid[]) to service_role;
notify pgrst, 'reload schema';
