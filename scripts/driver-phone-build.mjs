#!/usr/bin/env node
/**
 * Builds "Roam Driver TEST" — a separate Android app (co.roamenterprise.driver.testcopy) that sits beside
 * the real Roam Driver and talks ONLY to the local test copy, through the phone relay over USB.
 * Used for the real-phone checklist: docs/driver-offline-phone-checklist.md.
 *
 *   node scripts/driver-phone-build.mjs            build the APK (and install it if a phone is plugged in)
 *   node scripts/driver-phone-build.mjs --release-like   the same, shrunk like the Play build: run the checks
 *                                                  on this one before a Play release (Driver build 33 broke only there)
 *   node scripts/driver-phone-build.mjs --install  install the last APK + link the phone (no rebuild)
 *
 *   add --app=fleet for "Roam Fleet TEST" (co.roamenterprise.fleet.testcopy), the same for Roam Fleet:
 *                                                  docs/fleet-screens-phone-checklist.md
 *
 * Needs: the test copy running (pnpm testcopy --built --only=fleet,driver), Android Studio installed.
 * Never a Play build: it is signed with the debug key, and the Play bundle script refuses web files made here.
 */
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const fleet = process.argv.includes('--app=fleet');
const testName = fleet ? 'Roam Fleet TEST' : 'Roam Driver TEST';
const webDir = fleet ? 'build' : 'dist';
const app = join(root, 'apps', fleet ? 'fleet' : 'driver');
const androidDir = join(app, 'android');
const outDir = join(homedir(), '.roam-testcopy');
const apkOut = join(outDir, fleet ? 'roam-fleet-test.apk' : 'roam-driver-test.apk');
const RELAY = 'http://127.0.0.1:54398';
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
  run(`"${adb}"`, ['reverse', 'tcp:54398', 'tcp:54398']);
  console.log(`\nInstalled "${testName}" and linked the phone to the relay (USB).`);
  console.log('Start the relay if it is not running: node scripts/driver-phone-relay.mjs');
}

if (process.argv.includes('--install')) {
  installAndLink();
  process.exit(0);
}

// 1. The web app, built for the test copy but pointed at the relay.
const env = { ...process.env, VITE_SUPABASE_URL: RELAY };
run('pnpm', ['exec', 'vite', 'build', '--mode', 'testcopy', '--outDir', webDir, '--emptyOutDir', ...(fleet ? [] : ['--base', './'])], { cwd: app, env });
writeFileSync(join(app, webDir, 'roam-testcopy-build.txt'), `${testName} (local test copy). Never ship this.\n`);

// 2. Copy it into the Android project with the test-copy settings (http to the relay).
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
installAndLink();
