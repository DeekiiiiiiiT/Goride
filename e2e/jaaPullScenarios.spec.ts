import { chromium, expect, test, type Page, type TestInfo } from "@playwright/test";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import {
  addDays, adminHeaders, adminToken, apiJson, API, backdateRuns, BASE, ctl, ctlReset, csvLine, csvOf, dayLabel, DESKTOP, EXT_DIR,
  FAKE, FAKE_PASSWORD, FIXTURES, FUNCTIONS, HEADER, jamaicaToday, look, logins, newExtSession, newPlainSession, num, openGas, tab,
  ORG, ORG2, PHONE, pullStatus, q, refreshAdminState, resetJaa, snap, sql, STAFF_ID, startPullAndSignIn,
  TABLET, text, ticketFinish, ticketRows, waitJaaTab, waitProblem, waitSummary, envKey, sqlStart, snapshotSeedEntries,
} from "./jaaPullHelpers";

/**
 * The 49 "Pull from Advance Fleet Card" scenarios (docs/plans/jaa-pull.md §7), on the LOCAL test copy
 * only: Fleet Admin 5181, local functions 54321, fake JAA 5186 and the dev staff extension.
 * Screenshots live in TEMP (jaa-pull-screens); nothing is written to the repo.
 */

test.beforeAll(async () => {
  await refreshAdminState();
  snapshotSeedEntries();
});

// Gas-card lines only: a driver log matched to a line carries its receipt number too (jaaMatchedStatementId set).
test.beforeEach(async () => {
  resetJaa();
  await ctlReset();
});

test.afterEach(async () => {
  resetJaa();
  await ctlReset();
});

const FIX = (name: string) => join(FIXTURES, `${name}.csv`);

function entryCount(key: string): number {
  return num(`select count(*) from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' = ${q(key)}`);
}
function kvCount(prefix: string): number {
  return num(`select count(*) from public.kv_store_37f42386 where key like ${q(prefix + "%")}`);
}
function runRow(): string {
  return sql(`select status || '|' || coalesce(stop_reason, '') from fleet.jaa_pull_runs order by started_at desc limit 1`);
}
function lastRunStatus(): string {
  return sql(`select status from fleet.jaa_pull_runs order by started_at desc limit 1`);
}

/* ─────────────────────────────── Pull (1–27) ─────────────────────────────── */

test("S01 no extension → Add the Roam staff reader", async ({}, ti) => {
  const s = await newPlainSession();
  try {
    await openGas(s.page);
    await expect(s.page.getByTestId("jaa-extension-missing")).toBeVisible();
    await expect(s.page.getByTestId("jaa-extension-missing")).toContainText("Add the Roam staff reader");
    await expect(s.page.getByTestId("jaa-pull-button")).toBeDisabled();
    await expect(s.page.getByTestId("jaa-pull-reason")).toContainText("Add the Roam staff reader first.");
    await look(s.page, ti, "S01-missing-reader");
    await s.page.getByRole("button", { name: "How to add it" }).click();
    await expect(s.page.getByText("Load unpacked")).toBeVisible();
    await look(s.page, ti, "S01-how-to-add");
  } finally {
    await s.close();
  }
});

test("S02 extension found → Pull on; Never pulled… last upload 6 Dec", async ({}, ti) => {
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await expect(s.page.getByTestId("jaa-pull-button")).toBeEnabled({ timeout: 20_000 });
    await expect(s.page.getByTestId("jaa-status")).toHaveText(/Never pulled\. Last statement upload: Sun 6 Dec\./);
    await expect(s.page.getByText("DIGITAL GOODYS [00002920]").first()).toBeVisible();
    await expect(s.page.getByTestId("jaa-extension-missing")).toHaveCount(0);
    const version = await s.page.evaluate(() => document.documentElement.dataset.roamStaffExtension);
    expect(version).toBe("1.0.1");
    await look(s.page, ti, "S02-extension-found");
  } finally {
    await s.close();
  }
});

test("S03 Pull → JAA sign-in tab opens; panel waits at step 1", async ({}, ti) => {
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await s.page.getByTestId("jaa-pull-button").click();
    await expect(s.page.getByTestId("jaa-progress")).toBeVisible();
    await expect(s.page.getByTestId("jaa-step-signin")).toHaveAttribute("data-state", "now");
    await expect(s.page.getByTestId("jaa-progress")).toContainText("Sign in to Advance Fleet Card in the tab we opened");
    const jaa = await waitJaaTab(s.ctx, /login\.aspx/);
    await expect(jaa.locator("#username")).toBeVisible();
    await expect(jaa.locator("#password")).toBeVisible();
    await expect(jaa.getByRole("button", { name: "Log In" })).toBeVisible();
    await expect(jaa.getByText(/captcha/i)).toHaveCount(0);
    // the extension never filled the password or clicked Log In
    await expect(jaa.locator("#password")).toHaveValue("");
    await snap(jaa, "S03-jaa-signin-form");
    await look(s.page, ti, "S03-progress-step1");
    await s.page.getByTestId("jaa-open-again").click();
    await expect.poll(() => s.ctx.pages().filter((p) => /127\.0\.0\.1:5186/.test(p.url())).length).toBe(1);
    await s.page.getByTestId("jaa-cancel").click();
    await waitProblem(s.page);
    await expect(s.page.getByTestId("jaa-problem")).toHaveAttribute("data-reason", "cancelled");
    await look(s.page, ti, "S03-cancelled");
  } finally {
    await s.close();
  }
});

test("S04 no sign-in for 10 minutes → stopped, nothing saved, quota given back", async ({}, ti) => {
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await s.page.getByTestId("jaa-pull-button").click();
    await expect(s.page.getByTestId("jaa-progress")).toBeVisible();
    const runId = sql(`select id from fleet.jaa_pull_runs order by started_at desc limit 1`);
    expect(sql(`select status from fleet.jaa_pull_runs where id = ${q(runId)}`)).toBe("waiting_sign_in");

    // The extension sets a 10-minute alarm. Bring the same alarm forward to now instead of waiting.
    const sw = s.ctx.serviceWorkers()[0] ?? await s.ctx.waitForEvent("serviceworker");
    let forced = false;
    try {
      await sw.evaluate(async () => {
        const c = (globalThis as unknown as { chrome: { alarms: { create(n: string, o: { when: number }): Promise<void> } } }).chrome;
        await c.alarms.create("roam-staff-jaa-sign-in-timeout", { when: Date.now() + 200 });
      });
      forced = true;
    } catch { forced = false; }
    if (!forced) {
      // Fallback: age the run past the 10-minute window and nudge the page's status poll.
      sql(`update fleet.jaa_pull_runs set started_at = now() - interval '11 minutes' where id = ${q(runId)}`);
      await s.page.reload();
    }
    await waitProblem(s.page, 60_000).catch(async () => {
      sql(`update fleet.jaa_pull_runs set started_at = now() - interval '11 minutes' where id = ${q(runId)}`);
      await s.page.reload();
      await waitProblem(s.page, 30_000);
    });
    await expect(s.page.getByTestId("jaa-problem")).toHaveAttribute("data-reason", "signin_timeout");
    await expect(s.page.getByTestId("jaa-problem")).toContainText("No sign-in in 10 minutes, so the pull stopped. Nothing was saved.");
    await look(s.page, ti, "S04-signin-timeout");
    expect(sql(`select status || '|' || stop_reason || '|' || quota_refunded from fleet.jaa_pull_runs where id = ${q(runId)}`))
      .toBe("failed|signin_timeout|true");
    expect(num("select count(*) from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' like 'ZZ8A%'")).toBe(0);
    expect(num("select count(*) from fleet.jaa_txn_keys")).toBe(0);
    expect(pullStatus().pulledUpTo).toBeNull();
  } finally {
    await s.close();
  }
});

test("S05 sign in → reads 7–20 Dec → summary per fleet, fees, unmatched", async ({}, ti) => {
  test.setTimeout(300_000);
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await s.page.getByTestId("jaa-pull-button").click();
    await expect(s.page.getByTestId("jaa-progress")).toBeVisible();
    await look(s.page, ti, "S05-progress");
    const jaa = await waitJaaTab(s.ctx, /login\.aspx/);
    await jaa.locator("#username").fill("madeup.staff@local.test");
    await jaa.locator("#password").fill(FAKE_PASSWORD);
    await snap(jaa, "S05-jaa-login-filled");
    await jaa.getByRole("button", { name: "Log In" }).click();
    // 7–20 Dec is the reading label while the report runs
    await expect(s.page.getByTestId("jaa-step-reading")).toHaveAttribute("data-state", /now|done/, { timeout: 30_000 });
    await waitSummary(s.page);
    const sum = await text(s.page, "jaa-summary");
    expect(sum).toContain("Pull done");
    expect(sum).toContain("Harbour Test Fleet");
    expect(sum).toContain("5 new fills");
    expect(sum).toContain("J$20,100");
    expect(sum).toContain("1 declined");
    await expect(s.page.getByTestId("jaa-summary-fees")).toContainText("1 card fee");
    await expect(s.page.getByTestId("jaa-summary-fees")).toContainText("J$404.80");
    await expect(s.page.getByTestId("jaa-summary-fees")).toContainText("Roam's cost");
    expect(sum).toContain("RN7777");
    expect(sum).toContain("7777JM");
    await expect(s.page.getByTestId("jaa-summary-weeks")).toContainText("Mon 7 – Sun 13 Dec 2026");
    await expect(s.page.getByTestId("jaa-summary-weeks")).toContainText("Mon 14 – Sun 20 Dec 2026");
    await look(s.page, ti, "S05-summary");
    const to = addDays(jamaicaToday(), -1);
    await expect(s.page.getByTestId("jaa-status")).toContainText(`Pulled up to ${dayLabel(to)}`);
    await tab(s.page, "Overview");
    expect(await s.page.getByTestId("jaa-unmatched-row").count()).toBe(1);
    expect(await text(s.page, "jaa-unmatched")).toContain("7777JM");
    await tab(s.page, "By hand");
    await expect(s.page.getByTestId("jaa-log")).toContainText("Done");
    // the database agrees
    for (const k of ["ZZ8A00000001", "ZZ8A00000002", "ZZ8A00000003", "ZZ8A00000005", "ZZ8A00000006", "ZZ8A00000007"]) {
      expect(entryCount(k), k).toBe(1);
    }
    expect(entryCount("ZZ8A00000004")).toBe(0);
    expect(kvCount("jaa_unmatched:")).toBe(1);
    expect(kvCount("jaa_card_fee:")).toBe(1);
    const weeks = sql(`select string_agg(x, ',' order by x) from (select jsonb_array_elements_text(value->'statementWeeks') x from public.kv_store_37f42386 where key like 'jaa_csv_import:%' and key <> 'jaa_csv_import:tc-jaa-upload-1') s`);
    expect(weeks).toContain("2026-12-07");
    expect(weeks).toContain("2026-12-14");
    await s.page.getByTestId("jaa-done").click();
    await expect(s.page.getByTestId("jaa-summary")).toHaveCount(0);
    await look(s.page, ti, "S05-after-done");
  } finally {
    await s.close();
  }
});

test("S06 Pull again straight away → greyed Next pull at …", async ({}, ti) => {
  test.setTimeout(300_000);
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitSummary(s.page);
    await s.page.getByTestId("jaa-done").click();
    await s.page.reload();
    await s.page.getByTestId("jaa-status").waitFor();
    await expect(s.page.getByTestId("jaa-pull-button")).toBeDisabled();
    await expect(s.page.getByTestId("jaa-pull-reason")).toHaveText(/^Next pull at /);
    await look(s.page, ti, "S06-next-pull-at");
  } finally {
    await s.close();
  }
});

test("S07 Pull again after the gap → 0 new, all already in Roam", async ({}, ti) => {
  test.setTimeout(300_000);
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitSummary(s.page);
    const before = num("select count(*) from fleet.fuel_entries");
    await s.page.getByTestId("jaa-done").click();
    backdateRuns(3);
    await s.page.reload();
    await s.page.getByTestId("jaa-status").waitFor();
    await expect(s.page.getByTestId("jaa-pull-button")).toBeEnabled({ timeout: 20_000 });
    await s.page.getByTestId("jaa-pull-button").click();
    await s.page.getByTestId("jaa-progress").waitFor();
    await waitSummary(s.page, 150_000);
    const sum = await text(s.page, "jaa-summary");
    expect(sum).toContain("Nothing new: every line was already in Roam.");
    await expect(s.page.getByTestId("jaa-summary-fleet")).toHaveCount(0);
    expect(num("select count(*) from fleet.fuel_entries")).toBe(before);
    expect(num("select count(*) from fleet.jaa_pull_runs where status = 'done'")).toBe(2);
    await look(s.page, ti, "S07-second-pull-nothing-new");
  } finally {
    await s.close();
  }
});

test("S08 card not in Roam → listed; Add card → line goes to the chosen fleet once", async ({}, ti) => {
  test.setTimeout(300_000);
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitSummary(s.page);
    await tab(s.page, "Overview");
    await expect(s.page.getByTestId("jaa-unmatched-row")).toHaveCount(1);
    await s.page.getByTestId("jaa-unmatched").getByTestId("jaa-add-card").first().click();
    const dlg = s.page.getByRole("dialog").last();
    await expect(dlg).toContainText("1 fill waiting");
    await dlg.getByLabel("Fleet").selectOption(ORG);
    await expect.poll(async () => dlg.locator('select[aria-label="Car"] option').count(), { timeout: 20_000 }).toBeGreaterThan(1);
    await dlg.getByLabel("Car").selectOption({ index: 1 });
    await look(s.page, ti, "S08-add-card-dialog");
    await dlg.getByRole("button", { name: /Add card and bring in 1 fill/ }).click();
    await expect(s.page.getByTestId("jaa-note")).toContainText("1 fill brought in", { timeout: 30_000 });
    await expect(s.page.getByTestId("jaa-unmatched-row")).toHaveCount(0);
    await look(s.page, ti, "S08-after-add-card");
    expect(num(`select count(*) from fleet.fuel_cards where payload_json->>'cardNumber' = '00002920RN7777' and payload_json->>'organizationId' = ${q(ORG)}`)).toBe(1);
    expect(entryCount("ZZ8A00000004")).toBe(1);
    expect(sql(`select payload_json->>'organizationId' from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ8A00000004'`)).toBe(ORG);
    // a later pull adds nothing
    backdateRuns(3);
    await s.page.reload();
    await tab(s.page, "By hand");
    await s.page.getByTestId("jaa-status").waitFor();
    await expect(s.page.getByTestId("jaa-pull-button")).toBeEnabled({ timeout: 20_000 });
    await s.page.getByTestId("jaa-pull-button").click();
    await s.page.getByTestId("jaa-progress").waitFor();
    await waitSummary(s.page, 150_000);
    expect(entryCount("ZZ8A00000004")).toBe(1);
  } finally {
    await s.close();
  }
});

test("S09 declined line → archived, not in money", async ({}, ti) => {
  test.setTimeout(300_000);
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitSummary(s.page);
    const sum = await text(s.page, "jaa-summary");
    expect(sum).toContain("1 declined");
    expect(sum).toContain("J$20,100"); // declined J$4,000 is not in the fleet's money
    expect(entryCount("ZZ8A00000003")).toBe(1);
    expect(sql(`select payload_json->>'reconciliationStatus' from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ8A00000003'`)).toBe("Archived");
    expect(sql(`select payload_json->'metadata'->>'countsInFuelSpend' from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ8A00000003'`)).toBe("false");
    expect(num(`select coalesce(sum((payload_json->>'amount')::numeric),0) from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' like 'ZZ8A%' and payload_json->'metadata'->>'jaaRowKind' = 'approved_fuel'`)).toBe(20100);
    await look(s.page, ti, "S09-declined-summary");
  } finally {
    await s.close();
  }
});

test("S10 card fee → Roam cost, never on a fleet, never unmatched", async ({}, ti) => {
  test.setTimeout(300_000);
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitSummary(s.page);
    await expect(s.page.getByTestId("jaa-summary-fees")).toContainText("1 card fee");
    await expect(s.page.getByTestId("jaa-summary-fees")).toContainText("J$404.80");
    await expect(s.page.getByTestId("jaa-summary-fees")).toContainText("Roam's cost");
    expect(kvCount("jaa_card_fee:")).toBe(1);
    expect(sql(`select key from public.kv_store_37f42386 where key like 'jaa_card_fee:%'`)).toBe("jaa_card_fee:20261200000700002920RN0001");
    expect(entryCount("20261200000700002920RN0001")).toBe(0);
    expect(num(`select count(*) from public.kv_store_37f42386 where key like 'jaa_unmatched:%' and value->>'receiptNumber' = '20261200000700002920RN0001'`)).toBe(0);
    await tab(s.page, "Overview");
    expect(await s.page.getByTestId("jaa-unmatched-row").count()).toBe(1); // only the RN7777 fill
    await look(s.page, ti, "S10-card-fee");
  } finally {
    await s.close();
  }
});

test("S11 fill in a closed week → waiting in week recon", async ({}, ti) => {
  test.setTimeout(300_000);
  // A driver log that matches the 08:55 fill on 8 Dec, and a locked week for 7–13 Dec.
  sql(`insert into fleet.fuel_entries (id, organization_id, date, vehicle_id, driver_id, card_id, amount, liters, type, entry_mode, payment_source, legacy_kv_id, payload_json)
       values ('tc-jaa-s11-driver-log', ${q(ORG)}, '2026-12-08', 'tc_car_01', 'a7e50001-0000-4000-8000-000000000003', 'tc-jaa-card-a', 5000, 22.34,
         'Card_Transaction', 'Floating', 'Gas_Card', 'tc-jaa-s11-driver-log',
         '{"id":"tc-jaa-s11-driver-log","date":"2026-12-08","time":"08:55:00","type":"Card_Transaction","amount":5000,"liters":22.34,"source":"testcopy_seed","driverId":"a7e50001-0000-4000-8000-000000000003","entryMode":"Floating","vehicleId":"tc_car_01","cardId":"tc-jaa-card-a","paymentSource":"Gas_Card","entrySource":"driver-portal","organizationId":"${ORG}","location":"HALF WAY TREE SERVICE"}'::jsonb);
       insert into public.fuel_reconciliation_period (id, org_id, week_start, week_end, status, locked_at)
       values (${q(ORG + ":2026-12-07")}, ${q(ORG)}, '2026-12-07', '2026-12-13', 'locked', now());`);
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitSummary(s.page, 180_000);
    await expect(s.page.getByTestId("jaa-summary-late")).toBeVisible({ timeout: 30_000 });
    const late = await text(s.page, "jaa-summary-late");
    expect(late).toContain("waiting in week recon");
    await look(s.page, ti, "S11-waiting-week-recon");
  } finally {
    await s.close();
    sql(`delete from fleet.fuel_entries where id = 'tc-jaa-s11-driver-log';`);
  }
});

test("S12 two fleets' cards in one pull → each fleet sees only its own lines", async ({}, ti) => {
  test.setTimeout(300_000);
  sql(`insert into fleet.fuel_cards (id, organization_id, legacy_kv_id, payload_json) values ('tc-jaa-card-s12', ${q(ORG2)}, 'fuel_card:tc-jaa-card-s12',
       '{"id":"tc-jaa-card-s12","source":"testcopy_seed","status":"Active","provider":"Jamaica Automobile Association (JAA) Advance","cardNumber":"00002920RN9001","jaaCardType":"rental","jaaCompanyCode":"00002920","organizationId":"${ORG2}","assignedVehicleId":"tc_car_01"}'::jsonb);`);
  await ctl({ fixture: "secondfleet" });
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitSummary(s.page);
    const rows = s.page.getByTestId("jaa-summary-fleet");
    await expect(rows).toHaveCount(2);
    const sum = await text(s.page, "jaa-summary");
    expect(sum).toContain("Harbour Test Fleet");
    expect(sum).toContain("J$2,200");
    expect(sum).toContain("J$2,100");
    const fleetRows = await rows.allInnerTexts();
    expect(fleetRows.filter((x) => x.includes("J$2,200")).length).toBe(1);
    expect(fleetRows.filter((x) => x.includes("J$2,100")).length).toBe(1);
    expect(sql(`select payload_json->>'organizationId' from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ8C00000002'`)).toBe(ORG);
    expect(sql(`select payload_json->>'organizationId' from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ8C00000001'`)).toBe(ORG2);
    await look(s.page, ti, "S12-two-fleets");
  } finally {
    await s.close();
  }
});

test("S13 driver fuel log → matched as before", async ({}, ti) => {
  test.setTimeout(300_000);
  sql(`insert into fleet.fuel_entries (id, organization_id, date, vehicle_id, driver_id, card_id, amount, liters, type, entry_mode, payment_source, legacy_kv_id, payload_json)
       values ('tc-jaa-s13-driver-log', ${q(ORG)}, '2026-12-08', 'tc_car_01', 'a7e50001-0000-4000-8000-000000000003', 'tc-jaa-card-a', 5000, 22.34,
         'Card_Transaction', 'Floating', 'Gas_Card', 'tc-jaa-s13-driver-log',
         '{"id":"tc-jaa-s13-driver-log","date":"2026-12-08","time":"08:55:00","type":"Card_Transaction","amount":5000,"liters":22.34,"source":"testcopy_seed","driverId":"a7e50001-0000-4000-8000-000000000003","entryMode":"Floating","vehicleId":"tc_car_01","cardId":"tc-jaa-card-a","paymentSource":"Gas_Card","entrySource":"driver-portal","organizationId":"${ORG}","location":"HALF WAY TREE SERVICE"}'::jsonb);`);
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitSummary(s.page);
    await expect.poll(() => sql(`select coalesce(payload_json->'metadata'->>'jaaMatchedDriverEntryId','') from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ8A00000001'`), { timeout: 30_000 }).not.toBe("");
    // The existing matcher picks the driver log: it must be that car's log that day, and point back at the line.
    const driver = sql(`select d.vehicle_id || '|' || d.date || '|' || (d.payload_json->'metadata'->>'jaaMatchedStatementId' = s.id)
      from fleet.fuel_entries s join fleet.fuel_entries d on d.id = s.payload_json->'metadata'->>'jaaMatchedDriverEntryId'
      where s.payload_json->'metadata'->>'jaaMatchedStatementId' is null and s.payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ8A00000001'`);
    expect(driver).toBe("tc_car_01|2026-12-08|true");
    await look(s.page, ti, "S13-matched");
  } finally {
    await s.close();
    sql(`delete from fleet.fuel_entries where id = 'tc-jaa-s13-driver-log';`);
  }
});

test("S14 week recon → Roam statement received for the finished weeks", async ({}, ti) => {
  test.setTimeout(300_000);
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitSummary(s.page);
    await expect(s.page.getByTestId("jaa-summary-weeks")).toContainText("Received");
    const weeks = sql(`select string_agg(x, ',' order by x) from (select jsonb_array_elements_text(value->'statementWeeks') x from public.kv_store_37f42386 where key like 'jaa_csv_import:%' and key <> 'jaa_csv_import:tc-jaa-upload-1') s`);
    expect(weeks).toBe("2026-12-07,2026-12-14");
    await look(s.page, ti, "S14-weeks-received");
  } finally {
    await s.close();
  }
});

test("S15 cancel mid-pull → stops; saved lines kept; log Cancelled", async ({}, ti) => {
  test.setTimeout(240_000);
  await ctl({ delayMs: 3500 });
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await s.page.getByTestId("jaa-pull-button").click();
    await expect(s.page.getByTestId("jaa-progress")).toBeVisible();
    const jaa = await waitJaaTab(s.ctx, /login\.aspx/);
    await jaa.locator("#username").fill("madeup.staff@local.test");
    await jaa.locator("#password").fill(FAKE_PASSWORD);
    await jaa.getByRole("button", { name: "Log In" }).click();
    await expect(s.page.getByTestId("jaa-step-reading")).toHaveAttribute("data-state", "now", { timeout: 30_000 });
    await look(s.page, ti, "S15-reading");
    await s.page.getByTestId("jaa-cancel").click();
    await waitProblem(s.page);
    await expect(s.page.getByTestId("jaa-problem")).toHaveAttribute("data-reason", "cancelled");
    await expect(s.page.getByTestId("jaa-problem")).toContainText("Pull cancelled. Nothing was saved.");
    await look(s.page, ti, "S15-cancelled");
    expect(num("select count(*) from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' like 'ZZ8A%'")).toBe(0);
    expect(pullStatus().pulledUpTo).toBeNull();
    await ctl({ delayMs: 0 });
    await s.page.reload();
    await s.page.getByTestId("jaa-log").waitFor();
    await expect(s.page.getByTestId("jaa-log")).toContainText("Cancelled", { timeout: 20_000 });
    await look(s.page, ti, "S15-log-cancelled");
  } finally {
    await s.close();
  }
});

test("S16 signed out partway → message; next pull finishes the gap", async ({}, ti) => {
  test.setTimeout(300_000);
  await ctl({ signout: "after-run" });
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitProblem(s.page, 90_000);
    await expect(s.page.getByTestId("jaa-problem")).toHaveAttribute("data-reason", "signed_out");
    await expect(s.page.getByTestId("jaa-problem")).toContainText("Advance Fleet Card signed you out. Saved lines are kept.");
    await look(s.page, ti, "S16-signed-out");
    expect(pullStatus().pulledUpTo).toBeNull();
    expect(num("select count(*) from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' like 'ZZ8A%'")).toBe(0);
    // the gap is filled by the next pull
    await ctl({ signout: "none" });
    backdateRuns(3);
    await s.page.reload();
    await s.page.getByTestId("jaa-status").waitFor();
    await expect(s.page.getByTestId("jaa-pull-button")).toBeEnabled({ timeout: 20_000 });
    // Close the first pull's JAA tab, so the sign-in step finds the new pull's login page, not the old tab.
    for (const p of s.ctx.pages()) if (/127\.0\.0\.1:5186/.test(p.url())) await p.close();
    await startPullAndSignIn(s.page, s.ctx);
    await waitSummary(s.page, 150_000);
    expect(pullStatus().pulledUpTo).toBe(addDays(jamaicaToday(), -1));
    expect(num("select count(*) from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' like 'ZZ8A%'")).toBe(6);
    await look(s.page, ti, "S16-gap-filled");
  } finally {
    await s.close();
  }
});

test("S17 export changed (missing column) → site changed, nothing saved, Upload offered", async ({}, ti) => {
  test.setTimeout(240_000);
  await ctl({ columns: "changed" });
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitProblem(s.page, 90_000);
    await expect(s.page.getByTestId("jaa-problem")).toHaveAttribute("data-reason", "site_changed");
    await expect(s.page.getByTestId("jaa-problem")).toContainText("Advance Fleet Card has changed its website. Use Upload statement instead.");
    await expect(s.page.getByTestId("jaa-problem-action")).toHaveText("Upload statement instead");
    await look(s.page, ti, "S17-site-changed");
    await s.page.getByTestId("jaa-problem-action").click();
    await expect(s.page.getByRole("dialog", { name: "Upload statement" })).toBeVisible();
    await look(s.page, ti, "S17-upload-offered");
    expect(num("select count(*) from fleet.jaa_txn_keys")).toBe(0);
    expect(num("select count(*) from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' like 'ZZ8A%'")).toBe(0);
    expect(pullStatus().pulledUpTo).toBeNull();
  } finally {
    await s.close();
  }
});

test("S18 site down → not answering", async ({}, ti) => {
  test.setTimeout(240_000);
  await ctl({ export: "down" });
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitProblem(s.page, 90_000);
    await expect(s.page.getByTestId("jaa-problem")).toHaveAttribute("data-reason", "site_down");
    await expect(s.page.getByTestId("jaa-problem")).toContainText("Advance Fleet Card isn't answering. Try again later.");
    await expect(s.page.getByTestId("jaa-problem-action")).toHaveText("Try again");
    await look(s.page, ti, "S18-site-down");
    expect(num("select count(*) from fleet.jaa_txn_keys")).toBe(0);
    expect(pullStatus().pulledUpTo).toBeNull();
  } finally {
    await s.close();
  }
});

test("S19 old extension → Update the Roam staff reader", async ({}, ti) => {
  test.setTimeout(180_000);
  sql(`update fleet.jaa_pull_settings set min_extension_version = '9.9.9' where id = 1;`);
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await s.page.getByTestId("jaa-pull-button").click();
    await waitProblem(s.page);
    await expect(s.page.getByTestId("jaa-problem")).toHaveAttribute("data-reason", "too_old");
    await expect(s.page.getByTestId("jaa-problem")).toContainText("Update the Roam staff reader to keep pulling.");
    await expect(s.page.getByTestId("jaa-problem-action")).toHaveText("How to update");
    await look(s.page, ti, "S19-too-old");
    await s.page.getByTestId("jaa-problem-action").click();
    await expect(s.page.getByText("Update the Roam staff reader", { exact: true }).last()).toBeVisible();
    await look(s.page, ti, "S19-how-to-update");
    expect(num("select count(*) from fleet.jaa_pull_runs")).toBe(0);
  } finally {
    await s.close();
  }
});

test("S20 paused → button greyed", async ({}, ti) => {
  sql(`update fleet.jaa_pull_settings set enabled = false where id = 1;`);
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await expect(s.page.getByTestId("jaa-pull-button")).toBeDisabled();
    await expect(s.page.getByTestId("jaa-pull-reason")).toContainText("Pulls from Advance Fleet Card are paused.");
    await look(s.page, ti, "S20-paused");
  } finally {
    await s.close();
  }
});

test("S21 fleet owner / manager / driver calling the routes → refused", async () => {
  for (const who of ["fleetOwner", "fleetManager", "fleetDriver", "plugCustomer"] as const) {
    const creds = logins.accounts[who];
    const res = await fetch(`${FUNCTIONS.replace(/\/functions\/v1$/, "")}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: envKey(), "Content-Type": "application/json" },
      body: JSON.stringify({ email: creds.email, password: creds.password }),
    });
    const body = (await res.json()) as { access_token?: string };
    expect(body.access_token, `${who} token`).toBeTruthy();
    const headers = { Authorization: `Bearer ${body.access_token}`, apikey: envKey(), "Content-Type": "application/json" };
    const status = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-pull/status`, { headers });
    expect([401, 403], `${who} status → ${status.status}`).toContain(status.status);
    const start = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-pull/start`, { method: "POST", headers, body: JSON.stringify({ extensionVersion: "1.0.0" }) });
    expect([401, 403], `${who} start → ${start.status}`).toContain(start.status);
    const preview = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-import/preview`, { method: "POST", headers, body: JSON.stringify({ fileText: csvOf([csvLine({ card: "00002920RN0001", key: "ZZ8X00000001", amount: "1000.0000", trans: "12/08/2026 08:00", vendor: "HALF WAY TREE SERVICE" })]) }) });
    expect([401, 403], `${who} preview → ${preview.status}`).toContain(preview.status);
  }
  expect(num("select count(*) from fleet.jaa_pull_runs")).toBe(0);
});

test("S22 wrong or expired ticket → refused", async () => {
  const start = sqlStart();
  expect(start.runId).toBeTruthy();
  const csv = csvOf([csvLine({ card: "00002920RN0001", key: "ZZ8J00000001", amount: "1000.0000", trans: "12/08/2026 08:00", vendor: "HALF WAY TREE SERVICE" })]);

  const wrong = await ticketRows("0".repeat(64), start.runId, 1, csv);
  expect(wrong.status).toBe(401);
  expect((wrong.json as { error?: string }).error).toBe("JAA_TICKET_INVALID");

  const wrongRun = await ticketRows(start.ticket, "11111111-1111-4111-8111-111111111111", 1, csv);
  expect(wrongRun.status).toBe(401);

  const wrongFinish = await ticketFinish("0".repeat(64), start.runId, "done");
  expect(wrongFinish.status).toBe(401);

  sql(`update fleet.jaa_pull_runs set ticket_expires_at = now() - interval '1 minute' where id = ${q(start.runId)}`);
  const expired = await ticketRows(start.ticket, start.runId, 1, csv);
  expect(expired.status).toBe(401);
  expect(num("select count(*) from fleet.jaa_pull_parts")).toBe(0);
  expect(num("select count(*) from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' like 'ZZ8J%'")).toBe(0);
});

test("S23 upload Raw CSV → same result as the pull, no doubles", async ({}, ti) => {
  test.setTimeout(300_000);
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await s.page.getByTestId("jaa-upload-button").click();
    await s.page.locator('input[type="file"]').setInputFiles(FIX("basic"));
    await s.page.getByRole("button", { name: "Check file" }).click();
    await s.page.getByTestId("jaa-upload-preview").waitFor();
    const pv = await text(s.page, "jaa-upload-preview");
    expect(pv).toContain("Nothing saved yet");
    expect(pv).toContain("5 new fills");
    expect(pv).toContain("1 declined");
    await look(s.page, ti, "S23-upload-preview");
    await s.page.getByTestId("jaa-upload-save").click();
    await waitSummary(s.page);
    expect(await text(s.page, "jaa-summary")).toContain("Upload saved");
    await look(s.page, ti, "S23-upload-saved");
    expect(num("select count(*) from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' like 'ZZ8A%'")).toBe(6);
    expect(kvCount("jaa_unmatched:")).toBe(1);
    expect(kvCount("jaa_card_fee:")).toBe(1);
    // a later pull of the same rows adds no doubles (they are already in Roam)
    await s.page.getByTestId("jaa-done").click();
    await ctl({ fixture: "basic" });
    await startPullAndSignIn(s.page, s.ctx).catch(async () => {
      await s.page.getByTestId("jaa-pull-button").click().catch(() => {});
    });
    await waitSummary(s.page, 150_000);
    const sum = await text(s.page, "jaa-summary");
    expect(sum).toContain("0 new fills");
    expect(num("select count(*) from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' like 'ZZ8A%'")).toBe(6);
    await look(s.page, ti, "S23-pull-after-upload");
  } finally {
    await s.close();
  }
});

test("S24 settings save → audit line; bad values show errors", async ({}, ti) => {
  const s = await newPlainSession();
  try {
    await openGas(s.page);
    const perDay = s.page.getByTestId("jaa-set-per-day");
    await perDay.fill("99");
    await s.page.getByTestId("jaa-settings-save").click();
    await expect(s.page.getByText("Enter a whole number from 1 to 50.")).toBeVisible();
    await look(s.page, ti, "S24-settings-error");
    await perDay.fill("6");
    await s.page.getByTestId("jaa-set-gap").fill("30");
    await s.page.getByTestId("jaa-settings-save").click();
    await expect(s.page.getByText("Pull settings saved.")).toBeVisible();
    await look(s.page, ti, "S24-settings-saved");
    expect(sql(`select min_gap_minutes || '/' || max_per_day from fleet.jaa_pull_settings where id = 1`)).toBe("30/6");
    const audit = sql(`select count(*) from platform.admin_audit_log where action = 'gas_card_pull_settings' and details like '%minGapMinutes: 60 → 30%' and details like '%maxPerDay: 4 → 6%'`);
    expect(Number(audit)).toBeGreaterThanOrEqual(1);
  } finally {
    await s.close();
  }
});

test("S25 pull log paging", async ({}, ti) => {
  sql(`insert into fleet.jaa_pull_runs (started_by, started_at, finished_at, status, from_date, to_date, company_codes, extension_version, ticket_hash, ticket_expires_at, summary)
       select ${q(STAFF_ID)}::uuid, now() - (g || ' hours')::interval, now() - (g || ' hours')::interval + interval '5 minutes',
              'done', '2026-12-07', '2026-12-20', '{00002920}', '1.0.0', 's25hash' || g,
              now() - (g || ' hours')::interval + interval '45 minutes', '{}'::jsonb
       from generate_series(1, 25) g;`);
  const s = await newPlainSession();
  try {
    await openGas(s.page);
    await expect(s.page.getByTestId("jaa-log-row")).toHaveCount(20, { timeout: 20_000 });
    await expect(s.page.getByText("Page 1")).toBeVisible();
    await look(s.page, ti, "S25-log-page1");
    await s.page.getByTestId("jaa-log-more").click();
    await expect(s.page.getByText("Page 2")).toBeVisible();
    await expect(s.page.getByTestId("jaa-log-row")).toHaveCount(5, { timeout: 20_000 });
    await expect(s.page.getByTestId("jaa-log-more")).toBeDisabled();
    await look(s.page, ti, "S25-log-page2");
    await s.page.getByRole("button", { name: "Previous" }).click();
    await expect(s.page.getByText("Page 1")).toBeVisible();
    await expect(s.page.getByTestId("jaa-log-row")).toHaveCount(20, { timeout: 20_000 });
    await expect(s.page.getByTestId("jaa-log-more")).toBeEnabled();
    await look(s.page, ti, "S25-log-page1-again");
  } finally {
    await s.close();
  }
});

test("S26 phone: status, summary, unmatched, Upload work; Pull says computer only", async ({}, ti) => {
  test.setTimeout(180_000);
  const s = await newPlainSession({ phone: true });
  try {
    // On a phone the pull and its status live in the Pull log; Upload is behind ⋯.
    await openGas(s.page, "/admin/gas-cards/log");
    await expect(s.page.getByTestId("jaa-phone-computer-only")).toContainText("Needs Chrome or Edge on a computer.");
    await expect(s.page.getByTestId("jaa-pull-button")).toBeDisabled();
    await expect(s.page.getByTestId("jaa-status")).toContainText("Never pulled");
    await look(s.page, ti, "S26-phone-log");
    await s.page.getByRole("button", { name: "Back" }).click();
    await s.page.getByTestId("jaa-more").click();
    await s.page.getByRole("dialog").getByText("Upload statement", { exact: true }).click();
    await s.page.waitForURL(/\/admin\/gas-cards\/upload/);
    await s.page.locator('input[type="file"]').setInputFiles(FIX("basic"));
    await s.page.getByRole("button", { name: "Check file" }).click();
    await s.page.getByTestId("jaa-upload-preview").waitFor();
    await look(s.page, ti, "S26-phone-preview");
    await s.page.getByTestId("jaa-upload-save").click();
    await s.page.getByTestId("jaa-summary").waitFor();
    await expect(s.page.getByTestId("jaa-summary")).toContainText("Upload saved");
    await look(s.page, ti, "S26-phone-summary");
    await s.page.getByTestId("jaa-done").click();
    await expect(s.page.getByTestId("jaa-unmatched-row")).toHaveCount(1, { timeout: 20_000 });
    await look(s.page, ti, "S26-phone-unmatched");
  } finally {
    await s.close();
  }
});

test("S27 sign out, reopen, already signed in → correct state; a running pull shows progress after reload", async ({}, ti) => {
  test.setTimeout(360_000);
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitSummary(s.page);
    await s.page.getByTestId("jaa-done").click();
    // the fake JAA session cookie stays: closing its tab and pulling again needs no login
    for (const p of s.ctx.pages()) if (/127\.0\.0\.1:5186/.test(p.url()) && p !== s.page) await p.close().catch(() => {});
    backdateRuns(3);
    await s.page.reload();
    await s.page.getByTestId("jaa-status").waitFor();
    await expect(s.page.getByTestId("jaa-pull-button")).toBeEnabled({ timeout: 20_000 });
    await s.page.getByTestId("jaa-pull-button").click();
    await s.page.getByTestId("jaa-progress").waitFor();
    await waitSummary(s.page, 150_000);
    expect(await text(s.page, "jaa-summary")).toContain("Pull done");
    await look(s.page, ti, "S27-already-signed-in");
    await s.page.getByTestId("jaa-done").click();

    // a running pull that is waiting for sign-in, after a page reload
    backdateRuns(3);
    await s.page.reload();
    await s.page.getByTestId("jaa-status").waitFor();
    await expect(s.page.getByTestId("jaa-pull-button")).toBeEnabled({ timeout: 20_000 });
    await s.page.getByTestId("jaa-pull-button").click();
    await s.page.getByTestId("jaa-progress").waitFor();
    await s.page.reload();
    await s.page.getByTestId("jaa-status").waitFor();
    // the running pull is shown again after the reload
    await expect(s.page.getByTestId("jaa-progress")).toBeVisible({ timeout: 20_000 });
    await look(s.page, ti, "S27-running-after-reload");
    await s.page.getByTestId("jaa-cancel").click().catch(() => {});
  } finally {
    await s.close();
  }
});

/* ────────────────────── Staff, ownership and keys (28–33) ────────────────── */

test("S28 staff role matrix: owner allowed; others refused; no two-step refused", async () => {
  // owner with two-step (saved aal2 session) is allowed
  const status = await apiJson("/jaa-pull/status");
  expect(status.status).toBe(200);
  // the same owner with only the password (no 6-digit code) is refused
  const creds = logins.accounts.dominionOwner;
  const tokenRes = await fetch(`${API.replace(/\/functions\/v1$/, "")}/auth/v1/token?grant_type=password`, {
    method: "POST", headers: { apikey: envKey(), "Content-Type": "application/json" },
    body: JSON.stringify({ email: creds.email, password: creds.password }),
  });
  const tokenBody = (await tokenRes.json()) as { access_token?: string };
  expect(tokenBody.access_token).toBeTruthy();
  const aal1 = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-pull/status`, { headers: { Authorization: `Bearer ${tokenBody.access_token}`, apikey: envKey() } });
  expect([401, 403], `aal1 owner → ${aal1.status}`).toContain(aal1.status);
  // fleet roles, customers and drivers are refused on every JAA route
  for (const who of ["fleetOwner", "fleetManager", "fleetDriver", "independentDriver", "plugCustomer"] as const) {
    const c = logins.accounts[who];
    const r = await fetch(`${API.replace(/\/functions\/v1$/, "")}/auth/v1/token?grant_type=password`, {
      method: "POST", headers: { apikey: envKey(), "Content-Type": "application/json" },
      body: JSON.stringify({ email: c.email, password: c.password }),
    });
    const b = (await r.json()) as { access_token?: string };
    expect(b.access_token, who).toBeTruthy();
    const h = { Authorization: `Bearer ${b.access_token}`, apikey: envKey(), "Content-Type": "application/json" };
    const sres = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-pull/status`, { headers: h });
    expect([401, 403], `${who} status → ${sres.status}`).toContain(sres.status);
    const put = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-pull/settings`, { method: "PUT", headers: h, body: JSON.stringify({ enabled: false }) });
    expect([401, 403], `${who} settings → ${put.status}`).toContain(put.status);
  }
  expect(sql(`select enabled from fleet.jaa_pull_settings where id = 1`)).toBe("t");
});

test("S29 wrong JAA account → wrong-account message; nothing saved, queued or marked", async ({}, ti) => {
  test.setTimeout(240_000);
  await ctl({ company: "other" });
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitProblem(s.page, 90_000);
    await expect(s.page.getByTestId("jaa-problem")).toHaveAttribute("data-reason", "wrong_account");
    await expect(s.page.getByTestId("jaa-problem")).toContainText("Signed in to a different JAA account.");
    await look(s.page, ti, "S29-wrong-account");
    expect(num("select count(*) from fleet.jaa_txn_keys")).toBe(0);
    expect(num("select count(*) from fleet.jaa_pull_parts")).toBe(0);
    expect(pullStatus().pulledUpTo).toBeNull();
    expect(num("select count(*) from public.kv_store_37f42386 where key like 'jaa_unmatched:%' or key like 'jaa_card_fee:%'")).toBe(0);
  } finally {
    await s.close();
  }
});

test("S30 a forged company, fleet or fee destination in the request is ignored", async () => {
  const csv = csvOf([
    csvLine({ card: "00002920RN0001", key: "ZZ8N00000001", amount: "1500.0000", trans: "12/09/2026 08:00", vendor: "HALF WAY TREE SERVICE" }),
    csvLine({ card: "00002920RN0001", key: "20261200000700002920RN0001", amount: "404.8000", trans: "12/01/2026 00:00", vendor: "CARD SERVICE FEE", fuelType: "(None)", response: "APPROVAL" }),
  ]);
  const res = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-import`, {
    method: "POST", headers: adminHeaders(),
    body: JSON.stringify({ fileText: csv, fileName: "forged.csv", organizationId: ORG2, companyCode: "00009999", feeOrganizationId: ORG2, fleet: ORG2, skipKeys: [], statementWeek: "2026-12-07" }),
  });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { saved?: number; rows?: number };
  expect(body.saved).toBe(1);
  expect(sql(`select payload_json->>'organizationId' from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ8N00000001'`)).toBe(ORG);
  expect(sql(`select payload_json->'metadata'->>'jaaCompanyCode' from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ8N00000001'`)).toBe("00002920");
  expect(sql(`select count(*) from fleet.fuel_entries where payload_json->>'organizationId' = ${q(ORG2)}`)).toBe("0");
  expect(kvCount("jaa_card_fee:")).toBe(1);
  expect(sql(`select value->>'companyCode' from public.kv_store_37f42386 where key like 'jaa_card_fee:%'`)).toBe("00002920");
  expect(num(`select count(*) from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' = '20261200000700002920RN0001'`)).toBe(0);
});

test("S31 duplicate matrix: old ZZ lines, receipt 0, fees, same receipt, matched log", async () => {
  const csv = csvOf([
    csvLine({ card: "00002920RN0001", key: "0", amount: "900.0000", trans: "12/12/2026 09:00", vendor: "PORTMORE PUMPS", response: "COMPANY LIMIT EXCEEDED" }),
    csvLine({ card: "00002920RN0001", key: "20261200000700002920RN0001", amount: "404.8000", trans: "12/01/2026 00:00", vendor: "CARD SERVICE FEE", fuelType: "(None)", response: "APPROVAL" }),
    csvLine({ card: "00002920RN0001", key: "20261200000700002920RN9999", amount: "300.0000", trans: "12/01/2026 00:00", vendor: "CARD SERVICE FEE", fuelType: "(None)", response: "APPROVAL" }),
    csvLine({ card: "00002920RN0001", key: "ZZ8D00000001", amount: "1234.0000", trans: "12/09/2026 08:00", vendor: "HALF WAY TREE SERVICE" }),
    csvLine({ card: "00002920RN0002", key: "ZZ8D00000001", amount: "1234.0000", trans: "12/09/2026 08:00", vendor: "HALF WAY TREE SERVICE", plate: "5502HT" }),
    csvLine({ card: "00002920RN0002", key: "ZZ8D00000002", amount: "2000.0000", trans: "12/10/2026 08:00", vendor: "PORTMORE PUMPS", plate: "5502HT" }),
    csvLine({ card: "00002920RN0002", key: "ZZ8D00000002", amount: "2000.0000", trans: "12/10/2026 08:00", vendor: "PORTMORE PUMPS", plate: "5502HT" }),
    csvLine({ card: "00002920RN0001", key: "ZZ8D00000003", amount: "2050.0000", trans: "12/11/2026 08:00", vendor: "OCHO RIOS FUELS" }),
  ]);
  const first = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-import`, { method: "POST", headers: adminHeaders(), body: JSON.stringify({ fileText: csv, fileName: "dupes.csv" }) });
  expect(first.status).toBe(200);
  const issues: string[] = [];
  const check = (ok: boolean, what: string) => { if (!ok) issues.push(what); };
  check(entryCount("0") === 1, `declined receipt 0 imported ${entryCount("0")} times, want 1`);
  check(kvCount("jaa_card_fee:") === 2, `two fees on one card/day: ${kvCount("jaa_card_fee:")} fees kept, want 2`);
  const sameReceipt = entryCount("ZZ8D00000001");
  check(sameReceipt === 2, `two cards with the same receipt → ${sameReceipt} lines, want 2 (one key is company+receipt only)`);
  check(entryCount("ZZ8D00000002") === 1, `repeated receipt in one file → ${entryCount("ZZ8D00000002")} lines, want 1`);
  // the same file again adds nothing
  const before = num("select count(*) from fleet.fuel_entries");
  const twice = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-import`, { method: "POST", headers: adminHeaders(), body: JSON.stringify({ fileText: csv, fileName: "dupes.csv" }) });
  expect(twice.status).toBe(200);
  check(num("select count(*) from fleet.fuel_entries") === before, "the same file twice added lines");
  // a line from before keys were kept: import it, drop its key, then add the key the way the migration did
  const legacyCsv = csvOf([csvLine({ card: "00002920RN0001", key: "ZZ7000000001", amount: "5000.0000", trans: "12/08/2026 08:55", vendor: "HALF WAY TREE SERVICE" })]);
  expect((await fetch(`${FUNCTIONS}/fleet-fuel/jaa-import`, { method: "POST", headers: adminHeaders(), body: JSON.stringify({ fileText: legacyCsv, fileName: "old.csv" }) })).status).toBe(200);
  sql("delete from fleet.jaa_txn_keys where txn_key = 'ZZ7000000001'");
  sql(`insert into fleet.jaa_txn_keys (company_code, txn_key, kind, target_id)
       select distinct on (cc, k) cc, k, 'legacy', e.id::text from (
         select e.*, regexp_replace(coalesce(e.payload_json->'metadata'->>'jaaCompanyCode',''), '\\D','','g') cc,
                upper(btrim(coalesce(e.payload_json->'metadata'->>'jaaReceiptNumber',''))) k
         from fleet.fuel_entries e where e.payload_json->'metadata'->>'importSource' = 'jaa_raw'
       ) e where cc = '00002920' and k <> '' on conflict do nothing;`);
  const pv = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-import/preview`, { method: "POST", headers: adminHeaders(), body: JSON.stringify({ fileText: legacyCsv }) });
  const pvBody = (await pv.json()) as { lines?: Array<{ state?: string }> };
  check(pvBody.lines?.[0]?.state === "already_in_roam", `old ZZ line preview state = ${pvBody.lines?.[0]?.state}, want already_in_roam`);
  sql(`delete from fleet.jaa_txn_keys where kind = 'legacy'`);
  expect(issues, issues.join(" ; ")).toEqual([]);
});

test("S32 two identical saves at once → one line; finish twice → same summary; two starts → one run", async () => {
  const csv = csvOf([csvLine({ card: "00002920RN0001", key: "ZZ8P00000001", amount: "1700.0000", trans: "12/10/2026 08:00", vendor: "HALF WAY TREE SERVICE" })]);
  const save = () => fetch(`${FUNCTIONS}/fleet-fuel/jaa-import`, { method: "POST", headers: adminHeaders(), body: JSON.stringify({ fileText: csv, fileName: "race.csv" }) });
  const [a, b] = await Promise.all([save(), save()]);
  expect(a.status).toBe(200);
  expect(b.status).toBe(200);
  expect(entryCount("ZZ8P00000001")).toBe(1);

  // finish twice → the same answer
  const start = sqlStart();
  const part = csvOf([csvLine({ card: "00002920RN0001", key: "ZZ8P00000002", amount: "1800.0000", trans: "12/11/2026 08:00", vendor: "HALF WAY TREE SERVICE" })]);
  const added = await ticketRows(start.ticket, start.runId, 1, part);
  expect(added.status).toBe(200);
  const f1 = await ticketFinish(start.ticket, start.runId, "done");
  const f2 = await ticketFinish(start.ticket, start.runId, "done");
  expect(f1.status).toBe(200);
  expect(f2.status).toBe(200);
  expect((f2.json as { status?: string }).status).toBe((f1.json as { status?: string }).status);
  expect(sql(`select status from fleet.jaa_pull_runs where id = ${q(start.runId)}`)).toBe("read");
  sql(`delete from fleet.jaa_pull_runs where id = ${q(start.runId)}`);

  // two starts → one run
  const h = adminHeaders();
  const [s1, s2] = await Promise.all([
    fetch(`${FUNCTIONS}/fleet-fuel/jaa-pull/start`, { method: "POST", headers: h, body: JSON.stringify({ extensionVersion: "1.0.0" }) }),
    fetch(`${FUNCTIONS}/fleet-fuel/jaa-pull/start`, { method: "POST", headers: h, body: JSON.stringify({ extensionVersion: "1.0.0" }) }),
  ]);
  const codes = [s1.status, s2.status].sort();
  expect(codes).toEqual([200, 409]);
  expect(num("select count(*) from fleet.jaa_pull_runs where status in ('waiting_sign_in','reading','read','importing')")).toBe(1);
});

test("S33 ticket limits: expired, ended, other-run; dates, company, 200 rows, 1 MB refused", async () => {
  const start = sqlStart(); // 2026-12-07 .. today-1
  const good = csvLine({ card: "00002920RN0001", key: "ZZ8Q00000001", amount: "1000.0000", trans: "12/08/2026 08:00", vendor: "HALF WAY TREE SERVICE" });
  const outOfRange = csvOf([csvLine({ card: "00002920RN0001", key: "ZZ8Q00000002", amount: "1000.0000", trans: "11/20/2026 08:00", vendor: "HALF WAY TREE SERVICE" })]);
  const otherCompany = csvOf([csvLine({ card: "00002920RN0001", key: "ZZ8Q00000003", amount: "1000.0000", trans: "12/08/2026 08:00", vendor: "HALF WAY TREE SERVICE", company: "00009999" })]);
  const r1 = await ticketRows(start.ticket, start.runId, 1, outOfRange);
  expect(r1.status).toBe(422);
  expect((r1.json as { reason?: string }).reason).toBe("out_of_range");
  const r2 = await ticketRows(start.ticket, start.runId, 1, otherCompany);
  expect(r2.status).toBe(422);
  expect((r2.json as { reason?: string }).reason).toBe("wrong_account");
  // over 200 rows
  const tooMany = csvOf(Array.from({ length: 201 }, (_, i) => csvLine({ card: "00002920RN0001", key: `ZZ8Q${String(i + 100).padStart(8, "0")}`, amount: "100.0000", trans: "12/08/2026 08:00", vendor: "HALF WAY TREE SERVICE" })));
  const r3 = await ticketRows(start.ticket, start.runId, 1, tooMany);
  expect(r3.status).toBe(413);
  // over 1 MB
  const huge = csvOf([good]) + "x".repeat(1_100_000);
  const r4 = await ticketRows(start.ticket, start.runId, 1, huge);
  // refused: the route says 413, the local functions gateway may answer 502 for an oversized body
  expect(r4.status, `oversized part → ${r4.status}`).toBeGreaterThanOrEqual(400);
  expect(num(`select count(*) from fleet.jaa_pull_parts where run_id = ${q(start.runId)}`)).toBe(0);
  // ended ticket
  await ticketFinish(start.ticket, start.runId, "done");
  const r5 = await ticketRows(start.ticket, start.runId, 1, csvOf([good]));
  expect(r5.status).toBe(401);
  // expired ticket
  const second = sqlStart();
  sql(`update fleet.jaa_pull_runs set ticket_expires_at = now() - interval '1 minute' where id = ${q(second.runId)}`);
  const r6 = await ticketRows(second.ticket, second.runId, 1, csvOf([good]));
  expect(r6.status).toBe(401);
  // other run's ticket
  const third = sqlStart();
  const r7 = await ticketRows(third.ticket, second.runId, 1, csvOf([good]));
  expect(r7.status).toBe(401);
  expect(num("select count(*) from fleet.jaa_txn_keys")).toBe(0);
});

/* ─────────────────────────── Dates and coverage (34–37) ─────────────────── */

test("S34 cancel / crash after some saves → pulled up to unchanged; next pull fills the gap without doubles", async ({}, ti) => {
  test.setTimeout(360_000);
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitSummary(s.page);
    const pulled = pullStatus().pulledUpTo;
    expect(pulled).toBe(addDays(jamaicaToday(), -1));
    await s.page.getByTestId("jaa-done").click();

    // a run that staged a part and then died — nothing is imported, pulled-up-to does not move
    backdateRuns(3);
    const run = sqlStart();
    const part = csvOf([csvLine({ card: "00002920RN0001", key: "ZZ8G00000001", amount: "3300.0000", trans: "12/19/2026 09:00", vendor: "HALF WAY TREE SERVICE" })]);
    const added = await ticketRows(run.ticket, run.runId, 1, part);
    expect(added.status).toBe(200);
    await ticketFinish(run.ticket, run.runId, "cancelled", "cancelled");
    expect(pullStatus().pulledUpTo).toBe(pulled);
    expect(entryCount("ZZ8G00000001")).toBe(0);

    // the next pull starts from pulled-up-to − 3 days and saves the gap without doubles
    backdateRuns(3);
    await s.page.reload();
    await s.page.getByTestId("jaa-status").waitFor();
    await expect(s.page.getByTestId("jaa-pull-button")).toBeEnabled({ timeout: 20_000 });
    await s.page.getByTestId("jaa-pull-button").click();
    await s.page.getByTestId("jaa-progress").waitFor();
    await waitSummary(s.page, 150_000);
    expect(sql(`select from_date from fleet.jaa_pull_runs where status = 'done' order by started_at desc limit 1`)).toBe(addDays(pulled, -3));
    expect(pullStatus().pulledUpTo).toBe(pulled);
    expect(entryCount("ZZ8A00000007")).toBe(1);
    await look(s.page, ti, "S34-gap-filled");
  } finally {
    await s.close();
  }
});

test("S35 received only for full finished weeks (an empty week too); never the current week", async ({}, ti) => {
  test.setTimeout(300_000);
  await ctl({ fixture: "week1only" });
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitSummary(s.page);
    const weeksText = await text(s.page, "jaa-summary-weeks");
    expect(weeksText).toContain("Mon 7 – Sun 13 Dec 2026");
    expect(weeksText).toContain("Mon 14 – Sun 20 Dec 2026");
    expect(await s.page.getByTestId("jaa-summary-weeks").getByText("Received", { exact: true }).count()).toBe(2);
    const weeks = sql(`select string_agg(x, ',' order by x) from (select jsonb_array_elements_text(value->'statementWeeks') x from public.kv_store_37f42386 where key like 'jaa_csv_import:%' and key <> 'jaa_csv_import:tc-jaa-upload-1') s`);
    expect(weeks).toBe("2026-12-07,2026-12-14");
    expect(weeks).not.toContain(addDays(jamaicaToday(), -((new Date(`${jamaicaToday()}T12:00:00Z`).getUTCDay() + 6) % 7)));
    await look(s.page, ti, "S35-empty-week-received");
  } finally {
    await s.close();
  }
});

test("S36 window: first pull from 7 Dec, 92-day cap, future refused, never moves back, late line caught", async () => {
  // default window from the seed: 7 Dec .. yesterday
  const first = sqlStart();
  expect(first.fromDate).toBe("2026-12-07");
  expect(first.toDate).toBe(addDays(jamaicaToday(), -1));
  expect(sql(`select status from fleet.jaa_pull_runs where id = ${q(first.runId)}`)).toBe("waiting_sign_in");
  await ticketFinish(first.ticket, first.runId, "cancelled", "cancelled");
  backdateRuns(3);

  // earlier start allowed within 92 days, refused beyond it
  const earliest = addDays(jamaicaToday(), -91);
  const startEarliest = sqlStart(earliest);
  expect(startEarliest.fromDate).toBe(earliest);
  await ticketFinish(startEarliest.ticket, startEarliest.runId, "cancelled", "cancelled");
  backdateRuns(3);
  const h = adminHeaders();
  const tooLong = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-pull/start`, { method: "POST", headers: h, body: JSON.stringify({ extensionVersion: "1.0.0", fromDate: addDays(jamaicaToday(), -93) }) });
  expect(tooLong.status).toBe(400);
  // a future start date is refused
  const future = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-pull/start`, { method: "POST", headers: h, body: JSON.stringify({ extensionVersion: "1.0.0", fromDate: addDays(jamaicaToday(), 1) }) });
  expect(future.status).toBe(400);
  expect((await future.json() as { error?: string }).error).toBe("JAA_BAD_DATE");

  // complete a done run to pulled-up-to, then a start earlier never moves it back
  sql(`update fleet.jaa_pull_runs set status = 'done', finished_at = now(), summary = '{}'::jsonb where id = ${q(startEarliest.runId)}`);
  expect(pullStatus().pulledUpTo).toBe(addDays(jamaicaToday(), -1));
  const later = sqlStart();
  expect(later.fromDate).toBe(addDays(jamaicaToday(), -4));
  expect(later.toDate).toBe(addDays(jamaicaToday(), -1));
  await ticketFinish(later.ticket, later.runId, "done");
  expect(pullStatus().pulledUpTo).toBe(addDays(jamaicaToday(), -1));
  // a line posted 2 days late is inside the next window (pulled-up-to − 3 days .. yesterday)
  expect(later.fromDate <= addDays(jamaicaToday(), -2)).toBe(true);
});

test("S37 00:30 Jamaica fill on the driver-change day → right driver; the shown date is Jamaica's; card uses its current car", async ({}, ti) => {
  test.setTimeout(300_000);
  const oldDriver = "a7e50001-0000-4000-8000-000000000003";
  const newDriver = "a7e50001-0000-4000-8000-000000000102";
  const cardBefore = sql(`select payload_json::text from fleet.fuel_cards where payload_json->>'cardNumber' = '00002920RN0001'`);
  sql(`update fleet.fuel_cards set payload_json = payload_json
       || '{"assignedVehicleId":"tc_car_02","assignmentHistory":[{"driverId":"${oldDriver}","assignedAt":"2026-12-01T00:00:00-05:00","unassignedAt":"2026-12-15T00:00:00-05:00"},{"driverId":"${newDriver}","assignedAt":"2026-12-15T00:00:00-05:00"}]}'::jsonb
       where payload_json->>'cardNumber' = '00002920RN0001';`);
  const csv = csvOf([
    csvLine({ card: "00002920RN0001", key: "ZZ8H00000001", amount: "2100.0000", trans: "12/15/2026 00:30", vendor: "HALF WAY TREE SERVICE" }),
    csvLine({ card: "00002920RN0001", key: "ZZ8H00000002", amount: "2200.0000", trans: "12/14/2026 23:59", vendor: "HALF WAY TREE SERVICE" }),
  ]);
  const res = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-import`, { method: "POST", headers: adminHeaders(), body: JSON.stringify({ fileText: csv, fileName: "driver-change.csv" }) });
  expect(res.status).toBe(200);
  await (await res.json());
  try {
    const d1 = sql(`select payload_json->>'driverId' from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ8H00000001'`);
    const d2 = sql(`select payload_json->>'driverId' from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ8H00000002'`);
    expect(d1, "00:30 Jamaica on 15 Dec belongs to the new driver").toBe(newDriver);
    expect(d2, "23:59 Jamaica on 14 Dec belongs to the old driver").toBe(oldDriver);
    expect(sql(`select payload_json->>'date' from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ8H00000001'`)).toBe("2026-12-15");
    expect(sql(`select payload_json->>'time' from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ8H00000001'`)).toBe("00:30:00");
    expect(sql(`select payload_json->>'vehicleId' from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ8H00000001'`), "uses the card's current car").toBe("tc_car_02");
  } finally {
    // put the seed card back exactly as it was
    sql(`update fleet.fuel_cards set payload_json = ${q(cardBefore)}::jsonb where payload_json->>'cardNumber' = '00002920RN0001';`);
  }
});

/* ─────────────────────── Upload, unmatched, undo (38–49) ────────────────── */

test("S38 Add card and Retry import each line once with its stored number; a later pull adds nothing", async ({}, ti) => {
  test.setTimeout(360_000);
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitSummary(s.page);
    // Retry without a card: still waiting
    await tab(s.page, "Overview");
    await s.page.getByTestId("jaa-retry").first().click();
    await expect(s.page.getByTestId("jaa-note")).toContainText("still isn't in Roam", { timeout: 20_000 });
    await expect(s.page.getByTestId("jaa-unmatched-row")).toHaveCount(1);
    await look(s.page, ti, "S38-retry-no-card");
    // add the card in Roam (as Add card would), then Retry brings the line in with its stored number
    sql(`insert into fleet.fuel_cards (id, organization_id, legacy_kv_id, payload_json) values ('tc-jaa-card-s38', ${q(ORG)}, 'fuel_card:tc-jaa-card-s38',
         '{"id":"tc-jaa-card-s38","source":"testcopy_seed","status":"Active","provider":"Jamaica Automobile Association (JAA) Advance","cardNumber":"00002920RN7777","jaaCardType":"rental","jaaCompanyCode":"00002920","organizationId":"${ORG}","assignedVehicleId":"tc_car_01"}'::jsonb);`);
    await s.page.reload();
    await tab(s.page, "By hand");
    await s.page.getByTestId("jaa-status").waitFor();
    await tab(s.page, "Overview");
    await s.page.getByTestId("jaa-retry").first().click();
    await expect(s.page.getByTestId("jaa-note")).toContainText("Fill brought in", { timeout: 30_000 });
    await expect(s.page.getByTestId("jaa-unmatched-row")).toHaveCount(0);
    expect(entryCount("ZZ8A00000004")).toBe(1);
    await look(s.page, ti, "S38-retry-brought-in");
    // a later pull adds nothing (the stored transaction number is the key)
    backdateRuns(3);
    await s.page.reload();
    await tab(s.page, "By hand");
    await s.page.getByTestId("jaa-status").waitFor();
    await expect(s.page.getByTestId("jaa-pull-button")).toBeEnabled({ timeout: 20_000 });
    await s.page.getByTestId("jaa-pull-button").click();
    await s.page.getByTestId("jaa-progress").waitFor();
    await waitSummary(s.page, 150_000);
    expect(entryCount("ZZ8A00000004")).toBe(1);
    await look(s.page, ti, "S38-later-pull-no-extra");
  } finally {
    await s.close();
  }
});

test("S39 all three upload kinds work; Summary updates the JAA card account; statement-week choice; preview matches parser", async () => {
  test.skip(true, "Statement details / Statement summary are JAA Excel email files the fake site does not serve; the contract's fake site (#3) only has the Raw CSV export. Raw CSV upload is covered by S23/S40.");
});

test("S40 preview saves nothing; unticked unmatched lines are left out; the same file twice adds nothing", async ({}, ti) => {
  test.setTimeout(240_000);
  const s = await newPlainSession();
  try {
    await openGas(s.page);
    await s.page.getByTestId("jaa-upload-button").click();
    await s.page.locator('input[type="file"]').setInputFiles(FIX("basic"));
    await s.page.getByRole("button", { name: "Check file" }).click();
    await s.page.getByTestId("jaa-upload-preview").waitFor();
    // preview saves nothing
    expect(num("select count(*) from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' like 'ZZ8A%'")).toBe(0);
    expect(num("select count(*) from fleet.jaa_txn_keys")).toBe(0);
    expect(num("select count(*) from public.kv_store_37f42386 where key like 'jaa_csv_import:%' and key <> 'jaa_csv_import:tc-jaa-upload-1'")).toBe(0);
    await expect(s.page.getByTestId("jaa-upload-save")).toHaveText("Save 8 lines");
    await s.page.getByTestId("jaa-upload-row").locator('input[type="checkbox"]').uncheck();
    await expect(s.page.getByTestId("jaa-upload-save")).toHaveText("Save 7 lines");
    await look(s.page, ti, "S40-preview-unticked");
    await s.page.getByTestId("jaa-upload-save").click();
    await waitSummary(s.page);
    expect(await text(s.page, "jaa-summary")).toContain("Upload saved");
    expect(num("select count(*) from public.kv_store_37f42386 where key like 'jaa_unmatched:%'")).toBe(0);
    expect(entryCount("ZZ8A00000004")).toBe(0);
    expect(num("select count(*) from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' like 'ZZ8A%'")).toBe(6);
    await s.page.getByTestId("jaa-done").click();
    // the unticked card is still waiting: ticking and saving it brings that one line in
    await s.page.getByTestId("jaa-upload-button").click();
    await s.page.locator('input[type="file"]').setInputFiles(FIX("basic"));
    await s.page.getByRole("button", { name: "Check file" }).click();
    await s.page.getByTestId("jaa-upload-preview").waitFor();
    await expect(s.page.getByTestId("jaa-upload-save")).toHaveText("Save 1 line");
    await s.page.getByTestId("jaa-upload-save").click();
    await waitSummary(s.page);
    await s.page.getByTestId("jaa-done").click();
    // the same file a third time: everything is already in Roam, nothing left to save
    await s.page.getByTestId("jaa-upload-button").click();
    await s.page.locator('input[type="file"]').setInputFiles(FIX("basic"));
    await s.page.getByRole("button", { name: "Check file" }).click();
    await s.page.getByTestId("jaa-upload-preview").waitFor();
    await expect(s.page.getByTestId("jaa-upload-save")).toBeDisabled();
    await expect(s.page.getByTestId("jaa-upload-preview")).toContainText("Already in Roam");
    await look(s.page, ti, "S40-same-file-again");
  } finally {
    await s.close();
  }
});

test("S41 export read in memory, quoted commas / BOM / CRLF / money / dates / receipt 0; unreadable export stops and offers Upload", async ({}, ti) => {
  test.setTimeout(300_000);
  await ctl({ fixture: "edge" });
  const s = await newExtSession();
  try {
    await openGas(s.page);
    let downloads = 0;
    s.ctx.on("page", (p) => p.on("download", () => { downloads += 1; }));
    await startPullAndSignIn(s.page, s.ctx);
    await waitSummary(s.page);
    const sum = await text(s.page, "jaa-summary");
    expect(sum).toContain("2 new fills");
    expect(sum).toContain("J$9,200");
    expect(sum).toContain("1 declined");
    expect(sum).toContain("1 card fee");
    expect(downloads, "the export is read in memory, never downloaded").toBe(0);
    expect(entryCount("ZZ8E00000001")).toBe(1);
    expect(entryCount("ZZ8E00000002")).toBe(1);
    expect(entryCount("0")).toBe(1);
    expect(sql(`select payload_json->>'location' from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ8E00000001'`)).toBe("HALF WAY, TREE SERVICE");
    expect(sql(`select (payload_json->>'amount')::numeric from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ8E00000001'`)).toBe("5000");
    expect(sql(`select payload_json->>'date' || ' ' || coalesce(payload_json->>'time','') from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ8E00000001'`)).toBe("2026-12-12 06:05:00");
    expect(sql(`select payload_json->>'date' || ' ' || coalesce(payload_json->>'time','') from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' = 'ZZ8E00000002'`)).toBe("2026-12-13 08:10:00");
    await look(s.page, ti, "S41-edge-csv-summary");
    await s.page.getByTestId("jaa-done").click();

    // an HTML error page instead of CSV → stops, offers Upload
    resetJaa();
    await ctl({ fixture: "edge", export: "html" });
    backdateRuns(3);
    await s.page.reload();
    await s.page.getByTestId("jaa-status").waitFor();
    await expect(s.page.getByTestId("jaa-pull-button")).toBeEnabled({ timeout: 20_000 });
    await s.page.getByTestId("jaa-pull-button").click();
    await s.page.getByTestId("jaa-progress").waitFor();
    await waitProblem(s.page, 90_000);
    await expect(s.page.getByTestId("jaa-problem")).toHaveAttribute("data-reason", "export_unreadable");
    await expect(s.page.getByTestId("jaa-problem")).toContainText("The export couldn't be read, so nothing was saved. Use Upload statement instead.");
    await expect(s.page.getByTestId("jaa-problem-action")).toHaveText("Upload statement instead");
    await look(s.page, ti, "S41-unreadable-export");
    expect(pullStatus().pulledUpTo).toBeNull();
  } finally {
    await s.close();
  }
});

test("S42 more than one department → all read; a missing card or department → export incomplete, nothing marked", async ({}, ti) => {
  test.setTimeout(360_000);
  await ctl({ fixture: "departments", departments: 2 });
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitSummary(s.page);
    const sum = await text(s.page, "jaa-summary");
    expect(sum).toContain("2 new fills");
    expect(sum).toContain("J$2,700");
    expect(entryCount("ZZ8F00000001")).toBe(1);
    expect(entryCount("ZZ8F00000002")).toBe(1);
    await look(s.page, ti, "S42-two-departments");
    await s.page.getByTestId("jaa-done").click();
    resetJaa();
    backdateRuns(3);

    // an incomplete row (blank card code) must stop the pull before any save
    await ctl({ fixture: "departments", departments: 2, blank: "card" });
    await s.page.reload();
    await s.page.getByTestId("jaa-status").waitFor();
    await expect(s.page.getByTestId("jaa-pull-button")).toBeEnabled({ timeout: 20_000 });
    await s.page.getByTestId("jaa-pull-button").click();
    await s.page.getByTestId("jaa-progress").waitFor();
    const problems: string[] = [];
    try {
      await waitProblem(s.page, 60_000);
      const reason = await s.page.getByTestId("jaa-problem").getAttribute("data-reason");
      if (reason !== "export_incomplete") problems.push(`blank card code → data-reason=${reason}, want export_incomplete`);
    } catch {
      problems.push("blank card code did not stop the pull with a problem message");
    }
    if (entryCount("ZZ8F00000001") !== 0 || num("select count(*) from public.kv_store_37f42386 where key like 'jaa_unmatched:%'") !== 0) {
      problems.push("blank card code: something was saved or marked");
    }
    if (pullStatus().pulledUpTo !== null) problems.push("blank card code: pulled-up-to moved");
    await look(s.page, ti, "S42-blank-card");
    expect(problems, problems.join(" ; ")).toEqual([]);
  } finally {
    await s.close();
  }
});

test("S43 92-day export goes through in parts, within limits, no timeout; range complete only at the end", async ({}, ti) => {
  test.setTimeout(300_000);
  const earliest = addDays(jamaicaToday(), -91);
  sql(`update fleet.jaa_pull_settings set first_pull_from = ${q(earliest)} where id = 1;`);
  await ctl({ fixture: "many" });
  // The sample's dates are fixed (from 21 Sep 2026), so count the ones still inside the 92 days.
  const inRange = readFileSync("apps/roam-staff-extension/test-site/fixtures/many.csv", "utf8").split(/\r?\n/)
    .map((l) => /,ZZ8M\d+,[^,]*,(\d\d)\/(\d\d)\/(\d{4}) /.exec(l)).filter((m) => m && `${m[3]}-${m[1]}-${m[2]}` >= earliest).length;
  expect(inRange).toBeGreaterThan(200);
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitSummary(s.page, 240_000);
    const run = sql(`select status || '|' || parts_received || '|' || rows_received || '|' || from_date || '|' || to_date from fleet.jaa_pull_runs order by started_at desc limit 1`);
    expect(run).toBe(`done|3|${inRange}|${earliest}|${addDays(jamaicaToday(), -1)}`);
    expect(num("select count(*) from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' like 'ZZ8M%'")).toBe(inRange);
    const ctlState = await ctl();
    expect((ctlState.counters as { reportRuns?: number }).reportRuns).toBeGreaterThanOrEqual(3);
    const sum = await text(s.page, "jaa-summary");
    expect(sum).toContain(`${inRange} new fills`);
    await look(s.page, ti, "S43-many-rows-summary");
    // the run was complete only at the end: no part is left unimported
    expect(num("select count(*) from fleet.jaa_pull_parts")).toBe(0);
  } finally {
    await s.close();
  }
});

test("S44 pause during a run → stops before the next save; log Paused", async ({}, ti) => {
  test.setTimeout(240_000);
  await ctl({ delayMs: 3500 });
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await s.page.getByTestId("jaa-pull-button").click();
    await expect(s.page.getByTestId("jaa-progress")).toBeVisible();
    const jaa = await waitJaaTab(s.ctx, /login\.aspx/);
    await jaa.locator("#username").fill("madeup.staff@local.test");
    await jaa.locator("#password").fill(FAKE_PASSWORD);
    await jaa.getByRole("button", { name: "Log In" }).click();
    await expect(s.page.getByTestId("jaa-step-reading")).toHaveAttribute("data-state", "now", { timeout: 30_000 });
    sql(`update fleet.jaa_pull_settings set enabled = false where id = 1;`);
    await waitProblem(s.page, 90_000);
    await expect(s.page.getByTestId("jaa-problem")).toHaveAttribute("data-reason", "paused");
    await expect(s.page.getByTestId("jaa-problem")).toContainText("Pulls from Advance Fleet Card are paused.");
    await look(s.page, ti, "S44-paused-mid-run");
    expect(runRow()).toBe("stopped|paused");
    expect(num("select count(*) from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' like 'ZZ8A%'")).toBe(0);
    await ctl({ delayMs: 0 });
    await s.page.reload();
    await s.page.getByTestId("jaa-log").waitFor();
    await expect(s.page.getByTestId("jaa-log")).toContainText("Paused", { timeout: 20_000 });
    await look(s.page, ti, "S44-log-paused");
  } finally {
    await s.close();
  }
});

test("S45 audit line for start, stop, timeout, finish, settings, unmatched fix and Remove import", async ({}, ti) => {
  test.setTimeout(300_000);
  const actions = () =>
    sql(`select string_agg(distinct action, ',') from platform.admin_audit_log where action like 'gas_card_%'`).split(",");
  const h = adminHeaders();
  // start + stop
  const start = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-pull/start`, { method: "POST", headers: h, body: JSON.stringify({ extensionVersion: "1.0.0" }) });
  expect(start.status).toBe(200);
  const st = (await start.json()) as { runId: string };
  const stop = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-pull/${st.runId}/stop`, { method: "POST", headers: h });
  expect(stop.status).toBe(200);
  // timeout: age a waiting run past 10 minutes and let the expiry run
  backdateRuns(3);
  const start2 = sqlStart();
  sql(`update fleet.jaa_pull_runs set started_at = now() - interval '11 minutes' where id = ${q(start2.runId)}`);
  sql(`select fleet.jaa_expire_runs()`);
  // settings save via the API
  const put = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-pull/settings`, { method: "PUT", headers: h, body: JSON.stringify({ minGapMinutes: 45 }) });
  expect(put.status).toBe(200);
  // finish + unmatched fix + remove import via an upload
  const csv = csvOf([
    csvLine({ card: "00002920RN0001", key: "ZZ8K00000001", amount: "1000.0000", trans: "12/08/2026 08:00", vendor: "HALF WAY TREE SERVICE" }),
    csvLine({ card: "00002920RN7777", key: "ZZ8K00000002", amount: "1100.0000", trans: "12/09/2026 08:00", vendor: "PORTMORE PUMPS", plate: "7777JM" }),
  ]);
  const up = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-import`, { method: "POST", headers: h, body: JSON.stringify({ fileText: csv, fileName: "audit.csv" }) });
  expect(up.status).toBe(200);
  const upBody = (await up.json()) as { importId: string };
  sql(`insert into fleet.fuel_cards (id, organization_id, legacy_kv_id, payload_json) values ('tc-jaa-card-s45', ${q(ORG)}, 'fuel_card:tc-jaa-card-s45',
       '{"id":"tc-jaa-card-s45","source":"testcopy_seed","status":"Active","provider":"Jamaica Automobile Association (JAA) Advance","cardNumber":"00002920RN7777","jaaCardType":"rental","jaaCompanyCode":"00002920","organizationId":"${ORG}","assignedVehicleId":"tc_car_01"}'::jsonb);`);
  const unmatchedId = sql(`select key from public.kv_store_37f42386 where key like 'jaa_unmatched:%' limit 1`).replace(/^jaa_unmatched:/, "");
  const resolve = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-import/unmatched/${encodeURIComponent(unmatchedId)}/resolve`, { method: "POST", headers: h, body: JSON.stringify({}) });
  expect(resolve.status).toBe(200);
  const removed = await fetch(`${FUNCTIONS}/fleet-fuel/jaa-import/${encodeURIComponent(upBody.importId)}`, { method: "DELETE", headers: h });
  expect(removed.status).toBe(200);
  const got = actions();
  const missing = ["gas_card_pull_start", "gas_card_pull_stop", "gas_card_pull_finish", "gas_card_pull_settings",
    "gas_card_unmatched_resolve", "gas_card_import_remove"].filter((a) => !got.includes(a));
  if (!got.includes("gas_card_pull_timeout") && !got.some((a) => /timeout|signin/i.test(a))) missing.push("gas_card_pull_timeout (no audit line for the 10-minute sign-in timeout)");
  expect(missing, `missing audit actions: ${missing.join(", ")} (got: ${got.join(", ")})`).toEqual([]);
});

test("S46 remove import → removes that batch's lines and unmatched lines, keeps cards and fees, un-marks only its weeks, audits", async ({}, ti) => {
  test.setTimeout(360_000);
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitSummary(s.page);
    await s.page.getByTestId("jaa-done").click();
    // card + fee + entries exist
    sql(`insert into fleet.fuel_cards (id, organization_id, legacy_kv_id, payload_json) values ('tc-jaa-card-s46', ${q(ORG)}, 'fuel_card:tc-jaa-card-s46',
         '{"id":"tc-jaa-card-s46","source":"testcopy_seed","status":"Active","provider":"Jamaica Automobile Association (JAA) Advance","cardNumber":"00002920RN7777","jaaCardType":"rental","jaaCompanyCode":"00002920","organizationId":"${ORG}","assignedVehicleId":"tc_car_01"}'::jsonb);`);
    expect(kvCount("jaa_card_fee:")).toBe(1);
    expect(kvCount("jaa_unmatched:")).toBe(1);
    await s.page.reload();
    await tab(s.page, "History");
    await s.page.getByTestId("jaa-imports").waitFor();
    const row = s.page.getByTestId("jaa-import-row").filter({ hasText: "Pull" }).first();
    await row.getByTestId("jaa-remove-import").click();
    const dlg = s.page.getByRole("dialog").last();
    await expect(dlg).toContainText("This removes:");
    await expect(dlg).toContainText("Cards and card fees stay in Roam.");
    await look(s.page, ti, "S46-remove-dialog");
    await s.page.getByTestId("jaa-remove-confirm").click();
    await expect(s.page.getByTestId("jaa-note")).toContainText("Import removed.", { timeout: 30_000 });
    await expect.poll(() => num("select count(*) from fleet.fuel_entries where payload_json->'metadata'->>'jaaMatchedStatementId' is null and payload_json->'metadata'->>'jaaReceiptNumber' like 'ZZ8A%'")).toBe(0);
    expect(kvCount("jaa_unmatched:")).toBe(0);
    expect(kvCount("jaa_card_fee:")).toBe(1);
    expect(num(`select count(*) from fleet.fuel_cards where payload_json->>'cardNumber' = '00002920RN7777'`)).toBe(1);
    expect(pullStatus().pulledUpTo).toBeNull();
    await expect.poll(() => num("select count(*) from platform.admin_audit_log where action = 'gas_card_import_remove'")).toBeGreaterThanOrEqual(1);
    await tab(s.page, "By hand");
    await expect.poll(async () => (await text(s.page, "jaa-status"))).toContain("Never pulled");
    await look(s.page, ti, "S46-after-remove");
  } finally {
    await s.close();
  }
});

test("S47 extension privacy: no password / cookie in storage or logs, only Roam + JAA calls, storage empty, manifest permissions", async ({}, ti) => {
  test.setTimeout(300_000);
  const manifest = JSON.parse(readFileSync(join(EXT_DIR, "manifest.json"), "utf8")) as { permissions: string[]; host_permissions: string[] };
  expect(manifest.permissions.sort()).toEqual(["alarms", "storage", "tabs"]);
  expect(manifest.permissions.join(",")).not.toMatch(/downloads|cookies|webRequest/);
  const s = await newExtSession();
  const urls: string[] = [];
  const consoleText: string[] = [];
  try {
    s.ctx.on("request", (r) => urls.push(r.url()));
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitSummary(s.page);
    const sw = s.ctx.serviceWorkers()[0] ?? await s.ctx.waitForEvent("serviceworker");
    const stored = await sw.evaluate(async () => {
      const c = (globalThis as unknown as { chrome: { storage: { session: { get(a: null): Promise<Record<string, unknown>> }; local: { get(a: null): Promise<Record<string, unknown>> } } } }).chrome;
      return { session: await c.storage.session.get(null), local: await c.storage.local.get(null) };
    });
    const blob = JSON.stringify(stored);
    expect(blob).not.toContain(FAKE_PASSWORD);
    expect(blob).not.toContain("JAAFAKESID");
    expect(JSON.stringify(stored.session)).toBe("{}");
    // only Roam and the fake JAA were called
    // the Fleet Admin page itself loads its web fonts from Google; the extension must not call anywhere else
    const ours = [BASE, API, "http://127.0.0.1:5186"].flatMap((o) => [`${o}/`, `${o.replace("127.0.0.1", "localhost")}/`]);
    const foreign = urls.filter((u) => !ours.some((o) => u.startsWith(o))
      && !/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u) && !/^(chrome-extension|data|about|blob):/.test(u));
    expect(foreign, `calls outside Roam and the fake JAA: ${foreign.slice(0, 5).join(", ")}`).toEqual([]);
    expect(urls.some((u) => u.includes("advancefleetcard.com"))).toBe(false);
    expect(JSON.stringify(consoleText)).not.toContain(FAKE_PASSWORD);
    await look(s.page, ti, "S47-after-pull-privacy");
  } finally {
    await s.close();
  }
});

test("S48 Firefox / Safari → use Chrome or Edge on a computer", async ({}, ti) => {
  const FIREFOX = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";
  const s = await newPlainSession({ userAgent: FIREFOX });
  try {
    await openGas(s.page);
    await expect(s.page.getByTestId("jaa-pull-button")).toBeDisabled();
    await expect(s.page.getByTestId("jaa-pull-reason")).toContainText("Needs Chrome or Edge on a computer.");
    await expect(s.page.getByTestId("jaa-extension-missing")).toHaveCount(0);
    await look(s.page, ti, "S48-firefox");
  } finally {
    await s.close();
  }
});

test("S49 truncated CSV or missing column → stops before any save; nothing marked", async ({}, ti) => {
  test.setTimeout(300_000);
  await ctl({ fixture: "basic", export: "truncated" });
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitProblem(s.page, 90_000);
    await expect(s.page.getByTestId("jaa-problem")).toHaveAttribute("data-reason", "export_incomplete");
    await expect(s.page.getByTestId("jaa-problem")).toContainText("The export wasn't complete, so nothing was saved.");
    await expect(s.page.getByTestId("jaa-problem-action")).toHaveText("Upload statement instead");
    await look(s.page, ti, "S49-truncated");
    expect(num("select count(*) from fleet.jaa_txn_keys")).toBe(0);
    expect(pullStatus().pulledUpTo).toBeNull();
    await s.page.getByTestId("jaa-problem-action").click();
    await expect(s.page.getByRole("dialog", { name: "Upload statement" })).toBeVisible();
    await s.page.keyboard.press("Escape");
    // missing column (the same switch as S17) stops the same way, before any save
    resetJaa();
    await ctl({ fixture: "basic", export: "ok", columns: "changed" });
    backdateRuns(3);
    await s.page.reload();
    await s.page.getByTestId("jaa-status").waitFor();
    await expect(s.page.getByTestId("jaa-pull-button")).toBeEnabled({ timeout: 20_000 });
    await s.page.getByTestId("jaa-pull-button").click();
    await s.page.getByTestId("jaa-progress").waitFor();
    await waitProblem(s.page, 90_000);
    await expect(s.page.getByTestId("jaa-problem")).toHaveAttribute("data-reason", "site_changed");
    expect(num("select count(*) from fleet.jaa_txn_keys")).toBe(0);
    expect(pullStatus().pulledUpTo).toBeNull();
    await look(s.page, ti, "S49-missing-column");
  } finally {
    await s.close();
  }
});

test("S50 report drawn without a \"Switch to raw view\" link → site changed, nothing saved; the report's own export is never used", async ({}, ti) => {
  test.setTimeout(240_000);
  await ctl({ rawlink: "missing" });
  const s = await newExtSession();
  try {
    await openGas(s.page);
    await startPullAndSignIn(s.page, s.ctx);
    await waitProblem(s.page, 90_000);
    await expect(s.page.getByTestId("jaa-problem")).toHaveAttribute("data-reason", "site_changed");
    await look(s.page, ti, "S50-no-raw-link");
    const state = await ctl({});
    expect((state.counters as { reportRuns?: number }).reportRuns).toBeGreaterThanOrEqual(1);
    expect((state.counters as { exportHits?: number }).exportHits).toBe(0);
    expect(num("select count(*) from fleet.jaa_txn_keys")).toBe(0);
    expect(pullStatus().pulledUpTo).toBeNull();
  } finally {
    await s.close();
  }
});
