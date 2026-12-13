import { describe, expect, it } from "vitest";
import {
  asPaperCheck,
  billBanner,
  expenseQuestion,
  lineMatch,
  moneyBlockProblem,
  QUOTE_LINE,
  filterCars,
  linesInPlay,
  paperSaysLine,
  splitDraft,
  splitPart,
  startingCar,
  unknownPlate,
  readRows,
  redLines,
  startingWhoPaid,
  twinBanner,
} from "./paperCheck";
import { asPaperRow, paperMoney, paperTiles, paybackPending, paybackWords, reasonChip, whoPaidChip } from "./paperRows";

const detail = (paper: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  asPaperCheck({
    paper: {
      id: "p1",
      vehicle_id: "v1",
      status: "checking",
      source: "driver",
      paper_kind: "invoice",
      service_date: "2026-12-03",
      shop_name: "Big Shop",
      total: 14500,
      currency: "JMD",
      odo: 201480,
      driver_answer: "part",
      driver_paid_amount: 5000,
      read_json: { confidence: { date: "read", shop: "read", total: "read", odometer: "not_sure" } },
      ...paper,
    },
    pages: [{ id: "g1", page_no: 1, kind: "page", file_url: "https://x/1" }],
    lines: [],
    expenses: [],
    ...extra,
  });

describe("Check one paper", () => {
  it("banner reads what was read", () => {
    expect(billBanner(detail())).toBe("A bill from Big Shop for J$14,500 on 3 Dec");
    expect(billBanner(detail({ shop_name: null, total: null }))).toBe("A bill on 3 Dec");
    expect(billBanner(detail({ paper_kind: "quote", total: null }))).toBe("A quote from Big Shop on 3 Dec");
  });

  it("read rows carry Read / Not sure / Not read", () => {
    const rows = readRows(detail());
    expect(rows.find((r) => r.label === "Date")).toMatchObject({ value: "3 Dec 2026", mark: "read" });
    expect(rows.find((r) => r.label === "Odometer")).toMatchObject({ value: "201,480 km", mark: "not_sure" });
    expect(rows.find((r) => r.label === "Invoice no.")?.mark).toBe("not_read");
    expect(rows.find((r) => r.label === "Total payable")?.value).toBe("J$14,500.00");
  });

  it("the red box: total doesn't add up, mileage lower than last service", () => {
    const p = detail({}, { lastService: { date: "2026-11-26", odometer: 200932 } });
    expect(redLines(p, { jobsTotal: 14500, odometer: 201480 })).toEqual([]);
    expect(redLines(p, { jobsTotal: 12900, odometer: 201480 })).toEqual(["The total is J$14,500 but the lines add to J$12,900."]);
    expect(redLines(p, { jobsTotal: 14500, odometer: 195192 })).toEqual([
      "The odometer (195,192) is lower than the last service (200,932).",
    ]);
  });

  it("a quote or an already-logged twin blocks everything else", () => {
    expect(redLines(detail({ paper_kind: "quote" }), { jobsTotal: 1, odometer: 1 })).toEqual([QUOTE_LINE]);
    // Saved as work to do (J$0 spent): nothing blocks it.
    expect(redLines(detail({ paper_kind: "quote" }), { jobsTotal: 0, odometer: 1 })).toEqual([]);
    const logged = detail({}, { twin: { id: "p0", created_at: "2026-12-03T10:00:00Z", status: "logged", total: 14500, shop_name: "Big Shop" } });
    expect(redLines(logged, { jobsTotal: 14500, odometer: 201480 })).toEqual(["This bill is already logged (3 Dec)."]);
  });

  it("twin banner and expense question words", () => {
    expect(twinBanner({ id: "p0", created_at: "2026-12-01T10:00:00Z", status: "to_check", total: 14500, shop_name: "Big Shop", logged_work_order_id: null }))
      .toBe("Looks like the same bill as the one sent on 1 Dec (J$14,500, Big Shop).");
    expect(expenseQuestion({ id: "t", date: "2026-12-03", amount: 14500, description: null }))
      .toBe("There's already an expense for this car on 3 Dec (J$14,500). Is this the same bill?");
  });

  it("who paid starts from the driver's answer; not sure starts on the fleet", () => {
    expect(startingWhoPaid(detail())).toBe("part");
    expect(startingWhoPaid(detail({ driver_answer: "unsure", driver_paid_amount: null }))).toBe("fleet");
    expect(startingWhoPaid(detail({ source: "fleet", driver_answer: "all" }))).toBe("fleet");
  });

  it("money block: part needs an amount within the total; the one question needs an answer", () => {
    expect(moneyBlockProblem("part", "", false, null, 14500)).toBe("Type how much the driver paid.");
    expect(moneyBlockProblem("part", "20,000", false, null, 14500)).toBe("The driver can't have paid more than the service cost.");
    expect(moneyBlockProblem("part", "5,000", false, null, 14500)).toBeNull();
    expect(moneyBlockProblem("fleet", "", true, null, 14500)).toBe("Answer: is this the same bill as the expense?");
    expect(moneyBlockProblem("fleet", "", true, "different", 14500)).toBeNull();
  });

  it("lines on the paper match our job names", () => {
    const line = { id: "l", line_no: 1, kind: "part", raw_text: "BRAKE PADS FRONT", description: "Brake pads front", qty: 1, amount: 2500 };
    expect(lineMatch(line, ["Engine oil", "Brake pads (front)"])).toEqual({ text: "Matched: Brake pads (front)", tone: "green" });
    expect(lineMatch({ ...line, raw_text: "LABOUR", description: "Labour" }, ["Engine oil"]).text).toBe("Not on our list");
    expect(lineMatch({ ...line, kind: "finding" }, []).text).toBe("Found by inspection");
  });
});

describe("Papers to check list", () => {
  const row = (r: Record<string, unknown>) =>
    asPaperRow({ id: "a", status: "to_check", read_status: "read", source: "driver", created_at: "2026-12-03T10:00:00Z", driver_answer: "fleet", ...r });

  it("money and who-paid chips", () => {
    expect(paperMoney(14500, "JMD")).toBe("J$14,500.00");
    expect(paperMoney(null)).toBeNull();
    expect(whoPaidChip(row({ driver_answer: "part" }))).toEqual({ text: "I paid part", tone: "pink" });
    expect(whoPaidChip(row({ driver_answer: "unsure" })).text).toBe("Unknown");
    expect(whoPaidChip(row({ source: "fleet", driver_answer: "all" })).text).toBe("Fleet paid");
  });

  it("the same-bill chip names the earlier paper's day", () => {
    const a = row({ id: "a", created_at: "2026-12-01T10:00:00Z" });
    const b = row({ id: "b", duplicate_of: "a", flagged: ["possible_duplicate"], flagWords: ["Looks like the same bill"] });
    expect(reasonChip(b, [a, b])).toBe("Looks like the same bill as 1 Dec");
    expect(reasonChip(row({ flagWords: ["No prices on this paper"] }), [])).toBe("No prices on this paper");
  });

  it("tiles count waiting, needs a look and ready", () => {
    expect(
      paperTiles([row({ read_status: "waiting" }), row({ read_status: "needs_look" }), row({}), row({}), row({ status: "needs_page" })]),
    ).toEqual({ waiting: 1, needsLook: 1, ready: 2 });
  });
});

describe("Pay-back rows", () => {
  const logged = (r: Record<string, unknown>) =>
    asPaperRow({ id: "a", status: "logged", payback_amount: 5000, currency: "JMD", driverName: "Kevin", ...r });

  it("a logged paper stays in the list until the driver is paid back", () => {
    expect(paybackPending(logged({ payback_state: "none" }))).toBe("retry");
    expect(paybackWords(logged({ payback_state: "none" }))).toBe("Not paid back yet — J$5,000.00");
    expect(paybackWords(logged({ payback_state: "manual_task" }))).toBe("Pay Kevin J$5,000.00 directly — no open settlement week");
    expect(paybackPending(logged({ payback_state: "owed" }))).toBeNull();
    expect(paybackPending(logged({ payback_state: "none", payback_amount: null }))).toBeNull();
    expect(paybackPending(asPaperRow({ id: "b", status: "to_check", payback_state: "none", payback_amount: 5000 }))).toBeNull();
  });

  it("pay-back rows don't count as papers to check", () => {
    expect(paperTiles([logged({ payback_state: "none", read_status: "read" })])).toEqual({ waiting: 0, needsLook: 0, ready: 0 });
  });
});

describe("Which car is this for?", () => {
  const cars = [
    { id: "A", plate: "5179KZ", name: "Toyota Roomy 2018", driverName: "Kenny" },
    { id: "B", plate: "5404LK", name: "Toyota C-HR 2019", driverName: "Anthony" },
  ];
  const twoCar = detail(
    { vehicle_id: null },
    {
      plates: ["5179KZ", "5404 LK"],
      cars,
      lines: [
        { id: "l1", line_no: 1, kind: "part", raw_text: "BATTERY", amount: 11500, plate: "5179KZ" },
        { id: "l2", line_no: 2, kind: "part", raw_text: "BRAKE PADS FRONT", amount: 2500, plate: "5404LK" },
        { id: "l3", line_no: 3, kind: "labour", raw_text: "LABOUR", amount: 500, plate: null },
      ],
    },
  );

  it("picks the car whose plate is on the paper, and says what the paper says", () => {
    expect(startingCar({ ...twoCar, plates: ["5179 KZ"] })).toBe("A");
    expect(paperSaysLine(["5179KZ"])).toBe("The paper says 5179KZ.");
    expect(paperSaysLine(["5179KZ", "5404LK"])).toBe("The paper says two cars.");
    expect(unknownPlate(["9999XX"], cars)).toBe("9999XX");
    expect(filterCars(cars, "c-hr").map((c) => c.id)).toEqual(["B"]);
    expect(filterCars(cars, "5179 kz").map((c) => c.id)).toEqual(["A"]);
  });

  it("groups the lines by plate; a line with no plate goes with the first car", () => {
    expect(splitDraft(twoCar)).toEqual([
      { plate: "5179KZ", vehicleId: "A", lineIds: ["l1", "l3"] },
      { plate: "5404 LK", vehicleId: "B", lineIds: ["l2"] },
    ]);
  });

  it("a split part shows its own lines, checks its own total, and only the last asks who paid", () => {
    const split = detail(
      { vehicle_id: "B" },
      {
        lines: twoCar.lines.map((l) => ({ ...l, line_no: l.line_no, raw_text: l.raw_text })),
        split: [
          { vehicleId: "A", lineIds: ["l1", "l3"], loggedWorkOrderId: "wo1" },
          { vehicleId: "B", lineIds: ["l2"], loggedWorkOrderId: null },
        ],
      },
    );
    expect(splitPart(split)).toEqual({ index: 2, of: 2, lineIds: ["l2"], last: true });
    expect(linesInPlay(split).map((l) => l.id)).toEqual(["l2"]);
    expect(redLines(split, { jobsTotal: 2500, odometer: 0 })).toEqual([]);
    expect(redLines(split, { jobsTotal: 3000, odometer: 0 })).toEqual(["The total is J$2,500 but the lines add to J$3,000."]);
    expect(splitPart({ ...split, vehicleId: "A", split: split.split!.map((g) => ({ ...g, loggedWorkOrderId: null })) })?.last).toBe(false);
  });
});
