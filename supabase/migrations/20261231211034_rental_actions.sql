-- Fleet rental, part 2: every action on a rental, each in one database step.
-- The server calls one door, public.svc_rental_command. It takes the company from the login, never from the request.
-- Plan: docs/plans/fleet-rental.md (sections 7 and 9.3).

-- ── Small helpers ───────────────────────────────────────────────────────────────────────────────
create or replace function fleet.rental_day_of(p_at timestamptz) returns date
language sql immutable set search_path to '' as $$ select (p_at at time zone 'America/Jamaica')::date $$;
create or replace function fleet.rental_noon(p_day date) returns timestamptz
language sql immutable set search_path to '' as $$ select (p_day + time '12:00') at time zone 'America/Jamaica' $$;
create or replace function fleet.rental_money_text(p_minor bigint) returns text
language sql immutable set search_path to '' as $$ select 'J$' || replace(to_char(p_minor / 100.0, 'FM999,999,999,990.00'), '.00', '') $$;

create or replace function fleet.rental_stop(p_code text, p_say text, p_more jsonb default null) returns void
language plpgsql set search_path to '' as $$
begin
  raise exception using message = 'RENTAL:' || p_code, detail = p_say, hint = coalesce(p_more::text, '');
end $$;

-- Typed values, with a plain message when one is wrong.
create or replace function fleet.rental_minor(p_data jsonb, p_key text, p_name text, p_needed boolean default false) returns bigint
language plpgsql immutable set search_path to '' as $$
declare v numeric;
begin
  if p_data -> p_key is null or jsonb_typeof(p_data -> p_key) = 'null' then
    if p_needed then perform fleet.rental_stop('needed', p_name || ' is needed.', jsonb_build_object('field', p_key)); end if;
    return null;
  end if;
  if jsonb_typeof(p_data -> p_key) <> 'number' then perform fleet.rental_stop('wrong', p_name || ' isn''t a number.', jsonb_build_object('field', p_key)); end if;
  v := (p_data ->> p_key)::numeric;
  if v <> trunc(v) or v < 0 or v > 100000000000 then perform fleet.rental_stop('wrong', p_name || ' isn''t right.', jsonb_build_object('field', p_key)); end if;
  return v::bigint;
end $$;
create or replace function fleet.rental_text(p_data jsonb, p_key text, p_name text, p_max integer default 300, p_needed boolean default false) returns text
language plpgsql immutable set search_path to '' as $$
declare v text := nullif(btrim(coalesce(p_data ->> p_key, '')), '');
begin
  if v is null and p_needed then perform fleet.rental_stop('needed', p_name || ' is needed.', jsonb_build_object('field', p_key)); end if;
  if length(v) > p_max then perform fleet.rental_stop('wrong', p_name || ' is too long.', jsonb_build_object('field', p_key)); end if;
  return v;
end $$;
create or replace function fleet.rental_time(p_data jsonb, p_key text, p_name text) returns timestamptz
language plpgsql stable set search_path to '' as $$
begin
  if nullif(p_data ->> p_key, '') is null then perform fleet.rental_stop('needed', p_name || ' is needed.', jsonb_build_object('field', p_key)); end if;
  begin
    return (p_data ->> p_key)::timestamptz;
  exception when others then
    perform fleet.rental_stop('wrong', p_name || ' isn''t a date and time.', jsonb_build_object('field', p_key));
  end;
  return null;
end $$;
create or replace function fleet.rental_date(p_data jsonb, p_key text, p_name text, p_needed boolean default false) returns date
language plpgsql stable set search_path to '' as $$
begin
  if nullif(p_data ->> p_key, '') is null then
    if p_needed then perform fleet.rental_stop('needed', p_name || ' is needed.', jsonb_build_object('field', p_key)); end if;
    return null;
  end if;
  if (p_data ->> p_key) !~ '^\d{4}-\d{2}-\d{2}$' then perform fleet.rental_stop('wrong', p_name || ' isn''t a date.', jsonb_build_object('field', p_key)); end if;
  begin
    return (p_data ->> p_key)::date;
  exception when others then
    perform fleet.rental_stop('wrong', p_name || ' isn''t a date.', jsonb_build_object('field', p_key));
  end;
  return null;
end $$;

create or replace function fleet.rental_event(p_org uuid, p_rental uuid, p_what text, p_user uuid, p_detail text default null,
  p_before jsonb default null, p_after jsonb default null, p_renter uuid default null) returns void
language sql set search_path to '' as $$
  insert into fleet.rental_events (organization_id, rental_id, renter_id, what, detail, before, after, by)
  values (p_org, p_rental, p_renter, p_what, left(p_detail, 400), p_before, p_after, p_user);
$$;

-- Files that were replaced or taken off go on the list to delete. The file job keeps any that something still uses.
create or replace function fleet.rental_drop_files(p_org uuid, p_old jsonb) returns void
language sql security definer set search_path to '' as $$
  insert into fleet.rental_file_purges (file, organization_id)
  select distinct x #>> '{}', p_org from jsonb_path_query(coalesce(p_old, 'null'::jsonb), 'strict $.**.file', silent => true) x where jsonb_typeof(x) = 'string' and x #>> '{}' <> ''
  on conflict do nothing
$$;

create or replace function fleet.rental_settings_of(p_org uuid) returns fleet.rental_settings
language plpgsql set search_path to '' as $$
declare s fleet.rental_settings;
begin
  select * into s from fleet.rental_settings where organization_id = p_org;
  if not found then
    insert into fleet.rental_settings (organization_id) values (p_org) on conflict do nothing;
    select * into s from fleet.rental_settings where organization_id = p_org;
  end if;
  return s;
end $$;

-- ── Days and price (7.2) ────────────────────────────────────────────────────────────────────────
create or replace function fleet.rental_days_between(p_start timestamptz, p_end timestamptz, p_free integer) returns integer
language sql immutable set search_path to '' as $$
  select greatest(1, ceil((extract(epoch from (p_end - p_start)) - p_free * 60) / 86400.0))::integer
$$;

-- The lowest total from any mix of 30-day, week and day prices that covers the days. A tie goes to the mix with
-- the most 30-day blocks, then weeks.
create or replace function fleet.rental_quote(p_day bigint, p_week bigint, p_month bigint, p_days integer) returns jsonb
language sql immutable set search_path to '' as $$
  select jsonb_build_object('months', m, 'weeks', w, 'days', d, 'total', total)
  from (
    select m, w, greatest(0, p_days - 30 * m - 7 * w) as d,
      m * coalesce(p_month, 0) + w * coalesce(p_week, 0) + greatest(0, p_days - 30 * m - 7 * w) * p_day as total
    from generate_series(0, case when p_month is null then 0 else ceil(p_days / 30.0)::integer end) m
    cross join lateral generate_series(0, case when p_week is null then 0 else ceil(greatest(0, p_days - 30 * m) / 7.0)::integer end) w
  ) x
  order by total, m desc, w desc
  limit 1
$$;

-- ── Money on a rental (7.7) ─────────────────────────────────────────────────────────────────────
create or replace function fleet.rental_money(p_org uuid, p_rentals uuid[] default null)
returns table (rental_id uuid, hire bigint, extras bigint, discounts bigint, paid bigint, refunded bigint,
  deposit_in bigint, deposit_used bigint, deposit_out bigint, written_off bigint, owed bigint, deposit_held bigint, costs_to_come integer)
language sql stable set search_path to '' as $$
  with r as (
    select x.id, case when x.hire_counts then x.hire_minor else 0 end as hire
    from fleet.rentals x
    where x.organization_id = p_org and (p_rentals is null or x.id = any (p_rentals))
  ),
  c as (
    select ch.rental_id,
      coalesce(sum(case when ch.undoes is null then ch.amount_minor else -ch.amount_minor end) filter (where ch.kind <> 'discount'), 0)::bigint as extras,
      coalesce(sum(case when ch.undoes is null then ch.amount_minor else -ch.amount_minor end) filter (where ch.kind = 'discount'), 0)::bigint as discounts,
      count(*) filter (where ch.pending and ch.undoes is null
        and not exists (select 1 from fleet.rental_charges s where s.settles_id = ch.id and s.undoes is null
          and not exists (select 1 from fleet.rental_charges su where su.undoes = s.id))
        and not exists (select 1 from fleet.rental_charges u where u.undoes = ch.id))::integer as to_come
    from fleet.rental_charges ch
    where ch.organization_id = p_org and (p_rentals is null or ch.rental_id = any (p_rentals))
    group by ch.rental_id
  ),
  p as (
    select py.rental_id, py.kind, sum(case when py.undoes is null then py.amount_minor else -py.amount_minor end)::bigint as amt
    from fleet.rental_payments py
    where py.organization_id = p_org and (p_rentals is null or py.rental_id = any (p_rentals))
    group by py.rental_id, py.kind
  ),
  pp as (
    select p.rental_id,
      coalesce(sum(amt) filter (where kind = 'payment'), 0)::bigint as paid,
      coalesce(sum(amt) filter (where kind = 'refund'), 0)::bigint as refunded,
      coalesce(sum(amt) filter (where kind = 'deposit_in'), 0)::bigint as dep_in,
      coalesce(sum(amt) filter (where kind = 'deposit_used'), 0)::bigint as dep_used,
      coalesce(sum(amt) filter (where kind = 'deposit_out'), 0)::bigint as dep_out,
      coalesce(sum(amt) filter (where kind = 'write_off'), 0)::bigint as off
    from p group by p.rental_id
  )
  select r.id, r.hire, coalesce(c.extras, 0), coalesce(c.discounts, 0), coalesce(pp.paid, 0), coalesce(pp.refunded, 0),
    coalesce(pp.dep_in, 0), coalesce(pp.dep_used, 0), coalesce(pp.dep_out, 0), coalesce(pp.off, 0),
    r.hire + coalesce(c.extras, 0) - coalesce(c.discounts, 0) - coalesce(pp.paid, 0) + coalesce(pp.refunded, 0)
      - coalesce(pp.dep_used, 0) - coalesce(pp.off, 0),
    coalesce(pp.dep_in, 0) - coalesce(pp.dep_used, 0) - coalesce(pp.dep_out, 0),
    coalesce(c.to_come, 0)
  from r left join c on c.rental_id = r.id left join pp on pp.rental_id = r.id
$$;

-- ── The ledger ──────────────────────────────────────────────────────────────────────────────────
create or replace function fleet.rental_accounts(p_org uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare r record; v_class text;
begin
  for r in select * from (values ('rental_owed', 'asset'), ('rental_clearing', 'asset'), ('rental_deposits', 'liability'),
    ('rental_income', 'revenue'), ('rental_writeoff', 'expense')) t (suffix, class) loop
    insert into ledger.accounts (organization_id, account_key, account_class, currency, balance_minor)
    values (p_org, 'org:' || p_org || ':' || r.suffix, r.class, 'JMD', 0)
    on conflict (account_key, currency) do nothing;
    select a.account_class into v_class from ledger.accounts a
      where a.account_key = 'org:' || p_org || ':' || r.suffix and a.currency = 'JMD';
    if v_class is distinct from r.class then
      raise exception 'RENTAL_ACCOUNT_CLASS_MISMATCH: % is % (expected %)', r.suffix, v_class, r.class;
    end if;
  end loop;
end $$;

-- One ledger row. An undo is the same type with the two accounts swapped and the direction flipped.
create or replace function fleet.rental_post(p_r fleet.rentals, p_type text, p_debit text, p_credit text, p_minor bigint,
  p_at timestamptz, p_key text, p_direction text, p_category text, p_say text, p_user uuid, p_undoes text default null) returns void
language plpgsql security definer set search_path to '' as $$
declare v jsonb; v_pre text := 'org:' || p_r.organization_id || ':'; v_who text;
begin
  if p_minor = 0 then return; end if;
  perform fleet.rental_accounts(p_r.organization_id);
  select n.name into v_who from fleet.renters n where n.id = p_r.renter_id;
  v := ledger.post_entry(
    p_idempotency_key => p_key,
    p_entry_type => p_type,
    p_debit_account_key => v_pre || case when p_undoes is null then p_debit else p_credit end,
    p_credit_account_key => v_pre || case when p_undoes is null then p_credit else p_debit end,
    p_amount_minor => p_minor,
    p_currency => 'JMD',
    p_organization_id => p_r.organization_id,
    p_product => 'roam_fleet',
    p_effective_at => p_at,
    p_reference_type => 'rental',
    p_reference_id => p_r.id::text,
    p_metadata => jsonb_strip_nulls(jsonb_build_object(
      'direction', case when p_undoes is null then p_direction when p_direction = 'inflow' then 'outflow' else 'inflow' end,
      'serviceLine', 'rental', 'category', p_category, 'description', p_say, 'rentalNumber', 'R-' || p_r.number,
      'vehicleId', p_r.vehicle_id, 'undoes', p_undoes)),
    p_created_by_user_id => p_user);
  if (v ->> 'conflict')::boolean then raise exception 'RENTAL_LEDGER_CONFLICT %', p_key; end if;
end $$;

create or replace function fleet.rental_charge_name(p_kind text) returns text
language sql immutable set search_path to '' as $$
  select case p_kind when 'late' then 'Late' when 'km' then 'Extra km' when 'fuel' then 'Fuel' when 'damage' then 'Damage'
    when 'toll' then 'Toll' when 'ticket' then 'Ticket' when 'cancel_fee' then 'Cancellation fee' when 'no_show_fee' then 'Missed pickup fee'
    when 'discount' then 'Discount' else 'Other charge' end
$$;

-- Adds a charge or a discount, its ledger row and its line in the history.
create or replace function fleet.rental_add_charge(p_r fleet.rentals, p_kind text, p_minor bigint, p_user uuid, p_more jsonb default '{}'::jsonb,
  p_at timestamptz default now()) returns uuid
language plpgsql security definer set search_path to '' as $$
declare v_id uuid;
begin
  insert into fleet.rental_charges (organization_id, rental_id, kind, amount_minor, pending, settles_id, sum_shown, note, reason, place,
    ticket_number, happened_at, source_key, toll_charge_id, posted_at, created_by)
  values (p_r.organization_id, p_r.id, p_kind, p_minor, p_minor = 0, (p_more ->> 'settlesId')::uuid, p_more ->> 'sum', p_more ->> 'note',
    p_more ->> 'reason', p_more ->> 'place', p_more ->> 'ticketNumber', (p_more ->> 'happenedAt')::timestamptz, p_more ->> 'sourceKey',
    (p_more ->> 'tollChargeId')::uuid, p_at, p_user)
  returning id into v_id;
  if p_kind = 'discount' then
    perform fleet.rental_post(p_r, 'rental_income', 'rental_income', 'rental_owed', p_minor, p_at, 'rental:charge:' || v_id, 'outflow', 'Discount',
      'Discount on rental R-' || p_r.number, p_user);
  else
    perform fleet.rental_post(p_r, 'rental_income', 'rental_owed', 'rental_income', p_minor, p_at, 'rental:charge:' || v_id, 'inflow',
      fleet.rental_charge_name(p_kind), fleet.rental_charge_name(p_kind) || ' on rental R-' || p_r.number, p_user);
  end if;
  perform fleet.rental_event(p_r.organization_id, p_r.id, case when p_kind = 'discount' then 'discount' else 'charge' end, p_user,
    fleet.rental_charge_name(p_kind) || ' ' || case when p_minor = 0 then '(cost to come)' else fleet.rental_money_text(p_minor) end
      || coalesce('. ' || (p_more ->> 'reason'), ''));
  return v_id;
end $$;

create or replace function fleet.rental_undo_charge(p_r fleet.rentals, p_charge uuid, p_reason text, p_user uuid, p_at timestamptz default null) returns uuid
language plpgsql security definer set search_path to '' as $$
declare c fleet.rental_charges; v_id uuid; v_at timestamptz;
begin
  select * into c from fleet.rental_charges where id = p_charge and rental_id = p_r.id and organization_id = p_r.organization_id;
  if not found or c.undoes is not null then perform fleet.rental_stop('not_found', 'That charge isn''t on this rental.'); end if;
  if exists (select 1 from fleet.rental_charges u where u.undoes = c.id) then perform fleet.rental_stop('done_already', 'That charge was already taken off.'); end if;
  v_at := coalesce(p_at, now());
  insert into fleet.rental_charges (organization_id, rental_id, kind, amount_minor, pending, toll_charge_id, undoes, reason, posted_at, created_by)
  values (c.organization_id, c.rental_id, c.kind, c.amount_minor, c.pending, c.toll_charge_id, c.id, p_reason, v_at, p_user)
  returning id into v_id;
  if c.kind = 'discount' then
    perform fleet.rental_post(p_r, 'rental_income', 'rental_income', 'rental_owed', c.amount_minor, v_at, 'rental:charge:' || v_id, 'outflow', 'Discount',
      'Discount taken off rental R-' || p_r.number, p_user, 'rental:charge:' || c.id);
  else
    perform fleet.rental_post(p_r, 'rental_income', 'rental_owed', 'rental_income', c.amount_minor, v_at, 'rental:charge:' || v_id, 'inflow',
      fleet.rental_charge_name(c.kind), fleet.rental_charge_name(c.kind) || ' taken off rental R-' || p_r.number, p_user, 'rental:charge:' || c.id);
  end if;
  perform fleet.rental_event(p_r.organization_id, p_r.id, 'charge_undone', p_user,
    fleet.rental_charge_name(c.kind) || ' ' || fleet.rental_money_text(c.amount_minor) || ' taken off' || coalesce('. ' || p_reason, ''));
  return v_id;
end $$;

create or replace function fleet.rental_payment_post(p_r fleet.rentals, p_p fleet.rental_payments, p_user uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare
  v_at timestamptz := case when p_p.paid_on = fleet.rental_day_of(now()) then now() else fleet.rental_noon(p_p.paid_on) end;
  v_key text := 'rental:payment:' || p_p.id;
  v_undoes text := case when p_p.undoes is null then null else 'rental:payment:' || p_p.undoes end;
  v_say text := ' for rental R-' || p_r.number;
begin
  case p_p.kind
    when 'payment' then perform fleet.rental_post(p_r, 'rental_payment', 'rental_clearing', 'rental_owed', p_p.amount_minor, v_at, v_key, 'inflow', 'Rental payment', 'Payment' || v_say, p_user, v_undoes);
    when 'refund' then perform fleet.rental_post(p_r, 'rental_refund', 'rental_owed', 'rental_clearing', p_p.amount_minor, v_at, v_key, 'outflow', 'Rental money back', 'Money back' || v_say, p_user, v_undoes);
    when 'deposit_in' then perform fleet.rental_post(p_r, 'rental_deposit_in', 'rental_clearing', 'rental_deposits', p_p.amount_minor, v_at, v_key, 'inflow', 'Rental deposit', 'Deposit taken' || v_say, p_user, v_undoes);
    when 'deposit_out' then perform fleet.rental_post(p_r, 'rental_deposit_out', 'rental_deposits', 'rental_clearing', p_p.amount_minor, v_at, v_key, 'outflow', 'Rental deposit', 'Deposit returned' || v_say, p_user, v_undoes);
    when 'deposit_used' then perform fleet.rental_post(p_r, 'rental_deposit_used', 'rental_deposits', 'rental_owed', p_p.amount_minor, v_at, v_key, 'neutral', 'Rental deposit', 'Deposit used' || v_say, p_user, v_undoes);
    when 'write_off' then perform fleet.rental_post(p_r, 'operating_expense', 'rental_writeoff', 'rental_owed', p_p.amount_minor, v_at, v_key, 'outflow', 'Renter debt written off', 'Debt written off' || v_say, p_user, v_undoes);
  end case;
end $$;

create or replace function fleet.rental_add_payment(p_r fleet.rentals, p_kind text, p_minor bigint, p_user uuid, p_more jsonb default '{}'::jsonb) returns uuid
language plpgsql security definer set search_path to '' as $$
declare v fleet.rental_payments; v_receipt integer; v_method text := p_more ->> 'method'; v_on date := coalesce((p_more ->> 'paidOn')::date, fleet.rental_day_of(now()));
begin
  if p_minor is null or p_minor <= 0 then perform fleet.rental_stop('wrong', 'Type an amount above 0.', '{"field":"amountMinor"}'); end if;
  if p_kind not in ('deposit_used', 'write_off') and (v_method is null or v_method not in ('cash', 'card', 'transfer')) then
    perform fleet.rental_stop('needed', 'Pick how it was paid.', '{"field":"method"}');
  end if;
  if v_on > fleet.rental_day_of(now()) then perform fleet.rental_stop('wrong', 'The date can''t be after today.', '{"field":"paidOn"}'); end if;
  if v_on < fleet.rental_day_of(now()) - 60 then perform fleet.rental_stop('wrong', 'The date can be up to 60 days ago.', '{"field":"paidOn"}'); end if;
  if v_method = 'card' and p_more ->> 'cardLast4' is not null and (p_more ->> 'cardLast4') !~ '^[0-9]{4}$' then
    perform fleet.rental_stop('wrong', 'The card number needs its last 4 digits.', '{"field":"cardLast4"}');
  end if;
  if p_kind in ('payment', 'deposit_in') then
    update fleet.rental_settings set next_receipt = next_receipt + 1 where organization_id = p_r.organization_id returning next_receipt - 1 into v_receipt;
  end if;
  insert into fleet.rental_payments (organization_id, rental_id, receipt, kind, amount_minor, method, paid_on, reference, card_last4, approval_code, file, reason, created_by)
  values (p_r.organization_id, p_r.id, v_receipt, p_kind, p_minor, case when p_kind in ('deposit_used', 'write_off') then null else v_method end, v_on,
    fleet.rental_text(p_more, 'reference', 'Reference', 80), case when v_method = 'card' then p_more ->> 'cardLast4' end,
    case when v_method = 'card' then fleet.rental_text(p_more, 'approvalCode', 'Approval code', 20) end, p_more ->> 'file',
    fleet.rental_text(p_more, 'reason', 'Reason'), p_user)
  returning * into v;
  perform fleet.rental_payment_post(p_r, v, p_user);
  perform fleet.rental_event(p_r.organization_id, p_r.id, p_kind, p_user,
    fleet.rental_money_text(p_minor) || case v_method when 'cash' then ', cash' when 'card' then ', card machine' when 'transfer' then ', bank transfer' else '' end
      || coalesce('. ' || (p_more ->> 'reason'), ''));
  return v.id;
end $$;

-- ── Income, day by day ──────────────────────────────────────────────────────────────────────────
-- Counts every day up to p_until that isn't counted yet. p_all counts all the days left, dated p_until (taking back early).
create or replace function fleet.rental_count_days(p_id uuid, p_until date, p_all boolean, p_user uuid default null) returns integer
language plpgsql security definer set search_path to '' as $$
declare r fleet.rentals; n integer; v_day date; v_minor bigint; v_done integer := 0; k integer; d integer; p bigint;
begin
  select * into r from fleet.rentals where id = p_id for update;
  if not found or not r.hire_counts then return 0; end if;
  while r.days_posted < r.days loop
    n := r.days_posted + 1;
    v_day := fleet.rental_day_of(r.start_at) + (n - 1);
    if v_day > p_until then
      exit when not p_all;
      v_day := p_until;
    end if;
    k := n - r.base_day;
    d := r.days - r.base_day;
    p := r.hire_minor - r.base_minor;
    v_minor := round(p * k / d::numeric)::bigint - round(p * (k - 1) / d::numeric)::bigint;
    insert into fleet.rental_days (organization_id, rental_id, n, vehicle_id, day, amount_minor) values (r.organization_id, r.id, n, r.vehicle_id, v_day, v_minor);
    perform fleet.rental_post(r, 'rental_income', 'rental_owed', 'rental_income', v_minor, fleet.rental_noon(v_day),
      'rental:' || r.id || ':day:' || n, 'inflow', 'Hire', 'Day ' || n || ' of rental R-' || r.number, p_user);
    update fleet.rentals set days_posted = n where id = r.id returning * into r;
    v_done := v_done + 1;
  end loop;
  return v_done;
end $$;

-- ── Is the car free, and may this renter have it ────────────────────────────────────────────────
create or replace function fleet.rental_overdue_on(p_vehicle text, p_not uuid default null) returns fleet.rentals
language sql stable set search_path to '' as $$
  select r.* from fleet.rentals r
  where r.vehicle_id = p_vehicle and r.status = 'out' and r.id is distinct from p_not
    and now() > r.due_at + make_interval(mins => r.free_minutes)
  limit 1
$$;

-- What is in the way of these dates on this car: {why, until, who, rentalId} or null.
create or replace function fleet.rental_in_the_way(p_vehicle text, p_during tstzrange, p_not uuid default null) returns jsonb
language plpgsql stable set search_path to '' as $$
declare o fleet.rentals; h fleet.rental_holds; r fleet.rentals; v_name text;
begin
  o := fleet.rental_overdue_on(p_vehicle, p_not);
  if o.id is not null then
    select n.name into v_name from fleet.renters n where n.id = o.renter_id;
    return jsonb_build_object('why', 'overdue', 'say', 'Not back yet from ' || v_name, 'who', v_name, 'rentalId', o.id, 'until', o.due_at);
  end if;
  select x.* into h from fleet.rental_holds x
  where x.vehicle_id = p_vehicle and x.released_at is null and x.during && p_during and x.rental_id is distinct from coalesce(p_not, '00000000-0000-0000-0000-000000000000')
  order by (x.kind = 'rental') desc, lower(x.during) limit 1;
  if not found then return null; end if;
  if h.kind = 'rental' then
    select * into r from fleet.rentals y where y.id = h.rental_id;
    select n.name into v_name from fleet.renters n where n.id = r.renter_id;
    return jsonb_build_object('why', case when r.status = 'out' then 'out' else 'booked' end,
      'say', case when r.status = 'out' then 'Out with ' else 'Booked by ' end || v_name, 'who', v_name, 'rentalId', r.id, 'number', r.number,
      'from', r.start_at, 'until', r.due_at);
  elsif h.kind = 'shop' then
    return jsonb_build_object('why', 'shop', 'say', 'In the shop', 'until', upper(h.during), 'reason', h.reason);
  end if;
  return jsonb_build_object('why', 'off_road', 'say', 'Off the road', 'until', upper(h.during), 'reason', h.reason);
end $$;

create or replace function fleet.rental_paper_day(p_v jsonb, p_key text) returns date
language plpgsql immutable set search_path to '' as $$
begin
  if coalesce(p_v ->> p_key, '') !~ '^\d{4}-\d{2}-\d{2}' then return null; end if;
  return left(p_v ->> p_key, 10)::date;
exception when others then return null;
end $$;

-- Every check in 7.4. level: stop or warn. passable: a person with rentals.override may go on with a reason.
create or replace function fleet.rental_checks(p_org uuid, p_vehicle text, p_people uuid[], p_start timestamptz, p_due timestamptz,
  p_hand_over boolean, p_rental uuid default null) returns jsonb
language plpgsql stable set search_path to '' as $$
declare
  s fleet.rental_settings; v fleet.vehicles; t fleet.rental_car_terms; n fleet.renters; out_now fleet.rentals; w jsonb;
  v_list jsonb := '[]'::jsonb; v_until date := fleet.rental_day_of(p_due); v_owed bigint; v_age integer; v_day date; k text[]; h fleet.rental_holds;
  v_car text := case when p_hand_over then 'stop' else 'warn' end;
begin
  select * into s from fleet.rental_settings where organization_id = p_org;
  for n in select x.* from fleet.renters x where x.organization_id = p_org and x.id = any (p_people) order by x.name loop
    if n.blocked_at is not null then
      v_list := v_list || jsonb_build_object('code', 'blocked', 'about', 'renter', 'level', 'stop', 'who', n.name, 'renterId', n.id,
        'title', 'Do not rent', 'say', coalesce(n.blocked_reason, 'Marked do not rent'));
    end if;
    if n.licence_expiry is null then
      v_list := v_list || jsonb_build_object('code', 'licence', 'about', 'renter', 'level', 'stop', 'who', n.name, 'renterId', n.id,
        'title', 'Licence date missing', 'say', 'Add when the licence runs out.');
    elsif n.licence_expiry < v_until then
      v_list := v_list || jsonb_build_object('code', 'licence', 'about', 'renter', 'level', 'stop', 'who', n.name, 'renterId', n.id,
        'title', case when n.licence_expiry < fleet.rental_day_of(now()) then 'Licence expired' else 'Licence runs out before the return' end,
        'say', 'Runs out ' || to_char(n.licence_expiry, 'FMDD Mon YYYY'));
    end if;
    if n.birth_date is null then
      v_list := v_list || jsonb_build_object('code', 'age', 'about', 'renter', 'level', 'stop', 'passable', true, 'who', n.name, 'renterId', n.id,
        'title', 'Date of birth missing', 'say', 'Add it to check the age.');
    else
      v_age := extract(year from age(fleet.rental_day_of(p_start), n.birth_date))::integer;
      if v_age < coalesce(s.min_age, 21) then
        v_list := v_list || jsonb_build_object('code', 'age', 'about', 'renter', 'level', 'stop', 'passable', true, 'who', n.name, 'renterId', n.id,
          'title', 'Younger than ' || coalesce(s.min_age, 21), 'say', v_age || ' years old at pickup');
      end if;
    end if;
    select coalesce(sum(m.owed), 0) into v_owed from fleet.rental_money(p_org, coalesce((select array_agg(r.id) from fleet.rentals r
      where r.organization_id = p_org and r.renter_id = n.id and r.id is distinct from p_rental and r.status in ('out', 'returned', 'cancelled', 'no_show')), '{}'::uuid[])) m where m.owed > 0;
    if v_owed > 0 then
      v_list := v_list || jsonb_build_object('code', 'owes', 'about', 'renter', 'level', 'warn', 'who', n.name, 'renterId', n.id,
        'title', 'Still owes money', 'say', fleet.rental_money_text(v_owed) || ' from an earlier rental');
    end if;
  end loop;

  if p_vehicle is null then return v_list; end if;
  select * into v from fleet.vehicles where id = p_vehicle and organization_id = p_org::text;
  select * into t from fleet.rental_car_terms where vehicle_id = p_vehicle and organization_id = p_org;
  if v.do_not_drive then
    v_list := v_list || jsonb_build_object('code', 'do_not_drive', 'about', 'car', 'level', v_car, 'title', 'Do not drive', 'say', coalesce(v.do_not_drive_reason, 'This car is marked do not drive.'));
  end if;
  foreach k slice 1 in array array[array['fitnessExpiry', 'Fitness'], array['registrationExpiry', 'Registration'], array['insuranceExpiry', 'Insurance']] loop
    v_day := fleet.rental_paper_day(v.payload_json, k[1]);
    if v_day is null then
      v_list := v_list || jsonb_build_object('code', 'papers', 'about', 'car', 'level', v_car, 'title', k[2] || ' not set up', 'say', 'Add its date on the car''s page.');
    elsif v_day < v_until then
      v_list := v_list || jsonb_build_object('code', 'papers', 'about', 'car', 'level', v_car,
        'title', k[2] || case when v_day < fleet.rental_day_of(now()) then ' has run out' else ' runs out before the return' end, 'say', 'Runs out ' || to_char(v_day, 'FMDD Mon YYYY'));
    end if;
  end loop;
  if not coalesce(t.insurance_covers_hire, false) then
    v_list := v_list || jsonb_build_object('code', 'insurance_hire', 'about', 'car', 'level', v_car, 'title', 'Insurance for renting out not ticked', 'say', 'Tick it in Prices when the insurer covers renting this car out.');
  end if;
  if nullif(btrim(coalesce(v.current_driver_id, '')), '') is not null then
    v_list := v_list || jsonb_build_object('code', 'driver', 'about', 'car', 'level', v_car, 'title', 'Has a driver', 'say',
      'Take ' || coalesce(nullif(v.payload_json ->> 'currentDriverName', ''), 'the driver') || ' off this car first.');
  end if;
  select x.* into h from fleet.rental_holds x where x.vehicle_id = p_vehicle and x.released_at is null and x.kind <> 'rental'
    and x.during && tstzrange(case when p_hand_over then now() else p_start end, p_due) order by lower(x.during) limit 1;
  if h.id is not null then
    v_list := v_list || jsonb_build_object('code', h.kind, 'about', 'car', 'level', 'stop', 'title', case when h.kind = 'shop' then 'In the shop' else 'Off the road' end,
      'say', coalesce(h.reason, case when h.kind = 'shop' then 'It has an open shop job.' else 'It is marked off the road.' end));
  end if;
  select r.* into out_now from fleet.rentals r where r.vehicle_id = p_vehicle and r.status = 'out' and r.id is distinct from p_rental limit 1;
  if out_now.id is not null then
    v_list := v_list || jsonb_build_object('code', 'car_out', 'about', 'car',
      'level', case when p_hand_over or now() > out_now.due_at + make_interval(mins => out_now.free_minutes) then 'stop' else 'warn' end,
      'title', case when now() > out_now.due_at + make_interval(mins => out_now.free_minutes) then 'Car not back yet' else 'Still out' end,
      'say', 'With ' || (select x.name from fleet.renters x where x.id = out_now.renter_id) || ', due ' || to_char(out_now.due_at at time zone 'America/Jamaica', 'FMDD Mon FMHH12:MI AM'));
  end if;
  return v_list;
end $$;

-- Refuses when a check says stop. A passable one needs the right and a reason.
create or replace function fleet.rental_refuse_stops(p_checks jsonb, p_perms text[], p_reason text) returns void
language plpgsql set search_path to '' as $$
declare v_hard jsonb; v_soft jsonb;
begin
  select coalesce(jsonb_agg(c), '[]'::jsonb) into v_hard from jsonb_array_elements(p_checks) c where c ->> 'level' = 'stop' and not coalesce((c ->> 'passable')::boolean, false);
  select coalesce(jsonb_agg(c), '[]'::jsonb) into v_soft from jsonb_array_elements(p_checks) c where c ->> 'level' = 'stop' and coalesce((c ->> 'passable')::boolean, false);
  if jsonb_array_length(v_hard) > 0 then
    perform fleet.rental_stop('stopped', coalesce(v_hard -> 0 ->> 'who' || ': ', '') || (v_hard -> 0 ->> 'title') || '. ' || (v_hard -> 0 ->> 'say'), jsonb_build_object('checks', p_checks));
  end if;
  if jsonb_array_length(v_soft) > 0 then
    if not ('rentals.override' = any (p_perms)) then
      perform fleet.rental_stop('needs_manager', coalesce(v_soft -> 0 ->> 'who' || ': ', '') || (v_soft -> 0 ->> 'title') || '. A manager can allow it.', jsonb_build_object('checks', p_checks));
    end if;
    if nullif(btrim(coalesce(p_reason, '')), '') is null then
      perform fleet.rental_stop('needs_reason', coalesce(v_soft -> 0 ->> 'who' || ': ', '') || (v_soft -> 0 ->> 'title') || '. Give a reason to go on.', jsonb_build_object('checks', p_checks));
    end if;
  end if;
end $$;

create or replace function fleet.rental_lock_car(p_org uuid, p_vehicle text) returns fleet.vehicles
language plpgsql set search_path to '' as $$
declare v fleet.vehicles;
begin
  select * into v from fleet.vehicles where id = p_vehicle and organization_id = p_org::text for update;
  if not found then perform fleet.rental_stop('not_found', 'That car wasn''t found.'); end if;
  return v;
end $$;

-- The rental, locked, with its car locked first. Refuses a stale screen.
create or replace function fleet.rental_open(p_org uuid, p_data jsonb) returns fleet.rentals
language plpgsql set search_path to '' as $$
declare r fleet.rentals; v_id uuid;
begin
  begin v_id := (p_data ->> 'id')::uuid; exception when others then v_id := null; end;
  select * into r from fleet.rentals where id = v_id and organization_id = p_org;
  if not found then perform fleet.rental_stop('not_found', 'That rental wasn''t found.'); end if;
  perform fleet.rental_lock_car(p_org, r.vehicle_id);
  select * into r from fleet.rentals where id = v_id and organization_id = p_org for update;
  if p_data ? 'version' and (p_data ->> 'version')::integer is distinct from r.version then
    perform fleet.rental_stop('changed', 'Someone else changed this. Here is the latest.', jsonb_build_object('version', r.version));
  end if;
  return r;
end $$;
create or replace function fleet.rental_need(p_r fleet.rentals, variadic p_status text[]) returns void
language plpgsql set search_path to '' as $$
begin
  if not (p_r.status = any (p_status)) then
    perform fleet.rental_stop('status', 'This rental is ' || case p_r.status when 'booked' then 'booked' when 'out' then 'out' when 'returned' then 'returned'
      when 'closed' then 'closed' when 'cancelled' then 'cancelled' else 'not picked up' end || ', so that isn''t possible.');
  end if;
end $$;
create or replace function fleet.rental_people(p_rental uuid) returns uuid[]
language sql stable set search_path to '' as $$ select array_agg(renter_id order by main desc) from fleet.rental_drivers where rental_id = p_rental $$;

create or replace function fleet.rental_taken(p_org uuid, p_vehicle text, p_during tstzrange, p_not uuid default null) returns void
language plpgsql set search_path to '' as $$
begin
  perform fleet.rental_stop('taken', 'This car was just taken for those dates.', jsonb_build_object('inTheWay', fleet.rental_in_the_way(p_vehicle, p_during, p_not)));
end $$;

-- ── Renters ─────────────────────────────────────────────────────────────────────────────────────
create or replace function fleet.rental_do_renter_save(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare
  n fleet.renters; v_id uuid; v_mark text := nullif(p_data ->> 'licenceMark', ''); v_other fleet.renters; v_same jsonb; v_diff uuid[]; v_blocked boolean;
  v_name text := fleet.rental_text(p_data, 'name', 'Name', 120, true);
  v_phone text := fleet.rental_text(p_data, 'phone', 'Phone', 40, true);
  v_birth date := fleet.rental_date(p_data, 'birthDate', 'Date of birth', true);
  v_expiry date := fleet.rental_date(p_data, 'licenceExpiry', 'Licence expiry', true);
  v_country text := coalesce(fleet.rental_text(p_data, 'licenceCountry', 'Country', 60), 'Jamaica');
begin
  if v_birth > fleet.rental_day_of(now()) - interval '16 years' or v_birth < date '1900-01-01' then perform fleet.rental_stop('wrong', 'Check the date of birth.', '{"field":"birthDate"}'); end if;
  if nullif(p_data ->> 'id', '') is not null then
    select * into n from fleet.renters where id = (p_data ->> 'id')::uuid and organization_id = p_org for update;
    if not found then perform fleet.rental_stop('not_found', 'That renter wasn''t found.'); end if;
    if n.details_removed_at is not null then perform fleet.rental_stop('removed', 'This renter''s details were removed.'); end if;
    if p_data ? 'version' and (p_data ->> 'version')::integer <> n.version then perform fleet.rental_stop('changed', 'Someone else changed this. Here is the latest.'); end if;
  elsif v_mark is null then
    perform fleet.rental_stop('needed', 'Licence number is needed.', '{"field":"licenceNumber"}');
  end if;
  if v_mark is not null then
    select * into v_other from fleet.renters where organization_id = p_org and licence_mark = v_mark and id is distinct from n.id;
    if found then return jsonb_build_object('id', v_other.id, 'onFile', true, 'name', v_other.name, 'blocked', v_other.blocked_at is not null); end if;
  end if;
  -- Same name and birth date under another number: a person says whether it is the same one.
  select array_agg(x::uuid) into v_diff from jsonb_array_elements_text(coalesce(p_data -> 'differentFrom', '[]'::jsonb)) x;
  v_diff := coalesce(n.different_from, '{}') || coalesce(v_diff, '{}');
  select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'last3', x.licence_last3, 'phone', x.phone, 'blocked', x.blocked_at is not null)), bool_or(x.blocked_at is not null)
    into v_same, v_blocked from fleet.renters x
    where x.organization_id = p_org and x.id is distinct from n.id and x.birth_date = v_birth
      and regexp_replace(lower(x.name), '[^a-z]', '', 'g') = regexp_replace(lower(v_name), '[^a-z]', '', 'g') and not (x.id = any (v_diff));
  if v_same is not null then
    perform fleet.rental_stop('same_person', 'Someone with this name and birth date is already on file. Is this the same person?', jsonb_build_object('people', v_same, 'needsManager', v_blocked));
  end if;
  if not ('rentals.override' = any (p_perms)) and exists (select 1 from fleet.renters x where x.organization_id = p_org and x.blocked_at is not null
    and x.id = any (v_diff) and not (x.id = any (coalesce(n.different_from, '{}')))) then
    perform fleet.rental_stop('needs_manager', 'That person is marked do not rent. A manager has to say they are different people.');
  end if;
  if n.id is null then
    insert into fleet.renters (organization_id, name, licence_country, created_by) values (p_org, v_name, v_country, p_user) returning * into n;
    perform fleet.rental_event(p_org, null, 'renter_added', p_user, null, null, null, n.id);
  else
    perform fleet.rental_event(p_org, null, 'renter_changed', p_user, null, null, null, n.id);
  end if;
  perform fleet.rental_drop_files(p_org, jsonb_build_array(jsonb_build_object('file', n.licence_front_file), jsonb_build_object('file', n.licence_back_file), jsonb_build_object('file', n.passport_file)));
  update fleet.renters set
    name = v_name, phone = v_phone, birth_date = v_birth, licence_expiry = v_expiry, licence_country = v_country,
    email = fleet.rental_text(p_data, 'email', 'Email', 160), address = fleet.rental_text(p_data, 'address', 'Address', 300),
    issued_by = fleet.rental_text(p_data, 'issuedBy', 'Issued by', 120), licence_class = fleet.rental_text(p_data, 'licenceClass', 'Class', 40),
    first_issued = fleet.rental_date(p_data, 'firstIssued', 'First issued'),
    emergency_name = fleet.rental_text(p_data, 'emergencyName', 'Emergency contact', 120), emergency_phone = fleet.rental_text(p_data, 'emergencyPhone', 'Emergency phone', 40),
    notes = fleet.rental_text(p_data, 'notes', 'Notes', 1000),
    licence_mark = coalesce(v_mark, licence_mark), licence_code = coalesce(nullif(p_data ->> 'licenceCode', ''), licence_code),
    licence_last3 = coalesce(nullif(p_data ->> 'licenceLast3', ''), licence_last3),
    passport_code = coalesce(nullif(p_data ->> 'passportCode', ''), passport_code),
    licence_front_file = coalesce(nullif(p_data ->> 'licenceFrontFile', ''), licence_front_file),
    licence_back_file = coalesce(nullif(p_data ->> 'licenceBackFile', ''), licence_back_file),
    passport_file = coalesce(nullif(p_data ->> 'passportFile', ''), passport_file),
    -- Details just entered are kept at least 12 months, whenever the last rental was.
    purge_on = greatest(purge_on, (fleet.rental_day_of(now()) + interval '12 months')::date),
    different_from = v_diff, version = version + 1, updated_at = now()
  where id = n.id returning * into n;
  return jsonb_build_object('id', n.id, 'version', n.version, 'samePhone', (select x.name from fleet.renters x where x.organization_id = p_org and x.id <> n.id
    and regexp_replace(x.phone, '\D', '', 'g') = regexp_replace(v_phone, '\D', '', 'g') and length(regexp_replace(v_phone, '\D', '', 'g')) >= 7 limit 1));
end $$;

create or replace function fleet.rental_do_renter_block(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare v_reason text := fleet.rental_text(p_data, 'reason', 'Reason', 300, true); v_id uuid;
begin
  update fleet.renters set blocked_at = now(), blocked_by = p_user, blocked_reason = v_reason, version = version + 1, updated_at = now()
    where id = (p_data ->> 'id')::uuid and organization_id = p_org and blocked_at is null returning id into v_id;
  if v_id is null then perform fleet.rental_stop('not_found', 'That renter wasn''t found, or is already marked.'); end if;
  perform fleet.rental_event(p_org, null, 'blocked', p_user, v_reason, null, null, v_id);
  return jsonb_build_object('id', v_id);
end $$;
create or replace function fleet.rental_do_renter_allow(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare v_reason text := fleet.rental_text(p_data, 'reason', 'Reason', 300, true); n fleet.renters;
begin
  update fleet.renters set blocked_at = null, blocked_by = null, blocked_reason = null, version = version + 1, updated_at = now()
    where id = (p_data ->> 'id')::uuid and organization_id = p_org and blocked_at is not null returning * into n;
  if n.id is null then perform fleet.rental_stop('not_found', 'That renter isn''t marked.'); end if;
  perform fleet.rental_event(p_org, null, 'allowed_again', p_user, v_reason, null, null, n.id);
  -- Their details were already removed: the name and fingerprint kept for the mark go too, so they are added like anyone new.
  if n.details_removed_at is not null then perform fleet.rental_strip_renter(n, true, p_user); end if;
  return jsonb_build_object('id', n.id, 'removed', n.details_removed_at is not null);
end $$;

-- Takes off the contact and licence details. Used by a person, and by the nightly job when their time is over.
create or replace function fleet.rental_strip_renter(p_n fleet.renters, p_everything boolean, p_user uuid) returns void
language plpgsql security definer set search_path to '' as $$
begin
  insert into fleet.rental_file_purges (file, organization_id)
    select f, p_n.organization_id from unnest(array[p_n.licence_front_file, p_n.licence_back_file, p_n.passport_file]) f where f is not null on conflict do nothing;
  update fleet.renters set
    licence_code = null, passport_code = null, licence_front_file = null, licence_back_file = null, passport_file = null,
    -- Someone marked do not rent keeps a name, the fingerprint and the reason, so the mark still works.
    licence_mark = case when blocked_at is not null then licence_mark end,
    licence_last3 = null, licence_class = null, licence_expiry = null, first_issued = null, issued_by = null,
    name = case when p_everything and blocked_at is null then 'Removed renter' else name end,
    phone = case when p_everything then null else phone end, email = case when p_everything then null else email end,
    address = case when p_everything then null else address end, birth_date = case when p_everything and blocked_at is null then null else birth_date end,
    emergency_name = case when p_everything then null else emergency_name end, emergency_phone = case when p_everything then null else emergency_phone end,
    notes = case when p_everything then null else notes end,
    details_removed_at = case when p_everything then now() else details_removed_at end,
    version = version + 1, updated_at = now()
  where id = p_n.id;
end $$;
create or replace function fleet.rental_do_renter_remove(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare n fleet.renters;
begin
  select * into n from fleet.renters where id = (p_data ->> 'id')::uuid and organization_id = p_org for update;
  if not found then perform fleet.rental_stop('not_found', 'That renter wasn''t found.'); end if;
  if exists (select 1 from fleet.rental_drivers d join fleet.rentals r on r.id = d.rental_id where d.renter_id = n.id and d.organization_id = p_org and r.status in ('booked', 'out', 'returned'))
    or exists (select 1 from fleet.rental_money(p_org, coalesce((select array_agg(r.id) from fleet.rentals r where r.renter_id = n.id and r.organization_id = p_org), '{}'::uuid[])) m where m.owed <> 0 or m.deposit_held <> 0) then
    perform fleet.rental_stop('still_open', 'There is a rental still open, or money still owed. Finish that first.');
  end if;
  perform fleet.rental_strip_renter(n, true, p_user);
  perform fleet.rental_event(p_org, null, 'details_removed', p_user, null, null, null, n.id);
  return jsonb_build_object('id', n.id);
end $$;

-- ── Prices and settings ─────────────────────────────────────────────────────────────────────────
create or replace function fleet.rental_do_prices_save(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare v fleet.vehicles; t fleet.rental_car_terms; v_offered boolean := coalesce((p_data ->> 'offered')::boolean, false); v_day bigint := fleet.rental_minor(p_data, 'dayMinor', 'Price per day'); w record; v_paper text;
begin
  -- The night job looks after companies with settings, so they are made with the first price.
  perform fleet.rental_settings_of(p_org);
  v := fleet.rental_lock_car(p_org, p_data ->> 'vehicleId');
  select x.insurance_file into v_paper from fleet.rental_car_terms x where x.vehicle_id = v.id and x.organization_id = p_org;
  if v_offered and coalesce(v_day, 0) = 0 then perform fleet.rental_stop('needed', 'Add a price per day before offering this car.', '{"field":"dayMinor"}'); end if;
  if (p_data ->> 'kmPerDay')::numeric <= 0 or (p_data ->> 'kmPerDay')::numeric > 5000 then perform fleet.rental_stop('wrong', 'Check the km per day.', '{"field":"kmPerDay"}'); end if;
  if (p_data ->> 'tankLitres')::numeric <= 0 or (p_data ->> 'tankLitres')::numeric > 500 then perform fleet.rental_stop('wrong', 'Check the tank size.', '{"field":"tankLitres"}'); end if;
  insert into fleet.rental_car_terms (vehicle_id, organization_id, offered, day_minor, week_minor, month_minor, deposit_minor, km_per_day, extra_km_minor, tank_litres, insurance_covers_hire, insurance_file, updated_by)
  values (v.id, p_org, v_offered, nullif(v_day, 0), nullif(fleet.rental_minor(p_data, 'weekMinor', 'Price per week'), 0), nullif(fleet.rental_minor(p_data, 'monthMinor', 'Price for 30 days'), 0),
    coalesce(fleet.rental_minor(p_data, 'depositMinor', 'Deposit'), 0), (p_data ->> 'kmPerDay')::integer, coalesce(fleet.rental_minor(p_data, 'extraKmMinor', 'Price per extra km'), 0),
    (p_data ->> 'tankLitres')::numeric, coalesce((p_data ->> 'insuranceCoversHire')::boolean, false), nullif(p_data ->> 'insuranceFile', ''), p_user)
  on conflict (vehicle_id) do update set offered = excluded.offered, day_minor = excluded.day_minor, week_minor = excluded.week_minor, month_minor = excluded.month_minor,
    deposit_minor = excluded.deposit_minor, km_per_day = excluded.km_per_day, extra_km_minor = excluded.extra_km_minor, tank_litres = excluded.tank_litres,
    insurance_covers_hire = excluded.insurance_covers_hire, insurance_file = coalesce(excluded.insurance_file, fleet.rental_car_terms.insurance_file), updated_at = now(), updated_by = p_user
  returning * into t;
  if v_paper is distinct from t.insurance_file then perform fleet.rental_drop_files(p_org, jsonb_build_object('file', v_paper)); end if;
  -- A car offered for rent is listed under Rental too, beside any other work it does.
  if v_offered and not ('rental' = any (coalesce(v.service_lines, '{}'))) then
    update fleet.vehicles set service_lines = coalesce(service_lines, '{}') || '{rental}'::text[], payload_json = coalesce(payload_json, '{}') || jsonb_build_object('serviceLines', to_jsonb(coalesce(service_lines, '{}') || '{rental}'::text[]))
    where id = v.id;
  end if;
  -- A car that already has an open shop job is held from the start.
  for w in select o.id from fleet.service_work_orders o where o.vehicle_id = v.id and o.organization_id = p_org::text and o.status not in ('done', 'cancelled') loop
    perform fleet.rental_sync_shop_hold(w.id);
  end loop;
  return jsonb_build_object('vehicleId', t.vehicle_id);
end $$;
create or replace function fleet.rental_do_prices_copy(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare t fleet.rental_car_terms; v_n integer := 0; x text;
begin
  select * into t from fleet.rental_car_terms where vehicle_id = p_data ->> 'vehicleId' and organization_id = p_org;
  if not found then perform fleet.rental_stop('not_found', 'Save this car''s prices first.'); end if;
  for x in select distinct e from jsonb_array_elements_text(coalesce(p_data -> 'toVehicleIds', '[]'::jsonb)) e order by e loop
    perform fleet.rental_lock_car(p_org, x);
    -- The tank and the insurance paper belong to one car and are never copied.
    insert into fleet.rental_car_terms (vehicle_id, organization_id, day_minor, week_minor, month_minor, deposit_minor, km_per_day, extra_km_minor, updated_by)
    values (x, p_org, t.day_minor, t.week_minor, t.month_minor, t.deposit_minor, t.km_per_day, t.extra_km_minor, p_user)
    on conflict (vehicle_id) do update set day_minor = excluded.day_minor, week_minor = excluded.week_minor, month_minor = excluded.month_minor, deposit_minor = excluded.deposit_minor,
      km_per_day = excluded.km_per_day, extra_km_minor = excluded.extra_km_minor, updated_at = now(), updated_by = p_user;
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('copied', v_n);
end $$;
create or replace function fleet.rental_do_settings_save(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare s fleet.rental_settings; v_text text; k text; v_lo integer; v_hi integer; v_name text;
begin
  perform fleet.rental_settings_of(p_org);
  select * into s from fleet.rental_settings where organization_id = p_org for update;
  if p_data ? 'version' and (p_data ->> 'version')::integer <> s.version then perform fleet.rental_stop('changed', 'Someone else changed this. Here is the latest.'); end if;
  if coalesce((p_data ->> 'gctRegistered')::boolean, false) then
    perform fleet.rental_stop('gct', 'Roam can''t add GCT to rental bills yet, so a company registered for GCT can''t use Rental for now.');
  end if;
  for k, v_lo, v_hi, v_name in select * from (values ('freeMinutes', 0, 720, 'Free time'), ('gapHours', 0, 72, 'Hours kept free'), ('missedHours', 1, 168, 'Hours before a missed pickup'),
    ('minAge', 17, 99, 'Youngest renter'), ('keepDepositDays', 0, 60, 'Days to keep the deposit')) t loop
    if p_data ? k and (jsonb_typeof(p_data -> k) <> 'number' or (p_data ->> k)::numeric not between v_lo and v_hi or (p_data ->> k)::numeric <> trunc((p_data ->> k)::numeric)) then
      perform fleet.rental_stop('wrong', v_name || ' can be ' || v_lo || ' to ' || v_hi || '.', jsonb_build_object('field', k));
    end if;
  end loop;
  v_text := case when p_data ? 'agreementText' then coalesce(p_data ->> 'agreementText', '') else s.agreement_text end;
  if length(v_text) > 40000 then perform fleet.rental_stop('wrong', 'The agreement is too long.', '{"field":"agreementText"}'); end if;
  update fleet.rental_settings set
    free_minutes = coalesce((p_data ->> 'freeMinutes')::integer, free_minutes), gap_hours = coalesce((p_data ->> 'gapHours')::integer, gap_hours),
    missed_hours = coalesce((p_data ->> 'missedHours')::integer, missed_hours), min_age = coalesce((p_data ->> 'minAge')::integer, min_age),
    keep_deposit_days = coalesce((p_data ->> 'keepDepositDays')::integer, keep_deposit_days),
    fuel_litre_minor = case when p_data ? 'fuelLitreMinor' then nullif(fleet.rental_minor(p_data, 'fuelLitreMinor', 'Fuel price'), 0) else fuel_litre_minor end,
    cancel_fee_minor = case when p_data ? 'cancelFeeMinor' then coalesce(fleet.rental_minor(p_data, 'cancelFeeMinor', 'Cancellation fee'), 0) else cancel_fee_minor end,
    no_show_fee_minor = case when p_data ? 'noShowFeeMinor' then coalesce(fleet.rental_minor(p_data, 'noShowFeeMinor', 'Missed pickup fee'), 0) else no_show_fee_minor end,
    company_name = case when p_data ? 'companyName' then fleet.rental_text(p_data, 'companyName', 'Company name', 160) else company_name end,
    company_phone = case when p_data ? 'companyPhone' then fleet.rental_text(p_data, 'companyPhone', 'Company phone', 40) else company_phone end,
    agreement_text = v_text, agreement_version = agreement_version + (case when v_text is distinct from agreement_text then 1 else 0 end),
    version = version + 1, updated_at = now(), updated_by = p_user
  where organization_id = p_org returning * into s;
  return jsonb_build_object('version', s.version, 'agreementVersion', s.agreement_version);
end $$;

-- ── Book, change, cancel ────────────────────────────────────────────────────────────────────────
create or replace function fleet.rental_do_book(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare
  s fleet.rental_settings; v fleet.vehicles; t fleet.rental_car_terms; r fleet.rentals; q jsonb; v_people uuid[]; v_checks jsonb; v_way jsonb;
  v_start timestamptz := fleet.rental_time(p_data, 'startAt', 'Pickup time'); v_due timestamptz := fleet.rental_time(p_data, 'dueAt', 'Return time');
  v_days integer; v_during tstzrange; v_discount bigint := coalesce(fleet.rental_minor(p_data, 'discountMinor', 'Discount'), 0); v_why text; v_number integer;
begin
  if not exists (select 1 from public.organizations o where o.id = p_org and 'rental' = any (o.service_lines)) then perform fleet.rental_stop('off', 'Rental isn''t switched on for this company.'); end if;
  perform fleet.rental_settings_of(p_org);
  v := fleet.rental_lock_car(p_org, p_data ->> 'vehicleId');
  select * into s from fleet.rental_settings where organization_id = p_org for update;
  if v_due <= v_start then perform fleet.rental_stop('wrong', 'The return has to be after the pickup.', '{"field":"dueAt"}'); end if;
  if v_start < now() - interval '7 days' then perform fleet.rental_stop('wrong', 'A pickup can be up to 7 days ago.', '{"field":"startAt"}'); end if;
  if v_due <= now() then perform fleet.rental_stop('wrong', 'The return has to be after now.', '{"field":"dueAt"}'); end if;
  if v_start > now() + interval '18 months' then perform fleet.rental_stop('wrong', 'A booking can start up to 18 months from now.', '{"field":"startAt"}'); end if;
  if v_start < now() - interval '30 minutes' then v_why := fleet.rental_text(p_data, 'pastReason', 'A reason for a pickup in the past', 300, true); end if;
  select * into t from fleet.rental_car_terms where vehicle_id = v.id and organization_id = p_org;
  if not found or not t.offered then perform fleet.rental_stop('not_offered', 'This car isn''t offered for rent.'); end if;
  v_days := fleet.rental_days_between(v_start, v_due, s.free_minutes);
  if v_days > 399 then perform fleet.rental_stop('wrong', 'A rental can be up to 399 days.', '{"field":"dueAt"}'); end if;
  q := fleet.rental_quote(t.day_minor, t.week_minor, t.month_minor, v_days);
  if v_discount > 0 then
    if not ('rentals.money' = any (p_perms)) then perform fleet.rental_stop('not_allowed', 'You can''t give a discount.'); end if;
    perform fleet.rental_text(p_data, 'discountReason', 'A reason for the discount', 300, true);
    if v_discount >= (q ->> 'total')::bigint then perform fleet.rental_stop('wrong', 'The discount has to be less than the price.', '{"field":"discountMinor"}'); end if;
  end if;
  select array_agg(distinct x) into v_people from (select (p_data ->> 'renterId')::uuid as x union all select e::uuid from jsonb_array_elements_text(coalesce(p_data -> 'extraDriverIds', '[]'::jsonb)) e) y where x is not null;
  if p_data ->> 'renterId' is null then perform fleet.rental_stop('needed', 'Pick the renter.', '{"field":"renterId"}'); end if;
  if (select count(*) from fleet.renters n where n.organization_id = p_org and n.id = any (v_people) and n.details_removed_at is null) <> cardinality(v_people) then perform fleet.rental_stop('not_found', 'That renter wasn''t found.'); end if;
  v_during := tstzrange(v_start, v_due + make_interval(hours => s.gap_hours));
  v_way := fleet.rental_in_the_way(v.id, v_during);
  if v_way is not null then perform fleet.rental_stop('taken', 'This car isn''t free for those dates. ' || (v_way ->> 'say') || '.', jsonb_build_object('inTheWay', v_way)); end if;
  v_checks := fleet.rental_checks(p_org, v.id, v_people, v_start, v_due, false);
  perform fleet.rental_refuse_stops(v_checks, p_perms, p_data ->> 'overrideReason');
  update fleet.rental_settings set next_number = next_number + 1 where organization_id = p_org returning next_number - 1 into v_number;
  insert into fleet.rentals (organization_id, number, renter_id, vehicle_id, start_at, due_at, day_minor, week_minor, month_minor, days, mix, hire_minor, deposit_due_minor,
    cancel_fee_minor, no_show_fee_minor, free_minutes, km_per_day, extra_km_minor, pickup_place, note, past_reason, override_reason, created_by)
  values (p_org, v_number, (p_data ->> 'renterId')::uuid, v.id, v_start, v_due, t.day_minor, t.week_minor, t.month_minor, v_days, q, (q ->> 'total')::bigint, t.deposit_minor,
    coalesce(fleet.rental_minor(p_data, 'cancelFeeMinor', 'Cancellation fee'), s.cancel_fee_minor), coalesce(fleet.rental_minor(p_data, 'noShowFeeMinor', 'Missed pickup fee'), s.no_show_fee_minor),
    s.free_minutes, t.km_per_day, t.extra_km_minor, fleet.rental_text(p_data, 'pickupPlace', 'Pickup place', 160), fleet.rental_text(p_data, 'note', 'Note', 1000), v_why,
    fleet.rental_text(p_data, 'overrideReason', 'Reason'), p_user)
  returning * into r;
  insert into fleet.rental_drivers (organization_id, rental_id, renter_id, main) select p_org, r.id, x, x = r.renter_id from unnest(v_people) x;
  begin
    insert into fleet.rental_holds (organization_id, vehicle_id, kind, rental_id, during, created_by) values (p_org, v.id, 'rental', r.id, v_during, p_user);
  exception when exclusion_violation then perform fleet.rental_taken(p_org, v.id, v_during, r.id);
  end;
  perform fleet.rental_event(p_org, r.id, 'booked', p_user, coalesce('Allowed: ' || r.override_reason, v_why));
  if v_discount > 0 then perform fleet.rental_add_charge(r, 'discount', v_discount, p_user, jsonb_build_object('reason', p_data ->> 'discountReason')); end if;
  return jsonb_build_object('id', r.id, 'number', r.number, 'warnings', (select coalesce(jsonb_agg(c), '[]'::jsonb) from jsonb_array_elements(v_checks) c where c ->> 'level' = 'warn'));
end $$;

-- A discount given earlier can't end up bigger than what is charged: the renter would seem to have paid ahead.
create or replace function fleet.rental_discount_fits(p_r fleet.rentals) returns void
language plpgsql set search_path to '' as $$
declare m record;
begin
  select * into m from fleet.rental_money(p_r.organization_id, array[p_r.id]);
  if m.discounts > 0 and m.discounts > m.hire + m.extras then
    perform fleet.rental_stop('discount', 'The discount of ' || fleet.rental_money_text(m.discounts) || ' would be more than the new total of ' || fleet.rental_money_text(m.hire + m.extras) || '. Take the discount off first.');
  end if;
end $$;

create or replace function fleet.rental_do_change_dates(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare r fleet.rentals := fleet.rental_open(p_org, p_data); s fleet.rental_settings := fleet.rental_settings_of(p_org); v_start timestamptz; v_due timestamptz := fleet.rental_time(p_data, 'dueAt', 'Return time');
  v_days integer; q jsonb; v_during tstzrange; v_way jsonb; v_checks jsonb; b fleet.rentals;
begin
  perform fleet.rental_need(r, 'booked', 'out');
  b := r;
  v_start := case when r.status = 'booked' and nullif(p_data ->> 'startAt', '') is not null then fleet.rental_time(p_data, 'startAt', 'Pickup time') else r.start_at end;
  if v_due <= v_start then perform fleet.rental_stop('wrong', 'The return has to be after the pickup.', '{"field":"dueAt"}'); end if;
  if v_due <= now() then perform fleet.rental_stop('wrong', 'The return has to be after now.', '{"field":"dueAt"}'); end if;
  if r.status = 'out' and v_due < r.due_at then perform fleet.rental_stop('wrong', 'The car is out. If it comes back early, take it back early: the agreed price stays.', '{"field":"dueAt"}'); end if;
  if v_start < now() - interval '7 days' and v_start <> r.start_at then perform fleet.rental_stop('wrong', 'A pickup can be up to 7 days ago.', '{"field":"startAt"}'); end if;
  v_days := fleet.rental_days_between(v_start, v_due, r.free_minutes);
  if v_days > 399 then perform fleet.rental_stop('wrong', 'A rental can be up to 399 days.', '{"field":"dueAt"}'); end if;
  q := fleet.rental_quote(r.day_minor, r.week_minor, r.month_minor, v_days);
  -- Out already: held from when this car went out, which after a swap is later than the pickup.
  v_during := tstzrange(case when r.status = 'out' then coalesce((select lower(x.during) from fleet.rental_holds x where x.rental_id = r.id and x.released_at is null), v_start) else v_start end, v_due + make_interval(hours => s.gap_hours));
  v_way := fleet.rental_in_the_way(r.vehicle_id, v_during, r.id);
  if v_way is not null then perform fleet.rental_stop('taken', 'The car isn''t free for those dates. ' || (v_way ->> 'say') || '.', jsonb_build_object('inTheWay', v_way)); end if;
  v_checks := fleet.rental_checks(p_org, r.vehicle_id, fleet.rental_people(r.id), v_start, v_due, false, r.id);
  -- An extension is refused by the renter's own papers. Things about the car are shown, not stopped: it is already out.
  if r.status = 'out' then select coalesce(jsonb_agg(c), '[]'::jsonb) into v_checks from jsonb_array_elements(v_checks) c where c ->> 'about' = 'renter' and c ->> 'code' in ('licence', 'blocked'); end if;
  perform fleet.rental_refuse_stops(v_checks, p_perms, p_data ->> 'overrideReason');
  begin
    update fleet.rental_holds set during = v_during where rental_id = r.id and released_at is null;
  exception when exclusion_violation then perform fleet.rental_taken(p_org, r.vehicle_id, v_during, r.id);
  end;
  update fleet.rentals set start_at = v_start, due_at = v_due, days = greatest(v_days, days_posted), mix = q, hire_minor = greatest((q ->> 'total')::bigint, case when status = 'out' then hire_minor else 0 end),
    base_day = days_posted, base_minor = coalesce((select sum(d.amount_minor) from fleet.rental_days d where d.rental_id = r.id), 0), version = version + 1, updated_at = now()
  where id = r.id returning * into r;
  perform fleet.rental_discount_fits(r);
  perform fleet.rental_event(p_org, r.id, 'dates_changed', p_user, b.days || ' to ' || r.days || ' days, ' || fleet.rental_money_text(b.hire_minor) || ' to ' || fleet.rental_money_text(r.hire_minor),
    jsonb_build_object('startAt', b.start_at, 'dueAt', b.due_at), jsonb_build_object('startAt', r.start_at, 'dueAt', r.due_at));
  return jsonb_build_object('id', r.id, 'version', r.version, 'addedMinor', r.hire_minor - b.hire_minor);
end $$;

create or replace function fleet.rental_do_change_car(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare r fleet.rentals; s fleet.rental_settings := fleet.rental_settings_of(p_org); t fleet.rental_car_terms; q jsonb; v_way jsonb; v_during tstzrange; v_old text; v_new text := p_data ->> 'vehicleId'; v_checks jsonb; b bigint;
begin
  -- Both cars are locked in the same order everywhere, so two people swapping can't wait on each other for ever.
  select x.vehicle_id into v_old from fleet.rentals x where x.id = (p_data ->> 'id')::uuid and x.organization_id = p_org;
  perform 1 from fleet.vehicles v where v.id in (v_old, v_new) and v.organization_id = p_org::text order by v.id for update;
  r := fleet.rental_open(p_org, p_data);
  perform fleet.rental_need(r, 'booked');
  if v_new = r.vehicle_id then perform fleet.rental_stop('wrong', 'Pick another car.'); end if;
  perform fleet.rental_lock_car(p_org, v_new);
  select * into t from fleet.rental_car_terms where vehicle_id = v_new and organization_id = p_org and offered;
  if not found then perform fleet.rental_stop('not_offered', 'This car isn''t offered for rent.'); end if;
  v_during := tstzrange(r.start_at, r.due_at + make_interval(hours => s.gap_hours));
  v_way := fleet.rental_in_the_way(v_new, v_during, r.id);
  if v_way is not null then perform fleet.rental_stop('taken', 'That car isn''t free for these dates. ' || (v_way ->> 'say') || '.', jsonb_build_object('inTheWay', v_way)); end if;
  v_checks := fleet.rental_checks(p_org, v_new, '{}'::uuid[], r.start_at, r.due_at, false, r.id);
  perform fleet.rental_refuse_stops(v_checks, p_perms, null);
  q := fleet.rental_quote(t.day_minor, t.week_minor, t.month_minor, r.days);
  b := r.hire_minor;
  begin
    update fleet.rental_holds set vehicle_id = v_new, during = v_during where rental_id = r.id and released_at is null;
  exception when exclusion_violation then perform fleet.rental_taken(p_org, v_new, v_during, r.id);
  end;
  -- A hand-over started on the first car is not carried to the second.
  perform fleet.rental_drop_files(p_org, (select jsonb_agg(jsonb_build_array(h.draft, h.marks, h.signatures, (select jsonb_agg(jsonb_build_object('file', p.file)) from fleet.rental_photos p where p.handover_id = h.id))) from fleet.rental_handovers h where h.rental_id = r.id and h.done_at is null));
  delete from fleet.rental_photos p using fleet.rental_handovers h where p.handover_id = h.id and h.rental_id = r.id and h.done_at is null;
  delete from fleet.rental_handovers h where h.rental_id = r.id and h.done_at is null;
  update fleet.rentals set vehicle_id = v_new, day_minor = t.day_minor, week_minor = t.week_minor, month_minor = t.month_minor, mix = q, hire_minor = (q ->> 'total')::bigint,
    deposit_due_minor = t.deposit_minor, km_per_day = t.km_per_day, extra_km_minor = t.extra_km_minor, version = version + 1, updated_at = now() where id = r.id returning * into r;
  perform fleet.rental_discount_fits(r);
  perform fleet.rental_event(p_org, r.id, 'car_changed', p_user, p_data ->> 'reason', jsonb_build_object('vehicleId', v_old), jsonb_build_object('vehicleId', v_new));
  return jsonb_build_object('id', r.id, 'version', r.version, 'addedMinor', r.hire_minor - b);
end $$;

create or replace function fleet.rental_end_unused(p_r fleet.rentals, p_status text, p_reason text, p_user uuid) returns fleet.rentals
language plpgsql security definer set search_path to '' as $$
declare r fleet.rentals; c record;
begin
  update fleet.rental_holds set released_at = now() where rental_id = p_r.id and released_at is null;
  update fleet.rentals set status = p_status, hire_counts = false, end_reason = p_reason, version = version + 1, updated_at = now() where id = p_r.id returning * into r;
  -- No day was used, so a discount on it goes too.
  for c in select x.id from fleet.rental_charges x where x.rental_id = r.id and x.kind = 'discount' and x.undoes is null and not exists (select 1 from fleet.rental_charges u where u.undoes = x.id) loop
    perform fleet.rental_undo_charge(r, c.id, 'Booking ended', p_user);
  end loop;
  perform fleet.rental_event(r.organization_id, r.id, p_status, p_user, p_reason);
  return r;
end $$;
create or replace function fleet.rental_do_cancel(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare r fleet.rentals := fleet.rental_open(p_org, p_data);
begin
  perform fleet.rental_need(r, 'booked');
  r := fleet.rental_end_unused(r, 'cancelled', fleet.rental_text(p_data, 'reason', 'Reason', 300, true), p_user);
  return jsonb_build_object('id', r.id, 'version', r.version);
end $$;
create or replace function fleet.rental_do_no_show(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare r fleet.rentals := fleet.rental_open(p_org, p_data);
begin
  perform fleet.rental_need(r, 'booked');
  if now() < r.start_at then perform fleet.rental_stop('wrong', 'The pickup time hasn''t come yet. Cancel the booking instead.'); end if;
  r := fleet.rental_end_unused(r, 'no_show', fleet.rental_text(p_data, 'reason', 'Reason'), p_user);
  return jsonb_build_object('id', r.id, 'version', r.version);
end $$;

create or replace function fleet.rental_do_off_road(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare v fleet.vehicles := fleet.rental_lock_car(p_org, p_data ->> 'vehicleId'); v_from timestamptz := fleet.rental_time(p_data, 'from', 'From'); v_to timestamptz; v_during tstzrange; v_clash boolean; h fleet.rental_holds;
begin
  if not exists (select 1 from fleet.rental_car_terms t where t.vehicle_id = v.id and t.organization_id = p_org) then perform fleet.rental_stop('not_offered', 'Offer this car for rent first.'); end if;
  if nullif(p_data ->> 'until', '') is not null then v_to := fleet.rental_time(p_data, 'until', 'Until'); end if;
  if v_to is not null and v_to <= greatest(v_from, now()) then perform fleet.rental_stop('wrong', 'The end has to be later.', '{"field":"until"}'); end if;
  v_during := tstzrange(v_from, v_to);
  v_clash := exists (select 1 from fleet.rental_holds x where x.vehicle_id = v.id and x.released_at is null and not x.clash and x.during && v_during);
  insert into fleet.rental_holds (organization_id, vehicle_id, kind, during, clash, reason, created_by)
  values (p_org, v.id, 'off_road', v_during, v_clash, fleet.rental_text(p_data, 'reason', 'Reason', 300, true), p_user) returning * into h;
  return jsonb_build_object('id', h.id, 'clash', v_clash);
end $$;
create or replace function fleet.rental_do_off_road_end(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare v_id uuid;
begin
  update fleet.rental_holds set released_at = now() where id = (p_data ->> 'holdId')::uuid and organization_id = p_org and kind = 'off_road' and released_at is null returning id into v_id;
  if v_id is null then perform fleet.rental_stop('not_found', 'This car is already back on the road.'); end if;
  return jsonb_build_object('id', v_id);
end $$;
create or replace function fleet.rental_do_car_ready(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
begin
  perform fleet.rental_lock_car(p_org, p_data ->> 'vehicleId');
  update fleet.rental_handovers set next_use = 'ready' where organization_id = p_org and vehicle_id = p_data ->> 'vehicleId' and kind = 'in' and next_use = 'clean' and done_at is not null;
  return jsonb_build_object('vehicleId', p_data ->> 'vehicleId');
end $$;

-- ── Money ───────────────────────────────────────────────────────────────────────────────────────
create or replace function fleet.rental_money_one(p_r fleet.rentals) returns table (owed bigint, deposit_held bigint, costs_to_come integer, paid bigint, refunded bigint)
language sql stable set search_path to '' as $$ select m.owed, m.deposit_held, m.costs_to_come, m.paid, m.refunded from fleet.rental_money(p_r.organization_id, array[p_r.id]) m $$;

create or replace function fleet.rental_touch(p_id uuid) returns integer
language sql set search_path to '' as $$ update fleet.rentals set version = version + 1, updated_at = now() where id = p_id returning version $$;

create or replace function fleet.rental_do_pay(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare r fleet.rentals := fleet.rental_open(p_org, p_data); m record; v_minor bigint := fleet.rental_minor(p_data, 'amountMinor', 'Amount', true); v_id uuid; v_for text := p_data ->> 'purpose';
begin
  select * into m from fleet.rental_money_one(r);
  if v_for = 'deposit' then
    perform fleet.rental_need(r, 'booked', 'out');
    v_id := fleet.rental_add_payment(r, 'deposit_in', v_minor, p_user, p_data);
  elsif v_for = 'rental' then
    perform fleet.rental_need(r, 'booked', 'out', 'returned', 'cancelled', 'no_show');
    if r.status in ('cancelled', 'no_show') and m.owed <= 0 then perform fleet.rental_stop('wrong', 'Nothing is owed on this booking.'); end if;
    if v_minor > greatest(0, m.owed) and not coalesce((p_data ->> 'keepExtra')::boolean, false) then
      perform fleet.rental_stop('more_than_owed', 'That is ' || fleet.rental_money_text(v_minor - greatest(0, m.owed)) || ' more than is owed. Keep the extra for later days?', jsonb_build_object('extraMinor', v_minor - greatest(0, m.owed)));
    end if;
    v_id := fleet.rental_add_payment(r, 'payment', v_minor, p_user, p_data);
  else perform fleet.rental_stop('needed', 'Pick what it is for.', '{"field":"purpose"}');
  end if;
  return jsonb_build_object('id', r.id, 'paymentId', v_id, 'version', fleet.rental_touch(r.id));
end $$;

create or replace function fleet.rental_do_undo_payment(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare r fleet.rentals; p fleet.rental_payments; u fleet.rental_payments; m record; v_reason text := fleet.rental_text(p_data, 'reason', 'Reason', 300, true);
begin
  select * into p from fleet.rental_payments where id = (p_data ->> 'paymentId')::uuid and organization_id = p_org;
  if not found or p.undoes is not null then perform fleet.rental_stop('not_found', 'That payment wasn''t found.'); end if;
  r := fleet.rental_open(p_org, jsonb_build_object('id', p.rental_id) || (p_data - 'id'));
  if exists (select 1 from fleet.rental_payments x where x.undoes = p.id) then perform fleet.rental_stop('done_already', 'That payment was already undone.'); end if;
  if exists (select 1 from fleet.rental_banking_payments b where b.payment_id = p.id and b.undone_at is null) then perform fleet.rental_stop('banked', 'This payment is matched to a bank line. Unmatch it first.'); end if;
  if p.kind = 'write_off' and not ('rentals.override' = any (p_perms)) then perform fleet.rental_stop('not_allowed', 'You can''t undo a write-off.'); end if;
  if r.status = 'closed' then update fleet.rentals set status = 'returned', closed_at = null where id = r.id returning * into r; end if;
  insert into fleet.rental_payments (organization_id, rental_id, kind, amount_minor, method, paid_on, reason, undoes, created_by)
  values (p_org, r.id, p.kind, p.amount_minor, p.method, fleet.rental_day_of(now()), v_reason, p.id, p_user) returning * into u;
  select * into m from fleet.rental_money_one(r);
  if m.deposit_held < 0 then perform fleet.rental_stop('deposit', 'That deposit was already used or given back.'); end if;
  perform fleet.rental_payment_post(r, u, p_user);
  perform fleet.rental_event(p_org, r.id, 'payment_undone', p_user, fleet.rental_money_text(p.amount_minor) || '. ' || v_reason);
  return jsonb_build_object('id', r.id, 'version', fleet.rental_touch(r.id));
end $$;

create or replace function fleet.rental_do_refund(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare r fleet.rentals := fleet.rental_open(p_org, p_data); m record; v_minor bigint := fleet.rental_minor(p_data, 'amountMinor', 'Amount', true); v_id uuid; v_deposit boolean := p_data ->> 'purpose' = 'deposit';
begin
  perform fleet.rental_need(r, 'booked', 'out', 'returned', 'cancelled', 'no_show');
  select * into m from fleet.rental_money_one(r);
  if v_deposit then
    if v_minor > m.deposit_held then perform fleet.rental_stop('too_much', 'Only ' || fleet.rental_money_text(m.deposit_held) || ' deposit is held.', '{"field":"amountMinor"}'); end if;
    if r.status = 'returned' and m.owed > 0 then perform fleet.rental_stop('owed', fleet.rental_money_text(m.owed) || ' is still owed. Use the deposit for that first, or take payment.'); end if;
    v_id := fleet.rental_add_payment(r, 'deposit_out', v_minor, p_user, p_data);
  else
    perform fleet.rental_text(p_data, 'reason', 'Reason', 300, true);
    if v_minor > greatest(0, -m.owed) then perform fleet.rental_stop('too_much', 'The renter has paid ' || fleet.rental_money_text(greatest(0, -m.owed)) || ' too much. You can give back up to that.', '{"field":"amountMinor"}'); end if;
    v_id := fleet.rental_add_payment(r, 'refund', v_minor, p_user, p_data);
  end if;
  return jsonb_build_object('id', r.id, 'paymentId', v_id, 'version', fleet.rental_touch(r.id));
end $$;

create or replace function fleet.rental_do_deposit_use(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare r fleet.rentals := fleet.rental_open(p_org, p_data); m record; v_minor bigint := fleet.rental_minor(p_data, 'amountMinor', 'Amount', true);
begin
  perform fleet.rental_need(r, 'returned', 'cancelled', 'no_show');
  select * into m from fleet.rental_money_one(r);
  if v_minor > m.deposit_held or v_minor > m.owed then perform fleet.rental_stop('too_much', 'You can use up to ' || fleet.rental_money_text(greatest(0, least(m.deposit_held, m.owed))) || '.', '{"field":"amountMinor"}'); end if;
  perform fleet.rental_add_payment(r, 'deposit_used', v_minor, p_user, p_data - 'method');
  return jsonb_build_object('id', r.id, 'version', fleet.rental_touch(r.id));
end $$;

create or replace function fleet.rental_do_write_off(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare r fleet.rentals := fleet.rental_open(p_org, p_data); m record;
begin
  perform fleet.rental_need(r, 'returned');
  perform fleet.rental_text(p_data, 'reason', 'Reason', 300, true);
  select * into m from fleet.rental_money_one(r);
  if m.owed <= 0 then perform fleet.rental_stop('wrong', 'Nothing is owed.'); end if;
  if m.deposit_held > 0 then perform fleet.rental_stop('deposit', 'Use the deposit first.'); end if;
  if m.costs_to_come > 0 then perform fleet.rental_stop('to_come', 'A cost is still to come. Enter it first.'); end if;
  perform fleet.rental_add_payment(r, 'write_off', m.owed, p_user, p_data - 'method');
  return jsonb_build_object('id', r.id, 'version', fleet.rental_touch(r.id));
end $$;

create or replace function fleet.rental_do_charge(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare r fleet.rentals := fleet.rental_open(p_org, p_data); v_kind text := p_data ->> 'kind'; v_minor bigint := fleet.rental_minor(p_data, 'amountMinor', 'Amount'); v_id uuid; m record; f jsonb; v_ticket text; v_n integer;
begin
  perform fleet.rental_need(r, 'booked', 'out', 'returned', 'closed');
  if v_kind is null or v_kind not in ('fuel', 'damage', 'ticket', 'other', 'discount', 'late', 'km') then perform fleet.rental_stop('needed', 'Pick what the charge is for.', '{"field":"kind"}'); end if;
  if coalesce(v_minor, 0) = 0 then
    if v_kind <> 'damage' or not coalesce((p_data ->> 'costToCome')::boolean, false) then perform fleet.rental_stop('needed', 'Type an amount above 0.', '{"field":"amountMinor"}'); end if;
    v_minor := 0;
  end if;
  if v_kind in ('discount', 'other') then perform fleet.rental_text(p_data, 'reason', 'Reason', 300, true); end if;
  if v_kind = 'ticket' then
    perform fleet.rental_text(p_data, 'ticketNumber', 'Ticket number', 60, true);
    if fleet.rental_time(p_data, 'happenedAt', 'Offence time') > now() then perform fleet.rental_stop('wrong', 'The offence can''t be after now.', '{"field":"happenedAt"}'); end if;
    if public.svc_rental_at(p_org, (select h.vehicle_id from fleet.rental_handovers h where h.rental_id = r.id and h.kind = 'out' and h.done_at is not null and h.undone_at is null and h.at <= (p_data ->> 'happenedAt')::timestamptz order by h.at desc limit 1),
      (p_data ->> 'happenedAt')::timestamptz) is distinct from r.id then perform fleet.rental_stop('wrong', 'This renter didn''t have the car at that time.', '{"field":"happenedAt"}'); end if;
  end if;
  if v_kind = 'discount' then
    select * into m from fleet.rental_money(p_org, array[r.id]);
    if v_minor > m.hire + m.extras - m.discounts then perform fleet.rental_stop('wrong', 'The discount can''t be more than what was charged.', '{"field":"amountMinor"}'); end if;
  end if;
  if v_kind = 'ticket' then
    v_ticket := upper(regexp_replace(p_data ->> 'ticketNumber', '\s', '', 'g'));
    if exists (select 1 from fleet.rental_charges x where x.organization_id = p_org and x.kind = 'ticket' and x.undoes is null and upper(regexp_replace(x.ticket_number, '\s', '', 'g')) = v_ticket
      and not exists (select 1 from fleet.rental_charges u where u.undoes = x.id)) then
      perform fleet.rental_stop('done_already', 'That ticket is already on a rental.', '{"field":"ticketNumber"}');
    end if;
    -- The key counts earlier tries, so a ticket taken off one rental can go on the right one.
    select count(*) into v_n from fleet.rental_charges x where x.organization_id = p_org and x.kind = 'ticket' and x.undoes is null and upper(regexp_replace(x.ticket_number, '\s', '', 'g')) = v_ticket;
  end if;
  -- Only what a person types is passed on: the rest (what it settles, its key, its toll) is the server's to say.
  v_id := fleet.rental_add_charge(r, v_kind, v_minor, p_user, jsonb_strip_nulls(jsonb_build_object('note', fleet.rental_text(p_data, 'note', 'Note', 300), 'reason', fleet.rental_text(p_data, 'reason', 'Reason', 300), 'place', fleet.rental_text(p_data, 'place', 'Place', 80),
    'ticketNumber', case when v_kind = 'ticket' then p_data ->> 'ticketNumber' end, 'happenedAt', case when v_kind = 'ticket' then p_data ->> 'happenedAt' end, 'sourceKey', 'ticket:' || v_ticket || ':' || v_n)));
  for f in select * from jsonb_array_elements(coalesce(p_data -> 'files', '[]'::jsonb)) loop
    insert into fleet.rental_photos (organization_id, rental_id, charge_id, side, file, created_by) values (p_org, r.id, v_id, case when v_kind = 'ticket' then 'ticket' else 'damage' end, f #>> '{}', p_user);
  end loop;
  if r.status = 'closed' then
    update fleet.rentals set status = 'returned', closed_at = null where id = r.id;
    perform fleet.rental_event(p_org, r.id, 'opened_again', p_user);
  end if;
  return jsonb_build_object('id', r.id, 'chargeId', v_id, 'version', fleet.rental_touch(r.id));
exception when unique_violation then
  perform fleet.rental_stop('done_already', 'That ticket is already on a rental.', '{"field":"ticketNumber"}');
  return null;
end $$;

create or replace function fleet.rental_do_undo_charge(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare r fleet.rentals; c fleet.rental_charges; v_reason text := fleet.rental_text(p_data, 'reason', 'Reason', 300, true);
begin
  select * into c from fleet.rental_charges where id = (p_data ->> 'chargeId')::uuid and organization_id = p_org;
  if not found then perform fleet.rental_stop('not_found', 'That charge wasn''t found.'); end if;
  if c.kind = 'toll' then perform fleet.rental_stop('toll', 'Move the toll or mark it "Not a renter" in To check.'); end if;
  r := fleet.rental_open(p_org, jsonb_build_object('id', c.rental_id) || (p_data - 'id'));
  if r.status = 'closed' then update fleet.rentals set status = 'returned', closed_at = null where id = r.id returning * into r; end if;
  perform fleet.rental_undo_charge(r, c.id, v_reason, p_user);
  if c.kind <> 'discount' then perform fleet.rental_discount_fits(r); end if;
  return jsonb_build_object('id', r.id, 'version', fleet.rental_touch(r.id));
end $$;

create or replace function fleet.rental_do_enter_cost(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare r fleet.rentals; c fleet.rental_charges; v_minor bigint := fleet.rental_minor(p_data, 'amountMinor', 'Cost', true);
begin
  select * into c from fleet.rental_charges where id = (p_data ->> 'chargeId')::uuid and organization_id = p_org and pending and undoes is null;
  if not found then perform fleet.rental_stop('not_found', 'That cost wasn''t found.'); end if;
  r := fleet.rental_open(p_org, jsonb_build_object('id', c.rental_id) || (p_data - 'id'));
  if exists (select 1 from fleet.rental_charges x where (x.undoes = c.id) or (x.settles_id = c.id and not exists (select 1 from fleet.rental_charges u where u.undoes = x.id))) then
    perform fleet.rental_stop('done_already', 'That cost was already entered.');
  end if;
  if v_minor = 0 then perform fleet.rental_undo_charge(r, c.id, coalesce(p_data ->> 'reason', 'No cost'), p_user);
  else perform fleet.rental_add_charge(r, 'damage', v_minor, p_user, jsonb_build_object('settlesId', c.id, 'note', c.note, 'place', c.place, 'reason', p_data ->> 'reason'));
  end if;
  return jsonb_build_object('id', r.id, 'version', fleet.rental_touch(r.id));
end $$;

create or replace function fleet.rental_finish(p_r fleet.rentals, p_user uuid) returns integer
language plpgsql security definer set search_path to '' as $$
declare m record; v integer;
begin
  select * into m from fleet.rental_money_one(p_r);
  if m.costs_to_come > 0 then perform fleet.rental_stop('to_come', 'A cost is still to come. Enter it first.'); end if;
  if m.owed > 0 then perform fleet.rental_stop('owed', fleet.rental_money_text(m.owed) || ' is still owed.'); end if;
  if m.owed < 0 then perform fleet.rental_stop('ahead', 'Give back the ' || fleet.rental_money_text(-m.owed) || ' the renter paid too much.'); end if;
  if m.deposit_held > 0 then perform fleet.rental_stop('deposit', 'Give back the ' || fleet.rental_money_text(m.deposit_held) || ' deposit first.'); end if;
  update fleet.rentals set status = 'closed', closed_at = now(), version = version + 1, updated_at = now() where id = p_r.id returning version into v;
  -- The renter's licence details are kept until 12 months after the last rental closed.
  update fleet.renters n set purge_on = (fleet.rental_day_of(now()) + interval '12 months')::date from fleet.rental_drivers d where d.rental_id = p_r.id and n.id = d.renter_id;
  perform fleet.rental_event(p_r.organization_id, p_r.id, 'closed', p_user);
  return v;
end $$;
create or replace function fleet.rental_do_close(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare r fleet.rentals := fleet.rental_open(p_org, p_data);
begin
  perform fleet.rental_need(r, 'returned');
  return jsonb_build_object('id', r.id, 'version', fleet.rental_finish(r, p_user));
end $$;

-- Cancelled or not picked up: keep up to the agreed fee, give back the rest, close.
create or replace function fleet.rental_do_settle(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare r fleet.rentals := fleet.rental_open(p_org, p_data); m record; v_fee bigint := fleet.rental_minor(p_data, 'keepMinor', 'Fee to keep', true); v_max bigint; v_use bigint;
begin
  perform fleet.rental_need(r, 'cancelled', 'no_show');
  v_max := case when r.status = 'cancelled' then r.cancel_fee_minor else r.no_show_fee_minor end;
  select * into m from fleet.rental_money_one(r);
  if v_fee > v_max then perform fleet.rental_stop('too_much', 'The agreed fee is ' || fleet.rental_money_text(v_max) || '.', '{"field":"keepMinor"}'); end if;
  if m.owed > m.deposit_held then perform fleet.rental_stop('owed', fleet.rental_money_text(m.owed - m.deposit_held) || ' is still owed. Take payment first.'); end if;
  if v_fee > m.deposit_held - m.owed then perform fleet.rental_stop('too_much', 'Only ' || fleet.rental_money_text(m.deposit_held - m.owed) || ' is left to keep.', '{"field":"keepMinor"}'); end if;
  if v_fee > 0 then perform fleet.rental_add_charge(r, case when r.status = 'cancelled' then 'cancel_fee' else 'no_show_fee' end, v_fee, p_user, jsonb_build_object('reason', p_data ->> 'reason')); end if;
  select * into m from fleet.rental_money_one(r);
  if m.owed > 0 then
    v_use := least(m.owed, m.deposit_held);
    perform fleet.rental_add_payment(r, 'deposit_used', v_use, p_user, '{}'::jsonb);
    select * into m from fleet.rental_money_one(r);
  end if;
  if m.owed < 0 then perform fleet.rental_add_payment(r, 'refund', -m.owed, p_user, p_data || jsonb_build_object('reason', coalesce(p_data ->> 'reason', 'Booking ended'))); end if;
  if m.deposit_held > 0 then perform fleet.rental_add_payment(r, 'deposit_out', m.deposit_held, p_user, p_data); end if;
  select * into r from fleet.rentals where id = r.id;
  return jsonb_build_object('id', r.id, 'version', fleet.rental_finish(r, p_user));
end $$;

-- ── Bank matching ───────────────────────────────────────────────────────────────────────────────
create or replace function fleet.rental_do_bank_match(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare l fleet.statement_lines; v_ids uuid[]; v_sum bigint; v_n integer; b fleet.rental_bankings;
begin
  select * into l from fleet.statement_lines where id = (p_data ->> 'lineId')::uuid and organization_id = p_org for update;
  if not found then perform fleet.rental_stop('not_found', 'That bank line wasn''t found.'); end if;
  if l.status not in ('to_review', 'suggested') then perform fleet.rental_stop('done_already', 'This bank line is already sorted.'); end if;
  select array_agg(distinct x::uuid) into v_ids from jsonb_array_elements_text(coalesce(p_data -> 'paymentIds', '[]'::jsonb)) x;
  if v_ids is null then perform fleet.rental_stop('needed', 'Tick the payments on this line.'); end if;
  perform 1 from fleet.rental_payments p where p.id = any (v_ids) and p.organization_id = p_org order by p.id for update;
  select count(*), coalesce(sum(case when p.kind in ('payment', 'deposit_in') then p.amount_minor else -p.amount_minor end), 0) into v_n, v_sum
    from fleet.rental_payments p where p.id = any (v_ids) and p.organization_id = p_org and p.undoes is null and p.kind in ('payment', 'deposit_in', 'refund', 'deposit_out')
      and not exists (select 1 from fleet.rental_payments u where u.undoes = p.id) and not exists (select 1 from fleet.rental_banking_payments bp where bp.payment_id = p.id and bp.undone_at is null);
  if v_n <> cardinality(v_ids) then perform fleet.rental_stop('changed', 'One of these payments was undone or is already on a bank line. Pick again.'); end if;
  if v_sum <> round(l.amount * 100)::bigint then
    perform fleet.rental_stop('total', 'The ticked payments add up to ' || fleet.rental_money_text(v_sum) || ', the bank line is ' || fleet.rental_money_text(round(l.amount * 100)::bigint) || '.');
  end if;
  insert into fleet.rental_bankings (organization_id, statement_line_id, created_by) values (p_org, l.id, p_user) returning * into b;
  insert into fleet.rental_banking_payments (organization_id, banking_id, payment_id) select p_org, b.id, x from unnest(v_ids) x;
  update fleet.statement_lines set status = 'linked', link_type = 'rental_money', link_id = b.id::text, suggestion = null, decided_by = p_user::text, decided_at = now() where id = l.id;
  return jsonb_build_object('lineId', l.id, 'bankingId', b.id, 'payments', v_n);
end $$;
create or replace function fleet.rental_do_bank_unmatch(p_org uuid, p_user uuid, p_perms text[], p_data jsonb) returns jsonb
language plpgsql set search_path to '' as $$
declare l fleet.statement_lines;
begin
  select * into l from fleet.statement_lines where id = (p_data ->> 'lineId')::uuid and organization_id = p_org and link_type = 'rental_money' for update;
  if not found then perform fleet.rental_stop('not_found', 'This bank line isn''t matched to rental money.'); end if;
  update fleet.rental_banking_payments bp set undone_at = now() from fleet.rental_bankings b where b.id = bp.banking_id and b.statement_line_id = l.id and bp.undone_at is null;
  update fleet.rental_bankings set undone_at = now(), undone_by = p_user where statement_line_id = l.id and undone_at is null;
  update fleet.statement_lines set status = 'to_review', link_type = null, link_id = null, decided_by = null, decided_at = null where id = l.id;
  return jsonb_build_object('lineId', l.id);
end $$;
