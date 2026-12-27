import { useEffect, useState, useSyncExternalStore } from 'react';

const media = (q: string) => { const watch = (cb: () => void) => { const m = window.matchMedia(q); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); }; return () => useSyncExternalStore(watch, () => window.matchMedia(q).matches); };
export const usePhone = media('(max-width: 767px)');
export const useWide = media('(min-width: 1024px)');
export { useOnline } from './link';

export function useDelayed<T>(value: T, ms = 250): T {
  const [v, set] = useState(value);
  useEffect(() => { const id = setTimeout(() => set(value), ms); return () => clearTimeout(id); }, [value, ms]);
  return v;
}
export function useTitle(title: string) { useEffect(() => { document.title = `${title} · Roam Plug Admin`; }, [title]); }

export type Look = 'light' | 'dark' | 'same';
const LOOK = 'plug-admin-look'; const night = window.matchMedia('(prefers-color-scheme: dark)');
export const lookNow = (): Look => { const v = localStorage.getItem(LOOK); return v === 'light' || v === 'dark' ? v : 'same'; };
export function applyLook(look = lookNow()) {
  if (look === 'same') localStorage.removeItem(LOOK); else localStorage.setItem(LOOK, look);
  const dark = look === 'dark' || (look === 'same' && night.matches);
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#0d0c26' : '#eceefb');
}
night.addEventListener('change', () => applyLook());
