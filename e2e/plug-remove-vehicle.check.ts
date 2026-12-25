import { expect, lit, person, PLUG_KEY, sql, test, type Person } from "./partnersCheckHelpers";
import { TESTCOPY_API } from "./testcopySlot";

/** Roam Plug: "Fuel logs stay, the car leaves your garage" has to be true (docs/plans/roam-plug-revamp.md finding 27). */
async function api(p: Person, method: string, path: string, body?: unknown) {
  const r = await fetch(`${TESTCOPY_API}/functions/v1/explorer${path}`, {
    method, headers: { Authorization: `Bearer ${p.session.access_token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json() };
}
const count = (table: string, car: string) => Number(sql(`select count(*) from explorer.${table} where vehicle_id = ${lit(car)}`));

/** A person with one car, a fill, a service and two reminders. */
async function driver(nickname = "Old car") {
  const p = await person("Dana Test");
  expect((await api(p, "POST", "/join")).status).toBe(200);
  const added = await api(p, "POST", "/vehicles", { make: "Toyota", model: "Roomy", year: 2020, nickname, startingOdometer: 47_000 });
  expect(added.status, JSON.stringify(added.body)).toBe(200);
  const car = added.body.vehicle.id as string;
  sql(`insert into explorer.fuel_log (user_id, vehicle_id, litres, amount, price_per_litre, odometer, client_id) values (${lit(p.id)}, ${lit(car)}, 35, 6244, 178.4, 47500, gen_random_uuid()::text)`);
  expect((await api(p, "POST", "/services", { vehicleId: car, opCode: "oil", odometer: 47_600, doneOn: "2026-12-10" })).status).toBe(200);
  expect((await api(p, "POST", "/reminders", { vehicleId: car, kind: "fitness", dueOn: "2027-01-18" })).status).toBe(200);
  return { p, car };
}

test("on the phone: Remove takes the car away and the fuel stays", async ({ page }) => {
  const { p, car } = await driver(); const before = count("odometer_reading", car);
  await page.goto("/#/welcome");
  await page.evaluate(([k, s]) => localStorage.setItem(k, s), [PLUG_KEY, JSON.stringify(p.session)]);
  await page.goto("/#/garage"); await page.reload();
  await page.getByText("Old car").first().click();
  await expect(page).toHaveURL(new RegExp(`/garage/${car}`));
  await page.goto(`/#/garage/${car}/remove`);
  await expect(page.getByText("Fuel logs stay, the car leaves your garage.")).toBeVisible();
  await page.getByRole("button", { name: /Delete Vehicle/ }).click();
  await expect(page).toHaveURL(/#\/garage$/);
  await expect(page.getByText("No vehicles yet")).toBeVisible();
  expect(count("fuel_log", car)).toBe(1);
  expect(count("service_log", car)).toBe(1);
  expect(count("odometer_reading", car)).toBe(before);
  expect(count("reminder", car)).toBe(0);
  // Me offers to add one again; the bar has no Vehicle.
  await page.goto("/#/me");
  await expect(page.getByRole("button", { name: /Add a vehicle/ })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Vehicle" })).toHaveCount(0);
});

test("the history is still theirs to see and download; a new car starts clean", async () => {
  const { p, car } = await driver();
  expect((await api(p, "DELETE", `/vehicles/${car}`)).status).toBe(200);
  expect((await api(p, "GET", "/garage")).body.vehicles).toEqual([]);
  expect((await api(p, "GET", "/fuel-logs")).body.logs).toHaveLength(1);
  expect((await api(p, "GET", "/services")).body.services).toHaveLength(1);
  const file = (await api(p, "GET", "/me/export")).body;
  expect(file.user_vehicle).toEqual([]);
  expect(file.removed_vehicle.map((v: { id: string }) => v.id)).toEqual([car]);
  expect(file.fuel_log).toHaveLength(1);
  const next = (await api(p, "POST", "/vehicles", { make: "Nissan", model: "AD", year: 2016, nickname: "New car" })).body.vehicle.id;
  expect((await api(p, "GET", "/garage")).body.vehicles.map((v: { id: string }) => v.id)).toEqual([next]);
  expect((await api(p, "GET", `/fuel-logs?vehicleId=${next}`)).body.logs).toEqual([]);
});

test("a removed car can't be removed or logged to again", async () => {
  const { p, car } = await driver();
  expect((await api(p, "DELETE", `/vehicles/${car}`)).status).toBe(200);
  expect((await api(p, "DELETE", `/vehicles/${car}`)).status).toBe(404);
  expect((await api(p, "GET", `/care?vehicleId=${car}`)).status).toBe(404);
  expect((await api(p, "POST", "/fuel-logs", { vehicleId: car, amount: 5000, litres: 28, odometer: 47_900 })).status).toBe(404);
  expect((await api(p, "POST", "/services", { vehicleId: car, opCode: "oil", doneOn: "2026-12-11" })).status).toBe(404);
  expect((await api(p, "POST", "/reminders", { vehicleId: car, kind: "fitness", dueOn: "2027-02-01" })).status).toBe(404);
  expect([count("fuel_log", car), count("service_log", car), count("reminder", car)]).toEqual([1, 1, 0]);
});

test("nobody can touch someone else's car", async () => {
  const { car } = await driver(); const other = (await driver("Other")).p;
  const before = ["fuel_log", "service_log", "reminder", "odometer_reading"].map((t) => count(t, car));
  expect((await api(other, "DELETE", `/vehicles/${car}`)).status).toBe(404);
  expect((await api(other, "POST", "/services", { vehicleId: car, opCode: "oil", odometer: 99_999, doneOn: "2026-12-11" })).status).toBe(404);
  expect((await api(other, "POST", "/reminders", { vehicleId: car, kind: "fitness", dueOn: "2027-02-01" })).status).toBe(404);
  expect(["fuel_log", "service_log", "reminder", "odometer_reading"].map((t) => count(t, car))).toEqual(before);
  expect(sql(`select removed_at is null from explorer.user_vehicle where id = ${lit(car)}`)).toBe("t");
  // A licence belongs to the person, so it needs no car.
  expect((await api(other, "POST", "/reminders", { kind: "licence", dueOn: "2028-01-01" })).status).toBe(200);
});

test("deleting the account still takes everything", async () => {
  const { p, car } = await driver();
  expect((await api(p, "DELETE", `/vehicles/${car}`)).status).toBe(200);
  sql(`delete from explorer.profile where user_id = ${lit(p.id)}`);
  expect([count("fuel_log", car), count("service_log", car), count("odometer_reading", car)]).toEqual([0, 0, 0]);
});
