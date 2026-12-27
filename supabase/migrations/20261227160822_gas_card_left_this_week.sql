-- Gas card: what is left on a card with a weekly limit is for the fleet's own week, Monday to Sunday. JAA's week ends
-- sooner, so on the Sunday it already said the whole limit was free again. Never more than JAA says is left.
create or replace function public.fleet_gas_card_account(p_org text, p_as_at date default null)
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
    left join lateral (select own_limit, own_left, own_every from (values (g.total_limit, g.total_left, g.total_every), (g.fuel_limit, g.fuel_left, g.fuel_every)) x(own_limit, jaa_left, own_every),
        -- A weekly limit follows the fleet's week (Monday to Sunday): JAA fills the card up again a day or so sooner.
        lateral (select case when upper(x.own_every) = 'WEEKLY' then least(x.jaa_left, x.own_limit - (select coalesce(sum(-w.amount), 0)
          from unnest(v_lines) w where w.kind = 'fuel' and w.card_code = g.card_code and w.d >= v_week)) else x.jaa_left end as own_left) o
      where x.own_limit > 0 order by own_left limit 1) l on true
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
revoke all on function public.fleet_gas_card_account(text, date) from public, anon, authenticated;
grant execute on function public.fleet_gas_card_account(text, date) to service_role;
