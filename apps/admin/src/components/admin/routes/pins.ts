import { useSyncExternalStore } from "react";
import { road, RoadError, words, type Town } from "./roadApi";
import type { Hours } from "./roadFormat";
import { writeHours } from "./roadFormat";

/** Stands pinned on the street. Each one is kept on this phone, photos too, until Dominion has it. */
export type Goes = { id: string; town: string | null; name: string; route: string | null; type: string; fare: string; back: boolean; /** What the file or the route says, to agree with. */ usual?: number | null };
export type Near = { id: string; name: string; how: string | null; park: string | null; photo: string | null; metres: number };
/** The whole place where taxis and buses park. Its stands leave from its town. */
export type Centre = { key: string; name: string; town: Town; lat: number; lng: number };
export type KitStand = { id: string; name: string; lat: number; lng: number; goes: string[] };
export type Pin = {
  /** The name was typed by a person: it stays. */ named?: boolean;
  /** The transport centre it is in. None: on the roadside. */ centre?: Centre | null;
  key: string; country: string; made: number; town: Town | null; at: { lat: number; lng: number } | null; accuracy: number | null; name: string; how: string; hours: Hours; photos: string[]; goes: Goes[];
  /** Said to be another stand than these. */ different: string[]; into?: string; state: "draft" | "waiting" | "asked" | "refused" | "sent"; near?: Near[]; why?: string; /** Once sent. */ stand?: string;
  /** Sent, but no answer came: it may be saved. */ tried?: boolean; /** Changed after that. */ edited?: boolean; /** Their own stand, saved already: put it right. */ mend?: boolean;
};
export type Kit = { towns: Town[]; names: [string, string][]; routes: [string, string, string, string | null, string | null, number | null][]; loose: [string, string, string | null, string | null, number | null][]; centres?: (Centre & { id: string; stands: KitStand[] })[]; roadside?: KitStand[] };

const DAY = 86_400_000;
let base: Promise<IDBDatabase> | null = null;
const box = () => base ??= new Promise<IDBDatabase>((ok, no) => {
  const ask = indexedDB.open("dominion-stands", 1);
  ask.onupgradeneeded = () => { ask.result.createObjectStore("pins", { keyPath: "key" }); ask.result.createObjectStore("kit"); };
  ask.onsuccess = () => ok(ask.result);
  ask.onerror = () => { base = null; no(ask.error); };
});
async function use<T>(store: "pins" | "kit", how: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await box();
  return new Promise((ok, no) => { const t = db.transaction(store, how), ask = work(t.objectStore(store)); t.oncomplete = () => ok(ask.result); t.onerror = t.onabort = () => no(t.error); });
}
export const keptKit = (country: string) => use<Kit | undefined>("kit", "readonly", (s) => s.get(country)).catch(() => undefined);
export const keepKit = (country: string, kit: Kit) => use("kit", "readwrite", (s) => s.put(kit, country)).catch(() => undefined);

/** A centre pinned with no signal, until Dominion has it. */
export type NewCentre = Centre & { country: string; why?: string };
type Here = { pins: Pin[] | null; centres: NewCentre[]; sending: string | null; /** This phone can't keep them. */ full: boolean; /** Why nothing gets through, when it isn't the signal. */ stuck: string; last: string };
const CENTRES = "dominion_new_centres";
const keptCentres = (): NewCentre[] => { try { const kept = JSON.parse(localStorage.getItem(CENTRES) || "[]"); return Array.isArray(kept) ? kept : []; } catch { return []; } };
let here: Here = { pins: null, centres: keptCentres(), sending: null, full: false, stuck: "", last: "" };
const heard = new Set<() => void>();
const tell = (next: Partial<Here>) => { here = { ...here, ...next }; heard.forEach((h) => h()); };
export const usePins = () => useSyncExternalStore((h) => { heard.add(h); return () => { heard.delete(h); }; }, () => here);

export async function loadPins() {
  if (here.pins) return;
  let pins: Pin[] = [];
  try {
    pins = await use<Pin[]>("pins", "readonly", (s) => s.getAll());
    for (const old of pins.filter((p) => p.state === "sent" && Date.now() - p.made > DAY)) await use("pins", "readwrite", (s) => s.delete(old.key));
  } catch { tell({ full: true }); }
  if (!here.pins) tell({ pins: pins.filter((p) => p.state !== "sent" || Date.now() - p.made <= DAY).sort((a, b) => b.made - a.made) });
}
export function savePin(pin: Pin) {
  const pins = here.pins || [];
  tell({ pins: pins.some((p) => p.key === pin.key) ? pins.map((p) => (p.key === pin.key ? pin : p)) : [pin, ...pins] });
  void use("pins", "readwrite", (s) => s.put(pin)).then(() => { if (here.full) tell({ full: false }); }, () => tell({ full: true }));
}
function setCentres(centres: NewCentre[]) { tell({ centres }); try { localStorage.setItem(CENTRES, JSON.stringify(centres)); } catch { tell({ full: true }); } }
export const keepCentre = (centre: NewCentre) => setCentres([...here.centres.filter((c) => c.key !== centre.key), centre]);
export const dropCentre = (key: string) => setCentres(here.centres.filter((c) => c.key !== key));
/** Changed in Dominion, or known there by another key: the stands still on this phone follow. */
export function followCentre(key: string, centre: Centre) { for (const p of here.pins || []) if (p.centre?.key === key && p.state !== "sent") savePin({ ...p, centre, town: centre.town, goes: p.goes.filter((g) => g.town !== centre.town.id) }); }
export const centreBody = (c: Centre) => ({ key: c.key, name: c.name.trim(), town: c.town.id, lat: c.lat, lng: c.lng });

export function dropPin(key: string) {
  tell({ pins: (here.pins || []).filter((p) => p.key !== key) });
  void use("pins", "readwrite", (s) => s.delete(key)).catch(() => undefined);
}

/** Deleted by a person: only said once it is really off the phone. */
export async function deletePin(key: string) { await use("pins", "readwrite", (s) => s.delete(key)).catch(() => undefined); tell({ pins: (here.pins || []).filter((p) => p.key !== key) }); }

const TOWN = "dominion_stand_town";
export const lastTown = (country: string): Town | null => { try { return JSON.parse(localStorage.getItem(`${TOWN}_${country}`) || "null"); } catch { return null; } };
export function newPin(country: string, centre: Centre | null): Pin {
  const town = centre?.town ?? lastTown(country);
  void navigator.storage?.persist?.().catch(() => false);
  return { key: crypto.randomUUID(), country, made: Date.now(), centre, town, at: null, accuracy: null, name: "", how: "", hours: { mode: "unknown", from: "05:00", to: "22:00", days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] }, photos: [], goes: [], different: [], state: "draft" };
}
export function remember(country: string, town: Town | null) {
  try { localStorage.setItem(`${TOWN}_${country}`, JSON.stringify(town)); } catch { /* private window */ }
}

type Sent = { id: string; already?: boolean; routes?: number; ready?: number; loose?: number };
export const sentWords = (got: Sent) => (got.already ? "Already saved" : `Saved. ${[got.routes ? `${got.routes} ${got.routes === 1 ? "route" : "routes"}${got.ready ? `, ${got.ready} ready` : ""}` : "", got.loose ? `${got.loose} not on the town list` : ""].filter(Boolean).join(" · ") || "On the map"}`);
const bodyOf = (p: Pin) => ({
  key: p.key, country: p.country, town: p.town?.id, name: p.name.trim(), lat: p.at?.lat, lng: p.at?.lng, accuracy: p.accuracy, how: p.how, centre: p.centre ? centreBody(p.centre) : undefined, opening: writeHours(p.hours), photo: p.photos[0], photo2: p.photos[1], different: p.different, into: p.into, mend: p.mend,
  goes: p.goes.map((g) => ({ town: g.town, name: g.name, route: g.route, type: g.type, fare: g.fare || null, back: g.back })),
});
/** Sends what waits, one at a time. No signal or a busy server: it waits, and is tried again. */
export async function sendPins(fresh: () => Promise<void>) {
  if (here.sending || !here.pins) return;
  // One the server can't take now doesn't hold up the others.
  const later = new Set<string>();
  try {
    for (const centre of here.centres.filter((c) => !c.why)) {
      tell({ sending: centre.key });
      try {
        const got = await road<{ key: string }>("/centres", "POST", { country: centre.country, ...centreBody(centre) });
        await fresh();
        if (got.key !== centre.key) followCentre(centre.key, { ...centre, key: got.key });
        dropCentre(centre.key);
      } catch (err) {
        if (!(err instanceof RoadError) || err.status === 0) { tell({ stuck: "" }); return; }
        if (err.status === 401) { tell({ stuck: "Sign in again to send them" }); return; }
        if ([400, 404, 409, 422].includes(err.status)) keepCentre({ ...centre, why: words(err) }); else { tell({ stuck: words(err) }); return; }
      }
    }
    for (;;) {
      const pin = [...(here.pins || [])].reverse().find((p) => p.state === "waiting" && !later.has(p.key));
      if (!pin) break;
      tell({ sending: pin.key });
      try {
        const got = await road<Sent>("/stands/pin", "POST", bodyOf(pin));
        if (got.already && pin.edited) {
          // It was saved the first time. What changed since goes to that stand.
          dropPin(pin.key);
          savePin({ ...pin, key: crypto.randomUUID(), into: got.id, mend: !pin.into, tried: false, edited: false });
          continue;
        }
        savePin({ ...pin, state: "sent", stand: got.id, made: Date.now(), photos: [], near: undefined, why: undefined });
        tell({ last: `${pin.name.trim()}: ${sentWords(got)}`, stuck: "" });
        void fresh();
      } catch (err) {
        if (!(err instanceof RoadError) || err.status === 0) { savePin({ ...pin, tried: true }); tell({ stuck: "" }); break; }
        const near = err.body.near as Near[] | undefined;
        if (near?.length) savePin({ ...pin, state: "asked", near, into: undefined, mend: undefined });
        else if ([400, 404, 409, 413, 422].includes(err.status)) savePin({ ...pin, state: "refused", why: words(err), into: undefined, mend: undefined });
        else if (err.status === 401) { tell({ stuck: "Sign in again to send them" }); break; }
        else { savePin({ ...pin, tried: true }); later.add(pin.key); tell({ stuck: words(err) }); }
      }
    }
  } finally { tell({ sending: null }); }
}
export const saidIt = () => tell({ last: "" });
