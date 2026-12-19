import type { DocStatus } from '../../hooks/useDriverProfileExtras';
import { getDocStatus } from '../../hooks/useDriverProfileExtras';

export type ProfileDocumentItem = {
  id: string;
  label: string;
  status: DocStatus;
  subtitle: string;
};

const NEEDS_SIGNAL = { status: 'unknown' as const, text: 'Needs signal' };

/**
 * Driver offline L3 (plan G2-09): `vehicleKnown` false = the car isn't on this phone and there is no
 * signal, so its papers say "Needs signal", never "Missing". `offline`: Background Check is not a
 * server answer (it is always "Valid" today), so with no signal it says "Needs signal".
 */
export function buildProfileDocuments(
  driverRecord: Record<string, unknown> | null,
  vehicle: Record<string, unknown> | null,
  opts: { vehicleKnown?: boolean; offline?: boolean } = {},
): ProfileDocumentItem[] {
  const { vehicleKnown = true, offline = false } = opts;
  const licenseStatus = getDocStatus(driverRecord?.licenseExpiry as string | undefined);
  const insuranceStatus = vehicleKnown ? getDocStatus(vehicle?.insuranceExpiry as string | undefined) : NEEDS_SIGNAL;
  const fitnessStatus = vehicleKnown ? getDocStatus(vehicle?.fitnessExpiry as string | undefined) : NEEDS_SIGNAL;
  const regStatus = vehicleKnown ? getDocStatus(vehicle?.registrationExpiry as string | undefined) : NEEDS_SIGNAL;

  return [
    { id: 'license', label: "Driver's License", status: licenseStatus.status, subtitle: licenseStatus.text },
    { id: 'insurance', label: 'Vehicle Insurance', status: insuranceStatus.status, subtitle: insuranceStatus.text },
    { id: 'fitness', label: 'Vehicle Inspection (Fitness)', status: fitnessStatus.status, subtitle: fitnessStatus.text },
    { id: 'registration', label: 'Vehicle Registration', status: regStatus.status, subtitle: regStatus.text },
    offline
      ? { id: 'background', label: 'Background Check', status: 'unknown', subtitle: 'Needs signal' }
      : { id: 'background', label: 'Background Check', status: 'valid', subtitle: 'Valid' },
  ];
}

export function documentsSummary(docs: ProfileDocumentItem[]): string {
  const issues = docs.filter((d) => d.status === 'warning' || d.status === 'error').length;
  // Driver offline L5: a document the phone can't check (no signal) is never counted as up to date.
  if (issues === 0 && docs.some((d) => d.status === 'unknown')) return 'Needs signal to check every document';
  if (issues === 0) return 'All documents up to date';
  if (issues === 1) return '1 item needs attention';
  return `${issues} items need attention`;
}
