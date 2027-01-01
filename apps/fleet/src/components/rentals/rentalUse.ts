/** Reading, saving and the web address for every Rentals screen. */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { doRental, readRental, RentalFail, type Done, type Reads } from '../../services/rentalsService';
import { readDraft, writeDraft } from '../../utils/rentalDrafts';

export function useRental<K extends keyof Reads>(what: K, data: Record<string, unknown> = {}, o: { on?: boolean; keep?: boolean; every?: number } = {}) {
  return useQuery<Reads[K], Error>({
    queryKey: ['rentals', what, data],
    queryFn: () => readRental(what, data),
    enabled: o.on ?? true,
    placeholderData: o.keep ? keepPreviousData : undefined,
    staleTime: 20_000,
    refetchInterval: o.every,
    refetchOnWindowFocus: true,
    retry: (n, e) => n < 1 && e instanceof RentalFail && (e.code === 'net' || e.code === 'fault'),
  });
}

/**
 * Saves once however often it is tapped. The same id is used again until the server gives a clear answer,
 * so a try that saved but whose answer was lost isn't saved twice.
 */
export function useSave(action: string) {
  const client = useQueryClient();
  const tried = useRef<{ id: string; sent: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<RentalFail | null>(null);
  const running = useRef(false);
  const save = useCallback(
    async (data: Record<string, unknown>): Promise<Done | null> => {
      if (running.current) return null;
      running.current = true;
      setBusy(true);
      setError(null);
      const sent = JSON.stringify(data);
      const t = (tried.current ??= { id: crypto.randomUUID(), sent });
      try {
        const out = await doRental(action, t.id, data);
        if (out.repeat && t.sent !== sent) toast.warning('Your first try had already saved. Check it before you add another.');
        tried.current = null;
        await client.invalidateQueries({ queryKey: ['rentals'] });
        // Screens outside Rentals that show the same car or money.
        void client.invalidateQueries({ predicate: (q) => /vehicle|finance|bank|statement|odometer/i.test(String(q.queryKey[0])) });
        return out;
      } catch (e) {
        const fail = e instanceof RentalFail ? e : new RentalFail(e instanceof Error ? e.message : 'Something went wrong. Try again.', 'fault');
        if (fail.code !== 'net' && fail.code !== 'fault') tried.current = null;
        if (fail.code === 'changed') void client.invalidateQueries({ queryKey: ['rentals'] });
        setError(fail);
        return null;
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
    [action, client],
  );
  return { save, busy, error, clearError: useCallback(() => setError(null), []) };
}

// ── The address: tab, filters and what is open, so Back, reload and a shared link work ─────────────
const MOVED = 'roam:rentals-moved';
const watch = (f: () => void) => {
  window.addEventListener('popstate', f);
  window.addEventListener(MOVED, f);
  return () => {
    window.removeEventListener('popstate', f);
    window.removeEventListener(MOVED, f);
  };
};
export type Go = (next: Record<string, string | null | undefined>, how?: { replace?: boolean; keep?: boolean }) => void;

/** Opens a place in Rentals from anywhere in the app. */
export function openRentals(params: Record<string, string>) {
  const state = { page: 'rentals', inRentals: true };
  window.history.pushState(state, '', `/rentals?${new URLSearchParams(params)}`);
  // The app reads its page from the address when Back is pressed; this is the same step forward.
  window.dispatchEvent(new PopStateEvent('popstate', { state }));
}

export function useRentalRoute() {
  const search = useSyncExternalStore(watch, () => window.location.search, () => '');
  const at = useMemo(() => new URLSearchParams(search), [search]);
  const go = useCallback<Go>((next, how = {}) => {
    if (!window.location.pathname.startsWith('/rentals')) return;
    const p = how.keep ? new URLSearchParams(window.location.search) : new URLSearchParams();
    for (const [k, v] of Object.entries(next)) v ? p.set(k, v) : p.delete(k);
    const url = `/rentals${p.size ? `?${p}` : ''}`;
    if (url === window.location.pathname + window.location.search) return;
    if (how.replace) window.history.replaceState(window.history.state, '', url);
    else window.history.pushState({ page: 'rentals', inRentals: true }, '', url);
    window.dispatchEvent(new Event(MOVED));
  }, []);
  /** Back to where they came from; to `home` when this page was opened straight from a link. */
  const back = useCallback((home: Record<string, string> = {}) => {
    if ((window.history.state as { inRentals?: boolean } | null)?.inRentals) window.history.back();
    else go(home, { replace: true });
  }, [go]);
  return { at, go, back };
}

/**
 * Words typed in a form, kept on the device until `forget`. For something already saved, put its version in the key:
 * words typed over an older copy must not come back over a workmate's change. `empty` starts without the kept words.
 */
export function useDraft<T extends object>(key: string, first: () => T, empty = false): [T, (change: Partial<T>) => void, () => void] {
  const [value, setValue] = useState<T>(() => ({ ...first(), ...(empty ? {} : readDraft<Partial<T>>(key) ?? {}) }));
  const gone = useRef(false);
  const change = useCallback((c: Partial<T>) => {
    gone.current = false;
    setValue((v) => ({ ...v, ...c }));
  }, []);
  const started = useRef(false);
  useEffect(() => {
    if (!started.current) {
      started.current = true;
      return;
    }
    if (!gone.current) writeDraft(key, value);
  }, [key, value]);
  const forget = useCallback(() => {
    gone.current = true;
    writeDraft(key, null);
  }, [key]);
  return [value, change, forget];
}

export function useLater<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
