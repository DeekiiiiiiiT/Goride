import Papa from "papaparse";

export type RegisterRow = {
  id: string;
  name: string;
  place_type: string;
  type_label?: string | null;
  match_profile?: string | null;
  address?: string | null;
  plus_code?: string | null;
  town_name?: string | null;
  parish_name?: string | null;
  status?: string | null;
  pin_state?: string | null;
  geofence_display?: number | null;
  geofence_override?: boolean | null;
  facility_count?: number | null;
  brand_name?: string | null;
  brand_id?: string | null;
  updated_at?: string | null;
  phone?: string | null;
  pin_unchecked?: boolean | null;
  hidden?: boolean | null;
  no_brand?: boolean | null;
  no_phone?: boolean | null;
  parish_text_mismatch?: boolean | null;
  outside_jamaica?: boolean | null;
  lat?: number | null;
  lng?: number | null;
  source?: string | null;
};

const STATUS_LABEL: Record<string, string> = {
  verified: "Verified",
  pending: "Waiting",
  learnt: "Found by apps",
  rejected: "Rejected",
  duplicate: "Duplicate",
  closed: "Closed",
  anomaly: "Problem",
  not_a_station: "Not a station",
};

const GRADE_LABEL: Record<string, string> = {
  e10_87: "Gasolene 87",
  e10_90: "Gasolene 90",
  diesel: "Auto diesel",
  ulsd: "Ultra low sulfur",
};

export function titleCaseName(name: string) {
  return name.toLowerCase().replace(/(^|[^a-z0-9'’])([a-z])/g, (_, before, letter) => before + letter.toUpperCase());
}

export function stripLeadingPlusCode(address: string) {
  return address.replace(/^[23456789CFGHJMPQRVWX]{4}\+[23456789CFGHJMPQRVWX]{2,3}\s*/i, "").trim();
}

export function locationLine(row: Pick<RegisterRow, "address" | "town_name" | "parish_name">) {
  const street = stripLeadingPlusCode(row.address || "").replace(/^[\s,]+/, "").trim();
  return [street, row.town_name, row.parish_name].filter(Boolean).join(" · ");
}

export function statusLabel(status: string | null | undefined) {
  return STATUS_LABEL[String(status || "")] || titleCaseName(String(status || "Waiting"));
}

export function issueChips(row: RegisterRow) {
  const chips: string[] = [];
  if (row.pin_unchecked || row.pin_state === "unchecked") chips.push("Unchecked");
  if (row.no_brand) chips.push("No brand");
  if (row.no_phone) chips.push("No phone");
  if (row.parish_text_mismatch) chips.push(`${areaWord()} doesn't match address`);
  if (row.outside_jamaica) chips.push(outsideLine());
  return chips;
}

export function gradeLabel(grade: string) {
  return GRADE_LABEL[grade] || grade;
}

export type CountryBox = { code: string; name: string; min_lat: number | null; max_lat: number | null; min_lng: number | null; max_lng: number | null; money_sign?: string | null; time_zone?: string | null; area_name?: string | null; area_name_plural?: string | null; areas?: string[] | null };
let boxes: CountryBox[] = [{ code: "JM", name: "Jamaica", min_lat: 17.6, max_lat: 18.6, min_lng: -78.5, max_lng: -76.1 }];
/** Every country in Dominion, live or being built. Call when the lists arrive. */
export function rememberCountries(list?: CountryBox[]) {
  const whole = (list || []).filter((c) => c.min_lat != null && c.max_lat != null && c.min_lng != null && c.max_lng != null);
  if (whole.length) boxes = whole;
}
const boxAt = (lat: number | null, lng: number | null) => (lat == null || lng == null ? undefined : boxes.find((c) => lat >= c.min_lat! && lat <= c.max_lat! && lng >= c.min_lng! && lng <= c.max_lng!));
export const inBox = (c: CountryBox, at: { lat: number; lng: number }) => c.min_lat != null && c.max_lat != null && c.min_lng != null && c.max_lng != null && at.lat >= c.min_lat && at.lat <= c.max_lat && at.lng >= c.min_lng && at.lng <= c.max_lng;
export function pinPlaced(lat: number | null, lng: number | null) {
  return Boolean(boxAt(lat, lng));
}
/** The country a pin is in, else the one asked for, else the first. */
export const countryFor = (lat: number | null, lng: number | null, code?: string) => boxAt(lat, lng) || boxes.find((c) => c.code === code) || boxes[0];
export const outsideLine = () => (boxes.length === 1 ? `Outside ${boxes[0].name}` : "Outside every country here");
/** The first area under a country: "Parish" here. With more than one country they may not agree, so "Area". */
const one = (word: (c: CountryBox) => string | null | undefined, plain: string) => { const all = [...new Set(boxes.map((c) => word(c) || plain))]; return all.length === 1 ? all[0] : plain; };
export const areaWord = () => one((c) => c.area_name, "Area");
export const areaWords = () => one((c) => c.area_name_plural, "Areas");
export const areaNames = () => [...new Set(boxes.flatMap((c) => c.areas || []))].sort((a, b) => a.localeCompare(b));
export const countryName = (code: string | null | undefined) => boxes.find((c) => c.code === code)?.name || "";
export const moneySign = (code: string | null | undefined) => (boxes.find((c) => c.code === code) || boxes[0]).money_sign || "$";
/** One country: its own day. More than one: the day where staff are. */
const zone = () => (boxes.length === 1 ? boxes[0].time_zone || "America/Jamaica" : undefined);

export function facilitiesAfterTypeChange(existing: string[], defaults: string[]) {
  const next = [...existing];
  for (const slug of defaults) {
    if (!next.includes(slug)) next.push(slug);
  }
  return next;
}

/** "22 Dec" there, with the year when it isn't this year. */
export function formatUpdated(value: string | null | undefined) {
  if (!value || Number.isNaN(Date.parse(value))) return "—";
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone(), day: "numeric", month: "short", year: "numeric" }).formatToParts(new Date(value)).map((p) => [p.type, p.value]));
  const year = parts.year === new Intl.DateTimeFormat("en-US", { timeZone: zone(), year: "numeric" }).format(new Date()) ? "" : ` ${parts.year}`;
  return `${parts.day} ${parts.month}${year}`;
}

export function formatWhen(value: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone(), weekday: "short", hour: "numeric", minute: "2-digit" }).formatToParts(new Date(value)).map((p) => [p.type, p.value]));
  return `${parts.weekday} ${formatUpdated(value)}, ${parts.hour}:${parts.minute} ${parts.dayPeriod}`;
}

export const areaLine = (row: { town_name?: string | null; parish_name?: string | null }) => [row.town_name, row.parish_name].filter(Boolean).join(", ") || "No area yet";

export const SOURCE_LABEL: Record<string, string> = { manual: "Roam staff", fleet: "Roam Fleet", plug: "Roam Plug", import: "A file" };

/** Metres between two pins. */
export function metresApart(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return Math.round(12742000 * Math.asin(Math.sqrt(h)));
}

export const distanceLabel = (metres: number) => (metres < 1000 ? `${Math.round(metres)} m` : `${(metres / 1000).toFixed(1)} km`);

export type Fix = "brand" | "pin" | "edit" | "join" | null;

/** What a kind calls its brand ("Bank" for an ATM), so "not ready" can offer to pick one. */
const brandWords = new Set<string>();
export function rememberBrandWords(words: (string | null | undefined)[]) { for (const word of words) if (word) brandWords.add(word); }

/** The server's "not ready" list, in plain words, each with the step that fixes it. */
export function notReady(missing: string[]): { text: string; fix: Fix; button: string }[] {
  return missing.map((item) => {
    if (item === "Brand") return { text: "Brand missing", fix: "brand", button: "Pick brand" };
    if (item === "Pin checked") return { text: "Pin not checked", fix: "pin", button: "Check pin" };
    if (item === "Pin" || item === "Pin inside the country") return { text: outsideLine(), fix: "pin", button: "Move pin" };
    if (item === "Open duplicate" || item === "No duplicate nearby") return { text: "Looks like a copy of a place next to it", fix: "join", button: "Compare" };
    if (brandWords.has(item)) return { text: `${item} missing`, fix: "brand", button: `Pick ${item.toLowerCase()}` };
    if (item === "Name" || item === "Type") return { text: `${item} missing`, fix: "edit", button: "Edit" };
    return { text: item, fix: null, button: "" };
  });
}

/** What happened, from the change log's action and reason. */
export function changeTitle(row: { action: string; reason: string | null }) {
  const reason = row.reason || "";
  if (row.action === "insert") return { title: "Added", note: /^created$/i.test(reason) ? "" : reason };
  if (/^verified$/i.test(reason)) return { title: "Verified", note: "" };
  if (/^shown on roam plug$/i.test(reason)) return { title: reason, note: "" };
  if (/^confirm pin$/i.test(reason)) return { title: "Pin checked", note: "" };
  return { title: row.action === "delete" ? "Removed" : "Edited", note: /^updated$/i.test(reason) ? "" : reason };
}

export type CsvPlaceRow = {
  placeType: string;
  name: string;
  lat: string;
  lng: string;
  address: string;
  phone: string;
  brand: string;
  /** The list's own number for this one, so the same list twice adds nothing. */
  ref: string;
};

export function parsePlacesCsv(text: string): CsvPlaceRow[] {
  const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true });
  return (parsed.data || []).map((row) => {
    const read = (names: string[]) => {
      const hit = Object.keys(row).find((key) => names.includes(key.trim().toLowerCase()));
      return hit ? String(row[hit] || "").trim() : "";
    };
    return {
      placeType: read(["place type", "placetype", "type"]),
      name: read(["name"]),
      lat: read(["lat", "latitude"]),
      lng: read(["lng", "lon", "longitude"]),
      address: read(["address"]),
      phone: read(["phone"]),
      brand: read(["brand", "bank", "company"]),
      ref: read(["ref", "id", "number"]),
    };
  });
}

/** A name typed in all capitals reads as normal words; any other name is left as staff wrote it. */
export const showName = (name: string) => (name === name.toUpperCase() ? titleCaseName(name) : name);
