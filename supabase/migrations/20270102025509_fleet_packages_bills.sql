-- Fleet packages, part 4: the bills, what is paid on them, and the switch that puts packages up for sale.
-- Plan: docs/plans/fleet-packages-by-line.md (rules 21, 25, 28 to 47; sections 8 and 9).
-- Nothing starts by itself: no bill is made until "Open for sale" has been turned on once.
-- Undo: turn "selling" off. Bills and payments stay, they are money records.
set local lock_timeout = '10s';
set constraints all immediate;

-- ── Tables ──────────────────────────────────────────────────────────────────────────────────────
alter table fleet.plan_settings add column bank jsonb, -- what a bill says to pay into: bank, branch, name, number, type
  add column sold_on date, -- the first day packages were for sale. Turning it off later doesn't stop bills
  add column bill_number integer not null default 0; -- the last one used. It moves in the same step as its bill, so none is skipped

-- These go with the company from plan to plan, like its year.
alter table fleet.company_plans add column pays_from date, -- the day this plan became the one they have
  add column bills_from date, -- they are billed from this day on. Nothing = they don't pay
  add column bills_done date; -- the last month looked at. A month is looked at once, so a cancelled bill never comes back by itself
update fleet.company_plans p set bills_from = fleet.plan_today() where p.state = 'current' and p.level <> 'staff' and not exists (select 1 from fleet.company_trials t where t.organization_id = p.organization_id and t.ended_on is null);

create table fleet.bills (
  id uuid primary key default gen_random_uuid(),
  number integer not null unique check (number > 0),
  organization_id uuid references public.organizations (id) on delete set null, -- a bill outlives its company
  company_name text not null,
  kind text not null check (kind in ('month', 'year', 'last')),
  period date not null check (extract(day from period) = 1),
  covers_from date not null,
  covers_to date not null check (covers_to >= covers_from),
  package text not null,
  terms jsonb not null, -- what was agreed when it was made
  year_paid_minor bigint, -- the month's package sum the year was paid on, when it was made in a paid year
  counted_for date, -- the count it used
  lines jsonb not null check (jsonb_typeof(lines) = 'array'),
  sum_minor bigint not null check (sum_minor > 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  total_minor bigint not null,
  made_on date not null,
  due_on date not null check (due_on = made_on + 14),
  made_by text not null,
  made_at timestamptz not null default now(),
  cancelled_on date,
  cancelled_at timestamptz,
  cancelled_by text,
  cancelled_why text,
  constraint bills_total_check check (total_minor = sum_minor + tax_minor),
  constraint bills_cancel_check check (num_nulls(cancelled_on, cancelled_at, cancelled_by, cancelled_why) in (0, 4))
);
create unique index bills_once_key on fleet.bills (organization_id, kind, period) where cancelled_at is null;
create index bills_made_idx on fleet.bills (made_on desc, number desc);

-- An amount waiting for the next bill.
create table fleet.bill_additions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  plan_id uuid not null references fleet.company_plans (id) on delete cascade, -- the plan it came from
  why text not null check (why in ('up', 'stays')), -- a move up in the month, or what they kept after a lower price began
  what text not null,
  month date not null check (extract(day from month) = 1),
  from_on date not null,
  to_on date not null,
  old_minor bigint not null,
  new_minor bigint not null check (new_minor > old_minor),
  months integer not null default 12 check (months between 1 and 12), -- of 12: in a paid year they pay for 10
  amount_minor bigint not null check (amount_minor > 0),
  made_on date not null,
  made_by text not null,
  bill_id uuid references fleet.bills (id),
  dropped_on date, -- they went to the staff package before it was billed, or it was written again at the monthly amount
  created_at timestamptz not null default now()
);
create unique index bill_additions_up_key on fleet.bill_additions (plan_id, from_on) where why = 'up' and dropped_on is null;
create unique index bill_additions_stays_key on fleet.bill_additions (organization_id, month) where why = 'stays' and dropped_on is null;
create index bill_additions_waiting_idx on fleet.bill_additions (organization_id) where bill_id is null and dropped_on is null;
create index bill_additions_bill_idx on fleet.bill_additions (bill_id);

create table fleet.payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations (id) on delete set null,
  company_name text not null,
  amount_minor bigint not null check (amount_minor > 0),
  received_on date not null,
  how text not null check (how in ('transfer', 'cash', 'cheque')),
  reference text not null check (btrim(reference) <> ''),
  reference_key text not null generated always as (upper(regexp_replace(reference, '[^A-Za-z0-9]', '', 'g'))) stored check (reference_key <> ''), -- "abc 12" and "ABC-12" are the same transfer
  made_by_id uuid,
  made_by text not null,
  made_at timestamptz not null default now(),
  cancelled_on date,
  cancelled_at timestamptz,
  cancelled_by text,
  cancelled_why text,
  constraint payments_cancel_check check (num_nulls(cancelled_on, cancelled_at, cancelled_by, cancelled_why) in (0, 4))
);
create unique index payments_reference_key on fleet.payments (organization_id, reference_key) where cancelled_at is null;
create index payments_received_idx on fleet.payments (received_on desc);

create table fleet.payment_uses (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references fleet.payments (id),
  bill_id uuid not null references fleet.bills (id),
  amount_minor bigint not null check (amount_minor > 0),
  used_on date not null,
  created_at timestamptz not null default now(),
  undone_on date,
  undone_why text check (undone_why in ('payment', 'bill')), -- which of the two was cancelled
  constraint payment_uses_undone_check check ((undone_on is null) = (undone_why is null))
);
create index payment_uses_payment_idx on fleet.payment_uses (payment_id);
create index payment_uses_bill_idx on fleet.payment_uses (bill_id);

alter table fleet.more_time alter column trial_id drop not null, add column bill_id uuid references fleet.bills (id), add constraint more_time_for_one_check check (num_nonnulls(trial_id, bill_id) = 1);
create index more_time_bill_idx on fleet.more_time (bill_id);
alter table fleet.bill_notices alter column trial_id drop not null, add column bill_id uuid references fleet.bills (id), drop constraint bill_notices_kind_check,
  add constraint bill_notices_kind_check check (case when bill_id is null then trial_id is not null and kind in ('week_before', 'last_day', 'week_after') else trial_id is null and kind in ('bill_week', 'bill_due', 'bill_late') end),
  add constraint bill_notices_bill_once_key unique (bill_id, kind);

alter table fleet.company_standings drop constraint company_standings_why_check, add constraint company_standings_why_check check (why in ('pick', 'stopped', 'late')),
  add column also text check (also in ('pick', 'stopped')), -- a late bill comes first, and this is needed too
  add constraint company_standings_also_late_check check (also is null or why = 'late');

-- A money record stays as it was made. Only the columns named here may be filled in, once. "again" lets them change back and forth.
create function fleet.plan_stays_as_made() returns trigger language plpgsql set search_path to '' as $$
declare o jsonb := to_jsonb(old); n jsonb; k text; v_may text[] := tg_argv[0]::text[];
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 then return old; end if; -- goes with what it belongs to
    raise exception 'PLAN:locked' using detail = 'This is kept as it was. Cancel it instead.';
  end if;
  n := to_jsonb(new);
  if o ? 'company_name' and n ->> 'organization_id' is null and pg_trigger_depth() > 1 then n := n || jsonb_build_object('organization_id', o -> 'organization_id'); end if; -- the company itself was deleted
  for k in select jsonb_object_keys(o) loop -- the reference's key is worked out by the database after this
    if k <> 'reference_key' and o -> k is distinct from n -> k and not (k = any (v_may) and (o -> k = 'null' or tg_argv[1] = 'again')) then
      raise exception 'PLAN:locked' using detail = 'This is kept as it was. Cancel it instead.';
    end if;
  end loop;
  return new;
end $$;
create trigger bills_kept before update or delete on fleet.bills for each row execute function fleet.plan_stays_as_made('{cancelled_on,cancelled_at,cancelled_by,cancelled_why}');
create trigger payments_kept before update or delete on fleet.payments for each row execute function fleet.plan_stays_as_made('{cancelled_on,cancelled_at,cancelled_by,cancelled_why}');
create trigger payment_uses_kept before update or delete on fleet.payment_uses for each row execute function fleet.plan_stays_as_made('{undone_on,undone_why}');
create trigger bill_additions_kept before update or delete on fleet.bill_additions for each row execute function fleet.plan_stays_as_made('{bill_id,dropped_on}', 'again');

-- Never more than the payment has, or than the bill needs.
create function fleet.plan_use_fits() returns trigger language plpgsql set search_path to '' as $$
declare p fleet.payments; b fleet.bills;
begin
  select * into p from fleet.payments where id = new.payment_id for update;
  select * into b from fleet.bills where id = new.bill_id for update;
  if p.cancelled_at is not null or b.cancelled_at is not null or p.organization_id is distinct from b.organization_id
    or (select sum(u.amount_minor) from fleet.payment_uses u where u.payment_id = p.id and u.undone_on is null) > p.amount_minor
    or (select sum(u.amount_minor) from fleet.payment_uses u where u.bill_id = b.id and u.undone_on is null) > b.total_minor then
    raise exception 'PLAN:fault' using detail = 'That payment doesn''t fit that bill.';
  end if;
  return null;
end $$;
create trigger payment_uses_fit after insert on fleet.payment_uses for each row execute function fleet.plan_use_fits();

do $$
declare t text;
begin
  foreach t in array array['bills', 'bill_additions', 'payments', 'payment_uses'] loop
    execute format('alter table fleet.%I enable row level security', t);
    execute format('revoke all on fleet.%I from public, anon, authenticated, service_role', t); -- and no deleting, by anybody
    execute format('grant select, insert, update on fleet.%I to service_role', t);
  end loop;
end $$;

-- A package made for one company goes when that company is deleted; until now its lock stopped the delete.
create or replace function fleet.package_version_locked() returns trigger language plpgsql set search_path to '' as $$
declare v_id uuid := case tg_table_name when 'package_versions' then (to_jsonb(old) ->> 'id')::uuid else coalesce(to_jsonb(old) ->> 'version_id', to_jsonb(new) ->> 'version_id')::uuid end;
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if; -- goes with what it belongs to
  if exists (select 1 from fleet.package_versions v where v.id = v_id and v.live_at is not null) then
    raise exception 'PLAN:locked' using detail = 'A package version in use is never changed. Save a new one.';
  end if;
  return coalesce(new, old);
end $$;

-- ── What is worked out, never stored ────────────────────────────────────────────────────────────
create function fleet.plan_month(p_day date) returns date language sql immutable set search_path to '' as $$ select date_trunc('month', p_day)::date $$;
create function fleet.plan_bill_need(b fleet.bills) returns bigint language sql stable set search_path to '' as $$
  select case when b.cancelled_at is not null then 0 else b.total_minor - coalesce((select sum(u.amount_minor) from fleet.payment_uses u where u.bill_id = b.id and u.undone_on is null), 0) end::bigint
$$;
-- The last day before they are look only for it: 14 days after it was due, or later when Roam gave more time. A payment taken back leaves at least 7 days.
create function fleet.plan_bill_until(b fleet.bills) returns date language sql stable set search_path to '' as $$
  select greatest(b.due_on + 14, (select max(m.until) from fleet.more_time m where m.bill_id = b.id), (select max(u.undone_on) + 7 from fleet.payment_uses u where u.bill_id = b.id and u.undone_why = 'payment'))
$$;
-- "gone": never paid, and the company was deleted. Nobody can pay it any more, so it isn't late.
create function fleet.plan_bill_state(b fleet.bills, p_today date) returns text language sql stable set search_path to '' as $$
  select case when b.cancelled_at is not null then 'cancelled' when fleet.plan_bill_need(b) = 0 then 'paid' when b.organization_id is null then 'gone' when b.due_on < p_today then 'late' else 'waiting' end
$$;
create function fleet.plan_credit(p_org uuid) returns bigint language sql stable set search_path to '' as $$
  select (coalesce((select sum(p.amount_minor) from fleet.payments p where p.organization_id = p_org and p.cancelled_at is null), 0)
    - coalesce((select sum(u.amount_minor) from fleet.payment_uses u join fleet.payments p on p.id = u.payment_id where p.organization_id = p_org and u.undone_on is null), 0))::bigint
$$;
create function fleet.plan_bill_name(p_number integer) returns text language sql immutable set search_path to '' as $$ select 'RF-' || lpad(p_number::text, 6, '0') $$;
create function fleet.plan_jmd(p_minor bigint) returns text language sql immutable set search_path to '' as $$ select 'J$' || to_char(p_minor / 100, 'FM999,999,999,990') || case when p_minor % 100 = 0 then '' else '.' || lpad((p_minor % 100)::text, 2, '0') end $$;

-- ── Standing: a late bill too ───────────────────────────────────────────────────────────────────
-- plan_stand_now stays what it was: what the trial and the plan say. This is the whole answer.
create function fleet.plan_stand_full(p_org uuid, p_today date) returns jsonb language plpgsql stable set search_path to '' as $$
declare v jsonb := fleet.plan_stand_now(p_org, p_today);
begin
  if v is null or v ->> 'is' = 'staff' or (select s.mode from fleet.plan_settings s) <> 'on'
    or not exists (select 1 from fleet.bills b where b.organization_id = p_org and b.cancelled_at is null and b.due_on + 14 < p_today and fleet.plan_bill_need(b) > 0 and fleet.plan_bill_until(b) < p_today) then return v; end if;
  return jsonb_build_object('is', 'look_only', 'why', 'late', 'also', case when v ->> 'is' in ('look_only', 'choose_soon') then v ->> 'why' end);
end $$;
-- The last day of a paid year, from one month before it. Nothing when they already asked for another year, or stop.
create function fleet.plan_year_ends(p_org uuid) returns date language sql stable set search_path to '' as $$
  select c.year_to from fleet.company_plans c where c.organization_id = p_org and c.state = 'current' and c.year_paid_minor > 0 and not c.year_again and c.stops_on is null and fleet.plan_today() between (c.year_to + 1 - interval '1 month')::date and c.year_to
$$;
create or replace function fleet.plan_standing_of(p_org uuid) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object('is', s.standing, 'why', s.why, 'also', s.also, 'from', s.from_on, 'until', s.until,
    -- Something for the owner to hear about: a bill with a reminder, or a year that ends within a month.
    'tells', exists (select 1 from fleet.bill_notices n join fleet.bills b on b.id = n.bill_id where b.organization_id = p_org and fleet.plan_bill_need(b) > 0) or fleet.plan_year_ends(p_org) is not null)
  from fleet.company_standings s where s.organization_id = p_org and s.to_on is null
$$;
create or replace function fleet.plan_stand(p_org uuid, p_today date default null) returns text language plpgsql set search_path to '' as $$
declare v_today date := coalesce(p_today, fleet.plan_today()); v jsonb := fleet.plan_stand_full(p_org, v_today); s fleet.company_standings;
begin
  if v is null then return null; end if;
  select * into s from fleet.company_standings where organization_id = p_org and to_on is null for update;
  if s.id is null or s.standing <> v ->> 'is' or (s.standing <> 'look_only' and s.why is distinct from v ->> 'why') then
    update fleet.company_standings set to_on = greatest(v_today, from_on) where id = s.id;
    insert into fleet.company_standings (organization_id, standing, why, also, from_on, until) values (p_org, v ->> 'is', v ->> 'why', v ->> 'also', v_today, (v ->> 'until')::date);
    -- Open again: billed from this day.
    if s.standing = 'look_only' then
      update fleet.company_plans c set bills_from = greatest(c.bills_from, v_today) where c.organization_id = p_org and c.state = 'current' and c.bills_from is not null;
    end if;
  elsif (s.until, s.why, s.also) is distinct from ((v ->> 'until')::date, v ->> 'why', v ->> 'also') then -- still look only, for another reason: the weeks they can finish stay the same
    update fleet.company_standings set until = (v ->> 'until')::date, why = v ->> 'why', also = v ->> 'also' where id = s.id;
  else
    return s.standing;
  end if;
  update fleet.company_feature_copy set standing = fleet.plan_standing_of(p_org) where organization_id = p_org;
  return v ->> 'is';
end $$;

-- ── A plan that changes takes its bills along ───────────────────────────────────────────────────
create or replace function fleet.plan_count_again(p_org uuid, p_day date) returns void language plpgsql set search_path to '' as $$
begin
  if exists (select 1 from fleet.bills b where b.organization_id = p_org and b.counted_for = p_day) then return; end if; -- a bill used it
  delete from fleet.company_counts where organization_id = p_org and counted_for = p_day;
  perform fleet.plan_count(p_org, p_day);
end $$;
alter function fleet.plan_make_happen(uuid) rename to plan_happen_step;
create function fleet.plan_make_happen(p_change uuid) returns void language plpgsql set search_path to '' as $$
declare v_old fleet.company_plans; n fleet.company_plans; v_trial boolean; v_today date := fleet.plan_today();
begin
  select p.* into v_old from fleet.company_feature_changes c join fleet.company_plans p on p.organization_id = c.organization_id and p.state = 'current' where c.id = p_change and c.state = 'waiting' and c.kind = 'package';
  v_trial := (fleet.plan_trial(v_old.organization_id)).id is not null;
  perform fleet.plan_happen_step(p_change);
  if v_old.id is null then return; end if;
  select * into n from fleet.company_plans where organization_id = v_old.organization_id and state = 'current';
  update fleet.company_plans set pays_from = v_today, bills_done = v_old.bills_done, bills_from = case when n.level = 'staff' then null
    when fleet.plan_is_line_level(n.level) and v_trial then null -- still in the free days
    when v_old.bills_from is null or v_trial or (n.level = 'custom' and v_old.stops_on < v_today) then v_today
    else v_old.bills_from end where id = n.id;
  if n.level = 'staff' then update fleet.bill_additions set dropped_on = v_today where organization_id = n.organization_id and bill_id is null and dropped_on is null; end if;
end $$;
alter function fleet.plan_begin(uuid, text, jsonb, text, date, text, text) rename to plan_begin_step;
create function fleet.plan_begin(p_org uuid, p_level text, p_terms jsonb, p_paid text, p_starts date, p_why text, p_by text) returns uuid language plpgsql set search_path to '' as $$
begin
  update fleet.company_plans set bills_from = p_starts where organization_id = p_org and state = 'current';
  return fleet.plan_begin_step(p_org, p_level, p_terms, p_paid, p_starts, p_why, p_by);
end $$;

-- The plan whose price counted on a day, also a day gone by.
create function fleet.plan_on_day(p_org uuid, p_day date) returns uuid language sql stable set search_path to '' as $$
  select p.id from fleet.company_plans p
  cross join lateral (select coalesce(case when fleet.plan_is_line_level(p.level) then p.starts_on end, p.pays_from, (p.starts_at at time zone 'America/Jamaica')::date) as day) f
  where p.organization_id = p_org and (p.state in ('current', 'ended') or (p.state = 'waiting' and p.starts_on is not null and fleet.plan_is_line_level(p.level)))
  order by f.day <= p_day desc, case when f.day <= p_day then f.day end desc, p.state = 'current' desc, p.created_at desc limit 1
$$;
create function fleet.plan_same_package(p_one uuid, p_two uuid) returns boolean language sql stable set search_path to '' as $$
  select a.level = b.level and fleet.plan_same(fleet.plan_lines_in(a.id), fleet.plan_lines_in(b.id)) from fleet.company_plans a, fleet.company_plans b where a.id = p_one and b.id = p_two
$$;
create function fleet.plan_package_minor(p_org uuid, p_plan uuid) returns bigint language sql stable set search_path to '' as $$ select (fleet.plan_total_of(p_org, fleet.plan_agreed(p_plan)) ->> 'packageMinor')::bigint $$;

-- ── Additions ───────────────────────────────────────────────────────────────────────────────────
-- This month's bill is made already, so a rise in it goes on the next one.
create function fleet.plan_month_done(p_org uuid) returns boolean language sql stable set search_path to '' as $$
  select coalesce((select c.bills_done >= fleet.plan_month(fleet.plan_today()) and c.bills_from is not null and (c.stops_on is null or c.stops_on >= fleet.plan_today()) from fleet.company_plans c where c.organization_id = p_org and c.state = 'current'), false)
$$;
-- What a change added to this month. p_was: the plan whose price counted before it, and what it came to. p_amount: what they were shown, if they were.
create function fleet.plan_add_rise(p_org uuid, p_was uuid, p_was_minor bigint, p_amount bigint, p_by text) returns bigint language plpgsql set search_path to '' as $$
declare v_now uuid := fleet.plan_paying(p_org, fleet.plan_today()); cur fleet.company_plans; v_new bigint; v_amount bigint := p_amount; v_today date := fleet.plan_today(); v_months integer := 12; v_was_name text; v_name text; v_lines text[];
begin
  if v_now = p_was or fleet.plan_same_package(v_now, p_was) or not fleet.plan_month_done(p_org) then return 0; end if;
  v_new := fleet.plan_package_minor(p_org, v_now);
  if coalesce(v_new, 0) <= p_was_minor then return 0; end if;
  select * into cur from fleet.company_plans where organization_id = p_org and state = 'current';
  if cur.paid_by = 'year' and cur.year_from <= v_today then v_months := fleet.plan_months(fleet.plan_agreed(v_now)); end if;
  v_amount := coalesce(v_amount, fleet.plan_part(v_new - p_was_minor, v_today) * v_months / 12);
  if v_amount <= 0 then return 0; end if;
  v_was_name := fleet.plan_name(p_was); v_name := fleet.plan_name(v_now); v_lines := fleet.plan_minus(fleet.plan_lines_in(v_now), fleet.plan_lines_in(p_was));
  insert into fleet.bill_additions (organization_id, plan_id, why, what, month, from_on, to_on, old_minor, new_minor, months, amount_minor, made_on, made_by)
  values (p_org, v_now, 'up', case when v_lines <> '{}' and v_was_name = v_name then fleet.plan_line_name(v_lines[1]) || ' added' else v_was_name || ' to ' || v_name end, fleet.plan_month(v_today), v_today, fleet.plan_next_first(v_today) - 1, p_was_minor, v_new, v_months, v_amount, v_today, p_by);
  return v_amount;
end $$;
-- A lower price began, and 14 days later the features are still there: the difference is for that month, and for each month after it until they go.
create function fleet.plan_add_stays(p_org uuid, p_today date) returns integer language plpgsql set search_path to '' as $$
declare w fleet.company_plans; cur fleet.company_plans; v_day date; v_old bigint; v_new bigint; v_months integer := 12; v_done integer := 0; n integer := 0;
begin
  if not exists (select 1 from fleet.company_plans c where c.organization_id = p_org and c.state = 'current' and c.bills_from is not null and c.bills_done is not null) or fleet.plan_stand_full(p_org, p_today) ->> 'is' <> 'ok' then return 0; end if;
  select * into w from fleet.company_plans where organization_id = p_org and state = 'waiting' and starts_on <= p_today - 14 and fleet.plan_is_line_level(level);
  if w.id is null then return 0; end if;
  select * into cur from fleet.company_plans where organization_id = p_org and state = 'current';
  if cur.paid_by = 'year' and cur.year_from <= p_today then v_months := fleet.plan_months(fleet.plan_agreed(w.id)); end if;
  v_old := fleet.plan_package_minor(p_org, cur.id); v_new := fleet.plan_package_minor(p_org, w.id);
  if coalesce(v_old <= v_new, true) then return 0; end if;
  loop
    v_day := (w.starts_on + 14 + make_interval(months => n))::date;
    exit when v_day > p_today;
    insert into fleet.bill_additions (organization_id, plan_id, why, what, month, from_on, to_on, old_minor, new_minor, months, amount_minor, made_on, made_by)
    values (p_org, cur.id, 'stays', 'Kept what ' || fleet.plan_name(cur.id) || ' has', fleet.plan_month(v_day), fleet.plan_month(v_day), fleet.plan_next_first(v_day) - 1, v_new, v_old, v_months, (v_old - v_new) * v_months / 12, p_today, 'Roam schedule')
    on conflict (organization_id, month) where why = 'stays' and dropped_on is null do nothing;
    if found then v_done := v_done + 1; end if;
    n := n + 1;
  end loop;
  return v_done;
end $$;

-- ── One bill ────────────────────────────────────────────────────────────────────────────────────
-- Its lines, without what was waiting. They always add up to its sum. Nothing when a price is missing.
-- p_count: the count to use, or nothing for the vehicles there now. p_year_paid: in a paid year, the month's sum it was paid on.
create function fleet.plan_bill_lines(p_org uuid, p_terms jsonb, p_count uuid, p_from date, p_kind text, p_year_paid bigint) returns jsonb language plpgsql stable set search_path to '' as $$
declare c fleet.company_plans; n fleet.company_counts; v jsonb := fleet.plan_sum_of(p_org, p_terms, p_count); v_pack bigint := (v ->> 'packageMinor')::bigint; v_months integer := fleet.plan_months(p_terms); v_lines jsonb := '[]'; v_steps jsonb; v_full bigint; v_tracked integer; v_cards integer;
begin
  if v_pack is null then return null; end if;
  select * into c from fleet.company_plans where organization_id = p_org and state = 'current';
  select * into n from fleet.company_counts where id = p_count;
  v_steps := (select coalesce(jsonb_agg(jsonb_build_object('kind', 'vehicles') || s), '[]') from jsonb_array_elements(v -> 'steps') s)
    || (select coalesce(jsonb_agg(jsonb_build_object('kind', 'flat', 'name', l -> 'name', 'minor', l -> 'priceMinor')), '[]') from jsonb_array_elements(v -> 'lines') l where l ->> 'charged' = 'flat')
    || case when v_pack > (v ->> 'vehiclesMinor')::bigint then jsonb_build_array(jsonb_build_object('kind', 'least', 'leastMinor', v_pack, 'minor', v_pack - (v ->> 'vehiclesMinor')::bigint)) else '[]' end;
  if p_kind = 'year' then v_lines := jsonb_build_array(jsonb_build_object('kind', 'year', 'months', v_months, 'monthMinor', v_pack, 'of', v_steps, 'minor', v_pack * v_months));
  elsif p_year_paid is null then v_lines := v_steps;
  elsif (v_pack - p_year_paid) * v_months / 12 > 0 then v_lines := jsonb_build_array(jsonb_build_object('kind', 'more', 'paidMinor', p_year_paid, 'nowMinor', v_pack, 'months', v_months, 'vehicles', v -> 'vehicles', 'minor', (v_pack - p_year_paid) * v_months / 12)); end if;
  if n.id is null then
    v_tracked := (select count(*) from fleet.plan_in_fleet(p_org, fleet.plan_today()) f where f.tracked); v_cards := fleet.plan_cards_now(p_org);
  else v_tracked := n.tracked_cars; v_cards := n.cards; end if;
  v_lines := v_lines || (select coalesce(jsonb_agg(jsonb_build_object('kind', 'extra', 'name', f.name, 'chargedBy', f.charged_by, 'count', q.n, 'eachMinor', r.price_minor, 'minor', r.price_minor * q.n) order by f.sort), '[]')
    from fleet.company_plan_features r join fleet.product_features f on f.key = r.feature_key
    cross join lateral (select case f.charged_by when 'car' then (v ->> 'vehicles')::integer when 'tracked_car' then v_tracked when 'card' then v_cards else 1 end as n) q
    where r.organization_id = p_org and r.kind = 'extra' and r.price_minor * q.n > 0 and (r.starts_at at time zone 'America/Jamaica')::date <= p_from and (r.ended_at is null or (r.ended_at at time zone 'America/Jamaica')::date > p_from)
      and not exists (select 1 from jsonb_each(p_terms) t join fleet.package_version_features x on x.version_id = (t.value ->> 'version')::uuid where x.feature_key = r.feature_key));
  if c.extra_reads > 0 and c.extra_reads_price_minor > 0 then v_lines := v_lines || jsonb_build_object('kind', 'reads', 'count', c.extra_reads, 'minor', c.extra_reads_price_minor); end if;
  v_full := (select coalesce(sum((l ->> 'minor')::bigint), 0) from jsonb_array_elements(v_lines) l);
  if p_kind = 'month' and extract(day from p_from) <> 1 and v_full > 0 then
    v_lines := v_lines || jsonb_build_object('kind', 'part', 'days', fleet.plan_next_first(p_from) - p_from, 'of', fleet.plan_next_first(p_from) - fleet.plan_month(p_from), 'fullMinor', v_full, 'minor', fleet.plan_part(v_full, p_from) - v_full);
  end if;
  return v_lines;
end $$;
create function fleet.plan_waiting_lines(p_org uuid) returns jsonb language sql stable set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('kind', 'add', 'why', a.why, 'name', a.what, 'from', a.from_on, 'to', a.to_on, 'days', a.to_on - a.from_on + 1, 'of', fleet.plan_next_first(a.month) - a.month, 'oldMinor', a.old_minor, 'newMinor', a.new_minor, 'months', a.months, 'minor', a.amount_minor) order by a.from_on, a.created_at), '[]')
  from fleet.bill_additions a where a.organization_id = p_org and a.bill_id is null and a.dropped_on is null
$$;
create function fleet.plan_lines_sum(p_lines jsonb) returns bigint language sql immutable set search_path to '' as $$ select coalesce(sum((l ->> 'minor')::bigint), 0)::bigint from jsonb_array_elements(p_lines) l $$;

-- Makes it, with everything that was waiting. Nothing to pay makes no bill.
create function fleet.plan_bill_make(p_org uuid, p_kind text, p_period date, p_from date, p_today date, p_by text, p_plan uuid, p_terms jsonb, p_year_paid bigint) returns fleet.bills language plpgsql set search_path to '' as $$
declare b fleet.bills; v_count uuid; v_lines jsonb := '[]'; v_sum bigint; v_number integer;
begin
  if p_kind <> 'last' then
    perform fleet.plan_count(p_org, p_from); -- who was there that day, if it wasn't counted then
    select c.id into v_count from fleet.company_counts c where c.organization_id = p_org and c.counted_for = p_from;
    v_lines := fleet.plan_bill_lines(p_org, p_terms, v_count, p_from, p_kind, p_year_paid);
    if v_lines is null then perform fleet.plan_stop('price', 'Their package has no price.'); end if;
  end if;
  v_lines := v_lines || fleet.plan_waiting_lines(p_org);
  v_sum := fleet.plan_lines_sum(v_lines);
  if v_sum <= 0 then return null; end if;
  update fleet.plan_settings set bill_number = bill_number + 1 where mode is not null returning bill_number into v_number;
  insert into fleet.bills (number, organization_id, company_name, kind, period, covers_from, covers_to, package, terms, year_paid_minor, counted_for, lines, sum_minor, total_minor, made_on, due_on, made_by)
  values (v_number, p_org, (select o.name from public.organizations o where o.id = p_org), p_kind, p_period, p_from, case when p_kind = 'year' then fleet.plan_year_end(p_period) else fleet.plan_next_first(p_period) - 1 end,
    fleet.plan_name(p_plan), p_terms, p_year_paid, case when p_kind <> 'last' then p_from end, v_lines, v_sum, v_sum, p_today, p_today + 14, p_by) returning * into b;
  update fleet.bill_additions set bill_id = b.id where organization_id = p_org and bill_id is null and dropped_on is null;
  return b;
end $$;

-- Every payment that counts, oldest first, on every bill still owed, oldest first. What is left stays as credit.
create function fleet.plan_settle(p_org uuid, p_today date) returns void language plpgsql set search_path to '' as $$
declare p record; b record; v_left bigint; v_use bigint;
begin
  for p in select x.id, x.amount_minor - coalesce((select sum(u.amount_minor) from fleet.payment_uses u where u.payment_id = x.id and u.undone_on is null), 0) as free from fleet.payments x where x.organization_id = p_org and x.cancelled_at is null order by x.received_on, x.made_at, x.id loop
    v_left := p.free;
    for b in select x.id, fleet.plan_bill_need(x) as need from fleet.bills x where x.organization_id = p_org and x.cancelled_at is null order by x.due_on, x.number loop
      exit when v_left <= 0;
      v_use := least(v_left, b.need);
      if v_use > 0 then
        insert into fleet.payment_uses (payment_id, bill_id, amount_minor, used_on) values (p.id, b.id, v_use, p_today);
        v_left := v_left - v_use;
      end if;
    end loop;
  end loop;
end $$;

-- ── The bills that are due to be made ───────────────────────────────────────────────────────────
create function fleet.plan_bills_due(p_org uuid, p_today date, p_by text default 'Roam schedule') returns integer language plpgsql set search_path to '' as $$
declare cur fleet.company_plans; v_sold date := (select s.sold_on from fleet.plan_settings s); v_month date; v_from date; v_plan uuid; v_made integer := 0; b fleet.bills; v_terms jsonb;
begin
  if v_sold is null or v_sold > p_today then return 0; end if;
  select * into cur from fleet.company_plans where organization_id = p_org and state = 'current' for update;
  if cur.id is null or cur.level = 'staff' or cur.bills_from is null then return 0; end if;
  if (select o.status from public.organizations o where o.id = p_org) = 'suspended' then -- billed again from the day they are back
    update fleet.company_plans set bills_from = greatest(bills_from, p_today) where id = cur.id;
    return 0;
  end if;
  -- The plan's last day: what was added and not billed yet goes on one last bill.
  if cur.stops_on <= p_today and not exists (select 1 from fleet.bills x where x.organization_id = p_org and x.kind = 'last' and x.period = fleet.plan_month(cur.stops_on)) and fleet.plan_waiting_lines(p_org) <> '[]' then
    v_plan := fleet.plan_on_day(p_org, cur.stops_on);
    b := fleet.plan_bill_make(p_org, 'last', fleet.plan_month(cur.stops_on), fleet.plan_month(cur.stops_on), p_today, p_by, v_plan, fleet.plan_agreed(v_plan), null);
    if b.id is not null then v_made := v_made + 1; end if;
  end if;
  if cur.stops_on < p_today or fleet.plan_stand_full(p_org, p_today) ->> 'is' not in ('ok') or (fleet.plan_trial(p_org)).id is not null then return v_made; end if;
  cur.bills_from := greatest(cur.bills_from, v_sold);
  -- A year that couldn't begin on its day, because they were look only or suspended, begins on the next 1st.
  if cur.paid_by = 'year' and cur.year_paid_minor is null and cur.year_from < cur.bills_from and cur.stops_on is null then
    update fleet.company_plans set year_from = fleet.plan_first_from(cur.bills_from), year_to = fleet.plan_year_end(fleet.plan_first_from(cur.bills_from)) where id = cur.id returning * into cur;
    cur.bills_from := greatest(cur.bills_from, v_sold);
  end if;
  v_month := greatest(fleet.plan_month(cur.bills_from), fleet.plan_next_first(cur.bills_done));
  while v_month <= p_today loop
    v_from := greatest(v_month, cur.bills_from);
    v_plan := fleet.plan_on_day(p_org, v_from); v_terms := fleet.plan_agreed(v_plan);
    exit when (fleet.plan_sum_of(p_org, v_terms, null) -> 'packageMinor') = 'null'; -- no price yet: it waits for one
    if cur.paid_by = 'year' and cur.year_from = v_month and cur.year_paid_minor is null and v_from = v_month then
      b := fleet.plan_bill_make(p_org, 'year', v_month, v_from, p_today, p_by, v_plan, v_terms, null);
      cur.year_paid_minor := (fleet.plan_sum_of(p_org, v_terms, (select c.id from fleet.company_counts c where c.organization_id = p_org and c.counted_for = v_from)) ->> 'packageMinor')::bigint;
    else
      b := fleet.plan_bill_make(p_org, 'month', v_month, v_from, p_today, p_by, v_plan, v_terms, case when cur.paid_by = 'year' and cur.year_from <= v_month then cur.year_paid_minor end);
    end if;
    if b.id is not null then v_made := v_made + 1; end if;
    update fleet.company_plans set bills_done = v_month, year_paid_minor = cur.year_paid_minor where id = cur.id;
    v_month := fleet.plan_next_first(v_month);
  end loop;
  return v_made;
end $$;
-- Standing first: nobody is billed while look only, and someone who just came back is.
create function fleet.plan_bill_round(p_org uuid, p_today date, p_by text default 'Roam schedule') returns integer language plpgsql set search_path to '' as $$
declare v integer;
begin
  perform fleet.plan_settle(p_org, p_today);
  perform fleet.plan_stand(p_org, p_today);
  v := fleet.plan_bills_due(p_org, p_today, p_by);
  if v > 0 then perform fleet.plan_settle(p_org, p_today); end if;
  return v;
end $$;

-- 7 days after it was made, on the day it is due, 7 days late. Once each, and only the newest when some were missed.
create function fleet.plan_bill_reminders(p_org uuid, p_today date) returns void language sql set search_path to '' as $$
  insert into fleet.bill_notices (organization_id, bill_id, kind, made_on)
  select p_org, b.id, k.kind, p_today from fleet.bills b cross join lateral (select case when p_today >= b.due_on + 7 then 'bill_late' when p_today >= b.due_on then 'bill_due' when p_today >= b.made_on + 7 then 'bill_week' end as kind) k
  where b.organization_id = p_org and b.cancelled_at is null and k.kind is not null and fleet.plan_bill_need(b) > 0
    and not exists (select 1 from fleet.bill_notices n where n.bill_id = b.id and array_position(array['bill_week', 'bill_due', 'bill_late'], n.kind) >= array_position(array['bill_week', 'bill_due', 'bill_late'], k.kind))
$$;
alter function fleet.plan_hourly_one(uuid, date) rename to plan_hourly_steps;
create function fleet.plan_hourly_one(p_org uuid, p_today date) returns jsonb language plpgsql set search_path to '' as $$
declare v jsonb; v_bills integer; v_was uuid := case when fleet.plan_month_done(p_org) then fleet.plan_paying(p_org, p_today) end; v_was_minor bigint := fleet.plan_package_minor(p_org, v_was);
begin
  v := fleet.plan_hourly_steps(p_org, p_today);
  if v_was is not null then perform fleet.plan_add_rise(p_org, v_was, v_was_minor, null, 'Roam schedule'); end if; -- a package of their own that started on its day
  perform fleet.plan_add_stays(p_org, p_today);
  v_bills := fleet.plan_bill_round(p_org, p_today);
  perform fleet.plan_bill_reminders(p_org, p_today);
  perform fleet.plan_stand(p_org, p_today);
  return v || jsonb_build_object('bills', v_bills);
end $$;

-- ── What Roam does with bills ───────────────────────────────────────────────────────────────────
create function fleet.plan_bill_of(p_org uuid, p_data jsonb) returns fleet.bills language plpgsql stable set search_path to '' as $$
declare b fleet.bills;
begin
  select * into b from fleet.bills x where x.id::text = p_data ->> 'billId' and x.organization_id = p_org;
  if b.id is null then perform fleet.plan_stop('gone', 'We couldn''t find that bill.'); end if;
  return b;
end $$;
create function fleet.plan_bill_cancel(b fleet.bills, p_why text, p_by text) returns void language plpgsql set search_path to '' as $$
begin
  update fleet.payment_uses set undone_on = fleet.plan_today(), undone_why = 'bill' where bill_id = b.id and undone_on is null;
  update fleet.bill_additions set bill_id = null where bill_id = b.id;
  update fleet.bills set cancelled_on = fleet.plan_today(), cancelled_at = now(), cancelled_by = p_by, cancelled_why = p_why where id = b.id;
end $$;
create function fleet.plan_do_bill_cancel(p_org uuid, p_data jsonb, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare b fleet.bills := fleet.plan_bill_of(p_org, p_data); v_why text := fleet.plan_text(p_data, 'why', 'A reason', 200, true);
begin
  if b.cancelled_at is not null then perform fleet.plan_stop('state', fleet.plan_bill_name(b.number) || ' is already cancelled.'); end if;
  perform fleet.plan_bill_cancel(b, v_why, p_by);
  perform fleet.plan_settle(p_org, fleet.plan_today());
  return jsonb_build_object('billId', b.id, 'number', fleet.plan_bill_name(b.number), 'creditMinor', fleet.plan_credit(p_org));
end $$;
-- The same bill again, on the count that was taken, with the price they have now if they are still on that package.
create function fleet.plan_do_bill_again(p_org uuid, p_data jsonb, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare o fleet.bills := fleet.plan_bill_of(p_org, p_data); b fleet.bills; cur fleet.company_plans; v_plan uuid; v_terms jsonb; v_today date := fleet.plan_today();
begin
  if o.cancelled_at is null then perform fleet.plan_stop('state', 'Cancel ' || fleet.plan_bill_name(o.number) || ' first.'); end if;
  select * into b from fleet.bills x where x.organization_id = p_org and x.kind = o.kind and x.period = o.period and x.cancelled_at is null;
  if b.id is not null then perform fleet.plan_stop('has', 'It was already made again, as ' || fleet.plan_bill_name(b.number) || '.'); end if;
  select * into cur from fleet.company_plans where organization_id = p_org and state = 'current';
  if o.kind = 'year' and (cur.paid_by <> 'year' or cur.year_from <> o.period) then perform fleet.plan_stop('state', 'They don''t pay for that year any more.'); end if;
  if o.kind = 'month' and exists (select 1 from fleet.bills x where x.organization_id = p_org and x.kind = 'year' and x.period = o.period and x.cancelled_at is null) then perform fleet.plan_stop('has', 'Their year''s bill has that month in it.'); end if;
  v_plan := fleet.plan_on_day(p_org, o.covers_from);
  if fleet.plan_same_package(v_plan, fleet.plan_paying(p_org, v_today)) then v_plan := fleet.plan_paying(p_org, v_today); end if;
  v_terms := fleet.plan_agreed(v_plan);
  b := fleet.plan_bill_make(p_org, o.kind, o.period, o.covers_from, v_today, p_by, v_plan, v_terms, o.year_paid_minor);
  if b.id is null then perform fleet.plan_stop('state', 'It comes to nothing now, so there is no bill to make.'); end if;
  if o.kind = 'year' then update fleet.company_plans set year_paid_minor = (select (l ->> 'monthMinor')::bigint from jsonb_array_elements(b.lines) l where l ->> 'kind' = 'year') where id = cur.id; end if;
  perform fleet.plan_settle(p_org, v_today);
  return jsonb_build_object('billId', b.id, 'number', fleet.plan_bill_name(b.number), 'totalMinor', b.total_minor, 'dueOn', b.due_on, 'lines', b.lines);
end $$;
-- The first day of a month they weren't look only. Nothing when they were all of it.
create function fleet.plan_open_from(p_org uuid, p_month date) returns date language sql stable set search_path to '' as $$
  select case when s.id is null then p_month when s.to_on < fleet.plan_next_first(p_month) then s.to_on end
  from (select 1) q left join lateral (select x.* from fleet.company_standings x where x.organization_id = p_org and x.standing = 'look_only' and x.from_on <= p_month and (x.to_on is null or x.to_on > p_month) order by x.to_on desc nulls first limit 1) s on true
$$;
-- They pay by the month after all: what was added in that year, and is waiting now, is for the whole difference and not 10 of 12.
create function fleet.plan_add_monthly(p_org uuid, p_since date, p_by text) returns void language plpgsql set search_path to '' as $$
declare a fleet.bill_additions;
begin
  for a in select * from fleet.bill_additions x where x.organization_id = p_org and x.bill_id is null and x.dropped_on is null and x.months < 12 and x.from_on >= p_since order by x.created_at for update loop
    update fleet.bill_additions set dropped_on = fleet.plan_today() where id = a.id;
    insert into fleet.bill_additions (organization_id, plan_id, why, what, month, from_on, to_on, old_minor, new_minor, months, amount_minor, made_on, made_by, created_at)
    values (a.organization_id, a.plan_id, a.why, a.what, a.month, a.from_on, a.to_on, a.old_minor, a.new_minor, 12, case a.why when 'up' then fleet.plan_part(a.new_minor - a.old_minor, a.from_on) else a.new_minor - a.old_minor end, fleet.plan_today(), p_by, a.created_at);
  end loop;
end $$;
-- One step: the year's bill is cancelled, and each month of it that began is billed with its package in it.
create function fleet.plan_do_back_to_monthly(p_org uuid, p_data jsonb, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare y fleet.bills := fleet.plan_bill_of(p_org, p_data); m fleet.bills; b fleet.bills; cur fleet.company_plans; w fleet.company_plans; v_why text := fleet.plan_text(p_data, 'why', 'A reason', 200, true); v_today date := fleet.plan_today(); v_month date; v_from date; v_plan uuid; v_bills jsonb := '[]';
begin
  select * into cur from fleet.company_plans where organization_id = p_org and state = 'current' for update;
  if y.kind <> 'year' or cur.paid_by <> 'year' or cur.year_from <> y.period then perform fleet.plan_stop('state', 'They don''t pay for that year any more.'); end if;
  if y.cancelled_at is not null and exists (select 1 from fleet.bills x where x.organization_id = p_org and x.kind = 'year' and x.period = y.period and x.cancelled_at is null) then perform fleet.plan_stop('has', 'It was already made again. Use that one.'); end if;
  if y.cancelled_at is null then perform fleet.plan_bill_cancel(y, v_why, p_by); end if;
  update fleet.company_plans set paid_by = 'month', year_from = null, year_to = null, year_paid_minor = null, year_again = false, row_version = row_version + 1, stops_on = case when stops_on is not null then fleet.plan_next_first(v_today) - 1 end where id = cur.id;
  -- A smaller package that waited for the year to end starts on the next 1st.
  select * into w from fleet.company_plans where organization_id = p_org and state = 'waiting' and starts_on = cur.year_to + 1 and fleet.plan_is_line_level(level);
  if w.id is not null then
    update fleet.company_plans set starts_on = fleet.plan_next_first(v_today) where id = w.id;
    update fleet.company_feature_changes set due_on = fleet.plan_next_monday(fleet.plan_next_first(v_today) - 1) where plan_id = w.id and state = 'waiting';
  end if;
  v_month := y.period;
  while v_month <= v_today loop
    select * into m from fleet.bills x where x.organization_id = p_org and x.kind = 'month' and x.period = v_month and x.cancelled_at is null;
    if m.id is not null then perform fleet.plan_bill_cancel(m, v_why, p_by); end if;
    perform fleet.plan_add_monthly(p_org, y.period, p_by);
    v_from := coalesce(m.covers_from, fleet.plan_open_from(p_org, v_month));
    if v_from is not null then
      v_plan := fleet.plan_on_day(p_org, v_from);
      b := fleet.plan_bill_make(p_org, 'month', v_month, v_from, v_today, p_by, v_plan, case when fleet.plan_same_package(v_plan, fleet.plan_on_day(p_org, y.covers_from)) then y.terms else fleet.plan_agreed(v_plan) end, null);
      if b.id is not null then v_bills := v_bills || jsonb_build_object('number', fleet.plan_bill_name(b.number), 'period', b.period, 'totalMinor', b.total_minor); end if;
      update fleet.company_plans set bills_done = greatest(bills_done, v_month) where id = cur.id;
    end if;
    v_month := fleet.plan_next_first(v_month);
  end loop;
  perform fleet.plan_settle(p_org, v_today);
  return jsonb_build_object('billId', y.id, 'number', fleet.plan_bill_name(y.number), 'bills', v_bills, 'creditMinor', fleet.plan_credit(p_org));
end $$;

create function fleet.plan_do_payment_add(p_org uuid, p_data jsonb, p_user uuid, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare p fleet.payments; o fleet.payments; v_amount bigint := fleet.plan_minor(p_data, 'amountMinor', 'The amount'); v_on date := fleet.plan_day(p_data ->> 'receivedOn'); v_reference text := fleet.plan_text(p_data, 'reference', 'The reference', 60, true); v_today date := fleet.plan_today(); v_name text := (select g.name from public.organizations g where g.id = p_org);
begin
  if v_name is null or not exists (select 1 from fleet.company_plans c where c.organization_id = p_org) then perform fleet.plan_stop('gone', 'We couldn''t find that company.'); end if;
  if coalesce(v_amount, 0) <= 0 then perform fleet.plan_stop('needed', 'Type the amount.', '{"field": "amountMinor"}'); end if;
  if v_on is null or v_on > v_today or v_on < v_today - 366 then perform fleet.plan_stop('wrong', 'Pick the day it came in.', '{"field": "receivedOn"}'); end if;
  if coalesce(p_data ->> 'how', 'transfer') not in ('transfer', 'cash', 'cheque') then perform fleet.plan_stop('wrong', 'Pick how it was paid.', '{"field": "how"}'); end if;
  if v_reference !~ '[A-Za-z0-9]' then perform fleet.plan_stop('wrong', 'The reference isn''t right.', '{"field": "reference"}'); end if;
  select * into o from fleet.payments x where x.organization_id = p_org and x.cancelled_at is null and x.reference_key = upper(regexp_replace(v_reference, '[^A-Za-z0-9]', '', 'g'));
  if o.id is not null then
    perform fleet.plan_stop('used', 'That reference is already recorded: ' || fleet.plan_jmd(o.amount_minor) || ' on ' || to_char(o.received_on, 'FMDD FMMonth YYYY') || ', by ' || o.made_by || '.', jsonb_build_object('field', 'reference', 'paymentId', o.id));
  end if;
  insert into fleet.payments (organization_id, company_name, amount_minor, received_on, how, reference, made_by_id, made_by) values (p_org, v_name, v_amount, v_on, coalesce(p_data ->> 'how', 'transfer'), v_reference, p_user, p_by) returning * into p;
  perform fleet.plan_settle(p_org, v_today);
  return jsonb_build_object('paymentId', p.id, 'creditMinor', fleet.plan_credit(p_org),
    'uses', (select coalesce(jsonb_agg(jsonb_build_object('billId', b.id, 'number', fleet.plan_bill_name(b.number), 'minor', u.amount_minor, 'needMinor', fleet.plan_bill_need(b)) order by b.due_on, b.number), '[]') from fleet.payment_uses u join fleet.bills b on b.id = u.bill_id where u.payment_id = p.id and u.undone_on is null));
end $$;
create function fleet.plan_do_payment_cancel(p_org uuid, p_data jsonb, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare p fleet.payments; v_why text := fleet.plan_text(p_data, 'why', 'A reason', 200, true); v_today date := fleet.plan_today(); v_bills jsonb;
begin
  select * into p from fleet.payments x where x.id::text = p_data ->> 'paymentId' and x.organization_id = p_org for update;
  if p.id is null then perform fleet.plan_stop('gone', 'We couldn''t find that payment.'); end if;
  if p.cancelled_at is not null then perform fleet.plan_stop('state', 'That payment is already cancelled.'); end if;
  v_bills := (select coalesce(jsonb_agg(distinct u.bill_id), '[]') from fleet.payment_uses u where u.payment_id = p.id and u.undone_on is null);
  update fleet.payment_uses set undone_on = v_today, undone_why = 'payment' where payment_id = p.id and undone_on is null;
  update fleet.payments set cancelled_on = v_today, cancelled_at = now(), cancelled_by = p_by, cancelled_why = v_why where id = p.id;
  perform fleet.plan_settle(p_org, v_today);
  return jsonb_build_object('paymentId', p.id, 'creditMinor', fleet.plan_credit(p_org),
    'owed', (select coalesce(jsonb_agg(jsonb_build_object('billId', b.id, 'number', fleet.plan_bill_name(b.number), 'needMinor', fleet.plan_bill_need(b), 'until', fleet.plan_bill_until(b)) order by b.due_on, b.number), '[]') from fleet.bills b where v_bills ? b.id::text and fleet.plan_bill_need(b) > 0));
end $$;
create function fleet.plan_do_bill_time(p_org uuid, p_data jsonb, p_user uuid, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare b fleet.bills := fleet.plan_bill_of(p_org, p_data); v_why text := fleet.plan_text(p_data, 'why', 'A reason', 200, true); v_until date := fleet.plan_day(p_data ->> 'until'); v_after date;
begin
  if fleet.plan_bill_need(b) = 0 then perform fleet.plan_stop('state', 'That bill isn''t owed.'); end if;
  v_after := greatest(fleet.plan_today(), fleet.plan_bill_until(b));
  if v_until is null or v_until <= v_after or v_until > fleet.plan_today() + 366 then perform fleet.plan_stop('wrong', 'Pick a day after ' || to_char(v_after, 'FMDD FMMonth') || '.', '{"field": "until"}'); end if;
  insert into fleet.more_time (bill_id, until, why, made_by_id, made_by) values (b.id, v_until, v_why, p_user, p_by);
  return jsonb_build_object('billId', b.id, 'until', v_until);
end $$;

-- ── Open for sale ───────────────────────────────────────────────────────────────────────────────
create function fleet.plan_sale_missing() returns jsonb language sql stable set search_path to '' as $$
  select (select coalesce(jsonb_agg(jsonb_build_object('what', 'package', 'line', l.line, 'level', z.level, 'packageId', k.id, 'name', fleet.plan_line_name(l.line) || ' ' || initcap(z.level), 'why', case when k.id is null then 'gone' when k.state <> 'live' then 'draft' else 'price' end) order by l.n, z.n), '[]')
      from unnest(array['rideshare', 'rental']) with ordinality l (line, n) cross join unnest(array['starter', 'standard', 'complete']) with ordinality z (level, n)
      left join lateral (select p.id, p.state, v.price_minor from fleet.packages p join fleet.package_versions v on v.id = p.current_version_id where p.service_line = l.line and p.level = z.level and p.state in ('live', 'draft') order by p.state = 'live' desc limit 1) k on true
      where k.id is null or k.state <> 'live' or k.price_minor is null)
    || case when s.bank is null then '[{"what": "bank"}]'::jsonb else '[]' end || case when s.mode <> 'on' then '[{"what": "mode"}]'::jsonb else '[]' end
  from fleet.plan_settings s
$$;
create function fleet.plan_do_sale_details(p_data jsonb, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare v_bank jsonb; v_number text; v_days integer;
begin
  if p_data ? 'bank' then
    v_number := fleet.plan_text(p_data -> 'bank', 'number', 'The account number', 30, true);
    if v_number !~ '^[0-9][0-9 -]{3,}$' then perform fleet.plan_stop('wrong', 'The account number isn''t right.', '{"field": "number"}'); end if;
    v_bank := jsonb_build_object('bank', fleet.plan_text(p_data -> 'bank', 'bank', 'The bank', 60, true), 'branch', fleet.plan_text(p_data -> 'bank', 'branch', 'The branch', 60, true), 'name', fleet.plan_text(p_data -> 'bank', 'name', 'The name on the account', 80, true), 'number', v_number, 'type', fleet.plan_text(p_data -> 'bank', 'type', 'The kind of account', 30));
  end if;
  v_days := fleet.plan_whole_number(p_data, 'trialDays', 'The free days', 1, 90, null);
  if v_bank is null and v_days is null then perform fleet.plan_stop('needed', 'Nothing to save.'); end if;
  update fleet.plan_settings set bank = coalesce(v_bank, bank), trial_days = coalesce(v_days, trial_days), updated_at = now(), updated_by = p_by where mode is not null;
  return '{"saved": true}';
end $$;
-- A company on the staff package starts its free days on Standard. What it had above that goes on a Monday, once its older weeks are closed.
create function fleet.plan_start_free(p_org uuid, p_by text) returns void language plpgsql set search_path to '' as $$
declare cur fleet.company_plans; o public.organizations; t fleet.company_trials; v_terms jsonb; v_key text; v_row uuid; v_login uuid; v_today date := fleet.plan_today(); s fleet.plan_settings; v_plan uuid;
begin
  select * into s from fleet.plan_settings;
  select * into o from public.organizations where id = p_org;
  select * into cur from fleet.company_plans where organization_id = p_org and state = 'current' for update;
  if o.service_lines <@ array['rideshare', 'rental'] then v_terms := fleet.plan_terms_of(o.service_lines, 'standard'); end if;
  if cur.level <> 'staff' or v_terms is null then perform fleet.plan_stop('state', o.name || ' can''t start its free days.'); end if;
  perform fleet.plan_drop_move(p_org);
  -- Free days once for a company and once for a login. Without them they choose first, with the same 14 days.
  select * into t from fleet.company_trials where organization_id = p_org;
  if t.id is not null then
    update fleet.company_trials set ends_on = greatest(v_today - 1, started_on - 1), ended_on = null, picked_level = null, picked_paid_by = null, picked_terms = null, picked_why = null, picked_by = null, picked_at = null where id = t.id;
  else
    v_login := case when not exists (select 1 from fleet.company_trials x where x.owner_login = o.owner_id) then o.owner_id end;
    insert into fleet.company_trials (organization_id, owner_login, started_on, ends_on) values (p_org, v_login, v_today, v_today - 1 + case when v_login is null then 0 else s.trial_days end);
  end if;
  foreach v_key in array fleet.plan_minus(fleet.plan_have(p_org), fleet.plan_have(p_org, fleet.plan_terms_as_if(v_terms))) loop
    update fleet.company_plan_features set ended_at = now(), row_version = row_version + 1 where organization_id = p_org and feature_key = v_key and ended_at is null;
    insert into fleet.company_plan_features (organization_id, feature_key, kind, ends_on, why, made_by) values (p_org, v_key, 'free', fleet.plan_next_monday(v_today), 'From Fleet Ultra', p_by) returning id into v_row;
    perform fleet.plan_lose(p_org, 'free_ends', v_key, null, v_row, 'Packages opened for sale', p_by, fleet.plan_next_monday(v_today));
  end loop;
  v_plan := fleet.plan_next(cur.id, 'standard', 'Packages opened for sale', p_by);
  perform fleet.plan_add_agreed(v_plan, v_terms);
  perform fleet.plan_lose(p_org, 'package', null, v_plan, null, 'Packages opened for sale', p_by);
  update fleet.company_plans set keep_free = false where organization_id = p_org and state = 'current';
  insert into fleet.plan_commands (key, organization_id, action, data, why, made_by, result) values (gen_random_uuid(), p_org, 'happened', jsonb_build_object('kind', 'free_days', 'days', case when v_login is null then 0 else s.trial_days end), 'Packages opened for sale', p_by, '{}');
  perform fleet.plan_stand(p_org);
end $$;
-- Companies on the staff package, and whether they can start their free days.
create function fleet.plan_sale_companies() returns jsonb language sql stable set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'lines', o.service_lines, 'keepFree', c.keep_free, 'canStart', k.ok, 'moving', (select fleet.plan_name(w.id) from fleet.company_plans w where w.organization_id = o.id and w.state = 'waiting'), 'hadDays', exists (select 1 from fleet.company_trials t where t.organization_id = o.id or t.owner_login = o.owner_id)) order by o.name), '[]')
  from fleet.company_plans c join public.organizations o on o.id = c.organization_id cross join lateral (select cardinality(o.service_lines) > 0 and o.service_lines <@ array['rideshare', 'rental'] as ok) k
  where c.state = 'current' and c.level = 'staff'
$$;
create function fleet.plan_do_selling(p_data jsonb, p_by text) returns jsonb language plpgsql set search_path to '' as $$
declare v_on boolean := (p_data ->> 'on')::boolean; v_missing jsonb; v_there jsonb := fleet.plan_sale_companies(); r record; v_started integer := 0;
begin
  if v_on is null then perform fleet.plan_stop('wrong', 'Pick on or off.'); end if;
  if not v_on then
    update fleet.plan_settings set selling = false, updated_at = now(), updated_by = p_by where mode is not null;
    return '{"selling": false}';
  end if;
  v_missing := fleet.plan_sale_missing();
  if v_missing <> '[]' then perform fleet.plan_stop('state', 'Some things are missing before packages can be sold.', jsonb_build_object('missing', v_missing)); end if;
  if jsonb_typeof(p_data -> 'companies') is distinct from 'array' then perform fleet.plan_stop('needed', 'Look at the companies first.'); end if;
  if exists (select 1 from jsonb_array_elements(v_there) t where not exists (select 1 from jsonb_array_elements(p_data -> 'companies') c where c ->> 'id' = t ->> 'id')) then perform fleet.plan_stop('changed', 'The list of companies changed. Look at it again.'); end if;
  update fleet.plan_settings set selling = true, sold_on = coalesce(sold_on, fleet.plan_today()), updated_at = now(), updated_by = p_by where mode is not null;
  for r in select (t ->> 'id')::uuid as id, t ->> 'name' as name, (t ->> 'canStart')::boolean as can, coalesce((c ->> 'start')::boolean, false) as start from jsonb_array_elements(v_there) t join jsonb_array_elements(p_data -> 'companies') c on c ->> 'id' = t ->> 'id' loop
    if r.start and not r.can then perform fleet.plan_stop('state', r.name || ' has a service with no packages yet, so it stays free.'); end if;
    update fleet.company_plans set keep_free = not r.start where organization_id = r.id and state = 'current' and keep_free = r.start;
    if r.start then perform fleet.plan_start_free(r.id, p_by); v_started := v_started + 1; end if;
  end loop;
  return jsonb_build_object('selling', true, 'started', v_started);
end $$;

-- ── The door for changes ────────────────────────────────────────────────────────────────────────
create or replace function public.svc_plan_command(p_key uuid, p_user uuid, p_by text, p_action text, p_org uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v jsonb; old fleet.plan_commands; r fleet.plan_requests; cur fleet.company_plans; v_was uuid; v_was_minor bigint; v_today date := fleet.plan_today(); v_from date; v_bills integer; v_preview boolean := coalesce((p_data ->> 'preview')::boolean, false); v_level text;
begin
  if p_key is null then perform fleet.plan_stop('wrong', 'Something is missing. Try again.'); end if;
  perform pg_advisory_xact_lock(hashtext('fleet-plans'));
  select * into old from fleet.plan_commands where key = p_key;
  if old.key is not null then
    if old.action <> p_action or (p_org is not null and old.organization_id is distinct from p_org) then perform fleet.plan_stop('wrong', 'Something went wrong. Refresh and try again.'); end if;
    return old.result || '{"again": true}';
  end if;
  begin
    if p_org is not null then
      -- What is due is billed before anything changes. After that, a rise in the month is written down for the next bill.
      perform fleet.plan_bill_round(p_org, v_today);
      if fleet.plan_month_done(p_org) then v_was := fleet.plan_paying(p_org, v_today); v_was_minor := fleet.plan_package_minor(p_org, v_was); end if;
      select * into cur from fleet.company_plans where organization_id = p_org and state = 'current';
    end if;
    if p_action = 'custom_save' or (p_action = 'package_save' and exists (select 1 from fleet.packages k where k.id::text = p_data ->> 'packageId' and k.level = 'custom')) then v := fleet.plan_do_custom_save(p_data, p_by);
    elsif p_action = 'package_save' then v := fleet.plan_do_package_save(p_data, p_by);
    elsif p_action in ('package_live', 'package_retire', 'package_delete') then v := fleet.plan_do_package_state(p_action, p_data, p_by);
    elsif p_action in ('feature_price', 'feature_pause', 'feature_resume', 'feature_take_away', 'feature_bring_back') then v := fleet.plan_do_feature(p_action, p_data, p_by);
    elsif p_action = 'company_more_time' then v := case when p_data ? 'billId' then fleet.plan_do_bill_time(p_org, p_data, p_user, p_by) else fleet.plan_do_more_time(p_org, p_data, p_user, p_by) end;
    elsif p_action = 'bill_cancel' then v := fleet.plan_do_bill_cancel(p_org, p_data, p_by);
    elsif p_action = 'bill_again' then v := fleet.plan_do_bill_again(p_org, p_data, p_by);
    elsif p_action = 'back_to_monthly' then v := fleet.plan_do_back_to_monthly(p_org, p_data, p_by);
    elsif p_action = 'payment_add' then v := fleet.plan_do_payment_add(p_org, p_data, p_user, p_by);
    elsif p_action = 'payment_cancel' then v := fleet.plan_do_payment_cancel(p_org, p_data, p_by);
    elsif p_action = 'bills_make' then -- the whole nightly run, now: a second one changes nothing
      select -s.bill_number into v_bills from fleet.plan_settings s;
      v := fleet.plan_hourly();
      v := jsonb_build_object('made', v_bills + (select s.bill_number from fleet.plan_settings s), 'failed', jsonb_array_length(v -> 'failed'));
    elsif p_action = 'sale_details' then v := fleet.plan_do_sale_details(p_data, p_by);
    elsif p_action = 'selling' then v := fleet.plan_do_selling(p_data, p_by);
    elsif p_action = 'company_package' then
      v_level := coalesce(p_data ->> 'level', (select k.level from fleet.packages k where k.id::text = p_data ->> 'packageId'));
      select k.starts_on into v_from from fleet.packages k where k.id::text = p_data ->> 'packageId';
      if v_level in ('custom', 'staff') and cur.year_paid_minor > 0 and cur.year_to >= greatest(v_today, v_from) then
        perform fleet.plan_stop('state', 'They pay for a year, to ' || to_char(cur.year_to, 'FMDD FMMonth YYYY') || '. Use Back to monthly on its bill first.');
      end if;
      if fleet.plan_is_line_level(v_level) and (select c.level <> 'staff' and ((fleet.plan_trial(p_org)).id is not null or c.stops_on < fleet.plan_today()) from fleet.company_plans c where c.organization_id = p_org and c.state = 'current') then
        v := fleet.plan_do_pick_for(p_org, p_data || jsonb_build_object('level', v_level), p_by);
      else
        v := fleet.plan_do_company(p_org, p_action, p_data, p_by);
        -- Their own package, or the staff one, goes before what was picked.
        update fleet.company_trials set picked_level = null, picked_paid_by = null, picked_terms = null, picked_why = null, picked_by = null, picked_at = null where organization_id = p_org and ended_on is null and picked_level is not null;
      end if;
    elsif p_action like 'company\_%' then
      v := fleet.plan_do_company(p_org, p_action, p_data, p_by);
      if p_action like 'company\_line\_%' then
        perform fleet.plan_pick_lines(p_org);
        -- In the free days with a pick, what it will come to is what they picked.
        v := v || coalesce((select jsonb_build_object('then', fleet.plan_total_of(p_org, t.picked_terms)) from fleet.company_trials t where t.organization_id = p_org and t.ended_on is null and t.picked_level is not null), '{}');
      end if;
    elsif p_action in ('choose', 'line_add', 'line_remove', 'stop', 'keep') then
      if p_action in ('line_add', 'line_remove') and fleet.plan_stand_full(p_org, v_today) ->> 'why' = 'late' then perform fleet.plan_stop('look_only', 'Pay the late bill first.'); end if;
      v := fleet.plan_do_owner(p_org, p_action, p_data, p_by);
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
      perform fleet.plan_stand_all(); -- back to watching ends look only for everybody at once
      v := jsonb_build_object('mode', p_data ->> 'mode');
    else perform fleet.plan_stop('wrong', 'That isn''t known.'); end if;
    if p_org is not null then
      if v_was is not null and p_action in ('choose', 'line_add', 'line_remove', 'company_package', 'company_line_add', 'company_line_remove', 'company_cancel') then
        perform fleet.plan_add_rise(p_org, v_was, v_was_minor, (select (b ->> 'minor')::bigint from jsonb_array_elements(case when jsonb_typeof(v -> 'bills') = 'array' then v -> 'bills' else '[]' end) b where b ->> 'kind' = 'add'), p_by);
      end if;
      perform fleet.plan_bill_round(p_org, v_today);
      perform fleet.plan_stand(p_org);
    end if;
    if v_preview then raise exception 'PLAN:undo'; end if;
  exception when others then
    if sqlerrm = 'PLAN:undo' then return v; end if;
    raise;
  end;
  insert into fleet.plan_commands (key, organization_id, action, data, why, made_by_id, made_by, result)
  values (p_key, coalesce(p_org, r.organization_id, (v ->> 'organizationId')::uuid), p_action, p_data - 'stamp' - 'phone' - 'contactName' - 'bank' - 'companies', -- whom to call stays on the request only
    p_data ->> 'why', p_user, p_by, v);
  return v;
end $$;

-- ── What the screens read ───────────────────────────────────────────────────────────────────────
-- The next bill: its day, and what it comes to for the vehicles there now.
create function fleet.plan_next_bill(p_org uuid) returns jsonb language plpgsql stable set search_path to '' as $$
declare c fleet.company_plans; v_day date := fleet.plan_next_first(fleet.plan_today()); v_wait bigint := fleet.plan_lines_sum(fleet.plan_waiting_lines(p_org)); v_plan uuid; v_year boolean; v_paid bigint; v_minor bigint;
begin
  select * into c from fleet.company_plans where organization_id = p_org and state = 'current';
  if c.bills_from is null or (select s.sold_on from fleet.plan_settings s) is null then return null; end if;
  if c.stops_on is not null and c.stops_on < v_day then return case when v_wait > 0 and c.stops_on >= fleet.plan_today() then jsonb_build_object('on', c.stops_on, 'kind', 'last', 'minor', v_wait) end; end if;
  for i in 1..13 loop -- in a paid year there may be nothing until it ends
    v_plan := fleet.plan_on_day(p_org, v_day);
    v_year := (c.paid_by = 'year' and c.year_from = v_day) or (c.year_again and c.year_to + 1 = v_day);
    v_paid := case when c.paid_by = 'year' and c.year_from < v_day and c.year_to >= v_day then c.year_paid_minor end;
    v_minor := v_wait + coalesce(fleet.plan_lines_sum(fleet.plan_bill_lines(p_org, fleet.plan_agreed(v_plan), null, v_day, case when v_year then 'year' else 'month' end, v_paid)), 0);
    if v_minor > 0 then return jsonb_build_object('on', v_day, 'kind', case when v_year then 'year' else 'month' end, 'minor', v_minor); end if;
    v_day := fleet.plan_next_first(v_day);
    exit when c.stops_on < v_day;
  end loop;
  return null;
end $$;
-- What is owed, in short. The oldest one still owed is the one to show.
create function fleet.plan_bills_of(p_org uuid) returns jsonb language sql stable set search_path to '' as $$
  with owed as (select b.*, fleet.plan_bill_need(b) as need, fleet.plan_bill_state(b, fleet.plan_today()) as state, fleet.plan_bill_until(b) as until from fleet.bills b where b.organization_id = p_org and b.cancelled_at is null and fleet.plan_bill_need(b) > 0)
  select jsonb_build_object('any', exists (select 1 from fleet.bills b where b.organization_id = p_org), 'count', count(*), 'needMinor', coalesce(sum(o.need), 0), 'late', count(*) filter (where o.state = 'late'), 'lateMinor', coalesce(sum(o.need) filter (where o.state = 'late'), 0),
    'lateUntil', min(o.until) filter (where o.state = 'late'), -- the first day of them that makes the company look only
    'creditMinor', fleet.plan_credit(p_org), 'waitingMinor', fleet.plan_lines_sum(fleet.plan_waiting_lines(p_org)), 'next', fleet.plan_next_bill(p_org),
    'oldest', (select jsonb_build_object('id', o.id, 'number', fleet.plan_bill_name(o.number), 'needMinor', o.need, 'dueOn', o.due_on, 'until', o.until, 'state', o.state,
      'notice', (select n.kind from fleet.bill_notices n where n.bill_id = o.id order by array_position(array['bill_week', 'bill_due', 'bill_late'], n.kind) desc limit 1)) from owed o order by o.due_on, o.number limit 1))
  from owed o
$$;
create or replace function fleet.plan_paid_of(p_org uuid) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object('standing', fleet.plan_standing_of(p_org), 'trial', fleet.plan_trial_of(p_org), 'paidBy', c.paid_by, 'yearFrom', c.year_from, 'yearTo', c.year_to, 'yearAgain', c.year_again, 'stopsOn', c.stops_on,
    'total', fleet.plan_total(p_org, fleet.plan_paying(p_org, fleet.plan_today())), 'priceStartsOn', (select w.starts_on from fleet.company_plans w where w.organization_id = p_org and w.state = 'waiting' and fleet.plan_is_line_level(w.level)),
    'bills', fleet.plan_bills_of(p_org), 'yearEnds', fleet.plan_year_ends(p_org))
  from fleet.company_plans c where c.organization_id = p_org and c.state = 'current'
$$;
create or replace function fleet.plan_read_company(p_org uuid, p_data jsonb) returns jsonb language sql set search_path to '' as $$
  select fleet.plan_company_facts(p_org, p_data) || fleet.plan_paid_of(p_org) || jsonb_build_object('moreTime', (select coalesce(jsonb_agg(jsonb_build_object('until', m.until, 'why', m.why, 'by', m.made_by, 'at', m.created_at, 'bill', fleet.plan_bill_name(b.number)) order by m.created_at desc), '[]')
    from fleet.more_time m left join fleet.company_trials t on t.id = m.trial_id left join fleet.bills b on b.id = m.bill_id where p_org in (t.organization_id, b.organization_id)))
$$;

create function fleet.plan_bill_row(b fleet.bills) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object('id', b.id, 'number', fleet.plan_bill_name(b.number), 'kind', b.kind, 'period', b.period, 'from', b.covers_from, 'to', b.covers_to, 'package', b.package, 'sumMinor', b.sum_minor, 'taxMinor', b.tax_minor, 'totalMinor', b.total_minor,
    'paidMinor', b.total_minor - case when b.cancelled_at is null then fleet.plan_bill_need(b) else b.total_minor end, 'needMinor', fleet.plan_bill_need(b), 'madeOn', b.made_on, 'dueOn', b.due_on, 'until', fleet.plan_bill_until(b), 'state', fleet.plan_bill_state(b, fleet.plan_today()))
$$;
create function fleet.plan_page(p_data jsonb) returns integer language sql immutable set search_path to '' as $$ select greatest(coalesce((p_data ->> 'from')::integer, 0), 0) $$;
-- The owner's own: every bill, or one of them with its lines and what was paid on it. Nothing about who at Roam did what.
create function fleet.plan_read_my_bills(p_org uuid, p_data jsonb) returns jsonb language plpgsql set search_path to '' as $$
declare b fleet.bills; v jsonb := jsonb_build_object('creditMinor', fleet.plan_credit(p_org), 'bank', (select s.bank from fleet.plan_settings s), 'company', (select o.name from public.organizations o where o.id = p_org));
begin
  if p_data ? 'billId' then
    b := fleet.plan_bill_of(p_org, p_data);
    return v || jsonb_build_object('bill', fleet.plan_bill_row(b) || jsonb_build_object('lines', b.lines, 'payments', (select coalesce(jsonb_agg(jsonb_build_object('receivedOn', p.received_on, 'reference', p.reference, 'minor', u.amount_minor) order by p.received_on), '[]') from fleet.payment_uses u join fleet.payments p on p.id = u.payment_id where u.bill_id = b.id and u.undone_on is null)));
  end if;
  return v || jsonb_build_object('count', (select count(*) from fleet.bills x where x.organization_id = p_org), 'next', fleet.plan_next_bill(p_org),
    'bills', (select coalesce(jsonb_agg(fleet.plan_bill_row(x) order by x.number desc), '[]') from (select * from fleet.bills y where y.organization_id = p_org order by y.number desc offset fleet.plan_page(p_data) limit 50) x));
end $$;
-- Roam's: everybody's bills, or one with its payments and its history.
create function fleet.plan_read_bills(p_org uuid, p_data jsonb) returns jsonb language plpgsql set search_path to '' as $$
declare b fleet.bills; cur fleet.company_plans; v_today date := fleet.plan_today(); v_month date := fleet.plan_month(fleet.plan_today()); v_q text := lower(btrim(coalesce(p_data ->> 'q', ''))); v_state text := p_data ->> 'state';
begin
  if p_data ? 'billId' then
    select * into b from fleet.bills x where x.id::text = p_data ->> 'billId';
    if b.id is null then return null; end if;
    select * into cur from fleet.company_plans where organization_id = b.organization_id and state = 'current';
    return jsonb_build_object('bill', fleet.plan_bill_row(b) || jsonb_build_object('organizationId', b.organization_id, 'company', coalesce((select o.name from public.organizations o where o.id = b.organization_id), b.company_name), 'lines', b.lines, 'cancelledWhy', b.cancelled_why,
        'again', (select jsonb_build_object('id', x.id, 'number', fleet.plan_bill_name(x.number)) from fleet.bills x where b.cancelled_at is not null and x.organization_id = b.organization_id and x.kind = b.kind and x.period = b.period and x.cancelled_at is null),
        'canMonthly', b.kind = 'year' and cur.paid_by = 'year' and cur.year_from = b.period and (b.cancelled_at is null or not exists (select 1 from fleet.bills x where x.organization_id = b.organization_id and x.kind = 'year' and x.period = b.period and x.cancelled_at is null)),
        'canAgain', b.cancelled_at is not null and b.organization_id is not null and (b.kind <> 'year' or (cur.paid_by = 'year' and cur.year_from = b.period)) and not exists (select 1 from fleet.bills x where x.organization_id = b.organization_id and x.kind = b.kind and x.period = b.period and x.cancelled_at is null),
        'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'receivedOn', p.received_on, 'reference', p.reference, 'how', p.how, 'minor', u.amount_minor, 'ofMinor', p.amount_minor, 'by', p.made_by) order by p.received_on, u.created_at), '[]') from fleet.payment_uses u join fleet.payments p on p.id = u.payment_id where u.bill_id = b.id and u.undone_on is null),
        'history', (select coalesce(jsonb_agg(jsonb_build_object('at', h.at, 'what', h.what, 'minor', h.minor, 'reference', h.reference, 'until', h.until, 'by', h.by, 'why', h.why) order by h.at desc, h.n desc), '[]') from (
          select b.made_at as at, 0 as n, 'made' as what, b.total_minor as minor, null::text as reference, null::date as until, b.made_by as by, null::text as why
          union all select u.created_at, 1, 'paid', u.amount_minor, p.reference, null, p.made_by, null from fleet.payment_uses u join fleet.payments p on p.id = u.payment_id where u.bill_id = b.id
          union all select p.cancelled_at, 2, 'payment_cancelled', u.amount_minor, p.reference, null, p.cancelled_by, p.cancelled_why from fleet.payment_uses u join fleet.payments p on p.id = u.payment_id where u.bill_id = b.id and u.undone_why = 'payment'
          union all select m.created_at, 3, 'more_time', null, null, m.until, m.made_by, m.why from fleet.more_time m where m.bill_id = b.id
          union all select n.created_at, 4, n.kind, null, null, null, 'Roam schedule', null from fleet.bill_notices n where n.bill_id = b.id
          union all select b.cancelled_at, 5, 'cancelled', null, null, null, b.cancelled_by, b.cancelled_why where b.cancelled_at is not null) h)),
      'money', fleet.plan_money_of(b.organization_id), 'bank', (select s.bank from fleet.plan_settings s));
  end if;
  if p_data ? 'organizationId' then return fleet.plan_money_of((p_data ->> 'organizationId')::uuid); end if;
  return (with there as (select x.*, fleet.plan_bill_state(x, v_today) as state, coalesce(o.name, x.company_name) as company from fleet.bills x left join public.organizations o on o.id = x.organization_id),
    found as (select t.* from there t where (v_state is null or t.state = v_state) and (v_q = '' or position(v_q in lower(t.company)) > 0 or position(v_q in lower(fleet.plan_bill_name(t.number))) > 0)),
    page as (select f.* from found f order by case when v_state in ('late', 'waiting') then f.due_on end, f.number desc offset fleet.plan_page(p_data) limit 50)
    select jsonb_build_object('month', v_month, 'billedMinor', (select coalesce(sum(t.total_minor), 0) from there t where t.cancelled_at is null and t.made_on >= v_month),
      'receivedMinor', (select coalesce(sum(p.amount_minor), 0) from fleet.payments p where p.cancelled_at is null and p.received_on >= v_month),
      'lateMinor', (select coalesce(sum(fleet.plan_bill_need(x)), 0) from fleet.bills x where fleet.plan_bill_state(x, v_today) = 'late'),
      'counts', (select jsonb_object_agg(s, (select count(*) from there t where t.state = s)) from unnest(array['waiting', 'late', 'paid', 'cancelled']) s),
      'count', (select count(*) from found), 'started', (select s.sold_on is not null from fleet.plan_settings s),
      'bills', (select coalesce(jsonb_agg(fleet.plan_bill_row(x) || jsonb_build_object('organizationId', x.organization_id, 'company', p.company) order by p.n), '[]') from (select g.id, g.company, row_number() over (order by case when v_state in ('late', 'waiting') then g.due_on end, g.number desc) as n from page g) p join fleet.bills x on x.id = p.id)));
end $$;
-- One company's money with Roam: what it owes, its credit, and every payment.
create function fleet.plan_money_of(p_org uuid) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object('organizationId', o.id, 'company', o.name, 'creditMinor', fleet.plan_credit(o.id),
    'owed', (select coalesce(jsonb_agg(fleet.plan_bill_row(b) order by b.due_on, b.number), '[]') from fleet.bills b where b.organization_id = o.id and b.cancelled_at is null and fleet.plan_bill_need(b) > 0),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'minor', p.amount_minor, 'receivedOn', p.received_on, 'how', p.how, 'reference', p.reference, 'by', p.made_by, 'cancelledBy', p.cancelled_by, 'cancelledWhy', p.cancelled_why,
      'freeMinor', case when p.cancelled_at is null then p.amount_minor - coalesce((select sum(u.amount_minor) from fleet.payment_uses u where u.payment_id = p.id and u.undone_on is null), 0) else 0 end,
      'bills', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'number', fleet.plan_bill_name(b.number), 'minor', u.amount_minor) order by b.number), '[]') from fleet.payment_uses u join fleet.bills b on b.id = u.bill_id where u.payment_id = p.id and u.undone_on is null)) order by p.made_at desc), '[]')
      from (select * from fleet.payments x where x.organization_id = o.id order by x.made_at desc limit 50) p))
  from public.organizations o where o.id = p_org
$$;
create function fleet.plan_read_sale(p_org uuid, p_data jsonb) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object('selling', s.selling, 'soldOn', s.sold_on, 'mode', s.mode, 'trialDays', s.trial_days, 'bank', s.bank, 'missing', fleet.plan_sale_missing(), 'companies', fleet.plan_sale_companies(),
    'paying', (select count(*) from fleet.company_plans c where c.state = 'current' and c.bills_from is not null), 'inTrial', (select count(*) from fleet.company_trials t where t.ended_on is null and t.organization_id is not null))
  from fleet.plan_settings s
$$;
create or replace function public.svc_plan_read(p_what text, p_org uuid, p_data jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare v jsonb;
begin
  if p_what not in ('packages', 'sums', 'features', 'companies', 'company', 'requests', 'mine', 'choices', 'my_bills', 'bills', 'sale') then raise exception 'PLAN:wrong' using detail = 'That isn''t known.'; end if;
  execute format('select fleet.%I($1, $2)', 'plan_read_' || p_what) into v using p_org, coalesce(p_data, '{}'::jsonb);
  return v;
end $$;

-- ── Only the server ─────────────────────────────────────────────────────────────────────────────
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as f, p.prokind from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'fleet' and p.proname like 'plan\_%' and p.proname <> 'plan_door') or (n.nspname = 'public' and p.proname like 'svc\_plan\_%') loop
    execute format('revoke all on %s %s from public, anon, authenticated', case r.prokind when 'p' then 'procedure' else 'function' end, r.f);
    execute format('grant execute on %s %s to service_role', case r.prokind when 'p' then 'procedure' else 'function' end, r.f);
  end loop;
end $$;
-- The same lock, written out so the repository check can read it.
revoke all on function public.svc_plan_command(uuid, uuid, text, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.svc_plan_read(text, uuid, jsonb) from public, anon, authenticated;

notify pgrst, 'reload schema';
