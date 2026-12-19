-- Keep every catalogue drawing taken from a saved page (owner, 19 Dec 2026): Dominion now shows them on the part page.
-- Before this, both drawing tables were deleted 30 days after the upload (part pictures PP-04, PT-16).
-- The picture worker still writes a 30-day date on new rows until its code changes, so a trigger overrides it:
-- delete_after = 'infinity' never reaches the cleanup's "delete_after <= now()" test. Files stay in the private bucket.
-- Dominion staff only: deny-all RLS on both tables is unchanged; the drawing is never sent to Roam Fleet or Roam Plug.

CREATE OR REPLACE FUNCTION public.keep_catalogue_drawing_forever()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.delete_after := 'infinity'::timestamptz;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.keep_catalogue_drawing_forever() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS part_picture_diagram_keep_forever ON public.part_picture_diagram;
CREATE TRIGGER part_picture_diagram_keep_forever
  BEFORE INSERT OR UPDATE OF delete_after ON public.part_picture_diagram
  FOR EACH ROW EXECUTE FUNCTION public.keep_catalogue_drawing_forever();

DROP TRIGGER IF EXISTS research_saved_page_diagram_keep_forever ON public.research_saved_page_diagram;
CREATE TRIGGER research_saved_page_diagram_keep_forever
  BEFORE INSERT OR UPDATE OF delete_after ON public.research_saved_page_diagram
  FOR EACH ROW EXECUTE FUNCTION public.keep_catalogue_drawing_forever();

ALTER TABLE public.part_picture_diagram ALTER COLUMN delete_after SET DEFAULT 'infinity'::timestamptz;
ALTER TABLE public.research_saved_page_diagram ALTER COLUMN delete_after SET DEFAULT 'infinity'::timestamptz;

-- Drawings not yet deleted are kept from now on.
UPDATE public.part_picture_diagram SET delete_after = 'infinity' WHERE deleted_at IS NULL;
UPDATE public.research_saved_page_diagram SET delete_after = 'infinity' WHERE deleted_at IS NULL;

COMMENT ON TABLE public.part_picture_diagram IS
  'The catalogue drawing a part picture was read from. Private (staff only through platform-catalog), kept for good, shown on the Dominion part page.';
COMMENT ON TABLE public.research_saved_page_diagram IS
  'The catalogue drawings kept from one saved page. Private (staff only through platform-catalog), kept for good, shown on the Dominion part page.';
COMMENT ON COLUMN public.research_saved_page_diagram.delete_after IS
  'Always infinity since 19 Dec 2026 (keep_catalogue_drawing_forever trigger).';

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261219230419', 'keep_catalogue_drawings') ON CONFLICT (version) DO NOTHING;
