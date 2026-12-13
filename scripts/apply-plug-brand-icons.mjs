/**
 * Bake the Roam Plug icon into the Android launcher icons and splash.
 * Source: apps/plug/public/icons/icon-maskable-512.png (same picture as the web app icon).
 *
 * Usage (repo root): pnpm icons:plug
 */
import sharp from 'sharp';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const appDir = join(root, 'apps/plug');
const master = join(appDir, 'public/icons/icon-maskable-512.png');
const res = join(appDir, 'android/app/src/main/res');
// Plug cream (manifest background_color, capacitor SplashScreen backgroundColor)
const brandHex = '#FFF8F2';
const brand = { r: 255, g: 248, b: 242, alpha: 1 };

if (!existsSync(master)) {
  console.error('Missing master icon:', master);
  process.exit(1);
}
if (!existsSync(res)) {
  console.error('Missing Android project:', res);
  process.exit(1);
}

const densities = [
  { folder: 'mipmap-mdpi', size: 48, fg: 108 },
  { folder: 'mipmap-hdpi', size: 72, fg: 162 },
  { folder: 'mipmap-xhdpi', size: 96, fg: 216 },
  { folder: 'mipmap-xxhdpi', size: 144, fg: 324 },
  { folder: 'mipmap-xxxhdpi', size: 192, fg: 432 },
];

for (const { folder, size, fg } of densities) {
  const dir = join(res, folder);
  mkdirSync(dir, { recursive: true });
  for (const name of ['ic_launcher.png', 'ic_launcher_round.png']) {
    await sharp(master).resize(size, size, { fit: 'cover' }).png().toFile(join(dir, name));
  }
  // Adaptive foreground is 108dp with the middle 72dp always shown; the picture already has a cream edge.
  await sharp(master).resize(fg, fg, { fit: 'cover' }).png().toFile(join(dir, 'ic_launcher_foreground.png'));
}

writeFileSync(
  join(res, 'values/ic_launcher_background.xml'),
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">${brandHex}</color>
</resources>
`,
);

const drawableBg = join(res, 'drawable/ic_launcher_background.xml');
if (existsSync(drawableBg)) {
  let xml = readFileSync(drawableBg, 'utf8');
  xml = xml.replace(/android:fillColor="#[0-9A-Fa-f]{6,8}"/g, `android:fillColor="${brandHex}"`);
  xml = xml.replace(/android:strokeColor="#[0-9A-Fa-f]{6,8}"/g, `android:strokeColor="${brandHex}"`);
  writeFileSync(drawableBg, xml);
}

const logo = await sharp(master).resize(1000, 1000, { fit: 'contain', background: brand }).png().toBuffer();
await sharp({ create: { width: 2732, height: 2732, channels: 4, background: brand } })
  .composite([{ input: logo, gravity: 'centre' }])
  .png()
  .toFile(join(res, 'drawable/splash.png'));

for (const folder of readdirSync(res)) {
  if (!folder.startsWith('drawable-')) continue;
  const dest = join(res, folder, 'splash.png');
  if (existsSync(dest)) copyFileSync(join(res, 'drawable/splash.png'), dest);
}

console.log('Plug Android icons + splash written from', master);
