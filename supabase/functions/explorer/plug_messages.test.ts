import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { hasAddress, messageBody, messageMail, sendMessages } from "./plug_messages.ts";
import { switchesFor } from "./switched_off.ts";

const said = { title: "New routes", body: "See them.", link: null };
Deno.test("web addresses are found, ordinary words aren't", () => {
  for (const s of ["https://x.co", "go to www.x", "cheap.com", "Cheap-Parts.COM now", "x.jm/a", "a.info"]) assertEquals(hasAddress(s), true, s);
  for (const s of ["Open at 8 a.m. today", "J$1,500.00", "Call first.Then come", "Parts & more...", "No.1 shop", "e.g. brake pads"]) assertEquals(hasAddress(s), false, s);
});
Deno.test("line breaks and hidden characters become spaces", () => {
  const m = messageBody.parse({ title: " A\n\u202eb ", body: "c\t d\u200b", link: null, audience: "people", country: "JM" });
  assertEquals([m.title, m.body], ["A b", "c d"]);
});
Deno.test("the email shows words, never code, and opens Roam Plug Partners", () => {
  const m = messageMail("a@b.co", { title: "<b>Hi</b>", body: "A & B", link: "/stock" }, "https://partners.example/", "k");
  assertEquals([m.subject, m.once, m.html.includes("<b>Hi"), m.html.includes("https://partners.example/stock"), m.text.includes("https://partners.example/stock")], ["<b>Hi</b>", "k", false, true, true]);
});
const run = async (group: "people" | "businesses", n: number, how: (id: string) => boolean | "sent" | "refused" | "unknown" | Error) => {
  const all = Array.from({ length: n }, (_, i) => ({ userId: `u${i}`, email: `u${i}@x.co` })), told: [string[], string[]][] = [], went: string[] = []; let now = 0, most = 0;
  const answer = async <T>(id: string) => { went.push(id); most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 1)); now--; const a = how(id); if (a instanceof Error) throw a; return a as T; };
  const done = await sendMessages({
    take: (p, e) => { const to = all.splice(0, group === "people" ? p : e); return Promise.resolve(to.length ? { ...said, id: "m", audience: group, to } : null); },
    finish: (_id, ok, bad) => { told.push([ok, bad]); return Promise.resolve(); }, push: (u) => answer(u), sendMail: (m) => answer(m.to.split("@")[0]), partnersUrl: "https://p.example", mailGapMs: 0,
  });
  return { done, told, went, most };
};
Deno.test("people: groups of 200, 20 at a time, each once, one that throws counts as not sent", async () => {
  const r = await run("people", 450, (id) => id === "u3" ? new Error("gone") : id !== "u7");
  assertEquals([r.done, r.told.length, r.told[0][1].sort(), new Set(r.went).size, r.most], [{ sent: 448, failed: 2 }, 3, ["u3", "u7"], 450, 20]);
});
Deno.test("businesses: one email at a time, only a sure answer counts as sent", async () => {
  const r = await run("businesses", 13, (id) => id === "u1" ? "unknown" : id === "u2" ? "refused" : id === "u4" ? new Error("no answer") : "sent");
  assertEquals([r.done, r.told[0][1], r.most], [{ sent: 10, failed: 3 }, ["u1", "u2", "u4"], 1]);
});
Deno.test("a run stops taking more when its time is up", async () => {
  let n = 0; await sendMessages({ take: async () => { n++; await new Promise((r) => setTimeout(r, 15)); return { ...said, id: "m", audience: "people", to: [] }; }, finish: () => Promise.resolve(), push: () => Promise.resolve(true), sendMail: () => Promise.resolve("sent"), partnersUrl: "", forMs: 40 });
  assertEquals(n >= 2 && n < 8, true, `${n}`);
});
Deno.test("only saves have a switch: never looking, taking back, deleting or your own details", () => {
  assertEquals(switchesFor("POST", "/holds")?.flags, ["plug.parts"]); assertEquals(switchesFor("POST", "/odometer-scan")?.flags, ["plug.garage", "plug.fuel_log"]);
  for (const [m, p] of [["GET", "/fuel-logs"], ["DELETE", "/fuel-logs/1"], ["POST", "/holds/1/cancel"], ["POST", "/pins/1/withdraw"], ["PUT", "/me/name"], ["DELETE", "/me"], ["GET", "/me/export"], ["PUT", "/saved/place/1"], ["POST", "/join"]]) assertEquals(switchesFor(m, p), null, p);
});
