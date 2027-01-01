import { knownServiceLines, type OrgServiceLine } from '@roam/business-config';

export type VehicleServiceLine = OrgServiceLine;

export const VEHICLE_LINE_LABEL: Record<VehicleServiceLine, string> = {
  rideshare: 'Rideshare',
  rush_delivery: 'Delivery (Roam Rush)',
  rental: 'Rental',
};

type VehicleLike = {
  serviceLines?: unknown;
  service_lines?: unknown;
};

/** Empty/missing → rideshare (legacy vehicles). */
export function vehicleServiceLines(v: VehicleLike | null | undefined): VehicleServiceLine[] {
  if (!v) return ['rideshare'];
  const lines = knownServiceLines(v.serviceLines ?? v.service_lines);
  return lines.length ? lines : ['rideshare'];
}

export function vehicleMatchesLine(
  v: VehicleLike | null | undefined,
  line: VehicleServiceLine,
): boolean {
  return vehicleServiceLines(v).includes(line);
}

export function personMatchesServiceLine(
  person: { serviceLines?: unknown; service_lines?: unknown } | null | undefined,
  line: VehicleServiceLine,
): boolean {
  const raw = person?.serviceLines ?? person?.service_lines;
  const lines = knownServiceLines(raw);
  if (line !== 'rideshare') return lines.includes(line);
  // rideshare: legacy empty OR explicit rideshare
  if (!lines.length) return true;
  return lines.includes('rideshare');
}
