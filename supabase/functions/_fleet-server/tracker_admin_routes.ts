/**
 * Roam Fleet Admin → Trackers (plan docs/roam-tracking-trackers-screen-plan.md).
 * Every tracker in every company; put a tracker on a car, move it, take it off, connect it.
 * Reads Roam's cars through service_role RPCs and the tracking server as roam-manager
 * (secret ROAM_TRACKING_MANAGER "email:password"); nothing is ever deleted on the tracking server.
 */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { type ProductAdminUser, requireProductAdmin } from "./product_admin_guard.ts";
import { normalizeTrackerId } from "../_shared/telematics.ts";
import { logAdminAction } from "./audit_log.ts";
import type { ServerPosition } from "./telematics_now.ts";
import {
  buildTrackerRows,
  type ManagerDevice,
  managerAuthHeader,
  type RoamTrackerCar,
  secretEmail,
  type TrackerKind,
} from "./tracker_admin.ts";

const PREFIX = "/make-server-37f42386/fleet-admin/trackers";

/** Roles that may add, move, take off and connect trackers. platform_analyst only looks. */
export const TRACKER_EDIT_ROLES = new Set(["superadmin", "platform_owner", "platform_support", "fleet_admin", "fleet_ops"]);
export const canEditTrackers = (u: Pick<ProductAdminUser, "role" | "roles">) =>
  (u.roles?.length ? u.roles : [u.role]).some((x) => TRACKER_EDIT_ROLES.has(x));

type RouteApp = {
  get: (path: string, ...handlers: unknown[]) => void;
  post: (path: string, ...handlers: unknown[]) => void;
};

export class TrackerAdminError extends Error {
  constructor(public code: string, message: string, public status: 400 | 404 | 409 | 503 = 400) {
    super(message);
  }
}

/** The tracking server as roam-manager. */
export type TrackingServer = {
  /** False when the roam-manager login secret isn't saved yet. */
  isSetUp(): boolean;
  /** null when the tracking server can't be reached. */
  list(fresh?: boolean): Promise<{ devices: ManagerDevice[]; positions: ServerPosition[] } | null>;
  /** Creates the tracker if it isn't there yet and connects it to roam-reader. */
  ensure(trackerId: string, name: string, kind: TrackerKind): Promise<ManagerDevice>;
};

export type TrackerDb = {
  cars(): Promise<RoamTrackerCar[]>;
  companies(): Promise<Array<{ id: string; name: string }>>;
  freeVehicles(orgId: string): Promise<unknown[]>;
  setTracker(trackerId: string, vehicleId: string | null, by: string): Promise<{ changed: boolean }>;
};

const MSG: Record<string, [string, 400 | 404 | 409]> = {
  TRACKER_ID_INVALID: ["Tracker ID must be 6 to 20 letters or digits.", 400],
  VEHICLE_NOT_FOUND: ["That car wasn't found.", 404],
  VEHICLE_HAS_TRACKER: ["That car already has a tracker. Take it off first.", 409],
};

// ---------------------------------------------------------------------------
// Live parts (fleet-core)
// ---------------------------------------------------------------------------

const LIST_CACHE_MS = 30_000;
const TIMEOUT_MS = 6_000;
let listCache: { at: number; devices: ManagerDevice[]; positions: ServerPosition[] } | null = null;
/** Tests only. */
export function resetTrackerListCache(): void {
  listCache = null;
}

export function liveTrackingServer(): TrackingServer {
  const auth = managerAuthHeader(Deno.env.get("ROAM_TRACKING_MANAGER"));
  const base = (Deno.env.get("ROAM_TRACKING_URL") || "https://track.roamfleet.co").replace(/\/+$/, "");
  const call = async (method: string, path: string, body?: unknown) => {
    if (!auth) throw new TrackerAdminError("TRACKING_NOT_SET_UP", "Tracking isn't set up yet.", 503);
    let res: Response;
    try {
      res = await fetch(`${base}${path}`, {
        method,
        headers: { Authorization: auth, Accept: "application/json", "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new TrackerAdminError("TRACKING_SERVER_DOWN", "The tracking server isn't answering right now.", 503);
    }
    const text = await res.text();
    if (!res.ok) {
      const err = new Error(`tracking server ${method} ${path} ${res.status}: ${text.slice(0, 200)}`);
      (err as Error & { status?: number; body?: string }).status = res.status;
      (err as Error & { body?: string }).body = text;
      throw err;
    }
    return text ? JSON.parse(text) : null;
  };

  return {
    isSetUp: () => auth != null,

    async list(fresh = false) {
      if (!fresh && listCache && Date.now() - listCache.at < LIST_CACHE_MS) return listCache;
      if (!auth) return null;
      try {
        const [devices, positions] = await Promise.all([call("GET", "/api/devices"), call("GET", "/api/positions")]);
        listCache = {
          at: Date.now(),
          devices: Array.isArray(devices) ? devices : [],
          positions: Array.isArray(positions) ? positions : [],
        };
        return listCache;
      } catch (e) {
        console.error("[fleet-admin/trackers] tracking server", e instanceof Error ? e.message : e);
        return null;
      }
    },

    async ensure(trackerId, name, kind) {
      const now = await this.list(true);
      if (!now) throw new TrackerAdminError("TRACKING_SERVER_DOWN", "The tracking server isn't answering right now.", 503);
      let device = now.devices.find((d) => String(d.uniqueId).toUpperCase() === trackerId);
      if (!device) {
        try {
          device = await call("POST", "/api/devices", {
            name,
            uniqueId: trackerId,
            attributes: { roamKind: kind },
          }) as ManagerDevice;
        } catch (e) {
          if (e instanceof TrackerAdminError) throw e;
          const body = String((e as { body?: string }).body ?? "");
          if (/duplicate|unique/i.test(body)) {
            throw new TrackerAdminError(
              "TRACKER_TAKEN_ON_SERVER",
              "This tracker ID is already used on the tracking server by another account.",
              409,
            );
          }
          console.error("[fleet-admin/trackers] create", e instanceof Error ? e.message : e);
          throw new TrackerAdminError("TRACKING_SERVER_DOWN", "The tracking server didn't take the tracker. Try again.", 503);
        }
      }
      // Connect it to roam-reader, so the rest of Roam can see it.
      const readerEmail = secretEmail(Deno.env.get("ROAM_TRACKING_READER"));
      try {
        const users = await call("GET", "/api/users") as Array<{ id: number; email?: string }>;
        const reader = (users ?? []).find((u) => String(u.email ?? "").toLowerCase() === readerEmail);
        if (!reader) {
          throw new TrackerAdminError(
            "READER_NOT_CONNECTED",
            "roam-reader isn't one of roam-manager's users on the tracking server yet.",
            503,
          );
        }
        await call("POST", "/api/permissions", { userId: reader.id, deviceId: device!.id }).catch((e) => {
          // Already connected is fine.
          if (!/duplicate|unique/i.test(String((e as { body?: string }).body ?? ""))) throw e;
        });
      } catch (e) {
        if (e instanceof TrackerAdminError) throw e;
        console.error("[fleet-admin/trackers] connect", e instanceof Error ? e.message : e);
        throw new TrackerAdminError("TRACKING_SERVER_DOWN", "The tracking server didn't connect the tracker. Try again.", 503);
      }
      listCache = null;
      return device!;
    },
  };
}

export function liveTrackerDb(supabase: SupabaseClient): TrackerDb {
  const rpc = async (fn: string, args?: Record<string, unknown>) => {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) {
      const code = Object.keys(MSG).find((k) => error.message.includes(k));
      if (code) throw new TrackerAdminError(code, MSG[code][0], MSG[code][1]);
      console.error(`[fleet-admin/trackers] ${fn}`, error.message);
      throw new Error(error.message);
    }
    return data;
  };
  return {
    cars: async () => (await rpc("telematics_admin_trackers")) as RoamTrackerCar[] ?? [],
    companies: async () => (await rpc("telematics_admin_companies")) as Array<{ id: string; name: string }> ?? [],
    freeVehicles: async (orgId) => (await rpc("telematics_admin_free_vehicles", { p_org: orgId })) as unknown[] ?? [],
    setTracker: async (trackerId, vehicleId, by) =>
      (await rpc("telematics_admin_set_tracker", { p_tracker: trackerId, p_vehicle: vehicleId, p_by: by })) as {
        changed: boolean;
      },
  };
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

function fail(c: Context, e: unknown, what: string) {
  if (e instanceof TrackerAdminError) return c.json({ error: e.message, code: e.code }, e.status);
  console.error(`[fleet-admin/trackers] ${what}`, e instanceof Error ? e.message : e);
  return c.json({ error: `Could not ${what}. Try again.` }, 500);
}

/** The car a tracker is on, for the audit row. Never throws: logging must not change the result. */
async function carOf(cars: () => Promise<RoamTrackerCar[]>, trackerId: string): Promise<RoamTrackerCar | undefined> {
  try {
    return (await cars()).find((x) => String(x.trackerId ?? "").toUpperCase() === trackerId);
  } catch (e) {
    console.warn(`[trackers] audit car lookup failed: ${e instanceof Error ? e.message : e}`);
    return undefined;
  }
}

/** Audit row for a tracker change (never blocks the change). */
async function recordTracker(auth: ProductAdminUser, action: string, trackerId: string, car: RoamTrackerCar | undefined, details: string) {
  await logAdminAction({
    actorId: auth.id,
    actorName: auth.email,
    action,
    targetId: trackerId,
    targetEmail: "",
    orgId: car?.orgId ?? null,
    details,
  });
}

const carLabel = (c: RoamTrackerCar) => `${c.plate ?? c.vehicleId}${c.company ? ` (${c.company})` : ""}`;

export function registerTrackerAdminRoutes(
  app: RouteApp,
  supabase: SupabaseClient,
  deps?: {
    server?: TrackingServer;
    db?: TrackerDb;
    now?: () => number;
    /** Tests only: stands in for the sign-in check. */
    guard?: (c: Context) => Promise<ProductAdminUser | Response>;
  },
) {
  const signIn = (c: Context) => deps?.guard ? deps.guard(c) : requireProductAdmin(c, "fleet");
  /** Signed in with a role that may change trackers. */
  const editor = async (c: Context): Promise<ProductAdminUser | Response> => {
    const auth = await signIn(c);
    if (auth instanceof Response) return auth;
    if (!canEditTrackers(auth)) {
      return c.json({ error: "Your role can look at trackers but not change them.", code: "READ_ONLY_ROLE" }, 403);
    }
    return auth;
  };
  const server = () => deps?.server ?? liveTrackingServer();
  const db = () => deps?.db ?? liveTrackerDb(supabase);
  const now = () => deps?.now?.() ?? Date.now();

  app.get(PREFIX, async (c: Context) => {
    const auth = await signIn(c);
    if (auth instanceof Response) return auth;
    try {
      const srv = server();
      const [cars, live] = await Promise.all([db().cars(), srv.list()]);
      const { rows, counts } = buildTrackerRows(cars, live?.devices ?? null, live?.positions ?? null, now());
      return c.json({
        rows,
        counts,
        trackingServerUp: live != null,
        trackingNotSetUp: !srv.isSetUp(),
        canEdit: canEditTrackers(auth),
        checkedAt: new Date(now()).toISOString(),
      });
    } catch (e) {
      return fail(c, e, "load the trackers");
    }
  });

  app.get(`${PREFIX}/companies`, async (c: Context) => {
    const auth = await signIn(c);
    if (auth instanceof Response) return auth;
    try {
      return c.json({ companies: await db().companies() });
    } catch (e) {
      return fail(c, e, "load the companies");
    }
  });

  app.get(`${PREFIX}/free-vehicles`, async (c: Context) => {
    const auth = await signIn(c);
    if (auth instanceof Response) return auth;
    const org = String(c.req.query("org") ?? "").trim();
    if (!org) return c.json({ error: "Pick a company first." }, 400);
    try {
      return c.json({ vehicles: await db().freeVehicles(org) });
    } catch (e) {
      return fail(c, e, "load the cars");
    }
  });

  app.post(PREFIX, async (c: Context) => {
    const auth = await editor(c);
    if (auth instanceof Response) return auth;
    const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
    const trackerId = normalizeTrackerId(body?.trackerId);
    if (!trackerId) return c.json({ error: MSG.TRACKER_ID_INVALID[0], code: "TRACKER_ID_INVALID" }, 400);
    const kind: TrackerKind = body?.kind === "phone" ? "phone" : "hardware";
    const vehicleId = typeof body?.vehicleId === "string" && body.vehicleId.trim() ? body.vehicleId.trim() : null;
    const typedName = typeof body?.name === "string" ? body.name.trim().slice(0, 60) : "";
    try {
      const cars = await db().cars();
      const holder = cars.find((x) => x.trackerId.toUpperCase() === trackerId);
      if (holder && holder.vehicleId !== vehicleId) {
        return c.json({ error: `This tracker is already on ${carLabel(holder)}.`, code: "TRACKER_IN_USE" }, 409);
      }
      // Adding it again to the car it is already on just re-connects it on the tracking server.
      const alreadyThere = !!vehicleId && holder?.vehicleId === vehicleId;
      if (vehicleId && !alreadyThere) {
        const target = cars.find((x) => x.vehicleId === vehicleId);
        if (target) return c.json({ error: MSG.VEHICLE_HAS_TRACKER[0], code: "VEHICLE_HAS_TRACKER" }, 409);
      }
      const plate = alreadyThere ? holder?.plate ?? null : null;
      await server().ensure(trackerId, typedName || plate || vehicleId || trackerId, kind);
      if (vehicleId && !alreadyThere) await db().setTracker(trackerId, vehicleId, auth.email);
      const placed = vehicleId ? await carOf(() => db().cars(), trackerId) : undefined;
      await recordTracker(auth, "tracker_add", trackerId, placed, placed ? `Added tracker ${trackerId} on ${carLabel(placed)}` : `Added tracker ${trackerId}`);
      return c.json({ ok: true, trackerId });
    } catch (e) {
      return fail(c, e, "add the tracker");
    }
  });

  app.post(`${PREFIX}/:trackerId/move`, async (c: Context) => {
    const auth = await editor(c);
    if (auth instanceof Response) return auth;
    const trackerId = normalizeTrackerId(c.req.param("trackerId"));
    if (!trackerId) return c.json({ error: MSG.TRACKER_ID_INVALID[0], code: "TRACKER_ID_INVALID" }, 400);
    const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
    const vehicleId = typeof body?.vehicleId === "string" && body.vehicleId.trim() ? body.vehicleId.trim() : null;
    if (!vehicleId) return c.json({ error: "Pick the car to put it on." }, 400);
    try {
      const moved = await db().setTracker(trackerId, vehicleId, auth.email);
      const now = await carOf(() => db().cars(), trackerId);
      await recordTracker(auth, "tracker_move", trackerId, now, `Moved tracker ${trackerId} to ${now ? carLabel(now) : vehicleId}`);
      return c.json({ ok: true, ...moved });
    } catch (e) {
      return fail(c, e, "move the tracker");
    }
  });

  app.post(`${PREFIX}/:trackerId/take-off`, async (c: Context) => {
    const auth = await editor(c);
    if (auth instanceof Response) return auth;
    const trackerId = normalizeTrackerId(c.req.param("trackerId"));
    if (!trackerId) return c.json({ error: MSG.TRACKER_ID_INVALID[0], code: "TRACKER_ID_INVALID" }, 400);
    try {
      const was = await carOf(() => db().cars(), trackerId);
      const off = await db().setTracker(trackerId, null, auth.email);
      await recordTracker(auth, "tracker_take_off", trackerId, was, `Took tracker ${trackerId} off ${was ? carLabel(was) : "its car"}`);
      return c.json({ ok: true, ...off });
    } catch (e) {
      return fail(c, e, "take the tracker off");
    }
  });

  app.post(`${PREFIX}/:trackerId/connect`, async (c: Context) => {
    const auth = await editor(c);
    if (auth instanceof Response) return auth;
    const trackerId = normalizeTrackerId(c.req.param("trackerId"));
    if (!trackerId) return c.json({ error: MSG.TRACKER_ID_INVALID[0], code: "TRACKER_ID_INVALID" }, 400);
    try {
      const car = (await db().cars()).find((x) => x.trackerId.toUpperCase() === trackerId);
      const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
      const kind: TrackerKind = body?.kind === "phone" ? "phone" : body?.kind === "hardware" ? "hardware" : (/^\d{15}$/.test(trackerId) ? "hardware" : "phone");
      await server().ensure(trackerId, car?.plate ?? trackerId, kind);
      await recordTracker(auth, "tracker_connect", trackerId, car, `Connected tracker ${trackerId} to the tracking server`);
      return c.json({ ok: true });
    } catch (e) {
      return fail(c, e, "connect the tracker");
    }
  });
}
