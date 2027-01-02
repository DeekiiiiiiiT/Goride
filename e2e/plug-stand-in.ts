import type { Page } from '@playwright/test';

const FLAGS = {
  'plug.explore': true,
  'plug.fuel_log': true,
  'plug.garage': true,
  'plug.parts': true,
  'plug.map_it': true,
  'plug.documents': true,
  'plug.go': true,
};

export const PLUG_SUPPLIED_NAMES = ['Near Restroom', 'Town Stand', 'Total Half Way Tree', 'Portmore', 'Brake pads', 'Mandeville', 'Porus', 'Town Hospital', 'Mandeville – Porus'];
export const PLUG_SUPPLIED_PRICES = [210, 230];
export const PLUG_SUPPLIED_CLOCKS: string[] = ['12 Dec', ];
export const PLUG_SUPPLIED_STREETS: string[] = [];
export const PLUG_SUPPLIED_ENGINES: string[] = [];
export const PLUG_SUPPLIED_CHASSIS: string[] = [];

const STATION = {
  id: 'st_live',
  name: 'Total Half Way Tree',
  brand: 'Total',
  lat: 18.0128,
  lng: -76.7967,
  prices: { e10_87: 210 },
};

const COUNTRY = { code: 'JM', name: 'Jamaica', box: { minLat: 17.6, maxLat: 18.7, minLng: -78.6, maxLng: -76 }, money: { currency: 'JMD', sign: 'J$' }, fuel: { low: 150, high: 300 }, timeZone: 'America/Jamaica', weekStartsOn: 1, distanceUnit: 'km', areaName: 'Parish', areaNamePlural: 'Parishes', areas: [], phone: { dialCode: '1', pattern: '', example: '876 555 0123', localAreaCode: '876' }, emergency: [{ kind: 'police', number: '119' }, { kind: 'ambulance', number: '110' }, { kind: 'fire', number: '110' }], transport: [{ id: 'route_taxi', name: 'Route taxi', icon: 'taxi' }] };
const TOWNS = [['JM010101', 'Mandeville', 18.04, -77.5], ['JM010102', 'Porus', 18.03, -77.41]].map(([id, name, lat, lng]) => ({ id, name, area: 'Manchester', lat, lng }));
const TRIP = { id: '00000000-0000-4000-8000-000000000001.ab', country: 'JM', total: 230, currency: 'JMD', back: null, legs: [{ route: '00000000-0000-4000-8000-000000000001', way: 'ab', type: 'Route taxi', icon: 'taxi', via: null, fare: 230, checked: '2026-12-12', from: TOWNS[0], to: TOWNS[1], stands: [{ id: 'stand-1', name: 'Town Stand', type: 'taxi_stand', lat: 18.0148, lng: -76.7967 }], arrives: [] }] };
const near = (id: string, name: string, type: string, north: number, has: string[] = [], prices = {}) => ({ id, name, type, lat: 18.0128 + north, lng: -76.7967, address: null, area: null, country: 'JM', phone: null, shop: false, hours: null, has, prices, price_updated_at: null });
const NEAR = [near('st_live', 'Total Half Way Tree', 'gas_station', 0.0045, ['fuel_pump', 'restroom'], { e10_87: 210 }), near('near-stop', 'Near Restroom', 'public_restroom', 0.0007, ['restroom']), near('stand-1', 'Town Stand', 'taxi_stand', 0.002)];

/** Matches `20261028191804_places_plug_chips.sql` seed rows. */
const PLUG_CHIPS = [
  { chip: 'mechanic', placeType: 'mechanic_garage', label: 'Mechanics', mapLabel: 'Mechanic', icon: 'build', empty: 'No mechanics mapped near you yet', sort: 1 },
  { chip: 'parts_store', placeType: 'parts_store', label: 'Parts stores', mapLabel: 'Parts store', icon: 'settings', empty: 'No parts stores mapped near you yet', sort: 2 },
  { chip: 'fuel', placeType: 'gas_station', label: 'Fuel prices', mapLabel: 'Fuel station', icon: 'local_gas_station', empty: 'No fuel stations mapped near you yet', sort: 3 },
  { chip: 'tyre_air', placeType: 'tyre_shop', label: 'Tyres & air', mapLabel: 'Tyres & air', icon: 'tire_repair', empty: 'No tyre and air places mapped near you yet', sort: 4 },
  { chip: 'car_wash', placeType: 'car_wash', label: 'Car wash', mapLabel: 'Car wash', icon: 'local_car_wash', empty: 'No car washes mapped near you yet', sort: 5 },
  { chip: 'restroom', placeType: 'public_restroom', label: 'Restrooms', mapLabel: 'Restroom', icon: 'wc', empty: 'No restrooms mapped near you yet', sort: 6 },
  { chip: 'toll', placeType: 'toll_plaza', label: 'Tolls', mapLabel: 'Toll', icon: 'toll', empty: 'No tolls mapped near you yet', sort: 7 },
  { chip: 'roadside', placeType: 'roadside_assistance', label: 'Roadside help', mapLabel: 'Roadside help', icon: 'sos', empty: 'No roadside help mapped near you yet', sort: 8 },
];

function sessionBody(role = 'explorer_user') {
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  return {
    access_token: 'test-access-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: expiresAt,
    refresh_token: 'test-refresh',
    user: {
      id: '11111111-1111-1111-1111-111111111111',
      aud: 'authenticated',
      role: 'authenticated',
      phone: '+18765550199',
      email: 'driver@example.com',
      app_metadata: { provider: 'google', providers: ['google'], role, roles: [role] },
      user_metadata: { display_name: 'Test Driver', app: 'plug' },
    },
  };
}

/** Answer catalog and explorer calls inside the test. The app has no demo switch. */
export async function standIn(page: Page, options?: { role?: string; persist?: boolean; flagsOff?: boolean }) {
  const role = options?.role || 'explorer_user';
  const flags = options?.flagsOff
    ? Object.fromEntries(Object.keys(FLAGS).map((name) => [name, false]))
    : FLAGS;
  if (options?.persist) {
    await page.addInitScript((session) => {
      localStorage.setItem('sb-example-auth-plug', JSON.stringify(session));
    }, sessionBody(role));
  }
  const vehicles: Array<Record<string, unknown>> = [];
  let mine: Record<string, unknown> | null = null, home: Record<string, unknown> | null = null;
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const FIELDS = { plate: '7421 KP', make: 'Toyota', model: 'Roomy', year: '2019', color: 'White', chassis: 'M900A-0612345', ends: day(200) };
  const pins: Array<Record<string, unknown>> = [];
  await page.addInitScript(() => {
    sessionStorage.setItem('plug-lat', '18.0128');
    sessionStorage.setItem('plug-lng', '-76.7967');
    sessionStorage.setItem('plug-accuracy', '12');
    sessionStorage.setItem('plug-pin-lat', '18.0128');
    sessionStorage.setItem('plug-pin-lng', '-76.7967');
    const fix = {
      coords: { latitude: 18.0128, longitude: -76.7967, accuracy: 12, altitude: null, altitudeAccuracy: null, heading: null, speed: null },
      timestamp: Date.now(),
    };
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (ok) => ok(fix),
        watchPosition: (ok) => { ok(fix); return 1; },
        clearWatch: () => undefined,
      },
    });
  });
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation({ latitude: 18.0128, longitude: -76.7967, accuracy: 12 });

  await page.route('**/auth/v1/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/logout')) {
      await route.fulfill({ status: 204, body: '' });
      return;
    }
    if (url.includes('/otp') && !url.includes('/verify')) {
      await route.fulfill({ json: {} });
      return;
    }
    await route.fulfill({ json: sessionBody(role) });
  });

  await page.route('**/platform-catalog/**', async (route) => {
    const url = route.request().url();
    const ask = new URL(url), path = ask.pathname.replace(/.*\/v1/, '');
    if (path === '/used') { await route.fulfill({ json: { ok: true } }); return; }
    if (path === '/countries') { await route.fulfill({ json: { countries: [COUNTRY] } }); return; }
    if (path.startsWith('/countries/')) { await route.fulfill({ json: { country: COUNTRY } }); return; }
    if (path === '/nearby') {
      const wanted = [ask.searchParams.get('types'), ask.searchParams.get('has')].join(',').split(',').filter(Boolean);
      await route.fulfill({ json: { rows: NEAR.filter((p) => wanted.includes(p.type) || p.has.some((h) => wanted.includes(h))), next: null } });
      return;
    }
    if (path.startsWith('/place-page/')) { await route.fulfill({ json: { place: NEAR.find((p) => p.id === path.split('/')[2]) || null } }); return; }
    if (path === '/search') { const q = (ask.searchParams.get('q') || '').toLowerCase(); await route.fulfill({ json: { towns: [], places: NEAR.filter((p) => p.name.toLowerCase().includes(q)) } }); return; }
    if (path === '/towns') { await route.fulfill({ json: { rows: TOWNS, next: null } }); return; }
    if (path === '/go') { await route.fulfill({ json: { near: TOWNS[0], from: TOWNS[0], to: [{ ...TOWNS[1], fare: 230, trip: TRIP.id }] } }); return; }
    if (path === '/ways') { await route.fulfill({ json: { from: TOWNS[0], to: TOWNS[1], ways: [TRIP], near: [] } }); return; }
    if (path.startsWith('/routes/')) { await route.fulfill({ json: { route: TRIP } }); return; }
    if (path === '/help') { await route.fulfill({ json: { help: { hospital: [near('hosp-1', 'Town Hospital', 'hospital', 0.004)], fuel: [NEAR[0]] } } }); return; }
    if (url.includes('/stations')) {
      await route.fulfill({ json: { stations: [STATION], station: STATION } });
      return;
    }
    if (url.includes('/tolls')) {
      await route.fulfill({ json: { plazas: [{ id: 'plaza-1', name: 'Portmore', highway: 'Highway 2000' }] } });
      return;
    }
    if (url.includes('/geo/parishes')) {
      await route.fulfill({ json: { areas: [{ pcode: 'JM-SA', name: 'St Andrew' }] } });
      return;
    }
    if (url.includes('/parts')) {
      await route.fulfill({ json: { parts: [{ part_id: 'p1', name: 'Brake pads', category: 'Brakes', tier: 1, match_status: 'live' }], comingSoon: false } });
      return;
    }
    if (url.includes('/vehicle-catalog')) {
      await route.fulfill({ json: { vehicles: [{ id: 'var-1', make: 'Toyota', model: 'Roomy', year: 2019 }] } });
      return;
    }
    if (url.includes('/schedules')) {
      await route.fulfill({ json: { tasks: [{ name: 'Oil change', op_code: 'oil' }] } });
      return;
    }
    if (url.includes('/places/taxonomy')) {
      await route.fulfill({
        json: {
          groups: [{ code: '1', label: 'On site', colour: '#ffe6cc', sort: 1 }],
          categories: [{ code: '1.4', group_code: '1', slug: 'driver_facilities', label: 'Restroom', sort: 14 }],
          facilityTypes: [{ slug: 'restroom', category_code: '1.4', label: 'Restroom' }],
          plugChips: PLUG_CHIPS,
        },
      });
      return;
    }
    if (url.includes('/places/search')) {
      const facility = new URL(url).searchParams.get('facility');
      await route.fulfill({
        json: {
          results: facility === 'restroom'
            ? [
              { place_id: 'far-stop', display_name: 'Far restroom', place_name: 'Far Station', distance_m: 900, category_code: '1.4' },
              { place_id: 'near-stop', display_name: 'Near restroom', place_name: 'Near Station', distance_m: 80, category_code: '1.4' },
            ]
            : [],
        },
      });
      return;
    }
    if (url.includes('/places/')) {
      await route.fulfill({
        json: {
          place: {
            id: 'near-stop',
            name: 'Near Station',
            facilities: [{ id: 'fac-1', type: 'restroom', category: '1.4', label: 'Restroom' }],
          },
        },
      });
      return;
    }
    await route.fulfill({ json: { vehicles: [], places: [], parts: [] } });
  });

  await page.route('**/functions/v1/explorer/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/.*\/explorer/, '') || '/';
    const method = route.request().method();
    if (path === '/join' && method === 'POST') {
      await route.fulfill({ json: { ok: true, displayName: role === 'passenger' ? 'Test Driver' : null } });
      return;
    }
    if (path.startsWith('/flags')) {
      await route.fulfill({ json: { flags } });
      return;
    }
    if (path.startsWith('/garage') || path === '/vehicles' && method === 'GET') {
      await route.fulfill({ json: { vehicles } });
      return;
    }
    if (path === '/my-vehicle') {
      await route.fulfill({ json: mine ? { vehicle: mine, plan: [{ code: 'oil', name: 'Oil change', km: 5000, months: 6, lastOn: null, lastKm: null, dueOn: day(100), dueKm: 5210, leftKm: 5000, leftDays: 100, state: 'ok' }], services: [], fills: [], papers: [{ id: 'r1', kind: 'fitness', label: null, due_on: day(200), remind_days: [30, 7, 0] }] } : { vehicle: null } });
      return;
    }
    if (path === '/vehicle-papers/read') { await route.fulfill({ json: { id: '22222222-2222-4222-8222-222222222222', fields: FIELDS, check: [] } }); return; }
    if (path === '/vehicle-papers/check') { await route.fulfill({ json: { car: { ...FIELDS, year: 2019, fuel: 'Petrol', fitness_ends: day(200), registration_ends: day(150) }, matches: [{ id: 'var-1', make: 'Toyota', model: 'Roomy', from_year: 2016, to_year: null, cc: 996, fuel: 'Petrol', body: null, chassis_code: 'M900A', trim_name: null }] } }); return; }
    if (path === '/me/home') { if (method === 'PUT') home = route.request().postDataJSON(); await route.fulfill({ json: { home } }); return; }
    if (path === '/me/summary') { await route.fulfill({ json: { unread: 0, saved: 0, reports: pins.length } }); return; }
    if (path === '/me/alerts') { await route.fulfill({ json: { rows: [] } }); return; }
    if (path === '/me/alert-settings') { await route.fulfill({ json: { service: true, papers: true, reports: true, news: false } }); return; }
    if (path === '/me/reports') { await route.fulfill({ json: { rows: pins.map((p) => ({ kind: 'place', id: p.id, title: p.name, what: null, type: 'mechanic_garage', created_at: new Date().toISOString(), state: 'waiting', reason: null, link: null })) } }); return; }
    if (path.startsWith('/me/reports/') && method === 'DELETE') { pins.splice(0); await route.fulfill({ json: { ok: true } }); return; }
    if (path === '/fuel-logs' && method === 'POST') { await route.fulfill({ json: { station: 'Total Half Way Tree', previousOdometer: null, nextService: null, kmPerLitre: null } }); return; }
    if (path === '/services' && method === 'POST') { await route.fulfill({ json: { id: 's1', receipt: false, nextServiceOn: null } }); return; }
    if (path.startsWith('/vehicles') && method === 'POST') {
      mine = { id: 'car-1', nickname: null, year: 2019, make: 'Toyota', model: 'Roomy', plate: '7421 KP', chassis: 'M900A-0612345', color: 'White', fuel: 'Petrol', cc: 996, body: null, grade: 'e10_87', pump: 'e10_87', catalogId: 'var-1', adding: false, scanned: true, odometer: 210, kmADay: null, addedOn: day(0) };
      const vehicle = { id: 'car-1', catalog_variant_id: 'var-1', nickname: '2019 Toyota Roomy', make: 'Toyota', model: 'Roomy', year: 2019 };
      vehicles.splice(0, vehicles.length, vehicle);
      await route.fulfill({ json: { vehicle } });
      return;
    }
    if (path.startsWith('/pins') && method === 'POST') {
      const pin = { id: 'pin-1', placeId: 'pin-1', name: 'Test place', status: 'pending' };
      pins.push(pin);
      await route.fulfill({ json: pin });
      return;
    }
    if (path.includes('/me/export')) {
      await route.fulfill({
        json: {
          profile: [{ display_name: 'Test Driver', created_at: '2026-01-15T00:00:00.000Z' }],
          fuel_log: [],
          user_vehicle: vehicles,
        },
      });
      return;
    }
    if (path.startsWith('/contributions')) {
      await route.fulfill({ json: { pins, level: {}, trust: {} } });
      return;
    }
    await route.fulfill({ json: { ok: true, vehicles, notifications: [], logs: [], pins, flags, reminders: [] } });
  });
}
