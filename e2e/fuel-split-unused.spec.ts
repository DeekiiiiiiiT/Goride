import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { expectGoodLook, isPhone, openFuel } from "./fleetFuelCheckHelpers";
import { TESTCOPY_DB_CONTAINER } from "./testcopySlot";

/**
 * A split saved with "Edit splits" only charges weeks once a version starts it.
 * The page must say so and start it. Uses its own fake policy, removed afterwards.
 */
const sql = (q: string) =>
  execFileSync("docker", ["exec", "-i", TESTCOPY_DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-At"], { input: q, encoding: "utf8" }).trim();
const quote = (s: string) => `'${s.replace(/'/g, "''")}'`;

const ORG = "a7e50000-0000-4000-8000-000000000001";
const id = "fu-split-policy";
const name = "Split check policy";
const rule = (extra: object) => ({ id: "r", category: "Fuel", coverageType: "Percentage", coverageValue: 50, rideShareCoverage: 90, deadheadCoverage: 65, companyUsageCoverage: 100, personalCoverage: 0, ...extra });
const half = { commuteCoverage: 0, leftoverSplit: { mode: "percentage", driverPercent: 50, appliesTo: ["variance", "unattributedKm", "noOdometerFills"] } };

function setPolicy(saved: object, charged: object) {
  const body = { id, name, description: "", isDefault: true, organizationId: ORG, rules: [saved], versions: [{ id: "00000000-0000-4000-8000-000000000001", effectiveFrom: "2026-04-06", rules: [charged], driverIds: [], createdAt: "2026-04-01T00:00:00Z" }] };
  sql(`insert into fuel.policy_scenarios (id, org_id, body) values (${quote(id)}, '${ORG}', ${quote(JSON.stringify(body))}::jsonb)
    on conflict (id) do update set body = excluded.body;`);
}

async function openPolicy(page: Page) {
  await openFuel(page, "config");
  if (isPhone(page)) await page.getByRole("list", { name: "Fuel policies" }).getByRole("button", { name: new RegExp(name.slice(0, 12)) }).first().click();
}
const notice = (page: Page) => page.getByTestId("policy-split-unused").filter({ visible: true });

test.afterAll(() => {
  sql(`delete from fuel.policy_scenarios where id = ${quote(id)};`);
});

test("a saved split that isn't charged says so, starts, and the warning goes", async ({ page }, ti) => {
  setPolicy(rule(half), rule({}));
  await openPolicy(page);
  await expect(notice(page)).toHaveCount(1);
  await expect(notice(page)).toContainText("Km nobody can explain: company pays 50% saved, 100% charged now");
  await notice(page).scrollIntoViewIfNeeded();
  await expectGoodLook(page, ti, "split-unused");
  await notice(page).getByRole("button", { name: "Start using it" }).click();
  const dlg = page.getByTestId("add-fuel-version");
  await expect(dlg.getByLabel("Km nobody can explain — company pays")).toHaveValue("50");
  await page.waitForTimeout(600); // let it finish opening before measuring buttons
  await expectGoodLook(page, ti, "split-start");
  await dlg.getByRole("button", { name: "Add version" }).click();
  await expect(dlg).toHaveCount(0);
  await openPolicy(page);
  await expect(page.getByText(/Version 2/).filter({ visible: true }).first()).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  const saved = JSON.parse(sql(`select body from fuel.policy_scenarios where id = ${quote(id)};`));
  expect(saved.versions[0].effectiveUntil).toBe(saved.versions[1].effectiveFrom);
  expect(saved.versions[1].rules[0].leftoverSplit.driverPercent).toBe(50);
  expect(saved.versions[0].rules[0].leftoverSplit).toBeUndefined();
});

test("no warning when the saved split is the one charged", async ({ page }) => {
  setPolicy(rule(half), rule(half));
  await openPolicy(page);
  await expect(page.getByText(/Version 1/).filter({ visible: true }).first()).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
});

test("a fixed allowance points to the Schedule tab", async ({ page }, ti) => {
  setPolicy(rule({ coverageType: "Fixed_Amount", coverageValue: 5000 }), rule({}));
  await openPolicy(page);
  await expect(notice(page)).toContainText("Schedule tab");
  await expect(notice(page).getByRole("button")).toHaveCount(0);
  await expectGoodLook(page, ti, "split-fixed");
});
