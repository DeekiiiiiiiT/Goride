// Borrows the way to every Fleet screen from the side-by-side checks (e2e/fleet-*-side-by-side.spec.ts),
// so the paths live in one place. Loads those spec files without the Playwright runner:
// `test` is a stand-in that keeps their "make test data" and "clean up" steps, which `makeTestData` can run.
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = new URL('..', import.meta.url).href; // e2e/
const store = (globalThis.__fleetShots = { shots: {}, made: {}, before: {}, after: {}, now: '' });

const FAKE_TEST = `
import * as pw from ${JSON.stringify('@playwright/test')};
const s = globalThis.__fleetShots;
const test = () => {};
test.beforeAll = (fn) => (s.before[s.now] = fn);
test.afterAll = (fn) => (s.after[s.now] = fn);
test.beforeEach = test.afterEach = test.setTimeout = test.skip = test.step = () => {};
test.describe = () => {};
test.describe.configure = () => {};
const { expect, chromium, devices } = pw.default ?? pw;
export { test, expect, chromium, devices };`;

registerHooks({
  resolve(spec, ctx, next) {
    const from = ctx.parentURL ?? '';
    if (from.startsWith(HERE) && from.endsWith('-side-by-side.spec.ts')) {
      if (spec === '@playwright/test') return { url: new URL('__fake-test.mjs', HERE).href, shortCircuit: true };
      if (spec === './fleetSideBySidePage') return { url: new URL('__fake-page.mjs', HERE).href, shortCircuit: true };
    }
    if (from.startsWith(HERE) && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec)) {
      const ts = new URL(`${spec}.ts`, from);
      if (existsSync(fileURLToPath(ts))) return next(ts.href, ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url.endsWith('/__fake-test.mjs')) return { format: 'module', source: FAKE_TEST, shortCircuit: true };
    if (url.endsWith('/__fake-page.mjs')) return { format: 'module', source: 'export const registerSideBySide = () => {};', shortCircuit: true };
    const r = next(url, ctx);
    if (!url.endsWith('-side-by-side.spec.ts')) return r;
    const keep = `\nglobalThis.__fleetShots.shots[globalThis.__fleetShots.now] = SHOTS;\nif (typeof made !== 'undefined') globalThis.__fleetShots.made[globalThis.__fleetShots.now] = made;\n`;
    return { ...r, source: String(r.source) + keep };
  },
});

/** Every shot of one section: { key, title, go(page) }[]. */
export async function shotsOf(section) {
  store.now = section;
  await import(pathToFileURL(fileURLToPath(new URL(`fleet-${section}-side-by-side.spec.ts`, HERE))).href);
  return store.shots[section];
}

/** Money and Tolls need a test policy / test tags on the test copy. Makes them, and returns the clean-up. */
export async function makeTestData(browser, use, sections) {
  const undo = [];
  for (const s of sections) {
    const ti = { project: { name: 'phone', use } };
    undo.push(async () => store.after[s]?.({ browser }, ti));
    await store.before[s]?.({ browser }, ti);
    if (store.made[s]) store.made[s].desktop = store.made[s].phone;
  }
  return async () => {
    const bad = [];
    for (const u of undo) await u().catch((e) => bad.push(e.message));
    if (bad.length) throw new Error(bad.join(' | '));
  };
}
