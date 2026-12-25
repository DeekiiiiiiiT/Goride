-- Roam Plug Partners, P1 slice 11: Swaps and 12-month cleanup (plan §16.26).
-- Swaps: a person at Roam says which parts of a group fit in place of each other. Shops see the ones they stock.
-- Cleanup: a business closed for 12 months is deleted, once its owners were told 30 days before. One line stays.
-- Undo: unschedule partners-old-businesses and partners-closing-notice; run refuse_change again from 20261222150508,
-- admin_businesses, admin_business and admin_set_status from 20261222155044 and item_json from 20261223030735; drop the
-- functions made here, partners.cleanup_notice, public.part_swap_check and public.part_swap_group; drop the two new
-- columns of partners.business and the four new indexes. What the cleanup deleted doesn't come back.

-- 1. The checked mark -----------------------------------------------------------------------------
-- One row for each group a person looked at, and one for each part they looked at in it.
create table public.part_swap_group (
  interchange_group_id uuid primary key references public.part_interchange_group (id) on delete cascade,
  how text not null check (length(btrim(how)) between 3 and 300),
  parts integer not null check (parts >= 2), -- how many were looked at
  checked_by uuid not null,
  checked_at timestamptz not null default now()
);
create table public.part_swap_check (
  part_master_id uuid primary key references public.part_master (id) on delete cascade,
  interchange_group_id uuid not null references public.part_swap_group (interchange_group_id) on delete cascade,
  fits boolean not null
);
create index part_swap_check_group_idx on public.part_swap_check (interchange_group_id);
alter table public.part_swap_group enable row level security;
alter table public.part_swap_check enable row level security;
revoke all on table public.part_swap_group, public.part_swap_check from public, anon, authenticated, service_role;
comment on table public.part_swap_check is 'Parts a person at Roam looked at together. fits = they go in place of each other. Being in one interchange group proves nothing.';

-- The mark is about this exact part. When it changes, the mark goes and someone has to look again.
create function public.part_swap_check_drop() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.part_swap_check c where c.part_master_id = new.id;
  return null;
end $$;
revoke all on function public.part_swap_check_drop() from public, anon, authenticated, service_role;
create trigger part_swap_check_drop after update of catalog_decision, interchange_group_id, manufacturer, oem_part_number on public.part_master
  for each row when (old.catalog_decision is distinct from new.catalog_decision or old.interchange_group_id is distinct from new.interchange_group_id
    or upper(btrim(coalesce(old.manufacturer, ''))) <> upper(btrim(coalesce(new.manufacturer, '')))
    or old.oem_part_number_norm is distinct from new.oem_part_number_norm)
  execute function public.part_swap_check_drop();

-- The other parts that go in this one's place.
create function public.part_swaps(p_part uuid) returns setof uuid language sql stable security definer set search_path = '' as $$
  select b.part_master_id from public.part_swap_check a
    join public.part_swap_check b on b.interchange_group_id = a.interchange_group_id and b.part_master_id <> a.part_master_id and b.fits
    join public.part_master pa on pa.id = a.part_master_id and pa.catalog_decision = 'confirmed'
    join public.part_master pb on pb.id = b.part_master_id and pb.catalog_decision = 'confirmed'
  where a.part_master_id = p_part and a.fits;
$$;

-- 2. Dominion: the list and the answer ------------------------------------------------------------
-- What the person was looking at. If it's different by the time they answer, they look again.
create function public.swap_group_version(p_group uuid) returns text language sql stable security definer set search_path = '' as $$
  select md5(coalesce((select string_agg(p.id || ':' || coalesce(p.manufacturer, '') || ':' || coalesce(p.oem_part_number, ''), ',' order by p.id)
      from public.part_master p where p.interchange_group_id = p_group and p.catalog_decision = 'confirmed'), '')
    || '|' || coalesce((select g.checked_at::text from public.part_swap_group g where g.interchange_group_id = p_group), ''));
$$;
-- check: nobody looked yet. changed: a part came, left or changed since. checked: as it was left.
create function public.swap_groups(p_state text, p_limit integer default 100) returns jsonb language sql stable security definer set search_path = '' as $$
  with g as materialized (
    select p.interchange_group_id as id, mode() within group (order by p.name) as name, count(*) as n, count(c.part_master_id) as looked
    from public.part_master p left join public.part_swap_check c on c.part_master_id = p.id
    where p.catalog_decision = 'confirmed' and p.interchange_group_id is not null group by p.interchange_group_id having count(*) >= 2),
  r as materialized (
    select g.id, g.name, s.how, s.checked_at, s.checked_by,
      case when s.interchange_group_id is null then 'check' when g.looked < g.n or g.looked < s.parts then 'changed' else 'checked' end as state,
      (select count(distinct l.vehicle_catalog_id) from public.part_listing l where l.interchange_group_id = g.id) as cars
    from g left join public.part_swap_group s on s.interchange_group_id = g.id),
  shown as (select r.*, row_number() over (order by r.cars desc, lower(r.name), r.id) as rn from r where r.state = p_state)
  select jsonb_build_object(
    'totals', jsonb_build_object('check', (select count(*) from r where r.state = 'check'), 'checked', (select count(*) from r where r.state = 'checked'), 'changed', (select count(*) from r where r.state = 'changed')),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'cars', x.cars, 'version', public.swap_group_version(x.id), 'how', x.how, 'checkedAt', x.checked_at,
        'checkedBy', (select coalesce(nullif(btrim(u.raw_user_meta_data ->> 'name'), ''), nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), u.email) from auth.users u where u.id = x.checked_by),
        'parts', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'maker', p.manufacturer, 'partNumber', p.oem_part_number, 'kind', p.part_kind, 'fits', c.fits) order by p.part_kind desc, lower(p.manufacturer), p.oem_part_number)
          from public.part_master p left join public.part_swap_check c on c.part_master_id = p.id where p.interchange_group_id = x.id and p.catalog_decision = 'confirmed')) order by x.rn)
      from shown x where x.rn <= least(greatest(coalesce(p_limit, 100), 1), 200)), '[]'));
$$;

-- p_fit: the parts that go in place of each other. None: they were looked at and don't. Left out (null): take the check back.
create function public.set_part_swap_check(p_actor uuid, p_group uuid, p_fit uuid[], p_how text, p_version text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_ids uuid[]; v_fit uuid[];
begin
  if p_actor is null then raise exception 'who is asking?' using errcode = 'PT403'; end if;
  perform 1 from public.part_interchange_group g where g.id = p_group for update;
  if not found then raise exception 'That group is gone. Look again.' using errcode = 'PT404', detail = '{"code":"gone"}'; end if;
  -- Held still until this is saved, so a part can't change under the mark.
  select array_agg(x.id) into v_ids from (select p.id from public.part_master p where p.interchange_group_id = p_group and p.catalog_decision = 'confirmed' order by p.id for share) x;
  if public.swap_group_version(p_group) is distinct from p_version then
    raise exception 'This group changed. Look again.' using errcode = 'PT409', detail = '{"code":"changed"}';
  end if;
  if p_fit is null then
    delete from public.part_swap_group g where g.interchange_group_id = p_group;
    return jsonb_build_object('state', 'check');
  end if;
  select coalesce(array_agg(distinct f), '{}') into v_fit from unnest(p_fit) f;
  if coalesce(cardinality(v_ids), 0) < 2 or not v_fit <@ v_ids then
    raise exception 'This group changed. Look again.' using errcode = 'PT409', detail = '{"code":"changed"}';
  end if;
  if cardinality(v_fit) = 1 then raise exception 'Pick at least 2 parts.' using errcode = 'PT422', detail = '{"code":"parts"}'; end if;
  if length(btrim(coalesce(p_how, ''))) not between 3 and 300 then raise exception 'Say how you know.' using errcode = 'PT422', detail = '{"code":"how"}'; end if;
  delete from public.part_swap_group g where g.interchange_group_id = p_group;
  insert into public.part_swap_group (interchange_group_id, how, parts, checked_by, checked_at) values (p_group, btrim(p_how), cardinality(v_ids), p_actor, clock_timestamp());
  insert into public.part_swap_check (part_master_id, interchange_group_id, fits) select i, p_group, i = any (v_fit) from unnest(v_ids) i
    on conflict (part_master_id) do update set interchange_group_id = excluded.interchange_group_id, fits = excluded.fits;
  return jsonb_build_object('state', 'checked');
end $$;
revoke all on function public.part_swaps(uuid) from public, anon, authenticated, service_role;
revoke all on function public.swap_group_version(uuid) from public, anon, authenticated, service_role;
revoke all on function public.swap_groups(text, integer) from public, anon, authenticated, service_role;
revoke all on function public.set_part_swap_check(uuid, uuid, uuid[], text, text) from public, anon, authenticated, service_role;
grant execute on function public.swap_groups(text, integer), public.set_part_swap_check(uuid, uuid, uuid[], text, text) to service_role;

-- 3. The shop: what it stocks that fits too -------------------------------------------------------
-- The same part listed again (used, or in another shop) or a checked swap. Never another business's, never a closed shop's.
create function partners.swap_items(i partners.stock_item) returns table (id uuid, free integer, here boolean) language sql stable set search_path = '' as $$
  select x.id, x.on_hand - partners.held_qty(x.id), x.location_id = i.location_id
  from partners.stock_item x join partners.location l on l.id = x.location_id and l.status = 'open'
  where i.part_master_id is not null and x.business_id = i.business_id and x.id <> i.id and x.archived_at is null
    -- One list of parts, so the index finds them. Lists ask this for every part that's out.
    and x.part_master_id = any (array(select i.part_master_id union all select public.part_swaps(i.part_master_id)));
$$;
create index stock_item_same_part_idx on partners.stock_item (business_id, part_master_id) where part_master_id is not null and archived_at is null;
create function partners.item_swaps(p_actor uuid, p_business uuid, p_item uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare i partners.stock_item;
begin
  perform partners.read_role(p_actor, p_business);
  select * into i from partners.stock_item x where x.id = p_item and x.business_id = p_business;
  if i.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that part.'); end if;
  return jsonb_build_object('swaps', (select coalesce(jsonb_agg(partners.item_json(x, false) order by s.n), '[]') from (
    select w.id, row_number() over (order by w.free > 0 desc, w.here desc, w.free desc, w.id) as n from partners.swap_items(i) w) s
    join partners.stock_item x on x.id = s.id where s.n <= 10));
end $$;

-- Every list says how many others fit, only for a part with none left to sell. The rest is the same as before.
create or replace function partners.item_json(i partners.stock_item, p_cost boolean) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', i.id, 'shopId', i.location_id, 'name', i.name, 'brand', i.brand, 'partNumber', i.part_number,
    'condition', i.condition, 'partType', i.part_type, 'price', i.price_jmd, 'shelfSpot', i.shelf_spot, 'sku', i.sku, 'barcode', i.barcode,
    'lowStockAt', i.low_stock_at, 'onHand', i.on_hand, 'faulty', i.faulty_on_hand, 'held', h.held, 'linked', i.part_master_id is not null,
    'archived', i.archived_at is not null, 'updatedAt', i.updated_at, 'photo', partners.item_picture(i.id, i.part_master_id),
    'supplier', (select jsonb_build_object('id', s.id, 'name', s.name) from partners.supplier s where s.id = i.supplier_id), 'reorder', not i.reorder_off,
    'ordered', case when i.ordered_qty is not null then jsonb_build_object('qty', i.ordered_qty, 'at', i.ordered_at) end)
    || case when p_cost then jsonb_build_object('cost', i.cost_jmd) else '{}' end
    || case when i.part_master_id is not null and i.archived_at is null and i.on_hand - h.held <= 0
      then jsonb_build_object('othersFit', (select count(*) from partners.swap_items(i) w where w.free > 0)) else '{}' end
  from (select partners.held_qty(i.id) as held) h;
$$;

-- 4. Old businesses: the marks --------------------------------------------------------------------
alter table partners.business alter column created_by drop not null,
  add column cleanup_started_at timestamptz,
  add column cleaned_at timestamptz,
  add constraint business_created_by_someone check (created_by is not null or cleaned_at is not null),
  add constraint business_cleanup_only_closed check ((cleanup_started_at is null or status = 'closed') and (cleaned_at is null or cleanup_started_at is not null));
create index business_closed_idx on partners.business (closed_at) where status = 'closed' and cleaned_at is null;
-- Deleting a part looks these up.
create index hold_any_item_idx on partners.hold (stock_item_id);
create index admin_action_item_idx on partners.admin_action (stock_item_id) where stock_item_id is not null;

-- "Your store's data will be deleted": one for each owner still there.
create table partners.cleanup_notice (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references partners.business (id),
  member_id uuid not null references partners.member (id) on delete cascade,
  tries integer not null default 0,
  next_try_at timestamptz not null default now(),
  sent_at timestamptz,
  gave_up_at timestamptz,
  created_at timestamptz not null default now(),
  unique (business_id, member_id),
  constraint cleanup_notice_one_ending check (sent_at is null or gave_up_at is null)
);
create index cleanup_notice_member_idx on partners.cleanup_notice (member_id);
create index cleanup_notice_waiting_idx on partners.cleanup_notice (next_try_at) where sent_at is null and gave_up_at is null;
alter table partners.cleanup_notice enable row level security;
revoke all on table partners.cleanup_notice from public, anon, authenticated, service_role;

-- Sales, moves, price changes and Roam's own actions still can't be changed or deleted. One way through: the row's own
-- business is closed and the night job has started deleting it. Only that job sets the mark.
create or replace function partners.refuse_change() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_level = 'ROW' then
    if exists (select 1 from partners.business b where b.id = old.business_id and b.status = 'closed' and b.cleanup_started_at is not null and b.cleaned_at is null) then
      if tg_table_name = 'admin_action' then
        -- Roam's own actions stay; only the written reason and the part go.
        if tg_op = 'UPDATE' and to_jsonb(new) - '{reason,stock_item_id}'::text[] = to_jsonb(old) - '{reason,stock_item_id}'::text[] then return new; end if;
      elsif tg_op = 'DELETE' then return old;
      end if;
    end if;
  end if;
  raise exception '% rows are never changed or deleted', tg_table_name using errcode = 'PT409';
end $$;
revoke all on function partners.refuse_change() from public, anon, authenticated, service_role;

-- 5. Telling the owners ---------------------------------------------------------------------------
-- The first day it can go: 12 months after closing, and 30 days after the last owner was told.
create function partners.cleanup_day(p_business uuid) returns timestamptz language sql stable set search_path = '' as $$
  select greatest(b.closed_at + interval '12 months', case
    when now() < b.closed_at + interval '12 months' - interval '30 days' then null
    else (select max(coalesce(n.sent_at, n.gave_up_at, now()) + interval '30 days') from partners.member m
      left join partners.cleanup_notice n on n.member_id = m.id where m.business_id = b.id and m.role = 'owner' and m.status = 'active') end)
  from partners.business b where b.id = p_business and b.status = 'closed' and b.cleaned_at is null;
$$;
-- They go out from 9 in the morning in Jamaica, not at night.
create function partners.queue_closing_notices() returns integer language sql security definer set search_path = '' as $$
  with n as (
    insert into partners.cleanup_notice (business_id, member_id, next_try_at)
    select b.id, m.id, greatest(now(), (date_trunc('day', now() at time zone 'UTC') + interval '14 hours') at time zone 'UTC') from partners.business b join partners.member m on m.business_id = b.id and m.role = 'owner' and m.status = 'active'
    where b.status = 'closed' and b.cleanup_started_at is null and b.closed_at + interval '12 months' - interval '30 days' <= now()
    on conflict (business_id, member_id) do nothing returning 1)
  select count(*)::integer from n;
$$;
-- Each is taken once a day, 5 days at most. The mail service drops a repeat with the same key and the same words for 24
-- hours, so the next try comes sooner than that and the date in it never moves.
create function partners.take_closing_notices(p_max integer) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  update partners.cleanup_notice n set gave_up_at = now() where n.sent_at is null and n.gave_up_at is null and n.tries >= 5 and n.next_try_at <= now();
  with t as (
    select n.id from partners.cleanup_notice n join partners.business b on b.id = n.business_id join partners.member m on m.id = n.member_id
    where n.sent_at is null and n.gave_up_at is null and n.next_try_at <= now() and b.status = 'closed' and b.cleanup_started_at is null and m.role = 'owner' and m.status = 'active'
    order by n.next_try_at, n.id limit least(greatest(coalesce(p_max, 25), 1), 100) for update of n skip locked),
  u as (update partners.cleanup_notice n set tries = n.tries + 1, next_try_at = now() + interval '22 hours 30 minutes' from t where n.id = t.id returning n.*)
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'email', w.email, 'business', b.name, 'closedOn', (b.closed_at at time zone 'America/Jamaica')::date,
      'deletesOn', (greatest(b.closed_at + interval '12 months', u.created_at + interval '30 days') at time zone 'America/Jamaica')::date)), '[]') into v
  from u join partners.business b on b.id = u.business_id join partners.member m on m.id = u.member_id join auth.users w on w.id = m.user_id;
  return v;
end $$;
create function partners.finish_closing_notice(p_id uuid, p_sent boolean) returns void language sql security definer set search_path = '' as $$
  update partners.cleanup_notice n set sent_at = case when p_sent then now() end, gave_up_at = case when not p_sent and n.tries >= 5 then now() end
  where n.id = p_id and n.sent_at is null and n.gave_up_at is null;
$$;

-- 6. The night job --------------------------------------------------------------------------------
-- Deletes at most p_max rows of one business that is already marked. Children first. Answers how many it deleted.
create function partners.clean_business(p_business uuid, p_max integer) returns integer language plpgsql security definer set search_path = '' as $$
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
      (16, 'invite', 'id', 'id'), (17, 'member', 'id', 'id'), (18, 'business_section', '(business_id, section)', 'section'), (19, 'location', 'id', 'id')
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

-- Once a night. 5,000 rows in all, and at most one business more than those already started. Safe to run again.
create function partners.clean_old_businesses(p_max integer default 5000) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_left integer := p_max; v_id uuid; v_started integer := 0; v_done integer := 0;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('partners.clean_old_businesses', 0)) then return jsonb_build_object('busy', true); end if;
  perform partners.queue_closing_notices();
  -- The oldest one that is due: a year closed, and every owner still there told 30 days ago. Reopening waits on the same row.
  select b.id into v_id from partners.business b
    where b.status = 'closed' and b.cleanup_started_at is null and b.closed_at + interval '12 months' <= now() and not exists (
      select 1 from partners.member m left join partners.cleanup_notice n on n.member_id = m.id
      where m.business_id = b.id and m.role = 'owner' and m.status = 'active' and coalesce(n.sent_at, n.gave_up_at, now()) > now() - interval '30 days')
    order by b.closed_at, b.id limit 1 for update skip locked;
  if v_id is not null then
    update partners.business b set cleanup_started_at = now() where b.id = v_id;
    v_started := 1;
  end if;
  for v_id in select b.id from partners.business b where b.cleanup_started_at is not null and b.cleaned_at is null order by b.cleanup_started_at, b.id loop
    exit when v_left <= 0;
    v_left := v_left - partners.clean_business(v_id, v_left);
    -- The last photo goes with the photo clean-up, files first. Until then the line waits.
    if v_left > 0 and not exists (select 1 from partners.photo p where p.business_id = v_id) then
      update partners.admin_action a set reason = 'Removed' where a.business_id = v_id and a.reason <> 'Removed';
      update partners.business b set name = 'Deleted business', phone = null, email = null, status_reason = null, approved_by = null, closed_by = null, created_by = null, cleaned_at = now() where b.id = v_id;
      v_done := v_done + 1;
    end if;
  end loop;
  return jsonb_build_object('started', v_started, 'deletedRows', p_max - v_left, 'finished', v_done);
end $$;

-- 7. What Roam's staff see, and reopening ---------------------------------------------------------
create function partners.cleanup_json(b partners.business) returns jsonb language sql stable set search_path = '' as $$
  select case when b.status = 'closed' then jsonb_build_object('deletesOn', case when b.cleanup_started_at is null then partners.cleanup_day(b.id) end,
    'deleting', b.cleanup_started_at is not null and b.cleaned_at is null, 'stuck', coalesce(b.cleaned_at is null and b.cleanup_started_at < now() - interval '7 days', false), 'deletedAt', b.cleaned_at) end;
$$;
create or replace function partners.admin_businesses(p_actor uuid, p_status text, p_query text, p_after_name text, p_after_id uuid, p_limit integer) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_next jsonb; v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100); v_q text := nullif(btrim(p_query), '');
begin
  perform partners.need_roam(p_actor, false);
  with r as (
    select b.*, partners.cleanup_json(b) as cleanup, row_number() over (order by lower(b.name), b.id) as n from partners.business b
    where (p_status is null or b.status = p_status) and (v_q is null or b.name ilike partners.like_words(v_q) or b.parish ilike partners.like_words(v_q))
      and (p_after_id is null or (lower(b.name), b.id) > (lower(p_after_name), p_after_id))
    order by lower(b.name), b.id limit v_limit + 1)
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'parish', r.parish, 'status', r.status, 'signedUpAt', r.created_at, 'cleanup', r.cleanup,
      'shops', (select count(*) from partners.location l where l.business_id = r.id and l.status = 'open'),
      'items', (select count(*) from partners.stock_item i where i.business_id = r.id and i.archived_at is null)) order by r.n) filter (where r.n <= v_limit), '[]'),
    case when max(r.n) > v_limit then (jsonb_agg(jsonb_build_object('afterName', r.name, 'afterId', r.id)) filter (where r.n = v_limit)) -> 0 end
    into v_rows, v_next from r;
  return jsonb_build_object('businesses', v_rows, 'next', v_next, 'counts', (
    select jsonb_build_object('waiting', count(*) filter (where status = 'waiting'), 'approved', count(*) filter (where status = 'approved'),
      'suspended', count(*) filter (where status = 'suspended'), 'closed', count(*) filter (where status = 'closed')) from partners.business));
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
      'hours', l.hours, 'lat', l.lat, 'lng', l.lng, 'status', l.status) order by l.created_at, l.id), '[]') from partners.location l where l.business_id = b.id),
    'stock', partners.stock_summary(b.id)) into v from partners.business b where b.id = p_business;
  if v is null then perform partners.fail('404', 'not_found', 'We couldn''t find that business.'); end if;
  return v;
end $$;
create or replace function partners.admin_set_status(p_actor uuid, p_business uuid, p_action text, p_reason text, p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; b partners.business; v_new text;
begin
  perform partners.need_roam(p_actor, true);
  v := partners.claim_request(p_actor, p_key, 'admin:' || p_action);
  if v is not null then return v; end if;
  select * into b from partners.business x where x.id = p_business for update;
  if b.id is null then perform partners.fail('404', 'not_found', 'We couldn''t find that business.'); end if;
  if b.cleanup_started_at is not null then perform partners.fail('409', 'deleted', 'This business was deleted.'); end if;
  if p_action in ('suspend', 'reopen') and nullif(btrim(p_reason), '') is null then perform partners.fail('422', 'reason', 'Say why.'); end if;
  v_new := case
    when p_action = 'approve' and b.status = 'waiting' then 'approved'
    when p_action = 'suspend' and b.status in ('waiting', 'approved') then 'suspended'
    -- Back to what it was: a business Roam never approved goes back to waiting.
    when p_action = 'reopen' and b.status in ('suspended', 'closed') then case when b.approved_at is null then 'waiting' else 'approved' end end;
  if v_new is null then
    perform partners.fail('409', 'wrong_status', format('This business is %s now.', case b.status when 'waiting' then 'waiting for its check' else b.status end),
      jsonb_build_object('status', b.status));
  end if;
  if p_action = 'reopen' and not exists (select 1 from partners.member m where m.business_id = b.id and m.role = 'owner' and m.status = 'active') then
    perform partners.fail('409', 'no_owner', 'This business has no owner any more, so it can''t be reopened.');
  end if;
  update partners.business set status = v_new, status_reason = case when p_action = 'suspend' then btrim(p_reason) end,
    approved_at = case when p_action = 'approve' then now() else approved_at end, approved_by = case when p_action = 'approve' then p_actor else approved_by end,
    closed_at = null, closed_by = null where id = b.id;
  -- Closing again starts a new year, with a new email.
  delete from partners.cleanup_notice n where n.business_id = b.id;
  insert into partners.admin_action (actor_id, action, business_id, reason) values (p_actor, p_action, b.id, nullif(btrim(p_reason), ''));
  return partners.finish_request(p_actor, p_key, jsonb_build_object('businessId', b.id, 'status', v_new));
end $$;

-- 8. The timers -----------------------------------------------------------------------------------
create function private.invoke_partners_closing_notice() returns bigint
language plpgsql security definer set search_path to 'public', 'extensions', 'net', 'private' as $$
declare secret text; req_id bigint;
begin
  if not exists (select 1 from partners.cleanup_notice n join partners.business b on b.id = n.business_id join partners.member m on m.id = n.member_id
    where n.sent_at is null and n.gave_up_at is null and n.next_try_at <= now() and b.status = 'closed' and b.cleanup_started_at is null and m.role = 'owner' and m.status = 'active') then return null; end if;
  select value into secret from private.fleet_ops_secrets where name = 'fleet_cron_secret';
  if secret is null or length(secret) < 8 then raise exception 'fleet_cron_secret missing'; end if;
  select net.http_post(
    url := 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1/partners/jobs/closing-notice',
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Fleet-Cron-Secret', secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  ) into req_id;
  return req_id;
end $$;
alter function private.invoke_partners_closing_notice() owner to postgres;
revoke all on function private.invoke_partners_closing_notice() from public, anon, authenticated, service_role;
grant execute on function private.invoke_partners_closing_notice() to postgres;
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron missing; old businesses are not cleaned up';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname in ('partners-old-businesses', 'partners-closing-notice');
  perform cron.schedule('partners-old-businesses', '40 8 * * *', 'select partners.clean_old_businesses()'); -- 3:40 am in Jamaica
  perform cron.schedule('partners-closing-notice', '0 * * * *', 'select private.invoke_partners_closing_notice()'); -- only calls when one is due
end $$;

-- 9. Only the server can call these ---------------------------------------------------------------
revoke all on function partners.swap_items(partners.stock_item), partners.item_swaps(uuid, uuid, uuid), partners.item_json(partners.stock_item, boolean), partners.cleanup_day(uuid),
  partners.queue_closing_notices(), partners.take_closing_notices(integer), partners.finish_closing_notice(uuid, boolean), partners.clean_business(uuid, integer),
  partners.clean_old_businesses(integer), partners.cleanup_json(partners.business) from public, anon, authenticated, service_role;
grant execute on function partners.item_swaps(uuid, uuid, uuid), partners.take_closing_notices(integer), partners.finish_closing_notice(uuid, boolean) to service_role;
notify pgrst, 'reload schema';
