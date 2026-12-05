/**
 * Bulbs get a fixed list of positions (Step 4b / G9 = CR-05).
 *
 * KEEP IN SYNC WITH packages/vehicle-catalog-core/src/bulbPosition.ts (the same list and the same mapping, which is
 * what Dominion imports) and private.mm_bulb_position_for in
 * supabase/migrations/20261203172734_mm_step4b_bulbs.sql (the same mapping in SQL, asserted by
 * supabase/tests/mm_step4b_bulbs_CHECK.sql).
 *
 * The reader turns the page's own lamp wording into one of these codes; the printed words stay beside it as evidence.
 * A name that maps to nothing is null — the value then waits with "Roam does not know the lamp 'X'", never guessed.
 */

export type BulbPositionGroup = "outside_front" | "outside_rear" | "outside_side" | "inside";

export type BulbPosition = { code: string; name: string; group: BulbPositionGroup; sort: number };

export const BULB_POSITIONS: readonly BulbPosition[] = [
  { code: "headlamp_low_beam", name: "Headlamp low beam", group: "outside_front", sort: 10 },
  { code: "headlamp_high_beam", name: "Headlamp high beam", group: "outside_front", sort: 20 },
  { code: "headlamp_low_high", name: "Headlamp low/high beam (one bulb)", group: "outside_front", sort: 30 },
  { code: "front_fog", name: "Front fog lamp", group: "outside_front", sort: 40 },
  { code: "front_turn_signal", name: "Front turn signal", group: "outside_front", sort: 50 },
  { code: "front_position", name: "Front position / clearance lamp", group: "outside_front", sort: 60 },
  { code: "side_turn_signal", name: "Side turn signal", group: "outside_side", sort: 110 },
  { code: "side_marker", name: "Side marker lamp", group: "outside_side", sort: 120 },
  { code: "rear_wheel_lamp", name: "Rear wheel lamp", group: "outside_side", sort: 130 },
  { code: "deck_side_lamp", name: "Deck side lamp", group: "outside_side", sort: 140 },
  { code: "rear_turn_signal", name: "Rear turn signal", group: "outside_rear", sort: 210 },
  { code: "stop_lamp", name: "Stop lamp", group: "outside_rear", sort: 220 },
  { code: "tail_lamp", name: "Tail lamp", group: "outside_rear", sort: 230 },
  { code: "stop_tail", name: "Stop / tail lamp", group: "outside_rear", sort: 240 },
  { code: "high_mounted_stop", name: "High mounted stop lamp", group: "outside_rear", sort: 250 },
  { code: "back_up_lamp", name: "Back-up lamp", group: "outside_rear", sort: 260 },
  { code: "rear_fog", name: "Rear fog lamp", group: "outside_rear", sort: 270 },
  { code: "licence_plate", name: "Licence plate lamp", group: "outside_rear", sort: 280 },
  { code: "room_lamp", name: "Room lamp", group: "inside", sort: 310 },
  { code: "front_personal_lamp", name: "Front personal / map lamp", group: "inside", sort: 320 },
  { code: "rear_personal_lamp", name: "Rear personal lamp", group: "inside", sort: 330 },
  { code: "reading_lamp", name: "Reading lamp", group: "inside", sort: 340 },
  { code: "rear_interior_lamp", name: "Rear interior lamp", group: "inside", sort: 350 },
  { code: "luggage_room_lamp", name: "Luggage room / trunk lamp", group: "inside", sort: 360 },
  { code: "vanity_mirror_lamp", name: "Vanity mirror lamp", group: "inside", sort: 370 },
  { code: "door_courtesy_lamp", name: "Door courtesy lamp", group: "inside", sort: 380 },
  { code: "step_lamp", name: "Step / slide door step lamp", group: "inside", sort: 390 },
  { code: "glove_box_lamp", name: "Glove box lamp", group: "inside", sort: 400 },
  { code: "console_illumination", name: "Console / cup holder illumination", group: "inside", sort: 410 },
  { code: "ashtray_illumination", name: "Ashtray illumination", group: "inside", sort: 420 },
  { code: "door_mirror_illumination", name: "Door mirror illumination", group: "inside", sort: 430 },
  { code: "shift_illumination", name: "Shift illumination", group: "inside", sort: 440 },
  { code: "instrument_panel_illumination", name: "Instrument panel illumination", group: "inside", sort: 450 },
  { code: "footwell_illumination", name: "Footwell illumination", group: "inside", sort: 460 },
  { code: "scuff_plate_illumination", name: "Scuff plate illumination", group: "inside", sort: 470 },
  { code: "inside_handle_illumination", name: "Inside handle illumination", group: "inside", sort: 480 },
  { code: "door_pocket_illumination", name: "Door pocket illumination", group: "inside", sort: 490 },
  { code: "spot_lamp", name: "Spot lamp", group: "inside", sort: 500 },
] as const;

/** The group headings Dominion shows, in this order. */
export const BULB_POSITION_GROUPS: readonly { group: BulbPositionGroup; label: string }[] = [
  { group: "outside_front", label: "Outside — front" },
  { group: "outside_side", label: "Outside — side" },
  { group: "outside_rear", label: "Outside — rear" },
  { group: "inside", label: "Inside" },
] as const;

const BY_CODE = new Map(BULB_POSITIONS.map((p) => [p.code, p]));

export function bulbPositionOf(code: string | null | undefined): BulbPosition | null {
  const key = String(code ?? "").trim();
  return BY_CODE.get(key) ?? null;
}

export function bulbPositionName(code: string | null | undefined): string {
  const row = bulbPositionOf(code);
  if (row) return row.name;
  const text = String(code ?? "").trim();
  return text === "" ? "Lamp position unknown" : text;
}

/** The group a code belongs to (an unknown code has none). Same as the core package. */
export function bulbPositionGroupOf(code: string | null | undefined): BulbPositionGroup | null {
  return bulbPositionOf(code)?.group ?? null;
}

const DASH = /[—–‐‑−]/g;
const PUNCT = /[-_(),/+&.:;'"（）[\]{}]/g;

/** The printed lamp wording as the mapping reads it (keep in step with lampText in the core package). */
export function lampText(printed: string | null | undefined, appliesTo?: string | null): string {
  const joined = [printed, appliesTo]
    .map((v) => (v == null ? "" : String(v)))
    .filter((v) => v.trim() !== "")
    .join(" ");
  let s = ` ${joined.toLowerCase().replace(DASH, " ").replace(PUNCT, " ").replace(/\s+/g, " ").trim()} `;
  s = s.replace(/ bulb type( [a-z0-9/-]*\d[a-z0-9/-]*)?(?= |$)/g, " ");
  const cut = s.match(/ (except|without|if equipped)(?= |$)/);
  if (cut && cut.index != null) s = s.slice(0, cut.index);
  return ` ${s.replace(/\s+/g, " ").trim()} `;
}

function has(p: string, word: string): boolean {
  return p.includes(` ${word} `);
}
function hasAny(p: string, words: readonly string[]): boolean {
  return words.some((w) => has(p, w));
}

/** The position code a printed lamp name maps onto, or null (keep in step with bulbPosition in the core package). */
export function bulbPosition(printed: string | null | undefined, appliesTo?: string | null): string | null {
  const p = lampText(printed, appliesTo);
  if (p.trim() === "") return null;

  const stop = has(p, "stop");
  const tail = has(p, "tail");
  if (stop && tail) return "stop_tail";
  if (has(p, "turn signal")) {
    if (p.startsWith(" front")) return "front_turn_signal";
    if (p.startsWith(" side")) return "side_turn_signal";
    if (p.startsWith(" rear")) return "rear_turn_signal";
    return null;
  }
  if (has(p, "high") && has(p, "mounted")) return "high_mounted_stop";
  if (hasAny(p, ["back up", "backup", "reverse"])) return "back_up_lamp";
  if (has(p, "fog")) return has(p, "rear") ? "rear_fog" : "front_fog";
  if (has(p, "licence") || has(p, "license")) {
    if (has(p, "plate")) return "licence_plate";
  }
  if (stop) return "stop_lamp";
  if (tail) return "tail_lamp";
  if (has(p, "marker")) return "side_marker";
  if (hasAny(p, ["position", "clearance", "width"])) return "front_position";
  if (hasAny(p, ["headlamp", "headlamps", "headlight", "headlights"])) {
    const low = has(p, "low") || has(p, "lo");
    const high = has(p, "high") || has(p, "hi");
    if (low && high) return "headlamp_low_high";
    if (low) return "headlamp_low_beam";
    if (high) return "headlamp_high_beam";
    return "headlamp_low_high";
  }
  if (has(p, "rear") && has(p, "wheel")) return "rear_wheel_lamp";
  if (has(p, "deck") && has(p, "side")) return "deck_side_lamp";
  if (hasAny(p, ["luggage", "trunk", "back door"])) return "luggage_room_lamp";
  if (has(p, "vanity")) return "vanity_mirror_lamp";
  if (has(p, "door mirror") || p.includes("ドアミラー")) return "door_mirror_illumination";
  if (has(p, "inside handle") || has(p, "inside door handle") || has(p, "interior door handle")) {
    return "inside_handle_illumination";
  }
  if (has(p, "door pocket")) return "door_pocket_illumination";
  if (has(p, "scuff plate")) return "scuff_plate_illumination";
  if (has(p, "footwell") || has(p, "foot well") || has(p, "foot light")) return "footwell_illumination";
  if (has(p, "instrument panel")) return "instrument_panel_illumination";
  if (has(p, "shift")) return "shift_illumination";
  if (has(p, "ashtray")) return "ashtray_illumination";
  if (hasAny(p, ["console", "cup holder", "multi tray"])) return "console_illumination";
  if (has(p, "glove box")) return "glove_box_lamp";
  if (has(p, "step")) return "step_lamp";
  if (p.includes(" spot")) return "spot_lamp";
  if (p.includes(" read")) return "reading_lamp";
  if (has(p, "door trim") || has(p, "courtesy")) return "door_courtesy_lamp";
  if (
    p.startsWith(" room") ||
    p.startsWith(" dome") ||
    p.startsWith(" large dome") ||
    p.startsWith(" front room") ||
    p.startsWith(" rear room")
  ) {
    return "room_lamp";
  }
  if (hasAny(p, ["personal", "map"])) return has(p, "rear") ? "rear_personal_lamp" : "front_personal_lamp";
  if (has(p, "rear") && has(p, "interior")) return "rear_interior_lamp";
  if (hasAny(p, ["room", "dome", "interior lamp", "interior light"])) return "room_lamp";
  return null;
}

/**
 * The words of the printed name that only describe the fitting ("Halogen headlamp", "Bulb type H4", "except LED
 * type", "equipped vehicles"): they go to the row's note, never to its position.
 */export function bulbFittingWords(printed: string | null | undefined, appliesTo?: string | null): string {
  const printedText = String(printed ?? "").trim();
  const tail = String(appliesTo ?? "").trim();
  const whole = tail ? `${printedText} ${tail}` : printedText;
  const parts = whole.split(/\s+[—–]\s+|,\s+/).map((s) => s.trim()).filter(Boolean);
  const kept: string[] = [];
  for (let i = 1; i < parts.length; i += 1) kept.push(parts[i]);
  return kept
    .filter((p) => bulbPosition(p, null) === null || p.toLowerCase() !== printedText.toLowerCase())
    .join(", ");
}

/**
 * The printed lamp name the database writer kept in a car row's source_note ("Printed as "Headlamp (low beam)".", see
 * maintenance_manual_spec_approve), or null for a row written before the fixed list existed.
 */
export function printedLampFromNote(note: string | null | undefined): string | null {
  const m = /Printed as "([^"]+)"/.exec(String(note ?? ""));
  return m ? m[1] : null;
}
