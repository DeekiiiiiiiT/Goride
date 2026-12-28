#!/usr/bin/env node
/**
 * Runs the backup scenarios on a local test copy slot (fake data) with a pretend store and alarm.
 *   node scripts/db-backup/checks.mjs --slot=b [--only=1,2,9]
 * Needs the slot running and held by this worktree. Nothing here can reach live.
 */
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signRequest } from '../r2-migration/sigv4.mjs';
import { Bucket } from './s3.mjs';
import { FINGERPRINT, docker, restoreInto, sealedDatabase, sql } from './restore.mjs';

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const slot = arg('slot') ?? 'b';
const only = arg('only')?.split(',').map(Number);
const DB = slot === 'a' ? 'supabase_db_Goride' : `supabase_db_Goride_${slot}`;
const DB_PORT = 54322 + 'abc'.indexOf(slot) * 100;
const IMAGE = 'roam-db-backup:test';
const root = join(import.meta.dirname, '..', '..');
const work = mkdtempSync(join(tmpdir(), 'backup-checks-'));
const password = randomBytes(18).toString('hex');
const creds = { accessKeyId: 'pretend', secretAccessKey: randomBytes(18).toString('hex') };

// ---- Pretend store: checks signatures and body hashes, refuses overwrites and deletes like a bucket lock.
const store = new Map();
const locked = (key) => key.startsWith('backups/');
let failUploads = 0;
const alarms = [];
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === '/alarm') { alarms.push(url.searchParams.get('status')); return res.end('ok'); }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  const answer = (code, text = '') => { res.statusCode = code; res.end(text); };
  const hash = req.headers['x-amz-content-sha256'];
  const signedNames = (req.headers.authorization ?? '').match(/SignedHeaders=([^,]+)/)?.[1].split(';') ?? [];
  const day = String(req.headers['x-amz-date']).replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, '$1-$2-$3T$4:$5:$6Z');
  const extra = Object.fromEntries(signedNames.filter((n) => n !== 'host' && !n.startsWith('x-amz')).map((n) => [n, req.headers[n]]));
  const expected = signRequest({ creds: { ...creds, region: 'auto' }, method: req.method, url: url.href, headers: extra, payloadHash: hash, now: new Date(day) });
  if (expected.authorization !== req.headers.authorization) return answer(403, '<Code>SignatureDoesNotMatch</Code>');
  const key = decodeURIComponent(url.pathname.slice(1));
  if (req.method === 'PUT') {
    if (failUploads > 0) { failUploads -= 1; return answer(500, '<Code>InternalError</Code>'); }
    if (createHash('sha256').update(body).digest('hex') !== hash) return answer(400, '<Code>XAmzContentSHA256Mismatch</Code>');
    if (locked(key) && store.has(key)) return answer(409, '<Code>ObjectLockedByBucketPolicy</Code>');
    store.set(key, body);
    return answer(200);
  }
  if (req.method === 'DELETE') return locked(key) ? answer(409, '<Code>ObjectLockedByBucketPolicy</Code>') : answer(204, void store.delete(key));
  if (url.searchParams.has('list-type')) {
    const prefix = `${key}/${url.searchParams.get('prefix')}`;
    const all = [...store.keys()].filter((k) => k.startsWith(prefix)).sort();
    const from = Number(url.searchParams.get('continuation-token') ?? 0);
    const page = all.slice(from, from + 3); // Small pages, so paging is always exercised.
    const more = from + 3 < all.length;
    return answer(200, `<R><IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${from + 3}</NextContinuationToken>` : ''}${page.map((k) =>
      `<Contents><Key>${esc(k.slice(key.length + 1))}</Key><ETag>&quot;${createHash('md5').update(store.get(k)).digest('hex')}&quot;</ETag><Size>${store.get(k).length}</Size></Contents>`).join('')}</R>`);
  }
  return store.has(key) ? answer(200, store.get(key)) : answer(404, '<Code>NoSuchKey</Code>');
});

const slotSql = (q, user = 'postgres') => docker(['exec', '-i', '-e', 'PGPASSWORD=postgres', DB, 'psql', '-h', '127.0.0.1', '-U', user, '-d', 'postgres', '-XqAt', '-v', 'ON_ERROR_STOP=1'], { input: q }).stdout.trim();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (value, why) => { if (!value) throw new Error(why); };
const dumps = () => [...store.keys()].filter((k) => k.startsWith('backups/daily/') && k.endsWith('database.dump.age'));
const notes = () => [...store.keys()].filter((k) => k.startsWith('backups/daily/') && k.endsWith('note.json'));
const clean = () => { store.clear(); alarms.length = 0; failUploads = 0; };

let port;
let keys;
function backup(extra = {}) {
  const env = {
    PGHOST: 'host.docker.internal', PGPORT: DB_PORT, PGUSER: 'roam_backup', PGPASSWORD: password, PGDATABASE: 'postgres', PGSSLMODE: 'disable',
    BACKUP_AGE_RECIPIENTS: `${keys.main.pub},${keys.spare.pub}`, BACKUP_S3_ENDPOINT: `http://host.docker.internal:${port}`, BACKUP_BUCKET: 'backups',
    BACKUP_STORAGE_KEY: JSON.stringify({ BACKUP_ACCESS_KEY_ID: creds.accessKeyId, BACKUP_SECRET_ACCESS_KEY: creds.secretAccessKey }),
    SENTRY_CRON_URL: `http://host.docker.internal:${port}/alarm`, BACKUP_RETRY_SECONDS: 1, ...extra,
  };
  return new Promise((resolve) => {
    const child = spawn('docker', ['run', '--rm', ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]), IMAGE]);
    let log = '';
    child.stdout.on('data', (d) => (log += d));
    child.stderr.on('data', (d) => (log += d));
    child.on('close', (code) => resolve({ code, log }));
  });
}

function newKey() {
  const text = docker(['run', '--rm', IMAGE, 'age-keygen']).stdout;
  return { text, pub: text.match(/public key: (age1\w+)/)[1] };
}

/** Unlocks a stored object with a key, in a container. Returns the file path, or null when refused. */
function unlock(objectKey, key, name) {
  const dir = mkdtempSync(join(work, 'open-'));
  writeFileSync(join(dir, 'in.age'), store.get(objectKey));
  writeFileSync(join(dir, 'key'), key.text);
  const r = docker(['run', '--rm', '-u', '0', '-v', `${dir}:/w`, IMAGE, 'age', '-d', '-i', '/w/key', '-o', `/w/${name}`, '/w/in.age'], { allowFail: true });
  return r.status === 0 ? join(dir, name) : null;
}

const scenarios = {
  1: ['Normal night', async () => {
    const r = await backup();
    ok(r.code === 0, r.log);
    ok(dumps().length === 1 && notes().length === 1, 'one copy and one note expected');
    ok([...store.keys()].some((k) => k.startsWith('backups/monthly/') && k.endsWith('note.json')), "no month's copy");
    ok([...store].filter(([k]) => k.endsWith('.age')).every(([, v]) => v.subarray(0, 21).toString() === 'age-encryption.org/v1'), 'something was stored unlocked');
    ok(alarms.join() === 'in_progress,ok', `alarm saw ${alarms}`);
    return r.log.trim();
  }],
  2: ['Run twice in a day', async () => {
    const first = new Map(store);
    const r = await backup();
    ok(r.code === 0 && dumps().length === 2, `two copies expected: ${r.log}`);
    ok([...first].every(([k, v]) => store.get(k) === v), 'the first copy changed');
    ok([...store.keys()].filter((k) => k.startsWith('backups/monthly/') && k.endsWith('note.json')).length === 1, "more than one month's copy");
  }],
  3: ['Two runs at once', async () => {
    clean();
    const [a, b] = await Promise.all([backup(), backup()]);
    ok(a.code === 0 && b.code === 0, `${a.log}${b.log}`);
    ok([a, b].filter((r) => r.log.includes('Another backup is running')).length === 1, 'neither stood aside');
    ok(dumps().length === 1, 'more than one copy');
  }],
  4: ['Wrong database password', async () => {
    clean();
    const r = await backup({ PGPASSWORD: 'wrong-secret-value' });
    ok(r.code === 1 && alarms.at(-1) === 'error', `not reported: ${r.log}`);
    ok(!r.log.includes('wrong-secret-value') && store.size === 0, 'leaked or stored something');
  }],
  5: ['Connection drops halfway', async () => {
    clean();
    const running = backup();
    let cut = 0;
    for (let i = 0; i < 300 && !cut; i++) {
      cut = Number(slotSql("select count(pg_terminate_backend(pid)) from pg_stat_activity where usename='roam_backup' and application_name='pg_dump'", 'supabase_admin'));
      if (!cut) await wait(50);
    }
    const r = await running;
    ok(cut === 1, 'the connection was never cut');
    ok(r.log.includes('try 1') && r.code === 0, `did not recover: ${r.log}`);
    ok(dumps().length === 1 && notes().length === 1, 'half a copy was stored');
  }],
  6: ['A table is locked by a migration', async () => {
    clean();
    const holder = spawn('docker', ['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-Xq'], { stdio: ['pipe', 'ignore', 'ignore'] });
    holder.stdin.write('begin; lock table fleet.trips in access exclusive mode;\n');
    await wait(1500);
    const running = backup({ BACKUP_LOCK_WAIT: '2s', BACKUP_RETRY_SECONDS: 4 });
    for (let i = 0; i < 100 && slotSql("select count(*) from pg_stat_activity where usename='roam_backup' and application_name='pg_dump'") === '0'; i++) await wait(100);
    await wait(3000);
    holder.stdin.end('rollback;\n');
    const r = await running;
    ok(/try 1.*statement timeout/s.test(r.log), `did not give up on the lock: ${r.log}`);
    ok(r.code === 0 && dumps().length === 1, `did not recover: ${r.log}`);
  }],
  7: ['Copy far smaller than the last', async () => {
    clean();
    store.set('backups/daily/2026-01-01/2026-01-01T07-30-00/note.json', Buffer.from(JSON.stringify({ dumpBytes: 9e9 })));
    const r = await backup();
    ok(r.code === 1 && dumps().length === 0 && alarms.at(-1) === 'error', `accepted: ${r.log}`);
    ok((await backup({ BACKUP_ALLOW_SMALLER: 1 })).code === 0, 'the planned exception did not work');
  }],
  8: ['Upload fails', async () => {
    clean();
    failUploads = 99;
    const r = await backup();
    ok(r.code === 1 && alarms.at(-1) === 'error' && store.size === 0, `not reported: ${r.log}`);
    failUploads = 0;
    ok((await backup()).code === 0 && notes().length === 1, 'the next night failed');
  }],
  9: ['The backup login tries to change data', async () => {
    const as = (q) => docker(['exec', '-i', '-e', `PGPASSWORD=${password}`, DB, 'psql', '-h', '127.0.0.1', '-U', 'roam_backup', '-d', 'postgres', '-Xq', '-v', 'ON_ERROR_STOP=1'], { input: q, allowFail: true });
    ok(as('select count(*) from ledger.entries;').status === 0, 'cannot read');
    const off = 'set default_transaction_read_only = off; ';
    for (const q of ['delete from ledger.entries;', "update auth.users set email = 'x';", 'create table public.x (a int);', 'create schema x;', 'truncate fleet.trips;',
      "insert into public.kv_store_37f42386 (key, value) values ('x', '{}');", 'set role postgres; delete from ledger.entries;', "select cron.schedule('x', '* * * * *', 'select 1');", "alter role roam_backup superuser;"]) {
      ok(as(q).status !== 0, `allowed: ${q}`);
      // Once read-only is off, any login may add a scheduled job; it would run with this login's own rights.
      if (!q.includes('cron.schedule')) ok(as(off + q).status !== 0, `allowed with read-only switched off: ${q}`);
    }
  }],
  10: ['A new schema and table are added later', async () => {
    clean();
    slotSql('drop schema if exists backup_check cascade; create schema backup_check; create table backup_check.later (a int); alter table backup_check.later enable row level security; insert into backup_check.later values (42);');
    try {
      ok((await backup()).code === 0, 'the backup failed');
      const path = unlock(dumps()[0], keys.main, 'd.dump');
      const text = docker(['run', '--rm', '-u', '0', '-v', `${join(path, '..')}:/w`, IMAGE, 'pg_restore', '-f', '-', '-a', '-n', 'backup_check', '/w/d.dump']).stdout;
      ok(/COPY backup_check\.later[\s\S]*\n42\n/.test(text), 'the new table is not in the copy');
    } finally {
      slotSql('drop schema backup_check cascade;');
    }
  }],
  11: ['Main key, spare key, wrong key', async () => {
    clean();
    const alone = await backup({ BACKUP_AGE_RECIPIENTS: keys.main.pub });
    ok(alone.code === 1 && alarms.at(-1) === 'error' && store.size === 0, `ran without a spare key: ${alone.log}`);
    await backup();
    const [key] = dumps();
    ok(unlock(key, keys.main, 'a'), 'main key refused');
    ok(unlock(key, keys.spare, 'b'), 'spare key refused');
    ok(!unlock(key, newKey(), 'c'), 'a wrong key opened it');
  }],
  12: ['Restore into an empty container', async () => {
    clean();
    const before = JSON.parse(slotSql(FINGERPRINT, 'supabase_admin'));
    ok((await backup()).code === 0, 'the backup failed');
    const after = JSON.parse(slotSql(FINGERPRINT, 'supabase_admin'));
    const dump = unlock(dumps()[0], keys.main, 'd.dump');
    const roles = unlock(dumps()[0].replace('database.dump', 'roles.sql'), keys.main, 'roles.sql');
    const name = `roam-backup-restore-${process.pid}`;
    const image = docker(['inspect', DB, '--format', '{{.Config.Image}}']).stdout.trim();
    try {
      await sealedDatabase(name, image);
      const extras = unlock(dumps()[0].replace('database.dump', 'extension-rows.json'), keys.main, 'extras.json');
      // Live has no pg_graphql; the test copy's placeholder for it is made by the image, not the copy.
      const errors = restoreInto(name, dump, roles, extras).filter((e) => !e.includes('graphql_public'));
      const got = JSON.parse(sql(name, FINGERPRINT));
      const wrong = [];
      for (const k of ['accounts', 'rules', 'jobs', 'functions', 'triggers']) if (got[k] !== before[k]) wrong.push(`${k}: ${before[k]} -> ${got[k]}`);
      // A table the slot's own jobs changed during the copy may sit between the two counts.
      for (const t of new Set([...Object.keys(before.rows), ...Object.keys(got.rows)])) {
        const [lo, hi] = [before.rows[t], after.rows[t]].sort((a, b) => a - b);
        if (!(got.rows[t] >= lo && got.rows[t] <= hi)) wrong.push(`${t}: ${before.rows[t]} -> ${got.rows[t]}`);
      }
      ok(!wrong.length && !errors.length, `differences:\n${wrong.slice(0, 40).join('\n')}\nrestore errors (${errors.length}):\n${errors.slice(0, 25).join('\n')}`);
      return `${got.accounts} accounts, ${got.rules} rules, ${got.jobs} jobs, ${Object.keys(got.rows).length} tables match`;
    } finally {
      docker(['rm', '-f', '-v', name], { allowFail: true });
    }
  }],
  13: ['Overwrite or delete a locked copy', async () => {
    const b = new Bucket({ endpoint: `http://127.0.0.1:${port}`, bucket: 'backups', ...creds });
    if (!dumps().length) await backup();
    const before = store.get(dumps()[0]);
    ok(await b.putText(dumps()[0].slice(8), 'x').then(() => false, (e) => e.message.includes('409')), 'overwritten');
    ok(store.get(dumps()[0]) === before, 'changed');
    ok(!/DELETE/.test(readFileSync(join(root, 'scripts/db-backup/s3.mjs'), 'utf8')), 'the job has a delete call');
  }],
  18: ['File added, changed, deleted', async () => {
    clean();
    const files = { FILES_BUCKETS: 'live-private,live-public', FILES_S3_ENDPOINT: `http://host.docker.internal:${port}`, FILES_ACCESS_KEY_ID: creds.accessKeyId, FILES_SECRET_ACCESS_KEY: creds.secretAccessKey };
    const kept = () => [...store.keys()].filter((k) => k.startsWith('backups/files/'));
    for (let i = 0; i < 7; i++) store.set(`live-private/receipts/a ${i} & é.jpg`, randomBytes(2000 + i));
    store.set('live-public/logo.png', Buffer.from('logo'));
    store.set('live-private/manuals/large.pdf', randomBytes(60_000_000)); // Over the size that is copied alone.
    ok((await backup(files)).code === 0 && kept().length === 9, `9 files expected, got ${kept().length}`);
    const original = store.get('live-public/logo.png');
    ok(readFileSync(unlock(kept().find((k) => k.includes('logo.png')), keys.main, 'f')).equals(original), 'the file came back different');
    store.set('live-public/logo.png', Buffer.from('new logo'));
    store.set('live-private/receipts/new.jpg', Buffer.from('new'));
    store.delete('live-private/receipts/a 0 & é.jpg');
    const r = await backup(files);
    ok(r.code === 0 && r.log.includes('Files stored: 2 new or changed') && kept().length === 11, `expected 11 kept: ${r.log}`);
  }],
};

await new Promise((r) => server.listen(0, '0.0.0.0', r));
port = server.address().port;
let failed = 0;
let ran = 0;
try {
  const [migration] = readdirSync(join(root, 'supabase/migrations')).filter((f) => f.endsWith('_roam_backup_login.sql'));
  const text = readFileSync(join(root, 'supabase/migrations', migration), 'utf8');
  slotSql(text);
  slotSql(text); // Safe to run twice.
  slotSql(`alter role roam_backup password '${password}';`);
  keys = { main: newKey(), spare: newKey() };
  for (const [n, [name, check]] of Object.entries(scenarios)) {
    if (only && !only.includes(Number(n))) continue;
    ran += 1;
    const start = Date.now();
    try {
      const note = await check();
      console.log(`PASS ${n}. ${name} (${((Date.now() - start) / 1000).toFixed(0)}s)${note ? `\n     ${note}` : ''}`);
    } catch (error) {
      failed += 1;
      console.log(`FAIL ${n}. ${name}: ${error.message}`);
    }
  }
} finally {
  slotSql('drop owned by roam_backup; drop role if exists roam_backup;', 'supabase_admin');
  rmSync(work, { recursive: true, force: true });
  server.close();
}
console.log(`${ran - failed} of ${ran} scenarios pass`);
process.exitCode = failed ? 1 : 0;
