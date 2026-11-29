-- ============================================================================
-- BU-ENG-22 — every book saved with no engine (or missing an engine its own page prints) gets it
-- Live project csfllzzastacofsvcdsc. Owner pastes this whole file into the Supabase SQL editor, once.
-- A DATA FIX: no migration file, no schema_migrations line.
--
-- The root cause was fixed in the app (Dominion now sends the engine whenever the book's engine is settled,
-- one engine or several; the server also settles a one-engine family). These books were already saved while
-- the engine was dropped, so placement treated them as "not answered" and their waiting values ticked no car.
--
-- Read from each book's own 型式 (vehicle specifications) page with pdf.js and the repo's CJK cmaps:
--   * 25 books saved with engine_codes null: 3 C-HR hybrid (ZYX11 · 2ZR-FXE), 6 Probox hybrid (NHP160V ·
--     1NZ-FXE), 2 Probox petrol 2nd gen (NCP160V / NCP165V · 1NZ-FE), 8 Hilux (GUN125 · 2GD-FTV) and 6
--     Succeed (1st gen and 2nd gen · 1NZ-FE).
--   * 13 books already had an engine but their page prints one it lacked: the 2013 Probox's 1NZ-FNE (the CNG
--     van NCP52V) and 12 HiAce books' 2TR-FE (the TRH223B variant).
-- The 4 books left null genuinely print no engine: 3 Hilux navigation (multimedia) books and the Roomy
-- maintenance list. An engine the book does not print is never set.
--
-- Nothing approved moves: no target book has an approved (active) value (guarded below), and this only changes
-- the book's own engine columns. After the paste the owner re-saves the country (JP) on the 10 books listed in
-- the report, through the app, which re-places their waiting values; the SQL itself places nothing.
-- ============================================================================

begin;

create temp table bu_eng_22_target (
  id uuid primary key,
  old_codes text[],
  new_codes text[] not null,
  note text not null,
  -- Does a re-save of the book's country place more waiting values (read-only replay of the live rule)?
  re_save boolean not null,
  -- How many waiting values are predicted to gain a car (read-only replay; the app does the real placement).
  expected_gain integer not null
) on commit drop;

insert into bu_eng_22_target (id, old_codes, new_codes, note, re_save, expected_gain) values
  ('9fb16706-7b88-478e-a3cd-3df5d83b7be5'::uuid, null::text[], array['2ZR-FXE'], 'BU-ENG-22: 型式 ZYX11 · 2ZR-FXE (1.8 L ガソリン) — PDF p. 472, printed p. 470', true, 29),
  ('57529a2b-0d86-4bc6-a111-0c7a9a2d185b'::uuid, null::text[], array['2ZR-FXE'], 'BU-ENG-22: 型式 ZYX11 · 2ZR-FXE (1.8 L ガソリン) — PDF p. 492, printed p. 490', true, 28),
  ('c2a0dfe4-77f5-4e52-8c15-3636debd4aaf'::uuid, null::text[], array['2ZR-FXE'], 'BU-ENG-22: 型式 ZYX11 · 2ZR-FXE (1.8 L ガソリン) — PDF p. 492, printed p. 490', true, 13),
  ('d3b2dac4-463d-45d7-b4e9-6e09e1190fe4'::uuid, null::text[], array['1NZ-FXE'], 'BU-ENG-22: 型式 NHP160V · 1NZ-FXE (1.5 L ガソリン) — PDF p. 339, printed p. 337', true, 24),
  ('134d1331-272d-4165-bedb-e200b8749bc5'::uuid, null::text[], array['1NZ-FXE'], 'BU-ENG-22: 型式 NHP160V · 1NZ-FXE (1.5 L ガソリン) — PDF p. 343, printed p. 341', true, 24),
  ('027c640e-8b9d-4392-9a64-6305e5273444'::uuid, null::text[], array['1NZ-FXE'], 'BU-ENG-22: 型式 NHP160V · 1NZ-FXE (1.5 L ガソリン) — PDF p. 347, printed p. 345', true, 23),
  ('8448d586-cff8-455c-83a0-dc3180ed0311'::uuid, null::text[], array['1NZ-FXE'], 'BU-ENG-22: 型式 NHP160V · 1NZ-FXE (1.5 L ガソリン) — PDF p. 410, printed p. 408', false, 0),
  ('6f016fc1-a6e8-4184-a7f3-f85b29b33017'::uuid, null::text[], array['1NZ-FXE'], 'BU-ENG-22: 型式 NHP160V · 1NZ-FXE (1.5 L ガソリン) — PDF p. 436, printed p. 434', false, 0),
  ('1bea185f-1e42-4874-a35e-6af6be06fa09'::uuid, null::text[], array['1NZ-FXE'], 'BU-ENG-22: 型式 NHP160V · 1NZ-FXE (1.5 L ガソリン) — PDF p. 347, printed p. 345', true, 24),
  ('88375d4d-f72a-4d4d-b715-5ce884c3d2ab'::uuid, null::text[], array['1NZ-FE'], 'BU-ENG-22: 型式 NCP160V · 1NZ-FE (1.5 L ガソリン) / NCP165V 4WD — PDF p. 415, printed p. 413', true, 23),
  ('0681ad29-d95f-4617-953c-a4a45e24bb0d'::uuid, null::text[], array['1NZ-FE'], 'BU-ENG-22: 型式 NCP160V · 1NZ-FE (1.5 L ガソリン) / NCP165V 4WD — PDF p. 391, printed p. 389', true, 23),
  ('35714e3a-964d-4429-9dd1-6e4344c6e642'::uuid, array['1NZ-FE', '2NZ-FE'], array['1NZ-FE', '2NZ-FE', '1NZ-FNE'], 'BU-ENG-22: the 型式 table prints NCP52V · 1NZ-FNE (1.5 L CNG) beside 1NZ-FE / 2NZ-FE — PDF p. 341, printed p. 339', true, 32),
  ('8c461156-d09a-46de-bba7-3840819a423d'::uuid, null::text[], array['2GD-FTV'], 'BU-ENG-22: 型式 GUN125 · 2GD-FTV (2.4 L ディーゼル) — PDF p. 369, printed p. 367', false, 0),
  ('0a303bdc-6ce9-40f3-9b7b-e41e3a5bdae7'::uuid, null::text[], array['2GD-FTV'], 'BU-ENG-22: 型式 GUN125 · 2GD-FTV (2.4 L ディーゼル) — PDF p. 369, printed p. 367', false, 0),
  ('eb39ba5e-920a-4bd7-855f-17eb82233f96'::uuid, null::text[], array['2GD-FTV'], 'BU-ENG-22: 型式 GUN125 · 2GD-FTV (2.4 L ディーゼル) — PDF p. 385, printed p. 383', false, 0),
  ('b6e56835-49f3-4b2e-8c70-3b06c0213c4f'::uuid, null::text[], array['2GD-FTV'], 'BU-ENG-22: 型式 GUN125 · 2GD-FTV (2.4 L ディーゼル) — PDF p. 409, printed p. 407', false, 0),
  ('ca38f66b-424a-44ab-80d6-e30d193b82c1'::uuid, null::text[], array['2GD-FTV'], 'BU-ENG-22: 型式 GUN125 · 2GD-FTV (2.4 L ディーゼル) — PDF p. 420, printed p. 418', false, 0),
  ('b5adb8b5-63af-4556-83ad-175ca242c6ee'::uuid, null::text[], array['2GD-FTV'], 'BU-ENG-22: 型式 GUN125 · 2GD-FTV (2.4 L ディーゼル) — PDF p. 418, printed p. 416', false, 0),
  ('a168bc5b-b933-44ff-a829-5f88f76d9127'::uuid, null::text[], array['2GD-FTV'], 'BU-ENG-22: 型式 GUN125 · 2GD-FTV (2.4 L ディーゼル) — PDF p. 387, printed p. 385', false, 0),
  ('7aff0ce2-f425-42ce-8f4f-d8618ccd4d5a'::uuid, null::text[], array['2GD-FTV'], 'BU-ENG-22: 型式 GUN125 · 2GD-FTV (2.4 L ディーゼル) — PDF p. 387, printed p. 385', false, 0),
  ('c2573c23-7ed0-4aa6-8365-09f772e4e93f'::uuid, null::text[], array['1NZ-FE'], 'BU-ENG-22: 型式 NCP51V / NCP55V / NCP58G / NCP59G · 1NZ-FE (1.5 L ガソリン) — PDF p. 317, printed p. 315', false, 0),
  ('83e05a9a-ef55-46dc-8d2f-a4626dd89dac'::uuid, null::text[], array['1NZ-FE'], 'BU-ENG-22: 型式 NCP51V / NCP55V / NCP58G / NCP59G · 1NZ-FE (1.5 L ガソリン) — PDF p. 333, printed p. 331', false, 0),
  ('34f40395-f809-4fd9-be12-356e7929aa54'::uuid, null::text[], array['1NZ-FE'], 'BU-ENG-22: 型式 NCP51V / NCP55V / NCP58G / NCP59G · 1NZ-FE (1.5 L ガソリン) — PDF p. 325, printed p. 323', false, 0),
  ('d9f04953-623c-4962-967a-ddaa7c1a8d0c'::uuid, null::text[], array['1NZ-FE'], 'BU-ENG-22: 型式 NCP160V · 1NZ-FE (1.5 L ガソリン) / NCP165V 4WD — PDF p. 252, printed p. 250', false, 0),
  ('83a20311-b6ea-4bf0-a445-c7f3a5412aef'::uuid, null::text[], array['1NZ-FE'], 'BU-ENG-22: 型式 NCP160V · 1NZ-FE (1.5 L ガソリン) / NCP165V 4WD — PDF p. 300, printed p. 298', false, 0),
  ('95f5c14b-c768-418d-a46d-9208b67a443a'::uuid, null::text[], array['1NZ-FE'], 'BU-ENG-22: 型式 NCP160V · 1NZ-FE (1.5 L ガソリン) / NCP165V 4WD — PDF p. 314, printed p. 312', false, 0),
  ('93420011-a6a0-48fb-a29b-1a547f45a659'::uuid, array['1KD-FTV', '1TR-FE'], array['1KD-FTV', '1TR-FE', '2TR-FE'], 'BU-ENG-22: 型式 TRH200V 1TR-FE / TRH223B 2TR-FE / KDH201V 1KD-FTV — PDF p. 371, printed p. 369', false, 0),
  ('60f44493-f6ce-4789-8017-8dc958bb3cad'::uuid, array['1KD-FTV', '1TR-FE'], array['1KD-FTV', '1TR-FE', '2TR-FE'], 'BU-ENG-22: 型式 TRH200V 1TR-FE / TRH223B 2TR-FE / KDH201V 1KD-FTV — PDF p. 371, printed p. 369', false, 0),
  ('f9c90ec6-c824-4b40-a81c-8a6203220a80'::uuid, array['1KD-FTV', '1TR-FE'], array['1KD-FTV', '1TR-FE', '2TR-FE'], 'BU-ENG-22: 型式 TRH200V 1TR-FE / TRH223B 2TR-FE / KDH201V 1KD-FTV — PDF p. 393, printed p. 391', false, 0),
  ('c7833ece-91fa-4bf3-b9a9-075be6c918a7'::uuid, array['1KD-FTV', '1TR-FE'], array['1KD-FTV', '1TR-FE', '2TR-FE'], 'BU-ENG-22: 型式 TRH200V 1TR-FE / TRH223B 2TR-FE / KDH201V 1KD-FTV — PDF p. 401, printed p. 399', false, 0),
  ('22826bbc-de93-4a58-a91c-29b545271aca'::uuid, array['1KD-FTV', '1TR-FE'], array['1KD-FTV', '1TR-FE', '2TR-FE'], 'BU-ENG-22: 型式 TRH200V 1TR-FE / TRH223B 2TR-FE / KDH201V 1KD-FTV — PDF p. 409, printed p. 407', false, 0),
  ('b572ccd0-0079-4e76-a5e5-663131f11045'::uuid, array['1KD-FTV', '1TR-FE'], array['1KD-FTV', '1TR-FE', '2TR-FE'], 'BU-ENG-22: 型式 TRH200V 1TR-FE / TRH223B 2TR-FE / KDH201V 1KD-FTV — PDF p. 413, printed p. 411', false, 0),
  ('1c3e2f97-ce16-436b-8c65-2d9ce86a1d2c'::uuid, array['1GD-FTV', '1TR-FE'], array['1GD-FTV', '1TR-FE', '2TR-FE'], 'BU-ENG-22: 型式 TRH200V 1TR-FE / TRH223B 2TR-FE / GDH201V 1GD-FTV — PDF p. 467, printed p. 465', false, 0),
  ('9c06a5da-a95d-4f8b-9b75-17cc9a9490b0'::uuid, array['1GD-FTV', '1TR-FE'], array['1GD-FTV', '1TR-FE', '2TR-FE'], 'BU-ENG-22: 型式 TRH200V 1TR-FE / TRH223B 2TR-FE / GDH201V 1GD-FTV — PDF p. 467, printed p. 465', false, 0),
  ('4739f55d-37ed-452f-8b97-2c9efdc383eb'::uuid, array['1GD-FTV', '1TR-FE'], array['1GD-FTV', '1TR-FE', '2TR-FE'], 'BU-ENG-22: 型式 TRH200V 1TR-FE / TRH223B 2TR-FE / GDH201V 1GD-FTV — PDF p. 521, printed p. 519', false, 0),
  ('118d199d-f989-401e-bfa6-0093fc791f29'::uuid, array['1GD-FTV', '1TR-FE'], array['1GD-FTV', '1TR-FE', '2TR-FE'], 'BU-ENG-22: 型式 TRH200V 1TR-FE / TRH223B 2TR-FE / GDH201V 1GD-FTV — PDF p. 494, printed p. 492', false, 0),
  ('078e767d-2310-4b64-965c-10cb80f1580f'::uuid, array['1GD-FTV', '1TR-FE'], array['1GD-FTV', '1TR-FE', '2TR-FE'], 'BU-ENG-22: 型式 TRH200V 1TR-FE / TRH223B 2TR-FE / GDH201V 1GD-FTV — PDF p. 492, printed p. 490', false, 0),
  ('0f15772d-b31b-40f5-9b6b-4aa126caa709'::uuid, array['1GD-FTV', '1TR-FE'], array['1GD-FTV', '1TR-FE', '2TR-FE'], 'BU-ENG-22: 型式 TRH200V 1TR-FE / TRH223B 2TR-FE / GDH201V 1GD-FTV — PDF p. 494, printed p. 492', false, 0);

do $$
declare
  v_n integer;
  v_updated integer;
  v_drafts_before bigint;
  v_drafts_after bigint;
  v_active_before bigint;
  v_active_library_before bigint;
  v_active_after bigint;
begin
  -- First run: exactly the 38 books below, each still holding the engine it had when this was written.
  select count(*) into v_n from bu_eng_22_target;
  if v_n <> 38 then
    raise exception 'Expected 38 books to set, found %. Nothing changed.', v_n;
  end if;
  select count(*) into v_n
  from bu_eng_22_target t
  join public.maintenance_manual m on m.id = t.id
  where m.engine_codes is not distinct from t.old_codes and m.engine_note is null;
  if v_n <> 38 then
    raise exception 'Only % of the 38 books still match the engine/note this paste expects - it looks already applied. Nothing changed.', v_n;
  end if;

  -- No engine answer is invented: every target book exists and the 4 left-null books are exactly the ones whose
  -- book prints no engine.
  select count(*) into v_n
  from public.maintenance_manual
  where engine_codes is null
    and id not in (select id from bu_eng_22_target)
    and id not in (
      '37ffe2a8-506f-4a42-b653-17b83cb7996b', -- Hilux navigation 2021
      '2a1ba150-d15e-4f65-bfd5-850fb7b12cfc', -- Hilux navigation 2022
      'c78061ff-033c-4947-949e-4166c2c51952', -- Hilux navigation 2023
      '155b08f1-d9f7-43b1-98b5-8df29d2dcd31'  -- Roomy maintenance list (5 pages, no specifications page)
    );
  if v_n <> 0 then
    raise exception '% other book(s) still have no engine code; this paste only covers the books it lists. Nothing changed.', v_n;
  end if;

  -- Nothing approved may move: none of these books has an approved value, and the paste does not touch any value.
  select count(*) into v_active_before
  from public.maintenance_manual_spec_row s
  where s.manual_id in (select id from bu_eng_22_target) and s.status = 'active';
  if v_active_before <> 0 then
    raise exception '% approved value(s) sit on these books; check them before setting an engine. Nothing changed.', v_active_before;
  end if;
  select count(*) into v_drafts_before from public.maintenance_manual_spec_row where status = 'draft';
  if v_drafts_before < 1500 then
    raise exception 'Expected about 2022 waiting values in the library, found %. Nothing changed.', v_drafts_before;
  end if;
  select count(*) into v_active_library_before from public.maintenance_manual_spec_row where status = 'active';

  -- The log: the whole old row and the new engine columns, one row per book.
  insert into public.dominion_audit_log (actor, action, table_name, row_id, before, after)
  select '8cfa606a-f6ea-4ccb-a2b2-1d2cc323a823'::uuid,
         'bu_eng_22_engine_set',
         'maintenance_manual',
         m.id::text,
         to_jsonb(m),
         to_jsonb(m) || jsonb_build_object(
           'engine_codes', to_jsonb(t.new_codes),
           'engine_note', t.note,
           'reason', 'BU-ENG-22: the engine printed on the book''s own 型式 page; it was saved with no engine (or one its page prints was missing)')
  from public.maintenance_manual m
  join bu_eng_22_target t on t.id = m.id;

  update public.maintenance_manual m
  set engine_codes = t.new_codes,
      engine_note = t.note,
      updated_at = now()
  from bu_eng_22_target t
  where m.id = t.id
    and m.engine_codes is not distinct from t.old_codes
    and m.engine_note is null;
  get diagnostics v_updated = row_count;
  if v_updated <> 38 then
    raise exception 'Expected to set 38 books, updated %. Rolling back.', v_updated;
  end if;

  select count(*) into v_drafts_after from public.maintenance_manual_spec_row where status = 'draft';
  if v_drafts_after <> v_drafts_before then
    raise exception 'A waiting value changed during the paste (% -> %). Rolling back.', v_drafts_before, v_drafts_after;
  end if;
  select count(*) into v_active_after from public.maintenance_manual_spec_row where status = 'active';
  if v_active_after <> v_active_library_before then
    raise exception 'An approved value moved during the paste (% -> %). Rolling back.', v_active_library_before, v_active_after;
  end if;
end $$;

-- Report 1: every book changed, old and new engines, and the waiting values its re-save will place.
select m.title,
       (select string_agg(e, ' + ' order by e) from unnest(t.old_codes) e) as engine_before,
       (select string_agg(e, ' + ' order by e) from unnest(t.new_codes) e) as engine_after,
       (select count(*) from public.maintenance_manual_spec_row s
         where s.manual_id = m.id and s.status = 'draft') as waiting_values,
       (select count(*) from public.maintenance_manual_spec_row s
         where s.manual_id = m.id and s.status = 'draft' and coalesce(cardinality(s.version_ids), 0) = 0) as waiting_on_no_car,
       case when t.re_save then 'YES - re-save its country (JP) in the app' else 'no waiting value moves' end as re_save,
       t.expected_gain as waiting_values_expected_to_gain_a_car
from public.maintenance_manual m
join bu_eng_22_target t on t.id = m.id
order by t.re_save desc, m.make, m.model, m.year_from nulls last, m.id;

-- Report 2: the books left "not answered" on purpose (their book prints no engine).
select m.title,
       case
         when m.id = '155b08f1-d9f7-43b1-98b5-8df29d2dcd31' then 'maintenance list: 5 pages, no 型式 / specifications page'
         else 'navigation (multimedia) book: no 型式 / specifications page'
       end as why_left_null
from public.maintenance_manual m
where m.engine_codes is null
order by m.title, m.id;

-- Report 3: the arithmetic the owner reads.
select (select count(*) from bu_eng_22_target) as books_set,
       (select count(*) from public.maintenance_manual where engine_codes is null) as books_left_null,
       (select count(*) from public.maintenance_manual_spec_row where status = 'active') as approved_values_unchanged,
       (select count(*) from public.maintenance_manual_spec_row where status = 'draft') as waiting_values_unchanged,
       (select count(*) from public.dominion_audit_log
         where action = 'bu_eng_22_engine_set' and at >= now() - interval '5 minutes') as audit_rows;

commit;
