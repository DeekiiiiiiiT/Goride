// Run: NODE_PATH=node_modules node e2e/gas-cards-page-scenarios.cjs <screenshot folder in TEMP> [S01,S02,...]  (test copy must be running)
// Gas cards page scenarios on the LOCAL test copy only (run from the repo folder). Prints no secrets.
// The staff reader is stood in for by a page script that sends fake JAA rows to the real test server.
const { chromium } = require("@playwright/test");
const { createHmac } = require("node:crypto");
const { readFileSync, writeFileSync } = require("node:fs");
const { execFileSync } = require("node:child_process");

const OUT = process.argv[2];
const ONLY = process.argv[3] ? process.argv[3].split(",") : null;
// Test-copy slot (TESTCOPY_SLOT=a|b|c, default a), same numbers as e2e/testcopySlot.ts.
const SLOT = (process.env.TESTCOPY_SLOT || "a").trim().toLowerCase();
const BASE = `http://127.0.0.1:${{ a: 5181, b: 5191, c: 5201 }[SLOT]}`;
const API = `http://127.0.0.1:${{ a: 54321, b: 54421, c: 54521 }[SLOT]}`;
const FN = `${API}/functions/v1/fleet-fuel`;
const ORG = "a7e50000-0000-4000-8000-000000000001";
const env = readFileSync(`apps/fleet/.env.testcopy${SLOT === "a" ? "" : `-${SLOT}`}`, "utf8");
const ANON = env.match(/VITE_SUPABASE_PUBLISHABLE_KEY=(.*)/)[1].trim();
const DB_CONTAINER = SLOT === "a" ? "supabase_db_Goride" : `supabase_db_Goride_${SLOT}`;
const logins = JSON.parse(readFileSync(process.env.USERPROFILE + (SLOT === "a" ? "/.roam-testcopy/logins.json" : `/.roam-testcopy/logins-${SLOT}.json`), "utf8"));
const sql = (q) => execFileSync("docker", ["exec", "-i", DB_CONTAINER, "psql", "-U", "postgres", "-At", "-v", "ON_ERROR_STOP=1"], { input: q, encoding: "utf8" }).trim();
const DESKTOP = { width: 1440, height: 900 }, PHONE = { width: 393, height: 852 }, TABLET = { width: 820, height: 1180 };
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const FIREFOX = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";

function base32(s) { const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = 0, val = 0; const out = []; for (const ch of s.replace(/=+$/, "").toUpperCase()) { val = (val << 5) | a.indexOf(ch); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); }
function totp(secret) { const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000 / 30))); const mac = createHmac("sha1", base32(secret)).update(buf).digest(); const o = mac[mac.length - 1] & 0xf; return String((mac.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0"); }

const HEADER = "COMPANY_CODE,COMPANY_NAME,DEPARTMENT_NAME,CARD_CODE,LICENSE_NUMBER,VEHICLE_MODEL,RECEIPT_NUMBER,AMOUNT,TRANS_DATE,MILEAGE,FUEL_TYPE,DISPLAY_FUEL_AMOUNT,DISPLAY_FUEL_QUANTITY,DISPLAY_OIL_AMOUNT,DISPLAY_BATTERY_AMOUNT,DISPLAY_LABOUR_AMOUNT,DISPLAY_OTHER_AMOUNT,DISPLAY_BODY_PARTS_AMOUNT,DISPLAY_ENGINE_PARTS_AMOUNT,DISPLAY_TYRE_AMOUNT,VENDOR_NAME,DRIVER_REFERENCE_NUMBER,DRIVER_NAME,RESPONSE";
const line = (card, plate, key, amt, date, litres, vendor, resp) =>
  `00002920,DIGITAL GOODYS,UNKNOWN,${card},${plate},2019 TOYOTA ROOMY,${key},${amt},${date},0,${Number(litres) ? "E10-87" : "(None)"},${Number(litres) ? amt : 0},${litres},0,0,0,0,0,0,0,"${vendor}",00000100,TEST DRIVER,${resp}`;
const PULL_CSV = [HEADER,
  line("00002920RN0001", "5501HT", "ZZ7000000001", "5000.0000", "12/08/2026 10:38", "22.3", "HALF WAY TREE SERVICE", "APPROVAL"),
  line("00002920RN0002", "5502HT", "ZZ7000000002", "4200.0000", "12/09/2026 09:00", "18.0", "PORTMORE PUMPS", "APPROVAL"),
  line("00002920RN0001", "5501HT", "ZZ7000000003", "4000.0000", "12/10/2026 09:00", "15", "PORTMORE PUMPS", "COMPANY LIMIT EXCEEDED"),
  line("00002920RN0001", "5501HT", "2026120000070000RN0001", "404.8000", "12/01/2026 00:00", "0", "CARD SERVICE FEE", "APPROVAL"),
  line("00002920RN7777", "7777JM", "ZZ7000000004", "3000.0000", "12/11/2026 12:00", "13.1", "MAY PEN FUELS", "APPROVAL"),
].join("\r\n") + "\r\n";
const UPLOAD_CSV = [HEADER,
  line("00002920RN0002", "5502HT", "ZZ7100000001", "3500.0000", "12/15/2026 08:10", "15.2", "SPANISH TOWN ROAD", "APPROVAL"),
  line("00002920RN0002", "5502HT", "ZZ7100000002", "2600.0000", "12/16/2026 08:10", "11.0", "SPANISH TOWN ROAD", "APPROVAL"),
  line("00002920RN8888", "8888JM", "ZZ7100000003", "2900.0000", "12/17/2026 18:40", "12.6", "OCHO RIOS FUELS", "APPROVAL"),
].join("\r\n") + "\r\n";
writeFileSync(`${OUT}/upload.csv`, UPLOAD_CSV);
writeFileSync(`${OUT}/upload.xlsx.csv`, UPLOAD_CSV);

/** Stand-in for the staff reader. window.__jaa = { present, busy, stale, mode: 'done'|'hang'|'stop:<reason>' } */
function bridgeScript(opts) {
  return `(() => {
    window.__jaa = ${JSON.stringify(opts)};
    const post = (type, extra) => window.postMessage({ channel: "roam-staff", type, ...extra }, location.origin);
    window.addEventListener("message", async (e) => {
      const m = e.data; const o = window.__jaa;
      if (!m || m.channel !== "roam-staff" || e.source !== window) return;
      if (m.type === "ROAM_STAFF_PING" && o.present) post("ROAM_STAFF_PONG", { version: o.version || "1.0.0", busy: !!o.busy, stale: !!o.stale });
      if (m.type === "ROAM_STAFF_JAA_CANCEL") window.__cancelled = true;
      if (m.type === "ROAM_STAFF_JAA_OPEN") window.__opened = (window.__opened || 0) + 1;
      if (m.type !== "ROAM_STAFF_JAA_START") return;
      const p = m.payload; window.__start = p;
      post("ROAM_STAFF_RESPONSE", { requestId: m.requestId, response: { ok: true } });
      if (o.mode === "hang") return;
      const H = { apikey: p.publicKey, "Content-Type": "application/json", "X-JAA-Pull-Ticket": p.ticket };
      const api = (path, body) => fetch(p.apiBase + "/fleet-fuel" + path, { method: "POST", headers: H, body: JSON.stringify(body) });
      await new Promise((r) => setTimeout(r, 700));
      post("ROAM_STAFF_EVENT", { phase: "sign_in_done", runId: p.runId });
      if (o.mode && o.mode.startsWith("stop:")) {
        const reason = o.mode.slice(5);
        await api("/jaa-pull/finish", { runId: p.runId, status: "failed", reason });
        post("ROAM_STAFF_RESULT", { runId: p.runId, status: "failed", reason });
        return;
      }
      post("ROAM_STAFF_EVENT", { phase: "reading", runId: p.runId, step: 1, steps: 1, label: "Reading 7 – 20 Dec" });
      await new Promise((r) => setTimeout(r, 700));
      await api("/jaa-pull/rows", { runId: p.runId, part: 1, csv: o.csv });
      post("ROAM_STAFF_EVENT", { phase: "saving", runId: p.runId });
      await api("/jaa-pull/finish", { runId: p.runId, status: "done" });
      post("ROAM_STAFF_RESULT", { runId: p.runId, status: "done" });
    });
  })();`;
}

const results = [];
let browser, adminState;
async function session({ vp = DESKTOP, ua, bridge = { present: true, mode: "done", csv: PULL_CSV } } = {}) {
  const ctx = await browser.newContext({ viewport: vp, storageState: adminState, deviceScaleFactor: vp.width < 500 ? 2 : 1, userAgent: ua || (vp.width < 500 ? IPHONE : undefined) });
  if (bridge) await ctx.addInitScript(bridgeScript(bridge));
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 200)); });
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  return { page, ctx, errors };
}
const tab = (page, name) => page.getByTestId("gc-tabs").getByRole("button", { name: new RegExp("^" + name) }).click();
async function open(page, path = page.viewportSize().width < 768 ? "/admin/gas-cards" : "/admin/gas-cards/by-hand") {
  await page.goto(BASE + path);
  await page.getByTestId("jaa-page").waitFor({ timeout: 30000 });
  await page.waitForFunction(() => !document.querySelector('[aria-label="Loading"]'), null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1200);
}
async function scenario(id, name, fn) {
  if (ONLY && !ONLY.includes(id)) return;
  const s = { id, name, ok: true, notes: [] };
  const expect = (cond, what) => { if (!cond) { s.ok = false; s.notes.push("FAIL: " + what); } };
  let sess;
  try {
    sess = await fn(expect, (o) => session(o).then((x) => (sess = x)));
    if (sess && sess.errors.length) { s.ok = false; s.notes.push("console: " + sess.errors.slice(0, 3).join(" | ")); }
  } catch (e) {
    s.ok = false; s.notes.push("ERROR: " + String(e.message || e).split("\n")[0].slice(0, 300));
  }
  if (sess) {
    try { await sess.page.screenshot({ path: `${OUT}/${id}.png`, fullPage: true }); } catch {}
    await sess.ctx.close().catch(() => {});
  }
  results.push(s);
  console.log(`${s.ok ? "PASS" : "FAIL"} ${id} ${name}${s.notes.length ? "\n     " + s.notes.join("\n     ") : ""}`);
}
const text = async (page, id) => ((await page.getByTestId(id).first().innerText().catch(() => "")) || "").replace(/\s+/g, " ");

function resetData() {
  sql(`begin;
    delete from fleet.jaa_pull_parts; delete from fleet.jaa_pull_runs; delete from fleet.jaa_txn_keys where company_code='00002920';
    update fleet.jaa_pull_settings set enabled=true, min_gap_minutes=60, max_per_day=4, max_days_per_pull=92, min_extension_version='1.0.0';
    delete from fleet.fuel_entries where payload_json->'metadata'->>'jaaImportId' in (select key from public.kv_store_37f42386 where key like 'jaa_csv_import:%' and key <> 'jaa_csv_import:tc-jaa-upload-1')
      or payload_json->'metadata'->>'jaaReceipt' like 'ZZ7%' or payload_json->>'transactionId' like 'ZZ7%';
    delete from public.kv_store_37f42386 where (key like 'jaa_csv_import:%' and key <> 'jaa_csv_import:tc-jaa-upload-1') or key like 'jaa_unmatched:%' or key like 'jaa_card_fee:%';
    delete from fleet.fuel_cards where payload_json->>'cardNumber' in ('00002920RN7777','00002920RN8888');
    commit;`);
}
const backdateRuns = () => sql(`update fleet.jaa_pull_runs set started_at = started_at - interval '3 hours', finished_at = finished_at - interval '3 hours';`);

async function signInAdmin() {
  const ctx = await browser.newContext({ viewport: DESKTOP });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/admin`);
  await page.locator('input[type="email"]').fill(logins.accounts.dominionOwner.email);
  await page.locator('input[type="password"]').fill(logins.accounts.dominionOwner.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText("Authenticator code").waitFor({ timeout: 20000 });
  await page.getByPlaceholder("6-digit code").fill(totp(logins.dominionTotpSecret));
  await page.getByRole("button", { name: "Continue" }).first().click();
  await page.getByRole("button", { name: /Gas cards/i }).waitFor({ timeout: 30000 });
  adminState = await ctx.storageState();
  await ctx.close();
}

(async () => {
  browser = await chromium.launch({ headless: true });
  await signInAdmin();
  resetData();

  await scenario("S01", "first visit: never pulled, last upload, account chip, pull ready", async (expect, mk) => {
    const s = await mk(); await open(s.page);
    expect((await text(s.page, "jaa-status")).includes("Never pulled. Last statement upload: Sun 6 Dec."), "status words");
    expect(await s.page.getByText("DIGITAL GOODYS [00002920]").first().isVisible(), "account chip");
    expect(await s.page.getByTestId("jaa-pull-button").isEnabled(), "pull button enabled");
    expect(!(await s.page.getByTestId("jaa-extension-missing").count()), "no missing-reader panel");
    return s;
  });

  await scenario("S02", "no staff reader: panel, greyed pull, How to add it", async (expect, mk) => {
    const s = await mk({ bridge: { present: false } }); await open(s.page);
    expect(await s.page.getByTestId("jaa-extension-missing").isVisible(), "missing panel");
    expect(await s.page.getByText("Add the Roam staff reader").first().isVisible(), "exact words");
    expect(await s.page.getByTestId("jaa-pull-button").isDisabled(), "pull greyed");
    await s.page.getByRole("button", { name: "How to add it" }).click();
    expect(await s.page.getByText("Load unpacked").isVisible(), "how-to steps open");
    return s;
  });

  await scenario("S03", "Firefox on a computer: greyed with Chrome/Edge reason", async (expect, mk) => {
    const s = await mk({ ua: FIREFOX }); await open(s.page);
    expect(await s.page.getByTestId("jaa-pull-button").isDisabled(), "pull greyed");
    expect((await text(s.page, "jaa-pull-reason")).includes("Needs Chrome or Edge on a computer."), "reason words");
    return s;
  });

  await scenario("S04", "pull done: progress, summary (fleet, fee, card not in Roam, weeks), lists update", async (expect, mk) => {
    const s = await mk(); await open(s.page);
    await s.page.getByTestId("jaa-pull-button").click();
    await s.page.getByTestId("jaa-progress").waitFor({ timeout: 10000 });
    expect(await s.page.getByText("Sign in to Advance Fleet Card in the tab we opened").isVisible(), "sign-in step words");
    const start = await s.page.evaluate(() => window.__start);
    expect(start && start.rowCap === 200 && /functions\/v1$/.test(start.apiBase) && start.companyCodes.includes("00002920"), "start payload");
    await s.page.getByTestId("jaa-summary").waitFor({ timeout: 60000 });
    const sum = await text(s.page, "jaa-summary");
    expect(sum.includes("Pull done"), "summary title");
    expect((await s.page.getByTestId("jaa-summary-fleet").count()) === 1, "one fleet row");
    expect(sum.includes("2 new fills") || sum.includes("2 new"), "2 new fills: " + sum.slice(0, 200));
    expect(sum.includes("1 declined"), "1 declined");
    expect(await s.page.getByTestId("jaa-summary-fees").isVisible(), "card fee section");
    expect(sum.includes("7777"), "card not in Roam shown");
    expect(await s.page.getByTestId("jaa-summary-weeks").isVisible(), "weeks received");
    // A pull always ends yesterday, Jamaica time (UTC-5).
    const y = new Date(Date.now() - 29 * 3600e3), part = (o) => y.toLocaleDateString("en-GB", { timeZone: "UTC", ...o });
    const upTo = `Pulled up to ${part({ weekday: "short" })} ${y.getUTCDate()} ${part({ month: "short" })}`;
    expect((await text(s.page, "jaa-status")).startsWith(upTo), "status pulled up to: " + (await text(s.page, "jaa-status")));
    await tab(s.page, "Overview");
    expect((await s.page.getByTestId("jaa-unmatched-row").count()) === 1, "one waiting row");
    expect((await text(s.page, "jaa-unmatched")).includes("7777JM"), "plate on waiting row");
    await tab(s.page, "By hand");
    expect((await s.page.getByTestId("jaa-log-row").count()) === 1 && (await text(s.page, "jaa-log")).includes("Done"), "log row done");
    await tab(s.page, "History");
    expect((await text(s.page, "jaa-imports")).includes("Pull"), "pull import listed");
    await tab(s.page, "By hand");
    await s.page.getByTestId("jaa-done").click();
    expect(!(await s.page.getByTestId("jaa-summary").count()), "Done closes summary");
    return s;
  });

  await scenario("S05", "second pull right away: Next pull at …", async (expect, mk) => {
    const s = await mk(); await open(s.page);
    expect(await s.page.getByTestId("jaa-pull-button").isDisabled(), "pull greyed while waiting");
    expect((await text(s.page, "jaa-pull-reason")).startsWith("Next pull at "), "reason words: " + (await text(s.page, "jaa-pull-reason")));
    return s;
  });

  await scenario("S06", "cancel while signing in: nothing saved, log shows Cancelled", async (expect, mk) => {
    backdateRuns();
    const s = await mk({ bridge: { present: true, mode: "hang" } }); await open(s.page);
    await s.page.getByTestId("jaa-pull-button").click();
    await s.page.getByTestId("jaa-progress").waitFor({ timeout: 10000 });
    await s.page.getByTestId("jaa-open-again").click();
    await s.page.waitForTimeout(300);
    expect((await s.page.evaluate(() => window.__opened)) === 1, "Open it again sends OPEN");
    await s.page.getByTestId("jaa-cancel").click();
    await s.page.getByTestId("jaa-problem").waitFor({ timeout: 10000 });
    expect((await s.page.getByTestId("jaa-problem").getAttribute("data-reason")) === "cancelled", "reason cancelled");
    expect((await text(s.page, "jaa-problem")).includes("Pull cancelled. Nothing was saved."), "cancel words");
    expect(await s.page.evaluate(() => window.__cancelled === true), "CANCEL sent to reader");
    await s.page.reload(); await s.page.getByTestId("jaa-log-row").first().waitFor();
    expect((await text(s.page, "jaa-log")).includes("Cancelled"), "log shows Cancelled");
    return s;
  });

  for (const [id, reason, words, action] of [
    ["S07", "wrong_account", "Signed in to a different JAA account.", "Try again"],
    ["S08", "site_changed", "Advance Fleet Card has changed its website. Use Upload statement instead.", "Upload statement instead"],
    ["S09", "site_down", "Advance Fleet Card isn't answering. Try again later.", "Try again"],
    ["S10", "signed_out", "Advance Fleet Card signed you out. Saved lines are kept.", "Try again"],
    ["S11", "export_incomplete", "The export wasn't complete, so nothing was saved.", "Upload statement instead"],
  ]) {
    await scenario(id, `reader stops (${reason}): message + one button`, async (expect, mk) => {
      backdateRuns();
      sql(`update fleet.jaa_pull_settings set max_per_day = 50;`);
      const s = await mk({ bridge: { present: true, mode: `stop:${reason}` } }); await open(s.page);
      await s.page.getByTestId("jaa-pull-button").click();
      await s.page.getByTestId("jaa-problem").waitFor({ timeout: 20000 });
      expect((await s.page.getByTestId("jaa-problem").getAttribute("data-reason")) === reason, "data-reason");
      expect((await text(s.page, "jaa-problem")).includes(words), "words");
      expect((await text(s.page, "jaa-problem-action")) === action, "button: " + (await text(s.page, "jaa-problem-action")));
      if (action === "Upload statement instead") {
        await s.page.getByTestId("jaa-problem-action").click();
        expect(await s.page.getByRole("dialog", { name: "Upload statement" }).isVisible(), "upload opens");
      }
      return s;
    });
  }

  await scenario("S12", "paused: greyed with paused words", async (expect, mk) => {
    sql(`update fleet.jaa_pull_settings set enabled = false;`);
    const s = await mk(); await open(s.page);
    expect(await s.page.getByTestId("jaa-pull-button").isDisabled(), "greyed");
    expect((await text(s.page, "jaa-pull-reason")).includes("Pulls from Advance Fleet Card are paused."), "words");
    sql(`update fleet.jaa_pull_settings set enabled = true;`);
    return s;
  });

  await scenario("S13", "reader too old: Update the Roam staff reader", async (expect, mk) => {
    backdateRuns();
    const s = await mk({ bridge: { present: true, version: "0.9.0", mode: "done", csv: PULL_CSV } }); await open(s.page);
    await s.page.getByTestId("jaa-pull-button").click();
    await s.page.getByTestId("jaa-problem").waitFor({ timeout: 10000 });
    expect((await text(s.page, "jaa-problem")).includes("Update the Roam staff reader to keep pulling."), "words");
    await s.page.getByTestId("jaa-problem-action").click();
    expect(await s.page.getByText("Update the Roam staff reader", { exact: true }).isVisible(), "update steps open");
    return s;
  });

  await scenario("S14", "reader busy: wait message", async (expect, mk) => {
    const s = await mk({ bridge: { present: true, busy: true } }); await open(s.page);
    await s.page.getByTestId("jaa-pull-button").click();
    await s.page.getByTestId("jaa-problem").waitFor({ timeout: 10000 });
    expect((await s.page.getByTestId("jaa-problem").getAttribute("data-reason")) === "extension_busy", "reason busy");
    return s;
  });

  await scenario("S15", "settings: no change greyed, bad number error, good save", async (expect, mk) => {
    const s = await mk(); await open(s.page);
    expect(await s.page.getByTestId("jaa-settings-save").isDisabled(), "greyed with no changes");
    await s.page.getByTestId("jaa-set-per-day").fill("99");
    await s.page.getByTestId("jaa-settings-save").click();
    await s.page.getByText("Enter a whole number from 1 to 50.").waitFor({ timeout: 10000 });
    await s.page.getByTestId("jaa-set-per-day").fill("6");
    await s.page.getByTestId("jaa-set-gap").fill("30");
    await s.page.getByTestId("jaa-settings-save").click();
    await s.page.getByText("Pull settings saved.").waitFor({ timeout: 10000 });
    expect(sql(`select min_gap_minutes||'/'||max_per_day from fleet.jaa_pull_settings`) === "30/6", "saved in DB");
    expect(await s.page.waitForFunction(() => document.querySelector("[data-testid=jaa-page]").innerText.includes("of 6 pulls used today"), null, { timeout: 10000 }).then(() => true, () => false), "status uses new per-day");
    sql(`update fleet.jaa_pull_settings set min_gap_minutes = 60, max_per_day = 50;`);
    return s;
  });

  await scenario("S16", "Retry with no card: still waiting", async (expect, mk) => {
    const s = await mk(); await open(s.page);
    await tab(s.page, "Overview");
    await s.page.getByTestId("jaa-retry").first().click();
    await s.page.getByTestId("jaa-note").waitFor({ timeout: 15000 });
    expect((await text(s.page, "jaa-note")).includes("still isn't in Roam"), "note words: " + (await text(s.page, "jaa-note")));
    expect((await s.page.getByTestId("jaa-unmatched-row").count()) === 1, "row stays");
    return s;
  });

  await scenario("S17", "Add card: fleet + car, fill brought in, row gone", async (expect, mk) => {
    const s = await mk(); await open(s.page);
    await tab(s.page, "Overview");
    await s.page.getByTestId("jaa-unmatched").getByTestId("jaa-add-card").first().click();
    const dlg = s.page.getByRole("dialog");
    expect((await dlg.innerText()).includes("1 fill waiting"), "waiting count in dialog");
    await dlg.getByLabel("Fleet").selectOption(ORG);
    await s.page.waitForFunction(() => document.querySelectorAll('select[aria-label="Car"] option').length > 1, null, { timeout: 15000 });
    await dlg.getByLabel("Car").selectOption({ index: 1 });
    await dlg.getByRole("button", { name: /Add card and bring in 1 fill/ }).click();
    await s.page.getByTestId("jaa-note").waitFor({ timeout: 20000 });
    expect((await text(s.page, "jaa-note")).includes("1 fill brought in"), "note: " + (await text(s.page, "jaa-note")));
    await s.page.waitForTimeout(1000);
    expect(!(await s.page.getByTestId("jaa-unmatched-row").count()), "no waiting rows");
    return s;
  });

  await scenario("S18", "upload Transactions csv: check, untick card, save, summary", async (expect, mk) => {
    const s = await mk(); await open(s.page);
    await s.page.getByTestId("jaa-upload-button").click();
    await s.page.locator('input[type="file"]').setInputFiles(`${OUT}/upload.csv`);
    await s.page.getByRole("button", { name: "Check file" }).click();
    await s.page.getByTestId("jaa-upload-preview").waitFor({ timeout: 20000 });
    const pv = await text(s.page, "jaa-upload-preview");
    expect(pv.includes("Nothing saved yet"), "nothing saved chip");
    expect((await s.page.getByTestId("jaa-upload-row").count()) === 1, "one unmatched row");
    expect(pv.includes("Save 3 lines"), "save count 3: " + pv.slice(-80));
    await s.page.getByTestId("jaa-upload-row").locator('input[type="checkbox"]').uncheck();
    expect((await text(s.page, "jaa-upload-save")) === "Save 2 lines", "save count drops");
    await s.page.getByTestId("jaa-upload-save").click();
    await s.page.getByTestId("jaa-summary").waitFor({ timeout: 30000 });
    expect((await text(s.page, "jaa-summary")).includes("Upload saved"), "upload summary");
    await tab(s.page, "Overview");
    expect(!(await s.page.getByTestId("jaa-unmatched-row").count()), "unticked line not waiting");
    await tab(s.page, "History");
    expect((await text(s.page, "jaa-imports")).includes("Test Platform Owner"), "import shows the staff name");
    return s;
  });

  await scenario("S19", "upload the same file again: everything already in Roam", async (expect, mk) => {
    const s = await mk(); await open(s.page);
    await s.page.getByTestId("jaa-upload-button").click();
    await s.page.locator('input[type="file"]').setInputFiles(`${OUT}/upload.csv`);
    await s.page.getByRole("button", { name: "Check file" }).click();
    await s.page.getByTestId("jaa-upload-preview").waitFor({ timeout: 20000 });
    const pv = await text(s.page, "jaa-upload-preview");
    expect(/2 Already in Roam/.test(pv), "2 already in Roam: " + pv.slice(0, 200));
    await s.page.getByTestId("jaa-upload-row").locator('input[type="checkbox"]').uncheck();
    expect(await s.page.getByTestId("jaa-upload-save").isDisabled(), "nothing new to save");
    return s;
  });

  await scenario("S20", "wrong file for the kind: plain message", async (expect, mk) => {
    const s = await mk(); await open(s.page);
    await s.page.getByTestId("jaa-upload-button").click();
    await s.page.locator('[data-kind="statement_details"]').click();
    await s.page.locator('input[type="file"]').setInputFiles(`${OUT}/upload.csv`);
    await s.page.getByRole("button", { name: "Check file" }).click();
    await s.page.getByRole("alert").waitFor({ timeout: 10000 });
    expect((await s.page.getByRole("alert").innerText()).includes("isn't an Excel file"), "message");
    return s;
  });

  await scenario("S21", "remove the pull import: confirm list, removed, status back", async (expect, mk) => {
    const s = await mk(); await open(s.page);
    await tab(s.page, "History");
    const row = s.page.getByTestId("jaa-import-row").filter({ hasText: "Pull" }).first();
    await row.getByTestId("jaa-remove-import").click();
    const dlg = s.page.getByRole("dialog");
    expect((await dlg.innerText()).includes("This removes:") && (await dlg.innerText()).includes("Cards and card fees stay in Roam."), "confirm words");
    await s.page.getByTestId("jaa-remove-confirm").click();
    await s.page.getByText("Import removed.").waitFor({ timeout: 20000 });
    await s.page.waitForTimeout(1500);
    expect(!(await s.page.getByTestId("jaa-import-row").filter({ hasText: "Pull" }).count()), "pull import gone");
    await tab(s.page, "By hand");
    expect((await text(s.page, "jaa-status")).includes("Never pulled"), "pulled-up-to reset: " + (await text(s.page, "jaa-status")));
    return s;
  });

  await scenario("S22", "a pull read while the page was closed is saved on next visit", async (expect, mk) => {
    backdateRuns();
    const s = await mk(); await open(s.page);
    // Start through the page, but close before the import: the reader finishes on the server side only.
    await s.page.evaluate(() => { window.__jaa.mode = "done"; });
    const ctx2 = s.ctx;
    await s.page.route("**/jaa-pull/*/import", (r) => r.abort());
    await s.page.getByTestId("jaa-pull-button").click();
    await s.page.waitForTimeout(4000);
    await s.page.unroute("**/jaa-pull/*/import");
    const p2 = await ctx2.newPage();
    await s.page.close();
    s.page = p2;
    await open(p2);
    await p2.getByTestId("jaa-summary").waitFor({ timeout: 60000 });
    expect((await text(p2, "jaa-status")).startsWith("Pulled up to"), "imported on reopen");
    return s;
  });

  await scenario("S23", "couldn't load: error card with Try again", async (expect, mk) => {
    const s = await mk();
    await s.page.route("**/jaa-pull/status", (r) => r.fulfill({ status: 500, body: "{}" }));
    await s.page.goto(BASE + "/admin/gas-cards/by-hand");
    await s.page.getByText("Couldn't load gas cards").waitFor({ timeout: 20000 });
    await s.page.unroute("**/jaa-pull/status");
    await s.page.getByRole("button", { name: "Try again" }).click();
    await s.page.getByTestId("jaa-status").waitFor({ timeout: 20000 });
    s.errors.length = 0;
    return s;
  });

  await scenario("S24", "phone: the pull lives in the Pull log with its computer-only note; upload is behind ⋯", async (expect, mk) => {
    const s = await mk({ vp: PHONE }); await open(s.page);
    expect(!(await s.page.locator("aside").first().isVisible().catch(() => false)), "no sidebar");
    await s.page.getByTestId("jaa-more").click();
    for (const w of ["Upload statement", "JAA login", "Card fee", "Imports", "Pull settings", "Pull log"]) expect(await s.page.getByRole("dialog").getByText(w, { exact: true }).isVisible(), "more: " + w);
    await s.page.getByRole("dialog").getByText("Pull log", { exact: true }).click();
    await s.page.waitForURL(/gas-cards\/log/);
    expect(await s.page.getByTestId("jaa-phone-computer-only").isVisible(), "computer-only note");
    expect(await s.page.getByTestId("jaa-pull-button").isDisabled(), "pull greyed");
    expect((await s.page.getByTestId("jaa-log-row").count()) >= 1, "log cards");
    await s.page.getByRole("button", { name: "Back" }).click();
    await s.page.waitForURL(/gas-cards$/);
    return s;
  });

  await scenario("S25", "phone imports + settings screens", async (expect, mk) => {
    const s = await mk({ vp: PHONE }); await open(s.page, "/admin/gas-cards/imports");
    expect((await s.page.getByTestId("jaa-import-row").count()) >= 1, "import cards");
    await s.page.getByTestId("jaa-remove-import").first().click();
    expect(await s.page.getByRole("dialog", { name: "Remove this import?" }).isVisible(), "remove sheet");
    await s.page.getByRole("button", { name: "Keep it" }).click();
    await open(s.page, "/admin/gas-cards/settings");
    expect(await s.page.getByTestId("jaa-set-enabled").isVisible(), "settings screen");
    expect(await s.page.getByTestId("jaa-settings-save").isDisabled(), "save greyed");
    return s;
  });

  await scenario("S26", "phone upload in two steps", async (expect, mk) => {
    sql(`delete from fleet.fuel_entries where payload_json->>'transactionId' like 'ZZ71%' or payload_json->'metadata'->>'jaaReceipt' like 'ZZ71%';`);
    const s = await mk({ vp: PHONE }); await open(s.page);
    await s.page.getByTestId("jaa-more").click();
    await s.page.getByRole("dialog").getByText("Upload statement", { exact: true }).click();
    await s.page.waitForURL(/gas-cards\/upload/);
    await s.page.locator('input[type="file"]').setInputFiles(`${OUT}/upload.csv`);
    await s.page.getByRole("button", { name: "Check file" }).click();
    await s.page.getByTestId("jaa-upload-preview").waitFor({ timeout: 20000 });
    await s.page.getByRole("button", { name: "Back" }).click();
    expect(await s.page.getByRole("button", { name: "Check file" }).isVisible(), "back to step 1");
    return s;
  });

  await scenario("S27", "phone menu drawer + tablet keeps desktop", async (expect, mk) => {
    const s = await mk({ vp: PHONE }); await open(s.page);
    await s.page.getByRole("button", { name: "Open the menu" }).click();
    expect(await s.page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: "Gas cards" }).isVisible(), "drawer shows menu");
    await s.page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: "Trackers" }).click();
    await s.page.waitForURL(/admin\/trackers/);
    const t = await mk({ vp: TABLET }); await open(t.page);
    expect(await t.page.getByRole("button", { name: "Pull from Advance Fleet Card" }).isVisible(), "tablet page");
    expect(!(await t.page.getByRole("button", { name: "Open the menu" }).count()), "tablet uses desktop frame");
    await s.ctx.close();
    return t;
  });

  await scenario("S28", "fee kept from a pull + the same fee under another number in an upload: already in Roam, fills-only weeks", async (expect, mk) => {
    // S22 saved a pull whose fee (RN0001, Dec, 404.80) is kept; this file names it FEE-… like Statement details.
    const csv = [HEADER,
      line("00002920RN0001", "5501HT", "FEE-00002920RN0001-2026-12-01-CARDSERVICEFEE", "404.8000", "12/01/2026 00:00", "0", "CARD SERVICE FEE", "APPROVAL"),
      line("00002920RN0002", "5502HT", "ZZ7200000001", "3100.0000", "12/18/2026 08:10", "13.0", "SPANISH TOWN ROAD", "APPROVAL"),
    ].join("\r\n") + "\r\n";
    writeFileSync(`${OUT}/fee.csv`, csv);
    const s = await mk(); await open(s.page);
    await s.page.getByTestId("jaa-upload-button").click();
    await s.page.locator('input[type="file"]').setInputFiles(`${OUT}/fee.csv`);
    await s.page.getByRole("button", { name: "Check file" }).click();
    await s.page.getByTestId("jaa-upload-preview").waitFor({ timeout: 20000 });
    const pv = await text(s.page, "jaa-upload-preview");
    expect(/1 Already in Roam/.test(pv), "fee twin counted as already in Roam: " + pv.slice(0, 160));
    expect(!pv.includes("card fee"), "no new card fee");
    expect(pv.includes("Fri 18 Dec 2026") || pv.includes("18 Dec 2026"), "header dates from fills only: " + pv.slice(0, 160));
    await s.page.getByTestId("jaa-upload-save").click();
    await s.page.getByTestId("jaa-summary").waitFor({ timeout: 30000 });
    const sum = await text(s.page, "jaa-summary");
    expect(!sum.includes("30 Nov"), "week of the fee date not received");
    expect(!(await s.page.getByTestId("jaa-summary-fees").count()), "no fee section");
    expect(Number(sql(`select count(*) from public.kv_store_37f42386 where key like 'jaa_card_fee:%'`)) === 1, "still one kept fee");
    return s;
  });

  await scenario("S29", "two import calls at once: second waits (busy), part saved once", async (expect) => {
    sql(`begin;
      delete from fleet.jaa_pull_parts; delete from fleet.jaa_pull_runs where status not in ('done','stopped','failed');
      insert into fleet.jaa_pull_runs (id, started_by, from_date, to_date, company_codes, extension_version, ticket_hash, ticket_expires_at, status)
        values ('22222222-3333-4444-8555-666666666666', (select started_by from fleet.jaa_pull_runs limit 1), '2026-12-14', '2026-12-20', '{00002920}', '1.0.0', 'x', now() + interval '10 minutes', 'read');
      insert into fleet.jaa_pull_parts (run_id, part, csv, row_count) values ('22222222-3333-4444-8555-666666666666', 1, 'x', 1);
      commit;`);
    const a = sql(`select public.jaa_pull_next_part('22222222-3333-4444-8555-666666666666')->'part'->>'part'`);
    const b = sql(`select public.jaa_pull_next_part('22222222-3333-4444-8555-666666666666')->>'error'`);
    expect(a === "1", "first call gets part 1");
    expect(b === "JAA_IMPORT_BUSY", "second call told busy: " + b);
    sql(`delete from fleet.jaa_pull_runs where id = '22222222-3333-4444-8555-666666666666'`);
    return null;
  });

  await scenario("S30", "pull starting mid-week after an earlier pull: the split week is received", async (expect, mk) => {
    resetData();
    sql(`update fleet.jaa_pull_settings set max_per_day = 50;
      insert into fleet.jaa_pull_runs (started_by, from_date, to_date, company_codes, extension_version, ticket_hash, ticket_expires_at, status, started_at, finished_at)
      values ((select id from auth.users where email like 'testdominion-owner%' limit 1), '2026-12-07', '2026-12-12', '{00002920}', '1.0.0', 'y', now(), 'done', now() - interval '5 hours', now() - interval '5 hours');`);
    const s = await mk(); await open(s.page);
    await s.page.getByTestId("jaa-pull-button").click();
    await s.page.getByTestId("jaa-summary").waitFor({ timeout: 60000 });
    const run = sql(`select from_date || ' ' || (summary->'result'->'weeks')::text from fleet.jaa_pull_runs where status = 'done' order by started_at desc limit 1`);
    expect(run.startsWith("2026-12-09"), "pull starts mid-week (Wed 9): " + run);
    expect(run.includes("2026-12-07") && run.includes("2026-12-14"), "weeks 7 and 14 received: " + run);
    return s;
  });

  resetData();
  const pass = results.filter((r) => r.ok).length;
  console.log(`\n${pass} of ${results.length} scenarios pass`);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
