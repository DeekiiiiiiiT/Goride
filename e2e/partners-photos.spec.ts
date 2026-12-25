import { randomUUID } from "node:crypto";
import { test as base, type Page } from "@playwright/test";
import sharp from "sharp";
import { as, btn, call, expect, isPhone, lit, look, menu, open, sBtn, sheet, sql, store, test, toast, type Store } from "./partnersCheckHelpers";
import { TESTCOPY_SLOT } from "./testcopySlot";

/** Item photos: plan §16.16. "f4" is scenario 4 there. Pictures are plain drawings of parts, made here. */
const only = (...p: string[]) => base.skip(!p.includes(base.info().project.name), `for ${p.join(" and ")}`);
const FILES = `http://127.0.0.1:${{ a: 5189, b: 5199, c: 5209 }[TESTCOPY_SLOT as "a" | "b" | "c"]}`;
const breakFiles = (on: boolean, word: string) => fetch(`${FILES}/${on ? "fail" : "ok"}`, { method: "POST", body: word });
const pad = (w: number, h: number, colour: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice"><rect x="-400" y="-400" width="1200" height="1100" fill="#d9dee6"/><path d="M60 210 Q200 60 340 210 L300 240 Q200 140 100 240 Z" fill="${colour}"/><path d="M90 205 Q200 95 310 205" stroke="#333" stroke-width="8" fill="none"/></svg>`);
type Made = { name: string; mimeType: string; buffer: Buffer };
const photo = async (colour = "#7a4a2a", w = 2400, h = 1800, name = "part.jpg"): Promise<Made> => ({ name, mimeType: "image/jpeg", buffer: await sharp(pad(w, h, colour)).jpeg().toBuffer() });
const COLOURS = ["#7a4a2a", "#2a4a7a", "#4a7a2a", "#7a2a6a", "#555555", "#aa8800"];
const several = (n: number) => Promise.all(COLOURS.slice(0, n).map((c, i) => photo(c, 1200, 900, `part-${i}.jpg`)));
async function parts(name?: string) { const s = await store("approved", name); const pads = await s.item({ name: "Front brake pads", brand: "Toyota", price: 4500, count: 3 }); return { s, pads }; }
/** Puts photos on straight through the server. */
async function put(s: Store, item: string, n = 1, from = 0) {
  const small = (c: string) => sharp(pad(320, 320, c)).webp().toBuffer(); let last: { id: string; key: string; small: string }[] = [];
  for (const c of COLOURS.slice(from, from + n)) { const big = await sharp(pad(1600, 1200, c)).webp().toBuffer(); const l = Buffer.alloc(4); l.writeUInt32BE(big.length); last = (await send(s, item, Buffer.concat([l, big, await small(c)]))).photos; }
  return last;
}
async function send(s: Store, item: string, bytes: Buffer) {
  const { TESTCOPY_API } = await import("./testcopySlot");
  const r = await fetch(`${TESTCOPY_API}/functions/v1/partners/b/${s.id}/stock/${item}/photos`, { method: "POST", headers: { Authorization: `Bearer ${s.owner.session.access_token}`, "Content-Type": "application/octet-stream", "Idempotency-Key": randomUUID() }, body: new Uint8Array(bytes) }); const j = await r.json(); if (!r.ok) throw new Error(JSON.stringify(j)); return j;
}
/** A tap on a message puts it away. */
const noToast = async (page: Page) => { const t = page.locator("[data-toast]"); if (await t.count()) await t.click(); await expect(t).toHaveCount(0); };
const box = (page: Page) => page.getByTestId("part-photos");
const row = (page: Page, text: string | RegExp) => page.locator("main li, main tbody tr").filter({ hasText: text });
/** Add photo, the way each size does it. */
async function add(page: Page, files: Made[], from: "photo-take" | "photo-choose" = "photo-choose") {
  if (!isPhone(page)) return page.getByTestId("photo-files").first().setInputFiles(files);
  await expect(sheet(page).or(box(page)).first()).toBeVisible();
  if (await sheet(page).count()) await sBtn(page, "Add photo").click(); else if (await box(page).getByRole("button", { name: "Add photo" }).count()) await box(page).getByRole("button", { name: "Add photo" }).click(); else { await box(page).getByRole("button").first().click(); await sBtn(page, "Add photo").click(); }
  await expect(sheet(page)).toContainText("Photograph the part only"); await page.getByTestId(from).setInputFiles(files);
}
const shown = (page: Page, scope = "main") => page.locator(`${scope} img`).evaluateAll((l) => l.filter((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0).map((i) => (i as HTMLImageElement).src));
const pictures = (item: string) => sql(`select string_agg(photo_id::text, ',' order by place) from partners.item_photo where stock_item_id = ${lit(item)}`).split(",").filter(Boolean);
const loaded = async (page: Page, has: string, scope = "main") => expect.poll(async () => (await shown(page, scope)).some((s) => s.includes(has)), { timeout: 15_000 }).toBe(true);
const seePhotos = async (page: Page, n = 0) => { await box(page).getByRole("button").nth(n).click(); await expect(sheet(page)).toBeVisible(); };

test("f1, f8, f26: none, then one from the camera: on the page, in Stock and in Sell", async ({ page }) => {
  const { s, pads } = await parts(); await open(page, s.owner, `/stock/${pads}`); await expect(box(page).getByRole("button", { name: "Add photo" })).toBeVisible(); await look(page, "photo-none"); const before = (await page.goto("/stock"), await row(page, "Front brake pads").first().boundingBox())!;
  await page.goto(`/stock/${pads}`); if (isPhone(page)) { await box(page).getByRole("button", { name: "Add photo" }).click(); await look(page, "photo-add"); await expect(page.getByTestId("photo-take")).toHaveAttribute("capture", "environment"); await page.getByTestId("photo-take").setInputFiles(await photo()); } else await add(page, [await photo()]);
  await expect(box(page).getByRole("button", { name: "See the photo" })).toBeVisible({ timeout: 15_000 }); const [id] = pictures(pads); await loaded(page, id); await look(page, "photo-one");
  await page.goto("/stock"); await loaded(page, `${id}-s`); const after = (await row(page, "Front brake pads").first().boundingBox())!; expect(Math.abs(after.height - before.height)).toBeLessThan(1); await look(page, "photo-stock");
  await page.goto(`/stock/${pads}`); await btn(page, "Sell").first().click(); await loaded(page, `${id}-s`, "[role=dialog]"); await look(page, "photo-sell");
});

test("f2, f3: several at once, more than fit, and no fifth", async ({ page }) => {
  only("phone", "desktop"); const { s, pads } = await parts(); await open(page, s.owner, `/stock/${pads}`); await add(page, await several(2)); await expect.poll(() => pictures(pads).length, { timeout: 20_000 }).toBe(2); await expect(box(page).getByRole("button", { name: "See the 2 photos" })).toBeVisible();
  await add(page, await several(6)); await toast(page, "Only 2 more photos fit. 4 at most."); await expect.poll(() => pictures(pads).length, { timeout: 20_000 }).toBe(4);
  if (!isPhone(page)) { await expect(box(page).getByRole("button", { name: "Add photo" })).toHaveCount(0); await seePhotos(page); }
  await expect(sBtn(page, "4 photos at most")).toBeDisabled(); await expect(sheet(page)).toContainText("1 of 4"); await noToast(page); await look(page, "photo-four"); await sBtn(page, "Close").click(); await look(page, "photo-page-four");
});

test("f4: look at them: swipe, arrows, keys, Back closes only the photos", async ({ page }) => {
  const { s, pads } = await parts(); const ps = await put(s, pads, 3); await open(page, s.owner, `/stock/${pads}`); await loaded(page, ps[0].id); await look(page, "photo-page"); await seePhotos(page); await expect(sheet(page)).toContainText("1 of 3"); await loaded(page, ps[0].key, "[role=dialog]"); await look(page, "photo-view");
  if (isPhone(page)) { const strip = page.getByTestId("photo-strip"); expect(await strip.evaluate((e) => getComputedStyle(e).touchAction)).toContain("pinch-zoom"); await strip.evaluate((e) => e.scrollTo({ left: e.clientWidth, behavior: "instant" })); await expect(sheet(page)).toContainText("2 of 3"); }
  else { await sBtn(page, "Next photo").click(); await expect(sheet(page)).toContainText("2 of 3"); await page.keyboard.press("ArrowRight"); await expect(sheet(page)).toContainText("3 of 3"); await expect(sBtn(page, "Next photo")).toBeDisabled(); await page.keyboard.press("ArrowLeft"); await expect(sheet(page)).toContainText("2 of 3"); await sBtn(page, "Photo before").click(); await expect(sheet(page)).toContainText("1 of 3"); }
  await sBtn(page, /^Photo 3/).click(); await expect(sheet(page)).toContainText("3 of 3"); await expect(sBtn(page, /^Photo 3/)).toHaveAttribute("aria-current", "true"); await loaded(page, ps[2].key, "[role=dialog]"); await page.goBack(); await expect(sheet(page)).toHaveCount(0); await expect(page).toHaveURL(new RegExp(pads));
  if (!isPhone(page)) { await seePhotos(page, 2); await expect(sheet(page)).toContainText("3 of 3"); await page.keyboard.press("Escape"); await expect(sheet(page)).toHaveCount(0); }
});

test("f5, f6: make main, Cancel, delete the main one and the last one", async ({ page }) => {
  only("phone", "desktop"); const { s, pads } = await parts(); const [a, b] = await put(s, pads, 2); await open(page, s.owner, `/stock/${pads}`); await seePhotos(page); await sBtn(page, /^Photo 2/).click(); await expect(sheet(page)).toContainText("2 of 2");
  const act = async (name: string) => (isPhone(page) ? menu(page, name, "Photo actions") : sBtn(page, name).first().click()); await act("Make main"); await toast(page, "This is the main photo now"); await expect.poll(() => pictures(pads)[0]).toBe(b.id); await expect(sheet(page)).toContainText("1 of 2");
  await act("Delete"); await expect(sheet(page).last()).toContainText("You can't get it back."); await look(page, "photo-delete"); await sheet(page).last().getByRole("button", { name: "Cancel" }).click(); expect(pictures(pads)).toEqual([b.id, a.id]);
  await act("Delete"); await sheet(page).last().getByRole("button", { name: "Delete" }).click(); await toast(page, "Photo deleted"); await expect.poll(() => pictures(pads)).toEqual([a.id]); await expect(sheet(page)).toHaveCount(1); await loaded(page, a.key, "[role=dialog]");
  await act("Delete"); await sheet(page).last().getByRole("button", { name: "Delete" }).click(); await expect(sheet(page)).toHaveCount(0); await expect(box(page).getByRole("button", { name: "Add photo" })).toBeVisible(); await page.goto("/stock"); await expect(row(page, "Front brake pads")).toHaveCount(1); await expect(row(page, "Front brake pads").locator("img")).toHaveCount(0);
});

test("f7: Roam's own picture is an example, and a real photo replaces it", async ({ page }) => {
  only("phone", "desktop"); const { s, pads } = await parts(); const [g, pm] = [randomUUID(), randomUUID()]; const file = `part-pictures/ui-${g}.webp`; await fetch(`${FILES}/roam-public/${file}`, { method: "PUT", body: new Uint8Array(await sharp(pad(800, 800, "#667")).webp().toBuffer()) });
  sql(`insert into public.part_interchange_group (id, code, label, fit_scope) values (${lit(g)}, ${lit(`UI-${g}`)}, 'x', 'chassis'); insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision, interchange_group_id) select ${lit(pm)}, category_id, 'UI photo', ${lit(`UI-${g}`)}, 'Chk', 'https://example.test/x', 'confirmed', ${lit(g)} from public.part_master limit 1; insert into public.part_picture (interchange_group_id, manufacturer, part_number, part_name, status, r2_key, made_at) values (${lit(g)}, 'Chk', 'P', 'P', 'ready', ${lit(file)}, now()); update partners.stock_item set part_master_id = ${lit(pm)} where id = ${lit(pads)}`);
  try {
    await open(page, s.owner, `/stock/${pads}`); await loaded(page, g); await expect(box(page)).toContainText("Example"); await expect(box(page).getByRole("button", { name: "Add photo" })).toBeVisible(); await look(page, "photo-example"); await box(page).getByRole("button", { name: "See the photo" }).click(); await expect(sheet(page)).toContainText("Not a photo of this part"); await expect(sheet(page).getByRole("button", { name: /Delete|Make main|Photo actions/ })).toHaveCount(0); await look(page, "photo-example-view");
    await add(page, [await photo()]); await expect.poll(() => pictures(pads).length, { timeout: 15_000 }).toBe(1); const [id] = pictures(pads); await loaded(page, id, "[role=dialog]"); await expect(sheet(page)).toContainText("1 of 1"); await sBtn(page, "Close").click(); await expect(box(page)).not.toContainText("Example"); await seePhotos(page); await (isPhone(page) ? menu(page, "Delete", "Photo actions") : sBtn(page, "Delete").click()); await sheet(page).last().getByRole("button", { name: "Delete" }).click(); await expect(sheet(page)).toHaveCount(0); await expect(box(page)).toContainText("Example");
  } finally { sql(`update partners.stock_item set part_master_id = null where part_master_id = ${lit(pm)}; delete from public.part_picture where interchange_group_id = ${lit(g)}; delete from public.part_master where id = ${lit(pm)}; delete from public.part_interchange_group where id = ${lit(g)}`); }
});

test("f9: files that aren't pictures say so and nothing is sent", async ({ page }) => {
  only("phone", "desktop"); const { s, pads } = await parts(); await open(page, s.owner, `/stock/${pads}`); let sent = 0; page.on("request", (r) => { if (r.method() === "POST" && /\/photos$/.test(r.url())) sent++; });
  const no = "This picture can't be opened here. Use a JPG or PNG."; for (const f of [{ name: "list.jpg", mimeType: "image/jpeg", buffer: Buffer.from("name,price\npads,4500") }, { name: "x.heic", mimeType: "image/heic", buffer: Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic0000mif1heic")]) }, { name: "empty.png", mimeType: "image/png", buffer: Buffer.alloc(0) }, { name: "a.svg", mimeType: "image/svg+xml", buffer: pad(100, 100, "#111") }]) { await add(page, [f]); await toast(page, no); await noToast(page); }
  expect(sent).toBe(0); await expect(box(page).getByRole("button", { name: "Add photo" })).toBeVisible(); expect(pictures(pads)).toEqual([]);
});

test("f10, f11: where it was taken never leaves the phone; sideways ones come the right way up", async ({ page }) => {
  only("phone", "desktop"); const { s, pads } = await parts(); const bodies: Buffer[] = []; await page.exposeFunction("keepBody", (b: string) => { bodies.push(Buffer.from(b, "base64")); });
  await page.addInitScript(() => { const real = window.fetch; window.fetch = async (u, o) => { if (o?.body instanceof Uint8Array) { let t = ""; for (const x of o.body) t += String.fromCharCode(x); await (window as unknown as { keepBody: (b: string) => Promise<void> }).keepBody(btoa(t)); } return real(u, o); }; }); await open(page, s.owner, `/stock/${pads}`);
  // Held sideways: stored wide, with a note that says turn it. Red on what is the top when it's the right way up.
  const flat = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: "#dddddd" } }).composite([{ input: await sharp({ create: { width: 500, height: 1000, channels: 3, background: "#dd0000" } }).png().toBuffer(), left: 0, top: 0 }]).withExif({ IFD0: { Make: "PhoneMaker" }, IFD3: { GPSLatitude: "18/1 1/1 0/1", GPSLatitudeRef: "N" } }).withMetadata({ orientation: 6 }).jpeg().toBuffer(); expect(flat.includes(Buffer.from("Exif"))).toBe(true);
  await add(page, [{ name: "IMG_18.0179_-76.8099.jpg", mimeType: "image/jpeg", buffer: flat }]); await expect.poll(() => pictures(pads).length, { timeout: 15_000 }).toBe(1); const [id] = pictures(pads); expect(bodies).toHaveLength(1); for (const w of ["Exif", "PhoneMaker", "GPS", "18.0179", "IMG_"]) expect(bodies[0].includes(Buffer.from(w)), w).toBe(false);
  const [bigKey, smallKey, size] = sql(`select big_key, small_key, width || 'x' || height from partners.photo where id = ${lit(id)}`).split("|"); expect(size).toBe("800x1600"); const get = async (k: string) => Buffer.from(await (await fetch(`${FILES}/roam-public/${k}`)).arrayBuffer());
  const big = await get(bigKey); const meta = await sharp(big).metadata(); expect([meta.width, meta.height, meta.exif, meta.xmp]).toEqual([800, 1600, undefined, undefined]); const at = async (y: number) => [...(await sharp(big).extract({ left: 400, top: y, width: 1, height: 1 }).removeAlpha().raw().toBuffer())]; expect((await at(100))[1]).toBeLessThan(60); expect((await at(1500))[1]).toBeGreaterThan(180);
  const sm = await sharp(await get(smallKey)).metadata(); expect([sm.width, sm.height]).toEqual([320, 320]); await seePhotos(page); await loaded(page, id, "[role=dialog]"); await look(page, "photo-tall"); await sBtn(page, "Close").click(); await add(page, [await photo("#2a4a7a", 3000, 700)]); await expect.poll(() => pictures(pads).length, { timeout: 15_000 }).toBe(2); expect(sql(`select width || 'x' || height from partners.photo where id = ${lit(pictures(pads)[1])}`)).toBe("1600x373");
});

test("f12, f13, f25: a dropped answer and storage down: Try again adds one", async ({ page }) => {
  only("phone", "desktop"); const { s, pads } = await parts(); await open(page, s.owner, `/stock/${pads}`); let lost = true; const keys: string[] = []; await page.route("**/photos", async (r) => { if (r.request().method() !== "POST") return r.continue(); keys.push(r.request().headers()["idempotency-key"]); if (lost) { lost = false; await r.fetch(); return r.abort(); } return r.continue(); });
  await add(page, [await photo()]); const bad = box(page).getByRole("button", { name: /Photo not sent/ }); await expect(bad).toBeVisible({ timeout: 15_000 }); await toast(page, /Photo not sent/); await look(page, "photo-not-sent"); await bad.click(); await page.getByRole("menuitem", { name: "Try again" }).click(); await expect(box(page).getByRole("button", { name: "See the photo" })).toBeVisible({ timeout: 15_000 }); expect(pictures(pads)).toHaveLength(1); expect(new Set(keys).size).toBe(1);
  await breakFiles(true, s.id); try { await add(page, [await photo("#2a4a7a")]); await toast(page, /Photos can't be saved right now/); await expect(page.getByRole("button", { name: /Photo not sent/ }).first()).toBeVisible(); await noToast(page); if (await sheet(page).count()) await sBtn(page, "Close").click(); await page.goto("/stock"); await expect(row(page, "Front brake pads")).toHaveCount(1); } finally { await breakFiles(false, s.id); }
  await page.goto(`/stock/${pads}`); await expect(page.getByRole("button", { name: /Photo not sent/ })).toHaveCount(0); expect(pictures(pads)).toHaveLength(1);
  await page.unroute("**/photos"); let go = () => {}; const wait = new Promise<void>((r) => { go = r; }); await page.route("**/photos", async (r) => { if (r.request().method() === "POST") await wait; return r.continue(); }); await add(page, [await photo("#4a7a2a")]); await expect(page.getByRole("status", { name: "Sending the photo" }).first()).toBeVisible(); await look(page, "photo-sending"); go(); await expect.poll(() => pictures(pads).length, { timeout: 15_000 }).toBe(2);
});

test("f12, f25: turning the phone keeps what's waiting; leaving the page lets it go", async ({ page }) => {
  only("phone"); const { s, pads } = await parts(); await open(page, s.owner, `/stock/${pads}`); let stop = true, tried = 0; await page.route("**/photos", (r) => { if (r.request().method() === "POST" && stop) { tried++; return r.abort(); } return r.continue(); }); await add(page, await several(2)); await expect(box(page).getByRole("button", { name: /Photo not sent/ })).toBeVisible();
  await page.setViewportSize({ width: 852, height: 393 }); await expect(page.getByRole("button", { name: /Photo not sent/ }).first()).toBeVisible(); await page.setViewportSize({ width: 393, height: 852 }); await expect.poll(() => tried).toBe(2); /* both had their first try before the connection is back */ stop = false; await noToast(page); await box(page).getByRole("button", { name: /Photo not sent/ }).click(); await page.getByRole("menuitem", { name: "Try again" }).click(); await expect.poll(() => pictures(pads).length, { timeout: 15_000 }).toBe(1);
  await btn(page, /^Back to/).click(); await expect(row(page, "Front brake pads")).toHaveCount(1); await row(page, "Front brake pads").getByRole("link").first().click(); await expect(box(page).getByRole("button", { name: /^See the (photo|2 photos)$/ })).toBeVisible(); await expect(page.getByRole("button", { name: /Photo not sent/ })).toHaveCount(0);
});

test("f12: a photo that didn't send can be removed", async ({ page }) => {
  only("phone"); const { s, pads } = await parts(); await open(page, s.owner, `/stock/${pads}`); await page.route("**/photos", (r) => (r.request().method() === "POST" ? r.abort() : r.continue())); await add(page, [await photo()]); await box(page).getByRole("button", { name: /Photo not sent/ }).click(); await page.getByRole("menuitem", { name: "Remove" }).click(); await expect(box(page).getByRole("button", { name: "Add photo" })).toBeVisible(); expect(pictures(pads)).toEqual([]);
});

test("f14: someone else changed them meanwhile", async ({ page }) => {
  only("phone", "desktop"); const { s, pads } = await parts(); const [a, b, c] = await put(s, pads, 3); await open(page, s.owner, `/stock/${pads}`); await seePhotos(page); await sBtn(page, /^Photo 2/).click(); await expect(sheet(page)).toContainText("2 of 3"); await s.must("DELETE", `/stock/${pads}/photos/${a.id}`);
  await (isPhone(page) ? menu(page, "Make main", "Photo actions") : sBtn(page, "Make main").click()); await toast(page, "The photos changed just now. Look again."); await expect(sheet(page)).toContainText("of 2"); expect(pictures(pads)).toEqual([b.id, c.id]);
});

test("f15, f16: move to another shop; archived parts only show them", async ({ page }) => {
  only("phone", "desktop"); const { s, pads } = await parts(); const two = await s.addShop("Second shop"); const [a] = await put(s, pads, 1); await s.must("POST", "/transfers", { itemId: pads, toShopId: two, qty: 1 }); const there = sql(`select id from partners.stock_item where location_id = ${lit(two)}`); await open(page, s.owner, `/stock/${there}`); await loaded(page, a.id);
  const old = await s.item({ name: "Old pump", count: 0 }); await put(s, old, 2); await s.must("POST", `/stock/${old}/archive`, {}); await page.goto(`/stock/${old}`); await expect(box(page).getByRole("button", { name: "Add photo" })).toHaveCount(0); await seePhotos(page); await expect(sheet(page).getByRole("button", { name: /Add photo|Make main|Delete|Photo actions/ })).toHaveCount(0); await look(page, "photo-archived");
});

test("f17: No photo in Stock, with other filters and with Change prices", async ({ page }) => {
  const { s, pads } = await parts(); await put(s, pads, 1); await s.item({ name: "Oil filter", count: 5 }); await s.item({ name: "Wiper blade", count: 0 }); await open(page, s.owner, "/stock"); await expect(row(page, "Front brake pads")).toHaveCount(1);
  if (isPhone(page)) { await page.getByRole("button", { name: /^Filters/ }).click(); await sheet(page).getByRole("switch", { name: "No photo" }).click(); await look(page, "photo-filter"); await sBtn(page, "Show parts").click(); } else await btn(page, "No photo").click();
  await expect(row(page, "Front brake pads")).toHaveCount(0); await expect(row(page, "Oil filter")).toHaveCount(1); await expect(row(page, "Wiper blade")).toHaveCount(1); await expect(page).toHaveURL(/photo=none/); await look(page, "photo-filtered"); await page.reload(); await expect(row(page, "Oil filter")).toHaveCount(1); await expect(row(page, "Front brake pads")).toHaveCount(0);
  await page.goto("/stock?photo=none&show=out"); await expect(row(page, "Wiper blade")).toHaveCount(1); await expect(row(page, "Oil filter")).toHaveCount(0);
  await page.goto("/stock?photo=none&pick=prices"); await btn(page, /^Pick all 2/).click(); await expect(page.getByTestId("picked")).toHaveText("2 picked"); await page.goto("/stock?photo=none");
  if (isPhone(page)) { await page.getByRole("button", { name: /^Filters/ }).click(); await expect(sheet(page).getByRole("switch", { name: "No photo" })).toHaveAttribute("aria-checked", "true"); await sBtn(page, "Clear").click(); await expect(page).not.toHaveURL(/photo=none/); }
});

test("f18: Shelf count and Holds show the picture, and the count stays hidden", async ({ page }) => {
  only("phone"); const { s, pads } = await parts(); const [a] = await put(s, pads, 1); await s.must("POST", "/holds", { itemId: pads, qty: 1, name: "Andre Brown", phone: null, hours: 2 }); await open(page, s.owner, "/holds"); await loaded(page, a.small); await look(page, "photo-holds"); const id = (await s.must("POST", "/counts", { shopId: s.shop })).countId; await page.goto(`/counts/${id}/shelf?shelf=`); await loaded(page, a.small); await expect(row(page, "Front brake pads")).not.toContainText("3"); await look(page, "photo-count");
});

test("f19: staff and a suspended business only look", async ({ page }) => {
  only("phone", "desktop"); const { s, pads } = await parts(); const [a] = await put(s, pads, 2); const none = await s.item({ name: "Oil filter" }); const clerk = await s.join("Sam Staff", "staff"); await open(page, clerk, `/stock/${none}`); await expect(page.getByRole("heading", { name: "Oil filter" }).first()).toBeVisible(); await expect(page.getByRole("button", { name: "Add photo" })).toHaveCount(0); await page.goto(`/stock/${pads}`); await loaded(page, a.id); await seePhotos(page); await expect(sheet(page).getByRole("button", { name: /Add photo|Make main|Delete|Photo actions/ })).toHaveCount(0); await look(page, "photo-staff");
  sql(`update partners.business set status = 'suspended', status_reason = 'x' where id = ${lit(s.id)}`); await open(page, s.owner, `/stock/${none}`); await expect(box(page).getByRole("button", { name: "Add photo" })).toBeDisabled(); expect((await call(s.owner, "PATCH", `/b/${s.id}/stock/${pads}/photos`, { order: [a.id] })).status).toBe(423);
});

test("f25: a picture that doesn't load, and offline", async ({ page }) => {
  only("phone", "desktop"); const { s, pads } = await parts(); const [a] = await put(s, pads, 2); await page.route(`**/roam-public/${a.key.replace(".webp", "")}*`, (r) => r.abort()); await open(page, s.owner, "/stock"); await expect(row(page, "Front brake pads")).toHaveCount(1); await expect(row(page, "Front brake pads").locator("img")).toHaveCount(0); await page.goto(`/stock/${pads}`); await seePhotos(page); await expect(sheet(page)).toContainText("Couldn't load this photo"); await look(page, "photo-not-loaded");
  await page.unroute(`**/roam-public/${a.key.replace(".webp", "")}*`); await sBtn(page, "Try again").click(); await loaded(page, a.id, "[role=dialog]"); await page.context().setOffline(true); await expect(sBtn(page, "Add photo")).toBeDisabled(); if (isPhone(page)) { await sBtn(page, "Photo actions").click(); await expect(page.getByRole("menuitem", { name: "Delete" })).toHaveAttribute("aria-disabled", "true"); } else await expect(sBtn(page, "Delete")).toBeDisabled(); await page.context().setOffline(false);
});

test("f26: long names, light, and dropping files on a computer", async ({ page }) => {
  const s = await store(); const long = await s.item({ name: "Front lower suspension control arm assembly with ball joint and bushings, left hand side, heavy duty", brand: "Mitsubishi Motors Genuine", partNumber: "4013A273-LONG-NUMBER", count: 12, lowStockAt: 3, shelfSpot: "Row 12, Bin 4" }); await put(s, long, 4); await open(page, s.owner, `/stock/${long}`); await loaded(page, pictures(long)[0]); await look(page, "photo-long"); await page.evaluate(() => document.documentElement.classList.remove("dark")); await look(page, "photo-light"); await seePhotos(page); await loaded(page, pictures(long)[0], "[role=dialog]"); await look(page, "photo-view-light"); await sBtn(page, "Close").click();
  if (base.info().project.name !== "desktop") return; const pads = await s.item({ name: "Front brake pads" }); await page.goto(`/stock/${pads}`); await expect(box(page)).toBeVisible(); const f = await photo(); const data = await page.evaluateHandle((b) => { const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], "a.jpg", { type: "image/jpeg" })); return d; }, f.buffer.toString("base64")); await box(page).dispatchEvent("dragover", { dataTransfer: data }); await box(page).dispatchEvent("drop", { dataTransfer: data }); await expect.poll(() => pictures(pads).length, { timeout: 15_000 }).toBe(1);
});

test("done 1: two people see the same photos", async ({ page }) => {
  only("desktop"); const { s, pads } = await parts(); const clerk = await s.join("Sam Staff", "staff"); await open(page, s.owner, `/stock/${pads}`); await add(page, await several(2)); await expect.poll(() => pictures(pads).length, { timeout: 20_000 }).toBe(2); const other = await as(page, clerk, "/stock"); await loaded(other, `${pictures(pads)[0]}-s`); await other.context().close();
});
