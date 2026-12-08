/**
 * Look-alike jobs (docs/jobs-section-full-review.md E2, Screen 11): two active jobs whose names mean the same thing,
 * so mechanics may log the same work twice. Worked out on the server from the job names; pairs the owner marked
 * "They're different" are left out.
 */

const DROP = new Set(["engine", "the", "and", "of", "for", "a", "replacement", "change", "kit", "fluid"]);
const SAME: Record<string, string> = { cleaner: "filter", element: "filter", tyre: "tire", tires: "tire", tyres: "tire" };

function stem(w: string): string {
  const s = SAME[w] ?? w;
  return s.length > 3 && s.endsWith("s") && !s.endsWith("ss") ? s.slice(0, -1) : s;
}

/** Words that carry the meaning of a job name. "Engine oil (top-up)" → oil, top, up. */
export function nameWords(name: string): Set<string> {
  const words = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter(Boolean)
    .map(stem)
    .filter((w) => !DROP.has(w));
  return new Set(words);
}

/** The name without anything in brackets: "Engine oil (top-up)" → "engine oil". */
function bareName(name: string): string {
  return name.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
}

export type LookAlikeJob = { id: string; name: string; groupId: string };
export type LookAlikePair = { aId: string; bId: string };

/** One key per pair, the same whichever way round. */
export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function isLookAlike(a: LookAlikeJob, b: LookAlikeJob): boolean {
  if (a.id === b.id) return false;
  const ba = bareName(a.name);
  const bb = bareName(b.name);
  if (ba && ba === bb) return true; // "Engine oil" and "Engine oil (top-up)", in any group
  if (a.groupId !== b.groupId) return false;
  const wa = nameWords(a.name);
  const wb = nameWords(b.name);
  if (wa.size === 0 || wb.size === 0) return false;
  // Same words: "Air cleaner element" / "Engine Air Filter".
  if (wa.size === wb.size && [...wa].every((w) => wb.has(w))) return true;
  // A combined job that lists the other in brackets: "Fluids (Washer / Coolant)" / "Washer fluid", "Coolant".
  return coveredByBrackets(a.name, wb) || coveredByBrackets(b.name, wa);
}

function coveredByBrackets(combined: string, other: Set<string>): boolean {
  const inside = (combined.match(/\(([^)]*)\)/g) ?? []).join(" ");
  if (!inside) return false;
  const all = nameWords(combined);
  const listed = nameWords(inside);
  return [...other].every((w) => all.has(w)) && [...other].some((w) => listed.has(w));
}

export function lookAlikePairs(jobs: LookAlikeJob[], dismissed: Set<string>): LookAlikePair[] {
  const out: LookAlikePair[] = [];
  for (let i = 0; i < jobs.length; i++) {
    for (let j = i + 1; j < jobs.length; j++) {
      const a = jobs[i];
      const b = jobs[j];
      if (!isLookAlike(a, b)) continue;
      if (dismissed.has(pairKey(a.id, b.id))) continue;
      out.push({ aId: a.id, bId: b.id });
    }
  }
  return out;
}
