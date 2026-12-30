#!/usr/bin/env node
/**
 * Server code that uses something that doesn't exist: a function never imported, a missing file, a wrong
 * number of arguments. These crash only when that line runs, so tests can miss them
 * (fuel "recalculate" crashed this way for weeks). Other type errors are old debt and are not failed here.
 *
 *   node scripts/check-edge-names.mjs
 */
import { execFile, execFileSync } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';
import { cpus } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const functions = join(root, 'supabase', 'functions');
/** Cannot find name, no such export, no such file, did you mean, wrong number of arguments. */
const BROKEN = /^TS(2304|2305|2307|2552|2554|2614|2724|18004)\b/;

const files = execFileSync('git', ['ls-files', '-c', '-o', '--exclude-standard', '--', '*.ts', '*.tsx'], { cwd: functions, encoding: 'utf8' })
  .split(/\r?\n/)
  // Roam Rush (delivery) isn't being worked on now.
  .filter((f) => f && !f.startsWith('delivery/') && !/\.(test|testkit)\.tsx?$/.test(f) && !/^(fleet-[a-z]+)\/index\.ts$/.test(f));
const size = Math.ceil(files.length / Math.min(4, Math.max(1, cpus().length)));
const parts = Array.from({ length: Math.ceil(files.length / size) }, (_, i) => files.slice(i * size, (i + 1) * size));

const run = (part) => new Promise((done, fail) => {
  // Deno answers 1 when there are type errors: that is read below. Anything else means it never ran.
  execFile('deno', ['check', '--no-lock', '--node-modules-dir=none', ...part], { cwd: functions, maxBuffer: 1 << 28 }, (err, out, errOut) => {
    if (err && err.code !== 1) return fail(err);
    done(stripVTControlCharacters(`${out}\n${errOut}`));
  });
});

const broken = new Set();
let checked = 0;
for (const text of await Promise.all(parts.map(run))) {
  if (/^Check /m.test(text)) checked += 1;
  let message = '';
  for (const line of text.split(/\r?\n/)) {
    if (/^TS\d+/.test(line)) message = line;
    const at = /^\s+at .*supabase\/functions\/(.+:\d+):\d+/.exec(line);
    if (at && BROKEN.test(message)) broken.add(`${at[1]}  ${message}`);
  }
}
if (checked !== parts.length) {
  console.error(`Only ${checked} of ${parts.length} parts were checked.`);
  process.exit(1);
}
for (const b of [...broken].sort()) console.log(b);
console.log(`${files.length} server files checked, ${broken.size} use something that doesn't exist.`);
process.exit(broken.size ? 1 : 0);
