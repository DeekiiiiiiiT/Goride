/**
 * Dominion Fuel revamp S5 — Gas-card programs routes. The real guard (fuel_guard.ts) with only the
 * database role faked; the database functions are faked and every call is recorded.
 */
import { assert, assertEquals } from "jsr:@std/assert";
import { Hono } from "npm:hono@4.3.11";
import { fuelCanFrom } from "./fuel_guard.ts";
import { programOf, registerGasCardProgramsAdmin } from "./gas_card_programs_admin.ts";

type Calls = Array<{ name: string; args: Record<string, unknown> }>;

function can() {
  return fuelCanFrom({
    requirePlatformAdmin: async (c) => {
      const who = (c.req.header("Authorization") || "").replace("Bearer ", "");
      if (!who) return c.json({ error: "Sign in" }, 401);
      return { id: `user-${who}`, email: `${who}@local.test` };
    },
    roleNames: async (id) => {
      const role = id.replace("user-", "");
      return role === "none" ? [] : [role];
    },
  });
}

const ROW = {
  id: "p1",
  code: "00002920",
  name: "JAA Fleet Card",
  mode: "roam_managed",
  status: "active",
  card_fee: 1500,
  companies: 4,
  updated_at: "2026-12-01T00:00:00.000Z",
};

function sbWith(calls: Calls, answer: (name: string) => { data?: unknown; error?: { message: string } | null } = () => ({ data: ROW })) {
  const schema = {
    rpc: (name: string, args: Record<string, unknown> = {}) => {
      calls.push({ name, args });
      const a = answer(name);
      return Promise.resolve({ data: a.data ?? null, error: a.error ?? null });
    },
  };
  return { schema: () => schema, rpc: schema.rpc } as never;
}

function appWith(calls: Calls, answer?: Parameters<typeof sbWith>[1]) {
  const app = new Hono();
  registerGasCardProgramsAdmin(app, { admin: () => sbWith(calls, answer), can: can() });
  return app;
}

function req(app: Hono, path: string, role: string, method = "GET", body?: unknown) {
  return app.request(path, {
    method,
    headers: { Authorization: `Bearer ${role}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const EDIT = { id: "p1", code: "0000-2920", name: "JAA Fleet Card", mode: "roam_managed", status: "active", cardFee: 1500, reason: "Fee for 2027" };

Deno.test("gas cards: no Dominion role is 403", async () => {
  const res = await req(appWith([]), "/admin/fuel/gas-card-programs", "none");
  assertEquals(res.status, 403);
  assertEquals((await res.json()).error, "You don't have a Dominion role.");
});

Deno.test("gas cards: analyst and support read the list but every change is refused", async () => {
  for (const role of ["platform_analyst", "platform_support"]) {
    const calls: Calls = [];
    const app = appWith(calls, () => ({ data: [ROW] }));
    const list = await req(app, "/admin/fuel/gas-card-programs", role);
    assertEquals(list.status, 200, role);
    calls.length = 0;
    for (const [path, method, body] of [
      ["/admin/fuel/gas-card-programs", "POST", EDIT],
      ["/admin/fuel/gas-card-programs/p1/status", "POST", { status: "paused", reason: "x" }],
      ["/admin/fuel/gas-card-programs/p1", "DELETE", { reason: "x" }],
    ] as const) {
      const res = await req(app, path, role, method, body);
      assertEquals(res.status, 403, `${role} ${method} ${path}`);
      assertEquals((await res.json()).error, "Your role can't do this.");
    }
    assertEquals(calls.length, 0, role);
  }
});

Deno.test("gas cards: the list carries a company count only, never an organization id", async () => {
  const app = appWith([], () => ({ data: [{ ...ROW, organizationId: "org-1", organization_id: "org-1", companyCode: "x" }] }));
  const res = await req(app, "/admin/fuel/gas-card-programs", "platform_analyst");
  assertEquals(res.status, 200);
  assertEquals(res.headers.get("Cache-Control"), "no-store");
  const body = await res.json();
  assertEquals(body.items, [ROW]);
  assert(!JSON.stringify(body).includes("org-1"));
});

Deno.test("gas cards: an edit, a status change and a delete each need a reason", async () => {
  const calls: Calls = [];
  const app = appWith(calls);
  const cases: Array<[string, string, unknown]> = [
    ["/admin/fuel/gas-card-programs", "POST", { ...EDIT, reason: "  " }],
    ["/admin/fuel/gas-card-programs/p1/status", "POST", { status: "paused" }],
    ["/admin/fuel/gas-card-programs/p1", "DELETE", {}],
  ];
  for (const [path, method, body] of cases) {
    const res = await req(app, path, "platform_owner", method, body);
    assertEquals(res.status, 400, `${method} ${path}`);
    assert(String((await res.json()).error).startsWith("Say why"));
  }
  assertEquals(calls.length, 0);
});

Deno.test("gas cards: add needs no reason; owner saves with digits only and who did it", async () => {
  const calls: Calls = [];
  const app = appWith(calls);
  const { id: _id, reason: _r, ...add } = EDIT;
  const res = await req(app, "/admin/fuel/gas-card-programs", "platform_owner", "POST", add);
  assertEquals(res.status, 200);
  assertEquals((await res.json()).program.companies, 4);
  assertEquals(calls[0].name, "gas_card_program_save");
  assertEquals(calls[0].args.p_id, null);
  assertEquals(calls[0].args.p_code, "00002920");
  assertEquals(calls[0].args.p_card_fee, 1500);
  assertEquals(calls[0].args.p_actor, "user-platform_owner");
  assertEquals(calls[0].args.p_reason, null);
});

Deno.test("gas cards: bad fields are refused before the database", async () => {
  const calls: Calls = [];
  const app = appWith(calls);
  for (const body of [
    { ...EDIT, code: "abc" },
    { ...EDIT, name: " " },
    { ...EDIT, mode: "other" },
    { ...EDIT, status: "gone" },
    { ...EDIT, cardFee: -1 },
    { ...EDIT, id: "../x" },
  ]) {
    assertEquals((await req(app, "/admin/fuel/gas-card-programs", "platform_owner", "POST", body)).status, 400, JSON.stringify(body));
  }
  assertEquals((await req(app, "/admin/fuel/gas-card-programs/p1/status", "platform_owner", "POST", { status: "off", reason: "x" })).status, 400);
  assertEquals(calls.length, 0);
});

Deno.test("gas cards: pause and delete reach the database with the reason; delete takes ?reason= too", async () => {
  const calls: Calls = [];
  const app = appWith(calls, (name) => ({ data: name === "gas_card_program_delete" ? { deleted: true } : { ...ROW, status: "paused" } }));
  const paused = await req(app, "/admin/fuel/gas-card-programs/p1/status", "superadmin", "POST", { status: "paused", reason: "Contract ended" });
  assertEquals(paused.status, 200);
  assertEquals((await paused.json()).program.status, "paused");
  const del = await req(app, "/admin/fuel/gas-card-programs/p1?reason=Unused", "platform_owner", "DELETE");
  assertEquals(del.status, 200);
  assertEquals(calls.map((c) => c.name), ["gas_card_program_set_status", "gas_card_program_delete"]);
  assertEquals(calls[0].args, { p_id: "p1", p_status: "paused", p_actor: "user-superadmin", p_reason: "Contract ended" });
  assertEquals(calls[1].args.p_reason, "Unused");
});

Deno.test("gas cards: the database's refusal is passed on in its own words; SQL text never is", async () => {
  const used = appWith([], () => ({ error: { message: "4 companies use this program, so it can't be deleted. Pause it instead." } }));
  const res = await req(used, "/admin/fuel/gas-card-programs/p1", "platform_owner", "DELETE", { reason: "tidy" });
  assertEquals(res.status, 400);
  assertEquals((await res.json()).error, "4 companies use this program, so it can't be deleted. Pause it instead.");

  const broken = appWith([], () => ({ error: { message: 'relation "places.x" does not exist' } }));
  const res2 = await req(broken, "/admin/fuel/gas-card-programs", "platform_owner", "POST", EDIT);
  assertEquals(res2.status, 400);
  assertEquals((await res2.json()).error, "Couldn't save the program. Nothing was changed.");
});

Deno.test("gas cards: programOf keeps only the shown fields", () => {
  const p = programOf({ ...ROW, card_fee: null, companies: "2", organizationId: "org-1", extra: 1 } as never);
  assertEquals(Object.keys(p).sort(), ["card_fee", "code", "companies", "id", "mode", "name", "status", "updated_at"]);
  assertEquals(p.companies, 2);
  assertEquals(p.card_fee, null);
});
