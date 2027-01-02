import { randomUUID } from "node:crypto";
import { lit, person, roamPerson, sql, store, type Person, type Store } from "./partnersCheckHelpers";
import { TESTCOPY_API } from "./testcopySlot";

/** A shop that takes asks, a Roam Plug customer, and an ask sent through the server. */
/** Hours from now, by Jamaica's clock, every day. A shop is open all day unless a check says so. Asking stops 30 minutes before closing, so a check with its own hours can fail from 11:30 pm to midnight in Jamaica. */
export const hoursNow = (from: number, to: number) => { const c = (h: number) => new Intl.DateTimeFormat("en-GB", { timeZone: "America/Jamaica", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(Date.now() + h * 3_600_000); let a = c(from), b = c(to); /* Never past midnight, whatever time the check runs. */ if (b <= a) { if (from < 0 && a > c(0)) a = "00:00"; else b = "24:00"; } return JSON.stringify(Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, [a, b]]))); };
export const ALLDAY = JSON.stringify(Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, ["00:00", "24:00"]])));
let roam: Promise<string> | null = null;
export type Shop = Store & { place: string; tag: string; pads: string; oil: string };
export async function shop(o: { hours?: string | null; pads?: number; price?: number | null } = {}): Promise<Shop> {
  const s = await store(); const tag = randomUUID().slice(0, 5); roam ??= roamPerson("platform_owner").then((p) => p.id);
  sql(`update partners.location set name = 'Hilltop ${tag}', address = '14 Main Street', phone = '876-555-0101', whatsapp = '18765550101', lat = ${18.02 + Math.random() / 1e3}, lng = -76.79, asks_since = now() - interval '2 hours', hours = ${o.hours === null ? "'{}'" : lit(o.hours ?? ALLDAY)}::jsonb where id = ${lit(s.shop)};
    select partners.admin_check_shop(${lit(await roam)}, l.id, 'ok', null, partners.plug_print(l), null, ${lit(`k-${randomUUID()}`)}) from partners.location l where l.id = ${lit(s.shop)}`);
  const pads = await s.item({ name: `Front brake pads ${tag}`, brand: "Toyota", price: o.price === undefined ? 4500 : o.price, count: o.pads ?? 3 }), oil = await s.item({ name: `Oil filter ${tag}`, brand: "Bosch", price: 1450, count: 5 });
  return { ...s, tag, pads, oil, place: sql(`select place_id from partners.location where id = ${lit(s.shop)}`) };
}
export async function customer(name = "Andre Brown"): Promise<Person> {
  const p = await person(name); const r = await fetch(`${TESTCOPY_API}/functions/v1/explorer/join`, { method: "POST", headers: { Authorization: `Bearer ${p.session.access_token}`, "Content-Type": "application/json" }, body: "{}" }); if (!r.ok) throw new Error(await r.text());
  sql(`update explorer.profile set display_name = ${lit(name)} where user_id = ${lit(p.id)}`); return p;
}
/** Asked through the server, as the app does. */
export async function ask(p: Person, s: Shop, item = s.pads, o: Record<string, unknown> = {}): Promise<string> {
  const price = Number(sql(`select price_jmd from partners.stock_item where id = ${lit(item)}`)); const r = await fetch(`${TESTCOPY_API}/functions/v1/explorer/holds`, { method: "POST", headers: { Authorization: `Bearer ${p.session.access_token}`, "Content-Type": "application/json", "Idempotency-Key": randomUUID() }, body: JSON.stringify({ place: s.place, item, qty: 1, price, name: "Andre Brown", phone: "876 555 0142", day: "today", ...o }) });
  const b = await r.json() as { id: string }; if (!r.ok) throw new Error(JSON.stringify(b)); return b.id;
}
