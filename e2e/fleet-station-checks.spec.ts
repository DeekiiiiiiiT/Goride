import { expect, test, type Page } from "@playwright/test";
import { checkIdFor, fill, resetStationChecks, runJob, sql } from "./stationChecksTestcopy";

/**
 * Dominion Fuel S1 — what the company sees while Roam checks a station. TEST COPY only, phone + desktop.
 * Run: pnpm check:station-checks:fleet
 */
test.describe.configure({ mode: "serial" });
test.beforeEach(async () => {
  await resetStationChecks();
});

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

async function openQueue(page: Page) {
  await page.goto("/fuel-reimbursements");
  await expect(page.getByRole("heading", { name: /^Review Queue$/ }).first()).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
}

/** The card of one fake driver's fill. */
function card(page: Page, driver: string) {
  return page.locator("div.flex.flex-col.gap-4 > div").filter({ hasText: driver }).filter({ visible: true }).first();
}

test("1. A held fill says Roam is reviewing, offers Reject, never Approve", async ({ page }) => {
  await openQueue(page);
  const c = card(page, "Andre Campbell");
  await expect(c.getByText(/Roam is reviewing this station/)).toBeVisible();
  await expect(c.getByRole("button", { name: /^Approve$/ })).toHaveCount(0);
  await expect(c.getByText("Not at a verified station")).toHaveCount(0);
  if (!isPhone(page)) await expect(c.getByRole("button", { name: "Reject" })).toBeVisible();
});

test("2. Details of a held fill: plain words only, Reject but no Approve", async ({ page }) => {
  await openQueue(page);
  await card(page, "Andre Campbell").getByRole("button", { name: "View" }).click();
  const d = page.getByRole("dialog").last();
  await expect(d.getByText(/Roam is reviewing the station for this fill/)).toBeVisible();
  await expect(d.getByText(/Station link state|What.s missing|learnt/i)).toHaveCount(0);
  await expect(d.getByRole("button", { name: /^Approve/ })).toHaveCount(0);
  await expect(d.getByRole("button", { name: "Reject" })).toBeVisible();
});

test("3. Rejecting a held fill withdraws it from Roam's check", async ({ page }) => {
  const id = checkIdFor("tc-fuel-held-3");
  await openQueue(page);
  await card(page, "Devon Williams").getByRole("button", { name: "View" }).click();
  const d = page.getByRole("dialog").last();
  await d.getByRole("button", { name: "Reject" }).click();
  await d.getByRole("textbox").last().fill("Duplicate of another fill");
  await d.getByRole("button", { name: "Reject fill" }).click();
  await expect.poll(() => sql(`select status || '/' || coalesce(resolution, '') from places.station_check where id = '${id}'`)).toBe("closed/withdrawn");
  expect(String(fill("tc-fuel-held-3").status)).toBe("Rejected");
});

test("4. After Roam links the station, the fill comes back with Approve and no station line", async ({ page }) => {
  sql(`select places.resolve_station_check('${checkIdFor("tc-fuel-held-1")}', 'linked', 'tc-station-buds', 'Canopy matches', null, '{"add_alias": true}')`);
  await runJob("station-check-release");
  await openQueue(page);
  const c = card(page, "Andre Campbell");
  await expect(c.getByText(/Roam is reviewing this station/)).toHaveCount(0);
  await expect(c.getByText(/Not at a verified station|Waiting for Roam/)).toHaveCount(0);
  // Phone keeps Approve behind the card's "Open" menu; desktop shows it on the card.
  if (isPhone(page)) await c.getByRole("button", { name: /^Open/ }).click();
  await expect(page.getByRole("button", { name: /Approve/ }).filter({ visible: true }).first()).toBeVisible();
});

test("5. The queue refreshes by itself: a release shows within 30 seconds, no reload", async ({ page }) => {
  test.skip(isPhone(page), "Same timer on phone; one run is enough");
  await openQueue(page);
  await expect(card(page, "Keisha Brown").getByText(/Roam is reviewing this station/)).toBeVisible();
  sql(`update places.place set brand_id = (select id from places.brand where name = 'TotalEnergies'), pin_state = 'confirmed' where id = 'tc-station-total'`);
  sql(`select places.resolve_station_check('${checkIdFor("tc-fuel-held-2")}', 'verified', null, 'Visited', null)`);
  await runJob("station-check-release");
  await expect(card(page, "Keisha Brown").getByText(/Roam is reviewing this station/)).toHaveCount(0, { timeout: 40_000 });
});

test("6. A held fill that needs a look: numbers can be fixed, but no Approve until Roam is done", async ({ page }) => {
  // Photos the app couldn't read: the fill lands in "Fills needing a look".
  sql(`update fleet.transactions set payload_json = jsonb_set(payload_json, '{metadata}', (payload_json->'metadata') || '{"captureId":"tc-capture-1","photoReadStatus":"needs_look"}'::jsonb) where id = 'tc-fuel-held-1'`);
  await openQueue(page);
  await expect(page.getByText(/Fills needing a look/).first()).toBeVisible();
  const c = card(page, "Andre Campbell");
  if (isPhone(page)) await c.getByRole("button", { name: /^Open/ }).click().catch(() => {});
  await expect(page.getByText(/Roam is reviewing this station/).filter({ visible: true }).first()).toBeVisible();
  await expect(c.getByRole("button", { name: /^(Approve|Save and approve)$/ })).toHaveCount(0);
});
