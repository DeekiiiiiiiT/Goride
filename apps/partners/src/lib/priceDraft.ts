import { useCallback, useMemo, useRef } from 'react';
import { draftKey, readDraft, useDraft, writeDraft } from './drafts';
import type { How, RoundTo, Rule, Unit } from './prices';
import { useBusiness } from './session';

/** The parts picked for new prices, by how much, and prices typed by hand. On this device, for a day. */
export type PriceDraft = { at: number; ids: string[]; /** Changes whenever something is picked: the list is asked for again. */ picked: number; how: How; unit: Unit; by: string; round: RoundTo; typed: Record<string, string> };
const DAY = 24 * 3600 * 1000;
const empty = (): PriceDraft => ({ at: Date.now(), ids: [], picked: 0, how: 'raise', unit: '%', by: '', round: 10, typed: {} });
export function usePriceDraft() {
  const { me, business } = useBusiness(); const key = draftKey(me.id, business.id, 'prices');
  // An old list goes, and the key of its last save with it: a new list is a new request.
  useMemo(() => { const old = readDraft<PriceDraft>(key); if (old && !(Date.now() - old.at < DAY && Array.isArray(old.ids) && old.typed)) { writeDraft(key, null); localStorage.removeItem(`partners-key:${key}`); } }, [key]);
  const [d, set, clear] = useDraft<PriceDraft>(key, empty); const now = useRef(d); now.current = d;
  const put = useCallback((p: Partial<PriceDraft>) => { now.current = { ...now.current, ...p, at: Date.now() }; set(now.current); }, [set]);
  const pick = useCallback((ids: string[]) => { const has = new Set(ids); put({ ids, picked: Date.now(), typed: Object.fromEntries(Object.entries(now.current.typed).filter(([id]) => has.has(id))) }); }, [put]);
  /** Off the list, without asking for the rest again. */
  const drop = useCallback((gone: string[]) => { const off = new Set(gone); put({ ids: now.current.ids.filter((id) => !off.has(id)), typed: Object.fromEntries(Object.entries(now.current.typed).filter(([id]) => !off.has(id))) }); }, [put]);
  const type = useCallback((id: string, v: string | null) => { const typed = { ...now.current.typed }; if (v === null) delete typed[id]; else typed[id] = v; put({ typed }); }, [put]);
  const rule: Rule = useMemo(() => ({ how: d.how, unit: d.unit, by: d.by, round: d.round }), [d.how, d.unit, d.by, d.round]);
  return { d, key, rule, put, pick, drop, type, clear };
}
