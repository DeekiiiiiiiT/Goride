import { expect, test, type Page, type Route, type TestInfo } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expectGoodLook, isPhone } from "./fleetMaintenanceCheckHelpers";

/**
 * Dominion Pending catalog (Stitch: docs/stitch/pending-catalog-dominion-web-prompt.txt / -phone-prompt.txt) on the
 * local TEST COPY, phone (393×852) + desktop (1440×900). Nothing is saved: scenarios that need states the fake data
 * does not have (a full parts list, paused, loading, errors, matches) answer only the read calls with made-up rows,
 * and every write call is stopped before it leaves the browser. Each scenario also runs the automatic look check.
 *
 *   pnpm check:pending                (DOMINION_URL=http://127.0.0.1:3002 for a worktree build)
 * PENDING_SHOTS=<folder outside the repo> also saves a picture of each screen, for the side-by-side with Stitch.
 */
async function shot(page: Page, info: TestInfo, name: string) {
  const dir = process.env.PENDING_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${info.project.name}-${name}.png`), fullPage: true });
}

const CAR = "a7e5ca70-0000-4000-8000-000000000001";
const roomy = { id: CAR, make: "Toyota", model: "Roomy", production_start_year: 2016, production_end_year: 2020, chassis_code: "M900A", engine_code: "1KR-FE", drivetrain: "FF", transmission: "CVT" };

function job(i: number, over: Record<string, unknown> = {}) {
  return {
    jobId: `job-${i}`, jobType: "part", state: "queued", vehicleCatalogId: CAR, car: roomy, partTypeId: "c-pads", partTypeName: "Front brake pads",
    specKey: null, specLabel: null, fitDescriptor: "front", resultPartNumber: "—", sourceCount: 0, trustRoute: null, siteDomains: [], conflictOpen: false,
    updatedAt: "2026-12-19T10:00:00Z", ...over,
  };
}
const JOBS = [
  job(1, { state: "needs_review", partTypeId: "c-tires", partTypeName: "Tire Change", fitDescriptor: null, resultPartNumber: "Toyota 42611-B1010", siteDomains: ["amayama.com"] }),
  job(2, { state: "browser_check", partTypeName: "Spark plugs", fitDescriptor: null }),
  job(3, { state: "auto_added", resultPartNumber: "SB 00000-T0001", trustRoute: "c", siteDomains: ["sbparts.jp", "jnbk-brakes.com"] }),
  ...Array.from({ length: 30 }, (_, i) => job(10 + i, { partTypeName: "Air filter", fitDescriptor: null })),
];

function summary(over: Record<string, unknown> = {}) {
  return {
    needsReview: 1, browserCheckOpen: 32, browserCheckWaiting: 3, browserCheckMax: 25, researching: 1, waiting: 30, addedThisWeek: 12, addedAutoThisWeek: 5,
    vehiclesNeedsReview: 1, conflictsOpen: 2, spendTodayUsd: 0.31, dailySpendUsd: 1.35, costPerJob7dUsd: 0.075, jobsDone7d: 40, remainingJobs: 21,
    fillTargetDate: "2027-02-18", expectedFinishDate: "2027-01-30", carsWithoutFrameCode: 0, shadowMode: true, shadowStreak: 6, paused: false,
    pausedReason: null, autoResumeAt: null, enabled: true, researchingCar: "Toyota Roomy 2016–2020", fillPlan: { cars: 0, ready: 0, inProgress: 0, waiting: 0 },
    fillingFirst: [], ...over,
  };
}

function reviewDetail(jobId: string) {
  return {
    car: { ...roomy, engine_words: "regular engine (not turbo)" }, partType: { id: "c-tires", name: "Tire Change" }, spec: null, browserCheckUrl: null,
    reads: [{ id: "r-1", domain: "amayama.com", path: "direct", read_at: "2026-12-19T09:00:00Z" }],
    job: { id: jobId, job_type: "part", state: "needs_review", vehicle_catalog_id: CAR, maintenance_component_id: "c-tires", fit_descriptor: null, spec_key: null, attempts: 1, last_error: null, updated_at: "2026-12-19T10:00:00Z" },
    proposals: [{
      id: "p-1", job_id: jobId, brand: "Toyota", part_number: "42611-B1010", part_name: "Tires", match_kind: "oe", position_key: null,
      fits: { listings: [{ vehicleId: CAR }] }, sources: [{ url: "https://www.amayama.com/x", domain: "amayama.com", readId: "r-1", block: "M900A 42611-B1010" }],
      checks: { trust: "confirmed", passes: [{ domain: "amayama.com", kind: "car_maker", maker: "toyota" }] }, route: "review", status: "open",
      trust_route: null, evidence_read_ids: ["r-1"], promoted_part_id: null, rejected_reason: null,
    }],
    vehicleProposals: [], specProposals: [], conflicts: [], events: [],
  };
}

const MATCHES = [
  { id: "m-1", status: "open", conflict_type: "oe_ambiguous", vehicle_label: "Toyota Roomy M900A", vehicle_catalog_id: CAR, group_code: "BRK-01", part_name: "Front brake pads", matched_key: "04465-B1190", found_at: "2026-12-18T10:00:00Z" },
  { id: "m-2", status: "open", conflict_type: "oe_ambiguous", vehicle_label: "Daihatsu Thor M900S", group_code: "BRK-02", part_name: "Front brake pads", matched_key: "04465-B1190", found_at: "2026-12-18T10:00:00Z" },
];

type Mock = { list?: boolean; paused?: boolean; slow?: boolean; fail?: boolean; matches?: boolean; matchesFail?: boolean };

/** Answer the read calls with made-up rows; stop every write. */
async function mock(page: Page, m: Mock) {
  const writes: string[] = [];
  await page.route("**/*", async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const isApi = path.includes("/functions/v1/") || path.includes("/__sb/");
    if (!isApi) return route.continue();
    if (req.method() !== "GET") {
      if (path.includes("/catalog-research") || path.includes("auto-match") || path.includes("pending-catalog")) {
        writes.push(path);
        return route.fulfill({ json: { ok: true, result: {}, requeued: 0 } });
      }
      return route.continue();
    }
    if (m.slow && path.includes("/catalog-research/")) await new Promise((r) => setTimeout(r, 4000));
    if (m.fail && path.includes("/catalog-research/")) return route.fulfill({ status: 500, json: { error: "test" } });
    if (m.list || m.paused) {
      if (path.endsWith("/catalog-research/summary")) return route.fulfill({ json: summary(m.paused ? { paused: true, pausedReason: "Google's daily search limit reached" } : {}) });
      if (path.endsWith("/catalog-research/notices")) return route.fulfill({ json: { items: [] } });
      if (path.endsWith("/catalog-research/jobs")) {
        const types = url.searchParams.get("types") ?? "";
        return route.fulfill({ json: { items: types.includes("vehicle") ? [] : JOBS } });
      }
      if (path.includes("/catalog-research/jobs/")) return route.fulfill({ json: reviewDetail(path.split("/jobs/")[1].split("/")[0]) });
      if (path.includes("pending-catalog/parts-queue")) return route.fulfill({ json: { items: [], total: 0, weeklyTarget: 0 } });
      if (path.includes("admin/catalog/parts/browse")) {
        return route.fulfill({ json: { systems: [{ name: "Wheels", components: [{ id: "c-tires", name: "Tire Change", plainName: "Tires" }] }], common: [] } });
      }
    }
    if (m.matchesFail && path.includes("auto-match/conflicts")) return route.fulfill({ status: 500, json: { error: "test" } });
    if (m.matches) {
      if (path.endsWith("/conflicts/heatmap")) return route.fulfill({ json: { openCount: 2, byType: { oe_ambiguous: 2 } } });
      if (path.endsWith("/schedule")) return route.fulfill({ json: { nextRun: new Date(Date.now() + 42 * 60_000).toISOString() } });
      if (path.includes("auto-match/conflicts")) {
        const status = url.searchParams.get("status") ?? "open";
        return route.fulfill({ json: { rows: status === "open" ? MATCHES : [], totalsByType: { oe_ambiguous: 2 }, totalsByStatus: { open: 2 } } });
      }
    }
    return route.continue();
  });
  return writes;
}

async function open(page: Page, tab: "parts" | "vehicles" | "conflicts" | "settings") {
  await page.goto(`/?page=pending-motor-vehicles&tab=${tab}`);
  await expect(page.getByTestId("pending-catalog-frame")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("research-loading").first()).toBeHidden({ timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(700);
}

const dialog = (page: Page) => page.locator('[role="dialog"]:visible').last();

test.describe("Frame", () => {
  test("title, crumbs and the four tabs", async ({ page }, info) => {
    await open(page, "parts");
    await expect(page.getByRole("heading", { name: "Pending catalog" })).toBeVisible();
    for (const id of ["parts", "vehicles", "conflicts", "settings"]) await expect(page.getByTestId(`pending-tab-${id}`)).toBeVisible();
    await expect(page.getByTestId("pending-tab-conflicts")).toContainText("Matches to check");
    await expect(page.getByText("Auto-match conflicts")).toHaveCount(0);
    await expectGoodLook(page, info, "frame");
    await shot(page, info, "06-engine-off");
  });

  test("tabs switch the section", async ({ page }) => {
    await open(page, "parts");
    await page.getByTestId("pending-tab-vehicles").click();
    await expect(page.getByTestId("research-vehicles-tab")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("pending-tab-conflicts").click();
    await expect(page.getByTestId("matches-tab")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("pending-tab-settings").click();
    await expect(page.getByTestId("research-settings")).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(/tab=settings/);
  });

  test("Re-run waiting jobs and Export CSV (desktop buttons, phone ⋯ sheet)", async ({ page }, info) => {
    await open(page, "parts");
    if (isPhone(page)) {
      await expect(page.getByTestId("rerun-waiting")).toBeHidden();
      await page.getByTestId("pending-more").getByRole("button", { name: "More" }).click();
      const s = page.getByTestId("pending-more-sheet");
      await expect(s.getByText("Re-run waiting jobs")).toBeVisible();
      await expect(s.getByText("Export CSV")).toBeVisible();
      await expectGoodLook(page, info, "more-sheet");
      await shot(page, info, "40-more-sheet");
      await s.getByRole("button", { name: "Close" }).last().click();
      await expect(s).toBeHidden();
    } else {
      await expect(page.getByTestId("rerun-waiting")).toBeVisible();
      await expect(page.getByTestId("export-csv")).toBeVisible();
    }
  });

  test("engine off: banner + Open settings (test copy has the engine off)", async ({ page }) => {
    await open(page, "parts");
    const banner = page.getByTestId("engine-off-banner");
    await expect(banner).toBeVisible();
    await banner.getByRole("button", { name: "Open settings" }).click();
    await expect(page.getByTestId("research-settings")).toBeVisible({ timeout: 20_000 });
  });
});

test.describe("Parts", () => {
  test("real test copy: loads with no error", async ({ page }, info) => {
    await open(page, "parts");
    await expect(page.getByTestId("research-parts-tab").or(page.getByTestId("research-error"))).toBeVisible();
    await expect(page.getByTestId("research-error")).toHaveCount(0);
    await expectGoodLook(page, info, "parts-real");
  });

  test("count cards: 32 open, never '32 of 25'", async ({ page }, info) => {
    await mock(page, { list: true });
    await open(page, "parts");
    await expect(page.getByTestId("card-browser-checks")).toContainText("32 open");
    await expect(page.getByTestId("card-browser-checks")).toContainText("Roam opens new ones only below 25");
    await expect(page.getByTestId("research-parts-tab")).not.toContainText("32 of 25");
    await expectGoodLook(page, info, "parts-list");
    await shot(page, info, "01-parts-inbox");
  });

  test("sidebar Vehicles badge = the tab counts (parts + vehicles + matches)", async ({ page }) => {
    await mock(page, { list: true, matches: true });
    await open(page, "parts");
    // Parts 1 needs review + 32 browser checks = 33; Vehicles 1; Matches 2 → 36.
    await expect(page.getByTestId("pending-tab-parts")).toContainText("33");
    await expect(page.getByTestId("pending-tab-vehicles")).toContainText("1");
    await expect(page.getByTestId("pending-tab-conflicts")).toContainText("2");
    if (isPhone(page)) await page.getByRole("button", { name: "Open menu" }).click();
    await expect(page.getByTestId("nav-badge-vehicles-home").locator("visible=true").first()).toHaveText("36");
  });

  test("rows say 2WD (not FF) and the part (Tires, not Tire Change)", async ({ page }) => {
    await mock(page, { list: true });
    await open(page, "parts");
    const rows = isPhone(page) ? page.getByTestId("parts-card") : page.getByTestId("parts-row");
    await expect(rows.first()).toContainText("2WD");
    await expect(page.getByTestId("research-parts-tab")).not.toContainText(" FF");
    await page.getByTestId("filter-needs_review").click();
    await expect(rows.first()).toContainText("Tires");
    await expect(page.getByTestId("research-parts-tab")).not.toContainText("Tire Change");
    await expect(page.getByTestId("research-parts-tab")).not.toContainText("Source catalogue");
  });

  test("phone: cards + Show more; desktop: list + pages", async ({ page }) => {
    await mock(page, { list: true });
    await open(page, "parts");
    if (isPhone(page)) {
      await expect(page.getByTestId("parts-cards")).toBeVisible();
      await expect(page.getByTestId("parts-card")).toHaveCount(25);
      await page.getByTestId("parts-show-more").click();
      await expect(page.getByTestId("parts-card")).toHaveCount(33);
      await expect(page.getByTestId("parts-show-more")).toHaveCount(0);
    } else {
      await expect(page.getByTestId("parts-row")).toHaveCount(25);
      await expect(page.getByTestId("parts-showing")).toContainText("Showing 1–25 of 33");
      await page.getByRole("button", { name: "Next" }).click();
      await expect(page.getByTestId("parts-row")).toHaveCount(8);
    }
  });

  test("filters: chips, and the phone filter sheet", async ({ page }, info) => {
    await mock(page, { list: true });
    await open(page, "parts");
    if (isPhone(page)) {
      await page.getByRole("button", { name: "Filter", exact: true }).click();
      const s = page.getByTestId("parts-filter-sheet");
      await expect(s).toBeVisible();
      await expectGoodLook(page, info, "filter-sheet");
      await shot(page, info, "38-filter-sheet");
      await s.getByTestId("sheet-filter-browser_check").click();
      await s.getByRole("button", { name: /^Show 1$/ }).click();
      await expect(s).toBeHidden();
      await expect(page.getByTestId("parts-card")).toHaveCount(1);
    } else {
      await page.getByTestId("filter-browser_check").click();
      await expect(page.getByTestId("parts-row")).toHaveCount(1);
      await expect(page.getByTestId("parts-row").getByTestId("row-open-browser-check")).toBeVisible();
    }
  });

  test("search with no match, then Clear search", async ({ page }) => {
    await mock(page, { list: true });
    await open(page, "parts");
    const box = isPhone(page) ? page.getByTestId("parts-search-phone") : page.getByTestId("parts-search");
    await box.fill("zzzz-nothing");
    await expect(page.getByTestId("pdb-no-match")).toBeVisible();
    await page.getByRole("button", { name: "Clear search" }).click();
    await expect(page.getByTestId("pdb-no-match")).toHaveCount(0);
  });

  test("review sheet: Roam found + Looks right — add it; other actions one tap away", async ({ page }, info) => {
    const writes = await mock(page, { list: true });
    await open(page, "parts");
    await page.getByTestId("filter-needs_review").click();
    await (isPhone(page) ? page.getByTestId("parts-card") : page.getByTestId("parts-row")).first().click();
    const d = page.getByTestId("research-drawer");
    await expect(d).toBeVisible();
    await expect(d.getByTestId("drawer-title")).toContainText("Tires");
    await expect(d.getByTestId("looks-right")).toBeVisible();
    if (isPhone(page)) {
      await expect(d.getByTestId("edit-and-add").first()).toBeHidden();
      await d.getByRole("button", { name: "More actions" }).click();
      await expect(d.getByTestId("edit-and-add").locator("visible=true")).toBeVisible();
      await expect(d.getByTestId("couldnt-find").locator("visible=true")).toBeVisible();
    } else {
      await expect(d.getByTestId("edit-and-add").locator("visible=true")).toBeVisible();
      await expect(d.getByTestId("couldnt-find").locator("visible=true")).toBeVisible();
    }
    await expectGoodLook(page, info, "review-sheet");
    await shot(page, info, "02-review-sheet");
    await d.getByTestId("looks-right").click();
    await expect.poll(() => writes.some((w) => w.endsWith("/looks-right"))).toBe(true);
    await expect(page.getByTestId("research-toast")).toBeVisible();
    await expect(page.getByTestId("research-toast").getByRole("button", { name: "Undo" })).toBeVisible();
  });

  test("review sheet closes with Escape", async ({ page }) => {
    await mock(page, { list: true });
    await open(page, "parts");
    await page.getByTestId("filter-needs_review").click();
    await (isPhone(page) ? page.getByTestId("parts-card") : page.getByTestId("parts-row")).first().click();
    await expect(page.getByTestId("research-drawer")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("research-drawer")).toBeHidden();
  });

  test("paused: Research is paused + Resume", async ({ page }, info) => {
    await mock(page, { paused: true });
    await open(page, "parts");
    const p = page.getByTestId("research-paused");
    await expect(p).toContainText("Research is paused");
    await expect(p).toContainText("Google's daily search limit reached");
    await expect(p.getByRole("button", { name: "Resume" })).toBeVisible();
    await expectGoodLook(page, info, "paused");
    await shot(page, info, "05-paused");
  });

  test("loading shows the skeleton", async ({ page }) => {
    await mock(page, { list: true, slow: true });
    await page.goto("/?page=pending-motor-vehicles&tab=parts");
    await expect(page.getByTestId("research-loading").first()).toBeVisible({ timeout: 20_000 });
  });

  test("could not load: message + Try again", async ({ page }, info) => {
    await mock(page, { fail: true });
    await page.goto("/?page=pending-motor-vehicles&tab=parts");
    const e = page.getByTestId("research-error");
    await expect(e).toBeVisible({ timeout: 30_000 });
    await expect(e).toContainText("Nothing was changed.");
    await expect(e.getByRole("button", { name: "Try again" })).toBeVisible();
    await expectGoodLook(page, info, "parts-error");
    await shot(page, info, "36-couldnt-load");
  });
});

test.describe("Vehicles", () => {
  test("real test copy: the waiting Fleet car, its page, Send back asks why", async ({ page }, info) => {
    await mock(page, {});
    await open(page, "vehicles");
    const item = page.getByTestId(isPhone(page) ? "vehicles-card" : "vehicles-row").filter({ hasText: "Demio" });
    await expect(item.first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("research-vehicles-tab")).not.toContainText(" FF");
    await expectGoodLook(page, info, "vehicles");
    await shot(page, info, "25-vehicles");
    await item.first().click();
    await expect(page.getByTestId("fleet-facts")).toBeVisible();
    await expectGoodLook(page, info, "fleet-car");
    await shot(page, info, "26-fleet-car");
    await page.getByTestId("fleet-send-back").click();
    const r = page.getByTestId("fleet-back");
    await expect(r).toBeVisible();
    await r.getByRole("button", { name: "Send back" }).click();
    await expect(r).toContainText("Say what they need to check");
    await r.getByRole("button", { name: "Cancel" }).click();
    await expect(r).toBeHidden();
  });
});

test.describe("Matches to check", () => {
  test("real test copy: nothing to decide", async ({ page }, info) => {
    await open(page, "conflicts");
    await expect(page.getByTestId("matches-tab")).toBeVisible();
    await expect(page.getByTestId("nothing-to-decide").or(page.getByTestId("matches-list"))).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("M900 Platform")).toHaveCount(0);
    await expect(page.getByText("Akebono")).toHaveCount(0);
    await expect(page.getByText("T-MINUS")).toHaveCount(0);
    await expectGoodLook(page, info, "matches-real");
    await shot(page, info, "31-nothing-to-decide");
  });

  test("list, review (panel on desktop, sheet on phone), note needed", async ({ page }, info) => {
    const writes = await mock(page, { matches: true });
    await open(page, "conflicts");
    await expect(page.getByTestId("next-match-run")).toContainText(/Next match run in 4\d min/);
    await expect(page.getByTestId("match-card")).toHaveCount(2);
    await page.getByTestId("match-card").first().click();
    const panel = isPhone(page) ? page.getByTestId("match-review-sheet") : page.getByTestId("match-review").first();
    await expect(panel).toBeVisible();
    await expect(panel.getByText("Note (needed)")).toBeVisible();
    await expect(panel.getByRole("link", { name: "Open car" })).toBeVisible();
    await expectGoodLook(page, info, "match-review");
    await shot(page, info, "29-matches");
    await panel.getByTestId("match-keep").click();
    await expect(page.getByText("Add a note first.")).toBeVisible();
    expect(writes.length).toBe(0);
    await panel.getByTestId("match-note").fill("Checked on the maker's site");
    await panel.getByTestId("match-keep").click();
    await expect.poll(() => writes.length).toBeGreaterThan(0);
  });

  test("Decide all open: Apply waits for a note; Cancel closes", async ({ page }, info) => {
    await mock(page, { matches: true });
    await open(page, "conflicts");
    if (isPhone(page)) {
      await page.getByRole("button", { name: "More" }).first().click();
      await page.getByTestId("matches-more-sheet").getByRole("button", { name: "Decide all open" }).click();
    } else {
      await page.getByTestId("decide-all-open-button").click();
    }
    const d = page.getByTestId("decide-all-open");
    await expect(d).toBeVisible();
    await expect(d.getByRole("button", { name: "Apply to 2" })).toBeDisabled();
    await d.locator("textarea").fill("Same part on both cars");
    await expect(d.getByRole("button", { name: "Apply to 2" })).toBeEnabled();
    await expectGoodLook(page, info, "decide-all");
    await shot(page, info, "30-decide-all");
    await d.getByRole("button", { name: "Cancel" }).click();
    await expect(d).toBeHidden();
  });

  test("could not load: Try again", async ({ page }) => {
    await mock(page, { matchesFail: true });
    await open(page, "conflicts");
    await expect(page.getByTestId("pdb-error")).toBeVisible({ timeout: 30_000 });
  });
});

test.describe("Settings", () => {
  test("four cards + trusted sources", async ({ page }, info) => {
    await open(page, "settings");
    const s = page.getByTestId("research-settings");
    for (const id of ["engine-card", "auto-add-card", "cost-card", "problems-card", "trusted-link-card"]) await expect(s.getByTestId(id)).toBeVisible();
    await expectGoodLook(page, info, "settings");
    await shot(page, info, "32-settings");
  });

  test("turn off asks first; Keep it on closes", async ({ page }) => {
    await mock(page, { list: true });
    await page.route("**/catalog-research/settings", (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ json: { settings: { enabled: true, shadow_mode: true, paused: false, paused_reason: null, auto_resume_at: null, shadow_approve_streak: 6, daily_spend_usd: 1.35 }, status: "NOMINAL" } })
        : route.fulfill({ json: { ok: true } }),
    );
    await open(page, "settings");
    const toggle = page.getByTestId("engine-toggle");
    await toggle.click();
    const d = page.getByTestId("engine-off-dialog");
    await expect(d).toBeVisible();
    await d.getByRole("button", { name: "Keep it on" }).click();
    await expect(d).toBeHidden();
  });
});

test.describe("Coming back", () => {
  test("reopen keeps the tab from the link, still signed in", async ({ page }) => {
    await open(page, "conflicts");
    await page.reload();
    await expect(page.getByTestId("pending-tab-conflicts")).toHaveAttribute("aria-selected", "true", { timeout: 30_000 });
  });
});
