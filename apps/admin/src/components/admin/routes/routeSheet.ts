/** Which column is which, by its title. The owner's workbooks: Parish, Origin, Destination, Fare, and "Fare / Service Type". */
export type SheetRow = { n: number; area: string; from: string; to: string; fare: unknown; type: string };
const find = (titles: string[], ...tests: RegExp[]) => { for (const test of tests) { const hit = titles.find((t) => test.test(t)); if (hit) return hit; } return null; };

export function toRows(raw: Record<string, unknown>[]): SheetRow[] {
  const titles = Object.keys(raw[0] || {}).filter((t) => t !== "#");
  const from = find(titles, /^(from|origin|start)/i), to = find(titles, /^(to|dest|end)/i), area = find(titles, /^(parish|area|district|region)/i), type = find(titles, /type|service|kind/i), fare = find(titles.filter((t) => t !== type), /^(fare|price|cost)/i, /fare|price/i);
  if (!from || !to) throw new Error("That file needs a From column and a To column");
  if (!fare && !type) throw new Error("That file needs a Fare column or a Type column");
  const text = (v: unknown) => String(v ?? "").trim();
  return raw.map((r, i) => ({ n: Number(r["#"]) || i + 2, area: area ? text(r[area]) : "", from: text(r[from]), to: text(r[to]), fare: fare ? r[fare] : "", type: type ? text(r[type]) : "" })).filter((r) => r.from || r.to);
}
