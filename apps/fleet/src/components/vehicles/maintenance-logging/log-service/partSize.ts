/**
 * Owner 12 Dec: a part that isn't the car maker's size must show as a different size in history, with the reason.
 * Reads the size out of the car maker's listed size and the part's name (tyres "185/60R14", batteries "70B24L",
 * "NS60L", "M-42", "N-55"). Anything it can't read stays "unknown" (the plain grey "Not on the list" line).
 */

export type SizeMatch = "same" | "different" | "unknown";

export type SizeReason = "not_available" | "on_purpose" | "other";

export const SIZE_REASONS: ReadonlyArray<{ value: SizeReason; label: string }> = [
  { value: "not_available", label: "Right size not available" },
  { value: "on_purpose", label: "Chose this size on purpose" },
  { value: "other", label: "Other" },
];

export function sizeReasonLabel(reason: string | null | undefined): string | null {
  return SIZE_REASONS.find((r) => r.value === reason)?.label ?? null;
}

export type SizeCheck = {
  match: SizeMatch;
  kind: "tyre" | "battery" | null;
  /** "M-42 · EFB" — what the car maker lists. */
  carSize: string | null;
  /** "B24 case" / "185/60R14" — what was fitted, in plain words. */
  usedSize: string | null;
  /** "bigger" / "smaller" / "wider" / … when it can tell. */
  direction: string | null;
};

const TYRE = /(\d{3})\s*\/\s*(\d{2})\s*Z?R\s*(\d{2})/i;

type Tyre = { width: number; profile: number; rim: number; text: string };

function readTyre(text: string): Tyre | null {
  const m = TYRE.exec(text);
  if (!m) return null;
  const [width, profile, rim] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return { width, profile, rim, text: `${width}/${profile}R${rim}` };
}

/** Battery case: JIS group letter + length ("B24"). */
type Battery = { group: string; length: number; code: string };

/** Japanese start-stop (ISS) sizes → the JIS case they fit. */
const ISS_CASE: Record<string, string> = { K: "B19", M: "B20", N: "B24", Q: "D23", S: "D26", T: "D31" };
/** Old JIS names still printed on batteries. */
const OLD_JIS_CASE: Record<string, string> = { NS40: "B19", NS60: "B24", NS70: "D26" };

function caseOf(group: string, code: string): Battery {
  return { group: group[0], length: Number(group.slice(1)), code };
}

function readBattery(text: string): Battery | null {
  const t = text.toUpperCase();
  const jis = /(?:^|[^A-Z0-9])(\d{2,3})([A-H])(\d{2})(?:L|R)?(?=$|[^A-Z0-9])/.exec(t);
  if (jis) return caseOf(`${jis[2]}${jis[3]}`, `${jis[1]}${jis[2]}${jis[3]}`);
  const old = /(?:^|[^A-Z0-9])(NS40|NS60|NS70)Z?L?S?(?=$|[^A-Z0-9])/.exec(t)
    ?? /(?:^|-)(NS40|NS60|NS70)/.exec(t);
  if (old) return caseOf(OLD_JIS_CASE[old[1]], old[1]);
  const iss = /(?:^|[^A-Z0-9])([KMNQST])-?(\d{2,3})(?:R)?(?=$|[^A-Z0-9])/.exec(t);
  if (iss) return caseOf(ISS_CASE[iss[1]], `${iss[1]}-${iss[2]}`);
  return null;
}

function batteryType(text: string): "EFB" | "AGM" | null {
  const t = text.toUpperCase();
  if (/\bAGM\b/.test(t)) return "AGM";
  if (/\bEFB\b/.test(t)) return "EFB";
  return null;
}

/** "Not what Toyota lists (Battery size: M-42 · EFB)." → "M-42 · EFB" (old rows keep only this line). */
export function carSizeFromNotListed(line: string | null | undefined): string | null {
  const m = /\(([^)]*)\)/.exec(line ?? "");
  if (!m) return null;
  const inside = m[1];
  const colon = inside.indexOf(":");
  const value = (colon >= 0 ? inside.slice(colon + 1) : inside).trim();
  return value || null;
}

/** "Toyota" from the same line ("Not what Toyota lists (…)"). */
export function makerFromNotListed(line: string | null | undefined): string | null {
  const m = /^Not what (.+?) lists \(/.exec(line ?? "");
  const make = m?.[1]?.trim();
  return make && make !== "the car maker" ? make : null;
}

const UNKNOWN: SizeCheck = { match: "unknown", kind: null, carSize: null, usedSize: null, direction: null };

/** Compares the car maker's size with the part that was fitted. */
export function partSizeCheck(carSize: string | null | undefined, partText: string | null | undefined): SizeCheck {
  const car = (carSize ?? "").trim();
  const part = (partText ?? "").trim();
  if (!car || !part) return UNKNOWN;

  const carTyre = readTyre(car);
  if (carTyre) {
    const used = readTyre(part);
    if (!used) return { ...UNKNOWN, kind: "tyre", carSize: car };
    if (used.text === carTyre.text) return { match: "same", kind: "tyre", carSize: car, usedSize: used.text, direction: null };
    const bits: string[] = [];
    if (used.width !== carTyre.width) bits.push(used.width > carTyre.width ? "wider" : "narrower");
    if (used.profile !== carTyre.profile) bits.push(used.profile > carTyre.profile ? "taller sidewall" : "lower sidewall");
    if (used.rim !== carTyre.rim) bits.push(used.rim > carTyre.rim ? "bigger rim" : "smaller rim");
    return { match: "different", kind: "tyre", carSize: car, usedSize: used.text, direction: bits.join(", ") || null };
  }

  const carBattery = readBattery(car);
  if (carBattery) {
    const used = readBattery(part);
    if (!used) return { ...UNKNOWN, kind: "battery", carSize: car };
    const usedText = `${used.group}${used.length} case`;
    const carType = batteryType(car);
    const usedType = batteryType(part);
    // AGM where EFB is listed is an upgrade; EFB where AGM is listed is not.
    const typeWrong = carType === "AGM" && usedType === "EFB";
    const sameCase = used.group === carBattery.group && used.length === carBattery.length;
    if (sameCase && !typeWrong) {
      return { match: "same", kind: "battery", carSize: car, usedSize: usedText, direction: null };
    }
    let direction: string | null = null;
    if (!sameCase) {
      if (used.group !== carBattery.group) direction = used.group > carBattery.group ? "bigger" : "smaller";
      else direction = used.length > carBattery.length ? "bigger" : "smaller";
    } else if (typeWrong) direction = "EFB, not AGM";
    return {
      match: "different",
      kind: "battery",
      carSize: `${car} (${carBattery.group}${carBattery.length} case)`,
      usedSize: usedType && !sameCase ? `${usedText} · ${usedType}` : usedText,
      direction,
    };
  }
  return UNKNOWN;
}

/** The check for a saved or picked part: its name against the size kept in its "Not what … lists" line. */
export function pickSizeCheck(pick: { name: string; notListedFor: string | null } | null): SizeCheck {
  if (!pick) return UNKNOWN;
  return partSizeCheck(carSizeFromNotListed(pick.notListedFor), pick.name);
}

/** "Toyota lists M-42 · EFB (B20 case) — fitted B24 case (bigger)". */
export function differentSizeText(check: SizeCheck, make: string | null): string {
  const who = make || "The car maker";
  const used = [check.usedSize, check.direction ? `(${check.direction})` : null].filter(Boolean).join(" ");
  return `${who} lists ${check.carSize} — fitted ${used}`;
}
