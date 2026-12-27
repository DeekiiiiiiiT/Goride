/** People who sign in to Dominion on the LOCAL test copy, made for one run and removed after it. For the *-api-checks scripts. */
import { spawnSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { DB_CONTAINER, LOCAL_API_URL, localSql } from './testcopyLocal.mjs';

export const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
export const sql = (s) => localSql(s).trim(), json = (s) => JSON.parse(sql(s) || 'null');
const env = spawnSync('docker', ['inspect', DB_CONTAINER.replace('supabase_db_', 'supabase_edge_runtime_'), '--format', '{{range .Config.Env}}{{println .}}{{end}}'], { encoding: 'utf8' }).stdout || '';
const keyOf = (name) => (env.split('\n').find((l) => l.startsWith(`${name}=`)) || '').slice(name.length + 1).trim();
export const ANON = keyOf('SUPABASE_ANON_KEY');
const SERVICE = keyOf('SUPABASE_SERVICE_ROLE_KEY');
if (!ANON || !SERVICE) throw new Error('Is the test copy running? Its keys were not found.');

async function auth(path, body, token = ANON) {
  const r = await fetch(`${LOCAL_API_URL}/auth/v1/${path}`, { method: 'POST', headers: { apikey: token === SERVICE ? SERVICE : ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json(); if (!r.ok) throw new Error(`${path.split('?')[0]}: ${r.status} ${j.msg || j.message || ''}`); return j;
}
function code(secret) {
  const bits = [...secret.replace(/=+$/, '')].map((ch) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch).toString(2).padStart(5, '0')).join('');
  const k = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2))), m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac('sha1', k).update(m).digest(), o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
const made = [];
export async function person(label, role) {
  const email = `${label}-${randomUUID().slice(0, 8)}@local.test`, password = randomUUID();
  const u = await auth('admin/users', { email, password, email_confirm: true, app_metadata: role ? { role, roles: [role] } : {} }, SERVICE);
  made.push(u.id);
  if (role) sql(`insert into platform.user_roles (user_id, role_id, scope_type, status) select ${q(u.id)}, id, 'global', 'active' from platform.roles where name = ${q(role)}`);
  const one = (await auth('token?grant_type=password', { email, password })).access_token;
  const f = await auth('factors', { factor_type: 'totp', friendly_name: 'x' }, one), ch = await auth(`factors/${f.id}/challenge`, {}, one);
  return { id: u.id, token: (await auth(`factors/${f.id}/verify`, { challenge_id: ch.id, code: code(f.totp.secret) }, one)).access_token };
}
export const peopleGone = () => { if (made.length) sql(`delete from platform.user_roles where user_id in (${made.map(q).join(',')}); delete from auth.users where id in (${made.map(q).join(',')})`); };
/** Asks Dominion's server. */
export async function go(who, method, path, body, headers = {}) {
  const r = await fetch(`${LOCAL_API_URL}/functions/v1/explorer${path}`, { method, headers: { apikey: ANON, ...(who ? { Authorization: `Bearer ${who.token}` } : {}), 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let b = null; try { b = JSON.parse(text); } catch { /* not JSON */ } return { s: r.status, b, text };
}
