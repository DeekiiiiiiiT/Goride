/** Platforms (sister cars): what the server sends, and the small rules every Platforms screen shares. */
import { API_ENDPOINTS } from "../../../services/apiConfig";
import { publicAnonKey } from "../../../utils/supabase/info";
import { supabase } from "../../../utils/supabase/client";
import { driveName, engineText } from "../parts-database/find/findShared";
import { placeWords } from "../parts-database/find/sectionShared";

export type Model = { make: string; model: string };
export type Years = { yearFrom: number | null; yearTo: number | null };
/** One body: a frame code that one or more models share. */
export type BodyRow = Years & { id: string; code: string; maker: string; models: Model[]; cars: number };
export type Group = Years & {
  id: string;
  kind: "family" | "platform";
  name: string | null;
  sisters: boolean;
  models: Model[];
  bodies: BodyRow[];
  cars: number;
  parts: number;
  shared: number;
};
export type GroupCar = Years & { id: string; make: string; model: string; chassis: string | null; trim: string | null; engine: string | null; litres: number | null; fuel: string | null; engineType: string | null; drive: string | null; parts: number };
export type GroupBody = { id: string; code: string; maker: string; source: string | null; cars: GroupCar[] };
export type SharedPart = {
  id: string;
  scope: "component" | "system";
  position: string | null;
  side: string | null;
  partTypeId: string;
  partType: string;
  hereId: string;
  hereCode: string;
  hereMaker: string;
  hereModels: string[] | null;
  otherId: string;
  otherCode: string;
  otherMaker: string;
  otherModels: string[] | null;
  hereFrom: number | null;
  hereTo: number | null;
  otherFrom: number | null;
  otherTo: number | null;
  source: string | null;
  note: string | null;
  status: "confirmed" | "needs_checking" | "needs_source";
};
export type GroupDetail = { id: string; asked: string; kind: "family" | "platform"; name: string | null; source: string | null; parts: number; bodies: GroupBody[]; shared: SharedPart[] };
/** A body anyone can pick, with the family it is in now. */
export type PickBody = BodyRow & { groupId: string; familyId: string | null; familyName: string | null };
export type SharedPartDraft = {
  hereId: string; otherId: string; partTypeId: string; scope: "component" | "system"; position: string; side: string;
  hereFrom: string; hereTo: string; otherFrom: string; otherTo: string; source: string; note: string;
};
export type FamilySave = { familyId?: string; label?: string; platformIds?: string[]; evidenceUrl?: string; reason?: string; action?: "add" | "remove" | "rename"; dryRun?: boolean; move?: boolean };
export type FamilyAnswer = { familyId: string | null; ended: boolean; blocked?: string | null; leaves: Array<{ id: string; label: string; bodies: string[]; ends: boolean }>; bodyIds?: string[] };

/** The group is not there any more (someone ended the family, or the link is old). */
export class GoneError extends Error {}

const AUTO = `${API_ENDPOINTS.admin}/make-server-37f42386/admin/auto-match/platforms`;
async function call<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const token = (await supabase.auth.getSession()).data.session?.access_token ?? "";
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, apikey: publicAnonKey };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error("No connection. Nothing was saved. Try again.");
  }
  const answer = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  if (res.ok) return answer as T;
  if (res.status === 403) throw new Error("Only the owner can do this.");
  const text = answer.error || "That didn't work. Try again.";
  throw res.status === 404 ? new GoneError(text) : new Error(text);
}

export async function fetchGroups(): Promise<Group[]> {
  const answer = await call<{ groups?: Group[] }>(AUTO);
  if (!Array.isArray(answer.groups)) throw new Error("That didn't load. Try again.");
  return answer.groups;
}
export const fetchGroup = (id: string) => call<GroupDetail>(`${AUTO}/${encodeURIComponent(id)}`);
export const saveFamily = (input: FamilySave) => call<FamilyAnswer>(`${API_ENDPOINTS.admin}/make-server-37f42386/admin/catalog/body-families`, "POST", input);
export const saveSharedPart = (groupId: string, draft: SharedPartDraft, linkId?: string) =>
  call<{ id: string }>(`${AUTO}/${groupId}/links${linkId ? `/${linkId}` : ""}`, linkId ? "PATCH" : "POST", draft);
export const removeSharedPart = (groupId: string, linkId: string) => call<{ ok: boolean }>(`${AUTO}/${groupId}/links/${linkId}`, "DELETE");

/* ---------- words ---------- */
const unique = (list: string[]) => [...new Set(list)];
export const modelNames = (models: Model[]) => unique(models.map((m) => m.model));
export const makersOf = (models: Model[]) => unique(models.map((m) => m.make));
export const groupName = (g: { name: string | null; models: Model[]; bodies?: Array<{ code: string; maker: string }> }) =>
  g.name || modelNames(g.models).join(", ") || g.bodies?.map((b) => `${b.maker} ${b.code}`).join(", ") || "Platform";
/** "2016 on", "2014–2021", "2010", or nothing when no year is known. */
export function yearWords(from: number | null | undefined, to: number | null | undefined): string {
  if (from == null && to == null) return "";
  if (from == null) return `Up to ${to}`;
  if (to == null) return `${from} on`;
  return from === to ? String(from) : `${from}–${to}`;
}
export const count = (n: number, one: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : `${one}s`}`;
export const lineOf = (parts: Array<string | null | undefined | false>) => parts.filter(Boolean).join(" · ");
export const isWebLink = (text: string) => /^https?:\/\/[^\s/]+\.\S+$/i.test(text.trim());
export const siteName = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return "Source"; } };
export const partPlace = (p: Pick<SharedPart, "position" | "side">) => placeWords(p.position, p.side) || "Anywhere on the car";
export const STATUS_WORDS: Record<SharedPart["status"], string> = { confirmed: "Confirmed", needs_checking: "Needs checking", needs_source: "Needs a source" };

/* ---------- lists ---------- */
const flat = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const wordsOf = (g: { name?: string | null; models: Model[]; bodies: Array<{ code: string; maker: string }> }) =>
  flat([g.name ?? "", ...g.models.flatMap((m) => [m.make, m.model]), ...g.bodies.flatMap((b) => [b.maker, b.code])].join(" "));
/** Every word typed must be somewhere in the name, a model, a maker or a frame code. */
/** The words of each group, worked out once: the list can be long and a person types fast. */
const known = new WeakMap<object, string>();
export function matches(g: Parameters<typeof wordsOf>[0], q: string): boolean {
  const need = flat(q).split(/\s+/).filter(Boolean);
  if (!need.length) return true;
  let have = known.get(g);
  if (have === undefined) known.set(g, (have = wordsOf(g)));
  return need.every((w) => have.includes(w));
}
export const inMakers = (g: { models: Model[] }, makers: string[]) => !makers.length || g.models.some((m) => makers.includes(m.make));
export function makerCounts(groups: Group[]): Array<{ make: string; groups: number }> {
  const n = new Map<string, number>();
  for (const g of groups) for (const make of makersOf(g.models)) n.set(make, (n.get(make) ?? 0) + 1);
  return [...n].map(([make, groups]) => ({ make, groups })).sort((a, b) => a.make.localeCompare(b.make));
}
/** Maker, then model: how a person looks for one car. */
export const byMakerThenModel = <T extends { models: Model[]; id: string }>(list: T[]) =>
  [...list].sort((a, b) => (a.models[0]?.make ?? "").localeCompare(b.models[0]?.make ?? "") || (a.models[0]?.model ?? "").localeCompare(b.models[0]?.model ?? "") || a.id.localeCompare(b.id));
/** Every body with a car, for picking. The family record itself is never one of them. */
export function pickBodies(groups: Group[]): PickBody[] {
  return byMakerThenModel(groups.flatMap((g) => g.bodies.filter((b) => b.id !== g.id || g.kind === "platform").map((b) => ({
    ...b,
    models: b.models.length ? b.models : [{ make: b.maker, model: b.code }],
    groupId: g.id,
    familyId: g.kind === "family" ? g.id : null,
    familyName: g.kind === "family" ? groupName(g) : null,
  }))));
}
/** "Wagon R / Flair" */
export const suggestedName = (bodies: Array<{ models: Model[] }>) => modelNames(bodies.flatMap((b) => b.models)).join(" / ").slice(0, 80);
/** "2016–2020 · 1.0 L petrol · 2WD · Custom G": what tells one version from the next. */
export const carWords = (c: GroupCar, bodyCode: string) => ({
  years: yearWords(c.yearFrom, c.yearTo),
  engine: engineText({ engine_displacement_l: c.litres, fuel_type: c.fuel, engine_type: c.engineType }) || c.engine || "",
  drive: driveName(c.drive),
  trim: c.trim ?? "",
  chassis: c.chassis && c.chassis !== bodyCode ? c.chassis : "",
});
export const detailModels = (d: GroupDetail): Model[] => {
  const seen = new Map<string, Model & { n: number }>();
  for (const b of d.bodies) for (const c of b.cars) seen.set(`${c.make}|${c.model}`, { make: c.make, model: c.model, n: 0 });
  const perMake = new Map<string, number>();
  for (const m of seen.values()) perMake.set(m.make, (perMake.get(m.make) ?? 0) + 1);
  return [...seen.values()].sort((a, b) => perMake.get(b.make)! - perMake.get(a.make)! || a.make.localeCompare(b.make) || a.model.localeCompare(b.model)).map(({ make, model }) => ({ make, model }));
};
export function yearsOf(cars: Years[]): Years {
  const from = cars.map((c) => c.yearFrom).filter((y): y is number => y != null);
  const to = cars.map((c) => c.yearTo).filter((y): y is number => y != null);
  // A car with a start and no end is still built; one with no years at all says nothing.
  const open = cars.some((c) => c.yearTo == null && c.yearFrom != null);
  return { yearFrom: from.length ? Math.min(...from) : null, yearTo: open || !to.length ? null : Math.max(...to) };
}

/* ---------- the shared part form ---------- */
export const EMPTY_DRAFT: SharedPartDraft = { hereId: "", otherId: "", partTypeId: "", scope: "component", position: "", side: "", hereFrom: "", hereTo: "", otherFrom: "", otherTo: "", source: "", note: "" };
export const draftOf = (p: SharedPart): SharedPartDraft => ({
  hereId: p.hereId, otherId: p.otherId, partTypeId: p.partTypeId, scope: p.scope, position: p.position ?? "", side: p.side ?? "",
  hereFrom: String(p.hereFrom ?? ""), hereTo: String(p.hereTo ?? ""), otherFrom: String(p.otherFrom ?? ""), otherTo: String(p.otherTo ?? ""),
  source: p.source ?? "", note: p.note ?? "",
});
export type YearCheck = { here?: string; there?: string; good?: string };
/** The same rules as the server, so the answer is there while typing. */
export function checkYears(d: Pick<SharedPartDraft, "hereFrom" | "hereTo" | "otherFrom" | "otherTo">, thisYear = new Date().getFullYear()): YearCheck {
  const read = (v: string) => (v.trim() ? Number(v) : null);
  const ok = (y: number | null) => y == null || (Number.isInteger(y) && y >= 1950 && y <= thisYear + 2);
  const [a, b, c, e] = [read(d.hereFrom), read(d.hereTo), read(d.otherFrom), read(d.otherTo)];
  const side = (from: number | null, to: number | null) => (!ok(from) || !ok(to) ? `Use a year from 1950 to ${thisYear + 2}` : from != null && to != null && from > to ? "Ends before it starts" : undefined);
  const out: YearCheck = { here: side(a, b), there: side(c, e) };
  if (out.here || out.there || [a, b, c, e].every((y) => y == null)) return out;
  // Each car has its own years. They need not meet: an older car and its successor can share a part.
  return { ...out, good: `Here ${yearWords(a, b) || "all years"}, there ${yearWords(c, e) || "all years"}` };
}
/** Already saved, either way round? (The server refuses it too.) */
export const alreadyShared = (list: SharedPart[], d: SharedPartDraft, except?: string) =>
  list.some((p) => p.id !== except && p.partTypeId === d.partTypeId && p.scope === d.scope && (p.position ?? "") === d.position && (p.side ?? "") === d.side
    && ((p.hereId === d.hereId && p.otherId === d.otherId) || (p.hereId === d.otherId && p.otherId === d.hereId)));

/* ---------- the download ---------- */
/** A cell that starts like a formula is written as text, so a spreadsheet never runs it. */
const cell = (v: unknown) => { const t = String(v ?? ""); return `"${(/^[=+\-@\t\r]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`; };
export function sharedPartsCsv(list: SharedPart[]): string {
  const name = (maker: string, models: string[] | null, code: string) => `${maker} ${(models ?? []).join(" / ") || code}`;
  const rows = list.map((p) => [
    p.partType, p.scope === "system" ? "The whole system" : "This part", partPlace(p), name(p.hereMaker, p.hereModels, p.hereCode), p.hereCode, yearWords(p.hereFrom, p.hereTo) || "All years",
    name(p.otherMaker, p.otherModels, p.otherCode), p.otherCode, yearWords(p.otherFrom, p.otherTo) || "All years", STATUS_WORDS[p.status], p.source ?? "", p.note ?? "",
  ]);
  return [["Part", "Covers", "Place", "This car", "Frame code", "Years here", "Other car", "Its frame code", "Years there", "Status", "Source", "Note"], ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}
