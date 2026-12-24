import { test, type Page } from "@playwright/test";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  carAction,
  carButton,
  closeDialog,
  isPhone,
  lookProblems,
  openCarMenu,
  openDialog,
  openMaintenance,
} from "./fleetMaintenanceCheckHelpers";

/**
 * Side-by-side page: every Maintenance screen the test copy can show, next to its Stitch picture, at phone
 * and desktop size, with the free look check under each. Nothing is saved.
 * Run: pnpm check:maintenance:side-by-side   then open playwright-report/maintenance-side-by-side/index.html
 *
 * Stitch pictures: the exported folders (each screen = a folder with screen.png). Change with
 * STITCH_PHONE_DIR / STITCH_WEB_DIRS (several folders separated by ";").
 */
const DL = join(homedir(), "Downloads");
const PHONE_DIRS = (process.env.STITCH_PHONE_DIR ||
  join(DL, "stitch_roam_fleet_mobile_maintenance", "stitch_roam_fleet_mobile_maintenance")).split(";");
const WEB_DIRS = (process.env.STITCH_WEB_DIRS ||
  [
    join(DL, "stitch_roam_fleet_maintenance_hub PART 1", "stitch_roam_fleet_maintenance_hub"),
    join(DL, "stitch_roam_fleet_maintenance_hub part 2", "stitch_roam_fleet_maintenance_hub"),
  ].join(";")).split(";");
const OUT = resolve("playwright-report", "maintenance-side-by-side");

type Shot = {
  key: string;
  title: string;
  /** Stitch screen folder names (phone, desktop). */
  stitch: { phone?: string; desktop?: string };
  go: (page: Page) => Promise<void>;
};

/** Phone: a part's buttons show once its row is tapped. */
async function openFirstPart(page: Page) {
  if (isPhone(page)) await page.getByTestId("mm-due-line").first().getByRole("button").first().click();
}
async function due(page: Page) {
  await openMaintenance(page, "by-vehicle");
  await carButton(page, "View due items");
}
async function inDue(page: Page, name: string) {
  await due(page);
  if (/schedule/.test(name)) await openFirstPart(page);
  await page.getByTestId("mm-due-drawer").getByRole("button", { name }).first().click();
  await page.waitForTimeout(900);
}
async function logService(page: Page, step2 = false) {
  await openMaintenance(page, "by-vehicle");
  await carButton(page, "Log service");
  if (!step2) return;
  const d = openDialog(page);
  await d.getByText("Type it in").click();
  await d.getByPlaceholder(/195,192/).fill("250000");
  await d.getByRole("button", { name: "Continue" }).click();
  await page.waitForTimeout(1200);
}

const SHOTS: Shot[] = [
  { key: "home", title: "Maintenance home", stitch: { phone: "maintenance_phone_home_loaded", desktop: "maintenance_desktop_by_vehicle_loaded" }, go: (p) => openMaintenance(p) },
  { key: "by-vehicle", title: "By vehicle", stitch: { phone: "by_vehicle_phone_loaded", desktop: "maintenance_desktop_by_vehicle_loaded" }, go: (p) => openMaintenance(p, "by-vehicle") },
  {
    key: "filters", title: "By vehicle · filters", stitch: { phone: "by_vehicle_phone_filter_bottom_sheet_open" },
    go: async (p) => { await openMaintenance(p, "by-vehicle"); if (isPhone(p)) { await p.getByRole("button", { name: "Filters" }).click(); await p.waitForTimeout(900); } },
  },
  { key: "car-menu", title: "Car ⋯ actions", stitch: { phone: "by_vehicle_phone_car_actions_bottom_sheet_open" }, go: async (p) => { await openMaintenance(p, "by-vehicle"); if (isPhone(p)) await openCarMenu(p); } },
  { key: "due-items", title: "Due items", stitch: { phone: "due_items_phone_loaded", desktop: "due_items_desktop_loaded_drawer_over_by_vehicle" }, go: due },
  { key: "change-car", title: "Change for this car", stitch: { phone: "change_for_this_car_phone_bottom_sheet", desktop: "change_for_this_car_desktop_loaded_dialog_over_due_items" }, go: (p) => inDue(p, "Change for this car") },
  { key: "why", title: "Why this schedule?", stitch: { phone: "why_this_schedule_phone_bottom_sheet", desktop: "why_this_schedule_desktop_loaded_dialog_over_due_items" }, go: (p) => inDue(p, "Why this schedule?") },
  { key: "custom", title: "Set custom schedule", stitch: { phone: "set_custom_schedule_phone_bottom_sheet", desktop: "set_custom_schedule_desktop_loaded_dialog_over_due_items" }, go: (p) => inDue(p, "Set custom schedule") },
  { key: "fill-history", title: "Fill in service history", stitch: { phone: "fill_in_service_history_phone_loaded", desktop: "fill_in_service_history_desktop_loaded_dialog_over_due_items" }, go: (p) => inDue(p, "Fill in history") },
  { key: "log-odometer", title: "Log odometer", stitch: { phone: "log_odometer_phone_bottom_sheet", desktop: "log_odometer_desktop_loaded_dialog_over_by_vehicle" }, go: async (p) => { await openMaintenance(p, "by-vehicle"); await carAction(p, "Log odometer"); } },
  { key: "odo-history", title: "Odometer history", stitch: { phone: "odometer_history_phone_loaded", desktop: "odometer_history_desktop_loaded_drawer_over_by_vehicle" }, go: async (p) => { await openMaintenance(p, "by-vehicle"); await carAction(p, "Odometer history"); } },
  {
    key: "which-car", title: "Log service · which car", stitch: { phone: "log_service_which_car_phone_bottom_sheet", desktop: "log_service_which_car_desktop_loaded_dialog_over_maintenance" },
    go: async (p) => { await openMaintenance(p); await p.getByRole("button", { name: "Log service" }).first().click(); await p.waitForTimeout(900); },
  },
  { key: "log-step1", title: "Log service · step 1", stitch: {}, go: (p) => logService(p) },
  { key: "log-step2", title: "Log service · step 2", stitch: {}, go: (p) => logService(p, true) },
  { key: "ledger", title: "Service ledger", stitch: { phone: "service_ledger_phone_loaded", desktop: "service_ledger_desktop_loaded" }, go: (p) => openMaintenance(p, "service-ledger") },
  { key: "work-orders", title: "Work orders", stitch: { phone: "work_orders_phone_loaded", desktop: "work_orders_desktop_loaded" }, go: (p) => openMaintenance(p, "work-orders") },
  {
    key: "new-wo", title: "New work order", stitch: { phone: "new_work_order_phone_full_screen_pick_a_car", desktop: "new_work_order_desktop_pick_a_car_side_panel_over_work_orders" },
    go: async (p) => { await openMaintenance(p, "work-orders"); await p.getByRole("button", { name: /New work order/ }).first().click(); await p.waitForTimeout(900); },
  },
  {
    key: "owed", title: "Owed to drivers", stitch: {},
    go: async (p) => { await openMaintenance(p, "work-orders"); await p.getByRole("button", { name: /Owed to driver/ }).first().click(); await p.waitForTimeout(1500); },
  },
  { key: "find-parts", title: "Find parts", stitch: { phone: "find_parts_phone_which_car_loaded", desktop: "find_parts_desktop_which_car_loaded" }, go: (p) => openMaintenance(p, "find-parts") },
  { key: "not-done", title: "Not done yet", stitch: { phone: "not_done_yet_phone_loaded", desktop: "not_done_yet_desktop_loaded" }, go: (p) => openMaintenance(p, "not-done-yet") },
  { key: "requests", title: "Requests", stitch: { phone: "requests_phone_loaded", desktop: "maintenance_requests_desktop_loaded" }, go: (p) => openMaintenance(p, "requests") },
  { key: "papers", title: "Papers", stitch: { phone: "papers_phone_loaded", desktop: "maintenance_papers_desktop_loaded" }, go: (p) => openMaintenance(p, "papers") },
  { key: "schedule", title: "Schedule", stitch: { phone: "schedule_phone_loaded", desktop: "maintenance_schedule_desktop_loaded" }, go: (p) => openMaintenance(p, "schedule") },
];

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

type Row = { code: string; order: number; key: string; title: string; device: string; app?: string; stitch?: string | null; problems: string[]; note?: string };
const rows: Row[] = [];

test.describe.configure({ mode: "serial" });

/** Short code the owner copies: M05-P = Maintenance screen 5, phone (D = desktop). */
const codeFor = (i: number, device: string) => `M${String(i + 1).padStart(2, "0")}-${device === "phone" ? "P" : "D"}`;

/**
 * Picture of the WHOLE open pop-up, not only the part on screen: lets every scrolling box inside it grow to its
 * full height, makes the window tall enough, takes the picture, then puts the window back.
 */
async function shootWholeDialog(page: Page, file: string) {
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

for (const [i, s] of SHOTS.entries()) {
  test(`capture ${s.key}`, async ({ page }, ti) => {
    const device = ti.project.name;
    const stitchName = device === "phone" ? s.stitch.phone : s.stitch.desktop;
    const dir = join(OUT, device);
    mkdirSync(dir, { recursive: true });
    const row: Row = { code: codeFor(i, device), order: i, key: s.key, title: s.title, device, stitch: stitchFile(device === "phone" ? PHONE_DIRS : WEB_DIRS, stitchName), problems: [] };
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
  writeFileSync(join(OUT, `${device}.json`), JSON.stringify(mine, null, 2));
  buildPage();
});

function buildPage() {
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
  const html = `<!doctype html><meta charset="utf-8"><title>Maintenance: app vs Stitch</title>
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
<h1>Maintenance: app vs Stitch</h1>
<p class="sub">Test copy, ${new Date().toLocaleString()}. Left is the app, right is the Stitch drawing. Data differs on purpose; look at layout, colours, buttons and wording.<br><b>To report one:</b> press its code button, paste it to Claude and say what's wrong, e.g. "M05-P: button should be full width".</p>
${all.map(card).join("")}
<h2>Stitch screens with no app picture here (${notShown.length})</h2>
<p class="sub">These need data the test copy doesn't have, or a deeper step. Check them by hand when it matters.</p>
<div class="grid">${notShown.map((x, j) => `<figure id="S${String(j + 1).padStart(2, "0")}">${copyBtn(`S${String(j + 1).padStart(2, "0")}`)}<figcaption>${x.dev} · ${x.n.replace(/_/g, " ")}</figcaption><img loading="lazy" src="${url(x.f)}"></figure>`).join("")}</div>`;
  writeFileSync(join(OUT, "index.html"), html);
}
