import type { TaxonomyTable } from "../categories/categoriesFormat";

/**
 * One icon per thing, the same everywhere in Places (factory design rules 30–33).
 * Names are the colour picture files in apps/admin/public/icons/places. No stand-in: a new item without
 * its own picture gets null, and the screen shows a dashed "no icon yet" tile.
 */
const GROUPS: Record<string, string> = {
  road_auto: "automobile",
  food_drink: "fork-and-knife-with-plate",
  retail: "shopping-bags",
  services: "police-car-light",
  travel_nature: "desert-island",
};

const CATEGORIES: Record<string, string> = {
  fuel_energy: "high-voltage",
  vehicle_maintenance: "hammer-and-wrench",
  roadside_emergency: "warning",
  driver_facilities: "seat",
  quick_bites: "french-fries",
  dining: "pot-of-food",
  social: "clinking-beer-mugs",
  convenience_groceries: "basket",
  markets_produce: "leafy-green",
  specialty_hardware_pharmacy: "hammer",
  emergency_public_safety: "shield",
  financial: "money-bag",
  admin_postal_civic: "classical-building",
  attractions_nature: "national-park",
  accommodation: "bed",
  transit_hubs_tolls: "motorway",
};

const PLACE_TYPES: Record<string, string> = {
  gas_station: "fuel-pump",
  fast_food: "hamburger",
  supermarket: "shopping-cart",
  hospital: "hospital",
  beach: "beach-with-umbrella",
  toll_plaza: "construction",
  hotel: "hotel",
  hardware_store: "toolbox",
  police_station: "police-car",
  bus_terminal: "bus",
  transport_centre: "office-building",
  mechanic_garage: "wrench",
  pharmacy: "pill",
  parts_store: "nut-and-bolt",
  car_wash: "soap",
  tyre_shop: "wheel",
  roadside_assistance: "sos-button",
  public_restroom: "toilet",
  taxi_stand: "taxi",
  bus_stop: "bus-stop",
  parking: "p-button",
  restaurant: "fork-and-knife-with-plate",
  atm: "atm-sign",
  shop: "shopping-bags",
  other_place: "round-pushpin",
};

const FACILITIES: Record<string, string> = {
  fuel_pump: "fuel-pump",
  ev_charger: "electric-plug",
  air_water: "droplet",
  wheel_alignment: "triangular-ruler",
  battery_service: "battery",
  diagnostics: "laptop",
  auto_parts: "nut-and-bolt",
  restroom: "toilet",
  changing_room: "t-shirt",
  food: "sandwich",
  drive_through: "takeout-box",
  walk_up_window: "window",
  dine_in: "chair",
  restaurant: "spaghetti",
  bar: "tropical-drink",
  convenience_store: "convenience-store",
  fresh_produce: "red-apple",
  frozen_chilled: "snowflake",
  liquor: "wine-glass",
  lottery: "ticket",
  pharmacy: "pill",
  prescription: "clipboard",
  cosmetics: "lipstick",
  mobile_topup: "mobile-phone",
  tool_rental: "carpentry-saw",
  locksmith: "key",
  building_supplies: "brick",
  emergency_dept: "hospital",
  ambulance_bay: "ambulance",
  lab_diagnostics: "microscope",
  first_aid: "adhesive-bandage",
  reports_desk: "memo",
  emergency_phone: "telephone",
  emergency_shelter: "tent",
  lifeguard: "ring-buoy",
  atm: "atm-sign",
  bill_payment: "receipt",
  pool: "water-wave",
  wifi: "antenna-bars",
  parking: "p-button",
  airport_shuttle: "minibus",
  taxi_stand: "taxi",
  ttag_topup: "credit-card",
  toll_booth: "construction",
};

export const KIND_ICON: Record<TaxonomyTable, string> = {
  category_group: "card-index-dividers",
  category: "file-folder",
  place_type: "round-pushpin",
  facility_type: "bellhop-bell",
  brand: "label",
};

/** Everything in the section that is not a place type, category or facility. */
export const WORK_ICON = {
  places: "round-pushpin",
  verified: "check-mark-button",
  waiting: "hourglass-not-done",
  pinChecked: "bullseye",
  onPlug: "globe-with-meridians",
  attention: "warning",
  review: "inbox-tray",
  newPlace: "new-button",
  foundByApps: "satellite-antenna",
  facilityChange: "bellhop-bell",
  borderDraft: "pencil",
  mapFile: "package",
  quality: "trophy",
  brand: "label",
  rushArea: "motor-scooter",
  phone: "telephone-receiver",
  sign: "compass",
  allDone: "party-popper",
  noConnection: "electric-plug",
  noMatch: "magnifying-glass-tilted-left",
} as const;

/** Areas by level: 0 country, 1 parish, 2 town, 3 community. */
export const AREA_ICON = ["globe-showing-americas", "church", "cityscape", "houses", "house"] as const;

export const PIN_ICON: Record<string, string> = {
  pin: "triangular-flag",
  town_centre: "fountain",
  landmark: "glowing-star",
  junction: "vertical-traffic-light",
};

/** Tile colours of the five groups, for places whose group colour isn't loaded. */
export const GROUP_TINT: Record<string, string> = { road_auto: "#ffe6cc", food_drink: "#d5e8d4", retail: "#fff2cc", services: "#f8cecc", travel_nature: "#e1d5e7" };
const TYPE_GROUP: Record<string, string> = {
  gas_station: "road_auto", mechanic_garage: "road_auto", parts_store: "road_auto", car_wash: "road_auto", tyre_shop: "road_auto", roadside_assistance: "road_auto", public_restroom: "road_auto",
  fast_food: "food_drink", supermarket: "retail", hardware_store: "retail", pharmacy: "retail",
  hospital: "services", police_station: "services",
  taxi_stand: "travel_nature", bus_stop: "travel_nature", parking: "travel_nature", restaurant: "food_drink", atm: "services", shop: "retail", other_place: "services",
  beach: "travel_nature", hotel: "travel_nature", bus_terminal: "travel_nature", transport_centre: "travel_nature", toll_plaza: "travel_nature",
};
const tints = new Map<string, string>();
export const typeTint = (slug: string): string | undefined => tints.get(slug) || GROUP_TINT[TYPE_GROUP[slug] || ""];

export const PLACE_ICONS = {
  category_group: GROUPS,
  category: CATEGORIES,
  place_type: PLACE_TYPES,
  facility_type: FACILITIES,
};

const chosen = new Map<string, string>();
type Row = { slug?: string; icon?: string | null };
type Lists = { groups: (Row & { code: string; colour: string })[]; categories: (Row & { code: string; group_code: string })[]; placeTypes: (Row & { slug: string; category_code: string })[]; facilityTypes: Row[] };

/** Call whenever the lists arrive: from then on every screen shows the owner's own pictures and group colours. */
export function rememberPictures<T extends Lists>(lists: T): T {
  chosen.clear();
  tints.clear();
  for (const [table, rows] of [["category_group", lists.groups], ["category", lists.categories], ["place_type", lists.placeTypes], ["facility_type", lists.facilityTypes]] as const) {
    for (const row of rows || []) if (row.slug && row.icon && /^[a-z0-9-]+$/.test(row.icon)) chosen.set(`${table}:${row.slug}`, row.icon);
  }
  for (const type of lists.placeTypes || []) {
    const group = lists.categories?.find((row) => row.code === type.category_code)?.group_code;
    const colour = lists.groups?.find((row) => row.code === group)?.colour;
    if (colour) tints.set(type.slug, colour);
  }
  return lists;
}

/** The picture for one row, found by its slug: the owner's choice, else the built-in one. Null = nobody has picked one yet. */
export function iconFor(table: keyof typeof PLACE_ICONS, slug: string): string | null {
  const own = chosen.get(`${table}:${slug}`);
  if (own) return own;
  const set = PLACE_ICONS[table];
  return Object.prototype.hasOwnProperty.call(set, slug) ? set[slug] : null;
}

export const iconUrl = (name: string) => `/icons/places/${name}.svg`;
