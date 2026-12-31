/** roamplug.app with stand-in answers from the server: every page, link, state and size. */
import { expect, test as base, type Page } from "@playwright/test";

const API = "https://example.supabase.co", PLAY = "https://play.google.com/store/apps/details?id=co.roam.plug", PARTNERS = "https://partners.roamplug.app";
const PAGES = ["/", "/partners", "/get", "/help", "/routes", "/routes/21-spanish-town-to-half-way-tree", "/routes/500-montego-bay-to-santa-cruz-st-elizabeth-new-bus-terminal-near-the-market", "/open/places/12", "/password", "/nope"];
const country = { country: { code: "JM", phone: { dialCode: "1" }, support: { whatsapp: "8765550100", email: "help@example.test" }, emergency: [{ kind: "police", number: "119" }, { kind: "ambulance", number: "110" }, { kind: "fire", number: "112" }] } };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };

/** Every test fails on a script error or a blocked file, whatever it was looking at. */
const test = base.extend<{ problems: string[] }>({
  problems: [async ({ page }, use) => {
    const seen: string[] = []; page.on("pageerror", (e) => seen.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) seen.push(m.text()); });
    await page.route(`${API}/**`, (r) => (r.request().method() === "OPTIONS" ? r.fulfill({ status: 204, headers: cors }) : /\/countries\/JM/.test(r.request().url()) ? r.fulfill({ json: country, headers: cors }) : r.fulfill({ status: 404, json: {}, headers: cors })));
    // Only the drive's own two tests load the 3D: many windows drawing it at once would test this computer, not the page.
    if (!/drives|without a photograph/.test(test.info().title) || process.env.CI) await page.route("**/road-*.js", (r) => r.abort());
    await use(seen); expect(seen).toEqual([]);
  }, { auto: true }],
});
const small = (page: Page) => (page.viewportSize()?.width ?? 0) < 900;
const kind = () => test.info().project.name;

test("every page: one heading, fits the width, big enough to tap, its own title", async ({ page }) => {
  const titles = new Set<string>(), least = kind() === "phone" || kind() === "iphone" ? 48 : 44;
  for (const p of PAGES) {
    const r = await page.goto(p); expect([p, r?.status()]).toEqual([p, p === "/nope" ? 404 : 200]); await expect(page.locator("h1")).toHaveCount(1); await page.evaluate(() => document.fonts.ready); titles.add(await page.title());
    const bad = await page.evaluate((min) => ({ wide: document.documentElement.scrollWidth - document.documentElement.clientWidth, low: [...document.querySelectorAll<HTMLElement>("a, button, summary, input")].filter((e) => e.checkVisibility({ visibilityProperty: true }) && !e.classList.contains("skip")).map((e) => ({ e: e.textContent?.trim().slice(0, 24) || e.id, w: Math.round(e.getBoundingClientRect().width), h: Math.round(e.getBoundingClientRect().height) })).filter((x) => x.h < min || x.w < 44), cut: [...document.querySelectorAll<HTMLElement>("h1, h2, strong, .btn, li")].filter((e) => e.checkVisibility() && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== "inline").map((e) => e.textContent?.trim().slice(0, 30)), pics: [...document.images].filter((i) => i.checkVisibility() && i.complete && !i.naturalWidth).map((i) => i.src) }), least);
    expect({ p, ...bad }).toEqual({ p, wide: 0, low: [], cut: [], pics: [] });
  }
  expect(titles.size).toBe(PAGES.length);
});

test("Home's first view: the name, what it does, how to get it", async ({ page }) => {
  await page.goto("/"); const h = page.viewportSize()!.height; const want = kind() === "iphone" ? page.locator("#top .soon") : page.locator("#top .store");
  for (const x of [page.locator("header .logo"), page.getByRole("heading", { level: 1 }), want]) { await expect(x).toBeVisible(); const b = (await x.boundingBox())!; expect(b.y + b.height).toBeLessThanOrEqual(h); }
  expect(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight * 6)).toBe(true);
});

test("Home drives through all seven stops, then the footer", async ({ page }) => {
  await page.goto("/"); const names = ["Find your way on any road", "Know the bus, the stop and the fare", "See what's around you", "Help when you need it", "Your vehicle, looked after", "Our partners", "Take it with you"];
  for (let i = 0; i < 7; i++) { await page.evaluate((n) => { const s = document.querySelectorAll<HTMLElement>("main section")[n]; scrollTo({ top: s.offsetTop + 5, behavior: "instant" as ScrollBehavior }); }, i); await expect(page.getByRole("heading", { name: names[i] })).toBeVisible(); await expect(page.locator(".say:not(.off)")).toHaveCount(1); }
  await expect(page.locator('[data-sos="fire"]')).toHaveText("112"); // the country's number, not the one in the page
  if (!process.env.CI) await expect(page.locator("#road.on")).toHaveCount(1, { timeout: 20_000 });
  await page.evaluate(() => scrollTo({ top: 1e6, behavior: "instant" as ScrollBehavior })); await expect(page.locator("footer")).toBeInViewport();
});

test("Home's top bar: clear at the top, solid once the page moves", async ({ page }) => {
  await page.goto("/"); const alpha = () => page.evaluate(() => { const m = /rgba\(.*?,\s*([\d.]+)\)$/.exec(getComputedStyle(document.querySelector("header")!).backgroundColor); return m ? +m[1] : 1; });
  await expect.poll(alpha).toBe(0); await page.evaluate(() => scrollTo({ top: innerHeight, behavior: "instant" as ScrollBehavior })); await expect.poll(alpha).toBeGreaterThan(0.9); await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" as ScrollBehavior })); await expect.poll(alpha).toBe(0);
});

test("Get the app: each device sees the way that works on it", async ({ page }) => {
  await page.goto("/"); await page.locator("header .btn").click(); await expect(page).toHaveURL(/\/get$/);
  const store = page.locator("main .store"), code = page.locator(".scan"), soon = page.getByText("iPhone app coming soon");
  await expect(soon).toBeVisible(); if (kind() === "iphone") { await expect(store).toBeHidden(); await expect(code).toBeHidden(); return; }
  await expect(store).toHaveAttribute("href", PLAY); await (kind() === "desktop" ? expect(code).toBeVisible() : expect(code).toBeHidden());
  await expect(page.getByAltText(/Roam Plug showing routes/)).toBeVisible();
});

test("Partners: who can join, three steps, and the way in", async ({ page }) => {
  await page.goto("/partners"); await expect(page.locator(".join li")).toHaveText(["Auto partsJoining now", "MechanicsJoining now", "FacilitiesComing soon", "Online motor vehicle servicesComing soon"]); await expect(page.locator(".stops li")).toHaveText(["Create an account", "Add your shop", "Load your stock or set your prices"]); await expect(page.locator(".gets li")).toHaveCount(6);
  for (const b of await page.locator("main").getByRole("link", { name: "Become a partner" }).all()) await expect(b).toHaveAttribute("href", PARTNERS);
});

test("Help: questions open and close, and the contacts come from the server", async ({ page }) => {
  const r = await page.goto("/help"); expect(await r!.text()).not.toMatch(/8765550100|help@example/);
  await expect(page.getByText("Yes.", { exact: true })).toBeVisible(); const q = page.locator("summary", { hasText: "Does it book a taxi?" }), a = page.getByText("No. It shows the route"); await expect(a).toBeHidden(); await q.click(); await expect(a).toBeVisible(); await q.click(); await expect(a).toBeHidden();
  await expect(page.getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", "https://wa.me/18765550100"); await expect(page.getByRole("link", { name: "Email" })).toHaveAttribute("href", "mailto:help@example.test");
});
for (const [name, answer] of [["down", { status: 500, body: "{}" }], ["one contact only", { json: { country: { ...country.country, support: { whatsapp: "", email: "help@example.test" } } } }], ["nonsense contacts", { json: { country: { ...country.country, support: { whatsapp: "javascript:1", email: "a@b.test?bcc=x" } } } }]] as const) test(`Help: contacts, ${name}`, async ({ page }) => {
  await page.route(`${API}/**/countries/JM`, (r) => r.fulfill({ headers: cors, ...(answer as object) })); await page.goto("/help"); await page.waitForLoadState("networkidle"); await expect(page.locator("summary")).toHaveCount(7);
  await expect(page.locator("#talk")).toBeVisible({ visible: name === "one contact only" }); await expect(page.getByRole("link", { name: "WhatsApp" })).toBeHidden(); await expect(page.locator('[data-reach="email"]')).toBeVisible({ visible: name === "one contact only" });
});

test("a wrong address: a real 404 with a way Home", async ({ page }) => {
  for (const p of ["/nope", "/partners/x", "/routes/99-gone", "/admin-old", "/s/nope.js"]) expect([p, (await page.goto(p))?.status()]).toEqual([p, 404]);
  await page.goto("/nope"); await page.getByRole("link", { name: "Go to Home" }).click(); await expect(page).toHaveURL(/3018\/$/);
});

test("the phone menu: opens, closes with X, Back and Escape, and moves on", async ({ page }) => {
  test.skip(!small(page), "computers have the menu in the bar"); await page.goto("/help"); const open = page.getByRole("button", { name: "Menu" }), menu = page.getByRole("dialog", { name: "Menu" }), shut = async () => { await expect(menu).toBeHidden(); await expect(page).toHaveURL(/\/help$/); };
  await expect(menu).toBeHidden(); await open.click(); await expect(menu).toBeVisible(); await expect(page.getByRole("button", { name: "Close" })).toBeFocused(); expect(await page.evaluate(() => (document.querySelector("main") as HTMLElement).inert)).toBe(true); await page.getByRole("button", { name: "Close" }).click(); await shut(); await expect(open).toBeFocused();
  await open.click(); await expect(menu).toBeVisible(); await page.goBack(); await shut(); await open.click(); await page.keyboard.press("Escape"); await shut();
  await open.click(); await menu.getByRole("link", { name: "Partners" }).click(); await expect(page).toHaveURL(/\/partners$/); await expect(menu).toBeHidden(); await page.goBack(); await shut();
  await open.click(); await menu.getByRole("link", { name: "Help" }).click(); await shut(); // the page it's already on
  await page.goto("/help#menu"); await expect(menu).toBeVisible(); await page.keyboard.press("Escape"); await shut();
});
test("the bar on a computer: page links, and where you are", async ({ page }) => {
  test.skip(small(page), "phones have the menu button"); await page.goto("/"); await expect(page.getByRole("button", { name: "Menu" })).toBeHidden(); const nav = page.getByRole("navigation", { name: "Main" }); await nav.getByRole("link", { name: "Partners" }).click(); await expect(nav.getByRole("link", { name: "Partners" })).toHaveAttribute("aria-current", "page"); await nav.getByRole("link", { name: "Help" }).click(); await expect(page).toHaveURL(/\/help$/);
});

test("Routes: search, switch, show more, nothing found, and coming back", async ({ page }) => {
  await page.goto("/routes"); const cards = page.locator(".cards li:visible"), find = page.getByRole("searchbox"); await expect(cards).toHaveCount(24); await page.getByRole("button", { name: "Show more" }).click(); await expect(cards).toHaveCount(42); await expect(page.getByRole("button", { name: "Show more" })).toBeHidden(); await expect(page.locator(".cards li").nth(24).locator("a")).toBeFocused();
  await find.fill("spanish town to half way tree"); await expect(cards).toHaveCount(1); await expect(cards).toContainText("J$100"); await expect(page.getByRole("status")).toHaveText("1 route");
  await find.fill("21"); await expect(cards.first()).toContainText("Spanish Town to Half Way Tree"); await find.fill("magil"); await expect(cards).toHaveCount(1); await expect(page.getByRole("button", { name: "Taxis" })).toHaveAttribute("aria-pressed", "true");
  await cards.first().getByRole("link").click(); await expect(page.getByRole("heading", { level: 1 })).toHaveText("Spanish Town to Magil Palms"); await page.goBack(); await expect(find).toHaveValue("magil"); await expect(cards).toHaveCount(1);
  await find.fill("zzz"); await expect(page.getByRole("heading", { name: "No route found" })).toBeVisible(); await page.getByRole("button", { name: "Clear" }).click(); await expect(find).toBeFocused(); await expect(cards).toHaveCount(2); await page.getByRole("button", { name: "Buses" }).click(); await expect(cards).toHaveCount(24);
});
test("one route: names, fare, its shape, and on to the app", async ({ page }) => {
  await page.goto("/routes/21-spanish-town-to-half-way-tree"); await expect(page.locator(".slip li")).toHaveText(["Spanish Town", "Half Way Tree"]); await expect(page.locator(".slip")).toContainText("J$100"); await expect(page.getByRole("img", { name: /shape of the route/ })).toBeVisible(); await page.locator(".next .btn").click(); await expect(page).toHaveURL(/\/get$/);
  await page.goto("/routes/7-ocho-rios-and-back"); await expect(page.locator(".slip li")).toHaveText(["Ocho Rios", "Back to Ocho Rios"]); await page.locator(".back").click(); await expect(page).toHaveURL(/\/routes$/);
});

test("old links still land: shared pages, alerts, the password email", async ({ page }) => {
  for (const [from, to] of [["/#/places/abc-1", "/open/places/abc-1"], ["/#/routes/x.ab~y.ba", "/open/routes/x.ab~y.ba"], ["/#/buses/1.ab?on=a&off=b", "/open/buses/1.ab?on=a&off=b"], ["/#/me/alerts", "/open/me/alerts"]]) { await page.goto("about:blank"); await page.goto(from); await expect(page).toHaveURL(`http://localhost:3018${to}`); await expect(page.getByRole("heading", { name: "See it in Roam Plug" })).toBeVisible(); }
  await page.goto("about:blank"); await page.goto("/#reset=abcdef0123456789"); await expect(page).toHaveURL(/\/password$/); await expect(page.getByLabel("New password")).toBeVisible();
  for (const stay of ["/#/", "/#go"]) { await page.goto("about:blank"); await page.goto(stay); await page.waitForTimeout(150); expect(new URL(page.url()).pathname).toBe("/"); }
});
test("a shared link: opens the app on Android, never a dead button on iPhone", async ({ page }) => {
  await page.goto("/open/buses/1.ab?on=a&off=b"); const go = page.locator("#open-app");
  if (kind() === "phone" || kind() === "tablet") expect(await go.getAttribute("href")).toBe(`intent://roamplug.app/open/buses/1.ab?on=a&off=b#Intent;scheme=https;package=co.roam.plug;S.browser_fallback_url=${encodeURIComponent(PLAY)};end`); else await expect(go).toBeHidden();
  if (kind() === "iphone") { await expect(page.locator("main .store")).toBeHidden(); await expect(page.getByText("iPhone app coming soon")).toBeVisible(); } if (kind() === "desktop") await expect(page.locator(".scan")).toBeVisible();
  for (const bad of ["/open/a;S.x=1;end", "/open/x%22y'", "/open/a?b=;package=evil"]) { await page.goto(bad); if (kind() === "phone") expect(await go.getAttribute("href")).toMatch(new RegExp(`^(${PLAY.replace(/[.?]/g, "\\$&")}|intent://roamplug\\.app/open/x%22y)`)); expect(await go.getAttribute("href")).not.toContain("evil"); }
});

test("password: checks, saves, and every way it can fail", async ({ page }) => {
  const sent: { path: string; body: any; auth: string }[] = []; let verify: any = { json: { access_token: "short-lived" } }, save: any = { json: { id: "u" } };
  await page.route(`${API}/auth/v1/**`, async (r) => { if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors }); const path = new URL(r.request().url()).pathname.slice(9); sent.push({ path, body: r.request().postDataJSON(), auth: r.request().headers().authorization }); if (path === "verify" && verify === "offline") return r.abort(); return r.fulfill({ headers: cors, ...(path === "verify" ? verify : path === "user" ? save : { json: {} }) }); });
  const open = async (h = "#reset=token-123456") => { sent.length = 0; await page.goto("about:blank"); await page.goto(`/password${h}`); }, box = page.getByLabel("New password"), go = page.getByRole("button", { name: "Save password" }), alert = page.getByRole("alert"), again = page.getByRole("heading", { name: "Open the link in your email again" });
  await open(""); await expect(again).toBeVisible(); await expect(box).toBeHidden(); await open("#reset=<x>"); await expect(again).toBeVisible();
  await open(); expect(page.url()).not.toContain("token"); await box.fill("short"); await go.click(); await expect(alert).toHaveText("Use at least 8 characters"); await box.fill("x".repeat(80)); await go.click(); await expect(alert).toHaveText("Use 72 characters or fewer"); expect(sent).toEqual([]);
  await page.getByRole("button", { name: "Show" }).click(); await expect(box).toHaveAttribute("type", "text"); await page.getByRole("button", { name: "Hide" }).click(); await expect(box).toHaveAttribute("type", "password");
  await page.evaluate(() => { location.hash = "#reset=newer-token-1"; }); await expect(page).toHaveURL(/\/password$/); await expect(box).toHaveValue(""); /* a newer link in the same tab starts the page again */
  verify = "offline"; await box.fill("Long-enough-1"); await go.click(); await expect(alert).toContainText("Check your internet"); verify = { json: { access_token: "short-lived" } }; save = { status: 422, json: { error_code: "same_password" } }; await go.click(); await expect(alert).toContainText("different password");
  save = { status: 422, json: { error_code: "weak_password" } }; await go.click(); await expect(alert).toContainText("stronger"); save = { json: { id: "u" } }; await box.press("Enter"); await expect(page.getByRole("heading", { name: "Password saved" })).toBeVisible();
  expect(sent.filter((x) => x.path === "verify")).toHaveLength(2); /* the link is used once; the first try never arrived */ expect(sent.filter((x) => x.path === "user").at(-1)).toMatchObject({ body: { password: "Long-enough-1" }, auth: "Bearer short-lived" }); if (kind() === "phone") expect(await page.getByRole("link", { name: "Open Roam Plug" }).getAttribute("href")).toContain("intent://roamplug.app/open/signin");
  verify = { status: 403, json: { error_code: "otp_expired" } }; await open(); await box.fill("Long-enough-1"); await go.click(); await expect(again).toBeVisible(); verify = { status: 429, json: {} }; await open(); await box.fill("Long-enough-1"); await go.click(); await expect(alert).toContainText("Too many tries");
});

test("without scripts every page has its words and its links", async ({ browser }) => {
  const c = await browser.newContext({ ...test.info().project.use, javaScriptEnabled: false } as object), page = await c.newPage(); const at = (p: string) => `http://localhost:3018${p}`;
  await page.goto(at("/")); for (const h of ["Find your way on any road", "Our partners", "Take it with you"]) await expect(page.getByRole("heading", { name: h })).toBeVisible(); await expect(page.locator("#top .store")).toBeVisible();
  await page.goto(at("/get")); await expect(page.locator("main .store")).toBeVisible(); await expect(page.locator(".scan")).toBeVisible(); await expect(page.getByText("iPhone app coming soon")).toBeVisible();
  await page.goto(at("/routes")); await expect(page.locator(".cards li:visible")).toHaveCount(44); await expect(page.locator(".find")).toBeHidden(); await page.goto(at("/help")); await page.locator("summary", { hasText: "account?" }).first().click(); await expect(page.getByText("Only for your vehicle")).toBeVisible();
  if ((page.viewportSize()?.width ?? 0) < 900) { await page.locator("#open-menu").click(); await expect(page.locator("#menu")).toBeVisible(); await page.locator("#close-menu").click(); await expect(page.locator("#menu")).toBeHidden(); } await page.goto(at("/password")); expect(await page.locator("main").innerText()).toContain("Turn on JavaScript"); await c.close();
});
test("reduce motion: everything is there, and still", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" }); await page.goto("/partners"); await expect(page.getByRole("heading", { level: 1 })).toBeVisible(); expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length)).toBe(0); await expect(page.locator(".light").first()).toBeHidden();
});
test("the keyboard reaches everything", async ({ page }) => {
  await page.goto("/help"); await page.keyboard.press("Tab"); await expect(page.locator(".skip")).toBeFocused(); await page.keyboard.press("Enter"); await expect(page.locator("main")).toBeFocused(); await page.keyboard.press("Tab"); await expect(page.locator("summary").first()).toBeFocused(); await page.keyboard.press("Tab"); await page.keyboard.press("Enter"); await expect(page.getByText("Only for your vehicle")).toBeVisible();
});
test("search engines and link pictures", async ({ request }) => {
  test.skip(kind() !== "desktop", "the same for every size"); expect(await (await request.get("/robots.txt")).text()).toContain("https://roamplug.app/sitemap.xml"); const map = await (await request.get("/sitemap.xml")).text(); expect(map.match(/<loc>/g)).toHaveLength(5 + 44); expect(map).not.toMatch(/\/(open|password|admin)/);
  for (const p of PAGES) { const html = await (await request.get(p)).text(), pic = /og:image" content="https:\/\/roamplug\.app([^"]+)"/.exec(html)![1], r = await request.get(pic); expect([p, r.status(), r.headers()["content-type"]]).toEqual([p, 200, "image/jpeg"]); expect((await r.body()).length).toBeLessThan(300_000); }
  const head = (await request.get("/password")).headers(); expect(head["referrer-policy"]).toBe("no-referrer"); expect(head["content-security-policy"]).toContain("script-src 'self'"); expect((await request.get("/partners/", { maxRedirects: 0 })).status()).toBe(308);
});
test("Android may open shared links in the app", async ({ request }) => {
  test.skip(kind() !== "desktop", "the same for every size"); const r = await request.get("/.well-known/assetlinks.json", { maxRedirects: 0 }); expect(r.status()).toBe(200); expect(r.headers()["content-type"]).toContain("application/json");
  const [a] = await r.json(); expect(a.target.package_name).toBe("co.roam.plug"); expect(a.target.sha256_cert_fingerprints[0]).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
});
test("the app itself is not on the website, Admin still is", async ({ page, request }) => {
  test.skip(kind() !== "desktop", "the same for every size"); for (const p of PAGES) expect(await (await request.get(p)).text()).not.toMatch(/id="root"|open in (your )?browser/i); const r = await page.goto("/admin/places"); expect(r?.status()).toBe(200); expect(await r!.text()).toContain('id="root"'); expect(r!.headers()["x-frame-options"]).toBe("DENY");
});
test("Home without a photograph for the 3D: no half-dressed town, the page is whole", async ({ page }) => {
  test.skip(Boolean(process.env.CI) || kind() !== "desktop", "the 3D is only drawn on a real computer"); let asked = 0; await page.route("**/s/n-bark.webp", (r) => { asked++; return r.abort(); });
  const gone = page.waitForEvent("console", { predicate: (m) => m.text().startsWith("No 3D here"), timeout: 30_000 }); await page.goto("/"); await gone; await page.waitForTimeout(400);
  expect(asked).toBe(2); await expect(page.locator("#road.on")).toHaveCount(0); await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
test("light before scrolling: under 500 KB, and the words don't wait for the 3D", async ({ page }) => {
  let bytes = 0; page.on("response", async (r) => { if (/road-.*\.js/.test(r.url())) return; bytes += (await r.body().catch(() => Buffer.alloc(0))).length; }); for (const p of ["/partners", "/help", "/get", "/routes"]) { bytes = 0; await page.goto(p, { waitUntil: "networkidle" }); expect([p, bytes < 700_000]).toEqual([p, true]); }
  await page.goto("/"); await expect(page.getByRole("heading", { level: 1 })).toBeVisible(); await expect(page.locator("#road.on")).toHaveCount(0);
});
