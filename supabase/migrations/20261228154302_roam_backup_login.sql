-- Read-only login for the nightly backup job (docs/plans/nightly-backup.md).
-- It can read every table past the row rules and has no right to change any. Limit: functions that are open to
-- every login can still be called with it. It has no password here, so
-- nobody can sign in with it until the owner sets one in the SQL editor.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'roam_backup') then
    create role roam_backup login noinherit bypassrls connection limit 4;
  end if;
end $$;

-- noinherit would hide pg_read_all_data, so this one membership is inherited on purpose.
grant pg_read_all_data to roam_backup with inherit true, set false;

-- A second lock on the door: even a table that is writable by everyone stays read-only.
alter role roam_backup set default_transaction_read_only = on;
-- The copy reads for minutes; the usual short limits would cut it off. Unitless kB (Disk IO rules).
alter role roam_backup set statement_timeout = 0;
alter role roam_backup set idle_in_transaction_session_timeout = 0;
alter role roam_backup set work_mem = 4096;

comment on role roam_backup is 'Nightly backup job: reads every table, has no right to change one.';
