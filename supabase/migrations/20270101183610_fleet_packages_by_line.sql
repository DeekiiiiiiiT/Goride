-- Fleet packages by service line: Starter, Standard and Complete for Rideshare and for Rental, the sum for more vehicles,
-- and one step that changes a company's services and its packages together.
-- Plan: docs/plans/fleet-packages-by-line.md (sections 4, 5 and 8). Customers see nothing new: every new package is a draft.
-- Undo: there is no automatic way back once a company is on a line package. Before that, the old columns can be rebuilt from company_plan_lines.
set local lock_timeout = '10s';
set constraints all immediate; -- nothing left waiting when the tables change

-- What everyone has now. Compared at the end: nobody may gain or lose anything.
create temp table plan_before on commit drop as
select o.id, fleet.plan_have(o.id) as have, private.ai_month_limit('company', o.id::text, to_char(fleet.plan_today(), 'YYYY-MM')) as reads
from public.organizations o where o.product_line = 'fleet' and not o.is_external;

-- Nothing typed by hand may be lost: the three drafts are replaced, so they must be as they were made.
do $$
declare v text;
begin
  select string_agg(p.name, ', ' order by p.name) into v from fleet.packages p
  where not p.staff_only and (p.name not in ('Starter', 'Standard', 'Complete') or p.state <> 'draft' or p.row_version > 1
    or exists (select 1 from fleet.company_plans c join fleet.package_versions x on x.id = c.version_id where x.package_id = p.id));
  if v is not null then raise exception 'Stopped: these packages were used or changed by hand: %', v; end if;
  if (select count(*) from fleet.packages p where not p.staff_only) <> 3 then raise exception 'Stopped: Starter, Standard and Complete are not all there'; end if;
  if (select count(*) from fleet.packages p where p.staff_only and p.is_start and p.state = 'live') <> 1 or (select count(*) from fleet.packages p where p.staff_only) <> 1 then raise exception 'Stopped: there is not exactly one staff package'; end if;
end $$;

-- ── Tables ──────────────────────────────────────────────────────────────────────────────────────
alter table fleet.packages add column service_line text check (service_line in ('rideshare', 'rental')),
  add column level text check (level in ('starter', 'standard', 'complete', 'custom', 'staff')),
  add column for_org uuid references public.organizations (id) on delete cascade,
  add column starts_on date, -- a custom package: the day its company starts on it, and Roam's own note
  add column note text check (length(note) <= 500);
update fleet.packages set level = case when staff_only then 'staff' else lower(name) end, service_line = case when staff_only then null else 'rideshare' end;
drop index fleet.packages_live_name_key;
drop index fleet.packages_one_start_key;
alter table fleet.packages drop column staff_only, drop column is_start, alter column level set not null,
  add constraint packages_line_check check ((level in ('starter', 'standard', 'complete')) = (service_line is not null)),
  add constraint packages_company_check check ((level = 'custom') = (for_org is not null)),
  add constraint packages_custom_only_check check (level = 'custom' or (starts_on is null and note is null));
create unique index packages_one_live_line_key on fleet.packages (service_line, level) where state = 'live' and service_line is not null;
create unique index packages_one_live_staff_key on fleet.packages (level) where state = 'live' and level = 'staff';
create unique index packages_live_custom_name_key on fleet.packages (for_org, lower(btrim(name))) where state = 'live' and level = 'custom';
create index packages_for_org_idx on fleet.packages (for_org) where for_org is not null;

-- "From the 11th vehicle, 10% less": up to five steps, each later and bigger than the one before.
create function fleet.plan_bands_right(p_bands jsonb) returns boolean language plpgsql immutable set search_path to '' as $$
declare b jsonb; v_from numeric := 1; v_less numeric := 0;
begin
  if jsonb_typeof(p_bands) is distinct from 'array' or jsonb_array_length(p_bands) > 5 then return false; end if;
  for b in select * from jsonb_array_elements(p_bands) loop
    if jsonb_typeof(b -> 'from') is distinct from 'number' or jsonb_typeof(b -> 'percent') is distinct from 'number' then return false; end if;
    if (b ->> 'from')::numeric <= v_from or (b ->> 'percent')::numeric <= v_less or (b ->> 'from')::numeric > 10000 or (b ->> 'percent')::numeric > 90
      or (b ->> 'from')::numeric <> trunc((b ->> 'from')::numeric) or (b ->> 'percent')::numeric <> trunc((b ->> 'percent')::numeric) then return false; end if;
    v_from := (b ->> 'from')::numeric; v_less := (b ->> 'percent')::numeric;
  end loop;
  return true;
end $$;

-- The defaults are what the staff package has today: by vehicle, at least 500 reads, no lower price, 12 months.
alter table fleet.package_versions add column charged text not null default 'vehicle' check (charged in ('vehicle', 'flat')),
  add column reads_min integer not null default 500 check (reads_min between 0 and 1000000),
  add column bands jsonb not null default '[]' check (fleet.plan_bands_right(bands)),
  add column months_paid integer not null default 12 check (months_paid between 1 and 12);

alter table fleet.company_plans add column level text check (level in ('starter', 'standard', 'complete', 'custom', 'staff')),
  add column keep_free boolean not null default false,
  add column starts_on date; -- a move that waits for a day somebody picked
-- Features go on a Monday. A move to a package can have a day of its own.
alter table fleet.company_feature_changes drop constraint company_feature_changes_due_on_check,
  add constraint company_feature_changes_due_on_check check (kind = 'package' or extract(isodow from due_on) = 1);

-- "Contact sales": who to call, for how many vehicles and which services.
alter table fleet.plan_requests drop constraint plan_requests_kind_check,
  add constraint plan_requests_kind_check check (kind in ('package', 'feature', 'reads', 'custom')),
  add column contact_name text check (length(contact_name) <= 80),
  add column phone text check (length(phone) <= 30),
  add column vehicles integer check (vehicles between 1 and 100000),
  add column lines text[],
  add column talked_at timestamptz,
  add column talked_by text,
  add constraint plan_requests_custom_check check (case when kind = 'custom' then contact_name is not null and phone is not null and vehicles is not null and lines is not null else num_nonnulls(contact_name, phone, vehicles, lines, talked_at) = 0 end);

-- What a company agreed, one row for each of its services. The staff package and a custom one cover every service: one row, no service.
create table fleet.company_plan_lines (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references fleet.company_plans (id) on delete cascade,
  service_line text check (service_line in ('rideshare', 'rental')),
  version_id uuid not null references fleet.package_versions (id),
  charged text not null check (charged in ('vehicle', 'flat')),
  price_minor bigint check (price_minor >= 0),
  min_charge_minor bigint check (min_charge_minor >= 0),
  price_why text,
  bands jsonb not null check (fleet.plan_bands_right(bands)),
  months_paid integer not null check (months_paid between 1 and 12),
  reads_per_driver integer check (reads_per_driver between 0 and 100000), -- null = the normal number set in Dominion
  reads_min integer not null check (reads_min between 0 and 1000000),
  next_price_minor bigint check (next_price_minor >= 0),
  next_min_charge_minor bigint check (next_min_charge_minor >= 0),
  next_price_on date,
  created_at timestamptz not null default now(),
  constraint company_plan_lines_one_key unique nulls not distinct (plan_id, service_line)
);
create index company_plan_lines_version_idx on fleet.company_plan_lines (version_id);

insert into fleet.company_plan_lines (plan_id, version_id, charged, price_minor, min_charge_minor, price_why, bands, months_paid, reads_per_driver, reads_min, next_price_minor, next_min_charge_minor, next_price_on)
select p.id, v.id, v.charged, p.price_minor, p.min_charge_minor, p.price_why, v.bands, v.months_paid, v.reads_per_driver, v.reads_min, p.next_price_minor, p.next_min_charge_minor, p.next_price_on
from fleet.company_plans p join fleet.package_versions v on v.id = p.version_id;
update fleet.company_plans p set level = k.level, keep_free = true from fleet.package_versions v join fleet.packages k on k.id = v.package_id where v.id = p.version_id;
alter table fleet.company_plans alter column level set not null, drop column version_id, drop column price_minor, drop column min_charge_minor, drop column price_why,
  drop column next_price_minor, drop column next_min_charge_minor, drop column next_price_on;

-- Who was in the fleet on a day: one row for each vehicle, so one in two services can't be added twice.
create table fleet.company_counts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  counted_for date not null,
  tracked_cars integer not null check (tracked_cars >= 0),
  cards integer not null check (cards >= 0),
  counted_at timestamptz not null default now(),
  unique (organization_id, counted_for)
);
create table fleet.company_count_vehicles (
  count_id uuid not null references fleet.company_counts (id) on delete cascade,
  vehicle_id text not null,
  service_lines text[] not null default '{}',
  primary key (count_id, vehicle_id)
);
drop table fleet.company_month_counts;

do $$
declare t text;
begin
  foreach t in array array['company_plan_lines', 'company_counts', 'company_count_vehicles'] loop
    execute format('alter table fleet.%I enable row level security', t);
    execute format('revoke all on fleet.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on fleet.%I to service_role', t);
  end loop;
end $$;

-- ── Small helpers ───────────────────────────────────────────────────────────────────────────────
create function fleet.plan_is_line_level(p_level text) returns boolean language sql immutable set search_path to '' as $$ select p_level in ('starter', 'standard', 'complete') $$;
create function fleet.plan_line_name(p_line text) returns text language sql immutable set search_path to '' as $$ select case p_line when 'rideshare' then 'Rideshare' when 'rental' then 'Rental' when 'rush_delivery' then 'Delivery' else p_line end $$;
create function fleet.plan_package_label(p_line text, p_name text) returns text language sql immutable set search_path to '' as $$ select coalesce(fleet.plan_line_name(p_line) || ' ', '') || p_name $$;
-- Kept in step with businessTypeForLines in supabase/functions/_shared/serviceLines.ts.
create function fleet.plan_business_type(p_lines text[]) returns text language sql immutable set search_path to '' as $$
  select case when 'rideshare' = any (p_lines) then 'rideshare' when 'rush_delivery' = any (p_lines) then 'delivery' when 'rental' = any (p_lines) then 'rental' else 'rideshare' end
$$;
-- The same list, whatever its order.
create function fleet.plan_same(a text[], b text[]) returns boolean language sql immutable set search_path to '' as $$ select coalesce(a, '{}') @> coalesce(b, '{}') and coalesce(b, '{}') @> coalesce(a, '{}') $$;
create function fleet.plan_lines_in(p_plan uuid) returns text[] language sql stable set search_path to '' as $$
  select coalesce(array_agg(l.service_line order by l.service_line = 'rideshare' desc) filter (where l.service_line is not null), '{}') from fleet.company_plan_lines l where l.plan_id = p_plan
$$;
create function fleet.plan_name(p_plan uuid) returns text language sql stable set search_path to '' as $$
  select k.name from fleet.company_plan_lines l join fleet.package_versions v on v.id = l.version_id join fleet.packages k on k.id = v.package_id where l.plan_id = p_plan order by l.service_line = 'rideshare' desc nulls last limit 1
$$;
-- The services a vehicle can be charged in. In none of the company's, it counts in the company's main one.
create function fleet.plan_vehicle_lines(p_vehicle text[], p_company text[]) returns text[] language sql immutable set search_path to '' as $$
  select case when coalesce(p_vehicle, '{}') && p_company then array(select x from unnest(p_company) x where x = any (p_vehicle))
    when 'rideshare' = any (p_company) then '{rideshare}'::text[] else p_company[1:1] end
$$;
-- The price of the n-th vehicle, rounded down to a whole cent.
create function fleet.plan_less(p_price bigint, p_bands jsonb, n bigint) returns bigint language sql immutable set search_path to '' as $$
  select p_price * (100 - coalesce((select max((b ->> 'percent')::integer) from jsonb_array_elements(p_bands) b where (b ->> 'from')::bigint <= n), 0)) / 100
$$;

-- ── A package is always the right one for its row ───────────────────────────────────────────────
create function fleet.plan_package_fixed() returns trigger language plpgsql set search_path to '' as $$
begin
  if (new.level, new.service_line, new.for_org) is distinct from (old.level, old.service_line, old.for_org) then raise exception 'PLAN:locked' using detail = 'A package never changes its service, level or company.'; end if;
  return new;
end $$;
create trigger packages_fixed before update on fleet.packages for each row execute function fleet.plan_package_fixed();

create function fleet.plan_line_right() returns trigger language plpgsql set search_path to '' as $$
declare p fleet.company_plans; k fleet.packages;
begin
  select * into p from fleet.company_plans where id = new.plan_id;
  select x.* into k from fleet.packages x join fleet.package_versions v on v.package_id = x.id where v.id = new.version_id;
  if k.level is distinct from p.level or k.service_line is distinct from new.service_line or (k.for_org is not null and k.for_org <> p.organization_id) then
    raise exception 'PLAN:level' using detail = 'Every service of a company is on the same level.';
  end if;
  return new;
end $$;
create trigger company_plan_lines_right before insert or update on fleet.company_plan_lines for each row execute function fleet.plan_line_right();

-- The list of services and the packages can't disagree, whoever writes the list.
create function fleet.plan_list_matches() returns trigger language plpgsql security definer set search_path to '' as $$
declare p fleet.company_plans;
begin
  select * into p from fleet.company_plans c where c.organization_id = new.id and c.state = 'current';
  if fleet.plan_is_line_level(p.level) and not fleet.plan_same(new.service_lines, fleet.plan_lines_in(p.id)) then
    raise exception 'PLAN:lines' using detail = 'This company pays for each service, so its services change on its Plan tab.';
  end if;
  return null;
end $$;
create trigger organizations_plan_lines after update of service_lines on public.organizations for each row execute function fleet.plan_list_matches();

-- The same from the other side, when the whole step is done.
create function fleet.plan_is_whole() returns trigger language plpgsql security definer set search_path to '' as $$
declare p fleet.company_plans; v_n integer;
begin
  select * into p from fleet.company_plans where id = (case tg_table_name when 'company_plans' then to_jsonb(new) ->> 'id' else coalesce(to_jsonb(new), to_jsonb(old)) ->> 'plan_id' end)::uuid;
  if p.id is null or p.state not in ('current', 'waiting') then return null; end if;
  select count(*) into v_n from fleet.company_plan_lines where plan_id = p.id;
  if v_n = 0 or (not fleet.plan_is_line_level(p.level) and v_n <> 1)
    or (p.state = 'current' and fleet.plan_is_line_level(p.level) and not fleet.plan_same(fleet.plan_lines_in(p.id), (select o.service_lines from public.organizations o where o.id = p.organization_id))) then
    raise exception 'PLAN:lines' using detail = 'The company''s services and its packages don''t match.';
  end if;
  return null;
end $$;
create constraint trigger company_plans_whole after insert or update on fleet.company_plans deferrable initially deferred for each row execute function fleet.plan_is_whole();
create constraint trigger company_plan_lines_whole after insert or update or delete on fleet.company_plan_lines deferrable initially deferred for each row execute function fleet.plan_is_whole();

create function fleet.plan_lines_copy_changed() returns trigger language plpgsql security definer set search_path to '' as $$
declare v_org uuid := (select p.organization_id from fleet.company_plans p where p.id = (coalesce(to_jsonb(new), to_jsonb(old)) ->> 'plan_id')::uuid and p.state in ('current', 'waiting'));
begin
  if v_org is not null then perform fleet.plan_write_copy(v_org); end if;
  return null;
end $$;
create trigger company_plan_lines_copy after insert or update or delete on fleet.company_plan_lines for each row execute function fleet.plan_lines_copy_changed();

-- ── What a company has ──────────────────────────────────────────────────────────────────────────
-- p_as_if answers "and if...": versions and lines (only these packages and services), add, off, take (features), end (rows of company_plan_features).
create or replace function fleet.plan_have(p_org uuid, p_as_if jsonb default '{}') returns text[]
language sql stable set search_path to '' as $$
  with sim as (
    select array(select jsonb_array_elements_text(coalesce(p_as_if -> 'add', '[]'))) as adds,
      array(select jsonb_array_elements_text(coalesce(p_as_if -> 'off', '[]'))) as offs,
      array(select jsonb_array_elements_text(coalesce(p_as_if -> 'take', '[]'))) as takes,
      array(select jsonb_array_elements_text(coalesce(p_as_if -> 'end', '[]'))) as ends
  ), own as (
    select r.feature_key, r.kind from fleet.company_plan_features r, sim
    where r.organization_id = p_org and r.ended_at is null and not (r.id::text = any (sim.ends)) and not (r.feature_key = any (sim.adds))
  ), versions as (
    -- While a move waits, both packages count: what is new starts at once, what is going stays until its day.
    select x::uuid as id from jsonb_array_elements_text(coalesce(p_as_if -> 'versions', '[]')) x
    union
    select l.version_id from fleet.company_plans p join fleet.company_plan_lines l on l.plan_id = p.id where not (p_as_if ? 'versions') and p.organization_id = p_org and p.state in ('current', 'waiting')
  ), given as (
    select o.feature_key as key from own o where o.kind in ('extra', 'free') union select unnest(sim.adds) from sim
  )
  select fleet.plan_working(array(
    select f.key from fleet.product_features f, sim
    where (f.key = 'base'
        or exists (select 1 from fleet.package_version_features v join versions x on x.id = v.version_id where v.feature_key = f.key)
        or exists (select 1 from given g where g.key = f.key or g.key = f.part_of))
      and not exists (select 1 from own o where o.kind = 'off' and o.feature_key = f.key)
      and not (f.key = any (sim.offs)) and not (f.key = any (sim.takes))
      -- Taken away from everyone: gone, except where the company is still waiting for its day.
      and (f.taken_away_at is null or exists (select 1 from fleet.company_feature_changes c where c.organization_id = p_org and c.kind = 'take_away' and c.feature_key = f.key and c.state = 'waiting'))
  ), case when p_as_if ? 'lines' then array(select jsonb_array_elements_text(p_as_if -> 'lines')) else fleet.plan_company_lines(p_org) end)
$$;

create or replace function fleet.plan_features(p_org uuid) returns table (key text, part_of text, name text, state text, why text, paused boolean)
language plpgsql stable set search_path to '' as $$
declare v_have text[]; v_view text[]; v_lines text[];
begin
  if not exists (select 1 from public.organizations o where o.id = p_org and o.product_line = 'fleet' and not o.is_external) then return; end if;
  v_have := fleet.plan_have(p_org);
  v_lines := fleet.plan_company_lines(p_org);
  select coalesce(array_agg(f.key), '{}') into v_view from fleet.product_features f where f.part_of is null and not (f.key = any (v_have)) and fleet.plan_has_records(p_org, f.key);
  return query
  select f.key, f.part_of, f.name,
    case when f.key = any (v_have) then 'on' when f.key = any (v_view) or f.part_of = any (v_view) then 'view' else 'off' end,
    case
      when f.key = 'base' then 'always'
      when f.key = any (v_have) then
        case when r.kind = 'extra' then 'extra' when r.kind = 'free' then 'free'
          when f.part_of is not null and pr.kind in ('extra', 'free') then pr.kind else 'package' end
      when r.kind = 'off' then 'turned_off'
      when f.taken_away_at is not null then 'taken_away'
      when f.key = 'rental' and not ('rental' = any (v_lines)) then 'service'
      when f.part_of is not null and not (f.part_of = any (v_have)) then 'part'
      when r.kind in ('extra', 'free') or exists (
        select 1 from fleet.company_plans p join fleet.company_plan_lines l on l.plan_id = p.id join fleet.package_version_features v on v.version_id = l.version_id
        where p.organization_id = p_org and p.state in ('current', 'waiting') and v.feature_key = f.key) then 'needs'
      else 'not_in_plan'
    end,
    f.paused_at is not null or coalesce(parent.paused_at is not null, false)
  from fleet.product_features f
  left join fleet.product_features parent on parent.key = f.part_of
  left join fleet.company_plan_features r on r.organization_id = p_org and r.feature_key = f.key and r.ended_at is null
  left join fleet.company_plan_features pr on pr.organization_id = p_org and pr.feature_key = f.part_of and pr.ended_at is null
  order by f.sort;
end $$;

-- The packages a company may see or ask for. Its own services only, and a custom one only if it is theirs.
create function fleet.plan_offered(p_org uuid) returns setof fleet.packages language sql stable set search_path to '' as $$
  select k.* from fleet.packages k cross join (select fleet.plan_company_lines(p_org) as lines) c
  where k.state = 'live' and (k.for_org = p_org or (k.service_line = any (c.lines) and c.lines <@ '{rideshare,rental}'::text[]))
$$;

-- A new company starts on the staff package until packages are for sale.
create or replace function fleet.plan_start_company() returns trigger language plpgsql security definer set search_path to '' as $$
declare v uuid; v_plan uuid;
begin
  if new.product_line is distinct from 'fleet' or new.is_external then return null; end if;
  if not exists (select 1 from fleet.company_plans p where p.organization_id = new.id and p.state = 'current') then
    select p.current_version_id into v from fleet.packages p where p.level = 'staff' and p.state = 'live';
    if v is null then raise exception 'PLAN:no_start' using detail = 'New companies have no package to start on.'; end if;
    insert into fleet.company_plans (organization_id, level, why, made_by) values (new.id, 'staff', 'New company', 'Roam') returning id into v_plan;
    perform fleet.plan_add_line(v_plan, null, v);
  else
    perform fleet.plan_write_copy(new.id); -- its services changed: Rental follows them
  end if;
  return null;
end $$;

-- ── Plans: made, copied, dropped ────────────────────────────────────────────────────────────────
-- A row with the version's own terms, or what staff typed for this company.
create function fleet.plan_add_line(p_plan uuid, p_line text, p_version uuid, p_terms jsonb default '{}', p_why text default null) returns void language sql set search_path to '' as $$
  insert into fleet.company_plan_lines (plan_id, service_line, version_id, charged, price_minor, min_charge_minor, price_why, bands, months_paid, reads_per_driver, reads_min)
  select p_plan, p_line, v.id, v.charged, t.price, t.least, case when t.price is distinct from v.price_minor or t.least is distinct from v.min_charge_minor then p_why end, v.bands, v.months_paid, v.reads_per_driver, v.reads_min
  from fleet.package_versions v cross join lateral (select
    case when p_terms ? 'priceMinor' then fleet.plan_minor(p_terms, 'priceMinor', 'The price') else v.price_minor end as price,
    case when p_terms ? 'minChargeMinor' then fleet.plan_minor(p_terms, 'minChargeMinor', 'The smallest monthly charge') else v.min_charge_minor end as least) t
  where v.id = p_version
$$;

-- The plan to build the next one from: the one they have, or the same one already waiting because its package was edited.
create function fleet.plan_latest(p_org uuid) returns uuid language sql stable set search_path to '' as $$
  select coalesce((select w.id from fleet.company_plans w where w.organization_id = p_org and w.state = 'waiting' and not exists (
      select package_id, service_line from fleet.company_plan_lines l join fleet.package_versions v on v.id = l.version_id where l.plan_id = w.id
      except select package_id, service_line from fleet.company_plan_lines l join fleet.package_versions v on v.id = l.version_id where l.plan_id = c.id)
    and fleet.plan_same(fleet.plan_lines_in(w.id), fleet.plan_lines_in(c.id))), c.id)
  from fleet.company_plans c where c.organization_id = p_org and c.state = 'current'
$$;

-- A waiting copy of a plan. What a company agreed comes with it: an edited package changes features, never terms.
create function fleet.plan_next(p_from uuid, p_level text, p_why text, p_by text) returns uuid language sql set search_path to '' as $$
  insert into fleet.company_plans (organization_id, level, state, extra_reads, extra_reads_price_minor, keep_free, why, made_by)
  select organization_id, p_level, 'waiting', extra_reads, extra_reads_price_minor, keep_free, p_why, p_by from fleet.company_plans where id = p_from returning id
$$;
create function fleet.plan_copy_lines(p_from uuid, p_to uuid, p_keep text[] default null, p_package uuid default null, p_version uuid default null) returns void language sql set search_path to '' as $$
  insert into fleet.company_plan_lines (plan_id, service_line, version_id, charged, price_minor, min_charge_minor, price_why, bands, months_paid, reads_per_driver, reads_min, next_price_minor, next_min_charge_minor, next_price_on)
  select p_to, l.service_line, case when v.package_id = p_package then p_version else l.version_id end, l.charged, l.price_minor, l.min_charge_minor, l.price_why, l.bands, l.months_paid, l.reads_per_driver, l.reads_min, l.next_price_minor, l.next_min_charge_minor, l.next_price_on
  from fleet.company_plan_lines l join fleet.package_versions v on v.id = l.version_id where l.plan_id = p_from and (p_keep is null or l.service_line = any (p_keep))
$$;
create function fleet.plan_drop_move(p_org uuid) returns void language plpgsql set search_path to '' as $$
begin
  update fleet.company_feature_changes set state = 'cancelled', done_at = now() where organization_id = p_org and kind = 'package' and state = 'waiting';
  update fleet.company_plans set state = 'cancelled', ended_at = now() where organization_id = p_org and state = 'waiting';
end $$;

-- A change that takes something away waits for a Monday; one that doesn't happens now. A move with a day of its own waits for that day first.
create or replace function fleet.plan_lose(p_org uuid, p_kind text, p_feature text, p_plan uuid, p_row uuid, p_why text, p_by text, p_due date default null) returns uuid
language plpgsql set search_path to '' as $$
declare c fleet.company_feature_changes; v_id uuid; v_due date := coalesce(p_due, fleet.plan_next_monday(fleet.plan_today())); v_start date; v_keeps boolean;
begin
  select id into v_id from fleet.company_feature_changes where organization_id = p_org and kind = p_kind and coalesce(feature_key, '') = coalesce(p_feature, '') and state = 'waiting';
  if v_id is not null then
    update fleet.company_feature_changes set due_on = least(due_on, v_due), why = coalesce(p_why, why) where id = v_id;
  else
    insert into fleet.company_feature_changes (organization_id, kind, feature_key, plan_id, plan_feature_id, due_on, why, made_by)
    values (p_org, p_kind, p_feature, p_plan, p_row, v_due, p_why, p_by) returning id into v_id;
  end if;
  select * into c from fleet.company_feature_changes where id = v_id;
  if p_kind in ('free_ends', 'take_away') then return v_id; end if;
  v_keeps := fleet.plan_have(p_org, fleet.plan_change_as_if(c)) @> fleet.plan_have(p_org);
  select starts_on into v_start from fleet.company_plans where id = c.plan_id and starts_on > fleet.plan_today();
  if v_start is not null then
    update fleet.company_feature_changes set due_on = case when v_keeps then v_start else fleet.plan_next_monday(v_start - 1) end where id = v_id;
  elsif v_keeps then
    perform fleet.plan_make_happen(v_id);
  end if;
  return v_id;
end $$;

-- Why a service can't come off yet, in words. Null = it can.
create function fleet.plan_line_stuck(p_org uuid, p_lines text[]) returns text language plpgsql stable set search_path to '' as $$
declare v_now text[] := fleet.plan_company_lines(p_org); v_gone text[] := fleet.plan_minus(v_now, p_lines); v_n integer;
begin
  if 'rental' = any (v_gone) and exists (select 1 from fleet.rentals r where r.organization_id = p_org and r.status in ('booked', 'out', 'returned')) then return 'Close every rental first, then Rental can come off.'; end if;
  select count(*) into v_n from fleet.vehicles v where v.organization_id = p_org::text and v.left_fleet_on is null and coalesce(v.service_lines, '{}') && v_gone and not (coalesce(v.service_lines, '{}') && p_lines);
  if v_n > 0 then return case v_n when 1 then '1 vehicle is' else v_n || ' vehicles are' end || ' only in ' || fleet.plan_line_name(v_gone[1]) || '. Change that first.'; end if;
  return null;
end $$;

-- ── Losing something ────────────────────────────────────────────────────────────────────────────
create function fleet.plan_as_plan(p_plan uuid) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object('versions', (select jsonb_agg(l.version_id) from fleet.company_plan_lines l where l.plan_id = p.id))
    || case when fleet.plan_is_line_level(p.level) then jsonb_build_object('lines', to_jsonb(fleet.plan_lines_in(p.id))) else '{}'::jsonb end
  from fleet.company_plans p where p.id = p_plan
$$;
create or replace function fleet.plan_change_as_if(c fleet.company_feature_changes) returns jsonb language sql stable set search_path to '' as $$
  select case c.kind
    when 'package' then fleet.plan_as_plan(c.plan_id)
    when 'turn_off' then jsonb_build_object('off', jsonb_build_array(c.feature_key))
    when 'take_away' then jsonb_build_object('take', jsonb_build_array(c.feature_key))
    else jsonb_build_object('end', jsonb_build_array(c.plan_feature_id)) end
$$;

create or replace function fleet.plan_losing(p_org uuid) returns table (key text, name text, due_on date, whys jsonb)
language plpgsql stable set search_path to '' as $$
declare v_now text[] := fleet.plan_have(p_org); v_all jsonb; v_after text[];
begin
  select coalesce((select fleet.plan_as_plan(c.plan_id) from fleet.company_feature_changes c where c.organization_id = p_org and c.state = 'waiting' and c.kind = 'package'), '{}')
    || jsonb_strip_nulls(jsonb_build_object('off', jsonb_agg(c.feature_key) filter (where c.kind = 'turn_off'), 'take', jsonb_agg(c.feature_key) filter (where c.kind = 'take_away'),
      'end', jsonb_agg(c.plan_feature_id) filter (where c.kind in ('free_ends', 'remove')))) into v_all
  from fleet.company_feature_changes c where c.organization_id = p_org and c.state = 'waiting';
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
        select 1 from fleet.company_plans cur join fleet.company_plan_lines cl on cl.plan_id = cur.id join fleet.package_version_features v on v.version_id = cl.version_id where cur.organization_id = p_org and cur.state = 'current' and v.feature_key = u.part
          and not exists (select 1 from fleet.company_plan_lines nl join fleet.package_version_features w on w.version_id = nl.version_id where nl.plan_id = c.plan_id and w.feature_key = u.part))))
  )
  select f.key, f.name, min(t.due_on), jsonb_agg(jsonb_build_object('changeId', t.id, 'kind', t.kind, 'why', t.why, 'dueOn', t.due_on, 'from', t.feature_key) order by t.due_on, t.kind)
  from touch t join fleet.product_features f on f.key = t.top group by f.key, f.name, f.sort order by f.sort;
end $$;

-- An extra or free feature the packages already have would be counted twice.
drop function fleet.plan_drop_paid_twice(uuid, uuid);
create function fleet.plan_drop_paid_twice(p_org uuid) returns void language plpgsql set search_path to '' as $$
declare v_has text[] := array(select x.feature_key from fleet.company_plans p join fleet.company_plan_lines l on l.plan_id = p.id join fleet.package_version_features x on x.version_id = l.version_id where p.organization_id = p_org and p.state = 'current');
begin
  update fleet.company_feature_changes c set state = 'cancelled', done_at = now() from fleet.company_plan_features r
  where c.plan_feature_id = r.id and c.state = 'waiting' and r.organization_id = p_org and r.ended_at is null and r.feature_key = any (v_has);
  update fleet.company_plan_features r set ended_at = now(), row_version = r.row_version + 1
  where r.organization_id = p_org and r.ended_at is null and r.kind in ('extra', 'free') and r.feature_key = any (v_has);
end $$;

create or replace function fleet.plan_make_happen(p_change uuid) returns void language plpgsql set search_path to '' as $$
declare c fleet.company_feature_changes; v_old fleet.company_plans; v_new fleet.company_plans; v_lines text[];
begin
  select * into c from fleet.company_feature_changes where id = p_change and state = 'waiting' for update;
  if c.id is null then return; end if;
  if c.kind = 'package' then
    select * into v_old from fleet.company_plans where organization_id = c.organization_id and state = 'current' for update;
    update fleet.company_plans set state = 'ended', ended_at = now(), row_version = row_version + 1 where id = v_old.id;
    update fleet.company_plans set state = 'current', starts_at = now(), extra_reads = v_old.extra_reads, extra_reads_price_minor = v_old.extra_reads_price_minor, keep_free = v_old.keep_free, row_version = row_version + 1 where id = c.plan_id returning * into v_new;
    -- The company's list of services changes in the same step as its packages.
    v_lines := fleet.plan_lines_in(v_new.id);
    if fleet.plan_is_line_level(v_new.level) then
      update public.organizations o set service_lines = v_lines, business_type = fleet.plan_business_type(v_lines) where o.id = c.organization_id and not fleet.plan_same(o.service_lines, v_lines);
    end if;
    perform fleet.plan_drop_paid_twice(c.organization_id);
  elsif c.kind = 'turn_off' then
    update fleet.company_plan_features set ended_at = now(), row_version = row_version + 1 where organization_id = c.organization_id and feature_key = c.feature_key and ended_at is null;
    insert into fleet.company_plan_features (organization_id, feature_key, kind, why, made_by) values (c.organization_id, c.feature_key, 'off', c.why, c.made_by);
  elsif c.kind in ('free_ends', 'remove') then
    update fleet.company_plan_features set ended_at = now(), row_version = row_version + 1 where id = c.plan_feature_id and ended_at is null;
  end if; -- take_away: the feature itself is marked; this row was only holding it
  update fleet.company_feature_changes set state = 'done', done_at = now() where id = c.id;
end $$;

-- ── Counting ────────────────────────────────────────────────────────────────────────────────────
-- Who was in the fleet on a day, worked out from the day each vehicle joined and left. So a count missed on the 1st can still be made.
create function fleet.plan_in_fleet(p_org uuid, p_day date) returns table (vehicle_id text, service_lines text[], tracked boolean) language sql stable set search_path to '' as $$
  select v.id::text, coalesce(v.service_lines, '{}'), nullif(v.gps_tracker_id, '') is not null and (v.gps_tracker_since is null or (v.gps_tracker_since at time zone 'America/Jamaica')::date <= p_day)
  from fleet.vehicles v where v.organization_id = p_org::text and (v.created_at is null or (v.created_at at time zone 'America/Jamaica')::date <= p_day) and (v.left_fleet_on is null or v.left_fleet_on > p_day)
$$;
create function fleet.plan_cards_now(p_org uuid) returns integer language sql stable set search_path to '' as $$
  select count(*)::integer from fleet.fuel_cards k where k.organization_id = p_org::text and lower(coalesce(k.payload_json ->> 'status', 'active')) = 'active'
$$;
drop function fleet.plan_count_now(uuid);
create function fleet.plan_count(p_org uuid, p_day date) returns boolean language plpgsql set search_path to '' as $$
declare v_id uuid;
begin
  insert into fleet.company_counts (organization_id, counted_for, tracked_cars, cards)
  values (p_org, p_day, (select count(*) from fleet.plan_in_fleet(p_org, p_day) f where f.tracked), fleet.plan_cards_now(p_org)) on conflict (organization_id, counted_for) do nothing returning id into v_id;
  if v_id is null then return false; end if;
  insert into fleet.company_count_vehicles (count_id, vehicle_id, service_lines) select v_id, f.vehicle_id, f.service_lines from fleet.plan_in_fleet(p_org, p_day) f;
  return true;
end $$;

create or replace function fleet.plan_hourly(p_today date default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_today date := coalesce(p_today, fleet.plan_today()); c fleet.company_feature_changes; v_lost text[]; v_done integer := 0; v_wait integer := 0; v_price integer; v_count integer; v_first date := date_trunc('month', v_today)::date;
begin
  perform pg_advisory_xact_lock(hashtext('fleet-plans'));
  -- Vehicles and cards, once a month, for the 1st. A company that joined later in the month wasn't there to count.
  select count(*) filter (where fleet.plan_count(o.id, v_first)) into v_count from public.organizations o
  where o.product_line = 'fleet' and not o.is_external and (o.created_at is null or (o.created_at at time zone 'America/Jamaica')::date <= v_first)
    and not exists (select 1 from fleet.company_counts x where x.organization_id = o.id and x.counted_for = v_first);
  -- A new package price, for companies it was also meant for.
  with moved as (
    update fleet.company_plan_lines l set price_minor = l.next_price_minor, min_charge_minor = l.next_min_charge_minor, price_why = 'The package''s new price', next_price_minor = null, next_min_charge_minor = null, next_price_on = null
    from fleet.company_plans p where p.id = l.plan_id and p.state = 'current' and l.next_price_on <= v_today returning l.plan_id
  ) update fleet.company_plans p set row_version = p.row_version + 1 where p.id in (select m.plan_id from moved m);
  get diagnostics v_price = row_count;
  -- Features go on a Monday only. A move to start on a day of its own, that takes nothing away, happens on that day.
  for c in select * from fleet.company_feature_changes x where x.state = 'waiting' and x.due_on <= v_today
    and (extract(isodow from v_today) = 1 or exists (select 1 from fleet.company_plans p where p.id = x.plan_id and p.starts_on is not null)) order by x.organization_id, x.due_on, x.created_at loop
    v_lost := fleet.plan_minus(fleet.plan_have(c.organization_id), fleet.plan_have(c.organization_id, fleet.plan_change_as_if(c)));
    if (extract(isodow from v_today) <> 1 and cardinality(v_lost) > 0) or (v_lost && array['fuel', 'tolls', 'driver_pay'] and fleet.plan_held_up(fleet.plan_waits_for(c.organization_id, v_today)))
      or (c.kind = 'package' and fleet.plan_move_stuck(c.organization_id, c.plan_id) is not null) then
      v_wait := v_wait + 1;
    else
      perform fleet.plan_make_happen(c.id);
      insert into fleet.plan_commands (key, organization_id, action, data, why, made_by, result)
      values (gen_random_uuid(), c.organization_id, 'happened', jsonb_build_object('kind', c.kind, 'feature', c.feature_key, 'lost', v_lost), c.why, 'Roam schedule', '{}');
      v_done := v_done + 1;
    end if;
  end loop;
  return jsonb_build_object('done', v_done, 'waiting', v_wait, 'prices', v_price, 'counted', v_count);
end $$;
-- A move that takes a service off waits for its rentals and vehicles too.
create function fleet.plan_move_stuck(p_org uuid, p_plan uuid) returns text language sql stable set search_path to '' as $$
  select case when fleet.plan_is_line_level(p.level) then fleet.plan_line_stuck(p_org, fleet.plan_lines_in(p.id)) end from fleet.company_plans p where p.id = p_plan
$$;

-- ── The sum ─────────────────────────────────────────────────────────────────────────────────────
-- Across all the company's services: each vehicle once, in the dearer one; the dearest first; then the lower prices for more vehicles;
-- and never less than the biggest "smallest bill". A count, or the vehicles there now when there is none.
create function fleet.plan_package_sum(p_plan uuid, p_count uuid) returns jsonb language sql stable set search_path to '' as $$
  with plan as (select p.organization_id as org, fleet.plan_lines_in(p.id) as lines from fleet.company_plans p where p.id = p_plan),
  line as (select l.*, k.id as package_id, k.name from fleet.company_plan_lines l join fleet.package_versions v on v.id = l.version_id join fleet.packages k on k.id = v.package_id where l.plan_id = p_plan),
  there as (
    select c.vehicle_id, c.service_lines from fleet.company_count_vehicles c where c.count_id = p_count
    union all select f.vehicle_id, f.service_lines from plan, fleet.plan_in_fleet(plan.org, fleet.plan_today()) f where p_count is null
  ), pays as (
    select t.vehicle_id, x.id, x.service_line, x.charged, x.price_minor, x.bands from plan, there t cross join lateral (
      select line.* from line where line.service_line is null or line.service_line = any (fleet.plan_vehicle_lines(t.service_lines, plan.lines))
      order by line.price_minor desc nulls first, line.service_line = 'rideshare' desc limit 1) x
  ), placed as (select p.*, row_number() over (order by p.price_minor desc nulls first, p.vehicle_id) as n from pays p where p.charged = 'vehicle'),
  priced as (select p.id, p.service_line, p.price_minor, fleet.plan_less(p.price_minor, p.bands, p.n) as minor from placed p),
  steps as (select p.id, p.service_line, p.minor as each_minor, count(*) as vehicles, sum(p.minor) as minor from priced p group by p.id, p.service_line, p.minor),
  total as (select (select coalesce(sum(s.minor), 0) from steps s) + (select coalesce(sum(l.price_minor), 0) from line l where l.charged = 'flat') as minor, (select coalesce(max(l.min_charge_minor), 0) from line l) as least, (select bool_or(l.price_minor is null) from line l) as unpriced)
  select jsonb_build_object('vehicles', (select count(*) from there), 'vehiclesMinor', case when t.unpriced then null else t.minor end, 'minMinor', t.least, 'packageMinor', case when t.unpriced then null else greatest(t.minor, t.least) end,
    'lines', (select jsonb_agg(jsonb_build_object('serviceLine', l.service_line, 'packageId', l.package_id, 'name', l.name, 'charged', l.charged, 'priceMinor', l.price_minor, 'vehicles', (select count(*) from pays p where p.id = l.id)) order by l.service_line = 'rideshare' desc) from line l),
    'steps', (select coalesce(jsonb_agg(jsonb_build_object('serviceLine', s.service_line, 'vehicles', s.vehicles, 'eachMinor', s.each_minor, 'minor', s.minor) order by s.each_minor desc, s.service_line), '[]') from steps s where s.each_minor is not null))
  from total t
$$;

-- What a package comes to for 1, 5, 10, 30 and 50 vehicles.
create function fleet.plan_comes_to(p_price bigint, p_min bigint, p_bands jsonb, p_charged text, n bigint) returns bigint language sql immutable set search_path to '' as $$
  select case when p_price is null then null else greatest(case when p_charged = 'flat' then p_price else (select coalesce(sum(fleet.plan_less(p_price, p_bands, i)), 0) from generate_series(1, n) i) end, coalesce(p_min, 0)) end
$$;
create function fleet.plan_sums(p_price bigint, p_min bigint, p_bands jsonb, p_charged text default 'vehicle') returns jsonb language sql immutable set search_path to '' as $$
  select jsonb_agg(jsonb_build_object('vehicles', n, 'minor', fleet.plan_comes_to(p_price, p_min, p_bands, p_charged, n)) order by n)
  from unnest(array[1, 5, 10, 30, 50]) n
$$;

-- This month, for the plan they have or one they may move to. No package price = no total.
-- An extra the package has too isn't charged twice: it is in "later", and counts once a move takes it out of the package.
drop function fleet.plan_total(uuid);
create function fleet.plan_total(p_org uuid, p_plan uuid default null) returns jsonb language plpgsql stable set search_path to '' as $$
declare p fleet.company_plans; n fleet.company_counts; v_sum jsonb; v_cars integer; v_tracked integer; v_cards integer; v_lines jsonb; v_later jsonb; v_extras bigint; v_unpriced integer; v_base bigint;
begin
  select * into p from fleet.company_plans where organization_id = p_org and case when p_plan is null then state = 'current' else id = p_plan end;
  -- More photo reads go with the company, so a waiting plan is added up with today's.
  select c.extra_reads, c.extra_reads_price_minor into p.extra_reads, p.extra_reads_price_minor from fleet.company_plans c where c.organization_id = p_org and c.state = 'current';
  select * into n from fleet.company_counts where organization_id = p_org and counted_for = date_trunc('month', fleet.plan_today())::date;
  v_sum := fleet.plan_package_sum(p.id, n.id);
  v_cars := (v_sum ->> 'vehicles')::integer; v_base := (v_sum ->> 'packageMinor')::bigint;
  if n.id is null then
    v_tracked := (select count(*) from fleet.plan_in_fleet(p_org, fleet.plan_today()) f where f.tracked); v_cards := fleet.plan_cards_now(p_org);
  else v_tracked := n.tracked_cars; v_cards := n.cards; end if;
  select coalesce(jsonb_agg(jsonb_build_object('key', r.feature_key, 'name', f.name, 'priceMinor', r.price_minor, 'chargedBy', f.charged_by, 'count', q.n, 'totalMinor', r.price_minor * q.n) order by f.sort) filter (where not h.already), '[]'),
    coalesce(jsonb_agg(jsonb_build_object('key', r.feature_key, 'name', f.name, 'priceMinor', r.price_minor, 'chargedBy', f.charged_by, 'count', q.n, 'totalMinor', r.price_minor * q.n) order by f.sort) filter (where h.already), '[]'),
    coalesce(sum(r.price_minor * q.n) filter (where not h.already), 0), count(*) filter (where r.price_minor is null and not h.already)
  into v_lines, v_later, v_extras, v_unpriced
  from fleet.company_plan_features r join fleet.product_features f on f.key = r.feature_key
  cross join lateral (select case f.charged_by when 'car' then v_cars when 'tracked_car' then v_tracked when 'card' then v_cards else 1 end as n) q
  cross join lateral (select exists (select 1 from fleet.company_plan_lines l join fleet.package_version_features x on x.version_id = l.version_id where l.plan_id = p.id and x.feature_key = r.feature_key) as already) h
  where r.organization_id = p_org and r.ended_at is null and r.kind = 'extra';
  return v_sum || jsonb_build_object('cars', v_cars, 'trackedCars', v_tracked, 'cards', v_cards, 'countedOn', n.counted_for, 'extras', v_lines, 'later', v_later, 'unpriced', v_unpriced,
    'readsMinor', case when p.extra_reads > 0 then p.extra_reads_price_minor end,
    'totalMinor', case when v_base is null then null else v_base + v_extras + case when p.extra_reads > 0 then coalesce(p.extra_reads_price_minor, 0) else 0 end end);
end $$;

-- ── Packages ────────────────────────────────────────────────────────────────────────────────────
drop function fleet.plan_checked_features(jsonb);
create function fleet.plan_checked_features(p_data jsonb, p_line text default null) returns text[] language plpgsql stable set search_path to '' as $$
declare v text[]; r record;
begin
  if jsonb_typeof(p_data -> 'features') is distinct from 'array' then perform fleet.plan_stop('needed', 'Pick the features.'); end if;
  select array_agg(distinct x) into v from (select jsonb_array_elements_text(p_data -> 'features') union select 'base') q (x);
  if exists (select 1 from unnest(v) x where not exists (select 1 from fleet.product_features f where f.key = x)) then perform fleet.plan_stop('wrong', 'One of the features isn''t known. Refresh and try again.'); end if;
  if p_line = 'rideshare' and 'rental' = any (v) then perform fleet.plan_stop('needs', 'Rental belongs in the Rental packages.'); end if;
  if p_line = 'rental' and not ('rental' = any (v)) then perform fleet.plan_stop('needs', 'A Rental package needs Rental.'); end if;
  for r in select f.name, n.name as missing from fleet.product_features f cross join lateral unnest(f.needs || coalesce(f.part_of, '')) k (key) join fleet.product_features n on n.key = k.key
    where f.key = any (v) and not (k.key = any (v)) and (f.part_of is null or k.key = f.part_of)
      and not (p_line = 'rental' and f.key = 'statements' and k.key = 'driver_pay') -- no drivers' weeks in a company that only rents out
    order by f.sort limit 1 loop
    perform fleet.plan_stop('needs', r.name || ' needs ' || r.missing || '.');
  end loop;
  return v;
end $$;

create function fleet.plan_whole_number(p_data jsonb, p_key text, p_name text, p_least integer, p_most integer, p_else integer) returns integer language plpgsql stable set search_path to '' as $$
begin
  if p_data -> p_key is null or jsonb_typeof(p_data -> p_key) = 'null' then return p_else; end if;
  if jsonb_typeof(p_data -> p_key) <> 'number' or (p_data ->> p_key)::numeric not between p_least and p_most or (p_data ->> p_key)::numeric <> trunc((p_data ->> p_key)::numeric) then
    perform fleet.plan_stop('wrong', p_name || ' isn''t right.', jsonb_build_object('field', p_key));
  end if;
  return (p_data ->> p_key)::integer;
end $$;

create or replace function fleet.plan_do_package_save(p_data jsonb, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare
  p fleet.packages; o fleet.package_versions; v_features text[]; v_new uuid; r record; v_before text[]; v_after text[]; v_change uuid; v_plan uuid; v_hit jsonb := '[]'; v_sums jsonb;
  v_name text; v_words text; v_price bigint; v_min bigint; v_reads integer; v_reads_min integer; v_bands jsonb; v_months integer; v_from date; v_kept record; v_starting boolean; v_line fleet.company_plan_lines; v_why text;
begin
  if p_data ->> 'packageId' is null then perform fleet.plan_stop('state', 'Each service has its three packages already.'); end if;
  p := fleet.plan_package_of(p_data);
  if p.state = 'retired' then perform fleet.plan_stop('retired', 'A retired package can''t be changed.'); end if;
  select * into o from fleet.package_versions where id = p.current_version_id;
  v_features := fleet.plan_checked_features(p_data, p.service_line);
  v_name := fleet.plan_text(p_data, 'name', 'A name', 40, true); v_words := coalesce(fleet.plan_text(p_data, 'words', 'The description', 160), '');
  v_price := fleet.plan_minor(p_data, 'priceMinor', 'The price'); v_min := fleet.plan_minor(p_data, 'minChargeMinor', 'The smallest monthly charge');
  v_reads := fleet.plan_whole_number(p_data, 'readsPerDriver', 'Photo reads', 0, 100000, null);
  v_reads_min := fleet.plan_whole_number(p_data, 'readsMin', 'The smallest number of photo reads', 0, 1000000, o.reads_min);
  v_months := fleet.plan_whole_number(p_data, 'monthsPaid', 'Months paid in a year', 1, 12, o.months_paid);
  v_bands := coalesce(nullif(p_data -> 'bands', 'null'), o.bands);
  if not fleet.plan_bands_right(v_bands) then perform fleet.plan_stop('wrong', 'Each step has to start at more vehicles and take more off than the one before.', jsonb_build_object('field', 'bands')); end if;
  if exists (select 1 from fleet.packages x where lower(btrim(x.name)) = lower(v_name) and x.state <> 'retired' and x.id <> p.id and x.service_line is not distinct from p.service_line and x.for_org is not distinct from p.for_org and (x.level = 'staff') = (p.level = 'staff')) then
    perform fleet.plan_stop('name', 'There is already a package called ' || v_name || '.', jsonb_build_object('field', 'name'));
  end if;
  v_sums := fleet.plan_sums(v_price, v_min, v_bands, o.charged);
  update fleet.packages set name = v_name, words = v_words, updated_at = now(), row_version = row_version + 1 where id = p.id;
  if p.state = 'draft' then
    update fleet.package_versions set price_minor = v_price, min_charge_minor = v_min, reads_per_driver = v_reads, reads_min = v_reads_min, bands = v_bands, months_paid = v_months where id = o.id;
    delete from fleet.package_version_features where version_id = o.id;
    insert into fleet.package_version_features select o.id, x from unnest(v_features) x;
    return jsonb_build_object('packageId', p.id, 'companies', v_hit, 'sums', v_sums);
  end if;
  -- Live: a new version. Each company moves to it at once when it loses nothing, or on its own Monday. What it agreed stays.
  insert into fleet.package_versions (package_id, number, charged, price_minor, min_charge_minor, reads_per_driver, reads_min, bands, months_paid, created_by)
  values (p.id, (select max(number) + 1 from fleet.package_versions where package_id = p.id), o.charged, v_price, v_min, v_reads, v_reads_min, v_bands, v_months, p_by) returning id into v_new;
  insert into fleet.package_version_features select v_new, x from unnest(v_features) x;
  update fleet.package_versions set live_at = now() where id = v_new;
  update fleet.packages set current_version_id = v_new where id = p.id;
  if coalesce((p_data ->> 'alsoExisting')::boolean, false) then
    begin v_from := to_date(p_data ->> 'fromMonth', 'YYYY-MM'); exception when others then v_from := null; end;
    if v_from is null or v_from < date_trunc('month', fleet.plan_today())::date then perform fleet.plan_stop('needed', 'Pick the month the new price starts.', jsonb_build_object('field', 'fromMonth')); end if;
  end if;
  for r in
    select c.organization_id as org, n.name, fleet.plan_latest(c.organization_id) as latest, w.id as waiting, wl.id as waiting_line,
      exists (select 1 from fleet.company_plan_lines l join fleet.package_versions x on x.id = l.version_id where l.plan_id = c.id and x.package_id = p.id) as on_it
    from fleet.company_plans c join public.organizations n on n.id = c.organization_id
    left join fleet.company_plans w on w.organization_id = c.organization_id and w.state = 'waiting'
    left join lateral (select l.id from fleet.company_plan_lines l join fleet.package_versions x on x.id = l.version_id where l.plan_id = w.id and x.package_id = p.id) wl on true
    where c.state = 'current' order by n.name
  loop
    if r.waiting is not null and r.latest <> r.waiting then
      -- Moving to other packages: if this one is among them, they arrive on the new version. If not, they keep what they have until then.
      v_starting := p.level = 'custom' and r.waiting_line is not null;
      if not v_starting then
        if r.waiting_line is not null then
          update fleet.company_plan_lines set version_id = v_new where id = r.waiting_line;
          update fleet.company_plans set row_version = row_version + 1 where id = r.waiting;
        end if;
        continue;
      end if;
    elsif r.on_it then v_starting := false;
    else continue; end if;
    v_before := fleet.plan_have(r.org);
    if v_starting then
      -- Made for them, and they haven't started: they start on it as it is now, its price too. The day is worked out afresh.
      if v_price is null then perform fleet.plan_stop('needed', r.name || ' is set to start on it, so it needs a price.', '{"field": "priceMinor"}'); end if;
      select * into v_line from fleet.company_plan_lines where id = r.waiting_line;
      select why into v_why from fleet.company_plans where id = r.waiting;
      perform fleet.plan_drop_move(r.org);
      v_plan := fleet.plan_next(r.latest, p.level, v_why, p_by);
      update fleet.company_plans set starts_on = p.starts_on where id = v_plan and p.starts_on > fleet.plan_today();
      perform fleet.plan_add_line(v_plan, null, v_new, case when v_line.price_why is not null and v_price is not distinct from o.price_minor and v_min is not distinct from o.min_charge_minor
        then jsonb_build_object('priceMinor', v_line.price_minor, 'minChargeMinor', v_line.min_charge_minor) else '{}' end, v_line.price_why);
      v_change := fleet.plan_lose(r.org, 'package', null, v_plan, null, coalesce(v_why, 'Moved to ' || v_name), p_by);
    else
      perform fleet.plan_drop_move(r.org); -- it was waiting for an older edit: worked out afresh
      v_plan := fleet.plan_next(r.latest, p.level, v_name || ' was changed', p_by);
      perform fleet.plan_copy_lines(r.latest, v_plan, null, p.id, v_new);
      -- Nobody else can ever be on a custom package, so its photo reads are theirs.
      if p.level = 'custom' then update fleet.company_plan_lines set reads_per_driver = v_reads, reads_min = v_reads_min where plan_id = v_plan; end if;
      v_change := fleet.plan_lose(r.org, 'package', null, v_plan, null, v_name || ' was changed', p_by);
    end if;
    if v_from is not null and not v_starting then
      update fleet.company_plan_lines l set next_price_minor = v_price, next_min_charge_minor = v_min, next_price_on = v_from from fleet.company_plans c, fleet.package_versions x
      where c.id = l.plan_id and x.id = l.version_id and x.package_id = p.id and c.organization_id = r.org and c.state in ('current', 'waiting');
      update fleet.company_plans set row_version = row_version + 1 where organization_id = r.org and state in ('current', 'waiting');
    end if;
    select c.state, c.due_on into v_kept from fleet.company_feature_changes c where c.id = v_change;
    v_after := case when v_kept.state = 'waiting' then fleet.plan_have(r.org, fleet.plan_as_plan(v_plan)) else fleet.plan_have(r.org) end;
    v_hit := v_hit || jsonb_build_object('organizationId', r.org, 'name', r.name, 'starting', v_starting, 'gains', fleet.plan_named(fleet.plan_minus(v_after, v_before)), 'losses', fleet.plan_named(fleet.plan_minus(v_before, v_after)),
      'dueOn', case when v_kept.state = 'waiting' then v_kept.due_on end, 'waitsFor', case when v_kept.state = 'waiting' then fleet.plan_waits_for(r.org, fleet.plan_next_monday(fleet.plan_today())) end);
  end loop;
  return jsonb_build_object('packageId', p.id, 'companies', v_hit, 'sums', v_sums);
end $$;

-- A package made for one company. The first save makes it, as a draft. It has one price and no other discount.
create function fleet.plan_do_custom_save(p_data jsonb, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare p fleet.packages; o fleet.package_versions; v_org uuid; v_charged text; v_starts date; v jsonb := p_data || '{"bands": [], "monthsPaid": 12}';
begin
  if p_data ->> 'packageId' is null then
    select g.id into v_org from public.organizations g join fleet.company_plans c on c.organization_id = g.id and c.state = 'current' where g.id::text = p_data ->> 'forOrg' and g.product_line = 'fleet' and not g.is_external;
    if v_org is null then perform fleet.plan_stop('needed', 'Pick the company.', '{"field": "forOrg"}'); end if;
    insert into fleet.packages (name, level, for_org, created_by) values (fleet.plan_text(p_data, 'name', 'A name', 40, true), 'custom', v_org, p_by) returning * into p;
    insert into fleet.package_versions (package_id, number, created_by) values (p.id, 1, p_by) returning * into o;
    update fleet.packages set current_version_id = o.id where id = p.id;
    v := (v - 'version') || jsonb_build_object('packageId', p.id);
  else
    p := fleet.plan_package_of(p_data);
    if p.level <> 'custom' then perform fleet.plan_stop('wrong', 'That isn''t a custom package.'); end if;
    select * into o from fleet.package_versions where id = p.current_version_id;
  end if;
  v_charged := coalesce(p_data ->> 'charged', o.charged);
  if v_charged not in ('vehicle', 'flat') then perform fleet.plan_stop('wrong', 'Pick how it is charged.', '{"field": "charged"}'); end if;
  if v_charged <> o.charged then
    if p.state <> 'draft' then perform fleet.plan_stop('state', 'How it is charged can''t change once they can see it. Make a new custom package.', '{"field": "charged"}'); end if;
    update fleet.package_versions set charged = v_charged where id = o.id;
  end if;
  if p_data ? 'startsOn' then
    begin v_starts := (p_data ->> 'startsOn')::date; exception when others then perform fleet.plan_stop('wrong', 'Pick a day.', '{"field": "startsOn"}'); end;
    if v_starts < fleet.plan_today() and v_starts is distinct from p.starts_on then perform fleet.plan_stop('wrong', 'Pick today or a later day.', '{"field": "startsOn"}'); end if;
    if v_starts is distinct from p.starts_on and exists (select 1 from fleet.company_plans c join fleet.company_plan_lines l on l.plan_id = c.id join fleet.package_versions y on y.id = l.version_id where y.package_id = p.id and c.state in ('current', 'waiting')) then
      perform fleet.plan_stop('state', 'They are on it already, or set to start. Cancel that on their plan to pick another day.', '{"field": "startsOn"}');
    end if;
    update fleet.packages set starts_on = v_starts where id = p.id;
  end if;
  if p_data ? 'note' then update fleet.packages set note = fleet.plan_text(p_data, 'note', 'The note', 500) where id = p.id; end if;
  return fleet.plan_do_package_save(v, p_by) || jsonb_build_object('organizationId', p.for_org);
end $$;

-- A line's three packages are always there: one can be taken off offer and put back, never copied or deleted.
create or replace function fleet.plan_do_package_state(p_action text, p_data jsonb, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare p fleet.packages := fleet.plan_package_of(p_data); v fleet.package_versions; v_who text;
begin
  select * into v from fleet.package_versions where id = p.current_version_id;
  if p_action = 'package_live' then
    if p.state = 'live' or (p.state = 'retired' and p.service_line is null) then perform fleet.plan_stop('state', 'This package is already live or retired.'); end if;
    perform fleet.plan_checked_features(jsonb_build_object('features', (select jsonb_agg(feature_key) from fleet.package_version_features where version_id = v.id)), p.service_line);
    update fleet.package_versions set live_at = now() where id = v.id and live_at is null;
    update fleet.packages set state = 'live', updated_at = now(), row_version = row_version + 1 where id = p.id;
  elsif p_action = 'package_retire' then
    if p.state <> 'live' then perform fleet.plan_stop('state', 'Only a live package can be retired.'); end if;
    if p.level = 'staff' then perform fleet.plan_stop('everything', p.name || ' is always kept.'); end if;
    select string_agg(distinct g.name, ', ') into v_who from fleet.company_plans w join public.organizations g on g.id = w.organization_id where w.state = 'waiting'
      and exists (select 1 from fleet.company_plan_lines l join fleet.package_versions x on x.id = l.version_id where l.plan_id = w.id and x.package_id = p.id)
      and not exists (select 1 from fleet.company_plans c join fleet.company_plan_lines l on l.plan_id = c.id join fleet.package_versions x on x.id = l.version_id where c.organization_id = w.organization_id and c.state = 'current' and x.package_id = p.id);
    if v_who is not null then perform fleet.plan_stop('coming', 'Set to start on it: ' || v_who || '. Cancel that on the Plan tab first.'); end if;
    update fleet.packages set state = 'retired', updated_at = now(), row_version = row_version + 1 where id = p.id;
  else -- package_delete
    if p.level <> 'custom' then perform fleet.plan_stop('everything', p.name || ' is always kept.'); end if;
    if exists (select 1 from fleet.company_plan_lines l join fleet.package_versions x on x.id = l.version_id where x.package_id = p.id) then perform fleet.plan_stop('used', 'A company has used this package, so it is kept. Retire it instead.'); end if;
    if v.live_at is not null then perform fleet.plan_stop('state', 'A package that was live is kept. Retire it instead.'); end if;
    delete from fleet.packages where id = p.id;
    return jsonb_build_object('deleted', p.id);
  end if;
  return jsonb_build_object('packageId', p.id);
end $$;

-- ── A company's services ────────────────────────────────────────────────────────────────────────
-- The one way to change them. On the staff or a custom package only the list changes. On a line package the packages change with it:
-- a new service gets the same level, and one that goes follows the rules for losing features. Gives back the waiting change, if any.
create function fleet.plan_move_lines(p_org uuid, p_from uuid, p_level text, p_lines text[], p_why text, p_by text) returns uuid language plpgsql set search_path to '' as $$
declare v_plan uuid; v_line text; k fleet.packages;
begin
  perform fleet.plan_drop_move(p_org);
  v_plan := fleet.plan_next(p_from, p_level, p_why, p_by);
  perform fleet.plan_copy_lines(p_from, v_plan, p_lines);
  foreach v_line in array fleet.plan_minus(p_lines, fleet.plan_lines_in(p_from)) loop
    select * into k from fleet.packages x where x.service_line = v_line and x.level = p_level and x.state = 'live';
    if k.id is null then perform fleet.plan_stop('state', fleet.plan_line_name(v_line) || ' ' || initcap(p_level) || ' isn''t live yet.'); end if;
    perform fleet.plan_add_line(v_plan, v_line, k.current_version_id);
  end loop;
  return fleet.plan_lose(p_org, 'package', null, v_plan, null, p_why, p_by);
end $$;
create function fleet.plan_set_lines(p_org uuid, p_lines text[], p_modules jsonb, p_why text, p_by text) returns uuid language plpgsql set search_path to '' as $$
declare cur fleet.company_plans; v_lines text[]; v_old text[] := fleet.plan_company_lines(p_org); v_from uuid; v_say text; v_move fleet.company_plans;
begin
  select array_agg(x order by array_position(array['rideshare', 'rush_delivery', 'rental'], x)) into v_lines from (select distinct unnest(p_lines)) q (x);
  if v_lines is null or not (v_lines <@ array['rideshare', 'rush_delivery', 'rental']) then perform fleet.plan_stop('wrong', 'Pick at least one service.'); end if;
  select * into cur from fleet.company_plans where organization_id = p_org and state = 'current' for update;
  if not coalesce(fleet.plan_is_line_level(cur.level), false) then
    update public.organizations set service_lines = v_lines, business_type = fleet.plan_business_type(v_lines), enabled_modules = coalesce(p_modules, enabled_modules) where id = p_org;
    if not found then perform fleet.plan_stop('gone', 'We couldn''t find that company.'); end if;
    -- A move to packages for each service is waiting: it has to be for the services they have now, or its day would put the old ones back.
    select * into v_move from fleet.company_plans where organization_id = p_org and state = 'waiting';
    if fleet.plan_is_line_level(v_move.level) and not fleet.plan_same(v_lines, fleet.plan_lines_in(v_move.id)) then
      if not (v_lines <@ array['rideshare', 'rental']) then perform fleet.plan_stop('waiting', 'A move to ' || initcap(v_move.level) || ' is waiting, and Delivery has no packages yet. Cancel the move first.'); end if;
      perform fleet.plan_move_lines(p_org, v_move.id, v_move.level, v_lines, v_move.why, v_move.made_by);
    end if;
    return null;
  end if;
  if fleet.plan_same(v_lines, v_old) then return null; end if;
  if not (v_lines <@ array['rideshare', 'rental']) then perform fleet.plan_stop('wrong', 'Delivery has no packages yet, so it can''t be added to a company that pays for each service.'); end if;
  v_say := fleet.plan_line_stuck(p_org, v_lines);
  if v_say is not null then perform fleet.plan_stop('stuck', v_say); end if;
  v_from := fleet.plan_latest(p_org);
  if exists (select 1 from fleet.company_plans w where w.organization_id = p_org and w.state = 'waiting' and w.id <> v_from) then perform fleet.plan_stop('waiting', 'A change of package is already waiting. Cancel it first.'); end if;
  return fleet.plan_move_lines(p_org, v_from, cur.level, v_lines, p_why, p_by);
end $$;

-- For Fleet Admin, Dominion and "add Rental": the same step, and the list as it is after it.
-- p_may_not: what to say when whoever asks may change a company's services, but not what it pays for.
create function public.svc_plan_set_lines(p_org uuid, p_lines text[], p_modules jsonb, p_by text, p_may_not text default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_change uuid;
begin
  perform pg_advisory_xact_lock(hashtext('fleet-plans'));
  if p_may_not is not null and exists (select 1 from fleet.company_plans c where c.organization_id = p_org and c.state in ('current', 'waiting') and fleet.plan_is_line_level(c.level)) then perform fleet.plan_stop('not_allowed', p_may_not); end if;
  v_change := fleet.plan_set_lines(p_org, p_lines, p_modules, 'Services changed', p_by);
  return (select jsonb_build_object('serviceLines', o.service_lines, 'businessType', o.business_type, 'enabledModules', o.enabled_modules,
    'dueOn', (select c.due_on from fleet.company_feature_changes c where c.id = v_change and c.state = 'waiting')) from public.organizations o where o.id = p_org);
end $$;

-- ── One company ─────────────────────────────────────────────────────────────────────────────────
create or replace function fleet.plan_do_company(p_org uuid, p_action text, p_data jsonb, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare
  cur fleet.company_plans; p fleet.packages; v fleet.package_versions; f fleet.product_features; r fleet.company_plan_features; c fleet.company_feature_changes; q record; x record;
  v_before text[]; v_after text[]; v_why text; v_plan uuid; v_key text; v_how text; v_ends date; v_change uuid; v_all text[]; v_waiting_had boolean; v_level text; v_lines text[]; v_line text; v_picked jsonb := '[]'; v_terms jsonb := '{}'; v_own boolean := false;
begin
  select * into cur from fleet.company_plans where organization_id = p_org and state = 'current' for update;
  if cur.id is null then perform fleet.plan_stop('gone', 'Packages aren''t for this company.'); end if;
  if p_data ->> 'stamp' is distinct from cur.id || ':' || cur.row_version then perform fleet.plan_stop('changed', 'Someone else changed this company first. Refresh to see it.'); end if;
  v_before := fleet.plan_have(p_org);
  v_lines := fleet.plan_company_lines(p_org);
  update fleet.company_plans set row_version = row_version + 1 where id = cur.id;

  if p_action = 'company_package' then
    -- One level for every service, or the staff package, or their own custom one.
    v_level := p_data ->> 'level';
    if p_data ->> 'packageId' is not null then
      select * into p from fleet.packages where id::text = p_data ->> 'packageId';
      if p.state = 'draft' and p.for_org = p_org then -- made for them: putting them on it makes it live
        perform fleet.plan_do_package_state('package_live', jsonb_build_object('packageId', p.id), p_by); p.state := 'live';
      end if;
      if p.id is null or p.state <> 'live' then perform fleet.plan_stop('state', 'Pick a live package.'); end if;
      if p.for_org is not null and p.for_org <> p_org then perform fleet.plan_stop('wrong', 'That package was made for another company.'); end if;
      v_level := p.level;
    end if;
    if fleet.plan_is_line_level(v_level) then
      if v_lines = '{}' or not (v_lines <@ array['rideshare', 'rental']) then perform fleet.plan_stop('wrong', case when 'rush_delivery' = any (v_lines) then 'Delivery has no packages yet. Take Delivery off their services first.' else 'Pick their services first.' end); end if;
      if p.id is not null and not (p.service_line = any (v_lines)) then perform fleet.plan_stop('wrong', 'They don''t have ' || fleet.plan_line_name(p.service_line) || '.'); end if;
      foreach v_line in array v_lines loop
        select * into p from fleet.packages k where k.service_line = v_line and k.level = v_level and k.state = 'live';
        if p.id is null then perform fleet.plan_stop('state', fleet.plan_line_name(v_line) || ' ' || initcap(v_level) || ' isn''t live yet.'); end if;
        v_picked := v_picked || jsonb_build_object('line', v_line, 'version', p.current_version_id);
      end loop;
    elsif p.id is not null then v_picked := jsonb_build_array(jsonb_build_object('line', null, 'version', p.current_version_id));
    else perform fleet.plan_stop('state', 'Pick a live package.'); end if;
    -- A price of their own: for each service in "prices", or straight on the change when there is only one.
    for x in select k ->> 'line' as line, y.id as version, y.price_minor, y.min_charge_minor, coalesce(p_data -> 'prices' -> coalesce(k ->> 'line', 'all'), case when jsonb_array_length(v_picked) = 1 then p_data else '{}' end) as terms
      from jsonb_array_elements(v_picked) k join fleet.package_versions y on y.id = (k ->> 'version')::uuid loop
      v_terms := v_terms || jsonb_build_object(x.version::text, x.terms);
      v_own := v_own or (x.terms ? 'priceMinor' and fleet.plan_minor(x.terms, 'priceMinor', 'The price') is distinct from x.price_minor) or (x.terms ? 'minChargeMinor' and fleet.plan_minor(x.terms, 'minChargeMinor', 'The smallest monthly charge') is distinct from x.min_charge_minor);
    end loop;
    if v_level = 'custom' and (select case when t.value ? 'priceMinor' then (t.value ->> 'priceMinor')::bigint else y.price_minor end from jsonb_each(v_terms) t join fleet.package_versions y on y.id::text = t.key) is null then perform fleet.plan_stop('needed', 'Type a price on ' || p.name || ' first.'); end if;
    v_why := fleet.plan_text(p_data, 'why', 'A reason', 200, v_own);
    perform fleet.plan_drop_move(p_org);
    v_plan := fleet.plan_next(cur.id, v_level, v_why, p_by);
    if v_level = 'custom' then update fleet.company_plans set starts_on = p.starts_on where id = v_plan and p.starts_on > fleet.plan_today(); end if;
    perform fleet.plan_add_line(v_plan, k ->> 'line', (k ->> 'version')::uuid, v_terms -> (k ->> 'version'), v_why) from jsonb_array_elements(v_picked) k;
    v_change := fleet.plan_lose(p_org, 'package', null, v_plan, null, coalesce(v_why, 'Moved to ' || fleet.plan_name(v_plan)), p_by);

  elsif p_action in ('company_line_add', 'company_line_remove') then
    v_line := p_data ->> 'line';
    if not fleet.plan_is_line_level(cur.level) then perform fleet.plan_stop('state', 'Their package covers every service. Change their services on the company itself.'); end if;
    if coalesce(v_line, '') not in ('rideshare', 'rental') then perform fleet.plan_stop('wrong', 'Pick a service.'); end if;
    if (v_line = any (v_lines)) = (p_action = 'company_line_add') then perform fleet.plan_stop('has', case p_action when 'company_line_add' then 'They already have ' else 'They don''t have ' end || fleet.plan_line_name(v_line) || '.'); end if;
    v_why := coalesce(fleet.plan_text(p_data, 'why', 'A reason', 200), fleet.plan_line_name(v_line) || case p_action when 'company_line_add' then ' added' else ' taken off' end);
    v_change := fleet.plan_set_lines(p_org, case p_action when 'company_line_add' then v_lines || v_line else array_remove(v_lines, v_line) end, null, v_why, p_by);
    select plan_id into v_plan from fleet.company_feature_changes where id = v_change;

  elsif p_action in ('company_add', 'company_off', 'company_on') then
    select * into f from fleet.product_features where key = p_data ->> 'feature';
    if f.key is null or f.key = 'base' then perform fleet.plan_stop('base', 'Every company has Base.'); end if;
    v_how := coalesce(p_data ->> 'how', 'extra');
    if p_action = 'company_off' then
      v_why := fleet.plan_text(p_data, 'why', 'A reason', 200, true);
      if exists (select 1 from fleet.company_plan_features y where y.organization_id = p_org and y.feature_key = f.key and y.kind = 'off' and y.ended_at is null) then perform fleet.plan_stop('state', f.name || ' is already turned off for them.'); end if;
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
        select * into q from fleet.product_features y where y.key = v_key;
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
    select y.* into r from fleet.company_plan_features y where y.organization_id = p_org and y.feature_key = p_data ->> 'feature' and y.kind in ('extra', 'free') and y.ended_at is null;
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
      perform fleet.plan_drop_paid_twice(p_org); -- added to keep through the move: the package they stay on has it
    end if;
    if c.kind = 'free_ends' then update fleet.company_plan_features set ends_on = null, row_version = row_version + 1 where id = c.plan_feature_id; end if;
  else
    perform fleet.plan_stop('wrong', 'That isn''t known.');
  end if;

  -- What they asked for and now have is answered.
  v_after := fleet.plan_have(p_org);
  update fleet.plan_requests y set state = 'added', answered_by = p_by, answered_at = now() where y.organization_id = p_org and y.state in ('asked', 'team')
    and ((y.kind = 'feature' and y.feature_key = any (v_after) and not (y.feature_key = any (v_before)))
      or (y.kind = 'package' and exists (select 1 from fleet.company_plans a join fleet.company_plan_lines l on l.plan_id = a.id join fleet.package_versions z on z.id = l.version_id where a.organization_id = p_org and a.state in ('current', 'waiting') and z.package_id = y.package_id))
      or (y.kind = 'custom' and p_action = 'company_package' and v_level <> 'staff'));
  select * into c from fleet.company_feature_changes where id = v_change;
  return jsonb_build_object('gains', fleet.plan_named(fleet.plan_minus(case when c.state = 'waiting' then fleet.plan_have(p_org, fleet.plan_change_as_if(c)) else v_after end, v_before)),
    'losses', case when c.state = 'waiting' then fleet.plan_named(fleet.plan_minus(v_after, fleet.plan_have(p_org, fleet.plan_change_as_if(c)))) else fleet.plan_named(fleet.plan_minus(v_before, v_after)) end,
    'dueOn', case when c.state = 'waiting' then c.due_on end, 'endsOn', v_ends, 'waitsFor', fleet.plan_waits_for(p_org, fleet.plan_next_monday(fleet.plan_today())),
    'alsoAdded', case when p_action = 'company_add' then fleet.plan_named(array_remove(v_all, f.key)) else '[]'::jsonb end, 'total', fleet.plan_total(p_org),
    'then', case when v_plan is not null then fleet.plan_total(p_org, v_plan) end,
    'stamp', (select y.id || ':' || y.row_version from fleet.company_plans y where y.organization_id = p_org and y.state = 'current'));
end $$;

-- ── Asking ──────────────────────────────────────────────────────────────────────────────────────
create or replace function fleet.plan_do_ask(p_org uuid, p_action text, p_data jsonb, p_user uuid, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare r fleet.plan_requests; v_state text := case p_action when 'ask' then 'asked' else 'team' end; v_kind text := p_data ->> 'kind'; v_package uuid; v_feature fleet.product_features; v_reads integer;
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
    select k.id into v_package from fleet.plan_offered(p_org) k where k.id::text = p_data ->> 'packageId';
    if v_package is null then perform fleet.plan_stop('gone', 'That package isn''t offered any more.'); end if;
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
  values (p_org, v_kind, v_package, v_feature.key, v_reads, fleet.plan_text(p_data, 'note', 'The note', 500), v_state, p_user, p_by)
  on conflict (organization_id, state, kind, coalesce(package_id::text, feature_key, '')) where state in ('team', 'asked') do nothing returning * into r;
  if r.id is null then return jsonb_build_object('already', true); end if;
  if v_state = 'asked' then -- the team's line for the same thing is done
    update fleet.plan_requests x set state = 'dismissed', answered_at = now(), answered_by = p_by where x.organization_id = p_org and x.state = 'team' and x.kind = r.kind and coalesce(x.package_id::text, x.feature_key, '') = coalesce(r.package_id::text, r.feature_key, '');
  end if;
  return jsonb_build_object('requestId', r.id, 'already', false);
end $$;

-- The owner asks Roam to call about a package of their own. One open request at a time.
create function fleet.plan_do_contact(p_org uuid, p_data jsonb, p_user uuid, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare v_id uuid; v_already boolean; v_phone text := fleet.plan_text(p_data, 'phone', 'A phone number', 30, true); v_cars integer := fleet.plan_whole_number(p_data, 'vehicles', 'The number of vehicles', 1, 100000, null);
begin
  if v_phone !~ '^[0-9+() .-]+$' or length(regexp_replace(v_phone, '\D', '', 'g')) not between 7 and 15 then perform fleet.plan_stop('wrong', 'Type a phone number Roam can call.', '{"field": "phone"}'); end if;
  if v_cars is null then perform fleet.plan_stop('needed', 'How many vehicles do you have?', '{"field": "vehicles"}'); end if;
  insert into fleet.plan_requests (organization_id, kind, note, state, asked_by, asked_by_name, contact_name, phone, vehicles, lines)
  values (p_org, 'custom', fleet.plan_text(p_data, 'note', 'What you need', 500), 'asked', p_user, p_by, fleet.plan_text(p_data, 'contactName', 'A name', 80, true), v_phone, v_cars, fleet.plan_company_lines(p_org))
  on conflict (organization_id, state, kind, coalesce(package_id::text, feature_key, '')) where state in ('team', 'asked')
    do update set contact_name = excluded.contact_name, phone = excluded.phone, vehicles = excluded.vehicles, note = excluded.note, lines = excluded.lines -- sent again: the newest is right
  returning id, xmax <> 0 into v_id, v_already;
  return jsonb_build_object('requestId', v_id, 'already', v_already);
end $$;

-- ── The door for changes ────────────────────────────────────────────────────────────────────────
create or replace function public.svc_plan_command(p_key uuid, p_user uuid, p_by text, p_action text, p_org uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v jsonb; old fleet.plan_commands; r fleet.plan_requests; v_preview boolean := coalesce((p_data ->> 'preview')::boolean, false);
begin
  if p_key is null then perform fleet.plan_stop('wrong', 'Something is missing. Try again.'); end if;
  perform pg_advisory_xact_lock(hashtext('fleet-plans'));
  select * into old from fleet.plan_commands where key = p_key;
  if old.key is not null then
    if old.action <> p_action or (p_org is not null and old.organization_id is distinct from p_org) then perform fleet.plan_stop('wrong', 'Something went wrong. Refresh and try again.'); end if;
    return old.result || '{"again": true}';
  end if;
  begin
    if p_action = 'custom_save' or (p_action = 'package_save' and exists (select 1 from fleet.packages k where k.id::text = p_data ->> 'packageId' and k.level = 'custom')) then v := fleet.plan_do_custom_save(p_data, p_by);
    elsif p_action = 'package_save' then v := fleet.plan_do_package_save(p_data, p_by);
    elsif p_action in ('package_live', 'package_retire', 'package_delete') then v := fleet.plan_do_package_state(p_action, p_data, p_by);
    elsif p_action in ('feature_price', 'feature_pause', 'feature_resume', 'feature_take_away', 'feature_bring_back') then v := fleet.plan_do_feature(p_action, p_data, p_by);
    elsif p_action like 'company\_%' then v := fleet.plan_do_company(p_org, p_action, p_data, p_by);
    elsif p_action in ('ask', 'team_ask', 'team_forward', 'team_dismiss') then v := fleet.plan_do_ask(p_org, p_action, p_data, p_user, p_by);
    elsif p_action = 'contact_sales' then v := fleet.plan_do_contact(p_org, p_data, p_user, p_by);
    elsif p_action = 'request_talked' then -- it stays in the list until they are on a package or Roam says no
      update fleet.plan_requests set talked_at = now(), talked_by = p_by where id::text = p_data ->> 'requestId' and state = 'asked' and kind = 'custom' returning * into r;
      if r.id is null then perform fleet.plan_stop('gone', 'That was already answered.'); end if;
      v := jsonb_build_object('requestId', r.id, 'organizationId', r.organization_id);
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
  values (p_key, coalesce(p_org, r.organization_id, (v ->> 'organizationId')::uuid), p_action, p_data - 'stamp' - 'phone' - 'contactName', -- whom to call stays on the request only
    p_data ->> 'why', p_user, p_by, v);
  return v;
end $$;

-- ── What the screens read ───────────────────────────────────────────────────────────────────────
create or replace function fleet.plan_read_packages(p_org uuid, p_data jsonb) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object('mode', (select s.mode from fleet.plan_settings s), 'normalReads', (select l.per_driver from private.ai_allowance_limit l where l.kind = 'company'),
    'packages', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'words', p.words, 'state', p.state, 'serviceLine', p.service_line, 'level', p.level, 'forOrg', p.for_org, 'forCompany', (select o.name from public.organizations o where o.id = p.for_org),
      'startsOn', p.starts_on, 'note', p.note, 'version', p.row_version, 'wasLive', v.live_at is not null, 'charged', v.charged, 'priceMinor', v.price_minor, 'minChargeMinor', v.min_charge_minor, 'readsPerDriver', v.reads_per_driver, 'readsMin', v.reads_min, 'bands', v.bands, 'monthsPaid', v.months_paid,
      'sums', fleet.plan_sums(v.price_minor, v.min_charge_minor, v.bands, v.charged), 'features', (select coalesce(jsonb_agg(x.feature_key order by f.sort), '[]') from fleet.package_version_features x join fleet.product_features f on f.key = x.feature_key where x.version_id = v.id),
      'companies', (select count(*) from fleet.company_plans c join fleet.company_plan_lines l on l.plan_id = c.id join fleet.package_versions y on y.id = l.version_id where y.package_id = p.id and c.state = 'current'),
      -- The day a company that is set to move here starts.
      'comingOn', (select min(w.due_on) from fleet.company_feature_changes w join fleet.company_plan_lines l on l.plan_id = w.plan_id join fleet.package_versions y on y.id = l.version_id where w.kind = 'package' and w.state = 'waiting' and y.package_id = p.id),
      'everUsed', exists (select 1 from fleet.company_plan_lines l join fleet.package_versions y on y.id = l.version_id where y.package_id = p.id))
      order by array_position(array['rideshare', 'rental'], p.service_line), array_position(array['starter', 'standard', 'complete', 'custom', 'staff'], p.level), p.created_at, p.name), '[]')
      from fleet.packages p join fleet.package_versions v on v.id = p.current_version_id),
    'asked', (select count(*) from fleet.plan_requests r where r.state = 'asked'))
$$;

-- The bill for a few sizes of fleet, as a price is typed. The screens never work out a sum themselves.
create function fleet.plan_read_sums(p_org uuid, p_data jsonb) returns jsonb language plpgsql stable set search_path to '' as $$
begin
  if not fleet.plan_bands_right(coalesce(p_data -> 'bands', '[]')) then perform fleet.plan_stop('wrong', 'Each step has to start at more vehicles and take more off than the one before.', '{"field": "bands"}'); end if;
  return jsonb_build_object('sums', fleet.plan_sums(fleet.plan_minor(p_data, 'priceMinor', 'The price'), fleet.plan_minor(p_data, 'minChargeMinor', 'The smallest monthly charge'), coalesce(p_data -> 'bands', '[]')));
end $$;

create or replace function fleet.plan_read_features(p_org uuid, p_data jsonb) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object('features', (select jsonb_agg(jsonb_build_object('key', f.key, 'partOf', f.part_of, 'name', f.name, 'words', f.words, 'needs', f.needs, 'cost', f.staff_cost, 'priceMinor', f.extra_price_minor, 'chargedBy', f.charged_by,
    'version', f.row_version, 'paused', f.paused_at is not null, 'pausedAt', f.paused_at, 'pausedBy', f.paused_by, 'pausedWhy', f.paused_why, 'takenAway', f.taken_away_at is not null, 'takenAwayAt', f.taken_away_at, 'takenAwayBy', f.taken_away_by, 'takenAwayWhy', f.taken_away_why,
    'packages', (select coalesce(jsonb_agg(fleet.plan_package_label(p.service_line, p.name) order by array_position(array['rideshare', 'rental'], p.service_line), p.created_at, p.name), '[]') from fleet.packages p join fleet.package_version_features x on x.version_id = p.current_version_id where x.feature_key = f.key and p.state <> 'retired' and p.level <> 'custom'),
    'companies', (select count(*) from fleet.company_feature_copy c where c.states -> f.key ->> 'state' = 'on'),
    'stillHave', (select count(*) from fleet.company_feature_changes c where c.kind = 'take_away' and c.feature_key = f.key and c.state = 'waiting')) order by f.sort) from fleet.product_features f))
$$;

create or replace function fleet.plan_changes_of(p_org uuid) returns jsonb language sql stable set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'feature', c.feature_key, 'featureName', f.name, 'package', case when p.id is not null then fleet.plan_name(p.id) end, 'level', p.level, 'lines', case when p.id is not null then to_jsonb(fleet.plan_lines_in(p.id)) end,
    'dueOn', c.due_on, 'why', c.why, 'by', c.made_by, 'at', c.created_at, 'packageStaffOnly', p.level = 'staff', 'thenMinor', case when p.id is not null then fleet.plan_total(p_org, p.id) -> 'totalMinor' end, 'stuck', case when p.id is not null then fleet.plan_move_stuck(p_org, p.id) end,
    'losses', fleet.plan_named(l.keys), 'needsWeeks', l.keys && array['fuel', 'tolls', 'driver_pay']) order by c.due_on, c.created_at), '[]')
  from fleet.company_feature_changes c left join fleet.product_features f on f.key = c.feature_key left join fleet.company_plans p on p.id = c.plan_id
  cross join lateral (select fleet.plan_minus(fleet.plan_have(p_org), fleet.plan_have(p_org, fleet.plan_change_as_if(c))) as keys) l
  where c.organization_id = p_org and c.state = 'waiting'
$$;

create or replace function fleet.plan_request_of(q fleet.plan_requests) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object('id', q.id, 'organizationId', q.organization_id, 'company', (select o.name from public.organizations o where o.id = q.organization_id), 'kind', q.kind, 'packageId', q.package_id, 'feature', q.feature_key, 'reads', q.reads,
    'what', case q.kind when 'package' then (select fleet.plan_package_label(p.service_line, p.name) from fleet.packages p where p.id = q.package_id) when 'feature' then (select f.name from fleet.product_features f where f.key = q.feature_key) when 'custom' then 'Contact sales' else 'More photo reading' end,
    'contactName', q.contact_name, 'phone', q.phone, 'vehicles', q.vehicles, 'lines', q.lines, 'talkedAt', q.talked_at, 'talkedBy', q.talked_by,
    'note', q.note, 'state', q.state, 'answer', q.answer, 'by', q.asked_by_name, 'askedAt', q.asked_at, 'answeredAt', q.answered_at, 'answeredBy', q.answered_by)
$$;

-- One company's services and what it agreed for each.
create function fleet.plan_lines_of(p_plan uuid) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_agg(jsonb_build_object('serviceLine', l.service_line, 'packageId', k.id, 'name', k.name, 'current', k.current_version_id = v.id, 'charged', l.charged, 'priceMinor', l.price_minor, 'minChargeMinor', l.min_charge_minor, 'priceWhy', l.price_why,
    'packagePriceMinor', v.price_minor, 'bands', l.bands, 'monthsPaid', l.months_paid, 'readsPerDriver', l.reads_per_driver, 'readsMin', l.reads_min, 'nextPriceMinor', l.next_price_minor, 'nextPriceOn', l.next_price_on) order by l.service_line = 'rideshare' desc)
  from fleet.company_plan_lines l join fleet.package_versions v on v.id = l.version_id join fleet.packages k on k.id = v.package_id where l.plan_id = p_plan
$$;

create or replace function fleet.plan_read_company(p_org uuid, p_data jsonb) returns jsonb language sql set search_path to '' as $$
  select jsonb_build_object('organizationId', o.id, 'name', o.name, 'serviceLines', o.service_lines, 'stamp', c.id || ':' || c.row_version, 'level', c.level, 'keepFree', c.keep_free,
    'package', (select jsonb_build_object('id', l -> 'packageId', 'name', l -> 'name', 'staffOnly', c.level = 'staff', 'current', l -> 'current') from jsonb_array_elements(fleet.plan_lines_of(c.id)) l limit 1), 'lines', fleet.plan_lines_of(c.id),
    -- What Change package, Add a line and Remove a line may offer.
    'levels', (select coalesce(jsonb_agg(z.level order by array_position(array['starter', 'standard', 'complete'], z.level)), '[]') from unnest(array['starter', 'standard', 'complete']) z (level)
      where o.service_lines <@ '{rideshare,rental}'::text[] and o.service_lines <> '{}' and not exists (select 1 from unnest(o.service_lines) s where not exists (select 1 from fleet.packages k where k.service_line = s and k.level = z.level and k.state = 'live'))),
    'startsAt', c.starts_at, 'extraReads', c.extra_reads, 'extraReadsPriceMinor', c.extra_reads_price_minor, 'total', fleet.plan_total(o.id),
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
      from (select * from fleet.plan_commands x where x.organization_id = o.id and x.action not in ('ask', 'team_ask', 'team_forward', 'team_dismiss', 'contact_sales') order by x.created_at desc limit 50) h))
  from public.organizations o join fleet.company_plans c on c.organization_id = o.id and c.state = 'current' where o.id = p_org
$$;

create or replace function fleet.plan_read_companies(p_org uuid, p_data jsonb) returns jsonb language sql stable set search_path to '' as $$
  with hit as (
    select o.id, o.name, c.id as plan_id, c.level, c.extra_reads, count(*) over () as n
    from public.organizations o join fleet.company_plans c on c.organization_id = o.id and c.state = 'current'
    where (nullif(btrim(p_data ->> 'q'), '') is null or position(lower(btrim(p_data ->> 'q')) in lower(o.name)) > 0)
      and (nullif(p_data ->> 'packageId', '') is null or exists (select 1 from fleet.company_plan_lines l join fleet.package_versions v on v.id = l.version_id where l.plan_id = c.id and v.package_id::text = p_data ->> 'packageId'))
      and (nullif(p_data ->> 'feature', '') is null or exists (select 1 from fleet.company_feature_copy k where k.organization_id = o.id and k.states -> (p_data ->> 'feature') ->> 'state' = 'on'))
      and (coalesce((p_data ->> 'hasExtra')::boolean, false) = false or c.extra_reads > 0 or exists (select 1 from fleet.company_plan_features r where r.organization_id = o.id and r.ended_at is null and r.kind in ('extra', 'free')))
      and (coalesce((p_data ->> 'noPrice')::boolean, false) = false or exists (select 1 from fleet.company_plan_lines l where l.plan_id = c.id and l.price_minor is null))
      and (coalesce((p_data ->> 'changeWaiting')::boolean, false) = false or exists (select 1 from fleet.company_feature_changes w where w.organization_id = o.id and w.state = 'waiting'))
    order by lower(o.name), o.id limit least(coalesce((p_data ->> 'limit')::integer, 50), 5000) offset greatest(coalesce((p_data ->> 'from')::integer, 0), 0)
  ), every as (
    select count(*) as n, sum((fleet.plan_total(c.organization_id) ->> 'totalMinor')::bigint) as minor, count(*) filter (where exists (select 1 from fleet.company_feature_changes w where w.organization_id = c.organization_id and w.state = 'waiting')) as waiting
    from fleet.company_plans c where c.state = 'current'
  )
  select jsonb_build_object('all', (select jsonb_build_object('count', e.n, 'monthMinor', e.minor, 'waiting', e.waiting) from every e), 'count', coalesce(max(h.n), 0), 'companies', coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'package', fleet.plan_name(h.plan_id), 'level', h.level, 'staffOnly', h.level = 'staff', 'lines', fleet.plan_lines_of(h.plan_id), 'extraReads', h.extra_reads, 'total', fleet.plan_total(h.id),
    'extras', (select coalesce(jsonb_agg(jsonb_build_object('key', f.key, 'name', f.name, 'kind', r.kind) order by f.sort), '[]') from fleet.company_plan_features r join fleet.product_features f on f.key = r.feature_key where r.organization_id = h.id and r.ended_at is null and r.kind in ('extra', 'free')),
    'changes', (select coalesce(jsonb_agg(jsonb_build_object('kind', w.kind, 'name', coalesce(f.name, fleet.plan_name(w.plan_id)), 'dueOn', w.due_on) order by w.due_on), '[]') from fleet.company_feature_changes w left join fleet.product_features f on f.key = w.feature_key
      where w.organization_id = h.id and w.state = 'waiting')) order by lower(h.name), h.id), '[]'))
  from hit h
$$;

-- The company's own page. No other company, no cost to Roam, and the staff package is never named as something to buy.
create or replace function fleet.plan_read_mine(p_org uuid, p_data jsonb) returns jsonb language sql set search_path to '' as $$
  with me as (select c.*, fleet.plan_name(c.id) as package, (select k.words from fleet.company_plan_lines l join fleet.package_versions v on v.id = l.version_id join fleet.packages k on k.id = v.package_id where l.plan_id = c.id order by l.service_line = 'rideshare' desc nulls last limit 1) as words,
    fleet.plan_lines_of(c.id) as lines from fleet.company_plans c where c.organization_id = p_org and c.state = 'current'),
  st as (select * from fleet.plan_features(p_org))
  select jsonb_build_object('package', jsonb_build_object('name', me.package, 'words', me.words), 'custom', me.level = 'custom', 'contactPhone', (select o.contact_phone from public.organizations o where o.id = p_org), 'priceMinor', me.lines -> 0 -> 'priceMinor', 'minChargeMinor', (select max((l ->> 'minChargeMinor')::bigint) from jsonb_array_elements(me.lines) l), 'extraReads', me.extra_reads, 'total', fleet.plan_total(p_org) - 'unpriced',
    'features', (select jsonb_agg(jsonb_build_object('key', st.key, 'partOf', st.part_of, 'name', st.name, 'words', f.words, 'state', st.state, 'why', case when st.why in ('always', 'package', 'extra', 'free') then st.why else 'not_in_plan' end,
      'priceMinor', case when f.part_of is null then f.extra_price_minor end, 'chargedBy', f.charged_by, 'offered', f.taken_away_at is null and not (f.key = 'rental' and me.level = 'staff' and st.why = 'service')) order by f.sort) from st join fleet.product_features f on f.key = st.key),
    'packages', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', case when jsonb_array_length(to_jsonb(fleet.plan_company_lines(p_org))) > 1 then fleet.plan_package_label(p.service_line, p.name) else p.name end, 'words', p.words, 'priceMinor', v.price_minor, 'minChargeMinor', v.min_charge_minor,
      -- For their own vehicles. With two services one package is only part of the bill, so there is no sum.
      'comesToMinor', case when p.service_line is null or cardinality(fleet.plan_company_lines(p_org)) = 1 then fleet.plan_comes_to(v.price_minor, v.min_charge_minor, v.bands, v.charged, (fleet.plan_total(p_org) ->> 'cars')::bigint) end,
      'features', (select jsonb_agg(f.name order by f.sort) from fleet.package_version_features x join fleet.product_features f on f.key = x.feature_key where x.version_id = v.id and f.part_of is null)) order by array_position(array['rideshare', 'rental'], p.service_line), array_position(array['starter', 'standard', 'complete', 'custom'], p.level), p.name), '[]')
      from fleet.plan_offered(p_org) p join fleet.package_versions v on v.id = p.current_version_id where not exists (select 1 from jsonb_array_elements(me.lines) l where l ->> 'packageId' = p.id::text)),
    'losing', (select coalesce(jsonb_agg(jsonb_build_object('key', l.key, 'name', l.name, 'dueOn', l.due_on)), '[]') from fleet.plan_losing(p_org) l),
    'requests', (select coalesce(jsonb_agg(fleet.plan_request_of(q) - 'answeredBy' - 'company' - 'talkedAt' - 'talkedBy' order by q.asked_at desc), '[]') from (select distinct on (x.kind, coalesce(x.package_id::text, x.feature_key, '')) x.* from fleet.plan_requests x
      where x.organization_id = p_org and x.state in ('asked', 'added', 'declined') and not (x.kind = 'custom' and x.state = 'declined' and me.level = 'custom' and x.answered_at < me.starts_at) order by x.kind, coalesce(x.package_id::text, x.feature_key, ''), x.asked_at desc) q),
    'team', (select coalesce(jsonb_agg(fleet.plan_request_of(q) - 'answeredBy' - 'company' - 'talkedAt' - 'talkedBy' order by q.asked_at desc), '[]') from fleet.plan_requests q where q.organization_id = p_org and q.state = 'team'))
  from me
$$;

create or replace function public.svc_plan_read(p_what text, p_org uuid, p_data jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare v jsonb;
begin
  if p_what not in ('packages', 'sums', 'features', 'companies', 'company', 'requests', 'mine') then raise exception 'PLAN:wrong' using detail = 'That isn''t known.'; end if;
  execute format('select fleet.%I($1, $2)', 'plan_read_' || p_what) into v using p_org, coalesce(p_data, '{}'::jsonb);
  return v;
end $$;

-- ── Photo reads: what the company agreed, for each driver and each vehicle that is only rented out ──
create or replace function private.ai_month_limit(p_kind text, p_subject text, p_month text)
returns int language plpgsql set search_path to '' as $$
declare
  l private.ai_allowance_limit%rowtype; v_least int; v_each int; v_extra int := 0; v_people int; v_lines text[];
begin
  select * into l from private.ai_allowance_limit x where x.kind = p_kind;
  v_least := l.per_month;
  if p_kind = 'company' then
    v_each := l.per_driver;
    v_people := private.ai_company_active_drivers(p_subject);
    if p_subject ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select coalesce(max(coalesce(x.reads_per_driver, l.per_driver)), l.per_driver), coalesce(max(x.reads_min), l.per_month), coalesce(max(p.extra_reads), 0) into v_each, v_least, v_extra
      from fleet.company_plans p join fleet.company_plan_lines x on x.plan_id = p.id where p.organization_id = p_subject::uuid and p.state = 'current';
      v_lines := fleet.plan_company_lines(p_subject::uuid);
      if 'rental' = any (v_lines) then
        v_people := v_people + (select count(*) from fleet.vehicles v where v.organization_id = p_subject and v.left_fleet_on is null and fleet.plan_vehicle_lines(v.service_lines, v_lines) = '{rental}'::text[]);
      end if;
    end if;
    v_least := greatest(v_least, coalesce(v_each, 0) * v_people);
  end if;
  return v_least * private.ai_allowance_times(p_kind, p_subject, p_month) + v_extra;
end $$;

-- ── The packages, as drafts ─────────────────────────────────────────────────────────────────────
do $$
declare p record; v_package uuid; v_version uuid; v_bands jsonb := '[{"from": 11, "percent": 10}, {"from": 26, "percent": 20}]';
begin
  for p in select * from (values
    ('rideshare', 'starter', 'Starter', 'Your vehicles, drivers, trips and bills in one place.', 60000, 120000, 50, 100, array['base', 'expenses']),
    ('rideshare', 'standard', 'Standard', 'Starter, plus driver pay, fuel, tolls and maintenance.', 120000, 360000, 200, 500, array['base', 'expenses', 'driver_pay', 'fuel', 'tolls', 'maintenance']),
    ('rideshare', 'complete', 'Complete', 'Standard, plus statements, the bank, inventory and emailed reports.', 190000, 950000, 300, 500,
      array['base', 'expenses', 'driver_pay', 'fuel', 'tolls', 'maintenance', 'statements', 'bank_cards', 'inventory', 'emailed_reports']),
    ('rental', 'starter', 'Starter', 'Your vehicles, rentals, hand-overs and rental money.', 75000, 150000, 50, 100, array['base', 'rental']),
    ('rental', 'standard', 'Standard', 'Starter, plus tolls, maintenance and expenses.', 120000, 360000, 200, 500, array['base', 'rental', 'tolls', 'maintenance', 'expenses']),
    ('rental', 'complete', 'Complete', 'Standard, plus statements, the bank, inventory and emailed reports.', 190000, 950000, 300, 500,
      array['base', 'rental', 'tolls', 'maintenance', 'expenses', 'statements', 'bank_cards', 'inventory', 'emailed_reports'])
  ) x (line, level, name, words, price, least, reads, reads_min, features) loop
    select k.id, k.current_version_id into v_package, v_version from fleet.packages k where k.service_line = p.line and k.level = p.level;
    if v_package is null then
      insert into fleet.packages (name, words, service_line, level, created_by) values (p.name, p.words, p.line, p.level, 'Roam') returning id into v_package;
      insert into fleet.package_versions (package_id, number, created_by) values (v_package, 1, 'Roam') returning id into v_version;
      update fleet.packages set current_version_id = v_version where id = v_package;
    else
      update fleet.packages set words = p.words, updated_at = now() where id = v_package;
      delete from fleet.package_version_features where version_id = v_version;
    end if;
    update fleet.package_versions set price_minor = p.price, min_charge_minor = p.least, reads_per_driver = p.reads, reads_min = p.reads_min, bands = v_bands, months_paid = 10 where id = v_version;
    insert into fleet.package_version_features (version_id, feature_key) select v_version, f.key from fleet.product_features f where f.key = any (p.features) or f.part_of = any (p.features);
  end loop;
  -- One feature on its own: J$350 a vehicle. A price already typed by hand stays.
  update fleet.product_features set charged_by = 'car', extra_price_minor = coalesce(extra_price_minor, 35000)
  where key in ('fuel', 'tolls', 'driver_pay', 'expenses', 'maintenance', 'inventory', 'bank_cards', 'statements', 'emailed_reports') and (extra_price_minor is null or charged_by <> 'car');
end $$;

-- ── Nobody gained or lost anything ──────────────────────────────────────────────────────────────
do $$
declare v text;
begin
  perform fleet.plan_count(o.id, date_trunc('month', fleet.plan_today())::date) from public.organizations o
  where o.product_line = 'fleet' and not o.is_external and (o.created_at is null or (o.created_at at time zone 'America/Jamaica')::date <= date_trunc('month', fleet.plan_today())::date);
  select string_agg(b.id::text, ', ') into v from plan_before b
  where not fleet.plan_same(b.have, fleet.plan_have(b.id)) or b.reads is distinct from private.ai_month_limit('company', b.id::text, to_char(fleet.plan_today(), 'YYYY-MM'));
  if v is not null then raise exception 'Stopped: features or photo reads changed for %', v; end if;
end $$;

-- ── Only the server ─────────────────────────────────────────────────────────────────────────────
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'fleet' and p.proname like 'plan\_%' and p.proname <> 'plan_door') or (n.nspname = 'public' and p.proname like 'svc\_plan\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.f);
    execute format('grant execute on function %s to service_role', r.f);
  end loop;
end $$;
-- The same lock, written out so the repository check can read it.
revoke all on function public.svc_plan_set_lines(uuid, text[], jsonb, text, text) from public, anon, authenticated;
revoke all on function public.svc_plan_command(uuid, uuid, text, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.svc_plan_read(text, uuid, jsonb) from public, anon, authenticated;

notify pgrst, 'reload schema';
