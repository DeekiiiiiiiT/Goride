import { test, type Page } from "@playwright/test";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { closeDialog, lookProblems, openDialog } from "./fleetMaintenanceCheckHelpers";

/** One screen to capture: the app at phone and desktop size, next to its Stitch picture(s). */
export type Shot = {
  key: string;
  title: string;
  /** Stitch screen folder names (phone, desktop). */
  stitch: { phone?: string; desktop?: string };
  go: (page: Page) => Promise<void>;
};

type Opts = { section: string; prefix: string; SHOTS: Shot[]; PHONE_DIRS: string[]; WEB_DIRS: string[]; OUT: string };

/** Short code the owner copies: V05-P = screen 5 of that section, phone (D = desktop). */
const codeFor = (prefix: string, i: number, device: string) => `${prefix}${String(i + 1).padStart(2, "0")}-${device === "phone" ? "P" : "D"}`;

function stitchFile(dirs: string[], name?: string): string | null {
  if (!name) return null;
  for (const d of dirs) {
    const f = join(d, name, "screen.png");
    if (existsSync(f)) return f;
  }
  return null;
}
function allStitch(dirs: string[]): string[] {
  const out: string[] = [];
  for (const d of dirs) if (existsSync(d)) for (const n of readdirSync(d)) if (existsSync(join(d, n, "screen.png")) && !/^roam_fleet/.test(n)) out.push(n);
  return out;
}

export type Row = { code: string; order: number; key: string; title: string; device: string; app?: string; stitch?: string | null; problems: string[]; note?: string };



/**
 * Picture of the WHOLE open pop-up, not only the part on screen: lets every scrolling box inside it grow to its
 * full height, makes the window tall enough, takes the picture, then puts the window back.
 */
export async function shootWholeDialog(page: Page, file: string) {
  const dialog = openDialog(page);
  const size = page.viewportSize()!;
  const needed = await dialog.evaluate((root) => {
    const loosen = (el: HTMLElement) => {
      const cs = getComputedStyle(el);
      if (/(auto|scroll|hidden)/.test(cs.overflowY) || cs.maxHeight !== "none") {
        el.style.overflow = "visible";
        el.style.maxHeight = "none";
        if (el !== root) el.style.height = "auto";
      }
      if (cs.position === "sticky") el.style.position = "static";
    };
    loosen(root as HTMLElement);
    root.querySelectorAll<HTMLElement>("*").forEach(loosen);
    (root as HTMLElement).style.height = "auto";
    const r = root.getBoundingClientRect();
    return Math.ceil(Math.max(r.height, root.scrollHeight) + 40);
  });
  if (needed > size.height) await page.setViewportSize({ width: size.width, height: Math.min(needed, 12000) });
  await page.waitForTimeout(500);
  await dialog.screenshot({ path: file });
  await page.setViewportSize(size);
}


/** Adds one capture test per screen and builds the side-by-side page after each device. */
export function registerSideBySide(o: Opts) {
  const rows: Row[] = [];
  test.describe.configure({ mode: "serial" });
for (const [i, s] of o.SHOTS.entries()) {
  test(`capture ${s.key}`, async ({ page }, ti) => {
    const device = ti.project.name;
    const stitchName = device === "phone" ? s.stitch.phone : s.stitch.desktop;
    const dir = join(o.OUT, device);
    mkdirSync(dir, { recursive: true });
    const row: Row = { code: codeFor(o.prefix, i, device), order: i, key: s.key, title: s.title, device, stitch: stitchFile(device === "phone" ? o.PHONE_DIRS : o.WEB_DIRS, stitchName), problems: [] };
    try {
      await s.go(page);
      const file = join(dir, `${s.key}.png`);
      row.problems = await lookProblems(page);
      if (await openDialog(page).count()) await shootWholeDialog(page, file);
      else await page.screenshot({ path: file, fullPage: true });
      row.app = file;
    } catch (e) {
      row.note = `Could not open on the test copy: ${String((e as Error).message).split("\n")[0].slice(0, 140)}`;
    }
    await closeDialog(page).catch(() => {});
    rows.push(row);
  });
}

test.afterAll(async ({}, ti) => {
  const device = ti.project.name;
  const mine = rows.filter((r) => r.device === device);
  writeFileSync(join(o.OUT, `${device}.json`), JSON.stringify(mine, null, 2));
  buildPage();
});

function buildPage() {
  const { SHOTS, PHONE_DIRS, WEB_DIRS, OUT } = o;
  const all: Row[] = [];
  for (const d of ["phone", "desktop"]) {
    const f = join(OUT, `${d}.json`);
    if (existsSync(f)) all.push(...JSON.parse(readFileSync(f, "utf8")));
  }
  const url = (f?: string | null) => (f ? pathToFileURL(f).href : "");
  const used = new Set(SHOTS.flatMap((s) => [s.stitch.phone, s.stitch.desktop]).filter(Boolean) as string[]);
  const notShown = [
    ...allStitch(PHONE_DIRS).filter((n) => !used.has(n)).map((n) => ({ n, dev: "phone", f: stitchFile(PHONE_DIRS, n) })),
    ...allStitch(WEB_DIRS).filter((n) => !used.has(n)).map((n) => ({ n, dev: "desktop", f: stitchFile(WEB_DIRS, n) })),
  ];
  all.sort((a, b) => a.order - b.order || a.device.localeCompare(b.device) * -1);
  const copyBtn = (code: string) => `<button class="copy" onclick="copyCode('${code}', this)">${code} <span>Copy</span></button>`;
  const card = (r: Row) => `
    <section class="pair ${r.device}" id="${r.code}">
      <h2>${copyBtn(r.code)} ${r.title} <span class="dev">${r.device}</span></h2>
      <div class="cols">
        <figure><figcaption>App (test copy)</figcaption>${r.app ? `<img loading="lazy" src="${url(r.app)}">` : `<p class="miss">${r.note ?? "Not shown"}</p>`}</figure>
        <figure><figcaption>Stitch</figcaption>${r.stitch ? `<img loading="lazy" src="${url(r.stitch)}">` : `<p class="miss">No Stitch picture for this one</p>`}</figure>
      </div>
      <p class="${r.problems.length ? "bad" : "ok"}">${r.problems.length ? "Look check: " + r.problems.join(" · ") : "Look check: pass"}</p>
    </section>`;
  const html = `<!doctype html><meta charset="utf-8"><title>${o.section}: app vs Stitch</title>
<style>
body{font-family:system-ui,sans-serif;margin:24px;background:#f5f6fe;color:#0b1026}
h1{font-size:26px;margin:0 0 4px} .sub{color:#475569;margin:0 0 20px}
.pair{background:#fff;border-radius:20px;padding:16px 20px;margin:0 0 20px;box-shadow:0 8px 24px -16px rgba(79,70,229,.4)}
h2{font-size:18px;margin:0 0 10px} .dev{font-size:12px;background:#eef2ff;color:#4f46e5;border-radius:99px;padding:2px 10px;margin-left:6px}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start}
figure{margin:0} figcaption{font-size:13px;font-weight:600;color:#64748b;margin-bottom:6px}
img{width:100%;border:1px solid #e2e8f0;border-radius:12px}
.phone img{max-width:393px}
.ok{color:#047857;font-size:14px} .bad{color:#be123c;font-size:14px;font-weight:600} .miss{color:#b45309}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}
.grid figure{background:#fff;border-radius:14px;padding:8px} .grid figcaption{font-size:12px}
.copy{font:700 15px system-ui;color:#fff;background:linear-gradient(90deg,#4f46e5,#0ea5e9);border:0;border-radius:12px;padding:8px 12px;margin-right:8px;cursor:pointer}
.copy span{font-weight:500;opacity:.85;margin-left:4px}
.grid .copy{font-size:13px;padding:6px 10px;margin:0 0 6px}
</style>
<script>
function copyCode(code, btn){
  const done=()=>{const s=btn.querySelector('span'); s.textContent='Copied'; setTimeout(()=>s.textContent='Copy',1500);};
  if (navigator.clipboard && window.isSecureContext) { navigator.clipboard.writeText(code).then(done); return; }
  const t=document.createElement('textarea'); t.value=code; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); done();
}
</script>
<h1>${o.section}: app vs Stitch</h1>
<p class="sub">Test copy, ${new Date().toLocaleString()}. Left is the app, right is the Stitch drawing. Data differs on purpose; look at layout, colours, buttons and wording.<br><b>To report one:</b> press its code button, paste it to Claude and say what's wrong, e.g. "${o.prefix}05-P: button should be full width".</p>
${all.map(card).join("")}
<h2>Stitch screens with no app picture here (${notShown.length})</h2>
<p class="sub">These need data the test copy doesn't have, or a deeper step. Check them by hand when it matters.</p>
<div class="grid">${notShown.map((x, j) => `<figure id="S${String(j + 1).padStart(2, "0")}">${copyBtn(`S${String(j + 1).padStart(2, "0")}`)}<figcaption>${x.dev} · ${x.n.replace(/_/g, " ")}</figcaption><img loading="lazy" src="${url(x.f)}"></figure>`).join("")}</div>`;
  writeFileSync(join(OUT, "index.html"), html);
}
}
