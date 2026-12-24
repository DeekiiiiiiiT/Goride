import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { expectGoodLook, expectNoCrash, expectOnlyJd, openWeek } from "./fleetWeekReconCheckHelpers";
import { TESTCOPY_API, TESTCOPY_DB_CONTAINER } from "./testcopySlot";

/**
 * Upload inputs when the week's tolls came from a T-Tag pull. The pull ends in the database exactly as on live,
 * and the real week calculator works the week out. The rules themselves (which weeks count) are in
 * supabase/tests/ttag_week_received_checks.sql.
 *
 * Every run uses its own ids; earlier runs' tags, receipts and problems are switched off.
 */
const ORG = "a7e50000-0000-4000-8000-000000000001";
const OWNER = "a7e50001-0000-4000-8000-000000000001";
const RUN = Date.now().toString(36);
const TAG = `tw-e2e-${RUN}`;

const sql = (query: string) =>
  execFileSync(
    "docker",
    ["exec", "-i", TESTCOPY_DB_CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-At"],
    { input: query, encoding: "utf8", timeout: 60_000 },
  ).trim();

/** Last full Monday to Sunday week, Jamaica time. */
const week = sql("SELECT date_trunc('week', now() AT TIME ZONE 'America/Jamaica')::date - 7");

/** The real week calculator, once, against this test copy. */
function calculate() {
  const key = execFileSync(
    "docker",
    ["exec", TESTCOPY_DB_CONTAINER.replace("supabase_db_", "supabase_edge_runtime_"), "printenv", "SUPABASE_SERVICE_ROLE_KEY"],
    { encoding: "utf8" },
  ).trim();
  // A fresh copy's first wake can end before the queue is empty.
  for (let i = 0; i < 4; i++) {
    execFileSync(
      "deno",
      ["run", "--allow-env", "--allow-net", "--allow-read", "--no-check", "scripts/recon-worker-local.ts"],
      { env: { ...process.env, SUPABASE_URL: TESTCOPY_API, SUPABASE_SERVICE_ROLE_KEY: key }, stdio: "pipe", timeout: 100_000 },
    );
    if (sql("SELECT count(*) FROM pgmq.q_recon_recompute") === "0") return;
  }
  throw new Error("The week calculator did not finish its queue");
}

function switchOffTestRows() {
  sql(`UPDATE fleet.toll_tags SET payload_json = payload_json || '{"status":"Inactive"}' WHERE id LIKE 'tw-e2e-%';
    UPDATE fleet.ttag_pull_runs SET problems = '[]' WHERE ticket_hash LIKE 'tw-e2e-%';
    UPDATE fleet.import_batches SET status = 'superseded'
      WHERE organization_id = '${ORG}' AND (type = 'ttag_pull' OR id LIKE 'tw-e2e-%');`);
}

/** A pull that read the week's first `days` days and the top-ups, then ended. */
function pull(days: number, ref: string) {
  const hash = `${TAG}-${ref}`;
  sql(`INSERT INTO fleet.ttag_pull_runs (id, organization_id, started_by, status, extension_version, ticket_hash, ticket_expires_at, tag_stats)
      VALUES (gen_random_uuid(), '${ORG}', '${OWNER}', 'reading', '1.0.0', '${hash}', now() + interval '1 hour', '{"${TAG}":{"block":true}}');
    INSERT INTO fleet.ttag_pull_days (organization_id, toll_tag_id, day, run_id, rows_seen)
      SELECT '${ORG}', '${TAG}', '${week}'::date + g, r.id, 0 FROM generate_series(0, ${days - 1}) g, fleet.ttag_pull_runs r
      WHERE r.ticket_hash = '${hash}' ON CONFLICT (toll_tag_id, day) DO NOTHING;
    UPDATE fleet.ttag_pull_runs SET status = 'done', finished_at = now() WHERE ticket_hash = '${hash}';`);
  calculate();
}

type CardId = "toll_usage" | "toll_topup";
const card = (page: Page, id: CardId) => page.getByTestId(`recon-source-${id}`);
const chip = (page: Page, id: CardId) => card(page, id).getByTestId("recon-source-chip");

async function openTolls(page: Page) {
  await openWeek(page, week, "sources");
  await page.getByTestId("recon-sources-pill-tolls").click();
  await expect(card(page, "toll_usage")).toBeVisible();
}

/** "15 tolls · J$5,970.00" from the saved receipt. */
function expectedLine(id: CardId): string {
  const [n, minor] = sql(`SELECT rows_committed, payload_json ->> 'amountMinor' FROM fleet.import_batches
    WHERE organization_id = '${ORG}' AND source_id = '${id}' AND type = 'ttag_pull' AND status = 'completed' AND week_keys[1] = '${week}'`).split("|");
  const noun = id === "toll_topup" ? "top-up" : "toll";
  if (n === "0") return `No ${noun}s this week`;
  const money = (Number(minor) / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });
  return `${n} ${noun}${n === "1" ? "" : "s"} · J$${money}`;
}

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  test.setTimeout(200_000);
  switchOffTestRows();
  sql(`INSERT INTO fleet.toll_tags (id, organization_id, tag_number, legacy_kv_id, payload_json, created_at)
      VALUES ('${TAG}', '${ORG}', '${TAG}', 'toll_tag:${TAG}', '{"provider":"T-Tag","status":"Active","tagNumber":"${TAG}","assignedVehicleId":"tw-car"}', '2026-01-01');
    INSERT INTO toll.tag_accounts (organization_id, provider, account_ref) VALUES ('${ORG}', 'transjam', '${TAG}');
    INSERT INTO toll.tag_topups (organization_id, tag_account_id, amount_minor, topped_up_on, week_key, source_ref)
      SELECT '${ORG}', id, 500000, '${week}'::date + 2, '${week}', '${TAG}-top' FROM toll.tag_accounts WHERE account_ref = '${TAG}';
    SELECT recon.ensure_ended_week_runs('${ORG}');
    -- Forget what an earlier run left on the saved screen.
    SELECT public.recon_enqueue_week_desk('${ORG}', 'rideshare', '${week}'::date, 0);`);
  pull(6, "six");
});
test.afterAll(switchOffTestRows);

test("1. Six of seven days pulled: both cards still ask for the file", async ({ page }) => {
  await openTolls(page);
  for (const id of ["toll_usage", "toll_topup"] as const) {
    await expect(chip(page, id)).toHaveText("Missing");
    await expect(card(page, id).getByRole("button", { name: "Upload statement" })).toBeVisible();
  }
});

test("2. The seventh day arrives: both cards are received from T-Tag, with the week's totals", async ({ page }, ti) => {
  test.setTimeout(200_000);
  pull(7, "seven");
  await openTolls(page);
  for (const id of ["toll_usage", "toll_topup"] as const) {
    await expect(chip(page, id)).toHaveText("Received");
    await expect(card(page, id)).toContainText(/Pulled from T-Tag \w{3} \d+ \w+, \d+:\d\d/);
    await expect(card(page, id)).toContainText("All 7 days in");
    await expect(card(page, id)).toContainText(expectedLine(id));
    await expect(card(page, id).getByRole("button", { name: /No activity|Skip this week|Upload statement/ })).toHaveCount(0);
    await expect(card(page, id).getByRole("button", { name: "Upload a file instead" })).toBeVisible();
  }
  await expect(page.getByTestId("recon-sources-toll-strip")).toContainText(/toll files received/);
  await expectOnlyJd(page);
  await expectNoCrash(page);
  await expectGoodLook(page, ti, "tolls received from T-Tag");
  await card(page, "toll_usage").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/ttag-received-${ti.project.name}.png` });
});

test("3. Reload and come back: still received", async ({ page }) => {
  await openTolls(page);
  await page.reload();
  await openTolls(page);
  await expect(chip(page, "toll_usage")).toHaveText("Received");
  await expect(chip(page, "toll_topup")).toHaveText("Received");
});

test("4. A toll the pull could not save is shown on the card and the strip", async ({ page }, ti) => {
  test.setTimeout(200_000);
  sql(`UPDATE fleet.ttag_pull_runs SET problems = jsonb_build_array(jsonb_build_object('tagNumber', '${TAG}', 'day', '${week}'::date, 'row', 1, 'reason', 'Plaza not known: X'))
      WHERE ticket_hash = '${TAG}-six';`);
  pull(7, "again");
  await openTolls(page);
  await expect(chip(page, "toll_usage")).toHaveText("Received");
  await expect(card(page, "toll_usage")).toContainText("1 row couldn't be used");
  await expect(card(page, "toll_topup")).not.toContainText("couldn't be used");
  await expect(page.getByTestId("recon-sources-toll-strip")).not.toContainText("No problems in the last read");
  await expectGoodLook(page, ti, "a toll the pull could not save");
});

test("5. A file uploaded later takes over from the pull", async ({ page }) => {
  sql(`UPDATE fleet.import_batches SET status = 'superseded'
      WHERE organization_id = '${ORG}' AND source_id = 'toll_usage' AND type = 'ttag_pull' AND week_keys[1] = '${week}';
    INSERT INTO fleet.import_batches (id, organization_id, legacy_kv_id, file_name, upload_date, status, type, source_id, coverage_start, coverage_end, week_keys, semantic_key, rows_committed)
    VALUES ('${TAG}-file', '${ORG}', 'batch:${TAG}-file', 'my-statement.csv', now(), 'completed', 'toll_usage', 'toll_usage',
      '${week}', '${week}'::date + 6, ARRAY['${week}'::date], 'toll:toll_usage:${ORG}:${week}:' || ('${week}'::date + 6), 3);`);
  await openTolls(page);
  await expect(card(page, "toll_usage")).toContainText("my-statement.csv");
  await expect(card(page, "toll_usage")).not.toContainText("Pulled from T-Tag");
  await expect(card(page, "toll_usage").getByRole("button", { name: "Replace file" })).toBeVisible();
});
