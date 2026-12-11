#!/usr/bin/env node
/**
 * Writes apps/fleet/src/styles/dark-fallback.generated.css
 *
 * Fleet screens hard-code light colours (bg-white, text-[#0b1c30], bg-amber-50 …) with no dark: variant,
 * so dark mode left white panels and near-black text on dark backgrounds. This scans every Fleet
 * source file for colour classes and writes a dark-mode stand-in for each one that globals.css does
 * not already cover. Elements that carry their own dark: class for that property are left alone.
 *
 * Run after adding screens: node scripts/gen-fleet-dark-fallback.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'apps/fleet/src');
const outFile = path.join(srcDir, 'styles/dark-fallback.generated.css');
const globals = fs.readFileSync(path.join(srcDir, 'styles/globals.css'), 'utf8');

// ---- dark palette (slate) ----
const SURFACE = '#0f172a'; // cards: same as globals.css .bg-white
const SURFACE_2 = '#1e293b'; // subtle panels
const SURFACE_3 = '#334155'; // stronger panels / borders
const SURFACE_4 = '#475569';
const TEXT_1 = '#f1f5f9';
const TEXT_2 = '#cbd5e1';
const TEXT_3 = '#94a3b8';

const FAMILY_500 = {
  red: [239, 68, 68], orange: [249, 115, 22], amber: [245, 158, 11], yellow: [234, 179, 8],
  lime: [132, 204, 22], green: [34, 197, 94], emerald: [16, 185, 129], teal: [20, 184, 166],
  cyan: [6, 182, 212], sky: [14, 165, 233], blue: [59, 130, 246], indigo: [99, 102, 241],
  violet: [139, 92, 246], purple: [168, 85, 247], fuchsia: [217, 70, 239], pink: [236, 72, 153],
  rose: [244, 63, 94],
};
const FAMILY_300 = {
  red: '#fca5a5', orange: '#fdba74', amber: '#fcd34d', yellow: '#fde047', lime: '#bef264',
  green: '#86efac', emerald: '#6ee7b7', teal: '#5eead4', cyan: '#67e8f9', sky: '#7dd3fc',
  blue: '#93c5fd', indigo: '#a5b4fc', violet: '#c4b5fd', purple: '#d8b4fe', fuchsia: '#f0abfc',
  pink: '#f9a8d4', rose: '#fda4af',
};
const FAMILY_400 = {
  red: '#f87171', orange: '#fb923c', amber: '#fbbf24', yellow: '#facc15', lime: '#a3e635',
  green: '#4ade80', emerald: '#34d399', teal: '#2dd4bf', cyan: '#22d3ee', sky: '#38bdf8',
  blue: '#60a5fa', indigo: '#818cf8', violet: '#a78bfa', purple: '#c084fc', fuchsia: '#e879f9',
  pink: '#f472b6', rose: '#fb7185',
};
const NEUTRALS = new Set(['slate', 'gray', 'zinc', 'neutral', 'stone']);

const rgbA = ([r, g, b], a) => `rgb(${r} ${g} ${b} / ${a})`;

function parseHex(h) {
  let s = h.replace('#', '');
  if (s.length === 3 || s.length === 4) s = [...s].map((c) => c + c).join('');
  if (s.length !== 6 && s.length !== 8) return null;
  const n = (i) => parseInt(s.slice(i, i + 2), 16);
  const alpha = s.length === 8 ? n(6) / 255 : 1;
  return { rgb: [n(0), n(2), n(4)], alpha };
}
function parseRgba(v) {
  const m = v.match(/rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+))?\)/);
  if (!m) return null;
  return { rgb: [+m[1], +m[2], +m[3]], alpha: m[4] === undefined ? 1 : +m[4] };
}
/** Pale tint → its strong hue (so a 16% wash is still visibly amber / green / blue). */
function saturate(rgb) {
  const max = Math.max(...rgb), min = Math.min(...rgb);
  if (max === min) return rgb;
  return rgb.map((c) => Math.round(((c - min) / (max - min)) * 220 + 20));
}
const lightness = ([r, g, b]) => (0.299 * r + 0.587 * g + 0.114 * b) / 255;
const chroma = ([r, g, b]) => (Math.max(r, g, b) - Math.min(r, g, b)) / 255;

/** Dark value for one colour, or null to leave it as it is. */
function darkValue(prop, color) {
  // color: { kind: 'named', family, shade } | { kind: 'raw', rgb, alpha }
  if (color.kind === 'named') {
    const { family, shade } = color;
    if (family === 'white') color = { kind: 'raw', rgb: [255, 255, 255], alpha: 1 };
    else if (family === 'black') color = { kind: 'raw', rgb: [0, 0, 0], alpha: 1 };
    else if (NEUTRALS.has(family)) {
      if (prop === 'bg') return shade <= 50 ? SURFACE_2 : shade <= 100 ? SURFACE_2 : shade <= 200 ? SURFACE_3 : shade <= 300 ? SURFACE_4 : null;
      if (prop === 'text') return shade >= 800 ? TEXT_1 : shade >= 600 ? TEXT_2 : shade === 500 ? TEXT_3 : null;
      if (prop === 'border') return shade <= 200 ? SURFACE_3 : shade <= 300 ? SURFACE_4 : null;
      return null;
    } else {
      const base = FAMILY_500[family];
      if (!base) return null;
      if (prop === 'bg') return shade <= 50 ? rgbA(base, 0.12) : shade <= 100 ? rgbA(base, 0.18) : shade <= 200 ? rgbA(base, 0.26) : null;
      if (prop === 'text') return shade >= 700 ? FAMILY_300[family] : shade === 600 ? FAMILY_400[family] : null;
      if (prop === 'border') return shade <= 300 ? rgbA(base, 0.35) : null;
      return null;
    }
  }
  const { rgb, alpha } = color;
  const L = lightness(rgb);
  const neutral = chroma(rgb) < 0.12;
  if (prop === 'bg') {
    if (alpha < 0.5 && L < 0.2) return null; // faint dark shadows / scrims
    if (L < 0.6) return null; // already dark or a saturated button colour
    // pale tints (#fffbeb, #ecfdf5, #eff4ff) keep their hue; only true greys/whites become slate
    if (chroma(rgb) < 0.05) return L > 0.995 ? SURFACE : L > 0.88 ? SURFACE_2 : L > 0.75 ? SURFACE_3 : SURFACE_4;
    return L > 0.75 ? rgbA(saturate(rgb), 0.16) : null;
  }
  if (prop === 'text') {
    if (L >= 0.6) return null; // light text already
    if (L < 0.2) return TEXT_1; // near-black headings, tinted or not
    if (neutral) return L < 0.38 ? TEXT_2 : TEXT_3;
    // dark tinted text (e.g. #ba1a1a, #3525cd): lighten towards white, keep the hue
    return `color-mix(in srgb, rgb(${rgb.join(' ')}) 40%, #ffffff)`;
  }
  if (prop === 'border') {
    if (alpha < 0.3 && L < 0.2) return 'rgb(255 255 255 / 0.08)'; // hairlines like rgba(0,0,0,0.06)
    if (L < 0.55) return null;
    return neutral ? SURFACE_3 : rgbA(rgb, 0.35);
  }
  return null;
}

// ---- scan ----
const CLASS_RE =
  /(?<![\w:-])((?:hover:)?)(bg|text|border|divide)-(\[(?:#[0-9a-fA-F]{3,8}|rgba?\([^\]\s]+\))\]|white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})(\/\d{1,3})?(?![\w\-\[])/g;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(tsx|ts|jsx|js)$/.test(e.name) && !/\.test\./.test(e.name)) out.push(p);
  }
  return out;
}

const found = new Map();
for (const f of walk(srcDir)) {
  const text = fs.readFileSync(f, 'utf8');
  for (const m of text.matchAll(CLASS_RE)) {
    const [cls, variant, prop, value, opacity] = m;
    found.set(cls, { variant, prop, value, opacity });
  }
}

const escapeClass = (c) => c.replace(/([^a-zA-Z0-9_-])/g, '\\$1');

const rules = [];
for (const [cls, { variant, prop, value, opacity }] of [...found].sort((a, b) => a[0].localeCompare(b[0]))) {
  const sel = `.${escapeClass(cls)}`;
  if (globals.includes(`${sel} `) || globals.includes(`${sel}{`) || globals.includes(`${sel}:hover`)) continue;
  let color;
  if (value.startsWith('[#')) {
    const p = parseHex(value.slice(1, -1));
    if (!p) continue;
    color = { kind: 'raw', ...p };
  } else if (value.startsWith('[rgb')) {
    const p = parseRgba(value.slice(1, -1));
    if (!p) continue;
    color = { kind: 'raw', ...p };
  } else if (value === 'white' || value === 'black') {
    color = { kind: 'named', family: value, shade: 0 };
  } else {
    const [family, shade] = value.split('-');
    color = { kind: 'named', family, shade: Number(shade) };
  }
  let v = darkValue(prop === 'divide' ? 'border' : prop, color);
  if (!v) continue;
  // keep the class's own see-through amount on light panels (bg-white/80 → dark at 80%)
  if (opacity && prop === 'bg' && v.startsWith('#')) {
    const n = parseInt(v.slice(1), 16);
    v = `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255} / ${Number(opacity.slice(1)) / 100})`;
  }
  const cssProp = prop === 'bg' ? 'background-color' : prop === 'text' ? 'color' : 'border-color';
  const darkGuard = `:not([class*="dark:${variant}${prop}-"])`;
  const target =
    prop === 'divide'
      ? `.dark ${sel}${darkGuard} > :not(:last-child)`
      : `.dark ${sel}${darkGuard}${variant ? ':hover' : ''}`;
  rules.push(`${target} { ${cssProp}: ${v}; }`);
}

// ---- one-side borders (border-l-[#ba1a1a] status stripes) ----
// The all-sides rules above are unlayered, so they would repaint a stripe in the border colour.
// Re-state every one-side colour after them: dark stand-in when it is a light colour, else its own colour.
const SIDE_RE =
  /(?<![\w:-])(border-(l|r|t|b|x|y))-(\[(?:#[0-9a-fA-F]{3,8}|rgba?\([^\]\s]+\))\]|white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})(?![\w\-\[\/])/g;
const SIDE_PROPS = {
  l: ['border-left-color'], r: ['border-right-color'], t: ['border-top-color'], b: ['border-bottom-color'],
  x: ['border-left-color', 'border-right-color'], y: ['border-top-color', 'border-bottom-color'],
};
const sides = new Map();
for (const f of walk(srcDir)) {
  for (const m of fs.readFileSync(f, 'utf8').matchAll(SIDE_RE)) sides.set(m[0], { side: m[2], value: m[3] });
}
for (const [cls, { side, value }] of [...sides].sort((a, b) => a[0].localeCompare(b[0]))) {
  let color;
  let own;
  if (value.startsWith('[')) {
    own = value.slice(1, -1).replace(/_/g, ' ');
    const p = own.startsWith('#') ? parseHex(own) : parseRgba(own);
    if (!p) continue;
    color = { kind: 'raw', ...p };
  } else if (value === 'white' || value === 'black') {
    own = value === 'white' ? '#ffffff' : '#000000';
    color = { kind: 'named', family: value, shade: 0 };
  } else {
    const [family, shade] = value.split('-');
    own = `var(--color-${value})`;
    color = { kind: 'named', family, shade: Number(shade) };
  }
  const v = darkValue('border', color) ?? own;
  const decl = SIDE_PROPS[side].map((p) => `${p}: ${v};`).join(' ');
  rules.push(`.dark .${escapeClass(cls)}:not([class*="dark:border-${side}-"]) { ${decl} }`);
}

const header = `/* GENERATED by scripts/gen-fleet-dark-fallback.mjs — do not edit by hand; re-run the script. */
/* Dark-mode stand-ins for hard-coded light colours that have no dark: class (${rules.length} rules). */
`;
fs.writeFileSync(outFile, header + rules.join('\n') + '\n');
console.log(`wrote ${rules.length} rules to ${path.relative(root, outFile)}`);
