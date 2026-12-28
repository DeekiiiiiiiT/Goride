import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';

/** The backup's decisions, kept apart from the running so they can be tested on their own. */

/** Logs only: their shape is kept, their rows are not. */
export const LOG_TABLES = ['net._http_response', 'cron.job_run_details'];

/** Rows of every extension-owned table pg_dump skips, as { "schema.table": [rows] }. pg_net only holds calls in flight. */
export const EXTENSION_ROWS = `
select coalesce(json_object_agg(t, coalesce(convert_from(decode(hex, 'hex'), 'UTF8')::json, '[]')), '{}') from (
  select format('%I.%I', n.nspname, c.relname) t,
    (xpath('/row/r/text()', query_to_xml(format('select encode(convert_to(json_agg(x)::text, ''UTF8''), ''hex'') r from %I.%I x', n.nspname, c.relname), false, true, '')))[1]::text hex
  from pg_depend d
  join pg_extension e on e.oid = d.refobjid and d.deptype = 'e' and d.classid = 'pg_class'::regclass
  join pg_class c on c.oid = d.objid and c.relkind in ('r', 'p')
  join pg_namespace n on n.oid = c.relnamespace
  where not coalesce(c.oid = any (e.extconfig), false) and e.extname <> 'pg_net') q`;

/** A copy without any one of these is not a backup. */
export const MUST_HAVE = [
  'auth users', 'auth identities', 'cron job', 'fleet trips', 'ledger entries',
  'public kv_store_37f42386', 'supabase_migrations schema_migrations', 'vault secrets',
];

export function missingTables(contents) {
  return MUST_HAVE.filter((t) => !contents.includes(` TABLE DATA ${t} `));
}

export function tooSmall(bytes, lastBytes) {
  return bytes <= 0 || (lastBytes > 0 && bytes < lastBytes * 0.7);
}

/** Date and time in the name, so a second run never touches the first. */
export function nameFor(at) {
  const stamp = at.toISOString().slice(0, 19).replace(/:/g, '-');
  const monthPrefix = `monthly/${stamp.slice(0, 7)}/`;
  return { daily: `daily/${stamp.slice(0, 10)}/${stamp}`, monthly: `${monthPrefix}${stamp}`, monthPrefix };
}

export async function newestNote(bucket) {
  const notes = (await bucket.list('daily/')).map((o) => o.key).filter((k) => k.endsWith('/note.json')).sort();
  return notes.length ? JSON.parse(await bucket.getText(notes.at(-1))) : null;
}

/** What still has to be copied. The version tag is in the name, so a changed file is kept beside the old one. */
export function plannedFiles(live, stored, prefix) {
  const have = new Set(stored.map((o) => o.key));
  return live.map((o) => ({ from: o.key, size: o.size, to: `${prefix}${o.key}.${o.etag}.age` })).filter((f) => !have.has(f.to));
}

/** What Postgres stores in place of a password (SCRAM-SHA-256). The password can't be worked out from it. */
export function scramVerifier(password, salt = randomBytes(16)) {
  const rounds = 4096;
  const salted = pbkdf2Sync(password, salt, rounds, 32, 'sha256');
  const mac = (text) => createHmac('sha256', salted).update(text).digest();
  const stored = createHash('sha256').update(mac('Client Key')).digest('base64');
  return `SCRAM-SHA-256$${rounds}:${salt.toString('base64')}$${stored}:${mac('Server Key').toString('base64')}`;
}

export function redact(text, secrets) {
  return secrets.filter((s) => s && s.length > 3).reduce((t, s) => t.replaceAll(s, '***'), String(text));
}
