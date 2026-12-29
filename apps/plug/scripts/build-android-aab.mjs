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
  console.error('Follow apps/plug/android/keystore.properties.example to make it.');
  process.exit(1);
}

if (existsSync(join(androidDir, 'app', 'src', 'main', 'assets', 'public', 'roam-testcopy-build.txt'))) {
  console.error('These web files are the test copy. Run: pnpm cap:plug:release');
  process.exit(1);
}

const services = join(androidDir, 'app', 'google-services.json');
if (!existsSync(services) || !readFileSync(services, 'utf8').includes('"co.roam.plug"')) {
  console.error('Missing android/app/google-services.json for co.roam.plug: without it nobody gets alerts.');
  process.exit(1);
}
if (existsSync(join(androidDir, 'app', 'src', 'main', 'assets', 'public', 'no-alerts.txt'))) {
  console.error('These web files were built before google-services.json was there. Run: pnpm cap:plug:release');
  process.exit(1);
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
