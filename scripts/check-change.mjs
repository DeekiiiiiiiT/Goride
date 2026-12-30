#!/usr/bin/env node
// Catches the quiet ways a change can lower the bar: a silenced warning, a skipped or deleted test, fewer checks in a
// test, unfinished code, or an automatic check that was removed or made optional.
// Usage: node tools/check-change.mjs [--base origin/main]      run it inside the app's working copy
// It compares everything since the branch left the base: commits, uncommitted edits and new files.
// Exit 0 = clean, 1 = something was lowered, 2 = it could not run (never read a 2 as a pass).
//
// On purpose? Say so in a commit message on the branch, one line each:   Guard-ok: <rule> <file> - <reason>
// Accepted ones are still printed, so the owner and the checker see them.
// Idea from addyosmani/agent-skills (MIT), rewritten: see core/skills/SOURCES.md.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const stop = (why) => { console.error('Could not check this change: ' + why); process.exit(2); };
let base = 'origin/main';
for (let args = process.argv.slice(2); args.length;) {
  const [key, value] = args[0].startsWith('--base=') ? ['--base', args.shift().slice(7)] : [args.shift(), args.shift()];
  if (key !== '--base' || !value) stop('use it as: check-change.mjs --base <branch>');
  base = value;
}
const git = (...args) => {
  try { return execFileSync('git', ['-c', 'core.quotepath=off', ...args], { encoding: 'utf8', maxBuffer: 1 << 29, stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch { return null; }
};
const top = git('rev-parse', '--show-toplevel')?.trim();
if (!top) stop('this is not a git folder');
process.chdir(top);
const from = git('merge-base', base, 'HEAD')?.trim();
if (!from) stop(`no shared history with ${base} (fetch it first; on CI, check out the full history)`);
const diff = git('diff', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', '-M', '--unified=0', from, '--');
const names = git('diff', '--name-status', '-M', '-z', from, '--');
const fresh = git('ls-files', '--others', '--exclude-standard', '-z');
const messages = git('log', '--format=%B', from + '..HEAD');
if (diff === null || names === null || fresh === null || messages === null) stop('git could not compare the change');

// ---- read the change -------------------------------------------------------------------------------------------
const added = [], removed = [], cuts = [], deleted = new Set(), renamed = [];
for (let n = names.split('\0'); n.length > 1;) {
  const kind = n.shift();
  if (/^[RC]/.test(kind)) { const old = n.shift(), now = n.shift(); if (kind[0] === 'R') renamed.push([old, now]); }
  else { const f = n.shift(); if (kind === 'D') deleted.add(f); }
}
let file = '', old = '', header = false, a = 0, b = 0;
const name = (s) => s.slice(4).replace(/\t$/, '').replace(/^[ab]\//, '');
for (const line of diff.split('\n')) {
  const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
  if (line.startsWith('diff --git ')) header = true;
  else if (hunk) {
    header = false; a = +hunk[1]; b = +hunk[3];
    if (hunk[2] !== '0') cuts.push({ file, line: b, size: +(hunk[4] ?? 1) }); // where lines went away
  } else if (header && line.startsWith('--- ')) old = name(line);
  else if (header && line.startsWith('+++ ')) { file = name(line); if (file === '/dev/null') file = old; }
  else if (header) continue;
  else if (line[0] === '+') added.push({ file, line: b++, text: line.slice(1) });
  else if (line[0] === '-') removed.push({ file, line: a++, text: line.slice(1) });
}
for (const f of fresh.split('\0').filter(Boolean)) {
  let text;
  try { text = readFileSync(f, 'utf8'); } catch { continue; /* a folder link, or a file that just went away */ }
  if (!text.includes('\0')) text.split(/\r?\n/).forEach((t, n) => added.push({ file: f, line: n + 1, text: t }));
}

// ---- the rules -------------------------------------------------------------------------------------------------
const isCode = (f) => /\.([cm]?[jt]sx?|vue|svelte|py|rb|go|rs|java|kt|swift|cs|php|sql|css|scss|sh|ps1|ya?ml|toml)$/i.test(f) && !/(^|\/)node_modules\/|\.min\./.test(f);
const isTest = (f) => /\.(test|spec|check)\.[cm]?[jt]sx?$|(^|\/)(__tests__|e2e)\/.*\.[cm]?[jt]sx?$|(^|\/)test_[^/]*\.py$|_test\.(py|go)$|(^|\/)supabase\/tests\/.*\.sql$/.test(f);
const isFlow = (f) => /^\.github\/workflows\/.*\.ya?ml$/.test(f);
const isTypes = (f) => /(^|\/)tsconfig[^/]*\.json$/.test(f);
const isLint = (f) => /(^|\/)(eslint\.config\.[cm]?[jt]s|\.eslintrc[^/]*|biome\.jsonc?|\.oxlintrc\.json)$/.test(f);
const isPackage = (f) => /(^|\/)package\.json$/.test(f);
const isNote = (t) => /^\s*(\/\/|\/\*|\*|--|#|\{\/\*)/.test(t);

const SILENCED = /(\/\/|\/\*|#|--|<!--)[\s*]*(@ts-(ignore|nocheck|expect-error)|eslint-disable|biome-ignore|oxlint-disable|deno-lint-ignore|istanbul ignore|[cv]8 ignore|noqa|type:\s*ignore|nosemgrep|gitleaks:allow)/;
const SKIPPED = /\b(it|test|describe|suite)(\.\w+)*\.(skip|only|todo|fixme|fail|fails|skipIf|runIf)\b|\b(xit|xdescribe|xtest|fit|fdescribe)\s*\(\s*['"\x60]|@pytest\.mark\.(skip|xfail)|\bt\.Skip\(|\bignore:\s*true|\bonly:\s*true/;
// Skipping only in some cases, with the reason written, is honest: test.skip(size !== 'phone', 'phones only')
const EXPLAINED = /\.(skip|fixme)\(\s*(?!['"\x60(]|true\b|async\b|function\b).+,\s*(['"\x60]).{6,}?\2\s*\)/g;
const UNFINISHED = /(\/\/|\/\*)\s*(TODO|FIXME|HACK)\b|(^|\s)(#|--|\*)\s+(TODO|FIXME|HACK)\b|throw new \w*Error\(\s*['"\x60][^'"\x60]*[Nn]ot (yet )?implemented|raise NotImplemented[E]rror/;
const SWALLOWED = /\bcatch\s*(\([^)]*\))?\s*\{\s*\}|\.catch\(\s*(async\s*)?(\([^)]*\)|\w+)\s*=>\s*(\{\s*\}|undefined|null)\s*\)|\bexcept[^:\n]*:\s*pass\b|\bexception\s+when\s+others\s+then\s+null\b(?![ \t]*;?[ \t]*--)/gi;
const OPTIONAL = /continue-on-error:\s*true|^\s*(-\s*)?if:\s*(false|\$\{\{\s*false\s*\}\})\s*$|\|\|\s*(true|exit 0|:|echo\b(?!.*\bexit [1-9]).*)\s*['"]?,?\s*$|--passWithNoTests|--no-verify/;
const PROOF = /\b(expect|assert\w*|t\.(ok|is|equal|same))\s*[.(]|\bselect\s+(ok|is|isnt|results_eq|throws_ok|lives_ok)\s*\(/gi;
// Database and Python tests check things with these words instead.
const PROOF_WORDS = /\braise\s+exception\b|\bassert\s+(?!\()/gi;
const CHECKS = /test|lint|type|tsc|check|verif|assert|audit|scan|leak|valid|smoke|e2e|contract|parity|\bbuild\b/i;

const SAY = {
  'silenced-warning': 'a warning was switched off instead of fixed',
  'skipped-test': 'a test was skipped, or one test was set to run alone',
  'deleted-test': 'a test file was deleted, or renamed so it no longer runs',
  'weaker-test': 'a test checks fewer things than before',
  'unfinished-code': 'the code says it is not finished',
  'hidden-error': 'an error is caught and thrown away with no reason given',
  'optional-check': 'an automatic check may now fail without stopping anything',
  'removed-check': 'an automatic check was taken out',
  'relaxed-rule': 'a rule was relaxed or removed in the settings',
};
const found = [];
const flag = (rule, f, line) => found.push({ rule, file: f, line });

// Code that only moved is not a new problem: an added line cancels one identical removed line. A silencer standing on
// its own line has moved only if the line it covers moved with it.
const key = (list, n) => {
  const l = list[n], t = l.text.trim(), next = list[n + 1];
  if (!(SILENCED.test(t) && isNote(t))) return t;
  return next?.file === l.file && next.line === l.line + 1 ? t + '\n' + next.text.trim() : t + '\n' + l.file;
};
const gone = new Map();
removed.forEach((l, n) => { const k = key(removed, n); if (k) gone.set(k, [...(gone.get(k) ?? []), l]); });
const news = added.filter((l, n) => !gone.get(key(added, n))?.shift());
const lost = [...gone.values()].flat(); // removed, and not found anywhere else in the change

for (const l of news) {
  if ((isFlow(l.file) || isPackage(l.file)) && !/^\s*#/.test(l.text) && OPTIONAL.test(l.text)) flag('optional-check', l.file, l.line);
  if (!isCode(l.file)) continue;
  if (SILENCED.test(l.text)) flag('silenced-warning', l.file, l.line);
  if (UNFINISHED.test(l.text)) flag('unfinished-code', l.file, l.line);
  if (isTest(l.file) && !isNote(l.text) && SKIPPED.test(l.text.replace(EXPLAINED, ''))) flag('skipped-test', l.file, l.line);
}

// Swallowed errors are read in the finished file: the change may have added the empty catch, or emptied a good one.
const touched = new Set([...news, ...cuts].map((l) => l.file));
for (const f of touched) {
  if (!isCode(f) || deleted.has(f)) continue;
  let text;
  try { text = readFileSync(f, 'utf8'); } catch { stop('could not read ' + f); }
  const mine = news.filter((l) => l.file === f && /catch|except|then\s+null/i.test(l.text)), holes = cuts.filter((c) => c.file === f);
  for (const m of text.matchAll(SWALLOWED)) {
    const start = text.slice(0, m.index).split('\n').length, end = start + m[0].split('\n').length - 1;
    const emptied = holes.some((c) => (c.size ? c.line > start && c.line + c.size - 1 <= end : c.line >= start && c.line < end));
    if (emptied || mine.some((l) => l.line >= start && l.line <= end)) flag('hidden-error', f, start);
  }
}

// Files that went away, or were renamed so that nothing runs them any more.
for (const [was, now] of [...[...deleted].map((f) => [f, '']), ...renamed]) {
  if (isTest(was) && !isTest(now)) flag('deleted-test', was);
  if (isFlow(was) && !isFlow(now)) flag('removed-check', was);
  if ((isLint(was) && !isLint(now)) || (isTypes(was) && !isTypes(now))) flag('relaxed-rule', was);
}

const of = (list, f) => list.filter((l) => l.file === f && !isNote(l.text)).map((l) => l.text);
const proofs = (lines, f) => lines.reduce((n, t) => n + (t.match(PROOF)?.length ?? 0) + (/\.(sql|py)$/.test(f) ? t.match(PROOF_WORDS)?.length ?? 0 : 0), 0);
// Lines of a workflow that run a check: "run: x", "uses: x", and the lines inside a "run: |" block.
const steps = (lines) => lines.map((t) => /^\s*(?:-\s*)?(?:run|uses):\s*(.*)$/.exec(t)?.[1] ?? (/^\s*(-\s*)?[\w-]+:(\s|$)/.test(t) ? '' : t.trim()))
  .filter((t) => !/^['"]?echo\b/.test(t) && CHECKS.test(t.replace(/actions\/checkout/g, ''))).length;
const starts = (lines) => lines.filter((t) => /^\s*(on:.*)?\b(pull_request|push)\b/.test(t)).length;
const scripts = (lines) => new Set(lines.flatMap((t) => [...t.matchAll(/"((?:test|lint|type|check|verify)[\w:.-]*)"\s*:\s*"/g)].map((m) => m[1])));
// How strict each rule is: 0 off, 1 warn, 2 error. A bare number counts only for a quoted rule name with a dash or slash.
const levels = (lines) => {
  const out = new Map();
  for (const t of lines) for (const m of t.matchAll(/(?:['"]([@\w/-]+)['"]|([\w-]+))\s*:\s*\[?\s*(?:['"](off|warn|error)['"]|([012])(?=\s*(?:[,\]}]|$)))/g)) {
    if (m[4] && !/[-/]/.test(m[1] ?? '')) continue;
    const rule = m[1] ?? m[2], level = m[4] ? +m[4] : ['off', 'warn', 'error'].indexOf(m[3]);
    out.set(rule, Math.min(level, out.get(rule) ?? 2));
  }
  return out;
};
const strict = (lines, value) => new Set(lines.flatMap((t) => [...t.matchAll(/"(strict\w*|no(?!Emit|Lib|Resolve)[A-Z]\w*|exactOptional\w*)"\s*:\s*(true|false)/g)].filter((m) => m[2] === value).map((m) => m[1])));

const filesBefore = git('ls-tree', '-r', '--name-only', from);
if (filesBefore === null) stop('git could not list the files from before');
const hadLint = filesBefore.split('\n').some(isLint); // a project's first lint setup relaxes nothing
for (const f of new Set([...lost, ...news].map((l) => l.file))) {
  if (deleted.has(f)) continue;
  const before = of(lost, f), after = of(news, f);
  if (isTest(f) && proofs(before, f) > proofs(after, f)) flag('weaker-test', f);
  if (isFlow(f) && (steps(before) > steps(after) || starts(before) > starts(after))) flag('removed-check', f);
  if (isPackage(f) && [...scripts(before)].some((k) => !scripts(after).has(k))) flag('removed-check', f);
  if (isLint(f) && hadLint) {
    const was = levels(before), now = levels(after);
    if ([...was].some(([k, v]) => v > (now.get(k) ?? 0)) || [...now].some(([k, v]) => v === 0 && was.get(k) !== 0)) flag('relaxed-rule', f);
  }
  if (isTypes(f) && ([...strict(before, 'true')].some((k) => !strict(after, 'true').has(k)) || [...strict(after, 'false')].some((k) => !strict(before, 'false').has(k)))) flag('relaxed-rule', f);
}

// The list of old lint findings (ESLint's own file) may shrink, never grow: not for any file, and not for any rule in it.
// A renamed file keeps what it had. Making the list for the first time is fine.
for (const f of new Set([...news, ...lost].map((l) => l.file))) {
  if (!/(^|\/)eslint-suppressions\.json$/.test(f) || deleted.has(f)) continue;
  const text = git('show', from + ':' + f), folder = f.slice(0, f.lastIndexOf('/') + 1);
  if (text === null) continue;
  let was, now;
  try { was = JSON.parse(text); now = JSON.parse(readFileSync(f, 'utf8')); } catch { stop('could not read ' + f); }
  const grew = Object.entries(now).some(([path, rules]) => {
    const source = renamed.find(([, to]) => to === folder + path)?.[0].slice(folder.length) ?? path;
    return Object.entries(rules).some(([rule, { count }]) => count > (was[source]?.[rule]?.count ?? 0));
  });
  if (grew) flag('relaxed-rule', f);
}

// ---- what was agreed, and the answer ---------------------------------------------------------------------------
const agreed = [...messages.matchAll(/^Guard-ok:\s*(\S+)\s+(.+?)\s+-\s+(\S.*)$/gim)].map((m) => ({ rule: m[1], file: m[2], why: m[3].trim() }));
const ok = [], bad = [];
for (const f of found) {
  const yes = agreed.find((g) => g.rule === f.rule && g.file === f.file);
  if (yes) ok.push({ ...f, why: yes.why }); else bad.push(f);
}
const where = (f) => (f.line ? `${f.file}:${f.line}` : f.file);
if (ok.length) {
  console.log(`Agreed on purpose (${ok.length}):`);
  for (const f of ok) console.log(`  ${f.rule}  ${where(f)}  (${f.why})`);
}
if (!bad.length) { console.log('Clean: nothing in this change lowers the bar.'); process.exit(0); }
console.log(`${bad.length} place(s) in this change lower the bar:`);
for (const rule of Object.keys(SAY)) {
  const list = bad.filter((f) => f.rule === rule);
  if (!list.length) continue;
  console.log(`\n${rule}: ${SAY[rule]}`);
  for (const f of list) console.log(`  ${where(f)}`);
}
console.log('\nFix each one. If one is right as it is, add this line to a commit message:\n  Guard-ok: <rule> <file> - <reason>');
process.exit(1);
