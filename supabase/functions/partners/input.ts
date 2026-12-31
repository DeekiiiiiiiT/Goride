/** Every input the `partners` server accepts. Strict: an unknown field is refused. Plan §9. */
import { z } from "https://deno.land/x/zod@v3.24.2/mod.ts";

export { z };

const need = (max: number, message: string) => z.string().trim().min(1, message).max(max, `Use ${max} letters or fewer`);
const opt = (max: number) => z.string().trim().max(max, `Use ${max} letters or fewer`).nullable().optional();
export const id = z.string().uuid("Something went wrong. Try again.");
/** The number a WhatsApp link needs: country code and digits. Seven digits is a Jamaican 876 number. Null when it can't be a phone. */
export function phoneNumber(raw: string): string | null {
  const v = raw.trim();
  if (!/^\+?[\d\s().-]+$/.test(v)) return null;
  const d = v.replace(/\D/g, "");
  const full = v.startsWith("+") ? d : d.length === 7 ? `1876${d}` : d.length === 10 ? `1${d}` : d.length === 11 && d.startsWith("1") ? d : "";
  if (full.startsWith("1")) return /^1[2-9]\d{9}$/.test(full) ? full : null;
  return /^[2-9]\d{7,14}$/.test(full) ? full : null;
}
const phone = opt(40).refine((v) => !v || phoneNumber(v) !== null, "Check this phone number");
/** A WhatsApp number. The database checks it against the store's country and keeps it without the country code. Empty takes it off. */
const whatsapp = z.string().trim().max(40).nullable().transform((v) => v || null)
  .refine((v) => v === null || (/^\+?[\d\s().-]+$/.test(v) && v.replace(/\D/g, "").length >= 6), "Check this phone number");
/** The database knows the areas of the store's country, and refuses any other. */
const parish = need(60, "Pick a parish");
const email = z.string().trim().toLowerCase().email("Enter a valid email").max(254);
const qty = z.number({ message: "Enter a quantity" }).int("Use a whole number").min(1, "Enter 1 or more").max(1_000_000);
const count = z.number({ message: "Enter how many" }).int("Use a whole number").min(0, "Can't be below 0").max(1_000_000);
const money = z.number({ message: "Enter an amount" }).min(0, "Can't be below 0").max(9_999_999_999)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-4, "Use 2 decimals at most");
const moment = z.string().datetime({ offset: true });
const reason = need(200, "Say why");
const note = opt(500);
const condition = z.enum(["new", "used", "rebuilt"]);
const partType = z.enum(["genuine", "aftermarket"]);

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 08:00");
const day = z.tuple([time, time]).refine(([a, b]) => a < b, "Closing must be after opening").nullable();
const hours = z.object({ mon: day, tue: day, wed: day, thu: day, fri: day, sat: day, sun: day }).partial().strict();

const shopFields = {
  name: need(80, "Enter a name"),
  address: opt(300),
  parish,
  phone: opt(40),
  hours: hours.optional(),
  lat: z.number().min(-90, "Put the pin on the map again").max(90, "Put the pin on the map again").nullable().optional(),
  lng: z.number().min(-180, "Put the pin on the map again").max(180, "Put the pin on the map again").nullable().optional(),
};
const bothOrNeither = (v: { lat?: number | null; lng?: number | null }) =>
  (v.lat === undefined) === (v.lng === undefined) && (v.lat == null) === (v.lng == null);
const pinMessage = { message: "Put the pin on the map again", path: ["lat"] };
const twoPlaces = (v: number) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
const notEmpty = (v: Record<string, unknown>) => Object.keys(v).length > 0;

const businessFields = {
  name: need(120, "Enter a name"),
  phone: opt(40),
  email: email.nullable().optional(),
  parish,
};
const itemFields = {
  partMasterId: id.nullable().optional(),
  name: need(160, "Enter a name"),
  brand: opt(80),
  partNumber: opt(80),
  condition: condition.optional(),
  partType: partType.nullable().optional(),
  price: money.nullable().optional(),
  cost: money.nullable().optional(),
  shelfSpot: opt(40),
  sku: opt(60),
  barcode: opt(80),
  lowStockAt: count.nullable().optional(),
  supplierId: id.nullable().optional(),
  reorder: z.boolean().optional(),
};

/** The database checks the day: today to 30 days away, where the store is. */
const holdFields = {
  qty, name: need(80, "Enter the customer's name"), phone,
  hours: z.number().int().min(1).max(24).optional(),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a day").refine((v) => { const d = new Date(`${v}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v); }, "Pick a day").optional(),
};
const shop = z.object(shopFields).strict();
const item = z.object(itemFields).strict();
const supplier = z.object({ name: need(80, "Enter a name"), phone, note: opt(300) }).strict();

/** Google's name for one phone. */
const phoneToken = z.string().regex(/^[\w:%.-]{20,4096}$/, "Alerts don't work on this phone.");

/** What a business can do on Roam Plug today. */
export const section = z.enum(["auto_parts", "mechanics"]);

/** What a garage does and costs. */
const serviceCode = z.string().regex(/^[a-z_]{2,40}$/, "Something went wrong. Try again.");
const servicePrice = money.refine((v) => v <= 9_999_999.99, "That's too much");
const serviceNote = z.string().trim().max(80, "Use 80 letters or fewer").nullable();
const day10 = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Pick a day").refine((v) => { const d = new Date(`${v}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v); }, "Pick a day");
const oneService = z.object({
  service: serviceCode, on: z.boolean(), mode: z.enum(["set", "look"]).optional(), car: servicePrice.nullable().optional(), suv: servicePrice.nullable().optional(), pickup: servicePrice.nullable().optional(),
  parts: z.enum(["included", "bring", "none"]).nullable().optional(), note: serviceNote.optional(),
}).strict().superRefine((v, ctx) => {
  const no = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
  if (!v.on) return;
  const priced = v.car != null || v.suv != null || v.pickup != null;
  if (!v.mode) no("mode", "Set a price, or look first");
  else if (v.mode === "set") { if (!priced) no("car", "Enter a price"); if (!v.parts) no("parts", "Say who brings the part"); }
  else if (priced || v.parts) no("mode", "Look first has no price");
});

const stamp = z.string().max(40).refine((v) => !Number.isNaN(Date.parse(v.replace(" ", "T").replace(/([+-]\d\d)$/, "export const body = :00")))).optional();
export const body = {
  none: z.object({}).strict(),
  /** sections: missing from an older app, which only joins parts stores. */
  join: z.object({
    business: z.object(businessFields).strict(), shop: shop.refine(bothOrNeither, pinMessage),
    sections: z.array(section).min(1, "Pick what you do.").max(2).refine((v) => new Set(v).size === v.length, "The same one was sent twice").optional(),
  }).strict(),
  section: z.object({ on: z.boolean() }).strict(),
  /** A garage's services. Off keeps what was set, so it needs nothing else. */
  services: z.object({ services: z.array(oneService).min(1).max(40).refine((v) => new Set(v.map((s) => s.service)).size === v.length, "The same one was sent twice") }).strict(),
  /** An order number or a plate, among the finished ones. A plate is somebody's: never in an address. */
  orderFind: z.object({ find: z.string().trim().min(1).max(20), shop: id.optional(), afterAt: stamp, afterId: id.optional() }).strict().refine((v) => (v.afterAt === undefined) === (v.afterId === undefined)),
  orderNo: z.object({ reason: z.enum(["fully_booked", "no_part", "cant_do", "not_this_car"]) }).strict(),
  /** A new time, or the answer to the customer's. `over`: yes, also when that hour is full. */
  orderTime: z.union([z.object({ at: moment, over: z.boolean().optional() }).strict(), z.object({ yes: z.boolean(), offer: moment }).strict()]),
  orderArrived: z.object({ odometer: z.number().int("Use a whole number").min(0).max(5_000_000, "Check the odometer").nullable().optional() }).strict(),
  /** Every agreed job: done (at its price or less), or not done and why. The bill is added up by the database. */
  orderReady: z.object({
    jobs: z.array(z.union([z.object({ id, done: z.literal(true), price: servicePrice.optional() }).strict(), z.object({ id, done: z.literal(false), why: z.enum(["not_needed", "customer_said", "no_part", "no_time"]) }).strict()])).max(60),
  }).strict(),
  /** Prices after a look: 1 to 12 jobs, one price each. Split only when both sides are there. `instead`: an agreed job this takes the place of. */
  orderPrices: z.object({
    jobs: z.array(z.object({
      kind: z.string().regex(/^[a-z_]{2,40}$/, "Pick what kind of job it is"), words: z.string().trim().min(3, "Say what you'll do").max(120, "Use 120 letters or fewer"), price: servicePrice,
      partsPrice: servicePrice.optional(), workPrice: servicePrice.optional(), condition: z.enum(["new", "used", "rebuilt", "bring"]).optional(), urgency: z.enum(["unsafe", "soon", "wait"]).default("soon"),
      instead: id.optional(), photos: z.array(id).max(3, "3 photos at most").refine((v) => new Set(v).size === v.length, "The same photo was sent twice").default([]),
    }).strict().refine((v) => (v.partsPrice === undefined) === (v.workPrice === undefined) && (v.partsPrice === undefined || Math.round((v.partsPrice + v.workPrice!) * 100) === Math.round(v.price * 100)), { message: "Part and work must add up to the price", path: ["price"] }))
      .min(1, "Add a job first").max(12, "12 jobs at most"),
  }).strict(),
  orderPaid: z.object({ how: z.enum(["cash", "card", "transfer", "not_paid"]) }).strict(),
  orderCancel: z.object({ reason: z.enum(["part_didnt_come", "mechanic_out", "closed_that_day", "something_else"]) }).strict(),
  orders: z.object({ on: z.boolean(), problems: z.boolean(), fee: servicePrice, feeOff: z.boolean(), carsAnHour: z.number().int("Use a whole number").min(1, "1 or more").max(20, "20 at most"), closedDays: z.array(day10).max(60, "60 days at most") })
    .strict().partial().refine(notEmpty, "Nothing to save"),
  editBusiness: z.object(businessFields).strict().partial().refine(notEmpty, "Nothing to save"),
  closeBusiness: z.object({ name: z.string().max(200) }).strict(),
  addShop: shop.refine(bothOrNeither, pinMessage),
  shopPlug: z.object({ on: z.boolean(), whatsapp, asksOn: z.boolean() }).strict().partial().refine(notEmpty, "Nothing to save"),
  checkShop: z.object({ shopId: id, answer: z.enum(["ok", "same", "no"]), place: z.string().min(1).max(100).optional(), seen: z.string().regex(/^[0-9a-f]{32}$/), reason: need(200, "Say why").optional() }).strict()
    .refine((v) => (v.answer === "same") === (v.place !== undefined), { message: "Pick the place", path: ["place"] })
    .refine((v) => (v.answer === "no") === (v.reason !== undefined), { message: "Say why", path: ["reason"] }),
  checkPhotos: z.object({
    answers: z.array(z.object({ id, yes: z.boolean(), why: need(200, "Say why").optional(), was: z.enum(["yes", "no"]).optional() }).strict()
      .refine((v) => v.yes === (v.why === undefined), { message: "Say why", path: ["why"] })).min(1, "Pick a photo first").max(24, "Check 24 photos at a time")
      .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length, "The same photo was sent twice"),
  }).strict(),
  editShop: shop.partial().refine(notEmpty, "Nothing to save").refine(bothOrNeither, pinMessage),
  invite: z.object({ email, role: z.enum(["manager", "staff"]) }).strict(),
  token: z.object({ token: z.string().regex(/^[0-9a-f]{64}$/, "This invite link isn't complete. Open it from the email again.") }).strict(),
  role: z.object({ role: z.enum(["owner", "manager", "staff"]) }).strict(),
  addItem: item.extend({ shopId: id, count }).strict(),
  editItem: item.partial().refine(notEmpty, "Nothing to save"),
  sale: z.object({
    shopId: id,
    lines: z.array(z.object({ itemId: id, qty, price: money.nullable().optional(), holdId: id.nullable().optional() }).strict()).min(1, "Add a part first").max(50, "A sale can have 50 parts at most"),
    note,
  }).strict(),
  askRoam: z.object({ name: need(160, "Enter what the part is"), maker: need(80, "Enter who makes it"), partNumber: need(80, "Enter the part number"), car: opt(80) }).strict(),
  /** price: only when it changed since they asked, the one picked. */
  askYes: z.object({ price: money.nullable().optional() }).strict(),
  askNo: z.object({ reason: z.enum(["sold", "not_enough", "cant_hold", "not_sure"], { message: "Say why" }) }).strict(),
  addHold: z.object({ itemId: id, ...holdFields }).strict().refine((v) => (v.hours === undefined) !== (v.day === undefined), { message: "Pick until when", path: ["day"] }),
  editHold: z.object(holdFields).strict().partial().refine(notEmpty, "Nothing to save").refine((v) => v.hours === undefined || v.day === undefined, { message: "Pick until when", path: ["day"] }),
  move: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("received"), itemId: id, qty, cost: money.nullable().optional(), supplierId: id.nullable().optional(), note }).strict(),
    z.object({ kind: z.literal("returned"), itemId: id, qty, reason, sellable: z.boolean(), returnsMoveId: id.nullable().optional(), price: money.nullable().optional(), note }).strict(),
    z.object({ kind: z.literal("correction"), itemId: id, qty: count, expected: count, reason, note }).strict(),
  ]),
  addSupplier: supplier,
  editSupplier: supplier.partial().refine(notEmpty, "Nothing to save"),
  markOrdered: z.object({
    items: z.array(z.object({ itemId: id, qty: z.number().int("Use a whole number").min(1, "Enter 1 or more").max(100_000, "Enter 100,000 or fewer") }).strict())
      .min(1, "Add a part first").max(200, "Mark 200 parts at a time"),
  }).strict(),
  setSupplier: z.object({ itemIds: z.array(id).min(1, "Pick a part first").max(200, "Pick 200 parts at a time"), supplierId: id.nullable() }).strict(),
  morningEmail: z.object({ on: z.boolean() }).strict(),
  morningAlerts: z.object({ push: z.boolean() }).strict(),
  phone: z.object({ token: phoneToken, version: z.number().int().min(0).max(1_000_000_000) }).strict(),
  phoneToken: z.object({ token: phoneToken }).strict(),
  startCount: z.object({ shopId: id }).strict(),
  saveCount: z.object({ set: count.optional(), add: qty.optional(), was: z.number().int().min(0).nullable() }).strict()
    .refine((v) => (v.set === undefined) !== (v.add === undefined), { message: "Enter how many", path: ["set"] }),
  countNone: z.object({ items: z.array(id).min(1, "Pick a part first").max(200, "Pick 200 parts at a time") }).strict(),
  finishCount: z.object({ asOf: z.string().regex(/^[0-9a-f]{32}$/) }).strict(),
  /** Picked one by one, or everything Stock shows for these filters. */
  /** The whole list, main one first. */
  photoOrder: z.object({ order: z.array(id).min(1).max(4) }).strict(),
  priceParts: z.object({
    ids: z.array(id).min(1, "Pick a part first").max(5000, "Pick 5,000 parts at a time").optional(),
    filter: z.object({
      shop: id.optional(), q: z.string().trim().max(100).optional(), low: z.boolean().optional(), out: z.boolean().optional(), notLinked: z.boolean().optional(), noPhoto: z.boolean().optional(), faulty: z.boolean().optional(),
      condition: condition.optional(), partType: partType.optional(), supplier: id.optional(),
    }).strict().optional(),
  }).strict().refine((v) => (v.ids === undefined) !== (v.filter === undefined), "Pick which parts."),
  changePrices: z.object({
    how: z.enum(["raise", "lower", "typed"]),
    percent: z.number().min(0.01, "Enter 0.01 or more").max(500, "Enter 500 or less").refine(twoPlaces, "Use 2 decimals at most").nullable(),
    amount: money.refine((v) => v > 0, "Enter more than 0").nullable(),
    round: z.union([z.literal(1), z.literal(10), z.literal(50), z.literal(100)]).nullable(),
    items: z.array(z.object({ id, was: money.nullable(), price: money }).strict()).min(1, "Pick a part first").max(5000, "Change 5,000 prices at a time"),
  }).strict()
    .refine((v) => (v.how === "typed" ? v.percent === null && v.amount === null && v.round === null : (v.percent === null) !== (v.amount === null) && v.round !== null), "Enter by how much.")
    .refine((v) => v.how !== "lower" || v.percent === null || v.percent <= 99, { message: "Enter 99 or less", path: ["percent"] }),
  faulty: z.object({ qty, outcome: z.enum(["sent_back", "thrown_away", "fixed"]), note }).strict(),
  transfer: z.object({ itemId: id, toShopId: id, qty }).strict(),
  reason: z.object({ reason }).strict(),
  startUpload: z.object({
    shopId: id,
    fileName: need(255, "Pick a file"),
    fingerprint: z.string().regex(/^[0-9a-f]{64}$/i),
    rows: z.number().int().min(1, "This file has no rows").max(1_000_000),
  }).strict(),
  uploadRows: z.object({
    rows: z.array(z.object({
      rowNo: z.number().int().min(1).max(5000),
      // A very long cell is cut here, so only its own row is skipped (every field's limit is far below 1,000).
      cells: z.record(z.string().max(40), z.union([z.string().transform((v) => v.slice(0, 1000)), z.number(), z.boolean(), z.null()])),
    }).strict()).min(1).max(500, "Send 500 rows at a time")
      .refine((rows) => new Set(rows.map((r) => r.rowNo)).size === rows.length, "The same row was sent twice"),
  }).strict(),
  loadUpload: z.object({ noLinks: z.array(z.number().int().min(1).max(5000)).max(5000).optional() }).strict(),
  roamReason: z.object({ reason: need(500, "Say why") }).strict(),
  answerSection: z.object({ yes: z.literal(true) }).strict().or(z.object({ yes: z.literal(false), reason: need(200, "Say why") }).strict()),
  link: z.object({ businessId: id, partId: id, itemIds: z.array(id).min(1, "Tick a part first").max(500) }).strict(),
};

// Query strings: everything arrives as text.
const flag = z.enum(["1", "0"]).transform((v) => v === "1").optional();
const q = z.string().trim().max(100).optional().transform((v) => v || undefined);
const limit = z.coerce.number().int().min(1).max(100).optional();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => { const d = new Date(`${v}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v); }, "Pick a date").optional(); // 31 Feb is not a day
const moveKinds = z.string().max(200).transform((v) => v.split(",").filter(Boolean)).pipe(z.array(z.enum([
  "received", "sold", "returned", "transfer_out", "transfer_in", "correction", "faulty_out", "faulty_fixed", "undo",
])).min(1)).optional();
const cursorTogether = (a: string, b: string) => (v: Record<string, unknown>) => (v[a] === undefined) === (v[b] === undefined);

export const query = {
  none: z.object({}).strict(),
  home: z.object({ shop: id.optional() }).strict(),
  cars: z.object({ make: z.string().trim().min(1).max(80).optional(), model: z.string().trim().min(1).max(80).optional() }).strict().refine(cursorTogether("make", "model")),
  parts: z.object({ q, car: id.optional(), year: z.coerce.number().int().min(1950).max(2100).optional() }).strict(),
  stock: z.object({
    shop: id.optional(), q, low: flag, out: flag, notLinked: flag, noPhoto: flag, faulty: flag, archived: flag,
    condition: condition.optional(), partType: partType.optional(), supplier: id.optional(), /** Not the parts of closed shops. */ openOnly: flag,
    sort: z.enum(["name", "count", "recent"]).optional(), afterKey: z.string().max(200).optional(), afterId: id.optional(), limit,
  }).strict().refine(cursorTogether("afterKey", "afterId")).refine((v) =>
    v.afterKey === undefined || (v.sort === "count" ? /^\d{1,9}$/.test(v.afterKey) : v.sort === "recent" ? stamp.safeParse(v.afterKey).success : true)),
  moves: z.object({
    kinds: moveKinds,
    from: date, to: date, who: id.optional(), shop: id.optional(), item: id.optional(), q,
    afterAt: stamp, afterSeq: z.string().regex(/^\d{1,18}$/).optional(), limit,
  }).strict().refine(cursorTogether("afterAt", "afterSeq")),
  salesReport: z.object({ from: date, to: date, beforeFrom: date, beforeTo: date, shop: id.optional() }).strict()
    .refine((v) => v.from && v.to && v.from <= v.to && (!v.beforeFrom || !v.beforeTo || v.beforeFrom <= v.beforeTo), "Check the dates.")
    .refine(cursorTogether("beforeFrom", "beforeTo"), "Check the dates."),
  notSelling: z.object({
    days: z.enum(["30", "60", "90"]).transform(Number), shop: id.optional(), afterKey: z.string().regex(/^-?\d{1,18}(\.\d{1,2})?$/).optional(), afterId: id.optional(), limit,
  }).strict().refine(cursorTogether("afterKey", "afterId")),
  reorder: z.object({ cover: z.enum(["14", "30", "60"]).default("30").transform(Number), shop: id.optional() }).strict(),
  ordered: z.object({ shop: id.optional(), afterAt: stamp, afterId: id.optional(), limit }).strict().refine(cursorTogether("afterAt", "afterId")),
  shop: z.object({ shop: id }).strict(),
  holds: z.object({ shop: id.optional(), item: id.optional() }).strict(),
  times: z.object({ day: date }).strict(),
  orders: z.object({ show: z.enum(["open", "done"]).default("open"), shop: id.optional(), afterAt: stamp, afterId: id.optional() }).strict().refine(cursorTogether("afterAt", "afterId")),
  orderTotals: z.object({ from: date, to: date, shop: id.optional() }).strict().refine((v) => v.from && v.to && v.from <= v.to, "Check the dates."),
  labels: z.object({
    shop: id, ids: z.string().max(4000).transform((v) => v.split(",").filter(Boolean)).pipe(z.array(id).min(1).max(100)).optional(),
    shelf: z.string().trim().min(1).max(40).optional(), noShelf: flag, noBarcode: flag, /** The parts of one price change. */ change: id.optional(), after: z.coerce.number().int().min(0).max(1_000_000).optional(),
  }).strict().refine((v) => [v.ids, v.shelf, v.noShelf, v.noBarcode, v.change].filter(Boolean).length === 1, "Pick which parts."),
  priceChanges: z.object({ afterAt: stamp, afterId: id.optional() }).strict().refine(cursorTogether("afterAt", "afterId")),
  priceChange: z.object({ after: z.coerce.number().int().min(0).max(5000).optional() }).strict(),
  priceHistory: z.object({ before: z.string().regex(/^\d{1,18}$/).optional() }).strict(),
  counts: z.object({ shop: id, afterAt: stamp, afterId: id.optional() }).strict().refine(cursorTogether("afterAt", "afterId")),
  /** Seconds since it was sold: only for a sale that waited on the device. Not in the body, as with a count. */
  sale: z.object({ ago: z.coerce.number().min(0).max(31_536_000).optional() }).strict(),
  keptParts: z.object({ since: stamp, after: id.optional() }).strict(),
  /** Seconds since it was counted. Not in the body: a second try is the same request, only later. */
  saveCount: z.object({ ago: z.coerce.number().min(0).max(31_536_000).default(0) }).strict(),
  countParts: z.object({ shelf: z.string().trim().min(1).max(40).optional(), noShelf: flag, left: flag, item: id.optional(), after: z.coerce.number().int().min(0).max(1_000_000).optional() }).strict()
    .refine((v) => !(v.shelf && v.noShelf), "Pick one shelf."),
  countCheck: z.object({ show: z.enum(["different", "again", "notCounted"]).default("different"), after: z.coerce.number().int().min(0).max(1_000_000).optional() }).strict(),
  download: z.object({
    what: z.enum(["stock", "moves"]), shop: id.optional(), kinds: moveKinds, from: date, to: date, who: id.optional(), item: id.optional(), q,
    afterKey: z.string().max(200).optional(), afterId: id.optional(), afterAt: stamp, afterSeq: z.string().regex(/^\d{1,18}$/).optional(),
    upTo: z.string().regex(/^\d{1,18}$/).optional(), limit: z.coerce.number().int().min(1).max(1000).optional(),
  }).strict().refine(cursorTogether("afterKey", "afterId")).refine(cursorTogether("afterAt", "afterSeq")),
  upload: z.object({
    show: z.enum(["all", "new", "updated", "skipped", "matched"]).optional(),
    after: z.coerce.number().int().min(0).max(5000).optional(),
    limit: z.coerce.number().int().min(1).max(500).optional(),
  }).strict(),
  uploads: z.object({ before: stamp, limit }).strict(),
  adminBusinesses: z.object({
    status: z.enum(["waiting", "approved", "suspended", "closed"]).optional(), q, parish: z.string().trim().min(1).max(60).optional(), /** Something they asked to do waits for Roam. */ asking: flag, /** Only ones asking to do this, new businesses too. */ section: z.enum(["auto_parts", "mechanics"]).optional(), afterName: z.string().max(200).optional(), afterId: id.optional(), limit,
  }).strict().refine(cursorTogether("afterName", "afterId")),
  adminStock: z.object({
    q, car: id.optional(), component: id.optional(), year: z.coerce.number().int().min(1950).max(2100).optional(), parish: parish.optional(),
    condition: condition.optional(), partType: partType.optional(), inStock: flag, business: id.optional(),
    afterName: z.string().max(200).optional(), afterId: id.optional(), limit,
  }).strict().refine(cursorTogether("afterName", "afterId")),
  adminUnlinked: z.object({ q, business: id.optional(), afterName: z.string().max(200).optional(), afterId: id.optional(), limit }).strict()
    .refine(cursorTogether("afterName", "afterId")),
  shopsToCheck: z.object({ business: id.optional() }).strict(),
  photosToCheck: z.object({ business: id.optional(), answer: z.enum(["yes", "no"]).optional(), after: z.coerce.number().int().min(0).max(100_000).optional() }).strict()
    .refine((v) => v.answer === undefined || v.business !== undefined, "Pick a business."),
  roamPlug: z.object({ shop: id, week: z.enum(["this", "last"]).default("this") }).strict(),
  linkPreview: z.object({ business: id, part: id }).strict(),
  adminLog: z.object({ who: id.optional(), from: date, to: date, afterAt: stamp, afterId: id.optional(), limit }).strict().refine(cursorTogether("afterAt", "afterId")),
};

/** { "business.name": "Enter a name" } */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    if (!(key in out)) out[key] = issue.code === "unrecognized_keys" ? "Something went wrong. Try again." : issue.message;
  }
  return out;
}
