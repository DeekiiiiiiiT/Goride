#!/usr/bin/env node
/**
 * Start the LOCAL test copy: Supabase in Docker (fake data only), the edge functions, and the four
 * focus apps on their own ports. Nothing here can reach the live project.
 *
 *   pnpm testcopy            start slot a (apps in dev mode)
 *   pnpm testcopy --slot=b   start slot b instead (a, b or c; see scripts/lib/testcopySlots.mjs).
 *                            Claims the slot for this worktree; refuses if another worktree holds it
 *                            (--take to take it over). pnpm testcopy:slots lists every slot.
 *   pnpm testcopy --built    build the apps once and serve the built copy (use in a git worktree,
 *                            where Fleet's dev server cannot start)
 *   pnpm testcopy --only=fleet,driver   start only some apps
 *   pnpm testcopy:reset      wipe + rebuild the fake data
 *   pnpm testcopy:code       Dominion 6-digit code
 *   pnpm testcopy:stop       stop the slot (data kept) and free it
 *
 * Links: slot a Dominion 5180, Roam Fleet 5181, Roam Driver 5182, Roam Plug 5183, Roam Plug Partners 5184; slot b 5190-5194;
 * slot c 5200-5204. Logins: private file %USERPROFILE%\.roam-testcopy\logins.json (slot a),
 * logins-b.json, logins-c.json (never in the repo).
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  APP_LINKS,
  DB_CONTAINER,
  LOCAL_API_URL,
  SLOT,
  TESTCOPY_ACCOUNTS,
  applyLogins,
  cliEnv,
  ensureLogins,
  isWin,
  localSql,
  localStatus,
  printLogins,
  slotCmd,
  supabaseCli,
  writeAppEnvFiles,
} from './lib/testcopyLocal.mjs';
import { keepJobsLocal } from './lib/testcopyJobs.mjs';
import { guardSlot, killSlotFunctionsServe, writeHolder } from './lib/testcopySlots.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pnpm = isWin ? 'pnpm.cmd' : 'pnpm';
// Per-slot state outside every worktree: %USERPROFILE%\.roam-testcopy\slots\<slot>\
const stateDir = SLOT.dir;
const stateFile = join(stateDir, 'pids.json');
const args = process.argv.slice(2);
const built = args.includes('--built');
const take = args.includes('--take');
const onlyArg = args.find((a) => a.startsWith('--only='));
const only = onlyArg ? onlyArg.slice('--only='.length).split(',').map((s) => s.trim().toLowerCase()) : null;

const SUPABASE_START_EXCLUDE =
  'realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,logflare,vector,supavisor';

/** Fleet edge functions whose index.ts is a prebuilt bundle (scripts/build-edge-bundle.mjs). */
const BUNDLE_TARGETS = ['fleet-core', 'fleet-fuel', 'fleet-toll', 'fleet-ops', 'fleet-claims', 'fleet-pay'];

/**
 * Bundles to build before serving: only those git does not track (or that are missing). Tracked
 * bundles are the committed, deployed ones; rebuilding them would leave changed files in the
 * checkout (and block the main folder's `git pull --ff-only`). Every other function is served as is.
 */
function bundlesToBuild() {
  return BUNDLE_TARGETS.filter((name) => {
    const rel = `supabase/functions/${name}/index.ts`;
    if (!existsSync(join(root, rel))) return true;
    const tracked = spawnSync('git', ['ls-files', '--error-unmatch', rel], { cwd: root, stdio: 'ignore' });
    return tracked.status !== 0;
  });
}

/**
 * Real outside-service keys (AI pictures, Cloudflare R2 storage). OFF by default: R2 is the LIVE
 * storage, so a test click could write into it. Opt in for one run with TESTCOPY_REAL_KEYS=1.
 * Values are never printed.
 */
const PASS_THROUGH_KEYS = [
  'GEMINI_API_KEY',
  'R2_ACCOUNT_ID',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_PUBLIC_BASE_URL',
  'R2_BUCKET_PUBLIC',
  'R2_BUCKET_PRIVATE',
];

function ownerKeysFromEnvLocal() {
  if (process.env.TESTCOPY_REAL_KEYS !== '1') return [];
  const file = join(root, '.env.local');
  if (!existsSync(file)) return [];
  const lines = [];
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = raw.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && PASS_THROUGH_KEYS.includes(m[1]) && m[2].trim()) lines.push(`${m[1]}=${m[2].trim()}`);
  }
  return lines;
}

/**
 * The document readers. OFF by default: a stand-in answers (scripts/testcopy-reader.mjs) and nothing is paid. With
 * TESTCOPY_REAL_READER=1 the real, PAID readers read the booklets; storage stays on this computer. Keys: this command's
 * own settings, then supabase/functions/.env (never in the repo). Values are never printed.
 */
function readerLines() {
  if (process.env.TESTCOPY_REAL_READER !== '1') {
    return [`MANUAL_LOCAL_READER=http://host.docker.internal:${SLOT.filesPort}`, 'DEEPSEEK_API_KEY=testcopy-stand-in'];
  }
  const file = join(root, 'supabase', 'functions', '.env');
  const text = existsSync(file) ? readFileSync(file, 'utf8').replace(/^\uFEFF/, '') : '';
  return ['DEEPSEEK_API_KEY', 'GEMINI_API_KEY'].map((name) => {
    const value = (process.env[name] || text.match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1] || '').trim();
    if (!value) fail(`TESTCOPY_REAL_READER=1 needs ${name} in supabase/functions/.env.`);
    return `${name}=${value}`;
  });
}

/** The local database's cron key, so its pg_cron calls are accepted by the served functions. */
function localCronSecretLine() {
  try {
    let v = localSql("select value from private.fleet_ops_secrets where name = 'fleet_cron_secret'");
    if (v.length < 8) {
      // A fresh test copy has none: make a local-only one, so cron-run routes (the fuel photo
      // reader, drains) can be started on this computer. Never a real secret.
      const made = `testcopy-cron-${randomBytes(16).toString('hex')}`;
      localSql(
        `insert into private.fleet_ops_secrets (name, value, updated_at) values ('fleet_cron_secret', '${made}', now()) on conflict (name) do nothing`,
      );
      v = localSql("select value from private.fleet_ops_secrets where name = 'fleet_cron_secret'");
    }
    return v.length >= 8 ? [`FLEET_CRON_SECRET=${v}`] : [];
  } catch {
    return [];
  }
}

/** Signs links to private files on this computer only, so a receipt link can be checked. Uploads stay off without the storage keys. */
function localFileLinkLine() {
  return `FILE_LINK_SECRET=testcopy-${randomBytes(16).toString('hex')}`;
}

const children = [];

function fail(message) {
  console.error(message);
  process.exit(1);
}

function run(cmd, cmdArgs, label = `${cmd} ${cmdArgs.join(' ')}`, tries = 1, env = cliEnv()) {
  for (let i = 1; i <= tries; i++) {
    const r = spawnSync(cmd, cmdArgs, { cwd: root, stdio: 'inherit', shell: isWin, env });
    if (r.status === 0) return;
    // Windows sometimes blocks esbuild's temp files ("Access is denied"). Test builds minify with terser
    // (esbuild's minify step hits it on Dominion's big files); a second try covers the rest.
    if (i < tries) console.error(`${label} failed; trying once more…`);
  }
  fail(`testcopy failed while running ${label}.`);
}

function spawnBg(label, cmd, cmdArgs, cwd = root, env = cliEnv()) {
  const child = spawn(cmd, cmdArgs, { cwd, stdio: 'ignore', shell: isWin, detached: !isWin, env });
  children.push({ label, pid: child.pid, cmd, args: cmdArgs });
  return child;
}

async function waitForHttp(url, timeoutMs = 240_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url, { method: 'GET' });
      if (res.status === 503) {
        await new Promise((r) => setTimeout(r, 1000));
        continue;
      }
      if (res.ok || res.status === 404 || res.status === 401 || res.status === 405) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  fail(`testcopy timed out waiting for ${url}.`);
}

function saveState() {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(stateFile, JSON.stringify({ slot: SLOT.id, worktree: root, startedAt: new Date().toISOString(), children }, null, 2), 'utf8');
}

const wanted = (folder, name) => !only || only.some((o) => folder.includes(o) || name.toLowerCase().includes(o));

/** Stop this slot's apps left over from an earlier start (its own ports only; with --only, only those apps). */
function killOldApps() {
  try {
    const old = JSON.parse(readFileSync(stateFile, 'utf8'));
    for (const c of old.children || []) {
      const app = APP_LINKS.find((a) => a.folder === c.label);
      if (!app || !c.pid || !wanted(app.folder, app.app)) continue;
      if (isWin) spawnSync('taskkill', ['/PID', String(c.pid), '/T', '/F'], { stdio: 'ignore', shell: true });
      else {
        try {
          process.kill(c.pid, 'SIGTERM');
        } catch {
          /* gone */
        }
      }
    }
  } catch {
    /* no earlier start */
  }
  // The slot's file store starts again on every start.
  if (isWin) spawnSync('npx', ['--yes', 'kill-port', String(SLOT.filesPort)], { cwd: root, stdio: 'ignore', shell: true });
  else spawnSync('fuser', ['-k', `${SLOT.filesPort}/tcp`], { stdio: 'ignore' });
  for (const a of APP_LINKS) {
    if (!wanted(a.folder, a.app)) continue;
    if (isWin) spawnSync('npx', ['--yes', 'kill-port', String(a.port)], { cwd: root, stdio: 'ignore', shell: true });
    else spawnSync('fuser', ['-k', `${a.port}/tcp`], { stdio: 'ignore' });
  }
}

function dockerReady() {
  const r = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8' });
  return r.status === 0 && (r.stdout || '').trim().length > 0;
}

async function main() {
  if (!dockerReady()) {
    fail('Docker Desktop is not running. Open Docker Desktop, wait for it to say "running", then run pnpm testcopy again.');
  }
  // Who's using it: refuse when another worktree holds this slot, then claim it for this worktree.
  guardSlot(SLOT, root, `load this worktree's code into slot ${SLOT.label}`, { take });
  const note = writeHolder(SLOT, root);
  console.error(`Slot ${SLOT.label} (${SLOT.projectId}) is now held by ${note.worktree} (branch ${note.branch}).`);
  const cli = supabaseCli();

  console.error(`Starting local Supabase (test copy slot ${SLOT.label}, project ${SLOT.projectId})…`);
  run(cli.cmd, [...cli.pre, 'start', '-x', SUPABASE_START_EXCLUDE], 'supabase start');
  await waitForHttp(`${LOCAL_API_URL}/rest/v1/`);

  const status = localStatus(root);
  if (!status || !String(status.API_URL || '').startsWith(LOCAL_API_URL)) {
    fail('Local Supabase did not report a 127.0.0.1 address; refusing to continue.');
  }

  // Scheduled jobs call this slot, never live. Before the cron key is made, so no job can run first.
  try {
    keepJobsLocal({ realKeys: ownerKeysFromEnvLocal().length > 0 || process.env.TESTCOPY_REAL_READER === '1' });
  } catch (err) {
    fail(`Could not point the scheduled jobs at this computer: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Safe settings for every app (local address + local key only, error reporting off).
  const appEnvs = writeAppEnvFiles(root, status);

  // Private test logins (passwords made on this computer, never in the repo).
  const { file, data } = ensureLogins();
  let accounts = 0;
  try {
    accounts = applyLogins(data);
  } catch (err) {
    accounts = 0;
    console.error(`Could not set the test logins: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Stop only THIS slot's old functions server and apps (never another slot's).
  killSlotFunctionsServe(SLOT);
  killOldApps();
  mkdirSync(stateDir, { recursive: true });
  const functionsEnvFile = join(stateDir, 'functions.env');
  const ownerKeys = ownerKeysFromEnvLocal();
  writeFileSync(
    functionsEnvFile,
    [
      // Local-only values the edge functions refuse to start without (test values, never real ones).
      'PLUG_USER_HASH_PEPPER=testcopy-local-only-pepper',
      'PARTS_SOURCING_DRAIN_SECRET=testcopy-local-drain-secret',
      // rides refuses to start without it (Roam Driver home: active ride, earnings, permissions).
      'ROAM_RIDES_QUOTE_SECRET=testcopy-local-quote-secret',
      // No SUPABASE_* lines: the CLI drops them. Functions find the local server key themselves
      // (supabase/functions/_shared/serviceKey.ts, local stack only); the public key comes from
      // ROAM_PUBLISHABLE_KEY, the LOCAL stack's own publishable key.
      `ROAM_PUBLISHABLE_KEY=${status.PUBLISHABLE_KEY || status.ANON_KEY}`,
      // Fuel records are sealed with this key; without it no fill can be approved. Fake, and fixed so
      // seals made on an earlier start still check out. Never the live key.
      'AUDIT_HMAC_SECRET=testcopy-only-audit-key-not-a-real-secret',
      // Renters' licence numbers are coded with this. Fake and fixed, so numbers saved on an earlier start still open.
      'RENTAL_LICENCE_KEY=testcopy-only-licence-key-not-a-real-secret',
      ...localCronSecretLine(),
      localFileLinkLine(),
      // Roam Plug Partners' photos go to this slot's own file store, never the live one.
      `PARTNERS_LOCAL_FILES=http://host.docker.internal:${SLOT.filesPort}`,
      // Catalogue drawings (private) go to the same store.
      `CATALOGUE_LOCAL_FILES=http://host.docker.internal:${SLOT.filesPort}`,
      ...readerLines(),
      'PLAN_CACHE_MS=1500',
      ...ownerKeys,
    ].join('\n') + '\n',
    'utf8',
  );
  if (ownerKeys.length) {
    console.error(`TESTCOPY_REAL_KEYS=1: using ${ownerKeys.map((l) => l.split('=')[0]).join(', ')} from .env.local (live services!).`);
  }

  spawnBg('files', 'node', [`"${join(root, 'scripts', 'testcopy-files.mjs')}"`, String(SLOT.filesPort), `"${join(stateDir, 'files')}"`]);
  await waitForHttp(`http://127.0.0.1:${SLOT.filesPort}/`);

  const toBuild = bundlesToBuild();
  if (toBuild.length) {
    console.error(`Building edge function bundles (${toBuild.join(', ')})…`);
    const bundle = spawnSync(process.execPath, [join(root, 'scripts', 'build-edge-bundle.mjs'), ...toBuild], { cwd: root, stdio: 'inherit' });
    if (bundle.status !== 0) fail('testcopy failed while building the edge function bundles.');
  }

  console.error('Serving edge functions…');
  spawnBg('functions', cli.cmd, [...cli.pre, 'functions', 'serve', '--no-verify-jwt', '--env-file', functionsEnvFile]);
  await new Promise((r) => setTimeout(r, 8000));
  await waitForHttp(`${LOCAL_API_URL}/functions/v1/fleet-core`);

  const apps = APP_LINKS.filter((a) => wanted(a.folder, a.app));
  for (const app of apps) {
    const appDir = join(root, 'apps', app.folder);
    // Slot b/c settings reach vite as process env (they beat every .env file); slot a uses .env.testcopy.
    const appEnv = SLOT.id === 'a' ? process.env : { ...process.env, ...appEnvs[app.folder], TESTCOPY_SLOT: SLOT.id };
    if (built) {
      console.error(`Building ${app.app} (test mode, slot ${SLOT.label})…`);
      run(pnpm, ['--filter', app.filter, 'exec', 'vite', 'build', '--mode', 'testcopy', '--outDir', SLOT.buildDir, '--emptyOutDir', '--minify', 'terser'], `${app.app} build`, 2, appEnv);
      console.error(`Serving ${app.app} on http://127.0.0.1:${app.port}…`);
      spawnBg(app.folder, pnpm, ['exec', 'vite', 'preview', '--mode', 'testcopy', '--outDir', SLOT.buildDir, '--host', '127.0.0.1', '--port', String(app.port), '--strictPort'], appDir, appEnv);
    } else if (SLOT.id === 'a') {
      console.error(`Starting ${app.app} on http://127.0.0.1:${app.port}…`);
      spawnBg(app.folder, pnpm, ['--filter', app.filter, 'run', 'dev:testcopy']);
    } else {
      console.error(`Starting ${app.app} on http://127.0.0.1:${app.port}…`);
      spawnBg(app.folder, pnpm, ['exec', 'vite', '--mode', 'testcopy', '--host', '127.0.0.1', '--port', String(app.port), '--strictPort'], appDir, appEnv);
    }
  }

  saveState();

  for (const app of apps) {
    await waitForHttp(`http://127.0.0.1:${app.port}/`);
  }

  console.log(`\nTest copy slot ${SLOT.label} is running (database container: ${DB_CONTAINER}), held by this worktree.`);
  if (accounts < TESTCOPY_ACCOUNTS.length) {
    console.log(`The fake company is not loaded yet. Run once: ${slotCmd('testcopy:reset')}`);
  }
  printLogins(file, data);
  console.log(`Stop it and free the slot: ${slotCmd('testcopy:stop')}\n`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
