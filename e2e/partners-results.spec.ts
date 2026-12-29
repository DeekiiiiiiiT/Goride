import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import sharp from "sharp";
import { btn, expect, isPhone, lit, look as light, open, roamPerson, sBtn, sheet, sql, store, test, toast, type Store } from "./partnersCheckHelpers";
import { TESTCOPY_API, TESTCOPY_SLOT } from "./testcopySlot";

/** Photos Roam checks, and what Roam Plug brought (docs/plans/plug-store-stock.md §15.6 L1 to L4, §15.7). Pictures are plain drawings made here. */
const FILES = `http://127.0.0.1:${{ a: 5189, b: 5199, c: 5209 }[TESTCOPY_SLOT as "a" | "b" | "c"]}/roam-public`;
const draw = (w: number, h: number, colour: string) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice"><rect x="-400" y="-400" width="1200" height="1100" fill="#d9dee6"/><path d="M60 210 Q200 60 340 210 L300 240 Q200 140 100 240 Z" fill="${colour}"/></svg>`));
const file = async (colour: string) => ({ name: "front.jpg", mimeType: "image/jpeg", buffer: await draw(2000, 1500, colour).jpeg().toBuffer() });
async function send(s: Store, path: string, colour: string): Promise<string> {
  const [big, small] = await Promise.all([draw(1600, 1200, colour).webp().toBuffer(), draw(320, 320, colour).webp().toBuffer()]); const l = Buffer.alloc(4); l.writeUInt32BE(big.length);
  const r = await fetch(`${TESTCOPY_API}/functions/v1/partners/b/${s.id}${path}`, { method: "POST", headers: { Authorization: `Bearer ${s.owner.session.access_token}`, "Content-Type": "application/octet-stream", "Idempotency-Key": randomUUID() }, body: new Uint8Array(Buffer.concat([l, big, small])) }); const j = await r.json(); if (!r.ok) throw new Error(JSON.stringify(j)); return j.photos?.at(-1).id;
}
const say = (id: string, answer: "yes" | "no" | null, why: string | null = null) => sql(`update partners.photo set plug_answer = ${answer ? lit(answer) : "null"}, plug_why = ${why ? lit(why) : "null"}, plug_answered_at = ${answer ? "now()" : "null"} where id = ${lit(id)}`);
let roam: Promise<string> | null = null; const roamId = () => (roam ??= roamPerson("platform_owner").then((p) => p.id));
async function showing(s: Store) { const lat = 17.95 + Math.random() * 0.4, lng = -77.8 + Math.random() * 1.2; sql(`update partners.location set lat = ${lat}, lng = ${lng}, address = '5 Res Road', phone = '876-555-0101' where id = ${lit(s.shop)}; select partners.admin_check_shop(${lit(await roamId())}, l.id, 'ok', null, partners.plug_print(l), null, ${lit(`k-${randomUUID()}`)}) from partners.location l where l.id = ${lit(s.shop)}`); }
const visits = (s: Store, shop: string, back: number, n: Record<string, number>) => { for (const [k, v] of Object.entries(n)) sql(`insert into partners.plug_week (location_id, business_id, week, kind, count) values (${lit(shop)}, ${lit(s.id)}, partners.week_start(now(), ${lit(s.id)}) - ${back}, ${lit(k)}, ${v})`); };
const number = (page: Page, name: string) => page.getByRole("region", { name, exact: true }).locator(".num");
const wanted = (page: Page) => page.getByRole("region", { name: "Wanted" });
/** Light and dark. */
async function look(page: Page, name: string) { const dark = (on: boolean) => page.evaluate((d) => document.documentElement.classList.toggle("dark", d), on); await dark(false); await light(page, name); await dark(true); await light(page, `${name}-dark`); }
const front = (page: Page) => page.getByRole("region", { name: "On Roam Plug" });
async function pick(page: Page, colour: string) { const f = await file(colour); if (isPhone(page)) { await front(page).getByRole("button", { name: /Add photo|Replace/ }).click(); await expect(sheet(page)).toContainText("No people"); await page.getByTestId("photo-choose").setInputFiles(f); } else await front(page).getByTestId("photo-files").setInputFiles(f); }

test("the store's Roam Plug page: numbers, both weeks, photos to redo, wanted (20, 25, L1)", async ({ page }) => {
  const s = await store("approved", "Half Way Tree Auto Supplies"); await showing(s); const w = `Zanzi${randomUUID().slice(0, 8).replace(/\d/g, (d) => "ghijklmnop"[Number(d)])}`; const pads = await s.item({ name: "Side mirror, left" });
  visits(s, s.shop, 0, { look: 128, call: 1204, whatsapp: 9 }); visits(s, s.shop, 7, { look: 90 });
  const part = randomUUID(); sql(`insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision) values (${lit(part)}, (select id from public.part_category limit 1), ${lit(`${w} converter with a very long name that has to wrap`)}, ${lit(`Z-${w}`)}, 'Toyota', 'https://example.test/x', 'confirmed');
    insert into places.demand_search (query, part_id) select 'x', ${lit(part)} from generate_series(1, 400); insert into places.demand_search (query) values (${lit(`John Brown ${w} King Street`)})`);
  try {
    const p1 = await send(s, `/stock/${pads}/photos`, "#7a4a2a"); await send(s, `/stock/${pads}/photos`, "#2a4a7a"); say(p1, "no", "Too dark or blurry"); const mine = await s.item({ name: "Conv" }); sql(`update partners.stock_item set part_master_id = ${lit(part)} where id = ${lit(mine)}`);
    const p = await s.join("Mary Manager", "manager"); await open(page, p, isPhone(page) ? "/more" : "/"); await (isPhone(page) ? btn(page, "Roam Plug") : page.locator('a[href="/roam-plug"]')).click(); await expect(page).toHaveURL(/\/roam-plug/);
    await expect(number(page, "Looked at your shop")).toHaveText("128"); await expect(number(page, "Tapped Call")).toHaveText("1,204"); await expect(number(page, "Tapped Directions")).toHaveText("0"); await expect(page.getByText("Share your shop")).toHaveCount(0); await expect(page.getByText("1 photo waiting for Roam's check")).toBeVisible();
    const line = wanted(page).locator("li, tbody tr").filter({ hasText: w }); await expect(line).toHaveCount(1); await expect(line).toContainText("400"); await expect(line).toContainText("You have this"); await expect(page.getByText("John")).toHaveCount(0); await look(page, "l1-page");
    await btn(page, "About these numbers").click(); await expect(page.getByText("Each phone counts once a week. We can't see if the call went through.").first()).toBeVisible(); await page.keyboard.press("Escape");
    await btn(page, "Last week").click(); await expect(number(page, "Looked at your shop")).toHaveText("90"); await expect(number(page, "Tapped Call")).toHaveText("0"); await page.reload(); await expect(number(page, "Looked at your shop")).toHaveText("90"); await btn(page, "This week").click(); await expect(number(page, "Looked at your shop")).toHaveText("128");
    await btn(page, /1 photo needs another picture/).click(); await expect(sheet(page)).toContainText("Too dark or blurry"); await look(page, "l1-refused"); await sBtn(page, /Side mirror, left/).click(); await expect(page.getByText("Roam said no")).toBeVisible(); await expect(page.getByText("Too dark or blurry")).toBeVisible(); await look(page, "l2-no");
    sql(`update partners.stock_item set on_hand = 0 where id = ${lit(mine)}`); await page.goto("/roam-plug?again=1"); await expect(wanted(page).locator("li, tbody tr").filter({ hasText: w })).not.toContainText("You have this");
    const c = await s.join("Cora Counter", "staff"); await open(page, c, "/roam-plug"); await expect(page.getByRole("region", { name: "Tapped Call" })).toHaveCount(0); await page.goto("/more"); await expect(page.locator("main")).toContainText("Print labels"); await expect(btn(page, "Roam Plug")).toHaveCount(0); await expect(page.locator('a[href="/roam-plug"]')).toHaveCount(0);
  } finally { sql(`delete from places.demand_search where part_id = ${lit(part)} or query ilike ${lit(`%${w}%`)}`); }
});

test("nothing yet: zeros, Share; the shop isn't showing; no signal (21, L1)", async ({ page, context }) => {
  const s = await store(); await page.route("**/roam-plug?**", async (r) => { const j = await (await r.fetch()).json(); await r.fulfill({ json: { ...j, wanted: [] } }); }); await showing(s); await context.grantPermissions(["clipboard-read", "clipboard-write"]); await page.addInitScript(() => { Object.defineProperty(navigator, "share", { value: undefined, configurable: true }); });
  await open(page, s.owner, "/roam-plug"); await expect(number(page, "Looked at your shop")).toHaveText("0"); await expect(page.getByRole("heading", { name: "Share your shop to get the first visits" })).toBeVisible(); await expect(wanted(page)).toContainText("Nothing yet"); await look(page, "l1-empty");
  await btn(page, "Share").click(); await toast(page, "Link copied"); expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`https://roamplug.app/open/places/${sql(`select place_id from partners.location where id = ${lit(s.shop)}`)}`);
  await s.must("PUT", `/shops/${s.shop}/plug`, { on: false }); await page.reload(); await expect(page.getByText("This shop isn't on Roam Plug")).toBeVisible(); await expect(btn(page, "Share")).toHaveCount(0); await look(page, "l1-off"); await btn(page, "Open shop").click(); await expect(page).toHaveURL(new RegExp(`/shops/${s.shop}`));
  await page.unroute("**/roam-plug?**"); await page.route("**/roam-plug?**", (r) => r.abort()); await page.goto("/roam-plug"); await expect(btn(page, "Try again")).toBeVisible({ timeout: 20_000 }); await look(page, "l1-no-signal"); await page.unroute("**/roam-plug?**"); await btn(page, "Try again").click(); await expect(number(page, "Tapped Call")).toHaveText("0");
});

test("two shops, and a closed shop's old weeks (21)", async ({ page }) => {
  const s = await store(); await showing(s); const two = await s.addShop("Montego Bay shop with a long name"); const old = await s.addShop("Old shop"); visits(s, s.shop, 0, { look: 11 }); visits(s, two, 0, { look: 22 }); visits(s, old, 7, { look: 33 }); sql(`update partners.location set status = 'closed' where id = ${lit(old)}`);
  await open(page, s.owner, "/roam-plug"); await expect(number(page, "Looked at your shop")).toHaveText("11"); const shop = page.locator("main").getByRole("button", { name: /^Shop:/ }).last(); await shop.click(); await page.getByRole("menuitem", { name: /Montego/ }).click(); await expect(number(page, "Looked at your shop")).toHaveText("22"); await look(page, "l1-two-shops");
  await shop.click(); await page.getByRole("menuitem", { name: "Old shop (closed)" }).click(); await expect(page.getByText("This shop is closed. Its old weeks are still here.")).toBeVisible(); await btn(page, "Last week").click(); await expect(number(page, "Looked at your shop")).toHaveText("33"); await look(page, "l1-closed");
});

test("the shop front: add, wait, yes, replace, delete; a manager only looks (10, L3)", async ({ page }) => {
  const s = await store(); await showing(s); await open(page, s.owner, `/shops/${s.shop}`); await expect(front(page).getByText("Photo of the shop front")).toBeVisible(); await expect(front(page)).toContainText("Photos Roam checked"); await look(page, "l3-none");
  if (isPhone(page)) { await front(page).getByRole("button", { name: "Add photo" }).click(); await look(page, "l3-sheet"); await page.keyboard.press("Escape"); await expect(sheet(page)).toHaveCount(0); }
  await pick(page, "#a33500"); await expect(front(page)).toContainText("Waiting for Roam's check", { timeout: 15_000 }); await expect(front(page).getByAltText("The shop front")).toBeVisible(); const id = () => sql(`select photo_id from partners.shop_photo where location_id = ${lit(s.shop)}`); const one = id(); await look(page, "l3-waiting");
  say(one, "yes"); await page.reload(); await expect(front(page)).toContainText("Roam checked it"); await look(page, "l3-yes"); say(one, "no", "A person or a face"); await page.reload(); await expect(front(page)).toContainText("Roam said no"); await expect(front(page)).toContainText("A person or a face"); await look(page, "l3-no");
  await page.goto("/roam-plug"); await btn(page, /1 photo needs another picture/).click(); await sheet(page).getByRole("link", { name: /Shop front/ }).click(); await expect(front(page)).toBeVisible();
  await pick(page, "#00a335"); await expect.poll(id, { timeout: 15_000 }).not.toBe(one); await expect(front(page)).toContainText("Waiting for Roam's check");
  const m = await s.join("Mary Manager", "manager"); await open(page, m, `/shops/${s.shop}`); await expect(front(page).getByAltText("The shop front")).toBeVisible(); await expect(front(page).getByRole("button", { name: /Replace|Delete/ })).toHaveCount(0);
  await open(page, s.owner, `/shops/${s.shop}`); await front(page).getByRole("button", { name: "Delete" }).click(); await look(page, "l3-delete"); await sBtn(page, "Cancel").click(); expect(id()).not.toBe(""); await front(page).getByRole("button", { name: "Delete" }).click(); await sBtn(page, "Delete").click(); await toast(page, "Photo deleted"); await expect(front(page).getByRole("button", { name: "Add photo" })).toBeVisible(); expect(id()).toBe("");
});
test("a front photo that didn't send keeps its place, and one that isn't a picture (10)", async ({ page }) => {
  const s = await store(); await showing(s); await open(page, s.owner, `/shops/${s.shop}`); await page.route("**/photo", (r) => (r.request().method() === "POST" ? r.abort() : r.continue())); await pick(page, "#a33500"); const failed = front(page).getByRole("button", { name: /Photo not sent/ }); await expect(failed).toBeVisible({ timeout: 40_000 }); await look(page, "l3-failed");
  await page.unroute("**/photo"); await failed.click(); await page.getByRole("menuitem", { name: "Try again" }).click(); await expect(front(page)).toContainText("Waiting for Roam's check", { timeout: 15_000 });
});

test("a part's photos say what customers get (1, 2, L2)", async ({ page }) => {
  const s = await store(); await showing(s); const id = await s.item({ name: "Front brake pads", brand: "Akebono" }); const [a, b, c] = [await send(s, `/stock/${id}/photos`, "#7a4a2a"), await send(s, `/stock/${id}/photos`, "#2a4a7a"), await send(s, `/stock/${id}/photos`, "#4a7a2a")]; say(a, "yes"); say(c, "no", "A phone number, price or advert");
  await open(page, s.owner, `/stock/${id}`); await page.locator("[data-testid=part-photos] button:has(img)").first().click(); const said = sheet(page).getByRole("status"); await expect(said).toHaveText(/Showing to customers/); await look(page, "l2-yes"); await page.keyboard.press("ArrowRight"); await expect(said).toHaveText(/Waiting for Roam's check/); await look(page, "l2-waiting"); await page.keyboard.press("ArrowRight"); await expect(said).toHaveText(/Roam said no.*A phone number, price or advert/s); void b;
  await s.must("PUT", `/shops/${s.shop}/plug`, { on: false }); await page.reload(); await expect(sheet(page)).toBeVisible(); await expect(said.first()).toContainText(/Roam checked it|Waiting|Roam said no/); await expect(said.filter({ hasText: "Showing to customers" })).toHaveCount(0);
  const k = await s.join("Cora Counter", "staff"); await open(page, k, `/stock/${id}`); await page.locator("[data-testid=part-photos] button:has(img)").first().click(); await expect(sheet(page).locator("img").first()).toBeVisible(); await expect(page.getByText(/Waiting for Roam's check|Roam said no|Roam checked it/)).toHaveCount(0);
});

