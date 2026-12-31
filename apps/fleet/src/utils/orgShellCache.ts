import { knownServiceLines, type OrgServiceLine } from '@roam/business-config';

/**
 * Persist last-known org shell (service lines + modules) so nav does not
 * flash incomplete after Delivery was added — first paint used rideshare-only
 * / all-modules-off until enterprise-modules returned.
 */
export type CachedServiceLine = OrgServiceLine;

const LINES_KEY = 'fleet_org_service_lines';
/** Whose services were saved: another person signing in on this tab never gets them. */
const LINES_FOR_KEY = 'fleet_org_service_lines_for';
const MODULES_KEY = 'fleet_org_enabled_modules';

export function readCachedServiceLines(): CachedServiceLine[] | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const lines = knownServiceLines(JSON.parse(sessionStorage.getItem(LINES_KEY) || 'null'));
    return lines.length ? lines : null;
  } catch {
    return null;
  }
}

/** The last services the server confirmed for this person. */
export function confirmedServiceLines(userId: string | null | undefined): CachedServiceLine[] | null {
  if (!userId || typeof sessionStorage === 'undefined') return null;
  try {
    return sessionStorage.getItem(LINES_FOR_KEY) === userId ? readCachedServiceLines() : null;
  } catch {
    return null;
  }
}

export function writeCachedServiceLines(lines: CachedServiceLine[], userId?: string | null): void {
  if (typeof sessionStorage === 'undefined') return;
  const normalized = knownServiceLines(lines);
  if (!normalized.length) return;
  try {
    sessionStorage.setItem(LINES_KEY, JSON.stringify(normalized));
    sessionStorage.setItem(LINES_FOR_KEY, userId ?? '');
  } catch {
    /* ignore quota */
  }
}

export function readCachedEnabledModules(): Record<string, boolean> | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = JSON.parse(sessionStorage.getItem(MODULES_KEY) || 'null');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    return raw as Record<string, boolean>;
  } catch {
    return null;
  }
}

export function writeCachedEnabledModules(mods: Record<string, boolean>): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(MODULES_KEY, JSON.stringify(mods));
  } catch {
    /* ignore quota */
  }
}
