import { expect, test, type Page, type Route } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expectGoodLook } from "./fleetMaintenanceCheckHelpers";
import { searchBox } from "./fleetPhoneFrame";
import { TESTCOPY_DB_CONTAINER } from "./testcopySlot";

/**
 * Tag page scenarios (Stitch: docs/stitch/tag-detail-fleet-{web,phone}-prompt.txt) on the local test copy.
 * Most checks answer the tag read with prepared data so every chip and state shows; one check uses the real
 * test database end to end (fake tolls on tag DEMO101 for a moment, put back afterwards).
 */

const TAG_PATH = "/toll-management/tag-inventory";
const ORG = "a7e50000-0000-4000-8000-000000000001";
const DB = TESTCOPY_DB_CONTAINER;
const RPC = "**/rest/v1/rpc/toll_v2_tag_activity*";
const SHEET = '[data-slot="sheet-content"]:visible, [data-slot="dialog-content"]:visible, [role="dialog"]:visible';

function sql(query: string): string {
  return execFileSync("docker", ["exec", "-i", DB, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-At"], {
    input: query,
    encoding: "utf8",
    timeout: 60_000,
  }).trim();
}

const toll = (id: string, at: string, amount: number, whoPays: string, extra: Record<string, unknown> = {}) => ({
  id, occurredAt: at, weekKey: "2026-12-14", amountMinor: amount, plazaName: "Portmore West", lane: "R10",
  vehicleId: "tc_car_01", plate: "4101TC", driverName: "Rohan Bailey", source: "ttag_portal", whoPays, platform: null, ...extra,
});

const SAMPLE = {
  tagKey: "DEMO101",
  from: "2026-12-14",
  to: "2026-12-20",
  totals: { tollsMinor: 229000, tollsCount: 5, rebatesMinor: 46800, rebatesCount: 2, topupsMinor: 500000, topupsCount: 1 },
  tolls: [
    toll("t1", "2026-12-18T17:41:00Z", 39000, "driver"),
    toll("t2", "2026-12-18T13:12:00Z", 28000, "platform", { platform: "uber", plazaName: "Spanish Town", lane: "E03" }),
    toll("t3", "2026-12-16T00:47:00Z", 39000, "fleet"),
    toll("t4", "2026-12-15T11:30:00Z", 39000, "open", { driverName: "Latoya Morgan" }),
    toll("t5", "2026-12-14T11:28:00Z", 84000, "split", { plazaName: "Vineyards", lane: "E06" }),
  ],
  rebates: [
    { id: "r1", rebatedAt: "2026-12-18T17:56:00Z", weekKey: "2026-12-14", amountMinor: 7800, plazaName: "Portmore West", source: "ttag_portal" },
    { id: "r2", rebatedAt: "2026-12-16T01:45:00Z", weekKey: "2026-12-14", amountMinor: 39000, plazaName: "Portmore West", source: "ttag_portal" },
  ],
  topups: [{ id: "u1", toppedUpOn: "2026-12-14", weekKey: "2026-12-14", amountMinor: 500000, reference: "B6A0FC79F7" }],
};
const ALL_COUNT = 8;

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;
const sheet = (page: Page) => page.locator(SHEET).last();

async function answer(page: Page, body: unknown, opts: { status?: number; delayMs?: number; seen?: Array<Record<string, string>> } = {}) {
  await page.unroute(RPC).catch(() => {});
  await page.route(RPC, async (route: Route) => {
    opts.seen?.push(JSON.parse(route.request().postData() || "{}"));
    if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
    await route.fulfill({ status: opts.status ?? 200, contentType: "application/json", body: JSON.stringify(body) });
  });
}

async function openTag(page: Page, last4 = "O101") {
  await page.goto(TAG_PATH);
  await page.getByRole("button", { name: `Open tag ending ${last4}` }).first().click();
  await expect(page.locator("h1").filter({ hasText: last4 })).toBeVisible();
}

test.describe("Tag page", () => {
  test("1 opens from Tag Inventory with balance, dates and numbers", async ({ page }, info) => {
    await answer(page, SAMPLE);
    await openTag(page);
    await expect(page.getByText(isPhone(page) ? "Balance" : "T-Tag balance", { exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Last week" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("Tolls", { exact: true }).first()).toBeVisible();
    await expect(page.getByText(isPhone(page) ? "After rebates" : "Toll cost after rebates", { exact: true })).toBeVisible();
    await expect(page.getByText("−J$2,290").first()).toBeVisible();
    await expect(page.getByText("J$1,822").first()).toBeVisible();
    await expectGoodLook(page, info, "tag page");
    // Phone: the other numbers and the tag's own facts are under About.
    if (isPhone(page)) await page.getByRole("tab", { name: "About" }).click();
    for (const label of ["Rebates", "Top-ups"]) await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
    await expect(page.getByText("+J$468").first()).toBeVisible();
    if (isPhone(page)) {
      await expect(page.getByText("T-Tag balance", { exact: true })).toBeVisible();
      await expectGoodLook(page, info, "tag about");
      await page.getByRole("tab", { name: "Car history" }).click();
      await expectGoodLook(page, info, "tag cars");
    } else await expect(page.getByText("Car history")).toBeVisible();
  });

  test("2 shows every kind of row and plain who-pays words", async ({ page }) => {
    await answer(page, SAMPLE);
    await openTag(page);
    for (const words of ["Driver pays", "Uber pays back", "Fleet pays", "Not checked yet", "Split", "Done"]) {
      await expect(page.getByText(words, { exact: true }).first()).toBeVisible();
    }
    await expect(page.getByText("full toll back")).toBeVisible();
    await expect(page.getByText(`${ALL_COUNT} of ${ALL_COUNT}`)).toBeVisible();
    await expect(page.getByText("Fri 18 Dec").first()).toBeVisible();
  });

  test("3 a toll opens its details with the rebate for it", async ({ page }, info) => {
    await answer(page, SAMPLE);
    await openTag(page);
    await page.getByRole("button", { name: /Portmore West.*Lane R10/ }).filter({ hasText: "−J$390" }).nth(1).click();
    const s = sheet(page);
    await expect(s.getByText("Toll", { exact: true })).toBeVisible();
    for (const label of ["Plaza", "Lane", "Car", "Driver", "Who pays", "Came from"]) await expect(s.getByText(label, { exact: true })).toBeVisible();
    await expect(s.getByText("Rebate for this toll")).toBeVisible();
    await expect(s.getByText("Pulled from T-Tag")).toBeVisible();
    await expectGoodLook(page, info, "toll details");
    await page.keyboard.press("Escape");
    await expect(page.locator(SHEET)).toHaveCount(0);
  });

  test("4 a top-up and a rebate open their own details", async ({ page }) => {
    await answer(page, SAMPLE);
    await openTag(page);
    await page.getByRole("button", { name: /^Top-up T-Tag ref/ }).click();
    await expect(sheet(page).getByText("B6A0FC79F7")).toBeVisible();
    await expect(sheet(page).getByText("+J$5,000")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /full toll back/ }).click();
    await expect(sheet(page).getByText("Toll it came from")).toBeVisible();
    await expect(sheet(page).getByText("The fleet")).toBeVisible();
  });

  test("5 open in week reconciliation goes to that week", async ({ page }) => {
    await answer(page, SAMPLE);
    await openTag(page);
    await page.getByRole("button", { name: /^Top-up T-Tag ref/ }).click();
    await sheet(page).getByRole("button", { name: "Open in week reconciliation" }).click();
    await expect(page).toHaveURL(/week-reconciliation|reconciliation/);
  });

  test("6 filters by kind and who pays, and clears", async ({ page }, info) => {
    await answer(page, SAMPLE);
    await openTag(page);
    if (isPhone(page)) {
      await page.getByRole("button", { name: "Filter transactions" }).click();
      await sheet(page).getByRole("button", { name: /^Rebates 2/ }).click();
      await expectGoodLook(page, info, "filter sheet");
      await sheet(page).getByRole("button", { name: "Show 2 transactions" }).click();
    } else {
      await page.getByRole("button", { name: /^Rebates 2/ }).click();
    }
    await expect(page.getByText("2 of 8")).toBeVisible();
    await expect(page.getByText("Not checked yet")).toHaveCount(0);
    if (isPhone(page)) {
      await page.getByRole("button", { name: "Filter transactions" }).click();
      await sheet(page).getByRole("button", { name: "Clear" }).click();
      await sheet(page).getByRole("button", { name: /^Driver pays 1/ }).click();
      await sheet(page).getByRole("button", { name: "Show 1 transaction" }).click();
      await expect(page.getByText("1 of 8")).toBeVisible();
    } else {
      await page.getByRole("button", { name: /^All$/ }).click();
      await expect(page.getByText("8 of 8")).toBeVisible();
    }
  });

  test("7 search narrows the list and no match offers Clear filters", async ({ page }) => {
    await answer(page, SAMPLE);
    await openTag(page);
    const box = await searchBox(page, "Search plaza or driver");
    await box.fill("latoya");
    await expect(page.getByText("1 of 8")).toBeVisible();
    await box.fill("nowhere at all");
    await expect(page.getByText("No transactions match.")).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page.getByText("8 of 8")).toBeVisible();
  });

  test("8 date tabs ask for the right days", async ({ page }) => {
    const seen: Array<Record<string, string>> = [];
    await answer(page, SAMPLE, { seen });
    await openTag(page);
    await page.getByRole("tab", { name: "This week" }).click();
    await page.getByRole("tab", { name: "This month" }).click();
    await expect.poll(() => seen.length).toBeGreaterThanOrEqual(3);
    const ranges = seen.map((s) => `${s.p_from}..${s.p_to}`);
    expect(new Set(ranges).size).toBe(3);
    expect(seen.at(-1)?.p_from.endsWith("-01")).toBe(true);
    for (const s of seen) expect(s.p_tag).toBe("DEMO101");
  });

  test("9 pick dates refuses a bad range and shows a good one", async ({ page }) => {
    const seen: Array<Record<string, string>> = [];
    await answer(page, SAMPLE, { seen });
    await openTag(page);
    await page.getByRole("tab", { name: "Pick dates" }).click();
    const s = sheet(page);
    await s.getByLabel("From").fill("2026-12-10");
    await s.getByLabel("To").fill("2026-12-01");
    await expect(s.getByRole("alert")).toContainText("before");
    await expect(s.getByRole("button", { name: "Show these dates" })).toBeDisabled();
    await s.getByLabel("From").fill("2026-11-01");
    await s.getByLabel("To").fill("2026-11-30");
    await s.getByRole("button", { name: "Show these dates" }).click();
    await expect(page.getByText("Sun 1 – Mon 30 Nov 2026")).toBeVisible();
    await expect.poll(() => seen.some((x) => x.p_from === "2026-11-01" && x.p_to === "2026-11-30")).toBe(true);
  });

  test("10 empty dates say so plainly", async ({ page }) => {
    await answer(page, { ...SAMPLE, totals: { tollsMinor: 0, tollsCount: 0, rebatesMinor: 0, rebatesCount: 0, topupsMinor: 0, topupsCount: 0 }, tolls: [], rebates: [], topups: [] });
    await openTag(page);
    await expect(page.getByText("Nothing on this tag in these dates.")).toBeVisible();
    await expect(page.getByText("J$0").first()).toBeVisible();
  });

  test("11 a failed load offers Try again and recovers", async ({ page }) => {
    await answer(page, { message: "boom" }, { status: 500 });
    await openTag(page);
    await expect(page.getByText("Couldn't load this tag's transactions.")).toBeVisible({ timeout: 30_000 });
    await answer(page, SAMPLE);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("8 of 8")).toBeVisible();
  });

  test("12 no toll access shows a clear message and no Try again", async ({ page }) => {
    await answer(page, { code: "P0001", message: "FORBIDDEN", details: null, hint: null }, { status: 400 });
    await openTag(page);
    await expect(page.getByText("You don't have access to toll data for this company.")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  });

  test("13 shows a loading shape while it waits", async ({ page }) => {
    await answer(page, SAMPLE, { delayMs: 2500 });
    await openTag(page);
    await expect(page.getByLabel("Loading transactions")).toBeVisible();
    await expect(page.getByText("8 of 8")).toBeVisible();
  });

  test("14 export downloads the shown transactions", async ({ page }) => {
    await answer(page, SAMPLE);
    await openTag(page);
    if (isPhone(page)) await page.getByRole("button", { name: "Filter transactions" }).click();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      (isPhone(page) ? sheet(page) : page).getByRole("button", { name: "Export CSV" }).click(),
    ]);
    const text = readFileSync(await download.path(), "utf8");
    expect(download.suggestedFilename()).toMatch(/^tag-O101-.*\.csv$/);
    expect(text.split("\n")).toHaveLength(ALL_COUNT + 1);
    expect(text).toContain('"Uber pays back"');
  });

  test("15 tag actions: unassign, edit, retire open their dialogs; back returns", async ({ page }, info) => {
    await answer(page, SAMPLE);
    await openTag(page);
    if (isPhone(page)) {
      await page.getByRole("button", { name: "More tag actions" }).click();
      for (const a of ["Pull from T-Tag", "Edit tag", "Retire tag"]) await expect(sheet(page).getByText(a, { exact: true })).toBeVisible();
      await expect(sheet(page).getByText(/^(Unassign|Assign to a car)$/)).toBeVisible();
      await expectGoodLook(page, info, "tag menu");
      await sheet(page).getByText("Retire tag", { exact: true }).click();
    } else {
      const unassign = page.getByRole("button", { name: "Unassign", exact: true });
      if (await unassign.count()) {
        await unassign.click();
        await expect(page.getByText("Unassign this tag?")).toBeVisible();
        await page.getByRole("button", { name: "Keep it" }).click();
      } else {
        await page.getByRole("button", { name: "Assign to a car" }).click();
        await expect(page.locator(SHEET).first()).toBeVisible();
        await page.keyboard.press("Escape");
      }
      await page.getByRole("button", { name: "Edit tag" }).click();
      await expect(page.locator(SHEET).first()).toBeVisible();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Retire tag" }).click();
    }
    await expect(page.getByText("Retire this tag?")).toBeVisible();
    await page.getByRole("button", { name: "Keep it" }).click();
    await page.getByRole("button", { name: isPhone(page) ? "Back" : "Back to Tag Inventory", exact: true }).click();
    await expect(page.getByRole("button", { name: "Open tag ending O101" }).first()).toBeVisible();
  });

  test("16 real test database: last week's tolls, top-up and rebate add up", async ({ page }, info) => {
    test.skip(info.project.name === "phone", "one end-to-end run is enough");
    const acct = sql(`select id from toll.tag_accounts where organization_id='${ORG}' and account_ref='DEMO101'`);
    const ids = sql(`select string_agg(id::text, ',') from toll.charges where organization_id='${ORG}' and vehicle_id='tc_car_01' and week_key='2026-12-14' and source='tag_statement'`).split(",").filter(Boolean);
    expect(ids.length).toBeGreaterThan(0);
    const before = sql(`select string_agg(id::text || '=' || source_ref, E'\\n') from toll.charges where id in (${ids.map((i) => `'${i}'`).join(",")})`);
    try {
      sql(`update toll.charges set source_ref = 'tag:DEMO101|Portmore West|R10|' || to_char(occurred_at,'YYYY-MM-DD"T"HH24:MI') || '|' || amount_minor || '#e2e' where id in (${ids.map((i) => `'${i}'`).join(",")});
           insert into toll.tag_topups (organization_id, tag_account_id, amount_minor, topped_up_on, week_key, source_ref) values ('${ORG}', '${acct}', 300000, '2026-12-15', '2026-12-14', 'E2ETOPUP1');
           insert into toll.tag_rebates (organization_id, tag_account_id, amount_minor, rebated_at, week_key, plaza_name, source, source_ref) values ('${ORG}', '${acct}', 3900, '2026-12-16T15:00:00Z', '2026-12-14', 'Portmore West', 'ttag_portal', 'e2e-rebate-1');`);
      const want = JSON.parse(sql(`select toll_system.tag_activity('${ORG}', 'DEMO101', '2026-12-14', '2026-12-20')::text`)) as typeof SAMPLE;
      expect(want.totals.tollsCount).toBeGreaterThan(0);
      expect(want.totals.topupsMinor).toBe(300000);
      await openTag(page);
      await page.getByRole("tab", { name: "Last week" }).click();
      const all = want.totals.tollsCount + want.totals.rebatesCount + want.totals.topupsCount;
      await expect(page.getByText(`${all} of ${all}`)).toBeVisible();
      await expect(page.getByText(`−J$${(want.totals.tollsMinor / 100).toLocaleString("en-US")}`).first()).toBeVisible();
      await expect(page.getByText("+J$3,000").first()).toBeVisible();
      await expect(page.getByText("E2ETOPUP1").first()).toBeVisible();
    } finally {
      for (const line of before.split("\n").filter(Boolean)) {
        const [id, ...ref] = line.split("=");
        sql(`update toll.charges set source_ref = '${ref.join("=").replace(/'/g, "''")}' where id = '${id}'`);
      }
      sql(`delete from toll.tag_topups where organization_id='${ORG}' and source_ref='E2ETOPUP1'; delete from toll.tag_rebates where organization_id='${ORG}' and source_ref='e2e-rebate-1';`);
    }
  });

  test("17 the read refuses a range over 93 days", async () => {
    test.skip(test.info().project.name === "phone", "database check runs once");
    expect(() => sql(`select toll_system.tag_activity('${ORG}', 'DEMO101', '2026-01-01', '2026-12-01')`)).toThrow(/BAD_REQUEST/);
    const out = JSON.parse(sql(`select toll_system.tag_activity('${ORG}', 'NOPE', '2026-12-01', '2026-12-07')::text`));
    expect(out.totals.tollsCount).toBe(0);
  });
});
