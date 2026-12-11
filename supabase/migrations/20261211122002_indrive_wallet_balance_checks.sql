-- InDrive wallet: balance checks + two pots (main balance and bonus balance).
-- docs/indrive-wallet-revamp.md.
--
-- A balance check is what the driver's InDrive app showed at the end of a day: the main
-- balance and the bonus balance. From then on the wallet counts forward from that check
-- only; everything before it is ignored (old data never needs fixing).
--
--   main  = check balance + top-ups (wallet_credit) − fees taken from the balance
--   bonus = check bonus   + bonuses (wallet_bonus)  − fees taken from the bonus
--
-- Fees come from InDrive cash-trip fare rows: fee = gross − net (explicit InDrive platform_fee
-- rows win when there are any, as before). A trip whose fee InDrive
-- took from the bonus balance stores gross = net (the driver kept the whole fare, so it is not
-- a fleet cost) and metadata.bonusFee = the fee. Card trips do not touch the wallet (InDrive
-- keeps the fee from the payout). If the bonus pot runs below zero, the rest came off the
-- main balance. Always org + date range; the database adds up.

create table if not exists fleet.indrive_wallet_checks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  driver_id text not null,
  check_day date not null,
  balance numeric(12, 2) not null,
  bonus_balance numeric(12, 2) not null default 0,
  note text,
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists indrive_wallet_checks_org_driver_idx
  on fleet.indrive_wallet_checks (organization_id, driver_id, check_day desc, created_at desc);

alter table fleet.indrive_wallet_checks enable row level security;
revoke all on table fleet.indrive_wallet_checks from public, anon, authenticated;
grant select, insert, update, delete on table fleet.indrive_wallet_checks to service_role;

-- p_driver_map: {"<ledger driver id or alias>": "<Roam driver id>", ...} — every id that counts.
-- p_from / p_to: the page's period (Jamaica days). p_default_start: where a driver with no
-- balance check starts counting (the old 52-week window).
create or replace function fleet.indrive_wallet_balances(
  p_org uuid,
  p_driver_map jsonb,
  p_from date,
  p_to date,
  p_default_start date
)
returns jsonb
language sql
stable
security definer
set search_path to 'fleet', 'ledger', 'public', 'pg_catalog'
as $function$
  with ids as (
    select e.key as alias, e.value as driver_id
    from jsonb_each_text(coalesce(p_driver_map, '{}'::jsonb)) e
    where e.key <> '' and e.value <> ''
  ),
  drivers as (
    select distinct driver_id from ids
  ),
  last_check as (
    select distinct on (c.driver_id)
      c.driver_id, c.id, c.check_day, c.balance, c.bonus_balance, c.note, c.created_at
    from fleet.indrive_wallet_checks c
    join drivers d on d.driver_id = c.driver_id
    where c.organization_id = p_org
    order by c.driver_id, c.check_day desc, c.created_at desc
  ),
  -- Each driver is read from their own start: the day after their last check (or the default
  -- start), or the page's period start when that is earlier. One old check never widens the
  -- read for the rest of the fleet.
  starts as (
    select
      d.driver_id,
      coalesce(lc.check_day + 1, p_default_start) as count_from,
      least(p_from, coalesce(lc.check_day + 1, p_default_start)) as read_from
    from drivers d
    left join last_check lc on lc.driver_id = d.driver_id
  ),
  wrows as (
    select
      i.driver_id,
      (le.effective_at at time zone 'America/Jamaica')::date as day,
      le.entry_type,
      le.amount_minor / 100.0 as amount,
      le.metadata
    from ledger.entries le
    join ids i on i.alias = le.driver_id::text
    join starts st on st.driver_id = i.driver_id
    where le.organization_id = p_org
      and le.driver_id is not null
      and le.effective_at >= (st.read_from::timestamp at time zone 'America/Jamaica')
      and le.effective_at < (greatest(p_to, (now() at time zone 'America/Jamaica')::date) + 1)::timestamp at time zone 'America/Jamaica'
      and le.product in ('roam_driver', 'roam_fleet')
      and (
        le.entry_type in ('wallet_credit', 'wallet_bonus')
        or (
          le.entry_type in ('fare_earning', 'platform_fee')
          and lower(coalesce(le.platform, '')) in ('indrive', 'in_drive')
        )
      )
  ),
  moves as (
    select
      r.driver_id,
      r.day,
      case when r.entry_type = 'wallet_credit' then abs(r.amount) else 0 end as load_amt,
      case when r.entry_type = 'wallet_bonus' then abs(r.amount) else 0 end as bonus_amt,
      -- Explicit InDrive fee rows (statement imports). When any exist they win, like the old rule.
      case when r.entry_type = 'platform_fee' then abs(r.amount) else 0 end as fee_explicit,
      -- Fee kept from a cash trip = gross − net. Card trips: InDrive keeps it from the payout.
      case
        when r.entry_type = 'fare_earning' and coalesce(r.metadata->>'paymentMethod', '') <> 'Card'
          then greatest(0, case
              when coalesce(r.metadata->>'grossAmount', '') ~ '^-?[0-9]+(\.[0-9]+)?$'
                then (r.metadata->>'grossAmount')::numeric
              else r.amount
            end - r.amount)
            * case when coalesce(r.metadata->>'reversal', '') = 'true' then -1 else 1 end
        else 0
      end as fee_implied,
      -- Fee InDrive took from the bonus balance (cash or card trip).
      case
        when r.entry_type = 'fare_earning'
          and coalesce(r.metadata->>'bonusFee', '') ~ '^[0-9]+(\.[0-9]+)?$'
          then (r.metadata->>'bonusFee')::numeric
            * case when coalesce(r.metadata->>'reversal', '') = 'true' then -1 else 1 end
        else 0
      end as fee_bonus
    from wrows r
  ),
  since as (
    select
      d.driver_id,
      coalesce(sum(m.load_amt), 0) as loads,
      coalesce(sum(m.bonus_amt), 0) as bonuses,
      case when coalesce(sum(m.fee_explicit), 0) > 0
        then sum(m.fee_explicit) else coalesce(sum(m.fee_implied), 0) end as fees_balance,
      coalesce(sum(m.fee_bonus), 0) as fees_bonus
    from drivers d
    join starts st on st.driver_id = d.driver_id
    left join moves m
      on m.driver_id = d.driver_id
     and m.day >= st.count_from
    group by d.driver_id
  ),
  period as (
    select
      d.driver_id,
      coalesce(sum(m.load_amt), 0) as loads,
      coalesce(sum(m.bonus_amt), 0) as bonuses,
      case when coalesce(sum(m.fee_explicit), 0) > 0
        then sum(m.fee_explicit) else coalesce(sum(m.fee_implied), 0) end as fees_balance,
      coalesce(sum(m.fee_bonus), 0) as fees_bonus
    from drivers d
    left join moves m
      on m.driver_id = d.driver_id
     and m.day between p_from and p_to
    group by d.driver_id
  ),
  pots as (
    select
      s.driver_id,
      coalesce(lc.balance, 0) + s.loads - s.fees_balance as main_raw,
      coalesce(lc.bonus_balance, 0) + s.bonuses - s.fees_bonus as bonus_raw
    from since s
    left join last_check lc on lc.driver_id = s.driver_id
  )
  select jsonb_build_object(
    'drivers',
    coalesce(jsonb_agg(jsonb_build_object(
      'driverId', d.driver_id,
      'check', case when lc.id is null then null else jsonb_build_object(
        'id', lc.id,
        'day', lc.check_day,
        'balance', lc.balance,
        'bonusBalance', lc.bonus_balance,
        'note', lc.note,
        'createdAt', lc.created_at
      ) end,
      'since', jsonb_build_object(
        'from', coalesce(lc.check_day + 1, p_default_start),
        'loads', round(s.loads, 2),
        'bonuses', round(s.bonuses, 2),
        'feesFromBalance', round(s.fees_balance, 2),
        'feesFromBonus', round(s.fees_bonus, 2)
      ),
      'balance', round(case when p.bonus_raw < 0 then p.main_raw + p.bonus_raw else p.main_raw end, 2),
      'bonusBalance', round(greatest(p.bonus_raw, 0), 2),
      'total', round(p.main_raw + p.bonus_raw, 2),
      'period', jsonb_build_object(
        'loads', round(pr.loads, 2),
        'bonuses', round(pr.bonuses, 2),
        'feesFromBalance', round(pr.fees_balance, 2),
        'feesFromBonus', round(pr.fees_bonus, 2)
      )
    ) order by d.driver_id), '[]'::jsonb)
  )
  from drivers d
  join since s on s.driver_id = d.driver_id
  join period pr on pr.driver_id = d.driver_id
  join pots p on p.driver_id = d.driver_id
  left join last_check lc on lc.driver_id = d.driver_id;
$function$;

create or replace function public.svc_indrive_wallet_balances(
  p_org uuid,
  p_driver_map jsonb,
  p_from date,
  p_to date,
  p_default_start date
)
returns jsonb
language sql
stable
security definer
set search_path to 'fleet', 'public', 'pg_catalog'
as $function$
  select fleet.indrive_wallet_balances(p_org, p_driver_map, p_from, p_to, p_default_start);
$function$;

-- Save a balance check. Returns the new row id.
create or replace function public.svc_indrive_wallet_check_add(
  p_org uuid,
  p_driver_id text,
  p_check_day date,
  p_balance numeric,
  p_bonus_balance numeric,
  p_note text,
  p_created_by text
)
returns uuid
language sql
volatile
security definer
set search_path to 'fleet', 'public', 'pg_catalog'
as $function$
  insert into fleet.indrive_wallet_checks
    (organization_id, driver_id, check_day, balance, bonus_balance, note, created_by)
  values
    (p_org, p_driver_id, p_check_day, round(p_balance, 2), round(coalesce(p_bonus_balance, 0), 2),
     nullif(trim(coalesce(p_note, '')), ''), p_created_by)
  returning id;
$function$;

-- One driver's checks, newest first (for the history list).
create or replace function public.svc_indrive_wallet_checks(p_org uuid, p_driver_id text)
returns jsonb
language sql
stable
security definer
set search_path to 'fleet', 'public', 'pg_catalog'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'day', c.check_day,
    'balance', c.balance,
    'bonusBalance', c.bonus_balance,
    'note', c.note,
    'createdBy', c.created_by,
    'createdAt', c.created_at
  ) order by c.check_day desc, c.created_at desc), '[]'::jsonb)
  from (
    select * from fleet.indrive_wallet_checks
    where organization_id = p_org and driver_id = p_driver_id
    order by check_day desc, created_at desc
    limit 50
  ) c;
$function$;

-- Remove a check typed by mistake. The wallet then counts from the check before it.
create or replace function public.svc_indrive_wallet_check_delete(p_org uuid, p_id uuid)
returns boolean
language sql
volatile
security definer
set search_path to 'fleet', 'public', 'pg_catalog'
as $function$
  with gone as (
    delete from fleet.indrive_wallet_checks
    where organization_id = p_org and id = p_id
    returning 1
  )
  select exists (select 1 from gone);
$function$;

revoke all on function public.svc_indrive_wallet_check_delete(uuid, uuid) from public, anon, authenticated;
grant execute on function public.svc_indrive_wallet_check_delete(uuid, uuid) to service_role;
revoke all on function fleet.indrive_wallet_balances(uuid, jsonb, date, date, date) from public, anon, authenticated;
revoke all on function public.svc_indrive_wallet_balances(uuid, jsonb, date, date, date) from public, anon, authenticated;
revoke all on function public.svc_indrive_wallet_check_add(uuid, text, date, numeric, numeric, text, text) from public, anon, authenticated;
revoke all on function public.svc_indrive_wallet_checks(uuid, text) from public, anon, authenticated;
grant execute on function fleet.indrive_wallet_balances(uuid, jsonb, date, date, date) to service_role;
grant execute on function public.svc_indrive_wallet_balances(uuid, jsonb, date, date, date) to service_role;
grant execute on function public.svc_indrive_wallet_check_add(uuid, text, date, numeric, numeric, text, text) to service_role;
grant execute on function public.svc_indrive_wallet_checks(uuid, text) to service_role;
