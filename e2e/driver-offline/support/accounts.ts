/** Test-copy accounts. Passwords are read at run time from the private logins file; never copied. */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const DRIVER_URL = process.env.DRIVER_OFFLINE_DRIVER_URL || 'http://127.0.0.1:5182';
export const FLEET_URL = process.env.DRIVER_OFFLINE_FLEET_URL || 'http://127.0.0.1:5181';

for (const u of [DRIVER_URL, FLEET_URL]) {
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(u)) throw new Error(`Driver offline checks only run on the local test copy, not ${u}`);
}

type Login = { email: string; password: string };

function logins(): Record<string, Login> {
  const file = join(homedir(), '.roam-testcopy', 'logins.json');
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    throw new Error(`No test-copy logins at ${file}. Start the test copy first: pnpm testcopy --built --only=fleet,driver`);
  }
  return (JSON.parse(raw) as { accounts: Record<string, Login> }).accounts;
}

export const login = (who: 'fleetDriver' | 'fleetOwner' | 'independentDriver'): Login => {
  const a = logins()[who];
  if (!a?.email || !a?.password) throw new Error(`Test-copy login "${who}" is missing`);
  return a;
};

/** Fixed fake data in the test copy seed (supabase/tests/testcopy_fleet_company_checks.sql). */
export const TC = {
  org: 'a7e50000-0000-4000-8000-000000000001',
  driverId: 'a7e50001-0000-4000-8000-000000000003',
  ownCar: 'tc_car_01',
  ownPlate: '4101TC',
  otherCar: 'tc_car_02',
  otherPlate: '4102TC',
};

export const STATE = {
  driver: 'test-results/driver-offline/.auth/driver.json',
  fleet: 'test-results/driver-offline/.auth/fleet.json',
};
