-- Dominion Fuel revamp S4: Prices (docs/plans/dominion-fuel-revamp.md §5.5).
-- Who can reach the new price functions, search text can't act as a wildcard, and a trust reset needs a reason and is logged.
-- Rolls back. Run after migrations, not on its own.
BEGIN;

DO $$
DECLARE
  fn text;
  r jsonb;
BEGIN
  -- Only Dominion's server (service_role) runs the Prices functions; never the app keys.
  FOREACH fn IN ARRAY ARRAY[
    'places.price_board()',
    'places.price_review_list(text, text, text, text, text, integer, integer)',
    'places.price_waiting_list()',
    'places.price_published_list(text, text, boolean, text, integer, integer)',
    'places.price_history(text, text)',
    'places.price_reporter_reset_trust(text, text, uuid)'
  ] LOOP
    IF has_function_privilege('anon', fn, 'execute') OR has_function_privilege('authenticated', fn, 'execute') THEN
      RAISE EXCEPTION 'S4: % is open to the app keys', fn;
    END IF;
    IF NOT has_function_privilege('service_role', fn, 'execute') THEN
      RAISE EXCEPTION 'S4: Dominion''s server can''t run %', fn;
    END IF;
  END LOOP;

  IF has_table_privilege('anon', 'places.price_reporter_reset', 'select')
     OR has_table_privilege('authenticated', 'places.price_reporter_reset', 'select') THEN
    RAISE EXCEPTION 'S4: the trust-reset log is open to the app keys';
  END IF;

  -- Search text is matched as text: % and _ are not wildcards.
  IF places.price_like('50%_off') <> '%50\%\_off%' THEN
    RAISE EXCEPTION 'S4: price_like does not escape wildcards (got %)', places.price_like('50%_off');
  END IF;

  -- The board always answers, even with no prices.
  r := places.price_board();
  IF r IS NULL OR NOT (r ? 'avg_live' AND r ? 'benchmark' AND r ? 'counts') THEN
    RAISE EXCEPTION 'S4: price_board shape is wrong: %', r;
  END IF;

  -- Lists cap their page size.
  r := places.price_review_list(NULL, NULL, NULL, NULL, NULL, 5000, 0);
  IF jsonb_array_length(r -> 'rows') > 100 THEN
    RAISE EXCEPTION 'S4: review list returned more than 100 rows';
  END IF;
END $$;

-- A trust reset needs a reason, puts the source's starting trust back and logs who and why.
INSERT INTO places.price_reporter (reporter_key, source, trust_weight)
VALUES ('fleet:s4-check', 'fleet', 0.4)
ON CONFLICT (reporter_key) DO UPDATE SET trust_weight = 0.4;

DO $$
DECLARE
  failed boolean := false;
  w numeric;
BEGIN
  BEGIN
    PERFORM places.price_reporter_reset_trust('fleet:s4-check', '  ', NULL);
  EXCEPTION WHEN OTHERS THEN
    failed := true;
  END;
  IF NOT failed THEN
    RAISE EXCEPTION 'S4: a trust reset with no reason went through';
  END IF;

  PERFORM places.price_reporter_reset_trust('fleet:s4-check', 'SQL check', '00000000-0000-4000-8000-0000000000c4');
  SELECT trust_weight INTO w FROM places.price_reporter WHERE reporter_key = 'fleet:s4-check';
  IF w IS NULL OR w = 0.4 THEN
    RAISE EXCEPTION 'S4: trust was not reset (still %)', w;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM places.price_reporter_reset
    WHERE reporter_key = 'fleet:s4-check' AND reason = 'SQL check' AND actor = '00000000-0000-4000-8000-0000000000c4' AND old_weight = 0.4
  ) THEN
    RAISE EXCEPTION 'S4: the trust reset was not logged';
  END IF;
END $$;

ROLLBACK;
