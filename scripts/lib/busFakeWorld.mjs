/**
 * A made-up bus company in made-up towns, for checks and for showing the page on a test copy (docs/plans/jutc-buses.md §10). Never real stops or fares.
 * Twelve towns with square borders, 48 good stops, and one of each kind of pin that needs a closer look.
 */
import { busPage } from './busFakePage.mjs';

const NAMES = ['Cedarfield', 'Mangowood', 'Riverbend', 'Palmcroft', 'Breezeway', 'Limegate', 'Stonebridge', 'Bayhaven', 'Coralpark', 'Highrise', 'Sugarlane', 'Lanternhill'];
// Inside one real parish, and named after it, so the made-up borders agree with the real ones where a copy has them.
const TALL = 0.05, WIDE = 0.04, SOUTH = 18.28, WEST = -77.36;
export const TOWNS = NAMES.map((name, i) => { const s = SOUTH + Math.floor(i / 6) * TALL, w = WEST + (i % 6) * WIDE; return { id: `JM97B101${String(i + 1).padStart(2, '0')}`, name, s, w, lat: Number((s + TALL / 2).toFixed(6)), lng: Number((w + WIDE / 2).toFixed(6)) }; });
/** The first one the page asks about: its pin is in Coralpark, and its name says Cedarfield. */
export const FIRST = 'stop_spanish_town';
const near = (t, a, b) => ({ lat: Number((t.lat + a).toFixed(6)), lng: Number((t.lng + b).toFixed(6)) });
export const STOPS = Object.fromEntries([
  ...TOWNS.flatMap((t) => [['Market', 0.006, 0.004], ['Road', -0.007, 0.006], ['School', 0.009, -0.007], ['Gate', -0.01, -0.008]].map(([w, a, b]) => [`stop_${t.name}_${w}`.toLowerCase(), { name: `${t.name} ${w}`, area: 'Saint Ann', ...near(t, a, b) }])),
  [FIRST, { name: 'Cedarfield Square', area: 'Saint Ann', ...near(TOWNS[8], 0.001, 0.001) }],
  ['stop_twin', { name: 'College Front', area: 'Saint Ann', ...near(TOWNS[1], 0, 0) }], ['stop_twin_gate', { name: 'College Front Gate', area: 'Saint Ann', ...near(TOWNS[1], 0, 0) }],
  ['stop_broken', { name: 'Harbour Mall', area: 'Saint Ann', lat: 1797550, lng: -76.9 }], ['stop_wrong_parish', { name: 'Pinewood', area: 'Demo East', ...near(TOWNS[4], 0.002, 0.012) }],
]);
const GOOD = Object.keys(STOPS).filter((k) => !/spanish|twin|broken|wrong/.test(k)), ODD = [['stop_twin', 'stop_twin_gate'], ['stop_broken'], ['stop_wrong_parish']];
export const BUSES = Array.from({ length: 156 }, (_, i) => {
  const a = (i * 7) % GOOD.length, line = [0, 4, 9, 13].map((n) => GOOD[(a + n) % GOOD.length]), country = i >= 150;
  if (i < 12) line[0] = FIRST; else if (i < 24) line.splice(2, 0, ...ODD[i % 3]); else if (i === 24) line.push(line[0]);
  return { id: country ? `9${i}` : i % 9 === 4 ? `${i + 1}Ax` : String(i + 1), stops: line, cash: country ? 550 : i % 11 === 5 ? null : 100, card: country ? 500 : 50, c1: 20, c2: 25, type: country ? 'Rural Stage Carriage Route' : i % 11 === 5 ? 'Premium Express Routes' : i % 9 === 4 ? 'Express Routes' : 'Regular Route' };
});
/** The same page some days later, with one of each change. 1, 2, 3: a new cash fare. 8: a new card fare. 10: no fare now. 11: gone. 12 is 12R. 15: one stop more. 16: another end, not checked. 18: another kind. 200: new. And a stop moved. */
export const MOVED = 'stop_cedarfield_market';
export const LATER_STOPS = { ...STOPS, [MOVED]: { ...STOPS[MOVED], lat: Number((STOPS[MOVED].lat - 0.004).toFixed(6)) } };
export const LATER = [...BUSES.filter((b) => b.id !== '11').map((b) => ({ ...b, ...({ 1: { cash: 120 }, 2: { cash: 120 }, 3: { cash: 120 }, 8: { card: 60 }, 10: { cash: null, card: null }, 12: { id: '12R' }, 15: { stops: [...b.stops.slice(0, 1), GOOD[20], ...b.stops.slice(1)] }, 16: { stops: [...b.stops.slice(0, -1), 'stop_wrong_parish'] }, 18: { type: 'Express Routes' } })[b.id] })),
  { id: '200', stops: [GOOD[1], GOOD[30], GOOD[41]], cash: 150, card: 90, c1: 20, c2: 25, type: 'Regular Route' }];
export const worldPage = (buses = BUSES, stops = STOPS) => busPage(stops, buses);

/** Every good stop checked where it is, and the square put right. The odd ones and `but` are left to check. */
export const checked = (but = []) => `select places.bus_save('jutc', s.id, s.updated_at, jsonb_build_object('lat', s.lat, 'lng', s.lng, 'town', geo.town_at(s.lat, s.lng)), null, true) from places.bus_stop s where s.source = 'jutc' and s.key in (${GOOD.filter((k) => !but.includes(k)).map((k) => `'${k}'`).join(',')});
  select places.bus_save('jutc', s.id, s.updated_at, '{"lat": ${TOWNS[0].lat}, "lng": ${TOWNS[0].lng}, "town": "${TOWNS[0].id}"}', null, true) from places.bus_stop s where s.source = 'jutc' and s.key = '${FIRST}';`;
/** Taxis from the first town, to show beside the buses. */
export const TAXIS = [[1, 150], [3, 90], [6, 260]].map(([to, fare], n) => `insert into places.place (id, place_type, name, lat, lng, country, status, pin_state, verified_at) values ('busdemo-stand-${n}', 'taxi_stand', '${TOWNS[0].name} Taxi Stand ${n + 1}', ${TOWNS[0].lat + 0.002 * (n + 1)}, ${TOWNS[0].lng}, 'JM', 'verified', 'confirmed', now());
  with r as (insert into places.route (country, type, town_a, town_b) values ('JM', 'route_taxi', '${TOWNS[0].id}', '${TOWNS[to].id}') returning id), w as (insert into places.route_way (route_id, way, state, checked_at, published_at) select id, 'ab', 'published', now(), now() from r on conflict (route_id, way) do update set state = 'published'), f as (insert into places.route_fare (route_id, way, amount, currency, checked_on) select id, 'ab', ${fare}, 'JMD', current_date from r) insert into places.route_stand (route_id, route_end, place_id) select id, 'a', 'busdemo-stand-${n}' from r;`).join('\n');

const box = (s, w, n, e) => `public.st_multi(public.st_makeenvelope(${w}, ${s}, ${e}, ${n}, 4326))`;
/** Everything the page or a check made, off again. */
export const CLEAR = `delete from places.bus_item where source = 'jutc'; delete from places.bus_route where source = 'jutc'; delete from places.bus_stop where source = 'jutc';
  update places.bus_source set reading = null, mark = null, routes = 0, fares = 0, read_at = null, loaded_at = null, seen_at = null, last_error = null, held = null, held_mark = null, held_why = null, allowed = null, claim = null, claim_until = null, counted_at = null, daily = true, next_at = now(), tries = 0, failing_since = null where id = 'jutc';
  update places.place set duplicate_of = null where duplicate_of in (select id from places.place where operator = 'JUTC' or id like 'busdemo-%'); delete from places.place where operator = 'JUTC' or id like 'busdemo-%';`;
export const CLEAR_MAP = `delete from places.route where town_a like 'JM97B%' or town_b like 'JM97B%'; update geo.boundaries set current_version_id = null where pcode like 'JM97B%'; delete from geo.boundary_versions where pcode like 'JM97B%'; delete from geo.boundaries where pcode like 'JM97B%' and admin_level = 3; delete from geo.boundaries where pcode like 'JM97B%' and admin_level = 2; delete from geo.boundaries where pcode like 'JM97B%';`;
export const MAP = `insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug) values ('JM97B1', 1, null, 'Saint Ann', 'busdemo-w'), ('JM97B2', 1, null, 'Demo East', 'busdemo-e'); insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug) values ('JM97B101', 2, 'JM97B1', 'Demo middle', 'busdemo-m');
  insert into geo.boundaries (pcode, admin_level, parent_pcode, name, slug, center_lat, center_lng) values ${TOWNS.map((t) => `('${t.id}', 3, 'JM97B101', '${t.name}', 'busdemo-${t.name.toLowerCase()}', ${t.lat}, ${t.lng})`).join(',')};
  insert into geo.boundary_versions (pcode, version, geom, source) values ('JM97B1', 1, ${box(SOUTH, WEST, SOUTH + 2 * TALL, WEST + 6 * WIDE)}, 'demo'), ${TOWNS.map((t) => `('${t.id}', 1, ${box(t.s, t.w, t.s + TALL, t.w + WIDE)}, 'demo')`).join(',')};
  update geo.boundaries b set current_version_id = v.id from geo.boundary_versions v where v.pcode = b.pcode and b.pcode like 'JM97B%';`;
