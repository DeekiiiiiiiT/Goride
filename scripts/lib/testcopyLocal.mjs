/**
 * Shared helpers for the local test copy (`pnpm testcopy`, `pnpm testcopy:reset`, `pnpm testcopy:code`).
 *
 * The test copy is a separate Supabase stack on this computer (Docker) with fake data only.
 * Logins live in a PRIVATE file outside the repo (the GitHub repo is public):
 *   %USERPROFILE%\.roam-testcopy\logins.json    slot a (override: ROAM_TESTCOPY_LOGINS)
 *   %USERPROFILE%\.roam-testcopy\logins-b.json  slot b (logins-c.json for slot c)
 * Passwords and the Dominion authenticator key are made fresh on each computer.
 *
 * Every helper works on the slot picked with --slot=<a|b|c> or TESTCOPY_SLOT (default a), see
 * scripts/lib/testcopySlots.mjs. LOCAL_API_URL, DB_CONTAINER and APP_LINKS are that slot's.
 */
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { slotEnv, slotFromArgs } from './testcopySlots.mjs';

export const isWin = process.platform === 'win32';
/** The slot this command works on (--slot=b or TESTCOPY_SLOT=b; default a). */
export const SLOT = slotFromArgs();
export const LOCAL_API_URL = SLOT.apiUrl;
export const DB_CONTAINER = SLOT.dbContainer;
export const APP_LINKS = SLOT.apps;

/** process.env plus this slot's Supabase CLI settings (project id, ports, local sign-in origins). */
export function cliEnv(extra = {}) {
  return { ...process.env, ...slotEnv(SLOT), ...extra };
}

/** How to type a command for this slot (`pnpm testcopy:code` or `pnpm testcopy:code --slot=b`). */
export function slotCmd(name) {
  return SLOT.id === 'a' ? `pnpm ${name}` : `pnpm ${name} --slot=${SLOT.id}`;
}

/** Other drivers of Harbour Test Fleet (supabase/seeds/testcopy_fleet_company.sql), all able to sign in. */
const MORE_FLEET_DRIVERS = [
  ['Keisha', 'Keisha Brown'],
  ['Devon', 'Devon Williams'],
  ['Tanya', 'Tanya Reid'],
  ['Omar', 'Omar Thompson'],
  ['Shanice', 'Shanice Grant, licence expired (Dispatch blocked)'],
  ['Marlon', 'Marlon Clarke'],
  ['Rohan', 'Rohan Bailey, paused / Inactive, no car'],
  ['Kemar', 'Kemar Francis'],
  ['Latoya', 'Latoya Morgan, no car'],
];

/**
 * Agent logins made by supabase/seeds/testcopy_fleet_company.sql. Passwords are set by testcopy-reset.
 * `check` = which app's login step scripts/verify-testcopy-auth.mjs walks; `role` = expected app role. */
const DOMINION_ANALYST_FACTOR_ID = 'a7e50003-0000-4000-8000-000000000025';
export const TESTCOPY_ACCOUNTS = [
  { key: 'fleetOwner', app: 'Roam Fleet', check: 'fleet', role: 'fleet_owner', email: 'testfleet-owner@local.test', what: 'Owner of the fake company "Harbour Test Fleet"' },
  { key: 'fleetManager', app: 'Roam Fleet', check: 'fleet', role: 'fleet_manager', email: 'testfleet-manager@local.test', what: 'Manager in the same company' },
  // The rental-only company (supabase/seeds/testcopy_rental.sql). check 'none': the rental checks sign these in.
  { key: 'rentalOwner', app: 'Roam Fleet', check: 'none', role: null, email: 'testrental-owner@local.test', what: 'Marcia Brown, owner of the rental-only company "Palm Coast Rentals"' },
  { key: 'rentalManager', app: 'Roam Fleet', check: 'none', role: null, email: 'testrental-manager@local.test', what: 'Leroy Stone, manager there' },
  { key: 'rentalDesk', app: 'Roam Fleet', check: 'none', role: null, email: 'testrental-desk@local.test', what: 'Tia Rowe, rental desk there' },
  { key: 'rentalViewer', app: 'Roam Fleet', check: 'none', role: null, email: 'testrental-viewer@local.test', what: 'Glen Moss, can only look' },
  { key: 'fleetDriver', app: 'Roam Driver', check: 'driver', role: 'driver', email: 'testfleet-driver@local.test', what: 'Andre Campbell, driver in Harbour Test Fleet' },
  ...MORE_FLEET_DRIVERS.map(([first, what]) => ({
    key: `fleetDriver${first}`, app: 'Roam Driver', check: 'driver', role: 'driver',
    email: `testfleet-${first.toLowerCase()}@local.test`, what: `${what}, driver in Harbour Test Fleet`,
  })),
  { key: 'independentDriver', app: 'Roam Driver', check: 'driver', role: 'driver', email: 'testfleet-independent@local.test', what: 'Nadia Spence, independent driver (no company; invite her from Fleet)' },
  { key: 'plugCustomer', app: 'Roam Plug', check: 'plug', role: 'explorer_user', email: 'testplug-customer@local.test', what: 'Jordan Ellis, Plug customer' },
  { key: 'dominionOwner', app: 'Dominion', check: 'dominion', role: 'platform_owner', email: 'testdominion-owner@local.test', what: 'Platform owner (needs the 6-digit code: pnpm testcopy:code)', totp: true },
  // Roam Plug Partners (supabase/seeds/testcopy_partners.sql). check 'none': only the password is checked here; `pnpm check:partners` checks the app.
  { key: 'dominionAnalyst', app: 'Dominion', check: 'dominion', role: 'platform_analyst', email: 'testdominion-analyst@local.test', what: 'Platform analyst, read-only (same 6-digit code)', totp: true, factorId: DOMINION_ANALYST_FACTOR_ID },
  { key: 'partnerOwner', app: 'Partners', check: 'none', role: null, email: 'testpartner-owner@local.test', what: 'Paulette Grant, owner of Half Way Tree Auto Supplies' },
  { key: 'partnerManager', app: 'Partners', check: 'none', role: null, email: 'testpartner-manager@local.test', what: 'Andre Wright, manager there' },
  { key: 'partnerStaff', app: 'Partners', check: 'none', role: null, email: 'testpartner-staff@local.test', what: 'Kerry-Ann Lewis, counter staff there' },
  { key: 'partnerOther', app: 'Partners', check: 'none', role: null, email: 'testpartner-other@local.test', what: 'Devon Clarke, owner of Mobay Spares Centre (waiting)' },
];
export const DOMINION_TOTP_FACTOR_ID = 'a7e50003-0000-4000-8000-000000000005';
export const DOMINION_OWNER_ID = 'a7e50001-0000-4000-8000-000000000005';
/** Every account with the 6-digit step (one shared test key): [factor id, user id]. */
const TOTP_FACTORS = [
  [DOMINION_TOTP_FACTOR_ID, DOMINION_OWNER_ID],
  [DOMINION_ANALYST_FACTOR_ID, 'a7e50001-0000-4000-8000-000000000025'],
];

export function loginsFilePath() {
  return process.env.ROAM_TESTCOPY_LOGINS || SLOT.loginsFile;
}

function randomPassword() {
  // Letters, digits and symbols so every password rule is met. Never printed by the scripts.
  return `Tc-${crypto.randomBytes(12).toString('base64url')}-9a!`;
}

function randomBase32(bytes = 20) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const buf = crypto.randomBytes(bytes);
  let bits = '';
  for (const b of buf) bits += b.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i + 5 <= bits.length; i += 5) out += alphabet[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}

/** Read the private logins file, creating it (with fresh passwords) when missing or incomplete. */
export function ensureLogins() {
  const file = loginsFilePath();
  let data = { note: '', accounts: {}, dominionTotpSecret: '' };
  if (existsSync(file)) {
    try {
      data = { ...data, ...JSON.parse(readFileSync(file, 'utf8')) };
    } catch {
      throw new Error(`Could not read ${file}. Fix or delete it, then run again.`);
    }
  }
  let changed = !existsSync(file);
  for (const a of TESTCOPY_ACCOUNTS) {
    const cur = data.accounts[a.key];
    if (!cur?.password) {
      data.accounts[a.key] = { app: a.app, email: a.email, password: randomPassword(), what: a.what };
      changed = true;
    } else if (cur.email !== a.email || cur.app !== a.app || cur.what !== a.what) {
      data.accounts[a.key] = { ...cur, app: a.app, email: a.email, what: a.what };
      changed = true;
    }
  }
  if (!data.dominionTotpSecret) {
    data.dominionTotpSecret = randomBase32();
    changed = true;
  }
  const first = APP_LINKS[0].port;
  const last = APP_LINKS[APP_LINKS.length - 1].port;
  // Slot a keeps its original wording; slot b/c name their own links.
  data.note =
    `PRIVATE. Logins for the LOCAL test copy${SLOT.id === 'a' ? '' : ` slot ${SLOT.label}`} only (http://127.0.0.1:${first}-${last}). They do not work on live. ` +
    `Never copy this file into the repo. Dominion 6-digit code: ${slotCmd('testcopy:code')}`;
  if (changed) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
  }
  return { file, data };
}

function base32Decode(input) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = input.replace(/=+$/g, '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const ch of cleaned) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/** RFC 6238 6-digit code for a base32 secret. */
export function totpCode(secret, counter = Math.floor(Date.now() / 1000 / 30)) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  return String((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

let cachedCli = null;

/**
 * The Supabase CLI to use. The repo's pinned `supabase` npm package (3.0.0) crashes on Windows
 * (pnpm EPERM / bundled runtime error), and `pnpm run` puts `node_modules/.bin` first on PATH, so a
 * plain `supabase` would find that broken copy. Look for the CLI installed on this computer in the
 * PATH folders outside any node_modules, and use it by full path.
 */
export function supabaseCli() {
  if (cachedCli) return cachedCli;
  const names = isWin ? ['supabase.exe', 'supabase.cmd'] : ['supabase'];
  const dirs = (process.env.PATH || process.env.Path || '')
    .split(isWin ? ';' : ':')
    .filter((d) => d && !/node_modules/i.test(d));
  for (const dir of dirs) {
    for (const name of names) {
      const full = join(dir, name);
      if (!existsSync(full)) continue;
      const cmd = /\s/.test(full) ? `"${full}"` : full;
      const probe = spawnSync(cmd, ['--version'], { encoding: 'utf8', shell: isWin });
      if (probe.status === 0 && /^\d+\.\d+/.test((probe.stdout || '').trim())) {
        cachedCli = { cmd, pre: [] };
        return cachedCli;
      }
    }
  }
  cachedCli = { cmd: isWin ? 'npx.cmd' : 'npx', pre: ['supabase'] };
  return cachedCli;
}

/** Local stack status (`supabase status -o json`), or null when it is not running. */
export function localStatus(root) {
  const cli = supabaseCli();
  const r = spawnSync(cli.cmd, [...cli.pre, 'status', '-o', 'json'], {
    cwd: root, encoding: 'utf8', shell: isWin, env: cliEnv({ NO_COLOR: '1' }),
  });
  const out = r.stdout || '';
  const start = out.indexOf('{');
  const end = out.lastIndexOf('}');
  if (r.status !== 0 || start < 0 || end <= start) return null;
  try {
    return JSON.parse(out.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** Run SQL inside the local database container (never a remote database). */
export function localSql(sql) {
  const r = spawnSync('docker', ['exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q', '-At'], {
    input: sql, encoding: 'utf8',
  });
  if (r.status !== 0) throw new Error(`Local database command failed: ${(r.stderr || '').trim().slice(0, 400)}`);
  return (r.stdout || '').trim();
}

function sqlText(s) {
  return `'${String(s).replace(/'/g, "''")}'`;
}

/** Put the private passwords + Dominion authenticator key onto the local test accounts. */
export function applyLogins(data) {
  const parts = ['BEGIN;'];
  for (const a of TESTCOPY_ACCOUNTS) {
    const acct = data.accounts[a.key];
    parts.push(
      `UPDATE auth.users SET encrypted_password = extensions.crypt(${sqlText(acct.password)}, extensions.gen_salt('bf')), ` +
        `email_confirmed_at = coalesce(email_confirmed_at, now()) WHERE email = ${sqlText(a.email)};`,
    );
  }
  for (const [factorId, userId] of TOTP_FACTORS) {
    parts.push(
      `DELETE FROM auth.mfa_factors WHERE user_id = '${userId}';`,
      `INSERT INTO auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret) ` +
        `SELECT '${factorId}', '${userId}', 'Test copy authenticator', 'totp', 'verified', now(), now(), ${sqlText(data.dominionTotpSecret)} ` +
        `WHERE EXISTS (SELECT 1 FROM auth.users WHERE id = '${userId}');`,
    );
  }
  parts.push(
    `SELECT count(*) FROM auth.users WHERE email IN (${TESTCOPY_ACCOUNTS.map((a) => sqlText(a.email)).join(', ')});`,
    'COMMIT;',
  );
  const found = Number(localSql(parts.join('\n')).split(/\s+/).filter(Boolean).pop());
  return found;
}

/**
 * The test settings file of one app for this slot. Slot a: `.env.testcopy` (vite loads it in
 * testcopy mode). Slot b/c: `.env.testcopy-b` / `.env.testcopy-c`, a record only: their values reach
 * vite as process env (which beats every .env file), so one worktree can serve two slots without
 * one overwriting the other's settings. The vite mode stays `testcopy` for every slot.
 */
export function appEnvFile(root, folder) {
  return join(root, 'apps', folder, SLOT.id === 'a' ? '.env.testcopy' : `.env.testcopy-${SLOT.id}`);
}

/** Read an app's test settings for this slot as { VITE_…: value }. */
export function readAppEnv(root, folder) {
  const file = appEnvFile(root, folder);
  const out = {};
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(VITE_[A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  return out;
}

/**
 * The test settings each app runs with. Every server address is this computer, the key is the
 * local stack's own publishable key, and error reporting is off. Written fresh on every start so a
 * worktree or a new computer always has them. Returns { folder: { VITE_…: value } }.
 */
export function writeAppEnvFiles(root, status) {
  const key = status?.PUBLISHABLE_KEY || status?.ANON_KEY;
  // Dominion test copy types the test owner's 6-digit code itself (apps/admin/src/components/auth/testcopyCode.ts).
  const dominionTotpSecret = ensureLogins().data.dominionTotpSecret || '';
  if (!key) throw new Error('Local Supabase did not report a publishable key.');
  const envs = {};
  for (const a of APP_LINKS) {
    const lines = [
      '# Written by scripts/testcopy.mjs: LOCAL test copy only. Do not edit; it is rewritten on every start.',
      `VITE_SUPABASE_URL=${LOCAL_API_URL}`,
      `VITE_SUPABASE_PUBLISHABLE_KEY=${key}`,
      `VITE_SUPABASE_ANON_KEY=${status?.ANON_KEY || key}`,
      'VITE_SUPABASE_PROJECT_ID=',
      'VITE_SENTRY_DSN=',
    ];
    if (a.folder === 'fleet') lines.push('VITE_FLEET_USE_FUEL_BRAIN=0', 'VITE_FLEET_USE_TOLL_BRAIN=0', 'VITE_RECON_WIZARD=1');
    if (['partners', 'plug', 'admin', 'fleet', 'driver'].includes(a.folder)) lines.push(`VITE_PARTNERS_MEDIA=http://127.0.0.1:${SLOT.filesPort}/roam-public`);
    if (a.folder === 'partners') lines.push(`VITE_PLUG_ADMIN_URL=http://127.0.0.1:${APP_LINKS.find((x) => x.folder === 'plug').port}/admin`);
    if (a.folder === 'admin' && dominionTotpSecret) lines.push(`VITE_TESTCOPY_TOTP_SECRET=${dominionTotpSecret}`);
    if (SLOT.id !== 'a') {
      lines[0] = `# Written by scripts/testcopy.mjs for test-copy slot ${SLOT.label}. A record only: these reach vite as process env.`;
    }
    writeFileSync(appEnvFile(root, a.folder), lines.join('\n') + '\n', 'utf8');
    envs[a.folder] = Object.fromEntries(
      lines.filter((l) => l.startsWith('VITE_')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
    );
  }
  return envs;
}

export function printLogins(file, data) {
  console.log(`\nTest copy slot ${SLOT.label} links (this computer only):`);
  for (const a of APP_LINKS) console.log(`  ${a.app.padEnd(12)} http://127.0.0.1:${a.port}`);
  console.log(`\nLogins (passwords are in your private file, never in the repo):\n  ${file}`);
  for (const a of TESTCOPY_ACCOUNTS) console.log(`  ${a.app.padEnd(12)} ${a.email.padEnd(36)} ${a.what}`);
  console.log(`\nDominion 6-digit code: ${slotCmd('testcopy:code')}\n`);
}

/**
 * Parts whose count doesn't equal their stock history, made wrong since this was called. Screen checks set some counts by hand
 * to stage a scenario, so what was already off when a check starts says nothing about the server.
 */
export function countsWatch() {
  const off = () => localSql('select item_id from partners.check_on_hand()').split('\n').filter(Boolean);
  const before = new Set(off());
  return () => off().filter((id) => !before.has(id));
}
