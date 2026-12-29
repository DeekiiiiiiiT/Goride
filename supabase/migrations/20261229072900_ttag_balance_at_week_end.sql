-- T-Tag's balance at the end of a week (Week Reconciliation, step 4 Tag account).
--
-- A pull saves tolls for finished days only, but T-Tag shows its balance as of the moment it is read. A pull on
-- Monday night therefore reads a balance that already has Monday's tolls taken off, while the week ends on Sunday.
-- So every balance read is kept, and the week-end balance is worked back from it once the days between are in.

-- 1. Every balance a pull read ---------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fleet.ttag_balance_readings (
  run_id uuid NOT NULL REFERENCES fleet.ttag_pull_runs(id) ON DELETE CASCADE,
  toll_tag_id text NOT NULL REFERENCES fleet.toll_tags(id) ON DELETE CASCADE,
  organization_id text NOT NULL,
  balance_minor bigint NOT NULL,
  balance_at timestamptz NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, toll_tag_id)
);
CREATE INDEX IF NOT EXISTS ttag_balance_readings_org_at_idx
  ON fleet.ttag_balance_readings (organization_id, balance_at);
CREATE INDEX IF NOT EXISTS ttag_balance_readings_tag_idx
  ON fleet.ttag_balance_readings (toll_tag_id);
ALTER TABLE fleet.ttag_balance_readings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fleet.ttag_balance_readings FROM PUBLIC, anon, authenticated, service_role;

-- ttag_pull_save_block puts the balance on the tag, then marks the tag's block done on the run.
CREATE OR REPLACE FUNCTION toll_system.ttag_keep_balance_reading()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO fleet.ttag_balance_readings (run_id, toll_tag_id, organization_id, balance_minor, balance_at)
  SELECT NEW.id, t.id, NEW.organization_id,
         round((t.payload_json ->> 'providerBalance')::numeric * 100)::bigint,
         (t.payload_json ->> 'providerBalanceDate')::timestamptz
  FROM jsonb_each(NEW.tag_stats) k
  JOIN fleet.toll_tags t ON t.id = k.key AND t.organization_id = NEW.organization_id
  WHERE (k.value ->> 'block')::boolean
    AND NOT coalesce((OLD.tag_stats -> k.key ->> 'block')::boolean, false)
    AND t.payload_json ->> 'providerBalance' IS NOT NULL
    AND t.payload_json ->> 'providerBalanceDate' IS NOT NULL
  ON CONFLICT DO NOTHING;
  RETURN NULL;
EXCEPTION WHEN others THEN
  -- Never undo a pull over this.
  RAISE WARNING 'ttag balance reading not kept for run %: %', NEW.id, SQLERRM;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION toll_system.ttag_keep_balance_reading() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS ttag_pull_runs_keep_balance ON fleet.ttag_pull_runs;
CREATE TRIGGER ttag_pull_runs_keep_balance
  AFTER UPDATE OF tag_stats ON fleet.ttag_pull_runs
  FOR EACH ROW WHEN (NEW.tag_stats IS DISTINCT FROM OLD.tag_stats)
  EXECUTE FUNCTION toll_system.ttag_keep_balance_reading();

-- The latest balance already on each tag, tied to the pull that read it.
INSERT INTO fleet.ttag_balance_readings (run_id, toll_tag_id, organization_id, balance_minor, balance_at, saved_at)
SELECT r.id, t.id, t.organization_id,
       round((t.payload_json ->> 'providerBalance')::numeric * 100)::bigint,
       (t.payload_json ->> 'providerBalanceDate')::timestamptz, r.finished_at
FROM fleet.toll_tags t
CROSS JOIN LATERAL (
  SELECT r.id, r.finished_at FROM fleet.ttag_pull_runs r
  WHERE r.organization_id = t.organization_id AND (r.tag_stats -> t.id ->> 'block')::boolean
    AND (t.payload_json ->> 'providerBalanceDate')::timestamptz
        BETWEEN r.started_at - interval '1 minute' AND r.finished_at + interval '1 minute'
  ORDER BY r.started_at DESC LIMIT 1
) r
WHERE t.payload_json ->> 'providerBalance' IS NOT NULL AND t.payload_json ->> 'providerBalanceDate' IS NOT NULL
ON CONFLICT DO NOTHING;

-- 2. The balance at the end of Sunday --------------------------------------------------------------------------------
-- From one pull that read every active tag after the week ended: its balance, plus tolls since Sunday, minus top-ups
-- and rebates since Sunday. `complete` = every day from Monday to the reading is pulled, so nothing can be missing.
-- The earliest complete pull is used; with none, the latest pull, and `missingFrom` = the first day not pulled yet.
CREATE OR REPLACE FUNCTION toll_system.ttag_balance_at_week_end(p_company uuid, p_week date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH tags AS MATERIALIZED (
    SELECT a.tag_id FROM toll_system.ttag_active_tags(p_company) a
  ), edge AS (
    SELECT p_week + 7 AS monday, (p_week + 7)::timestamp AT TIME ZONE 'America/Jamaica' AS ends_at
  ), runs AS (
    SELECT b.run_id, sum(b.balance_minor)::bigint AS balance, max(b.balance_at) AS read_at, max(b.saved_at) AS saved_at,
           (max(b.balance_at) AT TIME ZONE 'America/Jamaica')::date AS read_day
    FROM fleet.ttag_balance_readings b
    JOIN tags t ON t.tag_id = b.toll_tag_id
    CROSS JOIN edge e
    WHERE b.organization_id = p_company::text
      AND b.balance_at >= e.ends_at AND b.balance_at < e.ends_at + interval '35 days'
    GROUP BY b.run_id
    HAVING count(*) = (SELECT count(*) FROM tags)
  ), checked AS (
    SELECT r.*, (
      SELECT min(g::date) FROM edge e
      CROSS JOIN tags t
      CROSS JOIN LATERAL generate_series(e.monday, r.read_day, interval '1 day') g
      WHERE NOT EXISTS (SELECT 1 FROM fleet.ttag_pull_days d
                        WHERE d.organization_id = p_company::text AND d.toll_tag_id = t.tag_id AND d.day = g::date)
    ) AS missing_from
    FROM runs r
  ), pick AS (
    SELECT * FROM checked
    ORDER BY (missing_from IS NULL) DESC,
             CASE WHEN missing_from IS NULL THEN read_at END,
             read_at DESC
    LIMIT 1
  )
  SELECT jsonb_build_object(
    'balanceMinor', p.balance, 'readAt', p.read_at, 'complete', p.missing_from IS NULL, 'missingFrom', p.missing_from,
    'weekEndMinor', p.balance
      + (SELECT coalesce(sum(c.amount_minor), 0) FROM toll.charges c
         WHERE c.organization_id = p_company AND c.paid_by = 'tag' AND NOT c.is_legacy
           AND c.occurred_at >= e.ends_at AND c.occurred_at <= p.read_at
           -- The same tolls the week's own tag usage counts.
           AND toll_system.charge_state(c.organization_id, c.id) NOT IN ('duplicate', 'rejected', 'unverified'))
      - (SELECT coalesce(sum(u.amount_minor), 0) FROM toll.tag_topups u
         -- Top-ups have a day but no time: one from the day of the reading counts if that pull had already saved it.
         WHERE u.organization_id = p_company AND u.topped_up_on >= e.monday
           AND (u.topped_up_on < p.read_day OR (u.topped_up_on = p.read_day AND u.created_at <= p.saved_at)))
      - (SELECT coalesce(sum(b.amount_minor), 0) FROM toll.tag_rebates b
         WHERE b.organization_id = p_company AND b.rebated_at >= e.ends_at AND b.rebated_at <= p.read_at))
  FROM pick p CROSS JOIN edge e;
$$;
REVOKE ALL ON FUNCTION toll_system.ttag_balance_at_week_end(uuid, date) FROM PUBLIC, anon, authenticated, service_role;

-- 3. The screen's read (company from the sign-in, toll.view) ---------------------------------------------------------
CREATE OR REPLACE FUNCTION toll_read.ttag_balance_at_week_end(p_week date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_company uuid := toll_read.check_view();
BEGIN
  PERFORM toll_read.check_week(p_week);
  RETURN toll_system.ttag_balance_at_week_end(v_company, p_week);
END;
$$;
REVOKE ALL ON FUNCTION toll_read.ttag_balance_at_week_end(date) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION toll_read.ttag_balance_at_week_end(date) TO authenticated;

CREATE OR REPLACE FUNCTION public.toll_v2_ttag_balance_at_week_end(p_week date)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$ SELECT toll_read.ttag_balance_at_week_end(p_week); $$;
REVOKE ALL ON FUNCTION public.toll_v2_ttag_balance_at_week_end(date) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.toll_v2_ttag_balance_at_week_end(date) TO authenticated;
