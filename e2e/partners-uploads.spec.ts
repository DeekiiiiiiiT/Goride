import { readFileSync } from "node:fs";
import { btn, expect, lit, look, open, sql, store, test } from "./partnersCheckHelpers";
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

