import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import { JsonAnswerError, MoreThanOneBookError, readJsonAnswer } from "./manual_json_answer.ts";
import { parseSpecsPage } from "./maintenance_manual_specs_prompt.ts";

Deno.test("page read: several {specs} pieces are joined into one specs list (live 4 Dec, Gemini)", () => {
  const got = readJsonAnswer(
    '{"specs":[{"kind":"fluid","key":"a"}],"type_codes":[]}\n{"specs":[{"kind":"fluid","key":"b"}]}',
    { moreThanOneBook: false },
  );
  assertEquals(got, { specs: [{ kind: "fluid", key: "a" }, { kind: "fluid", key: "b" }], type_codes: [] });
});

Deno.test("page read: a joined answer still parses as a page", () => {
  const raw = readJsonAnswer(
    '{"specs":[{"kind":"fluid","key":"engine_oil_capacity_l","value":{"value":4.2,"unit":"L"},"confidence":"high"}]}' +
      '{"specs":[{"kind":"fluid","key":"coolant_capacity_l","value":{"value":7.5,"unit":"L"},"confidence":"high"}]}',
    { moreThanOneBook: false },
  );
  assertEquals(parseSpecsPage(raw).rows.length, 2);
});

Deno.test("page read: plain row objects one after another become one list", () => {
  const got = readJsonAnswer('{"key":"a","value":"1"}\n{"key":"b","value":"2"}', { moreThanOneBook: false });
  assertEquals(got, [{ key: "a", value: "1" }, { key: "b", value: "2" }]);
});

Deno.test("page read: a mix of list pieces and plain objects is still refused", () => {
  assertThrows(
    () => readJsonAnswer('{"specs":[],"key":"x"}\n{"key":"b"}', { moreThanOneBook: false }),
    JsonAnswerError,
  );
});

Deno.test("document read: two book answers are still 'more than one book'", () => {
  assertThrows(() => readJsonAnswer('{"make":"Toyota"}\n{"make":"Toyota"}'), MoreThanOneBookError);
});
