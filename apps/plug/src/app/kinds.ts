/** What people look for, with one picture each. Pictures: Fluent Emoji (MIT), in public/icons/places. */
export type Tint = 'amber' | 'orange' | 'cyan' | 'green' | 'pink' | 'red' | 'blue' | 'slate' | 'violet';
export type Look = { label: string; icon: string; tint: Tint };
export type Kind = Look & { id: string; /** Kinds of place. */ types: string[]; /** Or anywhere that has one of these. */ has: string[]; words?: string };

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
  { id: 'air', label: 'Air', icon: 'droplet', tint: 'cyan', types: ['tyre_shop'], has: ['air_water'], words: 'tyre tire pump water' },
  { id: 'mechanic', label: 'Mechanic', icon: 'wrench', tint: 'orange', types: ['mechanic_garage', 'tyre_shop', 'roadside_assistance'], has: ['diagnostics', 'wheel_alignment', 'battery_service'], words: 'garage repair tyre roadside tow' },
  { id: 'parts', label: 'Parts store', icon: 'nut-and-bolt', tint: 'slate', types: ['parts_store'], has: ['auto_parts'], words: 'auto parts car' },
  { id: 'tolls', label: 'Tolls', icon: 'vertical-traffic-light', tint: 'amber', types: ['toll_plaza'], has: ['toll_booth'], words: 'highway plaza' },
  { id: 'wash', label: 'Car wash', icon: 'soap', tint: 'cyan', types: ['car_wash'], has: [], words: 'clean' },
  { id: 'beach', label: 'Beach', icon: 'beach-with-umbrella', tint: 'amber', types: ['beach'], has: [], words: 'sea swim' },
];
export const kindOf = (id: string) => KINDS.find((k) => k.id === id);
export const FIRST = { foot: ['taxi', 'food', 'restroom', 'atm', 'pharmacy', 'shops'], drive: ['fuel', 'air', 'parking', 'mechanic', 'tolls', 'food'] };
/** The row shows five, then More. */
export const ROW = { foot: FIRST.foot.slice(0, 5), drive: FIRST.drive.slice(0, 5) };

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
export const ADD_TYPES = ['taxi_stand', 'restaurant', 'public_restroom', 'atm', 'pharmacy', 'shop', 'gas_station', 'mechanic_garage', 'parking', 'hospital', 'police_station', 'other_place'];
export const ADD_LABEL: Record<string, string> = { restaurant: 'Food', shop: 'Shop', gas_station: 'Gas station' };
