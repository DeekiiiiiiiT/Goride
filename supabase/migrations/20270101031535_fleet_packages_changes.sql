-- Fleet packages, part 2: every change, each in one database step, and what Fleet Admin and Roam Fleet read.
-- Plan: docs/plans/fleet-packages.md (sections 7, 8 and 10). The server calls two doors: svc_plan_command and svc_plan_read.

-- ── Small helpers ───────────────────────────────────────────────────────────────────────────────
create function fleet.plan_today() returns date language sql stable set search_path to '' as $$ select (now() at time zone 'America/Jamaica')::date $$;
-- The first Monday after a day. A change asked for on a Monday waits for the next one: this week has begun.
create function fleet.plan_next_monday(p_day date) returns date language sql immutable set search_path to '' as $$ select p_day + (8 - extract(isodow from p_day)::integer) $$;

create function fleet.plan_stop(p_code text, p_say text, p_more jsonb default null) returns void language plpgsql set search_path to '' as $$
begin
  raise exception using message = 'PLAN:' || p_code, detail = p_say, hint = coalesce(p_more::text, '');
end $$;

create function fleet.plan_text(p_data jsonb, p_key text, p_name text, p_max integer, p_needed boolean default false) returns text
language plpgsql stable set search_path to '' as $$
declare v text := nullif(btrim(coalesce(p_data ->> p_key, '')), '');
begin
  if v is null and p_needed then perform fleet.plan_stop('needed', p_name || ' is needed.', jsonb_build_object('field', p_key)); end if;
  if length(v) > p_max then perform fleet.plan_stop('wrong', p_name || ' is too long.', jsonb_build_object('field', p_key)); end if;
  return v;
end $$;

-- Whole cents, or blank. Blank is "no price yet" and never turns into 0.
create function fleet.plan_minor(p_data jsonb, p_key text, p_name text) returns bigint
language plpgsql stable set search_path to '' as $$
declare v numeric;
begin
  if p_data -> p_key is null or jsonb_typeof(p_data -> p_key) = 'null' then return null; end if;
  if jsonb_typeof(p_data -> p_key) <> 'number' then perform fleet.plan_stop('wrong', p_name || ' isn''t a number.', jsonb_build_object('field', p_key)); end if;
  v := (p_data ->> p_key)::numeric;
  if v <> trunc(v) or v < 0 or v > 10000000000 then perform fleet.plan_stop('wrong', p_name || ' isn''t right.', jsonb_build_object('field', p_key)); end if;
  return v::bigint;
end $$;

create function fleet.plan_named(p_keys text[]) returns jsonb language sql stable set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', f.key, 'name', f.name, 'partOf', f.part_of) order by f.sort), '[]') from fleet.product_features f where f.key = any (p_keys)
$$;
create function fleet.plan_minus(a text[], b text[]) returns text[] language sql immutable set search_path to '' as $$
  select coalesce(array_agg(x), '{}') from unnest(a) x where not (x = any (b))
$$;

-- ── Losing something ────────────────────────────────────────────────────────────────────────────

-- Weeks that still need Fuel, Tolls or Driver pay before those can go.
--   open         the week isn't closed
--   driver_owes  closed, and the driver still owes what the next week would have carried
--   company_owes the company still owes the driver; fuel and tolls are done. Never stops a move: Pay and Close stay open for it.
-- Passenger cash a driver kept as pay is not here: that week is settled.
create function fleet.plan_old_weeks(p_org uuid, p_before date) returns table (week date, driver_id text, kind text, amount numeric)
language sql stable set search_path to '' as $$
  select p.period_anchor, p.driver_id,
    case
      when p.settlement_amount > 0.005 and lower(p.settlement_status) not in ('settled', 'overpaid') and p.fuel_status in ('finalized', 'n/a') and p.toll_status in ('reconciled', 'n/a') then 'company_owes'
      when not recon.dfp_period_is_frozen(p.metadata, p.settlement_status, p.status, p.closed_at) then 'open'
      else 'driver_owes'
    end,
    p.settlement_amount
  from ledger.driver_financial_periods p
  where p.organization_id = p_org and p.period_anchor < p_before
    and (not recon.dfp_period_is_frozen(p.metadata, p.settlement_status, p.status, p.closed_at)
      or lower(p.settlement_status) in ('driver_owes', 'company_owes')
      or (lower(p.settlement_status) <> 'settled' and p.settlement_amount < -0.005 and coalesce(p.metadata -> 'financeCore' ->> 'custodyTransferredTo', '') = ''))
$$;

create function fleet.plan_waits_for(p_org uuid, p_before date) returns jsonb
language sql stable set search_path to '' as $$
  select jsonb_build_object('openWeeks', count(distinct w.week) filter (where w.kind = 'open'), 'driversOwing', count(distinct w.driver_id) filter (where w.kind = 'driver_owes'),
    'driversOwed', count(distinct w.driver_id) filter (where w.kind = 'company_owes'), 'weeks', coalesce(jsonb_agg(distinct w.week) filter (where w.kind in ('open', 'driver_owes')), '[]'),
    'open', coalesce(jsonb_agg(distinct w.week) filter (where w.kind = 'open'), '[]'), 'owing', coalesce(sum(abs(w.amount)) filter (where w.kind = 'driver_owes'), 0))
  from fleet.plan_old_weeks(p_org, p_before) w
$$;
create function fleet.plan_held_up(p_waits jsonb) returns boolean language sql immutable set search_path to '' as $$
  select (p_waits ->> 'openWeeks')::integer > 0 or (p_waits ->> 'driversOwing')::integer > 0
$$;

create function fleet.plan_change_as_if(c fleet.company_feature_changes) returns jsonb language sql stable set search_path to '' as $$
  select case c.kind
    when 'package' then jsonb_build_object('version', (select p.version_id from fleet.company_plans p where p.id = c.plan_id))
    when 'turn_off' then jsonb_build_object('off', jsonb_build_array(c.feature_key))
    when 'take_away' then jsonb_build_object('take', jsonb_build_array(c.feature_key))
    else jsonb_build_object('end', jsonb_build_array(c.plan_feature_id)) end
$$;

-- What goes, on what day and why, for every change that waits. Two reasons for one feature: the earlier day, both reasons.
create function fleet.plan_losing(p_org uuid) returns table (key text, name text, due_on date, whys jsonb)
language plpgsql stable set search_path to '' as $$
declare v_now text[] := fleet.plan_have(p_org); v_all jsonb; v_after text[];
begin
  select jsonb_strip_nulls(jsonb_build_object('version', max(p.version_id::text) filter (where c.kind = 'package'),
    'off', jsonb_agg(c.feature_key) filter (where c.kind = 'turn_off'), 'take', jsonb_agg(c.feature_key) filter (where c.kind = 'take_away'),
    'end', jsonb_agg(c.plan_feature_id) filter (where c.kind in ('free_ends', 'remove')))) into v_all
  from fleet.company_feature_changes c left join fleet.company_plans p on p.id = c.plan_id
  where c.organization_id = p_org and c.state = 'waiting';
  if v_all = '{}' then return; end if;
  v_after := fleet.plan_have(p_org, v_all);
  return query
  with recursive under as (
    select f.key as top, f.key as part from fleet.product_features f where f.key = any (fleet.plan_minus(v_now, v_after))
    union select u.top, n.k from under u join fleet.product_features f on f.key = u.part cross join lateral unnest(f.needs || coalesce(f.part_of, '')) n (k) where n.k <> ''
  ), touch as (
    select distinct u.top, c.id, c.due_on, c.kind, c.why, c.feature_key from under u
    join fleet.company_feature_changes c on c.organization_id = p_org and c.state = 'waiting'
      and (c.feature_key = u.part or (c.kind = 'package' and exists (
        select 1 from fleet.company_plans cur join fleet.package_version_features v on v.version_id = cur.version_id where cur.organization_id = p_org and cur.state = 'current' and v.feature_key = u.part
          and not exists (select 1 from fleet.company_plans nx join fleet.package_version_features w on w.version_id = nx.version_id where nx.id = c.plan_id and w.feature_key = u.part))))
  )
  select f.key, f.name, min(t.due_on), jsonb_agg(jsonb_build_object('changeId', t.id, 'kind', t.kind, 'why', t.why, 'dueOn', t.due_on, 'from', t.feature_key) order by t.due_on, t.kind)
  from touch t join fleet.product_features f on f.key = t.top group by f.key, f.name, f.sort order by f.sort;
end $$;

-- Makes one waiting change happen.
create function fleet.plan_make_happen(p_change uuid) returns void language plpgsql set search_path to '' as $$
declare c fleet.company_feature_changes; v_old fleet.company_plans; v_new fleet.company_plans;
begin
  select * into c from fleet.company_feature_changes where id = p_change and state = 'waiting' for update;
  if c.id is null then return; end if;
  if c.kind = 'package' then
    select * into v_old from fleet.company_plans where organization_id = c.organization_id and state = 'current' for update;
    update fleet.company_plans set state = 'ended', ended_at = now(), row_version = row_version + 1 where id = v_old.id;
    update fleet.company_plans set state = 'current', starts_at = now(), extra_reads = v_old.extra_reads, extra_reads_price_minor = v_old.extra_reads_price_minor, row_version = row_version + 1 where id = c.plan_id returning * into v_new;
    perform fleet.plan_drop_paid_twice(c.organization_id, v_new.version_id);
  elsif c.kind = 'turn_off' then
    update fleet.company_plan_features set ended_at = now(), row_version = row_version + 1 where organization_id = c.organization_id and feature_key = c.feature_key and ended_at is null;
    insert into fleet.company_plan_features (organization_id, feature_key, kind, why, made_by) values (c.organization_id, c.feature_key, 'off', c.why, c.made_by);
  elsif c.kind in ('free_ends', 'remove') then
    update fleet.company_plan_features set ended_at = now(), row_version = row_version + 1 where id = c.plan_feature_id and ended_at is null;
  end if; -- take_away: the feature itself is marked; this row was only holding it
  update fleet.company_feature_changes set state = 'done', done_at = now() where id = c.id;
end $$;

-- An extra or free feature the new package already has would be counted twice.
create function fleet.plan_drop_paid_twice(p_org uuid, p_version uuid) returns void language plpgsql set search_path to '' as $$
begin
  update fleet.company_feature_changes c set state = 'cancelled', done_at = now() from fleet.company_plan_features r
  where c.plan_feature_id = r.id and c.state = 'waiting' and r.organization_id = p_org and r.ended_at is null
    and exists (select 1 from fleet.package_version_features v where v.version_id = p_version and v.feature_key = r.feature_key);
  update fleet.company_plan_features r set ended_at = now(), row_version = r.row_version + 1
  where r.organization_id = p_org and r.ended_at is null and r.kind in ('extra', 'free')
    and exists (select 1 from fleet.package_version_features v where v.version_id = p_version and v.feature_key = r.feature_key);
end $$;

-- The one way to lose a feature. Nothing lost = it happens now. Something lost = it waits for its Monday.
create function fleet.plan_lose(p_org uuid, p_kind text, p_feature text, p_plan uuid, p_row uuid, p_why text, p_by text, p_due date default null) returns uuid
language plpgsql set search_path to '' as $$
declare c fleet.company_feature_changes; v_id uuid; v_due date := coalesce(p_due, fleet.plan_next_monday(fleet.plan_today()));
begin
  select id into v_id from fleet.company_feature_changes where organization_id = p_org and kind = p_kind and coalesce(feature_key, '') = coalesce(p_feature, '') and state = 'waiting';
  if v_id is not null then
    update fleet.company_feature_changes set due_on = least(due_on, v_due), why = coalesce(p_why, why) where id = v_id;
  else
    insert into fleet.company_feature_changes (organization_id, kind, feature_key, plan_id, plan_feature_id, due_on, why, made_by)
    values (p_org, p_kind, p_feature, p_plan, p_row, v_due, p_why, p_by) returning id into v_id;
  end if;
  select * into c from fleet.company_feature_changes where id = v_id;
  if p_kind not in ('free_ends', 'take_away') and fleet.plan_have(p_org, case when p_kind = 'package' then fleet.plan_change_as_if(c) else fleet.plan_change_as_if(c) end) @> fleet.plan_have(p_org) then
    perform fleet.plan_make_happen(v_id);
  end if;
  return v_id;
end $$;

-- ── Every hour: what is ready happens ───────────────────────────────────────────────────────────
create function fleet.plan_hourly(p_today date default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_today date := coalesce(p_today, fleet.plan_today()); c fleet.company_feature_changes; v_lost text[]; v_done integer := 0; v_wait integer := 0; v_price integer; v_count integer;
begin
  perform pg_advisory_xact_lock(hashtext('fleet-plans'));
  -- Cars, tracked cars and cards, once a month from the 1st.
  insert into fleet.company_month_counts (organization_id, month, cars, tracked_cars, cards)
  select o.id, date_trunc('month', v_today)::date, n.cars, n.tracked, n.cards from public.organizations o cross join lateral fleet.plan_count_now(o.id) n
  where o.product_line = 'fleet' and not o.is_external on conflict do nothing;
  get diagnostics v_count = row_count;
  -- A new package price, for companies it was also meant for.
  update fleet.company_plans p set price_minor = p.next_price_minor, min_charge_minor = p.next_min_charge_minor, price_why = 'The package''s new price', next_price_minor = null, next_min_charge_minor = null, next_price_on = null, row_version = p.row_version + 1
  where p.state = 'current' and p.next_price_on <= v_today;
  get diagnostics v_price = row_count;
  -- Features go on a Monday only.
  if extract(isodow from v_today) = 1 then
    for c in select * from fleet.company_feature_changes where state = 'waiting' and due_on <= v_today order by organization_id, due_on, created_at loop
      v_lost := fleet.plan_minus(fleet.plan_have(c.organization_id), fleet.plan_have(c.organization_id, fleet.plan_change_as_if(c)));
      if v_lost && array['fuel', 'tolls', 'driver_pay'] and fleet.plan_held_up(fleet.plan_waits_for(c.organization_id, v_today)) then
        v_wait := v_wait + 1;
      else
        perform fleet.plan_make_happen(c.id);
        insert into fleet.plan_commands (key, organization_id, action, data, why, made_by, result)
        values (gen_random_uuid(), c.organization_id, 'happened', jsonb_build_object('kind', c.kind, 'feature', c.feature_key, 'lost', v_lost), c.why, 'Roam schedule', '{}');
        v_done := v_done + 1;
      end if;
    end loop;
  end if;
  return jsonb_build_object('done', v_done, 'waiting', v_wait, 'prices', v_price, 'counted', v_count);
end $$;

create function fleet.plan_count_now(p_org uuid) returns table (cars integer, tracked integer, cards integer)
language sql stable set search_path to '' as $$
  select (select count(*)::integer from fleet.vehicles v where v.organization_id = p_org::text and v.left_fleet_on is null),
    (select count(*)::integer from fleet.vehicles v where v.organization_id = p_org::text and v.left_fleet_on is null and nullif(v.gps_tracker_id, '') is not null),
    (select count(*)::integer from fleet.fuel_cards k where k.organization_id = p_org::text and lower(coalesce(k.payload_json ->> 'status', 'active')) = 'active')
$$;

-- This month's count, and the sum it gives. No package price = no total.
-- An extra the package has too isn't charged twice: it is in "later", and counts once a move takes it out of the package.
create function fleet.plan_total(p_org uuid) returns jsonb language plpgsql stable set search_path to '' as $$
declare p fleet.company_plans; n record; v_lines jsonb; v_later jsonb; v_extras bigint; v_unpriced integer; v_base bigint; v_month date := date_trunc('month', fleet.plan_today())::date;
begin
  select * into p from fleet.company_plans where organization_id = p_org and state = 'current';
  select m.cars, m.tracked_cars as tracked, m.cards, m.month as counted_on into n from fleet.company_month_counts m where m.organization_id = p_org and m.month = v_month;
  if not found then select c.cars, c.tracked, c.cards, null::date as counted_on into n from fleet.plan_count_now(p_org) c; end if;
  select coalesce(jsonb_agg(jsonb_build_object('key', r.feature_key, 'name', f.name, 'priceMinor', r.price_minor, 'chargedBy', f.charged_by, 'count', q.n, 'totalMinor', r.price_minor * q.n) order by f.sort) filter (where not h.already), '[]'),
    coalesce(jsonb_agg(jsonb_build_object('key', r.feature_key, 'name', f.name, 'priceMinor', r.price_minor, 'chargedBy', f.charged_by, 'count', q.n, 'totalMinor', r.price_minor * q.n) order by f.sort) filter (where h.already), '[]'),
    coalesce(sum(r.price_minor * q.n) filter (where not h.already), 0), count(*) filter (where r.price_minor is null and not h.already)
  into v_lines, v_later, v_extras, v_unpriced
  from fleet.company_plan_features r join fleet.product_features f on f.key = r.feature_key
  cross join lateral (select case f.charged_by when 'car' then n.cars when 'tracked_car' then n.tracked when 'card' then n.cards else 1 end as n) q
  cross join lateral (select exists (select 1 from fleet.package_version_features x where x.version_id = p.version_id and x.feature_key = r.feature_key) as already) h
  where r.organization_id = p_org and r.ended_at is null and r.kind = 'extra';
  v_base := case when p.price_minor is null then null else greatest(p.price_minor * n.cars, coalesce(p.min_charge_minor, 0)) end;
  return jsonb_build_object('cars', n.cars, 'trackedCars', n.tracked, 'cards', n.cards, 'countedOn', n.counted_on, 'packageMinor', v_base, 'extras', v_lines, 'later', v_later, 'unpriced', v_unpriced,
    'readsMinor', case when p.extra_reads > 0 then p.extra_reads_price_minor end,
    'totalMinor', case when v_base is null then null else v_base + v_extras + case when p.extra_reads > 0 then coalesce(p.extra_reads_price_minor, 0) else 0 end end);
end $$;

-- ── Packages ────────────────────────────────────────────────────────────────────────────────────
create function fleet.plan_checked_features(p_data jsonb) returns text[] language plpgsql stable set search_path to '' as $$
declare v text[]; r record;
begin
  if jsonb_typeof(p_data -> 'features') is distinct from 'array' then perform fleet.plan_stop('needed', 'Pick the features.'); end if;
  select array_agg(distinct x) into v from (select jsonb_array_elements_text(p_data -> 'features') union select 'base') q (x);
  if exists (select 1 from unnest(v) x where not exists (select 1 from fleet.product_features f where f.key = x)) then perform fleet.plan_stop('wrong', 'One of the features isn''t known. Refresh and try again.'); end if;
  for r in select f.name, n.name as missing from fleet.product_features f cross join lateral unnest(f.needs || coalesce(f.part_of, '')) k (key) join fleet.product_features n on n.key = k.key
    where f.key = any (v) and not (k.key = any (v)) and (f.part_of is null or k.key = f.part_of) order by f.sort limit 1 loop
    perform fleet.plan_stop('needs', r.name || ' needs ' || r.missing || '.');
  end loop;
  return v;
end $$;

create function fleet.plan_package_of(p_data jsonb, p_key text default 'packageId') returns fleet.packages language plpgsql set search_path to '' as $$
declare p fleet.packages;
begin
  select * into p from fleet.packages where id::text = p_data ->> p_key for update;
  if p.id is null then perform fleet.plan_stop('gone', 'That package isn''t here any more. Refresh and try again.'); end if;
  if p_data ? 'version' and (p_data ->> 'version')::integer is distinct from p.row_version then
    perform fleet.plan_stop('changed', 'Someone else changed this package first. Refresh to see it.');
  end if;
  return p;
end $$;

create function fleet.plan_do_package_save(p_data jsonb, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare
  p fleet.packages; o fleet.package_versions; v_features text[] := fleet.plan_checked_features(p_data); v_new uuid; r record; v_before text[]; v_after text[]; v_change uuid; v_plan uuid; v_hit jsonb := '[]';
  v_name text := fleet.plan_text(p_data, 'name', 'A name', 40, true); v_words text := coalesce(fleet.plan_text(p_data, 'words', 'The description', 160), '');
  v_price bigint := fleet.plan_minor(p_data, 'priceMinor', 'The price'); v_min bigint := fleet.plan_minor(p_data, 'minChargeMinor', 'The smallest monthly charge');
  v_reads integer := (p_data ->> 'readsPerDriver')::integer; v_from date; v_kept record;
begin
  if v_reads is not null and v_reads not between 0 and 100000 then perform fleet.plan_stop('wrong', 'Photo reads isn''t right.'); end if;
  if exists (select 1 from fleet.packages x where lower(btrim(x.name)) = lower(v_name) and x.state <> 'retired' and x.id::text is distinct from p_data ->> 'packageId') then
    perform fleet.plan_stop('name', 'There is already a package called ' || v_name || '.', jsonb_build_object('field', 'name'));
  end if;
  if p_data ->> 'packageId' is null then
    insert into fleet.packages (name, words, created_by) values (v_name, v_words, p_by) returning * into p;
    insert into fleet.package_versions (package_id, number, price_minor, min_charge_minor, reads_per_driver, created_by) values (p.id, 1, v_price, v_min, v_reads, p_by) returning id into v_new;
    insert into fleet.package_version_features select v_new, x from unnest(v_features) x;
    update fleet.packages set current_version_id = v_new where id = p.id;
    return jsonb_build_object('packageId', p.id, 'companies', v_hit);
  end if;
  p := fleet.plan_package_of(p_data);
  if p.state = 'retired' then perform fleet.plan_stop('retired', 'A retired package can''t be changed. Copy it instead.'); end if;
  update fleet.packages set name = v_name, words = v_words, updated_at = now(), row_version = row_version + 1 where id = p.id;
  select * into o from fleet.package_versions where id = p.current_version_id;
  if p.state = 'draft' then
    update fleet.package_versions set price_minor = v_price, min_charge_minor = v_min, reads_per_driver = v_reads where id = o.id;
    delete from fleet.package_version_features where version_id = o.id;
    insert into fleet.package_version_features select o.id, x from unnest(v_features) x;
    return jsonb_build_object('packageId', p.id, 'companies', v_hit);
  end if;
  -- Live: a new version. Each company moves to it at once when it loses nothing, or on its own Monday.
  insert into fleet.package_versions (package_id, number, price_minor, min_charge_minor, reads_per_driver, created_by)
  values (p.id, (select max(number) + 1 from fleet.package_versions where package_id = p.id), v_price, v_min, v_reads, p_by) returning id into v_new;
  insert into fleet.package_version_features select v_new, x from unnest(v_features) x;
  update fleet.package_versions set live_at = now() where id = v_new;
  update fleet.packages set current_version_id = v_new where id = p.id;
  if coalesce((p_data ->> 'alsoExisting')::boolean, false) then
    begin v_from := to_date(p_data ->> 'fromMonth', 'YYYY-MM'); exception when others then v_from := null; end;
    if v_from is null or v_from < date_trunc('month', fleet.plan_today())::date then perform fleet.plan_stop('needed', 'Pick the month the new price starts.', jsonb_build_object('field', 'fromMonth')); end if;
  end if;
  for r in
    select c.organization_id as org, c.id as plan_id, c.price_minor, c.min_charge_minor, c.price_why, c.extra_reads, c.extra_reads_price_minor, c.next_price_minor, c.next_min_charge_minor, c.next_price_on, cv.package_id as now_on, n.name,
      w.id as waiting_id, wv.package_id as waiting_for, ch.id as change_id, ch.due_on
    from fleet.company_plans c join fleet.package_versions cv on cv.id = c.version_id join public.organizations n on n.id = c.organization_id
    left join fleet.company_plans w on w.organization_id = c.organization_id and w.state = 'waiting' left join fleet.package_versions wv on wv.id = w.version_id
    left join fleet.company_feature_changes ch on ch.plan_id = w.id and ch.state = 'waiting'
    where c.state = 'current' and p.id in (cv.package_id, wv.package_id) order by n.name
  loop
    v_before := fleet.plan_have(r.org);
    if r.waiting_id is not null and r.waiting_for = p.id then
      if r.now_on = p.id then -- it was waiting for an older edit of this same package: work it out afresh
        update fleet.company_feature_changes set state = 'cancelled', done_at = now() where id = r.change_id;
        update fleet.company_plans set state = 'cancelled', ended_at = now() where id = r.waiting_id;
      else -- on its way here from another package: it arrives on the new version
        update fleet.company_plans set version_id = v_new, row_version = row_version + 1 where id = r.waiting_id;
        continue;
      end if;
    elsif r.waiting_id is not null then
      continue; -- leaving for another package: it keeps what it has until then
    end if;
    insert into fleet.company_plans (organization_id, version_id, state, price_minor, min_charge_minor, price_why, extra_reads, extra_reads_price_minor, next_price_minor, next_min_charge_minor, next_price_on, why, made_by)
    values (r.org, v_new, 'waiting', r.price_minor, r.min_charge_minor, r.price_why, r.extra_reads, r.extra_reads_price_minor, r.next_price_minor, r.next_min_charge_minor, r.next_price_on, v_name || ' was changed', p_by) returning id into v_plan;
    v_change := fleet.plan_lose(r.org, 'package', null, v_plan, null, v_name || ' was changed', p_by);
    if v_from is not null then
      update fleet.company_plans set next_price_minor = v_price, next_min_charge_minor = v_min, next_price_on = v_from, row_version = row_version + 1 where organization_id = r.org and state in ('current', 'waiting');
    end if;
    select c.state, c.due_on into v_kept from fleet.company_feature_changes c where c.id = v_change;
    v_after := case when v_kept.state = 'waiting' then fleet.plan_have(r.org, jsonb_build_object('version', v_new)) else fleet.plan_have(r.org) end;
    v_hit := v_hit || jsonb_build_object('organizationId', r.org, 'name', r.name, 'gains', fleet.plan_named(fleet.plan_minus(v_after, v_before)), 'losses', fleet.plan_named(fleet.plan_minus(v_before, v_after)),
      'dueOn', case when v_kept.state = 'waiting' then v_kept.due_on end, 'waitsFor', case when v_kept.state = 'waiting' then fleet.plan_waits_for(r.org, fleet.plan_next_monday(fleet.plan_today())) end);
  end loop;
  return jsonb_build_object('packageId', p.id, 'companies', v_hit);
end $$;

create function fleet.plan_do_package_state(p_action text, p_data jsonb, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare p fleet.packages := fleet.plan_package_of(p_data); v fleet.package_versions; n fleet.packages; v_new uuid; v_name text; i integer := 2;
begin
  select * into v from fleet.package_versions where id = p.current_version_id;
  if p_action = 'package_live' then
    if p.state <> 'draft' then perform fleet.plan_stop('state', 'This package is already live or retired.'); end if;
    perform fleet.plan_checked_features(jsonb_build_object('features', (select jsonb_agg(feature_key) from fleet.package_version_features where version_id = v.id)));
    update fleet.package_versions set live_at = now() where id = v.id;
    update fleet.packages set state = 'live', updated_at = now(), row_version = row_version + 1 where id = p.id;
  elsif p_action = 'package_retire' then
    if p.state <> 'live' then perform fleet.plan_stop('state', 'Only a live package can be retired.'); end if;
    if p.staff_only then perform fleet.plan_stop('everything', 'Everything is always kept.'); end if;
    if p.is_start then perform fleet.plan_stop('start', 'New companies start on this package. Pick another for them first.'); end if;
    update fleet.packages set state = 'retired', updated_at = now(), row_version = row_version + 1 where id = p.id;
  elsif p_action = 'package_delete' then
    if p.staff_only or exists (select 1 from fleet.company_plans c join fleet.package_versions x on x.id = c.version_id where x.package_id = p.id) then
      perform fleet.plan_stop('used', 'A company has used this package, so it is kept. Retire it instead.');
    end if;
    if p.is_start then perform fleet.plan_stop('start', 'New companies start on this package. Pick another for them first.'); end if;
    if v.live_at is not null then perform fleet.plan_stop('state', 'A package that was live is kept. Retire it instead.'); end if;
    delete from fleet.packages where id = p.id;
    return jsonb_build_object('deleted', p.id);
  elsif p_action = 'package_start' then
    if p.state <> 'live' then perform fleet.plan_stop('state', 'New companies can only start on a live package.'); end if;
    update fleet.packages set is_start = false, row_version = row_version + 1 where is_start and id <> p.id;
    update fleet.packages set is_start = true, row_version = row_version + 1 where id = p.id;
  else -- package_copy
    v_name := left(p.name, 32) || ' copy';
    while exists (select 1 from fleet.packages x where lower(btrim(x.name)) = lower(v_name) and x.state <> 'retired') loop v_name := left(p.name, 32) || ' copy ' || i; i := i + 1; end loop;
    insert into fleet.packages (name, words, created_by) values (v_name, p.words, p_by) returning * into n;
    insert into fleet.package_versions (package_id, number, price_minor, min_charge_minor, reads_per_driver, created_by) values (n.id, 1, v.price_minor, v.min_charge_minor, v.reads_per_driver, p_by) returning id into v_new;
    insert into fleet.package_version_features select v_new, x.feature_key from fleet.package_version_features x where x.version_id = v.id;
    update fleet.packages set current_version_id = v_new where id = n.id;
    return jsonb_build_object('packageId', n.id, 'name', v_name);
  end if;
  return jsonb_build_object('packageId', p.id);
end $$;

-- ── Features, for everyone ──────────────────────────────────────────────────────────────────────
create function fleet.plan_do_feature(p_action text, p_data jsonb, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare f fleet.product_features; v_why text; r record; v_before text[]; v_hit jsonb := '[]'; v_due date := fleet.plan_next_monday(fleet.plan_today());
begin
  select * into f from fleet.product_features where key = p_data ->> 'feature' for update;
  if f.key is null then perform fleet.plan_stop('gone', 'That feature isn''t known.'); end if;
  if p_data ? 'version' and (p_data ->> 'version')::integer is distinct from f.row_version then perform fleet.plan_stop('changed', 'Someone else changed this feature first. Refresh to see it.'); end if;
  if p_action = 'feature_price' then
    if f.part_of is not null or f.key = 'base' then perform fleet.plan_stop('wrong', f.name || ' has no price of its own.'); end if;
    if coalesce(p_data ->> 'chargedBy', '') not in ('company', 'car', 'tracked_car', 'card') then perform fleet.plan_stop('needed', 'Pick how it is charged.', jsonb_build_object('field', 'chargedBy')); end if;
    update fleet.product_features set extra_price_minor = fleet.plan_minor(p_data, 'priceMinor', 'The price'), charged_by = p_data ->> 'chargedBy', row_version = row_version + 1 where key = f.key;
    return jsonb_build_object('feature', f.key);
  end if;
  if f.key = 'base' then perform fleet.plan_stop('base', 'Base can''t be paused or taken away.'); end if;
  if p_action = 'feature_pause' then
    v_why := fleet.plan_text(p_data, 'why', 'A reason', 200, true);
    if f.paused_at is not null then perform fleet.plan_stop('state', f.name || ' is already paused.'); end if;
    update fleet.product_features set paused_at = now(), paused_by = p_by, paused_why = v_why, row_version = row_version + 1 where key = f.key;
  elsif p_action = 'feature_resume' then
    if f.paused_at is null then perform fleet.plan_stop('state', f.name || ' isn''t paused.'); end if;
    update fleet.product_features set paused_at = null, paused_by = null, paused_why = null, row_version = row_version + 1 where key = f.key;
  elsif p_action = 'feature_take_away' then
    v_why := fleet.plan_text(p_data, 'why', 'A reason', 200, true);
    if f.taken_away_at is not null then perform fleet.plan_stop('state', f.name || ' is already taken away.'); end if;
    for r in select o.id, o.name from public.organizations o where o.product_line = 'fleet' and not o.is_external order by o.name loop
      v_before := fleet.plan_have(r.id);
      if f.key = any (v_before) then
        v_hit := v_hit || jsonb_build_object('organizationId', r.id, 'name', r.name, 'dueOn', v_due, 'waitsFor', fleet.plan_waits_for(r.id, v_due),
          'losses', fleet.plan_named(fleet.plan_minus(v_before, fleet.plan_have(r.id, jsonb_build_object('take', jsonb_build_array(f.key))))));
        perform fleet.plan_lose(r.id, 'take_away', f.key, null, null, v_why, p_by); -- holds it until the company's Monday
      end if;
    end loop;
    update fleet.product_features set taken_away_at = now(), taken_away_by = p_by, taken_away_why = v_why, row_version = row_version + 1 where key = f.key;
  else -- feature_bring_back
    if f.taken_away_at is null then perform fleet.plan_stop('state', f.name || ' isn''t taken away.'); end if;
    update fleet.product_features set taken_away_at = null, taken_away_by = null, taken_away_why = null, row_version = row_version + 1 where key = f.key;
    update fleet.company_feature_changes set state = 'cancelled', done_at = now() where kind = 'take_away' and feature_key = f.key and state = 'waiting';
  end if;
  return jsonb_build_object('feature', f.key, 'companies', v_hit);
end $$;

-- ── One company ─────────────────────────────────────────────────────────────────────────────────
-- Everything a feature needs that the company doesn't have, and the feature itself, needs first.
-- What is about to go counts as not there: a feature added to keep it has to keep what it needs too.
create function fleet.plan_with_needs(p_org uuid, p_feature text) returns text[] language plpgsql stable set search_path to '' as $$
declare v_have text[] := fleet.plan_minus(fleet.plan_have(p_org), array(select l.key from fleet.plan_losing(p_org) l)); v_rental_only boolean := fleet.plan_company_lines(p_org) = array['rental']; v text[];
begin
  with recursive w as (
    select p_feature as key
    union select n.k from w join fleet.product_features f on f.key = w.key cross join lateral unnest(f.needs || coalesce(f.part_of, '')) n (k)
      where n.k <> '' and not (v_rental_only and f.key = 'statements' and n.k = 'driver_pay')
  ) select array_agg(f.key order by f.sort) into v from w join fleet.product_features f on f.key = w.key where f.key = p_feature or not (f.key = any (v_have));
  return v;
end $$;

create function fleet.plan_do_company(p_org uuid, p_action text, p_data jsonb, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare
  cur fleet.company_plans; p fleet.packages; v fleet.package_versions; f fleet.product_features; r fleet.company_plan_features; c fleet.company_feature_changes; q record;
  v_before text[]; v_after text[]; v_why text; v_price bigint; v_min bigint; v_plan uuid; v_key text; v_how text; v_ends date; v_change uuid; v_all text[]; v_waiting_had boolean;
begin
  select * into cur from fleet.company_plans where organization_id = p_org and state = 'current' for update;
  if cur.id is null then perform fleet.plan_stop('gone', 'Packages aren''t for this company.'); end if;
  if p_data ->> 'stamp' is distinct from cur.id || ':' || cur.row_version then perform fleet.plan_stop('changed', 'Someone else changed this company first. Refresh to see it.'); end if;
  v_before := fleet.plan_have(p_org);
  update fleet.company_plans set row_version = row_version + 1 where id = cur.id;

  if p_action = 'company_package' then
    select * into p from fleet.packages where id::text = p_data ->> 'packageId';
    if p.id is null or p.state <> 'live' then perform fleet.plan_stop('state', 'Pick a live package.'); end if;
    select * into v from fleet.package_versions where id = p.current_version_id;
    v_price := case when p_data ? 'priceMinor' then fleet.plan_minor(p_data, 'priceMinor', 'The price') else v.price_minor end;
    v_min := case when p_data ? 'minChargeMinor' then fleet.plan_minor(p_data, 'minChargeMinor', 'The smallest monthly charge') else v.min_charge_minor end;
    v_why := fleet.plan_text(p_data, 'why', 'A reason', 200, v_price is distinct from v.price_minor or v_min is distinct from v.min_charge_minor);
    for c in select * from fleet.company_feature_changes where organization_id = p_org and kind = 'package' and state = 'waiting' loop
      update fleet.company_feature_changes set state = 'cancelled', done_at = now() where id = c.id;
      update fleet.company_plans set state = 'cancelled', ended_at = now() where id = c.plan_id;
    end loop;
    insert into fleet.company_plans (organization_id, version_id, state, price_minor, min_charge_minor, price_why, extra_reads, extra_reads_price_minor, why, made_by)
    values (p_org, v.id, 'waiting', v_price, v_min, case when v_price is distinct from v.price_minor or v_min is distinct from v.min_charge_minor then v_why end, cur.extra_reads, cur.extra_reads_price_minor, v_why, p_by) returning id into v_plan;
    v_change := fleet.plan_lose(p_org, 'package', null, v_plan, null, coalesce(v_why, 'Moved to ' || p.name), p_by);

  elsif p_action in ('company_add', 'company_off', 'company_on') then
    select * into f from fleet.product_features where key = p_data ->> 'feature';
    if f.key is null or f.key = 'base' then perform fleet.plan_stop('base', 'Every company has Base.'); end if;
    v_how := coalesce(p_data ->> 'how', 'extra');
    if p_action = 'company_off' then
      v_why := fleet.plan_text(p_data, 'why', 'A reason', 200, true);
      if exists (select 1 from fleet.company_plan_features x where x.organization_id = p_org and x.feature_key = f.key and x.kind = 'off' and x.ended_at is null) then perform fleet.plan_stop('state', f.name || ' is already turned off for them.'); end if;
      v_change := fleet.plan_lose(p_org, 'turn_off', f.key, null, null, v_why, p_by);
    elsif p_action = 'company_on' then
      update fleet.company_feature_changes set state = 'cancelled', done_at = now() where organization_id = p_org and kind = 'turn_off' and feature_key = f.key and state = 'waiting';
      v_waiting_had := found;
      update fleet.company_plan_features set ended_at = now(), row_version = row_version + 1 where organization_id = p_org and feature_key = f.key and kind = 'off' and ended_at is null;
      if not found and not v_waiting_had then perform fleet.plan_stop('state', f.name || ' isn''t turned off for them.'); end if;
    else
      if v_how not in ('extra', 'free') or (f.part_of is not null and v_how = 'extra') then perform fleet.plan_stop('wrong', 'Pick how to add it.'); end if;
      v_why := fleet.plan_text(p_data, 'why', 'A reason', 200, v_how = 'free');
      if v_how = 'free' and nullif(p_data ->> 'endsOn', '') is not null then
        begin v_ends := (p_data ->> 'endsOn')::date; exception when others then perform fleet.plan_stop('wrong', 'The end date isn''t a date.', jsonb_build_object('field', 'endsOn')); end;
        if v_ends <= fleet.plan_today() then perform fleet.plan_stop('wrong', 'The end date has to be after today.', jsonb_build_object('field', 'endsOn')); end if;
      end if;
      if f.key = any (v_before) and not exists (select 1 from fleet.plan_losing(p_org) l where l.key = f.key) then perform fleet.plan_stop('has', 'They already have ' || f.name || '.'); end if;
      v_all := fleet.plan_with_needs(p_org, f.key);
      foreach v_key in array v_all loop
        select * into q from fleet.product_features x where x.key = v_key;
        if q.taken_away_at is not null then perform fleet.plan_stop('taken_away', q.name || ' is taken away from everyone. Bring it back first.'); end if;
        if v_key = 'base' then continue; end if;
        update fleet.company_feature_changes set state = 'cancelled', done_at = now() where organization_id = p_org and state = 'waiting' and feature_key = v_key and kind in ('turn_off', 'free_ends', 'remove');
        update fleet.company_plan_features set ended_at = now(), row_version = row_version + 1 where organization_id = p_org and feature_key = v_key and ended_at is null;
        insert into fleet.company_plan_features (organization_id, feature_key, kind, price_minor, ends_on, why, made_by)
        values (p_org, v_key, case when q.part_of is not null then 'free' else v_how end,
          case when v_how = 'free' or q.part_of is not null then null when v_key = f.key and p_data ? 'priceMinor' then fleet.plan_minor(p_data, 'priceMinor', 'The price')
            when p_data -> 'prices' ? v_key then fleet.plan_minor(p_data -> 'prices', v_key, 'The price') else q.extra_price_minor end,
          v_ends, v_why, p_by) returning * into r;
        if v_ends is not null then
          perform fleet.plan_lose(p_org, 'free_ends', v_key, null, r.id, 'Free until ' || to_char(v_ends, 'FMDD FMMonth YYYY'), p_by, case when extract(isodow from v_ends) = 1 then v_ends else fleet.plan_next_monday(v_ends) end);
        end if;
      end loop;
    end if;

  elsif p_action = 'company_remove' then
    select x.* into r from fleet.company_plan_features x where x.organization_id = p_org and x.feature_key = p_data ->> 'feature' and x.kind in ('extra', 'free') and x.ended_at is null;
    if r.id is null then perform fleet.plan_stop('gone', 'That isn''t one of their extras any more.'); end if;
    v_change := fleet.plan_lose(p_org, 'remove', r.feature_key, null, r.id, coalesce(fleet.plan_text(p_data, 'why', 'A reason', 200), 'Taken off their plan'), p_by);

  elsif p_action = 'company_reads' then
    if jsonb_typeof(p_data -> 'reads') is distinct from 'number' or (p_data ->> 'reads')::numeric not between 0 and 1000000 or (p_data ->> 'reads')::numeric <> trunc((p_data ->> 'reads')::numeric) then
      perform fleet.plan_stop('wrong', 'Type how many more reads a month.', jsonb_build_object('field', 'reads'));
    end if;
    update fleet.company_plans set extra_reads = (p_data ->> 'reads')::integer, extra_reads_price_minor = case when (p_data ->> 'reads')::integer > 0 then fleet.plan_minor(p_data, 'priceMinor', 'The price') end where id = cur.id;
    if (p_data ->> 'reads')::integer > 0 then
      update fleet.plan_requests set state = 'added', answered_by = p_by, answered_at = now() where organization_id = p_org and kind = 'reads' and state in ('asked', 'team');
    end if;

  elsif p_action = 'company_cancel' then
    select * into c from fleet.company_feature_changes where id::text = p_data ->> 'changeId' and organization_id = p_org and state = 'waiting' for update;
    if c.id is null then perform fleet.plan_stop('gone', 'That change isn''t waiting any more.'); end if;
    if c.kind = 'take_away' then perform fleet.plan_stop('everyone', 'This was taken away from everyone. Bring it back in Features instead.'); end if;
    update fleet.company_feature_changes set state = 'cancelled', done_at = now() where id = c.id;
    if c.kind = 'package' then
      update fleet.company_plans set state = 'cancelled', ended_at = now() where id = c.plan_id;
      perform fleet.plan_drop_paid_twice(p_org, cur.version_id); -- added to keep through the move: the package they stay on has it
    end if;
    if c.kind = 'free_ends' then update fleet.company_plan_features set ends_on = null, row_version = row_version + 1 where id = c.plan_feature_id; end if;
  else
    perform fleet.plan_stop('wrong', 'That isn''t known.');
  end if;

  -- What they asked for and now have is answered.
  v_after := fleet.plan_have(p_org);
  update fleet.plan_requests x set state = 'added', answered_by = p_by, answered_at = now() where x.organization_id = p_org and x.state in ('asked', 'team')
    and ((x.kind = 'feature' and x.feature_key = any (v_after) and not (x.feature_key = any (v_before)))
      or (x.kind = 'package' and exists (select 1 from fleet.company_plans y join fleet.package_versions z on z.id = y.version_id where y.organization_id = p_org and y.state in ('current', 'waiting') and z.package_id = x.package_id)));
  select * into c from fleet.company_feature_changes where id = v_change;
  return jsonb_build_object('gains', fleet.plan_named(fleet.plan_minus(v_after, v_before)),
    'losses', case when c.state = 'waiting' then fleet.plan_named(fleet.plan_minus(v_after, fleet.plan_have(p_org, fleet.plan_change_as_if(c)))) else fleet.plan_named(fleet.plan_minus(v_before, v_after)) end,
    'dueOn', case when c.state = 'waiting' then c.due_on end, 'endsOn', v_ends, 'waitsFor', fleet.plan_waits_for(p_org, fleet.plan_next_monday(fleet.plan_today())),
    'alsoAdded', case when p_action = 'company_add' then fleet.plan_named(array_remove(v_all, f.key)) else '[]'::jsonb end, 'total', fleet.plan_total(p_org),
    'stamp', (select x.id || ':' || x.row_version from fleet.company_plans x where x.organization_id = p_org and x.state = 'current'));
end $$;

-- ── Asking ──────────────────────────────────────────────────────────────────────────────────────
create function fleet.plan_do_ask(p_org uuid, p_action text, p_data jsonb, p_user uuid, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare r fleet.plan_requests; v_state text := case p_action when 'ask' then 'asked' else 'team' end; v_kind text := p_data ->> 'kind'; v_package fleet.packages; v_feature fleet.product_features; v_reads integer;
begin
  if p_action in ('team_forward', 'team_dismiss') then
    select * into r from fleet.plan_requests where id::text = p_data ->> 'requestId' and organization_id = p_org and state = 'team' for update;
    if r.id is null then perform fleet.plan_stop('gone', 'That was already dealt with.'); end if;
    if p_action = 'team_dismiss' or exists (select 1 from fleet.plan_requests x where x.organization_id = p_org and x.state = 'asked' and x.kind = r.kind and coalesce(x.package_id::text, x.feature_key, '') = coalesce(r.package_id::text, r.feature_key, '')) then
      update fleet.plan_requests set state = 'dismissed', answered_at = now(), answered_by = p_by where id = r.id;
    else
      update fleet.plan_requests set state = 'asked', asked_at = now() where id = r.id;
    end if;
    return jsonb_build_object('requestId', r.id);
  end if;
  if v_kind = 'package' then
    select * into v_package from fleet.packages where id::text = p_data ->> 'packageId' and state = 'live' and not staff_only;
    if v_package.id is null then perform fleet.plan_stop('gone', 'That package isn''t offered any more.'); end if;
  elsif v_kind = 'feature' then
    select * into v_feature from fleet.product_features where key = p_data ->> 'feature' and key <> 'base' and taken_away_at is null;
    if v_feature.key is null then perform fleet.plan_stop('gone', 'That isn''t offered any more.'); end if;
    if v_feature.key = any (fleet.plan_have(p_org)) and not exists (select 1 from fleet.plan_losing(p_org) l where l.key = v_feature.key) then perform fleet.plan_stop('has', 'You already have ' || v_feature.name || '.'); end if;
  elsif v_kind = 'reads' then
    v_reads := (p_data ->> 'reads')::integer;
  else
    perform fleet.plan_stop('wrong', 'Pick what you want.');
  end if;
  insert into fleet.plan_requests (organization_id, kind, package_id, feature_key, reads, note, state, asked_by, asked_by_name)
  values (p_org, v_kind, v_package.id, v_feature.key, v_reads, fleet.plan_text(p_data, 'note', 'The note', 500), v_state, p_user, p_by)
  on conflict (organization_id, state, kind, coalesce(package_id::text, feature_key, '')) where state in ('team', 'asked') do nothing returning * into r;
  if r.id is null then return jsonb_build_object('already', true); end if;
  if v_state = 'asked' then -- the team's line for the same thing is done
    update fleet.plan_requests x set state = 'dismissed', answered_at = now(), answered_by = p_by where x.organization_id = p_org and x.state = 'team' and x.kind = r.kind and coalesce(x.package_id::text, x.feature_key, '') = coalesce(r.package_id::text, r.feature_key, '');
  end if;
  return jsonb_build_object('requestId', r.id, 'already', false);
end $$;

-- ── The door for changes ────────────────────────────────────────────────────────────────────────
-- preview: works it all out, gives the answer and undoes it.
create function public.svc_plan_command(p_key uuid, p_user uuid, p_by text, p_action text, p_org uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v jsonb; old fleet.plan_commands; r fleet.plan_requests; v_preview boolean := coalesce((p_data ->> 'preview')::boolean, false);
begin
  if p_key is null then perform fleet.plan_stop('wrong', 'Something is missing. Try again.'); end if;
  perform pg_advisory_xact_lock(hashtext('fleet-plans'));
  select * into old from fleet.plan_commands where key = p_key;
  if old.key is not null then
    if old.action <> p_action or old.organization_id is distinct from p_org then perform fleet.plan_stop('wrong', 'Something went wrong. Refresh and try again.'); end if;
    return old.result || '{"again": true}';
  end if;
  begin
    if p_action = 'package_save' then v := fleet.plan_do_package_save(p_data, p_by);
    elsif p_action in ('package_live', 'package_retire', 'package_delete', 'package_copy', 'package_start') then v := fleet.plan_do_package_state(p_action, p_data, p_by);
    elsif p_action in ('feature_price', 'feature_pause', 'feature_resume', 'feature_take_away', 'feature_bring_back') then v := fleet.plan_do_feature(p_action, p_data, p_by);
    elsif p_action like 'company\_%' then v := fleet.plan_do_company(p_org, p_action, p_data, p_by);
    elsif p_action in ('ask', 'team_ask', 'team_forward', 'team_dismiss') then v := fleet.plan_do_ask(p_org, p_action, p_data, p_user, p_by);
    elsif p_action = 'request_no' then
      update fleet.plan_requests set state = 'declined', answer = fleet.plan_text(p_data, 'why', 'A reason', 300, true), answered_by = p_by, answered_at = now() where id::text = p_data ->> 'requestId' and state = 'asked' returning * into r;
      if r.id is null then perform fleet.plan_stop('gone', 'That was already answered.'); end if;
      v := jsonb_build_object('requestId', r.id, 'organizationId', r.organization_id);
    elsif p_action = 'mode' then
      if coalesce(p_data ->> 'mode', '') not in ('watch', 'on') then perform fleet.plan_stop('wrong', 'Pick watch or on.'); end if;
      update fleet.plan_settings set mode = p_data ->> 'mode', updated_at = now(), updated_by = p_by where mode is not null;
      v := jsonb_build_object('mode', p_data ->> 'mode');
    else perform fleet.plan_stop('wrong', 'That isn''t known.'); end if;
    if v_preview then raise exception 'PLAN:undo'; end if;
  exception when others then
    if sqlerrm = 'PLAN:undo' then return v; end if;
    raise;
  end;
  insert into fleet.plan_commands (key, organization_id, action, data, why, made_by_id, made_by, result)
  values (p_key, coalesce(p_org, r.organization_id), p_action, p_data - 'stamp', p_data ->> 'why', p_user, p_by, v);
  return v;
end $$;

-- ── What the screens read ───────────────────────────────────────────────────────────────────────
create function fleet.plan_read_packages(p_org uuid, p_data jsonb) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object('mode', (select s.mode from fleet.plan_settings s), 'normalReads', (select l.per_driver from private.ai_allowance_limit l where l.kind = 'company'),
    'packages', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'words', p.words, 'state', p.state, 'staffOnly', p.staff_only, 'isStart', p.is_start, 'version', p.row_version, 'wasLive', v.live_at is not null,
      'priceMinor', v.price_minor, 'minChargeMinor', v.min_charge_minor, 'readsPerDriver', v.reads_per_driver, 'features', (select coalesce(jsonb_agg(x.feature_key order by f.sort), '[]') from fleet.package_version_features x join fleet.product_features f on f.key = x.feature_key where x.version_id = v.id),
      'companies', (select count(*) from fleet.company_plans c join fleet.package_versions y on y.id = c.version_id where y.package_id = p.id and c.state = 'current'),
      'everUsed', exists (select 1 from fleet.company_plans c join fleet.package_versions y on y.id = c.version_id where y.package_id = p.id))
      order by array_position(array['live', 'draft', 'retired'], p.state), p.staff_only desc, p.created_at, p.name), '[]')
      from fleet.packages p join fleet.package_versions v on v.id = p.current_version_id),
    'asked', (select count(*) from fleet.plan_requests r where r.state = 'asked'))
$$;

create function fleet.plan_read_features(p_org uuid, p_data jsonb) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object('features', (select jsonb_agg(jsonb_build_object('key', f.key, 'partOf', f.part_of, 'name', f.name, 'words', f.words, 'needs', f.needs, 'cost', f.staff_cost, 'priceMinor', f.extra_price_minor, 'chargedBy', f.charged_by,
    'version', f.row_version, 'paused', f.paused_at is not null, 'pausedAt', f.paused_at, 'pausedBy', f.paused_by, 'pausedWhy', f.paused_why, 'takenAway', f.taken_away_at is not null, 'takenAwayAt', f.taken_away_at, 'takenAwayBy', f.taken_away_by, 'takenAwayWhy', f.taken_away_why,
    'packages', (select coalesce(jsonb_agg(p.name order by p.created_at, p.name), '[]') from fleet.packages p join fleet.package_version_features x on x.version_id = p.current_version_id where x.feature_key = f.key and p.state <> 'retired'),
    'companies', (select count(*) from fleet.company_feature_copy c where c.states -> f.key ->> 'state' = 'on'),
    'stillHave', (select count(*) from fleet.company_feature_changes c where c.kind = 'take_away' and c.feature_key = f.key and c.state = 'waiting')) order by f.sort) from fleet.product_features f))
$$;

create function fleet.plan_changes_of(p_org uuid) returns jsonb language sql stable set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'feature', c.feature_key, 'featureName', f.name, 'package', k.name, 'dueOn', c.due_on, 'why', c.why, 'by', c.made_by, 'at', c.created_at,
    'packageStaffOnly', k.staff_only, 'priceMinor', p.price_minor, 'minChargeMinor', p.min_charge_minor, 'packageFeatures', (select coalesce(jsonb_agg(x.feature_key), '[]') from fleet.package_version_features x where x.version_id = p.version_id),
    'losses', fleet.plan_named(l.keys), 'needsWeeks', l.keys && array['fuel', 'tolls', 'driver_pay']) order by c.due_on, c.created_at), '[]')
  from fleet.company_feature_changes c left join fleet.product_features f on f.key = c.feature_key left join fleet.company_plans p on p.id = c.plan_id left join fleet.package_versions v on v.id = p.version_id left join fleet.packages k on k.id = v.package_id
  cross join lateral (select fleet.plan_minus(fleet.plan_have(p_org), fleet.plan_have(p_org, fleet.plan_change_as_if(c))) as keys) l
  where c.organization_id = p_org and c.state = 'waiting'
$$;

create function fleet.plan_request_of(q fleet.plan_requests) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object('id', q.id, 'organizationId', q.organization_id, 'company', (select o.name from public.organizations o where o.id = q.organization_id), 'kind', q.kind, 'packageId', q.package_id, 'feature', q.feature_key, 'reads', q.reads,
    'what', case q.kind when 'package' then (select p.name from fleet.packages p where p.id = q.package_id) when 'feature' then (select f.name from fleet.product_features f where f.key = q.feature_key) else 'More photo reading' end,
    'note', q.note, 'state', q.state, 'answer', q.answer, 'by', q.asked_by_name, 'askedAt', q.asked_at, 'answeredAt', q.answered_at, 'answeredBy', q.answered_by)
$$;

create function fleet.plan_read_company(p_org uuid, p_data jsonb) returns jsonb language sql set search_path to '' as $$
  select jsonb_build_object('organizationId', o.id, 'name', o.name, 'serviceLines', o.service_lines, 'stamp', c.id || ':' || c.row_version,
    'package', jsonb_build_object('id', p.id, 'name', p.name, 'staffOnly', p.staff_only, 'current', p.current_version_id = v.id),
    'priceMinor', c.price_minor, 'minChargeMinor', c.min_charge_minor, 'priceWhy', c.price_why, 'packagePriceMinor', v.price_minor, 'nextPriceMinor', c.next_price_minor, 'nextPriceOn', c.next_price_on,
    'startsAt', c.starts_at, 'extraReads', c.extra_reads, 'extraReadsPriceMinor', c.extra_reads_price_minor, 'readsPerDriver', v.reads_per_driver, 'total', fleet.plan_total(o.id),
    'features', (select jsonb_agg(jsonb_build_object('key', s.key, 'partOf', s.part_of, 'name', s.name, 'state', s.state, 'why', s.why, 'paused', s.paused,
      'kind', r.kind, 'priceMinor', r.price_minor, 'chargedBy', f.charged_by, 'endsOn', r.ends_on, 'reason', r.why, 'by', r.made_by, 'listPriceMinor', f.extra_price_minor, 'cost', f.staff_cost, 'takenAway', f.taken_away_at is not null,
      'needs', fleet.plan_with_needs(o.id, s.key)) order by f.sort)
      from fleet.plan_features(o.id) s join fleet.product_features f on f.key = s.key left join fleet.company_plan_features r on r.organization_id = o.id and r.feature_key = s.key and r.ended_at is null),
    'changes', fleet.plan_changes_of(o.id), 'losing', (select coalesce(jsonb_agg(to_jsonb(l)), '[]') from fleet.plan_losing(o.id) l),
    'waitsFor', fleet.plan_waits_for(o.id, fleet.plan_next_monday(fleet.plan_today())),
    'oldWeeks', case when 'driver_pay' = any (fleet.plan_have(o.id)) then '[]' else (select coalesce(jsonb_agg(jsonb_build_object('week', w.week, 'driver', coalesce(d.name, 'A driver'), 'amount', w.amount) order by w.week, d.name), '[]')
      from fleet.plan_old_weeks(o.id, fleet.plan_today()) w left join lateral (select x.name from fleet.drivers x where x.organization_id = o.id::text and w.driver_id in (x.id::text, x.user_id::text) limit 1) d on true where w.kind = 'company_owes') end,
    'readsUsed', (select coalesce(max(u.reads), 0) from private.ai_allowance_use u where u.kind = 'company' and u.subject_id = o.id::text and u.period = to_char(fleet.plan_today(), 'YYYY-MM')),
    'readsLimit', private.ai_month_limit('company', o.id::text, to_char(fleet.plan_today(), 'YYYY-MM')),
    'requests', (select coalesce(jsonb_agg(fleet.plan_request_of(q) order by q.asked_at desc), '[]') from fleet.plan_requests q where q.organization_id = o.id and q.state = 'asked'),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('at', h.created_at, 'action', h.action, 'by', h.made_by, 'why', h.why, 'data', h.data - 'preview') order by h.created_at desc), '[]')
      from (select * from fleet.plan_commands x where x.organization_id = o.id and x.action not in ('ask', 'team_ask', 'team_forward', 'team_dismiss') order by x.created_at desc limit 50) h))
  from public.organizations o join fleet.company_plans c on c.organization_id = o.id and c.state = 'current' join fleet.package_versions v on v.id = c.version_id join fleet.packages p on p.id = v.package_id where o.id = p_org
$$;

create function fleet.plan_read_companies(p_org uuid, p_data jsonb) returns jsonb language sql stable set search_path to '' as $$
  with hit as (
    select o.id, o.name, c.price_minor, c.extra_reads, p.id as package_id, p.name as package, p.staff_only,
      count(*) over () as n
    from public.organizations o join fleet.company_plans c on c.organization_id = o.id and c.state = 'current' join fleet.package_versions v on v.id = c.version_id join fleet.packages p on p.id = v.package_id
    where (nullif(btrim(p_data ->> 'q'), '') is null or position(lower(btrim(p_data ->> 'q')) in lower(o.name)) > 0)
      and (nullif(p_data ->> 'packageId', '') is null or p.id::text = p_data ->> 'packageId')
      and (nullif(p_data ->> 'feature', '') is null or exists (select 1 from fleet.company_feature_copy k where k.organization_id = o.id and k.states -> (p_data ->> 'feature') ->> 'state' = 'on'))
      and (coalesce((p_data ->> 'hasExtra')::boolean, false) = false or c.extra_reads > 0 or exists (select 1 from fleet.company_plan_features r where r.organization_id = o.id and r.ended_at is null and r.kind in ('extra', 'free')))
      and (coalesce((p_data ->> 'noPrice')::boolean, false) = false or c.price_minor is null)
      and (coalesce((p_data ->> 'changeWaiting')::boolean, false) = false or exists (select 1 from fleet.company_feature_changes w where w.organization_id = o.id and w.state = 'waiting'))
    order by lower(o.name), o.id limit least(coalesce((p_data ->> 'limit')::integer, 50), 5000) offset greatest(coalesce((p_data ->> 'from')::integer, 0), 0)
  ), every as (
    select count(*) as n, sum((fleet.plan_total(c.organization_id) ->> 'totalMinor')::bigint) as minor, count(*) filter (where exists (select 1 from fleet.company_feature_changes w where w.organization_id = c.organization_id and w.state = 'waiting')) as waiting
    from fleet.company_plans c where c.state = 'current'
  )
  select jsonb_build_object('all', (select jsonb_build_object('count', e.n, 'monthMinor', e.minor, 'waiting', e.waiting) from every e), 'count', coalesce(max(h.n), 0), 'companies', coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'packageId', h.package_id, 'package', h.package, 'staffOnly', h.staff_only, 'priceMinor', h.price_minor, 'extraReads', h.extra_reads, 'total', fleet.plan_total(h.id),
    'extras', (select coalesce(jsonb_agg(jsonb_build_object('key', f.key, 'name', f.name, 'kind', r.kind) order by f.sort), '[]') from fleet.company_plan_features r join fleet.product_features f on f.key = r.feature_key where r.organization_id = h.id and r.ended_at is null and r.kind in ('extra', 'free')),
    'changes', (select coalesce(jsonb_agg(jsonb_build_object('kind', w.kind, 'name', coalesce(f.name, k.name), 'dueOn', w.due_on) order by w.due_on), '[]') from fleet.company_feature_changes w left join fleet.product_features f on f.key = w.feature_key
      left join fleet.company_plans q on q.id = w.plan_id left join fleet.package_versions y on y.id = q.version_id left join fleet.packages k on k.id = y.package_id where w.organization_id = h.id and w.state = 'waiting')) order by lower(h.name), h.id), '[]'))
  from hit h
$$;

create function fleet.plan_read_requests(p_org uuid, p_data jsonb) returns jsonb language sql stable set search_path to '' as $$
  with hit as (select q, count(*) over () as n from fleet.plan_requests q where case when coalesce(p_data ->> 'state', 'asked') = 'asked' then q.state = 'asked' else q.state in ('added', 'declined') end
    order by coalesce(q.answered_at, q.asked_at) desc limit 50 offset greatest(coalesce((p_data ->> 'from')::integer, 0), 0))
  select jsonb_build_object('count', coalesce(max(h.n), 0), 'requests', coalesce(jsonb_agg(fleet.plan_request_of(h.q) order by coalesce((h.q).answered_at, (h.q).asked_at) desc), '[]')) from hit h
$$;

-- The company's own page. No other company, no cost to Roam, and Everything is never named as something to buy.
create function fleet.plan_read_mine(p_org uuid, p_data jsonb) returns jsonb language sql set search_path to '' as $$
  with me as (select c.*, v.package_id, v.reads_per_driver, p.name as package, p.words, p.staff_only from fleet.company_plans c join fleet.package_versions v on v.id = c.version_id join fleet.packages p on p.id = v.package_id where c.organization_id = p_org and c.state = 'current'),
  st as (select * from fleet.plan_features(p_org))
  select jsonb_build_object('package', jsonb_build_object('name', me.package, 'words', me.words), 'priceMinor', me.price_minor, 'minChargeMinor', me.min_charge_minor, 'extraReads', me.extra_reads, 'total', fleet.plan_total(p_org) - 'unpriced',
    'features', (select jsonb_agg(jsonb_build_object('key', st.key, 'partOf', st.part_of, 'name', st.name, 'words', f.words, 'state', st.state, 'why', case when st.why in ('always', 'package', 'extra', 'free') then st.why else 'not_in_plan' end,
      'priceMinor', case when f.part_of is null then f.extra_price_minor end, 'chargedBy', f.charged_by, 'offered', f.taken_away_at is null and not (f.key = 'rental' and me.staff_only and st.why = 'service')) order by f.sort) from st join fleet.product_features f on f.key = st.key),
    'packages', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'words', p.words, 'priceMinor', v.price_minor, 'minChargeMinor', v.min_charge_minor,
      'features', (select jsonb_agg(f.name order by f.sort) from fleet.package_version_features x join fleet.product_features f on f.key = x.feature_key where x.version_id = v.id and f.part_of is null)) order by p.created_at, p.name), '[]')
      from fleet.packages p join fleet.package_versions v on v.id = p.current_version_id where p.state = 'live' and not p.staff_only and p.id <> me.package_id),
    'losing', (select coalesce(jsonb_agg(jsonb_build_object('key', l.key, 'name', l.name, 'dueOn', l.due_on)), '[]') from fleet.plan_losing(p_org) l),
    'requests', (select coalesce(jsonb_agg(fleet.plan_request_of(q) - 'answeredBy' - 'company' order by q.asked_at desc), '[]') from (select distinct on (x.kind, coalesce(x.package_id::text, x.feature_key, '')) x.* from fleet.plan_requests x
      where x.organization_id = p_org and x.state in ('asked', 'added', 'declined') order by x.kind, coalesce(x.package_id::text, x.feature_key, ''), x.asked_at desc) q),
    'team', (select coalesce(jsonb_agg(fleet.plan_request_of(q) - 'answeredBy' - 'company' order by q.asked_at desc), '[]') from fleet.plan_requests q where q.organization_id = p_org and q.state = 'team'))
  from me
$$;

-- Not "stable": the photo reading limit keeps a row for each month, made the first time it is read.
create function public.svc_plan_read(p_what text, p_org uuid, p_data jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare v jsonb;
begin
  if p_what not in ('packages', 'features', 'companies', 'company', 'requests', 'mine') then raise exception 'PLAN:wrong' using detail = 'That isn''t known.'; end if;
  execute format('select fleet.%I($1, $2)', 'plan_read_' || p_what) into v using p_org, coalesce(p_data, '{}'::jsonb);
  return v;
end $$;

-- Weeks that can still be paid and closed after Driver pay is gone, because the company owes the driver.
create function public.svc_plan_old_weeks(p_org uuid) returns date[] language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(distinct w.week), '{}') from fleet.plan_old_weeks(p_org, fleet.plan_today()) w where w.kind = 'company_owes'
$$;

do $$
declare r record;
begin
  for r in select p.oid::regprocedure as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'fleet' and p.proname like 'plan\_%') or (n.nspname = 'public' and p.proname like 'svc\_plan\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.f);
    execute format('grant execute on function %s to service_role', r.f);
  end loop;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('fleet-plans-hourly', '12 * * * *', 'select fleet.plan_hourly()');
  end if;
end $$;

notify pgrst, 'reload schema';

-- The same lock as the loop above, written out so the repository check can read it.
revoke all on function public.svc_plan_command(uuid, uuid, text, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.svc_plan_read(text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.svc_plan_old_weeks(uuid) from public, anon, authenticated;
