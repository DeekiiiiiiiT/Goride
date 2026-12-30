/** When each service on a car is due. Roam's list gives how often (km, months or both); what the person logged gives the start. */
export type Rule = { code: string; name: string; km: number | null; months: number | null; /** Everyone's, not from this car's own manual. */ general?: boolean };
export type Done = { jobs: string[]; on: string; km: number | null; /** Logged with no odometer: the last reading we had by that day. */ about?: number | null };
export type Due = Rule & { lastOn: string | null; lastKm: number | null; dueOn: string | null; dueKm: number | null; leftKm: number | null; leftDays: number | null; state: "late" | "soon" | "ok" };

const DAY = 86_400_000;
/** About what a car here does in a day: only to put a distance and a date in one order, never shown. */
const KM_A_DAY = 40;
export const addMonths = (day: string, months: number): string => {
  const [y, m, d] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
};
export const daysTo = (day: string, today: string) => Math.round((Date.parse(day) - Date.parse(today)) / DAY);

/**
 * Never logged: the next round number after the reading the car was added with, so nobody is told a car is late for
 * something that may have been done. Soonest first.
 */
export function planFor(rules: Rule[], done: Done[], start: { km: number; on: string }, km: number, today: string): Due[] {
  const items = rules.filter((r) => (r.km ?? 0) > 0 || (r.months ?? 0) > 0).map((r): Due & { inDays: number } => {
    const last = done.filter((d) => d.jobs.includes(r.code)).sort((a, b) => b.on.localeCompare(a.on) || (b.km ?? 0) - (a.km ?? 0))[0];
    const dueKm = !r.km ? null : last ? (last.km ?? last.about ?? null) == null ? null : (last.km ?? last.about)! + r.km : (Math.floor(start.km / r.km) + 1) * r.km;
    const dueOn = r.months ? addMonths(last?.on ?? start.on, r.months) : null;
    const leftKm = dueKm == null ? null : Math.round(dueKm - km), leftDays = dueOn ? daysTo(dueOn, today) : null;
    const late = (leftKm != null && leftKm < 0) || (leftDays != null && leftDays < 0);
    const soon = (leftKm != null && leftKm <= Math.min(500, (r.km ?? 0) / 5)) || (leftDays != null && leftDays <= 14);
    const inDays = Math.min(leftKm == null ? Infinity : leftKm / KM_A_DAY, leftDays ?? Infinity);
    return { ...r, lastOn: last?.on ?? null, lastKm: last?.km ?? null, dueOn, dueKm, leftKm, leftDays, state: late ? "late" : soon ? "soon" : "ok", inDays };
  });
  const rank = { late: 0, soon: 1, ok: 2 };
  return items.sort((a, b) => rank[a.state] - rank[b.state] || (a.inDays === b.inDays ? 0 : a.inDays - b.inDays) || a.name.localeCompare(b.name)).map(({ inDays: _, ...item }) => item);
}

/** What to tell now, and what was told: each due point once when it's near and once when it's late. */
export function toTell(plan: Due[], told: Record<string, string>): { items: Due[]; told: Record<string, string> } {
  const next: Record<string, string> = {}, items: Due[] = [];
  for (const item of plan) {
    if (item.state === "ok") continue;
    const key = `${item.state}:${item.dueKm ?? ""}:${item.dueOn ?? ""}`;
    next[item.code] = key;
    if (told[item.code] !== key) items.push(item);
  }
  return { items, told: next };
}
export function serviceWords(items: Due[]): { title: string; body: string } {
  const late = items.some((i) => i.state === "late"), names = items.map((i) => i.name);
  return { title: late ? "Service is late" : "Service due soon", body: names.length <= 2 ? names.join(" and ") : `${names[0]}, ${names[1]} and ${names.length - 2} more` };
}
