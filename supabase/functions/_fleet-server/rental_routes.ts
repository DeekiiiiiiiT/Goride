/**
 * Renting cars to the public (docs/plans/fleet-rental.md, section 9). Mounted on fleet-ops.
 * The database does every sum and every rule; here we check who is asking, keep licence numbers coded, keep files private and
 * turn a refusal into plain words. The company always comes from the sign-in, never from the request.
 */
import { Buffer } from "node:buffer";
import type { Context, Hono } from "npm:hono@4.3.11";
import OpenAI from "npm:openai@7.5.0"; // pinned: see fuel_photo_reader_routes.ts
import { FILE_STORAGE_OFF_MESSAGE } from "../_shared/objectStorage/fileLink.ts";
import { knownServiceLines } from "../_shared/serviceLines.ts";
import { privateFiles } from "../_shared/objectStorage/privateFiles.ts";
import { folderPrefix, UPLOAD_PURPOSES } from "../_shared/objectStorage/purposes.ts";
import { aiCallerOf, blockedReply } from "./ai_allowance.ts";
import { ProviderBlockedError } from "./ai_blocked.ts";
import { trackedProviderCall } from "./api_usage_logger.ts";
import { detectFileMagicBytes, extForMime } from "./file_magic.ts";
import { projectOdometerReading, voidOdometerReading } from "./odometer_ledger.ts";
import { OPS_HTTP_PREFIX } from "./ops_http_prefix.ts";
import { getOrgId } from "./org_scope.ts";
import { effectiveRole, hasPermission, type Permission, type RbacUser, requireAnyPermission, requireAuth, requirePermission } from "./rbac_middleware.ts";
import { cleanNumber, codeNumber, LicenceKeyMissing, markNumber, openNumber } from "./rental_licence.ts";
import { agreementPdf, billPdf, jmDay, jmTime, type PaperRow, receiptPdf } from "./rental_papers.ts";
import { planRefusal } from "./plan_refusal.ts";
import { applyOrgServiceLines } from "./rush_rollout_admin.ts";
import { getServiceClient } from "./service_client.ts";

type Json = Record<string, unknown>;
const RIGHTS: Permission[] = ["rentals.view", "rentals.manage", "rentals.money", "rentals.licence", "rentals.override", "rentals.settings"];

/** A refusal with words for the person. Anything else is a fault and is not shown as it is. */
export class RentalError extends Error {
  constructor(readonly code: string, message: string, readonly status: number, readonly more: Json = {}) {
    super(message);
  }
}

const STATUS: Record<string, number> = { not_found: 404, not_allowed: 403, needs_manager: 403, changed: 409, taken: 409, done_already: 409, status: 409 };

export function rentalErrorFrom(e: { message?: string; details?: string | null; hint?: string | null; code?: string }): Error {
  const code = /^RENTAL:(\w+)/.exec(e.message ?? "")?.[1];
  if (!code) return new Error(e.message || "rental call failed");
  let more: Json = {};
  try {
    if (e.hint) more = JSON.parse(e.hint) as Json;
  } catch { /* no extras */ }
  return new RentalError(code, e.details || "That can't be done.", STATUS[code] ?? 422, more);
}

export async function rentalCommand(orgId: string, userId: string | null, command: string, action: string, data: Json, perms: string[]): Promise<Json> {
  const { data: out, error } = await getServiceClient().rpc("svc_rental_command", { p_org: orgId, p_user: userId, p_command: command, p_action: action, p_data: data, p_perms: perms });
  if (error) throw rentalErrorFrom(error);
  return (out ?? {}) as Json;
}

export async function rentalRead(orgId: string, what: string, data: Json = {}): Promise<Json> {
  const { data: out, error } = await getServiceClient().rpc("svc_rental_read", { p_org: orgId, p_what: what, p_data: data });
  if (error) throw rentalErrorFrom(error);
  return (out ?? {}) as Json;
}

const who = (c: Context) => c.get("rbacUser") as RbacUser;
export const rentalPerms = (c: Context): string[] => RIGHTS.filter((p) => hasPermission(effectiveRole(who(c)), p));

function orgOf(c: Context): string {
  const org = getOrgId(c);
  if (!org) throw new RentalError("not_allowed", "Pick a company first.", 403);
  return org;
}

export function rentalFail(c: Context, e: unknown, where: string) {
  c.header("Cache-Control", "no-store");
  if (e instanceof RentalError) return c.json({ error: e.message, code: e.code, ...e.more }, e.status as 422);
  if (e instanceof LicenceKeyMissing) return c.json({ error: e.message, code: "off" }, 503);
  if (e instanceof ProviderBlockedError) return blockedReply(c, e);
  // Never the request itself: it can hold a licence.
  console.error(`[rentals] ${where} failed:`, e instanceof Error ? e.message : String(e));
  return c.json({ error: "Something went wrong. Try again.", code: "fault" }, 500);
}

async function bodyOf(c: Context): Promise<Json> {
  const b = await c.req.json().catch(() => null);
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new RentalError("wrong", "Something is missing. Try again.", 400);
  return b as Json;
}

// ── Files ─────────────────────────────────────────────────────────────────────────────────────────
const KINDS = { photo: UPLOAD_PURPOSES["rental-files"], licence: UPLOAD_PURPOSES["rental-licences"] } as const;
const LICENCE_FIELDS = new Set(["licenceFrontFile", "licenceBackFile", "passportFile"]);
const FILE_FIELDS = new Set(["file", "insuranceFile", ...LICENCE_FIELDS]);
const NAME = /^[0-9a-f-]{36}\.(jpg|png|webp|pdf|heic)$/;

const isOwn = (orgId: string, key: unknown, kind: keyof typeof KINDS) => {
  const at = folderPrefix(KINDS[kind], orgId);
  return typeof key === "string" && key.startsWith(at) && NAME.test(key.slice(at.length));
};

/** Every file named in a request must be one this company sent, in the right folder. */
export function checkFiles(orgId: string, v: unknown, field = ""): void {
  const bad = () => { throw new RentalError("wrong", "That photo can't be used. Take it again.", 422); };
  if (Array.isArray(v)) {
    for (const x of v) field === "files" ? (isOwn(orgId, x, "photo") || bad()) : checkFiles(orgId, x);
  } else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      if (FILE_FIELDS.has(k)) { if (x !== null && x !== "" && !isOwn(orgId, x, LICENCE_FIELDS.has(k) ? "licence" : "photo")) bad(); } else checkFiles(orgId, x, k);
    }
  }
}

/** Adds a short-lived link beside every file kept. Licence photos never come through here. */
export async function withLinks<T>(orgId: string, v: T): Promise<T> {
  const store = privateFiles();
  const walk = async (x: unknown): Promise<unknown> => {
    if (Array.isArray(x)) return await Promise.all(x.map(walk));
    if (!x || typeof x !== "object") return x;
    const out: Json = {};
    await Promise.all(Object.entries(x).map(async ([k, y]) => {
      if (!FILE_FIELDS.has(k)) return void (out[k] = await walk(y));
      out[k] = y;
      if (store && isOwn(orgId, y, "photo")) out[`${k}Url`] = await store.link(String(y));
    }));
    return out;
  };
  return await walk(v) as T;
}

// ── Names of the people in the history ────────────────────────────────────────────────────────────
const names = new Map<string, { name: string; at: number }>();
async function peopleIn(v: unknown): Promise<Record<string, string>> {
  const ids = new Set<string>();
  const walk = (x: unknown) => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!x || typeof x !== "object") return;
    for (const [k, y] of Object.entries(x)) (k === "by" || k === "doneBy") && typeof y === "string" ? ids.add(y) : walk(y);
  };
  walk(v);
  const out: Record<string, string> = {};
  await Promise.all([...ids].slice(0, 40).map(async (id) => {
    const kept = names.get(id);
    if (kept && Date.now() - kept.at < 600_000) return void (out[id] = kept.name);
    const { data } = await getServiceClient().auth.admin.getUserById(id);
    const m = data?.user?.user_metadata as { name?: string; full_name?: string } | undefined;
    out[id] = m?.name || m?.full_name || data?.user?.email?.split("@")[0] || "Someone who left";
    names.set(id, { name: out[id], at: Date.now() });
  }));
  return out;
}

// ── The car's km ──────────────────────────────────────────────────────────────────────────────────
type KmRow = { vehicleId?: string; km?: number; at?: string; handoverId?: string };
/** The km from a rental moves the car's own km, so its next service is right. The rental is already saved: trouble here is only logged. */
async function saveKm(orgId: string, rows: KmRow[]): Promise<boolean> {
  let fine = true;
  for (const r of rows) {
    if (!r.vehicleId || !r.handoverId || !r.km) continue;
    try {
      await projectOdometerReading({ organizationId: orgId, vehicleId: r.vehicleId, reading: r.km, source: "rental", referenceId: r.handoverId, referenceType: "rental_handover", recordedAt: r.at, readingDate: r.at ? jmDay(r.at) : null, isHard: true, isVerified: true });
    } catch (e) {
      fine = false;
      console.error("[rentals] km not saved for the car:", r.vehicleId, e instanceof Error ? e.message : e);
    }
  }
  return fine;
}

async function afterCommand(orgId: string, action: string, out: Json): Promise<Json> {
  if (out.repeat) return out;
  if (action === "hand_over" || action === "take_back") return { ...out, kmSaved: await saveKm(orgId, [out as KmRow]) };
  if (action === "swap_car") return { ...out, kmSaved: await saveKm(orgId, [{ ...(out.in as KmRow), at: String(out.at) }, { ...(out.out as KmRow), at: String(out.at) }]) };
  if (action === "undo_hand_over") {
    try {
      await voidOdometerReading({ vehicleId: String(out.vehicleId), source: "rental", referenceId: String(out.handoverId) }, "Hand-over undone");
    } catch (e) {
      console.error("[rentals] km not taken back:", e instanceof Error ? e.message : e);
    }
  }
  return out;
}

/** The number is coded here and never goes on to the database, a log or an answer as it was typed. */
async function codeRenter(orgId: string, d: Json): Promise<Json> {
  const { licenceNumber, passportNumber, licenceCode: _a, licenceMark: _b, licenceLast3: _c, passportCode: _d, ...rest } = d;
  const out: Json = rest;
  const licence = cleanNumber(licenceNumber);
  if (licence) {
    if (licence.length < 4 || licence.length > 40) throw new RentalError("wrong", "Check the licence number.", 422, { field: "licenceNumber" });
    out.licenceCode = await codeNumber(orgId, licence);
    out.licenceMark = await markNumber(orgId, String(d.licenceCountry || "Jamaica"), licence);
    out.licenceLast3 = licence.slice(-3);
  }
  const passport = cleanNumber(passportNumber);
  if (passport) {
    if (passport.length > 40) throw new RentalError("wrong", "Check the passport number.", 422, { field: "passportNumber" });
    out.passportCode = await codeNumber(orgId, passport);
  }
  return out;
}

// ── Papers ────────────────────────────────────────────────────────────────────────────────────────
type Charge = { id: string; kind: string; amountMinor: number; pending: boolean; undoes: string | null; undone: boolean; sum?: string; note?: string; reason?: string };
type Payment = { id: string; receipt: number | null; kind: string; amountMinor: number; method: string | null; paidOn: string; reference: string | null; cardLast4: string | null; undoes: string | null; undone: boolean };
type Rental = Json & { id: string; number: number; status: string; startAt: string; dueAt: string; outAt: string | null; backAt: string | null; days: number; hireMinor: number; renter: { name: string }; car: { name: string; plate: string; year?: string };
  money: Record<string, number>; charges: Charge[]; payments: Payment[]; handovers: Array<{ id: string; kind: string; signed: boolean; undoneAt: string | null }> };
const NAMES: Record<string, string> = { late: "Late return", km: "Extra km", fuel: "Fuel", damage: "Damage", toll: "Toll", ticket: "Ticket", cancel_fee: "Cancelling fee", no_show_fee: "Not picked up fee", other: "Other charge", discount: "Discount" };
const METHODS: Record<string, string> = { cash: "Cash", card: "Card machine", transfer: "Bank transfer" };

export function billRows(r: Rental): { lines: PaperRow[]; after: PaperRow[] } {
  const live = r.charges.filter((x) => !x.undoes && !x.undone && !x.pending);
  const m = r.money;
  return {
    lines: [
      { label: `Rental, ${r.days} ${r.days === 1 ? "day" : "days"}`, amountMinor: m.hireMinor },
      ...live.map((x) => ({ label: [NAMES[x.kind] ?? "Charge", x.sum || x.note || (x.kind === "discount" ? x.reason : "")].filter(Boolean).join(": ").slice(0, 80), amountMinor: x.kind === "discount" ? -x.amountMinor : x.amountMinor })),
      { label: "Total", amountMinor: m.hireMinor + m.extrasMinor - m.discountsMinor, bold: true },
    ],
    after: [
      { label: "Paid", amountMinor: m.paidMinor },
      ...(m.refundedMinor ? [{ label: "Given back", amountMinor: m.refundedMinor }] : []),
      ...(m.depositUsedMinor ? [{ label: "Paid from the deposit", amountMinor: m.depositUsedMinor }] : []),
      ...(m.writtenOffMinor ? [{ label: "Written off", amountMinor: m.writtenOffMinor }] : []),
      { label: m.owedMinor < 0 ? "Paid ahead" : "Owed", amountMinor: Math.abs(m.owedMinor), bold: true },
      ...(m.depositInMinor ? [{ label: "Deposit taken", amountMinor: m.depositInMinor }, { label: "Deposit given back", amountMinor: m.depositOutMinor }, { label: "Deposit held", amountMinor: m.depositHeldMinor }] : []),
    ],
  };
}

function pdf(c: Context, bytes: Uint8Array, name: string) {
  return new Response(bytes as unknown as BodyInit, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${name}.pdf"`, "Cache-Control": "no-store" } });
}

const READ_LICENCE = `Read this driver's licence. Answer with one JSON object and these keys only, each a string or null when it isn't clearly readable. Never guess.
name (first and middle names, then the surname, in normal capitals), birthDate (YYYY-MM-DD), licenceNumber, licenceClass, licenceExpiry (YYYY-MM-DD), firstIssued (YYYY-MM-DD, the original date of issue), address.
On a Jamaican licence the first line under NAME is the surname and the second line is the first and middle names; the licence number is the Driver's Licence No. or TRN.`;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function registerRentalRoutes(app: Hono) {
  const P = `${OPS_HTTP_PREFIX}/rentals`;
  const view = [requireAuth(), requirePermission("rentals.view")] as const;
  const manage = [requireAuth(), requirePermission("rentals.manage")] as const;

  /** Reads are POST so a renter's name or phone in a search never lands in a web address or its logs. */
  app.post(`${P}/read/:what`, ...view, async (c) => {
    try {
      const org = orgOf(c), what = c.req.param("what"), perms = rentalPerms(c), d = await bodyOf(c);
      if (what === "bank_choices" && !perms.includes("rentals.money")) throw new RentalError("not_allowed", "You don't have permission to do that.", 403);
      if (what === "bookings" && Number(d.limit ?? 25) > 100 && !perms.includes("rentals.money")) throw new RentalError("not_allowed", "You don't have permission to download this.", 403);
      const out = await withLinks(org, await rentalRead(org, what, d));
      c.header("Cache-Control", "no-store");
      return c.json(what === "rental" || what === "renter" ? { ...out, people: await peopleIn(out) } : out);
    } catch (e) {
      return rentalFail(c, e, "read");
    }
  });

  app.post(`${P}/do/:action`, ...view, async (c) => {
    const action = c.req.param("action");
    try {
      const org = orgOf(c), body = await bodyOf(c), command = String(body.commandId ?? "");
      if (!uuid.test(command)) throw new RentalError("wrong", "Something is missing. Try again.", 400);
      let d = (body.data ?? {}) as Json;
      if (action === "licence_seen") throw new RentalError("wrong", "That action isn't known.", 422);
      checkFiles(org, d);
      if (action === "renter_save") d = await codeRenter(org, d);
      const out = await rentalCommand(org, who(c).userId ?? null, command, action, d, rentalPerms(c));
      return c.json(await afterCommand(org, action, out));
    } catch (e) {
      return rentalFail(c, e, /^\w{1,30}$/.test(action) ? action : "action");
    }
  });

  /** The owner adds Rental to the company. Roam staff take a kind of work off. */
  app.post(`${P}/turn-on`, requireAuth(), async (c) => {
    try {
      const org = orgOf(c), body = await bodyOf(c);
      if (effectiveRole(who(c)) !== "fleet_owner") throw new RentalError("not_allowed", "Only the owner can add Rental.", 403);
      if (body.gctRegistered !== false) throw new RentalError("gct", "Bills with GCT aren't ready yet, so Rental can't be added for a company that charges it.", 400);
      const db = getServiceClient();
      const { data, error } = await db.from("organizations").select("service_lines").eq("id", org).maybeSingle();
      if (error || !data) throw new Error(error?.message ?? "company missing");
      const lines = knownServiceLines(data.service_lines);
      if (lines.includes("rental")) return c.json({ serviceLines: lines });
      return c.json(await applyOrgServiceLines(db as unknown as Parameters<typeof applyOrgServiceLines>[0], org, [...(lines.length ? lines : ["rideshare"]), "rental"], "The owner", "Ask Roam to add Rental to your plan."));
    } catch (e) {
      const no = planRefusal(e as { message?: string });
      if (no) return c.json(no.body, no.status as 422);
      return rentalFail(c, e, "turn-on");
    }
  });

  app.post(`${P}/files`, requireAuth(), requireAnyPermission("rentals.manage", "rentals.money", "rentals.settings"), async (c) => {
    try {
      const org = orgOf(c), form = await c.req.parseBody(), file = form.file, kind = String(form.kind ?? "photo") as keyof typeof KINDS;
      const rule = Object.hasOwn(KINDS, kind) ? KINDS[kind] : null;
      if (!rule || !(file instanceof File)) throw new RentalError("wrong", "No photo came through. Try again.", 400);
      if (kind === "licence" && !rentalPerms(c).includes("rentals.manage")) throw new RentalError("not_allowed", "You don't have permission to do that.", 403);
      if (file.size > rule.maxBytes) throw new RentalError("too_big", `The file is too big. The most is ${Math.round(rule.maxBytes / 1048576)} MB.`, 413);
      const store = privateFiles();
      if (!store) throw new RentalError("off", FILE_STORAGE_OFF_MESSAGE, 503);
      const bytes = new Uint8Array(await file.arrayBuffer()), mime = detectFileMagicBytes(bytes);
      if (!mime || !(rule.mimes as readonly string[]).includes(mime)) throw new RentalError("wrong", "Use a photo (JPG, PNG or WebP) or a PDF.", 415);
      const key = `${folderPrefix(rule, org)}${crypto.randomUUID()}.${extForMime(mime)}`;
      // Noted first: if saving stops halfway, the file job still finds it.
      const { error } = await getServiceClient().rpc("svc_rental_file_sent", { p_org: org, p_file: key });
      if (error) throw new Error(error.message);
      await store.client.put("private", key, bytes, mime, "private, max-age=3600");
      c.header("Cache-Control", "no-store");
      return c.json({ file: key, fileUrl: await store.link(key) });
    } catch (e) {
      return rentalFail(c, e, "file");
    }
  });

  /** Reads a Jamaican licence so staff only check it. Nothing from the photo is kept or logged. Counted in the company's AI share. */
  app.post(`${P}/read-licence`, ...manage, async (c) => {
    try {
      orgOf(c);
      const form = await c.req.parseBody(), sides = [form.front, form.back].filter((f): f is File => f instanceof File);
      if (!sides.length) throw new RentalError("wrong", "Take a photo of the front first.", 400);
      const key = Deno.env.get("OPENAI_API_KEY");
      if (!key) throw new RentalError("off", "Reading is off right now. Type the details.", 503);
      const pics: Array<{ type: "image_url"; image_url: { url: string } }> = [];
      for (const f of sides) {
        const b = new Uint8Array(await f.arrayBuffer()), mime = detectFileMagicBytes(b);
        if (b.length > 6 * 1048576 || !mime || !["image/jpeg", "image/png", "image/webp"].includes(mime)) throw new RentalError("wrong", "Use a clear photo, up to 6 MB.", 415);
        pics.push({ type: "image_url", image_url: { url: `data:${mime};base64,${Buffer.from(b).toString("base64")}` } });
      }
      const openai = new OpenAI({ apiKey: key, timeout: 45_000, maxRetries: 0 });
      const answer = await trackedProviderCall({
        ...aiCallerOf(c), provider: "openai", service: "vision", route: "/rentals/read-licence", model: "gpt-4o",
        run: () => openai.chat.completions.create({ model: "gpt-4o", messages: [{ role: "user", content: [{ type: "text", text: READ_LICENCE }, ...pics] }], response_format: { type: "json_object" }, max_tokens: 400 }),
        extractUsage: (r) => ({ inputTokens: r?.usage?.prompt_tokens, outputTokens: r?.usage?.completion_tokens, requestId: r?.id }),
      });
      const raw = JSON.parse(answer.choices[0]?.message?.content || "{}") as Json, out: Json = {};
      for (const k of ["name", "licenceNumber", "licenceClass", "address"]) out[k] = typeof raw[k] === "string" ? String(raw[k]).slice(0, 200) : null;
      for (const k of ["birthDate", "licenceExpiry", "firstIssued"]) out[k] = /^\d{4}-\d{2}-\d{2}$/.test(String(raw[k])) ? raw[k] : null;
      c.header("Cache-Control", "no-store");
      return c.json(out);
    } catch (e) {
      return rentalFail(c, e, "read-licence");
    }
  });

  /** The full number and the photos. The look is written in the history before anything is shown. */
  app.post(`${P}/renters/:id/licence`, requireAuth(), requirePermission("rentals.licence"), async (c) => {
    try {
      const org = orgOf(c), id = c.req.param("id"), store = privateFiles();
      if (!uuid.test(id)) throw new RentalError("not_found", "That renter wasn't found.", 404);
      await rentalCommand(org, who(c).userId ?? null, crypto.randomUUID(), "licence_seen", { id }, rentalPerms(c));
      const { data, error } = await getServiceClient().rpc("svc_rental_private", { p_org: org, p_what: "licence", p_id: id });
      if (error) throw new Error(error.message);
      const p = (data ?? {}) as Record<string, string | null>;
      const link = async (k: string | null) => (k && store && isOwn(org, k, "licence") ? await store.link(k) : null);
      c.header("Cache-Control", "no-store");
      return c.json({ licenceNumber: await openNumber(org, p.licenceCode), passportNumber: await openNumber(org, p.passportCode), frontUrl: await link(p.front), backUrl: await link(p.back), passportUrl: await link(p.passport) });
    } catch (e) {
      return rentalFail(c, e, "licence");
    }
  });

  const rentalOf = async (org: string, id: string) => {
    const [r, s] = await Promise.all([rentalRead(org, "rental", { id }), rentalRead(org, "settings")]);
    return { r: r as Rental, company: String(s.companyName ?? "Roam Fleet"), phone: (s.companyPhone as string) ?? null };
  };

  app.get(`${P}/:id/agreement.pdf`, ...view, async (c) => {
    try {
      const org = orgOf(c), { r, company } = await rentalOf(org, c.req.param("id")), asked = c.req.query("handover");
      const h = r.handovers.find((x) => x.signed && (asked ? x.id === asked : !x.undoneAt));
      if (!h) throw new RentalError("not_found", "Nothing was signed yet.", 404);
      const { data, error } = await getServiceClient().rpc("svc_rental_private", { p_org: org, p_what: "agreement", p_id: h.id });
      if (error || !data) throw new Error(error?.message ?? "agreement missing");
      const a = data as { text: string; at: string; mark: string; undoneAt: string | null; signatures: Array<{ name?: string; file?: string; at?: string }> };
      // After a renter's details are removed, only someone who may open licences may open what they signed.
      const main = (r.drivers as Array<{ removedAt: string | null }>).some((d) => d.removedAt);
      if (main && !rentalPerms(c).includes("rentals.licence")) throw new RentalError("not_allowed", "This renter's details were removed.", 403);
      const store = privateFiles();
      const signatures = await Promise.all((a.signatures ?? []).map(async (s) => ({ name: s.name ?? "", at: s.at, png: store && isOwn(org, s.file, "photo") ? await store.client.read("private", s.file!) : null })));
      return pdf(c, await agreementPdf({ company, number: r.number, text: a.text, at: a.at, undoneAt: a.undoneAt, mark: a.mark, signatures }), `Rental agreement R-${r.number}`);
    } catch (e) {
      return rentalFail(c, e, "agreement");
    }
  });

  app.get(`${P}/:id/bill.pdf`, ...view, async (c) => {
    try {
      const { r, company } = await rentalOf(orgOf(c), c.req.param("id"));
      const facts: PaperRow[] = [
        { label: "Renter", value: r.renter.name },
        { label: "Car", value: [r.car.name, r.car.year, r.car.plate].filter(Boolean).join(" ") },
        { label: "Out", value: jmTime(r.outAt ?? r.startAt) },
        { label: r.backAt ? "Back" : "Due back", value: jmTime(r.backAt ?? r.dueAt) },
      ];
      return pdf(c, await billPdf({ company, number: r.number, day: jmDay(r.backAt ?? new Date()), facts, ...billRows(r), closed: r.status === "closed" }), `Bill R-${r.number}`);
    } catch (e) {
      return rentalFail(c, e, "bill");
    }
  });

  app.get(`${P}/:id/receipts/:payment`, ...view, async (c) => {
    try {
      const { r, company, phone } = await rentalOf(orgOf(c), c.req.param("id"));
      const p = r.payments.find((x) => x.id === c.req.param("payment").replace(/\.pdf$/, "") && x.receipt && !x.undoes);
      if (!p) throw new RentalError("not_found", "That receipt wasn't found.", 404);
      const what: Record<string, string> = { payment: "Rental", deposit_in: "Deposit", refund: "Money given back", deposit_out: "Deposit given back" };
      const rows: PaperRow[] = [
        { label: p.kind === "payment" || p.kind === "deposit_in" ? "From" : "To", value: r.renter.name },
        { label: "For", value: `${what[p.kind] ?? "Rental"}, R-${r.number}` },
        { label: "How", value: [METHODS[p.method ?? ""] ?? "", p.cardLast4 ? `card ending ${p.cardLast4}` : "", p.reference ?? ""].filter(Boolean).join(", ") },
        { label: "Amount", amountMinor: p.amountMinor, bold: true },
      ];
      return pdf(c, await receiptPdf({ company, phone, number: r.number, receipt: p.receipt!, day: p.paidOn, rows, undone: p.undone }), `Receipt ${p.receipt}`);
    } catch (e) {
      return rentalFail(c, e, "receipt");
    }
  });

  /** Every night: deletes files nobody uses and files whose keeping time is over. Safe to run twice. */
  app.post(`${P}/file-job`, async (c) => {
    const secret = Deno.env.get("FLEET_CRON_SECRET") || "";
    if (secret.length < 8 || c.req.header("X-Fleet-Cron-Secret") !== secret) return c.json({ error: "Forbidden" }, 403);
    try {
      const store = privateFiles();
      if (!store) return c.json({ error: FILE_STORAGE_OFF_MESSAGE }, 503);
      const { data, error } = await getServiceClient().rpc("svc_rental_files_due", { p_most: 200 });
      if (error) throw new Error(error.message);
      const due = ((data ?? []) as string[]).filter((f) => /^rental-(files|licences)\//.test(f));
      const gone: string[] = [];
      let left = 0;
      for (const f of due) {
        try {
          await store.client.remove("private", [f]);
          gone.push(f);
        } catch {
          left++;
        }
      }
      if (gone.length) {
        const { error: e2 } = await getServiceClient().rpc("svc_rental_files_gone", { p_files: gone });
        if (e2) throw new Error(e2.message);
      }
      // A failed answer is what the hourly job check turns into an alert.
      return c.json({ deleted: gone.length, left }, left ? 500 : 200);
    } catch (e) {
      return rentalFail(c, e, "file-job");
    }
  });
}
