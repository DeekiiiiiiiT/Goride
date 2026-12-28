#!/usr/bin/env node
/**
 * Practice restore (docs/plans/nightly-backup.md, Phase 3): opens a real copy in a sealed database on this PC.
 *   node scripts/db-backup/practice-restore.mjs fetch --project=<id>   newest copy, still locked, and live's counts
 *   node scripts/db-backup/practice-restore.mjs open                   the owner pastes a private key; the copy is restored
 *   node scripts/db-backup/practice-restore.mjs compare                what differs from live
 *   node scripts/db-backup/practice-restore.mjs clean                  removes the database and every file
 * Live is only read. The key is never shown or saved, and the unlocked files are deleted once they are restored.
 */
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ask } from './ask.mjs';
import { FINGERPRINT, docker, restoreInto, sealedDatabase, sql } from './restore.mjs';
import { newestNote } from './rules.mjs';
import { Bucket } from './s3.mjs';

const NAME = 'roam-practice-restore';
const JOB_IMAGE = 'roam-db-backup:test';
const DB_IMAGE = process.env.PRACTICE_DB_IMAGE || 'public.ecr.aws/supabase/postgres:17.6.1.139';
const dir = join(tmpdir(), NAME);
const FILES = ['database.dump', 'roles.sql', 'extension-rows.json'];
const [what] = process.argv.slice(2);
const read = (name) => JSON.parse(readFileSync(join(dir, name), 'utf8'));

/** Every row of the money tables and accounts, boiled down to one number per table, so a changed amount shows. */
const CONTENTS = `
set timezone = 'UTC'; set datestyle = 'ISO'; set extra_float_digits = 1;
select json_object_agg(t, h order by t) from (
  select format('%I.%I', n.nspname, c.relname) t,
    (xpath('/row/h/text()', query_to_xml(format('select coalesce(sum(hashtextextended(x::text, 0)), 0) as h from %I.%I x', n.nspname, c.relname), false, true, '')))[1]::text h
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind = 'r' and (n.nspname in ('ledger', 'toll', 'fuel', 'payments', 'accounting')
    or format('%I.%I', n.nspname, c.relname) in ('fleet.trips', 'auth.users', 'auth.identities'))) q;`;

if (what === 'fetch') {
  const project = process.argv.find((a) => a.startsWith('--project='))?.slice(10);
  if (!/^[a-z0-9-]+$/.test(project ?? '')) throw new Error('--project is needed');
  const secret = (name) => execSync(`gcloud secrets versions access latest --secret ${name} --project ${project}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  const settings = JSON.parse(secret('BACKUP_SETTINGS'));
  const key = JSON.parse(secret('BACKUP_STORAGE_KEY'));
  const bucket = new Bucket({ endpoint: settings.BACKUP_S3_ENDPOINT, bucket: 'roam-backups', accessKeyId: key.BACKUP_ACCESS_KEY_ID, secretAccessKey: key.BACKUP_SECRET_ACCESS_KEY });
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir);
  const note = await newestNote(bucket);
  for (const file of note.files) {
    const path = join(dir, file.key.split('/').at(-1));
    await bucket.getFile(file.key, path);
    if (createHash('sha256').update(readFileSync(path)).digest('hex') !== file.sha256) throw new Error(`${file.key} is not the file that was stored`);
  }
  const env = { ...process.env, PGHOST: settings.PGHOST, PGUSER: settings.PGUSER, PGPASSWORD: secret('BACKUP_PGPASSWORD'), PGPORT: '5432', PGDATABASE: 'postgres', PGSSLMODE: 'verify-full', PGSSLROOTCERT: '/app/scripts/db-backup/supabase-ca.crt' };
  const live = (query) => JSON.parse(docker(['run', '--rm', '-i', ...Object.keys(env).filter((k) => /^PG[A-Z]+$/.test(k)).flatMap((k) => ['-e', k]), JOB_IMAGE, 'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1'], { input: query, env }).stdout);
  writeFileSync(join(dir, 'live.json'), JSON.stringify({ ...live(FINGERPRINT), contents: live(CONTENTS) }));
  writeFileSync(join(dir, 'note.json'), JSON.stringify(note));
  console.log(`Ready: the copy made at ${note.madeAt}, ${note.tables} tables, still locked. Live counted at ${new Date().toISOString()}.`);
} else if (what === 'open') {
  if (!existsSync(join(dir, 'database.dump.age'))) throw new Error('there is no copy to open: run fetch first');
  try {
    for (;;) {
      const key = await ask('\nCopy your MAIN key from your password manager, paste it here, and press Enter: ');
      const opened = docker(['run', '--rm', '-i', '--network', 'none', '-v', `${dir}:/w`, JOB_IMAGE, 'sh', '-c',
        `cat > /dev/shm/k; for f in ${FILES.join(' ')}; do age -d -i /dev/shm/k -o /w/$f /w/$f.age || exit 1; done`], { input: `${key}\n`, allowFail: true });
      if (opened.status === 0) break;
      // 1 is a key that doesn't fit. Anything else is Docker's trouble, not the key's.
      if (opened.status !== 1 || /docker/i.test(opened.stderr)) throw new Error(`Your key was not tried, because Docker did not answer. Is Docker Desktop open? ${opened.stderr.trim().slice(0, 300)}`);
      console.log('That key did not open the copy. Check you copied all of it, then try again.');
    }
    console.log('Your key opened the real copy. Now restoring it. This can take a few minutes; leave this open.');
    const started = Date.now();
    docker(['rm', '-f', NAME], { allowFail: true });
    await sealedDatabase(NAME, DB_IMAGE);
    const errors = restoreInto(NAME, ...FILES.map((f) => join(dir, f)));
    writeFileSync(join(dir, 'errors.json'), JSON.stringify(errors));
    console.log(`\nDone in ${Math.round((Date.now() - started) / 1000)} seconds. Tell Claude: key done.`);
  } finally {
    for (const f of FILES) rmSync(join(dir, f), { force: true });
    docker(['exec', '-u', 'root', NAME, 'rm', '-f', '/tmp/database.dump', '/tmp/roles.sql'], { allowFail: true });
  }
  process.exit(0); // The paste prompt can keep the window waiting.
} else if (what === 'compare') {
  const live = read('live.json');
  const copy = { ...JSON.parse(sql(NAME, FINGERPRINT)), contents: JSON.parse(sql(NAME, CONTENTS)) };
  const differ = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).map((k) => `  ${k}: live ${a[k]}, copy ${b[k]}`);
  for (const k of ['accounts', 'rules', 'jobs', 'functions', 'triggers']) console.log(`${k}: live ${live[k]}, copy ${copy[k]}`);
  for (const k of ['rows', 'contents']) {
    const list = differ(live[k], copy[k]);
    console.log(`${k}: ${Object.keys(live[k]).length} tables, ${list.length} differ`, list.length ? `\n${list.join('\n')}` : '');
  }
  console.log('restore errors:', read('errors.json').join('\n  ') || 'none');
} else if (what === 'clean') {
  rmSync(dir, { recursive: true, force: true });
  docker(['rm', '-f', '-v', NAME], { allowFail: true });
  // Stops here if Docker can't answer, so it never claims a copy is gone when it isn't.
  if (docker(['ps', '-aq', '--filter', `name=${NAME}`]).stdout.trim()) throw new Error('the restored database is still on this PC: run clean again');
  console.log('Removed the database and all files.');
} else throw new Error('say what to do: fetch, open, compare or clean');
