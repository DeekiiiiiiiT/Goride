const PART_ICON_MAP: Record<string, string> = {
  belt: "cable",
  brakes: "album",
  brake: "album",
  droplet: "water_drop",
  gauge: "speed",
  gears: "settings",
  hub: "radio_button_unchecked",
  lightbulb: "lightbulb",
  oil: "water_drop",
  oil_barrel: "oil_barrel",
  rotate: "360",
  spark: "bolt",
  straighten: "straighten",
  suspension: "swap_driving_apps",
  thermometer: "thermometer",
  tires: "tire_repair",
  tire: "tire_repair",
  wind: "air",
  wipers: "water_drop",
  wiper: "water_drop",
  upload: "upload",
  share: "share",
  filter: "filter_alt",
  wrench: "build",
};

export function partIconKey(iconKey?: string | null): string {
  const k = String(iconKey ?? "")
    .trim()
    .toLowerCase()
    .replace(/-/g, "_");
  if (!k) return "build";
  return PART_ICON_MAP[k] ?? "build";
}
