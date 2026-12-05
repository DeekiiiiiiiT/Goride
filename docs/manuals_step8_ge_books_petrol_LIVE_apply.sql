-- Step 8 re-check (5 Dec): the two Honda Fit GE books (268 and 308 pages) are petrol-only. Each prints
-- 指定燃料：無鉛レギュラーガソリン and never ハイブリッド or IMA. They were uploaded before R8-05h, so they saved no
-- powertrain, and the identify step also put them on the Fit Hybrid (IMA) family. That ticked 9 and 16 of their
-- values on the hybrid car 02605c92 too. This records them as petrol and takes the hybrid family off them.
-- Only these two rows; only while they still have no powertrain.
update public.maintenance_manual
set powertrain = 'ice',
    extra_platform_ids = array_remove(extra_platform_ids, 'dec6d07a-90c3-4484-9ec1-385c020190dc'::uuid)
where id in ('41abcf57-1ac0-457a-af0d-6f655039e4e0', '3ddc0592-4bbd-4c88-a358-8e622dd57117')
  and powertrain is null;
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261205003943', 'mm_step8_ge_books_petrol') ON CONFLICT (version) DO NOTHING;
