-- Manuals Step 8 item 1 (4 Dec 2026), before the first Honda book: a maker's own brand word never decides a clash.
--
-- When two books name the same fluid, private.mm_spec_value_core drops the wrapper words before comparing ("Toyota
-- Genuine ... or equivalent"). The list named only Toyota, so "Honda Genuine ATF DW-1" and "Honda ATF DW-1" would read as
-- two different fluids. The Japanese / Korean makers whose books print their own fluid lines are added (lexus,
-- daihatsu, honda, acura, nissan, infiniti, datsun, mazda, suzuki, mitsubishi, subaru, isuzu, hino, hyundai, kia).
-- Measured on live 4 Dec: 0 of 18,456 values read so far hold one of these words, so no Toyota answer changes and no
-- rule-change row is needed; no index uses this function. Same list in manualPlacement.ts (package + edge mirror).

CREATE OR REPLACE FUNCTION private.mm_spec_value_core(p_value text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
BEGIN
  -- Claude R4d-04: PL/pgSQL, not SQL, so Postgres 17 plans it once per session instead of on every call.
  RETURN (
    WITH v AS (
      SELECT lower(regexp_replace(btrim(COALESCE(p_value, '')), '\s+', ' ', 'g')) AS t
    ), g AS (
      SELECT (regexp_match((SELECT t FROM v), '(\d{1,2})\s*w\s*-\s*(\d{2})'))[1] AS a,
             (regexp_match((SELECT t FROM v), '(\d{1,2})\s*w\s*-\s*(\d{2})'))[2] AS b
    )
    SELECT CASE
      WHEN (SELECT t FROM v) = '' THEN ''
      -- a number is its number: 4.6 and 4.60 are one figure
      WHEN (SELECT t FROM v) ~ '^\d+(\.\d+)?$' THEN trim_scale((SELECT t FROM v)::numeric)::text
      -- a viscosity grade is the grade, whatever the brand printed beside it
      WHEN (SELECT a FROM g) IS NOT NULL THEN (SELECT a FROM g) || 'w-' || (SELECT b FROM g)
      -- a fuel is its own words
      WHEN (SELECT t FROM v) ~ '\m(regular|premium|unleaded|leaded|diesel|electric|hybrid|lpg|e85|e100|cng)\M' THEN
        'fuel:' || array_to_string(ARRAY(
          SELECT w FROM unnest(ARRAY['regular', 'premium', 'unleaded', 'leaded', 'diesel', 'electric', 'hybrid', 'lpg', 'e85', 'e100', 'cng']) AS w
          WHERE (SELECT t FROM v) ~ ('\m' || w || '\M')
        ), ' ')
      ELSE btrim(regexp_replace(
        -- G8-2: the wrapper words go ("Toyota Genuine", "Type", "or equivalent"), then "auto" is read as ATF.
        -- Step 8 item 1: a Japanese / Korean maker's own name is a wrapper word too ("Honda Genuine ..."). A plain-word
        -- make (MG, Seat, Smart, MAN) is never added: it could be part of a product's name.
        -- "Toyota Genuine Auto Fluid WS" becomes "atf ws", the same code as "Toyota Genuine ATF WS".
        regexp_replace(
          regexp_replace((SELECT t FROM v), '\m(toyota|lexus|daihatsu|honda|acura|nissan|infiniti|datsun|mazda|suzuki|mitsubishi|subaru|isuzu|hino|hyundai|kia|genuine|castle|motor oil|engine oil|gear oil|oil|fluid|type|or equivalent)\M', ' ', 'g'),
          '\mauto\M', 'atf', 'g'),
        '[^a-z0-9]+', ' ', 'g'))
    END
  );
END;
$function$;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261204194315', 'mm_step8_maker_brand_words') ON CONFLICT (version) DO NOTHING;
