import type { Look, Tint } from '../app/kinds';

/** What a part looks like when there's no photo of it, and which part of the car it belongs to. Pictures: public/icons/parts, the same as Dominion's. */
type Kind = { icon: string; tint: Tint; group: string };
/** In the order the buttons are shown. A part without a picture of its own shows its area's. */
export const AREAS: (Look & { id: string })[] = [
  { id: 'engine', label: 'Engine', icon: 'parts/sys_engine', tint: 'slate' }, { id: 'filters', label: 'Filters', icon: 'parts/sys_filters', tint: 'blue' }, { id: 'brakes', label: 'Brakes', icon: 'parts/brakes', tint: 'red' }, { id: 'tyres', label: 'Tyres', icon: 'parts/tires', tint: 'slate' },
  { id: 'electrical', label: 'Electrical', icon: 'battery', tint: 'green' }, { id: 'lights', label: 'Lights', icon: 'parts/lights', tint: 'amber' }, { id: 'fluids', label: 'Fluids', icon: 'parts/sys_fluids', tint: 'cyan' }, { id: 'belts', label: 'Belts and hoses', icon: 'parts/belt', tint: 'violet' },
  { id: 'suspension', label: 'Suspension', icon: 'parts/suspension', tint: 'orange' }, { id: 'gearbox', label: 'Gearbox', icon: 'parts/transmission', tint: 'slate' }, { id: 'cooling', label: 'Cooling', icon: 'parts/coolant_part', tint: 'cyan' }, { id: 'ac', label: 'A/C', icon: 'snowflake', tint: 'cyan' }, { id: 'body', label: 'Body', icon: 'automobile', tint: 'blue' }, { id: 'other', label: 'Other', icon: 'nut-and-bolt', tint: 'slate' },
];
/** Roam's own part areas (public.part_category). */
const SLUGS: Record<string, string> = {
  'engine-components': 'engine', filt: 'filters', brake: 'brakes', tire: 'tyres', 'electrical-computers': 'electrical', elec: 'electrical', 'lighting-mirrors': 'lights', lgt: 'lights', fld: 'fluids', belt: 'belts', suspension: 'suspension', 'transmission-drivetrain': 'gearbox', trn: 'gearbox', cooling: 'cooling', hvac: 'ac', 'body-door': 'body',
};
/** The name says more than the area does, so it's read first. The first line that matches wins. */
const NAMES: [RegExp, string, Tint, string][] = [
  [/\boil filter/, 'parts/oil_filter', 'blue', 'filters'], [/\b(cabin|pollen|a\/?c) (air )?filter/, 'parts/cabin_filter', 'green', 'filters'], [/\bfuel filter/, 'parts/fuel_filter', 'red', 'filters'], [/\bair (filter|cleaner)/, 'parts/air_filter', 'slate', 'filters'], [/\bfilter/, 'parts/sys_filters', 'blue', 'filters'],
  [/\bbrake (fluid|oil)/, 'parts/brake_fluid', 'red', 'brakes'], [/\bbrake (hose|line|pipe)/, 'parts/brake_hose', 'orange', 'brakes'], [/\bbrake light|\bstop light|\b(brake|stop) lamp/, 'parts/lights', 'amber', 'lights'], [/\b(brakes?|rotors?|calipers?)\b|\bwheel cylinder|\bdisc pads?|\bpads?\b/, 'parts/brakes', 'red', 'brakes'],
  [/\bspark plug|\bglow plug|\bignition coil/, 'parts/spark_plugs', 'slate', 'engine'], [/\bwiper/, 'parts/wipers', 'blue', 'lights'], [/\bbatter(y|ies)\b/, 'battery', 'green', 'electrical'], [/\b(alternator|starter|fuse|relay|sensor|switch|horn)/, 'electric-plug', 'amber', 'electrical'],
  [/\b(transmission|gear ?box|atf|cvt|clutch|differential|axle|cv joint|drive ?shaft)/, 'parts/transmission', 'slate', 'gearbox'], [/\b(coolant|antifreeze|radiator|thermostat|water pump)/, 'parts/coolant_part', 'cyan', 'cooling'], [/\b(belt|tensioner|pulley)/, 'parts/belt', 'violet', 'belts'],
  [/\b(shock|strut|suspension|control arm|steering|ball joint|tie rod|bushing|stabili[sz]er|sway bar|wheel bearing|wheel hub|coil spring)/, 'parts/suspension', 'orange', 'suspension'], [/\b(tyres?|tires?|rims?|wheels?)\b/, 'parts/tires', 'slate', 'tyres'],
  [/\b(bulb|head ?light|head ?lamp|tail ?light|tail ?lamp|fog ?light|lights?|lamps?|led)\b/, 'parts/lights', 'amber', 'lights'], [/\b(engine|motor) oil|\boil\b.*\b\d+w-?\d+|\b\d+w-?\d+/, 'parts/oil', 'amber', 'engine'], [/\b(fluid|grease|lubricant)/, 'parts/sys_fluids', 'cyan', 'fluids'],
  [/\b(a\/c|compressor|condenser|evaporator|blower)/, 'snowflake', 'cyan', 'ac'], [/\b(gasket|piston|valve|crankshaft|camshaft|injector|engine|oil (pump|pan|seal))/, 'parts/sys_engine', 'slate', 'engine'], [/\b(bumper|fender|door|mirror|bonnet|hood|grille)/, 'automobile', 'blue', 'body'],
];
export function partKind(name: string, slug?: string | null): Kind {
  const n = name.toLowerCase(); const hit = NAMES.find(([words]) => words.test(n)); const own = SLUGS[slug || ''];
  const area = AREAS.find((a) => a.id === (own || 'other'))!;
  return hit ? { icon: hit[1], tint: hit[2], group: hit[3] } : { icon: area.icon, tint: area.tint, group: area.id };
}
