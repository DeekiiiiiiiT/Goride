import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { MAX_ROAD_LEGS, readRoadLegs, roadKmForLeg } from "./trip_road_km.ts";

const leg = { from: { lat: 18, lon: -76.8 }, to: { lat: 18.02, lon: -76.9 } };
const reply = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

Deno.test("legs: good ones are read, bad ones refuse the whole request, extra ones are cut", () => {
  assertEquals(readRoadLegs({ legs: [leg] }), [leg]);
  assertEquals(readRoadLegs({ legs: [] }), null);
  assertEquals(readRoadLegs(null), null);
  assertEquals(readRoadLegs({ legs: [{ from: leg.from }] }), null);
  assertEquals(readRoadLegs({ legs: [{ from: { lat: "18", lon: 1 }, to: leg.to }] }), null);
  assertEquals(readRoadLegs({ legs: Array(25).fill(leg) })?.length, MAX_ROAD_LEGS);
});

Deno.test("road km from Google; no road and nonsense answers give null", async () => {
  const google = (meters: number) => () => reply({ status: "OK", routes: [{ legs: [{ distance: { value: meters } }] }] });
  assertEquals(await roadKmForLeg(leg, "k", google(12_345) as typeof fetch), 12.35);
  assertEquals(await roadKmForLeg(leg, "k", google(900_000) as typeof fetch), null);
  assertEquals(await roadKmForLeg(leg, "k", (() => reply({ status: "ZERO_RESULTS" })) as typeof fetch), null);
});

Deno.test("the old Google service being off falls back to the new one", async () => {
  const f = ((url: string) =>
    String(url).includes("routes.googleapis.com")
      ? reply({ routes: [{ distanceMeters: 8_000 }] })
      : reply({ status: "REQUEST_DENIED", error_message: "This API project is not enabled (legacy)" })) as typeof fetch;
  assertEquals(await roadKmForLeg(leg, "k", f), 8);
});
