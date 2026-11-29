-- Manuals: a new car picks up its books (owner, 29 Nov 2026).
--
-- Adding a book already finds its cars. Adding a car never went back to the books, so a car added later got nothing
-- from them, and a value set aside because "the catalogue has no such car" stayed aside for ever (the C-HR 2018 US
-- book: 29 values, no US car). Now it works both ways:
--
--   1. Every set-aside value says WHY as a fixed type (set_aside_kind), not only as a sentence:
--        no_car         no car of the book's market / engine / drive / dates existed yet  -> comes back for a new car
--        newer_edition  a newer edition gave it for every car at the time               -> comes back for a new car
--                       the newer edition does not cover
--        not_printed    the page prints nothing usable                                  -> never comes back
--        other          a person's own reason                                           -> never comes back
--   2. A catalogue car that is added, or whose model / market / engine / drive / gearbox / trim / dates change, is
--      queued (maintenance_manual_car_match). The every-minute manual worker matches it to every book that covers
--      it (mm_books_for_car): approved values are written to it, waiting values are placed again, and set-aside
--      "no_car" / "newer_edition" values that now fit it come back to the book's check list with it ticked.

-- 1 ----------------------------------------------------------------------------------------------------------------
ALTER TABLE public.maintenance_manual_spec_row
  ADD COLUMN IF NOT EXISTS set_aside_kind text;

ALTER TABLE public.maintenance_manual_spec_row
  DROP CONSTRAINT IF EXISTS maintenance_manual_spec_row_set_aside_kind_check;
ALTER TABLE public.maintenance_manual_spec_row
  ADD CONSTRAINT maintenance_manual_spec_row_set_aside_kind_check
  CHECK (set_aside_kind IS NULL OR set_aside_kind IN ('no_car', 'newer_edition', 'not_printed', 'other'));

COMMENT ON COLUMN public.maintenance_manual_spec_row.set_aside_kind IS
  'Why a rejected value was set aside: no_car / newer_edition come back when a fitting car is added; not_printed / other never do.';

-- The values already set aside, sorted once from their reason.
UPDATE public.maintenance_manual_spec_row
SET set_aside_kind = CASE
    WHEN reject_reason ~* 'catalogue has no|no car|no .*-market|Left out: the catalogue has no|used on the .* family' THEN 'no_car'
    WHEN reject_reason ~* 'newer edition' THEN 'newer_edition'
    WHEN reject_reason ~* 'prints no|nothing to write|not printed' THEN 'not_printed'
    ELSE 'other'
  END
WHERE status = 'rejected' AND set_aside_kind IS NULL;

-- 2 ----------------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.maintenance_manual_car_match (
  vehicle_catalog_id uuid PRIMARY KEY REFERENCES public.vehicle_catalog(id) ON DELETE CASCADE,
  queued_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  last_error text
);

COMMENT ON TABLE public.maintenance_manual_car_match IS
  'Cars waiting to be matched to the manuals that cover them (filled by a trigger on vehicle_catalog, emptied by the manual worker).';

ALTER TABLE public.maintenance_manual_car_match ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.maintenance_manual_car_match FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.maintenance_manual_car_match TO service_role;

CREATE OR REPLACE FUNCTION private.mm_queue_car_match()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  -- Only a car some book could cover is queued: no book of its make + model, no work.
  IF EXISTS (
    SELECT 1 FROM public.maintenance_manual m
    WHERE lower(btrim(m.make)) = lower(btrim(NEW.make)) AND lower(btrim(m.model)) = lower(btrim(NEW.model))
      AND m.status IN ('checked', 'waiting_check')
  ) THEN
    INSERT INTO public.maintenance_manual_car_match (vehicle_catalog_id)
    VALUES (NEW.id)
    ON CONFLICT (vehicle_catalog_id) DO UPDATE SET queued_at = now(), attempts = 0, last_error = NULL;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.mm_queue_car_match() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS mm_queue_car_match ON public.vehicle_catalog;
CREATE TRIGGER mm_queue_car_match
AFTER INSERT OR UPDATE OF make, model, market, engine_code, engine_type, drivetrain, transmission, catalog_trim,
  production_start_year, production_start_month, production_end_year, production_end_month, platform_id
ON public.vehicle_catalog
FOR EACH ROW
EXECUTE FUNCTION private.mm_queue_car_match();

-- The books that cover one car (same gate as approving: model, dates, engine, market).
CREATE OR REPLACE FUNCTION public.mm_books_for_car(p_car_id uuid)
RETURNS TABLE(manual_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT m.id
  FROM public.vehicle_catalog vc
  JOIN public.maintenance_manual m
    ON lower(btrim(m.make)) = lower(btrim(vc.make)) AND lower(btrim(m.model)) = lower(btrim(vc.model))
  WHERE vc.id = p_car_id
    AND m.status IN ('checked', 'waiting_check')
    AND public.mm_manual_covers_car(m.id, vc.id) IS NULL
  ORDER BY m.uploaded_at;
$function$;

REVOKE ALL ON FUNCTION public.mm_books_for_car(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_books_for_car(uuid) TO service_role;

-- The every-minute worker call also wakes for a queued car (it stays silent when nothing waits).
CREATE OR REPLACE FUNCTION private.invoke_maintenance_manual_worker()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'net', 'private'
AS $function$
DECLARE
  secret text;
  req_id bigint;
BEGIN
  -- Nothing to do: no call, no net row. Only a due queued page, a dead lease or a queued car wakes the worker.
  IF NOT EXISTS (
    SELECT 1 FROM public.maintenance_manual_page_job j
    WHERE (j.status = 'queued' AND j.next_attempt_at <= now())
       OR (j.status = 'reading' AND j.lease_until < now())
  ) AND NOT EXISTS (
    SELECT 1 FROM public.maintenance_manual_car_match q WHERE q.attempts < 5
  ) THEN
    RETURN NULL;
  END IF;

  SELECT value INTO secret FROM private.fleet_ops_secrets WHERE name = 'fleet_cron_secret';
  IF secret IS NULL OR length(secret) < 8 THEN
    RAISE EXCEPTION 'fleet_cron_secret missing';
  END IF;

  SELECT net.http_post(
    url := private.maintenance_manual_functions_url('maintenance-manual-worker/run'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Fleet-Cron-Secret', secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  ) INTO req_id;

  RETURN req_id;
END;
$function$;

-- Logbook line (paste only, never in the committed migration file).
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261129094410', 'mm_car_matches_books') ON CONFLICT (version) DO NOTHING;
