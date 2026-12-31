import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { carsForBooks } from "./cars_for_books.ts";
import { loadModelCars } from "./maintenance_manual_cars.ts";

/** The real database client, its one web call answered here. */
function clientAnswering(rows: unknown[], seen: URL[]) {
  return createClient("http://localhost:1", "test", {
    auth: { persistSession: false },
    global: {
      fetch: (input: Request | URL | string) => {
        seen.push(new URL(input instanceof Request ? input.url : String(input)));
        return Promise.resolve(new Response(JSON.stringify(rows), { headers: { "content-type": "application/json" } }));
      },
    },
  });
}

Deno.test("a manual looks at the cars in sight and at those hidden only for want of a manual", async () => {
  const seen: URL[] = [];
  await carsForBooks(clientAnswering([], seen), "id").eq("make", "Honda");
  assertEquals(seen[0].pathname, "/rest/v1/vehicle_catalog");
  assertEquals(seen[0].searchParams.get("merged_into_id"), "is.null");
  assertEquals(seen[0].searchParams.get("or"), '(status.is.null,status.neq.retired,status_reason.like."placeholder_hidden:*")');
});

Deno.test("a car hidden for want of a manual is still found by its book, so it is never added a second time", async () => {
  const car = (id: string, status: string, status_reason: string | null) => ({ id, make: "Honda", model: "Odyssey", chassis_code: id, status, status_reason, merged_into_id: null });
  const rows = [car("RC1", "active", null), car("RC4", "retired", "placeholder_hidden:active"), car("RX9", "retired", "hidden by staff")];
  // deno-lint-ignore no-explicit-any
  const found = await loadModelCars(clientAnswering(rows, []) as any, { make: "Honda", model: "Odyssey" } as any);
  assertEquals(found.map((c) => String(c.id)), ["RC1", "RC4"]);
});
