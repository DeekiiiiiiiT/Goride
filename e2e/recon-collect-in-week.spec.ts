import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { expectGoodLook, expectNoCrash, expectOnlyJd, isPhone, openWeek } from "./fleetWeekReconCheckHelpers";
import { TESTCOPY_API, TESTCOPY_DB_CONTAINER } from "./testcopySlot";

/**
 * Owner, 24 Dec: Collect on Week Reconciliation step 7 must open over the week, never leave it.
 * Real saves on the TEST COPY; each one is undone through the server afterwards.
 * Run: pnpm check:recon-collect
 */
const ORG = "a7e50000-0000-4000-8000-000000000001";
/** Last week: the fake weeks move with the date, and an older one is closed. */
const WEEK = (() => {
  const d = new Date(Date.now() - 5 * 3_600_000);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - 7);
  return d.toISOString().slice(0, 10);
})();
const sql = (query: string) =>
  execFileSync(
    "docker",
    ["exec", "-i", TESTCOPY_DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-At"],
    { input: query, encoding: "utf8", timeout: 60_000 },
  ).trim();
const owedNow = (driver: string) =>
  Number(sql(`select settlement_amount from public.driver_financial_periods where organization_id='${ORG}' and driver_id='${driver}' and period_anchor='${WEEK}'`));
const moves = (driver: string, kind: string) =>
  sql(`select id||'|'||amount_minor from ledger.settlement_movements m where not exists (select 1 from ledger.settlement_movements x where x.reverses_movement_id=m.id) and organization_id='${ORG}' and driver_id='${driver}' and period_anchor='${WEEK}' and kind='${kind}' and reverses_movement_id is null and created_at > now() - interval '3 minutes' order by created_at desc`)
    .split("\n").filter(Boolean);
/** Each screen size has its own driver who owes money, so one size never meets another's numbers. */
const OWES = { phone: ["a7e50001-0000-4000-8000-000000000102", "Keisha Brown"], tablet: ["a7e50001-0000-4000-8000-000000000103", "Devon Williams"], desktop: ["a7e50001-0000-4000-8000-000000000105", "Omar Thompson"] } as const;
/** The one driver the fleet owes that week: only desktop saves a payout. */
const PAID = { id: "a7e50001-0000-4000-8000-000000000104", name: "Tanya Reid" };
const owing = () => {
  const [id, name] = OWES[test.info().project.name as keyof typeof OWES];
  return { id, name };
};
/** Same state as a real week at step 7: fuel locked, who owes whom known. */
const readyWeek = (id: string, status: "driver_owes" | "company_owes") =>
  sql(`update public.driver_financial_periods set settlement_status='${status}', fuel_finalized=true where organization_id='${ORG}' and driver_id='${id}' and period_anchor='${WEEK}'`);
const putBack = (id: string) =>
  sql(`update public.driver_financial_periods set settlement_status='pending', fuel_finalized=false where organization_id='${ORG}' and driver_id='${id}' and period_anchor='${WEEK}'`);
/** The fake week's earlier steps are not finished; show step 7 as open. Everything else is the real answer. */
async function openStep7(page: Page) {
  await page.route(`**/recon/runs/rideshare/${WEEK}*`, async (r) => {
    if (r.request().method() !== "GET") return r.continue();
    const res = await r.fetch();
    const body = await res.json().catch(() => null);
    for (const st of body?.evaluation?.steps ?? []) {
      if (st.id === "settlement_preview") Object.assign(st, { status: "in_progress", lockedBy: null });
      else if (st.id !== "close") Object.assign(st, { status: "complete", lockedBy: null });
    }
    await r.fulfill({ response: res, json: body });
  });
  await openWeek(page, WEEK, "settlement_preview");
}
test.beforeEach(({ page }) => {
  // Say why the server refused, so a failure explains itself.
  page.on("response", async (r) => {
    if (/settlements\/(collect|pay)$/.test(r.url()) && r.status() >= 400) console.log(test.info().project.name, r.status(), (await r.text().catch(() => "")).slice(0, 300), r.request().postData());
  });
  readyWeek(owing().id, "driver_owes");
  if (test.info().project.name === "desktop") readyWeek(PAID.id, "company_owes");
});
test.afterEach(() => {
  putBack(owing().id);
  if (test.info().project.name === "desktop") putBack(PAID.id);
});
const row = (page: Page, name: string) => page.locator(isPhone(page) ? "li" : "tr").filter({ hasText: name }).filter({ visible: true }).first();
const dialog = (page: Page) => page.locator('[role="dialog"]:visible').last();
const onStep7 = (page: Page) => expect(page).toHaveURL(new RegExp(`/week-reconciliation\\?.*week=${WEEK}.*step=settlement_preview`));
const jd = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function undo(page: Page, id: string) {
  const token = await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) {
      try {
        const v = JSON.parse(localStorage.getItem(k) || "");
        if (v?.access_token) return v.access_token as string;
      } catch { /* not the session */ }
    }
    return "";
  });
  const res = await page.request.post(`${TESTCOPY_API}/functions/v1/fleet-pay/settlements/reverse`, {
    timeout: 90_000,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    data: { movementId: id, reason: "Check clean-up", idempotencyKey: crypto.randomUUID() },
  });
  expect(res.ok(), await res.text()).toBe(true);
}

test("Collect saves over the week, the row goes down, and the week stays open", async ({ page }, ti) => {
  const d = owing();
  const before = owedNow(d.id);
  const heldBefore = Number(sql(`select cash_still_held from public.driver_financial_periods where organization_id='${ORG}' and driver_id='${d.id}' and period_anchor='${WEEK}'`));
  await openStep7(page);
  await expect(row(page, d.name)).toContainText(jd(-before));
  await row(page, d.name).getByRole("button", { name: "Collect", exact: true }).click();
  await expect(dialog(page)).toContainText("Log payment");
  await expect(dialog(page)).toContainText("Driver owes");
  await expect(dialog(page)).toContainText(jd(-before));
  await expect(dialog(page).locator("select")).toHaveCount(0);
  await onStep7(page);
  await page.waitForTimeout(600); // the opening animation
  await expectGoodLook(page, ti, "collect form");
  await expectOnlyJd(page);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/collect-${ti.project.name}.png` });

  await dialog(page).getByLabel("Amount").fill("100");
  await expect(page.getByTestId("log-cash-left")).toContainText(jd(-before - 100));
  await dialog(page).getByRole("button", { name: "Confirm receipt" }).click();
  await expect(page.locator('[role="dialog"]:visible')).toHaveCount(0, { timeout: 60_000 });
  const saved = moves(d.id, "collect");
  try {
    expect(saved.map((m) => m.split("|")[1])).toEqual(["10000"]);
    expect(owedNow(d.id)).toBeCloseTo(before + 100, 2);
    // The row updates by itself. This fake week's fuel is not really locked, so the server's recount shows it as cash held.
    await expect(row(page, d.name)).toContainText(new RegExp(`${jd(-before - 100)}|${jd(heldBefore - 100)}`.replace(/\./g, "\\.")));
    await onStep7(page);
    await expectNoCrash(page);
  } finally {
    for (const m of saved) await undo(page, m.split("|")[0]);
  }
  expect(owedNow(d.id)).toBeCloseTo(before, 2);
});

test("Collect by bank transfer comes off what the driver owes at once, and keeps its method and reference", async ({ page }, ti) => {
  const d = owing();
  const before = owedNow(d.id);
  await openStep7(page);
  await row(page, d.name).getByRole("button", { name: "Collect", exact: true }).click();
  await dialog(page).getByText("Bank transfer", { exact: true }).click();
  await dialog(page).getByLabel("Amount").fill("150");
  await dialog(page).getByLabel(/Reference/).fill("TRF 123");
  await page.waitForTimeout(600);
  await expectGoodLook(page, ti, "collect by bank");
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/bank-${ti.project.name}.png` });
  await dialog(page).getByRole("button", { name: "Confirm receipt" }).click();
  await expect(page.locator('[role="dialog"]:visible')).toHaveCount(0, { timeout: 60_000 });
  const saved = moves(d.id, "collect");
  try {
    expect(saved.map((m) => m.split("|")[1])).toEqual(["15000"]);
    expect(sql(`select method||'|'||reference||'|'||status from ledger.settlement_movements where id='${saved[0].split("|")[0]}' and organization_id='${ORG}'`)).toBe("Bank Transfer|TRF 123|posted");
    expect(owedNow(d.id)).toBeCloseTo(before + 150, 2);
    await onStep7(page);
  } finally {
    for (const m of saved) await undo(page, m.split("|")[0]);
  }
  expect(owedNow(d.id)).toBeCloseTo(before, 2);
});

test("Pay saves over the week", async ({ page }, ti) => {
  test.skip(ti.project.name !== "desktop", "One payout is enough; the form is the shared one.");
  const d = PAID;
  const before = owedNow(d.id);
  await openStep7(page);
  await row(page, d.name).getByRole("button", { name: "Pay", exact: true }).click();
  await expect(dialog(page)).toContainText("Pay driver");
  await page.waitForTimeout(600);
  await expectGoodLook(page, ti, "pay form");
  await dialog(page).getByRole("button", { name: "Continue" }).click();
  await expect(dialog(page)).toContainText("Step 2 of 2");
  await dialog(page).getByRole("button", { name: /^(Confirm|Pay|Yes)/ }).click();
  await expect(page.locator('[role="dialog"]:visible')).toHaveCount(0, { timeout: 60_000 });
  const saved = moves(d.id, "pay");
  try {
    // The server only takes the full amount owed.
    expect(saved.map((m) => m.split("|")[1])).toEqual([String(Math.round(before * 100))]);
    await expect(row(page, d.name).getByRole("button", { name: "Pay", exact: true })).toHaveCount(0);
    await onStep7(page);
  } finally {
    for (const m of saved) await undo(page, m.split("|")[0]);
  }
  expect(owedNow(d.id)).toBeCloseTo(before, 2);
});

test("Cancel, no connection and a changed amount never save or leave the week", async ({ page }) => {
  const d = owing();
  const before = owedNow(d.id);
  await openStep7(page);
  const collect = row(page, d.name).getByRole("button", { name: "Collect", exact: true });
  await collect.click();
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator('[role="dialog"]:visible')).toHaveCount(0);

  await page.route("**/settlements/collect", (r) => r.abort());
  await collect.click();
  await dialog(page).getByLabel("Amount").fill("77");
  await dialog(page).getByRole("button", { name: "Confirm receipt" }).click();
  await expect(page.getByText(/Check your connection/).first()).toBeVisible({ timeout: 60_000 });
  await expect(dialog(page).getByLabel("Amount")).toHaveValue("77");

  await page.unroute("**/settlements/collect");
  // Someone else took J$1 meanwhile: the real server refuses the old amount.
  await page.route("**/settlements/collect", async (r) => {
    const body = r.request().postDataJSON();
    await r.continue({ postData: JSON.stringify({ ...body, expectedOutstanding: Number(body.expectedOutstanding) + 1 }) });
  });
  await dialog(page).getByRole("button", { name: "Confirm receipt" }).click();
  await expect(page.getByText(/amount changed since you opened/).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('[role="dialog"]:visible')).toHaveCount(0);
  expect(owedNow(d.id)).toBeCloseTo(before, 2);
  await onStep7(page);
});

test("Someone else changed the week: the form closes and the page says so", async ({ page }) => {
  const d = owing();
  await openStep7(page);
  await page.route("**/settlements/collect", (r) => r.fulfill({ status: 409, json: { error: "WEEK_CHANGED", message: "This week changed while you were working. Reload the week and try again." } }));
  await row(page, d.name).getByRole("button", { name: "Collect", exact: true }).click();
  await dialog(page).getByRole("button", { name: "Confirm receipt" }).click();
  await expect(page.locator('[role="dialog"]:visible')).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Reload/ }).filter({ visible: true }).first()).toBeVisible();
});

test("Driver Settlements: its own button still opens it, and Log cash there keeps its week picker", async ({ page }) => {
  await openStep7(page);
  await page.getByRole("button", { name: "Open in Driver Settlements" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/driver-settlements/);
  const collect = page.getByRole("button", { name: /^Collect/ }).filter({ visible: true }).filter({ hasNotText: /selected/ });
  await expect(collect.first()).toBeVisible({ timeout: 45_000 });
  await collect.first().click();
  await expect(dialog(page)).toContainText("Cash still held");
  await expect(dialog(page).locator("select").first()).toBeAttached();
});
