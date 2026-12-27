import type { FuelEntry } from '../types/fuel';
import type { StationProfile } from '../types/station';
import { scoreVendorAgainstStation } from './jaaStationDisplay';

/**
 * Can staff say which Roam station this fill was at? 'choose' while it has none, 'change' when staff chose it before.
 * Keep in sync with chooseStationProblem in supabase/functions/_fleet-server/fuel_choose_station.ts, which has the last word.
 */
export function stationChoice(entry: FuelEntry): 'choose' | 'change' | null {
  const m = (entry.metadata || {}) as Record<string, any>;
  if (!m.jaaMatchedStatementId) return null;
  if ((entry as { transactionId?: string }).transactionId || m.originalTransactionId || m.transactionId) return null;
  if (m.handReview?.reason || ['STATEMENT_MISMATCH', 'DRIVER_CLAIM_CONFLICT'].includes(m.stationResolution?.reason)) return null;
  if (m.verificationMethod === 'operator_confirm') return 'change';
  if (m.verificationMethod === 'platform_ops_override') return null;
  return m.locationStatus === 'verified' || entry.matchedStationId || m.matchedStationId ? null : 'choose';
}

/** The station's name as the card statement wrote it. */
export function cardStationName(entry: FuelEntry): string {
  const m = (entry.metadata || {}) as Record<string, unknown>;
  return String(m.jaaStation || entry.location || entry.vendor || '').trim();
}

const plain = (s: string) => s.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Every word typed must be in the name, brand, address or parish. Nothing typed: the closest names to the card's first. */
export function findStations(stations: StationProfile[], query: string, cardName: string): StationProfile[] {
  const words = plain(query).split(' ').filter(Boolean);
  const rows = stations.filter((s) => {
    const hay = plain([s.name, s.brand, s.address, s.parish, s.city].filter(Boolean).join(' '));
    return words.every((w) => hay.includes(w));
  });
  const score = new Map(rows.map((s) => [s.id, cardName ? scoreVendorAgainstStation(cardName, s) : 0]));
  return rows.sort((a, b) => (score.get(b.id) ?? 0) - (score.get(a.id) ?? 0) || a.name.localeCompare(b.name) || String(a.address).localeCompare(String(b.address)));
}
