/**
 * Test-copy SLOTS: several fully separate local test copies, one per Claude session.
 *
 *   slot a  project Goride    Supabase 54321 (db 54322)   apps 5180-5184   logins.json      (the original test copy)
 *   slot b  project Goride_b  Supabase 54421 (db 54422)   apps 5190-5194   logins-b.json
 *   slot c  project Goride_c  Supabase 54521 (db 54522)   apps 5200-5204   logins-c.json
 *
 * Each slot has its own Docker containers and volumes (named by project id), so its database and
 * fake data never touch another slot. The shared supabase/config.toml is not edited per slot: the
 * Supabase CLI reads SUPABASE_<SECTION>_<KEY> settings from the environment, so slot b/c get their
 * project id, ports and local sign-in origins from `slotEnv()`.
 *
 * Claiming: every slot has a "who's using it" note in %USERPROFILE%\.roam-testcopy\slots\<slot>\holder.json
 * (worktree path, branch, time). Commands that load code into a slot, reset it or stop it refuse when
 * another worktree holds it, unless --take is passed. `pnpm testcopy:slots` lists every slot.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export const SLOT_IDS = ['a', 'b', 'c'];

const APPS = [
  { app: 'Dominion', folder: 'admin', filter: '@roam/admin', offset: 0 },
  { app: 'Roam Fleet', folder: 'fleet', filter: '@roam/fleet', offset: 1 },
  { app: 'Roam Driver', folder: 'driver', filter: '@roam/driver', offset: 2 },
  { app: 'Roam Plug', folder: 'plug', filter: '@roam/plug', offset: 3 },
  { app: 'Roam Plug Partners', folder: 'partners', filter: '@roam/partners', offset: 4 },
];

/** Where slot notes, process ids and the functions env file live (outside every worktree). */
export function testcopyHome() {
  return join(homedir(), '.roam-testcopy');
}

function buildSlot(id) {
  const n = SLOT_IDS.indexOf(id);
  const step = n * 100; // Supabase ports: a 543xx, b 544xx, c 545xx
  const appBase = 5180 + n * 10; // apps: a 5180, b 5190, c 5200
  const apiPort = 54321 + step;
  return {
    id,
    label: id.toUpperCase(),
    projectId: id === 'a' ? 'Goride' : `Goride_${id}`,
    apiPort,
    dbPort: 54322 + step,
    shadowPort: 54320 + step,
    poolerPort: 54329 + step,
    studioPort: 54323 + step,
    inbucketPort: 54324 + step,
    analyticsPort: 54327 + step,
    inspectorPort: 8083 + step,
    apiUrl: `http://127.0.0.1:${apiPort}`,
    /** Roam Plug Partners' photos in this slot (scripts/testcopy-files.mjs). */
    filesPort: appBase + 9,
    dbContainer: id === 'a' ? 'supabase_db_Goride' : `supabase_db_Goride_${id}`,
    apps: APPS.map((a) => ({ ...a, port: appBase + a.offset })),
    loginsFile: id === 'a' ? join(testcopyHome(), 'logins.json') : join(testcopyHome(), `logins-${id}.json`),
    dir: join(testcopyHome(), 'slots', id),
    /** vite build output folder inside each app (slot a keeps the old name). */
    buildDir: id === 'a' ? 'build-testcopy' : `build-testcopy-${id}`,
  };
}

export function getSlot(id = 'a') {
  const s = String(id || 'a').trim().toLowerCase();
  if (!SLOT_IDS.includes(s)) throw new Error(`Unknown test-copy slot "${id}". Use one of: ${SLOT_IDS.join(', ')}.`);
  return buildSlot(s);
}

/** `--slot=b` (or `--slot b`), else TESTCOPY_SLOT, else a. */
export function slotFromArgs(argv = process.argv.slice(2)) {
  let v = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--slot=')) v = argv[i].slice('--slot='.length);
    else if (argv[i] === '--slot' && argv[i + 1]) v = argv[i + 1];
  }
  return getSlot(v || process.env.TESTCOPY_SLOT || 'a');
}

/**
 * Environment for every Supabase CLI call on this slot. Slot a gets nothing extra (it is exactly
 * supabase/config.toml). Slot b/c override the project id, every port, and add their own app
 * origins to the LOCAL sign-in allow list (the live list in config.toml is never edited for this).
 */
export function slotEnv(slot) {
  if (slot.id === 'a') return {};
  const origins = [];
  for (const a of slot.apps) origins.push(`http://localhost:${a.port}/**`, `http://127.0.0.1:${a.port}/**`);
  return {
    SUPABASE_PROJECT_ID: slot.projectId,
    SUPABASE_API_PORT: String(slot.apiPort),
    SUPABASE_DB_PORT: String(slot.dbPort),
    SUPABASE_DB_SHADOW_PORT: String(slot.shadowPort),
    SUPABASE_DB_POOLER_PORT: String(slot.poolerPort),
    SUPABASE_STUDIO_PORT: String(slot.studioPort),
    SUPABASE_INBUCKET_PORT: String(slot.inbucketPort),
    SUPABASE_ANALYTICS_PORT: String(slot.analyticsPort),
    SUPABASE_EDGE_RUNTIME_INSPECTOR_PORT: String(slot.inspectorPort),
    SUPABASE_AUTH_SITE_URL: `http://127.0.0.1:${slot.apps[1].port}`,
    SUPABASE_AUTH_ADDITIONAL_REDIRECT_URLS: origins.join(','),
  };
}

// ---------- who's using it ----------

function norm(p) {
  return resolve(p).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function holderFile(slot) {
  return join(slot.dir, 'holder.json');
}

export function readHolder(slot) {
  const f = holderFile(slot);
  if (!existsSync(f)) return null;
  try {
    return JSON.parse(readFileSync(f, 'utf8'));
  } catch {
    return { worktree: '(unreadable note)', branch: '?', since: '?' };
  }
}

export function currentBranch(root) {
  const r = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '?';
}

export function writeHolder(slot, root) {
  mkdirSync(slot.dir, { recursive: true });
  const note = { slot: slot.id, worktree: resolve(root), branch: currentBranch(root), since: new Date().toISOString() };
  writeFileSync(holderFile(slot), JSON.stringify(note, null, 2) + '\n', 'utf8');
  return note;
}

export function clearHolder(slot) {
  rmSync(holderFile(slot), { force: true });
}

export function describeHolder(h) {
  if (!h) return 'nobody';
  return `${h.worktree} (branch ${h.branch}, since ${h.since})`;
}

/** Is the slot's database container running? */
export function slotRunning(slot) {
  const r = spawnSync('docker', ['inspect', '-f', '{{.State.Running}}', slot.dbContainer], { encoding: 'utf8' });
  return r.status === 0 && r.stdout.trim() === 'true';
}

/**
 * Refuse (exit 1) when another worktree holds the slot, or when it is running with no note at all
 * (started before slots existed: somebody may be using it). `--take` skips the refusal.
 */
export function guardSlot(slot, root, what, { take = false } = {}) {
  const h = readHolder(slot);
  const mine = h && norm(h.worktree) === norm(root);
  if (mine || take) return h;
  if (h) {
    console.error(
      `Slot ${slot.label} is held by ${describeHolder(h)}.\n` +
        `Refusing to ${what}. Pick a free slot (pnpm testcopy:slots), or pass --take only if that session is finished.`,
    );
    process.exit(1);
  }
  if (slotRunning(slot)) {
    console.error(
      `Slot ${slot.label} is running but has no "who's using it" note (it was started before slots existed), ` +
        `so another session may be using it.\nRefusing to ${what}. Pick a free slot (pnpm testcopy:slots), or pass --take if you are sure it is free.`,
    );
    process.exit(1);
  }
  return null;
}

/** Print which slot holds this worktree's work (for read-only commands). */
export function noteSlot(slot, root) {
  const h = readHolder(slot);
  const who = h && norm(h.worktree) === norm(root) ? 'this worktree' : describeHolder(h);
  console.error(`Slot ${slot.label} (${slot.projectId}, ${slot.apiUrl}), held by ${who}.`);
}

/**
 * Stop this slot's `supabase functions serve` only. Each slot's server is started with its env file
 * in %USERPROFILE%\.roam-testcopy\slots\<slot>\, so the command line says which slot it serves.
 * Slot a also stops an old-style server (started before slots, env file inside a worktree), but
 * never one that belongs to slot b or c.
 */
export function killSlotFunctionsServe(slot) {
  const mine = `roam-testcopy[\\\\/]slots[\\\\/]${slot.id}[\\\\/]`;
  const anySlot = 'roam-testcopy[\\\\/]slots[\\\\/]';
  if (process.platform === 'win32') {
    const where =
      slot.id === 'a'
        ? `$_.CommandLine -match 'functions serve' -and ($_.CommandLine -match '${mine}' -or $_.CommandLine -notmatch '${anySlot}')`
        : `$_.CommandLine -match 'functions serve' -and $_.CommandLine -match '${mine}'`;
    spawnSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `Get-CimInstance Win32_Process -Filter "Name='node.exe' OR Name='supabase.exe'" | Where-Object { ${where} } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
      ],
      { stdio: 'ignore' },
    );
  } else {
    const r = spawnSync('pgrep', ['-af', 'functions serve'], { encoding: 'utf8' });
    for (const line of (r.stdout || '').split('\n')) {
      const [pid, ...rest] = line.trim().split(' ');
      const cmd = rest.join(' ');
      if (!pid) continue;
      const ok = new RegExp(mine).test(cmd) || (slot.id === 'a' && !new RegExp(anySlot).test(cmd));
      if (ok) spawnSync('kill', [pid], { stdio: 'ignore' });
    }
  }
}

/** True when something listens on the port (127.0.0.1). */
export async function portOpen(port) {
  const net = await import('node:net');
  return new Promise((done) => {
    const sock = net.connect({ host: '127.0.0.1', port }, () => {
      sock.destroy();
      done(true);
    });
    sock.on('error', () => done(false));
    sock.setTimeout(800, () => {
      sock.destroy();
      done(false);
    });
  });
}
