/** Bank links, the fuel check before a week closes, and which routes refuse a closed week. */
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { FakeDatabase } from "./fake_database.testkit.ts";
import { storedRecordWeeks } from "./trip_week_guard.ts";
import { loadUsedLinks, usedLinksTestHooks } from "./bank_line_matching.ts";
import { billBankAmount } from "./bank_cards_routes.ts";
import { fuelAccountsBlocker, fuelEventsMissingAccounts } from "./fuel_event_accounts.ts";

Deno.test("every used bank link is read, not only the first 1,000", async () => {
  const all = Array.from({ length: 2500 }, (_, i) => ({ id: String(i).padStart(6, "0"), link_type: "expense_doc", link_id: `d${i}` }));
  const real = usedLinksTestHooks.readPage;
  usedLinksTestHooks.readPage = (_org, after) => Promise.resolve(all.filter((r) => r.id > after).slice(0, 1000));
  try {
    const used = await loadUsedLinks("org");
    assertEquals([used.size, used.has("expense_doc:d2499")], [2500, true]);
  } finally {
    usedLinksTestHooks.readPage = real;
  }
});

Deno.test("a bank line is compared with what was paid for the bill", () => {
  const bill = { netAmount: 10000, grossAmount: 10000 };
  assertEquals(billBankAmount(bill, [], -10000), 10000);
  assertEquals(billBankAmount({ grossAmount: 9000 }, [], -9000), 9000);
  assertEquals(billBankAmount(bill, [{ amount: 4000 }, { amount: 6000 }], -6000), 6000);
  assertEquals(billBankAmount(bill, [{ amount: 4000 }, { amount: 1000 }], -9999), 5000);
});

const event = (extra: Record<string, unknown>) => ({
  id: "e", driver_id: "d1", period_anchor: "2026-11-02", event_type: "fuel_charge", amount_minor: 500,
  debit_account_key: "a", credit_account_key: "b", ...extra,
});

Deno.test("fuel events: only real money without its accounts holds a week", () => {
  assertEquals(fuelEventsMissingAccounts([
    event({}),
    event({ event_type: "fuel_finalized", amount_minor: 0, debit_account_key: null, credit_account_key: null }),
    event({ event_type: "toll_charge", debit_account_key: null }),
  ]).length, 0);
  assertEquals(fuelEventsMissingAccounts([event({ credit_account_key: null })]).length, 1);
});

Deno.test("a fuel check that could not run holds the week instead of passing", async () => {
  const answer = (r: unknown) => ({ rpc: () => Promise.resolve(r) }) as unknown as Parameters<typeof fuelAccountsBlocker>[0];
  assertEquals(await fuelAccountsBlocker(answer({ data: [event({})], error: null }), "d1", "2026-11-02"), null);
  const failed = await fuelAccountsBlocker(answer({ data: null, error: { message: "column does not exist" } }), "d1", "2026-11-02");
  assertEquals([failed?.severity, failed?.message], ["block", "Could not check this week's fuel in the books. Try again."]);
});

const source = Deno.readTextFileSync(new URL("./register_residual_monolith_routes.tsx", import.meta.url)).replaceAll("\r\n", "\n");

function route(method: string, path: string): string {
  const start = source.search(new RegExp(`\\n  app\\.${method}\\(\\s*"/make-server-37f42386${path.replaceAll("/", "\\/")}"`));
  assert(start >= 0, `${method} ${path} not found`);
  const next = source.slice(start + 5).search(/\n  app\.(get|post|put|patch|delete)\(/);
  return next < 0 ? source.slice(start) : source.slice(start, start + 5 + next);
}

for (const [method, path, firstWrite] of [
  ["delete", "/trips", ".delete()"],
  ["delete", "/batches/:id", "deleteCanonicalLedgerByBatchId("],
  ["post", "/bulk-delete-execute", "kv.mdel("],
  ["post", "/ledger/delete-by-source", "deleteCanonicalLedgerBySource("],
  ["post", "/fleet/sync", "await kv.mset("],
]) {
  Deno.test(`${method} ${path} refuses a closed week before it changes anything`, () => {
    const code = route(method, path);
    const guard = code.indexOf("closedWeekRefusal(");
    const write = code.indexOf(firstWrite);
    assert(guard >= 0, "no closed-week check");
    assert(write > guard, `${firstWrite} at ${write}, check at ${guard}`);
    assert(/closedWeekRefusal[\s\S]{0,400}409/.test(code), "must answer 409");
  });
}

Deno.test("deleting stops when a record could not be read, so its week could not be checked", async () => {
  const db = new FakeDatabase();
  db.failing.add("GET fleet_trips");
  db.install();
  try {
    await assertRejects(() => storedRecordWeeks(["trip:a", "note:b"], [null, null]));
    db.failing.clear();
    assertEquals(await storedRecordWeeks(["trip:a", "note:b"], [null, null]), [null, null]);
  } finally {
    db.restore();
  }
});

Deno.test("clearing all trips needs a company, and an upload needs the import right", () => {
  assert(route("delete", "/trips").includes("everyCompanyDataBlock(c)"));
  assert(/requirePermission\(['"]data\.import['"]\)/.test(route("post", "/fleet/sync")));
});

Deno.test("the old fixed-cost save is retired", () => {
  const code = route("post", "/fixed-expenses");
  assert(code.includes("410"));
  assert(!code.includes("kv.set") && !code.includes("deleteCanonicalLedger"));
});

Deno.test("an answered payout is marked unfinished until its wallet record is saved", () => {
  const code = Deno.readTextFileSync(new URL("./settlement_commands_controller.tsx", import.meta.url));
  const answer = code.slice(code.indexOf("SELF_APPROVAL"), code.indexOf("/queue`"));
  const [marked, saved, done] = ["walletPending: true", "await kv.set(`transaction:", "await markWalletDone("].map((s) => answer.indexOf(s));
  assert(marked > 0 && saved > marked && done > saved);
});
