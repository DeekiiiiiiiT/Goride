/**
 * BU-ENG-24 — a second Create of the same car is success, not an error.
 *
 * The platform-catalog create route answers `409 { code: "ALREADY_IN_CATALOGUE", error: "This car is already in your
 * catalogue." }` (BU-ENG-23). The service must carry the code and the status, so the screens can find that car and put
 * the book on it instead of showing the owner an error.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createVehicleCatalog } from "./vehicleCatalogService";

const payload = {
  make: "Toyota",
  model: "Succeed",
  vehicle_class: "car" as const,
  production_start_year: 2018,
  production_end_year: null,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createVehicleCatalog's duplicate answer (BU-ENG-24)", () => {
  it("carries the route's ALREADY_IN_CATALOGUE code and 409 status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ error: "This car is already in your catalogue.", code: "ALREADY_IN_CATALOGUE" }),
            { status: 409, headers: { "Content-Type": "application/json" } },
          ),
      ),
    );

    await expect(createVehicleCatalog("token", payload)).rejects.toMatchObject({
      code: "ALREADY_IN_CATALOGUE",
      status: 409,
      message: "This car is already in your catalogue.",
    });
  });

  it("still reports a real refusal as an error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: "model is required" }), {
            status: 400,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );

    await expect(createVehicleCatalog("token", payload)).rejects.toMatchObject({
      status: 400,
      message: "model is required",
    });
  });
});
