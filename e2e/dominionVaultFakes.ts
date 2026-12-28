import { expect, type Page, type Route } from "@playwright/test";
import { lookProblems } from "./fleetMaintenanceCheckHelpers";

/**
 * Made-up answers for the Dominion sign-in and Home checks, so every situation (locked out, no signal, first-time code,
 * a part that fails) can be shown without touching an account. Nothing here is a real key: the tokens are unsigned.
 */
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
export const PERSON = "a7e50001-0000-4000-8000-0000000000aa";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
export const reply = (route: Route, status: number, body: unknown) =>
  route.request().method() === "OPTIONS"
    ? route.fulfill({ status: 204, headers: cors })
    : route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });

export type Fake = {
  role?: string;
  email?: string;
  name?: string;
  /** Has an authenticator already. */
  enrolled?: boolean;
  /** What the door answers to a password. Default: right. */
  login?: (route: Route) => unknown;
  verify?: (route: Route) => unknown;
  challenge?: (route: Route) => unknown;
  home?: Partial<Record<"quality" | "changes" | "consumers" | "stats" | "vehicles" | "places" | "notices", (route: Route) => unknown>>;
};

export function userOf(f: Fake) {
  return {
    id: PERSON, aud: "authenticated", role: "authenticated", email: f.email ?? "door-check@local.test",
    app_metadata: f.role === "" ? {} : { role: f.role ?? "platform_owner" }, user_metadata: f.name ? { name: f.name } : {}, created_at: "2026-01-01T00:00:00Z",
    factors: f.enrolled === false ? [] : [{ id: "11111111-1111-4111-8111-111111111111", factor_type: "totp", status: "verified", friendly_name: "Phone", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" }],
  };
}
export function sessionOf(f: Fake, aal: "aal1" | "aal2") {
  const now = Math.floor(Date.now() / 1000);
  const u = userOf(f);
  const access_token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: PERSON, aud: "authenticated", role: "authenticated", aal, email: u.email, app_metadata: u.app_metadata, amr: [{ method: "password", timestamp: now }], session_id: "22222222-2222-4222-8222-222222222222", iat: now, exp: now + 3600 })}.${Buffer.from("made-up").toString("base64url")}`;
  return { access_token, refresh_token: "made-up", token_type: "bearer", expires_in: 3600, expires_at: now + 3600, user: u };
}

const now = Date.now();
const ago = (h: number) => new Date(now - h * 3_600_000).toISOString();
export const FULL = {
  quality: { scores: [["stations", 92], ["tolls", 74], ["vehicles", 61], ["maps", 38], ["places", 88]].map(([dataset, score]) => ({ dataset, score, failing: 1, checked_at: ago(2) })) },
  changes: { changes: Array.from({ length: 14 }, (_, i) => ({ id: `c${i}`, dataset: ["stations", "tolls", "vehicles"][i % 3], action: "updated", actor: i % 2 ? "Owner" : PERSON, reason: i === 1 ? "price checked at the pump" : null, created_at: ago(i * 7) })) },
  consumers: { consumers: [{ app_key: "fleet", name: "Roam Fleet", last_sync_at: ago(1) }, { app_key: "plug", name: "Roam Plug", last_sync_at: null }] },
  stats: { fuelStationCount: 412, stationVerified: 388 },
  vehicles: { total: 4 },
  places: { pending: 12 },
  notices: { items: [] },
};

/** Puts the made-up answers in place. Counts what was asked for, so a check can prove nothing was sent twice. */
export async function fake(page: Page, f: Fake = {}) {
  const calls: Record<string, number> = {};
  const hit = (k: string) => { calls[k] = (calls[k] ?? 0) + 1; };
  let level: "aal1" | "aal2" = "aal1";
  const on = async (url: string | RegExp, name: string, answer: (r: Route) => unknown) => {
    await page.route(url, async (r) => {
      if (r.request().method() !== "OPTIONS") hit(name);
      else return void (await reply(r, 204, {}));
      await answer(r);
    });
  };
  await on(/\/functions\/v1\//, "other", (r) => reply(r, 200, {}));
  await on(/\/rest\/v1\//, "rest", (r) => reply(r, 200, []));
  await on(/\/auth\/v1\/user/, "user", (r) => reply(r, 200, userOf(f)));
  await on(/\/auth\/v1\/token/, "token", (r) => reply(r, 200, sessionOf(f, level)));
  await on(/\/auth\/v1\/logout/, "logout", (r) => { level = "aal1"; return reply(r, 200, {}); });
  await on(/\/auth\/v1\/recover/, "recover", (r) => reply(r, 200, {}));
  await on(/\/auth\/v1\/factors$/, "enrol", (r) => reply(r, 200, { id: "33333333-3333-4333-8333-333333333333", type: "totp", friendly_name: "x", totp: { qr_code: "<svg/>", secret: "MADEUPMADEUPMADEUPMADEUPMADEUPMA", uri: "otpauth://totp/Dominion:door-check?secret=MADEUPMADEUPMADEUPMADEUPMADEUPMA&issuer=Dominion" } }));
  await on(/\/factors\/[^/]+$/, "unenrol", (r) => reply(r, 200, {}));
  await on(/\/factors\/[^/]+\/challenge/, "challenge", f.challenge ?? ((r) => reply(r, 200, { id: "44444444-4444-4444-8444-444444444444", type: "totp", expires_at: now + 300_000 })));
  await on(/\/factors\/[^/]+\/verify/, "verify", async (r) => {
    if (f.verify) { const done = await f.verify(r); if (done !== "ok") return; }
    level = "aal2";
    await reply(r, 200, sessionOf(f, "aal2"));
  });
  await on(/\/admin-login/, "login", f.login ?? ((r) => { const s = sessionOf(f, "aal1"); return reply(r, 200, { success: true, access_token: s.access_token, refresh_token: s.refresh_token, user: { id: PERSON, email: s.user.email, role: f.role ?? "platform_owner" } }); }));
  const parts: [string | RegExp, keyof typeof FULL][] = [
    [/\/admin\/quality$/, "quality"], [/\/admin\/changes$/, "changes"], [/\/admin\/consumers$/, "consumers"], [/\/admin-stats$/, "stats"],
    [/vehicle-catalog-pending-requests/, "vehicles"], [/\/admin\/coverage$/, "places"], [/\/notices$/, "notices"],
  ];
  for (const [url, k] of parts) await on(url, k, f.home?.[k] ?? ((r) => reply(r, 200, FULL[k])));
  return calls;
}

/** Starts with a saved, finished sign-in. */
export async function signedIn(page: Page, f: Fake = {}, { tabSeen = true, aal = "aal2" as "aal1" | "aal2" } = {}) {
  const calls = await fake(page, f);
  const s = JSON.stringify(sessionOf(f, aal));
  await page.addInitScript(([saved, seen]) => {
    if (localStorage.getItem("door-check")) return;
    localStorage.setItem("door-check", "1");
    localStorage.setItem("sb-127-auth-token", saved);
    if (seen) sessionStorage.setItem("dominion_vault_opened", "1");
  }, [s, tabSeen ? "1" : ""] as const);
  return calls;
}

export const light = (page: Page) => page.addInitScript(() => localStorage.setItem("preference_dark_mode", "false"));
export const still = (page: Page) => page.getByTestId("vault-stage");
export const home = (page: Page) => page.getByTestId("dominion-home");

/** Text too faint to read (WCAG AA), measured against the nearest solid colour behind it. */
export async function faintText(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const cx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const rgba = (c: string) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = "#000"; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); return [...cx.getImageData(0, 0, 1, 1).data]; };
    const lum = (c: number[]) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const out: string[] = [];
    const scope = document.querySelector('[role="dialog"]') ?? document.body;
    for (const el of scope.querySelectorAll<HTMLElement>("*")) {
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
      const r = el.getBoundingClientRect();
      if (!own || !r.width || r.width < 3 || el.closest("[disabled], .dv-sr") || /^TEST COPY/.test(el.innerText) || getComputedStyle(el).visibility === "hidden") continue;
      const layers: number[][] = [];
      let skip = false;
      for (let p: HTMLElement | null = el; p; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (Number(cs.opacity) < 0.5) skip = true;
        const c = rgba(cs.backgroundColor);
        if (c[3] > 0) layers.push(c);
        if (c[3] > 250) break;
      }
      if (skip || !layers.length) continue;
      const last = layers[layers.length - 1];
      let bg = last[3] > 250 ? last.slice(0, 3) : document.documentElement.classList.contains("dark") ? [6, 6, 12] : [244, 243, 250];
      for (const l of layers.reverse()) { const a = l[3] / 255; bg = bg.map((v, i) => v * (1 - a) + l[i] * a); }
      const fg = rgba(getComputedStyle(el).color).slice(0, 3);
      const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
      const ratio = (a + 0.05) / (b + 0.05);
      const px = parseFloat(getComputedStyle(el).fontSize), bold = Number(getComputedStyle(el).fontWeight) >= 700;
      if (ratio < (px >= 24 || (px >= 18.6 && bold) ? 3 : 4.5)) out.push(`${ratio.toFixed(1)}: ${el.innerText.trim().slice(0, 30)}`);
    }
    return [...new Set(out)];
  });
}

/** Nothing cut off, every button big enough, everything readable. A dark button on a dark page is right here. */
export async function goodLook(page: Page, what: string) {
  const look = (await lookProblems(page)).filter((p) => !p.startsWith("black button"));
  const phone = page.viewportSize()!.width < 700;
  const small = phone ? await page.evaluate(() => [...(document.querySelector('[role="dialog"]') ?? document.body).querySelectorAll<HTMLElement>("button, a[href], input")]
    .filter((b) => { const r = (b.closest("label") ?? b).getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 47.5; }).map((b) => `under 48px on a phone: ${(b.innerText || b.getAttribute("aria-label") || b.id).slice(0, 30)}`)) : [];
  expect([...look, ...small, ...(await faintText(page))], what).toEqual([]);
}
