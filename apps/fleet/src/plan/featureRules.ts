/** Which features go together while a package is being filled. The database checks the same rules again when it saves. */
export type RuleFeature = { key: string; partOf: string | null; name: string; needs: string[] };

/** The same features with what one service changes: a company that only rents out has no drivers' weeks, and Rental is only in Rental packages. */
export function rulesFor<T extends RuleFeature>(all: T[], line: string | null): T[] {
  if (line === 'rideshare') return all.filter((f) => f.key !== 'rental' && f.partOf !== 'rental');
  if (line === 'rental') return all.map((f) => (f.key === 'statements' ? { ...f, needs: f.needs.filter((n) => n !== 'driver_pay') } : f));
  return all;
}
/** What can't be taken out of a package for this service. */
export const alwaysIn = (line: string | null) => (line === 'rental' ? ['base', 'rental'] : ['base']);

const byKey = (all: RuleFeature[]) => new Map(all.map((f) => [f.key, f]));

/** Everything this needs, and itself. */
export function withNeeds(all: RuleFeature[], key: string): string[] {
  const m = byKey(all), out = new Set<string>();
  const add = (k: string) => {
    if (out.has(k)) return;
    out.add(k);
    const f = m.get(k);
    for (const n of [...(f?.needs ?? []), ...(f?.partOf ? [f.partOf] : [])]) add(n);
  };
  add(key);
  return [...out];
}
/** Put one in: what it needs comes too, and its smaller parts start on, except split fill and parts that need something else. */
export function addFeature(all: RuleFeature[], chosen: string[], key: string): string[] {
  const now = new Set([...chosen, ...withNeeds(all, key)]);
  const fresh = new Set([...now].filter((k) => !chosen.includes(k)));
  for (const f of all) if (f.partOf && f.partOf !== key ? fresh.has(f.partOf) : f.partOf === key) if (f.key !== 'split_fill' && f.needs.every((n) => now.has(n))) now.add(f.key);
  return [...now];
}
/** Take one out: its parts and everything that needs it go too. */
export function removeFeature(all: RuleFeature[], chosen: string[], key: string): string[] {
  let now = chosen.filter((k) => k !== key);
  for (;;) {
    const next = now.filter((k) => {
      const f = all.find((x) => x.key === k);
      return !f || ((f.partOf === null || now.includes(f.partOf)) && f.needs.every((n) => now.includes(n)));
    });
    if (next.length === now.length) return next;
    now = next;
  }
}
export const mainOnly = (all: RuleFeature[], keys: string[]) => keys.filter((k) => all.find((f) => f.key === k)?.partOf === null);
export const namesOf = (all: RuleFeature[], keys: string[]) => keys.map((k) => all.find((f) => f.key === k)?.name ?? k);
/** "Fuel", "Fuel and Tolls", "Fuel, Tolls and Expenses" */
export const listWords = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
