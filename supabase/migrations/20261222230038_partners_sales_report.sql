-- Roam Plug Partners: the Sales report, Not selling, and the rows for the stock and moves downloads.
-- Plan: docs/plans/plug-partners-auto-parts.md §16.6, rules P1-9 to P1-17. Read-only: no table is added or changed.
-- Owners and managers only, also while the business is suspended. Only the server can call these.
-- Undo: drop the functions below; no data is changed by this file.

create function partners.need_reports(p_actor uuid, p_business uuid) returns void language plpgsql stable set search_path = '' as $$
begin
  if partners.read_role(p_actor, p_business) = 'staff' then
    perform partners.fail('403', 'not_allowed', 'Only owners and managers can do this.');
  end if;
end $$;

-- Days are Jamaica days, whatever clock the phone has.
create function partners.day_start(p_day date) returns timestamptz language sql immutable set search_path = '' as $$
  select p_day::timestamp at time zone 'America/Jamaica';
$$;
create function partners.today() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'America/Jamaica')::date;
$$;

-- What was sold and what came back, one line each, returns below 0. Anything undone never happened.
create function partners.sold_lines(p_business uuid, p_from date, p_to date, p_shop uuid)
returns table (stock_item_id uuid, sale_id uuid, day date, parts integer, sales numeric, profit numeric, no_cost boolean)
language sql stable set search_path = '' as $$
  select m.stock_item_id, m.sale_id, (m.created_at at time zone 'America/Jamaica')::date, -m.qty_change, -m.qty_change * m.unit_price_jmd,
    -m.qty_change * (m.unit_price_jmd - m.unit_cost_jmd), m.unit_cost_jmd is null
  from partners.stock_move m
  where m.business_id = p_business and m.kind in ('sold', 'returned')
    and m.created_at >= partners.day_start(p_from) and m.created_at < partners.day_start(p_to + 1)
    and (p_shop is null or m.location_id = p_shop)
    and not exists (select 1 from partners.stock_move u where u.undoes_move_id = m.id);
$$;

-- A missing cost is never 0: those parts stay in sales, are left out of profit, and are counted.
create function partners.sales_totals(p_business uuid, p_from date, p_to date, p_shop uuid) returns jsonb language sql stable set search_path = '' as $$
  with l as materialized (select * from partners.sold_lines(p_business, p_from, p_to, p_shop)),
    gap as (select sum(l.parts) as parts, sum(l.sales) as sales from l where l.no_cost group by l.stock_item_id)
  select jsonb_build_object('sales', coalesce(sum(l.sales), 0), 'profit', sum(l.profit), 'parts', coalesce(sum(l.parts), 0),
    'saleCount', count(distinct l.sale_id), 'returnedParts', coalesce(-sum(l.parts) filter (where l.parts < 0), 0),
    'returnedMoney', coalesce(-sum(l.sales) filter (where l.parts < 0), 0),
    'noCostParts', (select coalesce(sum(abs(gap.parts)), 0) from gap), 'noCostMoney', (select coalesce(sum(gap.sales), 0) from gap))
  from l;
$$;

create function partners.need_dates(p_from date, p_to date) returns void language plpgsql set search_path = '' as $$
begin
  if p_from is null or p_to is null or p_from > p_to then perform partners.fail('422', 'dates', 'Check the dates.'); end if;
  if p_to - p_from > 365 then perform partners.fail('422', 'dates', 'Pick 366 days or fewer.'); end if;
end $$;

create function partners.sales_report(p_actor uuid, p_business uuid, p_from date, p_to date, p_before_from date, p_before_to date, p_shop uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_unit text; v_bars jsonb; v_money jsonb; v_count jsonb; v_gaps jsonb;
begin
  perform partners.need_reports(p_actor, p_business);
  perform partners.need_dates(p_from, p_to);
  if (p_before_from is null) <> (p_before_to is null) then perform partners.fail('422', 'dates', 'Check the dates.'); end if;
  if p_before_from is not null then perform partners.need_dates(p_before_from, p_before_to); end if;

  -- One bar a day up to 31 days, a week up to 92, then a month. Weeks start on Monday.
  v_unit := case when p_to - p_from < 31 then 'day' when p_to - p_from < 92 then 'week' else 'month' end;
  with l as materialized (select * from partners.sold_lines(p_business, p_from, p_to, p_shop)),
    b as (
      select s::date as start, (s + ('1 ' || v_unit)::interval)::date - 1 as finish
      from generate_series(date_trunc(v_unit, p_from::timestamp), p_to::timestamp, ('1 ' || v_unit)::interval) s),
    added as (select date_trunc(v_unit, l.day::timestamp)::date as start, sum(l.sales) as sales from l group by 1),
    items as (
      select l.stock_item_id as id, i.name, i.brand, i.location_id, i.archived_at is not null as archived, sum(l.parts) as parts, sum(l.sales) as sales,
        sum(l.profit) as profit, coalesce(sum(l.parts) filter (where l.no_cost), 0) as gap
      from l join partners.stock_item i on i.id = l.stock_item_id group by l.stock_item_id, i.id),
    ranked as (
      select x.*, row_number() over (order by x.sales desc, x.parts desc, lower(x.name), x.id) as by_money,
        row_number() over (order by x.parts desc, x.sales desc, lower(x.name), x.id) as by_count,
        jsonb_build_object('itemId', x.id, 'name', x.name, 'brand', x.brand, 'shopId', x.location_id, 'parts', x.parts, 'sales', x.sales,
          'profit', x.profit, 'archived', x.archived) as shown
      from items x where x.parts > 0)
  select
    (select jsonb_agg(jsonb_build_object('from', greatest(b.start, p_from), 'to', least(b.finish, p_to), 'sales', coalesce(added.sales, 0)) order by b.start)
      from b left join added using (start)),
    (select coalesce(jsonb_agg(r.shown order by r.by_money), '[]') from ranked r where r.by_money <= 10),
    (select coalesce(jsonb_agg(r.shown order by r.by_count), '[]') from ranked r where r.by_count <= 10),
    (select coalesce(jsonb_agg(jsonb_build_object('itemId', g.id, 'name', g.name) order by lower(g.name), g.id), '[]')
      from (select x.id, x.name from items x where x.gap <> 0 order by lower(x.name), x.id limit 20) g)
  into v_bars, v_money, v_count, v_gaps;

  return jsonb_build_object('totals', partners.sales_totals(p_business, p_from, p_to, p_shop),
    'before', case when p_before_from is not null then partners.sales_totals(p_business, p_before_from, p_before_to, p_shop) end,
    'bars', v_bars, 'bestByMoney', v_money, 'bestByCount', v_count, 'noCostItems', v_gaps);
end $$;

-- In stock now, already in stock when the period began, and nothing sold since. The most money on the shelf first, unknown costs last.
create function partners.not_selling(p_actor uuid, p_business uuid, p_days integer, p_shop uuid, p_after_key numeric, p_after_id uuid, p_limit integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_start timestamptz := partners.day_start(partners.today() - coalesce(p_days, 60) + 1);
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100); v_rows jsonb; v_next jsonb; v_totals jsonb;
begin
  perform partners.need_reports(p_actor, p_business);
  with since as materialized (
    -- A move and its undo cancel out, so neither counts.
    select m.stock_item_id, sum(m.qty_change) filter (where m.bucket = 'for_sale') as change, bool_or(m.kind = 'sold') as sold
    from partners.stock_move m
    where m.business_id = p_business and m.created_at >= v_start and m.kind <> 'undo'
      and not exists (select 1 from partners.stock_move u where u.undoes_move_id = m.id)
    group by m.stock_item_id),
  still as materialized (
    select i.id, i.name, i.brand, i.location_id, i.on_hand, i.on_hand * i.cost_jmd as tied_up
    from partners.stock_item i left join since s on s.stock_item_id = i.id
    where i.business_id = p_business and (p_shop is null or i.location_id = p_shop) and i.archived_at is null and i.on_hand > 0
      and i.on_hand - coalesce(s.change, 0) > 0 and not coalesce(s.sold, false)),
  page as (
    select s.*, coalesce(s.tied_up, -1) as k, row_number() over (order by coalesce(s.tied_up, -1) desc, s.id desc) as n
    from still s where p_after_id is null or (coalesce(s.tied_up, -1), s.id) < (p_after_key, p_after_id)
    order by coalesce(s.tied_up, -1) desc, s.id desc limit v_limit + 1)
  select
    (select coalesce(jsonb_agg(jsonb_build_object('itemId', p.id, 'name', p.name, 'brand', p.brand, 'shopId', p.location_id, 'onHand', p.on_hand, 'tiedUp', p.tied_up,
      'lastSoldAt', (select m.created_at from partners.stock_move m where m.stock_item_id = p.id and m.kind = 'sold'
        and not exists (select 1 from partners.stock_move u where u.undoes_move_id = m.id) order by m.created_at desc, m.seq desc limit 1)) order by p.n), '[]')
      from page p where p.n <= v_limit),
    (select jsonb_build_object('afterKey', p.k::text, 'afterId', p.id) from page p where p.n = v_limit and exists (select 1 from page q where q.n > v_limit)),
    (select jsonb_build_object('items', count(*), 'tiedUp', sum(s.tied_up), 'noCostItems', count(*) filter (where s.tied_up is null)) from still s)
  into v_rows, v_next, v_totals;
  return jsonb_build_object('items', v_rows, 'next', v_next, 'totals', v_totals,
    'inStock', exists (select 1 from partners.stock_item i where i.business_id = p_business and (p_shop is null or i.location_id = p_shop) and i.archived_at is null and i.on_hand > 0));
end $$;

-- f: what (stock | moves), shop, afterKey + afterId (stock), kinds[], from, to, who, item, q, afterAt + afterSeq, upTo (moves), limit.
-- The first page says how many rows there are. upTo is the newest move on the first page's list, so later moves don't shift the pages.
create function partners.download_rows(p_actor uuid, p_business uuid, f jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_next jsonb; v_total bigint; v_upto bigint := (f ->> 'upTo')::bigint; v_first boolean := f ->> 'afterId' is null and f ->> 'afterSeq' is null;
  v_limit integer := least(greatest(coalesce((f ->> 'limit')::integer, 1000), 1), 1000); v_shop uuid := (f ->> 'shop')::uuid;
  v_q text := nullif(btrim(f ->> 'q'), ''); v_from timestamptz := partners.day_start((f ->> 'from')::date); v_to timestamptz := partners.day_start((f ->> 'to')::date + 1);
begin
  perform partners.need_reports(p_actor, p_business);
  if f ->> 'what' = 'stock' then
    if v_first then
      select count(*) into v_total from partners.stock_item i where i.business_id = p_business and (v_shop is null or i.location_id = v_shop) and i.archived_at is null;
    end if;
    with r as (
      select i as item, lower(i.name) as k, i.id, row_number() over (order by lower(i.name), i.id) as n from partners.stock_item i
      where i.business_id = p_business and (v_shop is null or i.location_id = v_shop) and i.archived_at is null
        and (f ->> 'afterId' is null or (lower(i.name), i.id) > (f ->> 'afterKey', (f ->> 'afterId')::uuid))
      order by lower(i.name), i.id limit v_limit + 1)
    select coalesce(jsonb_agg(partners.item_json(r.item, true) order by r.n) filter (where r.n <= v_limit), '[]'),
      case when max(r.n) > v_limit then (jsonb_agg(jsonb_build_object('afterKey', r.k, 'afterId', r.id)) filter (where r.n = v_limit)) -> 0 end
      into v_rows, v_next from r;
  else
    if v_upto is null then
      select coalesce(max(m.seq), 0) into v_upto from partners.stock_move m where m.business_id = p_business;
    end if;
    if v_first then
      select count(*) into v_total from (
        select 1 from partners.stock_move m
        where m.business_id = p_business and m.seq <= v_upto and (f -> 'kinds' is null or (f -> 'kinds') ? m.kind)
          and (v_from is null or m.created_at >= v_from) and (v_to is null or m.created_at < v_to)
          and (f ->> 'who' is null or m.created_by = (f ->> 'who')::uuid) and (v_shop is null or m.location_id = v_shop)
          and (f ->> 'item' is null or m.stock_item_id = (f ->> 'item')::uuid)
          and (v_q is null or exists (select 1 from partners.stock_item i where i.id = m.stock_item_id
            and (i.name ilike partners.like_words(v_q) or i.sku ilike partners.like_words(v_q) or i.barcode = v_q
                 or i.part_number_norm like partners.number_norm(v_q) || '%')))
        limit 50001) x;
      if v_total > 50000 then perform partners.fail('422', 'too_many_rows', 'Too many moves for one file. Pick fewer dates.'); end if;
    end if;
    -- The same filters as partners.list_moves: the file holds what the page shows.
    with r as (
      select m as move, m.created_at, m.seq, row_number() over (order by m.created_at desc, m.seq desc) as n from partners.stock_move m
      where m.business_id = p_business and m.seq <= v_upto and (f -> 'kinds' is null or (f -> 'kinds') ? m.kind)
        and (v_from is null or m.created_at >= v_from) and (v_to is null or m.created_at < v_to)
        and (f ->> 'who' is null or m.created_by = (f ->> 'who')::uuid) and (v_shop is null or m.location_id = v_shop)
        and (f ->> 'item' is null or m.stock_item_id = (f ->> 'item')::uuid)
        and (v_q is null or exists (select 1 from partners.stock_item i where i.id = m.stock_item_id
          and (i.name ilike partners.like_words(v_q) or i.sku ilike partners.like_words(v_q) or i.barcode = v_q
               or i.part_number_norm like partners.number_norm(v_q) || '%')))
        and (f ->> 'afterSeq' is null or (m.created_at, m.seq) < ((f ->> 'afterAt')::timestamptz, (f ->> 'afterSeq')::bigint))
      order by m.created_at desc, m.seq desc limit v_limit + 1)
    select coalesce(jsonb_agg(partners.move_json(r.move, true) order by r.n) filter (where r.n <= v_limit), '[]'),
      case when max(r.n) > v_limit then (jsonb_agg(jsonb_build_object('afterAt', r.created_at::text, 'afterSeq', r.seq)) filter (where r.n = v_limit)) -> 0 end
      into v_rows, v_next from r;
  end if;
  return jsonb_build_object('rows', v_rows, 'next', v_next, 'upTo', v_upto, 'total', v_total);
end $$;

revoke all on function partners.need_reports(uuid, uuid), partners.day_start(date), partners.today(), partners.sold_lines(uuid, date, date, uuid),
  partners.sales_totals(uuid, date, date, uuid), partners.need_dates(date, date),
  partners.sales_report(uuid, uuid, date, date, date, date, uuid), partners.not_selling(uuid, uuid, integer, uuid, numeric, uuid, integer),
  partners.download_rows(uuid, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function partners.sales_report(uuid, uuid, date, date, date, date, uuid),
  partners.not_selling(uuid, uuid, integer, uuid, numeric, uuid, integer), partners.download_rows(uuid, uuid, jsonb) to service_role;
notify pgrst, 'reload schema';
