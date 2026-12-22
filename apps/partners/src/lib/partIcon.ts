/** One picture per kind of part, everywhere in the app (plan §15.1 X7). First match wins. */
const MAP: [RegExp, string][] = [
  [/brake|pad set|disc|rotor|caliper|shoe/i, 'album'],
  [/oil filter|air filter|filter/i, 'filter_alt'],
  [/battery/i, 'battery_charging_full'],
  [/bulb|headlight|headlamp|lamp|light/i, 'lightbulb'],
  [/spark|plug|coil|alternator|starter|fuse|relay|sensor/i, 'bolt'],
  [/wiper/i, 'rainy'],
  [/engine oil|motor oil|\boil\b|fluid|grease|lubric/i, 'oil_barrel'],
  [/coolant|radiator|hose|water pump|thermostat/i, 'water_drop'],
  [/belt|chain|pulley/i, 'autorenew'],
  [/tyre|tire|wheel|rim|hub|bearing/i, 'tire_repair'],
  [/mirror|glass|windscreen|windshield/i, 'flip'],
  [/fan|blower|compressor|condenser|a\/c|air con/i, 'mode_fan'],
  [/shock|strut|spring|arm|joint|bush|rod|mount/i, 'compress'],
  [/door|bumper|fender|bonnet|hood|grille|panel/i, 'directions_car'],
  [/clutch|gear|transmission/i, 'settings'],
];
export const partIcon = (name: string) => MAP.find(([re]) => re.test(name))?.[1] ?? 'build';
