import { spawnSync } from "node:child_process";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test as base, type Page } from "@playwright/test";
import { PHONE, phoneTest, underButtons } from "./plugPhone";
import { TESTCOPY_API, TESTCOPY_DB_CONTAINER, TESTCOPY_SLOT } from "./testcopySlot";

const env = spawnSync("docker", ["inspect", TESTCOPY_DB_CONTAINER.replace("supabase_db_", "supabase_edge_runtime_"), "--format", "{{range .Config.Env}}{{println .}}{{end}}"], { encoding: "utf8" }).stdout;
const keyOf = (n: string) => (env.split("\n").find((l) => l.startsWith(`${n}=`)) ?? "").slice(n.length + 1).trim();
const ANON = keyOf("SUPABASE_ANON_KEY"), SERVICE = keyOf("SUPABASE_SERVICE_ROLE_KEY");
const appEnv = readFileSync(join(__dirname, `../apps/partners/.env.testcopy${TESTCOPY_SLOT === "a" ? "" : `-${TESTCOPY_SLOT}`}`), "utf8");
const PROJECT = /^VITE_SUPABASE_PROJECT_ID=(.*)$/m.exec(appEnv)?.[1].trim() || "local";
const STORE = `sb-${PROJECT}-auth-partners`;
/** Where Roam Plug keeps its sign-in. */
export const PLUG_KEY = `sb-${PROJECT}-auth-plug`;
export const lit = (v: unknown) => `'${String(v).replace(/'/g, "''")}'`;
export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export function sql(q: string): string {
  const r = spawnSync("docker", ["exec", "-i", TESTCOPY_DB_CONTAINER, "psql", "-U", "postgres", "-At", "-v", "ON_ERROR_STOP=1"], { input: q, encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
}
/** The 6-digit code an authenticator app would show now. */
export function code(secret: string): string {
  let bits = ""; for (const c of secret.replace(/[=\s]/g, "").toUpperCase()) bits += "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0");
  const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac("sha1", Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))).update(m).digest(); const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}
async function auth(path: string, body: unknown, token = ANON) {
  const r = await fetch(`${TESTCOPY_API}/auth/v1/${path}`, { method: "POST", headers: { apikey: token === SERVICE ? SERVICE : ANON, Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json(); if (!r.ok) throw new Error(`${path}: ${r.status} ${JSON.stringify(j)}`); return j;
}
/** What the link in a "choose a new password" email holds. */
export const resetToken = async (email: string): Promise<string> => (await auth("admin/generate_link", { type: "recovery", email }, SERVICE)).hashed_token;
export type Person = { id: string; name: string; email: string; password: string; session: any };
export async function person(name: string): Promise<Person> {
  const email = `ui-${randomUUID().slice(0, 10)}@local.test`, password = `Aa1${randomUUID()}`;
  const u = await auth("admin/users", { email, password, email_confirm: true, user_metadata: { full_name: name } }, SERVICE);
  return { id: u.id, name, email, password, session: await auth("token?grant_type=password", { email, password }) };
}
// The local server drops connections when one check sends dozens in the same instant: 8 at a time.
let sending = 0; const waiting: (() => void)[] = [];
export async function call(who: Person, method: string, path: string, body?: unknown) {
  if (sending >= 8) await new Promise<void>((go) => waiting.push(go)); else sending++;
  try { return await send(who, method, path, body); } finally { const next = waiting.shift(); if (next) next(); else sending--; }
}
async function send(who: Person, method: string, path: string, body?: unknown) {
  const r = await fetch(`${TESTCOPY_API}/functions/v1/partners${path}`, { method, headers: { apikey: ANON, Authorization: `Bearer ${who.session.access_token}`, "Content-Type": "application/json", "Idempotency-Key": randomUUID() }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); return { status: r.status, body: j as any };
}
async function must(who: Person, method: string, path: string, body?: unknown) { const r = await call(who, method, path, body); if (r.status >= 300) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(r.body)}`); return r.body; }

export type Store = { id: string; name: string; shop: string; owner: Person; item: (o: Record<string, unknown>) => Promise<string>; sell: (lines: [string, number][]) => Promise<any>; join: (name: string, role: "owner" | "manager" | "staff") => Promise<Person>; addShop: (name: string) => Promise<string>; count: (id: string) => number; must: (m: string, p: string, b?: unknown) => Promise<any> };
export async function store(status = "approved", name = `Shop ${randomUUID().slice(0, 6)}`, /** What it does. Left out: an older app's join, a parts store. */ sections?: ("auto_parts" | "mechanics")[]): Promise<Store> {
  const owner = await person("Olive Owner");
  const j = await must(owner, "POST", "/join", { ...(sections ? { sections } : {}), business: { name, phone: "876-555-0100", email: owner.email, parish: "Kingston" }, shop: { name: "Main shop", parish: "Kingston", lat: 18.01, lng: -76.79, hours: { mon: ["08:00", "17:00"], sun: null } } });
  const id = j.businessId as string, shop = j.shopId as string;
  if (status !== "waiting") sql(`update partners.business set status = ${lit(status)}${status === "suspended" ? ", status_reason = 'Checking stock'" : ""}${status === "approved" ? ", approved_at = now()" : ""} where id = ${lit(id)}; update partners.business_section set approved_at = now() where business_id = ${lit(id)} and is_on`);
  const go = (m: string, p: string, b?: unknown) => must(owner, m, `/b/${id}${p}`, b);
  return {
    id, name, shop, owner, must: go,
    item: async (o) => (await go("POST", "/stock", { shopId: shop, name: "Oil filter", condition: "new", price: 1500, count: 4, ...o })).itemId,
    sell: (lines) => go("POST", "/sales", { shopId: shop, lines: lines.map(([itemId, qty]) => ({ itemId, qty, price: 1500 })) }),
    join: async (who, role) => {
      const p = await person(who); sql(`insert into partners.member (business_id, user_id, role, created_by) values (${lit(id)}, ${lit(p.id)}, ${lit(role)}, ${lit(owner.id)})`); return p;
    },
    addShop: async (n) => (await go("POST", "/shops", { name: n, parish: "St James" })).shopId,
    count: (i) => Number(sql(`select on_hand from partners.stock_item where id = ${lit(i)}`)),
  };
}
/** A Roam person with a role and no authenticator yet. */
export async function roamPerson(role: string): Promise<Person> {
  const p = await person(role === "platform_analyst" ? "Ana Analyst" : "Roam Staff");
  sql(`insert into platform.user_roles (user_id, role_id) select ${lit(p.id)}, id from platform.roles where name = ${lit(role)}`); return p;
}
/** Dominion staff, signed in with both steps, the way Dominion's server asks for. */
export async function dominionPerson(role: "platform_owner" | "platform_support" | "platform_analyst"): Promise<Person> {
  const p = await roamPerson(role); sql(`update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}') || jsonb_build_object('role', ${lit(role)}) where id = ${lit(p.id)}`);
  const first = await auth("token?grant_type=password", { email: p.email, password: p.password }), token = first.access_token as string;
  const factor = await auth("factors", { factor_type: "totp", friendly_name: "check" }, token), challenge = await auth(`factors/${factor.id}/challenge`, {}, token);
  return { ...p, session: await auth(`factors/${factor.id}/verify`, { challenge_id: challenge.id, code: code(factor.totp.secret) }, token) };
}
export async function open(page: Page, who: Person, path = "/") {
  await page.goto("/sign-in");
  await page.evaluate(([k, s]) => { for (const x of Object.keys(localStorage)) if (x.includes("-auth-")) localStorage.removeItem(x); localStorage.setItem(k, s); }, [STORE, JSON.stringify(who.session)]);
  await page.goto(path);
}
/** The same person in a second window. */
export async function as(page: Page, who: Person, path = "/") {
  const v = page.viewportSize()!; const ctx = await page.context().browser()!.newContext({ viewport: v, hasTouch: v.width < 1000, isMobile: v.width < 500, serviceWorkers: "block", baseURL: new URL(page.url()).origin }); const p = await ctx.newPage(); await open(p, who, path); return p;
}
/** Puts the shop's pin down with a tap in the middle of the island. */
export async function putPin(page: Page) { await page.getByRole("group", { name: "Where the shop is" }).click(); await expect(page.getByText("Drag the pin to the shop door")).toBeVisible(); }
export const isPhone = (page: Page) => page.viewportSize()!.width < 768;
export const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
export const sheet = (page: Page) => page.getByRole("dialog");
export const sBtn = (page: Page, name: string | RegExp) => sheet(page).getByRole("button", { name, exact: typeof name === "string" });
export const toast = (page: Page, text: string | RegExp) => expect(page.locator("[data-toast]").filter({ hasText: text })).toBeVisible();
export async function menu(page: Page, item: string, label = "More actions") { await btn(page, label).first().click(); await page.getByRole("menuitem", { name: item, exact: true }).click(); }

const shots = process.env.PARTNERS_SHOTS;
/** The look rules on whatever is on screen now: size of targets, no side-scroll, no link-looking buttons, J$ only. */
export async function look(page: Page, name: string) {
  await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(250);
  const bad = await page.evaluate((min) => {
    const out: string[] = []; const over = document.documentElement.scrollWidth - innerWidth; if (over > 0) out.push(`side-scroll ${over}px`);
    const top = document.querySelector('[data-camera]') ?? document.querySelector('[role="dialog"]') ?? document.body;
    for (const e of top.querySelectorAll<HTMLElement>('button, a[href], input:not([type="hidden"]), select, textarea, [role="switch"]')) {
      const r = e.getBoundingClientRect(); const s = getComputedStyle(e); if (!r.width || !r.height || s.visibility === "hidden" || s.opacity === "0" || e.closest(".sr-only, .leaflet-container, [hidden]") || e.classList.contains("sr-only")) continue;
      // The (i) and small ticks get their size from the area around them.
      const after = getComputedStyle(e, "::after"); const grow = after.position === "absolute" && after.content !== "none" ? parseFloat(after.height) || 0 : 0; const box = e.closest("label")?.getBoundingClientRect();
      const clip = e.closest(".card, [role='dialog']")?.getBoundingClientRect(); const slides = (() => { for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth) return true; return false; })(); if (clip && !slides && r.right > clip.right + 1) out.push("runs off its card: " + (e.getAttribute("aria-label") || e.innerText).slice(0, 40));
      const h = Math.max(r.height, grow, box && (e as HTMLInputElement).type !== "text" ? box.height : 0);
      const n = (e.getAttribute("aria-label") || e.innerText || e.getAttribute("name") || e.tagName).trim().slice(0, 40); if (h < min - 0.6) { if (!e.closest('[data-delete-account], [role="dialog"][aria-label*="account" i]') && !(n === "Close" && /Hand over your business first|Your car is at/.test(top.textContent ?? ""))) out.push(`${n}: ${Math.round(h)}px high`); } // that sheet is shared with the other Roam apps
      if (s.textDecorationLine.includes("underline")) out.push(`${n}: looks like a link`);
      if (/^(BUTTON|A)$/.test(e.tagName) && [...e.children].some((c) => { const b = c.getBoundingClientRect(); return b.width > 0 && (b.right > r.right + 1 || b.left < r.left - 1); }) || (e.tagName === "A" && e.scrollWidth > e.clientWidth + 2 && s.display.includes("flex"))) out.push(`${n}: words cut off`);
    }
    const t = document.body.innerText; if (document.querySelector(".rp")) { if (/J\$/.test(t)) out.push("J$ in Roam Plug, which shows $"); } else if (/(^|[^J])\$\s?\d/.test(t)) out.push("an amount without J$"); if (/undefined|NaN|\[object|Holo Parts/.test(t)) out.push("broken words"); return [...new Set(out)];
  }, isPhone(page) ? 48 : 44);
  if (PHONE && page.url().startsWith("http://localhost/")) bad.push(...await underButtons(page));
  if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, `${base.info().project.name}-${name}.png`) }); }
  expect.soft(bad, name).toEqual([]);
}
export const test = (PHONE ? phoneTest : base).extend<{ quiet: void }>({
  // Any script error on any screen fails the test.
  quiet: [async ({ page }, use) => { const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message)); await use(); expect(errors).toEqual([]); }, { auto: true }],
});
export { expect };
