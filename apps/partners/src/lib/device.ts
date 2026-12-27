import { useEffect, useState, useSyncExternalStore } from 'react';

const PHONE = '(max-width: 767px)';
const watchPhone = (cb: () => void) => { const m = window.matchMedia(PHONE); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); };
/** Phone layout. Tablet and desktop share the desktop layout (plan §6). */
export const usePhone = () => useSyncExternalStore(watchPhone, () => window.matchMedia(PHONE).matches);

const WIDE = '(min-width: 1024px)';
const watchWide = (cb: () => void) => { const m = window.matchMedia(WIDE); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); };
/** A computer's width, where the two layouts above don't tell a tablet apart. */
export const useWide = () => useSyncExternalStore(watchWide, () => window.matchMedia(WIDE).matches);
/** A touch device whose browser lets us ask for a camera. Computers keep typing and USB scanners. */
export const canScan = () => window.matchMedia('(any-pointer: coarse)').matches && !!navigator.mediaDevices?.getUserMedia;

export { useOnline } from './link';
import { phoneBars } from './phone';

export function useDelayed<T>(value: T, ms = 250): T {
  const [v, set] = useState(value);
  useEffect(() => { const id = setTimeout(() => set(value), ms); return () => clearTimeout(id); }, [value, ms]);
  return v;
}
export function useTitle(title: string) { useEffect(() => { document.title = `${title} · Roam Plug Partners`; }, [title]); }

const THEME = 'partners-theme';
export const isDark = () => localStorage.getItem(THEME) !== 'light';
export function applyTheme(dark = isDark()) {
  localStorage.setItem(THEME, dark ? 'dark' : 'light');
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#050b1a' : '#eef4ff');
  phoneBars(dark);
}
/** The time now, going forward by itself: minutes left on screen stay true. */
export function useNow(every = 10000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), every); return () => clearInterval(t); }, [every]);
  return now;
}
