#!/usr/bin/env node
/**
 * Prove test-copy logins against local Supabase (password + TOTP for Dominion owner).
 * Usage: node scripts/verify-testcopy-auth.mjs
 */
import crypto from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DOMINION_TOTP_FACTOR_ID,
  TESTCOPY_ACCOUNTS,
  ensureLogins,
  localStatus,
} from './lib/testcopyLocal.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const TOTP_SECRET = 'JBSWY3DPEHPK3PXP';
const MFA_FACTOR_BY_EMAIL = {
  'mm-p01-owner@local.test': '101000f2-0000-4000-8000-000000000003',
  'mm-p01-analyst@local.test': '101000f2-0000-4000-8000-000000000002',
};

// `app` = which app's real login path to walk after the password check.
const ACCOUNTS = [
  { email: 'mm-p01-owner@local.test', password: 'MmP01Local2026!', role: 'platform_owner', mfa: true, app: 'dominion' },
  { email: 'mm-p01-analyst@local.test', password: 'MmP01Local2026!', role: 'platform_analyst', mfa: true, app: 'dominion' },
  { email: 'mm-f01-fleet@local.test', password: 'MmF01Local2026!', role: 'fleet_owner', mfa: false, app: 'fleet' },
  { email: 'mm-f01-viewer@local.test', password: 'MmF01Local2026!', role: 'fleet_viewer', mfa: false, app: 'fleet' },
  { email: 'testcopy-driver@local.test', password: 'TestCopyDriver2026!', role: 'driver', mfa: false, app: 'driver' },
  { email: 'testcopy-customer@local.test', password: 'TestCopyPlug2026!', role: 'explorer_user', mfa: false, app: 'plug' },
];

// Agent logins from supabase/seeds/testcopy_fleet_company.sql; passwords + authenticator key from
// the private file (%USERPROFILE%\\.roam-testcopy\\logins.json), never from the repo.
const AGENT_ROLE = {
  fleetOwner: ['fleet_owner', 'fleet'],
  fleetManager: ['fleet_manager', 'fleet'],
  fleetDriver: ['driver', 'driver'],
  independentDriver: ['driver', 'driver'],
  plugCustomer: ['explorer_user', 'plug'],
  dominionOwner: ['platform_owner', 'dominion'],
};
const { data: privateLogins } = ensureLogins();
for (const a of TESTCOPY_ACCOUNTS) {
  const [role, app] = AGENT_ROLE[a.key];
  ACCOUNTS.push({
    email: a.email,
    password: privateLogins.accounts[a.key].password,
    role,
    mfa: Boolean(a.totp),
    app,
    ...(a.totp ? { factorId: DOMINION_TOTP_FACTOR_ID, totpSecret: privateLogins.dominionTotpSecret } : {}),
  });
}

async function postJson(url, headers, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

/** Walk the same login step each app runs in the browser. Returns null when it passes, else the reason. */
async function appLoginStep(base, anonKey, acct, token) {
  const fn = `${base}/functions/v1`;
  const anon = { apikey: anonKey, Authorization: `Bearer ${anonKey}` };
  if (acct.app === 'dominion') {
    const r = await postJson(`${fn}/fleet-core/admin-login`, anon, { email: acct.email, password: acct.password });
    return r.status === 200 && r.data?.access_token ? null : `admin-login ${r.status} ${JSON.stringify(r.data)}`;
  }
  if (acct.app === 'fleet') {
    const r = await postJson(
      `${fn}/fleet-core/fleet-login`,
      { ...anon, 'X-Roam-Product-Line': 'fleet' },
      { email: acct.email, password: acct.password },
    );
    return r.status === 200 && r.data?.access_token ? null : `fleet-login ${r.status} ${JSON.stringify(r.data)}`;
  }
  if (acct.app === 'driver') {
    const res = await fetch(`${base}/rest/v1/driver_profiles?select=onboarding_complete`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
    });
    const rows = await res.json().catch(() => null);
    return res.ok && Array.isArray(rows) && rows[0]?.onboarding_complete === true
      ? null
      : `driver profile ${res.status} ${JSON.stringify(rows)}`;
  }
  if (acct.app === 'plug') {
    const r = await postJson(`${fn}/explorer/join`, { apikey: anonKey, Authorization: `Bearer ${token}` }, {});
    return r.status === 200 ? null : `plug join ${r.status} ${JSON.stringify(r.data)}`;
  }
  return `unknown app ${acct.app}`;
}

const APP_PORTS = [
  { name: 'dominion', url: 'http://127.0.0.1:5180' },
  { name: 'fleet', url: 'http://127.0.0.1:5181' },
  { name: 'driver', url: 'http://127.0.0.1:5182' },
  { name: 'plug', url: 'http://127.0.0.1:5183' },
];

function base32Decode(input) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = input.replace(/=+$/g, '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const ch of cleaned) {
    const val = alphabet.indexOf(ch);
    if (val < 0) continue;
    bits += val.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

function totpCode(secret, counter = Math.floor(Date.now() / 1000 / 30)) {
  const key = base32Decode(secret);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}

function jwtPayload(token) {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
}

function localKeys() {
  // The installed CLI (the repo's pinned npx copy crashes on Windows), see scripts/lib/testcopyLocal.mjs.
  const st = localStatus(ROOT);
  if (!st) throw new Error('The local test copy is not running. Start it first: pnpm testcopy');
  return {
    base: (st.API_URL || 'http://127.0.0.1:54321').replace(/\/$/, ''),
    anonKey: st.PUBLISHABLE_KEY || st.ANON_KEY,
  };
}

async function signInPassword(base, anonKey, email, password) {
  const res = await fetch(`${base}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(JSON.stringify(body));
  return body;
}

async function signInWithMfa(base, anonKey, email, password, acct = {}) {
  const login = await signInPassword(base, anonKey, email, password);
  const factorId = acct.factorId || MFA_FACTOR_BY_EMAIL[email];
  if (!factorId) return login.access_token;
  const payload = jwtPayload(login.access_token);
  if (payload.aal === 'aal2') return login.access_token;

  const chRes = await fetch(`${base}/auth/v1/factors/${factorId}/challenge`, {
    method: 'POST',
    headers: { apikey: anonKey, Authorization: `Bearer ${login.access_token}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  const challenge = await chRes.json();
  if (!chRes.ok) throw new Error(JSON.stringify(challenge));

  const verifyRes = await fetch(`${base}/auth/v1/factors/${factorId}/verify`, {
    method: 'POST',
    headers: { apikey: anonKey, Authorization: `Bearer ${login.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ challenge_id: challenge.id, code: totpCode(acct.totpSecret || TOTP_SECRET) }),
  });
  const verified = await verifyRes.json();
  if (!verifyRes.ok) throw new Error(JSON.stringify(verified));
  return verified.access_token ?? login.access_token;
}

async function checkAppsPointLocal() {
  const { readFileSync, existsSync } = await import('node:fs');
  const loadEnv = (_mode, dir) => {
    const file = join(dir, '.env.testcopy');
    if (!existsSync(file)) return {};
    const out = {};
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*(VITE_[A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m) out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
    return out;
  };
  const results = [];
  const appDirs = {
    dominion: 'admin',
    fleet: 'fleet',
    driver: 'driver',
    plug: 'plug',
  };
  for (const app of APP_PORTS) {
    const dir = join(ROOT, 'apps', appDirs[app.name]);
    const fleetEnv = app.name === 'driver' || app.name === 'plug'
      ? loadEnv('testcopy', join(ROOT, 'apps', 'fleet'), 'VITE_')
      : {};
    const appEnv = loadEnv('testcopy', dir, 'VITE_');
    const url = (appEnv.VITE_SUPABASE_URL || fleetEnv.VITE_SUPABASE_URL || '').trim();
    const configOk = url === 'http://127.0.0.1:54321';
    let httpOk = false;
    try {
      const res = await fetch(app.url);
      httpOk = res.ok;
    } catch {
      httpOk = false;
    }
    results.push({
      app: app.name,
      ok: configOk && httpOk,
      detail: `env=${url || '(missing)'} http=${httpOk ? 'ok' : 'down'}`,
    });
  }
  return results;
}

async function main() {
  const { base, anonKey } = localKeys();
  const authResults = [];

  for (const acct of ACCOUNTS) {
    try {
      const token = acct.mfa
        ? await signInWithMfa(base, anonKey, acct.email, acct.password, acct)
        : (await signInPassword(base, anonKey, acct.email, acct.password)).access_token;
      const meta = jwtPayload(token).app_metadata || {};
      const role = meta.role || meta.roles?.[0];
      const loginStepError = await appLoginStep(base, anonKey, acct, token);
      const ok = role === acct.role && loginStepError === null;
      authResults.push({
        email: acct.email,
        app: acct.app,
        ok,
        role: role || '(none)',
        expected: acct.role,
        ...(loginStepError ? { appLogin: loginStepError } : { appLogin: 'ok' }),
      });
    } catch (err) {
      authResults.push({ email: acct.email, ok: false, error: String(err) });
    }
  }

  const appResults = await checkAppsPointLocal();

  console.log(JSON.stringify({ authResults, appResults }, null, 2));

  const failed = authResults.some((r) => !r.ok) || appResults.some((r) => !r.ok);
  process.exit(failed ? 1 : 0);
}

main();
