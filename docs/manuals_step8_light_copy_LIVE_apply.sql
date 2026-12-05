-- Manuals Step 8 (4 Dec 2026), R8-04: the light copy of a locked book.
--
-- Owner's paste copy. Run this whole file once in the Supabase SQL editor (project csfllzzastacofsvcdsc). It is the
-- migration file's own SQL plus the logbook line the editor does not add by itself. The committed migration
-- (supabase/migrations/20261204204008_mm_step8_light_copy.sql) must never hold that line: `supabase db start` records
-- the version itself, and a second row makes CI's replay fail on the schema_migrations primary key.
--
-- What it adds: `maintenance_manual.stored_sha256` — the SHA-256 of the file actually in the bucket, for a locked book
-- that Dominion sends as a light copy. `file_sha256` keeps the SHA-256 of the owner's own file, so "Already in library"
-- and the library's grouping still find the book by the file the owner chose. Null = the stored file is the original.
--
-- Before the paste (read-only, expect the column to be missing):
--   select column_name, data_type
--     from information_schema.columns
--    where table_schema = 'public' and table_name = 'maintenance_manual' and column_name = 'stored_sha256';
-- After it, expect one row: stored_sha256 / text. Nothing else changes: no rule change row, no whole-book decide —
-- every book already uploaded keeps stored_sha256 null and is checked against file_sha256 exactly as before.

alter table public.maintenance_manual add column if not exists stored_sha256 text;

INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('20261204204008', 'mm_step8_light_copy') ON CONFLICT (version) DO NOTHING;
