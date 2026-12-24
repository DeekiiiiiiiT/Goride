import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { messageOf, qs } from '../lib/api';
import { useActions } from '../lib/actions';
import { canScan, useDelayed, useOnline } from '../lib/device';
import { count } from '../lib/format';
import { useCanSell, useFind, useSellSearch } from '../lib/offline';
import { useBusiness } from '../lib/session';
import type { Item } from '../lib/types';
import { Badge, Button, cx, Icon, PartTile, Spinner } from './kit';
import { Camera, CameraButton, useCamera, type Said } from './camera';
import { useToast } from './overlay';
import { isOnline } from '../lib/link';

export const isLow = (i: Pick<Item, 'onHand' | 'lowStockAt'>) => i.onHand > 0 && i.lowStockAt !== null && i.onHand <= i.lowStockAt;
export const StockBadge = ({ item }: { item: Item }) => (item.archived ? <Badge>Archived</Badge> : item.onHand === 0 ? <Badge look="out">Out</Badge> : isLow(item) ? <Badge look="low">Low</Badge> : null);
export const subline = (i: Pick<Item, 'brand' | 'partNumber'>) => [i.brand, i.partNumber].filter(Boolean).join(' · ');

function useScan(shop: string | null, onFound: (i: Item) => void, offline = false) {
  const find = useFind(offline); const toast = useToast();
  const [busy, setBusy] = useState(false);
  /** Enter, or a scanner's Enter: the exact code wins, then a single match. */
  const go = async (q: string): Promise<boolean> => {
    if (!q.trim() || busy) return false;
    setBusy(true);
    try {
      const r = await find(q.trim(), shop);
      const hit = r.items.find((i) => i.id === r.exactId) ?? (r.items.length === 1 ? r.items[0] : null);
      if (hit) { onFound(hit); return true; }
    } catch (e) { toast(messageOf(e), true); } finally { setBusy(false); }
    return false;
  };
  return { go, busy };
}
/** Clear while there's text, the camera while there's none. */
function EndButton({ q, waiting, clear, camera }: { q: string; waiting?: boolean; clear: () => void; camera: () => void }) {
  const at = 'absolute right-0 top-1/2 -translate-y-1/2';
  return q ? <button type="button" aria-label="Clear search" onClick={clear} className={cx(at, 'grid h-12 w-12 place-items-center text-muted hover:text-ink')}>{waiting ? <Spinner /> : <Icon name="close" />}</button> : <CameraButton onClick={camera} className={at} />;
}
const isBarcode = (q: string) => /^\d{8,}$/.test(q.trim());

/** The scan-or-search box on Home (phone) and in the top bar (desktop). Each match can be sold straight away. */
export function StockSearch({ className }: { className?: string }) {
  const nav = useNavigate(); const { open } = useActions(); const { shop, canSave, isManager } = useBusiness(); const camera = useCamera(); const input = useRef<HTMLInputElement>(null); const online = useOnline(); const canSell = useCanSell();
  const [q, setQ] = useState(''); const [shown, setShown] = useState(false);
  const words = useDelayed(q, 200); const found = useSellSearch(words, shop?.id ?? null, true);
  const box = useRef<HTMLDivElement>(null);
  const sell = (i: Item) => { setQ(''); setShown(false); open({ do: 'sell', item: i.id }); };
  // Without a connection a part's page can't open, and selling is what this box is for.
  const openItem = (i: Item) => { if (!online && canSell) { sell(i); return; } setQ(''); setShown(false); nav(`/stock/${i.id}`); };
  const scan = useScan(shop?.id ?? null, openItem, true);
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
      <input type="search" enterKeyHint="search" autoComplete="off" aria-label="Scan a barcode or search parts" placeholder="Scan a barcode or search parts" value={q} ref={input} className="field !min-h-14 !pl-12 !pr-13 md:!min-h-12 [&::-webkit-search-cancel-button]:hidden"
        onFocus={() => setShown(true)} onChange={(e) => { setQ(e.target.value); setShown(true); }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); const v = q; void scan.go(v).then((hit) => { if (!hit && v.trim() && online) { setShown(false); setQ(''); nav(`/stock${qs({ q: v.trim() })}`); } }); } }} />
      <EndButton q={q} waiting={waiting} clear={() => { setQ(''); input.current?.focus(); }} camera={() => { setShown(false); camera.show(); }} />
      {/* These replace the camera's own step, so Back from the next page comes here. */}
      {camera.on ? <Camera box={input} shop={shop?.id ?? null} offline onClose={camera.hide} onItem={(i) => { if (!isOnline() && canSell) open({ do: 'sell', item: i.id }); else void nav(`/stock/${i.id}`, { replace: true }); }}
        onSearch={online ? (c) => nav(`/stock${qs({ q: c })}`, { replace: true }) : undefined} onAdd={isManager && canSave ? (c) => nav('/stock/new', { replace: true, state: { barcode: c } }) : undefined} /> : null}
      {shown && q.trim() ? (
        <div className="fade-in absolute inset-x-0 top-[calc(100%+6px)] z-40 max-h-[60dvh] overflow-y-auto rounded-card border border-control bg-canvas p-2 shadow-[var(--app-shadow-raised)]">
          {items.map((i) => (
            <div key={i.id} className="flex items-center gap-2 rounded-xl hover:bg-raised">
              <button type="button" onClick={() => openItem(i)} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-2 py-1.5 text-left">
                <PartTile name={i.name} photo={i.photo} /><span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{i.name}</span><span className="block text-[13px] text-muted">{[subline(i), `${count(i.onHand)} in stock`, i.held ? `${count(i.held)} held` : null].filter(Boolean).join(' · ')}</span></span>
              </button>
              {online && i.onHand === 0 && i.othersFit ? <OthersFit n={i.othersFit} onClick={() => { setQ(''); setShown(false); open({ do: 'swaps', item: i.id, shop: shop?.id ?? i.shopId }); }} /> : <Button look="primary" className="mr-1 !px-4" disabled={!canSell || (online && i.onHand === 0)} aria-label={`Sell ${i.name}`} onClick={() => sell(i)}>Sell</Button>}
            </div>
          ))}
          {!items.length ? <p className="px-3 py-4 text-center text-[14px] text-muted">{waiting ? 'Searching…' : found.isError ? messageOf(found.error) : 'No match'}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

const OthersFit = ({ n, onClick }: { n: number; onClick: () => void }) => <Button icon="swap_horiz" className="mr-1 shrink-0 !px-3" onClick={onClick}>{n === 1 ? '1 other fits' : `${count(n)} others fit`}</Button>;
/** Find one part inside a sheet. */
export function PickItem({ start = '', onOthers, hideCount, label, onPick, action = 'Choose', allowEmpty = false, focus, shopId, keep, onScanned, onScanDone, offline = false }: { /** Selling a part that's out: show what fits in its place. */ onOthers?: (i: Item) => void; /** Selling: this device's own list answers when there's no connection. */ offline?: boolean; /** Already typed. */ start?: string; /** Counting: the app's number isn't given away. */ hideCount?: boolean; /** Several parts one after another: the camera stays open and shows what this answers. */ onScanned?: (i: Item) => Said | Promise<Said>; onScanDone?: () => void; /** The shop to look in; the current one if left out. */ shopId?: string; /** Keep the box's words after a pick. */ keep?: boolean; label: string; onPick: (i: Item) => void; action?: string; allowEmpty?: boolean; focus?: boolean }) {
  const b = useBusiness(); const shop = shopId ?? b.shop?.id ?? null; const [q, setQ] = useState(start); const words = useDelayed(q, 200);
  const found = useSellSearch(words, shop, offline); const camera = useCamera(); const input = useRef<HTMLInputElement>(null);
  const pick = (i: Item) => { if (!keep) setQ(''); onPick(i); };
  const scan = useScan(shop, (i) => { if (allowEmpty || i.onHand > 0) pick(i); }, offline);
  const live = !!q.trim() && !!words.trim(); const items = live ? found.data?.items ?? [] : [];
  useEffect(() => {
    const hit = found.data?.items.find((i) => i.id === found.data?.exactId);
    if (hit && !found.isPlaceholderData && isBarcode(words) && words === q && (allowEmpty || hit.onHand > 0)) pick(hit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found.data, found.isPlaceholderData, words]);
  // However the camera closes (Done, ✕ or Back), the list tidies itself, unless the person went on to type.
  const was = useRef(false); const typing = useRef(false);
  useEffect(() => { if (was.current && !camera.on && !typing.current) onScanDone?.(); was.current = camera.on; typing.current = false; }, [camera.on]); // eslint-disable-line react-hooks/exhaustive-deps
  const toType = () => { typing.current = true; camera.hide(); };
  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <Icon name="qr_code_scanner" className="pointer-events-none absolute left-3.5 top-3.5 text-primary" />
        <input ref={input} data-autofocus={focus || undefined} type="search" autoComplete="off" enterKeyHint="search" aria-label={label} placeholder={label} value={q} onChange={(e) => setQ(e.target.value)} className={cx('field !pl-11 [&::-webkit-search-cancel-button]:hidden', (q || canScan()) && '!pr-13')}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void scan.go(q); } }} />
        <EndButton q={q} clear={() => { setQ(''); input.current?.focus(); }} camera={camera.show} />
        {camera.on ? <Camera box={input} shop={shop} offline={offline} many={!!onScanned} onClose={camera.hide} onType={toType} onSearch={(c) => { toType(); setQ(c); }}
          onItem={(i) => { if (onScanned) return onScanned(i); if (!allowEmpty && i.onHand === 0) return { bad: true, item: i.name, title: `${i.name}: none in stock` }; camera.hide(); pick(i); }} /> : null}
      </div>
      {live ? (
        <ul className="flex flex-col rounded-card border border-line">
          {items.map((i) => { const off = !allowEmpty && i.onHand === 0; return (
            <li key={i.id} className="flex items-center border-b border-line last:border-0"><button type="button" disabled={off} aria-label={`${action} ${i.name}${i.brand ? `, ${i.brand}` : ''}`} onClick={() => pick(i)} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left hover:bg-raised disabled:opacity-50">
              <PartTile name={i.name} photo={i.photo} /><span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{i.name}</span><span className="block text-[13px] text-muted">{[subline(i), hideCount ? null : `${count(i.onHand)} in stock`, !hideCount && i.held ? `${count(i.held)} held` : null, i.shelfSpot].filter(Boolean).join(' · ')}</span></span>
              {off && onOthers && i.othersFit ? null : <Icon name={off ? 'block' : 'add'} className="text-primary" />}
            </button>{off && onOthers && i.othersFit ? <OthersFit n={i.othersFit} onClick={() => onOthers(i)} /> : null}</li>); })}
          {!items.length ? <li className="px-3 py-4 text-center text-[14px] text-muted">{found.isFetching || q !== words ? 'Searching…' : found.isError ? messageOf(found.error) : 'No match'}</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
