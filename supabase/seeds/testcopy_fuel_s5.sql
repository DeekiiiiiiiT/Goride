-- LOCAL TEST COPY ONLY. Dominion Fuel S5 (Refineries, Gas-card programs): fake "TC S5" rows, run again to reset.
-- Never run on production.

-- Fake cards the Fleet checks (G7, G8) add.
delete from fleet.fuel_cards where legacy_kv_id like 'tc-s5-card-%' or payload_json->>'id' like 'tc-s5-card-%';
delete from public.kv_store_37f42386 where key like 'fuel_card:tc-s5-card-%';

-- Gas-card programs: the seeded one (in use) stays; add one paused and one nobody uses.
delete from public.kv_store_37f42386 where key in ('jaa_program:tc-s5-paused', 'jaa_program:tc-s5-unused')
   or (key like 'jaa_program:%' and value->>'source' = 'tc_s5_added');
delete from places.gas_card_program_change where program_id in ('tc-s5-paused', 'tc-s5-unused');
update public.kv_store_37f42386
   set value = (value - 'status') || jsonb_build_object('displayName', 'DIGITAL GOODYS', 'cardFeeToFleet', null)
 where key = 'jaa_program:tc-jaa-roam';
insert into public.kv_store_37f42386 (key, value) values
  ('jaa_program:tc-s5-paused', jsonb_build_object('id', 'tc-s5-paused', 'companyCode', '00007711', 'displayName', 'TC S5 Paused Card',
     'mode', 'roam_managed', 'status', 'paused', 'organizationId', null, 'cardFeeToFleet', 1500, 'source', 'testcopy_seed',
     'createdAt', '2026-11-05T12:00:00.000Z', 'updatedAt', '2026-11-05T12:00:00.000Z')),
  ('jaa_program:tc-s5-unused', jsonb_build_object('id', 'tc-s5-unused', 'companyCode', '00008822', 'displayName', 'TC S5 Spare Card',
     'mode', 'roam_managed', 'organizationId', null, 'cardFeeToFleet', null, 'source', 'testcopy_seed',
     'createdAt', '2026-11-06T12:00:00.000Z', 'updatedAt', '2026-11-06T12:00:00.000Z'));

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
delete from public.kv_store_37f42386 where key like 'jaa_program:%' and value->>'companyCode' = '00009933';
