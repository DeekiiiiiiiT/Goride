import { afterEach, describe, expect, it, vi } from "vitest";
import { exactSpot, findPlaces, readPlaces, searchUrl } from "./placeSearch";

const JM = { code: "JM", name: "Jamaica", min_lat: 17.6, max_lat: 18.6, min_lng: -78.5, max_lng: -76.1 };
const at = (lng: number, lat: number, properties: Record<string, string>) => ({ geometry: { coordinates: [lng, lat] as [number, number] }, properties: { countrycode: "JM", ...properties } });
afterEach(() => vi.unstubAllGlobals());

describe("place search", () => {
  it("asks for the country, near the pin", () => {
    const p = new URL(searchUrl("  kfc   spanish town ", JM, { lat: 17.98765, lng: -76.95432 })).searchParams;
    expect([p.get("q"), p.get("bbox"), p.get("lat"), p.get("lon")]).toEqual(["kfc spanish town", "-78.5,17.6,-76.1,18.6", "17.99", "-76.95"]);
    expect(new URL(searchUrl("kfc", JM, null)).searchParams.has("lat")).toBe(false);
  });
  it("shows each place once, with where it is, and only this country's", () => {
    const rows = readPlaces([
      at(-76.955, 17.991, { name: "KFC", street: "Condron Avenue", city: "Spanish Town", county: "Saint Catherine" }),
      at(-76.956, 17.992, { name: "KFC", street: "Condron Avenue", city: "Spanish Town", county: "Saint Catherine" }),
      at(-76.979, 18.034, { name: "KFC", street: "Walks Road", city: "Spanish Town", county: "Saint Catherine" }),
      at(-75.8, 20, { name: "KFC", countrycode: "CU" }), at(-76.9, 18, {}), at(-76.9, 18, { housenumber: "12", street: "Burke Road", city: "Spanish Town" }),
    ], "JM");
    expect(rows.map((r) => [r.name, r.sub])).toEqual([["KFC", "Condron Avenue, Spanish Town, Saint Catherine"], ["KFC", "Walks Road, Spanish Town, Saint Catherine"], ["12 Burke Road", "Spanish Town"]]);
    expect([rows[0].lat, rows[0].lng]).toEqual([17.991, -76.955]);
  });
  it("asks once for the same words, and a failed search is not remembered", async () => {
    const ask = vi.fn().mockResolvedValueOnce({ ok: false, status: 503 }).mockResolvedValue({ ok: true, json: async () => ({ features: [at(-76.95, 17.99, { name: "Zz Once" })] }) });
    vi.stubGlobal("fetch", ask);
    await expect(findPlaces("zz once", JM, null)).rejects.toThrow("503");
    expect((await findPlaces("zz once", JM, null))[0].name).toBe("Zz Once"); await findPlaces("zz once", JM, null);
    expect(ask).toHaveBeenCalledTimes(2);
  });
  it("numbers and plus codes are a spot already", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ features: [at(-76.95, 17.99, { name: "Spanish Town" })] }) }));
    expect(await exactSpot("18.0190, -76.8130", JM, { lat: 18, lng: -77 })).toEqual({ lat: 18.019, lng: -76.813 });
    expect(await exactSpot("kfc spanish town", JM, { lat: 18, lng: -77 })).toBeNull();
    const spot = await exactSpot("X2RV+4J Spanish Town", JM, { lat: 18.4, lng: -77.9 });
    expect(Math.abs(spot!.lat - 17.99) < 0.5 && Math.abs(spot!.lng + 76.95) < 0.5).toBe(true);
  });
});
