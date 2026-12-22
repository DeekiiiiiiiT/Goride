-- LOCAL TEST COPY ONLY. Dominion Fuel S5 (Refineries, Gas-card programs): fake "TC S5" rows, run again to reset.
-- Never run on production.

-- Fake cards the Fleet checks (G7, G8) add.
delete from fleet.fuel_cards where legacy_kv_id like 'tc-s5-card-%' or payload_json->>'id' like 'tc-s5-card-%';
delete from public.kv_store_37f42386 where key like 'fuel_card:tc-s5-card-%';

-- Gas-card programs: the seeded one (in use) stays; add one paused and one nobody uses.
delete from places.gas_card_program where id in ('tc-s5-paused', 'tc-s5-unused') or code = '00009933';
delete from places.gas_card_program_change where program_id in ('tc-s5-paused', 'tc-s5-unused');
update places.gas_card_program
   set display_name = 'DIGITAL GOODYS', card_fee_to_fleet = null, status = 'active', code = '00002920', mode = 'roam_managed'
 where id = 'tc-jaa-roam';
insert into places.gas_card_program (id, code, display_name, mode, organization_id, card_fee_to_fleet, status, created_at, updated_at) values
  ('tc-s5-paused', '00007711', 'TC S5 Paused Card', 'roam_managed', null, 1500, 'paused', '2026-11-05T12:00:00Z', '2026-11-05T12:00:00Z'),
  ('tc-s5-unused', '00008822', 'TC S5 Spare Card', 'roam_managed', null, null, 'active', '2026-11-06T12:00:00Z', '2026-11-06T12:00:00Z');

-- Refinery sync runs, so Sync health has something to show.
delete from fuel.refinery_sync_run where mode = 'tc_s5';
insert into fuel.refinery_sync_run (refinery_id, trigger, mode, pages, weeks_found, weeks_new, weeks_unchanged, weeks_revised, error, started_at, finished_at)
select r.id, t.trigger, 'tc_s5', 1, t.found, t.new, t.same, t.revised, t.error, t.at, t.at + interval '4 seconds'
from fuel.refinery r
cross join (values
  ('schedule', 1, 1, 0, 0, null::text, now() - interval '1 day'),
  ('schedule', 1, 0, 1, 0, null, now() - interval '8 days'),
  ('owner',    1, 0, 0, 1, null, now() - interval '15 days'),
  ('schedule', 0, 0, 0, 0, 'TC S5 page did not load', now() - interval '22 days')
) as t(trigger, found, new, same, revised, error, at)
where r.slug = 'petrojam';

-- Added and edited by the checks: put names back.
delete from fuel.refinery_price where refinery_id in (select id from fuel.refinery where slug like 'tc-s5-%');
delete from fuel.refinery_sync_run where refinery_id in (select id from fuel.refinery where slug like 'tc-s5-%');
delete from fuel.refinery where slug like 'tc-s5-%';
update fuel.refinery set name = 'Petrojam', status = 'active' where slug = 'petrojam';
update fuel.refinery_product set label = 'Kerosene', unit = null where code = 'kerosene';
delete from fuel.refinery_price where source = 'manual' and reason like 'TC S5%';
