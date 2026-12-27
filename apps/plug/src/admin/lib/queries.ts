import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api, qs } from './api';
import type { Act, Biz, BizFull, BusinessStatus, Car, CatalogPart } from './types';

export const pages = <P, T>(d: { pages: P[] } | undefined, get: (p: P) => T[]): T[] => d?.pages.flatMap(get) ?? [];
const HOUR = 3600000;
export const useModels = () => useQuery({ queryKey: ['cars'], staleTime: HOUR, queryFn: ({ signal }) => api<{ models: { make: string; model: string }[] }>('/partners/catalogue/cars', { signal }) });
export const useCars = (make: string, model: string) => useQuery({ queryKey: ['cars', make, model], enabled: !!make && !!model, staleTime: HOUR, queryFn: ({ signal }) => api<{ cars: Car[] }>(`/partners/catalogue/cars${qs({ make, model })}`, { signal }) });
export function useParts(f: { q?: string; car?: string; year?: number | null }) {
  const q = f.q?.trim();
  return useQuery({ queryKey: ['parts', q, f.car, f.year], enabled: !!f.car || (q?.length ?? 0) >= 2, staleTime: 5 * 60000, queryFn: ({ signal }) => api<{ parts: CatalogPart[]; more: boolean }>(`/partners/catalogue/parts${qs({ q, car: f.car, year: f.year })}`, { signal }) });
}

export type Needs = { businesses: number; shops: number; photos: number; unlinked: number };
/** What waits for Roam: the menu's numbers and the bell. */
export const useNeeds = () => useQuery({ queryKey: ['admin', 'needs'], refetchInterval: 60000, refetchOnWindowFocus: true, queryFn: ({ signal }) => api<Needs>('/explorer/plug-admin/needs', { signal }) });

type BizPage = { businesses: Biz[]; next: { afterName: string; afterId: string } | null; counts: Record<BusinessStatus, number> };
export const useBusinesses = (f: { status?: string; q?: string; parish?: string | null; limit?: number }, enabled = true) => useInfiniteQuery({ queryKey: ['admin', 'businesses', f], enabled, initialPageParam: null as BizPage['next'], queryFn: ({ signal, pageParam }) => api<BizPage>(`/partners/admin/businesses${qs({ ...f, ...(pageParam ?? {}) })}`, { signal }), getNextPageParam: (p) => p.next });
export const useBusiness = (id: string) => useQuery({ queryKey: ['admin', 'business', id], queryFn: ({ signal }) => api<BizFull>(`/partners/admin/businesses/${encodeURIComponent(id)}`, { signal }) });

export type LogFilter = { who?: string | null; kind?: string | null; from?: string; to?: string; business?: string };
export type LogPage = { actions: Act[]; next: { beforeAt: string; beforeId: string } | null; people: { userId: string; name: string }[] };
export const askLog = (f: LogFilter, next: LogPage['next'], limit?: number, signal?: AbortSignal) => api<LogPage>(`/explorer/plug-admin/log${qs({ ...f, ...(next ?? {}), limit })}`, { signal });
export const useLog = (f: LogFilter) => useInfiniteQuery({ queryKey: ['admin', 'log', f], initialPageParam: null as LogPage['next'], queryFn: ({ signal, pageParam }) => askLog(f, pageParam, undefined, signal), getNextPageParam: (p) => p.next });
