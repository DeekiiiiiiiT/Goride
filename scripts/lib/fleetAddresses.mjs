/**
 * Every address the Fleet server answers, with the names in the code (`${PREFIX}`) filled in.
 * Used by scripts/check-plan-addresses.mjs: each one must be on the packages list (plan_addresses.ts).
 */
import fs from "node:fs";
import path from "node:path";

const CALL = /\.(get|post|put|patch|delete|all)\(\s*(["'`])((?:\\.|(?!\2).)*)\2/g;
const CALL_NAMED = /\.(get|post|put|patch|delete|all)\(\s*([A-Z][A-Z0-9_]*|base|basePath|prefix)\s*,/g;
const NAMED = /(?:const|let)\s+(\w+)(?:\s*:\s*[^=]+)?\s*=\s*(["'`])((?:\\.|(?!\2).)*)\2/g;
const SAME_AS = /(?:const|let)\s+(\w+)\s*=\s*(\w+)\s*;/g;
const IMPORTED = /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["'](\.[^"']+)["']/g;

/** `/make-server-37f42386` and the function's own name are not part of an address. */
export function plainAddress(p) {
  return p.replace(/^\/(fleet-(core|fuel|toll|ops|pay|claims))(?=\/)/, "").replace(/^\/make-server-37f42386/, "") || "/";
}

const known = new Map();
function namesIn(file) {
  if (known.has(file)) return known.get(file);
  const names = {};
  known.set(file, names);
  if (!fs.existsSync(file)) return names;
  const text = fs.readFileSync(file, "utf8");
  for (const m of text.matchAll(IMPORTED)) {
    const from = namesIn(path.resolve(path.dirname(file), m[2]));
    for (const part of m[1].split(",")) {
      const [name, as] = part.trim().split(/\s+as\s+/);
      if (from[name] !== undefined) names[as || name] = from[name];
    }
  }
  for (const m of text.matchAll(NAMED)) if (names[m[1]] === undefined) names[m[1]] = m[3];
  for (const m of text.matchAll(SAME_AS)) if (names[m[1]] === undefined && names[m[2]] !== undefined) names[m[1]] = names[m[2]];
  if (/HTTP_PREFIX|basePath/.test(text)) names.basePath ??= "";
  if (names.BASE_PATH === undefined && /BASE_PATH/.test(text)) names.BASE_PATH = ""; // the fuel routes are given their prefix when they are switched on
  return names;
}

const fill = (s, names) => {
  let out = s;
  for (let i = 0; i < 4 && out.includes("${"); i++) out = out.replace(/\$\{(\w+)\}/g, (all, n) => names[n] ?? all);
  return out;
};

/** [{ method, address, file }], sorted and without repeats. */
export function fleetAddresses(root) {
  const dir = path.join(root, "supabase/functions/_fleet-server");
  const out = new Map();
  for (const f of fs.readdirSync(dir)) {
    if (!/\.tsx?$/.test(f) || /\.test\./.test(f)) continue;
    const file = path.join(dir, f);
    const text = fs.readFileSync(file, "utf8");
    if (!/\.(get|post|put|patch|delete|all)\(/.test(text)) continue;
    const names = namesIn(file);
    const add = (method, raw) => {
      const address = plainAddress(fill(raw, names));
      if (!address.startsWith("/") && !/^\$\{\w+\}\//.test(address)) return; // `cache.get("...")` and the like
      if (/^\$\{\w*Id\}/.test(address)) return;
      out.set(`${method} ${address}`, { method, address, file: f });
    };
    for (const m of text.matchAll(CALL)) add(m[1].toUpperCase(), m[3]);
    for (const m of text.matchAll(CALL_NAMED)) if (names[m[2]] !== undefined) add(m[1].toUpperCase(), names[m[2]]);
  }
  return [...out.values()].sort((a, b) => (a.address + a.method).localeCompare(b.address + b.method));
}
