import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { firstOpenWeekFrom, LATE_ROW_MAX_WEEKS_AHEAD, moveLateRowsForward, summariseMovedRows } from "./late_rows_forward.ts";

const KENNY = "52ff47da-ef48-41b8-93d5-80a09b85ce5b";
const closed = (weeks: string[]) => async (_d: string, wk: string) => weeks.includes(wk);

const fareAdjust: {
  idempotencyKey: string;
  date: string;
  driverId: string;
  batchId?: string;
  eventType: string;
  description: string;
  direction?: string;
  netAmount: number;
  metadata: Record<string, unknown>;
} = {
  idempotencyKey: "payment_line:abc",
  date: "2026-11-30",
  driverId: KENNY,
  batchId: "b1",
  eventType: "payment_line",
  description: "trip fare adjust order",
  netAmount: -1190.15,
  metadata: { sourceFileHash: "h", lineKind: "prior_period_adjustment" },
};

Deno.test("a fare adjustment dated in a closed week becomes a carried adjustment in the next open week", async () => {
  const { events, moved } = await moveLateRowsForward([fareAdjust], closed(["2026-11-30"]));
  assertEquals(events[0].date, "2026-12-07");
  assertEquals(events[0].eventType, "prior_period_adjustment");
  assertEquals(events[0].direction, "outflow");
  assertEquals(events[0].netAmount, -1190.15);
  assertEquals(events[0].metadata, {
    sourceFileHash: "h",
    lineKind: "prior_period_adjustment",
    lateFrom: { date: "2026-11-30", weekKey: "2026-11-30" },
    lateReason: "dated in a closed week",
    carriedFromWeek: "2026-11-30",
  });
  assertEquals(events[0].idempotencyKey, "payment_line:abc");
  assertEquals(moved, [{ driverId: KENNY, fromWeek: "2026-11-30", toWeek: "2026-12-07", rows: 1, amount: -1190.15 }]);
});

Deno.test("a row in an open week keeps its own date", async () => {
  const { events, moved } = await moveLateRowsForward([fareAdjust], closed([]));
  assertEquals(events[0], fareAdjust);
  assertEquals(moved, []);
});

Deno.test("two closed weeks in a row: it lands in the first open one", async () => {
  const { events } = await moveLateRowsForward([fareAdjust], closed(["2026-11-30", "2026-12-07"]));
  assertEquals(events[0].date, "2026-12-14");
});

Deno.test("rows with no driver, the zero driver, or no batch are left alone", async () => {
  const rows = [
    { ...fareAdjust, driverId: "" },
    { ...fareAdjust, driverId: "00000000-0000-0000-0000-000000000000" },
    { ...fareAdjust, batchId: undefined },
    { ...fareAdjust, date: "not a date" },
  ];
  const { events, moved } = await moveLateRowsForward(rows, closed(["2026-11-30"]));
  assertEquals(events, rows);
  assertEquals(moved, []);
});

Deno.test("moved amounts add up exactly per driver and week", async () => {
  const rows = [
    { ...fareAdjust, idempotencyKey: "a", netAmount: -0.1 },
    { ...fareAdjust, idempotencyKey: "b", netAmount: -0.2 },
    { ...fareAdjust, idempotencyKey: "c", date: "2026-12-06", netAmount: 100 },
  ];
  const { moved } = await moveLateRowsForward(rows, closed(["2026-11-30"]));
  assertEquals(moved, [{ driverId: KENNY, fromWeek: "2026-11-30", toWeek: "2026-12-07", rows: 3, amount: 99.7 }]);
});

Deno.test("Sunday night in Jamaica still belongs to that week", async () => {
  const { events } = await moveLateRowsForward(
    [{ ...fareAdjust, date: "2026-12-06T23:30:00-05:00" }],
    closed(["2026-11-30"]),
  );
  assertEquals(events[0].date, "2026-12-07");
});

Deno.test("no open week within the limit: the row stays as it is", async () => {
  assertEquals(await firstOpenWeekFrom(KENNY, "2026-11-30", async () => true), null);
  const { events } = await moveLateRowsForward([fareAdjust], async () => true);
  assertEquals(events[0].date, "2026-11-30");
  assertEquals(LATE_ROW_MAX_WEEKS_AHEAD, 12);
});

Deno.test("the closed check runs once per driver and week", async () => {
  let calls = 0;
  const check = async (_d: string, wk: string) => {
    calls++;
    return wk === "2026-11-30";
  };
  await moveLateRowsForward([fareAdjust, { ...fareAdjust, idempotencyKey: "x" }], check);
  assertEquals(calls, 2);
});

Deno.test("other raw rows from a closed week move but stay raw and are not reported", async () => {
  const tripRow = { ...fareAdjust, idempotencyKey: "t", description: "trip completed order", metadata: { lineKind: "fare_earning" } };
  const { events, moved } = await moveLateRowsForward([tripRow], closed(["2026-11-30"]));
  assertEquals(events[0].date, "2026-12-07");
  assertEquals(events[0].eventType, "payment_line");
  assertEquals((events[0].metadata as Record<string, unknown>).carriedFromWeek, undefined);
  assertEquals(moved, []);
});

Deno.test("a positive adjustment is money in", async () => {
  const { events } = await moveLateRowsForward([{ ...fareAdjust, netAmount: 50 }], closed(["2026-11-30"]));
  assertEquals(events[0].direction, "inflow");
});

Deno.test("only lines really added are reported", async () => {
  const { events } = await moveLateRowsForward([fareAdjust], closed(["2026-11-30"]));
  assertEquals(summariseMovedRows(events, () => false), []);
  assertEquals(summariseMovedRows(events, (i) => i === 0).length, 1);
});

Deno.test("cash, deposits and other upload money keep their date", async () => {
  const rows = ["payout_cash", "payout_bank", "statement_line", "toll_support_adjustment"].map((t) => ({
    ...fareAdjust,
    idempotencyKey: t,
    eventType: t,
  }));
  const { events, moved } = await moveLateRowsForward(rows, closed(["2026-11-30"]));
  assertEquals(events, rows);
  assertEquals(moved, []);
});
