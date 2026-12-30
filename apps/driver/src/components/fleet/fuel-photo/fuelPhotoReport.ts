/**
 * FO-15: problems in the fuel flow report themselves, tagged with the step, so a hang like
 * 25 Nov (Keron's phone) shows up the first time it happens. Warnings only, never blocking.
 */
import * as Sentry from '@sentry/capacitor';
import { withTimeout } from '@roam/fuel-core/phoneOutbox';

export type FuelPhotoStepName =
  | 'gps'
  | 'odometer_read'
  | 'pump_read'
  | 'gas_card_lookup'
  | 'camera'
  | 'save';

export function reportFuelStep(step: FuelPhotoStepName, reason: string, extra?: Record<string, unknown>): void {
  try {
    Sentry.withScope((scope) => {
      scope.setLevel('warning');
      scope.setTag('flow', 'fuel_photo_first');
      scope.setTag('fuel_step', step);
      if (extra) scope.setExtras(extra);
      Sentry.captureMessage(`fuel_step_${step}: ${reason}`);
    });
  } catch {
    /* Sentry off (no DSN) */
  }
}

/** Normal steps: kept as background for a later report, never a report of their own. */
export function noteFuelStep(message: string, data?: Record<string, unknown>): void {
  try {
    Sentry.addBreadcrumb({ category: 'fuel_photo_first', message, data, level: 'info' });
  } catch {
    /* Sentry off (no DSN) */
  }
}

/**
 * A miss while the camera is open is normal: Android often gives no location then, and the next reading comes when
 * the app is back. Only a fill saved with no location at all is a problem, unless the driver's phone has it off.
 */
export function missingLocationToReport(d: { location?: unknown; locationMissingReason?: string }): string | null {
  const why = d.locationMissingReason || 'no answer yet';
  return d.location || /denied|switched off|not supported/i.test(why) ? null : `fill saved with no location: ${why}`;
}

/** Waits up to `limitMs` for a photo's reading, and says after `slowMs` that it is slow. A late answer still counts. */
export async function readPatiently<T>(
  answer: Promise<T>,
  o: { slowMs: number; limitMs: number; label: string; onSlow: () => void },
): Promise<T> {
  const slow = setTimeout(o.onSlow, o.slowMs);
  try {
    return await withTimeout(answer, o.limitMs, o.label);
  } finally {
    clearTimeout(slow);
  }
}
