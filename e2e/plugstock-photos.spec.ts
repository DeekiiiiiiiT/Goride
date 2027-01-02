import { randomUUID } from "node:crypto";
import { chromium, type Page } from "@playwright/test";
import sharp from "sharp";
import { expect, lit, look, PLUG_KEY, roamPerson, sql, store, test, type Store } from "./partnersCheckHelpers";
import { driver, forTheCar } from "./plugCarKit";
import { PHONE } from "./plugPhone";
import { TESTCOPY_API, TESTCOPY_SLOT } from "./testcopySlot";

/** Shop photos, full-screen photos and the week's counts in Roam Plug (docs/plans/plug-store-stock.md §15.6 L5 and L6, §15.7). Pictures are plain drawings made here. */
void PLUG_KEY;
const FILES = `http://127.0.0.1:${{ a: 5189, b: 5199, c: 5209 }[TESTCOPY_SLOT as "a" | "b" | "c"]}/roam-public`;
const draw = (w: number, h: number, colour: string, text = "") => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice"><rect x="-400" y="-400" width="1200" height="1100" fill="#d9dee6"/><path d="M60 210 Q200 60 340 210 L300 240 Q200 140 100 240 Z" fill="${colour}"/><text x="200" y="285" text-anchor="middle" font-size="30" fill="#333">${text}</text></svg>`)).webp().toBuffer();
const COLOURS = ["#7a4a2a", "#2a4a7a", "#4a7a2a", "#7a2a6a"];
async function send(s: Store, path: string, colour: string, text: string) {
  const [big, small] = await Promise.all([draw(1600, 1200, colour, text), draw(320, 320, colour)]); const l = Buffer.alloc(4); l.writeUInt32BE(big.length);
  const r = await fetch(`${TESTCOPY_API}/functions/v1/partners/b/${s.id}${path}`, { method: "POST", headers: { Authorization: `Bearer ${s.owner.session.access_token}`, "Content-Type": "application/octet-stream", "Idempotency-Key": randomUUID() }, body: new Uint8Array(Buffer.concat([l, big, small])) }); if (!r.ok) throw new Error(await r.text());
}
const yes = (business: string) => sql(`update partners.photo set plug_answer = 'yes', plug_answered_at = now() where business_id = ${lit(business)} and plug_answer is null`);
const photos = async (s: Store, item: string, n: number) => { for (let i = 0; i < n; i++) await send(s, `/stock/${item}/photos`, COLOURS[i], `${i + 1}`); };
let roam: Promise<string> | null = null;
async function shop(name: string, more: Record<string, string> = {}) {
  const s = await store(); const lat = 18.02 + Math.random() / 100;
  const set = { name, address: "12 Hagley Park Road", phone: "876-555-0101", whatsapp: "6585550100", ...more };
  sql(`update partners.location set lat = ${lat}, lng = -76.79, ${Object.entries(set).map(([k, v]) => `${k} = ${v === "null" ? "null" : lit(v)}`).join(", ")} where id = ${lit(s.shop)}`);
  roam ??= roamPerson("platform_owner").then((p) => p.id); sql(`select partners.admin_check_shop(${lit(await roam)}, l.id, 'ok', null, partners.plug_print(l), null, ${lit(`k-${randomUUID()}`)}) from partners.location l where l.id = ${lit(s.shop)}`);
  return { ...s, place: sql(`select place_id from partners.location where id = ${lit(s.shop)}`), w: `zp${randomUUID().slice(0, 6)}` };
}
/** A part Roam knows, and this shop's own one of it. */
function known(item: string, name: string) { const id = randomUUID(); sql(`insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision) select ${lit(id)}, id, ${lit(name)}, ${lit(id.slice(0, 8))}, 'Toyota', 'https://example.test/x', 'confirmed' from public.part_category limit 1; update partners.stock_item set part_master_id = ${lit(id)} where id = ${lit(item)}`); return id; }
const counts = (s: Store) => sql(`select coalesce(string_agg(kind || count, ',' order by kind), '') from partners.plug_week where location_id = ${lit(s.shop)}`);

/** Each test asks from its own address, with nothing kept. The phone's own calls and messages never leave the page. */
test.beforeEach(async ({ page }) => {
  const ip = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join(".")}`;
  await page.route("**/functions/v1/**", async (r) => { await r.continue({ headers: { ...r.request().headers(), "cf-connecting-ip": ip, "x-forwarded-for": ip } }).catch(() => undefined); });
  await page.addInitScript(() => { document.addEventListener("click", (e) => { const a = (e.target as Element).closest?.("a[href^='tel:'], a[target='_blank']") as HTMLAnchorElement | null; if (a) { e.preventDefault(); (window as any).went = [...((window as any).went ?? []), a.href]; } }); });
});
const at = async (page: Page, path: string) => { await page.goto(`/#${path}`); await expect(page.locator("[data-plug-screen]").first()).toBeVisible(); };
const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const row = (page: Page, text: string) => page.locator("[data-live-row=stock]").filter({ hasText: text });
const view = (page: Page) => page.getByRole("dialog", { name: /^Photos of/ });
const strip = (page: Page) => page.getByTestId("photo-strip");
const drawn = (page: Page, scope: ReturnType<Page["locator"]>) => expect.poll(() => scope.locator("img").evaluateAll((l) => l.length > 0 && l.every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0))).toBe(true);

test("look: the shop front, part photos, and photos full screen; Back closes only them (1, 28, 32)", async ({ page }) => {
  const s = await shop("Half Way Tree shop"); const four = await s.item({ name: `Side mirror, left ${s.w}`, condition: "used", price: null }), one = await s.item({ name: "Front brake pads", brand: "Akebono", partNumber: "AN-754WK", partType: "aftermarket", price: 3800 }), oil = await s.item({ name: "Engine oil 5W-30, 4 L", brand: "Castrol", price: 6900 }); await driver(page); [four, one, oil].forEach(forTheCar);
  await Promise.all([photos(s, four, 4), send(s, `/stock/${one}/photos`, COLOURS[1], "1"), send(s, `/shops/${s.shop}/photo`, "#a33500", "front")]);
  // Before Roam looks: the icons, no gap and no photo.
  await at(page, `/places/${s.place}`); await expect(row(page, "Side mirror")).toBeVisible(); await expect(page.locator("main img.shot")).toHaveCount(0); await expect(btn(page, /^Photos of/)).toHaveCount(0);
  yes(s.id); await page.waitForTimeout(31_000); await page.reload(); await page.getByRole("tab", { name: "About" }).click(); await expect(page.getByAltText("The front of Half Way Tree shop")).toBeVisible(); await drawn(page, page.locator("main .rp-hero")); await look(page, "l5-front"); await page.getByRole("tab", { name: "In stock" }).click(); await expect(btn(page, "Photos of Front brake pads")).toBeVisible(); await drawn(page, page.locator("main")); await look(page, "l5-shop");
  await btn(page, `Photos of Side mirror, left ${s.w}`).click(); await expect(view(page)).toBeVisible(); await expect(view(page)).toContainText("1 of 4"); await expect(view(page)).toContainText("Used · Half Way Tree shop"); await expect(view(page)).toContainText("Ask for the price"); await drawn(page, view(page)); await look(page, "l6-first");
  await strip(page).evaluate((e) => e.scrollTo({ left: e.clientWidth * 2, behavior: "instant" })); await expect(view(page)).toContainText("3 of 4"); await look(page, "l6-third");
  expect(await strip(page).evaluate((e) => e.clientHeight)).toBeGreaterThan(200); await page.keyboard.press("ArrowRight"); await expect(view(page)).toContainText("4 of 4"); await page.keyboard.press("ArrowRight"); await expect(view(page)).toContainText("4 of 4");
  await view(page).getByRole("link", { name: "Call Half Way Tree shop" }).click(); expect(await page.evaluate(() => (window as any).went)).toEqual(["tel:+18765550101"]);
  await page.goBack(); await expect(view(page)).toHaveCount(0); await expect(page.getByRole("tab", { name: "In stock" })).toBeVisible();
  await btn(page, "Photos of Front brake pads").click(); await expect(view(page)).toContainText("1 of 1"); await expect(view(page)).toContainText("$3,800"); await drawn(page, view(page)); await look(page, "l6-one"); await btn(page, "Close").click(); await expect(view(page)).toHaveCount(0); await expect(page.getByRole("tab", { name: "In stock" })).toBeVisible();
  // Two taps at once on Close: one step back, not two.
  await btn(page, "Photos of Front brake pads").click(); await expect(view(page)).toContainText("1 of 1"); await btn(page, "Close").evaluate((e: HTMLElement) => { e.click(); e.click(); }); await expect(view(page)).toHaveCount(0); await page.waitForTimeout(500); await expect(page).toHaveURL(new RegExp(s.place)); await expect(page.getByRole("tab", { name: "In stock" })).toBeVisible();
  await btn(page, "Photos of Front brake pads").click(); await expect(view(page)).toContainText("1 of 1"); await page.keyboard.press("Escape"); await expect(view(page)).toHaveCount(0); await expect(page).toHaveURL(new RegExp(s.place));
  // On the part's page the photo takes the icon's place, and the tap still goes to the shop.
  await at(page, `/parts/${known(four, `Side mirror ${s.w}`)}`); await expect(row(page, "Half Way Tree shop").locator("img.shot")).toBeVisible(); await look(page, "l5-find"); await row(page, "Half Way Tree shop").getByRole("button").first().click(); await expect(page.getByRole("tab", { name: "In stock" })).toBeVisible(); await expect(view(page)).toHaveCount(0);
});

test("pinch, move and double tap (28)", async ({ page }) => {
  test.skip(test.info().project.name !== "phone", "one phone size is enough");
  const s = await shop("Pinch Shop"); const id = await s.item({ name: "Horn", price: 900 }); await photos(s, id, 2); yes(s.id); forTheCar(id); const signedIn = await driver(page); await at(page, `/places/${s.place}`); await btn(page, "Photos of Horn").click(); await drawn(page, view(page));
  const pic = page.locator("[data-photo-scale]").first(); const scale = async () => Number(await pic.getAttribute("data-photo-scale")); const cdp = await page.context().newCDPSession(page); const b = (await pic.boundingBox())!; const x = b.x + b.width / 2, y = b.y + b.height / 2;
  const touch = (type: string, ...p: [number, number][]) => cdp.send("Input.dispatchTouchEvent", { type: type as "touchStart", touchPoints: p.map(([px, py], id) => ({ x: px, y: py, id })) });
  await touch("touchStart", [x - 30, y], [x + 30, y]); for (let i = 1; i <= 6; i++) await touch("touchMove", [x - 30 - i * 10, y], [x + 30 + i * 10, y]); await touch("touchEnd"); expect(await scale()).toBeCloseTo(3, 0);
  const place = () => pic.locator("img").evaluate((e) => (e as HTMLElement).style.transform); const was = await place(); await touch("touchStart", [x, y]); for (let i = 1; i <= 4; i++) await touch("touchMove", [x - i * 15, y]); await touch("touchEnd"); expect(await place()).not.toBe(was); await expect(view(page)).toContainText("1 of 2");
  const tap = async () => { await touch("touchStart", [x, y]); await touch("touchEnd"); }; await page.waitForTimeout(400); await tap(); await tap(); await expect.poll(scale).toBe(1); await page.waitForTimeout(400); await tap(); await tap(); await expect.poll(scale).toBe(2.5); await page.waitForTimeout(400); await tap(); await tap(); await expect.poll(scale).toBe(1);
  // Playwright's small browser can't scroll with a finger, not even an empty page: the full Chrome does the swipe.
  const chrome = PHONE ? null : await chromium.launch({ channel: "chrome" }); try {
    const p = chrome ? await chrome.newPage({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, baseURL: new URL(page.url()).origin }) : page; if (chrome) await signedIn(p); else await p.goto("about:blank"); await at(p, `/places/${s.place}`); await btn(p, "Photos of Horn").click(); await drawn(p, view(p));
    const cdp2 = await p.context().newCDPSession(p); const swipe = async (dx: number) => { const x0 = 196 - dx / 2; await cdp2.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y: 400 }] }); for (let i = 1; i <= 12; i++) { await cdp2.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + (dx * i) / 12, y: 400 }] }); await p.waitForTimeout(16); } await cdp2.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); }; await swipe(-250); await expect(view(p)).toContainText("2 of 2"); await swipe(250); await expect(view(p)).toContainText("1 of 2");
  } finally { await chrome?.close(); }
});

test("photos that don't load, slow ones, no signal: nothing jumps (29, 32)", async ({ page }) => {
  const s = await shop("Slow Shop"); const ids: string[] = []; for (let i = 0; i < 6; i++) ids.push(await s.item({ name: `Bolt ${i} ${s.w}`, price: 100 + i })); ids.forEach(forTheCar); await driver(page); await Promise.all(ids.map((id) => photos(s, id, 1))); await send(s, `/shops/${s.shop}/photo`, "#a33500", "front"); yes(s.id);
  const boxes = () => page.locator("[data-live-row=stock]").evaluateAll((l) => l.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height)]; }));
  let held: (() => void)[] = []; let bad = true; await page.route(`${FILES}/**`, async (r) => { await new Promise<void>((go) => held.push(go)); await (bad ? r.abort() : r.continue()).catch(() => undefined); });
  await at(page, `/places/${s.place}`); await expect(page.locator("[data-live-row=stock]")).toHaveCount(6); await page.evaluate(() => document.fonts.ready); const was = await boxes(); await expect.poll(() => held.length).toBeGreaterThan(2);
  const freed = () => { const h = held; held = []; h.forEach((go) => go()); }; const pump = setInterval(freed, 50); await page.waitForTimeout(600); expect(await boxes()).toEqual(was); await expect(page.locator("main img.shot")).toHaveCount(0); await look(page, "l5-no-photos");
  await btn(page, new RegExp(`Photos of Bolt 0`)).click(); await expect(view(page).getByText("Couldn't load")).toBeVisible(); await look(page, "l6-failed"); bad = false; await view(page).getByRole("button", { name: "Try again" }).click(); await drawn(page, view(page)); clearInterval(pump); held.forEach((go) => go()); held = [];
  await btn(page, "Close").click(); await page.unroute(`${FILES}/**`); await page.route("**/photos*", (r) => r.abort()); await btn(page, /Photos of Bolt 1/).click(); await expect(view(page).getByText("Couldn't load")).toBeVisible(); await look(page, "l6-no-signal"); await page.unroute("**/photos*"); await view(page).getByRole("button", { name: "Try again" }).click(); await expect(view(page)).toContainText("1 of 1");
  await btn(page, "Close").click(); sql(`update partners.photo set plug_answer = 'no', plug_why = 'x' where business_id = ${lit(s.id)}`); await btn(page, /Photos of Bolt 2/).click(); await expect(view(page).getByText("These photos are gone")).toBeVisible(); await look(page, "l6-gone");
});

test("a phone counts once a week for each shop and tap (14, 15)", async ({ page }) => {
  const s = await shop("Count Shop"); const horn = await s.item({ name: `Horn ${s.w}`, price: 900 }); await at(page, `/places/${s.place}`); await expect.poll(() => counts(s)).toBe("look1");
  for (let i = 0; i < 3; i++) { await page.reload(); await expect(page.getByRole("tab", { name: "In stock" })).toBeVisible(); } await page.getByRole("link", { name: "Call", exact: true }).click(); await page.getByRole("link", { name: "WhatsApp" }).click(); await page.getByRole("link", { name: "Directions" }).click(); await expect.poll(() => counts(s)).toBe("call1,directions1,look1,whatsapp1");
  await at(page, `/parts/${known(horn, `Horn ${s.w}`)}`); await page.getByRole("link", { name: "Call Count Shop" }).click(); await page.waitForTimeout(700); expect(counts(s)).toBe("call1,directions1,look1,whatsapp1");
  // The week the phone remembers is over; another phone is another one.
  await page.evaluate(() => { const k = JSON.parse(localStorage.getItem("plug-told")!); localStorage.setItem("plug-told", JSON.stringify({ ...k, week: "2020-01-06" })); }); await at(page, `/places/${s.place}`); await page.reload(); await expect.poll(() => counts(s)).toBe("call1,directions1,look2,whatsapp1"); expect(await page.evaluate(() => JSON.parse(localStorage.getItem("plug-told")!).what.length)).toBe(1);
});

test("a slow or lost count never holds up a call (16)", async ({ page }) => {
  const s = await shop("Fast Shop"); await at(page, "/parts"); let tried = 0; await page.route("**/count", async (r) => { tried++; await new Promise((go) => setTimeout(go, 4_000)); await r.abort().catch(() => undefined /* the page may have left by then */); });
  await at(page, `/places/${s.place}`); for (const name of ["Call", "WhatsApp", "Directions"]) { const t = Date.now(); await page.getByRole("link", { name, exact: true }).click(); expect(await page.evaluate(() => (window as any).went.length)).toBeGreaterThan(0); expect(Date.now() - t).toBeLessThan(1_500); }
  expect(await page.evaluate(() => (window as any).went.length)).toBe(3); await expect.poll(() => tried).toBe(4); await page.waitForTimeout(4_500); expect(counts(s)).toBe(""); expect(await page.evaluate(() => localStorage.getItem("plug-told"))).toBeNull();
});

test("nobody had it: once a week for the same want, from the part's page (22, 23)", async ({ page }) => {
  const w = `zn${randomUUID().slice(0, 6)}`, part = randomUUID(), swapped = randomUUID(), swap = randomUUID(), group = randomUUID(); const s = await shop("Swap Shop"); const kept = () => Number(sql(`select count(*) from places.demand_search where query ilike ${lit(`%${w}%`)}`));
  sql(`insert into public.part_interchange_group (id, code, fit_scope) values (${lit(group)}, ${lit(w)}, 'body'); insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision, interchange_group_id) select x.id::uuid, (select id from public.part_category limit 1), x.n, x.o, 'Toyota', 'https://example.test/x', 'confirmed', x.g::uuid from (values (${lit(part)}, ${lit(`Alone ${w}`)}, ${lit(`A-${w}`)}, null), (${lit(swapped)}, ${lit(`First ${w}`)}, ${lit(`F-${w}`)}, ${lit(group)}), (${lit(swap)}, ${lit(`Other ${w}`)}, ${lit(`O-${w}`)}, ${lit(group)})) x (id, n, o, g); select public.set_part_swap_check(${lit(randomUUID())}, ${lit(group)}, array[${lit(swapped)}, ${lit(swap)}]::uuid[], 'Same drawing', public.swap_group_version(${lit(group)}));`);
  const own = await s.item({ name: "In its place", price: 5 }); sql(`update partners.stock_item set part_master_id = ${lit(swap)} where id = ${lit(own)}`);
  await at(page, `/parts/${part}`); await expect(page.getByText("No shop has this right now")).toBeVisible(); await expect.poll(kept, { timeout: 10_000 }).toBe(1); await page.reload(); await page.waitForTimeout(3_500); expect(kept()).toBe(1); expect(sql(`select part_id from places.demand_search where query = ${lit(`Alone ${w}`)}`)).toBe(part);
  await at(page, `/parts/${swapped}`); await btn(page, "See what fits in its place").click(); await expect(page.getByRole("region", { name: "These fit in its place" })).toBeVisible(); await page.waitForTimeout(3_500); expect(kept()).toBe(1);
});
