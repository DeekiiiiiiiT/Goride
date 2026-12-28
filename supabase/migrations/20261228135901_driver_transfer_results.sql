-- Driver transfers: exact, short, over, or not in the bank (docs/plans/driver-transfer-results.md).
-- One new save (settle_driver_transfer) brings a confirmed payment to what the bank shows. The other functions are
-- the ones from 20261226024347, 20261226105822 and 20261228121458 with small changes.
-- Undo: put those functions back. The new columns can stay: they are 0 or empty for every payment not corrected.

-- What arrived can be nothing. short_minor = what closed weeks were credited but never arrived; it is taken back by a
-- correction on an open week. logged_minor = the amount first logged. sent_back_at = the whole payment left again.
alter table fleet.driver_payments
  add column if not exists short_minor bigint not null default 0 check (short_minor >= 0),
  add column if not exists logged_minor bigint,
  add column if not exists sent_back_at timestamptz;
alter table fleet.driver_payments drop constraint if exists driver_payments_amount_minor_check;
alter table fleet.driver_payments add constraint driver_payments_amount_minor_check
  check (amount_minor > 0 or (amount_minor = 0 and sent_back_at is not null));
-- Kept money the driver counted when they sent this, so the amount they sent is that much less.
alter table fleet.driver_payment_notices add column if not exists kept_minor bigint not null default 0 check (kept_minor >= 0);

create or replace view public.fleet_driver_payments with (security_invoker = true) as
  select id, organization_id, driver_id, amount_minor, kept_minor, returned_minor, returned_reason, returned_at,
    paid_on, source, source_id, status, reversed_reason, reversed_at, reversed_by, created_by, created_at,
    short_minor, logged_minor, sent_back_at
  from fleet.driver_payments;
create or replace view public.fleet_driver_payment_notices with (security_invoker = true) as
  select id, organization_id, driver_id, weeks, amount_minor, sent_on, reference_code, receipt_key, client_key, status,
    reason, payment_id, answered_by, answered_at, driver_seen_at, created_at, kept_minor
  from fleet.driver_payment_notices;

alter table fleet.statement_lines drop constraint if exists statement_lines_link_type_check;
alter table fleet.statement_lines add constraint statement_lines_link_type_check check (
  link_type is null or link_type = any (array[
    'expense_doc', 'fuel_entry', 'toll_topup', 'fuel_topup', 'deposit_week', 'transfer_line',
    'cash_lodged', 'driver_transfer', 'driver_payout', 'driver_return', 'driver_sent_back'
  ]::text[])
);

-- Weeks + kept + given back = what arrived + what closed weeks are short, to the cent, checked when the save commits.

create or replace function fleet.check_driver_payment_balance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_id uuid;
  v_pay fleet.driver_payments%rowtype;
  v_parts bigint;
begin
  if tg_table_name = 'driver_payments' then v_id := new.id; else v_id := new.payment_id; end if;
  select * into v_pay from fleet.driver_payments where id = v_id;
  if not found then return null; end if;
  if exists (
    select 1 from fleet.driver_payment_parts
    where payment_id = v_id and posted is distinct from (v_pay.status = 'posted')
  ) then
    raise exception 'driver payment % and its weeks are not in the same state', v_id;
  end if;
  if v_pay.status <> 'posted' then return null; end if;
  select coalesce(sum(amount_minor), 0) into v_parts from fleet.driver_payment_parts where payment_id = v_id;
  if v_parts + v_pay.kept_minor + v_pay.returned_minor <> v_pay.amount_minor + v_pay.short_minor then
    raise exception 'driver payment % does not add up: % + % + % <> % + %',
      v_id, v_parts, v_pay.kept_minor, v_pay.returned_minor, v_pay.amount_minor, v_pay.short_minor;
  end if;
  return null;
end;
$function$;

-- Groups one driver's logged payments (not yet part of a transfer) into one transfer.
create or replace function fleet.group_driver_movements(p_org uuid, p_ids jsonb, p_source_id text, p_actor text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_ids uuid[];
  v_n integer := 0;
  v_sum bigint := 0;
  v_day date;
  v_driver text;
  v_payment uuid := gen_random_uuid();
  m ledger.settlement_movements%rowtype;
begin
  select array_agg(distinct x.id::uuid) into v_ids from jsonb_array_elements_text(coalesce(p_ids, '[]'::jsonb)) as x (id);
  if v_ids is null or cardinality(v_ids) > 20 then
    raise exception 'Pick the driver payment.' using errcode = 'P0001', hint = 'INVALID_TRANSFER';
  end if;
  for m in
    select * from ledger.settlement_movements
    where organization_id = p_org and id = any (v_ids) order by period_anchor, id for update
  loop
    if m.kind <> 'collect' or m.status <> 'posted'
       or exists (select 1 from ledger.settlement_movements r where r.reverses_movement_id = m.id) then
      raise exception 'That driver payment was not found, or it was reversed.' using errcode = 'P0001', hint = 'PAYMENT_NOT_FOUND';
    end if;
    if exists (select 1 from fleet.driver_payment_parts where movement_id = m.id and posted) then
      raise exception 'That driver payment is already part of another bank transfer.' using errcode = 'P0001', hint = 'ALREADY_LINKED';
    end if;
    if v_driver is not null and v_driver <> m.driver_id then
      raise exception 'One bank payment comes from one driver.' using errcode = 'P0001', hint = 'INVALID_TRANSFER';
    end if;
    v_driver := m.driver_id;
    v_n := v_n + 1;
    v_sum := v_sum + m.amount_minor;
    v_day := greatest(v_day, fleet.movement_day(m.metadata, m.created_at));
  end loop;
  if v_n <> cardinality(v_ids) then
    raise exception 'That driver payment was not found, or it was reversed.' using errcode = 'P0001', hint = 'PAYMENT_NOT_FOUND';
  end if;
  insert into fleet.driver_payments (id, organization_id, driver_id, amount_minor, paid_on, source, source_id, created_by)
  values (v_payment, p_org, v_driver, v_sum, v_day, 'existing', p_source_id, p_actor);
  insert into fleet.driver_payment_parts (payment_id, movement_id, week_start, amount_minor)
  select v_payment, id, period_anchor, amount_minor from ledger.settlement_movements where id = any (v_ids);
  return v_payment;
end;
$function$;

-- Why a driver's week takes no more changes: 'frozen', 'locked', or null when it is open.
create or replace function fleet.driver_week_closed(p_org uuid, p_row ledger.driver_financial_periods)
returns text
language sql
stable
security definer
set search_path = ''
as $function$
  select case
    when p_row.closed_at is not null or p_row.status = 'closed'
      or p_row.metadata -> 'periodFrozen' = 'true'::jsonb
      or p_row.metadata -> 'signedWeek' = 'true'::jsonb
      or p_row.metadata -> 'financeCore' -> 'periodFrozen' = 'true'::jsonb
      or coalesce(p_row.metadata -> 'financeCore' ->> 'signedAt', '') <> '' then 'frozen'
    when exists (
      select 1 from fleet.finance_period_locks l
      where l.organization_id = p_org::text and l.week_start = p_row.period_anchor
    ) then 'locked'
  end;
$function$;

-- Locks one driver's week and refuses it when it is closed, changed, or not caught up yet.
create or replace function fleet.lock_driver_week(
  p_org uuid, p_driver text, p_week date, p_row_version integer default null
)
returns ledger.driver_financial_periods
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_row ledger.driver_financial_periods%rowtype;
  v_closed text;
begin
  select * into v_row
  from ledger.driver_financial_periods
  where driver_id = p_driver and period_anchor = p_week
    and (organization_id = p_org or organization_id is null)
  for update;
  if not found then
    raise exception 'That week was not found for this driver.' using errcode = 'P0001', hint = 'PERIOD_NOT_FOUND';
  end if;
  v_closed := fleet.driver_week_closed(p_org, v_row);
  if v_closed is not null then
    raise exception 'The week of % is closed.', to_char(p_week, 'FMDD Mon YYYY')
      using errcode = 'P0001', hint = case v_closed when 'locked' then 'PERIOD_LOCKED' else 'PERIOD_FROZEN' end;
  end if;
  if p_row_version is not null and v_row.row_version <> p_row_version then
    raise exception 'This week was updated by someone else. Refresh and try again.' using errcode = 'P0001', hint = 'STALE_RESIDUAL';
  end if;
  if exists (
    select 1 from ledger.settlement_movements m
    where m.organization_id = p_org and m.driver_id = p_driver and m.period_anchor = p_week
      and (m.metadata ->> 'walletPending') = 'true'
  ) then
    raise exception 'This week is still updating. Try again in a moment.' using errcode = 'P0001', hint = 'WEEK_UPDATING';
  end if;
  return v_row;
end;
$function$;

-- Links a bank line to money already logged, when the amounts are the same. No balance changes.
create or replace function fleet.link_driver_transfer(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_org uuid := (p ->> 'org')::uuid;
  v_line_id uuid := (p ->> 'lineId')::uuid;
  v_payment uuid := nullif(p ->> 'paymentId', '')::uuid;
  v_actor text := nullif(p ->> 'actor', '');
  v_pay fleet.driver_payments%rowtype;
  v_line fleet.statement_lines%rowtype;
  v_sum bigint := 0;
  v_driver text;
begin
  if v_payment is not null then
    select * into v_pay from fleet.driver_payments where organization_id = v_org and id = v_payment for update;
    if not found or v_pay.status <> 'posted' or v_pay.amount_minor = 0 then
      raise exception 'That driver payment was not found, or it was reversed.' using errcode = 'P0001', hint = 'PAYMENT_NOT_FOUND';
    end if;
  else
    v_payment := fleet.group_driver_movements(v_org, p -> 'movementIds', v_line_id::text, v_actor);
    select * into v_pay from fleet.driver_payments where id = v_payment;
  end if;
  v_sum := v_pay.amount_minor;
  v_driver := v_pay.driver_id;

  v_line := fleet.lock_open_bank_line(v_org, v_line_id);
  if round(v_line.amount * 100) <> v_sum then
    raise exception 'The driver payment is %, but this deposit is %.',
      to_char(v_sum / 100.0, 'FM999,999,990.00'), to_char(v_line.amount, 'FM999,999,990.00')
      using errcode = 'P0001', hint = 'AMOUNT_MISMATCH';
  end if;

  if v_pay.source = 'line' then
    -- The money belongs to this line now, so the line it was first logged from is free again.
    update fleet.driver_payments set source_id = v_line_id::text where id = v_payment;
  end if;
  perform fleet.link_bank_line(v_org, v_line_id, 'driver_transfer', v_payment::text, v_actor);
  return jsonb_build_object('paymentId', v_payment, 'driverId', v_driver);
exception when unique_violation then
  raise exception 'A driver payment logged from this line is still saved. Link that one, or reverse it first.'
    using errcode = 'P0001', hint = 'ALREADY_LOGGED';
end;
$function$;

-- Brings a payment already confirmed to what the bank shows, in one save (docs/plans/driver-transfer-results.md rule 5).
-- p: org, actor, paymentId or movementIds[], seenAmountMinor, and one of
--    lineId          the money-in line; its amount is what arrived
--    sentBackLineId  the money-out line: the bank sent the whole payment back
--    neither         the money never came
--    reason          for the last two: the driver sees it
-- Over: the extra is kept. Short: kept money first, then open weeks, then a correction on the driver's open week
-- for what closed weeks took. A closed week itself is never touched.
create or replace function fleet.settle_driver_transfer(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_org uuid := (p ->> 'org')::uuid;
  v_actor text := nullif(p ->> 'actor', '');
  v_actor_id uuid := case when p ->> 'actor' ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' then (p ->> 'actor')::uuid end;
  v_line_id uuid := nullif(p ->> 'lineId', '')::uuid;
  v_back_id uuid := nullif(p ->> 'sentBackLineId', '')::uuid;
  v_reason text := btrim(coalesce(p ->> 'reason', ''));
  v_id uuid := nullif(p ->> 'paymentId', '')::uuid;
  v_pay fleet.driver_payments%rowtype;
  v_line fleet.statement_lines%rowtype;
  v_week ledger.driver_financial_periods%rowtype;
  v_land ledger.driver_financial_periods%rowtype;
  v_new bigint := 0;
  v_gap bigint;
  v_left bigint;
  v_cut bigint;
  v_kept bigint;
  v_owed_back bigint := 0;
  v_closed_driver text;
  v_open uuid[] := '{}';
  v_whole boolean;
  v_move uuid;
  v_words text;
  v_lines jsonb;
  v_moves jsonb := '[]'::jsonb;
  v_weeks jsonb;
  r record;
begin
  if v_line_id is not null and v_back_id is not null then
    raise exception 'Pick the bank payment.' using errcode = 'P0001', hint = 'INVALID_TRANSFER';
  end if;
  if v_line_id is null and length(v_reason) not between 3 and 200 then
    raise exception 'Say why, in 3 to 200 letters. The driver sees it.' using errcode = 'P0001', hint = 'REASON_REQUIRED';
  end if;
  if v_id is null then
    v_id := fleet.group_driver_movements(v_org, p -> 'movementIds', coalesce(v_line_id, v_back_id, gen_random_uuid())::text, v_actor);
  end if;
  select * into v_pay from fleet.driver_payments where organization_id = v_org and id = v_id;
  if not found or v_pay.status <> 'posted' then
    raise exception 'That driver payment was not found, or it was reversed.' using errcode = 'P0001', hint = 'PAYMENT_NOT_FOUND';
  end if;

  -- Weeks first, oldest first, then the payment, then its lines: the same order as every other save.
  for r in
    select pt.movement_id, pt.week_start, m.driver_id from fleet.driver_payment_parts pt
    join ledger.settlement_movements m on m.id = pt.movement_id
    where pt.payment_id = v_id order by pt.week_start, m.driver_id
  loop
    select * into v_week from ledger.driver_financial_periods w
    where w.driver_id = r.driver_id and w.period_anchor = r.week_start and (w.organization_id = v_org or w.organization_id is null)
    for update;
    if found and fleet.driver_week_closed(v_org, v_week) is null then
      perform fleet.lock_driver_week(v_org, r.driver_id, r.week_start);
      v_open := v_open || r.movement_id;
    else
      v_closed_driver := r.driver_id;
    end if;
  end loop;
  if v_closed_driver is not null then
    select * into v_land from ledger.driver_financial_periods w
    where w.organization_id = v_org and w.driver_id = v_closed_driver and fleet.driver_week_closed(v_org, w) is null
      and coalesce(w.metadata -> 'financeCore' ->> 'balanceMovedTo', '') = ''
      and coalesce(w.metadata -> 'financeCore' ->> 'legacyCleanup', '') = ''
    order by w.period_anchor desc limit 1;
    if found then v_land := fleet.lock_driver_week(v_org, v_closed_driver, v_land.period_anchor); end if;
  end if;

  select * into v_pay from fleet.driver_payments where id = v_id for update;
  if v_pay.status <> 'posted' or v_pay.amount_minor = 0
     or v_pay.amount_minor <> coalesce((p ->> 'seenAmountMinor')::bigint, -1) then
    raise exception 'This payment was just changed by someone else. Refresh and try again.' using errcode = 'P0001', hint = 'STALE_RESIDUAL';
  end if;
  if (select count(*) from fleet.driver_payment_parts where payment_id = v_id and movement_id = any (v_open))
     <> cardinality(v_open) then
    raise exception 'This payment was just changed by someone else. Refresh and try again.' using errcode = 'P0001', hint = 'STALE_RESIDUAL';
  end if;

  if v_line_id is not null then
    v_line := fleet.lock_open_bank_line(v_org, v_line_id);
    v_new := round(v_line.amount * 100)::bigint;
    if v_new <= 0 then
      raise exception 'Only money coming in can be a driver payment.' using errcode = 'P0001', hint = 'WRONG_WAY';
    end if;
    if exists (select 1 from fleet.statement_lines l where l.organization_id = v_org and l.link_type = 'driver_transfer' and l.link_id = v_id::text) then
      raise exception 'That driver payment is already linked to another bank line.' using errcode = 'P0001', hint = 'ALREADY_LINKED';
    end if;
  elsif v_back_id is not null then
    v_line := fleet.lock_open_bank_line(v_org, v_back_id);
    if v_line.amount >= 0 then
      raise exception 'Only money going out can be a payment sent back.' using errcode = 'P0001', hint = 'WRONG_WAY';
    end if;
    if round(-v_line.amount * 100)::bigint <> v_pay.amount_minor then
      raise exception 'The driver payment is %, but this is %.', to_char(v_pay.amount_minor / 100.0, 'FM999,999,990.00'),
        to_char(-v_line.amount, 'FM999,999,990.00') using errcode = 'P0001', hint = 'AMOUNT_MISMATCH';
    end if;
  elsif exists (select 1 from fleet.statement_lines l where l.organization_id = v_org and l.link_type = 'driver_transfer' and l.link_id = v_id::text) then
    raise exception 'The bank shows this payment. Unlink it first if that is wrong.' using errcode = 'P0001', hint = 'ALREADY_LINKED';
  end if;
  v_gap := v_new - v_pay.amount_minor;
  if v_gap = 0 then
    raise exception 'The amounts are the same. Link them.' using errcode = 'P0001', hint = 'INVALID_TRANSFER';
  end if;

  -- Its weeks as they are now, for the driver's message.
  select coalesce(jsonb_agg(jsonb_build_object('week', x.week_start, 'owedMinor', x.part) order by x.week_start),
    jsonb_build_array(jsonb_build_object('week', date_trunc('week', v_pay.paid_on)::date, 'owedMinor', v_pay.amount_minor))) into v_weeks
  from (select week_start, sum(amount_minor)::bigint as part from fleet.driver_payment_parts where payment_id = v_id group by week_start) x;

  v_kept := v_pay.kept_minor;
  if v_gap > 0 then
    v_kept := v_kept + v_gap;
  else
    v_left := -v_gap;
    v_cut := least(v_kept, v_left);
    v_kept := v_kept - v_cut;
    v_left := v_left - v_cut;
    -- Nothing stays anywhere: the payment ends as a plain reversal, its weeks kept for the record.
    v_whole := v_new = 0 and v_closed_driver is null and v_pay.returned_minor = 0 and v_pay.short_minor = 0;
    perform set_config('fleet.reversing_transfer', 'on', true);
    for r in
      select pt.week_start, pt.amount_minor as part, m.* from fleet.driver_payment_parts pt
      join ledger.settlement_movements m on m.id = pt.movement_id
      where pt.payment_id = v_id order by (pt.movement_id = any (v_open)) desc, pt.week_start desc, pt.movement_id
    loop
      exit when v_left <= 0;
      v_cut := least(r.part, v_left);
      v_left := v_left - v_cut;
      if not (r.id = any (v_open)) then
        v_owed_back := v_owed_back + v_cut;
        continue;
      end if;
      update ledger.settlement_movements
      set status = 'void',
          metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('voidedAt', now(),
            'voidReason', case when v_new > 0 then 'The bank shows another amount' else v_reason end, 'voidedBy', v_actor, 'walletPending', true)
      where id = r.id;
      insert into ledger.settlement_movements (
        organization_id, driver_id, period_anchor, kind, amount_minor, method, reference, reason, actor_id,
        idempotency_key, reverses_movement_id, status, source_transaction_id, metadata
      ) values (
        v_org, r.driver_id, r.period_anchor, 'reverse', r.amount_minor, r.method, r.reference,
        case when v_new > 0 then 'The bank shows another amount' else v_reason end, v_actor_id,
        'driver-transfer-reverse:' || r.id, r.id, 'posted', r.source_transaction_id,
        jsonb_build_object('reversedKind', 'collect', 'driverPaymentId', v_id)
      );
      v_moves := v_moves || jsonb_build_object('id', r.id, 'week', r.period_anchor, 'amountMinor', -r.amount_minor);
      if not v_whole then
        delete from fleet.driver_payment_parts where payment_id = v_id and movement_id = r.id;
      end if;
      if r.part > v_cut then
        v_move := gen_random_uuid();
        insert into ledger.settlement_movements (
          id, organization_id, driver_id, period_anchor, kind, amount_minor, method, reference, reason, actor_id,
          idempotency_key, approval_state, status, source_transaction_id, metadata
        ) values (
          v_move, v_org, r.driver_id, r.period_anchor, 'collect', r.part - v_cut, r.method, r.reference, r.reason, v_actor_id,
          'driver-transfer-fixed:' || v_move, 'none', 'posted', v_move::text,
          jsonb_build_object('paidOn', v_pay.paid_on, 'driverPaymentId', v_id, 'dualWriteTxId', v_move, 'walletPending', true, 'fixedFrom', r.id)
        );
        insert into fleet.driver_payment_parts (payment_id, movement_id, week_start, amount_minor)
        values (v_id, v_move, r.week_start, r.part - v_cut);
        v_moves := v_moves || jsonb_build_object('id', v_move, 'week', r.period_anchor, 'amountMinor', r.part - v_cut);
      end if;
      update ledger.driver_financial_periods set row_version = row_version + 1
      where driver_id = r.driver_id and period_anchor = r.period_anchor and (organization_id = v_org or organization_id is null);
    end loop;
    perform set_config('fleet.reversing_transfer', '', true);
    if v_left > 0 then
      raise exception 'Some of this money was already given back to the driver. Take that back first.' using errcode = 'P0001', hint = 'GIVEN_BACK';
    end if;

    if v_owed_back > 0 then
      if v_land.id is null then
        raise exception 'That week is closed and the driver has no open week to put the shortage on.' using errcode = 'P0001', hint = 'NO_OPEN_WEEK';
      end if;
      v_words := 'Bank transfer of ' || to_char(v_pay.paid_on, 'FMDD Mon') || ': J$' || to_char(v_owed_back / 100.0, 'FM999,999,990.00')
        || case when v_new > 0 then ' short' else ' did not stay in the bank' end;
      v_move := gen_random_uuid();
      insert into ledger.settlement_movements (
        id, organization_id, driver_id, period_anchor, kind, amount_minor, reason, actor_id, idempotency_key, status, metadata
      ) values (
        v_move, v_org, v_closed_driver, v_land.period_anchor, 'correction', -v_owed_back, v_words, v_actor_id,
        'driver-transfer-short:' || v_move, 'posted',
        jsonb_build_object('kind', 'bank_shortage', 'driverPaymentId', v_id, 'walletPending', true)
      );
      -- The line the week adds up (settlement_corrections.ts keeps the same shape).
      v_lines := case when jsonb_typeof(v_land.metadata -> 'financeCore' -> 'correctionLines') = 'array'
        then v_land.metadata -> 'financeCore' -> 'correctionLines' else '[]'::jsonb end
        || jsonb_build_object('kind', 'bank_shortage', 'sourceWeek', v_land.period_anchor, 'amount', -v_owed_back / 100.0,
          'sentence', v_words, 'offsetId', v_move);
      update ledger.driver_financial_periods
      set row_version = row_version + 1, updated_at = now(),
          metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('financeCore',
            coalesce(metadata -> 'financeCore', '{}'::jsonb) || jsonb_build_object('correctionLines', v_lines,
              'postedAdjustments', (select round(sum((x ->> 'amount')::numeric), 2) from jsonb_array_elements(v_lines) x)))
      where id = v_land.id;
      v_moves := v_moves || jsonb_build_object('id', v_move, 'week', v_land.period_anchor, 'amountMinor', -v_owed_back);
    end if;
  end if;

  if coalesce(v_whole, false) then
    update fleet.driver_payment_parts set posted = false where payment_id = v_id;
    update fleet.driver_payments
    set status = 'reversed', kept_minor = v_kept, reversed_reason = v_reason, reversed_at = now(), reversed_by = v_actor,
        sent_back_at = case when v_back_id is not null then now() end
    where id = v_id;
  else
    update fleet.driver_payments
    set amount_minor = v_new, kept_minor = v_kept, short_minor = short_minor + v_owed_back,
        logged_minor = coalesce(logged_minor, v_pay.amount_minor),
        sent_back_at = case when v_new = 0 then now() end,
        -- Unlinking a corrected payment keeps it: a group made for one link would end with it.
        source = case when source = 'existing' and v_line_id is not null then 'line' else source end,
        source_id = case when source <> 'notice' and v_line_id is not null then v_line_id::text else source_id end
    where id = v_id;
  end if;

  if v_line_id is not null then
    perform fleet.link_bank_line(v_org, v_line_id, 'driver_transfer', v_id::text, v_actor, 'correction', v_gap / 100.0,
      'Logged as J$' || to_char(v_pay.amount_minor / 100.0, 'FM999,999,990.00'));
  else
    if v_back_id is not null then
      perform fleet.link_bank_line(v_org, v_back_id, 'driver_sent_back', v_id::text, v_actor);
    end if;
    update fleet.driver_payment_notices
    set status = 'not_received', payment_id = null, reason = v_reason, answered_by = v_actor, answered_at = now(), driver_seen_at = null
    where organization_id = v_org and payment_id = v_id;
    if not found then
      -- Logged by the fleet, so the driver never sent a message: they are told all the same.
      insert into fleet.driver_payment_notices (organization_id, driver_id, weeks, amount_minor, sent_on, client_key, status, reason, answered_by, answered_at)
      select v_org, d.id, v_weeks, v_pay.amount_minor, v_pay.paid_on, 'bank-' || v_id, 'not_received', v_reason, v_actor, now()
      from fleet.drivers d
      where d.organization_id = v_org::text and (d.id = v_pay.driver_id or d.payload_json ->> 'driverId' = v_pay.driver_id)
      order by (d.id = v_pay.driver_id) desc, d.id limit 1
      on conflict do nothing;
    end if;
  end if;
  -- An answer the driver already opened now says something else.
  if v_line_id is not null then
    update fleet.driver_payment_notices set driver_seen_at = null where organization_id = v_org and payment_id = v_id;
  end if;
  return jsonb_build_object('paymentId', v_id, 'driverId', v_pay.driver_id, 'amountMinor', v_new, 'gapMinor', v_gap, 'keptMinor', v_kept,
    'correctionWeek', case when v_owed_back > 0 then v_land.period_anchor end, 'correctionMinor', v_owed_back, 'movements', v_moves);
exception when unique_violation then
  raise exception 'That bank payment is already used by another driver payment.' using errcode = 'P0001', hint = 'ALREADY_LINKED';
end;
$function$;

-- As before; acceptAmount = the person saw that the driver said another amount (docs/plans/driver-transfer-results.md rule 3).
create or replace function fleet.post_driver_transfer(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_org uuid := (p ->> 'org')::uuid;
  v_driver text := btrim(coalesce(p ->> 'driverId', ''));
  v_amount bigint := (p ->> 'amountMinor')::bigint;
  v_kept bigint := coalesce((p ->> 'keptMinor')::bigint, 0);
  v_paid date := (p ->> 'paidOn')::date;
  v_line_id uuid := nullif(p ->> 'lineId', '')::uuid;
  v_actor text := nullif(p ->> 'actor', '');
  v_actor_id uuid := case when p ->> 'actor' ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' then (p ->> 'actor')::uuid end;
  v_today date := (now() at time zone 'America/Jamaica')::date;
  v_payment uuid := gen_random_uuid();
  v_line fleet.statement_lines%rowtype;
  v_note fleet.driver_payment_notices%rowtype;
  v_period ledger.driver_financial_periods%rowtype;
  v_owed bigint;
  v_part bigint;
  v_sum bigint := 0;
  v_move uuid;
  v_moves jsonb := '[]'::jsonb;
  w jsonb;
begin
  if v_org is null or v_driver = '' or v_amount is null or v_amount <= 0 or v_kept < 0 or v_paid is null
     or coalesce(p ->> 'source', '') not in ('line', 'notice') or coalesce(p ->> 'sourceId', '') = ''
     or jsonb_typeof(coalesce(p -> 'weeks', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p -> 'weeks', '[]'::jsonb)) > 60 then
    raise exception 'The payment details are not complete.' using errcode = 'P0001', hint = 'INVALID_TRANSFER';
  end if;
  if v_paid > v_today or v_paid < v_today - 800 then
    raise exception 'Check the payment day.' using errcode = 'P0001', hint = 'INVALID_DAY';
  end if;
  if not exists (
    select 1 from fleet.drivers d
    where d.organization_id = v_org::text and (d.id = v_driver or d.payload_json ->> 'driverId' = v_driver)
  ) then
    raise exception 'That driver is not in this company.' using errcode = 'P0001', hint = 'DRIVER_NOT_FOUND';
  end if;

  insert into fleet.driver_payments (id, organization_id, driver_id, amount_minor, kept_minor, paid_on, source, source_id, created_by)
  values (v_payment, v_org, v_driver, v_amount, v_kept, v_paid, p ->> 'source', p ->> 'sourceId', v_actor);

  for w in select value from jsonb_array_elements(coalesce(p -> 'weeks', '[]'::jsonb)) order by (value ->> 'week')::date
  loop
    v_part := (w ->> 'amountMinor')::bigint;
    if v_part is null or v_part <= 0 then
      raise exception 'Every week needs an amount above zero.' using errcode = 'P0001', hint = 'INVALID_TRANSFER';
    end if;
    v_period := fleet.lock_driver_week(v_org, v_driver, (w ->> 'week')::date, (w ->> 'rowVersion')::integer);
    v_owed := greatest(0, round(-v_period.settlement_amount * 100))::bigint;
    if w ->> 'owedMinor' is not null and v_owed <> (w ->> 'owedMinor')::bigint then
      raise exception 'What the driver owes just changed. Check the weeks again.' using errcode = 'P0001', hint = 'STALE_RESIDUAL';
    end if;
    if v_part > v_owed then
      raise exception 'That is more than the week of % owes.', to_char((w ->> 'week')::date, 'FMDD Mon YYYY')
        using errcode = 'P0001', hint = 'OVER_OWED';
    end if;
    v_sum := v_sum + v_part;
    v_move := gen_random_uuid();
    insert into ledger.settlement_movements (
      id, organization_id, driver_id, period_anchor, kind, amount_minor, method, reference, reason, actor_id,
      idempotency_key, approval_state, status, source_transaction_id, metadata
    ) values (
      v_move, v_org, v_driver, (w ->> 'week')::date, 'collect', v_part,
      coalesce(nullif(p ->> 'method', ''), 'Bank Transfer'), nullif(p ->> 'reference', ''), nullif(p ->> 'reason', ''), v_actor_id,
      'driver-transfer:' || v_payment || ':' || (w ->> 'week'), 'none', 'posted', v_move::text,
      jsonb_build_object('paidOn', v_paid, 'driverPaymentId', v_payment, 'dualWriteTxId', v_move, 'walletPending', true)
    );
    insert into fleet.driver_payment_parts (payment_id, movement_id, week_start, amount_minor)
    values (v_payment, v_move, (w ->> 'week')::date, v_part);
    update ledger.driver_financial_periods set row_version = row_version + 1 where id = v_period.id;
    v_moves := v_moves || jsonb_build_object('id', v_move, 'week', w ->> 'week', 'amountMinor', v_part);
  end loop;

  if v_sum + v_kept <> v_amount then
    raise exception 'The weeks and the kept money must add up to the payment.' using errcode = 'P0001', hint = 'DOES_NOT_ADD_UP';
  end if;

  if v_line_id is not null then
    v_line := fleet.lock_open_bank_line(v_org, v_line_id);
    if round(v_line.amount * 100) <> v_amount then
      raise exception 'The payment is not the same amount as the bank line.' using errcode = 'P0001', hint = 'AMOUNT_MISMATCH';
    end if;
    perform fleet.link_bank_line(v_org, v_line_id, 'driver_transfer', v_payment::text, v_actor);
  elsif p ->> 'source' = 'line' then
    raise exception 'Pick the bank payment.' using errcode = 'P0001', hint = 'INVALID_TRANSFER';
  end if;

  if p ->> 'source' = 'notice' then
    v_note := fleet.lock_waiting_notice(v_org, (p ->> 'sourceId')::uuid);
    if v_note.driver_id <> v_driver and not exists (
      select 1 from fleet.drivers d
      where d.organization_id = v_org::text
        and v_note.driver_id in (d.id, d.payload_json ->> 'driverId') and v_driver in (d.id, d.payload_json ->> 'driverId')
    ) then
      raise exception 'That message is from another driver.' using errcode = 'P0001', hint = 'NOTICE_NOT_FOUND';
    end if;
    -- Another amount than the driver said is saved only when the person was shown both.
    if v_note.amount_minor is not null and v_note.amount_minor <> v_amount and p ->> 'acceptAmount' is distinct from 'true' then
      raise exception 'The driver said they sent %.', to_char(v_note.amount_minor / 100.0, 'FM999,999,990.00')
        using errcode = 'P0001', hint = 'AMOUNT_MISMATCH';
    end if;
    update fleet.driver_payment_notices
    set status = 'received', payment_id = v_payment, reason = null, answered_by = v_actor, answered_at = now(), driver_seen_at = null
    where id = v_note.id;
    if v_line_id is not null and v_note.amount_minor is not null and v_note.amount_minor <> v_amount then
      update fleet.statement_lines
      set difference_label = 'correction', difference_amount = (v_amount - v_note.amount_minor) / 100.0,
          difference_note = 'The driver said J$' || to_char(v_note.amount_minor / 100.0, 'FM999,999,990.00')
      where id = v_line_id;
    end if;
  end if;

  return jsonb_build_object('paymentId', v_payment, 'driverId', v_driver, 'keptMinor', v_kept, 'movements', v_moves);
exception when unique_violation then
  if p ->> 'source' = 'notice' then
    raise exception 'Someone already answered this.' using errcode = 'P0001', hint = 'ALREADY_ANSWERED';
  end if;
  raise exception 'A driver payment was already logged from this. Link that one, or reverse it first.'
    using errcode = 'P0001', hint = 'ALREADY_LOGGED';
end;
$function$;

create or replace function fleet.unlink_driver_line(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_org uuid := (p ->> 'org')::uuid;
  v_actor text := nullif(p ->> 'actor', '');
  v_line fleet.statement_lines%rowtype;
  v_pay fleet.driver_payments%rowtype;
  v_back bigint;
begin
  select * into v_line from fleet.statement_lines where organization_id = v_org and id = (p ->> 'lineId')::uuid;
  if not found or v_line.link_type is null or v_line.link_type not in ('driver_transfer', 'driver_payout', 'driver_return', 'driver_sent_back') then
    raise exception 'This payment is not linked to a driver.' using errcode = 'P0001', hint = 'NOT_LINKED';
  end if;
  if v_line.link_type in ('driver_transfer', 'driver_return', 'driver_sent_back') then
    -- The payment is locked before the line, the same order as every other save here.
    select * into v_pay from fleet.driver_payments where organization_id = v_org and id = v_line.link_id::uuid for update;
  end if;
  perform 1 from fleet.statement_lines
  where id = v_line.id and link_type = v_line.link_type and link_id = v_line.link_id for update;
  if not found then
    raise exception 'This payment was changed by someone else. Refresh and try again.' using errcode = 'P0001', hint = 'LINE_HANDLED';
  end if;
  if v_line.link_type = 'driver_transfer' and v_pay.source = 'existing' and v_pay.status = 'posted' then
    update fleet.driver_payment_parts set posted = false where payment_id = v_pay.id;
    update fleet.driver_payments
    set status = 'reversed', reversed_reason = 'Unlinked from the bank payment', reversed_at = now(), reversed_by = v_actor
    where id = v_pay.id;
  elsif v_line.link_type = 'driver_return' and v_pay.status = 'posted' then
    v_back := least(v_pay.returned_minor, round(abs(v_line.amount) * 100)::bigint);
    update fleet.driver_payments
    set returned_minor = returned_minor - v_back, kept_minor = kept_minor + v_back
    where id = v_pay.id;
  end if;
  update fleet.statement_lines
  set status = 'to_review', link_type = null, link_id = null, suggestion = null, review_note = null,
      difference_label = null, difference_amount = null, difference_note = null,
      decided_by = v_actor, decided_at = now()
  where id = v_line.id;
  return jsonb_build_object('ok', true, 'linkType', v_line.link_type, 'linkId', v_line.link_id);
end;
$function$;

-- As before, but a payment with money taken back on another week is never simply reversed.
create or replace function fleet.reverse_driver_transfer(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_org uuid := (p ->> 'org')::uuid;
  v_id uuid := (p ->> 'paymentId')::uuid;
  v_reason text := btrim(coalesce(p ->> 'reason', ''));
  v_actor text := nullif(p ->> 'actor', '');
  v_actor_id uuid := case when p ->> 'actor' ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' then (p ->> 'actor')::uuid end;
  v_pay fleet.driver_payments%rowtype;
  v_period ledger.driver_financial_periods%rowtype;
  v_moves jsonb := '[]'::jsonb;
  v_parts integer;
  r record;
begin
  if length(v_reason) < 3 then
    raise exception 'Say why (a few words).' using errcode = 'P0001', hint = 'REASON_REQUIRED';
  end if;
  select * into v_pay from fleet.driver_payments where organization_id = v_org and id = v_id;
  if not found then
    raise exception 'That driver payment was not found.' using errcode = 'P0001', hint = 'PAYMENT_NOT_FOUND';
  end if;
  if v_pay.status = 'reversed' then
    return jsonb_build_object('paymentId', v_id, 'driverId', v_pay.driver_id, 'already', true, 'movements', v_moves);
  end if;
  if v_pay.short_minor > 0 or v_pay.amount_minor = 0 then
    raise exception 'This payment was corrected from the bank. Say it never came in Bank & Cards.' using errcode = 'P0001', hint = 'CORRECTED';
  end if;
  select count(*) into v_parts from fleet.driver_payment_parts where payment_id = v_id;
  perform set_config('fleet.reversing_transfer', 'on', true);

  -- Weeks first, oldest first, then the payment, then its lines.
  for r in
    select distinct pt.week_start, m.driver_id from fleet.driver_payment_parts pt
    join ledger.settlement_movements m on m.id = pt.movement_id
    where pt.payment_id = v_id order by pt.week_start, m.driver_id
  loop
    v_period := fleet.lock_driver_week(v_org, r.driver_id, r.week_start);
    update ledger.driver_financial_periods set row_version = row_version + 1 where id = v_period.id;
  end loop;
  select * into v_pay from fleet.driver_payments where id = v_id for update;
  if v_pay.status = 'reversed' then
    return jsonb_build_object('paymentId', v_id, 'driverId', v_pay.driver_id, 'already', true, 'movements', v_moves);
  end if;
  if v_parts <> (select count(*) from fleet.driver_payment_parts where payment_id = v_id) then
    raise exception 'This payment was just changed by someone else. Try again.' using errcode = 'P0001', hint = 'STALE_RESIDUAL';
  end if;

  for r in
    select m.* from fleet.driver_payment_parts pt
    join ledger.settlement_movements m on m.id = pt.movement_id
    where pt.payment_id = v_id order by pt.week_start
  loop
    update ledger.settlement_movements
    set status = 'void',
        metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
          'voidedAt', now(), 'voidReason', v_reason, 'voidedBy', v_actor, 'walletPending', true)
    where id = r.id;
    insert into ledger.settlement_movements (
      organization_id, driver_id, period_anchor, kind, amount_minor, method, reference, reason, actor_id,
      idempotency_key, reverses_movement_id, status, source_transaction_id, metadata
    ) values (
      v_org, r.driver_id, r.period_anchor, 'reverse', r.amount_minor, r.method, r.reference, v_reason, v_actor_id,
      'driver-transfer-reverse:' || r.id, r.id, 'posted', r.source_transaction_id,
      jsonb_build_object('reversedKind', 'collect', 'driverPaymentId', v_id)
    );
    v_moves := v_moves || jsonb_build_object('id', r.id, 'week', r.period_anchor, 'amountMinor', r.amount_minor);
  end loop;

  update fleet.driver_payment_parts set posted = false where payment_id = v_id;
  update fleet.driver_payments
  set status = 'reversed', reversed_reason = left(v_reason, 300), reversed_at = now(), reversed_by = v_actor
  where id = v_id;
  update fleet.statement_lines
  set status = 'to_review', link_type = null, link_id = null, suggestion = null,
      difference_label = null, difference_amount = null, difference_note = null,
      review_note = left('The driver payment was reversed: ' || v_reason, 300), decided_by = null, decided_at = null
  where organization_id = v_org and link_type in ('driver_transfer', 'driver_return') and link_id = v_id::text;
  -- The driver's "I sent it" waits for an answer again, with the reason.
  update fleet.driver_payment_notices
  set status = 'sent', payment_id = null, answered_by = null, answered_at = null, driver_seen_at = null, reason = left(v_reason, 200)
  where organization_id = v_org and payment_id = v_id;
  perform set_config('fleet.reversing_transfer', '', true);
  return jsonb_build_object('paymentId', v_id, 'driverId', v_pay.driver_id, 'paidOn', v_pay.paid_on, 'movements', v_moves);
end;
$function$;

create or replace function fleet.bank_driver_match_pool(p_org uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_out jsonb;
begin
  if p_org is null or p_from is null or p_to is null or p_to < p_from or p_to - p_from > 200 then
    raise exception 'bank_driver_match_pool requires a company and a date range of 200 days or fewer';
  end if;
  with moves as (
    select m.id, m.driver_id, m.period_anchor, m.kind, m.amount_minor, m.method, m.reference, m.status, m.approval_state,
      fleet.movement_day(m.metadata, m.created_at) as paid_on,
      coalesce(btrim(m.method), '') <> '' and lower(btrim(m.method)) <> 'cash' as by_bank
    from ledger.settlement_movements m
    where m.organization_id = p_org
      and m.kind in ('collect', 'pay')
      and m.status in ('posted', 'pending')
      and not exists (select 1 from ledger.settlement_movements r where r.reverses_movement_id = m.id)
  )
  select jsonb_build_object(
    'collects', (
      select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'driverId', m.driver_id, 'week', m.period_anchor,
        'amountMinor', m.amount_minor, 'paidOn', m.paid_on, 'method', m.method, 'reference', m.reference, 'byBank', m.by_bank)
        order by m.paid_on, m.id), '[]'::jsonb)
      from moves m
      where m.kind = 'collect' and m.status = 'posted' and m.paid_on between p_from and p_to
        and not exists (select 1 from fleet.driver_payment_parts pt where pt.movement_id = m.id and pt.posted)
    ),
    'payouts', (
      select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'driverId', m.driver_id, 'week', m.period_anchor,
        'amountMinor', m.amount_minor, 'paidOn', m.paid_on, 'method', m.method, 'reference', m.reference,
        'waiting', m.status = 'pending', 'byBank', m.by_bank) order by m.paid_on, m.id), '[]'::jsonb)
      from moves m
      where m.kind = 'pay' and m.approval_state in ('none', 'approved') and m.paid_on between p_from and p_to
        and lower(coalesce(m.method, '')) <> 'cash'
        and not exists (
          select 1 from fleet.statement_lines l
          where l.organization_id = p_org and l.link_type = 'driver_payout' and l.link_id = m.id::text
        )
    ),
    'transfers', (
      select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'driverId', t.driver_id, 'amountMinor', t.amount_minor,
        'keptMinor', t.kept_minor, 'paidOn', t.paid_on,
        'weeks', (select coalesce(jsonb_agg(jsonb_build_object('week', pt.week_start, 'amountMinor', pt.amount_minor) order by pt.week_start), '[]'::jsonb)
          from fleet.driver_payment_parts pt where pt.payment_id = t.id)) order by t.paid_on, t.id), '[]'::jsonb)
      from fleet.driver_payments t
      where t.organization_id = p_org and t.status = 'posted' and t.amount_minor > 0 and t.paid_on between p_from and p_to
        and not exists (
          select 1 from fleet.statement_lines l
          where l.organization_id = p_org and l.link_type = 'driver_transfer' and l.link_id = t.id::text
        )
    ),
    'kept', (
      select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'driverId', t.driver_id, 'keptMinor', t.kept_minor, 'paidOn', t.paid_on)
        order by t.paid_on, t.id), '[]'::jsonb)
      from fleet.driver_payments t
      where t.organization_id = p_org and t.status = 'posted' and t.kept_minor > 0
    ),
    'owes', (
      select coalesce(jsonb_agg(jsonb_build_object('driverId', w.driver_id, 'week', w.week,
        'owedMinor', w.owed_minor, 'rowVersion', w.row_version) order by w.driver_id, w.week), '[]'::jsonb)
      from fleet.driver_open_owed(p_org) w
    ),
    -- Every "I sent it" still waiting (at most 3 a driver).
    'notices', (
      select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'driverId', n.driver_id, 'amountMinor', n.amount_minor,
        'sentOn', n.sent_on, 'weeks', n.weeks, 'code', n.reference_code) order by n.sent_on, n.id), '[]'::jsonb)
      from fleet.driver_payment_notices n
      where n.organization_id = p_org and n.status = 'sent'
    ),
    'drivers', (
      select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'otherId', d.payload_json ->> 'driverId',
        'name', coalesce(nullif(btrim(d.name), ''), d.payload_json ->> 'name', ''), 'code', c.code) order by d.id), '[]'::jsonb)
      from fleet.drivers d
      left join fleet.driver_reference_codes c on c.organization_id = p_org and c.driver_id = d.id
      where d.organization_id = p_org::text
    )
  ) into v_out;
  return v_out;
end;
$function$;

-- "Not in the bank": now with drivers' waiting messages, and two stages. 'yet' = the statements cover the 3 days after
-- it; 'missing' = the 10 days after it. A bank account counts only from the day its first statement starts, so a new
-- account with no statement yet hides nothing.
create or replace function fleet.bank_payments_not_seen(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_out jsonb;
begin
  if p_org is null then
    raise exception 'bank_payments_not_seen requires a company';
  end if;

  with accounts as (
    select range_agg(daterange(u.period_from, u.period_to, '[]')) as days, min(u.period_from) as since
    from fleet.money_accounts a
    join fleet.statement_uploads u on u.organization_id = p_org and u.account_id = a.id and u.period_from <= u.period_to
    where a.organization_id = p_org and a.kind = 'bank' and a.is_active
    group by a.id
  ),
  moves as (
    select m.id, m.driver_id, m.period_anchor, m.kind, m.amount_minor, m.reference, m.status,
      fleet.movement_day(m.metadata, m.created_at) as paid_on
    from ledger.settlement_movements m
    where m.organization_id = p_org
      and m.kind in ('collect', 'pay')
      and coalesce(btrim(m.method), '') <> '' and lower(btrim(m.method)) <> 'cash'
      and (m.status = 'posted' or (m.kind = 'pay' and m.status = 'pending'))
      and m.approval_state in ('none', 'approved')
      and not exists (select 1 from ledger.settlement_movements r where r.reverses_movement_id = m.id)
  ),
  missing as (
    select 'collect' as kind, m.id, m.driver_id, m.amount_minor, m.paid_on, m.reference, false as waiting,
      jsonb_build_array(m.period_anchor) as weeks
    from moves m
    where m.kind = 'collect'
      and not exists (select 1 from fleet.driver_payment_parts pt where pt.movement_id = m.id and pt.posted)
    union all
    select 'payout', m.id, m.driver_id, m.amount_minor, m.paid_on, m.reference, m.status = 'pending',
      jsonb_build_array(m.period_anchor)
    from moves m
    where m.kind = 'pay'
      and not exists (
        select 1 from fleet.statement_lines l
        where l.organization_id = p_org and l.link_type = 'driver_payout' and l.link_id = m.id::text
      )
    union all
    -- A whole transfer (one the driver told about, or one unlinked again) is one payment, whatever its weeks.
    select 'transfer', t.id, t.driver_id, t.amount_minor, t.paid_on, null, false,
      (select coalesce(jsonb_agg(distinct pt.week_start order by pt.week_start), '[]'::jsonb)
        from fleet.driver_payment_parts pt where pt.payment_id = t.id)
    from fleet.driver_payments t
    where t.organization_id = p_org and t.status = 'posted' and t.amount_minor > 0
      and not exists (
        select 1 from fleet.statement_lines l
        where l.organization_id = p_org and l.link_type = 'driver_transfer' and l.link_id = t.id::text
      )
    union all
    -- "I sent it", not answered yet: nothing was logged, so nothing is counted.
    select 'notice', n.id, n.driver_id, n.amount_minor, n.sent_on, n.reference_code, false,
      (select coalesce(jsonb_agg(w ->> 'week' order by w ->> 'week'), '[]'::jsonb) from jsonb_array_elements(n.weeks) w)
    from fleet.driver_payment_notices n
    where n.organization_id = p_org and n.status = 'sent'
  ),
  staged as (
    select x.*, case when c.through >= 10 then 'missing' when c.through >= 3 and x.kind <> 'payout' then 'yet' end as stage
    from missing x
    cross join lateral (
      -- How far every account that had started by then covers the days after the payment.
      select min(case
        when a.days @> daterange(x.paid_on, x.paid_on + 10, '[]') then 10
        when a.days @> daterange(x.paid_on, x.paid_on + 3, '[]') then 3
        else 0 end) as through
      from accounts a where a.since <= x.paid_on
    ) c
  ),
  listed as (
    select s.*, row_number() over (order by s.paid_on, s.id) as n from staged s where s.stage is not null
  )
  select jsonb_build_object(
    'count', count(*),
    'fromDrivers', count(*) filter (where l.kind <> 'payout'),
    'toDrivers', count(*) filter (where l.kind = 'payout'),
    -- The oldest 200; the counts are of all of them.
    'items', coalesce(jsonb_agg(jsonb_build_object(
      'kind', l.kind, 'id', l.id, 'driverId', l.driver_id, 'driverName', coalesce(d.name, 'Driver'), 'weeks', l.weeks,
      'amountMinor', l.amount_minor, 'paidOn', l.paid_on, 'reference', l.reference, 'waiting', l.waiting, 'stage', l.stage,
      'days', (now() at time zone 'America/Jamaica')::date - l.paid_on
    ) order by l.n) filter (where l.n <= 200), '[]'::jsonb)
  ) into v_out
  from listed l
  left join lateral (
    select coalesce(nullif(btrim(dr.name), ''), nullif(btrim(dr.payload_json ->> 'name'), '')) as name
    from fleet.drivers dr
    where dr.organization_id = p_org::text and (dr.id = l.driver_id or dr.payload_json ->> 'driverId' = l.driver_id)
    order by (dr.id = l.driver_id) desc, dr.id
    limit 1
  ) d on true;
  return v_out;
end;
$function$;

create or replace function fleet.driver_kept_free(p_org uuid, p_ids text[])
returns bigint
language sql
stable
security definer
set search_path = ''
as $function$
  select greatest(0, coalesce((
    select sum(t.kept_minor) from fleet.driver_payments t
    where t.organization_id = p_org and t.driver_id = any (p_ids) and t.status = 'posted' and t.kept_minor > 0
  ), 0) - coalesce((
    select sum(n.kept_minor) from fleet.driver_payment_notices n
    where n.organization_id = p_org and n.driver_id = any (p_ids) and n.status = 'sent'
  ), 0))::bigint;
$function$;

create or replace function fleet.driver_pay_info(p_org uuid, p_driver text, p_ids text[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select jsonb_build_object(
    'weeks', (
      select coalesce(jsonb_agg(jsonb_build_object('week', o.week, 'owedMinor', o.owed) order by o.week), '[]'::jsonb)
      from (select w.week, sum(w.owed_minor)::bigint as owed from fleet.driver_open_owed(p_org, p_ids) w
        where recon.week_ready_to_pay(p_org::text, w.week) group by w.week) o
    ),
    -- Open weeks the fleet is still reconciling: no figure for them. toPay = it ended and they owe so far.
    'pendingWeeks', (
      select coalesce(jsonb_agg(jsonb_build_object('week', x.week, 'toPay', x.to_pay) order by x.week), '[]'::jsonb)
      from (
        select w.period_anchor as week,
          exists (select 1 from fleet.driver_open_owed(p_org, p_ids) o where o.week = w.period_anchor) as to_pay
        from ledger.driver_financial_periods w
        where w.organization_id = p_org and w.driver_id = any (p_ids)
          and not recon.dfp_period_is_frozen(w.metadata, w.settlement_status::text, w.status::text, w.closed_at)
          and coalesce(w.metadata -> 'financeCore' ->> 'balanceMovedTo', '') = ''
          and coalesce(w.metadata -> 'financeCore' ->> 'legacyCleanup', '') = ''
        group by w.period_anchor
      ) x
      where not recon.week_ready_to_pay(p_org::text, x.week)
    ),
    'account', (
      select jsonb_build_object('accountName', d.account_name, 'bankName', a.bank_name, 'branch', d.branch, 'accountNumber', d.account_number,
        'accountType', d.account_type, 'version', d.version, 'changedAt', d.details_changed_at,
        'isNew', d.details_changed_at is not null and coalesce(d.details_changed_at > dr.created_at, true)
          and coalesce((select s.version from fleet.driver_account_seen s where s.organization_id = p_org and s.driver_id = p_driver), 0) < d.version)
      from fleet.money_account_details d
      join fleet.money_accounts a on a.id = d.account_id and a.is_active and a.kind = 'bank'
      where d.organization_id = p_org and d.drivers_pay_here
    ),
    'code', (select c.code from fleet.driver_reference_codes c where c.organization_id = p_org and c.driver_id = p_driver),
    'keptMinor', (
      select coalesce(sum(t.kept_minor), 0) from fleet.driver_payments t
      where t.organization_id = p_org and t.driver_id = any (p_ids) and t.status = 'posted' and t.kept_minor > 0
    ),
    -- Kept money no waiting message counts on already: what comes off the next payment.
    'keptFreeMinor', fleet.driver_kept_free(p_org, p_ids),
    'notices', (
      select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'weeks', n.weeks, 'amountMinor', coalesce(n.amount_minor, t.amount_minor),
        'arrivedMinor', case when n.status = 'received' then t.amount_minor end, 'keptMinor', n.kept_minor,
        'different', n.amount_minor is null, 'sentOn', n.sent_on, 'status', n.status,
        'reason', case when n.status = 'not_received' then n.reason end,
        'answeredAt', n.answered_at, 'seen', n.driver_seen_at is not null) order by n.created_at desc, n.id), '[]'::jsonb)
      from (
        select * from fleet.driver_payment_notices x where x.organization_id = p_org and x.driver_id = p_driver
        order by x.created_at desc limit 60
      ) n
      left join fleet.driver_payments t on t.id = n.payment_id
    )
  )
  from fleet.drivers dr where dr.organization_id = p_org::text and dr.id = p_driver;
$function$;

create or replace function fleet.save_driver_notice(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_org uuid := (p ->> 'org')::uuid;
  v_driver text := btrim(coalesce(p ->> 'driverId', ''));
  v_ids text[] := array(select jsonb_array_elements_text(coalesce(p -> 'driverIds', '[]'::jsonb)));
  v_weeks date[] := array(select distinct x::date from jsonb_array_elements_text(coalesce(p -> 'weeks', '[]'::jsonb)) x order by 1);
  v_sent date := (p ->> 'sentOn')::date;
  v_different boolean := coalesce((p ->> 'different')::boolean, false);
  v_receipt text := nullif(p ->> 'receiptKey', '');
  v_today date := (now() at time zone 'America/Jamaica')::date;
  v_note fleet.driver_payment_notices%rowtype;
  v_rows jsonb;
  v_total bigint;
  v_use bigint := 0;
  v_n integer;
begin
  if v_org is null or v_driver = '' or cardinality(v_weeks) not between 1 and 60 or v_sent is null
     or length(coalesce(p ->> 'clientKey', '')) not between 8 and 80 then
    raise exception 'Something is missing. Close this and try again.' using errcode = 'P0001', hint = 'INVALID_NOTICE';
  end if;
  v_ids := array_append(v_ids, v_driver);
  perform pg_advisory_xact_lock(hashtextextended('driver_notice:' || v_org::text || ':' || v_driver, 0));
  select * into v_note from fleet.driver_payment_notices
  where organization_id = v_org and driver_id = v_driver and client_key = p ->> 'clientKey';
  if found then return jsonb_build_object('id', v_note.id, 'already', true); end if;

  if not exists (select 1 from fleet.drivers d where d.organization_id = v_org::text and d.id = v_driver) then
    raise exception 'That driver is not in this company.' using errcode = 'P0001', hint = 'DRIVER_NOT_FOUND';
  end if;
  if v_sent > v_today or v_sent < v_today - 14 then
    raise exception 'Pick a day in the last 14 days.' using errcode = 'P0001', hint = 'INVALID_DAY';
  end if;
  if v_different and v_receipt is null then
    raise exception 'Add a photo of the bank receipt.' using errcode = 'P0001', hint = 'RECEIPT_REQUIRED';
  end if;
  if (select count(*) from fleet.driver_payment_notices n where n.organization_id = v_org and n.driver_id = v_driver
      and n.created_at >= (v_today::timestamp at time zone 'America/Jamaica')) >= 10 then
    raise exception 'That is enough for today. Call your fleet.' using errcode = 'P0001', hint = 'TOO_MANY_TODAY';
  end if;
  if exists (
    select 1 from fleet.driver_payment_notices n, jsonb_array_elements(n.weeks) w
    where n.organization_id = v_org and n.driver_id = v_driver and n.status = 'sent' and (w ->> 'week')::date = any (v_weeks)
  ) then
    raise exception 'You already told your fleet about this.' using errcode = 'P0001', hint = 'ALREADY_TOLD';
  end if;
  if (select count(*) from fleet.driver_payment_notices n where n.organization_id = v_org and n.driver_id = v_driver and n.status = 'sent') >= 3 then
    raise exception 'Your fleet still has 3 payments to check.' using errcode = 'P0001', hint = 'TOO_MANY_WAITING';
  end if;

  -- The fleet is still reconciling it, so the figure can still move.
  if exists (
    select 1 from fleet.driver_open_owed(v_org, v_ids) w
    where w.week = any (v_weeks) and not recon.week_ready_to_pay(v_org::text, w.week)
  ) then
    raise exception 'Your fleet is still checking this week. Pay when it is ready.' using errcode = 'P0001', hint = 'WEEK_PENDING';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('week', o.week, 'owedMinor', o.owed) order by o.week), '[]'::jsonb), coalesce(sum(o.owed), 0), count(*)
  into v_rows, v_total, v_n
  from (select w.week, sum(w.owed_minor)::bigint as owed from fleet.driver_open_owed(v_org, v_ids) w where w.week = any (v_weeks) group by w.week) o;
  -- What they said they sent is what they saw. When that moved, they look again.
  if v_n <> cardinality(v_weeks) or v_total <> coalesce((p ->> 'seenTotalMinor')::bigint, -1) then
    raise exception 'What you owe just changed. Look at the new amount.' using errcode = 'P0001', hint = 'AMOUNT_CHANGED';
  end if;

  -- Money already kept for them comes off first. An app from before this sends no seenKeptMinor and pays the full amount.
  if p ->> 'seenKeptMinor' is not null then
    v_use := least(v_total, fleet.driver_kept_free(v_org, v_ids));
    if v_use <> (p ->> 'seenKeptMinor')::bigint then
      raise exception 'What you owe just changed. Look at the new amount.' using errcode = 'P0001', hint = 'AMOUNT_CHANGED';
    end if;
    if v_use = v_total then
      raise exception 'The money your fleet kept covers this. Nothing to send.' using errcode = 'P0001', hint = 'NOTHING_TO_PAY';
    end if;
  end if;

  insert into fleet.driver_payment_notices (organization_id, driver_id, weeks, kept_minor, amount_minor, sent_on, reference_code, receipt_key, client_key)
  values (v_org, v_driver, v_rows, v_use, case when v_different then null else v_total - v_use end, v_sent, nullif(p ->> 'code', ''), v_receipt, p ->> 'clientKey')
  returning * into v_note;
  return jsonb_build_object('id', v_note.id, 'already', false);
end;
$function$;

create or replace function public.svc_driver_money(p_action text, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
begin
  return case p_action
    when 'post_transfer' then fleet.post_driver_transfer(p)
    when 'settle_transfer' then fleet.settle_driver_transfer(p)
    when 'link_transfer' then fleet.link_driver_transfer(p)
    when 'unlink_line' then fleet.unlink_driver_line(p)
    when 'reverse_transfer' then fleet.reverse_driver_transfer(p)
    when 'use_kept' then fleet.use_kept_driver_money(p)
    when 'give_back' then fleet.give_back_kept_driver_money(p)
    when 'clear_payout' then fleet.clear_driver_payout(p)
    when 'save_pay_account' then fleet.save_pay_account(p)
    when 'save_notice' then fleet.save_driver_notice(p)
    when 'decline_notice' then fleet.decline_driver_notice(p)
    when 'pay_seen' then fleet.driver_pay_seen(p)
    when 'save_bank_account' then fleet.save_driver_bank_account(p)
    when 'check_bank_account' then fleet.check_driver_bank_account(p)
  end;
end;
$function$;

do $$
declare
  f regprocedure;
begin
  foreach f in array array[
    'fleet.check_driver_payment_balance()', 'fleet.driver_week_closed(uuid, ledger.driver_financial_periods)',
    'fleet.lock_driver_week(uuid, text, date, integer)', 'fleet.group_driver_movements(uuid, jsonb, text, text)',
    'fleet.link_driver_transfer(jsonb)', 'fleet.settle_driver_transfer(jsonb)', 'fleet.post_driver_transfer(jsonb)',
    'fleet.unlink_driver_line(jsonb)', 'fleet.reverse_driver_transfer(jsonb)', 'fleet.bank_driver_match_pool(uuid, date, date)',
    'fleet.bank_payments_not_seen(uuid)', 'fleet.driver_kept_free(uuid, text[])', 'fleet.driver_pay_info(uuid, text, text[])',
    'fleet.save_driver_notice(jsonb)'
  ]::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $$;
revoke all on function public.svc_driver_money(text, jsonb) from public, anon, authenticated;
grant execute on function public.svc_driver_money(text, jsonb) to service_role;
