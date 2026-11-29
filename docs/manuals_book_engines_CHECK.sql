-- ============================================================================
-- BU-ENG-22 — check the book engines (read-only; run before and again after the paste)
-- Live project csfllzzastacofsvcdsc. Nothing here writes.
--
-- Before the paste: query 1 lists the 38 books still waiting for their engine.
-- After the paste: query 1 returns 0 rows, query 2 shows 38 set and 4 left null, and query 5 shows the books
-- whose country still needs re-saving (waiting values tick no car until then).
-- ============================================================================

-- 1. The 38 books whose engine is not what BU-ENG-22 sets (0 rows after the paste).
with expected(id, codes) as (
  values
    ('9fb16706-7b88-478e-a3cd-3df5d83b7be5'::uuid, array['2ZR-FXE']),
    ('57529a2b-0d86-4bc6-a111-0c7a9a2d185b'::uuid, array['2ZR-FXE']),
    ('c2a0dfe4-77f5-4e52-8c15-3636debd4aaf'::uuid, array['2ZR-FXE']),
    ('d3b2dac4-463d-45d7-b4e9-6e09e1190fe4'::uuid, array['1NZ-FXE']),
    ('134d1331-272d-4165-bedb-e200b8749bc5'::uuid, array['1NZ-FXE']),
    ('027c640e-8b9d-4392-9a64-6305e5273444'::uuid, array['1NZ-FXE']),
    ('8448d586-cff8-455c-83a0-dc3180ed0311'::uuid, array['1NZ-FXE']),
    ('6f016fc1-a6e8-4184-a7f3-f85b29b33017'::uuid, array['1NZ-FXE']),
    ('1bea185f-1e42-4874-a35e-6af6be06fa09'::uuid, array['1NZ-FXE']),
    ('88375d4d-f72a-4d4d-b715-5ce884c3d2ab'::uuid, array['1NZ-FE']),
    ('0681ad29-d95f-4617-953c-a4a45e24bb0d'::uuid, array['1NZ-FE']),
    ('35714e3a-964d-4429-9dd1-6e4344c6e642'::uuid, array['1NZ-FE', '2NZ-FE', '1NZ-FNE']),
    ('8c461156-d09a-46de-bba7-3840819a423d'::uuid, array['2GD-FTV']),
    ('0a303bdc-6ce9-40f3-9b7b-e41e3a5bdae7'::uuid, array['2GD-FTV']),
    ('eb39ba5e-920a-4bd7-855f-17eb82233f96'::uuid, array['2GD-FTV']),
    ('b6e56835-49f3-4b2e-8c70-3b06c0213c4f'::uuid, array['2GD-FTV']),
    ('ca38f66b-424a-44ab-80d6-e30d193b82c1'::uuid, array['2GD-FTV']),
    ('b5adb8b5-63af-4556-83ad-175ca242c6ee'::uuid, array['2GD-FTV']),
    ('a168bc5b-b933-44ff-a829-5f88f76d9127'::uuid, array['2GD-FTV']),
    ('7aff0ce2-f425-42ce-8f4f-d8618ccd4d5a'::uuid, array['2GD-FTV']),
    ('c2573c23-7ed0-4aa6-8365-09f772e4e93f'::uuid, array['1NZ-FE']),
    ('83e05a9a-ef55-46dc-8d2f-a4626dd89dac'::uuid, array['1NZ-FE']),
    ('34f40395-f809-4fd9-be12-356e7929aa54'::uuid, array['1NZ-FE']),
    ('d9f04953-623c-4962-967a-ddaa7c1a8d0c'::uuid, array['1NZ-FE']),
    ('83a20311-b6ea-4bf0-a445-c7f3a5412aef'::uuid, array['1NZ-FE']),
    ('95f5c14b-c768-418d-a46d-9208b67a443a'::uuid, array['1NZ-FE']),
    ('93420011-a6a0-48fb-a29b-1a547f45a659'::uuid, array['1KD-FTV', '1TR-FE', '2TR-FE']),
    ('60f44493-f6ce-4789-8017-8dc958bb3cad'::uuid, array['1KD-FTV', '1TR-FE', '2TR-FE']),
    ('f9c90ec6-c824-4b40-a81c-8a6203220a80'::uuid, array['1KD-FTV', '1TR-FE', '2TR-FE']),
    ('c7833ece-91fa-4bf3-b9a9-075be6c918a7'::uuid, array['1KD-FTV', '1TR-FE', '2TR-FE']),
    ('22826bbc-de93-4a58-a91c-29b545271aca'::uuid, array['1KD-FTV', '1TR-FE', '2TR-FE']),
    ('b572ccd0-0079-4e76-a5e5-663131f11045'::uuid, array['1KD-FTV', '1TR-FE', '2TR-FE']),
    ('1c3e2f97-ce16-436b-8c65-2d9ce86a1d2c'::uuid, array['1GD-FTV', '1TR-FE', '2TR-FE']),
    ('9c06a5da-a95d-4f8b-9b75-17cc9a9490b0'::uuid, array['1GD-FTV', '1TR-FE', '2TR-FE']),
    ('4739f55d-37ed-452f-8b97-2c9efdc383eb'::uuid, array['1GD-FTV', '1TR-FE', '2TR-FE']),
    ('118d199d-f989-401e-bfa6-0093fc791f29'::uuid, array['1GD-FTV', '1TR-FE', '2TR-FE']),
    ('078e767d-2310-4b64-965c-10cb80f1580f'::uuid, array['1GD-FTV', '1TR-FE', '2TR-FE']),
    ('0f15772d-b31b-40f5-9b6b-4aa126caa709'::uuid, array['1GD-FTV', '1TR-FE', '2TR-FE'])
)
select m.id, m.title, m.engine_codes as now, e.codes as expected
from expected e
join public.maintenance_manual m on m.id = e.id
where m.engine_codes is distinct from e.codes or m.engine_note is null
order by m.title, m.id;

-- 2. The arithmetic: 38 set with the BU-ENG-22 note, 4 left "not answered" because their book prints no engine.
select count(*) filter (where engine_note like 'BU-ENG-22:%') as books_set,
       count(*) filter (where engine_codes is null) as books_left_null,
       (select count(*) from public.maintenance_manual) as books_total
from public.maintenance_manual;

-- 3. Every engine code on a book is an engine of a catalogue car of that book's make and model (0 rows = no typo).
select m.id, m.title, e.code as engine_not_in_the_catalogue
from public.maintenance_manual m
cross join lateral unnest(coalesce(m.engine_codes, '{}'::text[])) e(code)
where not exists (
  select 1 from public.vehicle_catalog c
  where lower(c.make) = lower(m.make) and lower(c.model) = lower(m.model)
    and upper(c.engine_code) = upper(e.code)
)
order by m.title, e.code;

-- 4. The 4 books left null, and why.
select m.title, m.page_count, m.engine_note
from public.maintenance_manual m
where m.engine_codes is null
order by m.title, m.id;

-- 5. Waiting values per changed book, before and after the country re-save.
--    Before: waiting_on_no_car > 0 for the 10 re-save books. After: those values tick their car.
select m.title,
       m.engine_codes,
       count(s.id) filter (where s.status = 'draft') as waiting_values,
       count(s.id) filter (where s.status = 'draft' and coalesce(cardinality(s.version_ids), 0) = 0) as waiting_on_no_car,
       count(s.id) filter (where s.status = 'draft' and cardinality(s.version_ids) > 0) as waiting_on_a_car,
       count(s.id) filter (where s.status = 'active') as approved_values
from public.maintenance_manual m
left join public.maintenance_manual_spec_row s on s.manual_id = m.id
where m.engine_note like 'BU-ENG-22:%' or m.engine_codes is null
group by m.id, m.title, m.engine_codes
order by waiting_on_no_car desc, m.title;

-- 6. Library totals: approved values must not move (207 before the paste), waiting values must stay the same.
select count(*) filter (where status = 'active') as approved_values,
       count(*) filter (where status = 'draft') as waiting_values,
       count(*) filter (where status = 'rejected') as set_aside_values
from public.maintenance_manual_spec_row;

-- 7. The 2013 Probox's CNG value (the one BU-ENG-21 left waiting) after the engine is set and the book re-saved.
select s.applies_to, s.version_ids, left(coalesce(s.draft_note, ''), 220) as note
from public.maintenance_manual_spec_row s
join public.maintenance_manual m on m.id = s.manual_id
where m.id = '35714e3a-964d-4429-9dd1-6e4344c6e642'
  and s.status = 'draft'
  and coalesce(s.applies_to, '') ~* '(cng|圧縮天然ガス|ＣＮＧ|1NZ-FNE)'
order by s.applies_to, s.key;

-- 8. The three C-HR hybrid books: their waiting values, and how many tick the ZYX11 car.
select m.title,
       count(*) filter (where s.status = 'draft') as waiting_values,
       count(*) filter (where s.status = 'draft' and 'fe21ed11-e254-42ed-b19b-a2cc2807b9b9'::uuid = any(coalesce(s.version_ids, '{}'::uuid[]))) as on_zyx11
from public.maintenance_manual m
join public.maintenance_manual_spec_row s on s.manual_id = m.id
where m.id in (
  '9fb16706-7b88-478e-a3cd-3df5d83b7be5',
  '57529a2b-0d86-4bc6-a111-0c7a9a2d185b',
  'c2a0dfe4-77f5-4e52-8c15-3636debd4aaf'
)
group by m.id, m.title
order by m.title;

-- 9. The 12 HiAce books now list 2TR-FE; the 2013 Probox lists 1NZ-FNE (both printed on their 型式 page).
select title, engine_codes
from public.maintenance_manual
where engine_note like 'BU-ENG-22:%'
  and (engine_codes @> array['2TR-FE'] or engine_codes @> array['1NZ-FNE'])
order by title;
