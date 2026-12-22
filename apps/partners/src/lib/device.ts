import { useEffect, useState, useSyncExternalStore } from 'react';

const PHONE = '(max-width: 767px)';
const watchPhone = (cb: () => void) => { const m = window.matchMedia(PHONE); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); };
/** Phone layout. Tablet and desktop share the desktop layout (plan §6). */
export const usePhone = () => useSyncExternalStore(watchPhone, () => window.matchMedia(PHONE).matches);

const watchOnline = (cb: () => void) => { window.addEventListener('online', cb); window.addEventListener('offline', cb); return () => { window.removeEventListener('online', cb); window.removeEventListener('offline', cb); }; };
export const useOnline = () => useSyncExternalStore(watchOnline, () => navigator.onLine);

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
}
