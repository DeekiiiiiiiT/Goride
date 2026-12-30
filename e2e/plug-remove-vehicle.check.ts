import { expect, lit, person, PLUG_KEY, sql, test, type Person } from "./partnersCheckHelpers";
import { randomUUID } from "node:crypto";
import { TESTCOPY_API } from "./testcopySlot";

/** Roam Plug: "Fuel logs stay, the car leaves your garage" has to be true (docs/plans/roam-plug-revamp.md finding 27). */
async function api(p: Person, method: string, path: string, body?: unknown) {
  const r = await fetch(`${TESTCOPY_API}/functions/v1/explorer${path}`, {
    method, headers: { Authorization: `Bearer ${p.session.access_token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json() };
}
const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Jamaica" });
const count = (table: string, car: string) => Number(sql(`select count(*) from explorer.${table} where vehicle_id = ${lit(car)}`));

/** A person with one car, a fill, a service and two reminders. */
async function driver(nickname = "Old car") {
  const p = await person("Dana Test");
  expect((await api(p, "POST", "/join")).status).toBe(200);
  const car = randomUUID();
  sql(`insert into explorer.user_vehicle (id, user_id, year, make, model, nickname, plate, chassis, starting_odometer, fitness_scanned_at, registration_scanned_at, created_at) values (${lit(car)}, ${lit(p.id)}, 2020, 'Toyota', 'Roomy', ${lit(nickname)}, '7421 KP', 'M900A-0612345', 47000, now(), now(), now() - interval '60 days');
    insert into explorer.odometer_reading (user_id, vehicle_id, reading, source, recorded_at) values (${lit(p.id)}, ${lit(car)}, 47000, 'start', now() - interval '60 days')`);
  expect((await api(p, "POST", "/fuel-logs", { vehicleId: car, clientId: randomUUID(), litres: 35, amount: 6244, odometer: 47_500, grade: "e10_87" })).status).toBe(200);
  expect((await api(p, "POST", "/services", { vehicleId: car, key: randomUUID(), jobs: ["oil"], doneBy: "me", odometer: 47_600, doneOn: today })).status).toBe(200);
  expect((await api(p, "PUT", "/papers", { vehicleId: car, kind: "fitness", dueOn: "2027-06-18", remindDays: [30] })).status).toBe(200);
  return { p, car };
}

test("on the phone: Remove takes the car away and the fuel stays", async ({ page }) => {
  const { p, car } = await driver(); const before = count("odometer_reading", car);
  await page.goto("/#/welcome");
  await page.evaluate(([k, s]) => localStorage.setItem(k, s), [PLUG_KEY, JSON.stringify(p.session)]);
  await page.goto("/#/garage"); await page.reload();
  await expect(page.getByRole("heading", { name: "Old car" })).toBeVisible();
  // The old address of the remove step only opens the vehicle.
  await page.goto(`/#/garage/${car}/remove`);
  await expect(page).toHaveURL(/#\/garage$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Edit or remove" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove vehicle" }).click();
  await expect(page.getByText("Its reminders stop. Your fuel history stays.")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page).toHaveURL(/#\/me$/);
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
  expect((await api(p, "GET", "/my-vehicle")).body).toEqual({ vehicle: null });
});

test("a removed car can't be removed or logged to again", async () => {
  const { p, car } = await driver();
  expect((await api(p, "DELETE", `/vehicles/${car}`)).status).toBe(200);
  expect((await api(p, "DELETE", `/vehicles/${car}`)).status).toBe(404);
  expect((await api(p, "GET", `/care?vehicleId=${car}`)).status).toBe(404);
  expect((await api(p, "POST", "/fuel-logs", { vehicleId: car, clientId: randomUUID(), amount: 5000, litres: 28, odometer: 47_900 })).status).toBe(404);
  expect((await api(p, "POST", "/services", { vehicleId: car, key: randomUUID(), jobs: ["oil"], doneBy: "me", doneOn: today })).status).toBe(404);
  expect((await api(p, "POST", "/reminders", { vehicleId: car, kind: "fitness", dueOn: "2027-02-01" })).status).toBe(404);
  expect([count("fuel_log", car), count("service_log", car), count("reminder", car)]).toEqual([1, 1, 0]);
});

test("nobody can touch someone else's car", async () => {
  const { car } = await driver(); const other = (await driver("Other")).p;
  const before = ["fuel_log", "service_log", "reminder", "odometer_reading"].map((t) => count(t, car));
  expect((await api(other, "DELETE", `/vehicles/${car}`)).status).toBe(404);
  expect((await api(other, "POST", "/services", { vehicleId: car, key: randomUUID(), jobs: ["oil"], doneBy: "me", odometer: 99_999, doneOn: today })).status).toBe(404);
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
