#!/usr/bin/env node
/*
 * Build the store (production hosts only) and dev (local Fleet + fake JAA site)
 * extension folders. Run: node scripts/build-extension.mjs
 */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP = resolve(__dirname, '..');
const DIST = join(APP, 'dist');

const LOCAL_FLEET_ORIGINS = [
  'http://localhost:3002',
  'http://localhost:3003',
  'http://localhost:3004',
  'http://127.0.0.1:3002',
  'http://127.0.0.1:3003',
  'http://127.0.0.1:3004',
  'http://localhost:5181',
  'http://127.0.0.1:5181', // test copy a, then b and c
  'http://127.0.0.1:5191',
  'http://127.0.0.1:5201',
];
export const FAKE_JAA_HOST = 'http://127.0.0.1:5186/*';

export function devManifest(store) {
  const dev = structuredClone(store);
  dev.name = store.name + ' (dev)';
  dev.host_permissions = [
    ...store.host_permissions,
    ...LOCAL_FLEET_ORIGINS.map((o) => o + '/*'),
    FAKE_JAA_HOST,
  ];
  for (const script of dev.content_scripts || []) {
    if (script.js?.includes('src/roam-bridge.js')) {
      script.matches = [...new Set([...(script.matches || []), ...LOCAL_FLEET_ORIGINS.map((o) => o + '/admin/*')])];
    }
  }
  const reader = store.content_scripts?.find((script) => script.js?.includes('src/page-reader.js'));
  if (reader) {
    dev.content_scripts.push({ ...structuredClone(reader), matches: [FAKE_JAA_HOST] });
  }
  return dev;
}

function writeBuild(name, manifest) {
  const out = join(DIST, name);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(join(APP, 'src'), join(out, 'src'), { recursive: true });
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

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { storeDir, devDir } = buildExtension();
  console.log(`store: ${storeDir}`);
  console.log(`dev:   ${devDir}`);
}
