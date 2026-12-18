/**
 * Driver offline P1.2 (plan 5.3 / 5.4 / 4.8): the last hand-over answer and the car's kit list,
 * saved on the phone for this driver only, so the hand-over and "Check my kit" work with no signal.
 * A failed server read keeps the last copy; it never turns the hand-over off.
 */
import { getSnapshot, putSnapshot, snapshotKey } from './driverOfflineDb';
import { getOfflineOwner } from './offlineOwner';

const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface SavedHandoverState {
  needsCheckIn: boolean;
  eligible: boolean;
  custodyStatus: 'none' | 'assigned' | 'handed_over' | 'in_custody';
  vehicleId: string | null;
  vehicleLabel: string | null;
  savedAt: number;
}

export interface SavedKitItem {
  id: string;
  name: string;
  locationHint?: string;
}

export interface SavedKitList {
  vehicleId: string;
  vehicleLabel: string | null;
  vehicleMakeModel: string | null;
  items: SavedKitItem[];
  savedAt: number;
}

async function save<T>(name: string, data: T, params?: Record<string, string>): Promise<void> {
  const owner = getOfflineOwner();
  if (!owner) return;
  await putSnapshot({ owner, org: null, key: snapshotKey(owner, null, name, params ?? {}), data, maxAgeMs: MAX_AGE_MS }).catch(
    () => undefined,
  );
}

async function load<T>(name: string, params?: Record<string, string>): Promise<T | undefined> {
  const owner = getOfflineOwner();
  if (!owner) return undefined;
  try {
    const rec = await getSnapshot<T>(owner, snapshotKey(owner, null, name, params ?? {}));
    if (!rec || Date.now() > rec.expiresAt) return undefined;
    return rec.data;
  } catch {
    return undefined;
  }
}

export const saveHandoverState = (s: Omit<SavedHandoverState, 'savedAt'>) => save('handover-state', { ...s, savedAt: Date.now() });
export const loadHandoverState = () => load<SavedHandoverState>('handover-state');

/** Only real kit lines with an id are kept (linked tags/cards have no tick box here). */
export function trimKitList(payload: {
  vehicleId?: string | null;
  vehicleLabel?: string | null;
  vehicleMakeModel?: string | null;
  items?: Array<{ id?: string; name?: string; locationHint?: string }>;
}): SavedKitList | null {
  const vehicleId = String(payload.vehicleId || '').trim();
  if (!vehicleId) return null;
  const items = (payload.items || [])
    .filter((i) => i && i.id && i.name)
    .map((i) => ({ id: String(i.id), name: String(i.name), ...(i.locationHint ? { locationHint: String(i.locationHint) } : {}) }));
  return { vehicleId, vehicleLabel: payload.vehicleLabel ?? null, vehicleMakeModel: payload.vehicleMakeModel ?? null, items, savedAt: Date.now() };
}

export async function saveKitList(payload: Parameters<typeof trimKitList>[0]): Promise<void> {
  const t = trimKitList(payload);
  if (t) await save('car-kit-list', t, { vehicle: t.vehicleId });
}

export const loadKitList = (vehicleId: string) => load<SavedKitList>('car-kit-list', { vehicle: vehicleId });
