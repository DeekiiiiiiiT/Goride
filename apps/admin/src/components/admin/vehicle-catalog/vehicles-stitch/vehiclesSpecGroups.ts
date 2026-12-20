export type SpecGroupId = "fluids" | "wipers_lights" | "tyres" | "battery" | "brakes";

export type SpecGroupDef = {
  id: SpecGroupId;
  title: string;
  icon: string;
  /** Group dot colour (same in light and dark). */
  dot: string;
  keys: string[];
};

/** All catalog spec rows for the car page Specs tab (+ front/rear brakes from vehicle_catalog columns). */
export const VEHICLE_SPEC_GROUP_DEFS: SpecGroupDef[] = [
  {
    id: "fluids",
    title: "Fluids",
    icon: "opacity",
    dot: "#6d4aff",
    keys: [
      "engine_oil_grade",
      "engine_oil_capacity_with_filter_l",
      "transmission_fluid",
      "coolant_type",
      "brake_fluid",
    ],
  },
  {
    id: "wipers_lights",
    title: "Wipers and lights",
    icon: "lightbulb",
    dot: "#e11d48",
    keys: [
      "wiper_driver_mm",
      "wiper_passenger_mm",
      "wiper_rear_mm",
      "wiper_connector",
      "headlight_low_bulb",
      "headlight_high_bulb",
      "tail_bulb",
      "indicator_bulb",
      "fog_bulb",
    ],
  },
  {
    id: "tyres",
    title: "Tyres",
    icon: "tire_repair",
    dot: "#6d4aff",
    keys: ["tire_size"],
  },
  {
    id: "battery",
    title: "Battery",
    icon: "battery_charging_full",
    dot: "#6d4aff",
    keys: ["battery_jis", "battery_type"],
  },
  {
    id: "brakes",
    title: "Brakes",
    icon: "disc_full",
    dot: "#e11d48",
    keys: ["front_brakes", "rear_brakes"],
  },
];

/** How many spec rows the car page has (the real total for "not on file"; never a typed-in number). */
export const SPEC_ROW_TOTAL = VEHICLE_SPEC_GROUP_DEFS.reduce((n, g) => n + g.keys.length, 0);

export function specSourcePill(reach: string | null | undefined): string {
  const r = (reach ?? "").toLowerCase();
  if (!r || r === "variant") return "This car";
  if (r.includes("engine")) return "Every car with this engine";
  if (r.includes("platform")) return "All on this platform";
  return "This car";
}

export function allSpecKeysOrdered(): string[] {
  return VEHICLE_SPEC_GROUP_DEFS.flatMap((g) => g.keys);
}
