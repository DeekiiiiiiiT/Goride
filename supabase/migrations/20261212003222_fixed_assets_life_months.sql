-- Statements → Set up → Car price: keep a car for as little as 1 month (was whole years 1–20 only).
-- Sale value may now be up to 100% (was 90%): 100% = no depreciation.
-- Car sold: sold_for (what it sold for) so the Profit & Loss shows the profit on the sale.
-- life_months wins when set; life_years stays (rounded up) for older readers.

alter table fleet.fixed_assets
  add column if not exists life_months integer check (life_months between 1 and 240);

alter table fleet.fixed_assets
  add column if not exists sold_for numeric(14, 2) check (sold_for >= 0);

alter table fleet.fixed_assets drop constraint if exists fixed_assets_salvage_percent_check;
alter table fleet.fixed_assets add constraint fixed_assets_salvage_percent_check check (salvage_percent between 0 and 100);

CREATE OR REPLACE FUNCTION public.svc_fs_setup_get(p_org uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'fleet', 'public'
AS $function$
  select jsonb_build_object(
    'books', (
      select jsonb_build_object(
        'booksStart', b.books_start, 'cashAtBank', b.cash_at_bank, 'cashWithDrivers', b.cash_with_drivers,
        'gasCard', b.gas_card, 'tollTags', b.toll_tags, 'billsOwed', b.bills_owed, 'updatedAt', b.updated_at)
      from fleet.fs_books b where b.organization_id = p_org
    ),
    'assets', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'vehicleId', a.vehicle_id, 'label', a.label, 'price', a.price, 'boughtOn', a.bought_on,
        'lifeYears', a.life_years, 'lifeMonths', coalesce(a.life_months, a.life_years * 12),
        'salvagePercent', a.salvage_percent, 'paidWith', a.paid_with,
        'disposedOn', a.disposed_on, 'soldFor', a.sold_for) order by a.bought_on, a.label)
      from fleet.fixed_assets a where a.organization_id = p_org
    ), '[]'::jsonb),
    'loans', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'lender', l.lender, 'vehicleId', l.vehicle_id, 'amount', l.amount, 'startOn', l.start_on,
        'annualRate', l.annual_rate, 'monthlyPayment', l.monthly_payment, 'paidFromAccountId', l.paid_from_account_id)
        order by l.start_on)
      from fleet.loans l where l.organization_id = p_org
    ), '[]'::jsonb),
    'ownerMoney', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'direction', o.direction, 'amount', o.amount, 'onDate', o.on_date, 'how', o.how,
        'accountId', o.account_id, 'note', o.note) order by o.on_date desc, o.created_at desc)
      from fleet.owner_money o where o.organization_id = p_org
    ), '[]'::jsonb),
    'insuranceShares', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'vehicleId', x.vehicle_id, 'amount', x.amount, 'per', x.per, 'fromOn', x.from_on,
        'toOn', x.to_on, 'note', x.note) order by x.from_on desc, x.created_at desc)
      from fleet.insurance_shares x where x.organization_id = p_org
    ), '[]'::jsonb),
    'vehicles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id, 'plate', v.license_plate, 'make', v.make, 'model', v.model, 'year', v.year, 'status', v.status)
        order by v.license_plate)
      from fleet.vehicles v where v.organization_id = p_org::text
    ), '[]'::jsonb),
    'accounts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'bankName', m.bank_name, 'nickname', m.nickname, 'last4', m.last4) order by m.created_at)
      from fleet.money_accounts m where m.organization_id = p_org and m.kind = 'bank' and coalesce(m.is_active, true)
    ), '[]'::jsonb)
  )
$function$;

CREATE OR REPLACE FUNCTION public.svc_fs_setup_write(p_org uuid, p_kind text, p_id uuid, p_data jsonb, p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'fleet', 'public'
AS $function$
declare
  v_id uuid;
  v_months int;
begin
  if p_org is null then
    raise exception 'statement setup needs a company';
  end if;

  if p_kind = 'books' then
    insert into fleet.fs_books as b (organization_id, books_start, cash_at_bank, cash_with_drivers, gas_card, toll_tags, bills_owed, updated_by, updated_at)
    values (
      p_org,
      coalesce((p_data ->> 'booksStart')::date, date '2026-01-01'),
      coalesce((p_data ->> 'cashAtBank')::numeric, 0),
      coalesce((p_data ->> 'cashWithDrivers')::numeric, 0),
      coalesce((p_data ->> 'gasCard')::numeric, 0),
      coalesce((p_data ->> 'tollTags')::numeric, 0),
      coalesce((p_data ->> 'billsOwed')::numeric, 0),
      p_user, now())
    on conflict (organization_id) do update set
      books_start = excluded.books_start, cash_at_bank = excluded.cash_at_bank,
      cash_with_drivers = excluded.cash_with_drivers, gas_card = excluded.gas_card,
      toll_tags = excluded.toll_tags, bills_owed = excluded.bills_owed,
      updated_by = excluded.updated_by, updated_at = now();
    return jsonb_build_object('ok', true);
  end if;

  if p_kind not in ('asset', 'loan', 'owner_money', 'insurance_share') then
    raise exception 'unknown setup kind %', p_kind;
  end if;

  if p_data is null then
    if p_id is null then
      raise exception 'delete needs an id';
    end if;
    if p_kind = 'asset' then
      delete from fleet.fixed_assets where id = p_id and organization_id = p_org;
    elsif p_kind = 'loan' then
      delete from fleet.loans where id = p_id and organization_id = p_org;
    elsif p_kind = 'insurance_share' then
      delete from fleet.insurance_shares where id = p_id and organization_id = p_org;
    else
      delete from fleet.owner_money where id = p_id and organization_id = p_org;
    end if;
    return jsonb_build_object('ok', true, 'deleted', p_id);
  end if;

  if p_kind = 'asset' then
    v_months := coalesce((p_data ->> 'lifeMonths')::int, coalesce((p_data ->> 'lifeYears')::int, 5) * 12);
    if p_id is null then
      insert into fleet.fixed_assets (organization_id, vehicle_id, label, price, bought_on, life_years, life_months, salvage_percent, paid_with, disposed_on, sold_for, updated_by)
      values (p_org, nullif(p_data ->> 'vehicleId', ''), p_data ->> 'label', (p_data ->> 'price')::numeric,
        (p_data ->> 'boughtOn')::date, ceil(v_months / 12.0)::int, v_months,
        coalesce((p_data ->> 'salvagePercent')::numeric, 20), coalesce(p_data ->> 'paidWith', 'cash'),
        nullif(p_data ->> 'disposedOn', '')::date, nullif(p_data ->> 'soldFor', '')::numeric, p_user)
      returning id into v_id;
    else
      update fleet.fixed_assets set
        vehicle_id = nullif(p_data ->> 'vehicleId', ''), label = p_data ->> 'label', price = (p_data ->> 'price')::numeric,
        bought_on = (p_data ->> 'boughtOn')::date, life_years = ceil(v_months / 12.0)::int, life_months = v_months,
        salvage_percent = coalesce((p_data ->> 'salvagePercent')::numeric, 20),
        paid_with = coalesce(p_data ->> 'paidWith', 'cash'), disposed_on = nullif(p_data ->> 'disposedOn', '')::date,
        sold_for = nullif(p_data ->> 'soldFor', '')::numeric,
        updated_by = p_user, updated_at = now()
      where id = p_id and organization_id = p_org
      returning id into v_id;
    end if;
  elsif p_kind = 'loan' then
    if p_id is null then
      insert into fleet.loans (organization_id, lender, vehicle_id, amount, start_on, annual_rate, monthly_payment, paid_from_account_id, updated_by)
      values (p_org, p_data ->> 'lender', nullif(p_data ->> 'vehicleId', ''), (p_data ->> 'amount')::numeric,
        (p_data ->> 'startOn')::date, (p_data ->> 'annualRate')::numeric, (p_data ->> 'monthlyPayment')::numeric,
        nullif(p_data ->> 'paidFromAccountId', '')::uuid, p_user)
      returning id into v_id;
    else
      update fleet.loans set
        lender = p_data ->> 'lender', vehicle_id = nullif(p_data ->> 'vehicleId', ''), amount = (p_data ->> 'amount')::numeric,
        start_on = (p_data ->> 'startOn')::date, annual_rate = (p_data ->> 'annualRate')::numeric,
        monthly_payment = (p_data ->> 'monthlyPayment')::numeric,
        paid_from_account_id = nullif(p_data ->> 'paidFromAccountId', '')::uuid,
        updated_by = p_user, updated_at = now()
      where id = p_id and organization_id = p_org
      returning id into v_id;
    end if;
  elsif p_kind = 'insurance_share' then
    if p_id is null then
      insert into fleet.insurance_shares (organization_id, vehicle_id, amount, per, from_on, to_on, note, updated_by)
      values (p_org, nullif(p_data ->> 'vehicleId', ''), (p_data ->> 'amount')::numeric, coalesce(p_data ->> 'per', 'week'),
        (p_data ->> 'fromOn')::date, nullif(p_data ->> 'toOn', '')::date, nullif(p_data ->> 'note', ''), p_user)
      returning id into v_id;
    else
      update fleet.insurance_shares set
        vehicle_id = nullif(p_data ->> 'vehicleId', ''), amount = (p_data ->> 'amount')::numeric,
        per = coalesce(p_data ->> 'per', 'week'), from_on = (p_data ->> 'fromOn')::date,
        to_on = nullif(p_data ->> 'toOn', '')::date, note = nullif(p_data ->> 'note', ''),
        updated_by = p_user, updated_at = now()
      where id = p_id and organization_id = p_org
      returning id into v_id;
    end if;
  else
    if p_id is null then
      insert into fleet.owner_money (organization_id, direction, amount, on_date, how, account_id, note, updated_by)
      values (p_org, p_data ->> 'direction', (p_data ->> 'amount')::numeric, (p_data ->> 'onDate')::date,
        coalesce(p_data ->> 'how', 'bank'), nullif(p_data ->> 'accountId', '')::uuid, nullif(p_data ->> 'note', ''), p_user)
      returning id into v_id;
    else
      update fleet.owner_money set
        direction = p_data ->> 'direction', amount = (p_data ->> 'amount')::numeric, on_date = (p_data ->> 'onDate')::date,
        how = coalesce(p_data ->> 'how', 'bank'), account_id = nullif(p_data ->> 'accountId', '')::uuid,
        note = nullif(p_data ->> 'note', ''), updated_by = p_user
      where id = p_id and organization_id = p_org
      returning id into v_id;
    end if;
  end if;

  if v_id is null then
    raise exception 'setup item not found';
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end
$function$;

-- Car price "Paid with": own = your own money (counted as money you put in), cash = business money, loan.
alter table fleet.fixed_assets drop constraint if exists fixed_assets_paid_with_check;
alter table fleet.fixed_assets add constraint fixed_assets_paid_with_check check (paid_with in ('own', 'cash', 'loan'));

-- Expense Hub payments made with "My own money" (paymentMethod 'Own Money') in a date range:
-- counted as money you put in on Set up and the Balance Sheet, so it is never typed twice.
create or replace function public.svc_fs_owner_paid_expenses(p_org uuid, p_from date, p_to date)
returns jsonb
language sql
stable security definer
set search_path to ''
as $function$
  select jsonb_build_object(
    'total', coalesce(sum(p.amount), 0),
    'count', count(*)
  )
  from fleet.expense_payments p
  join fleet.expense_documents d on d.id = p.document_id and d.organization_id = p.organization_id
  where p.organization_id = p_org::text
    and p.payment_date between p_from and p_to
    and p.payload_json ->> 'paymentMethod' = 'Own Money'
    and coalesce(d.status, '') not in ('voided', 'cancelled', 'rejected', 'draft')
$function$;

revoke all on function public.svc_fs_owner_paid_expenses(uuid, date, date) from public, anon, authenticated;
grant execute on function public.svc_fs_owner_paid_expenses(uuid, date, date) to service_role;
