/** Gas cards kept up to date with the saved JAA login: the numbers, and every change staff can make to them. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { jaaAutoApi, type JaaAuto } from './gasCardsApi';

export function useJaaAuto({ token, onUpdated }: { token: string; onUpdated: (run: JaaAuto['runs'][number]) => void }) {
  const [auto, setAuto] = useState<JaaAuto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const wasRunning = useRef(false);
  const onUpdatedRef = useRef(onUpdated);
  onUpdatedRef.current = onUpdated;

  const take = useCallback((next: JaaAuto) => {
    setAuto(next);
    setError(null);
    if (wasRunning.current && !next.running && next.runs[0]) onUpdatedRef.current(next.runs[0]);
    wasRunning.current = next.running;
  }, []);

  const load = useCallback(async () => {
    try {
      take(await jaaAutoApi.get(token));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the JAA money.");
    }
  }, [token, take]);

  useEffect(() => {
    void load();
  }, [load]);

  // While an update runs, look again every few seconds until it ends.
  const running = auto?.running === true;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void load(), 3000);
    return () => clearInterval(timer);
  }, [running, load]);

  // "Update now works again at …": look again when the wait is over.
  const nextAt = auto?.nextAllowedAt ?? null;
  useEffect(() => {
    const wait = nextAt ? Date.parse(nextAt) - Date.now() : 0;
    if (!(wait > 0)) return;
    const timer = setTimeout(() => void load(), Math.min(wait + 1500, 2_147_000_000));
    return () => clearTimeout(timer);
  }, [nextAt, load]);

  /** Do one change; the server answers with the fresh numbers. Throws with words for the person. */
  const change = useCallback(async (go: (t: string) => Promise<JaaAuto>) => take(await go(token)), [token, take]);

  const updateNow = useCallback(async () => {
    setStarting(true);
    try {
      await change(jaaAutoApi.run);
      return null;
    } catch (e) {
      void load();
      return e instanceof Error ? e.message : "Couldn't start the update. Try again.";
    } finally {
      setStarting(false);
    }
  }, [change, load]);

  return { auto, error, load, change, updateNow, starting };
}
