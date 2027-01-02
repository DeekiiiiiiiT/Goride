/** The maker's ID label inside the door: one photo in, and the exact car out (docs/plans/plug-vehicle-verify.md §5).
 *  The database decides what a label proves. The photo is kept only while Dominion has to look at it. */
import type { Context, Hono } from "npm:hono@4.3.11";
import type { SupabaseClient, User } from "npm:@supabase/supabase-js@2";
import { detectFileMagicBytes, extForMime } from "../_shared/fileMagic.ts";
import { MAX_CERTIFICATE_BYTES, readPhotoJson } from "../_fleet-server/vehicle_document_read.ts";
import { kickVehiclePictureWorker } from "../_fleet-server/vehicle_picture_kick.ts";
import { cleanPhoto } from "./clean_photo.ts";
import { NOT_YOURS } from "./garage_vehicle.ts";
import type { Turn } from "./morning_turn.ts";
import { isId, SEEN_LATER, SHARE_USED, type VehicleDeps } from "./my_vehicle.ts";
import type { Car } from "./vehicle_papers.ts";

type Row = Record<string, unknown>;
export type LabelFields = { code: string; frame: string; engine: string; cc: number | null; gearbox: string; colour: string; trim: string };

export const LABEL_PROMPT = `You are reading the small metal or sticker ID label a car maker fixes to the car (inside a door frame, or under the bonnet).

Read only what is printed. Copy letters, digits and dashes exactly as printed. Do not guess a character you cannot see, and do not complete a code from what you know about cars.

Return ONLY a JSON object with these keys and no others. Use an empty string for anything that is not printed or not clear:
- modelCode: the whole model code, with its dashes (for example after MODEL or 型式), such as "DBA-M900A-GBME". Not the name of the car.
- frameNumber: the frame, chassis or VIN number (for example after FRAME NO., CHASSIS NO. or 車台番号).
- engineCode: the engine code, such as "1KR-FE".
- cc: the engine size in cc, digits only.
- gearboxCode: the transmission or axle code (for example after TRANS/AXLE).
- colourCode: the paint colour code.
- trimCode: the interior trim code.

Never return anything else that is in the picture.`;

const said = (v: unknown, most: number) => (typeof v === "string" || typeof v === "number" ? String(v).replaceAll("\0", "").replace(/\s+/g, " ").trim() : "").slice(0, most).trim();
/** A code as printed: capitals, digits and dashes. Every kind of dash is the same dash. */
const code = (v: unknown, most: number) => said(v, 80).normalize("NFKC").toUpperCase().replace(/[‐-―−ー]/g, "-").replace(/[^A-Z0-9-]/g, "").replace(/^-+|-+$/g, "").slice(0, most);
export function readLabel(raw: Row): LabelFields {
  const cc = Number(said(raw.cc, 12).replace(/,/g, "").match(/^\d+/)?.[0]), full = code(raw.modelCode, 60);
  return { code: full.replaceAll("-", "").length <= 40 ? full : "", frame: code(raw.frameNumber, 40), engine: said(raw.engineCode, 40).toUpperCase(), cc: cc >= 300 && cc <= 20000 ? cc : null, gearbox: said(raw.gearboxCode, 40).toUpperCase(), colour: said(raw.colourCode, 20).toUpperCase(), trim: said(raw.trimCode, 20).toUpperCase() };
}
const LIMIT: Record<string, string> = { hour: "That's 5 tries this hour. Do it later", day: "That's 10 tries today. Do it tomorrow", app: "Scanning is busy right now. Do it later" };
const NO: Record<string, string> = { unreadable: "We couldn't read it", other_car: "This label is from another car" };

type Papers = { car: Car } | { error: string; code?: string };
export function registerVehicleLabel(app: Hono, deps: VehicleDeps, help: {
  run: (sorry: string, what: (c: Context, sb: SupabaseClient, user: User) => Promise<Response>) => (c: Context) => Promise<Response>;
  body: (c: Context) => Promise<Row>;
  both: (sb: SupabaseClient, user: User, sent: Row) => Promise<Papers>;
}) {
  /** Written down before it's stored, so no photo is ever kept without us knowing. A photo that won't store never stops the label. */
  const keepPhoto = async (sb: SupabaseClient, bytes: Uint8Array, of: { vehicle: string } | { read: string }) => {
    if (!deps.photo.on()) return;
    const db = sb.schema("explorer"), kind = detectFileMagicBytes(bytes) || "image/jpeg", path = deps.photo.labelPath(extForMime(kind));
    try {
      const { data, error } = await db.rpc("keep_label_photo", { p_path: path, p_vehicle: "vehicle" in of ? of.vehicle : null, p_read: "read" in of ? of.read : null });
      if (error) throw error;
      if (data !== true) return;
      await deps.photo.putLabel(path, bytes, kind);
      // Decided while it was on its way: it goes again.
      const { data: still, error: stillError } = await db.from("label_photo").select("path").eq("path", path).maybeSingle();
      if (stillError) throw stillError;
      if (!still) await deps.photo.remove(sb, [path]);
    } catch (err) {
      console.error("[vehicle label] photo not kept", (err as { message?: string })?.message || "failed");
      const { error } = await db.from("label_photo").delete().eq("path", path);
      if (error) console.error("[vehicle label] photo still listed", error.message);
    }
  };

  app.post("/vehicle-label/read", help.run("Couldn't read it", async (c, sb, user) => {
    if (Number(c.req.header("Content-Length") || 0) > MAX_CERTIFICATE_BYTES + 100_000) return c.json({ error: "That photo is too big", code: "too_big" }, 413);
    const form = await c.req.parseBody(), { file, vehicleId } = form, db = sb.schema("explorer");
    if (!(file instanceof File) || !file.size) return c.json({ error: "Take a photo first" }, 400);
    if (file.size > MAX_CERTIFICATE_BYTES) return c.json({ error: "That photo is too big", code: "too_big" }, 413);
    // Whose car it is, before anything is paid for: one they have, or the one their two papers are about.
    let car: Pick<Car, "make" | "chassis" | "cc"> & Partial<Car>;
    if (vehicleId != null) {
      const { data: v, error } = isId(vehicleId) ? await db.from("user_vehicle").select("id,make,chassis,cc,label_state,catalog_variant_id").eq("id", vehicleId).eq("user_id", user.id).is("removed_at", null).maybeSingle() : { data: null, error: null };
      if (error) throw error;
      if (!v) return c.json(NOT_YOURS, 404);
      // Done already, from another phone or an answer that never got back.
      if (["waiting", "confirmed", "no_code"].includes(v.label_state)) return c.json({ answer: v.label_state === "waiting" || !v.catalog_variant_id ? "waiting" : "matched" });
      if (!v.chassis) return c.json({ error: "Scan your papers first", code: "papers" }, 422);
      car = v as typeof car;
    } else {
      let papers: unknown = null;
      try { papers = JSON.parse(typeof form.papers === "string" && form.papers.length <= 8192 ? form.papers : "null"); } catch { /* said below */ }
      if (!papers || typeof papers !== "object") return c.json({ error: "Scan both papers first", code: "papers" }, 422);
      const got = await help.both(sb, user, papers as Row);
      if (!("car" in got)) return c.json(got, 422);
      car = got.car;
    }
    await deps.profile(sb, user);
    const sent: Uint8Array = new Uint8Array(await file.arrayBuffer()), bytes = cleanPhoto(sent);
    if (!bytes?.length) return c.json({ error: "We couldn't open that photo", code: "unreadable" }, 422);
    if (!(await deps.open(sb))) return c.json({ error: LIMIT.app, code: "limit" }, 429);
    const { data: slot, error } = await db.rpc("start_paper_read", { p_user: user.id, p_paper: "label" });
    if (error) throw error;
    const { id, refused } = slot as { id?: string; refused?: string };
    if (refused || !id) return c.json({ error: LIMIT[refused || "app"], code: "limit" }, 429);
    const giveBack = async () => { const { error: backError } = await db.from("paper_read").delete().eq("id", id); if (backError) console.error("[vehicle label] try not given back", backError.message); };
    const got = await readPhotoJson(deps.reader(sb, sent), { prompt: LABEL_PROMPT, fileBytes: bytes, userId: user.id, orgId: "roam-plug", quick: true });
    if (!got.ok) {
      if (got.code === "FILE_TYPE_NOT_ALLOWED") { await giveBack(); return c.json({ error: "Use a photo", code: "wrong_file" }, 415); }
      if (SHARE_USED[got.code]) { await giveBack(); return c.json({ error: SHARE_USED[got.code], code: "limit" }, 429); }
      console.error("[vehicle label] reader gave no answer:", got.code);
      return c.json({ error: SEEN_LATER, code: "down" }, 503);
    }
    const label = readLabel(got.json && typeof got.json === "object" ? got.json : {});

    if (vehicleId != null) {
      const { data, error: giveError } = await db.rpc("give_label", { p_user: user.id, p_vehicle: vehicleId, p_label: label });
      if (giveError) throw giveError;
      const { answer, keep } = data as { answer: string; keep?: boolean };
      if (answer === "missing") return c.json(NOT_YOURS, 404);
      if (NO[answer]) return c.json({ error: NO[answer], code: answer }, 422);
      if (keep) await keepPhoto(sb, bytes, { vehicle: vehicleId as string });
      // The label can name another version of the car, with a look of its own.
      if (answer !== "waiting") await kickVehiclePictureWorker(sb);
      return c.json({ answer });
    }
    const { data, error: lookError } = await db.rpc("look_at_label", { p_make: car.make, p_chassis: car.chassis, p_cc: car.cc, p_label: label });
    if (lookError) throw lookError;
    const { kind, car: match } = data as { kind: string; car: string | null };
    if (NO[kind]) return c.json({ error: NO[kind], code: kind }, 422);
    // Kept with the scan until the car is added, a day at most.
    const { error: keepError } = await db.from("paper_read").update({ fields: label }).eq("id", id);
    if (keepError) throw keepError;
    if (kind === "full" && !match) await keepPhoto(sb, bytes, { read: id });
    if (kind === "full") return c.json({ answer: match ? "matched" : "waiting", id });
    // No version printed: it's what the papers say, and the label shows their chassis number is right.
    const { data: cars, error: carsError } = await db.rpc("match_cars", { p_chassis: car.chassis, p_make: car.make, p_model: car.model, p_year: car.year, p_cc: label.cc ?? car.cc, p_fuel: car.fuel || null });
    if (carsError) throw carsError;
    return c.json({ answer: (cars as unknown[] | null)?.length === 1 ? "matched" : "waiting", id });
  }));

  /** "Do it later" and "I can't find it", for a car they already have. While adding one, it goes with POST /vehicles. */
  app.post("/vehicle-label/later", help.run("Couldn't save it", async (c, sb, user) => {
    const { vehicleId, why } = await help.body(c);
    if (why !== "later" && why !== "not_found") return c.json({ error: "Try again" }, 422);
    if (!isId(vehicleId)) return c.json(NOT_YOURS, 404);
    const { data, error } = await sb.schema("explorer").rpc("label_later", { p_user: user.id, p_vehicle: vehicleId, p_why: why });
    if (error) throw error;
    return data === true ? c.json({ ok: true }) : c.json(NOT_YOURS, 404);
  }));
}

/** What POST /vehicles was told about the label. Older copies of the app say nothing. */
export function labelSent(v: unknown): { read: string } | { why: "later" | "not_found" } | null {
  const l = (v && typeof v === "object" ? v : {}) as Row;
  return isId(l.id) ? { read: l.id } : l.why === "later" || l.why === "not_found" ? { why: l.why } : null;
}
/** What a vehicle can be (§6), and whether "Finish setting up your car" shows. */
export function setUp(v: { catalog_variant_id: string | null; label_state: string }): { state: "known" | "car" | "setting_up"; finish: boolean } {
  return { state: !v.catalog_variant_id ? "setting_up" : v.label_state === "confirmed" ? "known" : "car", finish: ["not_asked", "later", "not_found", "unreadable"].includes(v.label_state) };
}

type ToTell = { user_id: string; vehicle_id: string; sent: number };
/** "Finish setting up your car": the next morning, then a week later, then never again. */
export async function tellLabels(sb: SupabaseClient, deps: Pick<VehicleDeps, "tell" | "allowed">, now: Date, turn?: Turn): Promise<{ told: number; failed: number }> {
  const db = sb.schema("explorer");
  const everyone = async () => { const { data, error } = await db.rpc("labels_to_tell", { p_now: now.toISOString() }); if (error) throw error; return (data || []) as ToTell[]; };
  let told = 0, failed = 0;
  for await (const r of turn ? turn.people<ToTell>("labels") : await everyone()) {
    try {
      if (!(await deps.allowed(r.user_id, "plug.garage"))) continue;
      // Marked first, so a second run at the same moment never tells them twice.
      const { data: mine, error: markError } = await db.rpc("mark_label_told", { p_vehicle: r.vehicle_id, p_sent: r.sent });
      if (markError) throw markError;
      if (mine !== true) continue;
      await deps.tell(sb, r.user_id, "Finish setting up your car", "Take a photo of the ID label on your car.", { kind: "service", link: "/garage" }); told += 1;
    } catch (err) { console.error("[vehicle label] alert", (err as { message?: string })?.message || "failed"); failed += 1; }
  }
  return { told, failed };
}
