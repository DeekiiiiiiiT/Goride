/**
 * Driver offline L4 (docs/driver-offline-plan.md 6, G2-12 / G2-13 and the car's service card): the
 * read-only service screens each keep one saved copy on this phone, 14 days, with no page photos.
 */
import { api } from '../../../services/api';
import { servicePapersApi } from '../../../services/servicePapersApi';
import { serviceWorkOrdersApi, type DriverWorkOrder } from '../../../services/serviceWorkOrdersApi';
import type { DriverCarService } from '../../../types/maintenance';
import { DAYS, useSavedBlock, useSavedBlockOrg, type SavedBlock } from '../../../hooks/useSavedBlock';
import { asMyPaper, type MyPaper } from './servicePapersModel';

const KEEP = 14 * DAYS;
/** G2-12: the last 8 weeks, at most 50 papers. */
export const SAVED_PAPER_WEEKS = 8;
export const SAVED_PAPER_LIMIT = 50;

export function papersForSaving(rows: MyPaper[]): MyPaper[] {
  return rows.map(({ firstPageUrl: _url, ...p }) => p);
}

export function recentPapers(rows: MyPaper[], now = Date.now()): MyPaper[] {
  const from = now - SAVED_PAPER_WEEKS * 7 * DAYS;
  return rows.filter((p) => !p.sentAt || Date.parse(p.sentAt) >= from).slice(0, SAVED_PAPER_LIMIT);
}

/** The driver's own papers (My service papers and the "latest paper" row on My car kit). */
export function useSavedPapers(): SavedBlock<MyPaper[]> {
  return useSavedBlock<MyPaper[]>({
    screen: 'service-papers',
    org: useSavedBlockOrg(),
    maxAgeMs: KEEP,
    fetcher: async () => recentPapers((await servicePapersApi.mine()).map(asMyPaper)),
    toSave: papersForSaving,
  });
}

export function workOrderForSaving(w: { workOrder: DriverWorkOrder | null }) {
  const wo = w.workOrder;
  if (!wo?.quoteSent) return w;
  return { workOrder: { ...wo, quoteSent: { ...wo.quoteSent, pages: wo.quoteSent.pages.map((p) => ({ ...p, url: '' })) } } };
}

/** G2-13: the open work order for this car (or none), kept as `{ workOrder }` so "none" is a real answer. */
export function useSavedWorkOrder(vehicleId?: string | null): SavedBlock<{ workOrder: DriverWorkOrder | null }> {
  return useSavedBlock<{ workOrder: DriverWorkOrder | null }>({
    screen: 'work-order',
    params: { vehicle: vehicleId ?? '' },
    org: useSavedBlockOrg(),
    maxAgeMs: KEEP,
    fetcher: async () => ({ workOrder: await serviceWorkOrdersApi.mine(vehicleId) }),
    toSave: workOrderForSaving,
  });
}

/** The car's service card (do-not-drive, what's due) on My car kit. */
export function useSavedCarService(vehicleId?: string | null): SavedBlock<{ service: DriverCarService | null }> {
  return useSavedBlock<{ service: DriverCarService | null }>({
    screen: 'car-service',
    params: { vehicle: vehicleId ?? '' },
    org: useSavedBlockOrg(),
    maxAgeMs: KEEP,
    fetcher: async () => ({ service: ((await api.getMaintenanceDriverCar(vehicleId)) as DriverCarService | null) ?? null }),
  });
}
