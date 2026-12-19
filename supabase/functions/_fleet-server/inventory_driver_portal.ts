/**
 * Driver car kit + reports (R8-07). PostgREST via public.fleet_inv_* bridge.
 */
import type { Context } from "npm:hono@4.3.11";
import { resolveDriverVehicleAssignment } from "./driver_vehicle_assignment.ts";
import { invDb } from "./inventory_db.ts";
import type { RbacUser } from "./rbac_middleware.ts";
import { expandDriverIdVariants } from "./driver_vehicle_assignment.ts";
import { kitCheckClientKey, readKitCheckBody, saveKitCheck, type KitPutResult } from "./driver_kit_check.ts";
import { supabaseWorkReviewStore } from "./driver_work_review.ts";
import * as kv from "./kv_store.tsx";
import { recordBelongsToOrg } from "../_shared/orgRecordScope.ts";
import { gateNewReport, gateReportUpdate, isPhoneReport, isUniqueRace } from "./driver_reports_offline.ts";
import { acceptedForReviewBody } from "./driver_offline_receipts.ts";

/** P1.4: the car a phone item names, only if it is in this company. */
async function orgVehicle(org: string, vehicleId: string): Promise<Record<string, unknown> | null> {
  const v = (await kv.get(`vehicle:${vehicleId}`)) as Record<string, unknown> | null;
  return v && recordBelongsToOrg(v, org) ? v : null;
}

async function driverIdsFor(c: InvCtx): Promise<string[]> {
  const id = driverId(c);
  return id ? await expandDriverIdVariants(id) : [];
}

type InvCtx = Context<{ Variables: { rbacUser?: RbacUser } }>;

const LINKED_LABELS: Record<string, string> = {
  linked_fuel_card: "Fuel card",
  linked_toll_tag: "Toll tag",
};

function db() {
  return invDb();
}

function driverId(c: InvCtx): string | null {
  const user = c.get("rbacUser") as RbacUser | undefined;
  return user?.userId?.trim() || null;
}

function mapIssue(raw: unknown): "damaged" | "missing" | "not_working" {
  const s = String(raw ?? "").toLowerCase();
  if (s.includes("missing")) return "missing";
  if (s.includes("damage") || s.includes("broken")) return "damaged";
  return "not_working";
}

function mapItemStatus(
  lineStatus: string,
  lineType: string,
): "present" | "missing" | "linked" | "reported" {
  const isLinkedLine = lineType === "linked_fuel_card" || lineType === "linked_toll_tag";
  // Fuel card / toll tag lines are now really checked (ok | missing); "linked" kept for old rows.
  if (lineStatus === "linked" || (isLinkedLine && lineStatus === "ok")) return "linked";
  if (lineStatus === "ok") return "present";
  return "missing";
}

async function loadFleetSupportPhone(org: string): Promise<string | null> {
  const { data } = await db()
    .from("fleet_inv_settings")
    .select("fleet_support_phone")
    .eq("organization_id", org)
    .maybeSingle();
  const phone = data?.fleet_support_phone ? String(data.fleet_support_phone).trim() : "";
  return phone || null;
}

function formatKitVersion(version: number | null | undefined, revisionHash: string | null | undefined): string | null {
  if (version != null && Number.isFinite(Number(version))) {
    return `v${version}`;
  }
  if (revisionHash?.trim()) return revisionHash.trim();
  return null;
}

async function loadOpenReportsByVehicle(org: string, vehicleId: string) {
  const { data } = await db()
    .from("fleet_inv_driver_report")
    .select("id, item_id, kit_line_id, created_at, fleet_reply, issue, note")
    .eq("organization_id", org)
    .eq("vehicle_id", vehicleId)
    .in("status", ["sent", "seen"]);
  return data ?? [];
}

async function nextReportNo(org: string): Promise<string> {
  const { data } = await db()
    .from("fleet_inv_driver_report")
    .select("report_no")
    .eq("organization_id", org)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const prev = data?.report_no ? String(data.report_no) : "";
  const m = prev.match(/(\d+)\s*$/);
  const n = m ? Number(m[1]) + 1 : 8842;
  return `RP-${n}`;
}

export async function buildDriverCarKitPayload(
  org: string,
  vehicleId: string | null,
  hintVehicleId?: string | null,
  driverUserId?: string | null,
) {
  const assignment = await resolveDriverVehicleAssignment(driverUserId, {
    organizationId: org,
    hintVehicleId: hintVehicleId ?? vehicleId,
  });

  const resolvedId = assignment.vehicleId;
  const fleetSupportPhone = await loadFleetSupportPhone(org);

  if (!resolvedId) {
    return {
      stub: false,
      organizationId: org,
      vehicleId: null,
      vehicleLabel: null,
      items: [] as Array<Record<string, unknown>>,
      openReportCount: 0,
      fixedUnseenCount: 0,
      lastCheckInAt: null,
      fleetSupportPhone,
      state: "no_vehicle" as const,
    };
  }

  const { data: vehicle } = await db()
    .from("fleet_vehicles")
    .select("id, license_plate, make, model, year, color, vin")
    .eq("organization_id", org)
    .eq("id", resolvedId)
    .maybeSingle();

  const plate = vehicle?.license_plate ? String(vehicle.license_plate) : resolvedId;
  const vehicleMakeModel = vehicle?.make
    ? `${vehicle.make} ${vehicle.model ?? ""}`.trim() + (vehicle.year ? ` ${vehicle.year}` : "")
    : null;
  const vinRaw = vehicle?.vin ? String(vehicle.vin).replace(/\s/g, "") : "";
  const vinLast4 = vinRaw.length >= 4 ? vinRaw.slice(-4) : null;
  const vehicleColor = vehicle?.color ? String(vehicle.color) : null;

  const { count: fixedUnseenCountRaw } = await db()
    .from("fleet_inv_driver_report")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", org)
    .eq("vehicle_id", resolvedId)
    .eq("status", "fixed")
    .is("seen_by_driver_at", null);
  const fixedUnseenCount = fixedUnseenCountRaw ?? 0;

  const { data: vkMeta } = await db()
    .from("fleet_inv_vehicle_kit")
    .select("last_inspected_at, updated_at, version_id")
    .eq("organization_id", org)
    .eq("vehicle_id", resolvedId)
    .maybeSingle();

  let kitVersionLabel: string | null = null;
  let lastSyncedAt: string | null = vkMeta?.updated_at ?? null;
  if (vkMeta?.version_id) {
    const { data: ver } = await db()
      .from("fleet_inv_kit_template_version")
      .select("version, revision_hash")
      .eq("organization_id", org)
      .eq("id", vkMeta.version_id)
      .maybeSingle();
    kitVersionLabel = formatKitVersion(ver?.version as number | undefined, ver?.revision_hash as string | undefined);
  }

  const { data: compliance, error: compErr } = await db()
    .from("fleet_inv_v_kit_compliance")
    .select("kit_line_id, item_id, line_type, line_status, blocks_road_clearance")
    .eq("organization_id", org)
    .eq("vehicle_id", resolvedId);

  if (compErr) throw new Error(compErr.message);

  if (!compliance?.length) {
    return {
      stub: false,
      organizationId: org,
      vehicleId: resolvedId,
      vehicleLabel: plate,
      vehicleMakeModel: vehicleMakeModel ?? plate,
      vehicleColor,
      vinLast4,
      odometerKm: null,
      fuelLevelPct: null,
      items: [],
      openReportCount: 0,
      fixedUnseenCount,
      lastCheckInAt: vkMeta?.last_inspected_at ?? null,
      lastSyncedAt,
      kitVersionLabel,
      fleetSupportPhone,
      state: "no_kit" as const,
    };
  }

  const itemIds = [...new Set(compliance.map((r) => r.item_id).filter(Boolean))] as string[];
  const names = new Map<string, string>();
  if (itemIds.length) {
    const { data: items } = await db()
      .from("fleet_inv_item")
      .select("id, name")
      .eq("organization_id", org)
      .in("id", itemIds);
    for (const row of items ?? []) {
      names.set(String(row.id), String(row.name));
    }
  }

  const openReports = await loadOpenReportsByVehicle(org, resolvedId);
  const reportByLine = new Map<string, (typeof openReports)[0]>();
  const reportByItem = new Map<string, (typeof openReports)[0]>();
  for (const rep of openReports) {
    if (rep.kit_line_id) reportByLine.set(String(rep.kit_line_id), rep);
    if (rep.item_id) reportByItem.set(String(rep.item_id), rep);
  }

  const items = compliance.map((row) => {
    const lineType = String(row.line_type ?? "item");
    const lineId = String(row.kit_line_id);
    const itemId = row.item_id ? String(row.item_id) : null;
    const name = row.item_id
      ? names.get(String(row.item_id)) ?? "Kit item"
      : LINKED_LABELS[lineType] ?? "Linked item";
    let status = mapItemStatus(String(row.line_status), lineType);
    let reportedAt: string | null = null;
    let statusHint: string | null = null;
    let reportId: string | null = null;
    const openRep = reportByLine.get(lineId) ?? (itemId ? reportByItem.get(itemId) : undefined);
    if (openRep && status !== "linked") {
      status = "reported";
      reportedAt = openRep.created_at ? String(openRep.created_at) : null;
      statusHint = openRep.fleet_reply ? String(openRep.fleet_reply) : null;
      reportId = openRep.id ? String(openRep.id) : null;
    }
    return {
      id: lineId,
      name,
      status,
      reportedAt,
      statusHint,
      reportId,
      locationHint:
        lineType === "linked_fuel_card"
          ? "PetroJam fleet card"
          : lineType === "linked_toll_tag"
            ? "Managed by fleet"
            : undefined,
    };
  });

  const openReportCount = openReports.length;

  return {
    stub: false,
    organizationId: org,
    vehicleId: resolvedId,
    vehicleLabel: plate,
    vehicleMakeModel: vehicleMakeModel ?? plate,
    vehicleColor,
    vinLast4,
    odometerKm: null,
    fuelLevelPct: null,
    items,
    extras: [],
    openReportCount,
    fixedUnseenCount,
    lastCheckInAt: vkMeta?.last_inspected_at ?? null,
    lastSyncedAt,
    kitVersionLabel,
    fleetSupportPhone,
    state: "ready" as const,
  };
}

export async function handleDriverCarKitGet(c: InvCtx, org: string) {
  const hint = c.req.query("vehicle_id") ?? null;
  const payload = await buildDriverCarKitPayload(org, hint, hint, driverId(c));
  return c.json(payload);
}

export async function handleDriverReportsSeenPost(c: InvCtx, org: string) {
  const hint = c.req.query("vehicle_id") ?? null;
  const assignment = await resolveDriverVehicleAssignment(driverId(c), {
    organizationId: org,
    hintVehicleId: hint,
  });
  if (!assignment.vehicleId) {
    return c.json({ error: "No vehicle assigned" }, 409);
  }
  const now = new Date().toISOString();
  const { data, error } = await db()
    .from("fleet_inv_driver_report")
    .update({ seen_by_driver_at: now })
    .eq("organization_id", org)
    .eq("vehicle_id", assignment.vehicleId)
    .eq("status", "fixed")
    .is("seen_by_driver_at", null)
    .select("id");
  if (error) return c.json({ error: error.message }, 500);
  return c.json({ stub: false, markedSeen: (data ?? []).length, organizationId: org });
}

export async function handleDriverReportsGet(
  c: InvCtx,
  org: string,
  offset: number,
  limit: number,
) {
  const hint = c.req.query("vehicle_id") ?? null;
  const assignment = await resolveDriverVehicleAssignment(driverId(c), {
    organizationId: org,
    hintVehicleId: hint,
  });
  if (!assignment.vehicleId) {
    return c.json({ items: [], nextCursor: null, limit, offset, stub: false, organizationId: org });
  }

  const { data, error } = await db()
    .from("fleet_inv_driver_report")
    .select("*")
    .eq("organization_id", org)
    .eq("vehicle_id", assignment.vehicleId)
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) return c.json({ error: error.message }, 500);

  const itemIds = [...new Set((data ?? []).map((r) => r.item_id).filter(Boolean))] as string[];
  const itemNames = new Map<string, string>();
  if (itemIds.length) {
    const { data: itemRows } = await db()
      .from("fleet_inv_item")
      .select("id, name")
      .eq("organization_id", org)
      .in("id", itemIds);
    for (const row of itemRows ?? []) {
      itemNames.set(String(row.id), String(row.name));
    }
  }

  const items = (data ?? []).map((r) => {
    const fromItem = r.item_id ? itemNames.get(String(r.item_id)) : undefined;
    const itemLabel = fromItem ?? (r.note && String(r.note).trim() ? String(r.note).trim() : "Kit item");
    return {
      id: r.id,
      reportNo: r.report_no,
      issue: r.issue,
      note: r.note,
      status: r.status,
      fleetReply: r.fleet_reply,
      seenAt: r.seen_at,
      fixedAt: r.fixed_at,
      createdAt: r.created_at,
      photoPaths: r.photo_paths,
      itemLabel,
      displayName: itemLabel,
    };
  });

  const nextCursor = items.length === limit ? String(offset + limit) : null;
  return c.json({ items, nextCursor, limit, offset, stub: false, organizationId: org });
}

export async function handleDriverReportPost(c: InvCtx, org: string, idem: string) {
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const existing = await db()
    .from("fleet_inv_driver_report")
    .select("*")
    .eq("organization_id", org)
    .eq("client_key", idem)
    .maybeSingle();
  if (existing.data) {
    return c.json({ stub: false, idempotencyKey: idem, report: existing.data }, 200);
  }

  const hint = (body.vehicleId ?? body.vehicle_id ?? c.req.query("vehicle_id")) as string | undefined;
  // P1.4: a report saved on the phone stays on the car it was saved for (never moved to his
  // car now); a car that wasn't his then still gets the report, and the driver is told the fleet
  // will check it.
  const phone = isPhoneReport(idem, body);
  let heldReason: "VEHICLE_NOT_YOURS_AT_CAPTURE" | null = null;
  let assignment: { vehicleId: string | null };
  if (phone && hint) {
    const vehicle = await orgVehicle(org, String(hint));
    if (!vehicle) return c.json({ error: "Car not found" }, 404);
    const gate = gateNewReport({ vehicleId: String(hint), vehicle, driverIds: await driverIdsFor(c), capturedAt: String(body.capturedAt) });
    if (gate.kind === "hold") heldReason = "VEHICLE_NOT_YOURS_AT_CAPTURE";
    assignment = { vehicleId: String(hint) };
  } else {
    assignment = await resolveDriverVehicleAssignment(driverId(c), {
      organizationId: org,
      hintVehicleId: hint ?? null,
    });
  }
  if (!assignment.vehicleId) {
    return c.json({ error: "No vehicle assigned" }, 409);
  }

  const itemNames = Array.isArray(body.itemNames) ? body.itemNames.map(String) : [];
  const itemLabel = itemNames[0] ?? "Kit item";
  const reportNo = await nextReportNo(org);

  let resolvedItemId: string | null = null;
  let resolvedKitLineId: string | null = null;
  if (itemLabel && itemLabel !== "Kit item") {
    const { data: compliance } = await db()
      .from("fleet_inv_v_kit_compliance")
      .select("kit_line_id, item_id")
      .eq("organization_id", org)
      .eq("vehicle_id", assignment.vehicleId);
    const compItemIds = [...new Set((compliance ?? []).map((r) => r.item_id).filter(Boolean))] as string[];
    const nameById = new Map<string, string>();
    if (compItemIds.length) {
      const { data: itemRows } = await db()
        .from("fleet_inv_item")
        .select("id, name")
        .eq("organization_id", org)
        .in("id", compItemIds);
      for (const row of itemRows ?? []) {
        nameById.set(String(row.id), String(row.name));
      }
    }
    for (const row of compliance ?? []) {
      if (!row.item_id) continue;
      const nm = nameById.get(String(row.item_id));
      if (nm && nm.toLowerCase() === itemLabel.toLowerCase()) {
        resolvedItemId = String(row.item_id);
        resolvedKitLineId = String(row.kit_line_id);
        break;
      }
    }
  }

  const noteText = body.notes != null ? String(body.notes).trim() : "";
  // P1.4: two tries of one item at once → the second finds the first; two reports at once that
  // drew the same number → the later one takes the next number.
  let inserted: Record<string, unknown> | null = null;
  let error: { message: string } | null = null;
  let tryNo = reportNo;
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await db()
      .from("fleet_inv_driver_report")
      .insert({
        organization_id: org,
        report_no: tryNo,
        vehicle_id: assignment.vehicleId,
        kit_line_id: resolvedKitLineId,
        item_id: resolvedItemId,
        issue: mapIssue(body.issueType ?? body.issue ?? itemLabel),
        note: noteText || itemLabel,
        photo_paths: Array.isArray(body.photoUrls) ? body.photoUrls.map(String) : [],
        client_key: idem,
        status: "sent",
        ...(heldReason ? { review_reason: heldReason } : {}),
      })
      .select("*")
      .single();
    if (!res.error) {
      inserted = res.data as Record<string, unknown>;
      error = null;
      break;
    }
    error = res.error;
    if (!isUniqueRace(res.error)) break;
    const again = await db()
      .from("fleet_inv_driver_report")
      .select("*")
      .eq("organization_id", org)
      .eq("client_key", idem)
      .maybeSingle();
    if (again.data) {
      return c.json({ stub: false, idempotencyKey: idem, report: again.data }, 200);
    }
    tryNo = await nextReportNo(org);
  }

  if (error || !inserted) return c.json({ error: error?.message ?? "Couldn't save the report" }, 500);

  if (heldReason) {
    return c.json(acceptedForReviewBody({ reviewId: String(inserted.id), reason: heldReason, data: { report: inserted } }), 202);
  }

  return c.json({
    stub: false,
    idempotencyKey: idem,
    report: {
      ...inserted,
      itemLabel,
      displayName: itemLabel,
    },
  }, 202);
}

export async function handleDriverKitCheckPost(c: InvCtx, org: string, idem: string) {
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const vehicleId = String(body.vehicleId ?? body.vehicle_id ?? "");
  if (!vehicleId) {
    return c.json({ error: "vehicleId required" }, 400);
  }

  // P1.2: a check from the phone (captured time + item key) is a real saved record.
  const clientKey = kitCheckClientKey(idem);
  const userId = driverId(c);
  if (clientKey && userId && (body.checkedAt != null || body.capturedAt != null || body.allPresent === true)) {
    const parsed = readKitCheckBody(body, new Date().toISOString());
    if ("error" in parsed) return c.json({ error: parsed.error }, 400);
    const { getServiceClient } = await import("./service_client.ts");
    const svc = getServiceClient();
    const reviews = supabaseWorkReviewStore(svc);
    const driverIds = await expandDriverIdVariants(userId);
    const out = await saveKitCheck({
      organizationId: org,
      userId,
      clientKey,
      driverIds: driverIds.length ? driverIds : [userId],
      loadVehicle: async (id) => {
        const v = await kv.get(`vehicle:${id}`);
        return v && typeof v === "object" && recordBelongsToOrg(v as Record<string, unknown>, org)
          ? (v as Record<string, unknown>)
          : null;
      },
      put: async (input) => {
        const { data, error } = await svc.rpc("driver_kit_check_put", {
          p_organization_id: org,
          p_vehicle_id: input.vehicleId,
          p_driver_id: input.driverId,
          p_user_id: userId,
          p_client_key: input.clientKey,
          p_handover_id: input.handoverId,
          p_checked_at: input.checkedAt,
          p_all_present: input.allPresent,
          p_missing_item_ids: input.missingItemIds,
          p_note: input.note,
        });
        if (error) throw new Error(error.message || "kit check failed");
        return data as KitPutResult;
      },
      hold: async (input) => {
        const row = await reviews.hold({
          organizationId: org,
          userId,
          driverId: input.driverId,
          clientItemId: clientKey,
          workType: "kit_check",
          vehicleId: input.vehicleId,
          capturedAt: input.capturedAt,
          reason: input.reason,
          destination: "driver_work_review",
          payload: input.payload,
        });
        return { id: row.id };
      },
    }, parsed);
    return c.json(out.body, out.status);
  }

  const { error } = await db()
    .from("fleet_inv_vehicle_kit")
    .update({ last_inspected_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("organization_id", org)
    .eq("vehicle_id", vehicleId);

  if (error) return c.json({ error: error.message }, 500);

  return c.json({
    stub: false,
    idempotencyKey: idem,
    organizationId: org,
    vehicleId,
    payload: body,
  });
}

const DRIVER_UPDATE_KINDS = new Set([
  "found_it",
  "got_replacement",
  "still_missing",
  "replacement_en_route",
  "hub_collection_ready",
  "urgent_safety_item",
]);

/**
 * P1.4: an update saved on the phone. Saved once per key (one transaction with the report patch);
 * a closed report or a car that wasn't his then is held for Fleet, the report left as it is.
 */
async function phoneReportUpdate(c: InvCtx, org: string, pathReportId: string, key: string, kind: string, body: Record<string, unknown>) {
  const note = body.note != null ? String(body.note) : null;
  const photoPaths = Array.isArray(body.photoPaths ?? body.photo_paths)
    ? ((body.photoPaths ?? body.photo_paths) as unknown[]).map(String).filter(Boolean)
    : [];
  if (kind === "got_replacement" && photoPaths.length === 0) {
    return c.json({ error: "Photo required for replacement updates" }, 400);
  }
  let { data: report, error: loadErr } = await db()
    .from("fleet_inv_driver_report")
    .select("*")
    .eq("organization_id", org)
    .eq("id", pathReportId)
    .maybeSingle();
  if (!loadErr && !report) {
    // A report saved on the same phone: the update names it by that report's key.
    ({ data: report, error: loadErr } = await db()
      .from("fleet_inv_driver_report")
      .select("*")
      .eq("organization_id", org)
      .eq("client_key", pathReportId)
      .maybeSingle());
  }
  if (loadErr) return c.json({ error: loadErr.message }, 500);
  if (!report) return c.json({ error: "Not found" }, 404);
  const reportId = String(report.id);

  // The same item again (lost reply): the first answer, nothing changed twice.
  const { data: done } = await db()
    .from("fleet_inv_driver_report_update")
    .select("*")
    .eq("organization_id", org)
    .eq("report_id", reportId)
    .eq("client_key", key)
    .maybeSingle();
  if (done) return c.json({ stub: false, idempotencyKey: key, replay: true, update: done, report }, 200);

  const vehicle = report.vehicle_id ? await orgVehicle(org, String(report.vehicle_id)) : null;
  const gate = gateReportUpdate({
    reportStatus: String(report.status ?? ""),
    vehicle,
    driverIds: await driverIdsFor(c),
    capturedAt: String(body.capturedAt),
  });
  if (gate.kind === "hold") {
    const row = await supabaseWorkReviewStore(db()).hold({
      organizationId: org,
      userId: String(driverId(c)),
      driverId: String(driverId(c)),
      clientItemId: key,
      workType: "report_update",
      vehicleId: report.vehicle_id ? String(report.vehicle_id) : null,
      capturedAt: String(body.capturedAt),
      reason: gate.reason,
      destination: "driver_work_review",
      payload: { reportId, reportNo: report.report_no, kind, note, photoPaths, capturedAt: body.capturedAt },
    });
    return c.json(acceptedForReviewBody({ reviewId: row.id, reason: gate.reason }), 202);
  }

  const { data: put, error: putErr } = await db().rpc("driver_report_update_put", {
    p_organization_id: org,
    p_report_id: reportId,
    p_client_key: key,
    p_kind: kind,
    p_note: note,
    p_photo_paths: photoPaths,
  });
  if (putErr) return c.json({ error: putErr.message }, 500);
  const res = (put ?? {}) as { update?: unknown; report?: unknown; replay?: boolean };
  return c.json({ stub: false, idempotencyKey: key, replay: res.replay === true, update: res.update, report: res.report }, 202);
}

export async function handleDriverReportUpdatePost(
  c: InvCtx,
  org: string,
  reportId: string,
  idem: string,
) {
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const kind = String(body.kind ?? "");
  if (!DRIVER_UPDATE_KINDS.has(kind)) {
    return c.json({ error: "Invalid update kind" }, 400);
  }

  const byRoleRaw = String(body.by_role ?? body.byRole ?? "").toLowerCase();
  const isFleetUpdate = byRoleRaw === "fleet" || body.fleet === true;

  if (!isFleetUpdate && isPhoneReport(idem, body)) {
    return await phoneReportUpdate(c, org, reportId, idem, kind, body);
  }

  let report: Record<string, unknown> | null = null;
  if (isFleetUpdate) {
    const { data, error: loadErr } = await db()
      .from("fleet_inv_driver_report")
      .select("*")
      .eq("organization_id", org)
      .eq("id", reportId)
      .maybeSingle();
    if (loadErr) return c.json({ error: loadErr.message }, 500);
    if (!data) return c.json({ error: "Not found" }, 404);
    report = data as Record<string, unknown>;
  } else {
    const assignment = await resolveDriverVehicleAssignment(driverId(c), {
      organizationId: org,
      hintVehicleId: (body.vehicleId ?? body.vehicle_id) as string | null ?? null,
    });
    if (!assignment.vehicleId) {
      return c.json({ error: "No vehicle assigned" }, 409);
    }

    const { data, error: loadErr } = await db()
      .from("fleet_inv_driver_report")
      .select("*")
      .eq("organization_id", org)
      .eq("id", reportId)
      .eq("vehicle_id", assignment.vehicleId)
      .maybeSingle();
    if (loadErr) return c.json({ error: loadErr.message }, 500);
    if (!data) return c.json({ error: "Not found" }, 404);
    report = data as Record<string, unknown>;
  }

  const note = body.note != null ? String(body.note) : null;
  const photoPaths = Array.isArray(body.photoPaths ?? body.photo_paths)
    ? (body.photoPaths ?? body.photo_paths).map(String).filter(Boolean)
    : [];

  if (!isFleetUpdate && kind === "got_replacement" && photoPaths.length === 0) {
    return c.json({ error: "Photo required for replacement updates" }, 400);
  }

  const byRole = isFleetUpdate ? "fleet" : "driver";

  const { data: updateRow, error: insErr } = await db()
    .from("fleet_inv_driver_report_update")
    .insert({
      organization_id: org,
      report_id: reportId,
      by_role: byRole,
      kind,
      note,
      photo_paths: photoPaths,
    })
    .select("*")
    .single();
  if (insErr) return c.json({ error: insErr.message }, 500);

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {};
  if (note) patch.note = note;
  if (photoPaths.length) patch.photo_paths = photoPaths;
  if (kind === "found_it" || kind === "got_replacement") {
    patch.status = "fixed";
    patch.fixed_at = now;
  }

  const { data: updatedReport, error: updErr } = await db()
    .from("fleet_inv_driver_report")
    .update(patch)
    .eq("organization_id", org)
    .eq("id", reportId)
    .select("*")
    .maybeSingle();
  if (updErr) return c.json({ error: updErr.message }, 500);

  return c.json({
    stub: false,
    idempotencyKey: idem,
    update: updateRow,
    report: updatedReport,
  }, 202);
}
