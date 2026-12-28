import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { readOdometerPhoto } from "./odometer_photo_read.ts";

const PHOTO = "data:image/png;base64,QUJD";
const seams = { guards: () => Promise.resolve(), log: () => Promise.resolve(), wait: () => Promise.resolve() };
const answer = (text: string, status = 200) => {
  const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fake = ((url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) });
    return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status }));
  }) as unknown as typeof fetch;
  return { fake, sent };
};

Deno.test("dashboard photo: the reading comes back, from the small model, with the photo's own type", async () => {
  Deno.env.set("GEMINI_API_KEY", "test");
  const { fake, sent } = answer('{"reading": 200412, "unit": "km", "confidence": "high"}');
  assertEquals(await readOdometerPhoto(PHOTO, { route: "t" }, fake, seams), { reading: 200412, unit: "km", confidence: "high" });
  assertEquals(sent[0].url.includes("gemini-3.5-flash-lite"), true);
  assertEquals(JSON.stringify(sent[0].body).includes('"mimeType":"image/png","data":"QUJD"'), true);
});

Deno.test("dashboard photo: no odometer in it gives no reading, never a guess", async () => {
  Deno.env.set("GEMINI_API_KEY", "test");
  assertEquals((await readOdometerPhoto(PHOTO, { route: "t" }, answer('{"reading": null}').fake, seams)).reading, null);
  assertEquals((await readOdometerPhoto(PHOTO, { route: "t" }, answer("").fake, seams)).reading, null);
});

Deno.test("dashboard photo: a refused call and a file that is no photo are errors", async () => {
  Deno.env.set("GEMINI_API_KEY", "test");
  await assertRejects(() => readOdometerPhoto(PHOTO, { route: "t" }, answer("x", 500).fake, seams), Error, "Couldn't read the odometer photo");
  await assertRejects(() => readOdometerPhoto("https://x/y.jpg", { route: "t" }, answer("x").fake, seams), Error, "Not a photo");
});

Deno.test("dashboard photo: a busy service is tried again; a refused photo is not", async () => {
  Deno.env.set("GEMINI_API_KEY", "test");
  const good = JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"reading": 91234}' }] } }] });
  const from = (statuses: number[]) => {
    let calls = 0;
    const fake = (() => Promise.resolve(new Response(good, { status: statuses[calls++] ?? 200 }))) as unknown as typeof fetch;
    return { fake, calls: () => calls };
  };
  const busy = from([503, 429, 200]);
  assertEquals((await readOdometerPhoto(PHOTO, { route: "t" }, busy.fake, seams)).reading, 91234);
  assertEquals(busy.calls(), 3);
  const refused = from([400, 200]);
  await assertRejects(() => readOdometerPhoto(PHOTO, { route: "t" }, refused.fake, seams));
  assertEquals(refused.calls(), 1);
});
