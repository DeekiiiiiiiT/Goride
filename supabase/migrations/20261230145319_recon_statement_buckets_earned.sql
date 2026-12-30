-- finance-recon compared fares after the platform fee and without tips against trips that count both, so every
-- week with a tip or an InDrive trip looked wrong. "earned" is the ledger side of the same sum: gross fares plus tips.
-- Otherwise the same function as in 20261230071359_finance_nightly_checks.sql.
CREATE OR REPLACE FUNCTION public.finance_recon_statement_buckets(p_org uuid, p_from date, p_to date)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  WITH e AS (
    SELECT le.entry_type, le.amount_minor / 100.0 AS amount, le.metadata AS m,
      left(coalesce(nullif(le.metadata->>'periodStart', ''), to_char(le.effective_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')), 10) AS day,
      CASE WHEN le.entry_type = 'fare_earning' AND coalesce(le.metadata->>'cashCollected', '') ~ '^-?[0-9]+(\.[0-9]+)?$'
        THEN abs((le.metadata->>'cashCollected')::numeric) END AS collected,
      CASE WHEN coalesce(le.metadata->>'grossAmount', '') ~ '^-?[0-9]+(\.[0-9]+)?$' THEN (le.metadata->>'grossAmount')::numeric
        ELSE le.amount_minor / 100.0 END AS gross,
      lower(coalesce(le.metadata->>'reversal', '')) = 'true' AS is_reversal
    FROM ledger.entries le
    WHERE le.organization_id = p_org
      AND le.effective_at >= p_from::timestamp AT TIME ZONE 'UTC'
      AND le.effective_at < (p_to + 1)::timestamp AT TIME ZONE 'UTC'
      AND le.entry_type IN ('fare_earning', 'tip', 'statement_line', 'payout_cash')
  ), b AS (
    SELECT date_trunc('week', e.day::date)::date AS week,
      coalesce(nullif(e.m->>'platform', ''), 'Uber') AS platform,
      coalesce(e.m->>'driverId', '') AS driver_id,
      coalesce(sum(e.amount) FILTER (WHERE e.entry_type = 'fare_earning' AND NOT e.is_reversal), 0) AS fare,
      coalesce(sum(e.gross) FILTER (WHERE e.entry_type IN ('fare_earning', 'tip') AND NOT e.is_reversal), 0) AS earned,
      coalesce(sum(e.amount) FILTER (WHERE e.entry_type = 'statement_line' AND e.m->>'lineCode' = 'REFUNDS_TOLL'), 0) AS toll,
      coalesce(sum(e.amount) FILTER (WHERE e.entry_type = 'payout_cash'), 0) AS cash,
      coalesce(sum(e.collected) FILTER (WHERE e.collected > 0.01 AND NOT e.is_reversal), 0) AS trip_cash,
      count(*) FILTER (WHERE e.collected > 0.01 AND NOT e.is_reversal) > 0
        AND count(*) FILTER (WHERE e.entry_type = 'payout_cash') > 0 AS both_cash_sources
    FROM e
    WHERE e.day ~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$'
    GROUP BY 1, 2, 3
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'week', b.week, 'platform', b.platform, 'driverId', b.driver_id, 'fare', b.fare, 'earned', b.earned, 'toll', b.toll,
    'cash', b.cash, 'tripCash', b.trip_cash, 'bothCashSources', b.both_cash_sources
  ) ORDER BY b.week, b.platform, b.driver_id), '[]'::jsonb) FROM b;
$$;
REVOKE ALL ON FUNCTION public.finance_recon_statement_buckets(uuid, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finance_recon_statement_buckets(uuid, date, date) TO service_role;
