import { api } from '../services/api';
import { DAYS, useSavedBlock, useSavedBlockOrg, type SavedBlock } from './useSavedBlock';

/** `unknown`: not on this phone and no signal to ask (driver offline L3) — never shown as Missing or Valid. */
export type DocStatus = 'valid' | 'warning' | 'error' | 'unknown';

export function getDocStatus(dateStr?: string): { status: DocStatus; text: string } {
  if (!dateStr) return { status: 'error', text: 'Missing' };
  const date = new Date(dateStr);
  const now = new Date();
  const diffTime = date.getTime() - now.getTime();
  const days = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

  if (days < 0) return { status: 'error', text: `Expired ${Math.abs(days)} days ago` };
  if (days < 30) return { status: 'warning', text: `Expires in ${days} days` };

  return {
    status: 'valid',
    text: `Expires ${date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}`,
  };
}

type DriverLike = { id?: string; driverId?: string; vehicle?: string } | null;
type UserLike = { id?: string } | null;

export interface ProfileExtras {
  vehicle: Record<string, unknown> | null;
  metrics: Record<string, unknown> | null;
}

/** Plan 6 (G2-08): the saved car has no photo. */
function withoutPhoto(v: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!v) return null;
  const { image: _image, photo: _photo, photoUrl: _photoUrl, imageUrl: _imageUrl, ...rest } = v;
  return rest;
}

/**
 * The driver's car and metrics (My Vehicle, Documents, Profile, Insurance). Driver offline L3: one saved
 * block, kept 30 days, so no signal never turns into "No vehicle on file" or "Missing".
 * `known` is false when there is neither a server answer nor a saved copy.
 */
export function useDriverProfileExtras(driverRecord: DriverLike, user: UserLike) {
  const org = useSavedBlockOrg();
  const who = user?.id || driverRecord?.id || '';
  const block: SavedBlock<ProfileExtras> = useSavedBlock<ProfileExtras>({
    screen: 'driver-vehicle',
    org,
    maxAgeMs: 30 * DAYS,
    enabled: Boolean(who),
    readAgainOn: [user?.id, driverRecord?.id, driverRecord?.vehicle, driverRecord?.driverId].join('|'),
    fetcher: async () => {
      const vehicles = await api.getVehicles();
      const myVehicle = vehicles.find(
        (v: Record<string, unknown>) =>
          v.assignedDriverId === driverRecord?.id ||
          v.assignedDriverId === user?.id ||
          (driverRecord?.vehicle &&
            (v.id === driverRecord.vehicle || v.licensePlate === driverRecord.vehicle)),
      );
      const allMetrics = (await api.getDriverMetrics()) as unknown as Record<string, unknown>[];
      const myMetrics = allMetrics.find(
        (m: Record<string, unknown>) =>
          m.driverId === user?.id ||
          (driverRecord?.id && m.driverId === driverRecord.id) ||
          (driverRecord?.driverId && m.driverId === driverRecord.driverId),
      );
      return { vehicle: withoutPhoto(myVehicle ?? null), metrics: myMetrics ?? null };
    },
  });
  const known = block.state === 'live' || block.state === 'saved';
  return {
    vehicle: block.data?.vehicle ?? null,
    metrics: block.data?.metrics ?? null,
    loading: Boolean(who) && block.state === 'loading',
    known,
    block,
  };
}
