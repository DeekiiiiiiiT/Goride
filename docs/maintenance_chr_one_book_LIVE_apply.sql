-- Paste into the Supabase SQL editor, all at once, with nothing highlighted. One-off (no migration).
-- The Toyota C-HR owner's manual was uploaded at 16:19 UTC on 28 Nov, before "one book, one check", so the same PDF
-- is stored three times, once per family (8NR-FTS 2WD, 8NR-FTS 4WD, M20A-FXS 2WD), each with its own unchecked
-- readings. Nothing on any copy was approved and none has schedule rules.
-- 1. The 8NR-FTS 2WD copy is kept and covers the other two families too.
-- 2. The two extra copies are removed (only their unchecked readings and page jobs go with them; same file).
-- 3. The kept copy's pages are queued to be read again by today's reader (own model, own dates, version ticks by
--    the page's own labels, turbo / 4WD / two-part lines).
DO $chr$
DECLARE
  v_keep public.maintenance_manual%ROWTYPE;
  v_sha text;
  v_pages integer[];
  v_removed integer;
BEGIN
  SELECT * INTO v_keep FROM public.maintenance_manual WHERE id = '82eb6ba9-4ad4-4700-8707-ae4a6af3c248';
  IF v_keep.id IS NULL THEN
    RAISE NOTICE 'C-HR: kept copy not found; nothing done.';
    RETURN;
  END IF;
  v_sha := v_keep.file_sha256;
  IF EXISTS (
    SELECT 1 FROM public.maintenance_manual
    WHERE id IN ('0dc4ca56-a275-4f41-a1d2-e29910de19e7', 'cb69bdce-be3f-49d5-aae6-30bf4919e8c6') AND file_sha256 <> v_sha
  ) THEN
    RAISE EXCEPTION 'the C-HR copies are different files';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.maintenance_task_templates
    WHERE manual_id IN ('0dc4ca56-a275-4f41-a1d2-e29910de19e7', 'cb69bdce-be3f-49d5-aae6-30bf4919e8c6')
  ) OR EXISTS (
    SELECT 1 FROM public.maintenance_manual_spec_row
    WHERE manual_id IN ('0dc4ca56-a275-4f41-a1d2-e29910de19e7', 'cb69bdce-be3f-49d5-aae6-30bf4919e8c6') AND status <> 'draft'
  ) THEN
    RAISE EXCEPTION 'an extra C-HR copy has approved work; merge by hand';
  END IF;

  UPDATE public.maintenance_manual
  SET extra_platform_ids = ARRAY['6c93acdf-f921-4951-828f-f990224be259', 'b4918cef-1e72-40c3-b4a8-49070e5c57cd']::uuid[],
      updated_at = now()
  WHERE id = v_keep.id;

  DELETE FROM public.maintenance_manual
  WHERE id IN ('0dc4ca56-a275-4f41-a1d2-e29910de19e7', 'cb69bdce-be3f-49d5-aae6-30bf4919e8c6') AND file_sha256 = v_sha;
  GET DIAGNOSTICS v_removed = ROW_COUNT;

  SELECT array_agg(page_no ORDER BY page_no) INTO v_pages
  FROM public.maintenance_manual_page_job WHERE manual_id = v_keep.id;
  PERFORM public.maintenance_manual_queue_pages(v_keep.id, v_pages);

  RAISE NOTICE 'C-HR: one book for 3 families, % extra copies removed, % pages queued to read again.',
    v_removed, cardinality(v_pages);
END;
$chr$;
