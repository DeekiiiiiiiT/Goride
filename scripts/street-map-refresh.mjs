#!/usr/bin/env node
/**
 * Makes the Roam apps' map background from today's OpenStreetMap: one file per country in street-map-countries.json, one small
 * file for the whole world seen from far away, and maps.json, which tells the app which ones to read.
 *
 *   node scripts/street-map-refresh.mjs                    make and check the files, for the test copy (~/.roam-testcopy/maps)
 *   node scripts/street-map-refresh.mjs --out=<folder>     put them somewhere else
 *   node scripts/street-map-refresh.mjs --upload           and send them to the live storage. Only with the owner's yes.
 *
 * A new country: add its code and its box [west, south, east, north] to street-map-countries.json, then run it. No app change.
 * --upload needs the AWS command line, and R2_ACCOUNT_ID, AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY (a key that can only
 * write to roam-public). File names carry the date and what's inside, and a file never changes, so a phone keeps what it has read; maps.json goes up
 * last, so nobody is sent to a file that isn't there. The newest three of each stay, for phones that haven't opened lately.
 * See docs/plans/plug-own-map.md.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const upload = process.argv.includes('--upload');
const out = resolve(arg('out') ?? join(homedir(), '.roam-testcopy', 'maps'));
const WORLD_ZOOM = 5, KEEP = 3, BUCKET = 's3://roam-public/maps/', LIVE = 'https://media.roamfleet.co/maps/maps.json';
const countries = JSON.parse(readFileSync(fileURLToPath(new URL('street-map-countries.json', import.meta.url)), 'utf8'));
const stop = (why) => { console.error(`Stopped, nothing changed for anyone: ${why}`); process.exit(1); };
for (const [code, c] of Object.entries(countries)) { const [w, s, e, n] = c.box ?? []; if (!/^[A-Z]{2}$/.test(code) || !(w < e && s < n && w >= -180 && e <= 180 && s >= -85 && n <= 85)) stop(`${code} in street-map-countries.json isn't right`); }

/** The tool that cuts a map file, from its makers, only if it is exactly the one checked here. */
const TOOL = {
  win32: ['go-pmtiles_1.31.2_Windows_x86_64.zip', 'a658baa4d7e55020aef6ca17bd9ff9faa1582671266b36f58c52db0ac8e785a1'],
  linux: ['go-pmtiles_1.31.2_Linux_x86_64.tar.gz', '3ed7dbf4ec2e6dfe5e25b6f70d1ffc932729f93c86db353bf514dd71010a312f'],
}[process.platform] ?? stop('runs on Windows and Linux only');
async function tool() {
  const dir = join(tmpdir(), 'roam-pmtiles-1.31.2'), exe = join(dir, process.platform === 'win32' ? 'pmtiles.exe' : 'pmtiles');
  if (existsSync(exe)) return exe;
  mkdirSync(dir, { recursive: true });
  const r = await fetch(`https://github.com/protomaps/go-pmtiles/releases/download/v1.31.2/${TOOL[0]}`), bytes = Buffer.from(await r.arrayBuffer());
  if (!r.ok || createHash('sha256').update(bytes).digest('hex') !== TOOL[1]) stop('the map tool is not the one expected');
  const pack = join(dir, TOOL[0]); writeFileSync(pack, bytes);
  // Windows' own tar opens a .zip; Git's doesn't.
  const tar = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  if (spawnSync(tar, ['-xf', TOOL[0]], { cwd: dir, stdio: 'inherit' }).status !== 0 || !existsSync(exe)) stop('the map tool did not open');
  return exe;
}
/** The newest day's map of the world that is ready. Only the pieces we need are read from it. */
async function newest() {
  for (let ago = 0; ago < 7; ago += 1) {
    const day = new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10).replaceAll('-', ''), url = `https://build.protomaps.com/${day}.pmtiles`;
    if ((await fetch(url, { method: 'HEAD' }).catch(() => null))?.ok) return { day, url };
  }
  return stop('no map of the world from the last week');
}

const exe = await tool(), { day, url } = await newest();
const run = (...a) => spawnSync(exe, a, { encoding: 'utf8', maxBuffer: 1e8 });
mkdirSync(out, { recursive: true });
function make(name, ...cut) {
  const part = join(out, `${name}.part`);
  rmSync(part, { force: true });
  const r = run('extract', '-q', url, part, ...cut);
  if (r.status !== 0) stop(`${name}: ${r.stderr}`);
  const ok = run('verify', part); if (ok.status !== 0) { rmSync(part, { force: true }); stop(`${name} is damaged: ${ok.stderr}${ok.stdout}`); }
  // The end of the name comes from what's inside, so two different files never share a name.
  const file = `${name}-${day}-${createHash('sha256').update(readFileSync(part)).digest('hex').slice(0, 8)}.pmtiles`, at = join(out, file);
  rmSync(at, { force: true }); renameSync(part, at);
  console.log(`${file}  ${(statSync(at).size / 1e6).toFixed(1)} MB`);
  return file;
}
const list = { world: { file: make('world', `--maxzoom=${WORLD_ZOOM}`), zoom: WORLD_ZOOM }, countries: {} };
for (const [code, { box }] of Object.entries(countries)) list.countries[code] = { file: make(code.toLowerCase(), `--bbox=${box.join(',')}`, '--maxzoom=15'), box };
const files = [list.world.file, ...Object.values(list.countries).map((c) => c.file)];

// A country that suddenly lost a fifth of its map is a mistake somewhere, not a change on the ground.
// Nothing live yet is a 404. Any other answer means we can't compare, so we don't go on.
const answer = await fetch(LIVE, { cache: 'no-store' }).catch((e) => stop(`can't read what is live: ${e.message}`));
if (!answer.ok && answer.status !== 404) stop(`can't read what is live: ${answer.status}`);
const before = answer.ok ? await answer.json() : null;
for (const [code, c] of Object.entries(before?.countries ?? {})) {
  if (!list.countries[code]) stop(`${code} is live but not in street-map-countries.json`);
  const live = await fetch(new URL(c.file, LIVE), { method: 'HEAD' }), was = live.ok ? Number(live.headers.get('content-length')) : 0, now = statSync(join(out, list.countries[code].file)).size;
  if (!was) stop(`can't read how big the live ${code} is (${live.status})`);
  if (now < was * 0.8) stop(`${code} went from ${was} to ${now} bytes`);
}
writeFileSync(join(out, 'maps.json'), `${JSON.stringify(list, null, 2)}\n`);
if (!upload) { console.log(`Ready in ${out}. Nothing was sent anywhere.`); process.exit(0); }

for (const k of ['R2_ACCOUNT_ID', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY']) if (!process.env[k]) stop(`${k} is missing`);
const aws = (...a) => { const r = spawnSync('aws', ['s3', ...a, '--endpoint-url', `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, '--region', 'auto'], { encoding: 'utf8', env: { ...process.env, AWS_REQUEST_CHECKSUM_CALCULATION: 'when_required', AWS_RESPONSE_CHECKSUM_VALIDATION: 'when_required' } }); if (r.status !== 0) stop(`storage: ${r.stderr || r.error}`); return r.stdout; };
for (const f of files) aws('cp', join(out, f), BUCKET + f, '--no-progress', '--content-type', 'application/octet-stream', '--cache-control', 'public, max-age=31536000, immutable');
for (const f of files) { const r = await fetch(new URL(f, LIVE), { headers: { range: 'bytes=0-6' } }); if (r.status !== 206 || (await r.text()) !== 'PMTiles') stop(`${f} can't be read back in pieces (${r.status})`); }
aws('cp', join(out, 'maps.json'), `${BUCKET}maps.json`, '--no-progress', '--content-type', 'application/json', '--cache-control', 'public, max-age=300');
const stored = aws('ls', BUCKET).split('\n').map((l) => l.trim().split(/\s+/).pop()).filter((f) => /^[a-z]+-\d{8}-[0-9a-f]{8}\.pmtiles$/.test(f));
for (const name of new Set(stored.map((f) => f.split('-')[0]))) for (const old of stored.filter((f) => f.startsWith(`${name}-`)).sort().reverse().slice(KEEP)) if (!files.includes(old)) aws('rm', BUCKET + old);
console.log('Live. Phones use it from the second time the app opens.');
