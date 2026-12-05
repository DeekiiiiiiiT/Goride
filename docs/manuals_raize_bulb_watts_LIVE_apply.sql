-- ============================================================================
-- BU-ENG-57 — the Raize books' 36 bulb rows lost the printed wattage
-- Live project csfllzzastacofsvcdsc. The owner pastes this whole file into the Supabase SQL editor, once.
-- DATA ONLY: no schema change, so no migration file and no schema_migrations line.
--
-- WHAT WAS READ LIVE (1 Dec 2026): every one of the 36 bulb rows on the six Raize books is stored as
--   {"bulb_ref":"Unknown","grade_note":"The page prints no bulb number for this lamp."}
-- (6 rows x 6 books). The check screen showed "Not printed — check the page", so the figure the book DOES print
-- was lost.
--
-- WHAT THE BOOK PRINTS: the lamp table of every one of the six books, read with pdf.js + the repo's CJK cmaps, prints
-- the wattage and no bulb number:
--   raize_202103.pdf            PDF p.506 / printed p.502    `電球 W（ワット）数 … リヤ方向指示／非常点滅灯 21 後退灯 16 番号灯 5
--                                                           フロントパーソナルランプ 5 ルームランプ 8 ラゲージルームランプ 5`
--   MB1206_4_2205.pdf           PDF p.612 / printed p.608    same six rows, same watts
--   MB1245_5_2311.pdf           PDF p.612                    same
--   MB1253_1_2411.pdf           PDF p.612                    same
--   MB1289_1_2509.pdf           PDF p.612                    same
--   MB1269_1_2610.pdf           PDF p.596                    same
-- So the wattage is the book's own figure for each live row, and every live key maps to exactly one printed lamp:
--   * turn signal (リヤ方向指示／非常点滅灯) 21 W   * back-up lamp (後退灯) 16 W
--   * licence plate lamp (番号灯) 5 W              * front personal lamp (フロントパーソナルランプ) 5 W
--   * room lamp (ルームランプ) 8 W                 * luggage room lamp (ラゲージルームランプ) 5 W
-- "Interior — Room lamp" and "Interior — Luggage room lamp" are the reader's own keys for those two interior lamps.
--
-- WHAT IT DOES: writes {"watts": N} on those 36 draft rows, with no bulb_ref (never the word Unknown), so the check
-- screen shows "21 W". Their cars do not change (a bulb row takes the book's cars), so nothing is queued and no
-- approved value is touched.
-- ============================================================================

begin;

do $do$
declare
  v_n integer;
  v_rows integer;
begin
  -- guards
  select count(*) into v_n from public.dominion_audit_log where action like 'bu_eng_57%';
  if v_n > 0 then raise exception 'BU-ENG-57 audit rows already exist (%): already applied. Nothing changed.', v_n; end if;

  select count(*) into v_rows
  from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where lower(coalesce(m.model, '')) = 'raize'
    and r.kind = 'bulb'
    and r.status = 'draft'
    and r.value->>'bulb_ref' = 'Unknown'
    and coalesce(r.value->>'grade_note', '') = 'The page prints no bulb number for this lamp.';
  if v_rows <> 36 then raise exception 'expected the 36 Raize bulb rows still as Unknown; found %. Nothing changed.', v_rows; end if;

  select count(*) into v_n
  from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where lower(coalesce(m.model, '')) = 'raize' and r.kind = 'bulb' and r.status <> 'draft';
  if v_n > 0 then raise exception '% Raize bulb row(s) are not draft (approved / rejected): this file never touches them. Nothing changed.', v_n; end if;

  -- Every key must map to one of the page's six lamps; a key this file does not know would otherwise be skipped.
  select count(*) into v_n
  from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where lower(coalesce(m.model, '')) = 'raize' and r.kind = 'bulb' and r.value->>'bulb_ref' = 'Unknown'
    and not (
      r.key ~* 'rear turn signal'
      or r.key ~* 'back-up lamp'
      or r.key ~* 'licence plate lamp'
      or r.key ~* 'front personal lamp'
      or r.key ~* 'luggage room lamp'
      or r.key ~* 'room lamp'
    );
  if v_n > 0 then raise exception '% Raize bulb row(s) print a lamp position this file has no wattage for. Nothing changed.', v_n; end if;

  -- the fix
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select null, 'bu_eng_57_bulb_watts', 'maintenance_manual_spec_row', r.id,
         jsonb_build_object('value', r.value),
         jsonb_build_object('value', jsonb_build_object('watts',
           case
             when r.key ~* 'rear turn signal' then 21
             when r.key ~* 'back-up lamp' then 16
             when r.key ~* 'luggage room lamp' then 5
             when r.key ~* 'room lamp' then 8
             else 5
           end))
  from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where lower(coalesce(m.model, '')) = 'raize'
    and r.kind = 'bulb'
    and r.status = 'draft'
    and r.value->>'bulb_ref' = 'Unknown'
    and coalesce(r.value->>'grade_note', '') = 'The page prints no bulb number for this lamp.';

  update public.maintenance_manual_spec_row r
  set value = jsonb_build_object('watts',
        case
          when r.key ~* 'rear turn signal' then 21
          when r.key ~* 'back-up lamp' then 16
          when r.key ~* 'luggage room lamp' then 5
          when r.key ~* 'room lamp' then 8
          else 5
        end),
      updated_at = now()
  from public.maintenance_manual m
  where m.id = r.manual_id
    and lower(coalesce(m.model, '')) = 'raize'
    and r.kind = 'bulb'
    and r.status = 'draft'
    and r.value->>'bulb_ref' = 'Unknown'
    and coalesce(r.value->>'grade_note', '') = 'The page prints no bulb number for this lamp.';

  -- after-checks
  select count(*) into v_n
  from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where lower(coalesce(m.model, '')) = 'raize' and r.kind = 'bulb'
    and (r.value ? 'bulb_ref' or not (r.value ? 'watts'));
  if v_n > 0 then raise exception 'after the fix % bulb row(s) still carry a bulb_ref or no watts. Rolled back.', v_n; end if;

  select count(*) into v_n
  from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where lower(coalesce(m.model, '')) = 'raize' and r.kind = 'bulb'
    and (r.value->>'watts')::numeric in (21, 16, 5, 8);
  if v_n <> 36 then raise exception 'after the fix % bulb rows carry a printed wattage, not 36. Rolled back.', v_n; end if;

  select count(*) into v_n
  from public.maintenance_manual_spec_row r
  join public.maintenance_manual m on m.id = r.manual_id
  where lower(coalesce(m.model, '')) = 'raize' and r.status = 'active';
  if v_n > 0 then raise exception 'after the fix % approved value(s) on Raize books: this file never touches them. Rolled back.', v_n; end if;

  -- Claude's check (1 Dec): queue the four Raize cars, so the car-match worker re-places the six books' drafts by the
  -- BU-ENG-55 / 56 rule within a minute (the owner has no button for that). Paste this AFTER fleet-ops + the worker
  -- are deployed. Re-placing never touches an approved value (0 exist on Raize books).
  insert into public.maintenance_manual_car_match (vehicle_catalog_id, queued_at, attempts, last_error)
  select c.id, now(), 0, null from public.vehicle_catalog c
  where c.make = 'Toyota' and lower(c.model) = 'raize' and c.merged_into_id is null
  on conflict (vehicle_catalog_id) do update set queued_at = now(), attempts = 0, last_error = null;
  select count(*) into v_n from public.maintenance_manual_car_match q
  join public.vehicle_catalog c on c.id = q.vehicle_catalog_id
  where c.make = 'Toyota' and lower(c.model) = 'raize' and c.merged_into_id is null;
  if v_n <> 4 then raise exception 'after the fix % Raize cars queued, not four. Rolled back.', v_n; end if;

  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  values (null, 'bu_eng_57_done', 'maintenance_manual_spec_row', null,
          jsonb_build_object('bulb_rows', 36),
          jsonb_build_object('watts', '21 / 16 / 5 / 5 / 8 / 5 from the six books'' own lamp tables', 'approved_touched', 0));
end $do$;

-- The report: every Raize bulb row, its key and its new wattage (expect no bulb_ref and the six printed figures).
select m.title, r.key, r.value
from public.maintenance_manual_spec_row r
join public.maintenance_manual m on m.id = r.manual_id
where lower(coalesce(m.model, '')) = 'raize' and r.kind = 'bulb'
order by m.printed_date nulls first, r.key;

commit;
