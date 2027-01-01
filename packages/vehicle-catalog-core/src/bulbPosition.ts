/**
 * Bulbs get a fixed list of positions (Step 4b / G9 = CR-05).
 *
 * Before this file every book's own lamp wording was the key ("Headlamp", "Headlamp — Halogen headlamp-equipped
 * vehicles", "Headlamp low beam", …): 402 different names for the same few dozen lamps, so two cars could never be
 * compared by lamp and a second book could never agree with a first one.
 *
 * Here is the one list, and the one mapping from a printed name onto one code:
 *
 *   - `public.bulb_position` in the database is the same list, seeded from the same rows;
 *   - `private.mm_bulb_position_for(key, applies_to)` is the same mapping in SQL.
 *
 * KEEP IN SYNC WITH supabase/migrations/20261203172734_mm_step4b_bulbs.sql (the table seed and
 * private.mm_bulb_position_for) and supabase/functions/_fleet-server/bulb_position.ts. The shared table of real
 * spellings at the bottom is asserted by bulbPosition.test.ts here, by the same rows in
 * supabase/tests/mm_step4b_bulbs_CHECK.sql, and by the parity test that reads that file.
 *
 * A name that maps to nothing is `null` — never a guess. The value then waits with "Roam does not know the lamp 'X'".
 */

export type BulbPositionGroup = "outside_front" | "outside_rear" | "outside_side" | "inside";

export type BulbPosition = {
  /** The code written to `vehicle_bulb.position` (lower snake case). */
  code: string;
  /** The words Dominion shows. */
  name: string;
  group: BulbPositionGroup;
  /** Order inside the group. */
  sort: number;
};

/** The list, in display order. Seeded into public.bulb_position from this exact set. */
export const BULB_POSITIONS: readonly BulbPosition[] = [
  { code: "headlamp_low_beam", name: "Headlamp low beam", group: "outside_front", sort: 10 },
  { code: "headlamp_high_beam", name: "Headlamp high beam", group: "outside_front", sort: 20 },
  { code: "headlamp_low_high", name: "Headlamp low/high beam (one bulb)", group: "outside_front", sort: 30 },
  { code: "front_fog", name: "Front fog lamp", group: "outside_front", sort: 40 },
  { code: "cornering_lamp", name: "Cornering lamp", group: "outside_front", sort: 45 },
  { code: "front_turn_signal", name: "Front turn signal", group: "outside_front", sort: 50 },
  // Step C (W-11): the lamp names the live library waited on as "Roam does not know the lamp". Each is the book's own
  // name for a lamp, so each gets its own position — never guessed onto a lamp Roam does know.
  { code: "front_emergency_flasher", name: "Front emergency flashing lamp", group: "outside_front", sort: 55 },
  { code: "front_position", name: "Front position / clearance lamp", group: "outside_front", sort: 60 },
  { code: "accessory_lamp", name: "Accessory lamp", group: "outside_front", sort: 65 },
  { code: "exterior_lamp", name: "Exterior lamp (the book's own row)", group: "outside_front", sort: 70 },
  { code: "side_turn_signal", name: "Side turn signal", group: "outside_side", sort: 110 },
  { code: "side_emergency_flasher", name: "Side emergency flashing lamp", group: "outside_side", sort: 115 },
  { code: "side_marker", name: "Side marker lamp", group: "outside_side", sort: 120 },
  { code: "rear_wheel_lamp", name: "Rear wheel lamp", group: "outside_side", sort: 130 },
  { code: "deck_side_lamp", name: "Deck side lamp", group: "outside_side", sort: 140 },
  { code: "outside_handle_lamp", name: "Outside door handle lamp", group: "outside_side", sort: 150 },
  { code: "slide_door_outer_lamp", name: "Slide door outer courtesy lamp", group: "outside_side", sort: 160 },
  { code: "rear_turn_signal", name: "Rear turn signal", group: "outside_rear", sort: 210 },
  { code: "rear_emergency_flasher", name: "Rear emergency flashing lamp", group: "outside_rear", sort: 215 },
  { code: "stop_lamp", name: "Stop lamp", group: "outside_rear", sort: 220 },
  { code: "tail_lamp", name: "Tail lamp", group: "outside_rear", sort: 230 },
  { code: "rear_lamp", name: "Rear lamp (the book's own row)", group: "outside_rear", sort: 235 },
  { code: "stop_tail", name: "Stop / tail lamp", group: "outside_rear", sort: 240 },
  { code: "high_mounted_stop", name: "High mounted stop lamp", group: "outside_rear", sort: 250 },
  { code: "back_up_lamp", name: "Back-up lamp", group: "outside_rear", sort: 260 },
  { code: "tailgate_guide_lamp", name: "Tailgate guide lamp", group: "outside_rear", sort: 265 },
  { code: "rear_fog", name: "Rear fog lamp", group: "outside_rear", sort: 270 },
  { code: "licence_plate", name: "Licence plate lamp", group: "outside_rear", sort: 280 },
  { code: "interior_lamp", name: "Interior lamp (the book's own row)", group: "inside", sort: 300 },
  { code: "room_lamp", name: "Room lamp", group: "inside", sort: 310 },
  { code: "front_personal_lamp", name: "Front personal / map lamp", group: "inside", sort: 320 },
  { code: "second_seat_lamp", name: "Second seat lamp", group: "inside", sort: 325 },
  { code: "third_seat_lamp", name: "Third seat lamp", group: "inside", sort: 328 },
  { code: "second_third_seat_lamp", name: "Second and third seat lamp", group: "inside", sort: 329 },
  { code: "rear_personal_lamp", name: "Rear personal lamp", group: "inside", sort: 330 },
  { code: "rear_seat_armrest_lamp", name: "Rear seat centre armrest lamp", group: "inside", sort: 335 },
  { code: "reading_lamp", name: "Reading lamp", group: "inside", sort: 340 },
  { code: "rear_interior_lamp", name: "Rear interior lamp", group: "inside", sort: 350 },
  { code: "luggage_room_lamp", name: "Luggage room / trunk lamp", group: "inside", sort: 360 },
  { code: "tailgate_lamp", name: "Tailgate lamp", group: "inside", sort: 365 },
  { code: "vanity_mirror_lamp", name: "Vanity mirror lamp", group: "inside", sort: 370 },
  { code: "door_courtesy_lamp", name: "Door courtesy lamp", group: "inside", sort: 380 },
  { code: "sub_door_lamp", name: "Sub door lamp", group: "inside", sort: 385 },
  { code: "step_lamp", name: "Step / slide door step lamp", group: "inside", sort: 390 },
  { code: "glove_box_lamp", name: "Glove box lamp", group: "inside", sort: 400 },
  { code: "upper_box_lamp", name: "Passenger upper box lamp", group: "inside", sort: 405 },
  { code: "console_illumination", name: "Console / cup holder illumination", group: "inside", sort: 410 },
  { code: "center_pocket_lamp", name: "Centre pocket lamp", group: "inside", sort: 412 },
  { code: "under_tray_lamp", name: "Under tray lamp", group: "inside", sort: 414 },
  { code: "ashtray_illumination", name: "Ashtray illumination", group: "inside", sort: 420 },
  { code: "door_mirror_illumination", name: "Door mirror illumination", group: "inside", sort: 430 },
  { code: "shift_illumination", name: "Shift illumination", group: "inside", sort: 440 },
  { code: "heater_control_panel_lamp", name: "Heater control panel lamp", group: "inside", sort: 445 },
  { code: "instrument_panel_illumination", name: "Instrument panel illumination", group: "inside", sort: 450 },
  { code: "footwell_illumination", name: "Footwell illumination", group: "inside", sort: 460 },
  { code: "scuff_plate_illumination", name: "Scuff plate illumination", group: "inside", sort: 470 },
  { code: "inside_handle_illumination", name: "Inside handle illumination", group: "inside", sort: 480 },
  { code: "door_pocket_illumination", name: "Door pocket illumination", group: "inside", sort: 490 },
  { code: "spot_lamp", name: "Spot lamp", group: "inside", sort: 500 },
  { code: "ornament_illumination", name: "Ornament illumination", group: "inside", sort: 520 },
  { code: "led_illumination", name: "LED illumination beam", group: "inside", sort: 530 },
  { code: "ambient_lamp", name: "Ambient lamp", group: "inside", sort: 540 },
] as const;

/** The group headings Dominion shows, in this order. */
export const BULB_POSITION_GROUPS: readonly { group: BulbPositionGroup; label: string }[] = [
  { group: "outside_front", label: "Outside — front" },
  { group: "outside_side", label: "Outside — side" },
  { group: "outside_rear", label: "Outside — rear" },
  { group: "inside", label: "Inside" },
] as const;

const BY_CODE = new Map(BULB_POSITIONS.map((p) => [p.code, p]));

/** The list row for a code, or null when the code is not in the list. */
export function bulbPositionOf(code: string | null | undefined): BulbPosition | null {
  const key = String(code ?? "").trim();
  return BY_CODE.get(key) ?? null;
}

/** The words to show for a code; an unknown code is shown as it is stored, never hidden. */
export function bulbPositionName(code: string | null | undefined): string {
  const row = bulbPositionOf(code);
  if (row) return row.name;
  const text = String(code ?? "").trim();
  return text === "" ? "Lamp position unknown" : text;
}

/** The group a code belongs to (an unknown code has none). */
export function bulbPositionGroupOf(code: string | null | undefined): BulbPositionGroup | null {
  return bulbPositionOf(code)?.group ?? null;
}

const DASH = /[—–‐‑−]/g;
const PUNCT = /[-_(),/+&.:;'"（）[\]{}]/g;

/**
 * The printed lamp wording as the mapping reads it: lower case, punctuation to spaces, the printed bulb type and the
 * "except / without / if equipped" condition removed (they say which bulb or which version, never which lamp), then
 * padded with one space each side so a whole word is ` word `.
 *
 * Keep in step with the four regexp_replace steps in private.mm_bulb_position_for.
 */
export function lampText(printed: string | null | undefined, appliesTo?: string | null): string {
  const joined = [printed, appliesTo]
    .map((v) => (v == null ? "" : String(v)))
    .filter((v) => v.trim() !== "")
    .join(" ");
  let s = ` ${joined.toLowerCase().replace(DASH, " ").replace(PUNCT, " ").replace(/\s+/g, " ").trim()} `;
  // "bulb type H4" / "(bulb type: HB3)": the bulb, not the lamp. Only a token that looks like a bulb code goes.
  s = s.replace(/ bulb type( [a-z0-9/-]*\d[a-z0-9/-]*)?(?= |$)/g, " ");
  // "except LED type", "without LED stop lamp", "if equipped": a condition on the lamp, not the lamp.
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

/**
 * The position code ONE already-normalised printed text maps onto (see lampText), or null. `bulbPosition` calls this
 * twice — on the lamp's own words and on the whole row — and keeps only a beam variant of the same lamp from the rest.
 * Keep in step with private.mm_lamp_position_plain in the SQL.
 */
export function bulbPositionPlain(text: string | null | undefined): string | null {
  const p = text == null ? "" : String(text);
  if (p.trim() === "") return null;

  const stop = has(p, "stop");
  const tail = has(p, "tail");
  // Stop and tail in one lamp (stop/tail) is its own position, never "stop".
  if (stop && tail) return "stop_tail";
  if (has(p, "turn signal")) {
    if (p.startsWith(" front")) return "front_turn_signal";
    if (p.startsWith(" side")) return "side_turn_signal";
    if (p.startsWith(" rear")) return "rear_turn_signal";
    return null;
  }
  // Step C (W-11): the lamp names the live library waited on. Each is the book's own lamp, in its own position.
  if (has(p, "emergency flashing") || has(p, "emergency flasher")) {
    if (p.startsWith(" front")) return "front_emergency_flasher";
    if (p.startsWith(" side")) return "side_emergency_flasher";
    if (p.startsWith(" rear")) return "rear_emergency_flasher";
  }
  if (p.includes(" tailgate guide lamp")) return "tailgate_guide_lamp";
  if (p.includes(" cargo space")) return "luggage_room_lamp";
  // The book's own group row for the lamp inside the car ("Interior", "Interior LED lamp"). "Interior — Deck side
  // lamp" is the deck lamp: bulbPosition reads the lamp the rest of the row names, never the group word.
  if (p.trim() === "interior" || p.trim() === "interior led lamp") return "interior_lamp";
  if (p.trim() === "exterior" || p.trim() === "exterior lamp" || p.trim() === "exterior led lamp") return "exterior_lamp";
  if (has(p, "led illumination")) return "led_illumination";
  if (has(p, "ornament illumination") || has(p, "ornament light")) return "ornament_illumination";
  if (p.trim() === "rear lamp") return "rear_lamp";
  if (has(p, "rear seat armrest") || has(p, "rear seat center armrest") || has(p, "rear seat centre armrest")) { return "rear_seat_armrest_lamp"; }
  if (p.trim() === "second seat" || p.trim() === "second seat lamp") return "second_seat_lamp";
  if (p.trim() === "third seat" || p.trim() === "third seat lamp") return "third_seat_lamp";
  if (has(p, "heater control panel")) return "heater_control_panel_lamp";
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
  // 1 Jan 2027: lamp names the live library waited on. Kept last, so a name Roam already knew keeps its lamp.
  // The カー.スペース / スライドア / アウターカーテ forms also take the readers' usual misreads of the printed word.
  if (has(p, "cornering") || p.includes("コーナリング")) return "cornering_lamp";
  if (has(p, "accessory lamp") || has(p, "accessory light") || /アクセサリー(ランプ|ライト)/.test(p)) return "accessory_lamp";
  if (/車[幅暗]灯/.test(p)) return "front_position";
  if (p.includes("側方灯")) return "side_marker";
  if (p.includes("アウターカーテ") || has(p, "slide door outer")) return "slide_door_outer_lamp";
  if (p.startsWith(" サブドア") || p.startsWith(" sub door")) return "sub_door_lamp";
  if (/^ スライド(ドア|ア)/.test(p) || has(p, "slide door")) return "step_lamp";
  if (p.startsWith(" フロントドア") || p.startsWith(" front door lamp") || p.includes("カーテシ")) return "door_courtesy_lamp";
  if (has(p, "exterior door handle") || has(p, "outside door handle") || has(p, "outside handle") || p.includes("車外ドアハンドル")) return "outside_handle_lamp";
  if (p.includes("車内ドアハンドル")) return "inside_handle_illumination";
  if (/カー.スペース/.test(p)) return "luggage_room_lamp";
  if (has(p, "tailgate") || p.includes("テールゲート照明")) return "tailgate_lamp";
  if ((has(p, "second seat") && has(p, "third seat")) || has(p, "second third seat")) return "second_third_seat_lamp";
  if (has(p, "foot lamp")) return "footwell_illumination";
  if (p.includes("コンソールボックス")) return "console_illumination";
  if (has(p, "upper box") || p.includes("アッパーボックス")) return "upper_box_lamp";
  if (has(p, "center pocket") || has(p, "centre pocket") || p.includes("センターポケット")) return "center_pocket_lamp";
  if (has(p, "under tray") || p.includes("アンダートレイ")) return "under_tray_lamp";
  if (has(p, "ambient") || p.includes("アンビエント")) return "ambient_lamp";
  return null;
}

/**
 * The one lamp whose variants these positions are: the headlamp's beams, the fogs, the turn signals, stop and tail.
 * A fitting word may pick the beam of the lamp it follows ("Headlamp — Halogen headlamp, low beam"), never another
 * lamp. Keep in step with private.mm_bulb_family in the SQL.
 */
export function bulbFamily(code: string | null | undefined): string | null {
  switch (code ?? "") {
    case "headlamp_low_beam":
    case "headlamp_high_beam":
    case "headlamp_low_high":
      return "headlamp";
    case "front_fog":
    case "rear_fog":
      return "fog";
    case "front_turn_signal":
    case "side_turn_signal":
    case "rear_turn_signal":
      return "turn_signal";
    case "stop_lamp":
    case "tail_lamp":
    case "stop_tail":
      return "stop_tail";
    default:
      return code === null || code === undefined ? null : code;
  }
}

/**
 * The position code a printed lamp name maps onto, or null when Roam does not know the lamp.
 *
 * Step C (W-06): the lamp's OWN words come first ("Headlamp — Halogen headlamp, low beam" is a headlamp); the words
 * after them say which bulb or which version of it, and may only pick the beam of the same lamp. Before, the whole
 * name was read in one pass, so "Front fog lamp — with door mirror turn signal" was filed as a turn signal.
 */
export function bulbPosition(printed: string | null | undefined, appliesTo?: string | null): string | null {
  const whole = [printed, appliesTo]
    .map((v) => (v == null ? "" : String(v)))
    .filter((v) => v.trim() !== "")
    .join(" ");
  if (whole.trim() === "") return null;
  // A row already filed under the code reads back as itself (the printed "Interior lamp" is the room lamp).
  if (whole.trim().toLowerCase() === "interior_lamp") return "interior_lamp";
  // The lamp's own words end at the first dash or comma; everything after them is the fitting.
  const cut = whole.search(/\s*[—–‐‑−-]\s*|,\s*/);
  const namePart = (cut < 0 ? whole : whole.slice(0, cut)).trim();
  const name = bulbPositionPlain(lampText(namePart));
  const all = bulbPositionPlain(lampText(whole));
  // The book's own group row ("Interior", "Exterior") is the weakest name there is: when the rest of the row names a
  // real lamp ("Interior — Deck side lamp right side"), that lamp is the position.
  if (name !== null && name !== "interior_lamp" && name !== "exterior_lamp" && name !== "room_lamp") {
    if (all !== null && bulbFamily(all) === bulbFamily(name)) return all;
    return name;
  }
  return all ?? name;
}

/**
 * The fitting words of a printed lamp name — "Bulb type H4", "Halogen headlamp", "except LED type", "equipped
 * vehicles" — which say WHICH bulb or WHICH version the row is for, never which lamp. They are kept as the row's
 * note (`grade_note`), so the printed evidence is not lost when the position becomes a code.
 */
export function bulbFittingWords(printed: string | null | undefined, appliesTo?: string | null): string {
  const printedText = String(printed ?? "").trim();
  const tail = String(appliesTo ?? "").trim();
  const whole = tail ? `${printedText} ${tail}` : printedText;
  // The lamp's own words come first ("Headlamp — Halogen headlamp equipped vehicles"); what follows is the fitting.
  const parts = whole.split(/\s+[—–]\s+|,\s+/).map((s) => s.trim()).filter(Boolean);
  return parts.slice(1).join(", ");
}

/**
 * The real spellings this build was checked against (3 Dec 2026, live): the shared table of G9-2. `null` means "Roam
 * does not know this lamp", and the value must wait. Asserted here, in supabase/tests/mm_step4b_bulbs_CHECK.sql and
 * by the parity test between the two.
 */
export const BULB_POSITION_SPELLINGS: readonly { printed: string; code: string | null }[] = [
  // --- headlamps: the fitting words never pick the position, the beam does -------------------------------
  { printed: "Headlamp", code: "headlamp_low_high" },
  { printed: "Headlamp — Halogen headlamp", code: "headlamp_low_high" },
  { printed: "Headlamp — Halogen headlamp-equipped vehicles", code: "headlamp_low_high" },
  { printed: "Headlamp — Halogen headlamp equipped vehicles", code: "headlamp_low_high" },
  { printed: "Headlamp — Discharge headlight-equipped vehicles", code: "headlamp_low_high" },
  { printed: "Headlamp — Bulb type", code: "headlamp_low_high" },
  { printed: "Headlamp — LED headlamp", code: "headlamp_low_high" },
  { printed: "Headlights (halogen bulbs)", code: "headlamp_low_high" },
  { printed: "Headlamp low beam", code: "headlamp_low_beam" },
  { printed: "Headlamp — Low beam", code: "headlamp_low_beam" },
  { printed: "Headlamp (low beam)", code: "headlamp_low_beam" },
  { printed: "Headlamp — Halogen headlamp, low beam", code: "headlamp_low_beam" },
  { printed: "Headlamp — Discharge headlamp, low beam", code: "headlamp_low_beam" },
  { printed: "Headlamp — with halogen headlamp, low beam", code: "headlamp_low_beam" },
  { printed: "Headlamp low beam (halogen headlamp, bulb type H11)", code: "headlamp_low_beam" },
  { printed: "Headlamp — Low beam (bulb type: H11)", code: "headlamp_low_beam" },
  { printed: "Headlamp high beam", code: "headlamp_high_beam" },
  { printed: "Headlamp — High beam", code: "headlamp_high_beam" },
  { printed: "Headlamp — High beam (bulb type: HB3)", code: "headlamp_high_beam" },
  { printed: "Headlamp high beam — Halogen headlamp", code: "headlamp_high_beam" },
  { printed: "Headlamp high beam — GR SPORT", code: "headlamp_high_beam" },
  { printed: "Headlamp — LED headlamp-equipped vehicles, high beam", code: "headlamp_high_beam" },
  { printed: "Headlamp — High beam (bulb type)", code: "headlamp_high_beam" },
  { printed: "Headlamp — low beam", code: "headlamp_low_beam" },
  { printed: "Discharge headlamp low beam/high beam (bulb type: D4S)", code: "headlamp_low_high" },
  { printed: "Headlamp — LED headlamp except G's, low/high beam", code: "headlamp_low_high" },
  { printed: "Headlamp — +Hana specification, halogen headlamp equipped (low beam)", code: "headlamp_low_beam" },
  // --- front lamps ---------------------------------------------------------------------------------------
  { printed: "Front fog lamp", code: "front_fog" },
  { printed: "Front fog light", code: "front_fog" },
  { printed: "Fog lamp", code: "front_fog" },
  { printed: "Halogen front fog lamp", code: "front_fog" },
  { printed: "Front fog lamp (halogen headlamp) — Halogen headlamp", code: "front_fog" },
  { printed: "Front fog lights (bulb type) — If equipped", code: "front_fog" },
  { printed: "Front fog lamp (bulb type: H16)", code: "front_fog" },
  { printed: "Front position lamp", code: "front_position" },
  { printed: "Front position lamp — Vehicles without LED headlamps", code: "front_position" },
  { printed: "Position lamp — Halogen headlamp equipped vehicles", code: "front_position" },
  { printed: "Clearance lamp", code: "front_position" },
  { printed: "Width lamp", code: "front_position" },
  { printed: "Front side marker", code: "side_marker" },
  { printed: "Front side marker lamp", code: "side_marker" },
  { printed: "Side marker lamp", code: "side_marker" },
  { printed: "Side marker lamp (bulb type)", code: "side_marker" },
  { printed: "Side marker lamp — Halogen headlamp", code: "side_marker" },
  { printed: "Rear side marker lights", code: "side_marker" },
  // --- turn signals: named by the lamp the row starts with -----------------------------------------------
  { printed: "Front turn signal", code: "front_turn_signal" },
  { printed: "Front turn signal — Bulb type", code: "front_turn_signal" },
  { printed: "Front turn signal — Halogen headlamp", code: "front_turn_signal" },
  { printed: "Front turn signal / hazard lamp (bulb type)", code: "front_turn_signal" },
  { printed: "Front turn signal — Front/side turn signal/hazard", code: "front_turn_signal" },
  { printed: "Front & side turn signal / hazard", code: "front_turn_signal" },
  { printed: "Front turn signal — Amber bulb", code: "front_turn_signal" },
  { printed: "Side turn signal", code: "side_turn_signal" },
  { printed: "Side turn signal — Door mirror mounted", code: "side_turn_signal" },
  { printed: "Side turn signal — Fender mounted", code: "side_turn_signal" },
  { printed: "Side turn signal — Halogen headlamp-equipped vehicles", code: "side_turn_signal" },
  { printed: "Side turn signal — Front/side turn signal/hazard", code: "side_turn_signal" },
  { printed: "Side turn signal — Vehicles without LED headlamps", code: "side_turn_signal" },
  { printed: "Side turn signal lights", code: "side_turn_signal" },
  { printed: "Rear turn signal", code: "rear_turn_signal" },
  { printed: "Rear turn signal — Bulb type", code: "rear_turn_signal" },
  { printed: "Rear turn signal / hazard warning flasher", code: "rear_turn_signal" },
  { printed: "Rear turn signal / Hazard warning flasher (amber bulb)", code: "rear_turn_signal" },
  { printed: "Rear turn signal and emergency flashing lamp", code: "rear_turn_signal" },
  { printed: "Rear turn signal/flasher", code: "rear_turn_signal" },
  { printed: "Rear turn signal lamp (bulb type)", code: "rear_turn_signal" },
  // --- rear lamps -----------------------------------------------------------------------------------------
  { printed: "Stop lamp", code: "stop_lamp" },
  { printed: "Stop lamp — Without LED stop lamp", code: "stop_lamp" },
  { printed: "Tail lamp", code: "tail_lamp" },
  { printed: "Stop/tail lamp", code: "stop_tail" },
  { printed: "Stop lamp/Tail lamp", code: "stop_tail" },
  { printed: "Stop lamp/tail lamp", code: "stop_tail" },
  { printed: "Stop lamp & tail lamp", code: "stop_tail" },
  { printed: "Stop lamp — Stop lamp/tail lamp", code: "stop_tail" },
  { printed: "Tail/Stop lamp", code: "stop_tail" },
  { printed: "High mounted stop lamp", code: "high_mounted_stop" },
  { printed: "High mounted stop light", code: "high_mounted_stop" },
  { printed: "Back-up lamp", code: "back_up_lamp" },
  { printed: "Back-up lamp — Bulb type", code: "back_up_lamp" },
  { printed: "Back-up lights (bulb type)", code: "back_up_lamp" },
  { printed: "Back-up lamp — Without LED stop lamp", code: "back_up_lamp" },
  { printed: "Rear fog lamp", code: "rear_fog" },
  { printed: "Rear fog light", code: "rear_fog" },
  { printed: "Rear fog lamp — Bulb type", code: "rear_fog" },
  { printed: "Rear fog lamp — Truck", code: "rear_fog" },
  { printed: "Licence plate lamp", code: "licence_plate" },
  { printed: "Licence plate lamp — Bulb type", code: "licence_plate" },
  { printed: "Licence plate lamp — Van", code: "licence_plate" },
  { printed: "Licence plate lights", code: "licence_plate" },
  { printed: "License plate lights", code: "licence_plate" },
  // --- side / deck ----------------------------------------------------------------------------------------
  { printed: "Rear wheel lamp", code: "rear_wheel_lamp" },
  { printed: "Rear wheel lamp — Diesel", code: "rear_wheel_lamp" },
  { printed: "Rear wheel lamp — LPG", code: "rear_wheel_lamp" },
  { printed: "Deck side lamp right side (with switch)", code: "deck_side_lamp" },
  { printed: "Deck side lamp left side (door-linked)", code: "deck_side_lamp" },
  { printed: "Interior — Deck side lamp right side (with switch)", code: "deck_side_lamp" },
  // --- inside ---------------------------------------------------------------------------------------------
  { printed: "Room lamp", code: "room_lamp" },
  { printed: "Room lamp — Except LED type", code: "room_lamp" },
  { printed: "Room lamp — Rear interior lamp", code: "room_lamp" },
  { printed: "Room lamp — Diesel, fluorescent", code: "room_lamp" },
  { printed: "Room lamp (center/rear)", code: "room_lamp" },
  { printed: "Rear room lamp", code: "room_lamp" },
  { printed: "Front room lamp / personal lamp", code: "room_lamp" },
  { printed: "Large dome lamp", code: "room_lamp" },
  { printed: "Interior lamp", code: "room_lamp" },
  { printed: "Room lamp — Vanity light", code: "vanity_mirror_lamp" },
  { printed: "Interior — Room lamp (except LED type)", code: "room_lamp" },
  { printed: "Room light", code: "room_lamp" },
  { printed: "Front personal lamp", code: "front_personal_lamp" },
  { printed: "Personal lamp", code: "front_personal_lamp" },
  { printed: "Personal lamp — GX, AX", code: "front_personal_lamp" },
  { printed: "Personal light — ZX", code: "front_personal_lamp" },
  { printed: "Map lamp", code: "front_personal_lamp" },
  { printed: "Front interior lamp / Map lamp", code: "front_personal_lamp" },
  { printed: "Front interior lamp (bulb type) / Personal lamp (bulb type)", code: "front_personal_lamp" },
  { printed: "Interior — Front personal lamp", code: "front_personal_lamp" },
  { printed: "Rear personal lamp", code: "rear_personal_lamp" },
  { printed: "Rear personal lamp — Second seat", code: "rear_personal_lamp" },
  { printed: "Rear interior / personal lamp", code: "rear_personal_lamp" },
  { printed: "Reading lamp", code: "reading_lamp" },
  { printed: "Reading light", code: "reading_lamp" },
  { printed: "Rear interior lamp", code: "rear_interior_lamp" },
  { printed: "Rear interior light — If equipped", code: "rear_interior_lamp" },
  { printed: "Interior — Rear interior lamp", code: "rear_interior_lamp" },
  { printed: "Luggage room lamp", code: "luggage_room_lamp" },
  { printed: "Luggage room lamp (bulb type)", code: "luggage_room_lamp" },
  { printed: "Luggage compartment lamp", code: "luggage_room_lamp" },
  { printed: "Luggage compartment lamp — Except LED type", code: "luggage_room_lamp" },
  { printed: "Luggage compartment light — If equipped", code: "luggage_room_lamp" },
  { printed: "Trunk lamp", code: "luggage_room_lamp" },
  { printed: "Back door lamp", code: "luggage_room_lamp" },
  { printed: "Interior — Luggage compartment lamp (except LED type)", code: "luggage_room_lamp" },
  { printed: "Vanity lamp", code: "vanity_mirror_lamp" },
  { printed: "Vanity mirror lamp", code: "vanity_mirror_lamp" },
  { printed: "Vanity lights — If equipped", code: "vanity_mirror_lamp" },
  { printed: "Door courtesy lamp", code: "door_courtesy_lamp" },
  { printed: "Door courtesy lamp (bulb type)", code: "door_courtesy_lamp" },
  { printed: "Courtesy lamp", code: "door_courtesy_lamp" },
  { printed: "Door courtesy light", code: "door_courtesy_lamp" },
  { printed: "Front door trim illumination", code: "door_courtesy_lamp" },
  { printed: "Step lamp", code: "step_lamp" },
  { printed: "Step light", code: "step_lamp" },
  { printed: "Slide door step lamp", code: "step_lamp" },
  { printed: "Slide door step light", code: "step_lamp" },
  { printed: "Side step illumination", code: "step_lamp" },
  { printed: "Center door step lamp — Diesel", code: "step_lamp" },
  { printed: "Rear seat step lamp (right side)", code: "step_lamp" },
  { printed: "Interior — Rear seat step lamp (right side)", code: "step_lamp" },
  { printed: "Glove box lamp", code: "glove_box_lamp" },
  { printed: "Glove box light", code: "glove_box_lamp" },
  { printed: "Lower glove box lamp", code: "glove_box_lamp" },
  { printed: "Console box lamp", code: "console_illumination" },
  { printed: "Cup holder lamp", code: "console_illumination" },
  { printed: "Centre console illumination — LED downlight", code: "console_illumination" },
  { printed: "Multi tray lamp", code: "console_illumination" },
  { printed: "Ashtray illumination", code: "ashtray_illumination" },
  { printed: "Door mirror illumination", code: "door_mirror_illumination" },
  { printed: "Door mirror foot illumination", code: "door_mirror_illumination" },
  { printed: "Door mirror foot lamp", code: "door_mirror_illumination" },
  { printed: "Door mirror illumination (bulb type)", code: "door_mirror_illumination" },
  { printed: "ドアミラー足元照明", code: "door_mirror_illumination" },
  { printed: "Shift illumination", code: "shift_illumination" },
  { printed: "Shift lever illumination", code: "shift_illumination" },
  { printed: "Shift light", code: "shift_illumination" },
  { printed: "Instrument panel and shift illumination", code: "instrument_panel_illumination" },
  { printed: "Footwell illumination", code: "footwell_illumination" },
  { printed: "Front footwell illumination", code: "footwell_illumination" },
  { printed: "Foot light", code: "footwell_illumination" },
  { printed: "Scuff plate illumination", code: "scuff_plate_illumination" },
  { printed: "Inside handle illumination", code: "inside_handle_illumination" },
  { printed: "Inside door handle illumination", code: "inside_handle_illumination" },
  { printed: "Interior door handle light", code: "inside_handle_illumination" },
  { printed: "Door pocket light", code: "door_pocket_illumination" },
  { printed: "Door pocket illumination", code: "door_pocket_illumination" },
  { printed: "Spot lamp", code: "spot_lamp" },
  { printed: "Spotlight — cars with large dome lamp", code: "spot_lamp" },
  { printed: "Spot lamp — cars with the large dome lamp", code: "spot_lamp" },
  // --- Step C (W-11): the names the live library waited on as unknown_lamp, each with its own position ---------
  // These are the book's own words for a lamp Roam had no position for (5 Dec 2026: 50 values, 20 spellings). Each
  // gets its own position, because a name Roam does not know is never guessed onto a lamp it does know.
  { printed: "Interior", code: "interior_lamp" },
  { printed: "Interior LED lamp — 12V (gasoline, LPG)", code: "interior_lamp" },
  { printed: "Exterior", code: "exterior_lamp" },
  { printed: "LED illumination beam", code: "led_illumination" },
  { printed: "Cargo space lamp", code: "luggage_room_lamp" },
  { printed: "Rear lamp", code: "rear_lamp" },
  { printed: "Tailgate guide lamp", code: "tailgate_guide_lamp" },
  { printed: "Tailgate guide lamp — 15X", code: "tailgate_guide_lamp" },
  { printed: "Front emergency flashing indicator lamp", code: "front_emergency_flasher" },
  { printed: "Side emergency flashing indicator lamp", code: "side_emergency_flasher" },
  { printed: "Rear emergency flashing indicator lamp", code: "rear_emergency_flasher" },
  { printed: "Second seat", code: "second_seat_lamp" },
  { printed: "Third seat", code: "third_seat_lamp" },
  { printed: "Rear seat center armrest lamp", code: "rear_seat_armrest_lamp" },
  { printed: "Rear seat center armrest light", code: "rear_seat_armrest_lamp" },
  { printed: "Heater control panel lamp — 12V (gasoline, LPG)", code: "heater_control_panel_lamp" },
  { printed: "Heater control panel lamp — 24V (diesel)", code: "heater_control_panel_lamp" },
  { printed: "Ornament illumination", code: "ornament_illumination" },
  { printed: "Ornament light", code: "ornament_illumination" },
  // --- 1 Jan 2027: the Honda books' lamps, with the readers' usual misreads ---
  { printed: "アクティブコーナリングライト — ハロゲンバルブ", code: "cornering_lamp" },
  { printed: "Active cornering light — 2.0L vehicles, Halogen bulb", code: "cornering_lamp" },
  { printed: "Accessory lamp", code: "accessory_lamp" },
  { printed: "アクセサリーランプ", code: "accessory_lamp" },
  { printed: "スライドドア開閉灯", code: "step_lamp" },
  { printed: "スライドア開閉灯 — with second seat heater", code: "step_lamp" },
  { printed: "スライドドア・アウターカーテーシーライト", code: "slide_door_outer_lamp" },
  { printed: "サブドア照明灯 — LED sub door lamp equipped cars", code: "sub_door_lamp" },
  { printed: "フロントドア照明灯", code: "door_courtesy_lamp" },
  { printed: "カーゴスペース照明灯", code: "luggage_room_lamp" },
  { printed: "テールゲート照明灯", code: "tailgate_lamp" },
  { printed: "車外ドアハンドルランプ", code: "outside_handle_lamp" },
  { printed: "車内ドアハンドルランプ", code: "inside_handle_illumination" },
  { printed: "助手席アッパーボックス照明灯", code: "upper_box_lamp" },
  { printed: "センターポケットランプ", code: "center_pocket_lamp" },
  { printed: "アンダートレイランプ", code: "under_tray_lamp" },
  { printed: "アンビエントランプ", code: "ambient_lamp" },
  { printed: "後部側方灯", code: "side_marker" },
  { printed: "車暗灯", code: "front_position" },
  { printed: "Second seat lamp / Third seat lamp", code: "second_third_seat_lamp" },
  { printed: "Accessory light / position", code: "front_position" },
  { printed: "Front fog lamp — with cornering light", code: "front_fog" },
  // --- Roam still does not know these: a section word with no lamp, or a lamp the fixed list has no position for ---
  { printed: "Second row", code: null },
] as const;
