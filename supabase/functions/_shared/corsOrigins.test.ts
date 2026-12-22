import { assertEquals } from "jsr:@std/assert@1";
import { buildCorsOriginFn } from "./corsOrigins.ts";

Deno.test("CORS: Roam Plug and Partners get in, look-alikes don't", () => {
  const before = Deno.env.get("CORS_ALLOWED_ORIGINS");
  Deno.env.set("CORS_ALLOWED_ORIGINS", "https://roamfleet.co");
  try {
    const allow = buildCorsOriginFn();
    for (const o of ["https://roamplug.app", "https://www.roamplug.app", "https://partners.roamplug.app", "https://roamfleet.co", "https://localhost", "http://127.0.0.1:5204"]) {
      assertEquals(allow(o), o);
    }
    for (const o of ["https://evilroamplug.app", "https://roamplug.app.evil.example", "https://partners-roamplug.app", "https://roamplug.co", "null", ""]) {
      assertEquals(allow(o), null);
    }
  } finally {
    if (before === undefined) Deno.env.delete("CORS_ALLOWED_ORIGINS"); else Deno.env.set("CORS_ALLOWED_ORIGINS", before);
  }
});
