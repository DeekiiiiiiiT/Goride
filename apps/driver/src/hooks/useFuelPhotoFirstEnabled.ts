/**
 * Fuel log, photos first (docs/fuel-log-offline-first-audit.md, S8).
 *
 * Always on (owner, 12 Dec 2026: "the driver never ever needs to type"). The older fuel form
 * asks drivers to type the total, litres and odometer, so it must never open again — not even
 * when the platform switch can't be loaded (no signal, first start). The photos-first flow is
 * the only way a driver logs fuel.
 */
export function useFuelPhotoFirstEnabled(): boolean {
  return true;
}
