-- PASTE INTO THE SUPABASE SQL EDITOR (project csfllzzastacofsvcdsc), all at once. 29 Nov 2026.
-- An older edition only offers what it can add: per waiting value, the cars a newer edition already covers.
-- Rolled-back live test on the 2017 C-HR turbo book: 21 values already given by the 2019 edition, 6 still free.
-- Paste BEFORE the fleet-ops deploy (the new server calls this function).

-- Manuals: an older edition only offers what it can add (owner, 29 Nov 2026).
--
-- "Newest edition wins" is enforced when a value is approved (mm_newer_edition_value in spec_approve). The check
-- screen did not know it, so the 2017 C-HR book offered Approve on its fuel line and the owner got a refusal. This
-- function tells the screen and "Approve all", for each waiting value of a book, which of the book's cars a NEWER
-- edition (same market, covers the car) already gives this figure for — those cars are left out up front.

CREATE OR REPLACE FUNCTION public.mm_superseded_cars(p_manual_id uuid)
RETURNS TABLE(spec_id uuid, car_id uuid, newer_title text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH book AS (
    SELECT m.* FROM public.maintenance_manual m WHERE m.id = p_manual_id
  ), cars AS (
    -- Only the cars this book covers (model, dates, engine, market): the gate first, so the work stays small.
    SELECT vc.id
    FROM book b
    JOIN public.vehicle_catalog vc
      ON lower(btrim(vc.make)) = lower(btrim(b.make)) AND lower(btrim(vc.model)) = lower(btrim(b.model))
    WHERE public.mm_manual_covers_car(b.id, vc.id) IS NULL
  ), drafts AS (
    SELECT s.id FROM public.maintenance_manual_spec_row s WHERE s.manual_id = p_manual_id AND s.status = 'draft'
  )
  SELECT d.id, c.id, x.title
  FROM drafts d
  CROSS JOIN cars c
  CROSS JOIN LATERAL (SELECT public.mm_newer_edition_value(d.id, c.id) AS title) x
  WHERE x.title IS NOT NULL;
$function$;

REVOKE ALL ON FUNCTION public.mm_superseded_cars(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mm_superseded_cars(uuid) TO service_role;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261129021312', 'mm_superseded_cars') ON CONFLICT (version) DO NOTHING;
