import { as, btn, expect, isPhone, look, menu, open, sBtn, sheet, store, test, toast, call, sql, lit } from "./partnersCheckHelpers";

test("home, stock, item: tiles, filters, labels and shelf spot (done 19, 37, 49, 50)", async ({ page }) => {
  const s = await store();
  await s.item({ name: "Front brake pad set", brand: "Toyota", partNumber: "04465-B1010", partType: "genuine", shelfSpot: "Aisle 3, Bin 12", lowStockAt: 6, count: 4 });
  await s.item({ name: "Wiper blade", partType: "aftermarket", count: 0, lowStockAt: 2 });
  const plain = await s.item({ name: "Radiator cap", count: 9 });
  await open(page, s.owner);
  const glance = page.getByLabel("Stock at a glance");
  await expect(glance).toContainText("3"); await look(page, "home");
  await glance.getByText("Low stock").click(); await expect(page).toHaveURL(/show=low/);
  await expect(page.getByRole("heading", { name: "Stock", exact: true })).toBeVisible(); await expect(page.getByText("Front brake pad set")).toBeVisible(); await expect(page.getByText("Radiator cap")).toHaveCount(0); await expect(page.getByText("Aisle 3, Bin 12")).toBeVisible();
  await btn(page, /^Out/).click(); await expect(page.getByText("Wiper blade")).toBeVisible(); await expect(page.getByText("Front brake pad set")).toHaveCount(0);
  await btn(page, "All").click(); await expect(page.getByText("Radiator cap")).toBeVisible(); await look(page, "stock");
  if (isPhone(page)) { await btn(page, "Filters").click(); await look(page, "stock-filter"); await sBtn(page, "Genuine").click(); await sBtn(page, "Show parts").click(); }
  else { await btn(page, "Genuine / Aftermarket").click(); await page.getByRole("menuitem", { name: "Genuine", exact: true }).click(); }
  await expect(page.getByText("Radiator cap")).toHaveCount(0); await expect(page.getByText("Front brake pad set")).toBeVisible();
  await page.goto(`/stock/${plain}`); await expect(page.getByRole("heading", { name: "Radiator cap" }).first()).toBeVisible();
  await expect(page.getByText("Genuine", { exact: true })).toHaveCount(0); await expect(page.getByText("Aftermarket", { exact: true })).toHaveCount(0); await look(page, "item");
  await page.goto("/stock?q=zzzz"); await expect(page.getByText("No match")).toBeVisible(); await look(page, "stock-no-match"); await btn(page, "Clear search").last().click(); await expect(page.getByText("Radiator cap")).toBeVisible();
});

test("add a part through a car, sell it in 3 taps, scan it (done 3, 5, 14)", async ({ page }) => {
  const s = await store(); await open(page, s.owner, "/stock"); await expect(page.getByText("No stock yet")).toBeVisible(); await look(page, "stock-empty");
  await btn(page, "Add item").last().click(); await look(page, "add-1"); await btn(page, "Pick a car").click();
  await page.getByLabel("Make").selectOption("Toyota"); await page.getByLabel("Model").selectOption("Roomy"); await page.getByRole("button", { name: /Roomy|FWD|2WD/ }).first().click();
  await page.getByRole("button", { name: /TC-04465-B1010/ }).first().click(); await look(page, "add-1-car"); await btn(page, "Next").click();
  await expect(page.getByLabel("Brand")).toHaveValue(/.+/); await page.getByLabel("Name", { exact: true }).fill("Front brake pads"); await btn(page, "Next").click(); await expect(page.getByText("Enter a price.")).toBeVisible();
  await page.getByLabel("Price", { exact: true }).fill("9500"); await page.getByLabel("Barcode", { exact: true }).fill("4900000009991"); await page.getByLabel("Cost", { exact: true }).fill("6000"); await page.getByRole("textbox", { name: "Low-stock level" }).fill("2"); await look(page, "add-2");
  await btn(page, "Next").click(); for (let i = 0; i < 3; i++) await btn(page, /: more$/).first().click(); await look(page, "add-3"); await btn(page, "Save item").click();
  await toast(page, "Added"); await expect(page.getByText("Fits these cars")).toBeVisible(); await expect(page.getByText("Toyota Roomy").first()).toBeVisible(); await expect(page.getByText(/Received 4/)).toBeVisible();
  const id = page.url().split("/").pop()!; expect(s.count(id)).toBe(4); await look(page, "item-linked");
  await page.goto("/"); await page.getByRole("searchbox", { name: "Scan a barcode or search parts" }).fill("brake"); await look(page, "home-search");
  await btn(page, "Sell Front brake pads").click(); await look(page, "sell"); await sBtn(page, "Record sale").click(); await toast(page, "3 left"); expect(s.count(id)).toBe(3);
  await page.getByRole("searchbox", { name: "Scan a barcode or search parts" }).fill("4900000009991"); await page.keyboard.press("Enter"); await expect(page).toHaveURL(new RegExp(id));
});

test("a part not in the list is not linked, then gets linked and unlinked (done 4)", async ({ page }) => {
  const s = await store(); await open(page, s.owner, "/stock/new"); await btn(page, "Not in the list, add without linking").click();
  await page.getByLabel("Name", { exact: true }).fill("Odd clip"); await page.getByLabel("Price", { exact: true }).fill("200"); await btn(page, "Next").click(); await btn(page, "Save item").click();
  await expect(page.getByText("Not linked to cars yet")).toBeVisible(); await btn(page, "Link to a part").click();
  await sheet(page).getByLabel("Part name or number").fill("TC-04465"); await sheet(page).getByRole("button", { name: /TC-04465/ }).first().click(); await look(page, "link"); await sBtn(page, "Link").click(); await toast(page, "Linked"); await expect(page.getByText("Toyota Roomy").first()).toBeVisible();
  await btn(page, "Change").first().click(); await sBtn(page, "Remove link").click(); await toast(page, "Link removed"); await expect(page.getByText("Not linked to cars yet")).toBeVisible();
});

test("a 3-part sale: one short sells nothing, the list survives, then sells (done 6, 40, 41, 52)", async ({ page }) => {
  const s = await store(); const [a, b, c] = [await s.item({ name: "Alpha part", count: 5 }), await s.item({ name: "Bravo part", count: 3 }), await s.item({ name: "Charlie part", count: 5, price: 2000 })];
  await open(page, s.owner, `/stock/${a}`); await btn(page, "Sell").first().click();
  for (const n of ["Bravo", "Charlie"]) { await sBtn(page, "Add another part").click(); await sheet(page).getByLabel("Scan a barcode or search parts").fill(n); await sBtn(page, new RegExp(`Add ${n} part`)).click(); }
  await expect(page.getByTestId("sale-total")).toHaveText("J$5,000"); await look(page, "sell-3");
  await page.reload(); await expect(sheet(page).getByText("Charlie part").first()).toBeVisible(); // still there after a reload
  await sBtn(page, "Close").click(); await expect(sheet(page)).toHaveCount(0); await page.goto("/"); await btn(page, /^Sell/).first().click(); await expect(sheet(page).getByText("Bravo part").first()).toBeVisible();
  await s.sell([[b, 3]]); await sBtn(page, "Record sale").click(); await expect(sheet(page).getByText("Only 0 in stock")).toBeVisible(); await expect(sheet(page).getByText(/Only \d/)).toHaveCount(1); expect([s.count(a), s.count(c)]).toEqual([5, 5]); await look(page, "sell-short");
  await sBtn(page, "Remove Bravo part").click(); await sBtn(page, "Record sale").click(); await toast(page, "Sold 2 parts · J$3,500"); expect([s.count(a), s.count(c)]).toEqual([4, 4]);
  await page.goto("/moves"); await expect(page.getByText(/Alpha part/).first()).toBeVisible(); await look(page, "moves");
});

test("receive, correct against a changed count, undo once (done 8, 9, 10)", async ({ page }) => {
  const s = await store(); const id = await s.item({ name: "Oil filter", count: 3, cost: 700 }); await open(page, s.owner, `/stock/${id}`);
  await btn(page, "Receive").first().click(); await look(page, "receive"); await sBtn(page, "Record delivery").click(); await toast(page, "4 in stock");
  await menu(page, "Correct the count"); await sheet(page).getByLabel("On the shelf").fill("4"); await expect(sheet(page).getByText("Same as now")).toBeVisible(); await s.sell([[id, 1]]);
  await sheet(page).getByLabel("On the shelf").fill("6"); await sBtn(page, "Save count").click(); await expect(sheet(page).getByText("It's now 3")).toBeVisible(); expect(s.count(id)).toBe(3); await look(page, "correct-changed");
  await sBtn(page, "Use 3").click(); await sBtn(page, "Save count").click(); await toast(page, "6 in stock"); expect(s.count(id)).toBe(6);
  await menu(page, "Undo this move", "Options for this move"); await look(page, "undo"); await sBtn(page, "Undo move").click(); await expect(sheet(page).getByText("Say why.")).toBeVisible(); await sheet(page).getByLabel("Why").fill("Wrong shelf"); await sBtn(page, "Undo move").click(); await toast(page, "Undone"); expect(s.count(id)).toBe(3);
  await expect(btn(page, "Options for this move")).toHaveCount(3); // 5 moves: the undo and what it undid have nothing left to do
});

test("customer returns and faulty parts, all three ways (done 11, 44, 45, 46)", async ({ page }) => {
  const s = await store(); const id = await s.item({ name: "Headlight bulb", count: 9 }); await s.sell([[id, 5]]); await open(page, s.owner, `/stock/${id}`);
  await menu(page, "Customer return"); await sBtn(page, "Record return").click(); await expect(sheet(page).getByText("Pick a reason.")).toBeVisible(); await sheet(page).getByRole("combobox", { name: "From sale" }).selectOption({ index: 1 }); await sBtn(page, "Not needed").click(); await look(page, "return"); await sBtn(page, "Record return").click(); await toast(page, "5 for sale"); expect(s.count(id)).toBe(5);
  await menu(page, "Customer return"); await sBtn(page, "Faulty").click(); await expect(sBtn(page, "No, keep it apart")).toHaveAttribute("aria-pressed", "true"); await sheet(page).getByRole("button", { name: /: more$/ }).first().click(); await sheet(page).getByRole("button", { name: /: more$/ }).first().click(); await sBtn(page, "Record return").click(); await toast(page, "Kept apart as faulty"); expect(s.count(id)).toBe(5);
  for (const [i, way] of ["Sent back to supplier", "Thrown away", "Fixed, sell it again"].entries()) {
    await btn(page, "Sort out").click(); if (!i) await look(page, "faulty"); await expect(sheet(page).getByText(`${3 - i} faulty`)).toBeVisible(); while (await sBtn(page, /: less$/).isEnabled()) await sBtn(page, /: less$/).click(); await sheet(page).getByText(way).click(); await sBtn(page, "Save").click(); await expect(sheet(page)).toHaveCount(0);
  }
  await expect(btn(page, "Sort out")).toHaveCount(0); expect(s.count(id)).toBe(6);
});

test("undo one line, then the whole sale; a returned sale can't be undone (done 43, 44)", async ({ page }) => {
  const s = await store(); const [a, b, c] = [await s.item({ name: "Alpha part" }), await s.item({ name: "Bravo part" }), await s.item({ name: "Charlie part" })]; const sale = await s.sell([[a, 1], [b, 1], [c, 1]]);
  await call(s.owner, "POST", `/b/${s.id}/moves/${sale.items[0].moveId}/undo`, { reason: "Mistake" });
  await open(page, s.owner, `/stock/${b}`); await menu(page, "See sale", "Options for this move");
  await expect(sheet(page).getByText("Alpha part")).toBeVisible(); await expect(sheet(page).getByText("Total").locator("xpath=..")).toContainText("J$3,000"); await look(page, "sale"); await menu(page, "Undo sale"); await sheet(page).getByLabel("Why").fill("Customer left"); await sBtn(page, "Undo sale").click(); await toast(page, "Sale undone"); expect([s.count(a), s.count(b), s.count(c)]).toEqual([4, 4, 4]);
  await s.sell([[a, 2]]); await page.goto(`/stock/${a}`); await menu(page, "Customer return"); await sheet(page).getByRole("combobox", { name: "From sale" }).selectOption({ index: 1 }); await sBtn(page, "Wrong part").click(); await sBtn(page, "Record return").click(); await expect(sheet(page)).toHaveCount(0);
  await page.goto("/moves"); await expect(page.getByText(/Alpha part/).first()).toBeVisible(); await expect(page.getByText("1 returned").first()).toBeVisible();
});

test("move to another shop, archive and restore (done 12, 49)", async ({ page }) => {
  const s = await store(); const two = await s.addShop("Mobay shop"); const id = await s.item({ name: "Fan belt", count: 3, shelfSpot: "Shelf B" }); await open(page, s.owner, `/stock/${id}`);
  await menu(page, "Archive item"); await expect(sheet(page).getByText("3 still in stock")).toBeVisible(); await expect(sBtn(page, "Archive item")).toBeDisabled(); await look(page, "archive"); await sBtn(page, "Cancel").click();
  await menu(page, "Move to another shop"); await expect(sheet(page).getByLabel("To", { exact: true })).toHaveValue(two); await look(page, "transfer"); for (let i = 0; i < 2; i++) await sheet(page).getByRole("button", { name: /: more$/ }).first().click(); await sBtn(page, "Move stock").click(); await toast(page, "Moved 3 to Mobay shop"); expect(s.count(id)).toBe(0);
  expect(sql(`select on_hand || ':' || coalesce(shelf_spot, '-') from partners.stock_item where location_id = ${lit(two)}`)).toBe("3:-");
  await menu(page, "Archive item"); await sBtn(page, "Archive item").click(); await toast(page, "Archived"); await btn(page, "Restore").first().click(); await toast(page, /restored|Back/i);
  await page.goto("/stock"); await page.getByLabel(/^Shop: /).first().click(); await page.getByRole("menuitem", { name: "Mobay shop" }).click(); await expect(page.getByText("Fan belt")).toBeVisible();
});

test("edit a part: a used SKU is refused, a cleared price asks (done 47)", async ({ page }) => {
  const s = await store(); await s.item({ name: "One", sku: "SKU-1" }); const id = await s.item({ name: "Two", sku: "SKU-2" }); await open(page, s.owner, `/stock/${id}/edit`); await look(page, "edit");
  await page.getByLabel("SKU", { exact: true }).fill("SKU-1"); await btn(page, "Save").click(); await expect(page.getByRole("alert").first()).toBeVisible(); await look(page, "edit-error");
  await page.getByLabel("SKU", { exact: true }).fill("SKU-3"); await page.getByLabel("Cost", { exact: true }).fill("500"); await btn(page, "Save").click(); await toast(page, "Saved"); await expect(page.getByText("J$500")).toBeVisible();
});

test("counter staff see only what they can do, and no cost (done 13, 47)", async ({ page }) => {
  const s = await store(); const id = await s.item({ name: "Oil filter", cost: 7319.42 }); const staff = await s.join("Kerry Staff", "staff"); const answers: string[] = []; page.on("response", async (r) => { if (r.url().includes("/partners/")) answers.push(await r.text().catch(() => "")); });
  await open(page, staff, `/stock/${id}`); await expect(btn(page, "Sell").first()).toBeVisible(); await look(page, "item-staff"); await expect(page.getByText("Cost")).toHaveCount(0); await btn(page, "More actions").first().click();
  for (const n of ["Correct the count", "Move to another shop", "Edit", "Archive item"]) await expect(page.getByRole("menuitem", { name: n })).toHaveCount(0); await page.keyboard.press("Escape");
  for (const p of ["/staff", "/uploads", "/uploads/new", "/stock/new", `/stock/${id}/edit`]) { await page.goto(p); await expect(page.getByText(/This page is for/)).toBeVisible(); } await look(page, "no-access");
  await page.goto("/"); await expect(page.getByLabel("Stock at a glance")).toBeVisible(); expect(answers.join("")).not.toMatch(/7319|"cost"/);
});

test("offline: the banner shows, saves are off, what's loaded stays (done 38)", async ({ page, context }) => {
  const s = await store(); const id = await s.item({ name: "Oil filter" }); await open(page, s.owner, "/stock"); await page.getByText("Oil filter").click(); await expect(page.getByText("Fits these cars")).toBeVisible(); await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("partners-kept:")))).toBe(true);
  await context.setOffline(true); await expect(page.getByText(/You're offline/).first()).toBeVisible(); await expect(btn(page, "Receive").first()).toBeDisabled(); await expect(isPhone(page) ? btn(page, "Sell").last() : btn(page, "Sell").first()).toBeEnabled(); /* from the list this device keeps */ await expect(page.getByText("Oil filter").first()).toBeVisible(); await look(page, "offline"); await page.goBack(); await expect(page.getByText("Oil filter").first()).toBeVisible(); await page.goForward();
  await context.setOffline(false); await expect(btn(page, "Receive").first()).toBeEnabled(); expect(s.count(id)).toBe(4);
});

test("a save that never gets an answer is not saved twice (done 7)", async ({ page }) => {
  const s = await store(); const id = await s.item({ name: "Oil filter" }); await open(page, s.owner, `/stock/${id}`); await btn(page, "Sell").first().click(); let first = true;
  await page.route("**/sales", async (r) => { if (first && r.request().method() === "POST") { first = false; await r.fetch(); await r.abort(); } else await r.continue(); });
  await sBtn(page, "Record sale").click(); await toast(page, /Saved on this/); await page.reload(); await toast(page, "1 sale sent"); expect(s.count(id)).toBe(3);
});

test("someone else's sale shows here without a reload of the app", async ({ page }) => {
  const s = await store(); const id = await s.item({ name: "Oil filter" }); await open(page, s.owner, `/stock/${id}`); const staff = await s.join("Kerry Staff", "staff"); const other = await as(page, staff, `/stock/${id}`); await btn(other, "Sell").first().click(); await sBtn(other, "Record sale").click(); await toast(other, "3 left");
  await page.goto("/moves"); await expect(page.getByText("Kerry Staff").first()).toBeVisible(); await other.context().close();
});
