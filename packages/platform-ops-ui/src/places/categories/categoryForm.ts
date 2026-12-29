import type { AdminTaxonomy, TaxonomyTable } from "./categoriesFormat";

export type CategoryForm = {
  name: string; parent: string; icon: string; colour: string; circle: string; facilities: string[];
  onPlug: boolean; plugName: string; mapName: string; plugIcon: string; order: string; nothing: string;
  aliases: string; logo: string; types: string[];
  /** What the kind asks for, and where it can be. */
  needsBrand: boolean; brandWord: string; canHost: boolean; canBeAt: boolean; plugAdd: boolean; extras: Extra[];
  /** A facility that is really a place of its own, of this kind. */
  ownType: string;
};
export type Extra = { key: string; title: string; type: "string" | "number" | "boolean" | "array"; /** As it was saved, so nothing in it is lost. */ was?: Record<string, unknown> };
export const EXTRA_TYPES: [Extra["type"], string][] = [["string", "Words"], ["number", "Number"], ["boolean", "Yes or no"], ["array", "A list"]];

/** Codes Roam Plug already knows some filters by. Any other type uses its own name. */
const PLUG_CODE: Record<string, string> = { gas_station: "fuel", mechanic_garage: "mechanic", tyre_shop: "tyre_air", public_restroom: "restroom", toll_plaza: "toll", roadside_assistance: "roadside" };

/** Line icons for the Roam Plug filter buttons (Google's Material Symbols, which Plug draws). */
export const PLUG_ICONS: [string, string][] = [
  ["local_gas_station", "Fuel pump"], ["build", "Wrench"], ["settings", "Gear"], ["tire_repair", "Tyre"], ["local_car_wash", "Car wash"], ["wc", "Restroom"], ["toll", "Toll"], ["sos", "SOS"],
  ["restaurant", "Fork and knife"], ["fastfood", "Burger"], ["local_cafe", "Cup"], ["local_bar", "Drink"], ["shopping_cart", "Cart"], ["storefront", "Shop"], ["hardware", "Tools"], ["local_pharmacy", "Pharmacy"],
  ["local_hospital", "Hospital"], ["local_police", "Police"], ["local_atm", "Cash"], ["ev_station", "Charger"], ["local_parking", "Parking"], ["directions_bus", "Bus"], ["hotel", "Bed"], ["beach_access", "Beach"],
];

export const GROUP_COLOURS: [string, string][] = [["#ffe6cc", "Orange"], ["#d5e8d4", "Green"], ["#fff2cc", "Yellow"], ["#f8cecc", "Red"], ["#e1d5e7", "Purple"], ["#dae8fc", "Blue"], ["#d0f0ec", "Teal"], ["#fce0ef", "Pink"], ["#e1e2ed", "Grey"]];

export const slugOf = (name: string) => name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " and ").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/** The next free number: groups are 1, 2, 3; categories are 1.1, 1.2 inside their group. Retired ones still count. */
export function nextCode(tree: AdminTaxonomy, table: "category_group" | "category", group = ""): string {
  const used = table === "category_group" ? tree.groups.map((row) => row.code) : tree.categories.filter((row) => row.code.startsWith(`${group}.`)).map((row) => row.code.slice(group.length + 1));
  const next = Math.max(0, ...used.map(Number).filter(Number.isFinite)) + 1;
  return table === "category_group" ? String(next) : `${group}.${next}`;
}

export function startForm(tree: AdminTaxonomy, table: TaxonomyTable, id: string | null): CategoryForm {
  const form: CategoryForm = { name: "", parent: "", icon: "", colour: GROUP_COLOURS[0][0], circle: "50", facilities: [], onPlug: false, plugName: "", mapName: "", plugIcon: "", order: "", nothing: "", aliases: "", logo: "", types: [], needsBrand: false, brandWord: "", canHost: true, canBeAt: true, plugAdd: false, extras: [], ownType: "" };
  if (table === "category_group") { const row = tree.groups.find((one) => one.code === id); if (row) return { ...form, name: row.label, icon: row.icon || "", colour: row.colour }; }
  if (table === "category") { const row = tree.categories.find((one) => one.code === id); if (row) return { ...form, name: row.label, icon: row.icon || "", parent: row.group_code }; }
  if (table === "facility_type") { const row = tree.facilityTypes.find((one) => one.slug === id); if (row) return { ...form, name: row.label, icon: row.icon || "", parent: row.category_code, ownType: row.own_type || "" }; }
  if (table === "brand") { const row = tree.brands.find((one) => one.id === id); return row ? { ...form, name: row.name, aliases: (row.aliases || []).join(", "), logo: row.logo_url || "", types: row.place_types || [] } : { ...form, types: ["gas_station"] }; }
  if (table === "place_type") {
    const row = tree.placeTypes.find((one) => one.slug === id);
    if (row) return { ...form, name: row.label, icon: row.icon || "", parent: row.category_code, circle: String(row.default_geofence_m), facilities: row.default_facilities || [], onPlug: row.in_plug, plugName: row.plug_label || "", mapName: row.plug_map_label || "", plugIcon: row.grid_icon || "", order: row.grid_sort == null ? "" : String(row.grid_sort), nothing: row.empty_hint || "",
      needsBrand: Boolean(row.needs_brand), brandWord: row.brand_label || "", canHost: row.can_host !== false, canBeAt: row.can_be_at !== false, plugAdd: Boolean(row.plug_add),
      extras: Object.entries(row.attribute_schema?.properties || {}).map(([key, field]) => ({ key, title: field.title || key, type: field.type === "integer" ? "number" : (field.type as Extra["type"]) || "string", was: field })) };
  }
  return form;
}

/** Turning the filter on fills what Roam Plug needs, so nothing shows blank there. */
export function turnOnPlug(tree: AdminTaxonomy, form: CategoryForm): CategoryForm {
  const name = form.name.trim();
  const order = Math.max(0, ...tree.placeTypes.map((row) => row.grid_sort || 0)) + 1;
  return { ...form, onPlug: true, plugName: form.plugName || name, mapName: form.mapName || name, order: form.order || String(order), nothing: form.nothing || (name ? `No ${name.toLowerCase()} mapped near you yet` : "") };
}

/** The extra facts, in the shape they are kept in. A field that was there keeps its own name inside. */
function extraSchema(extras: Extra[]) {
  const taken = new Set(extras.map((row) => row.key).filter(Boolean));
  const rows = extras.filter((row) => row.title.trim()).map((row) => {
    let key = row.key || slugOf(row.title);
    if (!row.key) { for (let n = 2; taken.has(key); n++) key = `${slugOf(row.title)}_${n}`; taken.add(key); }
    const same = row.was && (row.was.type === row.type || (row.was.type === "integer" && row.type === "number"));
    return [key, { ...(same ? row.was : { type: row.type, ...(row.type === "array" ? { items: { type: "string" } } : {}) }), title: row.title.trim() }] as const;
  });
  return rows.length ? { properties: Object.fromEntries(rows) } : {};
}

const list = (text: string) => text.split(",").map((word) => word.trim()).filter(Boolean);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What is missing or wrong, in the owner's words. Empty = fine to save. */
export function formProblem(tree: AdminTaxonomy, table: TaxonomyTable, id: string | null, form: CategoryForm): string {
  const name = form.name.trim();
  if (!name || !slugOf(name)) return "Type a name";
  if (!id) {
    const slug = slugOf(name);
    const rows = table === "category_group" ? tree.groups : table === "category" ? tree.categories : table === "place_type" ? tree.placeTypes : table === "facility_type" ? tree.facilityTypes : tree.brands;
    const taken = rows.find((row) => row.slug === slug);
    if (taken) return taken.active ? "That name is already on the list" : "That name is in Retired. Restore it there";
  }
  if (table !== "category_group" && table !== "brand" && !form.parent) return "Choose where it sits";
  if (table === "place_type") {
    const circle = Number(form.circle);
    if (!Number.isInteger(circle) || circle < 10 || circle > 2000) return "The circle must be 10 to 2000 m";
    if (form.onPlug && (!form.plugName.trim() || !form.mapName.trim())) return "Type the names Roam Plug shows";
    if (form.onPlug && !form.plugIcon) return "Choose the Roam Plug icon";
    if (form.onPlug && !/^\d{1,3}$/.test(form.order.trim())) return "Type the order as a number";
  }
  if (table === "place_type" && form.extras.some((row) => !slugOf(row.title))) return "Name every extra detail";
  if (table === "brand" && form.logo.trim() && !/^https:\/\/\S+$/.test(form.logo.trim())) return "The logo link must start with https://";
  return "";
}

/** Only what changed (or everything filled in, for a new one), in the server's words. */
export function saveBody(tree: AdminTaxonomy, table: TaxonomyTable, id: string | null, first: CategoryForm, form: CategoryForm): Record<string, unknown> {
  const slug = id && table === "place_type" ? id : slugOf(form.name);
  const words = (f: CategoryForm): Record<string, unknown> => {
    if (table === "brand") return { name: f.name.trim(), aliases: list(f.aliases), logo_url: f.logo.trim(), place_types: f.types };
    const all: Record<string, unknown> = { label: f.name.trim(), icon: f.icon };
    if (table === "category_group") return { ...all, colour: f.colour };
    if (table === "category") return { ...all, group_code: f.parent };
    if (table === "facility_type") return { ...all, category_code: f.parent, own_type: f.ownType };
    return {
      ...all, category_code: f.parent, default_geofence_m: Number(f.circle), default_facilities: f.facilities,
      plug_chip: f.onPlug ? tree.placeTypes.find((row) => row.slug === slug)?.plug_chip || PLUG_CODE[slug] || slug : "",
      plug_label: f.plugName.trim(), plug_map_label: f.mapName.trim(), grid_icon: f.plugIcon, grid_sort: f.order.trim(), empty_hint: f.nothing.trim(),
      needs_brand: f.needsBrand, brand_label: f.brandWord.trim(), can_host: f.canHost, can_be_at: f.canBeAt, plug_add: f.plugAdd, attribute_schema: extraSchema(f.extras),
    };
  };
  const now = words(form);
  if (id) { const before = words(first); return Object.fromEntries(Object.entries(now).filter(([key, value]) => !same(value, before[key]))); }
  if (table === "category_group") return { ...now, slug, code: nextCode(tree, "category_group") };
  if (table === "category") return { ...now, slug, code: nextCode(tree, "category", form.parent) };
  return { ...now, slug };
}
