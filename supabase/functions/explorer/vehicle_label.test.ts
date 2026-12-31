import { assert, assertEquals } from "jsr:@std/assert@1";
import { Hono } from "npm:hono@4.3.11";
import { AiAllowanceError } from "../_fleet-server/ai_blocked.ts";
import { cleanHeic, cleanPhoto, cleanPng, cleanWebp } from "./clean_photo.ts";
import { registerMyVehicle } from "./my_vehicle.ts";
import { labelSent, LABEL_PROMPT, readLabel, setUp, tellLabels } from "./vehicle_label.ts";

const te = new TextEncoder(), has = (b: Uint8Array | null, w: string) => new TextDecoder("latin1").decode(b || new Uint8Array()).includes(w);
const cat = (...p: (Uint8Array | number[] | string)[]) => { const parts = p.map((x) => (typeof x === "string" ? te.encode(x) : Uint8Array.from(x))); const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of parts) { out.set(x, at); at += x.length; } return out; };
const n = (v: number, size = 4) => Array.from({ length: size }, (_, i) => Math.floor(v / 256 ** (size - 1 - i)) & 255);
const DOT = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

Deno.test("a photo's place and time never leave with it: PNG", () => {
  const note = (kind: string, words: string) => cat(n(words.length), kind, words, [0, 0, 0, 0]);
  const dirty = cat(DOT.slice(0, 33), note("eXIf", "SECRETGPS"), note("tEXt", "SECRETNAME"), note("zzZz", "SECRETNEW"), DOT.slice(33), "SECRETAFTER");
  assertEquals(cleanPng(dirty), DOT);
  assertEquals([cleanPng(DOT.slice(0, 40)), cleanPng(DOT.slice(0, 8))], [null, null]);
});
Deno.test("a photo's place and time never leave with it: WebP", () => {
  const le = (v: number) => n(v).reverse(), part = (kind: string, body: Uint8Array | number[] | string) => { const b = cat(body); return cat(kind, le(b.length), b, b.length % 2 ? [0] : []); };
  const file = (...parts: Uint8Array[]) => { const body = cat(...parts); return cat("RIFF", le(body.length + 4), "WEBP", body); };
  const flags = (f: number) => part("VP8X", [f, 0, 0, 0, 0, 0, 0, 0, 0, 0]), picture = part("VP8 ", [1, 2, 3]);
  assertEquals(cleanWebp(cat(file(flags(0x1c), picture, part("EXIF", "SECRETGPS"), part("XMP ", "SECRETNAME!")), "SECRETAFTER")), file(flags(0x10), picture));
  assertEquals(cleanWebp(file(picture).slice(0, 18)), null);
});
Deno.test("a photo's place and time never leave with it: iPhone's HEIC", () => {
  const box = (kind: string, ...body: (Uint8Array | number[] | string)[]) => { const b = cat(...body); return cat(n(b.length + 8), kind, b); };
  const infe = (id: number, kind: string) => box("infe", [2, 0, 0, 0], n(id, 2), n(0, 2), kind, [0]);
  const make = (exifSize: number, way = 0, infeVersion = 2) => {
    const items = [infe(1, "hvc1"), infe(2, "Exif"), infe(3, "mime")]; if (infeVersion !== 2) items[1][8] = infeVersion;
    const build = (from: number) => cat(box("ftyp", "heic", n(0), "mif1heic"), box("meta", [0, 0, 0, 0], box("iinf", [0, 0, 0, 0], n(3, 2), ...items),
      box("iloc", [1, 0, 0, 0], [0x44, 0x00], n(3, 2), ...[[1, 7, from, 0], [2, exifSize, from + 7, 0], [3, 7, 0, way]].map(([id, size, at, w]) => cat(n(id, 2), n(w, 2), n(0, 2), n(1, 2), n(at), n(size)))), box("idat", "SECRETX")), box("mdat", "PICTURESECRETGPS"), box("sefd", "SECRETPHONE"));
    const at = new TextDecoder("latin1").decode(build(0)).indexOf("PICTURE"); return build(at);
  };
  const clean = cleanHeic(make(9, 1)), sent = make(9, 1);
  assertEquals([has(clean, "SECRET"), has(clean, "PICTURE"), clean?.length, has(sent, "SECRET")], [false, true, sent.length, true]);
  // One we can't take apart is refused, never sent as it came.
  assertEquals([cleanHeic(make(99999)), cleanHeic(make(9, 2)), cleanHeic(make(9, 1, 1)), cleanPhoto(sent.slice(0, 60))], [null, null, null, null]);
});

Deno.test("what a label says: codes as printed, and nothing we didn't ask for", () => {
  assertEquals(readLabel({ modelCode: " dba–m900a － gbme ", frameNumber: "M900A-0412207", engineCode: "1kr-fe", cc: "996 cc", gearboxCode: "B1", colourCode: "w09", trimCode: "FA10", ownerName: "never" }),
    { code: "DBA-M900A-GBME", frame: "M900A-0412207", engine: "1KR-FE", cc: 996, gearbox: "B1", colour: "W09", trim: "FA10" });
  assertEquals(readLabel({ modelCode: "X".repeat(60), cc: "12", frameNumber: null, engineCode: {} }), { code: "", frame: "", engine: "", cc: null, gearbox: "", colour: "", trim: "" });
  assert(!/owner|address/i.test(LABEL_PROMPT));
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
  assertEquals([labelSent({ id }), labelSent({ why: "later" }), labelSent({ why: "confirmed" }), labelSent(undefined), labelSent("x")], [{ read: id }, { why: "later" }, null, null, null]);
});
Deno.test("what a vehicle can be, and when it still asks for the label", () => {
  const s = (catalog_variant_id: string | null, label_state: string) => { const x = setUp({ catalog_variant_id, label_state }); return `${x.state} ${x.finish}`; };
  assertEquals([s("c", "confirmed"), s("c", "not_asked"), s("c", "waiting"), s("c", "no_code"), s(null, "later"), s(null, "waiting"), s("c", "unreadable"), s("c", "not_found")], ["known false", "car true", "car false", "car false", "setting_up true", "setting_up false", "car true", "car true"]);
});

const V = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
/** The label route with a pretend database and reader. */
function desk(o: { vehicle?: Record<string, unknown> | null; slot?: unknown; give?: unknown; read?: () => Promise<Record<string, unknown>>; open?: boolean; still?: boolean; put?: () => Promise<void> }) {
  const steps: string[] = [], app = new Hono();
  const from = (table: string) => { const q: Record<string, unknown> = {}; for (const k of ["select", "eq", "is"]) q[k] = () => q; q.delete = () => ({ eq: () => { steps.push(`delete ${table}`); return Promise.resolve({ error: null }); } }); q.maybeSingle = () => Promise.resolve({ data: table === "user_vehicle" ? o.vehicle ?? null : o.still === false ? null : { path: "x" }, error: null }); return q; };
  const rpc = (fn: string) => { steps.push(fn); return Promise.resolve({ data: fn === "start_paper_read" ? o.slot ?? { id: "s1" } : fn === "give_label" ? o.give : true, error: null }); };
  registerMyVehicle(app, {
    admin: () => ({ schema: () => ({ from, rpc }) }), who: () => Promise.resolve({ id: "u1" }), profile: () => Promise.resolve(), open: () => Promise.resolve(o.open ?? true),
    photo: { on: () => true, labelPath: (ext: string) => `explorer/label/x.${ext}`, putLabel: (_: string, bytes: Uint8Array, kind: string) => { steps.push(`stored ${kind} ${has(bytes, "SECRET")}`); return (o.put ?? (() => Promise.resolve()))(); }, remove: () => { steps.push("removed"); return Promise.resolve(); } },
    reader: () => ({ now: () => new Date(), loadSettings: () => Promise.resolve({}), assertUserRateLimit: () => Promise.resolve(null), assertOrgRateLimit: () => Promise.resolve(null), recordRead: () => Promise.resolve(),
      callReader: (input: { imageBytes: Uint8Array; prompt: string; quick?: boolean }) => { steps.push(`paid ${has(input.imageBytes, "SECRET")} ${input.prompt === LABEL_PROMPT && input.quick === true}`); return (o.read ?? (() => Promise.resolve({ modelCode: "DBA-M900A-GBME", frameNumber: "M900A-0412207" })))(); } }),
  } as never);
  const send = async (more: Record<string, string> = { vehicleId: V }, file: Uint8Array = cat(DOT, "SECRET")) => { const form = new FormData(); form.append("file", new File([file as BlobPart], "l.png")); for (const [k, v] of Object.entries(more)) form.append(k, v); const r = await app.request("/vehicle-label/read", { method: "POST", body: form }); return [r.status, await r.json()] as const; };
  return { steps, send };
}
const mine = { id: V, make: "Toyota", chassis: "M900A-0412207", cc: 996, label_state: "later", catalog_variant_id: "c" };
Deno.test("a label's photo is kept only when Dominion has to look at it, without where it was taken", async () => {
  const waits = desk({ vehicle: mine, give: { answer: "waiting", keep: true } });
  assertEquals([await waits.send(), waits.steps], [[200, { answer: "waiting" }], ["start_paper_read", "paid false true", "give_label", "keep_label_photo", "stored image/png false"]]);
  const known = desk({ vehicle: mine, give: { answer: "matched", keep: false } }); assertEquals([(await known.send())[1], known.steps.length], [{ answer: "matched" }, 3]);
  const decided = desk({ vehicle: mine, give: { answer: "waiting", keep: true }, still: false }); await decided.send(); assertEquals(decided.steps.at(-1), "removed");
  // A file store that is down never stops the label.
  const down = desk({ vehicle: mine, give: { answer: "waiting", keep: true }, put: () => Promise.reject(new Error("down")) }); assertEquals([(await down.send())[0], down.steps.at(-1)], [200, "delete label_photo"]);
});
Deno.test("nothing is paid for when it's refused or already done", async () => {
  const none = async (o: Parameters<typeof desk>[0], more?: Record<string, string>, file?: Uint8Array) => { const d = desk(o), [status, body] = await d.send(more, file); return [status, (body as { code?: string; answer?: string }).code ?? (body as { answer?: string }).answer ?? "", d.steps.some((s) => s.startsWith("paid"))]; };
  assertEquals(await none({ vehicle: null }), [404, "", false]); assertEquals(await none({ vehicle: mine }, {}), [422, "papers", false]); assertEquals(await none({ vehicle: mine }, { papers: "{" }), [422, "papers", false]);
  assertEquals(await none({ vehicle: { ...mine, label_state: "confirmed" } }), [200, "matched", false]); assertEquals(await none({ vehicle: { ...mine, label_state: "waiting" } }), [200, "waiting", false]);
  assertEquals(await none({ vehicle: mine, slot: { refused: "hour" } }), [429, "limit", false]); assertEquals(await none({ vehicle: mine, open: false }), [429, "limit", false]); assertEquals(await none({ vehicle: mine }, undefined, DOT.slice(0, 40)), [422, "unreadable", false]);
  assertEquals(await none({ vehicle: mine }, undefined, cat("%PDF-1.4 and more words")), [415, "wrong_file", false]);
});
Deno.test("another car's label and one we can't read say so; a try is given back only when nothing was read", async () => {
  const other = desk({ vehicle: mine, give: { answer: "other_car" } }); assertEquals(await other.send(), [422, { error: "This label is from another car", code: "other_car" }]);
  const poor = desk({ vehicle: mine, give: { answer: "unreadable" } }); assertEquals([await poor.send(), poor.steps.includes("delete paper_read")], [[422, { error: "We couldn't read it", code: "unreadable" }], false]);
  const share = desk({ vehicle: mine, read: () => Promise.reject(new AiAllowanceError("gemini", "allowance_day", null)) }); assertEquals([(await share.send())[0], share.steps.at(-1)], [429, "delete paper_read"]);
  const down = desk({ vehicle: mine, read: () => Promise.reject(new Error("down")) }); assertEquals([(await down.send())[0], down.steps.includes("delete paper_read")], [503, false]);
});
Deno.test("finish setting up: marked before it's sent, never for a section that's off, and one failure stops nobody else", async () => {
  const steps: string[] = [], rows = ["off", "done", "bad", "ok"].map((u) => ({ user_id: u, vehicle_id: u, sent: 0 }));
  const sb = { schema: () => ({ rpc: (fn: string, a: { p_vehicle?: string }) => { if (fn === "mark_label_told") steps.push(`mark ${a.p_vehicle}`); return Promise.resolve({ data: fn === "labels_to_tell" ? rows : a.p_vehicle !== "done", error: null }); } }) };
  const got = await tellLabels(sb as never, { allowed: (u: string) => Promise.resolve(u !== "off"), tell: (_: unknown, u: string, title: string) => { if (u === "bad") return Promise.reject(new Error("x")); steps.push(`${u}: ${title}`); return Promise.resolve(); } } as never, new Date());
  assertEquals([got, steps], [{ told: 1, failed: 1 }, ["mark done", "mark bad", "mark ok", "ok: Finish setting up your car"]]);
});
