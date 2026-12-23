-- Roam Plug Partners: change many prices at once, and a price history.
-- Plan: docs/plans/plug-partners-auto-parts.md §16.12, rules P1-43 to P1-53.
-- Everything new is extra, so the live app and server keep working until theirs are out.
-- Undo: drop the new functions, then the two tables. The replaced functions are in 20261222150509 (load_upload),
-- 20261222155044 (list_stock), 20261222234943 (edit_item) and 20261223004755 (list_labels).

-- 1. Tables ---------------------------------------------------------------------------------------
-- One bulk change. "typed" = every price was typed by hand; "undo" = it put another change back.
create table partners.price_change (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references partners.business (id),
  how text not null check (how in ('raise', 'lower', 'typed', 'undo')),
  by_percent numeric(5, 2) check (by_percent > 0 and by_percent <= 500),
  by_amount numeric(12, 2) check (by_amount > 0),
  round_to integer check (round_to in (1, 10, 50, 100)),
  parts integer not null check (parts > 0),
  undoes_id uuid unique,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (id, business_id),
  foreign key (undoes_id, business_id) references partners.price_change (id, business_id),
  constraint price_change_undo_points_back check ((how = 'undo') = (undoes_id is not null)),
  constraint price_change_says_how check (case when how in ('raise', 'lower') then num_nonnulls(by_percent, by_amount) = 1 and round_to is not null
    else num_nonnulls(by_percent, by_amount, round_to) = 0 end)
);
create index price_change_business_idx on partners.price_change (business_id, created_at desc, id desc);

-- Every price that changed, whoever or whatever changed it. Empty = no price.
create table partners.price_log (
  id bigint generated always as identity primary key,
  business_id uuid not null,
  location_id uuid not null,
  stock_item_id uuid not null,
  old_jmd numeric(12, 2) check (old_jmd >= 0),
  new_jmd numeric(12, 2) check (new_jmd >= 0),
  source text not null check (source in ('edit', 'upload', 'bulk', 'undo')),
  change_id uuid,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  foreign key (stock_item_id, location_id, business_id) references partners.stock_item (id, location_id, business_id),
  foreign key (change_id, business_id) references partners.price_change (id, business_id),
  unique (change_id, stock_item_id),
  constraint price_log_is_a_change check (old_jmd is distinct from new_jmd),
  constraint price_log_bulk_has_a_change check ((source in ('bulk', 'undo')) = (change_id is not null))
);
create index price_log_item_idx on partners.price_log (stock_item_id, id desc);

do $$
declare t text;
begin
  foreach t in array array['price_change', 'price_log'] loop
    execute format('alter table partners.%I enable row level security', t);
    execute format('revoke all on partners.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on partners.%I to service_role', t);
    execute format('create trigger %I before update or delete on partners.%I for each row execute function partners.refuse_change()', t || '_append_only', t);
    execute format('create trigger %I before truncate on partners.%I for each statement execute function partners.refuse_change()', t || '_no_truncate', t);
  end loop;
end $$;

-- 2. One price at a time: by hand and by stock list --------------------------------------------------
-- Call it before the item is updated, with the item locked. The same price again isn't a change.
create function partners.note_price(p_item uuid, p_new numeric, p_actor uuid, p_source text) returns void language sql set search_path = '' as $$
  insert into partners.price_log (business_id, location_id, stock_item_id, old_jmd, new_jmd, source, created_by)
  select i.business_id, i.location_id, i.id, i.price_jmd, round(p_new, 2), p_source, p_actor
  from partners.stock_item i where i.id = p_item and i.price_jmd is distinct from round(p_new, 2);
$$;

-- The same as before, and it notes the price.
create or replace function partners.edit_item(p_actor uuid, p_business uuid, p_item uuid, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; i partners.stock_item; v_dup uuid; v_sku text; v_barcode text;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'edit_item');
  if v is not null then return v; end if;
  select * into i from partners.stock_item x where x.id = p_item and x.business_id = p_business;
  if i.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that part.'); end if;
  perform partners.need_open_location(p_business, i.location_id);
  perform partners.need_supplier(p_business, nullif(d ->> 'supplierId', '')::uuid);
  perform partners.lock_new_items(i.location_id);
  i := partners.lock_item(p_business, p_item);
  v_sku := coalesce(nullif(btrim(d ->> 'sku'), ''), i.sku);
  v_barcode := case when d ? 'barcode' then nullif(btrim(d ->> 'barcode'), '') else i.barcode end;
  select x.id into v_dup from partners.stock_item x
    where x.location_id = i.location_id and x.id <> i.id and (upper(x.sku) = upper(v_sku) or x.barcode = v_barcode) limit 1;
  if v_dup is not null then perform partners.fail('409', 'duplicate_item', 'Already in your stock.', jsonb_build_object('itemId', v_dup)); end if;
  if d ? 'price' then perform partners.note_price(i.id, (d ->> 'price')::numeric, p_actor, 'edit'); end if;
  update partners.stock_item x set
    part_master_id = case when d ? 'partMasterId' then nullif(d ->> 'partMasterId', '')::uuid else x.part_master_id end,
    name = case when d ? 'name' then btrim(d ->> 'name') else x.name end,
    brand = case when d ? 'brand' then nullif(btrim(d ->> 'brand'), '') else x.brand end,
    part_number = case when d ? 'partNumber' then nullif(btrim(d ->> 'partNumber'), '') else x.part_number end,
    condition = case when d ? 'condition' then d ->> 'condition' else x.condition end,
    part_type = case when d ? 'partType' then nullif(d ->> 'partType', '') else x.part_type end,
    price_jmd = case when d ? 'price' then round((d ->> 'price')::numeric, 2) else x.price_jmd end,
    cost_jmd = case when d ? 'cost' then round((d ->> 'cost')::numeric, 2) else x.cost_jmd end,
    shelf_spot = case when d ? 'shelfSpot' then nullif(btrim(d ->> 'shelfSpot'), '') else x.shelf_spot end,
    low_stock_at = case when d ? 'lowStockAt' then (d ->> 'lowStockAt')::integer else x.low_stock_at end,
    supplier_id = case when d ? 'supplierId' then nullif(d ->> 'supplierId', '')::uuid else x.supplier_id end,
    reorder_off = case when d ? 'reorder' then not (d ->> 'reorder')::boolean else x.reorder_off end,
    sku = v_sku, barcode = v_barcode
  where x.id = i.id;
  return partners.finish_request(p_actor, p_key, partners.counts_json(i.id));
end $$;

-- The same as before, and it notes the price.
create or replace function partners.load_upload(p_actor uuid, p_business uuid, p_batch uuid, p_key text, p_no_links integer[] default '{}')
returns jsonb language plpgsql security definer set search_path = '' set enable_seqscan = off as $$
declare v jsonb; b partners.upload_batch; r partners.upload_row; d jsonb; i partners.stock_item; m partners.stock_move;
  v_ids uuid[]; v_loaded int := 0; v_skipped int := 0; v_count int; v_cost numeric;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'load_upload');
  if v is not null then return v; end if;
  select * into b from partners.upload_batch where id = p_batch and business_id = p_business for update;
  if b.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that file.'); end if;
  perform partners.need_open_location(p_business, b.location_id);
  perform partners.lock_new_items(b.location_id);
  if b.status = 'loaded' or exists (select 1 from partners.upload_batch x
      where x.location_id = b.location_id and x.file_fingerprint = b.file_fingerprint and x.status = 'loaded') then
    perform partners.fail('409', 'already_loaded', 'You already loaded this file here.');
  end if;
  if b.status <> 'checked' then perform partners.fail('409', 'not_checked', 'This file isn''t checked yet.'); end if;

  update partners.upload_row set part_master_id = null where batch_id = b.id and row_no = any (coalesce(p_no_links, '{}'));
  perform partners.skip_repeated_rows(b.id);

  perform 1 from partners.stock_item x where x.location_id = b.location_id order by x.id for update;

  for r in select * from partners.upload_row where batch_id = b.id and result <> 'skipped' order by row_no loop
    d := r.data;
    v_count := (d ->> 'count')::integer;
    v_cost := round((d ->> 'cost')::numeric, 2);
    v_ids := partners.match_upload_row(b.location_id, b.id, d);
    if cardinality(v_ids) > 1 then
      update partners.upload_row set result = 'skipped', problem = 'This matches more than one of your parts' where batch_id = b.id and row_no = r.row_no;
      continue;
    end if;
    if v_ids is null then
      insert into partners.stock_item (business_id, location_id, part_master_id, name, brand, part_number, condition, part_type,
        price_jmd, cost_jmd, shelf_spot, sku, barcode, low_stock_at, created_by)
      values (p_business, b.location_id, (select p.id from public.part_master p where p.id = r.part_master_id and p.catalog_decision = 'confirmed'),
        btrim(d ->> 'name'), nullif(btrim(d ->> 'brand'), ''), nullif(btrim(d ->> 'partNumber'), ''),
        coalesce(nullif(d ->> 'condition', ''), 'new'), nullif(d ->> 'partType', ''), round((d ->> 'price')::numeric, 2), v_cost,
        nullif(btrim(d ->> 'shelfSpot'), ''), coalesce(nullif(btrim(d ->> 'sku'), ''), partners.new_sku(b.location_id)),
        nullif(btrim(d ->> 'barcode'), ''), (d ->> 'lowStockAt')::integer, p_actor)
      returning * into i;
    else
      if d ->> 'price' is not null then perform partners.note_price(v_ids[1], (d ->> 'price')::numeric, p_actor, 'upload'); end if;
      update partners.stock_item x set
        part_master_id = coalesce(x.part_master_id, (select p.id from public.part_master p where p.id = r.part_master_id and p.catalog_decision = 'confirmed')),
        name = coalesce(nullif(btrim(d ->> 'name'), ''), x.name), brand = coalesce(nullif(btrim(d ->> 'brand'), ''), x.brand),
        part_number = coalesce(nullif(btrim(d ->> 'partNumber'), ''), x.part_number), condition = coalesce(nullif(d ->> 'condition', ''), x.condition),
        part_type = coalesce(nullif(d ->> 'partType', ''), x.part_type), price_jmd = coalesce(round((d ->> 'price')::numeric, 2), x.price_jmd),
        cost_jmd = coalesce(v_cost, x.cost_jmd), shelf_spot = coalesce(nullif(btrim(d ->> 'shelfSpot'), ''), x.shelf_spot),
        barcode = coalesce(nullif(btrim(d ->> 'barcode'), ''), x.barcode),
        low_stock_at = coalesce((d ->> 'lowStockAt')::integer, x.low_stock_at), archived_at = null
      where x.id = v_ids[1] returning * into i;
    end if;
    if v_count <> i.on_hand then
      m := null;
      m.stock_item_id := i.id; m.bucket := 'for_sale'; m.qty_change := v_count - i.on_hand; m.unit_cost_jmd := i.cost_jmd;
      m.kind := case when v_ids is null then 'received' else 'correction' end;
      m.reason := 'Spreadsheet upload'; m.upload_batch_id := b.id; m.created_by := p_actor;
      perform partners.post_move(m);
    end if;
    update partners.upload_row set stock_item_id = i.id, result = case when v_ids is null then 'new' else 'updated' end
      where batch_id = b.id and row_no = r.row_no;
    v_loaded := v_loaded + 1;
  end loop;
  select count(*) into v_skipped from partners.upload_row where batch_id = b.id and result = 'skipped';
  update partners.upload_batch set status = 'loaded', loaded_at = now(), rows_total = v_loaded + v_skipped,
    rows_loaded = v_loaded, rows_skipped = v_skipped where id = b.id;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('batchId', b.id, 'loaded', v_loaded, 'skipped', v_skipped));
end $$;

-- 3. Reading ----------------------------------------------------------------------------------------
-- f also takes supplier, and openOnly: not the parts of closed shops.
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

-- f also takes change: the parts of one price change.
create or replace function partners.list_labels(p_actor uuid, p_business uuid, f jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_total bigint; v_after int := coalesce((f ->> 'after')::int, 0); v_shelf text := case when f ? 'shelf' then partners.shelf_key(f ->> 'shelf') end;
begin
  perform partners.read_role(p_actor, p_business);
  with hit as (
    select i, row_number() over (order by lower(i.name), i.id) as n, count(*) over () as total from partners.stock_item i
    where i.business_id = p_business and i.location_id = (f ->> 'shop')::uuid and i.archived_at is null
      and (f -> 'ids' is null or i.id in (select x::uuid from jsonb_array_elements_text(f -> 'ids') x))
      and (not coalesce((f ->> 'noBarcode')::boolean, false) or i.barcode is null)
      and (not coalesce((f ->> 'noShelf')::boolean, false) or partners.shelf_key(i.shelf_spot) = '')
      and (f ->> 'change' is null or exists (select 1 from partners.price_log p where p.change_id = (f ->> 'change')::uuid and p.stock_item_id = i.id))
      and (v_shelf is null or partners.shelf_key(i.shelf_spot) = v_shelf))
  select coalesce(jsonb_agg(jsonb_build_object('itemId', (h.i).id, 'name', (h.i).name, 'brand', (h.i).brand, 'partNumber', (h.i).part_number,
      'price', (h.i).price_jmd, 'onHand', (h.i).on_hand, 'code', partners.label_code(h.i)) order by h.n) filter (where h.n > v_after and h.n <= v_after + 100), '[]'),
    count(*) into v_rows, v_total from hit h;
  return jsonb_build_object('labels', v_rows, 'total', v_total, 'next', case when v_total > v_after + 100 then v_after + 100 end);
end $$;

-- The parts to change: by p_ids, or everything Stock shows for f (keep the conditions the same as list_stock's).
-- Archived parts and closed shops are left out. By name, 5,000 at most; total says how many there are.
-- For f only the ids come: Stock asks each time a filter changes.
create function partners.price_parts(p_actor uuid, p_business uuid, p_ids uuid[], f jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
      and (f ->> 'condition' is null or i.condition = f ->> 'condition')
      and (f ->> 'partType' is null or i.part_type = f ->> 'partType')
      and (f ->> 'supplier' is null or i.supplier_id = (f ->> 'supplier')::uuid)
    order by lower(i.name), i.id limit 5000)
  select case when p_ids is null then coalesce(jsonb_agg(h.id order by h.n), '[]') else coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'brand', h.brand, 'partNumber', h.part_number, 'shopId', h.location_id,
      'price', h.price_jmd, 'cost', h.cost_jmd) order by h.n), '[]') end, coalesce(max(h.total), 0) into v_rows, v_total from hit h;
  return jsonb_build_object(case when p_ids is null then 'ids' else 'parts' end, v_rows, 'total', v_total);
end $$;

create function partners.price_change_json(c partners.price_change) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'at', c.created_at, 'who', partners.person_name(c.created_by), 'how', c.how, 'percent', c.by_percent, 'amount', c.by_amount,
    'round', c.round_to, 'parts', c.parts,
    'undoes', (select jsonb_build_object('id', o.id, 'at', o.created_at) from partners.price_change o where o.id = c.undoes_id),
    'undone', (select jsonb_build_object('id', u.id, 'at', u.created_at, 'who', partners.person_name(u.created_by), 'parts', u.parts) from partners.price_change u where u.undoes_id = c.id));
$$;

create function partners.list_price_changes(p_actor uuid, p_business uuid, p_after_at timestamptz, p_after_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_next jsonb;
begin
  perform partners.need_reports(p_actor, p_business);
  with r as (
    select c, row_number() over (order by c.created_at desc, c.id desc) as n from partners.price_change c
    where c.business_id = p_business and (p_after_id is null or (c.created_at, c.id) < (p_after_at, p_after_id))
    order by c.created_at desc, c.id desc limit 51)
  select coalesce(jsonb_agg(partners.price_change_json(r.c) order by r.n) filter (where r.n <= 50), '[]'),
    case when max(r.n) > 50 then (jsonb_agg(jsonb_build_object('afterAt', (r.c).created_at::text, 'afterId', (r.c).id)) filter (where r.n = 50)) -> 0 end
    into v_rows, v_next from r;
  return jsonb_build_object('changes', v_rows, 'next', v_next);
end $$;

-- One change and its parts, 100 at a time. now = today's price; shops = where its parts are.
create function partners.get_price_change(p_actor uuid, p_business uuid, p_change uuid, p_after integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c partners.price_change; v_rows jsonb; v_after integer := coalesce(p_after, 0);
begin
  perform partners.need_reports(p_actor, p_business);
  select * into c from partners.price_change x where x.id = p_change and x.business_id = p_business;
  if c.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that price change.'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('itemId', r.id, 'name', r.name, 'brand', r.brand, 'partNumber', r.part_number, 'shopId', r.location_id,
      'old', r.old_jmd, 'new', r.new_jmd, 'now', r.price_jmd, 'archived', r.archived_at is not null) order by r.n), '[]') into v_rows
  from (select i.*, l.old_jmd, l.new_jmd, row_number() over (order by lower(i.name), i.id) as n
    from partners.price_log l join partners.stock_item i on i.id = l.stock_item_id where l.change_id = c.id order by lower(i.name), i.id offset v_after limit 100) r;
  return partners.price_change_json(c) || jsonb_build_object('items', v_rows, 'next', case when c.parts > v_after + 100 then v_after + 100 end,
    'shops', (select jsonb_agg(distinct l.location_id) from partners.price_log l where l.change_id = c.id));
end $$;

create function partners.price_history(p_actor uuid, p_business uuid, p_item uuid, p_before bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_next bigint;
begin
  perform partners.need_reports(p_actor, p_business);
  if not exists (select 1 from partners.stock_item i where i.id = p_item and i.business_id = p_business) then perform partners.fail('404', 'not_found', 'We couldn''t find that part.'); end if;
  with r as (
    select l.*, row_number() over (order by l.id desc) as n from partners.price_log l
    where l.stock_item_id = p_item and (p_before is null or l.id < p_before) order by l.id desc limit 51)
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'at', r.created_at, 'who', partners.person_name(r.created_by), 'old', r.old_jmd, 'new', r.new_jmd,
      'source', r.source, 'changeId', r.change_id, 'others', (select c.parts - 1 from partners.price_change c where c.id = r.change_id)) order by r.n) filter (where r.n <= 50), '[]'),
    case when max(r.n) > 50 then min(r.id) filter (where r.n = 50) end into v_rows, v_next from r;
  return jsonb_build_object('prices', v_rows, 'next', v_next);
end $$;

-- 4. Changing ---------------------------------------------------------------------------------------
-- d: how, percent or amount, round, items [{ id, was, price }]: 1 to 5,000, all or nothing. What was on screen is what is saved.
-- Locks, as everywhere: shops, then parts by id.
create function partners.change_prices(p_actor uuid, p_business uuid, d jsonb, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_n integer; v_ids uuid[]; v_found integer; v_moved integer; v_gone integer; c partners.price_change; v_how text := d ->> 'how';
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'change_prices');
  if v is not null then return v; end if;
  v_n := jsonb_array_length(d -> 'items');
  if v_n is null or v_n not between 1 and 5000 then perform partners.fail('422', 'items', 'Change 1 to 5,000 prices at a time.'); end if;
  select array_agg(distinct x.id) into v_ids from jsonb_to_recordset(d -> 'items') x (id uuid);
  if cardinality(v_ids) <> v_n then perform partners.fail('422', 'items', 'The same part is in the list twice.'); end if;
  if exists (select 1 from jsonb_to_recordset(d -> 'items') x (id uuid, was numeric, price numeric) where x.price is null or x.price < 0 or round(x.price, 2) is not distinct from x.was) then
    perform partners.fail('422', 'price', 'Every new price must be a new one.');
  end if;
  perform 1 from partners.location l where l.id in (select i.location_id from partners.stock_item i where i.id = any (v_ids) and i.business_id = p_business) order by l.id for share;
  perform 1 from partners.stock_item i where i.id = any (v_ids) and i.business_id = p_business order by i.id for update;
  select count(*), count(*) filter (where i.archived_at is not null or l.status <> 'open'),
      count(*) filter (where i.archived_at is null and l.status = 'open' and i.price_jmd is distinct from x.was) into v_found, v_gone, v_moved
    from jsonb_to_recordset(d -> 'items') x (id uuid, was numeric) join partners.stock_item i on i.id = x.id and i.business_id = p_business join partners.location l on l.id = i.location_id;
  if v_found <> v_n then perform partners.fail('404', 'not_found', 'We couldn''t find that part.'); end if;
  if v_moved + v_gone > 0 then
    perform partners.fail('409', 'prices_moved', concat_ws(' ',
      case when v_moved = 1 then '1 price changed since you opened this.' when v_moved > 1 then format('%s prices changed since you opened this.', v_moved) end,
      case when v_gone = 1 then '1 part is no longer in stock.' when v_gone > 1 then format('%s parts are no longer in stock.', v_gone) end, 'Check the list.'),
      jsonb_build_object('moved', v_moved, 'gone', v_gone));
  end if;
  insert into partners.price_change (business_id, how, by_percent, by_amount, round_to, parts, created_by)
    values (p_business, v_how, (d ->> 'percent')::numeric, (d ->> 'amount')::numeric, (d ->> 'round')::integer, v_n, p_actor) returning * into c;
  insert into partners.price_log (business_id, location_id, stock_item_id, old_jmd, new_jmd, source, change_id, created_by)
    select i.business_id, i.location_id, i.id, i.price_jmd, round(x.price, 2), 'bulk', c.id, p_actor
    from jsonb_to_recordset(d -> 'items') x (id uuid, price numeric) join partners.stock_item i on i.id = x.id;
  update partners.stock_item i set price_jmd = l.new_jmd from partners.price_log l where l.change_id = c.id and i.id = l.stock_item_id;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('id', c.id, 'parts', v_n));
end $$;

-- Puts back every price that is still the one this change set. A part changed since, or in a shop that closed, keeps its price.
create function partners.undo_prices(p_actor uuid, p_business uuid, p_change uuid, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; c partners.price_change; u partners.price_change; v_back uuid[];
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'undo_prices');
  if v is not null then return v; end if;
  select * into c from partners.price_change x where x.id = p_change and x.business_id = p_business for update;
  if c.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that price change.'); end if;
  if c.how = 'undo' then perform partners.fail('409', 'is_an_undo', 'This one already put prices back.'); end if;
  if exists (select 1 from partners.price_change x where x.undoes_id = c.id) then perform partners.fail('409', 'already_undone', 'These prices were already put back.'); end if;
  perform 1 from partners.location l where l.id in (select g.location_id from partners.price_log g where g.change_id = c.id) order by l.id for share;
  perform 1 from partners.stock_item i where i.id in (select g.stock_item_id from partners.price_log g where g.change_id = c.id) order by i.id for update;
  select array_agg(i.id) into v_back from partners.price_log g join partners.stock_item i on i.id = g.stock_item_id join partners.location l on l.id = i.location_id and l.status = 'open'
    where g.change_id = c.id and i.price_jmd is not distinct from g.new_jmd;
  if v_back is null then perform partners.fail('409', 'all_moved', 'All of these were changed since.'); end if;
  insert into partners.price_change (business_id, how, parts, undoes_id, created_by) values (p_business, 'undo', cardinality(v_back), c.id, p_actor) returning * into u;
  insert into partners.price_log (business_id, location_id, stock_item_id, old_jmd, new_jmd, source, change_id, created_by)
    select g.business_id, g.location_id, g.stock_item_id, g.new_jmd, g.old_jmd, 'undo', u.id, p_actor from partners.price_log g where g.change_id = c.id and g.stock_item_id = any (v_back);
  update partners.stock_item i set price_jmd = l.new_jmd from partners.price_log l where l.change_id = u.id and i.id = l.stock_item_id;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('id', u.id, 'back', cardinality(v_back), 'kept', c.parts - cardinality(v_back)));
end $$;

-- 5. Only the server can call these ---------------------------------------------------------------
revoke all on function partners.note_price(uuid, numeric, uuid, text), partners.price_change_json(partners.price_change),
  partners.price_parts(uuid, uuid, uuid[], jsonb), partners.list_price_changes(uuid, uuid, timestamptz, uuid), partners.get_price_change(uuid, uuid, uuid, integer),
  partners.price_history(uuid, uuid, uuid, bigint), partners.change_prices(uuid, uuid, jsonb, text), partners.undo_prices(uuid, uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function
  partners.price_parts(uuid, uuid, uuid[], jsonb), partners.list_price_changes(uuid, uuid, timestamptz, uuid), partners.get_price_change(uuid, uuid, uuid, integer),
  partners.price_history(uuid, uuid, uuid, bigint), partners.change_prices(uuid, uuid, jsonb, text), partners.undo_prices(uuid, uuid, uuid, text)
  to service_role;
notify pgrst, 'reload schema';
