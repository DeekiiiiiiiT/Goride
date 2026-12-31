import { assert, assertEquals, assertRejects, assertThrows } from "jsr:@std/assert@1";
import { cleanNumber, codeNumber, LicenceKeyMissing, markNumber, openNumber } from "./rental_licence.ts";
import { agreementPdf, billPdf, receiptPdf } from "./rental_papers.ts";
import { billRows, checkFiles, RentalError, rentalErrorFrom } from "./rental_routes.ts";

const A = "a7e50000-0000-4000-8000-000000000001", B = "a7e50000-0000-4000-8000-000000000002";
const id = "11111111-1111-4111-8111-111111111111";
Deno.env.set("RENTAL_LICENCE_KEY", "a-key-for-this-test-only-long-enough");

Deno.test("a licence number typed two ways is one licence", async () => {
  assertEquals(cleanNumber(" 123-456 789a "), "123456789A");
  assertEquals(await markNumber(A, "Jamaica", cleanNumber("123 456-789")), await markNumber(A, " jamaica", "123456789"));
  assert(await markNumber(A, "Jamaica", "123456789") !== await markNumber(B, "Jamaica", "123456789"));
  assert(await markNumber(A, "Jamaica", "123456789") !== await markNumber(A, "Canada", "123456789"));
});

Deno.test("a coded number opens only for its own company and is never the same twice", async () => {
  const one = await codeNumber(A, "123456789"), two = await codeNumber(A, "123456789");
  assert(one !== two && !one.includes("123456789"));
  assertEquals(await openNumber(A, one), "123456789");
  await assertRejects(() => openNumber(B, one));
  assertEquals(await openNumber(A, null), null);
});

Deno.test("no key: nothing is saved in the clear", async () => {
  Deno.env.delete("RENTAL_LICENCE_KEY");
  await assertRejects(() => codeNumber(A, "123456789"), LicenceKeyMissing);
  Deno.env.set("RENTAL_LICENCE_KEY", "a-key-for-this-test-only-long-enough");
});

Deno.test("only this company's own files, in the right folder", () => {
  checkFiles(A, { photos: [{ side: "front", file: `rental-files/${A}/${id}.jpg` }], damage: [{ files: [`rental-files/${A}/${id}.png`] }], licenceFrontFile: `rental-licences/${A}/${id}.jpg`, insuranceFile: null });
  for (const bad of [
    { photos: [{ file: `rental-files/${B}/${id}.jpg` }] },
    { damage: [{ files: [`rental-files/${B}/${id}.jpg`] }] },
    { file: `rental-licences/${A}/${id}.jpg` },
    { licenceFrontFile: `rental-files/${A}/${id}.jpg` },
    { draft: { damage: [{ files: ["https://elsewhere.example/x.jpg"] }] } },
    { file: `rental-files/${A}/../${B}/${id}.jpg` },
    { signatures: [{ file: 7 }] },
  ]) assertThrows(() => checkFiles(A, bad), RentalError);
});

Deno.test("a refusal keeps its words, its field and the right answer code", () => {
  const e = rentalErrorFrom({ message: "RENTAL:taken", details: "The car isn't free.", hint: '{"field":"dueAt"}' }) as RentalError;
  assertEquals([e.code, e.message, e.status, e.more.field], ["taken", "The car isn't free.", 409, "dueAt"]);
  assertEquals((rentalErrorFrom({ message: "RENTAL:needed", details: "Km", hint: "" }) as RentalError).status, 422);
  assert(!(rentalErrorFrom({ message: 'duplicate key value violates "x"' }) instanceof RentalError));
});

const money = { hireMinor: 1800000, extrasMinor: 389000, discountsMinor: 100000, paidMinor: 1800000, refundedMinor: 0, depositInMinor: 2500000, depositUsedMinor: 289000, depositOutMinor: 0, writtenOffMinor: 0, owedMinor: 0, depositHeldMinor: 2211000 };
const charge = (kind: string, amountMinor: number, more = {}) => ({ id, kind, amountMinor, pending: false, undoes: null, undone: false, ...more });

Deno.test("the bill's lines add up to its total; undone, opposite and not yet known charges are left out", () => {
  const { lines, after } = billRows({ days: 3, money, payments: [], charges: [charge("late", 350000, { sum: "1 day" }), charge("toll", 39000), charge("discount", 100000, { reason: "Late pickup" }), charge("fuel", 5000, { undone: true }), charge("fuel", 5000, { undoes: id }), charge("damage", 0, { pending: true })] } as never);
  const total = lines.at(-1)!;
  assertEquals(total.amountMinor, 2089000);
  assertEquals(lines.slice(0, -1).reduce((s, x) => s + (x.amountMinor ?? 0), 0), total.amountMinor);
  assertEquals(after.find((x) => x.bold)?.label, "Owed");
});

const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
Deno.test("the papers are made, with signatures, long wording and odd characters", async () => {
  const text = `Renter: Zoë 🚗 Brown\n\n${"The renter pays all tolls. ".repeat(500)}\n${"x".repeat(400)}`;
  const agreement = await agreementPdf({ company: "Island Cars", number: 1042, text, at: "2027-01-11T19:00:00Z", undoneAt: "2027-01-11T19:30:00Z", mark: "ab".repeat(32), signatures: [{ name: "Zoë Brown", at: "2027-01-11T19:00:00Z", png: PNG }, { name: "Andrew", png: null }] });
  const bill = await billPdf({ company: "Island Cars", number: 1042, day: "2027-01-14", facts: [{ label: "Renter", value: "Zoë" }], ...billRows({ days: 1, money, charges: [], payments: [] } as never), closed: true });
  const receipt = await receiptPdf({ company: "Island Cars", number: 1042, receipt: 214, day: "2027-01-11", rows: [{ label: "Amount", amountMinor: 2639050, bold: true }], undone: true });
  for (const f of [agreement, bill, receipt]) assertEquals(new TextDecoder().decode(f.slice(0, 5)), "%PDF-");
  assert(agreement.length > bill.length);
  if (Deno.env.get("KEEP_PAPERS")) await Deno.writeFile(`${Deno.env.get("KEEP_PAPERS")}/agreement.pdf`, agreement);
});
