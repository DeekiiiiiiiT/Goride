import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, messageOf, qs } from '../lib/api';
import { useActions } from '../lib/actions';
import { useDelayed } from '../lib/device';
import { count } from '../lib/format';
import { useStockSearch } from '../lib/queries';
import { useBusiness } from '../lib/session';
import type { Item } from '../lib/types';
import { Badge, Button, cx, Icon, PartTile, Spinner } from './kit';
import { useToast } from './overlay';

export const isLow = (i: Pick<Item, 'onHand' | 'lowStockAt'>) => i.onHand > 0 && i.lowStockAt !== null && i.onHand <= i.lowStockAt;
export const StockBadge = ({ item }: { item: Item }) => (item.archived ? <Badge>Archived</Badge> : item.onHand === 0 ? <Badge look="out">Out</Badge> : isLow(item) ? <Badge look="low">Low</Badge> : null);
export const subline = (i: Pick<Item, 'brand' | 'partNumber'>) => [i.brand, i.partNumber].filter(Boolean).join(' · ');

function useScan(shop: string | null, onFound: (i: Item) => void) {
  const { path, business } = useBusiness(); const qc = useQueryClient(); const toast = useToast();
  const [busy, setBusy] = useState(false);
  /** Enter, or a scanner's Enter: the exact code wins, then a single match. */
  const go = async (q: string): Promise<boolean> => {
    if (!q.trim() || busy) return false;
    setBusy(true);
    try {
      const r = await qc.fetchQuery({ queryKey: ['b', business.id, 'find', shop, q.trim()], staleTime: 0, queryFn: () => api<{ items: Item[]; exactId: string | null }>(path(`/stock${qs({ q: q.trim(), shop, limit: 8 })}`)) });
      const hit = r.items.find((i) => i.id === r.exactId) ?? (r.items.length === 1 ? r.items[0] : null);
      if (hit) { onFound(hit); return true; }
    } catch (e) { toast(messageOf(e), true); } finally { setBusy(false); }
    return false;
  };
  return { go, busy };
}
const isBarcode = (q: string) => /^\d{8,}$/.test(q.trim());

/** The scan-or-search box on Home (phone) and in the top bar (desktop). Each match can be sold straight away. */
export function StockSearch({ className }: { className?: string }) {
  const nav = useNavigate(); const { open } = useActions(); const { shop, canSave } = useBusiness();
  const [q, setQ] = useState(''); const [shown, setShown] = useState(false);
  const words = useDelayed(q, 200); const found = useStockSearch(words, shop?.id ?? null);
  const box = useRef<HTMLDivElement>(null);
  const openItem = (i: Item) => { setQ(''); setShown(false); nav(`/stock/${i.id}`); };
  const scan = useScan(shop?.id ?? null, openItem);
  const items = q.trim() && words.trim() ? found.data?.items ?? [] : [];
  useEffect(() => { // A scanner without an Enter key: a full barcode opens its part by itself.
    const id = found.data?.exactId; const hit = found.data?.items.find((i) => i.id === id);
    if (hit && !found.isPlaceholderData && isBarcode(words) && words === q) openItem(hit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found.data, found.isPlaceholderData, words]);
  useEffect(() => { const off = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setShown(false); }; document.addEventListener('pointerdown', off); return () => document.removeEventListener('pointerdown', off); }, []);
  const waiting = q.trim() !== words.trim() || found.isFetching || scan.busy;
  return (
    <div ref={box} role="search" className={cx('relative', className)} onKeyDown={(e) => { if (e.key === 'Escape') setShown(false); }}>
      <Icon name="qr_code_scanner" size={24} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-primary" />
      <input type="search" enterKeyHint="search" autoComplete="off" aria-label="Scan a barcode or search parts" placeholder="Scan a barcode or search parts" value={q} className="field !min-h-14 !pl-12 pr-11 md:!min-h-12 [&::-webkit-search-cancel-button]:hidden"
        onFocus={() => setShown(true)} onChange={(e) => { setQ(e.target.value); setShown(true); }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); const v = q; void scan.go(v).then((hit) => { if (!hit && v.trim()) { setShown(false); setQ(''); nav(`/stock${qs({ q: v.trim() })}`); } }); } }} />
      {q ? <button type="button" aria-label="Clear search" onClick={() => setQ('')} className="absolute right-0 top-1/2 grid h-12 w-12 -translate-y-1/2 md:h-11 md:w-11 place-items-center text-muted hover:text-ink">{waiting ? <Spinner /> : <Icon name="close" />}</button> : null}
      {shown && q.trim() ? (
        <div className="fade-in absolute inset-x-0 top-[calc(100%+6px)] z-40 max-h-[60dvh] overflow-y-auto rounded-card border border-control bg-canvas p-2 shadow-[var(--app-shadow-raised)]">
          {items.map((i) => (
            <div key={i.id} className="flex items-center gap-2 rounded-xl hover:bg-raised">
              <button type="button" onClick={() => openItem(i)} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-2 py-1.5 text-left">
                <PartTile name={i.name} /><span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{i.name}</span><span className="block text-[13px] text-muted">{[subline(i), `${count(i.onHand)} in stock`].filter(Boolean).join(' · ')}</span></span>
              </button>
              <Button look="primary" className="mr-1 !px-4" disabled={!canSave || i.onHand === 0} aria-label={`Sell ${i.name}`} onClick={() => { setQ(''); setShown(false); open({ do: 'sell', item: i.id }); }}>Sell</Button>
            </div>
          ))}
          {!items.length ? <p className="px-3 py-4 text-center text-[14px] text-muted">{waiting ? 'Searching…' : found.isError ? messageOf(found.error) : 'No match'}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

/** Find one part inside a sheet. */
export function PickItem({ label, onPick, action = 'Choose', allowEmpty = false, focus, shopId, keep }: { /** The shop to look in; the current one if left out. */ shopId?: string; /** Keep the box's words after a pick. */ keep?: boolean; label: string; onPick: (i: Item) => void; action?: string; allowEmpty?: boolean; focus?: boolean }) {
  const b = useBusiness(); const shop = shopId ?? b.shop?.id ?? null; const [q, setQ] = useState(''); const words = useDelayed(q, 200);
  const found = useStockSearch(words, shop);
  const pick = (i: Item) => { if (!keep) setQ(''); onPick(i); };
  const scan = useScan(shop, (i) => { if (allowEmpty || i.onHand > 0) pick(i); });
  const live = !!q.trim() && !!words.trim(); const items = live ? found.data?.items ?? [] : [];
  useEffect(() => {
    const hit = found.data?.items.find((i) => i.id === found.data?.exactId);
    if (hit && !found.isPlaceholderData && isBarcode(words) && words === q && (allowEmpty || hit.onHand > 0)) pick(hit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found.data, found.isPlaceholderData, words]);
  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <Icon name="qr_code_scanner" className="pointer-events-none absolute left-3.5 top-3.5 text-primary" />
        <input data-autofocus={focus || undefined} type="search" autoComplete="off" enterKeyHint="search" aria-label={label} placeholder={label} value={q} onChange={(e) => setQ(e.target.value)} className="field !pl-11"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void scan.go(q); } }} />
      </div>
      {live ? (
        <ul className="flex flex-col rounded-card border border-line">
          {items.map((i) => { const off = !allowEmpty && i.onHand === 0; return (
            <li key={i.id} className="border-b border-line last:border-0"><button type="button" disabled={off} aria-label={`${action} ${i.name}${i.brand ? `, ${i.brand}` : ''}`} onClick={() => pick(i)} className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left hover:bg-raised disabled:opacity-50">
              <PartTile name={i.name} /><span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{i.name}</span><span className="block text-[13px] text-muted">{[subline(i), `${count(i.onHand)} in stock`, i.shelfSpot].filter(Boolean).join(' · ')}</span></span>
              <Icon name={off ? 'block' : 'add'} className="text-primary" />
            </button></li>); })}
          {!items.length ? <li className="px-3 py-4 text-center text-[14px] text-muted">{found.isFetching || q !== words ? 'Searching…' : found.isError ? messageOf(found.error) : 'No match'}</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
