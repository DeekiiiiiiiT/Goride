#!/usr/bin/env node
/**
 * Stop ONE test-copy slot: its apps, its edge functions server and its Supabase containers.
 * The fake data stays in the slot's Docker volume, and the "who's using it" note is cleared.
 *
 *   pnpm testcopy:stop             slot a
 *   pnpm testcopy:stop --slot=b    slot b
 *   --take                         stop it even if another worktree holds it
 *
 * Never touches another slot: `supabase stop` always gets this slot's --project-id.
 */
import { readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { APP_LINKS, SLOT, cliEnv, supabaseCli } from './lib/testcopyLocal.mjs';
import { clearHolder, guardSlot, killSlotFunctionsServe, portOpen } from './lib/testcopySlots.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const isWin = process.platform === 'win32';
const take = process.argv.includes('--take');
const stateFile = join(SLOT.dir, 'pids.json');
// Only this slot's own app ports. The owner's normal apps (3000, 3001, 5173, …) are never touched.
const WATCH_PORTS = APP_LINKS.map((a) => a.port);

guardSlot(SLOT, root, `stop slot ${SLOT.label}`, { take });

function killPid(pid) {
  if (!pid) return;
  try {
    if (isWin) {
      spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', shell: true });
    } else {
      process.kill(pid, 'SIGTERM');
    }
  } catch {
    /* ignore */
  }
}

function killByPort(port) {
  if (isWin) {
    spawnSync('npx', ['--yes', 'kill-port', String(port)], { cwd: root, stdio: 'ignore', shell: true });
  } else {
    spawnSync('fuser', ['-k', `${port}/tcp`], { stdio: 'ignore' });
  }
}

// This slot's processes, then the old-style state file of a slot-a copy started before slots.
for (const file of [stateFile, ...(SLOT.id === 'a' ? [join(root, '.testcopy', 'pids.json')] : [])]) {
  try {
    const state = JSON.parse(readFileSync(file, 'utf8'));
    for (const entry of state.children || []) killPid(entry.pid);
  } catch {
    /* no state file */
  }
}

for (const port of WATCH_PORTS) killByPort(port);
killSlotFunctionsServe(SLOT);

const cli = supabaseCli();
// --project-id always: a bare `supabase stop` could stop a different slot.
spawnSync(cli.cmd, [...cli.pre, 'stop', '--project-id', SLOT.projectId], { cwd: root, stdio: 'inherit', shell: isWin, env: cliEnv() });

rmSync(stateFile, { force: true });
if (SLOT.id === 'a') rmSync(join(root, '.testcopy'), { recursive: true, force: true });
clearHolder(SLOT);

const busy = [];
for (const port of WATCH_PORTS) if (await portOpen(port)) busy.push(port);
if (busy.length) {
  console.error(`Slot ${SLOT.label} stopped, but ports still listening: ${busy.join(', ')}`);
  process.exit(1);
}
console.log(`Test copy slot ${SLOT.label} stopped (fake data kept) and freed. Ports ${WATCH_PORTS[0]}–${WATCH_PORTS[WATCH_PORTS.length - 1]} are free.`);
