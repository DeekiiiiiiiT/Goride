import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BULB_POSITIONS,
  BULB_POSITION_GROUPS,
  BULB_POSITION_SPELLINGS,
  bulbFittingWords,
  bulbPosition,
  bulbPositionGroupOf,
  bulbPositionName,
  bulbPositionOf,
  lampText,
} from "./bulbPosition";
// The fleet-server copy of the same mapping (the reader imports that one, not this package).
import {
  bulbPosition as serverBulbPosition,
  BULB_POSITIONS as SERVER_BULB_POSITIONS,
} from "../../../supabase/functions/_fleet-server/bulb_position";

const CHECK_SQL = new URL("../../../supabase/tests/mm_step4b_bulbs_CHECK.sql", import.meta.url);

describe("bulb positions (G9-1)", () => {
  it("is a fixed list with one row per code, inside the four groups, in a stable order", () => {
    const codes = BULB_POSITIONS.map((p) => p.code);
    expect(new Set(codes).size).toBe(codes.length);
    const groups = new Set(BULB_POSITIONS.map((p) => p.group));
    expect([...groups].sort()).toEqual(["inside", "outside_front", "outside_rear", "outside_side"]);
    // sort values are unique and ascending inside the list
    const sorts = BULB_POSITIONS.map((p) => p.sort);
    expect(new Set(sorts).size).toBe(sorts.length);
    expect([...sorts].sort((a, b) => a - b)).toEqual(sorts);
    expect(BULB_POSITION_GROUPS.map((g) => g.group).sort()).toEqual([...groups].sort());
    for (const p of BULB_POSITIONS) expect(p.name.trim().length).toBeGreaterThanOrEqual(3);
  });

  it("reads a code back as itself (so a row already filed under a code is never an unknown lamp)", () => {
    for (const p of BULB_POSITIONS) {
      expect(bulbPosition(p.code, null)).toBe(p.code);
      expect(bulbPosition(p.code.toUpperCase(), null)).toBe(p.code);
    }
  });
});

describe("bulb position mapping (G9-2)", () => {
  it("maps every real spelling in the shared table", () => {
    const wrong: string[] = [];
    for (const row of BULB_POSITION_SPELLINGS) {
      const got = bulbPosition(row.printed, null);
      if (got !== row.code) wrong.push(`${row.printed} -> ${String(got)} (expected ${String(row.code)})`);
    }
    expect(wrong).toEqual([]);
  });

  it("is the same mapping the fleet server reads pages with", () => {
    expect(SERVER_BULB_POSITIONS).toEqual(BULB_POSITIONS);
    const wrong: string[] = [];
    for (const row of BULB_POSITION_SPELLINGS) {
      const core = bulbPosition(row.printed, null);
      const server = serverBulbPosition(row.printed, null);
      if (core !== server) wrong.push(`${row.printed}: core ${String(core)} / server ${String(server)}`);
    }
    expect(wrong).toEqual([]);
  });

  it("never lets a fitting word pick the position", () => {
    // same lamp, different fitting: one code
    expect(bulbPosition("Headlamp — Halogen headlamp", null)).toBe(bulbPosition("Headlamp — Discharge headlamp", null));
    expect(bulbPosition("Rear turn signal", null)).toBe(bulbPosition("Rear turn signal — Bulb type", null));
    expect(bulbPosition("Licence plate lamp", null)).toBe(bulbPosition("Licence plate lamp — Truck", null));
    expect(bulbPosition("Room lamp", null)).toBe(bulbPosition("Room lamp — Except LED type", null));
    // the beam does pick it
    expect(bulbPosition("Headlamp — Halogen headlamp, low beam", null)).not.toBe(
      bulbPosition("Headlamp — Halogen headlamp, high beam", null),
    );
    // a printed bulb type is not part of the lamp
    expect(bulbPosition("Headlamp low beam (halogen headlamp, bulb type H11)", null)).toBe("headlamp_low_beam");
    expect(bulbPosition("Headlamp — High beam (bulb type: HB3)", null)).toBe("headlamp_high_beam");
  });

  it("keeps a combined lamp's own code, and names a turn signal by the lamp the row starts with", () => {
    expect(bulbPosition("Stop/tail lamp", null)).toBe("stop_tail");
    expect(bulbPosition("Stop lamp", null)).toBe("stop_lamp");
    expect(bulbPosition("Tail lamp", null)).toBe("tail_lamp");
    expect(bulbPosition("Side turn signal — Front/side turn signal/hazard", null)).toBe("side_turn_signal");
    expect(bulbPosition("Front turn signal — Front/side turn signal/hazard", null)).toBe("front_turn_signal");
    expect(bulbPosition("High mounted stop lamp", null)).toBe("high_mounted_stop");
  });

  it("answers null for a lamp Roam does not know, and never guesses", () => {
    expect(bulbPosition("Masthead lantern XZ", null)).toBeNull();
    expect(bulbPosition("", null)).toBeNull();
    expect(bulbPosition(null, null)).toBeNull();
    // a section word with no lamp in it is not a lamp either
    expect(bulbPosition("Second row", null)).toBeNull();
  });

  it("Step C (W-11): every lamp name the live library waited on has its own position", () => {
    expect(bulbPosition("Interior", null)).toBe("interior_lamp");
    expect(bulbPosition("Interior LED lamp — 12V (gasoline, LPG)", null)).toBe("interior_lamp");
    expect(bulbPosition("Exterior", null)).toBe("exterior_lamp");
    expect(bulbPosition("LED illumination beam", null)).toBe("led_illumination");
    expect(bulbPosition("Cargo space lamp", null)).toBe("luggage_room_lamp");
    expect(bulbPosition("Rear lamp", null)).toBe("rear_lamp");
    expect(bulbPosition("Tailgate guide lamp", null)).toBe("tailgate_guide_lamp");
    expect(bulbPosition("Tailgate guide lamp — 15X", null)).toBe("tailgate_guide_lamp");
    expect(bulbPosition("Front emergency flashing indicator lamp", null)).toBe("front_emergency_flasher");
    expect(bulbPosition("Side emergency flashing indicator lamp", null)).toBe("side_emergency_flasher");
    expect(bulbPosition("Rear emergency flashing indicator lamp", null)).toBe("rear_emergency_flasher");
    expect(bulbPosition("Second seat", null)).toBe("second_seat_lamp");
    expect(bulbPosition("Third seat", null)).toBe("third_seat_lamp");
    expect(bulbPosition("Rear seat center armrest lamp", null)).toBe("rear_seat_armrest_lamp");
    expect(bulbPosition("Heater control panel lamp — 24V (diesel)", null)).toBe("heater_control_panel_lamp");
    expect(bulbPosition("Ornament light", null)).toBe("ornament_illumination");
  });

  it("Step C (W-06): the lamp's own words pick the position, the words after them never do", () => {
    // Before, the fitting words were read first, so a fog lamp with a turn signal in its words became a turn signal.
    expect(bulbPosition("Front fog lamp — with door mirror turn signal", null)).toBe("front_fog");
    expect(bulbPosition("Front position / clearance lamp — with fog lights", null)).toBe("front_position");
    expect(bulbPosition("Interior — Deck side lamp right side (with switch)", null)).toBe("deck_side_lamp");
    expect(bulbPosition("Interior — Rear interior lamp", null)).toBe("rear_interior_lamp");
    // the beam of the same lamp still picks the beam
    expect(bulbPosition("Headlamp — LED headlamp, low beam", null)).toBe("headlamp_low_beam");
    expect(bulbPosition("Headlamp — LED headlamp, high beam", null)).toBe("headlamp_high_beam");
    expect(bulbPosition("Headlamp — Halogen headlamp", null)).toBe("headlamp_low_high");
    // one lamp, two versions: the same position, told apart by their labels (mm_spec_label_for in the database)
    expect(bulbPosition("Headlamp — Halogen headlamp, low beam", null)).toBe(
      bulbPosition("Headlamp — LED headlamp, low beam", null),
    );
  });

  it("reads the fitting words of a printed name as the note", () => {
    expect(lampText("Headlamp — Halogen headlamp-equipped vehicles", null)).toBe(" headlamp halogen headlamp equipped vehicles ");
    expect(bulbFittingWords("Headlamp — Halogen headlamp-equipped vehicles", null)).toBe("Halogen headlamp-equipped vehicles");
    expect(bulbFittingWords("Rear turn signal", null)).toBe("");
  });

  it("names a code for the screen, and shows an unknown code as stored", () => {
    expect(bulbPositionName("licence_plate")).toBe("Licence plate lamp");
    expect(bulbPositionName("not_a_lamp")).toBe("not_a_lamp");
    expect(bulbPositionOf("stop_tail")?.group).toBe("outside_rear");
    expect(bulbPositionGroupOf("headlamp_low_beam")).toBe("outside_front");
    expect(bulbPositionGroupOf("nope")).toBeNull();
  });
});

describe("the shared spelling table is the one the SQL check proves", () => {
  it("has the same rows as supabase/tests/mm_step4b_bulbs_CHECK.sql", () => {
    const sql = readFileSync(CHECK_SQL, "utf8");
    // The block in the check file:  ('Printed name', 'code')  /  ('Printed name', NULL)
    const block = /-- BEGIN SHARED SPELLINGS([\s\S]*?)-- END SHARED SPELLINGS/.exec(sql);
    expect(block, "the check file must carry the shared spellings block").not.toBeNull();
    const rows = [...block![1].matchAll(/\(\s*'((?:[^']|'')*)'\s*,\s*(NULL|'(?:[^']|'')*')\s*\)/g)].map((m) => ({
      printed: m[1].replace(/''/g, "'"),
      code: m[2] === "NULL" ? null : m[2].slice(1, -1).replace(/''/g, "'"),
    }));
    expect(rows.length).toBeGreaterThan(100);
    expect(rows).toEqual(BULB_POSITION_SPELLINGS.map((r) => ({ printed: r.printed, code: r.code })));
  });
});
