/**
 * Roam Tracking, "Was it at the pump?" (docs/roam-tracking-pump-check-plan.md).
 * The server answer (fleet-fuel POST /telematics/pump-check) and the plain words the screens show for it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../services/api';

export type PumpResult = 'at_pump' | 'not_at_pump' | 'no_data' | 'cant_check';

export type PumpCheck = {
  entryId: string;
  result: PumpResult;
  reason: string | null;
  nearestM: number | null;
  nearestAt: string | null;
  atFrom: string | null;
  atTo: string | null;
  windowFrom: string | null;
  windowTo: string | null;
  allDay: boolean;
  final: boolean;
};

export type PumpCheckAnswer = { checks: Record<string, PumpCheck>; error?: string };

export type PumpPath = {
  station: { name: string | null; lat: number; lng: number } | null;
  points: { lat: number; lng: number; at: string }[];
  check: PumpCheck;
};

/** The car counts as at the pump inside this many metres (same as the server). */
export const PUMP_RADIUS_M = 150;

const TZ = 'America/Jamaica';

function parts(iso: string) {
  const d = new Date(iso);
  const s = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
  const [clock, ampm] = s.split(' ');
  return { clock, ampm: ampm ?? '' };
}

/** "4:15 PM" */
export function clock(iso: string | null): string {
  if (!iso) return '—';
  const p = parts(iso);
  return `${p.clock} ${p.ampm}`.trim();
}

/** "7:52–8:03 AM", or "11:52 AM–12:03 PM" across noon. */
export function clockRange(fromIso: string, toIso: string): string {
  const a = parts(fromIso);
  const b = parts(toIso);
  return a.ampm === b.ampm ? `${a.clock}–${b.clock} ${b.ampm}` : `${a.clock} ${a.ampm}–${b.clock} ${b.ampm}`;
}

/** "850 m", "2.4 km" */
export function distanceLabel(m: number | null): string {
  if (m == null) return '—';
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  return `${(m / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })} km`;
}

/** "Sat 5 Dec · 4:15 PM" (or just "Tue 1 Dec" with no time) for a fill's date (YYYY-MM-DD) and time (HH:MM[:SS]). */
export function fillWhenLabel(date: string, time?: string | null): string {
  const ymd = String(date || '').slice(0, 10);
  const d = new Date(`${ymd}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return '—';
  const day = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const m = time ? /^(\d{1,2}):(\d{2})/.exec(time) : null;
  if (!m) return day;
  const h = Number(m[1]);
  return `${day} · ${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "$6,000.00" */
export function moneyLabel(n: number | null | undefined): string {
  return `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const PUMP_CHIP: Record<PumpResult, string> = {
  at_pump: 'At the pump',
  not_at_pump: 'Car not at the pump',
  no_data: 'No tracker data',
  cant_check: 'Can’t check',
};

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/**
 * The one fact behind the chip. `inList` adds "Can't check:" in front of the reason (the GPS km list);
 * the Tracker section shows the reason on its own under the chip.
 */
export function pumpSentence(c: PumpCheck, inList = false): string {
  switch (c.result) {
    case 'at_pump':
      if (!c.atFrom || !c.atTo) return 'Car was there';
      return c.atFrom === c.atTo ? `Car was there at ${clock(c.atFrom)}` : `Car was there ${clockRange(c.atFrom, c.atTo)}`;
    case 'not_at_pump':
      return `Car was ${distanceLabel(c.nearestM)} away at ${clock(c.nearestAt)}`;
    case 'no_data':
      if (c.allDay || !c.windowFrom || !c.windowTo) return 'The tracker sent nothing that day';
      {
        const a = parts(c.windowFrom);
        const b = parts(c.windowTo);
        const first = a.ampm === b.ampm ? a.clock : `${a.clock} ${a.ampm}`;
        return `The tracker sent nothing between ${first} and ${b.clock} ${b.ampm}`;
      }
    default: {
      const reason = c.reason || 'not enough to go on';
      return inList ? `Can’t check: ${reason}` : cap(reason);
    }
  }
}

/** "See on map" only when there's something to draw. */
export function pumpHasMap(c: PumpCheck): boolean {
  return c.result === 'at_pump' || c.result === 'not_at_pump';
}

/** Red first, then green, then the rest; newest first inside each. */
export function pumpSortRank(c: PumpCheck | undefined): number {
  if (!c) return 4;
  return { not_at_pump: 0, at_pump: 1, no_data: 2, cant_check: 3 }[c.result];
}

/** The server checks at most this many fills per call. */
export const PUMP_IDS_PER_CALL = 200;

/**
 * Checks for some fills, asked once per distinct list, 200 ids per call (the server's limit), one call after another.
 * Results already final come back from the database; the rest are worked out from the tracker each time.
 */
export function usePumpChecks(entryIds: string[]) {
  const key = useMemo(() => [...new Set(entryIds)].sort().join('|'), [entryIds]);
  const [checks, setChecks] = useState<Record<string, PumpCheck>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const ids = key ? key.split('|') : [];
    const mine = ++seq.current;
    if (!ids.length) {
      setChecks({});
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const merged: Record<string, PumpCheck> = {};
      let firstError: string | null = null;
      for (let i = 0; i < ids.length; i += PUMP_IDS_PER_CALL) {
        const answer = await api.checkPumpFills(ids.slice(i, i + PUMP_IDS_PER_CALL));
        if (mine !== seq.current) return;
        Object.assign(merged, answer.checks ?? {});
        firstError = firstError ?? answer.error ?? null;
        setChecks({ ...merged });
        setError(firstError);
      }
    } catch (e) {
      if (mine === seq.current) setError(e instanceof Error ? e.message : 'The tracking server isn’t answering right now.');
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [key]);

  useEffect(() => {
    void load();
  }, [load]);

  return { checks, loading, error, reload: load };
}
