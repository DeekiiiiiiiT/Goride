-- ============================================================================
-- BU-ENG-59 — one lamp, one key across editions
-- Live project csfllzzastacofsvcdsc. The owner pastes this whole file into the Supabase SQL editor, once,
-- AFTER the maintenance-manual-worker deploy that carries the new bulb rule.
-- DATA ONLY: no schema change, so no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (1 Dec 2026 ~22:45 UTC): the reader wrote some books' inside lamps under the table's group word
-- ("Interior — Room lamp", "Interior — Luggage room lamp") and other editions' as the lamp itself ("Room lamp"), so
-- the same printed lamp was two keys in the library and two rows on the check screen (the Raize 2022 book vs the
-- 2021 / 2026 books). 617 bulb rows have a group-word key with a lamp remark: 595 draft (212 books), 18 approved,
-- 4 rejected. 0 of them would clash with a row the book already has.
--
-- WHAT IT DOES: the 595 DRAFT rows take the lamp itself as their key ("Interior — Room lamp" -> "Room lamp"), exactly
-- as the new reader rule names them. Same rule as `bulbGroupWord` + `bulbLampName` in
-- supabase/functions/_fleet-server/maintenance_manual_specs_prompt.ts: the key's first part is only a group word
-- (Interior / Exterior / 車内 / 車外 …), the rest names a lamp (lamp / light / illumination / ランプ / 灯), and the rest is
-- not a version remark (vehicle, equipped, diesel, LPG, except, without, with, if equipped …; words in brackets are
-- the lamp's own note). "Interior — Diesel, fluorescent" and "Interior — Except LED type" are left as they are.
-- Approved and rejected rows are never touched (an approved bulb is already on its car's bulb list under its name).
-- Values, cars and statuses do not change, so nothing is queued.
-- ============================================================================

begin;

create temporary table bu_eng_59_rows on commit drop as
with c as (
  select r.id, r.manual_id, r.key, r.applies_to, r.value, r.status,
         split_part(r.key, ' — ', 1) as grp,
         substr(r.key, length(split_part(r.key, ' — ', 1)) + 4) as lamp
  from public.maintenance_manual_spec_row r
  where r.kind = 'bulb' and r.key like '% — %'
)
select * from c
where grp ~* '^(vehicle\s+)?(interior|exterior|inside|outside|cabin|車内|車外)(\s+(lamps?|lights?|bulbs?))?$'
  and lamp ~* 'lamp|light|illumination|ランプ|灯'
  and regexp_replace(lamp, '[（(][^）)]*[）)]', ' ', 'g')
      !~* 'vehicle|equipped|diesel|lpg|petrol|gasoline|hybrid|grade|model|\mexcept\M|\mwithout\M|\mwith\M|if equipped|車$';

do $do$
declare
  v_n integer;
begin
  -- guards
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_59%';
  if v_n > 0 then raise exception 'BU-ENG-59 audit rows already exist (%): already applied. Nothing changed.', v_n; end if;

  select count(*) into v_n from bu_eng_59_rows where status = 'draft';
  if v_n = 0 then raise exception 'no draft bulb row has a group-word key with a lamp remark: nothing to do. Nothing changed.'; end if;

  -- The new key must not collide with a row the book already has (one value per book, kind, key, remark, value).
  select count(*) into v_n
  from bu_eng_59_rows m
  where m.status = 'draft'
    and exists (
      select 1 from public.maintenance_manual_spec_row o
      where o.manual_id = m.manual_id and o.kind = 'bulb' and o.key = m.lamp
        and coalesce(o.applies_to, '') = coalesce(m.applies_to, '') and o.value = m.value
    );
  if v_n > 0 then raise exception '% draft row(s) would collide with a row the book already has. Nothing changed.', v_n; end if;

  select count(*) into v_n
  from (select manual_id, lamp, coalesce(applies_to, ''), value from bu_eng_59_rows where status = 'draft' group by 1, 2, 3, 4 having count(*) > 1) x;
  if v_n > 0 then raise exception '% pair(s) of draft rows would become one key in the same book. Nothing changed.', v_n; end if;

  -- the fix
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_59_bulb_key', 'maintenance_manual_spec_row', m.id,
         jsonb_build_object('key', m.key), jsonb_build_object('key', m.lamp)
  from bu_eng_59_rows m where m.status = 'draft';

  update public.maintenance_manual_spec_row r
  set key = m.lamp, updated_at = now()
  from bu_eng_59_rows m
  where r.id = m.id and m.status = 'draft' and r.status = 'draft';
end $do$;

-- what changed
select
  (select count(*) from public.dominion_audit_log where action = 'bu_eng_59_bulb_key') as keys_renamed,
  (select count(*) from bu_eng_59_rows where status <> 'draft') as approved_or_rejected_left_alone,
  (select count(*) from public.maintenance_manual_spec_row where kind = 'bulb' and status = 'draft' and key like 'Interior — %') as interior_draft_keys_left;

commit;
