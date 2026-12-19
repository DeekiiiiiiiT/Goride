import { normalizeVehicleType } from '@roam/business-config/ridesVehicleTypes';

/**
 * The ride type as the driver sees it. The shared list (business-config) still carries the
 * old tier names for the passenger app; the driver app never shows another company's name.
 */
const DRIVER_NAMES: Record<string, string> = {
  uberx: 'Standard',
  'roam-standard': 'Standard',
  'roam-s': 'Standard',
  comfort: 'Comfort',
  'roam-comfort': 'Comfort',
  uberxl: 'XL',
  'roam-xl': 'XL',
  courier: 'Courier',
  haulage: 'Haulage',
};

export function rideServiceName(slug: string | null | undefined): string {
  if (!slug) return 'Standard';
  const s = normalizeVehicleType(slug);
  return DRIVER_NAMES[s] ?? DRIVER_NAMES[slug.trim().toLowerCase()] ?? 'Standard';
}
