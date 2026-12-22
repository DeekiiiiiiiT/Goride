/**
 * Driver offline P0.5 (docs/driver-offline-plan.md 4.8, 5.1): what the fuel flow needs at the pump
 * with no signal, saved on the phone for this driver only. Each is replaced whole after a good
 * server read; a failed read keeps the last copy. Nothing here authorises a server write — the
 * server checks every fill again when it arrives.
 */
import { getSnapshot, putSnapshot, snapshotKey } from './driverOfflineDb';
import { getOfflineOwner } from './offlineOwner';

const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** A verified station, trimmed to what naming the station a fill was inside needs. */
export interface SavedStation {
  id: string;
  name: string;
  status?: string;
  location?: { lat?: number; lng?: number; radius?: number };
  geofenceRadius?: number;
}

const key = (owner: string, name: string, params: Record<string, string> = {}) => snapshotKey(owner, null, name, params);

async function save<T>(name: string, data: T, params?: Record<string, string>): Promise<void> {
  const owner = getOfflineOwner();
  if (!owner) return;
  await putSnapshot({ owner, org: null, key: key(owner, name, params), data, maxAgeMs: MAX_AGE_MS }).catch(() => undefined);
}

async function load<T>(name: string, params?: Record<string, string>): Promise<T | undefined> {
  const owner = getOfflineOwner();
  if (!owner) return undefined;
  try {
    const rec = await getSnapshot<T>(owner, key(owner, name, params));
    if (!rec || Date.now() > rec.expiresAt) return undefined;
    return rec.data;
  } catch {
    return undefined;
  }
}

/** Gas Card + Cash allowed for this driver's company (the last answer the server gave). */
export const saveSplitAllowed = (allowed: boolean) => save('fuel-split-allowed', { allowed });
export const loadSplitAllowed = async (): Promise<boolean | undefined> =>
  (await load<{ allowed: boolean }>('fuel-split-allowed'))?.allowed;

export function trimStations(rows: unknown[]): SavedStation[] {
  const out: SavedStation[] = [];
  for (const r of rows as Array<Record<string, any>>) {
    if (!r?.id || !r?.name) continue;
    if (r.status && r.status !== 'verified') continue;
    const lat = Number(r.location?.lat);
    const lng = Number(r.location?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    out.push({
      id: String(r.id),
      name: String(r.name),
      status: r.status ? String(r.status) : undefined,
      location: { lat, lng, ...(Number.isFinite(Number(r.location?.radius)) ? { radius: Number(r.location.radius) } : {}) },
      ...(Number.isFinite(Number(r.geofenceRadius)) ? { geofenceRadius: Number(r.geofenceRadius) } : {}),
    });
  }
  return out;
}

export const saveStations = (rows: unknown[]) => save('fuel-stations', trimStations(rows));
export const loadStations = async (): Promise<SavedStation[]> => (await load<SavedStation[]>('fuel-stations')) ?? [];

/** Last known odometer for a car ("Last fill … · +… km"). */
export const saveLastOdometer = (vehicleId: string, km: number) =>
  vehicleId && km > 0 ? save('fuel-last-odometer', { km }, { vehicleId }) : Promise.resolve();
export const loadLastOdometer = async (vehicleId: string): Promise<number | undefined> =>
  vehicleId ? (await load<{ km: number }>('fuel-last-odometer', { vehicleId }))?.km : undefined;

/** The Gas Card for this driver's car, when the phone found it (FO-12; the server attaches it otherwise). */
export const saveGasCardId = (cardId: string) => (cardId ? save('fuel-gas-card', { cardId }) : Promise.resolve());
export const loadGasCardId = async (): Promise<string | undefined> => (await load<{ cardId: string }>('fuel-gas-card'))?.cardId;

/**
 * P0.6: who this driver is and which car they drive — the last good server answer. A fill logged
 * after the app was opened with no signal still carries the car, plate and the driver's name.
 */
export interface SavedDriverRecord {
  id: string;
  driverId?: string;
  name?: string;
  driverName?: string;
  organizationId?: string;
  assignedVehicleId?: string;
  assignedVehiclePlate?: string;
  assignedVehicleName?: string;
  vehicle?: string;
  /** Driver offline L3 (G2-09): the licence date for Documents — the date only, no document. */
  licenseExpiry?: string;
  /** Driver offline L5 (G2-14 / G2-16): profile basics and insurance name + date. Never bank, DOB or licence number. */
  status?: string;
  email?: string;
  phone?: string;
  rating?: number;
  insuranceExpiry?: string;
  insuranceProvider?: string;
}

export function trimDriverRecord(rec: Record<string, any>): SavedDriverRecord | null {
  if (!rec || typeof rec.id !== 'string' || !rec.id) return null;
  const pick = (k: string) => (typeof rec[k] === 'string' && rec[k] ? (rec[k] as string) : undefined);
  return {
    id: rec.id,
    driverId: pick('driverId'),
    name: pick('name'),
    driverName: pick('driverName'),
    organizationId: pick('organizationId'),
    assignedVehicleId: pick('assignedVehicleId'),
    assignedVehiclePlate: pick('assignedVehiclePlate'),
    assignedVehicleName: pick('assignedVehicleName'),
    vehicle: pick('vehicle'),
    licenseExpiry: pick('licenseExpiry'),
    status: pick('status'),
    email: pick('email'),
    phone: pick('phone'),
    rating: Number.isFinite(Number(rec.rating)) && rec.rating !== null && rec.rating !== '' ? Number(rec.rating) : undefined,
    insuranceExpiry: pick('insuranceExpiry') ?? pick('insurance_expiry'),
    insuranceProvider: pick('insuranceProvider'),
  };
}

export const saveDriverRecord = (rec: Record<string, any>) => {
  const trimmed = trimDriverRecord(rec);
  return trimmed ? save('current-driver', trimmed) : Promise.resolve();
};
export const loadDriverRecord = async (): Promise<SavedDriverRecord | undefined> => load<SavedDriverRecord>('current-driver');
