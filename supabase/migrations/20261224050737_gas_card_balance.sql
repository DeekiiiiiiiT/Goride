-- One gas-card balance for every screen (docs/plans/fleet-gas-card-daily.md §4, §9).
-- balance = opening + JAA payments shared to the fleet - approved fills - Roam's monthly card fee.
-- Fuel Cards, Fleet Admin, week recon and the balance sheet all read fleet.gas_card_account.
-- Company data (openings, payments, fees) is never in this file: the repo is public.

-- 1. Tables. Only the server (service_role) touches them --------------------------------------------
-- What a fleet had when counting starts. No row = the fleet starts at 0 the day its first Roam card came in.
create table fleet.gas_card_opening (
  organization_id text primary key,
  opened_on date not null check (extract(day from opened_on) = 1),
  amount numeric(14, 2) not null,
  note text not null default '',
  created_by text not null,
  created_at timestamptz not null default now()
);

-- Money JAA received. One row per JAA receipt.
create table fleet.gas_card_payment (
  company_code text not null check (company_code ~ '^[0-9]{1,20}$'),
  receipt text not null check (receipt ~ '^[A-Z0-9][A-Z0-9-]{0,39}$'),
  paid_on date not null,
  amount numeric(14, 2) not null check (amount > 0),
  -- JAA cancelled it: it comes off every balance.
  cancelled_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (company_code, receipt)
);

-- Whose money a payment is. The shares of one payment add up to it (checked at commit).
create table fleet.gas_card_payment_share (
  company_code text not null,
  receipt text not null,
  organization_id text not null,
  amount numeric(14, 2) not null check (amount > 0),
  -- The top-up saved from Bank & Cards for the same money, if there is one.
  topup_id text unique,
  shared_by text not null,
  shared_at timestamptz not null default now(),
  primary key (company_code, receipt, organization_id),
  foreign key (company_code, receipt) references fleet.gas_card_payment on delete cascade
);
create index gas_card_payment_share_org_idx on fleet.gas_card_payment_share (organization_id);

-- Roam's own fee per card a month, from a month on. Earlier months keep the fee they had.
create table fleet.gas_card_fee (
  company_code text not null check (company_code ~ '^[0-9]{1,20}$'),
  from_month date not null check (extract(day from from_month) = 1),
  amount numeric(12, 2) not null check (amount >= 0),
  saved_by text not null,
  saved_at timestamptz not null default now(),
  primary key (company_code, from_month)
);

-- Which fleet had a card, and when.
create table fleet.gas_card_holder (
  id bigint generated always as identity primary key,
  card_code text not null check (card_code ~ '^[A-Z0-9]{1,40}$'),
  organization_id text not null,
  from_at timestamptz not null,
  to_at timestamptz check (to_at is null or to_at >= from_at)
);
create unique index gas_card_holder_now_idx on fleet.gas_card_holder (card_code) where to_at is null;
create index gas_card_holder_card_idx on fleet.gas_card_holder (card_code, from_at);
create index gas_card_holder_org_idx on fleet.gas_card_holder (organization_id);

-- One update from JAA with the saved login (the next migration does the work).
create table fleet.jaa_auto_run (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  -- 'schedule' or the staff member who pressed Update now.
  started_by text not null,
  outcome text not null default 'running' check (outcome in ('running', 'done', 'failed')),
  reason text,
  from_date date not null,
  to_date date not null,
  company_code text,
  -- What JAA says is on the account (credit is above 0) and its low-money line.
  jaa_balance numeric(14, 2),
  jaa_warn_at numeric(14, 2),
  result jsonb not null default '{}'::jsonb,
  check ((outcome = 'running') = (finished_at is null))
);
create unique index jaa_auto_run_one_running on fleet.jaa_auto_run ((true)) where outcome = 'running';
create index jaa_auto_run_started_idx on fleet.jaa_auto_run (started_at desc);

-- JAA's spending limits per card, from the last good update. A limit of 0 is not set.
create table fleet.gas_card_limit (
  card_code text primary key,
  active boolean not null,
  total_limit numeric(14, 2) not null,
  total_left numeric(14, 2) not null,
  total_every text not null default '',
  fuel_limit numeric(14, 2) not null,
  fuel_left numeric(14, 2) not null,
  fuel_every text not null default '',
  seen_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['gas_card_opening', 'gas_card_payment', 'gas_card_payment_share', 'gas_card_fee', 'gas_card_holder', 'jaa_auto_run', 'gas_card_limit'] loop
    execute format('alter table fleet.%I enable row level security', t);
    execute format('revoke all on fleet.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on fleet.%I to service_role', t);
  end loop;
end $$;

-- 2. Shares add up to their payment -----------------------------------------------------------------
create function fleet.gas_card_shares_add_up()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_code text := coalesce(new.company_code, old.company_code);
  v_receipt text := coalesce(new.receipt, old.receipt);
  v_paid numeric;
  v_shared numeric;
begin
  select amount into v_paid from fleet.gas_card_payment where company_code = v_code and receipt = v_receipt;
  if not found then return null; end if;
  select sum(amount) into v_shared from fleet.gas_card_payment_share where company_code = v_code and receipt = v_receipt;
  if v_shared is not null and v_shared <> v_paid then
    raise exception 'The shares of payment % add up to %, not %', v_receipt, v_shared, v_paid using errcode = 'P0422';
  end if;
  return null;
end $$;
create constraint trigger gas_card_shares_add_up after insert or update or delete on fleet.gas_card_payment_share
  deferrable initially deferred for each row execute function fleet.gas_card_shares_add_up();
create constraint trigger gas_card_payment_adds_up after update of amount on fleet.gas_card_payment
  deferrable initially deferred for each row execute function fleet.gas_card_shares_add_up();

-- 3. Card holders follow the card list --------------------------------------------------------------
create function fleet.gas_card_code(p_raw text)
returns text language sql immutable set search_path = '' as $$
  select upper(regexp_replace(coalesce(p_raw, ''), '[^A-Za-z0-9]', '', 'g'))
$$;

create function fleet.tg_gas_card_holder()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_old text; v_old_org text;
  v_new text; v_new_org text;
begin
  -- A card that is off or has no fleet is held by nobody.
  if tg_op <> 'INSERT' and lower(coalesce(old.payload_json ->> 'status', 'active')) <> 'inactive' then
    v_old := nullif(fleet.gas_card_code(old.payload_json ->> 'cardNumber'), ''); v_old_org := nullif(old.organization_id, '');
  end if;
  if tg_op <> 'DELETE' and lower(coalesce(new.payload_json ->> 'status', 'active')) <> 'inactive' then
    v_new := nullif(fleet.gas_card_code(new.payload_json ->> 'cardNumber'), ''); v_new_org := nullif(new.organization_id, '');
  end if;
  if v_old is not distinct from v_new and v_old_org is not distinct from v_new_org then return null; end if;
  if v_old is not null and v_old_org is not null then
    update fleet.gas_card_holder set to_at = greatest(now(), from_at)
    where card_code = v_old and organization_id = v_old_org and to_at is null
      -- The same card saved twice: the fleet still has it while the other record is on.
      and not exists (select 1 from fleet.fuel_cards c where c.organization_id = v_old_org
        and fleet.gas_card_code(c.payload_json ->> 'cardNumber') = v_old and lower(coalesce(c.payload_json ->> 'status', 'active')) <> 'inactive');
  end if;
  if v_new is not null and v_new_org is not null then
    update fleet.gas_card_holder set to_at = greatest(now(), from_at)
    where card_code = v_new and organization_id <> v_new_org and to_at is null;
    insert into fleet.gas_card_holder (card_code, organization_id, from_at) values (v_new, v_new_org, now())
    on conflict (card_code) where to_at is null do nothing;
  end if;
  return null;
end $$;
create trigger gas_card_holder_follow after insert or update or delete on fleet.fuel_cards
  for each row execute function fleet.tg_gas_card_holder();

-- Cards already here: held since they were added, or since their first fill if that is earlier.
insert into fleet.gas_card_holder (card_code, organization_id, from_at)
select distinct on (code) code, organization_id, from_at from (
  select fleet.gas_card_code(c.payload_json ->> 'cardNumber') as code, c.organization_id,
    least(c.created_at, (
      select (min(f.date)::timestamp at time zone 'America/Jamaica') from fleet.fuel_entries f
      where f.organization_id = c.organization_id
        and fleet.gas_card_code(f.payload_json -> 'metadata' ->> 'jaaCardCode') = fleet.gas_card_code(c.payload_json ->> 'cardNumber')
    )) as from_at
  from fleet.fuel_cards c
  where nullif(c.organization_id, '') is not null
    and lower(coalesce(c.payload_json ->> 'status', 'active')) <> 'inactive'
) x where code ~ '^[A-Z0-9]{1,40}$'
order by code, from_at;

-- The fleet that had a card at a moment. A card that only ever had one fleet is theirs on any day.
-- null = can't tell; the import holds the line for staff.
create function public.gas_card_holder_at(p_cards jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('n', x.n, 'organizationId', coalesce((
    select h.organization_id from fleet.gas_card_holder h
    where h.card_code = fleet.gas_card_code(x.card) and x.at >= h.from_at and (h.to_at is null or x.at < h.to_at)
    order by h.from_at desc limit 1), (
    select min(h.organization_id) from fleet.gas_card_holder h
    where h.card_code = fleet.gas_card_code(x.card) having count(distinct h.organization_id) = 1))) order by x.n), '[]'::jsonb)
  from jsonb_to_recordset(p_cards) as x(n int, card text, at timestamptz)
$$;

-- 4. Roam's card fee --------------------------------------------------------------------------------
create function fleet.gas_card_fee_in(p_code text, p_month date)
returns numeric language sql stable set search_path = '' as $$
  select coalesce((select amount from fleet.gas_card_fee where company_code = p_code and from_month <= p_month
                   order by from_month desc limit 1), 0)
$$;

-- Fees saved before now apply from this month. (An unset fee was always shown as J$0.)
insert into fleet.gas_card_fee (company_code, from_month, amount, saved_by)
select code, date_trunc('month', fleet.jaa_today())::date, card_fee_to_fleet, 'moved from the program'
from places.gas_card_program where card_fee_to_fleet is not null and mode = 'roam_managed';

-- Dominion's program sheet also sets the fee: it counts from the month it is saved. A save that leaves the fee alone
-- changes nothing, so it can't undo a fee that was planned ahead.
create function fleet.tg_gas_card_program_fee()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_month date := date_trunc('month', fleet.jaa_today())::date;
begin
  if new.mode = 'roam_managed' and new.card_fee_to_fleet is not null
     and (tg_op = 'INSERT' or (new.card_fee_to_fleet, new.mode) is distinct from (old.card_fee_to_fleet, old.mode))
     and new.card_fee_to_fleet <> fleet.gas_card_fee_in(new.code, v_month) then
    insert into fleet.gas_card_fee (company_code, from_month, amount, saved_by)
    values (new.code, v_month, new.card_fee_to_fleet, 'Dominion')
    on conflict (company_code, from_month) do update set amount = excluded.amount, saved_by = excluded.saved_by, saved_at = now();
  end if;
  return null;
end $$;
create trigger gas_card_program_fee after insert or update of card_fee_to_fleet on places.gas_card_program
  for each row execute function fleet.tg_gas_card_program_fee();

create function public.gas_card_fee_save(p_code text, p_from date, p_amount numeric, p_actor text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_month date := date_trunc('month', p_from)::date;
begin
  if not exists (select 1 from places.gas_card_program where code = p_code and mode = 'roam_managed') then
    raise exception 'Unknown gas-card program' using errcode = 'P0404';
  end if;
  if p_amount is null or p_amount < 0 or p_amount > 100000 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter a fee from J$0 to J$100,000' using errcode = 'P0422';
  end if;
  if v_month is null or v_month > (date_trunc('month', fleet.jaa_today()) + interval '12 months')::date then
    raise exception 'Pick a month up to a year ahead' using errcode = 'P0422';
  end if;
  insert into fleet.gas_card_fee (company_code, from_month, amount, saved_by) values (p_code, v_month, p_amount, p_actor)
  on conflict (company_code, from_month) do update set amount = excluded.amount, saved_by = excluded.saved_by, saved_at = now();
  update places.gas_card_program set card_fee_to_fleet = fleet.gas_card_fee_in(code, date_trunc('month', fleet.jaa_today())::date), updated_at = now()
  where code = p_code;
  return (select jsonb_agg(jsonb_build_object('fromMonth', to_char(from_month, 'YYYY-MM'), 'amount', amount) order by from_month desc)
          from fleet.gas_card_fee where company_code = p_code);
end $$;

-- 5. The balance ------------------------------------------------------------------------------------
create type fleet.gas_card_line as (d date, kind text, card_code text, amount numeric, litres numeric, station text);

create function fleet.gas_card_opened_on(p_org text)
returns date language sql stable set search_path = '' as $$
  select coalesce(
    (select opened_on from fleet.gas_card_opening where organization_id = p_org),
    (select date_trunc('month', min(h.from_at) at time zone 'America/Jamaica')::date from fleet.gas_card_holder h
     where h.organization_id = p_org
       and exists (select 1 from places.gas_card_program p where p.mode = 'roam_managed' and starts_with(h.card_code, p.code))))
$$;

-- Updates that didn't finish, with no good one after them. Their fills wait, so a fleet never sees half an update.
-- A finished pull or upload by staff settles them too: it saw those fills as already in Roam.
create function fleet.jaa_unsettled_runs()
returns text[] language sql stable set search_path = '' as $$
  with bad as (
    select r.id, r.started_at from fleet.jaa_auto_run r where r.outcome <> 'done'
      and not exists (select 1 from fleet.jaa_auto_run d where d.outcome = 'done' and d.started_at > r.started_at)
  ), hand as (
    select max(k.value ->> 'uploadedAt') as at from public.kv_store_37f42386 k
    where exists (select 1 from bad) and k.key like 'jaa\_csv\_import:%' and k.value ->> 'status' = 'completed'
      and not exists (select 1 from fleet.jaa_auto_run a where a.id::text = k.value ->> 'id')
  )
  select array(select b.id::text from bad b, hand h
    where h.at is null or h.at <= to_char(b.started_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
$$;

-- Every money line of one fleet from its opening to a day: payments +, fills - and card fees -.
create function fleet.gas_card_lines(p_org text, p_to date)
returns setof fleet.gas_card_line language sql stable set search_path = '' as $$
  with o as (select fleet.gas_card_opened_on(p_org) as opened)
  select p.paid_on, 'payment', null::text, s.amount, null::numeric, null::text
  from o, fleet.gas_card_payment_share s join fleet.gas_card_payment p using (company_code, receipt)
  where s.organization_id = p_org and p.cancelled_at is null and p.paid_on between o.opened and p_to
  union all
  select f.date::date, 'fuel', fleet.gas_card_code(f.payload_json -> 'metadata' ->> 'jaaCardCode'), -abs(f.amount), f.liters,
    coalesce(nullif(f.payload_json ->> 'location', ''), f.payload_json -> 'metadata' ->> 'jaaVendorRaw')
  from o, fleet.fuel_entries f
  where f.organization_id = p_org and f.date >= o.opened and f.date <= p_to
    and f.payload_json -> 'metadata' ->> 'importSource' = 'jaa_raw'
    and f.payload_json -> 'metadata' ->> 'jaaRowKind' = 'approved_fuel'
    and coalesce(f.payload_json -> 'metadata' ->> 'jaaImportId', '') <> all ((select fleet.jaa_unsettled_runs())::text[])
    and exists (select 1 from places.gas_card_program p where p.mode = 'roam_managed'
                and starts_with(fleet.gas_card_code(f.payload_json -> 'metadata' ->> 'jaaCardCode'), p.code))
  union all
  -- One fee per card a month: charged on the 1st, or the day the card first came in, to the fleet that had it then.
  select c.d, 'fee', c.card_code, -c.fee, null, null
  from (
    select distinct on (h.card_code, m.month) h.card_code, h.organization_id,
      greatest(m.month, (h.from_at at time zone 'America/Jamaica')::date) as d, fleet.gas_card_fee_in(p.code, m.month) as fee
    from o cross join lateral generate_series(o.opened::timestamp, p_to::timestamp, interval '1 month') g(ts)
    cross join lateral (select g.ts::date as month) m
    join fleet.gas_card_holder h
      on (h.from_at at time zone 'America/Jamaica')::date < (m.month + interval '1 month')::date
     and (h.to_at is null or (h.to_at at time zone 'America/Jamaica')::date > m.month)
    join places.gas_card_program p on p.mode = 'roam_managed' and starts_with(h.card_code, p.code)
    where exists (select 1 from fleet.gas_card_holder mine where mine.organization_id = p_org and mine.card_code = h.card_code)
    order by h.card_code, m.month, h.from_at
  ) c where c.organization_id = p_org and c.d <= p_to and c.fee > 0
$$;

create function public.fleet_gas_card_account(p_org text, p_as_at date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_to date := coalesce(p_as_at, fleet.jaa_today());
  v_opened date := fleet.gas_card_opened_on(p_org);
  v_open numeric := coalesce((select amount from fleet.gas_card_opening where organization_id = p_org), 0);
  v_week date := date_trunc('week', v_to)::date;
  v_month date := date_trunc('month', v_to)::date;
  v_lines fleet.gas_card_line[];
  v_cards jsonb;
  v_held int;
  v_price numeric;
  v jsonb;
  v_bal numeric;
  v_jaa numeric;
begin
  select count(distinct h.card_code), max(fleet.gas_card_fee_in(p.code, v_month)) into v_held, v_price
  from fleet.gas_card_holder h join places.gas_card_program p on p.mode = 'roam_managed' and starts_with(h.card_code, p.code)
  where h.organization_id = p_org and h.to_at is null;
  if v_opened is null then
    return jsonb_build_object('hasRoamCards', false, 'openedOn', null, 'cardPrice', 0, 'balance', 0, 'cards', '[]'::jsonb,
      'statements', '[]'::jsonb, 'topups', '[]'::jsonb, 'onTheWay', '[]'::jsonb, 'lastTopup', null, 'spent', null, 'thisMonth', null);
  end if;
  -- Before counting starts nothing is known, so nothing is claimed.
  if v_to < v_opened then return jsonb_build_object('hasRoamCards', v_held > 0, 'openedOn', v_opened, 'balance', null); end if;

  select coalesce(array_agg(l), '{}') into v_lines from fleet.gas_card_lines(p_org, v_to) l;

  with months as (
    select g::date as m, least((g + interval '1 month - 1 day')::date, v_to) as last_day
    from generate_series(v_opened::timestamp, v_to::timestamp, interval '1 month') g
  ), sums as (
    select m.m, m.last_day,
      coalesce(sum(l.amount) filter (where l.kind = 'payment'), 0) as topups,
      coalesce(-sum(l.amount) filter (where l.kind = 'fuel'), 0) as fuel,
      coalesce(-sum(l.amount) filter (where l.kind = 'fee'), 0) as fees,
      coalesce(sum(l.amount), 0) as net
    from months m left join unnest(v_lines) l on l.d between m.m and m.last_day group by 1, 2
  ), run as (select *, v_open + sum(net) over (order by m) as closing from sums)
  select jsonb_agg(jsonb_build_object(
      'month', to_char(r.m, 'YYYY-MM'),
      'final', (r.m + interval '1 month')::date <= fleet.jaa_today(),
      'start', r.closing - r.net, 'topups', r.topups, 'fuel', r.fuel, 'cardCharges', r.fees, 'end', r.closing,
      'cards', (select coalesce(jsonb_agg(jsonb_build_object('cardCode', x.card_code, 'reg', substr(x.card_code, 9),
          'fuel', x.fuel, 'fills', x.fills, 'litres', x.litres, 'fee', x.fee) order by x.card_code), '[]'::jsonb)
        from (select l.card_code, coalesce(-sum(l.amount) filter (where l.kind = 'fuel'), 0) as fuel, count(*) filter (where l.kind = 'fuel') as fills,
                coalesce(sum(l.litres), 0) as litres, coalesce(-sum(l.amount) filter (where l.kind = 'fee'), 0) as fee
              from unnest(v_lines) l where l.kind in ('fuel', 'fee') and l.d between r.m and r.last_day group by l.card_code) x)
    ) order by r.m desc) into v from run r;
  v_bal := (v -> 0 ->> 'end')::numeric;

  -- What a card can still spend: its own limits, but never more than the fleet or the whole account has.
  if p_as_at is null then
    select r.jaa_balance into v_jaa from fleet.jaa_auto_run r where r.outcome = 'done' order by r.started_at desc limit 1;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'cardCode', c.card_code, 'reg', substr(c.card_code, 9),
      'today', (select coalesce(sum(-amount), 0) from unnest(v_lines) l where l.kind = 'fuel' and l.card_code = c.card_code and l.d = v_to),
      'week', (select coalesce(sum(-amount), 0) from unnest(v_lines) l where l.kind = 'fuel' and l.card_code = c.card_code and l.d >= v_week),
      'thisMonth', (select jsonb_build_object('fuel', coalesce(sum(-amount), 0), 'fills', count(*), 'litres', coalesce(sum(litres), 0))
        from unnest(v_lines) l where l.kind = 'fuel' and l.card_code = c.card_code and l.d >= v_month),
      'lastUsed', (select jsonb_build_object('date', l.d, 'station', coalesce(btrim(l.station), '')) from unnest(v_lines) l
        where l.kind = 'fuel' and l.card_code = c.card_code order by l.d desc limit 1),
      'left', case when k.card_code is null or p_as_at is not null then null else jsonb_build_object(
        'amount', case when k.active then greatest(least(k.own_left, v_bal, v_jaa), 0) else 0 end,
        'limit', k.own_limit, 'every', k.own_every,
        'heldBy', case when not k.active then 'off' when least(v_bal, v_jaa) < coalesce(k.own_left, 'Infinity') then 'account' else 'card' end) end
    ) order by c.card_code), '[]'::jsonb) into v_cards
  from (select distinct h.card_code from fleet.gas_card_holder h
        join places.gas_card_program p on p.mode = 'roam_managed' and starts_with(h.card_code, p.code)
        where h.organization_id = p_org and h.to_at is null) c
  left join lateral (
    select g.card_code, g.active, l.own_limit, l.own_left, l.own_every from fleet.gas_card_limit g
    left join lateral (select * from (values (g.total_limit, g.total_left, g.total_every), (g.fuel_limit, g.fuel_left, g.fuel_every)) x(own_limit, own_left, own_every)
      where x.own_limit > 0 order by x.own_left limit 1) l on true
    where g.card_code = c.card_code) k on true;

  return jsonb_build_object(
    'hasRoamCards', v_held > 0,
    'openedOn', v_opened,
    'cardPrice', coalesce(v_price, 0),
    'balance', v_bal,
    -- Low: less left than was used in the last 7 days.
    'low', v_bal <= 0 or v_bal < (select coalesce(sum(-amount), 0) from unnest(v_lines) l where l.kind = 'fuel' and l.d > v_to - 7),
    'updatedAt', (select max(t) from (
        select max(finished_at) from fleet.jaa_auto_run where outcome = 'done'
        union all select max(finished_at) from fleet.jaa_pull_runs where status = 'done' and import_removed_at is null) x(t)),
    'spent', (select jsonb_build_object(
        'today', coalesce(-sum(amount) filter (where d = v_to), 0), 'todayFills', count(*) filter (where d = v_to),
        'week', coalesce(-sum(amount) filter (where d >= v_week), 0), 'weekFills', count(*) filter (where d >= v_week),
        'month', coalesce(-sum(amount) filter (where d >= v_month), 0), 'monthFills', count(*) filter (where d >= v_month))
      from unnest(v_lines) where kind = 'fuel'),
    'thisMonth', (select jsonb_build_object('month', to_char(v_month, 'YYYY-MM'),
        'fuel', coalesce(-sum(amount) filter (where kind = 'fuel'), 0), 'fills', count(*) filter (where kind = 'fuel'),
        'litres', coalesce(sum(litres), 0), 'cardCharges', coalesce(-sum(amount) filter (where kind = 'fee'), 0), 'cards', v_held)
      from unnest(v_lines) where d >= v_month),
    'cards', v_cards,
    'statements', v,
    'lastTopup', (select jsonb_build_object('date', d, 'amount', amount) from unnest(v_lines) where kind = 'payment' order by d desc, amount desc limit 1),
    'topups', (select coalesce(jsonb_agg(jsonb_build_object('date', p.paid_on, 'amount', s.amount, 'reference', p.receipt) order by p.paid_on desc, p.receipt desc), '[]'::jsonb)
      from fleet.gas_card_payment_share s join fleet.gas_card_payment p using (company_code, receipt)
      where s.organization_id = p_org and p.cancelled_at is null and p.paid_on between v_opened and v_to),
    -- Sent by the fleet but not seen at JAA yet: shown, not counted.
    'onTheWay', fleet.gas_card_on_the_way(p_org, v_opened, v_to)
  );
end $$;

-- Top-ups a fleet or staff saved that no JAA payment answers yet.
create function fleet.gas_card_loose_topups(p_org text, p_from date, p_to date)
returns table (id text, d date, amount numeric) language sql stable set search_path = '' as $$
  select k.value ->> 'id', substr(k.value ->> 'date', 1, 10)::date, abs((k.value ->> 'amount')::numeric)
  from public.kv_store_37f42386 k
  where k.key like 'fleet\_fuel\_topup:%' and k.value ->> 'organizationId' = p_org
    and coalesce(k.value -> 'reversed', 'null'::jsonb) in ('null'::jsonb, 'false'::jsonb)
    and (k.value ->> 'date') ~ '^\d{4}-\d{2}-\d{2}' and (k.value ->> 'amount') ~ '^-?\d+(\.\d+)?$'
    and substr(k.value ->> 'date', 1, 10) between p_from::text and p_to::text
    and not exists (select 1 from fleet.gas_card_payment_share s where s.topup_id = k.value ->> 'id')
$$;

-- Which of those are really still on the way. A top-up saved after its payment came in, or paid to JAA in other pieces, has
-- no payment of its own: payments nobody claimed answer the oldest top-ups first. After two weeks it isn't "on the way".
create function fleet.gas_card_on_the_way(p_org text, p_from date, p_to date)
returns jsonb language plpgsql stable set search_path = '' as $$
declare t record; v_days date[]; v_left numeric[]; v_need numeric; v_take numeric; v_out jsonb := '[]';
begin
  select coalesce(array_agg(p.paid_on order by p.paid_on, p.receipt), '{}'), coalesce(array_agg(s.amount order by p.paid_on, p.receipt), '{}') into v_days, v_left
  from fleet.gas_card_payment_share s join fleet.gas_card_payment p using (company_code, receipt)
  where s.organization_id = p_org and s.topup_id is null and p.cancelled_at is null and p.paid_on between p_from and p_to;
  for t in select * from fleet.gas_card_loose_topups(p_org, p_from, p_to) order by d, id loop
    select coalesce(sum(v_left[n]), 0) into v_need from generate_subscripts(v_days, 1) n where v_days[n] >= t.d - 5;
    if v_need < t.amount then
      if t.d > p_to - 14 then v_out := jsonb_build_array(jsonb_build_object('date', t.d, 'amount', t.amount)) || v_out; end if;
      continue;
    end if;
    v_need := t.amount;
    for n in 1 .. cardinality(v_days) loop
      continue when v_days[n] < t.d - 5;
      v_take := least(v_need, v_left[n]);
      v_left[n] := v_left[n] - v_take;
      v_need := v_need - v_take;
    end loop;
  end loop;
  return v_out;
end $$;

-- 6. Payments ---------------------------------------------------------------------------------------
-- Give a payment to fleets. Shares must add up to it. Each share takes the nearest saved top-up of the
-- same amount within 5 days, and a saved top-up is only ever used once.
create function public.gas_card_payment_share_out(p_code text, p_receipt text, p_shares jsonb, p_actor text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_pay fleet.gas_card_payment; r record;
begin
  select * into v_pay from fleet.gas_card_payment where company_code = p_code and receipt = p_receipt for update;
  if not found then raise exception 'Payment not found' using errcode = 'P0404'; end if;
  if jsonb_typeof(p_shares) is distinct from 'array' or jsonb_array_length(p_shares) = 0
     or (select sum((x ->> 'amount')::numeric) from jsonb_array_elements(p_shares) x) is distinct from v_pay.amount then
    raise exception 'The shares must add up to the payment' using errcode = 'P0422';
  end if;
  if exists (select 1 from jsonb_array_elements(p_shares) x where not exists (
      select 1 from fleet.gas_card_holder h where h.organization_id = x ->> 'organizationId' and starts_with(h.card_code, p_code))) then
    raise exception 'That fleet has no card on this account' using errcode = 'P0422';
  end if;
  delete from fleet.gas_card_payment_share where company_code = p_code and receipt = p_receipt;
  for r in select x ->> 'organizationId' as org, (x ->> 'amount')::numeric as amount from jsonb_array_elements(p_shares) x loop
    insert into fleet.gas_card_payment_share (company_code, receipt, organization_id, amount, topup_id, shared_by)
    values (p_code, p_receipt, r.org, r.amount, (
      select t.id from fleet.gas_card_loose_topups(r.org, v_pay.paid_on - 5, v_pay.paid_on + 5) t
      where t.amount = r.amount order by abs(t.d - v_pay.paid_on), t.id limit 1), p_actor);
  end loop;
end $$;

-- What JAA's payment list says now. With one fleet on the account the money is theirs; with more, staff share it out.
create function public.gas_card_payments_save(p_code text, p_rows jsonb, p_actor text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; v_orgs text[]; v_had text[]; v_old numeric; v_new int := 0; v_wait int := 0;
begin
  perform pg_advisory_xact_lock(hashtext('fleet.gas_card_payments:' || p_code));
  select array_agg(distinct organization_id) into v_orgs from fleet.gas_card_holder where starts_with(card_code, p_code);
  -- One row per receipt. JAA may list a payment and its reversal side by side: taken back wins, whatever the order.
  for r in select upper(btrim(x.receipt)) as receipt, max(x."paidOn") as paid_on, max(x.amount) as amount, bool_or(coalesce(x.cancelled, false)) as cancelled
           from jsonb_to_recordset(p_rows) as x(receipt text, "paidOn" date, amount numeric, cancelled boolean) group by 1 order by 2, 1 loop
    if r.cancelled then
      update fleet.gas_card_payment set cancelled_at = coalesce(cancelled_at, now()), last_seen_at = now()
      where company_code = p_code and receipt = r.receipt;
      continue;
    end if;
    select amount into v_old from fleet.gas_card_payment where company_code = p_code and receipt = r.receipt;
    insert into fleet.gas_card_payment (company_code, receipt, paid_on, amount) values (p_code, r.receipt, r.paid_on, r.amount)
    on conflict (company_code, receipt) do update set last_seen_at = now(), cancelled_at = null, paid_on = excluded.paid_on, amount = excluded.amount;
    -- JAA corrected the amount: one fleet's payment stays theirs, one that was split waits for staff again.
    if v_old <> r.amount then
      select array_agg(organization_id) into v_had from fleet.gas_card_payment_share where company_code = p_code and receipt = r.receipt;
      delete from fleet.gas_card_payment_share where company_code = p_code and receipt = r.receipt;
      if cardinality(v_had) = 1 then
        perform public.gas_card_payment_share_out(p_code, r.receipt,
          jsonb_build_array(jsonb_build_object('organizationId', v_had[1], 'amount', r.amount)), p_actor);
      end if;
    end if;
    if not exists (select 1 from fleet.gas_card_payment_share where company_code = p_code and receipt = r.receipt) then
      if cardinality(v_orgs) = 1 then
        perform public.gas_card_payment_share_out(p_code, r.receipt,
          jsonb_build_array(jsonb_build_object('organizationId', v_orgs[1], 'amount', r.amount)), p_actor);
        v_new := v_new + 1;
      else v_wait := v_wait + 1;
      end if;
    end if;
  end loop;
  return jsonb_build_object('added', v_new, 'waiting', v_wait);
end $$;

-- 7. All fleets on one JAA account, for staff ---------------------------------------------------------
create function public.gas_card_fleet_balances(p_code text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('organizationId', o.organization_id,
    'balance', (a.v ->> 'balance')::numeric, 'openedOn', a.v ->> 'openedOn', 'cards', jsonb_array_length(coalesce(a.v -> 'cards', '[]'::jsonb)),
    'onTheWay', coalesce(a.v -> 'onTheWay', '[]'::jsonb),
    'charged', (select coalesce(sum((s ->> 'cardCharges')::numeric), 0) from jsonb_array_elements(coalesce(a.v -> 'statements', '[]'::jsonb)) s)
  ) order by o.organization_id), '[]'::jsonb)
  from (select distinct organization_id from fleet.gas_card_holder where starts_with(card_code, p_code)) o
  cross join lateral (select public.fleet_gas_card_account(o.organization_id) as v) a
$$;

-- Does it add up with JAA? Fleets + payments not shared out yet = JAA's balance + JAA's own fees - Roam's fees.
-- Not known (null) once a pull or upload brought in lines after JAA's balance was read: the next update tells.
create function public.gas_card_check(p_code text)
returns jsonb language sql stable security definer set search_path = '' as $$
  with run as (select * from fleet.jaa_auto_run where outcome = 'done' and company_code = p_code order by started_at desc limit 1),
  f as (select coalesce(sum((x ->> 'balance')::numeric), 0) as balance, coalesce(sum((x ->> 'charged')::numeric), 0) as charged, min((x ->> 'openedOn')::date) as opened
        from jsonb_array_elements(public.gas_card_fleet_balances(p_code)) x),
  w as (select coalesce(sum(p.amount), 0) as amount, count(*) as n from fleet.gas_card_payment p, f
        where p.company_code = p_code and p.cancelled_at is null and p.paid_on >= f.opened
          and not exists (select 1 from fleet.gas_card_payment_share s where s.company_code = p.company_code and s.receipt = p.receipt)),
  j as (select coalesce(sum(abs((k.value ->> 'amount')::numeric)), 0) as fees, (array_agg(abs((k.value ->> 'amount')::numeric) order by k.value ->> 'date' desc))[1] as latest
        from public.kv_store_37f42386 k, f where k.key like 'jaa\_card\_fee:%' and k.value ->> 'companyCode' = p_code and k.value ->> 'date' >= f.opened::text)
  select jsonb_build_object('at', run.finished_at, 'jaaBalance', run.jaa_balance, 'jaaWarnAt', run.jaa_warn_at, 'fleetsTotal', f.balance,
    'waiting', w.amount, 'waitingCount', w.n, 'jaaFees', j.fees, 'roamFees', f.charged, 'kept', f.charged - j.fees,
    'difference', case when run.jaa_balance is null or exists (select 1 from fleet.jaa_txn_keys k where k.company_code = p_code and k.kind in ('fuel', 'fee')
        and k.created_at > run.finished_at and coalesce(k.import_id, '') <> all (fleet.jaa_unsettled_runs())) then null else f.balance + w.amount - (run.jaa_balance + j.fees - f.charged) end,
    'jaaFee', j.latest, 'roamFee', fleet.gas_card_fee_in(p_code, date_trunc('month', fleet.jaa_today())::date))
  from f cross join w cross join j left join run on true
$$;

-- 8. Week recon reads the same money ----------------------------------------------------------------
-- From the opening on: money in and out before the week. Weeks before it keep the old answer.
alter function public.fleet_roam_card_week_totals(text, date) rename to fleet_roam_card_week_totals_old;
alter function public.fleet_roam_card_week_totals_old(text, date) set schema fleet;

create function public.fleet_roam_card_week_totals(p_org text, p_week date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_opened date := fleet.gas_card_opened_on(p_org);
  v_open numeric := coalesce((select amount from fleet.gas_card_opening where organization_id = p_org), 0);
  v_in numeric; v_out numeric; v_topup boolean;
begin
  if extract(isodow from p_week) <> 1 then raise exception 'week must be a Monday'; end if;
  if v_opened is null or p_week < v_opened then return fleet.fleet_roam_card_week_totals_old(p_org, p_week); end if;
  select coalesce(sum(amount) filter (where amount > 0 and d < p_week), 0), coalesce(-sum(amount) filter (where amount < 0 and d < p_week), 0),
         coalesce(bool_or(kind = 'payment' and d >= p_week), false)
    into v_in, v_out, v_topup from fleet.gas_card_lines(p_org, p_week + 6);
  return jsonb_build_object('hasHistory', true, 'historyStart', v_opened,
    'sentMinor', round((v_open + v_in) * 100), 'spentMinor', round(v_out * 100),
    'topupInWeek', v_topup or exists (select 1 from fleet.gas_card_loose_topups(p_org, p_week, p_week + 6)));
end $$;

-- 9. Only the server may call any of this --------------------------------------------------------------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, n.nspname from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where (n.nspname, p.proname) in (
      ('fleet', 'gas_card_shares_add_up'), ('fleet', 'gas_card_code'), ('fleet', 'tg_gas_card_holder'), ('fleet', 'gas_card_fee_in'),
      ('fleet', 'tg_gas_card_program_fee'), ('fleet', 'gas_card_opened_on'), ('fleet', 'jaa_unsettled_runs'), ('fleet', 'gas_card_lines'), ('fleet', 'gas_card_loose_topups'), ('fleet', 'gas_card_on_the_way'),
      ('fleet', 'fleet_roam_card_week_totals_old'),
      ('public', 'gas_card_holder_at'), ('public', 'gas_card_fee_save'), ('public', 'fleet_gas_card_account'),
      ('public', 'gas_card_payment_share_out'), ('public', 'gas_card_payments_save'), ('public', 'gas_card_fleet_balances'), ('public', 'gas_card_check'),
      ('public', 'fleet_roam_card_week_totals'))
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
-- Spelled out too, for the CI check that reads this file.
revoke all on function public.gas_card_fee_save(text,date,numeric,text) from public, anon, authenticated;
revoke all on function public.gas_card_holder_at(jsonb) from public, anon, authenticated;
revoke all on function public.gas_card_payment_share_out(text,text,jsonb,text) from public, anon, authenticated;
revoke all on function public.gas_card_payments_save(text,jsonb,text) from public, anon, authenticated;
revoke all on function public.gas_card_fleet_balances(text) from public, anon, authenticated;
revoke all on function public.gas_card_check(text) from public, anon, authenticated;
revoke all on function public.fleet_gas_card_account(text,date) from public, anon, authenticated;
revoke all on function public.fleet_roam_card_week_totals(text,date) from public, anon, authenticated;

notify pgrst, 'reload schema';
