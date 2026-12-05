-- 74-22 (3 Dec 2026): Dominion's model page was slow, and Add these cars waited behind it.
-- Every full book load runs mm_superseded_cars, which pairs each waiting value with each car and, per pair, looks for an
-- active value of the same kind + key in another book (mm_newer_edition_value). With no index that is a scan of all
-- ~18,600 value rows per pair: 11.5 s a book on average (1,564 calls on 2 Dec, ~5 h of database time).
-- Only ~245 rows are active, so a small partial index answers each pair at once. No result changes (trial on live,
-- rolled back: Noah 2019 book 10,514 ms -> 34 ms, 0 rows both; book c2a0dfe4 2,880 ms -> 186 ms, the same 13 rows).
create index if not exists mm_spec_row_active_kind_key
  on public.maintenance_manual_spec_row (kind, key)
  where status = 'active';

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261203011615', 'mm_spec_row_active_kind_key_index') ON CONFLICT (version) DO NOTHING;
