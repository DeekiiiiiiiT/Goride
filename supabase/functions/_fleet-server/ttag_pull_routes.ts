/**
 * T-Tag pull routes on fleet-toll.
 * User routes: signed in; owner/manager writes, all four customer roles read.
 * Ticket routes: authorised by the run ticket only (the extension never has a Roam login).
 */
import { Hono, type Context } from "npm:hono@4.3.11";
import { effectiveRole, requireAuth, type RbacUser } from "./rbac_middleware.ts";
import { getServiceClient } from "./service_client.ts";
import { buildTagStatementCtx } from "./toll_v2_import_lookups.ts";
import {
  handleFinishPull,
  handleNotePage,
  handlePullStatus,
  handleSaveRows,
  handleStartPull,
  handleStopPull,
  handleTicketState,
  type HandlerResult,
  type PullActor,
  type PullDeps,
} from "./ttag_pull_handlers.ts";

const MAX_BODY_BYTES = 1024 * 1024;

function serviceDeps(): PullDeps {
  const svc = getServiceClient();
  return {
    rpc: async (fn, args) => {
      const { data, error } = await svc.rpc(fn, args);
      return { data, error };
    },
    buildLookups: (orgId) => buildTagStatementCtx(orgId),
  };
}

function actorFrom(c: Context): PullActor {
  const user = c.get("rbacUser") as RbacUser | undefined;
  if (!user) return { userId: "", organizationId: null, resolvedRole: "" };
  return {
    userId: user.userId,
    organizationId: user.organizationId,
    resolvedRole: effectiveRole(user),
  };
}

type JsonRead =
  | { ok: true; value: unknown }
  | { ok: false; result: HandlerResult };

async function readJsonBody(c: Context): Promise<JsonRead> {
  const declared = Number(c.req.header("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return {
      ok: false,
      result: { status: 413, body: { code: "TOO_LARGE", message: "That request is too large." } },
    };
  }
  let raw: string;
  try {
    raw = await c.req.text();
  } catch {
    return {
      ok: false,
      result: { status: 400, body: { code: "BAD_JSON", message: "Could not read that request." } },
    };
  }
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
    return {
      ok: false,
      result: { status: 413, body: { code: "TOO_LARGE", message: "That request is too large." } },
    };
  }
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return {
      ok: false,
      result: { status: 400, body: { code: "BAD_JSON", message: "Send valid JSON." } },
    };
  }
}

function send(c: Context, result: HandlerResult) {
  return c.json(
    result.body,
    result.status as 200 | 400 | 401 | 403 | 404 | 409 | 413 | 422 | 426 | 429 | 500,
  );
}

/** No user auth: every path checks the random run ticket instead. */
export const ttagPullTicketApp = new Hono();

ttagPullTicketApp.get("/toll/ttag/pull/state", async (c) => {
  const result = await handleTicketState(serviceDeps(), c.req.header("x-ttag-pull-ticket"));
  return send(c, result);
});

ttagPullTicketApp.post("/toll/ttag/pull/page", async (c) => {
  const body = await readJsonBody(c);
  if (!body.ok) return send(c, body.result);
  const result = await handleNotePage(
    serviceDeps(),
    c.req.header("x-ttag-pull-ticket"),
    body.value,
  );
  return send(c, result);
});

ttagPullTicketApp.post("/toll/ttag/pull/rows", async (c) => {
  const body = await readJsonBody(c);
  if (!body.ok) return send(c, body.result);
  const result = await handleSaveRows(
    serviceDeps(),
    c.req.header("x-ttag-pull-ticket"),
    body.value,
  );
  return send(c, result);
});

ttagPullTicketApp.post("/toll/ttag/pull/finish", async (c) => {
  const body = await readJsonBody(c);
  if (!body.ok) return send(c, body.result);
  const result = await handleFinishPull(
    serviceDeps(),
    c.req.header("x-ttag-pull-ticket"),
    body.value,
  );
  return send(c, result);
});

/** Signed-in customer routes. */
export const ttagPullUserApp = new Hono();
ttagPullUserApp.use("*", requireAuth({ strict: true }));

ttagPullUserApp.post("/toll/ttag/pull/start", async (c) => {
  const body = await readJsonBody(c);
  if (!body.ok) return send(c, body.result);
  const result = await handleStartPull(serviceDeps(), actorFrom(c), body.value);
  return send(c, result);
});

ttagPullUserApp.get("/toll/ttag/pull/status", async (c) => {
  const result = await handlePullStatus(serviceDeps(), actorFrom(c));
  return send(c, result);
});

ttagPullUserApp.post("/toll/ttag/pull/:runId/stop", async (c) => {
  const result = await handleStopPull(serviceDeps(), actorFrom(c), c.req.param("runId"));
  return send(c, result);
});

export default ttagPullUserApp;
