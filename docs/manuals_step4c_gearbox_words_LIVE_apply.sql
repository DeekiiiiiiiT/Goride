-- Step 4c fix R4c-06 (3 Dec 2026): paste AFTER manuals_step4c_conditions_LIVE_apply.sql, then paste
-- supabase/tests/mm_step4c_CHECK.sql again.
--
-- What it fixes: the printed-words mapping read a drive word ("FF") before a gearbox word, and on a non-gearbox
-- figure it took a bare "automatic" / "manual" for nothing. The shared code (packages/vehicle-catalog-core
-- specCondition.ts) reads the gearbox word first and the same words on every key. Now the SQL does too, so
-- "1.5L gasoline FF automatic" on a tyre is the automatic's figure. All 106 shared spellings were checked on live.
-- No new version: the committed migration 20261203201219 already holds this body.

begin;

CREATE OR REPLACE FUNCTION private.mm_spec_condition_for(p_kind text, p_key text, p_applies_to text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
BEGIN
  -- Claude R4c-01: PL/pgSQL, not SQL: it is called from inside other functions once per value and car, and a nested
  -- SQL function is planned again on every call on Postgres 17 (R4b-02). PL/pgSQL keeps its plan for the session.
  RETURN (
    WITH t AS (
      SELECT ' ' || btrim(regexp_replace(
               translate(lower(COALESCE(p_applies_to, '')),
                         '—–‐‑−-_(),/+&.:;''’"“”（）[]{}',
                         repeat(' ', 40)),
               '\s+', ' ', 'g')) || ' ' AS p
    ),
    hit AS (
      -- The same order as CONDITION_WORD_RULES: the first rule that appears in the remark wins.
      SELECT 1 AS pri,
             regexp_instr(p, '\m(cold ?climate|cold ?region|cold ?area|cold ?weather|cold ?spec)( specification)?( vehicles?)?\M|寒冷地(仕様|対策)|コールド(ディストリクト|エリア)(仕様)?') AS pos,
             'cold_climate'::text AS code FROM t
      UNION ALL SELECT 2, regexp_instr(p, '\mrear (heater|a c|air conditioner|air conditioning|auto air conditioner|auto air conditioning|automatic air conditioner|automatic air conditioning|cooler)\M|\mrear heater\M|リアヒーター|後席エアコン|リアエアコン|リアオートエアコン'), 'rear_heater' FROM t
      UNION ALL SELECT 3, regexp_instr(p, '\mrear (window )?wiper\M|リヤワイパー|リアワイパー|後方ワイパー'), 'rear_wiper' FROM t
      UNION ALL SELECT 4, regexp_instr(p, '\mdifferential lock\M|\mdiff lock\M|デフロック|差動(装置)?ロック'), 'diff_lock' FROM t
      UNION ALL SELECT 5, regexp_instr(p, '\mlsd\M|limited slip differential|torque ?sensing lsd'), 'lsd' FROM t
      UNION ALL SELECT 6, regexp_instr(p, '\mfull ?load(ed)?\M|\mfully loaded\M|\mladen\M'), 'full_load' FROM t
      -- Claude R4c-06: the same words as CONDITION_WORD_RULES on every key, and a gearbox word before a drive word
      -- ("1.5L gasoline FF automatic" is the automatic's figure). A bare "automatic" on a coolant key is still safe:
      -- "rear automatic air conditioning" is caught first by rear_heater.
      UNION ALL SELECT 7, regexp_instr(p, '\ma t\M|\mautomatic\M|\mcvt\M|\me cvt\M|\mmultidrive\M|\d+ ?speed automatic\M|オートマチック|CVT'), 'gearbox_automatic' FROM t
      UNION ALL SELECT 8, regexp_instr(p, '\mm t\M|\mmanual\M|\d+ ?speed manual\M|\mmt\M|マニュアル|MT'), 'gearbox_manual' FROM t
      UNION ALL SELECT 9, regexp_instr(p, '\m4wd\M|\mawd\M|\m4x4\M|four ?wheel drive|四駆|四輪駆動'), 'drive_4wd' FROM t
      UNION ALL SELECT 10, regexp_instr(p, '\m2wd\M|\mfwd\M|\mff\M|\mf f\M|\mfr\M|\mrwd\M|front ?wheel drive|rear ?wheel drive|二駆|前輪駆動|後輪駆動'), 'drive_2wd' FROM t
      UNION ALL SELECT 11, regexp_instr(p, '\mturbo(charged|charger|charge)?\M|ターボ'), 'turbo' FROM t
      UNION ALL SELECT 12, regexp_instr(p, '\mdiesel\M|ディーゼル|軽油'), 'fuel_diesel' FROM t
      UNION ALL SELECT 13, regexp_instr(p, '\mgasoline\M|\mpetrol\M|\munleaded\M|ガソリン'), 'fuel_gasoline' FROM t
    ),
    first AS (
      SELECT h.code, h.pos, (SELECT t.p FROM t) AS p
      FROM hit h
      WHERE h.pos > 0
      ORDER BY h.pri
      LIMIT 1
    )
    SELECT CASE
      -- "without / except X": the same base figure, and the words are recorded as such. The negation counts only when
      -- it stands next to the word (at most three words between, and never across a comma — the commas are spaces here,
      -- so the words are counted instead).
      WHEN NOT private.mm_condition_qualifies(first.code, p_kind, p_key) THEN '?' || first.code
      WHEN substr(first.p, greatest(1, first.pos - 30), greatest(0, least(30, first.pos - 1)))
           OPERATOR(pg_catalog.~) '\m(except|without|no|not|non)\M( [a-z0-9]+){0,3} $' THEN '!' || first.code
      ELSE first.code
    END
    FROM first
  );
END;
$function$;

INSERT INTO public.mm_decide_rule_change (note)
VALUES ('Step 4c fix: a gearbox word is read before a drive word, on every key (R4c-06)');

NOTIFY pgrst, 'reload schema';

select
  private.mm_spec_condition_for('tyre', 'rear', '1.5L gasoline FF automatic, 100 kg or more load (or 4 or more passengers)') as should_be_gearbox_automatic,
  private.mm_spec_condition_for('fluid', 'coolant_capacity_l', 'With rear automatic air conditioning') as should_be_rear_heater,
  private.mm_spec_condition_for('fuel', 'fuel_tank_capacity', 'F/F') as should_be_drive_2wd;

commit;
