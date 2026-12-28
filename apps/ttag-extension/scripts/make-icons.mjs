#!/usr/bin/env node
/* Draws icons/*.png from the Roam Fleet mark. Run from the repo root: node apps/ttag-extension/scripts/make-icons.mjs */
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../icons');
mkdirSync(OUT, { recursive: true });
const text = 'text-anchor="middle" fill="#fff" font-family="Arial, Helvetica, sans-serif" font-weight="700"';

// Store icon: 96 px of artwork inside 16 px of clear space, as the Chrome Web Store asks.
const large = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <rect x="16" y="16" width="96" height="96" rx="20" fill="#030213"/>
  <text x="64" y="60" ${text} font-size="31">Roam</text>
  <text x="64" y="88" ${text} font-size="31">Fleet</text>
  <rect x="32" y="96" width="64" height="5" rx="2.5" fill="#10b981"/>
</svg>`;
// Two words can't be read this small, so the toolbar gets the R and the green line.
const small = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect width="32" height="32" rx="7" fill="#030213"/>
  <text x="16" y="22" ${text} font-size="22">R</text>
  <rect x="7" y="25" width="18" height="3" rx="1.5" fill="#10b981"/>
</svg>`;

for (const size of [16, 32, 48]) await sharp(Buffer.from(small), { density: 600 }).resize(size, size).png().toFile(join(OUT, `icon-${size}.png`));
await sharp(Buffer.from(large), { density: 600 }).resize(128, 128).png().toFile(join(OUT, 'icon-128.png'));
