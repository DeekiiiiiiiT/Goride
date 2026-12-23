#!/usr/bin/env node
/**
 * Builds "Plug Partners TEST": a separate Android app (co.roam.plug.partners.testcopy) beside the real one, which talks
 * ONLY to this PC's test copy, over USB. For the real-phone scenarios in docs/plans/plug-partners-auto-parts.md §16.23.
 *
 *   node scripts/partners-phone-build.mjs --slot=b                  build it, and install it if a phone is plugged in
 *   node scripts/partners-phone-build.mjs --slot=b --release-like   the same, shrunk like the Play build
 *   node scripts/partners-phone-build.mjs --slot=b --install        install the last one and link the phone (no rebuild)
 *   …  --no-install                                                build only
 *   node scripts/partners-phone-build.mjs --slot=b --signal=off     the phone loses the test copy ("no connection"); =on brings it back
 *
 * Needs: that slot running with the partners app (pnpm testcopy --slot=b --built --only=partners) and Android Studio.
 * Signed with the debug key; the Play bundle script refuses web files made here.
 */
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = join(root, 'apps', 'partners');
const androidDir = join(app, 'android');
const outDir = join(homedir(), '.roam-testcopy');
const apkOut = join(outDir, 'plug-partners-test.apk');
const slot = process.argv.find((a) => a.startsWith('--slot='))?.split('=')[1] ?? 'a';
if (!['a', 'b', 'c'].includes(slot)) { console.error('Use --slot=a, b or c.'); process.exit(1); }
process.env.TESTCOPY_SLOT = slot;
const { SLOT, LOCAL_API_URL } = await import('./lib/testcopyLocal.mjs');
/** The phone reaches these on this PC through USB: the server, and the photos. */
const PORTS = [Number(new URL(LOCAL_API_URL).port), SLOT.filesPort];
const win = process.platform === 'win32';

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: win, ...opts });
  if (r.status !== 0) {
    console.error(`\nFailed: ${cmd} ${args.join(' ')}`);
    process.exit(r.status ?? 1);
  }
}

function findJavaHome() {
  for (const c of [
    process.env.JAVA_HOME,
    join(process.env.ProgramFiles ?? '', 'Android', 'Android Studio', 'jbr'),
    join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Android', 'Android Studio', 'jbr'),
  ]) {
    if (c && existsSync(join(c, 'bin', win ? 'java.exe' : 'java'))) return c;
  }
  console.error('Java not found. Install Android Studio (it brings its own Java).');
  process.exit(1);
}

const sdk = process.env.ANDROID_HOME || join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk');
const adb = (() => {
  const p = join(sdk, 'platform-tools', win ? 'adb.exe' : 'adb');
  return existsSync(p) ? p : 'adb';
})();

function phones() {
  const r = spawnSync(adb, ['devices'], { encoding: 'utf8' });
  return (r.stdout || '')
    .split(/\r?\n/)
    .slice(1)
    .map((l) => l.trim().split(/\s+/))
    .filter((p) => p[1] === 'device')
    .map((p) => p[0]);
}

function link(on) {
  for (const p of PORTS) spawnSync(`"${adb}"`, on ? ['reverse', `tcp:${p}`, `tcp:${p}`] : ['reverse', '--remove', `tcp:${p}`], { stdio: 'inherit', shell: win });
}

function installAndLink() {
  const list = phones();
  if (list.length === 0) {
    console.log(`\nNo phone plugged in (or USB debugging not allowed yet). The APK is at ${apkOut}.`);
    return;
  }
  if (list.length > 1) {
    console.log(`\nMore than one phone plugged in (${list.join(', ')}). Unplug the others and run with --install.`);
    return;
  }
  run(`"${adb}"`, ['install', '-r', `"${apkOut}"`]);
  link(true);
  console.log('\nInstalled "Plug Partners TEST" and linked the phone to the test copy over USB.');
}

const signal = process.argv.find((a) => a.startsWith('--signal='))?.split('=')[1];
if (signal) { link(signal === 'on'); process.exit(0); }
if (process.argv.includes('--install')) {
  installAndLink();
  process.exit(0);
}

// 1. The web files, for this slot.
run('node', ['scripts/build-phone-web.mjs', `--testcopy=${slot}`], { cwd: app });

// 2. Copy it into the Android project with the test-copy settings (plain http to this PC).
run('pnpm', ['exec', 'cap', 'sync', 'android'], { cwd: app, env: { ...process.env, CAP_TESTCOPY: '1' } });

// 3. The separate debug app.
const gradlew = win ? `"${join(androidDir, 'gradlew.bat')}"` : join(androidDir, 'gradlew');
run(gradlew, [':app:assembleDebug', '-ProamTestcopy', ...(process.argv.includes('--release-like') ? ['-ProamTestcopyShrunk'] : []), '--no-daemon'], {
  cwd: androidDir,
  env: { ...process.env, JAVA_HOME: findJavaHome(), ANDROID_HOME: sdk },
});

mkdirSync(outDir, { recursive: true });
copyFileSync(join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk'), apkOut);
console.log(`\nBuilt ${apkOut}`);
if (!process.argv.includes('--no-install')) installAndLink();
