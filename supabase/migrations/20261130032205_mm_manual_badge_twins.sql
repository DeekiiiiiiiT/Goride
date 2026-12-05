-- Manuals: a book written for badge twins fills every badge it prints (BU-ENG-32). 30 Nov 2026.
--
-- Live: the owner's "Toyota Lite Ace / Town Ace 2010" (244 pages) and "… 2012" (256 pages) books print both badges
-- (`ライ トエース／タウンエース` on the back page, 型式 S402M 3SZ-VE), and the catalogue keeps both cars in one family
-- (b707cc77: Toyota Liteace S402M and Toyota Townace S402M). A book row kept ONE make + model, so even once the upload
-- accepted it, its values could reach only one badge: `mm_manual_covers_car` and five other functions compared
-- `maintenance_manual.model` with the car's model word for word.
--
-- `models` is the list of badges a twin book prints that the catalogue has in the book's own family. One helper,
-- `private.mm_same_book_model`, says whether a car is the book's model: any listed badge when the book lists badges,
-- else its one model. Nothing else changes, so a one-badge book is still never put on its twin.
--
-- Verified against the live project (migrations + pastes) before writing: the six functions below are the only ones
-- that compare a book's model with a car's, and each carries the line replaced here.

-- 1. The badges a twin book is for. ---------------------------------------------------------------

ALTER TABLE public.maintenance_manual
  ADD COLUMN IF NOT EXISTS models text[];

COMMENT ON COLUMN public.maintenance_manual.models IS
  'Every badge a twin book prints that the catalogue has in its family (Liteace, Townace). NULL = one model: only `model` is filled. A badge the book does not name is never here.';

-- 2. One answer to "is this car the book's model?" ------------------------------------------------

CREATE OR REPLACE FUNCTION private.mm_same_book_model(p_model text, p_models text[], p_car_model text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  -- The car's model is one of the badges the book lists, else (no list) the book's one model. A name is the same
  -- whichever way its words are spaced or hyphenated: "Lite Ace" is the catalogue's "Liteace" (BU-ENG-30/32).
  SELECT coalesce(
    CASE
      WHEN p_models IS NOT NULL AND cardinality(p_models) > 0
        THEN EXISTS (
          SELECT 1 FROM unnest(p_models) AS x
          WHERE NULLIF(btrim(x), '') IS NOT NULL
            AND regexp_replace(lower(btrim(x)), '[[:space:]-]', '', 'g')
              = regexp_replace(lower(btrim(p_car_model)), '[[:space:]-]', '', 'g'))
      ELSE regexp_replace(lower(btrim(p_car_model)), '[[:space:]-]', '', 'g')
        = regexp_replace(lower(btrim(p_model)), '[[:space:]-]', '', 'g')
    END,
    false);
$$;

REVOKE ALL ON FUNCTION private.mm_same_book_model(text, text[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.mm_same_book_model(text, text[], text) TO service_role;

-- 3. Every function that asked "is this the book's model?" asks the helper instead. ----------------

DO $do$
DECLARE
  v_def text;
  v_fn text;
  v_old text;
  v_new text;
BEGIN
  -- The function (by its exact signature) and the one comparison its body carries.
  FOR v_fn, v_old, v_new IN
    SELECT * FROM (VALUES
      ('private.mm_queue_car_match()',
       'lower(btrim(m.model)) = lower(btrim(NEW.model))',
       'private.mm_same_book_model(m.model, m.models, NEW.model)'),
      ('public.catalog_verification_summary()',
       'lower(btrim(vc.model)) = lower(btrim(m.model))',
       'private.mm_same_book_model(m.model, m.models, vc.model)'),
      ('public.maintenance_manual_share_rules(uuid)',
       'lower(btrim(vc.model)) = lower(btrim(v_manual.model))',
       'private.mm_same_book_model(v_manual.model, v_manual.models, vc.model)'),
      ('public.mm_books_for_car(uuid)',
       'lower(btrim(m.model)) = lower(btrim(vc.model))',
       'private.mm_same_book_model(m.model, m.models, vc.model)'),
      ('public.mm_engine_from_book(uuid)',
       'lower(btrim(vc.model)) = lower(btrim(m.model))',
       'private.mm_same_book_model(m.model, m.models, vc.model)'),
      ('public.mm_manual_covers_car(uuid, uuid)',
       'lower(btrim(vc.model)) = lower(btrim(m.model))',
       'private.mm_same_book_model(m.model, m.models, vc.model)')
    ) AS t(fn, old_part, new_part)
  LOOP
    v_def := pg_get_functiondef(v_fn::regprocedure);
    -- Already changed (a re-run): leave it alone. Otherwise the line must be there, or this migration stops.
    IF position(v_new IN v_def) = 0 THEN
      IF position(v_old IN v_def) = 0 THEN
        RAISE EXCEPTION '%: the model comparison is not in the live body', v_fn
          USING HINT = 'The function changed since this migration was written; check it before applying.';
      END IF;
      EXECUTE replace(v_def, v_old, v_new);
    END IF;
  END LOOP;
END;
$do$;
