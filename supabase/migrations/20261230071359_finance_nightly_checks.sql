-- Nightly money checks (finance-recon and finance-doctor), read in the database.
--
-- 1. finance-recon asked financial_events for debit_account_key / credit_account_key. Those columns never
--    existed: an event points at its ledger entry, and the entry holds the two accounts. It crashed every night.
-- 2. finance-doctor pulled the whole ledger into the edge function. It now asks per company and for a set number
--    of days, and the database does the adding up (docs/unified-ledger-disk-io-audit.md).
-- 3. finance-doctor C3 flagged ordinary Uber toll refunds every night. See the note in the function.
--
-- All of these are for our own server only (service_role).

-- Events that still count (not a reversal, not reversed) with the accounts of their ledger entry.
-- Page with p_after = the last id of the page before.
CREATE OR REPLACE FUNCTION public.finance_recon_events(
  p_driver_ids text[], p_from date, p_to date, p_after uuid DEFAULT NULL, p_limit integer DEFAULT 1000
) RETURNS TABLE (
  id uuid, driver_id text, period_anchor date, event_type text, amount_minor bigint,
  debit_account_key text, credit_account_key text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  SELECT e.id, e.driver_id, e.period_anchor, e.event_type, e.amount_minor, da.account_key, ca.account_key
  FROM ledger.financial_events e
  LEFT JOIN ledger.entries le ON le.id = e.ledger_entry_id
  LEFT JOIN ledger.accounts da ON da.id = le.debit_account_id
  LEFT JOIN ledger.accounts ca ON ca.id = le.credit_account_id
  WHERE e.driver_id = ANY (p_driver_ids)
    AND e.period_anchor BETWEEN p_from AND p_to
    AND e.reverses_event_id IS NULL
    AND e.reversed_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM ledger.financial_events r WHERE r.reverses_event_id = e.id)
    AND (p_after IS NULL OR e.id > p_after)
  ORDER BY e.id
  LIMIT least(greatest(coalesce(p_limit, 1000), 1), 1000);
$$;
COMMENT ON FUNCTION public.finance_recon_events(text[], date, date, uuid, integer) IS
  'finance-recon: active money events of these drivers with the debit and credit account of the linked ledger entry.';

-- Fares, toll refunds and cash of one company per week, platform and driver.
CREATE OR REPLACE FUNCTION public.finance_recon_statement_buckets(p_org uuid, p_from date, p_to date)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  WITH e AS (
    SELECT le.entry_type, le.amount_minor / 100.0 AS amount, le.metadata AS m,
      left(coalesce(nullif(le.metadata->>'periodStart', ''), to_char(le.effective_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')), 10) AS day,
      CASE WHEN le.entry_type = 'fare_earning' AND coalesce(le.metadata->>'cashCollected', '') ~ '^-?[0-9]+(\.[0-9]+)?$'
        THEN abs((le.metadata->>'cashCollected')::numeric) END AS collected,
      lower(coalesce(le.metadata->>'reversal', '')) = 'true' AS is_reversal
    FROM ledger.entries le
    WHERE le.organization_id = p_org
      AND le.effective_at >= p_from::timestamp AT TIME ZONE 'UTC'
      AND le.effective_at < (p_to + 1)::timestamp AT TIME ZONE 'UTC'
      AND le.entry_type IN ('fare_earning', 'statement_line', 'payout_cash')
  ), b AS (
    SELECT date_trunc('week', e.day::date)::date AS week,
      coalesce(nullif(e.m->>'platform', ''), 'Uber') AS platform,
      coalesce(e.m->>'driverId', '') AS driver_id,
      coalesce(sum(e.amount) FILTER (WHERE e.entry_type = 'fare_earning' AND NOT e.is_reversal), 0) AS fare,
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
    'week', b.week, 'platform', b.platform, 'driverId', b.driver_id, 'fare', b.fare, 'toll', b.toll,
    'cash', b.cash, 'tripCash', b.trip_cash, 'bothCashSources', b.both_cash_sources
  ) ORDER BY b.week, b.platform, b.driver_id), '[]'::jsonb) FROM b;
$$;
COMMENT ON FUNCTION public.finance_recon_statement_buckets(uuid, date, date) IS
  'finance-recon: one company''s fares, toll refunds and cash per week, platform and driver.';

-- Companies that have ledger rows, found by hopping along the index instead of reading the table.
CREATE OR REPLACE FUNCTION public.finance_doctor_orgs()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  WITH RECURSIVE hop AS (
    (SELECT le.organization_id AS org FROM ledger.entries le ORDER BY le.organization_id LIMIT 1)
    UNION ALL
    SELECT (SELECT le.organization_id FROM ledger.entries le WHERE le.organization_id > hop.org ORDER BY le.organization_id LIMIT 1)
    FROM hop WHERE hop.org IS NOT NULL
  )
  SELECT coalesce(jsonb_agg(hop.org), '[]'::jsonb) FROM hop WHERE hop.org IS NOT NULL;
$$;
COMMENT ON FUNCTION public.finance_doctor_orgs() IS 'finance-doctor: companies with ledger rows.';

-- One company, one window. Rows that were already reversed are settled, so no check looks at them.
CREATE OR REPLACE FUNCTION public.finance_doctor_ledger_scan(p_org uuid, p_from timestamptz, p_to timestamptz)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
  WITH e AS MATERIALIZED (
    SELECT le.id, le.idempotency_key AS key, le.entry_type, le.amount_minor / 100.0 AS amount, le.effective_at,
      le.metadata AS m,
      coalesce(nullif(le.metadata->>'tripId', ''), substring(le.idempotency_key from '(?::|^)trip:([0-9a-fA-F-]{36})')) AS trip_id,
      substring(le.idempotency_key from '(?::|^)trip:([0-9a-fA-F-]{36})') AS key_trip_id,
      le.idempotency_key ~ '(:|^)trip:' AS from_trip,
      lower(coalesce(le.metadata->>'description', '')) AS description
    FROM ledger.entries le
    WHERE le.organization_id = p_org
      AND le.effective_at >= p_from AND le.effective_at < p_to
      AND le.entry_type IN ('payout_cash', 'payout_bank', 'statement_line', 'fare_earning', 'promotion', 'tip',
        'payment_line', 'toll_charge', 'toll_reimbursement', 'toll_support_adjustment')
      AND NOT EXISTS (
        SELECT 1 FROM ledger.entries r WHERE r.reference_type = 'reversal' AND r.reference_id = le.id::text
      )
  ),
  -- C1: the same cash payout posted twice (same driver, day and amount, different keys).
  c1 AS (
    SELECT format('%s|%s|%s', coalesce(nullif(lower(btrim(coalesce(m->>'driverId', m->>'driver_id', ''))), ''), '__none__'),
        to_char(effective_at AT TIME ZONE 'UTC', 'YYYY-MM-DD'), to_char(amount, 'FM999999999990.00')) AS cluster,
      count(*) AS copies, sum(amount) AS posted, min(amount) AS real, jsonb_agg(left(key, 90) ORDER BY key) AS keys
    FROM e WHERE entry_type = 'payout_cash' GROUP BY 1 HAVING count(DISTINCT key) > 1
  ),
  -- C2: a trip's toll posted more than once.
  dupes AS (
    SELECT lower(key_trip_id) AS trip_id, count(*) AS copies, jsonb_agg(entry_type ORDER BY entry_type) AS types
    FROM e WHERE entry_type IN ('toll_charge', 'toll_reimbursement') AND key_trip_id IS NOT NULL
    GROUP BY 1 HAVING count(*) > 1
  ),
  -- C3: a full fare booked as a toll refund (the August bug). An Uber payment line for a finished trip that
  -- carries a toll refund is booked as toll_support_adjustment AND the trip itself books the same refund as
  -- toll_reimbursement. Readers count the pair once (statementTollNetting.ts), so that pair is correct.
  -- It is wrong only when the amount is not the line's own toll refund, or no reimbursement exists for the trip.
  -- Uber's own "Support Adjustment" lines stand alone and are not this bug.
  fares_as_tolls AS (
    SELECT e.id, e.amount, e.trip_id,
      CASE WHEN coalesce(e.m#>>'{fareBreakdown,tollRefund}', '') ~ '^-?[0-9]+(\.[0-9]+)?$'
        THEN abs((e.m#>>'{fareBreakdown,tollRefund}')::numeric) END AS toll_refund
    FROM e
    WHERE e.entry_type = 'toll_support_adjustment'
      AND e.description NOT LIKE 'support adjustment%'
      AND (e.m->>'lineKind' = 'toll_refund' OR e.description LIKE '%trip completed order%')
  ),
  c3 AS (
    SELECT f.*,
      CASE WHEN f.toll_refund IS NOT NULL AND abs(f.toll_refund - f.amount) > 0.01 THEN 'amount is not the toll refund'
        ELSE 'no toll reimbursement for the trip' END AS why
    FROM fares_as_tolls f
    WHERE (f.toll_refund IS NOT NULL AND abs(f.toll_refund - f.amount) > 0.01)
      OR NOT EXISTS (
        SELECT 1 FROM e x WHERE x.entry_type = 'toll_reimbursement' AND x.trip_id = f.trip_id
          AND (f.toll_refund IS NOT NULL OR abs(x.amount - f.amount) <= 0.01)
      ) AND NOT EXISTS (
        -- The trip's own row can sit just outside the window; find it by its exact key.
        SELECT 1 FROM ledger.entries x
        WHERE x.idempotency_key IN (
            'kv_ledger_event:trip:' || f.trip_id || '|toll_reimbursement', 'kv_ledger_event:trip:' || f.trip_id || '|toll_charge',
            'trip:' || f.trip_id || '|toll_reimbursement')
          AND x.organization_id = p_org AND x.entry_type = 'toll_reimbursement'
          AND (f.toll_refund IS NOT NULL OR abs(x.amount_minor / 100.0 - f.amount) <= 0.01)
      )
  ),
  -- C4: money with no platform on it.
  c4 AS (SELECT entry_type, amount FROM e WHERE btrim(coalesce(m->>'platform', '')) = ''),
  -- C6: one support case booked twice for the same amount through two doors.
  cases AS (
    SELECT count(*) - 1 AS extra, (count(*) - 1) * min(amount) AS dollars
    FROM (
      SELECT amount, key, lower(left(coalesce(nullif(m->>'supportCaseId', ''),
        substring(description from '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}')), 8)) AS case_id
      FROM e WHERE entry_type = 'toll_support_adjustment'
    ) s
    WHERE case_id IS NOT NULL GROUP BY case_id, amount HAVING count(DISTINCT key) > 1
  )
  SELECT jsonb_build_object(
    'rowCount', (SELECT count(*) FROM e),
    'C1', (SELECT jsonb_build_object('clusters', count(*), 'posted', coalesce(sum(posted), 0), 'real', coalesce(sum(real), 0),
      'detail', coalesce((SELECT jsonb_agg(jsonb_build_object('key', d.cluster, 'copies', d.copies, 'posted', d.posted, 'real', d.real, 'keys', d.keys))
        FROM (SELECT * FROM c1 ORDER BY posted DESC LIMIT 20) d), '[]'::jsonb)) FROM c1),
    'C2', (SELECT jsonb_build_object(
        'tripChargeRows', count(*) FILTER (WHERE entry_type = 'toll_charge' AND from_trip),
        'tripChargeDollars', coalesce(sum(amount) FILTER (WHERE entry_type = 'toll_charge' AND from_trip), 0),
        'tripReimbursementRows', count(*) FILTER (WHERE entry_type = 'toll_reimbursement' AND from_trip),
        'tripReimbursementDollars', coalesce(sum(amount) FILTER (WHERE entry_type = 'toll_reimbursement' AND from_trip), 0),
        'plazaChargeRows', count(*) FILTER (WHERE entry_type = 'toll_charge' AND key LIKE '%toll_ledger:%'),
        'plazaChargeDollars', coalesce(sum(amount) FILTER (WHERE entry_type = 'toll_charge' AND key LIKE '%toll_ledger:%'), 0),
        'uniquenessDupes', (SELECT count(*) FROM dupes),
        'uniquenessDetail', coalesce((SELECT jsonb_agg(jsonb_build_object('tripId', d.trip_id, 'copies', d.copies, 'types', d.types))
          FROM (SELECT * FROM dupes LIMIT 20) d), '[]'::jsonb)) FROM e),
    'C3', (SELECT jsonb_build_object('rows', count(*), 'dollars', coalesce(sum(amount), 0),
      'detail', coalesce((SELECT jsonb_agg(jsonb_build_object('id', d.id, 'tripId', d.trip_id, 'amount', d.amount, 'tollRefund', d.toll_refund, 'why', d.why))
        FROM (SELECT * FROM c3 ORDER BY amount DESC LIMIT 20) d), '[]'::jsonb)) FROM c3),
    'C4', (SELECT jsonb_build_object('rows', count(*), 'dollars', coalesce(sum(amount), 0),
      'payoutCashRows', count(*) FILTER (WHERE entry_type = 'payout_cash')) FROM c4),
    'C6', (SELECT jsonb_build_object('rows', coalesce(sum(extra), 0), 'dollars', coalesce(sum(dollars), 0)) FROM cases)
  );
$$;
COMMENT ON FUNCTION public.finance_doctor_ledger_scan(uuid, timestamptz, timestamptz) IS
  'finance-doctor: checks C1 to C6 for one company and one window, added up in the database.';

REVOKE ALL ON FUNCTION public.finance_recon_events(text[], date, date, uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finance_recon_statement_buckets(uuid, date, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finance_doctor_orgs() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finance_doctor_ledger_scan(uuid, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finance_recon_events(text[], date, date, uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.finance_recon_statement_buckets(uuid, date, date) TO service_role;
GRANT EXECUTE ON FUNCTION public.finance_doctor_orgs() TO service_role;
GRANT EXECUTE ON FUNCTION public.finance_doctor_ledger_scan(uuid, timestamptz, timestamptz) TO service_role;
