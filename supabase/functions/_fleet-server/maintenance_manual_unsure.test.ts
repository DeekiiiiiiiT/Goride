import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { CUT_GEARBOX, fullGearboxWords, runUnsurePass, type UnsureDeps, unsureMatch } from "./maintenance_manual_unsure.ts";
import { decideValueText } from "./maintenance_manual_decide.ts";
import { conditionRemark, specLabelFor } from "./maintenance_manual_item.ts";
import { type ParsedSpecRow, specKeyFor } from "./maintenance_manual_specs_prompt.ts";

type Call = { name: string; args: Record<string, unknown> };

const BOOK = "11111111-1111-4111-8111-111111111111";
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

/** A page of two unsure values: coolant 4.6 L (A) and engine oil 4.2 L (B). */
function fakeClient(pages: Array<Record<string, unknown>>) {
  const calls: Call[] = [];
  const order: string[] = [];
  const classifyRow = (id: string) => (id === A
    ? { spec_row_id: A, manual_id: BOOK, kind: "fluid", spec_key: "coolant_capacity_l", value_text: "4.6", evidence_page: 7, code: "not_sure", verdict: "wait" }
    : { spec_row_id: B, manual_id: BOOK, kind: "fluid", spec_key: "engine_oil_capacity_l", value_text: "4.2", evidence_page: 7, code: "not_sure", verdict: "wait" });
  const client = {
    rpc(name: string, args: Record<string, unknown>) {
      calls.push({ name, args });
      order.push(name);
      if (name === "mm_unsure_pages") return Promise.resolve({ data: pages, error: null });
      if (name === "mm_decide_classify") return Promise.resolve({ data: [classifyRow(String(args.p_spec_id))], error: null });
      if (name === "mm_unsure_confirm") return Promise.resolve({ data: true, error: null });
      return Promise.resolve({ data: null, error: null });
    },
    from(table: string) {
      const api = {
        select: () => api,
        eq: () => api,
        maybeSingle: () =>
          Promise.resolve({
            data: table === "maintenance_manual"
              ? { id: BOOK, title: "Honda Fit", market: "JP", file_key: "b.pdf", page_offset: 0 }
              : { reader: "gemini" },
            error: null,
          }),
      };
      return api;
    },
  };
  return { client: client as unknown as SupabaseClient, calls, order };
}

function deps(client: SupabaseClient, over: Partial<UnsureDeps> = {}): UnsureDeps {
  return {
    supabase: client,
    model: "m",
    // The second reader prints the coolant as 4.6 L (agrees with A) and the oil as 3.8 L (differs from B).
    readPage: async () => ({
      specs: [
        { kind: "fluid", key: "coolant_capacity_l", value: { value: "4.6", unit: "L" } },
        { kind: "fluid", key: "engine_oil_capacity_l", value: { value: "3.8", unit: "L" } },
      ],
    }),
    pagePdf: async () => new Uint8Array([7]),
    checkGuardsFor: async () => {},
    ...over,
  };
}

const PAGE = { manual_id: BOOK, evidence_page: 7, spec_ids: [A, B], pages_left: 5 };
const far = () => Date.now() + 120_000;

Deno.test("unsure: the try is counted before the page is read", async () => {
  const { client, order } = fakeClient([PAGE]);
  let readAt = -1;
  await runUnsurePass(deps(client, {
    readPage: async () => {
      readAt = order.length;
      return { rows: [] };
    },
  }), { defaultReader: "deepseek", deadline: far() });
  const tryAt = order.indexOf("mm_unsure_try_add");
  assertEquals(tryAt >= 0 && tryAt < readAt, true);
});

Deno.test("unsure: the other reader reads the page; same figure confirms, different figure is saved and waits", async () => {
  const { client, calls } = fakeClient([PAGE]);
  const readers: string[] = [];
  const base = deps(client);
  const res = await runUnsurePass({
    ...base,
    readPage: (reader, input) => {
      readers.push(reader);
      return base.readPage(reader, input);
    },
  }, { defaultReader: "deepseek", deadline: far() });
  assertEquals(readers, ["deepseek"], "the page was first read by gemini, so deepseek reads it again");
  const confirm = calls.filter((c) => c.name === "mm_unsure_confirm");
  const saves = calls.filter((c) => c.name === "mm_second_read_save");
  assertEquals(confirm.map((c) => c.args.p_spec_id), [A], "the matching figure confirms the unsure value");
  assertEquals(confirm[0].args.p_value, "4.6");
  assertEquals(saves.map((c) => c.args.p_spec_id), [B], "the different figure is saved and the value waits");
  assertEquals(saves[0].args.p_value, "3.8");
  assertEquals(res.confirmed, 1);
  assertEquals(res.disagreed, 1);
  assertEquals(res.pagesRead, 1);
  for (const s of saves) assertEquals(s.args.p_agrees, false);
});

Deno.test("unsure: a page with no saved copy is skipped, never read, and the try still counts", async () => {
  const { client, calls } = fakeClient([PAGE]);
  let reads = 0;
  const res = await runUnsurePass(deps(client, {
    pagePdf: async () => {
      throw new Error("page 7 has no saved copy");
    },
    readPage: async () => {
      reads += 1;
      return { rows: [] };
    },
  }), { defaultReader: "deepseek", deadline: far() });
  assertEquals(reads, 0);
  assertEquals(res.skipped, 2);
  assertEquals(calls.filter((c) => c.name === "mm_unsure_try_add").length, 1);
  assertEquals(calls.some((c) => c.name === "mm_unsure_confirm" || c.name === "mm_second_read_save"), false);
});

Deno.test("unsure: no time left -> nothing is started", async () => {
  const { client, calls } = fakeClient([PAGE]);
  const res = await runUnsurePass(deps(client), { defaultReader: "deepseek", deadline: Date.now() + 5_000 });
  assertEquals(res.stopped, "time");
  assertEquals(calls.some((c) => c.name === "mm_unsure_try_add"), false);
});

Deno.test("unsure: nothing due -> nothing read", async () => {
  const { client } = fakeClient([]);
  let reads = 0;
  const res = await runUnsurePass(deps(client, {
    readPage: async () => {
      reads += 1;
      return {};
    },
  }), { defaultReader: "deepseek", deadline: far() });
  assertEquals(reads, 0);
  assertEquals(res.pagesLeft, 0);
});

/** An unsure value as the decide rule describes it (its item key, label and printed remark). */
function unsureRow(kind: string, key: string, appliesTo: string | null, value: Record<string, unknown>) {
  return {
    kind,
    spec_key: specKeyFor(kind, key, appliesTo).key,
    value_text: decideValueText(kind, value),
    spec_label: specLabelFor(kind, key, appliesTo, value),
    applies_note: conditionRemark(kind, appliesTo, value),
    tyre_size: null,
  };
}
const line = (kind: string, key: string, appliesTo: string | null, value: Record<string, unknown>) =>
  ({ kind, key, appliesTo, value } as unknown as ParsedSpecRow);

Deno.test("unsure match (live 6 Dec): the same figure with the condition worded differently agrees", () => {
  const row = unsureRow("fluid", "differential_oil_capacity_l", "4WD, wide body", { value: "3.4", unit: "L" });
  const page = [
    line("fluid", "differential_oil_capacity_l", "Wide body (4WD)", { value: "3.4", unit: "L" }),
    line("fluid", "differential_oil_capacity_l", "Standard body (4WD)", { value: "3.3", unit: "L" }),
  ];
  assertEquals(unsureMatch(page, row).verdict, "agree");
});

Deno.test("unsure match (live 6 Dec): an oil grade with or without its standard words agrees", () => {
  const a = unsureRow("fluid", "engine_oil_grade", null, { value: "Toyota Genuine Motor Oil GLV-1 0W-8" });
  assertEquals(unsureMatch([line("fluid", "engine_oil_grade", null, { value: "0W-8" })], a).verdict, "agree");
  const b = unsureRow("fluid", "engine_oil_grade", null, { value: "0W-8" });
  assertEquals(unsureMatch([line("fluid", "engine_oil_grade", null, { value: "JASO GLV-1 0W-8" })], b).verdict, "agree");
});

Deno.test("unsure match: a different oil grade disagrees", () => {
  const row = unsureRow("fluid", "engine_oil_grade", null, { value: "0W-8" });
  assertEquals(unsureMatch([line("fluid", "engine_oil_grade", null, { value: "0W-20" })], row).verdict, "disagree");
});

Deno.test("unsure match: the same item with a different figure, and no line printing ours, disagrees", () => {
  const row = unsureRow("fluid", "coolant_capacity_l", null, { value: "6.6", unit: "L" });
  const res = unsureMatch([line("fluid", "coolant_capacity_l", null, { value: "7.1", unit: "L" })], row);
  assertEquals(res.verdict, "disagree");
  assertEquals(res.value, "7.1");
});

Deno.test("unsure match: nothing for this item on the page is 'not found', never a disagreement", () => {
  const row = unsureRow("fluid", "washer_capacity_l", "With rear wiper", { value: "4.8", unit: "L" });
  assertEquals(unsureMatch([line("fluid", "coolant_capacity_l", null, { value: "6.6", unit: "L" })], row).verdict, "not_found");
  assertEquals(unsureMatch([], row).verdict, "not_found");
});

Deno.test("unsure pass: 'not found' saves nothing", async () => {
  const { client, calls } = fakeClient([PAGE]);
  const res = await runUnsurePass(deps(client, { readPage: async () => ({ specs: [] }) }), { defaultReader: "deepseek", deadline: far() });
  assertEquals(res.notFound, 2);
  assertEquals(calls.some((c) => c.name === "mm_second_read_save" || c.name === "mm_unsure_confirm"), false);
});

// Batch C4 (T/M): Pixis Van 2012 p.258 - the first reader wrote "T/M, without rear heater" for the page's M/T車 / A/T車.
Deno.test("T/M: a cut-off gearbox word is spotted; the full words are not", () => {
  for (const w of ["T/M, without rear heater", "T車", "T車, with rear heater", "T / M"]) {
    assertEquals(CUT_GEARBOX.test(w), true, w);
  }
  for (const w of ["M/T, without rear heater", "A/T車", "AT/MT", "Automatic transmission", "Turbo", "M/T車"]) {
    assertEquals(CUT_GEARBOX.test(w), false, w);
  }
});

Deno.test("T/M: the second reader's line with the same figure gives the full gearbox words", () => {
  const row = unsureRow("fluid", "coolant_capacity_l", "T/M, without rear heater", { value: "5.3", unit: "L" });
  const page = [
    line("fluid", "coolant_capacity_l", "M/T, without rear heater", { value: "5.3", unit: "L" }),
    line("fluid", "coolant_capacity_l", "A/T, without rear heater", { value: "5.4", unit: "L" }),
  ];
  assertEquals(fullGearboxWords(page, row), "M/T, without rear heater");
  // The second reader cut it off as well, or printed no gearbox: nothing is taken.
  assertEquals(fullGearboxWords([line("fluid", "coolant_capacity_l", "T/M", { value: "5.3", unit: "L" })], row), null);
  assertEquals(fullGearboxWords([line("fluid", "coolant_capacity_l", "Without rear heater", { value: "5.3", unit: "L" })], row), null);
  // Two lines with the same figure and different gearboxes: the page does not say which, nothing is taken.
  assertEquals(fullGearboxWords([
    line("fluid", "coolant_capacity_l", "M/T", { value: "5.3", unit: "L" }),
    line("fluid", "coolant_capacity_l", "A/T", { value: "5.3", unit: "L" }),
  ], row), null);
});
