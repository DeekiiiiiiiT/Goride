import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  canDriverFixPaid,
  driverStatus,
  pageFileKey,
  pageUrlBelongs,
  paperFlags,
  paybackAmountFor,
  readCapturedAt,
  readCreateBody,
  readPaid,
} from "./service_papers_core.ts";
import { parsePaperRead, type PaperRead } from "./service_paper_read.ts";
import { GIVE_UP_AFTER, runServicePaperReader, type PaperReaderDeps } from "./service_paper_reader.ts";

const CAP = "0f8fad5b-d9cb-469f-a165-70867728950e";
const link = (org: string, kind: string, cap = CAP) =>
  `https://x.supabase.co/functions/v1/file-link?b=private&k=${encodeURIComponent(`evidence/${org}/maintenance_invoice/${cap}-${kind}.jpg`)}&e=1&s=ab`;

const SHOP = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    paperKind: "invoice",
    date: { value: "2026-12-03", sure: true },
    shop: { value: "Big Shop", sure: true },
    invoiceNumber: { value: "A-77", sure: true },
    total: { value: 12000, sure: true },
    currency: { value: "JMD", sure: true },
    lines: [{ kind: "job", rawText: "Oil change", description: "Oil change", amount: 12000 }],
    ...extra,
  });

Deno.test("readCreateBody: needs a capture id, a page photo and an amount when the driver paid", () => {
  assert("error" in readCreateBody({ pages: [{ fileUrl: link("o", "page1") }] }));
  assert("error" in readCreateBody({ captureId: CAP, pages: [] }));
  assert("error" in readCreateBody({ captureId: CAP, pages: [{ fileUrl: link("o", "mileage"), kind: "mileage" }] }));
  assert("error" in readCreateBody({ captureId: CAP, answer: "part", pages: [{ fileUrl: link("o", "page1") }] }));
  const ok = readCreateBody({ captureId: CAP.toUpperCase(), answer: "all", paidAmount: "5,000", pages: [{ fileUrl: link("o", "page1") }, { fileUrl: link("o", "page2") }] });
  assert(!("error" in ok));
  if (!("error" in ok)) {
    assertEquals(ok.captureId, CAP);
    assertEquals(ok.paidAmount, 5000);
    assertEquals(ok.paidMethod, "cash");
    assertEquals(ok.pages.map((p) => p.pageNo), [1, 2]);
  }
});

Deno.test("readPaid: fleet paid and not sure carry no amount", () => {
  assertEquals(readPaid({ answer: "fleet", paidAmount: 9 }), { answer: "fleet", amount: null, method: null });
  assertEquals(readPaid({ answer: "unsure" }), { answer: "unsure", amount: null, method: null });
  assertEquals(readPaid({}), { answer: "fleet", amount: null, method: null });
});

Deno.test("pageUrlBelongs: only this company's photo of this paper", () => {
  const page = { pageNo: 1, kind: "page" as const };
  assert(pageUrlBelongs(link("org-1", "page1"), "org-1", CAP, page));
  assert(!pageUrlBelongs(link("org-2", "page1"), "org-1", CAP, page));
  assert(!pageUrlBelongs(link("org-1", "page2"), "org-1", CAP, page));
  assert(!pageUrlBelongs(link("org-1", "page1", "11111111-1111-4111-8111-111111111111"), "org-1", CAP, page));
  assert(!pageUrlBelongs("https://evil.example/x.jpg", "org-1", CAP, page));
  assert(pageUrlBelongs(link("org-1", "mileage"), "org-1", CAP, { pageNo: 3, kind: "mileage" }));
});

Deno.test("canDriverFixPaid: only until Fleet opens the paper", () => {
  assert(canDriverFixPaid({ status: "sent" }));
  assert(canDriverFixPaid({ status: "to_check" }));
  assert(!canDriverFixPaid({ status: "to_check", checking_at: "2026-12-12T10:00:00Z" }));
  assert(!canDriverFixPaid({ status: "checking" }));
  assert(!canDriverFixPaid({ status: "logged" }));
});

Deno.test("driverStatus: chips and reasons", () => {
  assertEquals(driverStatus({ status: "to_check" }).chip, "sent");
  assertEquals(driverStatus({ status: "rejected", rejected_reason: "Not our car" }), { chip: "rejected", reason: "Not our car" });
  assertEquals(driverStatus({ status: "joined" }, "2026-12-03").reason, "Same as the one sent on 3 Dec");
});

Deno.test("paybackAmountFor: Fleet's answer wins, never above the service", () => {
  assertEquals(paybackAmountFor("fleet", 5000, 12000), 0);
  assertEquals(paybackAmountFor("part", 5000, 12000), 5000);
  assertEquals(paybackAmountFor("all", null, 12000), 12000);
  assertEquals(paybackAmountFor("all", 15000, 12000), 12000);
});

// ---------------------------------------------------------------- the reader job

type Store = {
  papers: Map<string, Record<string, unknown>>;
  lines: Map<string, Record<string, unknown>[]>;
  finished: Array<[string, string | null]>;
};

function deps(store: Store, opts: { read?: (n: number) => PaperRead; fail?: boolean; attempts?: number; pages?: number } = {}): PaperReaderDeps {
  return {
    claim: () => Promise.resolve([...store.papers.keys()].map((id) => ({ paper_id: id, organization_id: "org-1", attempts: opts.attempts ?? 1 }))),
    finish: (id, outcome) => {
      store.finished.push([id, outcome]);
      return Promise.resolve();
    },
    loadPaper: (id) => Promise.resolve(store.papers.get(id) ?? null),
    loadPages: () => Promise.resolve(Array.from({ length: opts.pages ?? 1 }, (_, i) => ({ file_url: `https://p/${i}`, kind: "page", page_no: i + 1 }))),
    carPlate: () => Promise.resolve("AB 1234"),
    findTwin: (_org, fp, id) => {
      for (const [k, p] of store.papers) if (k !== id && p.fingerprint === fp) return Promise.resolve(k);
      return Promise.resolve(null);
    },
    savePaper: (id, patch) => {
      store.papers.set(id, { ...store.papers.get(id), ...patch });
      return Promise.resolve();
    },
    saveLines: (id, rows) => {
      store.lines.set(id, rows);
      return Promise.resolve();
    },
    openPage: (url) => (opts.fail ? Promise.reject(new Error("404")) : Promise.resolve({ base64: url, mime: "image/jpeg" })),
    read: (pages) => Promise.resolve(opts.read ? opts.read(pages.length) : parsePaperRead(SHOP())),
    now: () => new Date("2026-12-12T12:00:00Z"),
  };
}

function freshStore(...ids: string[]): Store {
  return {
    papers: new Map(ids.map((id) => [id, { id, organization_id: "org-1", vehicle_id: "v1", status: "sent", read_status: "waiting" }])),
    lines: new Map(),
    finished: [],
  };
}

Deno.test("reader: a read paper goes to Fleet's list with its lines", async () => {
  const store = freshStore("p1");
  const run = await runServicePaperReader(deps(store));
  assertEquals(run.read, 1);
  const p = store.papers.get("p1")!;
  assertEquals(p.status, "to_check");
  assertEquals(p.read_status, "read");
  assertEquals(p.total, 12000);
  assertEquals(p.fingerprint, "big shop|2026-12-03|12000.00|a77");
  assertEquals(store.lines.get("p1")!.length, 1);
  assertEquals(store.finished, [["p1", "read"]]);
});

Deno.test("reader: a blurry paper ends Needs a look with no guessed numbers", async () => {
  const store = freshStore("p1");
  await runServicePaperReader(deps(store, { read: () => parsePaperRead(JSON.stringify({ paperKind: "invoice", gaps: ["Too blurry to read"] })) }));
  const p = store.papers.get("p1")!;
  assertEquals(p.read_status, "needs_look");
  assertEquals(p.status, "to_check");
  assertEquals(p.total, null);
  assertEquals(p.fingerprint, null);
});

Deno.test("reader: the same bill twice is flagged, never merged", async () => {
  const store = freshStore("p1", "p2");
  await runServicePaperReader(deps(store));
  const a = store.papers.get("p1")!;
  const b = store.papers.get("p2")!;
  assertEquals(a.duplicate_of, null);
  assertEquals(b.duplicate_of, "p1");
  assert((b.flagged as string[]).includes("possible_duplicate"));
  assertEquals(b.status, "to_check"); // still its own paper
});

Deno.test("reader: no invoice number means no fingerprint and no match", async () => {
  const store = freshStore("p1", "p2");
  await runServicePaperReader(deps(store, { read: () => parsePaperRead(SHOP({ invoiceNumber: { value: null, sure: false } })) }));
  assertEquals(store.papers.get("p2")!.fingerprint, null);
  assertEquals(store.papers.get("p2")!.duplicate_of, null);
});

Deno.test("reader: a quote is a quote and carries no total", async () => {
  const store = freshStore("p1");
  await runServicePaperReader(deps(store, { read: () => parsePaperRead(SHOP({ paperKind: "quote" })) }));
  const p = store.papers.get("p1")!;
  assertEquals(p.paper_kind, "quote");
  assertEquals(p.total, null);
  assert((p.flagged as string[]).includes("quote"));
});

Deno.test("reader: a failed open retries, then gives up to Needs a look", async () => {
  const store = freshStore("p1");
  const first = await runServicePaperReader(deps(store, { fail: true, attempts: 1 }));
  assertEquals(first.retry, 1);
  assertEquals(store.papers.get("p1")!.read_status, "waiting");
  const last = await runServicePaperReader(deps(store, { fail: true, attempts: GIVE_UP_AFTER }));
  assertEquals(last.needsLook, 1);
  assertEquals(store.papers.get("p1")!.read_status, "needs_look");
  assertEquals(store.papers.get("p1")!.status, "to_check");
});

Deno.test("reader: a paper Fleet already closed is left alone", async () => {
  const store = freshStore("p1");
  store.papers.set("p1", { ...store.papers.get("p1"), status: "logged" });
  const run = await runServicePaperReader(deps(store));
  assertEquals(run.gone, 1);
  assertEquals(store.papers.get("p1")!.read_json, undefined);
});

Deno.test("split: lines given to two cars make two groups; one car is no split", async () => {
  const { splitGroups, readSplitBody } = await import("./service_papers_core.ts");
  const lines = [
    { id: "l1", line_no: 1, assigned_vehicle_id: "A" },
    { id: "l2", line_no: 2, assigned_vehicle_id: "B" },
    { id: "l3", line_no: 3, assigned_vehicle_id: "A" },
  ];
  const g = splitGroups(lines, { A: "wo1" })!;
  if (g.length !== 2 || g[0].vehicleId !== "A" || g[0].lineIds.join() !== "l1,l3" || g[0].loggedWorkOrderId !== "wo1" || g[1].loggedWorkOrderId !== null) {
    throw new Error(JSON.stringify(g));
  }
  if (splitGroups(lines.map((l) => ({ ...l, assigned_vehicle_id: "A" })), {}) !== null) throw new Error("one car is not a split");
  const ok = readSplitBody([{ vehicleId: "A", lineIds: ["l1"] }, { vehicleId: "B", lineIds: ["l2", "l3"] }], ["l1", "l2", "l3"]);
  if ("error" in ok) throw new Error(ok.error);
  const twice = readSplitBody([{ vehicleId: "A", lineIds: ["l1"] }, { vehicleId: "B", lineIds: ["l1"] }], ["l1"]);
  if (!("error" in twice) || twice.error !== "A line is given to two cars.") throw new Error("dup line");
  const oneCar = readSplitBody([{ vehicleId: "A", lineIds: ["l1"] }, { vehicleId: "A", lineIds: ["l2"] }], ["l1", "l2"]);
  if (!("error" in oneCar)) throw new Error("one car");
  const stranger = readSplitBody([{ vehicleId: "A", lineIds: ["zz"] }, { vehicleId: "B", lineIds: ["l1"] }], ["l1"]);
  if (!("error" in stranger)) throw new Error("foreign line");
});

Deno.test("rejected cleanup deletes only that paper's own photo keys", async () => {
  const { rejectedPageKeys } = await import("./service_papers_core.ts");
  const cap = "11111111-2222-4333-8444-555555555555";
  const keys = rejectedPageKeys([
    `evidence/org1/maintenance_invoice/${cap}-page1.jpg`,
    `evidence/org1/maintenance_invoice/${cap}-mileage.jpg`,
    `evidence/org1/maintenance_invoice/99999999-2222-4333-8444-555555555555-page1.jpg`,
    `evidence/org1/fuel_receipt/${cap}-page1.jpg`,
    null,
  ], cap);
  if (keys.length !== 2) throw new Error(JSON.stringify(keys));
});

// ── P1.5 offline sends ──
Deno.test("P1.5 scan time: kept as sent; a time from the future or junk is dropped", () => {
  const now = Date.parse("2026-12-17T12:00:00Z");
  assertEquals(readCapturedAt("2026-12-17T09:30:00.000Z", now), "2026-12-17T09:30:00.000Z");
  assertEquals(readCapturedAt("2026-12-17T12:04:00Z", now), "2026-12-17T12:04:00.000Z");
  assertEquals(readCapturedAt("2026-12-17T13:00:00Z", now), null);
  assertEquals(readCapturedAt("not a time", now), null);
  assertEquals(readCapturedAt(undefined, now), null);
});

Deno.test("P1.5 page file key: the same page re-sent has the same key", () => {
  assertEquals(pageFileKey("https://x/file?k=evidence%2Forg%2Fmaintenance_invoice%2Fcap-page2.jpg"), "evidence/org/maintenance_invoice/cap-page2.jpg");
  assertEquals(pageFileKey("https://x/file"), null);
  assertEquals(pageFileKey("not a link"), null);
  assertEquals(pageFileKey(null), null);
});

Deno.test("P1.5 a new read keeps 'scanned for a car he didn't have then' until Fleet picks the car", () => {
  const read = parsePaperRead(SHOP());
  assert(paperFlags(read, { flagged: ["car_not_his_at_capture"] }, null, null).includes("car_not_his_at_capture"));
  assert(!paperFlags(read, { flagged: [] }, null, null).includes("car_not_his_at_capture"));
});
