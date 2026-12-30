#!/usr/bin/env node
/**
 * Every table and column the server code asks for must exist. A wrong name is not a crash: the database answers
 * with an error the code often passes over, so a list is just empty.
 *   node scripts/check-server-columns.mjs            asks the local database (first supabase_db_* container, or DB_CONTAINER)
 * Reads plain .from("table").select("a, b").eq("c", …) calls; names built from variables are not checked.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const functions = join(dirname(fileURLToPath(import.meta.url)), '..', 'supabase', 'functions');
/** Apps nobody is working on: known, and left for when they are. */
const LATER = [/^gct-admin\//, /^matching\//, /^rides\//, /^delivery\//];
/** What the API answers for on live (pgrst.db_schemas). Any other area gives an error there, even where the local copy opens it. */
const OPEN_ON_LIVE = new Set(['public', 'graphql_public', 'delivery', 'payments', 'rides', 'freight', 'logistics', 'platform',
  'rush_money', 'risk', 'rush_config', 'recon', 'geo', 'places', 'explorer', 'partners']);
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
const container = process.env.DB_CONTAINER || docker('ps', '--format', '{{.Names}}').split(/\r?\n/).find((n) => n.startsWith('supabase_db_'));
if (!container) throw new Error('No local database is running.');
const listed = docker('exec', container, 'psql', '-U', 'postgres', '-At', '-F', '|', '-c', `
  select n.nspname, c.relname, a.attname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
   where n.nspname not like 'pg\\_%' and n.nspname not in ('information_schema', 'extensions') and c.relkind in ('r','v','m','p')`);
const tables = new Map();
for (const row of listed.split(/\r?\n/)) {
  const [schema, table, column] = row.split('|');
  if (!column) continue;
  const key = `${schema}.${table}`;
  if (!tables.has(key)) tables.set(key, new Set());
  tables.get(key).add(column);
}
const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (e.name === 'node_modules' ? [] : files(join(dir, e.name))) : /\.tsx?$/.test(e.name) && !/test/.test(e.name) ? [join(dir, e.name)] : []);

const all = files(functions);
// select(NAME) where NAME is a plain string written once somewhere in the server code.
const lists = new Map();
for (const file of all) {
  for (const m of readFileSync(file, 'utf8').matchAll(/\bconst ([A-Z][A-Z0-9_]+)(?::\s*string)?\s*=\s*((?:["'`][^"'`$]*["'`]\s*\+?\s*)+);/g)) {
    const text = [...m[2].matchAll(/["'`]([^"'`]*)["'`]/g)].map((x) => x[1]).join('');
    lists.set(m[1], [...(lists.get(m[1]) ?? []), { file, text }]);
  }
}
const listNamed = (name, file) => {
  const found = lists.get(name) ?? [];
  return (found.find((l) => l.file === file) ?? (found.length === 1 ? found[0] : undefined))?.text ?? '';
};

const wrong = new Set();
let asked = 0;
for (const file of all) {
  const name = relative(functions, file).replaceAll('\\', '/');
  const source = readFileSync(file, 'utf8').replaceAll('\r', '');
  if (source.startsWith('// GENERATED') || LATER.some((r) => r.test(name))) continue;
  // Deliveries are not being worked on: rush_settlement_routes.ts names the ledger area and is left for then.
  if (name !== '_fleet-server/rush_settlement_routes.ts') for (const m of source.matchAll(/\b(?:schema|getServiceClientWithSchema|serviceClient)(?:\(\s*|:\s*)["'`](\w+)["'`]/g)) {
    if (!OPEN_ON_LIVE.has(m[1])) wrong.add(`${name}:${source.slice(0, m.index).split('\n').length} area ${m[1]} is closed on live`);
  }
  for (const m of source.matchAll(/(?:\.schema\(\s*["'`](\w+)["'`]\s*\)\s*)?\.from\(\s*["'`](\w+)["'`]\s*\)/g)) {
    if (/storage\s*$/.test(source.slice(Math.max(0, m.index - 12), m.index))) continue;
    const [, schema, table] = m;
    const at = `${name}:${source.slice(0, m.index).split('\n').length}`;
    const named = schema ? [`${schema}.${table}`] : [...tables.keys()].filter((k) => k.endsWith(`.${table}`));
    const found = (named.includes(`public.${table}`) ? [`public.${table}`] : named).map((k) => tables.get(k)).filter(Boolean);
    asked++;
    if (!found.length) { wrong.add(`${at} table ${schema ? `${schema}.` : ''}${table}`); continue; }
    let rest = source.slice(m.index + m[0].length, m.index + m[0].length + 1500);
    const end = rest.search(/;\n|\.from\(|\n\n/);
    if (end >= 0) rest = rest.slice(0, end);
    const columns = [...rest.matchAll(/\.(?:eq|neq|gt|gte|lt|lte|in|is|like|ilike|order|not|contains)\(\s*["'`](\w+)["'`]/g)].map((x) => x[1]);
    const select = rest.match(/\.select\(\s*(["'`])([\s\S]*?)\1/)?.[2] ?? listNamed(rest.match(/\.select\(\s*(?:\w+\.)?([A-Z][A-Z0-9_]+)\s*[,)]/)?.[1], file);
    if (!select.includes('${')) {
      // Split on commas outside brackets: "id, job:jobs(id, name)" is two parts.
      let depth = 0, part = '';
      for (const ch of `${select},`) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (ch === ',' && !depth) {
          const column = part.trim().replace(/^\w+:(?!:)/, '').replace(/::\w+$/, '').replace(/->.*$/, '').trim();
          if (!part.includes('(') && /^\w+$/.test(column)) columns.push(column);
          part = '';
        } else part += ch;
      }
    }
    for (const c of columns) if (!found.some((t) => t.has(c))) wrong.add(`${at} column ${table}.${c}`);
  }
}
console.log(`${asked} database requests checked, ${wrong.size} ask for something that isn't there.`);
for (const w of wrong) console.log(`  ${w}`);
process.exit(wrong.size ? 1 : 0);
