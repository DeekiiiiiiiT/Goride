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
 * lamp. Keep in step with private.mm_bulb_family in the SQL and with the core package.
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

/**
 * Batch C4 (6 Dec): a headlamp row whose printed words name no beam is read by its bulb. A halogen headlamp that prints
 * two bulbs, H11 and HB3, prints its low beam and its high beam: those bulb types are made for one beam only. Only the
 * one-beam types are read; a dual bulb (H4) or an LED / discharge unit keeps the lamp as printed. Keep in step with
 * private.mm_beam_by_bulb.
 */
const LOW_BEAM_BULBS = new Set(["H11", "HB4", "9006", "H7"]);
const HIGH_BEAM_BULBS = new Set(["HB3", "9005", "H9"]);
export function beamByBulb(position: string | null | undefined, bulbRef: string | null | undefined): string | null {
  if (position !== "headlamp_low_high") return position ?? null;
  const ref = String(bulbRef ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (LOW_BEAM_BULBS.has(ref)) return "headlamp_low_beam";
  if (HIGH_BEAM_BULBS.has(ref)) return "headlamp_high_beam";
  return position;
}

/**
 * Batch C4: one page that prints a beam-less headlamp twice, once with a low-beam-only bulb (H11) and once with a
 * high-beam-only bulb (HB3), prints its two beams. Each row's lamp words get the beam ("Headlamp — Halogen headlamp, low
 * beam"), so every rule downstream (placement, clash, the writer) files them as two lamps. A page with only one of the
 * two keeps its rows as printed. Rows are returned new; the input is not changed.
 */
export function withBeamsFromBulbs<T extends { kind: string; key: string; appliesTo: string | null; value: unknown }>(rows: T[]): T[] {
  const refOf = (r: T) => String(((r.value ?? {}) as Record<string, unknown>).bulb_ref ?? "");
  const beamless = rows.filter((r) => r.kind === "bulb" && bulbPosition(r.key, r.appliesTo) === "headlamp_low_high");
  const beams = new Set(beamless.map((r) => beamByBulb("headlamp_low_high", refOf(r))));
  if (!beams.has("headlamp_low_beam") || !beams.has("headlamp_high_beam")) return rows;
  return rows.map((r) => {
    if (!beamless.includes(r)) return r;
    const beam = beamByBulb("headlamp_low_high", refOf(r));
    if (beam === "headlamp_low_beam") return { ...r, key: `${r.key}, low beam` };
    if (beam === "headlamp_high_beam") return { ...r, key: `${r.key}, high beam` };
    return r;
  });
}
