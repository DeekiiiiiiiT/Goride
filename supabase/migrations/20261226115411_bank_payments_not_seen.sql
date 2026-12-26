-- Driver bank payments, slice 4 (docs/plans/driver-bank-payments.md F9): "Not seen in the bank".
-- Read only. Lists bank payments logged with drivers that the saved statements should show but don't.
-- A payment is listed only when the statements of EVERY active bank account cover its day and the
-- 10 days after it, with no gap. Until then it is not missing, only not known yet.

create or replace function fleet.bank_payments_not_seen(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_covered datemultirange;
  v_out jsonb;
begin
  if p_org is null then
    raise exception 'bank_payments_not_seen requires a company';
  end if;

  -- The days every active bank account has a statement for. No account, or one without a statement: no days.
  select range_intersect_agg(coalesce(c.days, '{}'::datemultirange)) into v_covered
  from fleet.money_accounts a
  left join lateral (
    select range_agg(daterange(u.period_from, u.period_to, '[]')) as days
    from fleet.statement_uploads u
    where u.organization_id = p_org and u.account_id = a.id and u.period_from <= u.period_to
  ) c on true
  where a.organization_id = p_org and a.kind = 'bank' and a.is_active;

  if v_covered is null or isempty(v_covered) then
    return jsonb_build_object('count', 0, 'fromDrivers', 0, 'toDrivers', 0, 'items', '[]'::jsonb);
  end if;

  with moves as (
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
    where t.organization_id = p_org and t.status = 'posted'
      and not exists (
        select 1 from fleet.statement_lines l
        where l.organization_id = p_org and l.link_type = 'driver_transfer' and l.link_id = t.id::text
      )
  ),
  listed as (
    select x.*, row_number() over (order by x.paid_on, x.id) as n
    from missing x
    where v_covered @> daterange(x.paid_on, x.paid_on + 10, '[]')
  )
  select jsonb_build_object(
    'count', count(*),
    'fromDrivers', count(*) filter (where l.kind <> 'payout'),
    'toDrivers', count(*) filter (where l.kind = 'payout'),
    -- The oldest 200; the counts are of all of them.
    'items', coalesce(jsonb_agg(jsonb_build_object(
      'kind', l.kind, 'id', l.id, 'driverName', coalesce(d.name, 'Driver'), 'weeks', l.weeks,
      'amountMinor', l.amount_minor, 'paidOn', l.paid_on, 'reference', l.reference, 'waiting', l.waiting,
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

create or replace function public.svc_bank_payments_not_seen(p_org uuid)
returns jsonb language sql stable security definer set search_path = ''
as $function$ select fleet.bank_payments_not_seen(p_org); $function$;

revoke all on function fleet.bank_payments_not_seen(uuid) from public, anon, authenticated, service_role;
revoke all on function public.svc_bank_payments_not_seen(uuid) from public, anon, authenticated;
grant execute on function public.svc_bank_payments_not_seen(uuid) to service_role;
