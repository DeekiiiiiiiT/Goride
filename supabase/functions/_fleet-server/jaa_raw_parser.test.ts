// Pull from Advance Fleet Card: the server copy of the JAA Raw CSV reader, and the part check.
// Drift: the classification cases mirror packages/platform-ops-ui/src/fleet-customer/jaaRawFuelCsvParser.ts
// (the same rows must sort the same way in both copies).
import { assert, assertEquals, assertThrows } from "jsr:@std/assert@1";
import {
  buildJaaLines, classifyJaaRawRow, driverIdAtCardTime, finishedWeeksIn, giveToFleet, jamaicaInstantMs, mondayOf, parseCsv,
  parseJaaCsv, parseJaaTransDate,
} from "./jaa_raw_parser.ts";
import { checkPart } from "./jaa_pull_routes.ts";

const HEADER =
  "COMPANY_CODE,COMPANY_NAME,DEPARTMENT_NAME,CARD_CODE,LICENSE_NUMBER,VEHICLE_MODEL,RECEIPT_NUMBER,AMOUNT,TRANS_DATE,MILEAGE,FUEL_TYPE,DISPLAY_FUEL_AMOUNT,DISPLAY_FUEL_QUANTITY,DISPLAY_OIL_AMOUNT,DISPLAY_BATTERY_AMOUNT,DISPLAY_LABOUR_AMOUNT,DISPLAY_OTHER_AMOUNT,DISPLAY_BODY_PARTS_AMOUNT,DISPLAY_ENGINE_PARTS_AMOUNT,DISPLAY_TYRE_AMOUNT,VENDOR_NAME,DRIVER_REFERENCE_NUMBER,DRIVER_NAME,RESPONSE";

function row(o: Partial<Record<string, string>>): string {
  const base: Record<string, string> = {
    COMPANY_CODE: "00002920", COMPANY_NAME: "DIGITAL GOODYS", DEPARTMENT_NAME: "UNKNOWN",
    CARD_CODE: "00002920RN0001", LICENSE_NUMBER: "1234AB", VEHICLE_MODEL: "2019 TOYOTA ROOMY",
    RECEIPT_NUMBER: "ZZ0000000001", AMOUNT: "5000.0000", TRANS_DATE: "12/15/2026 08:55", MILEAGE: "0",
    FUEL_TYPE: "E10-90", DISPLAY_FUEL_AMOUNT: "5000.0000", DISPLAY_FUEL_QUANTITY: "22.34",
    DISPLAY_OIL_AMOUNT: "0", DISPLAY_BATTERY_AMOUNT: "0", DISPLAY_LABOUR_AMOUNT: "0.0000",
    DISPLAY_OTHER_AMOUNT: "0.0000", DISPLAY_BODY_PARTS_AMOUNT: "0.0000", DISPLAY_ENGINE_PARTS_AMOUNT: "0.0000",
    DISPLAY_TYRE_AMOUNT: "0", VENDOR_NAME: "HALF WAY TREE SERVICE STATION", DRIVER_REFERENCE_NUMBER: "00000100",
    DRIVER_NAME: "TEST DRIVER", RESPONSE: "APPROVAL",
  };
  const v = { ...base, ...o };
  return HEADER.split(",").map((h) => {
    const x = v[h] ?? "";
    return /[",\r\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x;
  }).join(",");
}
const csv = (...rows: string[]) => [HEADER, ...rows].join("\r\n") + "\r\n";

const CARD = {
  id: "card-1", cardNumber: "00002920RN0001", organizationId: "org-a", assignedVehicleId: "car-a",
  assignedDriverId: "drv-new",
  assignmentHistory: [
    { driverId: "drv-old", assignedAt: "2026-12-01T05:00:00.000Z", unassignedAt: "2026-12-15T05:00:00.000Z" },
    { driverId: "drv-new", assignedAt: "2026-12-15T05:00:00.000Z" },
  ],
};
const ALLOWED = new Set(["00002920"]);

Deno.test("CSV: quoted commas, doubled quotes, CRLF, BOM and line breaks inside quotes", () => {
  const t = parseCsv('\uFEFFa,b\r\n"x, y","say ""hi"""\r\n"two\nlines",z\r\n');
  assertEquals(t, [["a", "b"], ["x, y", 'say "hi"'], ["two\nlines", "z"]]);
  assertThrows(() => parseCsv('a\r\n"cut'), Error, "UNTERMINATED");
});

Deno.test("CSV: a missing column or a short row is refused", () => {
  assertThrows(() => parseJaaCsv("COMPANY_CODE,CARD_CODE\r\n1,2"), Error, "JAA_CSV_COLUMNS");
  assertThrows(() => parseJaaCsv(csv(row({})) + "00002920,DIGITAL\r\n"), Error, "JAA_CSV_ROW_SHAPE");
});

Deno.test("classification matches the browser copy: fuel, declined, fee", () => {
  const p = parseJaaCsv(csv(
    row({}),
    row({ RECEIPT_NUMBER: "ZZ2", RESPONSE: "COMPANY LIMIT EXCEEDED", DISPLAY_FUEL_AMOUNT: "0", DISPLAY_FUEL_QUANTITY: "0" }),
    row({ RECEIPT_NUMBER: "20261200000700002920RN0001", FUEL_TYPE: "(None)", DISPLAY_FUEL_AMOUNT: "0",
      DISPLAY_FUEL_QUANTITY: "0", VENDOR_NAME: "CARD SERVICE FEE", TRANS_DATE: "12/01/2026 00:00" }),
    row({ RECEIPT_NUMBER: "ZZ4", RESPONSE: "APPR-NEAR GAS BUDGET LIMIT" }),
  ));
  assertEquals(p.rows.map(classifyJaaRawRow), ["approved_fuel", "declined", "fee", "approved_fuel"]);
});

Deno.test("driver at the time uses Jamaica clock time while the server runs on UTC", () => {
  // Driver changed at Tue 15 Dec 2026 00:00 Jamaica (05:00 UTC). A 00:30 Jamaica fill belongs to the new driver.
  assertEquals(new Date(jamaicaInstantMs("2026-12-15", "00:30:00")).toISOString(), "2026-12-15T05:30:00.000Z");
  assertEquals(driverIdAtCardTime(CARD, jamaicaInstantMs("2026-12-15", "00:30:00")), "drv-new");
  assertEquals(driverIdAtCardTime(CARD, jamaicaInstantMs("2026-12-14", "23:30:00")), "drv-old");
  const built = buildJaaLines(parseJaaCsv(csv(row({ TRANS_DATE: "12/15/2026 00:30" }))).rows, [CARD], ALLOWED);
  assertEquals(built.lines[0].entry?.driverId, "drv-new");
  assertEquals(built.lines[0].date, "2026-12-15");
});

Deno.test("car comes from the card's current car; company from the card", () => {
  const built = buildJaaLines(parseJaaCsv(csv(row({ LICENSE_NUMBER: "9999ZZ" }))).rows, [CARD], ALLOWED);
  assertEquals(built.lines[0].entry?.vehicleId, "car-a");
  assertEquals(built.lines[0].entry?.organizationId, "org-a");
  assertEquals((built.lines[0].entry?.metadata as Record<string, unknown>).jaaReceiptNumber, "ZZ0000000001");
});

Deno.test("keys: every line keeps its own transaction number; blank keys and foreign companies are refused", () => {
  const built = buildJaaLines(parseJaaCsv(csv(
    row({ RECEIPT_NUMBER: "zz1" }),
    row({ RECEIPT_NUMBER: "" }),
    row({ RECEIPT_NUMBER: "ZZ3", COMPANY_CODE: "00009999" }),
    row({ RECEIPT_NUMBER: "ZZ4", CARD_CODE: "00002920RN7777" }),
  )).rows, [CARD], ALLOWED);
  assertEquals(built.lines.map((l) => l.key), ["ZZ1", "ZZ4"]);
  assertEquals(built.problems.length, 1);
  assertEquals(built.foreignCompany, 1);
  assertEquals(built.lines[1].card, undefined); // card not in Roam -> unmatched
  assertEquals(built.lines[1].entry, undefined);
});

Deno.test("fees never become fleet lines, even when the card is in Roam", () => {
  const built = buildJaaLines(parseJaaCsv(csv(
    row({ RECEIPT_NUMBER: "F1", FUEL_TYPE: "(None)", DISPLAY_FUEL_AMOUNT: "0", DISPLAY_FUEL_QUANTITY: "0",
      VENDOR_NAME: "CARD SERVICE FEE" }),
  )).rows, [CARD], ALLOWED);
  assertEquals(built.lines[0].kind, "fee");
  assertEquals(built.lines[0].entry, undefined);
});

Deno.test("weeks: only full Monday-Sunday weeks that are over", () => {
  assertEquals(mondayOf("2026-12-20"), "2026-12-14");
  assertEquals(mondayOf("2026-12-07"), "2026-12-07");
  // Pull 7-20 Dec on Mon 21 Dec: both weeks are over.
  assertEquals(finishedWeeksIn("2026-12-07", "2026-12-20", "2026-12-21"), ["2026-12-07", "2026-12-14"]);
  // Pull up to Sat 19 Dec: the week of 14 Dec isn't covered to its Sunday.
  assertEquals(finishedWeeksIn("2026-12-07", "2026-12-19", "2026-12-20"), ["2026-12-07"]);
  // A range starting mid-week doesn't mark that partial week.
  assertEquals(finishedWeeksIn("2026-12-09", "2026-12-20", "2026-12-21"), ["2026-12-14"]);
});

Deno.test("part check: header, company, dates, size", () => {
  const run = { companyCodes: ["00002920"], fromDate: "2026-12-07", toDate: "2026-12-20" };
  assert(checkPart(csv(row({})), run).ok);
  assertEquals(checkPart(csv(row({ COMPANY_CODE: "00009999" })), run), { ok: false, reason: "wrong_account" });
  assertEquals(checkPart(csv(row({ TRANS_DATE: "12/21/2026 08:00" })), run), { ok: false, reason: "out_of_range" });
  assertEquals(checkPart(csv(row({ RECEIPT_NUMBER: "" })), run), { ok: false, reason: "export_incomplete" });
  assertEquals(checkPart(csv(row({})).replace("RECEIPT_NUMBER", "RECEIPT_NO"), run), { ok: false, reason: "site_changed" });
  assertEquals(checkPart(csv(...Array.from({ length: 201 }, (_, i) => row({ RECEIPT_NUMBER: `ZZ${i}` }))), run),
    { ok: false, reason: "too_big" });
  assertEquals(checkPart(csv(row({})).slice(0, -20), run).ok, false);
  // A fee line dated the 1st of the month of the range start is allowed.
  assert(checkPart(csv(row({ TRANS_DATE: "12/01/2026 00:00" })), run).ok);
});

Deno.test("only an answer starting with APPR is fuel; other money waits for staff", () => {
  const { lines } = buildJaaLines(parseJaaCsv(csv(
    row({ RECEIPT_NUMBER: "1", RESPONSE: "PENDING REVIEW" }),
    row({ RECEIPT_NUMBER: "2", AMOUNT: "-500.0000", DISPLAY_FUEL_AMOUNT: "-500", DISPLAY_FUEL_QUANTITY: "-2" }),
    row({ RECEIPT_NUMBER: "3", FUEL_TYPE: "(None)", DISPLAY_FUEL_AMOUNT: "0", DISPLAY_FUEL_QUANTITY: "0" }),
    row({ RECEIPT_NUMBER: "4", RESPONSE: "APPR-LIMIT EXCEEDED SOON" }),
    row({ RECEIPT_NUMBER: "5", RESPONSE: "" }),
    row({ RECEIPT_NUMBER: "6", RESPONSE: "DECLINED" }),
  )).rows, [CARD], ALLOWED);
  assertEquals(lines.map((l) => [l.kind, l.heldReason]), [
    ["held", "response"], ["held", "refund"], ["held", "not_fuel"], ["approved_fuel", undefined], ["held", "response"], ["declined", undefined],
  ]);
  assertEquals(lines[1].amount, -500);
  assertEquals(lines.map((l) => !!l.entry), [false, false, false, true, false, true]);
});

Deno.test("staff can say a held line is fuel, but never money back", () => {
  const rows = parseJaaCsv(csv(row({ RECEIPT_NUMBER: "1", RESPONSE: "PENDING" }), row({ RECEIPT_NUMBER: "2", AMOUNT: "-5" }))).rows;
  assertEquals(buildJaaLines(rows, [CARD], ALLOWED, true).lines.map((l) => l.kind), ["approved_fuel", "held"]);
});

const STANDARD = "AMOUNT_1,DISPLAY_FUEL_QUANTITY,DISPLAY_FUEL_AMOUNT,TRANS_DATE,LICENSE_NUMBER,CARD_CODE,VEHICLE_MODEL,TRANS_DATE_2,RECEIPT_NUMBER,VENDOR_NAME,DRIVER_NAME,RESPONSE,MILEAGE,FUEL_TYPE,AMOUNT,FUEL_QUANTITY,FUEL_AMOUNT";
Deno.test("the standard CSV reads its own line columns, not the report's totals", () => {
  const { rows } = parseJaaCsv(`${STANDARD}\r\n50809.6,227.31,50000,2026,1234AB,00002920RN0001,X,12/08/2026 15:38:39,ZZ1,FESCO,A B,APPROVAL,1,E10-87,5000.0000,22.63,5000.0000\r\n0,0,0,,,,,,,,,,,,,,\r\n`);
  const [l] = buildJaaLines(rows, [CARD], ALLOWED).lines;
  assertEquals([rows.length, l.companyCode, l.date, l.time, l.amount, l.liters, l.kind], [1, "00002920", "2026-12-08", "15:38:39", 5000, 22.63, "approved_fuel"]);
  assertThrows(() => parseJaaCsv(`${STANDARD},AMOUNT\r\n`), Error, "JAA_CSV_COLUMNS");
});

Deno.test("a 12-hour time is read right", () => {
  assertEquals(["12:05 AM", "12:05 PM", "3:05:06 PM"].map((t) => parseJaaTransDate(`12/08/2026 ${t}`)?.time), ["00:05:00", "12:05:00", "15:05:06"]);
});

Deno.test("a card that moved: the line goes to the fleet that had it, without today's car or driver", () => {
  const card = { ...CARD, assignmentHistory: [] };
  const make = () => buildJaaLines(parseJaaCsv(csv(row({}))).rows, [card], ALLOWED).lines[0];
  const same = make(); giveToFleet(same, "org-a");
  assertEquals([same.entry?.organizationId, same.entry?.vehicleId, same.entry?.driverId], ["org-a", "car-a", "drv-new"]);
  const moved = make(); giveToFleet(moved, "org-b");
  assertEquals([moved.entry?.organizationId, moved.card?.organizationId, moved.entry?.vehicleId, moved.entry?.driverId], ["org-b", "org-b", undefined, undefined]);
  const nobody = make(); giveToFleet(nobody, null);
  assertEquals([nobody.card, nobody.entry, nobody.heldReason], [undefined, undefined, "no_fleet"]);
});
