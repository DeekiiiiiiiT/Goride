import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { addressOf, doubt, get, ours, siteOf } from "./ta_pull.ts";

const SITE = "https://www.ta.org.jm";
const why = (what: () => unknown) => { try { what(); return "allowed"; } catch (e) { return (e as Error).message; } };
const later = async (what: Promise<unknown>) => { try { await what; return "allowed"; } catch (e) { return (e as Error).message; } };
const say = (list: Response[]) => { const asked: string[] = []; return { asked, call: ((u: URL) => { asked.push(String(u)); return Promise.resolve(list.shift()!); }) as unknown as typeof fetch }; };

Deno.test("only the Authority's own address, whatever the database or a link says", () => {
  assertEquals(siteOf("http://evil.test", false), SITE);
  assertEquals(siteOf("http://host.docker.internal:5190/x", true), "http://host.docker.internal:5190");
  assertEquals(why(() => siteOf(SITE, true)), "This test copy doesn't look at the real website");
  const bad = "The link goes somewhere else";
  for (const link of ["https://evil.test/media/a.pdf", "//evil.test/media/a.pdf", "/other/a.pdf", "/media/../other/a.pdf", "/media/%2e%2e/a.pdf", "/media/a%2f..%2fb.pdf", "http://www.ta.org.jm/media/a.pdf", "https://x@www.ta.org.jm/media/a.pdf"]) assertEquals(why(() => addressOf(SITE, link, true)), bad, link);
  assertEquals(addressOf(SITE, "/media/Notice of Fare - 2026.pdf", true).href, `${SITE}/media/Notice%20of%20Fare%20-%202026.pdf`);
});
Deno.test("sent to another website: not followed. Sent around the same one: followed, a few times", async () => {
  const to = (l: string) => new Response(null, { status: 302, headers: { location: l } });
  const away = say([to("https://evil.test/media/a.pdf")]);
  assertEquals([await later(get(SITE, "/media/a.pdf", true, "GET", away.call)), away.asked.length], ["The link goes somewhere else", 1]);
  const here = say([to("/media/b.pdf"), new Response("%PDF-", { headers: { etag: '"1"' } })]);
  assertEquals([(await get(SITE, "/media/a.pdf", true, "GET", here.call)).stamp, here.asked[1]], ['"1"', `${SITE}/media/b.pdf`]);
  assertEquals(await later(get(SITE, "/fare-table", false, "GET", say(Array.from({ length: 5 }, () => to("/fare-table"))).call)), "The website kept sending us somewhere else");
});
Deno.test("too big, gone, broken", async () => {
  assertEquals(await later(get(SITE, "/fare-table", false, "GET", say([new Response("x", { headers: { "content-length": "6000000" } })]).call)), "It's too big to read");
  assertEquals(await later(get(SITE, "/fare-table", false, "GET", say([new Response(new Uint8Array(5_000_001))]).call)), "It's too big to read");
  assertEquals(await later(get(SITE, "/fare-table", false, "GET", say([new Response("", { status: 404 })]).call)), "It isn't on the website any more");
  assertEquals(await later(get(SITE, "/fare-table", false, "GET", (() => Promise.reject(new Error("no"))) as unknown as typeof fetch)), "The website didn't answer");
});
Deno.test("only our kinds of taxi, only notices still in use, each once", () => {
  const list = [["Route Taxi - Hanover", "/media/a.pdf", "2026-07-01"], ["Route Taxi - Hanover", "/media/a.pdf", "2026-07-01"], ["Hackney Carriage", "/media/b.pdf", "2026-06-02"], ["Route Taxi 2023", "/media/c.pdf", "2023-10-15"], ["Rural Stage", "/media/d.pdf", null], ["Something new", "/media/e.pdf", "2026-07-02"]].map(([title, path, day]) => ({ title: title!, path, day }));
  assertEquals(ours(list).map((n) => [n.path, n.kind]), [["/media/a.pdf", "route_taxi"], ["/media/d.pdf", "rural_stage"], ["/media/e.pdf", null]]);
});
Deno.test("kept aside: too few rows, or prices that don't add up; unless a person said yes", () => {
  const rows = (n: number, bad = 0) => Array.from({ length: n }, (_, i) => ({ n: i, area: null, from_name: "a", to_name: "b", via: null, type: null, start: null, km: 1, amount: 1, fits: i >= bad }));
  assertEquals([doubt(rows(79), 100, "m", null) !== null, doubt(rows(80), 100, "m", null), doubt(rows(100, 3), 100, "m", null) !== null, doubt(rows(100, 2), 100, "m", null), doubt(rows(10), 100, "m", "m"), doubt(rows(5), 0, "m", null)], [true, null, true, null, null, null]);
});
