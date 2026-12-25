import { readFileSync } from "node:fs";
import { btn, call, code, expect, isPhone, lit, look, open, person, roamPerson, sBtn, secondStep, sheet, sql, store, test, toast, type Store } from "./partnersCheckHelpers";
import type { Page } from "@playwright/test";

const csv = (rows: string[]) => ["Item,Maker,Part No,Qty,Price,SKU,Shelf,Type,Cost", ...rows].join("\n");
async function pick(page: Page, name: string, text: string) { await page.getByLabel("Stock list file").setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(text) }); await expect(page.getByText(name)).toBeVisible(); }
async function load(page: Page, name: string, text: string) { await page.goto("/uploads/new"); await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Match|Load/); if (await page.getByRole("heading", { name: "Match your columns" }).isVisible()) await btn(page, "Back").click(); if (await page.getByLabel("Shop", { exact: true }).count()) await page.getByLabel("Shop", { exact: true }).selectOption({ index: 0 }); await pick(page, name, text); await btn(page, "Next").click(); await expect(page.getByRole("heading", { name: "Match your columns" })).toBeVisible(); await btn(page, "Next").click(); await expect(btn(page, /^Load \d/)).toBeVisible({ timeout: 30000 }); }

test("load a stock list: bad rows, download, same file again, new counts (done 15, 16, 17, 39, 51)", async ({ page }) => {
  const s = await store(); const two = await s.addShop("Second shop"); const good = Array.from({ length: 480 }, (_, i) => `Part ${i},Acme,AC-${i},${i % 9},1000,S-${i},Bin ${i},Genuine,500`); const bad = Array.from({ length: 20 }, (_, i) => `Bad ${i},Acme,BAD-${i},lots,1000,B-${i},,,`); const text = csv([...good, ...bad]);
  await open(page, s.owner, "/uploads"); await expect(page.getByText("No uploads yet")).toBeVisible(); await look(page, "uploads-empty"); await btn(page, "Load a stock list").last().click(); await look(page, "load-1"); await pick(page, "stock.csv", text); await btn(page, "Next").click();
  await expect(page.getByRole("heading", { name: "Match your columns" })).toBeVisible(); await look(page, "load-2"); await page.reload(); await expect(page.getByRole("heading", { name: "Match your columns" })).toBeVisible(); await btn(page, "Next").click(); await expect(btn(page, "Load 480 items")).toBeVisible({ timeout: 30000 });
  await btn(page, /Skipped/).click(); await expect(page.getByText("Bad 0")).toBeVisible(); await look(page, "load-3"); await btn(page, "Load 480 items").click(); await expect(page.getByText("Loaded 480 items")).toBeVisible({ timeout: 30000 }); await look(page, "load-4");
  const [d] = await Promise.all([page.waitForEvent("download"), btn(page, "Download skipped rows").click()]); const lines = readFileSync((await d.path())!, "utf8").trim().split(/\r?\n/); expect(lines.length).toBe(21); expect(lines[1]).toContain("Bad 0"); await btn(page, "Uploads").last().click(); await expect(page.getByText("stock.csv")).toBeVisible(); await look(page, "uploads");
  await page.goto("/uploads/new"); await pick(page, "stock.csv", text); await btn(page, "Next").click(); await expect(page.getByText(/already loaded this file here on/)).toBeVisible(); await look(page, "load-again"); await page.getByLabel("Shop", { exact: true }).selectOption(two); await btn(page, "Next").click(); await expect(page.getByRole("heading", { name: "Match your columns" })).toBeVisible();
  await load(page, "new.csv", csv(["Part 5,Acme,AC-5,50,1200,S-5,,,"])); await btn(page, "Load 1 item").click(); await expect(page.getByText("Loaded 1 item")).toBeVisible(); expect(sql(`select on_hand || '|' || shelf_spot || '|' || part_type || '|' || cost_jmd::int || '|' || price_jmd::int from partners.stock_item where location_id = ${lit(s.shop)} and sku = 'S-5'`)).toBe("50|Bin 5|genuine|500|1200");
});

test("a wrong file and a missing column say what to do", async ({ page }) => {
  const s = await store(); await open(page, s.owner, "/uploads/new"); await page.getByLabel("Stock list file").setInputFiles({ name: "empty.csv", mimeType: "text/csv", buffer: Buffer.from("") }); await expect(page.getByRole("status").or(page.getByRole("alert")).first()).toBeVisible(); await expect(btn(page, "Next")).toBeDisabled(); await look(page, "load-bad-file");
  await pick(page, "odd.csv", "Foo,Bar\n1,2"); await btn(page, "Next").click(); await expect(page.getByText(/Pick a column for/)).toBeVisible(); await expect(btn(page, "Next")).toBeDisabled(); await look(page, "load-2-missing");
});

test("5,000 rows load (done 18)", async ({ page }) => {
  test.setTimeout(120_000); const s = await store(); await open(page, s.owner); await load(page, "big.csv", csv(Array.from({ length: 5000 }, (_, i) => `Big ${i},Acme,BG-${i},2,100,G-${i},,,`))); await btn(page, "Load 5,000 items").or(btn(page, "Load 5000 items")).click(); await expect(page.getByText(/Loaded 5,?000 items/)).toBeVisible({ timeout: 60000 });
});

test("a person without a Roam role can't open Admin (done 25)", async ({ page }) => {
  const s = await store(); await open(page, s.owner, "/admin"); await expect(page.getByText("Roam staff only")).toBeVisible(); await look(page, "admin-no-access"); expect((await call(s.owner, "GET", "/admin/businesses")).status).toBe(403);
});

const admin = async (page: Page, role: string, path = "/admin") => { const p = await roamPerson(role); await open(page, p, path); await expect(page.getByRole("heading", { name: "One more step" })).toBeVisible(); return { p, secret: await secondStep(page) }; };
const tab = (page: Page, n: string) => page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: n });
const find = async (page: Page, s: Store) => { await page.getByLabel("Search businesses").fill(s.name); await expect(page.getByText(s.name).first()).toBeVisible(); };

test("Admin: second step, approve, suspend, reopen, log (done 25, 27, 28)", async ({ page }) => {
  const s = await store("waiting"); await s.item({}); const p = await roamPerson("platform_owner"); await open(page, p, "/admin"); await expect(page.locator("code")).toBeVisible(); await look(page, "admin-step"); expect((await call(p, "GET", "/admin/businesses")).body.code).toBe("mfa_required");
  await page.getByLabel("6-digit code").fill("000000"); await btn(page, "Confirm").click(); await expect(page.getByText(/That code didn't work/)).toBeVisible(); await secondStep(page); await expect(page.getByRole("heading", { name: "Businesses" })).toBeVisible(); await look(page, "admin-businesses");
  await find(page, s); await page.getByRole("link", { name: new RegExp(s.name) }).first().click(); await expect(page.getByText(/Olive|@local/)).toHaveCount(0); await look(page, "admin-business"); await btn(page, "Approve").click(); await toast(page, "Approved");
  await btn(page, "Suspend").click(); await sBtn(page, "Suspend business").click(); await expect(sheet(page).getByText("Say why.")).toBeVisible(); await look(page, "admin-suspend"); await page.goBack(); await expect(sheet(page)).toHaveCount(0); await btn(page, "Suspend").click(); await sheet(page).getByLabel(/Reason/).fill("Checking stock"); await sBtn(page, "Suspend business").click(); await toast(page, "Suspended"); await expect(page.getByText("Checking stock")).toBeVisible();
  expect((await call(s.owner, "GET", "/me")).body.businesses[0].statusReason).toBe("Checking stock"); await btn(page, "Reopen").click(); await sheet(page).getByLabel("Reason").fill("All good"); await sBtn(page, "Reopen business").click(); await toast(page, "Open again");
  await tab(page, "Log").click(); await expect(page.getByText(`Approved ${s.name}`)).toBeVisible(); await expect(page.getByText(`Suspended ${s.name} · Checking stock`)).toBeVisible(); await look(page, "admin-log");
});

test("Admin: find stock by words and by car, with filters (done 29, 45, 50)", async ({ page }) => {
  const [a, b] = [await store(), await store()]; const part = sql("select id from public.part_master where oem_part_number = 'TC-04465-B1010' limit 1"); for (const s of [a, b]) await s.item({ name: "Front pads", brand: "Toyota", partNumber: "TC-04465-B1010", partMasterId: part, partType: "genuine", price: 9000 });
  const answers: string[] = []; page.on("response", async (r) => { if (r.url().includes("/admin/stock")) answers.push(await r.text().catch(() => "")); }); await admin(page, "platform_support", "/admin/stock"); await btn(page, "Pick a car").click(); await page.getByLabel("Make").selectOption("Toyota"); await page.getByLabel("Model").selectOption("Roomy"); await page.getByRole("button", { name: /FWD|2WD/ }).first().click();
  await page.getByLabel("Part name or number").fill("TC-04465"); await expect(page.getByText(a.name)).toBeVisible(); await expect(page.getByText(b.name)).toBeVisible(); await expect(page.getByText("J$9,000").first()).toBeVisible(); await look(page, "admin-find-car");
  if (isPhone(page)) { await btn(page, "Filters").click(); await look(page, "admin-find-filter"); await sBtn(page, "Aftermarket").click(); await sBtn(page, "Show stock").click(); } else { await btn(page, "Genuine / Aftermarket").click(); await page.getByRole("menuitem", { name: "Aftermarket" }).click(); }
  await expect(page.getByText(a.name)).toHaveCount(0); expect(answers.join("")).not.toMatch(/"cost|Olive|@local/);
});

test("Admin: link only the ticked parts of one business (done 30)", async ({ page }) => {
  const s = await store(); const ids = [await s.item({ name: "Pads one", brand: "Toyota", partNumber: "TC-04465-B1010", sku: "P1" }), await s.item({ name: "Pads two", brand: "Toyota", partNumber: "TC-04465-B1010", sku: "P2", condition: "used" })]; await admin(page, "platform_owner", `/admin/unlinked?business=${s.id}`);
  await page.getByRole("button", { name: /Pads one/ }).click(); await page.getByRole("button", { name: /^Front brake pad set/ }).or(page.getByRole("button", { name: /Front brake pad set/ })).last().click(); await expect(page.getByText(/Matching items in/)).toBeVisible(); await page.getByRole("checkbox").last().uncheck(); await look(page, "admin-link"); await btn(page, "Link 1 item").click(); await toast(page, "Linked 1 item"); expect(Number(sql(`select count(*) from partners.stock_item where id in (${ids.map(lit).join(",")}) and part_master_id is not null`))).toBe(1);
  await page.reload(); await expect(page.getByRole("button", { name: /Pads/ })).toHaveCount(1); await look(page, "admin-unlinked");
});

test("Admin: the analyst looks but can't act (done 26)", async ({ page }) => {
  const s = await store("waiting"); await s.item({ name: "Loose part" }); await admin(page, "platform_analyst"); await find(page, s); await page.getByRole("link", { name: new RegExp(s.name) }).first().click(); await expect(btn(page, "View stock")).toBeVisible(); for (const n of ["Approve", "Suspend", "Reopen"]) await expect(btn(page, n)).toHaveCount(0);
  await btn(page, "View stock").click(); await expect(page.getByText("Loose part")).toBeVisible(); await look(page, "admin-stock-business"); await tab(page, "Not linked").click(); await expect(page.getByRole("heading", { name: "Not linked to cars" })).toBeVisible(); await expect(page.getByText("Link", { exact: true })).toHaveCount(0); await tab(page, "Log").click(); await expect(page.getByRole("heading", { name: "Action log" })).toBeVisible();
  await page.getByRole("link", { name: "My account" }).click(); await look(page, "admin-account"); await btn(page, "Sign out").click(); await expect(page).toHaveURL(/\/admin$/); await expect(page.getByRole("heading", { name: "Partners Admin" })).toBeVisible();
});
void code; void person;
