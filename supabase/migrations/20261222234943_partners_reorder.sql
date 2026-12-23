-- Roam Plug Partners: Time to reorder. Suppliers, the Ordered mark, the reorder list and the morning email.
-- Plan: docs/plans/plug-partners-auto-parts.md §16.8, rules P1-18 to P1-28.
-- Every new column can be empty or has a default, so the live app and server keep working until theirs are out.
-- Undo: unschedule the two jobs at the end, drop the new functions, then the new columns and tables. The replaced functions
-- are in 20261222150509 and 20261222155044.

-- 1. Tables ---------------------------------------------------------------------------------------
create table partners.supplier (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references partners.business (id),
  name text not null check (length(btrim(name)) between 1 and 80),
  phone text check (length(phone) <= 40),
  note text check (length(note) <= 300),
  removed_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, business_id)
);
create index supplier_business_idx on partners.supplier (business_id);
create unique index supplier_name_idx on partners.supplier (business_id, lower(btrim(name))) where removed_at is null;
create trigger supplier_updated_at before update on partners.supplier for each row execute function partners.set_updated_at();

alter table partners.stock_item
  add column supplier_id uuid,
  add column reorder_off boolean not null default false,
  add column ordered_qty integer check (ordered_qty between 1 and 100000),
  add column ordered_at timestamptz,
  add constraint stock_item_supplier_fk foreign key (supplier_id, business_id) references partners.supplier (id, business_id),
  add constraint stock_item_ordered_both check ((ordered_qty is null) = (ordered_at is null));
create index stock_item_supplier_idx on partners.stock_item (supplier_id) where supplier_id is not null;
create index stock_item_ordered_idx on partners.stock_item (business_id, ordered_at, id) where ordered_at is not null;

alter table partners.stock_move
  add column supplier_id uuid,
  add constraint stock_move_supplier_fk foreign key (supplier_id, business_id) references partners.supplier (id, business_id),
  add constraint stock_move_supplier_on_delivery check (supplier_id is null or kind = 'received');
create index stock_move_supplier_idx on partners.stock_move (supplier_id, created_at desc) where supplier_id is not null;

-- Empty = the role's own setting: on for owners, off for managers. Staff never get it.
alter table partners.member add column morning_email boolean;

-- What the last morning run saw. since = when the part became news: new on the list, or ran out.
create table partners.reorder_seen (
  stock_item_id uuid primary key references partners.stock_item (id) on delete cascade,
  state text not null check (state in ('out', 'low', 'running_out')),
  since timestamptz not null default now()
);

-- One row for each person and morning. No address and no text. sending = given to the mail service once, never again.
create table partners.morning_email (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references partners.business (id),
  member_id uuid not null references partners.member (id) on delete cascade,
  day date not null,
  new_items integer not null check (new_items > 0),
  status text not null default 'waiting' check (status in ('waiting', 'sending', 'sent', 'failed')),
  attempts integer not null default 0,
  next_try_at timestamptz not null default now(),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (member_id, day)
);
create index morning_email_waiting_idx on partners.morning_email (next_try_at) where status = 'waiting';
create index morning_email_business_idx on partners.morning_email (business_id);

do $$
declare t text;
begin
  foreach t in array array['supplier', 'reorder_seen', 'morning_email'] loop
    execute format('alter table partners.%I enable row level security', t);
    execute format('revoke all on partners.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on partners.%I to service_role', t);
  end loop;
end $$;

-- 2. Suppliers ------------------------------------------------------------------------------------
-- Holds the supplier still until the change that names it is saved. Always taken before the part.
create function partners.need_supplier(p_business uuid, p_supplier uuid) returns void language plpgsql set search_path = '' as $$
begin
  if p_supplier is null then return; end if;
  perform 1 from partners.supplier s where s.id = p_supplier and s.business_id = p_business and s.removed_at is null for share;
  if not found then
    perform partners.fail('422', 'supplier', 'Pick a supplier from the list.', '{"fieldErrors":{"supplierId":"Pick a supplier from the list."}}');
  end if;
end $$;

-- Staff pick from the names; phones, notes and the rest are for owners and managers.
create function partners.list_suppliers(p_actor uuid, p_business uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_all boolean := partners.read_role(p_actor, p_business) <> 'staff';
begin
  return jsonb_build_object('suppliers', (
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) || case when v_all then jsonb_build_object('phone', s.phone, 'note', s.note,
        'parts', (select count(*) from partners.stock_item i where i.supplier_id = s.id and i.archived_at is null),
        'lastDelivery', (select m.created_at from partners.stock_move m where m.supplier_id = s.id
          and not exists (select 1 from partners.stock_move u where u.undoes_move_id = m.id) order by m.created_at desc limit 1)) else '{}' end
      order by lower(s.name), s.id), '[]')
    from partners.supplier s where s.business_id = p_business and s.removed_at is null));
end $$;

create function partners.save_supplier(p_actor uuid, p_business uuid, p_supplier uuid, d jsonb, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; s partners.supplier; v_name text := btrim(regexp_replace(d ->> 'name', '\s+', ' ', 'g')); v_same uuid;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'save_supplier');
  if v is not null then return v; end if;
  -- One at a time for each business, so neither the name nor the 300 can slip past.
  perform pg_advisory_xact_lock(hashtextextended('partners.supplier:' || p_business::text, 0));
  if p_supplier is not null then
    select * into s from partners.supplier x where x.id = p_supplier and x.business_id = p_business and x.removed_at is null for update;
    if s.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that supplier.'); end if;
  end if;
  select x.id into v_same from partners.supplier x where x.business_id = p_business and x.removed_at is null
    and lower(btrim(x.name)) = lower(v_name) and x.id is distinct from p_supplier;
  if v_same is not null then
    perform partners.fail('409', 'duplicate_supplier', 'You already have this supplier.', jsonb_build_object('supplierId', v_same));
  end if;
  if p_supplier is null then
    if (select count(*) from partners.supplier x where x.business_id = p_business and x.removed_at is null) >= 300 then
      perform partners.fail('422', 'too_many_suppliers', 'You can have 300 suppliers at most. Remove one first.');
    end if;
    insert into partners.supplier (business_id, name, phone, note, created_by)
      values (p_business, v_name, nullif(btrim(d ->> 'phone'), ''), nullif(btrim(d ->> 'note'), ''), p_actor) returning * into s;
  else
    update partners.supplier x set
      name = case when d ? 'name' then v_name else x.name end,
      phone = case when d ? 'phone' then nullif(btrim(d ->> 'phone'), '') else x.phone end,
      note = case when d ? 'note' then nullif(btrim(d ->> 'note'), '') else x.note end
    where x.id = s.id returning * into s;
  end if;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('supplierId', s.id, 'name', s.name));
end $$;

-- Hidden from choices and taken off parts. Old deliveries keep its name.
create function partners.remove_supplier(p_actor uuid, p_business uuid, p_supplier uuid, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'remove_supplier');
  if v is not null then return v; end if;
  update partners.supplier x set removed_at = now() where x.id = p_supplier and x.business_id = p_business and x.removed_at is null;
  if not found then perform partners.fail('404', 'not_found', 'We couldn''t find that supplier.'); end if;
  perform 1 from partners.stock_item i where i.supplier_id = p_supplier order by i.id for update;
  update partners.stock_item set supplier_id = null where supplier_id = p_supplier;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('supplierId', p_supplier));
end $$;

-- 3. The list -------------------------------------------------------------------------------------
-- Sales speed is sold less returned over up to 90 days: never fewer than 14, never before the part was first stocked, and for
-- a part that is out, ending the day it ran out. A move and its undo never happened. enable_seqscan off: see match_upload_row.
create function partners.reorder_rows(p_business uuid, p_cover integer, p_shop uuid)
returns table (item_id uuid, name text, brand text, part_number text, location_id uuid, supplier_id uuid, on_hand integer, low_stock_at integer,
  cost numeric, state text, days_left integer, sold integer, suggest integer)
language sql stable set search_path = '' set enable_seqscan = off as $$
  with i as (
    select x.*,
      coalesce((select m.created_at from partners.stock_move m where m.stock_item_id = x.id and m.bucket = 'for_sale' and m.kind <> 'undo'
        and not exists (select 1 from partners.stock_move u where u.undoes_move_id = m.id) order by m.created_at, m.seq limit 1), x.created_at) as first_at,
      case when x.on_hand = 0 then (select m.created_at from partners.stock_move m where m.stock_item_id = x.id and m.bucket = 'for_sale' and m.kind <> 'undo'
        and not exists (select 1 from partners.stock_move u where u.undoes_move_id = m.id) order by m.created_at desc, m.seq desc limit 1) end as ran_out_at
    from partners.stock_item x join partners.location l on l.id = x.location_id and l.status = 'open'
    where x.business_id = p_business and (p_shop is null or x.location_id = p_shop)
      and x.archived_at is null and not x.reorder_off and x.ordered_qty is null
  ), d as (
    select i.*, (coalesce(i.ran_out_at, now()) at time zone 'America/Jamaica')::date as last_day from i
  ), s as (
    select d.*, greatest(14, least(90, d.last_day - (d.first_at at time zone 'America/Jamaica')::date + 1))::bigint as days,
      greatest(0, coalesce((select sum(-m.qty_change) from partners.stock_move m where m.stock_item_id = d.id and m.kind in ('sold', 'returned')
        and m.created_at >= partners.day_start(d.last_day - 89) and m.created_at < partners.day_start(d.last_day + 1)
        and not exists (select 1 from partners.stock_move u where u.undoes_move_id = m.id)), 0))::bigint as gone
    from d
  ), r as (
    select s.*, case
      when s.on_hand = 0 then case when s.low_stock_at > 0 or exists (select 1 from partners.stock_move m where m.stock_item_id = s.id and m.kind = 'sold'
        and m.created_at >= partners.day_start(partners.today() - 179)
        and not exists (select 1 from partners.stock_move u where u.undoes_move_id = m.id)) then 'out' end
      when s.on_hand <= s.low_stock_at then 'low'
      when s.gone >= 2 and s.on_hand * s.days <= 14 * s.gone then 'running_out' end as why
    from s
  )
  select r.id, r.name, r.brand, r.part_number, r.location_id, r.supplier_id, r.on_hand, r.low_stock_at, r.cost_jmd, r.why,
    case when r.gone > 0 then least(r.on_hand * r.days / r.gone, 100000)::integer end, r.gone::integer,
    least(100000, greatest(1, (r.gone * p_cover + r.days - 1) / r.days + coalesce(r.low_stock_at, 0) - r.on_hand))::integer
  from r where r.why is not null;
$$;

create function partners.reorder_list(p_actor uuid, p_business uuid, p_cover integer, p_shop uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_total bigint; v_suppliers jsonb;
begin
  perform partners.need_reports(p_actor, p_business);
  if p_cover is null or p_cover not in (14, 30, 60) then perform partners.fail('422', 'cover', 'Pick how long it should last.'); end if;
  with r as materialized (
    select x.*, row_number() over (order by (x.state = 'out') desc, x.days_left nulls last, lower(x.name), x.item_id) as n
    from partners.reorder_rows(p_business, p_cover, p_shop) x)
  select
    (select coalesce(jsonb_agg(jsonb_build_object('itemId', r.item_id, 'name', r.name, 'brand', r.brand, 'partNumber', r.part_number, 'shopId', r.location_id,
      'supplierId', r.supplier_id, 'onHand', r.on_hand, 'lowStockAt', r.low_stock_at, 'state', r.state, 'daysLeft', r.days_left, 'sold', r.sold,
      'suggest', r.suggest, 'cost', r.cost) order by r.n), '[]') from r where r.n <= 200),
    (select count(*) from r),
    (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'phone', s.phone) order by lower(s.name), s.id), '[]')
      from partners.supplier s where s.id in (select r.supplier_id from r where r.n <= 200))
  into v_rows, v_total, v_suppliers;
  return jsonb_build_object('items', v_rows, 'total', v_total, 'suppliers', v_suppliers,
    'ordered', (select count(*) from partners.stock_item i join partners.location l on l.id = i.location_id and l.status = 'open'
      where i.business_id = p_business and i.ordered_at is not null and (p_shop is null or i.location_id = p_shop)),
    -- False = nothing to go on yet: no sale and no low-stock level.
    'started', v_total > 0 or exists (select 1 from partners.sale s where s.business_id = p_business)
      or exists (select 1 from partners.stock_item i where i.business_id = p_business and i.archived_at is null and i.low_stock_at > 0));
end $$;

-- 4. Ordered --------------------------------------------------------------------------------------
create function partners.list_ordered(p_actor uuid, p_business uuid, p_shop uuid, p_after_at timestamptz, p_after_id uuid, p_limit integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_next jsonb; v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  perform partners.need_reports(p_actor, p_business);
  with r as (
    select i.*, row_number() over (order by i.ordered_at, i.id) as n
    from partners.stock_item i join partners.location l on l.id = i.location_id and l.status = 'open'
    where i.business_id = p_business and i.ordered_at is not null and (p_shop is null or i.location_id = p_shop)
      and (p_after_id is null or (i.ordered_at, i.id) > (p_after_at, p_after_id))
    order by i.ordered_at, i.id limit v_limit + 1)
  select coalesce(jsonb_agg(jsonb_build_object('itemId', r.id, 'name', r.name, 'brand', r.brand, 'shopId', r.location_id, 'supplierId', r.supplier_id,
      'supplier', (select s.name from partners.supplier s where s.id = r.supplier_id), 'onHand', r.on_hand, 'qty', r.ordered_qty, 'at', r.ordered_at) order by r.n)
      filter (where r.n <= v_limit), '[]'),
    case when max(r.n) > v_limit then (jsonb_agg(jsonb_build_object('afterAt', r.ordered_at::text, 'afterId', r.id)) filter (where r.n = v_limit)) -> 0 end
    into v_rows, v_next from r;
  return jsonb_build_object('items', v_rows, 'next', v_next);
end $$;

-- p_items: [{ itemId, qty }], 1 to 200, all or nothing.
create function partners.mark_ordered(p_actor uuid, p_business uuid, p_items jsonb, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; l record; i partners.stock_item; v_taken jsonb := '[]'; v_gone jsonb := '[]'; v_n integer; v_t integer; v_shop uuid;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'mark_ordered');
  if v is not null then return v; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 200 then
    perform partners.fail('422', 'items', 'Mark 1 to 200 parts at a time.');
  end if;
  v_n := jsonb_array_length(p_items);
  if (select count(distinct x ->> 'itemId') from jsonb_array_elements(p_items) x) <> v_n then
    perform partners.fail('422', 'items', 'The same part is in the list twice.');
  end if;
  for v_shop in select distinct x.location_id from partners.stock_item x where x.business_id = p_business
      and x.id in (select (y ->> 'itemId')::uuid from jsonb_array_elements(p_items) y) order by 1 loop
    perform partners.need_open_location(p_business, v_shop);
  end loop;
  for l in select (x ->> 'itemId')::uuid as item, (x ->> 'qty')::integer as qty from jsonb_array_elements(p_items) x order by 1 loop
    if l.qty is null or l.qty not between 1 and 100000 then perform partners.fail('422', 'quantity', 'Enter an amount from 1 to 100,000.'); end if;
    select * into i from partners.stock_item x where x.id = l.item and x.business_id = p_business for update;
    if i.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that part.'); end if;
    if i.archived_at is not null then v_gone := v_gone || jsonb_build_object('itemId', i.id, 'why', 'archived');
    elsif i.ordered_qty is not null then v_taken := v_taken || jsonb_build_object('itemId', i.id, 'why', 'ordered');
    else update partners.stock_item set ordered_qty = l.qty, ordered_at = now() where id = i.id; end if;
  end loop;
  v_t := jsonb_array_length(v_taken);
  if v_t > 0 or jsonb_array_length(v_gone) > 0 then
    perform partners.fail('409', case when v_t > 0 then 'already_ordered' else 'archived' end, case
      when v_t = 1 then '1 part was already ordered by someone else.' when v_t > 1 then format('%s parts were already ordered by someone else.', v_t)
      when jsonb_array_length(v_gone) = 1 then '1 part was archived.' else format('%s parts were archived.', jsonb_array_length(v_gone)) end,
      jsonb_build_object('lines', v_taken || v_gone));
  end if;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('ordered', v_n));
end $$;

-- One supplier (or none) for up to 200 parts at once, all or nothing.
create function partners.set_supplier(p_actor uuid, p_business uuid, p_items uuid[], p_supplier uuid, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_n integer; v_found integer; v_gone integer;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'set_supplier');
  if v is not null then return v; end if;
  select count(distinct x) into v_n from unnest(p_items) x;
  if v_n not between 1 and 200 then perform partners.fail('422', 'items', 'Pick 1 to 200 parts at a time.'); end if;
  perform partners.need_supplier(p_business, p_supplier);
  perform 1 from partners.stock_item i where i.id = any (p_items) and i.business_id = p_business order by i.id for update;
  select count(*), count(i.archived_at) into v_found, v_gone from partners.stock_item i where i.id = any (p_items) and i.business_id = p_business;
  if v_found <> v_n then perform partners.fail('404', 'not_found', 'We couldn''t find that part.'); end if;
  if v_gone > 0 then perform partners.fail('409', 'archived', case when v_gone = 1 then '1 part was archived.' else format('%s parts were archived.', v_gone) end); end if;
  update partners.stock_item set supplier_id = p_supplier where id = any (p_items) and business_id = p_business;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('parts', v_n));
end $$;

-- Not coming. Saying it twice is fine.
create function partners.unmark_ordered(p_actor uuid, p_business uuid, p_item uuid, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'unmark_ordered');
  if v is not null then return v; end if;
  update partners.stock_item set ordered_qty = null, ordered_at = null where id = p_item and business_id = p_business;
  if not found then perform partners.fail('404', 'not_found', 'We couldn''t find that part.'); end if;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('itemId', p_item));
end $$;

-- 5. The morning email ----------------------------------------------------------------------------
create function partners.wants_morning_email(m partners.member) returns boolean language sql immutable set search_path = '' as $$
  select m.status = 'active' and m.role <> 'staff' and coalesce(m.morning_email, m.role = 'owner');
$$;

create function partners.get_morning_email(p_actor uuid, p_business uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform partners.need_reports(p_actor, p_business);
  return (select jsonb_build_object('on', partners.wants_morning_email(m)) from partners.member m where m.business_id = p_business and m.user_id = p_actor);
end $$;

-- A person's own setting, so it also works while the business is suspended.
create function partners.set_morning_email(p_actor uuid, p_business uuid, p_on boolean, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform partners.need_member(p_actor, p_business, 'manager', true);
  v := partners.claim_request(p_actor, p_key, 'morning_email');
  if v is not null then return v; end if;
  update partners.member set morning_email = p_on where business_id = p_business and user_id = p_actor;
  return partners.finish_request(p_actor, p_key, jsonb_build_object('on', p_on));
end $$;

-- 7:00 am: what is new on each list since yesterday, and who should hear about it. Once a Jamaica day, however often it runs.
-- Someone whose last email is still waiting keeps that one: it lists everything new since then.
create function partners.prepare_morning_emails() returns integer language plpgsql security definer set search_path = '' as $$
declare v_day date := partners.today(); b record; v_new integer; v_n integer; v_all integer := 0;
begin
  insert into partners.rate_count (key, window_start, count) values ('morning-emails:prepared', partners.day_start(v_day), 1) on conflict do nothing;
  if not found then return 0; end if;
  for b in select x.id from partners.business x where x.status in ('waiting', 'approved') order by x.id loop
    begin
      create temp table if not exists morning_list (item_id uuid primary key, state text not null) on commit drop;
      truncate pg_temp.morning_list;
      insert into pg_temp.morning_list select r.item_id, r.state from partners.reorder_rows(b.id, 30, null) r;
      delete from partners.reorder_seen s using partners.stock_item i where i.id = s.stock_item_id and i.business_id = b.id
        and not exists (select 1 from pg_temp.morning_list t where t.item_id = s.stock_item_id);
      select count(*) into v_new from pg_temp.morning_list t left join partners.reorder_seen s on s.stock_item_id = t.item_id
        where s.stock_item_id is null or (t.state = 'out' and s.state <> 'out');
      insert into partners.reorder_seen as s (stock_item_id, state) select t.item_id, t.state from pg_temp.morning_list t
        on conflict (stock_item_id) do update set state = excluded.state, since = case when excluded.state = 'out' then now() else s.since end
        where s.state <> excluded.state;
      if v_new > 0 then
        insert into partners.morning_email (business_id, member_id, day, new_items)
          select b.id, m.id, v_day, v_new from partners.member m where m.business_id = b.id and partners.wants_morning_email(m)
            and not exists (select 1 from partners.morning_email e where e.member_id = m.id and e.status = 'waiting')
          on conflict do nothing;
        get diagnostics v_n = row_count; v_all := v_all + v_n;
      end if;
    exception when others then
      raise warning 'morning email: business % left out (%)', b.id, sqlstate; -- the others still get theirs
    end;
  end loop;
  return v_all;
end $$;

-- Hands over up to p_max emails and marks them sending. Everyone is checked again here. Past 500 a day the rest wait for tomorrow 7:00 am.
create function partners.take_morning_emails(p_max integer default 25) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_day timestamptz := partners.day_start(partners.today()); e record; v_out jsonb := '[]'; v_used integer; v_held integer := 0; v jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('partners.morning_emails', 0));
  select coalesce((select c.count from partners.rate_count c where c.key = 'morning-emails:sent' and c.window_start = v_day), 0) into v_used;
  for e in select x.* from partners.morning_email x where x.status = 'waiting' and x.next_try_at <= now()
      order by x.next_try_at, x.id limit least(greatest(coalesce(p_max, 25), 1), 100) loop
    if v_used >= 500 then
      update partners.morning_email set next_try_at = v_day + interval '1 day 7 hours' where status = 'waiting' and next_try_at <= now();
      get diagnostics v_held = row_count;
      exit;
    end if;
    select jsonb_build_object('id', e.id, 'businessId', b.id, 'email', u.email, 'role', m.role, 'business', b.name, 'total', q.total, 'new', q.n, 'items', q.items) into v
      from partners.member m join partners.business b on b.id = m.business_id and b.status in ('waiting', 'approved')
      join auth.users u on u.id = m.user_id and u.deleted_at is null and nullif(btrim(u.email), '') is not null
      cross join lateral (
        select count(*) as total, count(*) filter (where t.is_new) as n, jsonb_agg(jsonb_build_object('name', t.name, 'brand', t.brand, 'state', t.state,
            'left', t.on_hand, 'shop', case when t.shops > 1 then t.shop end) order by t.n) filter (where t.is_new and t.n <= 10) as items
        from (select r.name, r.brand, r.state, r.on_hand, l.name as shop, s.is_new,
            (select count(*) from partners.location o where o.business_id = b.id and o.status = 'open') as shops,
            row_number() over (order by s.is_new desc, (r.state = 'out') desc, r.days_left nulls last, lower(r.name), r.item_id) as n
          from partners.reorder_rows(b.id, 30, null) r join partners.location l on l.id = r.location_id
          cross join lateral (select exists (select 1 from partners.reorder_seen x where x.stock_item_id = r.item_id and x.since >= partners.day_start(e.day)) as is_new) s) t
      ) q
      where m.id = e.member_id and partners.wants_morning_email(m) and q.n > 0;
    if v is null then
      delete from partners.morning_email where id = e.id; -- left, turned it off, or nothing new is left to buy
    else
      update partners.morning_email set status = 'sending', attempts = attempts + 1 where id = e.id;
      v_used := v_used + 1; v_out := v_out || v;
    end if;
  end loop;
  insert into partners.rate_count as c (key, window_start, count) values ('morning-emails:sent', v_day, v_used)
    on conflict (key, window_start) do update set count = excluded.count;
  return jsonb_build_object('emails', v_out, 'held', v_held);
end $$;

-- sent, or refused (nothing went out): again after 10 minutes, then after an hour, then never. Anything unclear stays at sending.
create function partners.finish_morning_email(p_id uuid, p_sent boolean) returns void language sql security definer set search_path = '' as $$
  update partners.morning_email set
    status = case when p_sent then 'sent' when attempts >= 3 then 'failed' else 'waiting' end,
    sent_at = case when p_sent then now() end,
    next_try_at = case when p_sent then next_try_at else now() + case when attempts = 1 then interval '10 minutes' else interval '1 hour' end end
  where id = p_id and status = 'sending';
$$;

-- 6. What already existed -------------------------------------------------------------------------
-- The same functions as before with the supplier, the reorder switch and the Ordered mark added; nothing else changed.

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
    unit_cost_jmd, reason, note, sale_id, pair_id, returns_move_id, undoes_move_id, upload_batch_id, supplier_id, created_by)
  values (i.business_id, i.location_id, i.id, m.kind, m.bucket, m.qty_change, m.unit_price_jmd,
    m.unit_cost_jmd, nullif(btrim(m.reason), ''), nullif(btrim(m.note), ''), m.sale_id, m.pair_id, m.returns_move_id,
    m.undoes_move_id, m.upload_batch_id, m.supplier_id, m.created_by)
  returning * into r;
  update partners.stock_item set
    on_hand = on_hand + case when m.bucket = 'for_sale' then m.qty_change else 0 end,
    faulty_on_hand = faulty_on_hand + case when m.bucket = 'faulty' then m.qty_change else 0 end
  where id = i.id;
  return r;
end $$;

create or replace function partners.create_item(p_actor uuid, p_business uuid, p_location uuid, p_item jsonb, p_count integer, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_id uuid; v_dup uuid; v_sku text; v_barcode text; m partners.stock_move; v_supplier uuid := nullif(p_item ->> 'supplierId', '')::uuid;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, 'create_item');
  if v is not null then return v; end if;
  perform partners.need_open_location(p_business, p_location);
  if p_count is null or p_count not between 0 and 1000000 then
    perform partners.fail('422', 'quantity', 'Enter how many you have. 0 is fine.');
  end if;
  perform partners.need_supplier(p_business, v_supplier);
  perform partners.lock_new_items(p_location);
  v_sku := nullif(btrim(p_item ->> 'sku'), '');
  v_barcode := nullif(btrim(p_item ->> 'barcode'), '');
  select i.id into v_dup from partners.stock_item i
    where i.location_id = p_location and (upper(i.sku) = upper(v_sku) or i.barcode = v_barcode) limit 1;
  if v_dup is not null then
    perform partners.fail('409', 'duplicate_item', 'Already in your stock.', jsonb_build_object('itemId', v_dup));
  end if;
  insert into partners.stock_item (business_id, location_id, part_master_id, name, brand, part_number, condition, part_type,
    price_jmd, cost_jmd, shelf_spot, sku, barcode, low_stock_at, supplier_id, reorder_off, created_by)
  values (p_business, p_location, nullif(p_item ->> 'partMasterId', '')::uuid, btrim(p_item ->> 'name'),
    nullif(btrim(p_item ->> 'brand'), ''), nullif(btrim(p_item ->> 'partNumber'), ''),
    coalesce(nullif(p_item ->> 'condition', ''), 'new'), nullif(p_item ->> 'partType', ''),
    round((p_item ->> 'price')::numeric, 2), round((p_item ->> 'cost')::numeric, 2),
    nullif(btrim(p_item ->> 'shelfSpot'), ''), coalesce(v_sku, partners.new_sku(p_location)), v_barcode,
    (p_item ->> 'lowStockAt')::integer, v_supplier, not coalesce((p_item ->> 'reorder')::boolean, true), p_actor)
  returning id into v_id;
  if p_count > 0 then
    m.stock_item_id := v_id; m.kind := 'received'; m.bucket := 'for_sale'; m.qty_change := p_count;
    m.unit_cost_jmd := round((p_item ->> 'cost')::numeric, 2); m.reason := 'First count'; m.supplier_id := v_supplier; m.created_by := p_actor;
    perform partners.post_move(m);
  end if;
  return partners.finish_request(p_actor, p_key, partners.counts_json(v_id));
end $$;

-- One more argument, with a default. The old version goes, so there are never two.
drop function partners.record_move(uuid, uuid, uuid, text, integer, text, numeric, numeric, text, text, boolean, uuid, integer);
create function partners.record_move(p_actor uuid, p_business uuid, p_item uuid, p_kind text, p_qty integer,
  p_key text, p_price numeric default null, p_cost numeric default null, p_reason text default null, p_note text default null,
  p_sellable boolean default true, p_returns_move uuid default null, p_expected integer default null,
  p_supplier uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_role text; i partners.stock_item; m partners.stock_move; s partners.stock_move; r partners.stock_move; v_back integer;
begin
  if p_kind is null or p_kind not in ('received', 'returned', 'correction') then
    perform partners.fail('422', 'kind', 'Something went wrong. Close this and try again.');
  end if;
  v_role := partners.need_member(p_actor, p_business, case when p_kind = 'correction' then 'manager' else 'staff' end);
  if p_cost is not null and v_role = 'staff' then
    perform partners.fail('403', 'not_allowed', 'Only owners and managers can enter a cost.');
  end if;
  v := partners.claim_request(p_actor, p_key, 'move:' || p_kind);
  if v is not null then return v; end if;
  perform partners.need_open_location(p_business, x.location_id) from partners.stock_item x where x.id = p_item and x.business_id = p_business;
  if p_kind = 'received' then perform partners.need_supplier(p_business, p_supplier); end if;
  i := partners.lock_item(p_business, p_item);
  m.stock_item_id := i.id; m.kind := p_kind; m.bucket := 'for_sale'; m.reason := p_reason; m.note := p_note; m.created_by := p_actor;
  m.unit_cost_jmd := i.cost_jmd;

  if p_kind = 'received' then
    perform partners.need_qty(p_qty);
    m.qty_change := p_qty;
    if p_cost is not null then
      if p_cost < 0 then perform partners.fail('422', 'cost', 'The cost can''t be below 0.'); end if;
      update partners.stock_item set cost_jmd = round(p_cost, 2) where id = i.id;
      m.unit_cost_jmd := round(p_cost, 2);
    end if;
    -- What arrived comes off what was ordered. The part's supplier is now this one; a delivery that names none leaves it as it is.
    m.supplier_id := p_supplier;
    update partners.stock_item set supplier_id = coalesce(p_supplier, supplier_id), ordered_at = case when ordered_qty > p_qty then ordered_at end,
      ordered_qty = case when ordered_qty > p_qty then ordered_qty - p_qty end where id = i.id;
  elsif p_kind = 'returned' then
    perform partners.need_qty(p_qty);
    if nullif(btrim(p_reason), '') is null then perform partners.fail('422', 'reason', 'Pick a reason.'); end if;
    m.qty_change := p_qty;
    m.bucket := case when coalesce(p_sellable, true) then 'for_sale' else 'faulty' end;
    m.unit_price_jmd := coalesce(round(p_price, 2), i.price_jmd);
    if p_returns_move is not null then
      select * into s from partners.stock_move where id = p_returns_move and stock_item_id = i.id and kind = 'sold';
      if s.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that sale.'); end if;
      if exists (select 1 from partners.stock_move u where u.undoes_move_id = s.id) then
        perform partners.fail('409', 'sale_undone', 'That sale was undone.');
      end if;
      select coalesce(sum(b.qty_change), 0) into v_back from partners.stock_move b
        where b.returns_move_id = s.id and not exists (select 1 from partners.stock_move u where u.undoes_move_id = b.id);
      if v_back + p_qty > -s.qty_change then
        perform partners.fail('409', 'more_than_sold', format('Only %s %s sold. %s already returned.',
          -s.qty_change, case when s.qty_change = -1 then 'was' else 'were' end, v_back || case when v_back = 1 then ' is' else ' are' end));
      end if;
      m.returns_move_id := s.id; m.unit_price_jmd := s.unit_price_jmd; m.unit_cost_jmd := s.unit_cost_jmd;
    end if;
  else
    if p_qty is null or p_qty not between 0 and 1000000 then perform partners.fail('422', 'quantity', 'Enter the real count. 0 is fine.'); end if;
    if nullif(btrim(p_reason), '') is null then perform partners.fail('422', 'reason', 'Pick a reason.'); end if;
    if p_expected is null or p_expected <> i.on_hand then
      perform partners.fail('409', 'stock_changed', format('Stock changed. It''s now %s. Check the shelf again.', i.on_hand),
        jsonb_build_object('itemId', i.id, 'onHand', i.on_hand));
    end if;
    m.qty_change := p_qty - i.on_hand;
    if m.qty_change = 0 then
      return partners.finish_request(p_actor, p_key, partners.counts_json(i.id) || '{"moveId":null}');
    end if;
  end if;
  r := partners.post_move(m);
  return partners.finish_request(p_actor, p_key, partners.counts_json(i.id) || jsonb_build_object('moveId', r.id));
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
  update partners.stock_item set archived_at = null where id = v_target and archived_at is not null;
  m.stock_item_id := f.id; m.kind := 'transfer_out'; m.bucket := 'for_sale'; m.qty_change := -p_qty; m.pair_id := v_pair;
  m.unit_cost_jmd := f.cost_jmd; m.created_by := p_actor;
  perform partners.post_move(m);
  m.stock_item_id := v_target; m.kind := 'transfer_in'; m.qty_change := p_qty;
  perform partners.post_move(m);
  return partners.finish_request(p_actor, p_key,
    jsonb_build_object('from', partners.counts_json(f.id), 'to', partners.counts_json(v_target), 'pairId', v_pair));
end $$;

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

-- An archived part isn't coming.
create or replace function partners.archive_item(p_actor uuid, p_business uuid, p_item uuid, p_archive boolean, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; i partners.stock_item;
begin
  perform partners.need_member(p_actor, p_business, 'manager');
  v := partners.claim_request(p_actor, p_key, case when p_archive then 'archive_item' else 'restore_item' end);
  if v is not null then return v; end if;
  select * into i from partners.stock_item x where x.id = p_item and x.business_id = p_business;
  if i.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that part.'); end if;
  perform partners.need_open_location(p_business, i.location_id);
  select * into i from partners.stock_item x where x.id = p_item for update;
  if p_archive and (i.on_hand > 0 or i.faulty_on_hand > 0) then
    perform partners.fail('409', 'has_stock', 'Sell, correct or move the stock first.', jsonb_build_object('itemId', i.id, 'onHand', i.on_hand, 'faulty', i.faulty_on_hand));
  end if;
  update partners.stock_item set archived_at = case when p_archive then coalesce(archived_at, now()) end,
    ordered_qty = case when not p_archive then ordered_qty end, ordered_at = case when not p_archive then ordered_at end where id = i.id;
  return partners.finish_request(p_actor, p_key, partners.counts_json(i.id) || jsonb_build_object('archived', p_archive));
end $$;

-- Suppliers by name only: phones and notes are in the suppliers list.
create or replace function partners.item_json(i partners.stock_item, p_cost boolean) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', i.id, 'shopId', i.location_id, 'name', i.name, 'brand', i.brand, 'partNumber', i.part_number,
    'condition', i.condition, 'partType', i.part_type, 'price', i.price_jmd, 'shelfSpot', i.shelf_spot, 'sku', i.sku, 'barcode', i.barcode,
    'lowStockAt', i.low_stock_at, 'onHand', i.on_hand, 'faulty', i.faulty_on_hand, 'linked', i.part_master_id is not null,
    'archived', i.archived_at is not null, 'updatedAt', i.updated_at,
    'supplier', (select jsonb_build_object('id', s.id, 'name', s.name) from partners.supplier s where s.id = i.supplier_id), 'reorder', not i.reorder_off,
    'ordered', case when i.ordered_qty is not null then jsonb_build_object('qty', i.ordered_qty, 'at', i.ordered_at) end)
    || case when p_cost then jsonb_build_object('cost', i.cost_jmd) else '{}' end;
$$;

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
    || case when p_cost then jsonb_build_object('cost', m.unit_cost_jmd) else '{}' end;
$$;

create or replace function partners.clean_up() returns void language sql security definer set search_path = '' as $$
  delete from partners.request_log where created_at < now() - interval '7 days';
  delete from partners.rate_count where window_start < now() - interval '2 days';
  delete from partners.morning_email where created_at < now() - interval '30 days';
  -- Files that were checked but never loaded.
  delete from partners.upload_row r using partners.upload_batch b
    where b.id = r.batch_id and b.status in ('receiving', 'checked') and b.updated_at < now() - interval '7 days';
  update partners.upload_batch set status = 'failed' where status in ('receiving', 'checked') and updated_at < now() - interval '7 days';
$$;

-- 7. The timers -----------------------------------------------------------------------------------
-- Every 5 minutes: wake the server, only when an email is waiting.
create function private.invoke_partners_morning_email() returns bigint
language plpgsql security definer set search_path to 'public', 'extensions', 'net', 'private' as $$
declare secret text; req_id bigint;
begin
  if not exists (select 1 from partners.morning_email where status = 'waiting' and next_try_at <= now()) then return null; end if;
  select value into secret from private.fleet_ops_secrets where name = 'fleet_cron_secret';
  if secret is null or length(secret) < 8 then raise exception 'fleet_cron_secret missing'; end if;
  select net.http_post(
    url := 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1/partners/jobs/morning-email',
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Fleet-Cron-Secret', secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  ) into req_id;
  return req_id;
end $$;
alter function private.invoke_partners_morning_email() owner to postgres;
revoke all on function private.invoke_partners_morning_email() from public, anon, authenticated, service_role;
grant execute on function private.invoke_partners_morning_email() to postgres;

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron missing; the morning email is not scheduled';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname in ('partners-morning-list', 'partners-morning-email');
  perform cron.schedule('partners-morning-list', '0 12 * * *', 'select partners.prepare_morning_emails()'); -- 7:00 am in Jamaica
  perform cron.schedule('partners-morning-email', '*/5 * * * *', 'select private.invoke_partners_morning_email()');
end $$;

-- 8. Only the server can call these ---------------------------------------------------------------
revoke all on function partners.need_supplier(uuid, uuid), partners.reorder_rows(uuid, integer, uuid), partners.wants_morning_email(partners.member),
  partners.prepare_morning_emails(), partners.list_suppliers(uuid, uuid), partners.save_supplier(uuid, uuid, uuid, jsonb, text),
  partners.remove_supplier(uuid, uuid, uuid, text), partners.reorder_list(uuid, uuid, integer, uuid),
  partners.list_ordered(uuid, uuid, uuid, timestamptz, uuid, integer), partners.mark_ordered(uuid, uuid, jsonb, text), partners.set_supplier(uuid, uuid, uuid[], uuid, text),
  partners.unmark_ordered(uuid, uuid, uuid, text), partners.get_morning_email(uuid, uuid), partners.set_morning_email(uuid, uuid, boolean, text),
  partners.take_morning_emails(integer), partners.finish_morning_email(uuid, boolean),
  partners.record_move(uuid, uuid, uuid, text, integer, text, numeric, numeric, text, text, boolean, uuid, integer, uuid)
  from public, anon, authenticated, service_role;
grant execute on function partners.list_suppliers(uuid, uuid), partners.save_supplier(uuid, uuid, uuid, jsonb, text),
  partners.remove_supplier(uuid, uuid, uuid, text), partners.reorder_list(uuid, uuid, integer, uuid),
  partners.list_ordered(uuid, uuid, uuid, timestamptz, uuid, integer), partners.mark_ordered(uuid, uuid, jsonb, text), partners.set_supplier(uuid, uuid, uuid[], uuid, text),
  partners.unmark_ordered(uuid, uuid, uuid, text), partners.get_morning_email(uuid, uuid), partners.set_morning_email(uuid, uuid, boolean, text),
  partners.take_morning_emails(integer), partners.finish_morning_email(uuid, boolean),
  partners.record_move(uuid, uuid, uuid, text, integer, text, numeric, numeric, text, text, boolean, uuid, integer, uuid)
  to service_role;
notify pgrst, 'reload schema';
