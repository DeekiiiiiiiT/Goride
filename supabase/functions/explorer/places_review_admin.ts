/**
 * Dominion → Places and Maps → Review.
 * - GET  /admin/places             Everything waiting for a decision: customers' suggestions, and places the apps found.
 * - POST /admin/places/:id         One decision: approve, reject or merge. A place the apps found has the id "place:<place id>".
 * - GET  /admin/register/coverage  Verified and waiting places by parish and type.
 *
 * Nobody who sent a suggestion is named here: people are only counted.
 */
import type { Hono } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { FuelCan } from "./fuel_guard.ts";
import { readLinks, showNew } from "./place_admin.ts";

type Rec = Record<string, unknown>;
export type ReviewDeps = {
  admin: () => SupabaseClient;
  can: FuelCan;
  /** The one verify gate. Returns what is still missing. */
  verify: (sb: SupabaseClient, id: string, actor: string, reason: string) => Promise<string[]>;
  photoUrl: (path: string) => Promise<string | null>;
  /** Copies a sent photo to where Roam Plug can show it. Gives back its key. */
  sharePhoto: (path: string) => Promise<string | null>;
  notify: (sb: SupabaseClient, userId: string, title: string, body: string, about: { kind: "reports"; link: string }) => Promise<void>;
};

const FOUND = "place:";
const APART = "apart:";
const STANDS = new Set(["taxi_stand", "bus_stop", "bus_terminal"]);

/** The photo and the words sent with a stand become the stand's own, where it has none. */
export async function keepWhatWasSent(sb: SupabaseClient, placeId: string, payload: Rec, sharePhoto: ReviewDeps["sharePhoto"]) {
  const db = sb.schema("places");
  const { data: place, error } = await db.from("place").select("address,attributes,place_type").eq("id", placeId).maybeSingle();
  if (error) throw error;
  if (!place || !STANDS.has(String(place.place_type))) return;
  const change: Rec = {}, attributes = (place.attributes || {}) as Rec;
  if (!String(place.address || "").trim() && typeof payload.note === "string" && payload.note.trim()) change.address = payload.note.trim().slice(0, 160);
  if (!attributes.photo_key && typeof payload.photoPath === "string" && payload.photoPath) {
    const key = await sharePhoto(payload.photoPath);
    if (key) change.attributes = { ...attributes, photo_key: key };
  }
  if (!Object.keys(change).length) return;
  const saved = await db.from("place").update(change).eq("id", placeId);
  if (saved.error) throw saved.error;
}
const PLACE_COLUMNS = "id,name,place_type,brand_id,type_label,match_profile,category_code,group_code,status,pin_state,address,phone,lat,lng,geofence_display,parish_name,town_name";
const isFacility = (kind: string) => kind === "facility_add" || kind === "facility_remove";

/** What the person who sent it is told. */
export function reviewNote(action: string, kind: string): { title: string; body: string } {
  if (isFacility(kind)) {
    return action === "reject"
      ? { title: "Suggestion not used", body: "We checked your suggestion and left the place as it was." }
      : { title: "Suggestion used", body: "Thanks. The place was updated." };
  }
  if (action === "reject") return { title: "Place not added", body: "Your pin was not approved." };
  if (action === "merge") return { title: "Pin matched", body: "Your pin was matched to a place already on the map." };
  return { title: "Place approved", body: "Your pin is now on the map." };
}

/** Count places by parish and type. */
export function coverageByParish(rows: Rec[]) {
  const parishes = new Map<string, { parish: string; verified: number; waiting: number; types: Map<string, { type: string; label: string; verified: number; waiting: number }> }>();
  for (const row of rows) {
    const key = row.status === "verified" ? "verified" : row.status === "pending" ? "waiting" : null;
    if (!key || !row.parish_name) continue;
    const name = String(row.parish_name);
    const parish = parishes.get(name) || { parish: name, verified: 0, waiting: 0, types: new Map() };
    parishes.set(name, parish);
    const slug = String(row.place_type);
    const type = parish.types.get(slug) || { type: slug, label: String(row.type_label || slug), verified: 0, waiting: 0 };
    parish.types.set(slug, type);
    parish[key] += 1;
    type[key] += 1;
  }
  return [...parishes.values()]
    .map((row) => ({ ...row, types: [...row.types.values()].sort((a, b) => b.verified + b.waiting - a.verified - a.waiting || a.label.localeCompare(b.label)) }))
    .sort((a, b) => b.verified - a.verified || b.waiting - a.waiting || a.parish.localeCompare(b.parish));
}

const fail = (err: unknown, fallback: string) => String((err as { message?: string })?.message || fallback);

export function registerPlacesReview(app: Hono, deps: ReviewDeps) {
  app.get("/admin/places", async (c) => {
    const who = await deps.can(c, "fuel.view");
    if (who instanceof Response) return who;
    try {
      const db = deps.admin().schema("places");
      const [asked, found, apart] = await Promise.all([
        db.from("place_change_proposal").select("id,place_id,kind,payload,distinct_users,best_accuracy_m,suggestion,created_at").eq("status", "pending").order("created_at"),
        db.from("place").select("id,name,lat,lng,phone,created_at").eq("status", "learnt").order("created_at"),
        db.rpc("links_apart"),
      ]);
      if (apart.error) throw apart.error;
      if (asked.error) throw asked.error;
      if (found.error) throw found.error;
      const proposals = (asked.data || []) as Rec[];
      const known = new Set(proposals.map((item) => String(item.place_id)));
      const learnt = ((found.data || []) as Rec[]).filter((place) => !known.has(String(place.id)));
      const moved = (apart.data || []) as Rec[];
      const ids = [...new Set([...known, ...learnt.map((place) => String(place.id)), ...moved.map((row) => String(row.child_id))])].filter((id) => id !== "null");
      const rows: Rec[] = [], proof: Rec[] = [], facilities: Rec[] = [];
      for (let at = 0; at < ids.length; at += 150) {
        const part = ids.slice(at, at + 150);
        const [a, b, f] = await Promise.all([
          db.from("place_list_row").select(PLACE_COLUMNS).in("id", part),
          db.from("place_evidence").select("place_id,user_hash,lat,lng,accuracy_m").in("place_id", part).limit(1000),
          db.from("place_facility").select("place_id,facility_type").in("place_id", part),
        ]);
        for (const answer of [a, b, f]) if (answer.error) throw answer.error;
        rows.push(...((a.data || []) as unknown as Rec[]));
        proof.push(...((b.data || []) as Rec[]));
        facilities.push(...((f.data || []) as Rec[]));
      }
      const place = new Map(rows.map((row) => [String(row.id), row]));
      const about = (id: string) => ({
        place: place.get(id) || null,
        spots: proof.filter((row) => row.place_id === id && row.lat != null && row.lng != null).slice(0, 12).map((row) => ({ lat: row.lat, lng: row.lng })),
        facilities: facilities.filter((row) => row.place_id === id).map((row) => String(row.facility_type)),
      });
      const items = await Promise.all(proposals.map(async (item) => {
        const { photoPath, ...payload } = (item.payload || {}) as Rec & { photoPath?: string };
        const photoUrl = photoPath ? await deps.photoUrl(photoPath).catch(() => null) : null;
        return { ...item, payload: { ...payload, photoUrl }, ...about(String(item.place_id)) };
      }));
      const foundItems = learnt.map((row) => {
        const mine = proof.filter((note) => note.place_id === row.id);
        const best = mine.map((note) => Number(note.accuracy_m)).filter((n) => n > 0);
        return {
          id: `${FOUND}${row.id}`, place_id: row.id, kind: "learnt", suggestion: null, created_at: row.created_at,
          distinct_users: new Set(mine.map((note) => note.user_hash)).size, best_accuracy_m: best.length ? Math.min(...best) : null,
          payload: { name: row.name, lat: row.lat, lng: row.lng, phone: row.phone }, ...about(String(row.id)),
        };
      });
      const movedItems = moved.map((row) => ({
        id: `${APART}${row.id}`, place_id: row.child_id, kind: "still_at", suggestion: null, created_at: row.moved_at, distinct_users: 0, best_accuracy_m: null,
        payload: { host_id: row.host_id, host_name: row.host_name, host_type: row.host_type, distance_m: row.distance_m }, ...about(String(row.child_id)),
      }));
      return c.json({ items: [...items, ...foundItems, ...movedItems].sort((a, b) => String((a as Rec).created_at).localeCompare(String((b as Rec).created_at))) });
    } catch (err) {
      return c.json({ error: fail(err, "Could not load review") }, 500);
    }
  });

  app.post("/admin/places/:id", async (c) => {
    const who = await deps.can(c, "stations.verify");
    if (who instanceof Response) return who;
    try {
      const body = (await c.req.json().catch(() => ({}))) as Rec;
      const sb = deps.admin();
      const db = sb.schema("places");
      const id = c.req.param("id");
      const action = String(body.action || "");
      if (!["approve", "reject", "merge"].includes(action)) return c.json({ error: "Choose approve, reject or join" }, 400);
      // A pin moved away from the place it is at: still there, or not.
      if (id.startsWith(APART)) {
        const { data: link, error } = await db.from("place_link").select("child_id,host_id,state").eq("id", id.slice(APART.length)).maybeSingle();
        if (error) throw error;
        if (!link || link.state !== "confirmed" || action === "merge") return c.json({ error: "Someone already decided this one" }, 404);
        const saved = await db.rpc("save_link", { p_child: link.child_id, p_host: action === "approve" ? link.host_id : null, p_actor: who.id, p_reason: String(body.reason || "").trim() || "Not there any more" });
        if (saved.error) throw saved.error;
        return c.json({ ok: true });
      }
      const links = readLinks(body.links);
      let kind = "learnt", placeId = "", payload: Rec = {};
      if (id.startsWith(FOUND)) {
        placeId = id.slice(FOUND.length);
      } else {
        const { data: asked, error } = await db.from("place_change_proposal").select("place_id,kind,payload,status").eq("id", id).maybeSingle();
        if (error) throw error;
        if (!asked || asked.status !== "pending") return c.json({ error: "Someone already decided this one" }, 404);
        kind = String(asked.kind);
        placeId = String(asked.place_id || "");
        payload = (asked.payload || {}) as Rec;
      }
      const { data: before, error: beforeError } = await db.from("place").select("name,pin_state,place_type,status,brand_id").eq("id", placeId).maybeSingle();
      if (beforeError) throw beforeError;
      if (!before) return c.json({ error: "That place is gone" }, 404);
      if (kind === "learnt" && before.status !== "learnt") return c.json({ error: "Someone already decided this one" }, 404);

      if (isFacility(kind)) {
        const slug = String(payload.facility_type || "");
        if (!slug) return c.json({ error: "That facility is missing a type" }, 400);
        if (action === "merge") return c.json({ error: "Only a place can be joined to another place" }, 400);
        const { data: own, error: ownError } = await db.from("facility_type").select("own_type").eq("slug", slug).maybeSingle();
        if (ownError) throw ownError;
        if (action === "approve" && kind === "facility_add" && own?.own_type) {
          // An ATM is a place of its own: staff say which bank.
          if (!Array.isArray(links?.new) || (links.new as Rec[])[0]?.place_type !== own.own_type) return c.json({ error: "Say which one is here" }, 400);
          const saved = await db.rpc("save_links", { p_id: placeId, p_links: links, p_actor: who.id, p_reason: "Sent in from Roam Plug" });
          if (saved.error) throw saved.error;
          await showNew(sb, placeId, links, who.id);
        } else if (action === "approve" && kind === "facility_add") {
          const { data: has, error } = await db.from("place_facility").select("id").eq("place_id", placeId).eq("facility_type", slug).limit(1);
          if (error) throw error;
          if (!has?.length) {
            const added = await db.from("place_facility").insert({ place_id: placeId, facility_type: slug, label: payload.label || null, attributes: payload.attributes || {}, source: "plug_proposal" });
            if (added.error) throw added.error;
          }
        } else if (action === "approve") {
          const remove = db.from("place_facility").delete().eq("place_id", placeId);
          const { error } = await (payload.facility_id ? remove.eq("id", String(payload.facility_id)) : remove.eq("facility_type", slug));
          if (error) throw error;
        }
      } else if (kind === "move") {
        if (action === "merge") return c.json({ error: "Only a new place can be joined to another place" }, 400);
        if (action === "approve") {
          // Staff looked at the new spot on the map: that is the pin check.
          const saved = await db.rpc("save_register_update", { p_id: placeId, p_patch: { lat: payload.lat, lng: payload.lng, pin_state: "confirmed" }, p_facilities: null, p_actor: who.id, p_reason: "Moved to where people stood" });
          if (saved.error) throw saved.error;
        }
      } else if (action === "approve") {
        // Only a new place can be approved here. Any other kind of change is made on the place itself.
        if (!["new", "merge", "learnt"].includes(kind)) return c.json({ error: "Open the place and make this change there" }, 400);
        const name = typeof body.name === "string" ? body.name.trim() : "";
        const type = typeof body.placeType === "string" ? body.placeType : "";
        // Approving is the pin check: staff looked at the pin on the map.
        const change: Rec = {};
        if (name && name !== before.name) change.name = name;
        if (type && type !== before.place_type) change.place_type = type;
        if ("brandId" in body && (body.brandId || null) !== before.brand_id) change.brand_id = body.brandId ? String(body.brandId) : null;
        if (!before.pin_state || before.pin_state === "unchecked") change.pin_state = "confirmed";
        if (Object.keys(change).length) {
          const { error } = await db.from("place").update(change).eq("id", placeId);
          if (error) throw error;
        }
        const undo = async () => {
          if (Object.keys(change).length) await db.from("place").update({ name: before.name, pin_state: before.pin_state, place_type: before.place_type, brand_id: before.brand_id }).eq("id", placeId);
        };
        let missing: string[];
        try {
          await keepWhatWasSent(sb, placeId, payload, deps.sharePhoto);
          if (links) {
            const saved = await db.rpc("save_links", { p_id: placeId, p_links: links, p_actor: who.id, p_reason: "Plug pin approved" });
            if (saved.error) throw saved.error;
          }
          missing = await deps.verify(sb, placeId, who.id, kind === "learnt" ? "Found by the apps, approved" : "Plug pin approved");
        } catch (err) {
          await undo();
          throw err;
        }
        if (missing.length) {
          await undo();
          return c.json({ error: `Not ready to verify. Missing: ${missing.join(", ")}`, missing }, 400);
        }
        await showNew(sb, placeId, links, who.id);
      } else if (action === "reject") {
        // Never touch a place that is already live: only the suggestion is turned down.
        if (before.status === "pending" || before.status === "learnt") {
          const { error } = await db.from("place").update({ status: "rejected" }).eq("id", placeId);
          if (error) throw error;
        }
      } else {
        const into = String(body.intoId || "");
        if (!into || into === placeId) return c.json({ error: "Choose the place it is the same as" }, 400);
        // On the pin first: joining hands the kept stand what it doesn't have.
        await keepWhatWasSent(sb, placeId, payload, deps.sharePhoto);
        // A real merge: what people sent, other names, facilities, price reports and checks move together, or not at all.
        const { error } = await db.rpc("merge_place", { p_keep: into, p_drop: placeId, p_reason: kind === "learnt" ? "Found by the apps, same as a place already here" : "Plug pin matched to a place already on the map", p_actor: who.id });
        if (error) throw error;
      }

      if (!id.startsWith(FOUND)) {
        const { error } = await db.from("place_change_proposal").update({ status: action === "reject" ? "rejected" : "approved", decided_by: who.id, decided_at: new Date().toISOString(), ...(action === "reject" && typeof body.reason === "string" && body.reason.trim() ? { reason: body.reason.trim().slice(0, 200) } : {}) }).eq("id", id);
        if (error) throw error;
      }
      const { error: publishError } = await db.rpc("refresh_public_place", { p_place_id: placeId });
      if (publishError) throw publishError;
      const { error: coverageError } = await db.rpc("refresh_coverage");
      if (coverageError) throw coverageError;
      // The decision is saved by now, so a message that can't be sent never turns it into an error.
      if (kind !== "learnt" && kind !== "move") {
        const note = reviewNote(action, kind);
        try {
          const { data: receipts } = await sb.schema("explorer").from("pin_receipt").select("user_id").eq("place_id", placeId);
          for (const receipt of receipts || []) await deps.notify(sb, String(receipt.user_id), note.title, note.body, { kind: "reports", link: action === "reject" ? "/me/reports" : `/places/${encodeURIComponent(action === "merge" ? String(body.intoId) : placeId)}` });
        } catch (err) {
          console.warn("review notice not sent", fail(err, "unknown"));
        }
      }
      return c.json({ ok: true });
    } catch (err) {
      // The database keeps a store's facts, and the stops buses use, and says so in plain words.
      return c.json({ error: fail(err, "Could not save that decision") }, (err as { code?: string })?.code === "PT409" ? 409 : 500);
    }
  });
}

/** Registered before the register's own "/:id" route, so "coverage" is never read as a place. */
export function registerPlacesCoverage(app: Hono, deps: Pick<ReviewDeps, "admin" | "can">) {
  app.get("/admin/register/coverage", async (c) => {
    const who = await deps.can(c, "fuel.view");
    if (who instanceof Response) return who;
    try {
      const db = deps.admin().schema("places");
      const rows: Rec[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await db.from("place_list_row").select("id,parish_name,place_type,type_label,status").in("status", ["verified", "pending"]).order("id").range(from, from + 999);
        if (error) throw error;
        rows.push(...((data || []) as Rec[]));
        if ((data || []).length < 1000) break;
      }
      return c.json({ parishes: coverageByParish(rows) });
    } catch (err) {
      return c.json({ error: fail(err, "Could not load coverage") }, 500);
    }
  });
}
