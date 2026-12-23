import type { JaaBadge, JaaCheckResult, JaaOverview, JaaSite, JaaState, JaaStatus, SkipReason } from "./jaaApi";

export const BADGE_WORD: Record<JaaBadge, string> = { yours: "Looks like yours", maybe: "Maybe yours", new: "New", shared: "Shared address", gone: "No longer listed" };
export const STATUS_WORD: Record<JaaStatus, string> = { todo: "To answer", have: "Already have", added: "Added", skipped: "Skipped" };
export const STATE_WORD: Record<JaaState, string> = { filling: "Filling the gap", real: "Real price used", old: "Old", check: "Check", unused: "Not used", not_linked: "Not linked" };
export const SKIP_WORD: Record<SkipReason, string> = { duplicate_listing: "Same station listed twice", closed: "Closed down", not_a_station: "Not a gas station", other: "Other" };

/** Fuel buttons on Prices. The words and colours of the four grades come from the Fuel kit. */
export const FUELS: { id: string; label: string; short: string; colour: string }[] = [
  { id: "e10_87", label: "Gasolene 87", short: "87", colour: "#10b981" },
  { id: "e10_90", label: "Gasolene 90", short: "90", colour: "#e11d48" },
  { id: "diesel", label: "Auto diesel", short: "Diesel", colour: "#d97706" },
  { id: "ulsd", label: "ULSD", short: "ULSD", colour: "#2563eb" },
  { id: "octane_93", label: "Octane 93", short: "93", colour: "#7c3aed" },
];
/** A grade id, or JAA's own word for a fuel Roam has no grade for ("OCTANE 93"). */
export const fuelOf = (g: string | null, label?: string) =>
  FUELS.find((f) => f.id === g) ?? (/^octane\s*93$/i.test(label ?? g ?? "") ? FUELS[4] : { id: g ?? label ?? "", label: label ?? g ?? "", short: label ?? g ?? "", colour: "#64748b" });

const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Jamaica", weekday: "short", day: "numeric", month: "short" });
const YEAR = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Jamaica", weekday: "short", day: "numeric", month: "short", year: "numeric" });
const dateOf = (iso: string) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso);
/** "Fri 18 Dec" in Jamaica time. */
export function day(iso: string | null | undefined): string {
  const d = iso ? dateOf(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? DAY.format(d).replace(",", "") : "—";
}
/** "18 Dec" */
export const shortDay = (iso: string | null | undefined) => day(iso).replace(/^\w+ /, "");
export const clock = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: "America/Jamaica", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
export const money = (n: number | null | undefined) => (n == null ? "—" : `J$${Number(n).toLocaleString("en-JM", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-JM")} ${n === 1 ? one : many}`;

export function when(iso: string, now = new Date()): string {
  return `${day(iso) === day(now.toISOString()) ? "today" : day(iso)} ${clock(iso)}`;
}

/** The line under the figures. Amber when the last check failed (the last good upload is still shown). */
export function statusLine(o: JaaOverview, now = new Date()): { text: string; warn: boolean } {
  if (!o.batch) return { text: o.last_run?.outcome === "failed" ? `Couldn't read JAA ${when(o.last_run.at, now)}. ${o.last_run.message ?? ""}`.trim() : "JAA hasn't been read yet.", warn: o.last_run?.outcome === "failed" };
  const up = day(o.batch.uploaded_at ?? o.batch.read_at);
  if (o.last_run?.outcome === "failed") return { text: `Couldn't read JAA ${when(o.last_run.at, now)}. Showing the upload of ${up}.`, warn: true };
  const parts = [`JAA uploaded ${up}`, `Newest price ${day(o.batch.newest_price_date)}`];
  if (o.last_good_at) parts.push(`Checked ${when(o.last_good_at, now)}`);
  return { text: parts.join(" · "), warn: false };
}

export function checkLine(r: JaaCheckResult, o?: JaaOverview): string {
  if (r.outcome === "new_upload") return `New upload: ${plural(r.newSites ?? 0, "new station")}, ${plural(r.prices ?? 0, "price")}.`;
  if (r.outcome === "nothing_new") return o?.batch ? `Nothing new since ${day(o.batch.uploaded_at ?? o.batch.read_at)}.` : "Nothing new.";
  return r.message ?? "Couldn't check JAA. Nothing was changed.";
}

const SMALL = new Set(["and", "of", "the", "at"]);
/** JAA writes in capitals: "77 OLD HARBOUR ROAD, ST. CATHERINE" → "77 Old Harbour Road, St. Catherine". */
export function tidyWords(text: string | null | undefined): string {
  return (text ?? "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .map((w, i) => (i > 0 && SMALL.has(w) ? w : w.replace(/^([^a-z0-9]*)([a-z])/, (_m, a: string, b: string) => a + b.toUpperCase()).replace(/([-/])([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase())))
    .join(" ")
    .replace(/\b(\d+)([a-z])\b/g, (_m, n: string, l: string) => n + l.toUpperCase());
}

/** Brand plus street or area. JAA's own name is often the owner's company, so it is never used. */
export function suggestedName(s: Pick<JaaSite, "brand" | "street" | "address">): string {
  const area = s.street ?? (s.address ?? "").split(",").map((p) => p.trim()).find((p) => p && !/\d/.test(p)) ?? "";
  return [s.brand?.name, tidyWords(area)].filter(Boolean).join(" ");
}

export const addReason = (s: Pick<JaaSite, "uploaded_at">) => {
  const d = s.uploaded_at ? dateOf(s.uploaded_at) : null;
  return `From the JAA list${d ? `, upload of ${YEAR.format(d).replace(",", "").replace(/^\w+ /, "")}` : ""}`;
};
