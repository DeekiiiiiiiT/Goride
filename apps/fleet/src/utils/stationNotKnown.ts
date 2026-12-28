export const STATION_NOT_KNOWN = 'Station not known';

/** Roam looked at where the fill was and isn't sure which station it was: say so, never guess one. */
export function stationNotKnown(fill: { matchedStationId?: string | null; metadata?: unknown }): boolean {
  const m = (fill.metadata || {}) as { verificationMethod?: unknown; matchedStationId?: unknown };
  return m.verificationMethod === 'gps_not_sure' && !fill.matchedStationId && !m.matchedStationId;
}
