import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { code, expect, look as one, person, sql, lit, type Person } from "./partnersCheckHelpers";
import { TESTCOPY_API, TESTCOPY_SLOT } from "./testcopySlot";

/** Roam Plug Admin at Roam Plug's own address: `${baseURL}/admin`. */
const env = readFileSync(join(__dirname, `../apps/plug/.env.testcopy${TESTCOPY_SLOT === "a" ? "" : `-${TESTCOPY_SLOT}`}`), "utf8"); const of = (k: string) => new RegExp(`^${k}=(.*)$`, "m").exec(env)?.[1].trim() ?? "";
export const ADMIN_KEY = `sb-${of("VITE_SUPABASE_PROJECT_ID") || "local"}-auth-roamplug-admin`;
const ANON = of("VITE_SUPABASE_ANON_KEY");
const auth = async (path: string, body: unknown, token: string, again = true): Promise<any> => { const r = await fetch(`${TESTCOPY_API}/auth/v1/${path}`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }); const j = await r.json(); if (r.status >= 500 && again) { await new Promise((f) => { setTimeout(f, 500); }); return auth(path, body, token, false); } if (!r.ok) throw new Error(`${path}: ${r.status} ${JSON.stringify(j)}`); return j; };
export type Access = "owner" | "support" | "viewer";
export type Staff = Person & { secret: string };
/** Staff with the second step done already. */
export async function staff(access: Access, name = { owner: "Oda Owner", support: "Sam Support", viewer: "Vi Viewer" }[access]): Promise<Staff> {
  const p = await person(name); sql(`insert into explorer.staff (user_id, access) values (${lit(p.id)}, ${lit(access)})`);
  const t = p.session.access_token; const f = await auth("factors", { factor_type: "totp", friendly_name: "x" }, t); const c = await auth(`factors/${f.id}/challenge`, {}, t); const session = await auth(`factors/${f.id}/verify`, { challenge_id: c.id, code: code(f.totp.secret) }, t);
  return { ...p, session, secret: f.totp.secret };
}
/** Staff who hasn't set up the second step. */
export async function newStaff(access: Access): Promise<Person> { const p = await person("Nia New"); sql(`insert into explorer.staff (user_id, access) values (${lit(p.id)}, ${lit(access)})`); return p; }
export async function go(page: Page, who: Person, path = "") {
  await page.goto("/admin"); await page.evaluate(([k, s]) => { localStorage.removeItem(k); sessionStorage.clear(); localStorage.setItem(k, s); }, [ADMIN_KEY, JSON.stringify(who.session)]); await page.goto(`/admin${path}`);
}
/** What is on screen now, in light and dark. */
export async function look(page: Page, name: string) { const dark = (on: boolean) => page.evaluate((d) => document.documentElement.classList.toggle("dark", d), on); await dark(false); await one(page, name); await dark(true); await one(page, `${name}-dark`); await dark(false); }
export const title = (page: Page, name: string | RegExp) => expect(page.getByRole("heading", { level: 1, name, exact: typeof name === "string" })).toBeVisible();
export async function typeCode(page: Page, secret: string) { await page.getByLabel("Type the 6 numbers").fill(code(secret)); }
/** The key, however this size shows it. */
export async function keyOf(page: Page) { const c = page.locator("code"); const no = page.getByRole("button", { name: "Can't scan it" }); await expect(c.or(no).first()).toBeVisible(); if (await no.count()) await no.click(); return (await c.innerText()).replace(/\s/g, ""); }
export async function askPlug(who: Person, method: string, path: string, body?: unknown) { const r = await fetch(`${TESTCOPY_API}/functions/v1/explorer/plug-admin${path}`, { method, headers: { apikey: ANON, Authorization: `Bearer ${who.session.access_token}`, "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: (await r.json().catch(() => ({}))) as any }; }
