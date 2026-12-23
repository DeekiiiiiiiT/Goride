-- Roam Plug Partners: labels and shelf count.
-- Plan: docs/plans/plug-partners-auto-parts.md §16.10, rules P1-29 to P1-42.
-- Everything new is extra, so the live app and server keep working until theirs are out.
-- Undo: drop the new functions, then stock_move.count_id and the two tables. The replaced functions are in
-- 20261222155044 (close_shop, home_tiles) and 20261222234943 (post_move, move_json, clean_up).

-- 1. Tables ---------------------------------------------------------------------------------------
create table partners.stock_count (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  location_id uuid not null,
  status text not null default 'counting' check (status in ('counting', 'finished', 'thrown_away')),
  started_by uuid not null,
  started_at timestamptz not null default now(),
  ended_by uuid,
  ended_at timestamptz,
  parts integer check (parts >= 0), -- how many parts the shop had when it was finished
  foreign key (location_id, business_id) references partners.location (id, business_id),
  unique (id, location_id, business_id),
  constraint stock_count_ended_when_ended check ((status = 'counting') = (ended_at is null) and (ended_at is null) = (ended_by is null))
);
create unique index stock_count_one_running_idx on partners.stock_count (location_id) where status = 'counting';
create index stock_count_shop_idx on partners.stock_count (business_id, location_id, started_at desc, id desc);

-- expected = what the app had when this number was saved; after_seq = the part's newest move then.
create table partners.stock_count_line (
  count_id uuid not null,
  stock_item_id uuid not null,
  location_id uuid not null,
  business_id uuid not null,
  qty integer not null check (qty between 0 and 10000000),
  expected integer not null check (expected >= 0),
  after_seq bigint not null,
  counted_by uuid not null,
  counted_at timestamptz not null default now(),
  primary key (count_id, stock_item_id),
  foreign key (count_id, location_id, business_id) references partners.stock_count (id, location_id, business_id) on delete cascade,
  foreign key (stock_item_id, location_id, business_id) references partners.stock_item (id, location_id, business_id)
);
create index stock_count_line_item_idx on partners.stock_count_line (stock_item_id);

alter table partners.stock_move
  add column count_id uuid,
  add constraint stock_move_count_fk foreign key (count_id, location_id, business_id) references partners.stock_count (id, location_id, business_id),
  add constraint stock_move_count_is_a_correction check (count_id is null or kind = 'correction');
create unique index stock_move_count_once_idx on partners.stock_move (count_id, stock_item_id) where count_id is not null;

do $$
declare t text;
begin
  foreach t in array array['stock_count', 'stock_count_line'] loop
    execute format('alter table partners.%I enable row level security', t);
    execute format('revoke all on partners.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on partners.%I to service_role', t);
  end loop;
end $$;

-- 2. Shelves --------------------------------------------------------------------------------------
-- "Aisle 1, Bin 2" and "aisle 1,  bin 2" are one shelf. No shelf spot is ''. It is shown as most parts have it.
create function partners.shelf_key(p text) returns text language sql immutable set search_path = '' as $$
  select lower(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')));
$$;
-- Bin 2 before Bin 10: every number in it gets the same length.
create function partners.shelf_order(p_key text) returns text language sql immutable set search_path = '' as $$
  select regexp_replace(regexp_replace(p_key, '(\d+)', '0000000000\1', 'g'), '\d*(\d{10})(?!\d)', '\1', 'g') collate "C";
$$;

create function partners.list_shelves(p_actor uuid, p_business uuid, p_shop uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.read_role(p_actor, p_business);
  return jsonb_build_object(
    'shelves', (select coalesce(jsonb_agg(jsonb_build_object('shelf', nullif(s.name, ''), 'parts', s.parts) order by s.k = '', partners.shelf_order(s.k)), '[]')
      from (select partners.shelf_key(i.shelf_spot) as k, mode() within group (order by btrim(regexp_replace(coalesce(i.shelf_spot, ''), '\s+', ' ', 'g')) collate "C") as name, count(*) as parts
        from partners.stock_item i where i.business_id = p_business and i.location_id = p_shop and i.archived_at is null
        group by 1 order by partners.shelf_key(i.shelf_spot) = '', partners.shelf_order(partners.shelf_key(i.shelf_spot)) limit 2000) s),
    'noBarcode', (select count(*) from partners.stock_item i where i.business_id = p_business and i.location_id = p_shop and i.archived_at is null and i.barcode is null));
end $$;

-- 3. Labels ---------------------------------------------------------------------------------------
-- The code to print: the barcode, or else the SKU. Never one that another part in the shop answers to; then empty.
create function partners.label_code(i partners.stock_item) returns text language sql stable set search_path = '' as $$
  select c.code from (values (1, i.barcode), (2, i.sku)) c (n, code)
  where c.code is not null and not exists (select 1 from partners.stock_item o
    where o.location_id = i.location_id and o.id <> i.id and o.archived_at is null and (upper(o.sku) = upper(c.code) or o.barcode = c.code))
  order by c.n limit 1;
$$;

-- f: shop, and one of ids, noBarcode, noShelf or shelf; after = how many were already given.
create function partners.list_labels(p_actor uuid, p_business uuid, f jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_total bigint; v_after int := coalesce((f ->> 'after')::int, 0); v_shelf text := case when f ? 'shelf' then partners.shelf_key(f ->> 'shelf') end;
begin
  perform partners.read_role(p_actor, p_business);
  with hit as (
    select i, row_number() over (order by lower(i.name), i.id) as n, count(*) over () as total from partners.stock_item i
    where i.business_id = p_business and i.location_id = (f ->> 'shop')::uuid and i.archived_at is null
      and (f -> 'ids' is null or i.id in (select x::uuid from jsonb_array_elements_text(f -> 'ids') x))
      and (not coalesce((f ->> 'noBarcode')::boolean, false) or i.barcode is null)
      and (not coalesce((f ->> 'noShelf')::boolean, false) or partners.shelf_key(i.shelf_spot) = '')
      and (v_shelf is null or partners.shelf_key(i.shelf_spot) = v_shelf))
  select coalesce(jsonb_agg(jsonb_build_object('itemId', (h.i).id, 'name', (h.i).name, 'brand', (h.i).brand, 'partNumber', (h.i).part_number,
      'price', (h.i).price_jmd, 'onHand', (h.i).on_hand, 'code', partners.label_code(h.i)) order by h.n) filter (where h.n > v_after and h.n <= v_after + 100), '[]'),
    count(*) into v_rows, v_total from hit h;
  return jsonb_build_object('labels', v_rows, 'total', v_total, 'next', case when v_total > v_after + 100 then v_after + 100 end);
end $$;

-- 4. Counting -------------------------------------------------------------------------------------
-- Locks, always in this order: shop, count, parts by id. Saving a number shares the count; finishing takes it alone.
create function partners.need_count(p_business uuid, p_count uuid, p_alone boolean) returns partners.stock_count language plpgsql set search_path = '' as $$
declare c partners.stock_count;
begin
  select * into c from partners.stock_count x where x.id = p_count and x.business_id = p_business;
  if c.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that count.'); end if;
  if c.status = 'counting' then
    perform partners.need_open_location(p_business, c.location_id);
    if p_alone then select * into c from partners.stock_count x where x.id = p_count for update;
    else select * into c from partners.stock_count x where x.id = p_count for share; end if;
  end if;
  if c.status <> 'counting' then
    perform partners.fail('409', 'count_ended', case c.status when 'finished' then 'This count is finished.' else 'This count was thrown away.' end, jsonb_build_object('status', c.status));
  end if;
  return c;
end $$;

create function partners.count_totals(p_count uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('parts', count(*), 'counted', count(l.count_id))
  from partners.stock_count c join partners.stock_item i on i.location_id = c.location_id and i.business_id = c.business_id and i.archived_at is null
    left join partners.stock_count_line l on l.count_id = c.id and l.stock_item_id = i.id
  where c.id = p_count;
$$;

-- The running count, the same for everyone who can see the shop. Null when there is none.
create function partners.running_count(p_business uuid, p_shop uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'startedAt', c.started_at, 'startedBy', partners.person_name(c.started_by)) || partners.count_totals(c.id)
  from partners.stock_count c where c.business_id = p_business and c.location_id = p_shop and c.status = 'counting';
$$;

create function partners.list_counts(p_actor uuid, p_business uuid, p_shop uuid, p_after_at timestamptz, p_after_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_all boolean := partners.read_role(p_actor, p_business) <> 'staff'; v_rows jsonb; v_next jsonb;
begin
  with r as (
    select c.*, row_number() over (order by c.started_at desc, c.id desc) as n from partners.stock_count c
    where c.business_id = p_business and c.location_id = p_shop and c.status <> 'counting'
      and (p_after_at is null or (c.started_at, c.id) < (p_after_at, p_after_id))
    order by c.started_at desc, c.id desc limit 21)
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'status', r.status, 'startedAt', r.started_at, 'startedBy', partners.person_name(r.started_by),
      'endedAt', r.ended_at, 'endedBy', partners.person_name(r.ended_by),
      'counted', (select count(*) from partners.stock_count_line l where l.count_id = r.id))
      || case when v_all then jsonb_build_object('different', (select count(*) from partners.stock_move m where m.count_id = r.id)) else '{}' end order by r.n) filter (where r.n <= 20), '[]'),
    case when max(r.n) > 20 then (jsonb_agg(jsonb_build_object('afterAt', r.started_at::text, 'afterId', r.id)) filter (where r.n = 20)) -> 0 end
    into v_rows, v_next from r;
  return jsonb_build_object('running', partners.running_count(p_business, p_shop), 'counts', v_rows, 'next', v_next);
end $$;

create function partners.start_count(p_actor uuid, p_business uuid, p_shop uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_id uuid;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'start_count');
  if v is not null then return v; end if;
  perform partners.need_open_location(p_business, p_shop);
  if not exists (select 1 from partners.stock_item i where i.location_id = p_shop and i.archived_at is null) then
    perform partners.fail('422', 'no_stock', 'There''s no stock to count.');
  end if;
  insert into partners.stock_count (business_id, location_id, started_by) values (p_business, p_shop, p_actor)
    on conflict (location_id) where status = 'counting' do nothing returning id into v_id;
  if v_id is null then
    select c.id into v_id from partners.stock_count c where c.location_id = p_shop and c.status = 'counting';
    perform partners.fail('409', 'already_counting', 'A count is already running in this shop.', jsonb_build_object('countId', v_id));
  end if;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('countId', v_id));
end $$;

create function partners.get_count(p_actor uuid, p_business uuid, p_count uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c partners.stock_count;
begin
  perform partners.read_role(p_actor, p_business);
  select * into c from partners.stock_count x where x.id = p_count and x.business_id = p_business;
  if c.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that count.'); end if;
  return jsonb_build_object('id', c.id, 'shopId', c.location_id, 'status', c.status, 'startedAt', c.started_at, 'startedBy', partners.person_name(c.started_by),
      'endedAt', c.ended_at, 'endedBy', case when c.ended_by is not null then partners.person_name(c.ended_by) end)
    || case when c.status = 'counting' then partners.count_totals(c.id) || jsonb_build_object('shelves', (
      select coalesce(jsonb_agg(jsonb_build_object('shelf', nullif(s.name, ''), 'parts', s.parts, 'counted', s.counted) order by s.k = '', partners.shelf_order(s.k)), '[]')
      from (select partners.shelf_key(i.shelf_spot) as k, mode() within group (order by btrim(regexp_replace(coalesce(i.shelf_spot, ''), '\s+', ' ', 'g')) collate "C") as name, count(*) as parts, count(l.count_id) as counted
        from partners.stock_item i left join partners.stock_count_line l on l.count_id = c.id and l.stock_item_id = i.id
        where i.location_id = c.location_id and i.business_id = p_business and i.archived_at is null group by 1) s)) else '{}' end;
end $$;

-- One shelf. Never the app's own number: whoever counts writes what they see.
-- f: shelf or noShelf (neither = the whole shop), left (only not counted), item (just this one), after.
create function partners.count_parts(p_actor uuid, p_business uuid, p_count uuid, f jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c partners.stock_count; v_rows jsonb; v_n bigint; v_left bigint; v_after int := coalesce((f ->> 'after')::int, 0);
  v_shelf text := case when coalesce((f ->> 'noShelf')::boolean, false) then '' when f ? 'shelf' then partners.shelf_key(f ->> 'shelf') end;
begin
  perform partners.read_role(p_actor, p_business);
  select * into c from partners.stock_count x where x.id = p_count and x.business_id = p_business;
  if c.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that count.'); end if;
  with hit as (
    select i.id, i.name, i.brand, i.part_number, i.faulty_on_hand, i.shelf_spot, l.qty, l.counted_by, l.counted_at,
      row_number() over (order by l.qty is not null, l.counted_at, lower(i.name), i.id) as n
    from partners.stock_item i left join partners.stock_count_line l on l.count_id = c.id and l.stock_item_id = i.id
    where i.location_id = c.location_id and i.business_id = p_business and i.archived_at is null
      and (v_shelf is null or partners.shelf_key(i.shelf_spot) = v_shelf) and (f ->> 'item' is null or i.id = (f ->> 'item')::uuid)
      and (not coalesce((f ->> 'left')::boolean, false) or l.qty is null))
  select coalesce(jsonb_agg(jsonb_build_object('itemId', h.id, 'name', h.name, 'brand', h.brand, 'partNumber', h.part_number, 'faulty', h.faulty_on_hand,
      'shelf', nullif(btrim(h.shelf_spot), ''), 'qty', h.qty, 'by', case when h.qty is not null then partners.person_name(h.counted_by) end, 'at', h.counted_at) order by h.n)
      filter (where h.n > v_after and h.n <= v_after + 100), '[]'), count(*), count(*) filter (where h.qty is null)
    into v_rows, v_n, v_left from hit h;
  return jsonb_build_object('status', c.status, 'items', v_rows, 'parts', v_n, 'left', v_left, 'next', case when v_n > v_after + 100 then v_after + 100 end);
end $$;

-- p_set = the number; p_add = this many more, found on a second shelf. p_was = the number the screen showed, or null.
-- p_ago = seconds since it was counted. A number that waited for a connection can't be held against stock that moved meanwhile.
create function partners.save_count(p_actor uuid, p_business uuid, p_count uuid, p_item uuid, p_set integer, p_add integer, p_was integer, p_key text, p_ago double precision default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; c partners.stock_count; i partners.stock_item; l partners.stock_count_line; v_qty bigint;
begin
  perform partners.need_member(p_actor, p_business, 'staff');
  v := partners.claim_request(p_actor, p_key, 'save_count');
  if v is not null then return v; end if;
  if (p_set is null) = (p_add is null) or p_set < 0 or p_add < 1 then perform partners.fail('422', 'quantity', 'Enter how many. 0 is fine.'); end if;
  c := partners.need_count(p_business, p_count, false);
  i := partners.lock_item(p_business, p_item);
  if i.location_id <> c.location_id then perform partners.fail('404', 'not_found', 'We couldn''t find that part in this shop.'); end if;
  select * into l from partners.stock_count_line x where x.count_id = c.id and x.stock_item_id = i.id;
  if l.qty is distinct from p_was and (p_add is not null or l.qty is distinct from p_set) then
    perform partners.fail('409', 'counted_already', case when l.qty is null then 'Someone set this part back to not counted.' else format('Someone counted this one already: %s.', to_char(l.qty, 'FM99,999,990')) end,
      jsonb_build_object('itemId', i.id, 'qty', l.qty));
  end if;
  if exists (select 1 from partners.stock_move m where m.stock_item_id = i.id and m.bucket = 'for_sale'
      and ((p_add is not null and m.seq > l.after_seq) or (p_ago > 0 and m.created_at > clock_timestamp() - make_interval(secs => p_ago)))) then
    perform partners.fail('409', 'stock_moved', 'This part''s stock changed since you counted it. Count all of them again.', jsonb_build_object('itemId', i.id, 'qty', l.qty));
  end if;
  v_qty := coalesce(p_set, coalesce(l.qty, 0) + p_add::bigint);
  if v_qty > 10000000 then perform partners.fail('422', 'quantity', 'That''s too many. Check the number.'); end if;
  insert into partners.stock_count_line as x (count_id, stock_item_id, location_id, business_id, qty, expected, after_seq, counted_by, counted_at)
    values (c.id, i.id, c.location_id, p_business, v_qty, i.on_hand, coalesce((select max(m.seq) from partners.stock_move m where m.stock_item_id = i.id), 0), p_actor, clock_timestamp())
    on conflict (count_id, stock_item_id) do update set qty = excluded.qty, expected = excluded.expected, after_seq = excluded.after_seq,
      counted_by = excluded.counted_by, counted_at = excluded.counted_at;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('itemId', i.id, 'qty', v_qty));
end $$;

create function partners.clear_count(p_actor uuid, p_business uuid, p_count uuid, p_item uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; c partners.stock_count;
begin
  perform partners.need_member(p_actor, p_business, 'staff');
  v := partners.claim_request(p_actor, p_key, 'clear_count');
  if v is not null then return v; end if;
  c := partners.need_count(p_business, p_count, false);
  perform 1 from partners.stock_item i where i.id = p_item and i.business_id = p_business and i.location_id = c.location_id for update;
  if not found then perform partners.fail('404', 'not_found', 'We couldn''t find that part in this shop.'); end if;
  delete from partners.stock_count_line l where l.count_id = c.id and l.stock_item_id = p_item;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('itemId', p_item, 'qty', null));
end $$;

-- "None left": 0 for these, but only where nobody has counted meanwhile.
create function partners.count_none(p_actor uuid, p_business uuid, p_count uuid, p_items uuid[], p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; c partners.stock_count; v_n integer; v_all integer := (select count(distinct x) from unnest(p_items) x);
begin
  perform partners.need_member(p_actor, p_business, 'staff');
  v := partners.claim_request(p_actor, p_key, 'count_none');
  if v is not null then return v; end if;
  if v_all not between 1 and 200 then perform partners.fail('422', 'items', 'Pick 1 to 200 parts.'); end if;
  c := partners.need_count(p_business, p_count, false);
  perform 1 from partners.stock_item i where i.id = any (p_items) and i.business_id = p_business and i.location_id = c.location_id order by i.id for update;
  get diagnostics v_n = row_count;
  if v_n <> v_all then perform partners.fail('404', 'not_found', 'We couldn''t find one of those parts in this shop.'); end if;
  insert into partners.stock_count_line (count_id, stock_item_id, location_id, business_id, qty, expected, after_seq, counted_by, counted_at)
    select c.id, i.id, i.location_id, i.business_id, 0, i.on_hand, coalesce((select max(m.seq) from partners.stock_move m where m.stock_item_id = i.id), 0), p_actor, clock_timestamp()
    from partners.stock_item i where i.id = any (p_items) and i.archived_at is null
    on conflict (count_id, stock_item_id) do nothing;
  get diagnostics v_n = row_count;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('set', v_n, 'skipped', v_all - v_n));
end $$;

-- 5. Check and finish -----------------------------------------------------------------------------
-- Every counted part of a running count: the difference held against the count at that moment, what came after, and
-- whether it must be counted again (corrected or undone since, or the difference would take it below 0).
create function partners.count_rows(p_count uuid)
returns table (item_id uuid, name text, brand text, part_number text, qty integer, expected integer, diff integer, will_be integer, again boolean, since jsonb, cost numeric)
language sql stable set search_path = '' as $$
  select i.id, i.name, i.brand, i.part_number, l.qty, l.expected, l.qty - l.expected, i.on_hand + l.qty - l.expected,
    coalesce(s.fixed, false) or i.on_hand + l.qty - l.expected < 0, s.kinds, i.cost_jmd
  from partners.stock_count_line l join partners.stock_item i on i.id = l.stock_item_id and i.archived_at is null
    left join lateral (
      select jsonb_object_agg(k.kind, k.n) as kinds, bool_or(k.kind in ('correction', 'undo')) as fixed
      from (select m.kind, sum(abs(m.qty_change)) as n from partners.stock_move m
        where m.stock_item_id = l.stock_item_id and m.seq > l.after_seq and m.bucket = 'for_sale' group by m.kind) k) s on true
  where l.count_id = p_count;
$$;
-- Changes whenever anyone counts, changes or clears a number.
create function partners.count_stamp(p_count uuid) returns text language sql stable set search_path = '' as $$
  select md5(coalesce(string_agg(l.stock_item_id || ':' || l.qty || ':' || l.after_seq || ':' || l.counted_at, ',' order by l.stock_item_id), '')) from partners.stock_count_line l where l.count_id = p_count;
$$;

-- p_show: different, again or notCounted. A finished count shows what it did, from its moves.
create function partners.check_count(p_actor uuid, p_business uuid, p_count uuid, p_show text, p_after integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c partners.stock_count; v jsonb; v_rows jsonb; v_after int := coalesce(p_after, 0); v_n int; v_done boolean;
begin
  if partners.read_role(p_actor, p_business) = 'staff' then perform partners.fail('403', 'not_allowed', 'Only owners and managers can do this.'); end if;
  select * into c from partners.stock_count x where x.id = p_count and x.business_id = p_business;
  if c.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that count.'); end if;
  if c.status = 'thrown_away' then perform partners.fail('409', 'count_ended', 'This count was thrown away.', '{"status":"thrown_away"}'); end if;
  v_done := c.status = 'finished';
  with r as (
    select x.item_id, x.name, x.brand, x.part_number, x.qty, x.expected, x.diff, x.will_be, x.again, x.since, x.cost, null::timestamptz as undone from partners.count_rows(c.id) x where not v_done
    union all
    select i.id, i.name, i.brand, i.part_number, l.qty, l.expected, coalesce(m.qty_change, l.qty - l.expected), null, m.id is null and l.qty <> l.expected, null, m.unit_cost_jmd,
      (select u.created_at from partners.stock_move u where u.undoes_move_id = m.id)
    from partners.stock_count_line l join partners.stock_item i on i.id = l.stock_item_id left join partners.stock_move m on m.count_id = l.count_id and m.stock_item_id = l.stock_item_id
    where v_done and l.count_id = c.id
  ), t as (
    select count(*) as counted, count(*) filter (where not again and diff = 0) as same, count(*) filter (where not again and diff <> 0) as different, count(*) filter (where again) as again,
      jsonb_build_object('parts', coalesce(-sum(diff) filter (where diff < 0 and not again), 0), 'cost', coalesce(sum(-diff * cost) filter (where diff < 0 and not again), 0),
        'noCost', count(*) filter (where diff < 0 and not again and cost is null)) as missing,
      jsonb_build_object('parts', coalesce(sum(diff) filter (where diff > 0 and not again), 0), 'cost', coalesce(sum(diff * cost) filter (where diff > 0 and not again), 0),
        'noCost', count(*) filter (where diff > 0 and not again and cost is null)) as extra from r
  ), s as (
    select r.*, abs(diff) > 100 or abs(diff) * coalesce(cost, 0) > 100000 as big,
      row_number() over (order by abs(diff) > 100 or abs(diff) * coalesce(cost, 0) > 100000 desc, abs(diff) * cost desc nulls last, abs(diff) desc, lower(name), item_id) as n
    from r where (p_show = 'different' and not again and diff <> 0) or (p_show = 'again' and again)
  )
  select jsonb_build_object('id', c.id, 'shopId', c.location_id, 'status', c.status, 'startedAt', c.started_at, 'startedBy', partners.person_name(c.started_by), 'endedAt', c.ended_at,
      'endedBy', case when v_done then partners.person_name(c.ended_by) end, 'same', t.same, 'different', t.different, 'again', t.again, 'counted', t.counted,
      'notCounted', greatest(0, case when v_done then c.parts else (partners.count_totals(c.id) ->> 'parts')::int end - t.counted), 'missing', t.missing, 'extra', t.extra, 'asOf', partners.count_stamp(c.id)),
    (select coalesce(jsonb_agg(jsonb_build_object('itemId', s.item_id, 'name', s.name, 'brand', s.brand, 'partNumber', s.part_number, 'had', s.expected, 'qty', s.qty, 'diff', s.diff,
      'willBe', s.will_be, 'since', s.since, 'cost', abs(s.diff) * s.cost, 'big', s.big, 'undoneAt', s.undone) order by s.n), '[]') from s where s.n > v_after and s.n <= v_after + 50),
    (select count(*) from s) into v, v_rows, v_n from t;
  if p_show = 'notCounted' and not v_done then
    v_n := (v ->> 'notCounted')::int;
    select coalesce(jsonb_agg(jsonb_build_object('itemId', x.id, 'name', x.name, 'brand', x.brand, 'partNumber', x.part_number, 'shelf', nullif(btrim(x.shelf_spot), '')) order by x.n), '[]') into v_rows
    from (select i.*, row_number() over (order by partners.shelf_key(i.shelf_spot) = '', partners.shelf_order(partners.shelf_key(i.shelf_spot)), lower(i.name), i.id) as n
      from partners.stock_item i where i.location_id = c.location_id and i.business_id = p_business and i.archived_at is null
        and not exists (select 1 from partners.stock_count_line l where l.count_id = c.id and l.stock_item_id = i.id)) x where x.n > v_after and x.n <= v_after + 50;
  end if;
  return v || jsonb_build_object('items', v_rows, 'next', case when v_n > v_after + 50 then v_after + 50 end);
end $$;

create function partners.finish_count(p_actor uuid, p_business uuid, p_count uuid, p_as_of text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; c partners.stock_count; r record; m partners.stock_move; v_n integer := 0; v_total jsonb;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'finish_count');
  if v is not null then return v; end if;
  c := partners.need_count(p_business, p_count, true);
  if partners.count_stamp(c.id) is distinct from p_as_of then perform partners.fail('409', 'counted_since', 'Someone counted more parts. Check again.'); end if;
  perform 1 from partners.stock_item i where i.id in (select l.stock_item_id from partners.stock_count_line l where l.count_id = c.id) order by i.id for update;
  -- An archived part has nothing left to count.
  delete from partners.stock_count_line l using partners.stock_item i where l.count_id = c.id and i.id = l.stock_item_id and i.archived_at is not null;
  v_total := partners.count_totals(c.id);
  if (v_total ->> 'counted')::int = 0 then perform partners.fail('422', 'nothing_counted', 'Count at least one part first.'); end if;
  for r in select x.item_id, x.diff, x.cost from partners.count_rows(c.id) x where not x.again and x.diff <> 0 order by x.item_id loop
    m := null;
    m.stock_item_id := r.item_id; m.kind := 'correction'; m.bucket := 'for_sale'; m.qty_change := r.diff; m.unit_cost_jmd := r.cost;
    m.reason := 'Shelf count'; m.count_id := c.id; m.created_by := p_actor;
    perform partners.post_move(m); v_n := v_n + 1;
  end loop;
  update partners.stock_count set status = 'finished', ended_by = p_actor, ended_at = clock_timestamp(), parts = (v_total ->> 'parts')::int where id = c.id;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('countId', c.id, 'changed', v_n));
end $$;

create function partners.throw_away_count(p_actor uuid, p_business uuid, p_count uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; c partners.stock_count;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'throw_away_count');
  if v is not null then return v; end if;
  c := partners.need_count(p_business, p_count, true);
  update partners.stock_count set status = 'thrown_away', ended_by = p_actor, ended_at = clock_timestamp() where id = c.id;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('countId', c.id));
end $$;

-- 6. Functions that now know about a count --------------------------------------------------------
create or replace function partners.post_move(m partners.stock_move)
returns partners.stock_move language plpgsql set search_path = '' as $$
declare r partners.stock_move; i partners.stock_item;
begin
  select * into i from partners.stock_item where id = m.stock_item_id for update;
  if m.bucket = 'for_sale' and i.on_hand + m.qty_change < 0 then
    perform partners.fail('409', 'below_zero',
      format('Only %s in stock. Record the delivery first, or correct the count.', i.on_hand),
      jsonb_build_object('itemId', i.id, 'onHand', i.on_hand));
  elsif m.bucket = 'faulty' and i.faulty_on_hand + m.qty_change < 0 then
    perform partners.fail('409', 'below_zero_faulty', format('Only %s faulty.', i.faulty_on_hand),
      jsonb_build_object('itemId', i.id, 'faulty', i.faulty_on_hand));
  end if;
  insert into partners.stock_move (business_id, location_id, stock_item_id, kind, bucket, qty_change, unit_price_jmd,
    unit_cost_jmd, reason, note, sale_id, pair_id, returns_move_id, undoes_move_id, upload_batch_id, supplier_id, count_id, created_by)
  values (i.business_id, i.location_id, i.id, m.kind, m.bucket, m.qty_change, m.unit_price_jmd,
    m.unit_cost_jmd, nullif(btrim(m.reason), ''), nullif(btrim(m.note), ''), m.sale_id, m.pair_id, m.returns_move_id,
    m.undoes_move_id, m.upload_batch_id, m.supplier_id, m.count_id, m.created_by)
  returning * into r;
  update partners.stock_item set
    on_hand = on_hand + case when m.bucket = 'for_sale' then m.qty_change else 0 end,
    faulty_on_hand = faulty_on_hand + case when m.bucket = 'faulty' then m.qty_change else 0 end
  where id = i.id;
  return r;
end $$;

create or replace function partners.close_shop(p_actor uuid, p_business uuid, p_shop uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform partners.need_member(p_actor, p_business, 'owner');
  v := partners.claim_request(p_actor, p_key, 'close_shop');
  if v is not null then return v; end if;
  -- Waits for any stock change in this shop, then the table's own rule refuses if stock is left.
  perform 1 from partners.location l where l.id = p_shop and l.business_id = p_business for update;
  perform partners.need_open_location(p_business, p_shop);
  update partners.location set status = 'closed' where id = p_shop;
  update partners.stock_count set status = 'thrown_away', ended_by = p_actor, ended_at = clock_timestamp() where location_id = p_shop and status = 'counting';
  return partners.finish_request(p_actor, p_key, jsonb_build_object('shopId', p_shop));
end $$;

create or replace function partners.home_tiles(p_actor uuid, p_business uuid, p_shop uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.read_role(p_actor, p_business);
  return partners.stock_summary(p_business, p_shop) || jsonb_build_object('count', partners.running_count(p_business, p_shop));
end $$;

create or replace function partners.move_json(m partners.stock_move, p_cost boolean) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'at', m.created_at, 'kind', m.kind, 'bucket', m.bucket, 'qty', m.qty_change, 'price', m.unit_price_jmd,
    'reason', m.reason, 'note', m.note, 'shopId', m.location_id, 'who', partners.person_name(m.created_by),
    'item', (select jsonb_build_object('id', i.id, 'name', i.name, 'sku', i.sku, 'partNumber', i.part_number) from partners.stock_item i where i.id = m.stock_item_id),
    'otherShopId', case when m.kind in ('transfer_out', 'transfer_in') then
      (select o.location_id from partners.stock_move o where o.pair_id = m.pair_id and o.id <> m.id limit 1) end,
    'saleId', m.sale_id,
    'saleParts', case when m.sale_id is not null then (select count(*) from partners.stock_move o where o.sale_id = m.sale_id) end,
    'returned', case when m.kind = 'sold' then (select coalesce(sum(r.qty_change), 0) from partners.stock_move r where r.returns_move_id = m.id
      and not exists (select 1 from partners.stock_move u where u.undoes_move_id = r.id)) end,
    'undoneAt', (select u.created_at from partners.stock_move u where u.undoes_move_id = m.id),
    'undoes', (select jsonb_build_object('id', o.id, 'kind', o.kind, 'at', o.created_at) from partners.stock_move o where o.id = m.undoes_move_id),
    'supplier', (select jsonb_build_object('id', s.id, 'name', s.name) from partners.supplier s where s.id = m.supplier_id))
    || case when p_cost then jsonb_build_object('cost', m.unit_cost_jmd, 'countId', m.count_id) else '{}' end;
$$;

create or replace function partners.clean_up() returns void language sql security definer set search_path = '' as $$
  delete from partners.request_log where created_at < now() - interval '7 days';
  delete from partners.rate_count where window_start < now() - interval '2 days';
  delete from partners.morning_email where created_at < now() - interval '30 days';
  -- Files that were checked but never loaded.
  delete from partners.upload_row r using partners.upload_batch b
    where b.id = r.batch_id and b.status in ('receiving', 'checked') and b.updated_at < now() - interval '7 days';
  update partners.upload_batch set status = 'failed' where status in ('receiving', 'checked') and updated_at < now() - interval '7 days';
  -- The numbers of a count that was thrown away.
  delete from partners.stock_count_line l using partners.stock_count c where c.id = l.count_id and c.status = 'thrown_away' and c.ended_at < now() - interval '30 days';
$$;

-- 7. Only the server can call these ---------------------------------------------------------------
revoke all on function partners.shelf_key(text), partners.shelf_order(text), partners.label_code(partners.stock_item), partners.need_count(uuid, uuid, boolean), partners.count_totals(uuid),
  partners.running_count(uuid, uuid), partners.count_rows(uuid), partners.count_stamp(uuid),
  partners.list_shelves(uuid, uuid, uuid), partners.list_labels(uuid, uuid, jsonb), partners.list_counts(uuid, uuid, uuid, timestamptz, uuid), partners.start_count(uuid, uuid, uuid, text),
  partners.get_count(uuid, uuid, uuid), partners.count_parts(uuid, uuid, uuid, jsonb), partners.save_count(uuid, uuid, uuid, uuid, integer, integer, integer, text, double precision),
  partners.clear_count(uuid, uuid, uuid, uuid, text), partners.count_none(uuid, uuid, uuid, uuid[], text), partners.check_count(uuid, uuid, uuid, text, integer),
  partners.finish_count(uuid, uuid, uuid, text, text), partners.throw_away_count(uuid, uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function
  partners.list_shelves(uuid, uuid, uuid), partners.list_labels(uuid, uuid, jsonb), partners.list_counts(uuid, uuid, uuid, timestamptz, uuid), partners.start_count(uuid, uuid, uuid, text),
  partners.get_count(uuid, uuid, uuid), partners.count_parts(uuid, uuid, uuid, jsonb), partners.save_count(uuid, uuid, uuid, uuid, integer, integer, integer, text, double precision),
  partners.clear_count(uuid, uuid, uuid, uuid, text), partners.count_none(uuid, uuid, uuid, uuid[], text), partners.check_count(uuid, uuid, uuid, text, integer),
  partners.finish_count(uuid, uuid, uuid, text, text), partners.throw_away_count(uuid, uuid, uuid, text)
  to service_role;
notify pgrst, 'reload schema';
