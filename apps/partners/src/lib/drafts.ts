import { useCallback, useEffect, useRef, useState } from 'react';

/** Half-filled forms, kept on this device per person: `partners-draft:<user>:<business or ->:<form>`. */
const PRE = 'partners-draft:';
export const draftKey = (user: string, business: string | null, form: string) => `${PRE}${user}:${business ?? '-'}:${form}`;

export function readDraft<T>(key: string): T | null {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : null; } catch { return null; }
}
export function writeDraft(key: string, value: unknown) {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch { try { localStorage.removeItem(key); } catch { /* no storage at all */ } } // storage full: the form still works, and an older draft must not come back in its place
  window.dispatchEvent(new CustomEvent('partners-draft', { detail: key }));
}
/** Counted numbers that haven't reached the server yet: someone's work, not a half-filled form. */
export const COUNTING = 'counting';
/** Everything saved here for this person (and business). `all` also drops counted numbers still waiting: only when they can't be sent any more. */
export function clearDrafts(user: string, business?: string, all = false) {
  const start = business ? `${PRE}${user}:${business}:` : `${PRE}${user}:`;
  for (const k of Object.keys(localStorage)) if ((k.startsWith(start) && (all || !k.endsWith(`:${COUNTING}`))) || k.startsWith(`partners-key:${start}`)) localStorage.removeItem(k);
}

/** State that survives closing the app. `clear` drops it after a save or Cancel. */
export function useDraft<T>(key: string, first: () => T): [T, (next: T | ((v: T) => T)) => void, () => void] {
  const [value, set] = useState<T>(() => readDraft<T>(key) ?? first());
  const now = useRef(value); now.current = value;
  const firstRef = useRef(first); firstRef.current = first;
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent).detail === key) { const v = readDraft<T>(key) ?? firstRef.current(); if (JSON.stringify(v) !== JSON.stringify(now.current)) { now.current = v; set(v); } } };
    window.addEventListener('partners-draft', on);
    return () => window.removeEventListener('partners-draft', on);
  }, [key]);
  const save = useCallback((next: T | ((v: T) => T)) => {
    const v = typeof next === 'function' ? (next as (v: T) => T)(now.current) : next;
    now.current = v; set(v); writeDraft(key, v);
  }, [key]);
  const clear = useCallback(() => writeDraft(key, null), [key]);
  return [value, save, clear];
}
