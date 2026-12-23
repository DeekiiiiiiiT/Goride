import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const androidDir = join(root, 'android');
const bundlePath = join(androidDir, 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab');
const releaseDir = join(androidDir, 'app', 'release');
const releasePath = join(releaseDir, 'app-release.aab');

function findJavaHome() {
  const candidates = [
    process.env.JAVA_HOME,
    join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Android', 'Android Studio', 'jbr'),
    join(process.env.ProgramFiles ?? '', 'Android', 'Android Studio', 'jbr'),
    join(process.env['ProgramFiles(x86)'] ?? '', 'Android', 'Android Studio', 'jbr'),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (candidate && existsSync(join(candidate, 'bin', 'java.exe'))) {
      return candidate;
    }
  }
  return null;
}

if (!existsSync(join(androidDir, 'keystore.properties'))) {
  console.error('Missing android/keystore.properties: Play only accepts a signed AAB.');
  console.error('Follow apps/partners/android/keystore.properties.example to make it.');
  process.exit(1);
}

const web = join(androidDir, 'app', 'src', 'main', 'assets', 'public');
const services = join(androidDir, 'app', 'google-services.json');
if (!existsSync(services) || !readFileSync(services, 'utf8').includes('"co.roam.plug.partners"')) {
  console.error('Missing android/app/google-services.json for co.roam.plug.partners: without it the app closes when alerts are turned on.');
  console.error('Firebase console > project roam-rush > Android app co.roam.plug.partners > download the file into android/app/.');
  process.exit(1);
}
if (!existsSync(join(web, 'index.html'))) {
  console.error('No web files in the Android project. Run: pnpm cap:partners:release');
  process.exit(1);
}
for (const [file, why] of [['roam-testcopy-build.txt', 'These web files are the test copy'], ['no-alerts.txt', 'These web files were built before google-services.json was there']]) {
  if (existsSync(join(web, file))) {
    console.error(`${why}. Run: pnpm cap:partners:release`);
    process.exit(1);
  }
}

const javaHome = findJavaHome();

// local.properties (sdk.dir) is gitignored, so a fresh folder has none: fall back to Android Studio's usual SDK folder.
const defaultSdk = join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk');
const androidHome =
  process.env.ANDROID_HOME ||
  (!existsSync(join(androidDir, 'local.properties')) && existsSync(defaultSdk) ? defaultSdk : undefined);
if (!javaHome) {
  console.error('JAVA_HOME not found. Open Android Studio once, or set JAVA_HOME to its jbr folder.');
  process.exit(1);
}

// Full path: some Windows shells (NoDefaultCurrentDirectoryInExePath=1) never look in the current folder.
const gradlew = process.platform === 'win32' ? `"${join(androidDir, 'gradlew.bat')}"` : join(androidDir, 'gradlew');
const result = spawnSync(gradlew, [':app:bundleRelease', '--no-daemon'], {
  cwd: androidDir,
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, JAVA_HOME: javaHome, ...(androidHome ? { ANDROID_HOME: androidHome } : {}) },
});

if (result.error) {
  console.error('Gradle failed to start:', result.error.message);
  process.exit(1);
}

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

if (!existsSync(bundlePath)) {
  console.error(`Build finished but AAB missing: ${bundlePath}`);
  process.exit(1);
}

mkdirSync(releaseDir, { recursive: true });
copyFileSync(bundlePath, releasePath);

console.log('');
console.log('Upload this file to Play Console:');
console.log(releasePath);
