import { useSyncExternalStore } from 'react';

/** What people look for, with one picture each. Pictures: Fluent Emoji (MIT), in public/icons/places. */
export type Tint = 'amber' | 'orange' | 'cyan' | 'green' | 'pink' | 'red' | 'blue' | 'slate' | 'violet';
export type Look = { label: string; icon: string; tint: Tint };
export type Kind = Look & { id: string; /** Kinds of place. */ types: string[]; /** Or anywhere that has one of these. */ has: string[]; words?: string; /** Sold through Roam's own partners: never picked on the map, and only partners are ever shown. */ partners?: true };

export const KINDS: Kind[] = [
  { id: 'taxi', label: 'Taxi', icon: 'taxi', tint: 'amber', types: ['taxi_stand'], has: ['taxi_stand'], words: 'cab stand route' },
  { id: 'food', label: 'Food', icon: 'fork-and-knife-with-plate', tint: 'orange', types: ['fast_food', 'restaurant'], has: ['food', 'restaurant', 'dine_in', 'drive_through', 'walk_up_window'], words: 'eat restaurant lunch dinner cookshop' },
  { id: 'restroom', label: 'Restroom', icon: 'toilet', tint: 'cyan', types: ['public_restroom'], has: ['restroom'], words: 'toilet bathroom wc' },
  { id: 'atm', label: 'ATM', icon: 'atm-sign', tint: 'green', types: ['atm'], has: ['atm'], words: 'bank cash machine money' },
  { id: 'pharmacy', label: 'Pharmacy', icon: 'pill', tint: 'green', types: ['pharmacy'], has: ['pharmacy', 'prescription'], words: 'medicine chemist drugstore' },
  { id: 'shops', label: 'Shops', icon: 'shopping-bags', tint: 'pink', types: ['shop', 'hardware_store'], has: ['convenience_store'], words: 'store hardware' },
  { id: 'supermarket', label: 'Supermarket', icon: 'shopping-cart', tint: 'green', types: ['supermarket'], has: [], words: 'grocery groceries' },
  { id: 'bus', label: 'Bus stop', icon: 'bus-stop', tint: 'blue', types: ['bus_stop', 'bus_terminal', 'transport_centre'], has: [], words: 'terminal transport centre' },
  { id: 'hospital', label: 'Hospital', icon: 'hospital', tint: 'red', types: ['hospital'], has: ['emergency_dept'], words: 'doctor clinic medical emergency' },
  { id: 'police', label: 'Police', icon: 'police-car', tint: 'blue', types: ['police_station'], has: [], words: 'station' },
  { id: 'hotel', label: 'Hotel', icon: 'hotel', tint: 'violet', types: ['hotel'], has: [], words: 'stay guest house resort' },
  { id: 'parking', label: 'Parking', icon: 'p-button', tint: 'blue', types: ['parking'], has: ['parking'], words: 'car park' },
  { id: 'fuel', label: 'Fuel', icon: 'fuel-pump', tint: 'red', types: ['gas_station'], has: ['fuel_pump'], words: 'gas petrol diesel station' },
  { id: 'air', label: 'Air', icon: 'droplet', tint: 'cyan', types: [], has: ['air_water'], words: 'tyre tire pump water' },
  { id: 'mechanic', label: 'Mechanic', icon: 'wrench', tint: 'orange', types: ['mechanic_garage', 'tyre_shop', 'roadside_assistance'], has: ['diagnostics', 'wheel_alignment', 'battery_service'], words: 'garage repair tyre roadside tow', partners: true },
  { id: 'parts', label: 'Parts store', icon: 'nut-and-bolt', tint: 'slate', types: ['parts_store'], has: ['auto_parts'], words: 'auto parts car', partners: true },
  { id: 'tolls', label: 'Tolls', icon: 'vertical-traffic-light', tint: 'amber', types: ['toll_plaza'], has: ['toll_booth'], words: 'highway plaza' },
  { id: 'wash', label: 'Car wash', icon: 'soap', tint: 'cyan', types: ['car_wash'], has: [], words: 'clean' },
  { id: 'beach', label: 'Beach', icon: 'beach-with-umbrella', tint: 'amber', types: ['beach'], has: [], words: 'sea swim' },
];
/** Repairs and parts are sold through Roam's own partners: nobody is sent to another mechanic or parts store, or asked to add one. */
export const SOLD = ['mechanic_garage', 'tyre_shop', 'roadside_assistance', 'parts_store'];
/** The kinds somebody can pick to find on the map. */
export const onMap = () => KINDS.filter((k) => !k.partners);
export const kindOf = (id: string) => KINDS.find((k) => k.id === id);
/** What Nearby looks for when nothing is picked. */
export const EVERYDAY = ['taxi', 'food', 'restroom', 'atm', 'pharmacy', 'shops', 'fuel', 'air', 'parking', 'tolls'];
/** Places people drive to, however close. */
export const BY_CAR = ['gas_station', 'toll_plaza', 'car_wash', 'mechanic_garage', 'tyre_shop'];

const k = (id: string): Look => { const { label, icon, tint } = kindOf(id)!; return { label, icon, tint }; };
export const TYPE_LOOK: Record<string, Look> = {
  taxi_stand: { ...k('taxi'), label: 'Taxi stand' }, fast_food: { label: 'Fast food', icon: 'hamburger', tint: 'orange' }, restaurant: { ...k('food'), label: 'Restaurant' }, public_restroom: k('restroom'), atm: k('atm'), pharmacy: k('pharmacy'),
  shop: { ...k('shops'), label: 'Shop' }, hardware_store: { label: 'Hardware store', icon: 'toolbox', tint: 'slate' }, supermarket: k('supermarket'), bus_stop: k('bus'), bus_terminal: { label: 'Bus terminal', icon: 'bus', tint: 'blue' }, transport_centre: { label: 'Transport centre', icon: 'bus', tint: 'blue' }, hospital: k('hospital'),
  police_station: k('police'), hotel: k('hotel'), parking: k('parking'), gas_station: { ...k('fuel'), label: 'Gas station' }, tyre_shop: { label: 'Tyre shop', icon: 'wheel', tint: 'slate' }, mechanic_garage: k('mechanic'), parts_store: k('parts'),
  toll_plaza: { ...k('tolls'), label: 'Toll' }, car_wash: k('wash'), beach: k('beach'), roadside_assistance: { label: 'Roadside help', icon: 'sos-button', tint: 'red' }, other_place: { label: 'Something else', icon: 'round-pushpin', tint: 'slate' },
};
export const lookOf = (type: string): Look => TYPE_LOOK[type] || { ...TYPE_LOOK.other_place, label: 'Place' };

/** What a place can have, in the order it's shown. */
export const HERE_LOOK: Record<string, Look> = {
  restroom: k('restroom'), atm: k('atm'), air_water: k('air'), food: k('food'), parking: k('parking'), shelter: { label: 'Shelter', icon: 'tent', tint: 'orange' }, convenience_store: k('shops'), pharmacy: k('pharmacy'),
  taxi_stand: k('taxi'), ev_charger: { label: 'Charging', icon: 'electric-plug', tint: 'green' }, auto_parts: { ...k('parts'), label: 'Parts' }, fuel_pump: k('fuel'), toll_booth: k('tolls'),
};
/** Ticked while adding a place. */
export const ASK_HERE = ['restroom', 'shelter', 'food', 'atm', 'parking', 'convenience_store'];
export const ADD_TYPES = ['taxi_stand', 'restaurant', 'public_restroom', 'atm', 'pharmacy', 'shop', 'gas_station', 'parking', 'hospital', 'police_station', 'other_place'];
export const ADD_LABEL: Record<string, string> = { restaurant: 'Food', shop: 'Shop', gas_station: 'Gas station' };

/** What Dominion's Categories says. A new kind of place shows up here without a new app: the lists above are only what is known before it answers. */
export type Listed = { slug: string; label: string; icon: string | null; category_code: string; sort: number; needs_brand?: boolean; brand_label?: string | null; plug_add?: boolean; active?: boolean };
type Lists = { placeTypes?: Listed[]; categories?: { code: string; group_code: string }[]; groups?: { code: string; slug: string }[]; brands?: { name: string; logo_url: string | null; place_types: string[] | null }[]; facilityTypes?: { slug: string; own_type?: string | null }[]; plugChips?: { chip: string; placeType: string; label: string }[] };
const GROUP_TINT: Record<string, Tint> = { road_auto: 'orange', food_drink: 'green', retail: 'pink', services: 'red', travel_nature: 'violet' };
const known = new Set(Object.keys(TYPE_LOOK)), asked = [...ADD_TYPES], builtIn = [...KINDS];
let turn = 0; const heard = new Set<() => void>();
/** Goes up when the kinds change, so a page that shows them draws again. */
export const useKinds = () => useSyncExternalStore((tell) => { heard.add(tell); return () => heard.delete(tell); }, () => turn);
let brands: NonNullable<Lists['brands']> = [], asks: Record<string, string> = {}, own: Record<string, string> = { atm: 'atm', pharmacy: 'pharmacy', restaurant: 'restaurant', taxi_stand: 'taxi_stand' };
export function learnKinds(lists: Lists | null | undefined) {
  const types = (lists?.placeTypes || []).filter((t) => t.active !== false); if (!types.length) return;
  // A kind goes when all its types are switched off, the ones we came with too, and is back with them. Air is mostly at gas stations, so it stays with those.
  const live = new Set(types.map((t) => t.slug));
  KINDS.splice(0, KINDS.length, ...builtIn.filter((x) => x.types.some((t) => live.has(t)) || (x.id === 'air' && live.has('gas_station'))));
  for (const t of types) {
    if (known.has(t.slug)) continue;
    const group = lists!.categories?.find((c) => c.code === t.category_code)?.group_code;
    TYPE_LOOK[t.slug] = { label: t.label, icon: t.icon && /^[a-z0-9-]+$/.test(t.icon) ? t.icon : 'round-pushpin', tint: GROUP_TINT[lists!.groups?.find((g) => g.code === group)?.slug || ''] || 'slate' };
    const chip = lists!.plugChips?.find((c) => c.placeType === t.slug);
    if (chip) KINDS.push({ ...TYPE_LOOK[t.slug], id: t.slug, label: chip.label || t.label, types: [t.slug], has: [], words: t.label.toLowerCase() });
  }
  // Today's order first, then the new ones, with "Something else" always last.
  const on = types.filter((t) => t.plug_add && !SOLD.includes(t.slug)).sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label)).map((t) => t.slug);
  if (on.length) ADD_TYPES.splice(0, ADD_TYPES.length, ...asked.filter((t) => t !== 'other_place' && on.includes(t)), ...on.filter((t) => !asked.includes(t)), ...on.filter((t) => t === 'other_place'));
  brands = lists!.brands || [];
  asks = Object.fromEntries(types.filter((t) => t.needs_brand).map((t) => [t.slug, t.brand_label || 'Brand']));
  own = Object.fromEntries((lists!.facilityTypes || []).filter((f) => f.own_type).map((f) => [f.slug, f.own_type!]));
  turn += 1; heard.forEach((tell) => tell());
}
/** "Bank" for an ATM: this kind is always somebody's. Empty = it doesn't matter. */
export const asksBrand = (type: string) => asks[type] || '';
export const brandsOf = (type: string) => brands.filter((b) => (b.place_types || []).includes(type)).map((b) => ({ name: b.name, logo: b.logo_url }));
/** The kind of place this really is, when it has a page of its own. */
export const ownKind = (has: string) => own[has] || '';
