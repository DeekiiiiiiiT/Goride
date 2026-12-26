import { useSyncExternalStore } from 'react';
import { keep, read } from './store';
let has = read<boolean>('plug-has-car') === true;
const heard = new Set<() => void>();
export function setHasCar(next: boolean) { if (next === has) return; has = next; keep('plug-has-car', next); heard.forEach((tell) => tell()); }
export const useHasCar = () => useSyncExternalStore((tell) => { heard.add(tell); return () => heard.delete(tell); }, () => has);
