import { assertEquals } from "jsr:@std/assert@1";
import { pictureOf } from "./my_vehicle.ts";

Deno.test("the car's picture: there, on its way, or neither", () => {
  Deno.env.set("R2_PUBLIC_BASE_URL", "https://media.example");
  const now = new Date("2026-12-31T12:00:00Z"), key = "catalogue/images/a/v1.png", url = "https://media.example/catalogue/images/a/v1.png";
  assertEquals(pictureOf({ picture_look_at: null }, { r2_key: key, status: "ready" }, now), { url, coming: false });
  // A new one is being made: the one before it stays.
  assertEquals(pictureOf({ picture_look_at: null }, { r2_key: key, status: "generating" }, now), { url, coming: false });
  assertEquals(pictureOf({ picture_look_at: null }, { r2_key: null, status: "queued" }, now), { url: null, coming: true });
  assertEquals(pictureOf({ picture_look_at: null }, { r2_key: null, status: "failed" }, now), { url: null, coming: false });
  assertEquals(pictureOf({ picture_look_at: "2026-12-31T11:59:59Z" }, null, now), { url: null, coming: true });
  // Not today: the app doesn't wait for it.
  assertEquals(pictureOf({ picture_look_at: "2027-01-01T12:00:00Z" }, null, now), { url: null, coming: false });
  assertEquals(pictureOf({ picture_look_at: null }, null, now), { url: null, coming: false });
});
