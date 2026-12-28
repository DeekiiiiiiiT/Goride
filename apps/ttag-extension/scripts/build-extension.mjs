#!/usr/bin/env node
/*
 * Build the store (production hosts only) and dev (local preview + fake T-Tag)
 * extension folders. Run: node scripts/build-extension.mjs
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP = resolve(__dirname, '..');
const DIST = join(APP, 'dist');

const LOCAL_PRACTICE_HOSTS = [
  'http://localhost:3002/*',
  'http://localhost:3003/*',
  'http://localhost:3004/*',
  'http://127.0.0.1:3002/*',
  'http://127.0.0.1:3003/*',
  'http://127.0.0.1:3004/*',
  'http://localhost:5181/*',
  'http://127.0.0.1:5181/*',
  'http://localhost:5191/*',
  'http://127.0.0.1:5191/*',
  'http://localhost:5201/*',
  'http://127.0.0.1:5201/*',
];
const FAKE_TTAG_HOSTS = [
  'http://localhost:5185/*',
  'http://127.0.0.1:5185/*',
];

function devManifest(store) {
  const dev = structuredClone(store);
  for (const script of dev.content_scripts || []) {
    if (script.js?.includes('src/roam-bridge.js')) {
      script.matches = [...new Set([...(script.matches || []), ...LOCAL_PRACTICE_HOSTS])];
    }
  }
  const ttagScript = store.content_scripts?.find((script) => script.js?.includes('src/page-reader.js'));
  if (ttagScript) {
    dev.content_scripts.push({ ...structuredClone(ttagScript), matches: [...FAKE_TTAG_HOSTS] });
  }
  return dev;
}

function writeBuild(name, manifest) {
  const out = join(DIST, name);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(join(APP, 'src'), join(out, 'src'), { recursive: true });
  cpSync(join(APP, 'icons'), join(out, 'icons'), { recursive: true });
  if (name === 'store') {
    for (const file of ['core.js', 'roam-bridge.js']) {
      const path = join(out, 'src', file);
      const text = readFileSync(path, 'utf8');
      if (text.split('const DEV_BUILD = true;').length !== 2) throw new Error(`${file}: DEV_BUILD line not found.`);
      writeFileSync(path, text.replace('const DEV_BUILD = true;', 'const DEV_BUILD = false;'), 'utf8');
    }
  }
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return out;
}

export function buildExtension() {
  const store = JSON.parse(readFileSync(join(APP, 'manifest.json'), 'utf8'));
  if (store.manifest_version !== 3) throw new Error('Expected a Manifest V3 manifest.');
  const storeDir = writeBuild('store', store);
  const devDir = writeBuild('dev', devManifest(store));
  return { storeDir, devDir };
}

/** The file the Chrome Web Store takes: manifest.json at the top, no folder around it. */
function zipStoreBuild(storeDir) {
  const { version } = JSON.parse(readFileSync(join(storeDir, 'manifest.json'), 'utf8'));
  const zip = join(DIST, `roam-ttag-reader-${version}.zip`);
  rmSync(zip, { force: true });
  const tar = process.platform === 'win32' ? join(process.env.SystemRoot || 'C:/Windows', 'System32/tar.exe') : 'bsdtar';
  execFileSync(tar, ['-a', '-cf', zip, '-C', storeDir, 'manifest.json', 'icons', 'src']);
  return zip;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { storeDir, devDir } = buildExtension();
  console.log(`store: ${storeDir}`);
  console.log(`dev:   ${devDir}`);
  if (process.argv.includes('--zip')) console.log(`zip:   ${zipStoreBuild(storeDir)}`);
}
