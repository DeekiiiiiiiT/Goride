import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as app from '../../../../packages/business-config/src/serviceLines';
import { hasPermission } from '../../../../packages/auth-client/src/permissions';
import * as server from '../../../../supabase/functions/_shared/serviceLines';
import { buildFleetNavModel, DRIVER_WEEK_PAGE_IDS, type BuildFleetNavModelInput } from '../components/layout/fleetNavModel';

const ROOT = resolve(__dirname, '../../../..');
const read = (f: string) => readFileSync(resolve(ROOT, f), 'utf8');

describe('rental is known everywhere (docs/plans/fleet-rental.md 9.6)', () => {
  it('the app and the server have the same list and the same answers', () => {
    expect(app.ORG_SERVICE_LINES).toEqual(server.ORG_SERVICE_LINES);
    for (const lines of [[], ['rideshare'], ['rush_delivery'], ['rental'], ['rental', 'rideshare'], ['rush_delivery', 'rental'], ['nonsense', 'rental', 'rental']]) {
      expect(app.knownServiceLines(lines)).toEqual(server.knownServiceLines(lines));
      expect(app.hasDriverWeeks(lines)).toBe(server.hasDriverWeeks(lines));
      expect(app.businessTypeForLines(lines)).toBe(server.businessTypeForLines(lines));
    }
    expect(app.businessTypeForLines(['rental'])).toBe('rental');
  });

  it('only code about drivers, trips and their weeks still knows just the two old kinds of work', () => {
    const skipsOnPurpose = [
      'apps/fleet/src/components/fleet-financials/recon/ReconWeekLanding.tsx', // week check: driver weeks
      'apps/fleet/src/components/fuel/FuelReimbursementTable.tsx', // fuel paid by drivers
      'apps/fleet/src/services/fuelService.ts', // fuel paid by drivers
      'supabase/functions/_fleet-server/driver_financial_periods.ts', // driver weeks
      'supabase/functions/_fleet-server/recon_worker.ts', // week check
      'supabase/functions/_fleet-server/workforce_lifecycle_routes.ts', // driver and courier invites
      'supabase/functions/_fleet-server/workforce_link.ts', // driver and courier invites
    ];
    const found = execFileSync('git', ['grep', '-lE', `['"]rideshare['"], ?['"]rush_delivery['"]\\]`, '--', 'apps/fleet/src', 'apps/driver/src', 'packages', 'supabase/functions'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n').filter((f) => f && !/\.test\.|functions\/fleet-\w+\/index\.ts$/.test(f));
    expect(found.filter((f) => !skipsOnPurpose.includes(f) && !/serviceLines\.ts$/.test(f))).toEqual([]);
  });
});

describe('rental rights', () => {
  const names = ['rentals.view', 'rentals.manage', 'rentals.money', 'rentals.licence', 'rentals.override', 'rentals.settings'] as const;

  it('every right the server checks is one the app knows, and the server lists it too', () => {
    const rbac = read('supabase/functions/_fleet-server/rbac_middleware.ts');
    const used = new Set(read('supabase/functions/_fleet-server/rental_routes.ts').match(/rentals\.(view|manage|money|licence|override|settings)\b/g));
    expect([...used].sort()).toEqual([...names].sort());
    for (const n of names) expect(rbac).toContain(`'${n}'`);
  });

  it('the Rental desk books, hands over and takes money, and nothing more', () => {
    const can = names.filter((n) => hasPermission('fleet_rental_desk', n));
    expect(can).toEqual(['rentals.view', 'rentals.manage', 'rentals.money']);
    for (const n of names) expect(hasPermission('fleet_owner', n)).toBe(true);
  });
});

describe('menus', () => {
  const nav = (over: Partial<BuildFleetNavModelInput>) => {
    const m = buildFleetNavModel({
      canView: () => true, isModuleEnabled: () => true, businessType: 'rental', serviceLines: ['rental'], rushVisible: false, rideshareVisible: false, rentalVisible: true, reconV2Enabled: true,
      labels: { dashboardTitle: 'Dashboard', drivers: 'Drivers', vehiclesPageTitle: 'Vehicles' }, ...over,
    });
    const items = [m.fleetOps.rentals, ...(m.fleetOps.fuel?.items ?? []), ...(m.fleetOps.toll?.items ?? []), ...m.driverOps.items, ...m.money.items, ...m.vehicleOps.items, ...m.courierOps.items, ...m.analytics.items, ...m.businessFinance.items, ...m.system.items];
    return items.flatMap((i) => (i ? [i.id] : []));
  };

  it('a rental-only company has Rentals, cars and money, and nothing about drivers or weeks', () => {
    const ids = nav({});
    for (const id of ['rentals', 'vehicles', 'maintenance-hub', 'business-finance', 'settings']) expect(ids).toContain(id);
    expect(ids.filter((id) => DRIVER_WEEK_PAGE_IDS.includes(id))).toEqual([]);
  });

  it('a company with both keeps everything and gains Rentals', () => {
    const before = nav({ businessType: 'rideshare', serviceLines: ['rideshare'], rideshareVisible: true, rentalVisible: false });
    const after = nav({ businessType: 'rideshare', serviceLines: ['rideshare', 'rental'], rideshareVisible: true });
    expect(before).not.toContain('rentals');
    expect(after.filter((id) => id !== 'rentals')).toEqual(before);
    expect(after).toContain('rentals');
  });
});
