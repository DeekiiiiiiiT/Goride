-- Log service fixes (12 Dec 2026).
-- 1. The two oil filter parts (Toyota 04152-40060, MANN HU 6006 z) were linked to the
--    "Engine oil" job, so they showed under Engine oil and the "Oil filter" job said
--    "Roam doesn't have this part". Link them to the Oil filter job.
-- 2. The Engine oil job listed the "Engine Oil" supply as an item used for itself.
--    Remove that link (soft delete, same as Dominion's Remove).

update public.part_master
set maintenance_component_id = 'b89e3431-eddf-477e-855f-eb11b73d8ae2'  -- Oil filter
where maintenance_component_id = 'a1000000-0000-4000-8000-000000000001' -- Engine oil
  and name = 'Oil filter'
  and oem_part_number in ('04152-40060', 'HU 6006 z');

update public.maintenance_job_item
set removed_at = now()
where job_id = 'a1000000-0000-4000-8000-000000000001'      -- Engine oil
  and supply_id = '4e19eb05-6584-4e0d-b792-ab1961842aa7'   -- Engine Oil supply
  and removed_at is null;
