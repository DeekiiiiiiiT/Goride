-- Manuals section, one plan — step 2: schema (docs/manuals-section-full-review.md §15 step 2,
-- docs/catalogue-market-design.md §8 migration 1). 29 Nov 2026.
--
-- 1. The book says which engine it is for (review 1.2 / 2.2). engine_codes NULL = not answered yet;
--    '{}' = the owner said "the whole line"; otherwise the engine codes ("8NR-FTS"). Placement is fail-closed until
--    this is answered (packages/vehicle-catalog-core/src/manualPlacement.ts).
-- 2. The country the book is written for and the reader's identify answer are kept (review 1.8 / 2.7).
-- 3. The seven market codes (market design §1). 'OTHER' stays allowed for the one old row until the owner sets it;
--    no screen offers it any more.
-- 4. The same figure read on two pages of one book is one row (review 4.5): existing copies are merged first
--    (active wins, then the oldest; the cars are joined), then a unique index stops it for good.
-- 5. One PDF is one book (review 1.5 / 4.1): unique file_sha256 (0 duplicates live at 00:44 UTC).
-- 6. A schedule rule keeps its printed remark in its own column (review 10.6).
-- 7. A car's market records how it was proven (market design §2); filled by the market release, not here.

ALTER TABLE public.maintenance_manual
  ADD COLUMN IF NOT EXISTS engine_codes text[],
  ADD COLUMN IF NOT EXISTS engine_note text,
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS identified jsonb;

COMMENT ON COLUMN public.maintenance_manual.engine_codes IS
  'The engines the book is written for (owner-confirmed). NULL = not answered: Roam places nothing it cannot prove. {} = the whole line.';
COMMENT ON COLUMN public.maintenance_manual.engine_note IS 'The engine as the book prints it, for reading only.';
COMMENT ON COLUMN public.maintenance_manual.identified IS 'The reader identify answer at upload, kept so it can be audited later.';

ALTER TABLE public.maintenance_manual DROP CONSTRAINT IF EXISTS maintenance_manual_market_check;
ALTER TABLE public.maintenance_manual
  ADD CONSTRAINT maintenance_manual_market_check
  CHECK (market IN ('JP', 'EU', 'US', 'GCC', 'AU', 'GEN', 'JM', 'OTHER'));

ALTER TABLE public.maintenance_task_templates DROP CONSTRAINT IF EXISTS maintenance_task_templates_market_check;
ALTER TABLE public.maintenance_task_templates
  ADD CONSTRAINT maintenance_task_templates_market_check
  CHECK (market IS NULL OR market IN ('JP', 'EU', 'US', 'GCC', 'AU', 'GEN', 'JM', 'OTHER'));

ALTER TABLE public.maintenance_task_templates ADD COLUMN IF NOT EXISTS applies_to text;
COMMENT ON COLUMN public.maintenance_task_templates.applies_to IS 'The remark the note prints for this rule, so it is never parsed back out of the name.';

ALTER TABLE public.vehicle_catalog
  ADD COLUMN IF NOT EXISTS market_source text,
  ADD COLUMN IF NOT EXISTS market_evidence text,
  ADD COLUMN IF NOT EXISTS market_set_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS market_set_at timestamptz;
ALTER TABLE public.vehicle_catalog DROP CONSTRAINT IF EXISTS vehicle_catalog_market_source_check;
ALTER TABLE public.vehicle_catalog
  ADD CONSTRAINT vehicle_catalog_market_source_check
  CHECK (market_source IS NULL OR market_source IN ('jp_type_code', 'owner', 'manual', 'import'));

-- 4. Merge the same figure read twice in one book: the keeper gets every car of its non-rejected copies.
WITH ranked AS (
  SELECT
    s.id, s.status, s.manual_id, s.kind, s.key, COALESCE(s.applies_to, '') AS remark, s.value,
    row_number() OVER (
      PARTITION BY s.manual_id, s.kind, s.key, COALESCE(s.applies_to, ''), s.value
      ORDER BY CASE s.status WHEN 'active' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, s.created_at, s.id
    ) AS rn,
    count(*) OVER (PARTITION BY s.manual_id, s.kind, s.key, COALESCE(s.applies_to, ''), s.value) AS copies
  FROM public.maintenance_manual_spec_row s
)
UPDATE public.maintenance_manual_spec_row k
SET version_ids = ARRAY(
      SELECT DISTINCT v
      FROM public.maintenance_manual_spec_row x, unnest(x.version_ids) v
      WHERE x.manual_id = r.manual_id AND x.kind = r.kind AND x.key = r.key
        AND COALESCE(x.applies_to, '') = r.remark AND x.value = r.value AND x.status <> 'rejected'
    ),
    updated_at = now()
FROM ranked r
WHERE k.id = r.id AND r.rn = 1 AND r.copies > 1 AND r.status <> 'rejected';

DELETE FROM public.maintenance_manual_spec_row s
USING (
  SELECT id, row_number() OVER (
    PARTITION BY manual_id, kind, key, COALESCE(applies_to, ''), value
    ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, created_at, id
  ) AS rn
  FROM public.maintenance_manual_spec_row
) d
WHERE s.id = d.id AND d.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS maintenance_manual_spec_row_once_per_book
  ON public.maintenance_manual_spec_row (manual_id, kind, key, (COALESCE(applies_to, '')), value);

-- 5. One PDF is one book.
ALTER TABLE public.maintenance_manual DROP CONSTRAINT IF EXISTS maintenance_manual_file_once_per_family;
CREATE UNIQUE INDEX IF NOT EXISTS maintenance_manual_file_once ON public.maintenance_manual (file_sha256);

-- 4 (writer side). A re-read never adds a figure the book already holds on another page.
CREATE OR REPLACE FUNCTION public.maintenance_manual_replace_page_specs(
  p_manual_id uuid,
  p_page_no integer,
  p_rows jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_manual public.maintenance_manual%ROWTYPE;
  v_inserted integer := 0;
BEGIN
  SELECT * INTO v_manual FROM public.maintenance_manual WHERE id = p_manual_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'manual % not found', p_manual_id;
  END IF;

  IF NOT (p_page_no = ANY (v_manual.pages)) THEN
    RAISE EXCEPTION 'page % outside %', p_page_no, array_to_string(v_manual.pages, ',');
  END IF;

  -- An approved spec row is a catalogue value now: it is never deleted by a re-read.
  DELETE FROM public.maintenance_manual_spec_row s
  WHERE s.manual_id = p_manual_id
    AND s.evidence_page = p_page_no
    AND s.status = 'draft';

  WITH input AS (
    SELECT
      lower(btrim(x.kind)) AS kind,
      btrim(x.key) AS key,
      COALESCE(x.value, '{}'::jsonb) AS value,
      NULLIF(btrim(x.applies_to), '') AS applies_to,
      COALESCE(x.version_ids, ARRAY[]::uuid[]) AS version_ids,
      x.confidence,
      x.draft_note
    FROM jsonb_to_recordset(COALESCE(p_rows, '[]'::jsonb)) AS x(
      kind text,
      key text,
      value jsonb,
      applies_to text,
      version_ids uuid[],
      confidence text,
      draft_note text
    )
    WHERE lower(btrim(x.kind)) IN ('fluid', 'tyre', 'battery', 'bulb', 'fuel')
      AND btrim(coalesce(x.key, '')) <> ''
  ), once AS (
    SELECT DISTINCT ON (kind, key, COALESCE(applies_to, ''), value) *
    FROM input
    ORDER BY kind, key, COALESCE(applies_to, ''), value
  ), matched AS (
    SELECT
      o.*,
      (
        SELECT string_agg(DISTINCT btrim(concat_ws(' ',
                 COALESCE(a.value ->> 'value', a.value ->> 'size', a.value ->> 'bulb_ref'),
                 a.value ->> 'unit')), ' / ')
        FROM public.maintenance_manual_spec_row a
        WHERE a.manual_id = p_manual_id AND a.status = 'active'
          AND a.kind = o.kind AND a.key = o.key
          AND COALESCE(a.applies_to, '') = COALESCE(o.applies_to, '')
          AND a.value <> o.value
      ) AS approved_text
    FROM once o
  ), inserted AS (
    INSERT INTO public.maintenance_manual_spec_row (
      manual_id, evidence_page, kind, key, value, applies_to, version_ids, status, confidence, draft_note
    )
    SELECT
      p_manual_id,
      p_page_no,
      m.kind,
      m.key,
      m.value,
      m.applies_to,
      m.version_ids,
      'draft',
      CASE WHEN m.confidence IN ('likely', 'uncertain', 'confirmed') THEN m.confidence ELSE 'uncertain' END,
      NULLIF(btrim(concat_ws(' ',
        NULLIF(btrim(m.draft_note), ''),
        CASE
          WHEN m.approved_text IS NOT NULL
            THEN 'Read again: this differs from the value you approved before (' || m.approved_text
              || '). Approve it to use the new figure.'
        END
      )), '')
    FROM matched m
    -- The book already holds this figure (approved, waiting or left out, on any page): nothing new.
    ON CONFLICT DO NOTHING
    RETURNING 1
  )
  SELECT count(*) INTO v_inserted FROM inserted;

  RETURN v_inserted;
END;
$$;
