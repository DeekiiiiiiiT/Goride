import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { Hono } from "npm:hono@4.3.11";
import { answerFor, inviteBody, logQuery, registerPlugAdmin, staffInviteMail, passwordMail, peopleQuery, suspendBody, wantedQuery } from "./plug_admin.ts";

const jwt = (aal: string) => `Bearer x.${btoa(JSON.stringify({ aal }))}.x`;
const uid = "00000000-0000-4000-8000-000000000001";
function server(access: string | null) {
  const calls: string[] = [];
  const mails: string[] = [];
  const app = new Hono();
  registerPlugAdmin(app, {
    who: (c) => c.req.header("Authorization") ? Promise.resolve({ id: uid, email: "a@b.co" } as never) : Promise.reject(new Error("Sign in required")),
    admin: () => ({ schema: () => ({ rpc: (fn: string) => { calls.push(fn); return Promise.resolve({ data: fn === "staff_access" ? access : fn === "plug_invite" ? { inviteId: uid } : fn === "plug_invite_mail" ? { email: "n@b.co", access: "viewer", by: "Ann" } : fn === "take_token" ? null : {}, error: null }); } }) }) as never,
    sendMail: (m) => { mails.push(m.to); return Promise.resolve("refused"); },
  });
  const go = (method: string, path: string, aal?: string, body?: unknown) => app.request(`/plug-admin${path}`, { method, headers: { ...(aal ? { Authorization: jwt(aal) } : {}), "Idempotency-Key": "12345678" }, body: body ? JSON.stringify(body) : undefined });
  return { go, calls, mails };
}
const PAGES = [["GET", "/staff"], ["POST", "/staff/invite"], ["POST", `/staff/invites/${uid}/resend`], ["DELETE", `/staff/invites/${uid}`], ["PATCH", `/staff/${uid}`], ["DELETE", `/staff/${uid}`], ["GET", "/log"], ["GET", "/needs"]];

Deno.test("signed out, not staff, and staff without the second step get nothing", async () => {
  for (const [m, p] of PAGES) {
    for (const [access, aal, status] of [["platform_owner", undefined, 401], [null, "aal2", 403], ["platform_owner", "aal1", 403]] as const) {
      const s = server(access);
      assertEquals((await s.go(m, p, aal, m === "GET" ? undefined : {})).status, status, `${m} ${p} ${access} ${aal}`);
      assertEquals(s.calls.filter((f) => f !== "staff_access"), []);
    }
  }
});
Deno.test("an invite can be opened by someone who isn't staff, but only accepted after the second step", async () => {
  const s = server(null), body = { token: "a".repeat(64) };
  assertEquals((await s.go("POST", "/staff/look", "aal1", body)).status, 200);
  assertEquals((await s.go("POST", "/staff/accept", "aal1", body)).status, 403);
  assertEquals((await s.go("POST", "/staff/accept", "aal2", body)).status, 200);
  assertEquals((await s.go("POST", "/staff/accept", "aal2", { token: "short" })).status, 422);
});
Deno.test("an email that didn't go out is said so", async () => {
  const s = server("platform_owner");
  const r = await s.go("POST", "/staff/invite", "aal2", { email: "n@b.co", access: "viewer" });
  assertEquals([r.status, (await r.json()).emailSent, s.mails], [201, false, ["n@b.co"]]);
});
Deno.test("what is typed is checked", () => {
  assertEquals(inviteBody.parse({ email: " A@b.co ", access: "owner" }).email, "A@b.co");
  for (const bad of [{ email: "a" }, { email: "a@b.co", access: "boss" }, { email: "a@b.co", access: "owner", role: "x" }]) assert(!inviteBody.safeParse({ access: "owner", ...bad }).success);
  assert(logQuery.safeParse({ kind: "staff", from: "2026-12-01", limit: "20" }).success);
  for (const bad of [{ kind: "fleet" }, { from: "2026-02-31" }, { beforeId: "p1" }, { x: "1" }]) assert(!logQuery.safeParse(bad).success, JSON.stringify(bad));
});
Deno.test("the invite email: link after #, names made safe", () => {
  const m = staffInviteMail({ email: "n@b.co", access: "support", by: "<b>Ann</b>\n" }, "f".repeat(64), "https://roamplug.app/admin");
  assert(m.text.includes(`https://roamplug.app/admin/invite#${"f".repeat(64)}`) && m.text.includes("as Support") && !m.html.includes("<b>Ann"));
});
Deno.test("anything broken says nothing about the database", () => {
  assertEquals(answerFor({ code: "PT409", message: "No", details: '{"code":"last_owner"}' }), { status: 409, body: { code: "last_owner", message: "No" } });
  assertEquals(answerFor({ code: "42P01", message: "relation x" }), { status: 500, body: { code: "server_error", message: "Something went wrong. Try again." } });
});
Deno.test("people, wanted: what is asked is checked", () => {
  assert(peopleQuery.safeParse({ q: "ann", state: "suspended" }).success && suspendBody.safeParse({ reason: "rude" }).success);
  for (const bad of [{ q: "an" }, { state: "gone" }, { beforeId: "0b1f3f2a-1111-4222-8333-444455556666" }, { x: 1 }]) assert(!peopleQuery.safeParse(bad).success);
  for (const bad of [{}, { reason: "because" }, { reason: "rude", why: "x" }]) assert(!suspendBody.safeParse(bad).success);
  assertEquals(wantedQuery.parse({}).days, 30); assertEquals(wantedQuery.parse({ days: "7" }).days, 7); assert(!wantedQuery.safeParse({ days: "8" }).success);
});
Deno.test("the password email: link after #, on Roam Plug's own page", () => {
  const m = passwordMail("a@b.co", "tok_en-1", "https://roamplug.app/"); assert(m.text.includes("https://roamplug.app/password#reset=tok_en-1") && m.html.includes("#reset") && m.as === "Roam Plug");
});
