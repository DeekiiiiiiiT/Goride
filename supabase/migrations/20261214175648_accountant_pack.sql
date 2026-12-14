-- acct batch 6 (TAX-03 / TAX-05): the facts an accountant asks for, for one company and period.
-- Pay per driver (contractors), costs by category with the count missing a receipt, the car
-- register, and the bank lines marked Not business. Read-only; org and date range required.
create or replace function public.svc_fs_accountant_pack(p_org uuid, p_from date, p_to date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  with guard as (
    select case
      when p_org is null or p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400
        then (select null::int from (select 1 / 0) x)
      else 1 end as ok
  ),
  weights as (
    select w.week_key, w.driver_id, w.weight from ledger.week_day_weights(p_org, p_from, p_to) w
  ),
  driver_pay as (
    select dfp.driver_id::text as driver_id,
      round(sum(coalesce(dfp.driver_share, 0) * coalesce(
        (select w.weight from weights w where w.week_key = dfp.period_anchor and w.driver_id = dfp.driver_id::text),
        (select w.weight from weights w where w.week_key = dfp.period_anchor and w.driver_id = '*'),
        0)), 2) as pay,
      count(*) as weeks
    from public.driver_financial_periods dfp, guard
    where dfp.organization_id = p_org
      and dfp.period_anchor between date_trunc('week', p_from)::date and p_to
    group by 1
  ),
  bills as (
    select coalesce(nullif(d.category, ''), nullif(d.payload_json ->> 'category', ''), 'Other') as category,
      count(*) as n,
      count(*) filter (where coalesce(jsonb_array_length(case when jsonb_typeof(d.payload_json -> 'receipts') = 'array' then d.payload_json -> 'receipts' end), 0) = 0
        and coalesce(jsonb_array_length(case when jsonb_typeof(d.payload_json -> 'evidenceUrls') = 'array' then d.payload_json -> 'evidenceUrls' end), 0) = 0) as missing,
      round(sum(coalesce(d.gross_amount, (d.payload_json ->> 'grossAmount')::numeric, 0)), 2) as amount
    from fleet.expense_documents d, guard
    where d.organization_id = p_org::text
      and d.incurred_date between p_from and p_to
      and coalesce(d.status, '') not in ('voided', 'rejected', 'draft')
    group by 1
  ),
  fuel as (
    select 'Fuel' as category, count(*) as n,
      -- Gas card fills are proven by the gas card statement; cash fills need their receipt.
      count(*) filter (where coalesce(f.payload_json ->> 'receiptUrl', '') = '' and coalesce(f.payment_source, '') <> 'Gas_Card') as missing,
      round(sum(coalesce(f.amount, 0)), 2) as amount
    from fleet.fuel_entries f, guard
    where f.organization_id = p_org::text
      and f.date between p_from and p_to
      and coalesce(f.payment_source, '') <> 'Personal'
      and coalesce(f.amount, 0) > 0
  ),
  not_business as (
    select l.posted_on, l.display_text, l.amount, l.ignore_reason
    from fleet.statement_lines l, guard
    where l.organization_id = p_org
      and l.posted_on between p_from and p_to
      and l.status = 'not_business'
  )
  select jsonb_build_object(
    'driverPay', coalesce((select jsonb_agg(jsonb_build_object('driverId', dp.driver_id, 'name', coalesce(nullif(dr.name, ''), 'Driver'), 'pay', dp.pay, 'weeks', dp.weeks) order by dp.pay desc) from driver_pay dp left join fleet.drivers dr on dr.id = dp.driver_id and dr.organization_id = p_org::text where dp.pay <> 0), '[]'::jsonb),
    'costs', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'count', n, 'missingReceipt', missing, 'amount', amount) order by amount desc)
      from (select * from bills union all select * from fuel where n > 0) c), '[]'::jsonb),
    'cars', coalesce((select jsonb_agg(jsonb_build_object(
        'plate', v.license_plate, 'make', v.make, 'model', v.model, 'year', v.year, 'vin', v.vin, 'status', v.status,
        'addedOn', to_char(v.created_at at time zone 'America/Jamaica', 'YYYY-MM-DD'),
        'purchasePrice', nullif(v.payload_json ->> 'purchasePrice', ''),
        'purchaseDate', nullif(v.payload_json ->> 'purchaseDate', ''),
        'purchasePapers', exists (
          select 1 from jsonb_array_elements(case when jsonb_typeof(v.payload_json -> 'documents') = 'array' then v.payload_json -> 'documents' else '[]'::jsonb end) doc
          where doc ->> 'type' = 'Purchase papers' and coalesce(doc ->> 'url', '') <> '')
      ) order by v.license_plate) from fleet.vehicles v, guard where v.organization_id = p_org::text), '[]'::jsonb),
    'notBusiness', coalesce((select jsonb_agg(jsonb_build_object('postedOn', posted_on, 'text', display_text, 'amount', amount, 'reason', ignore_reason) order by posted_on) from not_business), '[]'::jsonb),
    'notBusinessTotal', coalesce((select round(sum(amount), 2) from not_business), 0)
  );
$function$;

revoke all on function public.svc_fs_accountant_pack(uuid, date, date) from public, anon, authenticated;
grant execute on function public.svc_fs_accountant_pack(uuid, date, date) to service_role;
