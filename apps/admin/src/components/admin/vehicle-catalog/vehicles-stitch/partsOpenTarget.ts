/**
 * Where "Open" on the car page → Parts tab lands in Parts database › Find parts.
 * Pure matching only: the tab supplies the car's Find parts address and runs onOpenPage with the result.
 * Browse data comes from fetchPartsBrowse (react-query ["parts-browse"]).
 */

export type PartsBrowseComponentLike = {
  id: string;
  plainName?: string | null;
  name?: string | null;
  /** On the browse response at runtime; the shared client type doesn't list it yet. */
  opCode?: string | null;
};

export type PartsBrowseSystemLike = {
  id: string;
  plainName?: string | null;
  name?: string | null;
  components?: readonly PartsBrowseComponentLike[] | null;
};

export type PartsBrowseLike = {
  systems?: readonly PartsBrowseSystemLike[] | null;
} | null | undefined;

export type KeyPartOpenTarget =
  | { kind: "part"; componentId: string }
  | { kind: "area"; areaId: string };

/** Lower-case, trim, drop punctuation and let "&" and "and" read the same. */
export function normalizePartName(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, " and ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function singularWord(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (/(?:ches|shes|sses|xes|zes)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

/** Singular form of each word, so "brake pads" / "brake pad" and "belts and hoses" / "belt and hose" are one name. */
function singularName(normalized: string): string {
  return normalized.split(" ").map(singularWord).join(" ");
}

/** True when two names are the same apart from case, spacing, "&"/"and" or a plural ending. */
export function partNamesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = normalizePartName(a);
  const right = normalizePartName(b);
  if (!left || !right) return false;
  if (left === right) return true;
  return singularName(left) === singularName(right);
}

function systemNames(system: PartsBrowseSystemLike): string[] {
  return [system.plainName, system.name].filter((n): n is string => Boolean(n && n.trim()));
}

/** The browse system (area) whose plainName or name matches the card's area name. */
export function findAreaSystem(
  browse: PartsBrowseLike,
  areaName: string | null | undefined,
): PartsBrowseSystemLike | undefined {
  const target = normalizePartName(areaName);
  if (!target) return undefined;
  const systems = browse?.systems ?? [];
  for (const system of systems) {
    if (systemNames(system).some((n) => normalizePartName(n) === target)) return system;
  }
  for (const system of systems) {
    if (systemNames(system).some((n) => partNamesMatch(n, areaName))) return system;
  }
  return undefined;
}

export type PartComponentMatch = {
  system: PartsBrowseSystemLike;
  component: PartsBrowseComponentLike;
  /**
   * "name": the part name matched this component (the op code, when it also matches, picks between namesakes).
   * "opCode": only the op code found it, so we can tell its area but not trust it as the part.
   */
  matchedBy: "name" | "opCode";
};

function sameCode(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = String(a ?? "").trim().toUpperCase();
  return Boolean(left) && left === String(b ?? "").trim().toUpperCase();
}

/** Finds a component by plainName/name (same matching as areas); the op code breaks ties or finds its area. */
export function findPartComponent(
  browse: PartsBrowseLike,
  partName: string | null | undefined,
  opCode?: string | null,
): PartComponentMatch | undefined {
  const systems = browse?.systems ?? [];
  const candidates: Array<{ system: PartsBrowseSystemLike; component: PartsBrowseComponentLike }> = [];
  for (const system of systems) {
    for (const component of system.components ?? []) candidates.push({ system, component });
  }

  const target = normalizePartName(partName);
  if (target) {
    const named = candidates.filter(({ component }) =>
      [component.plainName, component.name].some((n) => partNamesMatch(n, target)),
    );
    if (named.length) {
      const byCode = opCode ? named.find(({ component }) => sameCode(component.opCode, opCode)) : undefined;
      const exact = named.find(({ component }) =>
        [component.plainName, component.name].some((n) => normalizePartName(n) === target),
      );
      return { ...(byCode ?? exact ?? named[0]), matchedBy: "name" };
    }
  }

  if (opCode) {
    const byCode = candidates.find(({ component }) => sameCode(component.opCode, opCode));
    if (byCode) return { ...byCode, matchedBy: "opCode" };
  }
  return undefined;
}

/**
 * "Open" on a key part row: the component's part page when its name matches;
 * otherwise its system's area when the op code tells us the system; otherwise null (today's car page).
 */
export function keyPartOpenTarget(
  browse: PartsBrowseLike,
  partName: string | null | undefined,
  opCode?: string | null,
): KeyPartOpenTarget | null {
  const hit = findPartComponent(browse, partName, opCode);
  if (!hit) return null;
  if (hit.matchedBy === "name") return { kind: "part", componentId: hit.component.id };
  return { kind: "area", areaId: hit.system.id };
}

/** Find parts address for an area card: the car page plus the area id when the card matches a system. */
export function areaOpenFindParams(
  base: Record<string, string>,
  browse: PartsBrowseLike,
  areaName: string | null | undefined,
): Record<string, string> {
  const system = findAreaSystem(browse, areaName);
  return system ? { ...base, area: system.id } : { ...base };
}

/**
 * Find parts address for a key part row: the part page when the name matches, else the system's area,
 * else the car page with no area (what Open did before).
 */
export function keyPartOpenFindParams(
  base: Record<string, string>,
  browse: PartsBrowseLike,
  partName: string | null | undefined,
  opCode?: string | null,
): Record<string, string> {
  const target = keyPartOpenTarget(browse, partName, opCode);
  if (target?.kind === "part") return { ...base, fp: "part", part: target.componentId };
  if (target?.kind === "area") return { ...base, area: target.areaId };
  return { ...base };
}
