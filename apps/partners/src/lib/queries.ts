import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { MorningAlerts } from './alerts';
import { api, qs } from './api';
import { useBusiness } from './session';
import type { SalesDates } from './salesDates';
import type { LabelRow } from './labels';
import type { PricePart } from './prices';
import { byThisClock } from './holdAsks';
import type { GarageStep } from './sections';
import type { ShopServices } from './services';
import { byThisClock as jobsByThisClock, type Job, type JobCounts, type JobList, type JobTimes } from './jobs';
import type { Ask, Business, Car, CatalogPart, Hold, HoldAsk, Invite, Item, LateSale, Member, Move, NotSelling, OrderedPage, PastPrice, PlugResults, PriceChange, PriceChangePage, Reorder, RunningCount, Sale, SalesReport, Shop, Supplier, Upload } from './types';

/** Offline, the rows of the last shop or filter must not stand in for the one just picked. */
export function fresh<D, Q extends { data: D | undefined; isPending: boolean; isPlaceholderData: boolean; fetchStatus: string }>(q: Q): Q {
  return q.isPlaceholderData && q.fetchStatus === 'paused' ? { ...q, data: undefined, isPending: true } : q;
}

export type StockTotals = { /** A garage only. */ jobs?: JobCounts | null; items: number; low: number; out: number; notLinked: number; faulty: number; /** The shelf count that's running in this shop. */ count?: RunningCount | null; holds?: { held: number; missing: number; ranOut: number; /** Customers on Roam Plug waiting for an answer. */ asking?: number }; /** Asked for, added by Roam, not linked yet. */ added?: number; /** Sales made offline that need attention. */ late?: number; /** The newest message from Roam this person hasn't closed. Owners and managers. */ notice?: Notice | null; /** Mechanics is on: what is done and what is left before the first order. Owners and managers. */ garage?: GarageStep[] | null };
export type Notice = { id: string; title: string; body: string; link: string | null };
export function useHome(shop: string | null) {
  const { business, path } = useBusiness();
  return useQuery({ queryKey: ['b', business.id, 'home', shop], queryFn: ({ signal }) => api<StockTotals>(path(`/home${qs({ shop })}`), { signal }), enabled: business.status !== 'closed' });
}
export type StockFilters = { shop?: string | null; q?: string; low?: boolean; out?: boolean; notLinked?: boolean; noPhoto?: boolean; faulty?: boolean; archived?: boolean; condition?: string; partType?: string; supplier?: string; /** Not the parts of closed shops. */ openOnly?: boolean; sort?: string; limit?: number };
type StockPage = { items: Item[]; next: { afterKey: string; afterId: string } | null; exactId: string | null };
export function useStock(f: StockFilters, enabled = true) {
  const { business, path } = useBusiness();
  return fresh(useInfiniteQuery({
    queryKey: ['b', business.id, 'stock', f], enabled, initialPageParam: null as StockPage['next'],
    queryFn: ({ signal, pageParam }) => api<StockPage>(path(`/stock${qs({ ...f, ...(pageParam ?? {}) })}`), { signal }),
    getNextPageParam: (p) => p.next, placeholderData: keepPreviousData,
  }));
}
/** A few matches while typing, for the search boxes. */
export function useStockSearch(q: string, shop: string | null) {
  const { business, path } = useBusiness(); const words = q.trim();
  return fresh(useQuery({ queryKey: ['b', business.id, 'find', shop, words], enabled: !!words, queryFn: ({ signal }) => api<StockPage>(path(`/stock${qs({ q: words, shop, limit: 8 })}`), { signal }), placeholderData: keepPreviousData }));
}
type HoldList = { now?: string; holds: Hold[]; /** A customer could ask right now. */ askable?: boolean; /** Customers waiting for an answer, the one that ends first on top. */ asks?: HoldAsk[] };
/** Every hold in the business: at most 500, so shops, parts and customers are looked up here, never in an address. `live`: a hold can run out while the page is open. `watch`: for customers' asks, on every page: often only while one could come in. */
export function useHolds(enabled = true, live = false, watch = false) {
  const { business, path } = useBusiness();
  return useQuery<HoldList>({ queryKey: ['b', business.id, 'holds'], enabled, refetchInterval: ({ state: { data: d } }) => ((live || watch) && (d?.askable || d?.asks?.length) ? 30000 : live ? 60000 : watch ? 300000 : false), queryFn: async ({ signal }) => { const r = await api<HoldList>(path('/holds'), { signal }); return r.asks ? { ...r, asks: byThisClock(r.asks, r.now, Date.now()) } : r; } });
}
export function useLateSales() {
  const { business, path } = useBusiness();
  return useQuery({ queryKey: ['b', business.id, 'late'], queryFn: ({ signal }) => api<{ sales: LateSale[] }>(path('/late-sales'), { signal }) });
}
/** Parts Roam was asked to list. */
export function useAsks() {
  const { business, path } = useBusiness();
  return useQuery({ queryKey: ['b', business.id, 'asks'], queryFn: ({ signal }) => api<{ asks: Ask[] }>(path('/asks'), { signal }) });
}
export function useItem(id: string | undefined) {
  const { business, path } = useBusiness();
  return useQuery({ queryKey: ['b', business.id, 'item', id], enabled: !!id, queryFn: ({ signal }) => api<Item>(path(`/stock/${encodeURIComponent(id!)}`), { signal }) });
}
/** What this shop has that goes in this part's place. */
export function useSwaps(id: string | undefined) {
  const { business, path } = useBusiness();
  return useQuery({ queryKey: ['b', business.id, 'swaps', id], enabled: !!id, queryFn: ({ signal }) => api<{ swaps: Item[] }>(path(`/stock/${encodeURIComponent(id!)}/swaps`), { signal }) });
}
export function useFits(item: Item | undefined) {
  const { business, path } = useBusiness();
  return useQuery({ queryKey: ['b', business.id, 'fits', item?.id, item?.part?.id], enabled: !!item?.linked, staleTime: 10 * 60000, queryFn: ({ signal }) => api<{ cars: Car[]; more: boolean }>(path(`/stock/${item!.id}/fits`), { signal }) });
}
export type MoveFilters = { kinds?: string; from?: string; to?: string; who?: string; shop?: string | null; item?: string; q?: string; limit?: number };
type MovePage = { moves: Move[]; next: { afterAt: string; afterSeq: number } | null };
export function useMoves(f: MoveFilters, enabled = true) {
  const { business, path } = useBusiness();
  return fresh(useInfiniteQuery({
    queryKey: ['b', business.id, 'moves', f], enabled, initialPageParam: null as MovePage['next'],
    queryFn: ({ signal, pageParam }) => api<MovePage>(path(`/moves${qs({ ...f, ...(pageParam ?? {}) })}`), { signal }),
    getNextPageParam: (p) => p.next, placeholderData: keepPreviousData,
  }));
}
export function useSalesReport(d: SalesDates, shop: string | null) {
  const { business, path } = useBusiness(); const f = { from: d.from, to: d.to, beforeFrom: d.before.from, beforeTo: d.before.to, shop };
  return fresh(useQuery({ queryKey: ['b', business.id, 'report', 'sales', f], queryFn: ({ signal }) => api<SalesReport>(path(`/reports/sales${qs(f)}`), { signal }), placeholderData: keepPreviousData }));
}
export function useNotSelling(days: number, shop: string | null, limit = 50) {
  const { business, path } = useBusiness();
  return fresh(useInfiniteQuery({
    queryKey: ['b', business.id, 'report', 'not-selling', days, shop, limit], initialPageParam: null as NotSelling['next'],
    queryFn: ({ signal, pageParam }) => api<NotSelling>(path(`/reports/not-selling${qs({ days, shop, limit, ...(pageParam ?? {}) })}`), { signal }),
    getNextPageParam: (p) => p.next, placeholderData: keepPreviousData,
  }));
}
export function usePlugResults(shop: string | null, last: boolean) {
  const { business, path } = useBusiness();
  return fresh(useQuery({ queryKey: ['b', business.id, 'plug', shop, last], enabled: !!shop, queryFn: ({ signal }) => api<PlugResults>(path(`/roam-plug${qs({ shop, week: last ? 'last' : 'this' })}`), { signal }), placeholderData: keepPreviousData }));
}
export function useReorder(cover: number, shop: string | null, enabled = true) {
  const { business, path } = useBusiness();
  return fresh(useQuery({ queryKey: ['b', business.id, 'reorder', cover, shop], enabled, queryFn: ({ signal }) => api<Reorder>(path(`/reorder${qs({ cover, shop })}`), { signal }), placeholderData: keepPreviousData }));
}
export function useOrdered(shop: string | null) {
  const { business, path } = useBusiness();
  return fresh(useInfiniteQuery({
    queryKey: ['b', business.id, 'reorder', 'ordered', shop], initialPageParam: null as OrderedPage['next'],
    queryFn: ({ signal, pageParam }) => api<OrderedPage>(path(`/reorder/ordered${qs({ shop, limit: 50, ...(pageParam ?? {}) })}`), { signal }),
    getNextPageParam: (p) => p.next, placeholderData: keepPreviousData,
  }));
}
export function useSuppliers() {
  const { business, path } = useBusiness();
  return useQuery({ queryKey: ['b', business.id, 'suppliers'], queryFn: ({ signal }) => api<{ suppliers: Supplier[] }>(path('/suppliers'), { signal }) });
}
export function useMorningAlerts(enabled = true) {
  const { business, path } = useBusiness();
  return useQuery({ queryKey: ['b', business.id, 'morning-alerts'], enabled, queryFn: ({ signal }) => api<MorningAlerts>(path('/morning-alerts'), { signal }) });
}
/** Everything the Stock filters show, not only what's loaded: their ids. */
export function usePickIds(f: Omit<StockFilters, 'sort' | 'archived' | 'openOnly' | 'limit'>, enabled: boolean) {
  const { business, path } = useBusiness(); const filter = { ...f, shop: f.shop ?? undefined };
  return useQuery({ queryKey: ['b', business.id, 'prices', 'ids', filter], enabled, queryFn: ({ signal }) => api<{ ids: string[]; total: number }>(path('/prices/parts'), { method: 'POST', body: { filter }, signal }) });
}
/** The picked parts as they are now. `picked` stands for the list: taking one off doesn't ask again. */
export function usePriceParts(picked: number, ids: string[]) {
  const { business, path } = useBusiness();
  return useQuery({ queryKey: ['b', business.id, 'prices', 'parts', picked], enabled: ids.length > 0, queryFn: ({ signal }) => api<{ parts: PricePart[]; total: number }>(path('/prices/parts'), { method: 'POST', body: { ids }, signal }) });
}
export function usePriceChanges() {
  const { business, path } = useBusiness(); type P = { changes: PriceChange[]; next: { afterAt: string; afterId: string } | null };
  return useInfiniteQuery({ queryKey: ['b', business.id, 'prices', 'changes'], initialPageParam: null as P['next'], queryFn: ({ signal, pageParam }) => api<P>(path(`/prices${qs({ ...(pageParam ?? {}) })}`), { signal }), getNextPageParam: (p) => p.next });
}
export function usePriceChange(id: string) {
  const { business, path } = useBusiness();
  return useInfiniteQuery({ queryKey: ['b', business.id, 'prices', 'change', id], enabled: !!id, initialPageParam: null as number | null, queryFn: ({ signal, pageParam }) => api<PriceChangePage>(path(`/prices/${encodeURIComponent(id)}${qs({ after: pageParam })}`), { signal }), getNextPageParam: (p) => p.next });
}
export function usePriceHistory(item: string) {
  const { business, path } = useBusiness(); type P = { prices: PastPrice[]; next: number | null };
  return useInfiniteQuery({ queryKey: ['b', business.id, 'prices', 'history', item], initialPageParam: null as number | null, queryFn: ({ signal, pageParam }) => api<P>(path(`/stock/${item}/prices${qs({ before: pageParam })}`), { signal }), getNextPageParam: (p) => p.next });
}
export function useShelves(shop: string | null) {
  const { business, path } = useBusiness();
  return useQuery({ queryKey: ['b', business.id, 'labels', 'shelves', shop], enabled: !!shop, queryFn: ({ signal }) => api<{ shelves: { shelf: string | null; parts: number }[]; noBarcode: number }>(path(`/shelves${qs({ shop })}`), { signal }) });
}
export type LabelsPage = { labels: Omit<LabelRow, 'n'>[]; total: number; next: number | null };
export function useSale(id: string) {
  const { business, path } = useBusiness();
  return useQuery({ queryKey: ['b', business.id, 'sale', id], queryFn: ({ signal }) => api<Sale>(path(`/sales/${id}`), { signal }) });
}
export function useBusinessDetails() {
  const { business } = useBusiness();
  return useQuery({ queryKey: ['b', business.id, 'details'], queryFn: ({ signal }) => api<Business>(`/b/${business.id}`, { signal }), enabled: business.status !== 'closed' });
}
/** A garage's open jobs, one shop or all. Asks often while something waits for an answer. */
export function useJobs(shop: string | null) {
  const { business, path, fixes } = useBusiness();
  return useQuery<JobList>({ queryKey: ['b', business.id, 'jobs', 'open', shop], enabled: fixes, refetchOnWindowFocus: true, refetchInterval: ({ state: { data: d } }) => (d?.orders.some((o) => o.state === 'asked' || o.offer || o.pricesOpen) ? 20000 : 60000),
    queryFn: async ({ signal }) => { const r = await api<JobList>(path(`/orders${qs({ shop })}`), { signal }); return { ...r, orders: jobsByThisClock(r.orders, r.now, Date.now()) }; } });
}
/** What kinds of job Roam has, for a price. */
export function useJobKinds() {
  const { business, path } = useBusiness();
  return useQuery({ queryKey: ['b', business.id, 'job-kinds'], staleTime: 3600000, queryFn: ({ signal }) => api<{ kinds: { kind: string; name: string }[] }>(path('/orders/kinds'), { signal }) });
}
export function useJob(id: string) {
  const { business, path } = useBusiness();
  return useQuery<{ now: string; order: Job }>({ queryKey: ['b', business.id, 'jobs', 'one', id], enabled: !!id, refetchOnWindowFocus: true, refetchInterval: ({ state: { data: d } }) => (!d || d.order.endedAt ? false : d.order.state === 'asked' || d.order.offer || d.order.pricesOpen ? 20000 : 60000),
    queryFn: async ({ signal }) => { const r = await api<{ now: string; order: Job }>(path(`/orders/${encodeURIComponent(id)}`), { signal }); return { ...r, order: jobsByThisClock([r.order], r.now, Date.now())[0] }; } });
}
/** Finished ones. A plate is somebody's: it's never in an address. */
export function useDoneJobs(shop: string | null, find: string) {
  const { business, path } = useBusiness(); type C = { afterAt: string; afterId: string } | null;
  return fresh(useInfiniteQuery({
    queryKey: ['b', business.id, 'jobs', 'done', shop, find], initialPageParam: null as C, placeholderData: keepPreviousData,
    queryFn: ({ signal, pageParam }) => (find ? api<JobList>(path('/orders/find'), { method: 'POST', body: { find, ...(shop ? { shop } : {}), ...(pageParam ?? {}) }, signal }) : api<JobList>(path(`/orders${qs({ show: 'done', shop, ...(pageParam ?? {}) })}`), { signal })),
    getNextPageParam: (p): C => { const l = p.orders[p.orders.length - 1]; return p.more && l?.endedAt ? { afterAt: l.endedAt, afterId: l.id } : null; },
  }));
}
export function useJobTotals(shop: string | null, d: { from: string; to: string } | null) {
  const { business, path } = useBusiness();
  return fresh(useQuery({ queryKey: ['b', business.id, 'jobs', 'totals', shop, d?.from, d?.to], enabled: !!d, queryFn: ({ signal }) => api<{ jobs: number; bills: number; notPaid: number }>(path(`/orders/totals${qs({ ...d!, shop })}`), { signal }), placeholderData: keepPreviousData }));
}
export function useJobTimes(shop: string | null, day: string | null) {
  const { business, path } = useBusiness();
  return useQuery({ queryKey: ['b', business.id, 'jobs', 'times', shop, day], enabled: !!shop, queryFn: ({ signal }) => api<JobTimes>(path(`/shops/${shop}/times${qs({ day })}`), { signal }), placeholderData: keepPreviousData });
}
/** For the bar over every page and the number on Jobs. */
export function useNewOrders() {
  const { business, path, fixes } = useBusiness();
  return useQuery({ queryKey: ['b', business.id, 'new-orders'], enabled: fixes && business.status !== 'closed', refetchOnWindowFocus: true, refetchInterval: 30000, queryFn: ({ signal }) => api<JobCounts>(path('/new-orders'), { signal }) });
}
/** What one garage does and costs, and whether it takes orders. */
export function useServices(shop: string | null) {
  const { business, path } = useBusiness();
  return useQuery({ queryKey: ['b', business.id, 'services', shop], enabled: !!shop, queryFn: ({ signal }) => api<ShopServices>(path(`/shops/${shop}/services`), { signal }) });
}
export function useShops() {
  const { business, path } = useBusiness();
  return useQuery({ queryKey: ['b', business.id, 'shops'], queryFn: ({ signal }) => api<{ shops: Shop[] }>(path('/shops'), { signal }) });
}
export function usePeople(enabled: boolean) {
  const { business, path } = useBusiness();
  return useQuery({ queryKey: ['b', business.id, 'people'], enabled, queryFn: ({ signal }) => api<{ members: Member[]; invites: Invite[] }>(path('/people'), { signal }) });
}
export function useUploads(enabled: boolean) {
  const { business, path } = useBusiness();
  return useInfiniteQuery({
    queryKey: ['b', business.id, 'uploads'], enabled, initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) => api<{ uploads: Upload[] }>(path(`/uploads${qs({ before: pageParam, limit: 50 })}`), { signal }),
    getNextPageParam: (p) => (p.uploads.length === 50 ? p.uploads[49].loadedAt : null),
  });
}
const HOUR = 60 * 60000;
export const useModels = (enabled = true) => useQuery({ queryKey: ['cars'], enabled, staleTime: HOUR, queryFn: ({ signal }) => api<{ models: { make: string; model: string }[] }>('/catalogue/cars', { signal }) });
export const useCars = (make: string, model: string) => useQuery({ queryKey: ['cars', make, model], enabled: !!make && !!model, staleTime: HOUR, queryFn: ({ signal }) => api<{ cars: Car[] }>(`/catalogue/cars${qs({ make, model })}`, { signal }) });
export function useParts(f: { q?: string; car?: string; year?: number | null }) {
  const q = f.q?.trim();
  return useQuery({ queryKey: ['parts', q, f.car, f.year], enabled: !!f.car || (q?.length ?? 0) >= 2, staleTime: 5 * 60000, queryFn: ({ signal }) => api<{ parts: CatalogPart[]; more: boolean }>(`/catalogue/parts${qs({ q, car: f.car, year: f.year })}`, { signal }) });
}
export const pages = <P, T>(d: { pages: P[] } | undefined, get: (p: P) => T[]): T[] => d?.pages.flatMap(get) ?? [];
