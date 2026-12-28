-- Roam Driver: a week can be paid only once the fleet has reconciled it. Until then it is "Pending".
-- Closing can't be the test: a week can't close while the driver still owes (SETTLEMENT_DRIVER_OWES), so
-- "reconciled" is every Week Reconciliation step before Settlement preview: inputs, service lines, tolls,
-- tag account, fuel, trips and earnings. The fleet can still log money on any open week.
-- Undo: put back both fleet functions from 20261226024347, then drop recon.week_ready_to_pay.

-- Steps unlock in order, so a complete "Trips & earnings" means every step before it is complete too. New data
-- after a review makes a step stale, and the week goes back to pending. No run or no desk yet = not ready.
create or replace function recon.week_ready_to_pay(p_org text, p_week date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(bool_and(exists (
    select 1
    from recon.week_runs r
    where r.organization_id = p_org and r.service_line = l.line and r.week_key = p_week
      and (r.state = 'closed' or exists (
        select 1
        from jsonb_array_elements(
          case when jsonb_typeof(r.desk_snapshot -> 'evaluation' -> 'steps') = 'array'
            then r.desk_snapshot -> 'evaluation' -> 'steps' else '[]'::jsonb end
        ) s
        where s ->> 'id' = 'trips_earnings' and s ->> 'status' = 'complete'
      ))
  )), false)
  from recon.active_recon_lines(p_org) as l(line);
$function$;
revoke all on function recon.week_ready_to_pay(text, date) from public, anon, authenticated;
grant execute on function recon.week_ready_to_pay(text, date) to service_role;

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
    'notices', (
      select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'weeks', n.weeks, 'amountMinor', coalesce(n.amount_minor, t.amount_minor),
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

  insert into fleet.driver_payment_notices (organization_id, driver_id, weeks, amount_minor, sent_on, reference_code, receipt_key, client_key)
  values (v_org, v_driver, v_rows, case when v_different then null else v_total end, v_sent, nullif(p ->> 'code', ''), v_receipt, p ->> 'clientKey')
  returning * into v_note;
  return jsonb_build_object('id', v_note.id, 'already', false);
end;
$function$;
