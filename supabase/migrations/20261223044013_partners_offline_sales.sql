-- Roam Plug Partners: sales made without a connection.
-- Plan: docs/plans/plug-partners-auto-parts.md §16.20, rules P1-89 to P1-100.
-- Everything new is extra, so the live app and server keep working until theirs are out: record_sale takes one more, optional, value.
-- Undo: put the replaced functions back (their earlier text is in 20261222150509 (reverse_moves, undo_move, undo_sale), 20261222155044 (get_sale),
-- 20261223004755 (post_move, move_json, save_count, count_rows), 20261223022544 (record_sale, close_shop) and 20261223034711 (home_tiles)),
-- then drop the new functions, the table and the three columns.

-- 1. Tables ---------------------------------------------------------------------------------------
-- created_at = when it was sold. sent_at = when it reached us, only for a sale made without a connection.
-- request_key: the same sale never counts twice, also long after the 7 days of request_log.
alter table partners.sale add column sent_at timestamptz, add column request_key text;
create unique index sale_request_idx on partners.sale (created_by, request_key) where request_key is not null;

-- The offline sale a correction belongs to. It is undone with that sale, never alone.
alter table partners.stock_move
  add column late_sale_id uuid,
  add constraint stock_move_late_sale_fk foreign key (late_sale_id, location_id, business_id) references partners.sale (id, location_id, business_id),
  add constraint stock_move_late_is_a_correction check (late_sale_id is null or kind = 'correction');
create index stock_move_late_sale_idx on partners.stock_move (late_sale_id) where late_sale_id is not null;

-- A sale made offline that didn't fit when it arrived. lines: [{ itemId, qty, price, holdId? }]
create table partners.late_sale (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  location_id uuid not null,
  lines jsonb not null check (jsonb_typeof(lines) = 'array'),
  note text check (length(note) <= 500),
  sold_at timestamptz not null,
  sent_at timestamptz not null default now(),
  created_by uuid not null,
  request_key text not null,
  status text not null default 'waiting' check (status in ('waiting', 'recorded', 'removed')),
  ended_by uuid,
  ended_at timestamptz,
  reason text check (length(reason) <= 200),
  sale_id uuid references partners.sale (id),
  foreign key (location_id, business_id) references partners.location (id, business_id),
  unique (created_by, request_key),
  constraint late_sale_ended_when_ended check ((status = 'waiting') = (ended_at is null) and (ended_at is null) = (ended_by is null)
    and (status = 'recorded') = (sale_id is not null) and (status = 'removed') = (reason is not null))
);
create index late_sale_waiting_idx on partners.late_sale (business_id, location_id, sold_at) where status = 'waiting';
create index late_sale_shop_idx on partners.late_sale (location_id);
create index late_sale_sale_idx on partners.late_sale (sale_id) where sale_id is not null;
alter table partners.late_sale enable row level security;
-- Not even the server reads it directly: only the functions below.
revoke all on partners.late_sale from public, anon, authenticated, service_role;

-- 2. Selling --------------------------------------------------------------------------------------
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
    unit_cost_jmd, reason, note, sale_id, pair_id, returns_move_id, undoes_move_id, upload_batch_id, supplier_id, count_id, late_sale_id, created_by, created_at)
  values (i.business_id, i.location_id, i.id, m.kind, m.bucket, m.qty_change, m.unit_price_jmd,
    m.unit_cost_jmd, nullif(btrim(m.reason), ''), nullif(btrim(m.note), ''), m.sale_id, m.pair_id, m.returns_move_id,
    m.undoes_move_id, m.upload_batch_id, m.supplier_id, m.count_id, m.late_sale_id, m.created_by, coalesce(m.created_at, now()))
  returning * into r;
  update partners.stock_item set
    on_hand = on_hand + case when m.bucket = 'for_sale' then m.qty_change else 0 end,
    faulty_on_hand = faulty_on_hand + case when m.bucket = 'faulty' then m.qty_change else 0 end
  where id = i.id;
  return r;
end $$;

-- How many of p_qty, sold at p_at, a later count already misses. Those go back in before the sale takes them out, so the count stays as counted.
create function partners.counted_since(p_item uuid, p_qty integer, p_at timestamptz) returns integer language sql stable set search_path = '' as $$
  select case
    when exists (select 1 from partners.stock_count_line l join partners.stock_count c on c.id = l.count_id and c.status = 'finished'
        where l.stock_item_id = p_item and l.counted_at > p_at and (l.qty = l.expected or exists (select 1 from partners.stock_move m
          where m.count_id = l.count_id and m.stock_item_id = l.stock_item_id and not exists (select 1 from partners.stock_move u where u.undoes_move_id = m.id))))
      or exists (select 1 from partners.stock_move m where m.stock_item_id = p_item and m.kind = 'correction' and m.count_id is null and m.late_sale_id is null
        and m.created_at > p_at and not exists (select 1 from partners.stock_move u where u.undoes_move_id = m.id)) then p_qty
    -- A count that's still running is held against what the app had; that can't go below 0.
    else coalesce((select greatest(0, p_qty - l.expected) from partners.stock_count_line l join partners.stock_count c on c.id = l.count_id and c.status = 'counting'
        where l.stock_item_id = p_item and l.counted_at > p_at), 0) end;
$$;

-- The one place a sale is written. p_at null = sold now. p_force = a manager records one that didn't fit: what's missing is added first.
-- p_actor sold it; p_by sent or recorded it. The caller has checked who they are.
create function partners.post_sale(p_actor uuid, p_by uuid, p_business uuid, p_location uuid, p_lines jsonb, p_note text, p_at timestamptz, p_sent timestamptz, p_force boolean, p_key text)
returns jsonb language plpgsql set search_path = '' as $$
declare l record; i partners.stock_item; m partners.stock_move; v_sale uuid; v_short jsonb := '[]'; v_total numeric := 0; v_items jsonb := '[]'; v_n int; h partners.hold; v_held integer; v_own integer; v_free integer;
  v_plus integer; v_archived uuid[];
begin
  perform partners.need_open_location(p_business, p_location);
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then perform partners.fail('422', 'lines', 'Add a part first.'); end if;
  v_n := jsonb_array_length(p_lines);
  if v_n = 0 then perform partners.fail('422', 'lines', 'Add a part first.'); end if;
  if v_n > 50 then perform partners.fail('422', 'lines', 'A sale can have 50 parts at most.'); end if;
  if (select count(distinct x ->> 'itemId') from jsonb_array_elements(p_lines) x) <> v_n then
    perform partners.fail('422', 'lines', 'The same part is in the list twice.');
  end if;
  if p_force then
    -- An archived part comes back just for this; the count ends at 0 and it's put away again.
    perform 1 from partners.stock_item x where x.business_id = p_business and x.id in (select (e ->> 'itemId')::uuid from jsonb_array_elements(p_lines) e) order by x.id for update;
    with back as (update partners.stock_item x set archived_at = null where x.business_id = p_business and x.archived_at is not null
      and x.id in (select (e ->> 'itemId')::uuid from jsonb_array_elements(p_lines) e) returning x.id) select array_agg(id) into v_archived from back;
  end if;
  -- Lock and check every line first, in id order.
  for l in select (x ->> 'itemId')::uuid as item, (x ->> 'qty')::integer as qty, (x ->> 'price')::numeric as price, nullif(x ->> 'holdId', '')::uuid as hold
           from jsonb_array_elements(p_lines) x order by 1 loop
    perform partners.need_qty(l.qty);
    i := partners.lock_item(p_business, l.item);
    if i.location_id <> p_location then perform partners.fail('422', 'other_shop', format('%s is in another shop.', i.name), jsonb_build_object('itemId', i.id)); end if;
    if l.price < 0 then perform partners.fail('422', 'price', 'The price can''t be below 0.', jsonb_build_object('itemId', i.id)); end if;
    -- A sale from a hold may take what that hold keeps. Everything else must be free.
    h := null;
    if l.hold is not null then
      select * into h from partners.hold x where x.id = l.hold and x.business_id = p_business and x.stock_item_id = i.id for update;
      if h.id is null or h.status <> 'held' then
        -- One that's already sold can't be refused because its hold ended meanwhile.
        if p_at is null then perform partners.fail('409', 'hold_ended', 'This hold has ended.', jsonb_build_object('itemId', i.id, 'holdId', l.hold)); end if;
        h := null;
      end if;
    end if;
    if coalesce(l.price, h.price_jmd, i.price_jmd) is null then perform partners.fail('422', 'price', format('Enter a price for %s.', i.name), jsonb_build_object('itemId', i.id)); end if;
    if not p_force then
      v_own := case when h.until > clock_timestamp() then h.qty else 0 end;
      v_held := partners.held_qty(i.id) - v_own;
      v_free := least(i.on_hand, greatest(0, i.on_hand - v_held - v_own) + v_own);
      v_plus := case when p_at is null then 0 else partners.counted_since(i.id, l.qty, p_at) end;
      if l.qty - v_plus > v_free then v_short := v_short || jsonb_build_object('itemId', i.id, 'onHand', i.on_hand, 'held', v_held, 'free', v_free); end if;
    end if;
  end loop;
  if jsonb_array_length(v_short) > 0 then
    perform partners.fail('409', 'below_zero', case when v_n = 1 and (v_short -> 0 ->> 'free')::int < (v_short -> 0 ->> 'onHand')::int then format('%s free to sell. %s held for customers.', v_short -> 0 ->> 'free', v_short -> 0 ->> 'held')
      when v_n = 1 then format('Only %s in stock. Record the delivery first, or correct the count.', v_short -> 0 ->> 'onHand')
      else 'Some parts are short. Nothing was sold.' end, jsonb_build_object('lines', v_short));
  end if;
  insert into partners.sale (business_id, location_id, note, created_by, created_at, sent_at, request_key)
    values (p_business, p_location, nullif(btrim(p_note), ''), p_actor, coalesce(p_at, now()), case when p_at is not null then p_sent end, split_part(p_key, '|', 1)) returning id into v_sale;
  update partners.hold set status = 'sold', customer_name = null, customer_phone = null, ended_by = p_actor, ended_at = clock_timestamp()
    where business_id = p_business and location_id = p_location and status = 'held' and id in (select nullif(x ->> 'holdId', '')::uuid from jsonb_array_elements(p_lines) x);
  -- Moves follow the order on screen; every item is already locked.
  for l in select (x ->> 'itemId')::uuid as item, (x ->> 'qty')::integer as qty, coalesce((x ->> 'price')::numeric, (select o.price_jmd from partners.hold o where o.id = nullif(x ->> 'holdId', '')::uuid)) as price
           from jsonb_array_elements(p_lines) with ordinality t(x, n) order by n loop
    select * into i from partners.stock_item where id = l.item;
    if p_at is not null then
      v_plus := partners.counted_since(i.id, l.qty, p_at);
      m := null;
      m.reason := case when v_plus > 0 then 'Counted after this sale' else 'Missing from the count' end;
      if p_force then v_plus := greatest(v_plus, l.qty - i.on_hand); end if;
      if v_plus > 0 then
        m.stock_item_id := i.id; m.kind := 'correction'; m.bucket := 'for_sale'; m.qty_change := v_plus; m.unit_cost_jmd := i.cost_jmd;
        m.late_sale_id := v_sale; m.created_by := p_by; m.created_at := p_at;
        perform partners.post_move(m);
      end if;
      -- A number counted after the sale already misses it: the count is held against what the app has now.
      update partners.stock_count_line x set expected = greatest(0, x.expected + v_plus - l.qty) from partners.stock_count c
        where c.id = x.count_id and c.status = 'counting' and x.stock_item_id = i.id and x.counted_at > p_at;
    end if;
    m := null;
    m.stock_item_id := i.id; m.kind := 'sold'; m.bucket := 'for_sale'; m.qty_change := -l.qty; m.sale_id := v_sale;
    m.unit_price_jmd := round(coalesce(l.price, i.price_jmd), 2); m.unit_cost_jmd := i.cost_jmd; m.created_by := p_actor; m.created_at := p_at;
    m := partners.post_move(m);
    v_total := v_total + l.qty * m.unit_price_jmd;
    v_items := v_items || (partners.counts_json(i.id) || jsonb_build_object('moveId', m.id));
  end loop;
  update partners.stock_item set archived_at = now() where id = any (v_archived) and on_hand = 0 and faulty_on_hand = 0;
  return jsonb_build_object('saleId', v_sale, 'total', v_total, 'items', v_items);
end $$;

-- p_ago = seconds since it was sold, for one that waited on the device. That one is never refused for its count: it waits in late_sale instead.
drop function partners.record_sale(uuid, uuid, uuid, jsonb, text, text);
create function partners.record_sale(p_actor uuid, p_business uuid, p_location uuid, p_lines jsonb, p_note text, p_key text, p_ago double precision default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_key text := split_part(p_key, '|', 1); v_at timestamptz := now() - make_interval(secs => greatest(0, p_ago)); v_late uuid;
begin
  perform partners.need_member(p_actor, p_business, 'staff');
  v := partners.claim_request(p_actor, p_key, 'sale');
  if v is not null then return v; end if;
  -- Sent before, however long ago.
  select jsonb_build_object('saleId', s.id, 'total', (select sum(-m.qty_change * m.unit_price_jmd) from partners.stock_move m where m.sale_id = s.id)) into v
    from partners.sale s where s.created_by = p_actor and s.request_key = v_key;
  if v is null then select jsonb_build_object('saleId', s.sale_id, 'lateId', s.id) into v from partners.late_sale s where s.created_by = p_actor and s.request_key = v_key; end if;
  if v is null and p_ago is null then
    v := partners.post_sale(p_actor, p_actor, p_business, p_location, p_lines, p_note, null, null, false, p_key);
  elsif v is null then
    begin
      v := partners.post_sale(p_actor, p_actor, p_business, p_location, p_lines, p_note, v_at, now(), false, p_key);
    exception when sqlstate 'PT409' then
      insert into partners.late_sale (business_id, location_id, lines, note, sold_at, created_by, request_key)
        values (p_business, p_location, p_lines, nullif(btrim(p_note), ''), v_at, p_actor, v_key) returning id into v_late;
      v := jsonb_build_object('saleId', null, 'lateId', v_late);
    end;
  end if;
  return partners.finish_request(p_actor, p_key, v);
end $$;

-- 3. Needs attention ------------------------------------------------------------------------------
-- As things are now, not as they were when it arrived.
create function partners.list_late_sales(p_actor uuid, p_business uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.read_role(p_actor, p_business);
  return jsonb_build_object('sales', (select coalesce(jsonb_agg(x.j order by x.sold_at, x.id), '[]') from (
    select s.id, s.sold_at, jsonb_build_object('id', s.id, 'shopId', s.location_id, 'shopClosed', o.status = 'closed', 'at', s.sold_at, 'sentAt', s.sent_at, 'who', partners.person_name(s.created_by), 'note', s.note,
      'total', (select sum((e ->> 'qty')::integer * coalesce((e ->> 'price')::numeric, i.price_jmd, 0)) from jsonb_array_elements(s.lines) e join partners.stock_item i on i.id = (e ->> 'itemId')::uuid),
      'lines', (select jsonb_agg(jsonb_build_object('itemId', i.id, 'name', i.name, 'brand', i.brand, 'partNumber', i.part_number, 'qty', q.qty, 'price', coalesce((t.e ->> 'price')::numeric, i.price_jmd),
          'onHand', i.on_hand, 'held', partners.held_qty(i.id), 'archived', i.archived_at is not null, 'missing', greatest(0, q.qty - i.on_hand, partners.counted_since(i.id, q.qty, s.sold_at))) order by t.n)
        from jsonb_array_elements(s.lines) with ordinality t(e, n) cross join lateral (select (t.e ->> 'qty')::integer as qty) q join partners.stock_item i on i.id = (t.e ->> 'itemId')::uuid)) as j
    from partners.late_sale s join partners.location o on o.id = s.location_id
    where s.business_id = p_business and s.status = 'waiting' order by s.sold_at, s.id limit 200) x));
end $$;

create function partners.lock_late_sale(p_business uuid, p_sale uuid) returns partners.late_sale language plpgsql set search_path = '' as $$
declare s partners.late_sale;
begin
  select * into s from partners.late_sale x where x.id = p_sale and x.business_id = p_business for update;
  if s.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that sale.'); end if;
  if s.status <> 'waiting' then perform partners.fail('409', 'late_done', 'Someone already sorted this out.'); end if;
  return s;
end $$;

create function partners.record_late_sale(p_actor uuid, p_business uuid, p_sale uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; s partners.late_sale;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'record_late_sale');
  if v is not null then return v; end if;
  s := partners.lock_late_sale(p_business, p_sale);
  v := partners.post_sale(s.created_by, p_actor, p_business, s.location_id, s.lines, s.note, s.sold_at, s.sent_at, true, s.request_key);
  update partners.late_sale set status = 'recorded', ended_by = p_actor, ended_at = clock_timestamp(), sale_id = (v ->> 'saleId')::uuid where id = s.id;
  return partners.finish_request(p_actor, p_key, v);
end $$;

create function partners.remove_late_sale(p_actor uuid, p_business uuid, p_sale uuid, p_reason text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; s partners.late_sale;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'remove_late_sale');
  if v is not null then return v; end if;
  if nullif(btrim(p_reason), '') is null then perform partners.fail('422', 'reason', 'Say why.'); end if;
  s := partners.lock_late_sale(p_business, p_sale);
  update partners.late_sale set status = 'removed', ended_by = p_actor, ended_at = clock_timestamp(), reason = btrim(p_reason) where id = s.id;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('id', s.id));
end $$;

-- 4. The list a device keeps ----------------------------------------------------------------------
-- The parts of the open shops, 1,000 at a time by id. With p_since only what changed, and gone = no longer sold here. Never a cost, a supplier or a customer.
create function partners.kept_parts(p_actor uuid, p_business uuid, p_since timestamptz, p_after uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_next uuid; v_from timestamptz := p_since - interval '5 minutes';
begin
  perform partners.read_role(p_actor, p_business);
  with r as (
    select i.*, row_number() over (order by i.id) as n from partners.stock_item i join partners.location o on o.id = i.location_id and o.status = 'open'
    where i.business_id = p_business and (p_after is null or i.id > p_after) and (p_since is not null or i.archived_at is null)
      and (p_since is null or i.updated_at > v_from or exists (select 1 from partners.hold h where h.stock_item_id = i.id
        and (h.changed_at > v_from or h.ended_at > v_from or (h.until > v_from and h.until <= now()))))
    order by i.id limit 1001)
  select coalesce(jsonb_agg(case when r.archived_at is not null then jsonb_build_object('id', r.id, 'gone', true) else jsonb_build_object('id', r.id, 'shopId', r.location_id, 'name', r.name, 'brand', r.brand,
      'partNumber', r.part_number, 'condition', r.condition, 'price', r.price_jmd, 'sku', r.sku, 'barcode', r.barcode, 'shelfSpot', r.shelf_spot, 'onHand', r.on_hand, 'held', partners.held_qty(r.id)) end order by r.n) filter (where r.n <= 1000), '[]'),
    case when max(r.n) > 1000 then (array_agg(r.id) filter (where r.n = 1000))[1] end into v_rows, v_next from r;
  return jsonb_build_object('at', now(), 'parts', v_rows, 'next', v_next, 'shops', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'address', o.address, 'parish', o.parish, 'phone', o.phone) order by o.created_at, o.id), '[]')
    from partners.location o where o.business_id = p_business and o.status = 'open'));
end $$;

-- 5. Undo: the correction goes with its sale ------------------------------------------------------
create or replace function partners.reverse_moves(p_actor uuid, p_business uuid, p_moves uuid[], p_reason text)
returns jsonb language plpgsql set search_path = '' as $$
declare v_item uuid; o partners.stock_move; m partners.stock_move; v_items jsonb := '[]'; v_pair uuid; v_l uuid;
begin
  for v_l in select distinct x.location_id from partners.stock_move x where x.id = any (p_moves) order by 1 loop
    perform partners.need_open_location(p_business, v_l);
  end loop;
  for v_item in select distinct x.stock_item_id from partners.stock_move x where x.id = any (p_moves) order by 1 loop
    perform partners.lock_item(p_business, v_item);
  end loop;
  -- Checked after the locks, so two undos at once can't both pass.
  if exists (select 1 from partners.stock_move u where u.undoes_move_id = any (p_moves)) then
    perform partners.fail('409', 'already_undone', 'This was already undone.');
  end if;
  if exists (select 1 from partners.stock_move b where b.returns_move_id = any (p_moves)
             and not exists (select 1 from partners.stock_move u where u.undoes_move_id = b.id)) then
    perform partners.fail('409', 'has_return', 'Undo the return first.');
  end if;
  if (select count(distinct x.pair_id) from partners.stock_move x where x.id = any (p_moves)) > 0 then v_pair := gen_random_uuid(); end if;
  -- What was added for an offline sale goes last: its parts are back by then.
  -- Take stock out before putting it back, so a pair never passes through a wrong count.
  for o in select * from partners.stock_move x where x.id = any (p_moves) order by (x.late_sale_id is not null), x.qty_change desc, x.seq loop
    m := null;
    m.stock_item_id := o.stock_item_id; m.kind := 'undo'; m.bucket := o.bucket; m.qty_change := -o.qty_change;
    m.unit_price_jmd := o.unit_price_jmd; m.unit_cost_jmd := o.unit_cost_jmd; m.reason := p_reason;
    m.pair_id := v_pair; m.undoes_move_id := o.id; m.created_by := p_actor;
    perform partners.post_move(m);
  end loop;
  select jsonb_agg(partners.counts_json(q.stock_item_id)) into v_items
    from (select distinct x.stock_item_id from partners.stock_move x where x.id = any (p_moves)) q;
  return jsonb_build_object('items', v_items);
end $$;

create or replace function partners.undo_move(p_actor uuid, p_business uuid, p_move uuid, p_reason text, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; o partners.stock_move; v_ids uuid[];
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'undo_move');
  if v is not null then return v; end if;
  if nullif(btrim(p_reason), '') is null then perform partners.fail('422', 'reason', 'Say why.'); end if;
  select * into o from partners.stock_move where id = p_move and business_id = p_business;
  if o.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that.'); end if;
  if o.kind = 'undo' then perform partners.fail('409', 'is_an_undo', 'An undo can''t be undone. Record the right move instead.'); end if;
  if o.late_sale_id is not null then perform partners.fail('409', 'with_sale', 'Undo the sale instead.', jsonb_build_object('saleId', o.late_sale_id)); end if;
  if o.sale_id is not null then select array_agg(x.id) into v_ids from partners.stock_move x where x.id = o.id or (x.late_sale_id = o.sale_id and x.stock_item_id = o.stock_item_id);
  elsif o.pair_id is null then v_ids := array[o.id];
  else select array_agg(x.id) into v_ids from partners.stock_move x where x.pair_id = o.pair_id; end if;
  return partners.finish_request(p_actor, p_key, partners.reverse_moves(p_actor, p_business, v_ids, p_reason));
end $$;

create or replace function partners.undo_sale(p_actor uuid, p_business uuid, p_sale uuid, p_reason text, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_ids uuid[];
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'undo_sale');
  if v is not null then return v; end if;
  if nullif(btrim(p_reason), '') is null then perform partners.fail('422', 'reason', 'Say why.'); end if;
  if not exists (select 1 from partners.sale s where s.id = p_sale and s.business_id = p_business) then
    perform partners.fail('404', 'not_found', 'We couldn''t find that sale.');
  end if;
  -- Lock the parts first, then see which lines are still standing.
  perform 1 from partners.stock_item i where i.id in (select x.stock_item_id from partners.stock_move x where x.sale_id = p_sale) order by i.id for update;
  select array_agg(x.id) into v_ids from partners.stock_move x where (x.sale_id = p_sale or x.late_sale_id = p_sale)
    and not exists (select 1 from partners.stock_move u where u.undoes_move_id = x.id);
  if v_ids is null then perform partners.fail('409', 'already_undone', 'This was already undone.'); end if;
  return partners.finish_request(p_actor, p_key, partners.reverse_moves(p_actor, p_business, v_ids, p_reason));
end $$;

-- 6. Functions that now know about offline sales --------------------------------------------------
-- A number is as old as its count, not as its connection: that says which offline sales it already misses.
create or replace function partners.save_count(p_actor uuid, p_business uuid, p_count uuid, p_item uuid, p_set integer, p_add integer, p_was integer, p_key text, p_ago double precision default 0)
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
    values (c.id, i.id, c.location_id, p_business, v_qty, i.on_hand, coalesce((select max(m.seq) from partners.stock_move m where m.stock_item_id = i.id), 0), p_actor, clock_timestamp() - make_interval(secs => greatest(0, p_ago)))
    on conflict (count_id, stock_item_id) do update set qty = excluded.qty, expected = excluded.expected, after_seq = excluded.after_seq,
      counted_by = excluded.counted_by, counted_at = excluded.counted_at;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('itemId', i.id, 'qty', v_qty));
end $$;

-- What was sold before the number was counted is in the number already, also when it arrived later.
create or replace function partners.count_rows(p_count uuid)
returns table (item_id uuid, name text, brand text, part_number text, qty integer, expected integer, diff integer, will_be integer, again boolean, since jsonb, cost numeric)
language sql stable set search_path = '' as $$
  select i.id, i.name, i.brand, i.part_number, l.qty, l.expected, l.qty - l.expected, i.on_hand + l.qty - l.expected,
    coalesce(s.fixed, false) or i.on_hand + l.qty - l.expected < 0, s.kinds, i.cost_jmd
  from partners.stock_count_line l join partners.stock_item i on i.id = l.stock_item_id and i.archived_at is null
    left join lateral (
      select jsonb_object_agg(k.kind, k.n) as kinds, bool_or(k.kind in ('correction', 'undo')) as fixed
      from (select m.kind, sum(abs(m.qty_change)) as n from partners.stock_move m
        where m.stock_item_id = l.stock_item_id and m.seq > l.after_seq and m.bucket = 'for_sale' and m.late_sale_id is null
          and not (m.kind = 'sold' and m.created_at < l.counted_at and exists (select 1 from partners.sale s where s.id = m.sale_id and s.sent_at is not null)) group by m.kind) k) s on true
  where l.count_id = p_count;
$$;

create or replace function partners.home_tiles(p_actor uuid, p_business uuid, p_shop uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_role text;
begin
  v_role := partners.read_role(p_actor, p_business);
  return partners.stock_summary(p_business, p_shop) || jsonb_build_object('count', partners.running_count(p_business, p_shop), 'holds', partners.hold_totals(p_business, p_shop),
      'late', (select count(*) from partners.late_sale s where s.business_id = p_business and (p_shop is null or s.location_id = p_shop) and s.status = 'waiting'))
    || case when v_role = 'staff' then '{}' else jsonb_build_object('added', (select count(*) from jsonb_array_elements(partners.asks_json(p_business, null)) a where a ->> 'state' = 'added')) end;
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
  if exists (select 1 from partners.late_sale s where s.location_id = p_shop and s.status = 'waiting') then perform partners.fail('409', 'late_sales', 'Offline sales in this shop need attention first.'); end if;
  update partners.location set status = 'closed' where id = p_shop;
  update partners.stock_count set status = 'thrown_away', ended_by = p_actor, ended_at = clock_timestamp() where location_id = p_shop and status = 'counting';
  update partners.hold set status = 'let_go', customer_name = null, customer_phone = null, ended_by = p_actor, ended_at = clock_timestamp() where location_id = p_shop and status = 'held';
  return partners.finish_request(p_actor, p_key, jsonb_build_object('shopId', p_shop));
end $$;

create or replace function partners.move_json(m partners.stock_move, p_cost boolean) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'at', m.created_at, 'kind', m.kind, 'bucket', m.bucket, 'qty', m.qty_change, 'price', m.unit_price_jmd,
    'reason', m.reason, 'note', m.note, 'shopId', m.location_id, 'who', partners.person_name(m.created_by),
    'item', (select jsonb_build_object('id', i.id, 'name', i.name, 'sku', i.sku, 'partNumber', i.part_number) from partners.stock_item i where i.id = m.stock_item_id),
    'otherShopId', case when m.kind in ('transfer_out', 'transfer_in') then
      (select o.location_id from partners.stock_move o where o.pair_id = m.pair_id and o.id <> m.id limit 1) end,
    'saleId', m.sale_id, 'lateSaleId', m.late_sale_id,
    'saleParts', case when m.sale_id is not null then (select count(*) from partners.stock_move o where o.sale_id = m.sale_id) end,
    'returned', case when m.kind = 'sold' then (select coalesce(sum(r.qty_change), 0) from partners.stock_move r where r.returns_move_id = m.id
      and not exists (select 1 from partners.stock_move u where u.undoes_move_id = r.id)) end,
    'undoneAt', (select u.created_at from partners.stock_move u where u.undoes_move_id = m.id),
    'undoes', (select jsonb_build_object('id', o.id, 'kind', o.kind, 'at', o.created_at) from partners.stock_move o where o.id = m.undoes_move_id),
    'supplier', (select jsonb_build_object('id', s.id, 'name', s.name) from partners.supplier s where s.id = m.supplier_id))
    || case when p_cost then jsonb_build_object('cost', m.unit_cost_jmd, 'countId', m.count_id) else '{}' end;
$$;

create or replace function partners.get_sale(p_actor uuid, p_business uuid, p_sale uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_role text; s partners.sale;
begin
  v_role := partners.read_role(p_actor, p_business);
  select * into s from partners.sale x where x.id = p_sale and x.business_id = p_business;
  if s.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that sale.'); end if;
  return (select jsonb_build_object('id', s.id, 'at', s.created_at, 'sentAt', s.sent_at, 'who', partners.person_name(s.created_by), 'shopId', s.location_id, 'note', s.note,
      'total', sum(-m.qty_change * m.unit_price_jmd), 'lines', jsonb_agg(partners.move_json(m, v_role <> 'staff') order by m.seq),
      'undoBlocked', case
        when bool_and(exists (select 1 from partners.stock_move u where u.undoes_move_id = m.id)) then 'already_undone'
        when bool_or(exists (select 1 from partners.stock_move r where r.returns_move_id = m.id
          and not exists (select 1 from partners.stock_move u where u.undoes_move_id = r.id))) then 'has_return' end)
    from partners.stock_move m where m.sale_id = s.id);
end $$;

-- 7. Only the server can call these ---------------------------------------------------------------
revoke all on function partners.counted_since(uuid, integer, timestamptz), partners.post_sale(uuid, uuid, uuid, uuid, jsonb, text, timestamptz, timestamptz, boolean, text), partners.lock_late_sale(uuid, uuid),
  partners.record_sale(uuid, uuid, uuid, jsonb, text, text, double precision), partners.list_late_sales(uuid, uuid), partners.record_late_sale(uuid, uuid, uuid, text),
  partners.remove_late_sale(uuid, uuid, uuid, text, text), partners.kept_parts(uuid, uuid, timestamptz, uuid)
  from public, anon, authenticated, service_role;
grant execute on function partners.record_sale(uuid, uuid, uuid, jsonb, text, text, double precision), partners.list_late_sales(uuid, uuid), partners.record_late_sale(uuid, uuid, uuid, text),
  partners.remove_late_sale(uuid, uuid, uuid, text, text), partners.kept_parts(uuid, uuid, timestamptz, uuid) to service_role;
notify pgrst, 'reload schema';
