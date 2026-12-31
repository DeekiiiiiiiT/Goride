import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api, qs } from './api';
import type { Health } from './health';
import type { Complaint, ComplaintRow, OneOrder, OrderRow, OrdersHome } from './orders';
import type { Act, Biz, BizFull, BusinessStatus, Car, CatalogPart } from './types';

export const pages = <P, T>(d: { pages: P[] } | undefined, get: (p: P) => T[]): T[] => d?.pages.flatMap(get) ?? [];
const HOUR = 3600000;
export const useModels = () => useQuery({ queryKey: ['cars'], staleTime: HOUR, queryFn: ({ signal }) => api<{ models: { make: string; model: string }[] }>('/partners/catalogue/cars', { signal }) });
export const useCars = (make: string, model: string) => useQuery({ queryKey: ['cars', make, model], enabled: !!make && !!model, staleTime: HOUR, queryFn: ({ signal }) => api<{ cars: Car[] }>(`/partners/catalogue/cars${qs({ make, model })}`, { signal }) });
export function useParts(f: { q?: string; car?: string; year?: number | null }) {
  const q = f.q?.trim();
  return useQuery({ queryKey: ['parts', q, f.car, f.year], enabled: !!f.car || (q?.length ?? 0) >= 2, staleTime: 5 * 60000, queryFn: ({ signal }) => api<{ parts: CatalogPart[]; more: boolean }>(`/partners/catalogue/parts${qs({ q, car: f.car, year: f.year })}`, { signal }) });
}

export type Needs = { businesses: number; /** Approved businesses asking to do something more. */ sections: number; shops: number; photos: number; unlinked: number; health: number; /** Something's wrong with an order. */ complaints: number; /** New businesses too, asking to be a mechanic. */ mechanics: number };
/** What waits for Roam: the menu's numbers and the bell. */
export const useNeeds = () => useQuery({ queryKey: ['admin', 'needs'], refetchInterval: 60000, refetchOnWindowFocus: true, queryFn: ({ signal }) => api<Needs>('/explorer/plug-admin/needs', { signal }) });

type BizPage = { businesses: Biz[]; next: { afterName: string; afterId: string } | null; counts: Record<BusinessStatus, number> };
export const useBusinesses = (f: { status?: string; asking?: string; section?: string; q?: string; parish?: string | null; limit?: number }, enabled = true) => useInfiniteQuery({ queryKey: ['admin', 'businesses', f], enabled, initialPageParam: null as BizPage['next'], queryFn: ({ signal, pageParam }) => api<BizPage>(`/partners/admin/businesses${qs({ ...f, ...(pageParam ?? {}) })}`, { signal }), getNextPageParam: (p) => p.next });
export const useBusiness = (id: string) => useQuery({ queryKey: ['admin', 'business', id], queryFn: ({ signal }) => api<BizFull>(`/partners/admin/businesses/${encodeURIComponent(id)}`, { signal }) });

export type Person = { id: string; name: string; email: string | null; joinedAt: string; lastIn: string | null; you: boolean; staff: boolean; state: 'active' | 'suspended'; suspended: { at: string; by: string | null; reason: string } | null; sent: { places: number; reports: number; used: number; notUsed: number }; businesses: { id: string; name: string; role: string }[] };
export type PersonRow = Pick<Person, 'id' | 'name' | 'email' | 'joinedAt' | 'lastIn' | 'state'>;
type PeoplePage = { people: PersonRow[]; next: { beforeAt: string; beforeId: string } | null; counts: { all: number; active: number; suspended: number } };
export const usePeople = (f: { q?: string; state?: string; limit?: number }, enabled = true) => useInfiniteQuery({ queryKey: ['admin', 'people', f], enabled, initialPageParam: null as PeoplePage['next'], queryFn: ({ signal, pageParam }) => api<PeoplePage>(`/explorer/plug-admin/people${qs({ ...f, ...(pageParam ?? {}) })}`, { signal }), getNextPageParam: (p) => p.next });
export const usePerson = (id: string) => useQuery({ queryKey: ['admin', 'person', id], queryFn: ({ signal }) => api<Person>(`/explorer/plug-admin/people/${encodeURIComponent(id)}`, { signal }) });

/** count null: fewer than 5. The server never says the number. */
export type WantedRow = { key: string; name: string; number: string | null; maker: string | null; count: number | null; cars: string[] };
export type WantedOne = Omit<WantedRow, 'cars'> & { step: 'day' | 'week'; times: { from: string; count: number }[] | null; cars: { car: string; count: number }[]; other: number | null };
type WantedPage = { rows: WantedRow[]; most: number | null; next: string | null };
export const useWanted = (days: string) => useInfiniteQuery({ queryKey: ['admin', 'wanted', days], initialPageParam: null as string | null, queryFn: ({ signal, pageParam }) => api<WantedPage>(`/explorer/plug-admin/wanted${qs({ days, after: pageParam })}`, { signal }), getNextPageParam: (p) => p.next });
export const useWantedOne = (key: string, days: string) => useQuery({ queryKey: ['admin', 'wanted-one', key, days], queryFn: ({ signal }) => api<WantedOne>(`/explorer/plug-admin/wanted/one${qs({ key, days })}`, { signal }) });

export const useHealth = () => useQuery({ queryKey: ['admin', 'health'], refetchInterval: 60000, queryFn: ({ signal }) => api<Health>('/explorer/plug-admin/health', { signal }) });
export type OverviewData = { people: number; newPeople: number; businesses: number; inStock: number; wanted: WantedRow[]; health: Health };
export const useOverview = () => useQuery({ queryKey: ['admin', 'overview'], refetchInterval: 120000, queryFn: ({ signal }) => api<OverviewData>('/explorer/plug-admin/overview', { signal }) });
type Spot = { id: string; shop: string; business: string; businessId: string };
export type HoldShop = Spot & { asked: number; yes: number; no: number; missed: number };
export type OffShop = Spot & { parish: string; offAt: string };
export const useHolds = (days: string) => useQuery({ queryKey: ['admin', 'holds', days], queryFn: ({ signal }) => api<{ asked: number; yes: number; no: number; missed: number; allShops: number; shops: HoldShop[]; off: OffShop[] }>(`/explorer/plug-admin/holds${qs({ days })}`, { signal }) });

export const useOrders = (days: string) => useQuery({ queryKey: ['admin', 'orders', days], queryFn: ({ signal }) => api<OrdersHome>(`/explorer/plug-admin/orders${qs({ days })}`, { signal }) });
type Next = { beforeAt: string; beforeId: string } | null;
export const useOrderList = (f: { show: string; code?: string }) => useInfiniteQuery({ queryKey: ['admin', 'order-list', f], initialPageParam: null as Next, queryFn: ({ signal, pageParam }) => api<{ orders: OrderRow[]; next: Next }>(`/explorer/plug-admin/orders/list${qs({ ...f, ...(pageParam ?? {}) })}`, { signal }), getNextPageParam: (p) => p.next });
export const useOrder = (id: string) => useQuery({ queryKey: ['admin', 'order', id], queryFn: ({ signal }) => api<OneOrder>(`/explorer/plug-admin/orders/${encodeURIComponent(id)}`, { signal }) });
export const useComplaints = (show: string, enabled = true) => useInfiniteQuery({ queryKey: ['admin', 'complaints', show], enabled, initialPageParam: null as Next, queryFn: ({ signal, pageParam }) => api<{ complaints: ComplaintRow[]; next: Next; open: number; closed: number }>(`/explorer/plug-admin/complaints${qs({ show, ...(pageParam ?? {}) })}`, { signal }), getNextPageParam: (p) => p.next });
export const useComplaint = (id: string | null) => useQuery({ queryKey: ['admin', 'complaint', id], enabled: !!id, queryFn: ({ signal }) => api<Complaint>(`/explorer/plug-admin/complaints/${encodeURIComponent(id!)}`, { signal }) });

export type Audience = 'people' | 'businesses';
/** testedAt: this person tested these very words. */
export type Message = { id: string; title: string; body: string; link: string | null; audience: Audience; country: string; countryName: string; status: 'draft' | 'sending' | 'sent' | 'stopped'; version: number; at: string; by: string; total: number; sent: number; gaveUp: number; testedAt: string | null };
type MessagePage = { messages: Message[]; next: { beforeAt: string; beforeId: string } | null };
const GOING = 4000;
export const useMessages = () => useInfiniteQuery({ queryKey: ['admin', 'messages'], initialPageParam: null as MessagePage['next'], queryFn: ({ signal, pageParam }) => api<MessagePage>(`/explorer/plug-admin/messages${qs({ ...(pageParam ?? {}) })}`, { signal }), getNextPageParam: (p) => p.next, refetchInterval: (q) => (q.state.data?.pages.some((p) => p.messages.some((m) => m.status === 'sending')) ? GOING : false) });
export const useMessage = (id: string | null) => useQuery({ queryKey: ['admin', 'message', id], enabled: !!id, queryFn: ({ signal }) => api<Message>(`/explorer/plug-admin/messages/${encodeURIComponent(id!)}`, { signal }), refetchInterval: (q) => (q.state.data?.status === 'sending' ? GOING : false) });
export const useReach = (audience: Audience, country: string) => useQuery({ queryKey: ['admin', 'reach', audience, country], queryFn: ({ signal }) => api<{ count: number; countries: { code: string; name: string }[] }>(`/explorer/plug-admin/messages/reach${qs({ audience, country })}`, { signal }) });

export type Section = { name: 'add' | 'fuel' | 'vehicle' | 'papers' | 'parts' | 'go' | 'mechanics'; on: boolean; since: string | null };
export type Contact = { country: string; name: string; example: string; dialCode: string; whatsapp: string | null; email: string | null };
export type AppRules = { minBuild: number | null; whatsNew: string[]; whatsNewBuild: number | null };
export type Settings = { sections: Section[]; contacts: Contact[]; scans: Health['scans']; app: AppRules };
export const useSettings = () => useQuery({ queryKey: ['admin', 'settings'], queryFn: ({ signal }) => api<Settings>('/explorer/plug-admin/settings', { signal }) });

export type LogFilter = { who?: string | null; kind?: string | null; from?: string; to?: string; business?: string };
export type LogPage = { actions: Act[]; next: { beforeAt: string; beforeId: string } | null; people: { userId: string; name: string }[] };
export const askLog = (f: LogFilter, next: LogPage['next'], limit?: number, signal?: AbortSignal) => api<LogPage>(`/explorer/plug-admin/log${qs({ ...f, ...(next ?? {}), limit })}`, { signal });
export const useLog = (f: LogFilter) => useInfiniteQuery({ queryKey: ['admin', 'log', f], initialPageParam: null as LogPage['next'], queryFn: ({ signal, pageParam }) => askLog(f, pageParam, undefined, signal), getNextPageParam: (p) => p.next });
