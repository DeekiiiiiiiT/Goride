-- Fleet packages, part 1: the features, the packages, who is on what, and the one answer to "does this company have it?".
-- Plan: docs/plans/fleet-packages.md (sections 5, 8 and 9).
-- These tables are for the server only: row security on, no rights for anon or authenticated.
set local lock_timeout = '10s';

-- ── What we sell ────────────────────────────────────────────────────────────────────────────────
create table fleet.product_features (
  key text primary key check (key ~ '^[a-z][a-z_]+$'),
  part_of text references fleet.product_features (key),
  sort integer not null,
  name text not null,
  words text not null,
  needs text[] not null default '{}',
  staff_cost text,
  extra_price_minor bigint check (extra_price_minor >= 0),
  charged_by text not null default 'company' check (charged_by in ('company', 'car', 'tracked_car', 'card')),
  paused_at timestamptz,
  paused_by text,
  paused_why text,
  taken_away_at timestamptz,
  taken_away_by text,
  taken_away_why text,
  row_version integer not null default 1,
  check (key <> 'base' or (paused_at is null and taken_away_at is null)),
  check (part_of is null or extra_price_minor is null)
);

create table fleet.packages (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 40),
  words text not null default '' check (length(words) <= 160),
  state text not null default 'draft' check (state in ('draft', 'live', 'retired')),
  staff_only boolean not null default false,
  is_start boolean not null default false,
  current_version_id uuid,
  row_version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by text,
  updated_at timestamptz not null default now(),
  check (not is_start or state = 'live')
);
create unique index packages_live_name_key on fleet.packages (lower(btrim(name))) where state <> 'retired';
create unique index packages_one_start_key on fleet.packages (is_start) where is_start;

create table fleet.package_versions (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references fleet.packages (id) on delete cascade,
  number integer not null check (number > 0),
  price_minor bigint check (price_minor >= 0),
  min_charge_minor bigint check (min_charge_minor >= 0),
  reads_per_driver integer check (reads_per_driver between 0 and 100000), -- null = the normal number set in Dominion
  live_at timestamptz,
  created_at timestamptz not null default now(),
  created_by text,
  unique (package_id, number)
);
alter table fleet.packages add constraint packages_current_version_fkey foreign key (current_version_id) references fleet.package_versions (id) deferrable initially deferred;

create table fleet.package_version_features (
  version_id uuid not null references fleet.package_versions (id) on delete cascade,
  feature_key text not null references fleet.product_features (key),
  primary key (version_id, feature_key)
);
create index package_version_features_feature_idx on fleet.package_version_features (feature_key);

-- A version somebody can be on never changes: a later save makes a new one.
create function fleet.package_version_locked() returns trigger language plpgsql set search_path to '' as $$
declare v_id uuid := case tg_table_name when 'package_versions' then (to_jsonb(old) ->> 'id')::uuid else coalesce(to_jsonb(old) ->> 'version_id', to_jsonb(new) ->> 'version_id')::uuid end;
begin
  if exists (select 1 from fleet.package_versions v where v.id = v_id and v.live_at is not null) then
    raise exception 'PLAN:locked' using detail = 'A package version in use is never changed. Save a new one.';
  end if;
  return coalesce(new, old);
end $$;
create trigger package_versions_locked before update or delete on fleet.package_versions for each row execute function fleet.package_version_locked();
create trigger package_version_features_locked before insert or update or delete on fleet.package_version_features for each row execute function fleet.package_version_locked();

-- ── Who has what ────────────────────────────────────────────────────────────────────────────────
create table fleet.company_plans (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  version_id uuid not null references fleet.package_versions (id),
  state text not null default 'current' check (state in ('current', 'waiting', 'ended', 'cancelled')),
  price_minor bigint check (price_minor >= 0),
  min_charge_minor bigint check (min_charge_minor >= 0),
  price_why text,
  next_price_minor bigint check (next_price_minor >= 0),
  next_min_charge_minor bigint check (next_min_charge_minor >= 0),
  next_price_on date,
  extra_reads integer not null default 0 check (extra_reads between 0 and 1000000),
  extra_reads_price_minor bigint check (extra_reads_price_minor >= 0),
  starts_at timestamptz not null default now(),
  ended_at timestamptz,
  why text,
  made_by text,
  row_version integer not null default 1,
  created_at timestamptz not null default now()
);
create unique index company_plans_one_current_key on fleet.company_plans (organization_id) where state = 'current';
create unique index company_plans_one_waiting_key on fleet.company_plans (organization_id) where state = 'waiting';
create index company_plans_org_idx on fleet.company_plans (organization_id, created_at desc);
create index company_plans_version_idx on fleet.company_plans (version_id);

-- Extras, features given free, and features Roam turned off for one company.
create table fleet.company_plan_features (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  feature_key text not null references fleet.product_features (key),
  kind text not null check (kind in ('extra', 'free', 'off')),
  price_minor bigint check (price_minor >= 0),
  ends_on date,
  why text,
  made_by text,
  starts_at timestamptz not null default now(),
  ended_at timestamptz,
  row_version integer not null default 1,
  check (feature_key <> 'base'),
  check (kind = 'extra' or price_minor is null),
  check (kind = 'free' or ends_on is null)
);
create unique index company_plan_features_one_active_key on fleet.company_plan_features (organization_id, feature_key) where ended_at is null;
create index company_plan_features_org_idx on fleet.company_plan_features (organization_id, starts_at desc);
create index company_plan_features_feature_idx on fleet.company_plan_features (feature_key) where ended_at is null;

-- Every reason a company is waiting to lose something. One row for each reason, so cancelling one leaves the others.
-- What it loses is worked out from these, never stored twice.
create table fleet.company_feature_changes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('package', 'turn_off', 'take_away', 'free_ends', 'remove')),
  feature_key text references fleet.product_features (key),
  plan_id uuid references fleet.company_plans (id) on delete cascade,
  plan_feature_id uuid references fleet.company_plan_features (id) on delete cascade,
  due_on date not null check (extract(isodow from due_on) = 1),
  state text not null default 'waiting' check (state in ('waiting', 'done', 'cancelled')),
  why text,
  made_by text,
  created_at timestamptz not null default now(),
  done_at timestamptz,
  check ((kind = 'package') = (plan_id is not null)),
  check ((kind in ('free_ends', 'remove')) = (plan_feature_id is not null)),
  check ((kind = 'package') = (feature_key is null))
);
create unique index company_feature_changes_one_waiting_key on fleet.company_feature_changes (organization_id, kind, coalesce(feature_key, '')) where state = 'waiting';
create index company_feature_changes_org_idx on fleet.company_feature_changes (organization_id, created_at desc);
create index company_feature_changes_due_idx on fleet.company_feature_changes (due_on) where state = 'waiting';

create table fleet.plan_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('package', 'feature', 'reads')),
  package_id uuid references fleet.packages (id) on delete cascade,
  feature_key text references fleet.product_features (key),
  reads integer check (reads between 1 and 1000000),
  note text check (length(note) <= 500),
  state text not null default 'asked' check (state in ('team', 'asked', 'added', 'declined', 'dismissed')),
  answer text check (length(answer) <= 300),
  asked_by uuid,
  asked_by_name text,
  asked_at timestamptz not null default now(),
  answered_by text,
  answered_at timestamptz,
  check ((kind = 'package') = (package_id is not null)),
  check ((kind = 'feature') = (feature_key is not null))
);
create unique index plan_requests_one_open_key on fleet.plan_requests (organization_id, state, kind, coalesce(package_id::text, feature_key, '')) where state in ('team', 'asked');
create index plan_requests_open_idx on fleet.plan_requests (asked_at desc) where state = 'asked';
create index plan_requests_org_idx on fleet.plan_requests (organization_id, asked_at desc);

-- Every change, once. The same key sent again gives the first answer back.
create table fleet.plan_commands (
  key uuid primary key,
  organization_id uuid references public.organizations (id) on delete cascade,
  action text not null,
  data jsonb not null default '{}',
  why text,
  made_by_id uuid,
  made_by text,
  result jsonb,
  created_at timestamptz not null default now()
);
create index plan_commands_org_idx on fleet.plan_commands (organization_id, created_at desc);

-- The last worked-out answer, kept for the minute the real one can't be read.
create table fleet.company_feature_copy (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  states jsonb not null,
  worked_out_at timestamptz not null default now()
);

-- Cars, tracked cars and gas cards on the 1st of each month.
create table fleet.company_month_counts (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  cars integer not null check (cars >= 0),
  tracked_cars integer not null check (tracked_cars >= 0),
  cards integer not null check (cards >= 0),
  counted_at timestamptz not null default now(),
  primary key (organization_id, month)
);

-- watch = write down what would be refused and let it through. on = refuse it.
create table fleet.plan_settings (
  id boolean primary key default true check (id),
  mode text not null default 'watch' check (mode in ('watch', 'on')),
  updated_at timestamptz not null default now(),
  updated_by text
);
insert into fleet.plan_settings default values;

-- What the check would have refused, counted, while it only watches.
create table fleet.plan_watch (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  address text not null,
  feature_key text not null,
  hits integer not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  primary key (organization_id, address, feature_key)
);

do $$
declare t text;
begin
  foreach t in array array['product_features', 'packages', 'package_versions', 'package_version_features', 'company_plans', 'company_plan_features',
    'company_feature_changes', 'plan_requests', 'plan_commands', 'company_feature_copy', 'company_month_counts', 'plan_settings', 'plan_watch'] loop
    execute format('alter table fleet.%I enable row level security', t);
    execute format('revoke all on fleet.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on fleet.%I to service_role', t);
  end loop;
end $$;

-- ── A car that left keeps its records and stops counting ────────────────────────────────────────
alter table fleet.vehicles add column if not exists left_fleet_on date;
alter table fleet.vehicles add column if not exists left_fleet_why text check (left_fleet_why in ('sold', 'written_off', 'gave_back'));
create or replace view public.fleet_vehicles with (security_invoker = true) as
select id, organization_id, license_plate, vin, make, model, year, color, status, current_driver_id, toll_tag_id, vehicle_catalog_id, legacy_kv_id, payload_json,
  created_at, updated_at, custody_status, handed_over_at, handed_over_by, custody_confirmed_at, custody_confirmed_by, service_lines, fleet_unit_id, home_base,
  do_not_drive, do_not_drive_reason, do_not_drive_set_at, severe_duty, plate_aliases, color_standard, picture_id, severe_duty_source, severe_duty_why,
  severe_duty_signs, severe_duty_checked_at, severe_duty_kept_normal_until, severe_duty_clear_since, severe_duty_kept_hard_until, gps_tracker_id, gps_tracker_since,
  left_fleet_on, left_fleet_why
from fleet.vehicles;

-- ── The features and their smaller parts ────────────────────────────────────────────────────────
insert into fleet.product_features (key, part_of, sort, name, words, needs, staff_cost, charged_by) values
  ('base', null, 10, 'Base', 'Cars, drivers, trips, people and reports.', '{}', 'About US$0.01 a car paper, US$0.04 for a car type''s first picture', 'car'),
  ('fuel', null, 20, 'Fuel', 'Fills, gas cards, fuel rules and fuel costs.', '{base}', 'About 0.6 US cents a fill, plus photo reading', 'car'),
  ('tolls', null, 30, 'Tolls', 'Tags, top-ups, toll matching and disputes.', '{base}', 'Distance lookups at US$5 per 1,000', 'car'),
  ('driver_pay', null, 40, 'Driver pay', 'Each driver''s week worked out, closed and paid.', '{fuel,tolls}', null, 'car'),
  ('expenses', null, 50, 'Expenses', 'Bills, fixed costs and what each car costs.', '{base}', null, 'car'),
  ('maintenance', null, 60, 'Maintenance', 'Service schedule, garage jobs and parts that fit.', '{base}', 'Garage bills read by photo, not measured yet', 'car'),
  ('inventory', null, 70, 'Inventory', 'Parts and equipment in stock and in each car.', '{base}', null, 'company'),
  ('bank_cards', null, 80, 'Bank & Cards', 'Bank statements matched to your records.', '{expenses}', null, 'company'),
  ('statements', null, 90, 'Statements', 'Profit and loss, balance sheet and cash flow.', '{driver_pay,expenses,bank_cards}', null, 'company'),
  ('emailed_reports', null, 100, 'Emailed reports', 'Reports sent to your inbox on the days you pick.', '{base}', 'Email price not known yet', 'company'),
  ('gas_card_updates', null, 110, 'Automatic gas card updates', 'Gas card fills added for you every day.', '{fuel}', 'The card programme''s monthly fee for each card', 'card'),
  ('tracking', null, 120, 'Tracking', 'See where each car is and how far it went.', '{base}', 'US$111 a tracker, plus its SIM', 'tracked_car'),
  ('rental', null, 130, 'Rental', 'Bookings, hand-overs, deposits and renters.', '{base}', 'One licence reading for each renter', 'company'),
  ('trip_analytics', 'base', 11, 'Trip Analytics', 'When and where trips pay best.', '{}', null, 'company'),
  ('driver_analytics', 'base', 12, 'Driver Analytics', 'How each driver is doing.', '{}', null, 'company'),
  ('vehicle_analytics', 'base', 13, 'Vehicle Analytics', 'How each car is doing.', '{}', null, 'company'),
  ('split_fill', 'fuel', 21, 'Split fill', 'One fill paid two ways.', '{}', null, 'company'),
  ('fuel_integrity', 'fuel', 22, 'Fuel Integrity', 'Fills that don''t add up.', '{}', null, 'company'),
  ('fuel_analytics', 'fuel', 23, 'Fuel Analytics', 'Fuel use and prices over time.', '{}', null, 'company'),
  ('tag_pull', 'tolls', 31, 'Automatic tag pull', 'Tag charges brought in every day.', '{}', null, 'company'),
  ('service_papers', 'maintenance', 61, 'Service papers', 'Photos of garage bills, read for you.', '{}', null, 'company'),
  ('find_parts', 'maintenance', 62, 'Find parts', 'The right part for each car.', '{}', null, 'company'),
  ('inspections', 'maintenance', 63, 'Inspections and driver requests', 'Checks on each car and what drivers report.', '{}', null, 'company'),
  ('warranty_claims', 'maintenance', 64, 'Warranty and claims', 'What is still covered and what was claimed.', '{}', null, 'company'),
  ('driver_car_kit', 'inventory', 71, 'Driver''s car kit', 'Each driver checks the gear in their car.', '{}', null, 'company'),
  ('driver_transfer_check', 'bank_cards', 81, 'Driver transfer check', 'Each transfer to a driver, matched to the bank.', '{driver_pay}', null, 'company'),
  ('gps_km', 'tracking', 121, 'GPS km', 'Distance from the tracker, used for fuel.', '{fuel}', null, 'company'),
  ('at_the_pump', 'tracking', 122, 'Was it at the pump?', 'Was the car at the station for each fill?', '{fuel}', null, 'company');

-- ── The packages we start with. Prices stay blank until the owner sets them. ────────────────────
do $$
declare
  p record; v_package uuid; v_version uuid;
  v_all text[] := (select array_agg(key) from fleet.product_features where part_of is null);
begin
  for p in select * from (values
    ('Everything', 'Every feature.', 'live', true, v_all),
    ('Starter', 'Cars, drivers, trips and reports.', 'draft', false, array['base']),
    ('Standard', 'Starter, plus fuel, tolls, driver pay and expenses.', 'draft', false, array['base', 'fuel', 'tolls', 'driver_pay', 'expenses']),
    ('Complete', 'Standard, plus maintenance, inventory, the bank and statements.', 'draft', false,
      array['base', 'fuel', 'tolls', 'driver_pay', 'expenses', 'maintenance', 'inventory', 'bank_cards', 'statements', 'emailed_reports'])
  ) x (name, words, state, everything, features) loop
    insert into fleet.packages (name, words, state, staff_only, is_start, created_by) values (p.name, p.words, p.state, p.everything, p.everything, 'Roam') returning id into v_package;
    insert into fleet.package_versions (package_id, number, created_by) values (v_package, 1, 'Roam') returning id into v_version;
    insert into fleet.package_version_features (version_id, feature_key)
    select v_version, f.key from fleet.product_features f where f.key = any (p.features) or f.part_of = any (p.features);
    if p.state = 'live' then update fleet.package_versions set live_at = now() where id = v_version; end if;
    update fleet.packages set current_version_id = v_version where id = v_package;
  end loop;
end $$;

-- ── The one answer ──────────────────────────────────────────────────────────────────────────────

create function fleet.plan_company_lines(p_org uuid) returns text[]
language sql stable set search_path to '' as $$ select coalesce(o.service_lines, '{}') from public.organizations o where o.id = p_org $$;

-- What is left once anything missing what it needs is taken out, again and again until nothing changes.
create function fleet.plan_working(p_have text[], p_lines text[]) returns text[]
language plpgsql stable set search_path to '' as $$
declare v text[] := coalesce(p_have, '{}'); w text[]; v_rental_only boolean := 'rental' = any (p_lines) and cardinality(p_lines) = 1;
begin
  loop
    select coalesce(array_agg(f.key order by f.sort), '{}') into w
    from fleet.product_features f
    where f.key = any (v) and (f.part_of is null or f.part_of = any (v))
      -- A company that only rents cars out has no drivers' weeks, so nothing it has can wait for Driver pay.
      and (case when v_rental_only and f.key = 'statements' then array_remove(f.needs, 'driver_pay') else f.needs end) <@ v
      and (f.key <> 'rental' or 'rental' = any (p_lines));
    exit when w @> v and v @> w;
    v := w;
  end loop;
  return w;
end $$;

-- What a company has. p_as_if answers "and if...": version (only this package), add, off, take (features), end (rows of company_plan_features).
create function fleet.plan_have(p_org uuid, p_as_if jsonb default '{}') returns text[]
language sql stable set search_path to '' as $$
  with sim as (
    select (p_as_if ->> 'version')::uuid as version,
      array(select jsonb_array_elements_text(coalesce(p_as_if -> 'add', '[]'))) as adds,
      array(select jsonb_array_elements_text(coalesce(p_as_if -> 'off', '[]'))) as offs,
      array(select jsonb_array_elements_text(coalesce(p_as_if -> 'take', '[]'))) as takes,
      array(select jsonb_array_elements_text(coalesce(p_as_if -> 'end', '[]'))) as ends
  ), own as (
    select r.feature_key, r.kind from fleet.company_plan_features r, sim
    where r.organization_id = p_org and r.ended_at is null and not (r.id::text = any (sim.ends)) and not (r.feature_key = any (sim.adds))
  ), versions as (
    -- While a move waits, both packages count: what is new starts at once, what is going stays until its day.
    select sim.version as id from sim where sim.version is not null
    union
    select p.version_id from fleet.company_plans p, sim where sim.version is null and p.organization_id = p_org and p.state in ('current', 'waiting')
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
  ), fleet.plan_company_lines(p_org))
$$;

-- Does the company have old records of this feature? Only asked for a feature it doesn't have now.
create function fleet.plan_has_records(p_org uuid, p_feature text) returns boolean
language plpgsql stable set search_path to '' as $$
declare o text := p_org::text;
begin
  return case p_feature
    when 'fuel' then exists (select 1 from fleet.fuel_entries t where t.organization_id = o) or exists (select 1 from fleet.fuel_cards t where t.organization_id = o)
    when 'tolls' then exists (select 1 from fleet.toll_ledger t where t.organization_id = o) or exists (select 1 from fleet.toll_tags t where t.organization_id = o)
    when 'driver_pay' then exists (select 1 from ledger.driver_financial_periods t where t.organization_id = p_org and recon.dfp_period_is_frozen(t.metadata, t.settlement_status, t.status, t.closed_at))
    when 'expenses' then exists (select 1 from fleet.expense_documents t where t.organization_id = o) or exists (select 1 from fleet.fixed_expenses t where t.organization_id = o)
    when 'maintenance' then exists (select 1 from fleet.maintenance_logs t where t.organization_id = o) or exists (select 1 from fleet.service_papers t where t.organization_id = o)
    when 'inventory' then exists (select 1 from fleet.inv_item t where t.organization_id = o)
    when 'bank_cards' then exists (select 1 from fleet.statement_uploads t where t.organization_id = p_org)
    when 'statements' then exists (select 1 from fleet.statement_uploads t where t.organization_id = p_org) and exists (select 1 from fleet.expense_documents t where t.organization_id = o)
    when 'emailed_reports' then exists (select 1 from public.fleet_report_schedules t where t.organization_id = o)
    when 'tracking' then exists (select 1 from fleet.vehicle_telematics_day t where t.organization_id = o)
    when 'rental' then exists (select 1 from fleet.rentals t where t.organization_id = p_org)
    else false
  end;
end $$;

-- Every feature's state for a company: on, view (had it, records still there) or off. Nothing else works this out.
-- A company of another product gets no rows: packages are not for it.
create function fleet.plan_features(p_org uuid) returns table (key text, part_of text, name text, state text, why text, paused boolean)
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
        select 1 from fleet.company_plans p join fleet.package_version_features v on v.version_id = p.version_id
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

-- For the jobs inside the database: is this on for this company, and is its automatic work allowed to run?
create function fleet.plan_on(p_org uuid, p_feature text) returns boolean
language sql stable set search_path to '' as $$
  select not exists (select 1 from public.organizations o where o.id = p_org and o.product_line = 'fleet' and not o.is_external)
    or p_feature = any (fleet.plan_have(p_org))
$$;
create function fleet.plan_job_on(p_org uuid, p_feature text) returns boolean
language sql stable set search_path to '' as $$
  select (select s.mode from fleet.plan_settings s) = 'watch' and not exists (select 1 from fleet.product_features f where f.key = p_feature and f.paused_at is not null)
    or (fleet.plan_on(p_org, p_feature)
      and not exists (select 1 from fleet.product_features f join fleet.product_features me on me.key = p_feature where f.key in (me.key, me.part_of) and f.paused_at is not null))
$$;

-- ── The stored copy, written in the same step as every change that can affect it ────────────────
create function fleet.plan_write_copy(p_org uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare v jsonb; v_old jsonb; w record;
begin
  select jsonb_object_agg(f.key, jsonb_build_object('state', f.state, 'why', f.why, 'paused', f.paused)) into v from fleet.plan_features(p_org) f;
  select c.states into v_old from fleet.company_feature_copy c where c.organization_id = p_org;
  if v is null then
    delete from fleet.company_feature_copy c where c.organization_id = p_org;
  else
    insert into fleet.company_feature_copy (organization_id, states) values (p_org, v)
    on conflict (organization_id) do update set states = excluded.states, worked_out_at = now();
  end if;
  -- A week's steps follow the package, so the open weeks are worked out again when one of these three comes or goes.
  if exists (select 1 from unnest(array['fuel', 'tolls', 'driver_pay']) k where v_old is not null and (v_old -> k ->> 'state') is distinct from (v -> k ->> 'state')) then
    for w in select r.service_line, r.week_key from recon.week_runs r where r.organization_id = p_org::text and r.state <> 'closed' order by r.week_key desc limit 26 loop
      perform public.recon_enqueue_week_desk(p_org::text, w.service_line, w.week_key, 0);
    end loop;
  end if;
end $$;

create function fleet.plan_copy_changed() returns trigger language plpgsql security definer set search_path to '' as $$
declare r record;
begin
  if tg_table_name = 'product_features' then
    for r in select o.id from public.organizations o where o.product_line = 'fleet' and not o.is_external order by o.id loop perform fleet.plan_write_copy(r.id); end loop;
  else
    for r in select distinct x.id from (values ((to_jsonb(new) ->> 'organization_id')::uuid), ((to_jsonb(old) ->> 'organization_id')::uuid)) x (id)
      where x.id is not null and exists (select 1 from public.organizations o where o.id = x.id) loop
      perform fleet.plan_write_copy(r.id);
    end loop;
  end if;
  return null;
end $$;
create trigger company_plans_copy after insert or update or delete on fleet.company_plans for each row execute function fleet.plan_copy_changed();
create trigger company_plan_features_copy after insert or update or delete on fleet.company_plan_features for each row execute function fleet.plan_copy_changed();
create trigger company_feature_changes_copy after insert or update or delete on fleet.company_feature_changes for each row execute function fleet.plan_copy_changed();
create trigger product_features_copy after update on fleet.product_features for each row execute function fleet.plan_copy_changed();

-- ── Every company has a plan from the moment it exists ──────────────────────────────────────────
create function fleet.plan_start_company() returns trigger language plpgsql security definer set search_path to '' as $$
declare v fleet.package_versions;
begin
  if new.product_line is distinct from 'fleet' or new.is_external then return null; end if;
  if not exists (select 1 from fleet.company_plans p where p.organization_id = new.id and p.state = 'current') then
    select x.* into v from fleet.packages p join fleet.package_versions x on x.id = p.current_version_id where p.is_start;
    if v.id is null then raise exception 'PLAN:no_start' using detail = 'New companies have no package to start on.'; end if;
    insert into fleet.company_plans (organization_id, version_id, price_minor, min_charge_minor, why, made_by) values (new.id, v.id, v.price_minor, v.min_charge_minor, 'New company', 'Roam');
  else
    perform fleet.plan_write_copy(new.id); -- its services changed: Rental follows them
  end if;
  return null;
end $$;
create trigger organizations_plan_start after insert or update of product_line, service_lines, is_external on public.organizations for each row execute function fleet.plan_start_company();

-- Day one: everyone already here goes on Everything, and nothing changes for them.
insert into fleet.company_plans (organization_id, version_id, why, made_by)
select o.id, p.current_version_id, 'Put on Everything when packages began', 'Roam' from public.organizations o, fleet.packages p
where o.product_line = 'fleet' and not o.is_external and p.is_start;

-- The three old switches that did something. (Driver app, Equipment, Claimable loss and Performance never changed a thing.)
insert into fleet.company_plan_features (organization_id, feature_key, kind, why, made_by)
select o.id, m.feature_key, 'off', 'Already off before packages', 'Roam'
from public.organizations o
cross join (values ('fuelManagement', 'fuel'), ('tollManagement', 'tolls'), ('fuelSplitPayment', 'split_fill')) m (old_key, feature_key)
where o.product_line = 'fleet' and not o.is_external and (o.enabled_modules -> m.old_key) = 'false'::jsonb;
update fleet.product_features f set taken_away_at = now(), taken_away_by = 'Roam', taken_away_why = 'Already off before packages'
from (values ('fuelManagement', 'fuel'), ('tollManagement', 'tolls'), ('fuelSplitPayment', 'split_fill')) m (old_key, feature_key)
where f.key = m.feature_key and (select k.value -> 'enabledModules' -> m.old_key from public.kv_store_37f42386 k where k.key = 'platform:settings:fleet') = 'false'::jsonb;

-- ── Photo reads: the package's number, plus any block the company bought ────────────────────────
create or replace function private.ai_month_limit(p_kind text, p_subject text, p_month text)
returns int language plpgsql set search_path to '' as $$
declare
  l private.ai_allowance_limit%rowtype;
  v_base int; v_per_driver int; v_extra int := 0;
begin
  select * into l from private.ai_allowance_limit x where x.kind = p_kind;
  v_base := l.per_month;
  if p_kind = 'company' then
    v_per_driver := l.per_driver;
    if p_subject ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select coalesce(v.reads_per_driver, l.per_driver), p.extra_reads into v_per_driver, v_extra
      from fleet.company_plans p join fleet.package_versions v on v.id = p.version_id where p.organization_id = p_subject::uuid and p.state = 'current';
      if not found then v_per_driver := l.per_driver; v_extra := 0; end if;
    end if;
    if v_per_driver is not null then v_base := greatest(v_base, v_per_driver * private.ai_company_active_drivers(p_subject)); end if;
  end if;
  return v_base * private.ai_allowance_times(p_kind, p_subject, p_month) + v_extra;
end $$;

-- ── What the server reads ───────────────────────────────────────────────────────────────────────
create function public.svc_plan_state(p_org uuid) returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('mode', (select s.mode from fleet.plan_settings s),
    'states', (select jsonb_object_agg(f.key, jsonb_build_object('state', f.state, 'why', f.why, 'paused', f.paused)) from fleet.plan_features(p_org) f))
$$;
create function public.svc_plan_copy(p_org uuid) returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('mode', (select s.mode from fleet.plan_settings s), 'states', c.states) from fleet.company_feature_copy c where c.organization_id = p_org
$$;
create function public.svc_plan_watched(p_org uuid, p_address text, p_feature text) returns void
language sql security definer set search_path to '' as $$
  insert into fleet.plan_watch as w (organization_id, address, feature_key) values (p_org, left(p_address, 200), p_feature)
  on conflict (organization_id, address, feature_key) do update set hits = w.hits + 1, last_at = now()
$$;

do $$
declare r record;
begin
  for r in select p.oid::regprocedure as f, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'fleet' and (p.proname like 'plan\_%' or p.proname = 'package_version_locked')) or (n.nspname = 'public' and p.proname like 'svc\_plan\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.f);
    execute format('grant execute on function %s to service_role', r.f);
  end loop;
end $$;

notify pgrst, 'reload schema';

-- The same lock as the loop above, written out so the repository check can read it.
revoke all on function public.svc_plan_state(uuid) from public, anon, authenticated;
revoke all on function public.svc_plan_copy(uuid) from public, anon, authenticated;
revoke all on function public.svc_plan_watched(uuid, text, text) from public, anon, authenticated;
