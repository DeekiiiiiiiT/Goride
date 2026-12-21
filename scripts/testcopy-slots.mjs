#!/usr/bin/env node
/**
 * List every test-copy slot: free or held (by which worktree and branch), running or stopped, links.
 *
 *   pnpm testcopy:slots
 *
 * Read-only. Claim a free slot with `pnpm testcopy --slot=<id>`, free it with `pnpm testcopy:stop --slot=<id>`.
 */
import { existsSync } from 'node:fs';
import { SLOT_IDS, describeHolder, getSlot, portOpen, readHolder, slotRunning } from './lib/testcopySlots.mjs';

for (const id of SLOT_IDS) {
  const slot = getSlot(id);
  const holder = readHolder(slot);
  const db = slotRunning(slot);
  const up = [];
  for (const a of slot.apps) up.push((await portOpen(a.port)) ? a.port : null);
  const appsUp = up.filter(Boolean).length;
  let state;
  if (holder) state = `HELD by ${describeHolder(holder)}`;
  else if (db) state = 'RUNNING with no note (started before slots: treat as in use)';
  else state = 'FREE';
  console.log(`Slot ${slot.label}  ${state}`);
  console.log(
    `  database ${db ? 'running' : 'stopped'} (${slot.projectId}, ${slot.apiUrl}), apps up ${appsUp} of ${slot.apps.length}, ` +
      `logins ${existsSync(slot.loginsFile) ? slot.loginsFile : '(none yet)'}`,
  );
  console.log(`  ${slot.apps.map((a) => `${a.app} http://127.0.0.1:${a.port}${up.includes(a.port) ? '' : ' (down)'}`).join(' | ')}`);
  console.log('');
}
console.log('Claim a free slot: pnpm testcopy --slot=<a|b|c> --built   Free it when done: pnpm testcopy:stop --slot=<a|b|c>');
