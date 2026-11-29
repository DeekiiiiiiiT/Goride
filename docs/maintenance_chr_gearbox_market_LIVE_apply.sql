-- Paste into the Supabase SQL editor, all at once, with nothing highlighted. One-off (no migration), 28 Nov.
-- The C-HR book's 7 "needs checking" values, placed by the new gearbox and market rules (the same rules the reader
-- now uses for every new book). The catalogue's 3 C-HR 1.2 turbos are all CVT ("Multidrive").
--   Multidrive coolant 6.7 L                      -> the 3 CVT cars, sure
--   Manual-gearbox coolant 6.4 L, gear oil, 2.4 L -> no car: waits for the manual-gearbox C-HR the catalogue lacks
--   "Except EU area" fuel and the EN228 line      -> every car (Roam's cars are sold outside the EU), sure
--   "EU area" fuel                                -> no car: another market's line, kept in the book
DO $chr$
DECLARE
  v_book constant uuid := '82eb6ba9-4ad4-4700-8707-ae4a6af3c248';
  v_cars constant uuid[] := ARRAY['d3164227-aa28-43ec-9f4d-dd507ccec30a', '945784c0-816d-44cf-9efb-7073d1e9ca3b', '3a167c66-346f-4122-a957-324a368e0822']::uuid[];
  v_mt constant text := 'The manual gives this figure for MANUAL GEARBOX, and this family has no MANUAL GEARBOX version, so no car is ticked.';
BEGIN
  -- On every car (CVT or every market): sure, no note.
  UPDATE public.maintenance_manual_spec_row
  SET version_ids = v_cars, confidence = 'likely', draft_note = NULL, updated_at = now()
  WHERE manual_id = v_book AND status = 'draft'
    AND id IN ('b13dd22a-0ed3-4353-b152-82847810e343', '542b24a7-d42e-454f-9e1e-f24668ce1248', 'c14d6bbc-c297-4d3f-ab4e-a5b3e5ae14e8');

  -- Manual-gearbox figures: no car until the manual-gearbox C-HR is added.
  UPDATE public.maintenance_manual_spec_row
  SET version_ids = ARRAY[]::uuid[], confidence = 'uncertain', draft_note = v_mt, updated_at = now()
  WHERE manual_id = v_book AND status = 'draft'
    AND id IN ('52a242d3-770d-48af-bb71-cdc9f333f710', '8572fa82-8078-40cd-b06d-77f15f4b9486', '36403ce2-aa04-46b2-8539-3265b19b538c');

  -- The EU-only fuel line: another market.
  UPDATE public.maintenance_manual_spec_row
  SET version_ids = ARRAY[]::uuid[], confidence = 'likely',
      draft_note = 'Printed for cars sold in the EU. Roam''s cars are sold outside the EU, so no car is ticked; the value stays in the book.',
      updated_at = now()
  WHERE manual_id = v_book AND status = 'draft' AND id = 'e0951364-7a5f-4117-afce-56e4874d5b9a';
END;
$chr$;
