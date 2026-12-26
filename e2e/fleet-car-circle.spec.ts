import { expect, test } from "@playwright/test";

/** Dashboard rows: the whole car shows, centred, in its round picture. A wide made-up picture stands in for the car. */
const CAR = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320"><rect width="480" height="320" fill="#fff"/><rect x="50" y="90" width="380" height="140" rx="40" fill="#1d4ed8"/><circle cx="140" cy="235" r="34"/><circle cx="340" cy="235" r="34"/></svg>`;

test("the whole car fits in the circle", async ({ page }) => {
  // The fake cars have no picture, so every car in the answers gets one.
  await page.route("**/made-up-car.svg*", (r) => r.fulfill({ contentType: "image/svg+xml", body: CAR }));
  const url = "https://files.roam.test/made-up-car.svg";
  await page.route(/\/functions\/v1\//, async (r) => {
    if (r.request().method() !== "GET") return r.continue();
    const res = await r.fetch().catch(() => null);
    if (!res) return r.abort().catch(() => {});
    const text = await res.text().catch(() => "");
    if (!/licensePlate|license_plate/.test(text)) return r.fulfill({ response: res, body: text }).catch(() => {});
    const add = (o: any) => { if (o && typeof o === "object") { if ("licensePlate" in o || "license_plate" in o) Object.assign(o, { image: url, picture: { status: "ready", url } }); Object.values(o).forEach(add); } };
    const json = JSON.parse(text);
    add(json);
    return r.fulfill({ response: res, json }).catch(() => {});
  });
  await page.goto("/");
  const cars = page.locator('main img[src*="made-up-car"]').filter({ visible: true });
  test.skip((page.viewportSize()?.width ?? 0) >= 768, "tablet and desktop rows show the driver only");
  const img = cars.first();
  await expect(img).toBeVisible({ timeout: 20_000 });
  const box = await img.evaluate((e) => {
    const i = (e as HTMLImageElement).getBoundingClientRect();
    const o = e.parentElement!.getBoundingClientRect();
    return { fit: getComputedStyle(e).objectFit, pos: getComputedStyle(e).objectPosition, dx: Math.abs(i.x + i.width / 2 - o.x - o.width / 2), dy: Math.abs(i.y + i.height / 2 - o.y - o.height / 2) };
  });
  expect(box.fit).toBe("contain");
  expect(box.pos).toBe("50% 50%");
  expect(box.dx).toBeLessThan(1);
  expect(box.dy).toBeLessThan(1);
  if (process.env.SHOTS) await img.locator("..").screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-circle.png`, scale: "css" });
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
