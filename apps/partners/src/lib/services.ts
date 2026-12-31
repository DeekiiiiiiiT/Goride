import { money } from './format';
import type { GarageStep } from './sections';

/** What a garage does. The list comes from the server; only its pictures are kept here. Plan: docs/plans/plug-mechanics.md §7.1. */
export type Size = 'car' | 'suv' | 'pickup';
export type PartsBy = 'included' | 'bring' | 'none';
export type Service = { service: string; name: string; on: boolean; mode: 'set' | 'look' | null; car: number | null; suv: number | null; pickup: number | null; parts: PartsBy | null; note: string | null };
export type OrderSettings = { on: boolean; /** Nobody answered 3 in a row. */ offAt: string | null; /** Only Roam turns them on again. */ byRoam?: boolean; problems: boolean; fee: number | null; feeOff: boolean; carsAnHour: number; closedDays: string[]; today: string; /** Customers can order now. */ taking: boolean };
export type ShopServices = { shopId: string; orders: OrderSettings; checklist: GarageStep[]; services: Service[] };

const ICONS: Record<string, string> = {
  oil_filter: 'oil_barrel', tyre_repair: 'tire_repair', new_tyres: 'trip_origin', brakes: 'disc_full', battery: 'battery_charging_full', balancing: 'balance', alignment: 'straighten', ac_gas: 'ac_unit', computer_check: 'laptop_mac', lights_wipers: 'lightbulb',
  suspension: 'compress', rotate_tyres: 'autorenew', brake_fluid: 'water_drop', air_filter: 'air', cabin_filter: 'filter_alt', coolant: 'thermostat', gearbox_oil: 'settings', spark_plugs: 'bolt', belts: 'all_inclusive', buy_check: 'fact_check',
  engine: 'manufacturing', steering: 'swap_calls', electrics: 'electrical_services', exhaust: 'mist', leak: 'humidity_high', other: 'build',
};
export const serviceIcon = (code: string) => ICONS[code] ?? 'build';
export const SIZES: { key: Size; name: string; icon: string }[] = [{ key: 'car', name: 'Car', icon: 'directions_car' }, { key: 'suv', name: 'SUV or van', icon: 'airport_shuttle' }, { key: 'pickup', name: 'Pickup or bus', icon: 'local_shipping' }];
export const PARTS: { value: PartsBy; label: string; short: string }[] = [{ value: 'included', label: 'Parts included', short: 'Included' }, { value: 'bring', label: 'They bring the part', short: 'They bring it' }, { value: 'none', label: 'No part', short: 'No part' }];
/** 0 is a price too. */
export const fee = (v: number | null) => (v === 0 ? 'Free' : money(v));
/** One line for a list: "J$1,500", "from J$8,000", "Look first", "Off". */
export function priceLine(s: Service): string {
  if (!s.on) return 'Off';
  if (s.mode !== 'set') return 'Look first';
  const all = SIZES.map((z) => s[z.key]).filter((v): v is number => v !== null); const low = Math.min(...all);
  return all.some((v) => v !== low) ? `from ${money(low)}` : fee(low);
}
export const problemLine = (o: OrderSettings) => (!o.problems ? 'Off' : !o.fee ? 'Free check' : `${money(o.fee)} to check${o.feeOff ? ', off if you fix it' : ''}`);

export type ServiceForm = { mode: 'off' | 'set' | 'look'; same: boolean; car: string; suv: string; pickup: string; parts: PartsBy | null; note: string };
const text = (v: number | null) => (v === null ? '' : String(v));
export function formOf(s: Service): ServiceForm {
  const same = s.mode !== 'set' || (s.car !== null && s.car === s.suv && s.car === s.pickup);
  return { mode: s.on ? s.mode ?? 'look' : 'off', same, car: text(s.car), suv: text(s.suv), pickup: text(s.pickup), parts: s.parts, note: s.note ?? '' };
}
const CONTACT = /@|https?:|www\.|[a-z0-9]\.(com|net|org|app|me|co|jm|info|biz|shop)\b|\d{3}[ .)-]*\d{4}\b/i;
/** What the server is sent, or what's wrong with it. An empty size means they don't do that size. */
export function toSend(service: string, f: ServiceForm): { body?: Record<string, unknown>; errors: Record<string, string> } {
  if (f.mode === 'off') return { body: { service, on: false }, errors: {} };
  const errors: Record<string, string> = {}; const note = f.note.trim() || null; if (note && CONTACT.test(note)) errors.note = 'Leave out phone numbers and links';
  if (f.mode === 'look') return { body: { service, on: true, mode: 'look', note }, errors };
  const n = (v: string) => (v.trim() === '' || v === '.' ? null : Number(v)); const [car, suv, pickup] = f.same ? [n(f.car), n(f.car), n(f.car)] : [n(f.car), n(f.suv), n(f.pickup)];
  if (car === null && suv === null && pickup === null) errors.car = 'Enter a price';
  for (const [k, v] of Object.entries({ car, suv, pickup })) if (v !== null && v > 9_999_999.99) errors[f.same ? 'car' : k] = "That's too much";
  if (!f.parts) errors.parts = 'Say who brings the part';
  return { body: { service, on: true, mode: 'set', car, suv, pickup, parts: f.parts, note }, errors };
}
