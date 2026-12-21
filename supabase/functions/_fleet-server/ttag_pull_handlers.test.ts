import { assertEquals } from "jsr:@std/assert@1";
import {
  handleAdminPullLog,
  handleAdminPullSettingsRead,
  handleAdminPullSettingsSave,
  handleFinishPull,
  handleNotePage,
  handlePullStatus,
  handleSaveRows,
  handleStartPull,
  handleStopPull,
  handleTicketState,
  type PullActor,
  type PullDeps,
} from "./ttag_pull_handlers.ts";
import {
  parseFinishInput,
  parseNotePageInput,
  parsePullLogQuery,
  parsePullSettingsInput,
  parseSaveRowsInput,
  parseStartInput,
} from "./ttag_pull_validation.ts";
import { describeTtagSettingsChanges } from "./ttag_pull_admin_routes.ts";

const ORG = "11111111-1111-4111-8111-111111111111";
const USER = "22222222-2222-4222-8222-222222222222";
const RUN = "33333333-3333-4333-8333-333333333333";
const TICKET = "abcdefghijklmnopqrstuvwxyz0123456789";

const owner: PullActor = { userId: USER, organizationId: ORG, resolvedRole: "fleet_owner" };
const manager: PullActor = { ...owner, resolvedRole: "fleet_manager" };
const accountant: PullActor = { ...owner, resolvedRole: "fleet_accountant" };
const viewer: PullActor = { ...owner, resolvedRole: "fleet_viewer" };
const fleetAdmin: PullActor = { ...owner, resolvedRole: "fleet_admin" };

const lookups = {
  tagToVehicle: { DEMO101: "vehicle-1", "0": "vehicle-1" },
  vehicleToDriver: { "vehicle-1": "driver-1" },
  plazaIdByName: { "Sample Plaza One": "plaza-1" },
};

function deps(
  responder: (fn: string, args: Record<string, unknown>) => unknown = () => ({ ok: true }),
  calls: Array<{ fn: string; args: Record<string, unknown> }> = [],
): PullDeps {
  return {
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      return { data: responder(fn, args), error: null };
    },
    buildLookups: async () => lookups,
  };
}

function ticketContext(overrides: Record<string, unknown> = {}) {
  return {
    ok: true, runId: RUN, organizationId: ORG,
    tagId: "tag-1", tagNumber: "DEMO101", vehicleId: "vehicle-1",
    status: "reading", accountTagsSeen: false, ...overrides,
  };
}

function dayBody(overrides: Record<string, unknown> = {}) {
  return {
    kind: "day",
    tagNumber: "DEMO101",
    day: "2026-12-14",
    rows: [{
      plazaName: "Sample Plaza One", laneId: "1",
      occurredAt: "2026-12-14T08:15:00-05:00", amountMinor: 39000,
    }],
    ...overrides,
  };
}

function blockBody(overrides: Record<string, unknown> = {}) {
  return {
    kind: "block",
    tagNumber: "DEMO101",
    balanceMinor: 217900,
    balanceAt: "2026-12-17T11:41:00-05:00",
    topups: [
      {
        occurredAt: "2026-12-14T10:00:00-05:00", amountMinor: 50000,
        status: "Success", transactionId: "FAKE-1",
      },
      {
        occurredAt: "2026-12-14T10:01:00-05:00", amountMinor: 50000,
        status: "Failure", transactionId: "FAKE-2",
      },
    ],
    rebates: [],
    ...overrides,
  };
}

Deno.test("T-Tag validation: start input is strict and bounded", () => {
  assertEquals(parseStartInput({ extensionVersion: "1.0.0" }).ok, true);
  assertEquals(parseStartInput({ extensionVersion: "1.0.0", extra: true }).ok, false);
  assertEquals(parseStartInput({ extensionVersion: "<script>" }).ok, false);
  assertEquals(parseStartInput(null).ok, false);
});

Deno.test("T-Tag validation: rows are strictly parsed, capped at 200 and times must be in the Jamaica day", () => {
  const good = parseSaveRowsInput(dayBody());
  assertEquals(good.ok, true);
  if (good.ok && good.value.kind === "day") {
    assertEquals(good.value.kind, "day");
    assertEquals(good.value.rows[0].amountMinor, 39000);
  }

  const tooMany = Array.from({ length: 201 }, () => dayBody().rows[0]);
  assertEquals(parseSaveRowsInput(dayBody({ rows: tooMany })).ok, false);
  assertEquals(parseSaveRowsInput(dayBody({ unknown: 1 })).ok, false);
  assertEquals(parseSaveRowsInput(dayBody({ day: "2026-02-31" })).ok, false);
  assertEquals(parseSaveRowsInput(dayBody({
    rows: [{ ...dayBody().rows[0], occurredAt: "2026-12-15T00:05:00-05:00" }],
  })).ok, false);
  assertEquals(parseSaveRowsInput(dayBody({
    rows: [{ ...dayBody().rows[0], amountMinor: 99 }],
  })).ok, false);
  assertEquals(parseSaveRowsInput(dayBody({
    rows: [{ ...dayBody().rows[0], occurredAt: "2026-12-14T08:15:00" }],
  })).ok, false);
});

Deno.test("T-Tag validation: rebates are strict, 1..100000 minor, not future and capped", () => {
  const withRebates = (rebates: unknown) => parseSaveRowsInput(blockBody({ rebates }));
  assertEquals(withRebates([{
    occurredAt: "2026-12-18T13:45:00-05:00", amountMinor: 3900, plazaName: "Virtual plaza",
  }]).ok, true);
  assertEquals(withRebates([]).ok, true);
  assertEquals(withRebates([{
    occurredAt: "2026-12-18T13:45:00-05:00", amountMinor: 0, plazaName: "Virtual plaza",
  }]).ok, false);
  assertEquals(withRebates([{
    occurredAt: "2026-12-18T13:45:00-05:00", amountMinor: 100001, plazaName: "Virtual plaza",
  }]).ok, false);
  assertEquals(withRebates([{
    occurredAt: "2999-12-18T13:45:00-05:00", amountMinor: 3900, plazaName: "Virtual plaza",
  }]).ok, false);
  assertEquals(withRebates([{
    occurredAt: "2026-12-18T13:45:00-05:00", amountMinor: 3900, plazaName: "Virtual plaza", extra: 1,
  }]).ok, false);
  assertEquals(withRebates("not a list").ok, false);
  assertEquals(withRebates(Array.from({ length: 2001 }, () => ({
    occurredAt: "2026-12-18T13:45:00-05:00", amountMinor: 3900, plazaName: "Virtual plaza",
  }))).ok, false);
});

Deno.test("T-Tag validation: finish reasons match the plan's fixed list", () => {
  assertEquals(parseFinishInput({ status: "done", reason: null, accountTags: [] }).ok, true);
  assertEquals(parseFinishInput({ status: "done", reason: "cancelled" }).ok, false);
  assertEquals(parseFinishInput({ status: "stopped", reason: "page_cap" }).ok, true);
  assertEquals(parseFinishInput({ status: "stopped", reason: "ticket_expired" }).ok, true);
  assertEquals(parseFinishInput({ status: "stopped", reason: "idle_timeout" }).ok, true);
  assertEquals(parseFinishInput({ status: "failed", reason: "site_changed" }).ok, true);
  assertEquals(parseFinishInput({ status: "failed", reason: "cancelled" }).ok, false);
  assertEquals(parseFinishInput({ status: "stopped", reason: "site_changed" }).ok, false);
});

Deno.test("T-Tag validation: page-progress keys are strict and bounded", () => {
  assertEquals(parseNotePageInput({ pageKey: "history:DEMO101:2026-12-14:2" }).ok, true);
  assertEquals(parseNotePageInput({ pageKey: "../bad" }).ok, false);
  assertEquals(parseNotePageInput({ pageKey: "x".repeat(201) }).ok, false);
  assertEquals(parseNotePageInput({ pageKey: "tags", extra: 1 }).ok, false);
});

Deno.test("T-Tag validation: settings require all keys, whole numbers and per-day <= per-week <= per-month", () => {
  const base = {
    enabled: true, weeklyOpenDay: 1, weeklyOpenTime: "06:00", minGapMinutes: 60,
    maxPerDay: 3, maxPerWeek: 10, maxPerMonth: 25, maxPagesPerPull: 120,
    maxStartsPerHour: 10, maxRunning: 3, minExtensionVersion: "1.0.0",
  };
  assertEquals(parsePullSettingsInput(base).ok, true);
  const badOrder = parsePullSettingsInput({ ...base, maxPerDay: 11, maxPerWeek: 10 });
  assertEquals(badOrder.ok, false);
  if (!badOrder.ok) assertEquals(Boolean(badOrder.fieldErrors.maxPerDay), true);
  assertEquals(parsePullSettingsInput({ ...base, maxPerDay: 3.5 }).ok, false);
  assertEquals(parsePullSettingsInput({ ...base, weeklyOpenTime: "25:00" }).ok, false);
  assertEquals(parsePullSettingsInput({ ...base, unknown: 1 }).ok, false);
});

Deno.test("T-Tag validation: pull log query is bounded and both cursor parts are required", () => {
  assertEquals(parsePullLogQuery(new URLSearchParams("")).ok, true);
  assertEquals(parsePullLogQuery(new URLSearchParams("limit=101")).ok, false);
  assertEquals(parsePullLogQuery(new URLSearchParams("limit=0")).ok, false);
  assertEquals(parsePullLogQuery(new URLSearchParams("beforeAt=2026-12-14T10:00:00Z")).ok, false);
  assertEquals(parsePullLogQuery(new URLSearchParams("limit=25&extra=1")).ok, false);
});

Deno.test("only fleet owner and manager can start a pull; fleet_admin and viewer are refused before RPC", async () => {
  let called = false;
  const calls = deps(() => { called = true; return { ok: true }; });
  for (const actor of [viewer, accountant, fleetAdmin]) {
    const r = await handleStartPull(calls, actor, { extensionVersion: "1.0.0" });
    assertEquals(r.status, 403);
  }
  assertEquals(called, false);
  const ok = await handleStartPull(
    deps(() => ({
      ok: true, runId: RUN, ticket: TICKET, pageCap: 120,
      tags: [{ tagNumber: "DEMO101", days: ["2026-12-14"] }],
    })),
    manager,
    { extensionVersion: "1.0.0" },
  );
  assertEquals(ok.status, 200);
  assertEquals(ok.body.runId, RUN);
});

Deno.test("start maps DB limits, pause, running pull, old extension and no tags to plain HTTP errors", async () => {
  const cases: Array<[Record<string, unknown>, number, string]> = [
    [{ ok: false, code: "LIMIT", reason: "gap", nextAllowedAt: "2026-12-20T13:00:00Z" }, 429, "TTAG_PULL_LIMIT"],
    [{ ok: false, code: "PAUSED" }, 409, "TTAG_PULL_PAUSED"],
    [{ ok: false, code: "PULL_RUNNING", running: { runId: RUN } }, 409, "TTAG_PULL_RUNNING"],
    [{ ok: false, code: "EXTENSION_TOO_OLD", minExtensionVersion: "2.0.0" }, 426, "TTAG_EXTENSION_TOO_OLD"],
    [{ ok: false, code: "NO_TAGS" }, 409, "TTAG_NO_TAGS"],
  ];
  for (const [data, status, code] of cases) {
    const r = await handleStartPull(deps(() => data), owner, { extensionVersion: "1.0.0" });
    assertEquals(r.status, status);
    assertEquals(r.body.code, code);
  }
});

Deno.test("all four customer roles can read status; drivers and staff-only customer roles cannot", async () => {
  let calls = 0;
  for (const actor of [owner, manager, accountant, viewer]) {
    const r = await handlePullStatus(deps(() => { calls++; return { ok: true, tags: [] }; }), actor);
    assertEquals(r.status, 200);
  }
  assertEquals(calls, 4);
  assertEquals((await handlePullStatus(deps(), { ...viewer, resolvedRole: "driver" })).status, 403);
  assertEquals((await handlePullStatus(deps(), fleetAdmin)).status, 403);
  assertEquals((await handlePullStatus(deps(), { ...viewer, organizationId: null })).status, 403);
});

Deno.test("stop requires owner/manager and a valid run id; status read role is not enough", async () => {
  let called = false;
  const r = await handleStopPull(deps(() => { called = true; return { ok: true }; }), accountant, RUN);
  assertEquals(r.status, 403);
  assertEquals(called, false);
  assertEquals((await handleStopPull(deps(), owner, "not-a-uuid")).status, 422);
  const ok = await handleStopPull(deps(() => ({ ok: true, summary: { runId: RUN } })), owner, RUN);
  assertEquals(ok.status, 200);
});

Deno.test("ticket-only routes refuse a missing/short ticket and map invalid tickets to 403", async () => {
  assertEquals((await handleTicketState(deps(), "")).status, 403);
  assertEquals((await handleTicketState(deps(), "short")).status, 403);
  const r = await handleTicketState(
    deps(() => ({ ok: false, code: "TICKET_INVALID" }), []),
    TICKET,
  );
  assertEquals(r.status, 403);
  assertEquals((await handleTicketState(deps(() => ({ ok: true, active: true })), TICKET)).status, 200);
});

Deno.test("page-progress route is ticket-only, sends the page key and maps page-cap to 409", async () => {
  assertEquals((await handleNotePage(deps(), "short", { pageKey: "tags" })).status, 403);
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const ok = await handleNotePage(
    deps(() => ({ ok: true, duplicate: false, pagesRead: 1, pageCap: 120 }), calls),
    TICKET,
    { pageKey: "tags" },
  );
  assertEquals(ok.status, 200);
  assertEquals(calls[0].fn, "ttag_pull_note_page");
  assertEquals(calls[0].args.p_page_key, "tags");
  const capped = await handleNotePage(
    deps(() => ({ ok: false, code: "PAGE_CAP", summary: { runId: RUN } })),
    TICKET,
    { pageKey: "history:next" },
  );
  assertEquals(capped.status, 409);
  assertEquals(capped.body.code, "TTAG_PAGE_CAP");
});

Deno.test("save day builds shared keys server-side, ignores client ids, and passes problems without importing those rows", async () => {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const good = await handleSaveRows(
    deps((fn) => fn === "ttag_pull_ticket_context"
      ? ticketContext()
      : { ok: true, replay: false }, calls),
    TICKET,
    dayBody(),
  );
  assertEquals(good.status, 200);
  const saveCall = calls.find((c) => c.fn === "ttag_pull_save_day")!;
  assertEquals(saveCall.args.p_rows_seen, 1);
  assertEquals((saveCall.args.p_rows as Array<Record<string, unknown>>)[0].source_ref,
    "tag:DEMO101|Sample Plaza One|1|2026-12-14T08:15|39000#1");
  assertEquals((saveCall.args.p_rows as Array<Record<string, unknown>>)[0].vehicle_id, "vehicle-1");
  assertEquals((saveCall.args.p_rows as Array<Record<string, unknown>>)[0].driver_id, "driver-1");
  assertEquals(saveCall.args.p_problems, []);
  assertEquals("p_pages_read" in saveCall.args, false);

  const problemCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const unknownPlaza = await handleSaveRows(
    deps((fn) => fn === "ttag_pull_ticket_context"
      ? ticketContext()
      : { ok: true, replay: false }, problemCalls),
    TICKET,
    dayBody({ rows: [{ ...dayBody().rows[0], plazaName: "Unknown Test Plaza" }] }),
  );
  assertEquals(unknownPlaza.status, 200);
  const pCall = problemCalls.find((c) => c.fn === "ttag_pull_save_day")!;
  assertEquals(pCall.args.p_rows, []);
  assertEquals(pCall.args.p_rows_seen, 1);
  assertEquals((pCall.args.p_problems as Array<Record<string, unknown>>)[0].reason,
    "Plaza not known: Unknown Test Plaza");
});

Deno.test("save day stops before RPC on bad input or an outside-ticket context", async () => {
  let called = false;
  const r = await handleSaveRows(
    deps(() => { called = true; return { ok: true }; }),
    TICKET,
    dayBody({ extra: true }),
  );
  assertEquals(r.status, 422);
  assertEquals(called, false);
  const outside = await handleSaveRows(
    deps(() => ({ ok: false, code: "TAG_OR_DAY_NOT_IN_TICKET" })),
    TICKET,
    dayBody(),
  );
  assertEquals(outside.status, 403);
  assertEquals(outside.body.code, "TAG_OR_DAY_NOT_IN_TICKET");
});

Deno.test("save block filters Failure top-ups before key building and still saves the balance", async () => {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const r = await handleSaveRows(
    deps((fn) => fn === "ttag_pull_ticket_context"
      ? ticketContext()
      : { ok: true, replay: false }, calls),
    TICKET,
    blockBody(),
  );
  assertEquals(r.status, 200);
  const saveCall = calls.find((c) => c.fn === "ttag_pull_save_block")!;
  const rows = saveCall.args.p_topups as Array<Record<string, unknown>>;
  assertEquals(rows.length, 1);
  assertEquals(rows[0].source_ref, "FAKE-1");
  assertEquals(saveCall.args.p_balance_minor, 217900);
  assertEquals("p_pages_read" in saveCall.args, false);
});

Deno.test("save block builds fleet rebate keys, passes them separately and returns rebate counts", async () => {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const r = await handleSaveRows(
    deps((fn) => fn === "ttag_pull_ticket_context"
      ? ticketContext()
      : { ok: true, replay: false, rebatesNew: 1, rebatesDuplicate: 0, rebatesMinor: 3900 }, calls),
    TICKET,
    blockBody({
      rebates: [{
        occurredAt: "2026-12-18T13:45:00-05:00",
        amountMinor: 3900,
        plazaName: "Virtual plaza",
      }],
    }),
  );
  assertEquals(r.status, 200);
  assertEquals(r.body.rebatesNew, 1);
  const saveCall = calls.find((c) => c.fn === "ttag_pull_save_block")!;
  assertEquals(saveCall.args.p_rebates, [{
    source_ref: "tagrebate:DEMO101|2026-12-18T13:45|3900#1",
    rebated_at: "2026-12-18T13:45:00-05:00",
    amount_minor: 3900,
    plaza_name: "Virtual plaza",
  }]);
  assertEquals(saveCall.args.p_problems, []);
});

Deno.test("status response carries rebate counts and minor total from the last run", async () => {
  const r = await handlePullStatus(deps(() => ({
    ok: true, tags: [],
    lastRun: { runId: RUN, rebatesNew: 3, rebatesDuplicate: 1, rebatesMinor: 11700 },
  })), viewer);
  assertEquals(r.status, 200);
  assertEquals(r.body.rebatesNew, 3);
  assertEquals(r.body.rebatesDuplicate, 1);
  assertEquals(r.body.rebatesMinor, 11700);
});

Deno.test("finish and admin handlers return summaries and map validation without trusting extra keys", async () => {
  const finish = await handleFinishPull(
    deps(() => ({ ok: true, replay: false, summary: { runId: RUN, tollsNew: 2 } })),
    TICKET,
    { status: "done", reason: null, accountTags: [{ tagNumber: "DEMO101", name: "Demo Compact" }] },
  );
  assertEquals(finish.status, 200);
  assertEquals((finish.body.summary as { runId: string }).runId, RUN);
  assertEquals((await handleFinishPull(deps(), TICKET, { status: "done", reason: "site_down" })).status, 422);

  const before = {
    enabled: true, weeklyOpenDay: 1, weeklyOpenTime: "06:00", minGapMinutes: 60,
    maxPerDay: 3, maxPerWeek: 10, maxPerMonth: 25, maxPagesPerPull: 120,
    maxStartsPerHour: 10, maxRunning: 3, minExtensionVersion: "1.0.0",
  };
  assertEquals((await handleAdminPullSettingsRead(deps(() => before))).status, 200);
  const saved = await handleAdminPullSettingsSave(
    deps(() => before), { ...before, maxPerDay: 4 }, USER,
  );
  assertEquals(saved.status, 200);
  assertEquals(describeTtagSettingsChanges(before, { ...before, maxPerDay: 4 }),
    "Per day: 3 → 4");
  const log = await handleAdminPullLog(
    deps(() => ({ items: [], nextCursor: null, total: 28 })),
    new URLSearchParams(),
  );
  assertEquals(log.status, 200);
  assertEquals(log.body.total, 28);
});

Deno.test("platform owner on their own fleet passes the same toll permissions as the other toll screens", async () => {
  const platformOwner: PullActor = { ...owner, resolvedRole: "platform_owner" };
  const status = await handlePullStatus(deps(() => ({ ok: true, tags: [] })), platformOwner);
  assertEquals(status.status, 200);
  const start = await handleStartPull(
    deps(() => ({ ok: true, runId: RUN, ticket: TICKET, pageCap: 120, tags: [] })),
    platformOwner,
    { extensionVersion: "1.0.0" },
  );
  assertEquals(start.status, 200);
  for (const role of ["platform_support", "platform_analyst"]) {
    assertEquals((await handlePullStatus(deps(), { ...owner, resolvedRole: role })).status, 403);
  }
});
