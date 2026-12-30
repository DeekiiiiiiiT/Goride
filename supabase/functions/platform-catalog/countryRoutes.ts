import type { Hono } from "https://deno.land/x/hono@v4.3.11/mod.ts";

/**
 * The country packs, for the apps: which countries are live, and everything one needs to look right there
 * (money, clock, phone numbers, area names). Public; a country still being built is never shown.
 */
const LIST = "code,name,min_lat,max_lat,min_lng,max_lng";
const PACK = `${LIST},currency,money_sign,fuel_low,fuel_high,time_zone,week_starts_on,distance_unit,area_name,area_name_plural,areas,dial_code,phone_pattern,phone_example,local_area_code,emergency`;
const HOUR = { "Cache-Control": "public, max-age=3600" };
/** The pack holds support's number, and a changed one should be seen soon. */
const FIVE = { "Cache-Control": "public, max-age=300" };
const NO_STORE = { "Cache-Control": "no-store" };

type Row = Record<string, unknown>;

const listed = (r: Row) => ({ code: r.code, name: r.name, box: { minLat: r.min_lat, maxLat: r.max_lat, minLng: r.min_lng, maxLng: r.max_lng } });

export const pack = (r: Row, transport: Row[] = [], contact: Row | null = null) => ({
  ...listed(r),
  money: { currency: r.currency, sign: r.money_sign },
  // What a litre costs there. Null: nobody has said, so the app doesn't check.
  fuel: r.fuel_low == null || r.fuel_high == null ? null : { low: Number(r.fuel_low), high: Number(r.fuel_high) },
  timeZone: r.time_zone,
  weekStartsOn: r.week_starts_on,
  distanceUnit: r.distance_unit,
  areaName: r.area_name,
  areaNamePlural: r.area_name_plural,
  areas: r.areas,
  phone: { dialCode: r.dial_code, pattern: r.phone_pattern, example: r.phone_example, localAreaCode: r.local_area_code },
  emergency: r.emergency ?? [],
  // How to reach Roam there. Empty: the app shows no button for it.
  support: { whatsapp: contact?.whatsapp ?? null, email: contact?.email ?? null },
  transport: transport.map((t) => ({ id: t.slug, name: t.short_name, icon: t.icon })),
});

// deno-lint-ignore no-explicit-any
export function registerCountryRoutes(app: Hono<any>, db: () => any) {
  const live = (columns: string) => db().schema("geo").from("country").select(columns).eq("status", "live");

  app.get("/v1/countries", async (c) => {
    const { data, error } = await live(LIST).order("name");
    if (error) {
      console.error("[countries]", error.message);
      return c.json({ error: "Couldn't load countries" }, 500, NO_STORE);
    }
    return c.json({ countries: (data as Row[]).map(listed) }, 200, HOUR);
  });

  app.get("/v1/countries/:code", async (c) => {
    const code = c.req.param("code").toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) return c.json({ error: "Country not found" }, 404, NO_STORE);
    const [{ data, error: packError }, { data: transport, error: transportError }, { data: contact, error: contactError }] = await Promise.all([
      live(PACK).eq("code", code).maybeSingle(),
      db().schema("places").from("transport_type").select("slug,short_name,icon").eq("country", code).order("sort"),
      db().schema("explorer").from("contact").select("whatsapp,email").eq("country", code).maybeSingle(),
    ]);
    // The app opens without support's number; without the rest it can't.
    if (contactError) console.error("[countries] contact", contactError.message);
    const error = packError || transportError;
    if (error) {
      console.error("[countries]", error.message);
      return c.json({ error: "Couldn't load this country" }, 500, NO_STORE);
    }
    return data ? c.json({ country: pack(data as Row, transport as Row[], contact as Row | null) }, 200, FIVE) : c.json({ error: "Country not found" }, 404, NO_STORE);
  });
}
