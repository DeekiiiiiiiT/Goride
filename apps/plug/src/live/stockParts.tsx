import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { getPlugRuntime } from '../shell/click';
import { countShop } from './count';
import { photoUrl } from './photo';
import { changedLabel, conditionLabel, makerLine, money, partIcon, telLink, TOO_FAST, typeLabel, whereLabel, type Asked, type Pin, type StockRow } from './stock';

export function Icon({ name, className = '', fill }: { name: string; className?: string; fill?: boolean }) {
  return <span aria-hidden="true" className={`material-symbols-outlined shrink-0 ${className}`} style={fill ? { fontVariationSettings: "'FILL' 1" } : undefined}>{name}</span>;
}
export const card = 'bg-surface-container-lowest rounded-xl border border-outline-variant/50 shadow-sm';
const round = 'w-12 h-12 shrink-0 rounded-full bg-surface-container-lowest border border-outline-variant/50 shadow-sm flex items-center justify-center text-on-surface active:scale-95 transition-transform';

export const go = (path: string) => getPlugRuntime().go(path);
export function openParts() {
  sessionStorage.setItem('plug-chip', 'parts_store');
  sessionStorage.removeItem('plug-category');
  window.dispatchEvent(new Event('plug-refresh'));
  go('/explore');
}

/** How far down each page was left. Opening a page forgets its own (provider.tsx), so only going back returns there. */
export const leftAt = new Map<string, number>();
function usePlaceOnPage(ready: boolean) {
  const at = useLocation(); const key = at.pathname + at.search; const done = useRef('');
  useLayoutEffect(() => {
    const area = document.querySelector('[data-plug-scroll]');
    if (!area) return undefined;
    area.scrollTo({ top: 0 });
    const keep = () => { if (done.current === key) leftAt.set(key, area.scrollTop); };
    area.addEventListener('scroll', keep, { passive: true });
    return () => { area.removeEventListener('scroll', keep); done.current = ''; };
  }, [key]);
  useLayoutEffect(() => {
    if (!ready || done.current === key) return;
    // Someone may have started reading while the rest loaded: only a page they came back to is moved.
    const was = leftAt.get(key);
    if (was) document.querySelector('[data-plug-scroll]')?.scrollTo({ top: was });
    done.current = key;
  }, [ready, key]);
}

export function StockPage({ screen, title, sub, right, bar, ready, children }: { screen: string; title?: string; sub?: string | null; right?: ReactNode; bar?: ReactNode; /** Everything asked for has come. */ ready: boolean; children: ReactNode }) {
  usePlaceOnPage(ready);
  return (
    <div data-plug-screen={screen} data-filled={ready ? '1' : undefined} className="bg-surface text-on-surface flex flex-col min-h-screen">
      <header className="fixed top-0 inset-x-0 z-40 pt-safe bg-surface">
        <div className="min-h-16 px-4 flex items-center gap-3">
          <button type="button" aria-label="Go back" data-way-out="back" className={round} onClick={() => getPlugRuntime().leave()}><Icon name="arrow_back" className="text-[22px]" /></button>
          {bar || (
            <div className="min-w-0 flex-1">
              <h1 className="font-headline-sm text-headline-sm truncate">{title}</h1>
              {sub ? <p className="font-body-sm text-body-sm text-on-surface-variant truncate">{sub}</p> : null}
            </div>
          )}
          {right}
        </div>
      </header>
      <main className="flex-1 px-4 pb-8" style={{ paddingTop: 'calc(var(--safe-top) + 4.75rem)' }}>{children}</main>
    </div>
  );
}
export const RoundButton = ({ icon, label, onClick }: { icon: string; label: string; onClick: () => void }) => <button type="button" aria-label={label} className={round} onClick={onClick}><Icon name={icon} className="text-[22px]" /></button>;

export function SearchBox({ value, onChange, label, focus }: { value: string; onChange: (next: string) => void; label: string; focus?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (focus) input.current?.focus({ preventScroll: true }); }, [focus]);
  return (
    <div className="flex-1 min-w-0 h-12 rounded-full bg-surface-container-lowest border border-outline-variant shadow-sm focus-within:border-primary-container focus-within:ring-2 focus-within:ring-primary-container/20 flex items-center pl-4 pr-0.5 gap-2">
      <Icon name="search" className="text-[20px] text-on-surface-variant" />
      <input ref={input} type="text" inputMode="search" enterKeyHint="search" autoComplete="off" maxLength={80} aria-label={label} placeholder={label} value={value} onChange={(event) => onChange(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') input.current?.blur(); }} className="w-full min-w-0 h-12 bg-transparent border-0 p-0 focus:outline-none placeholder:text-on-surface-variant" />
      {value ? <button type="button" aria-label="Clear search" className="w-12 h-12 shrink-0 flex items-center justify-center text-on-surface-variant" onClick={() => { onChange(''); input.current?.focus(); }}><Icon name="close" className="text-[20px]" /></button> : null}
    </div>
  );
}

export const Chip = ({ children, tone }: { children: ReactNode; tone?: 'good' }) => <span className={`px-2 py-0.5 rounded-full font-label-md text-label-md ${tone === 'good' ? 'bg-[#dcfce7] text-[#166534]' : 'bg-surface-container text-on-surface-variant'}`}>{children}</span>;
export const Primary = ({ icon, children, onClick }: { icon?: string; children: ReactNode; onClick: () => void }) => <button type="button" onClick={onClick} className="w-full !min-h-12 rounded-xl bg-primary-container text-on-primary font-label-lg text-label-lg flex items-center justify-center gap-2 px-4 shadow-sm active:scale-[0.98] transition-transform">{icon ? <Icon name={icon} className="text-[20px]" /> : null}{children}</button>;
export const Second = ({ icon, children, onClick }: { icon?: string; children: ReactNode; onClick: () => void }) => <button type="button" onClick={onClick} className="w-full !min-h-12 rounded-xl border-[1.5px] border-primary-container text-primary-container bg-surface-container-lowest font-label-lg text-label-lg flex items-center justify-center gap-2 px-4 active:scale-[0.98] transition-transform">{icon ? <Icon name={icon} className="text-[20px]" /> : null}{children}</button>;

/** What a page says when there's nothing to list, or it couldn't be loaded. */
export function Say({ icon, title, children }: { icon: string; title: string; children?: ReactNode }) {
  return (
    <div className={`${card} p-5 flex flex-col items-center gap-3 text-center`}>
      <span className="w-12 h-12 rounded-full bg-surface-container-low flex items-center justify-center text-on-surface-variant"><Icon name={icon} className="text-[24px]" /></span>
      <p className="font-label-lg text-label-lg">{title}</p>
      {children}
    </div>
  );
}
export const Failed = ({ ask }: { ask: Pick<Asked<unknown>, 'error' | 'again'> }) => <div role="alert"><Say icon="cloud_off" title={ask.error || "Couldn't load shops"}><Second icon="refresh" onClick={ask.again}>Try again</Second></Say></div>;
export const Waiting = ({ rows = 3, label }: { rows?: number; label: string }) => <div role="status" aria-label={label} className="space-y-3">{Array.from({ length: rows }, (_, n) => <div key={n} className={`${card} h-[104px] animate-pulse`} />)}</div>;

/** The shop's own photo over the icon. The icon stays when there is none, or it doesn't load, so nothing jumps. */
export function Pic({ photo, icon, className }: { photo?: string | null; icon: string; className: string }) {
  const [state, setState] = useState({ of: '', ok: false });
  const ok = Boolean(photo) && state.of === photo && state.ok;
  return (
    <span className={`relative overflow-hidden bg-surface-container-low border border-outline-variant/40 flex items-center justify-center text-primary shrink-0 ${className}`}>
      <Icon name={icon} className="text-[24px]" />
      {photo ? <img key={photo} src={photoUrl(photo)} alt="" loading="lazy" decoding="async" onLoad={() => setState({ of: photo, ok: true })} onError={() => setState({ of: photo, ok: false })} className={`absolute inset-0 w-full h-full object-cover bg-surface-container-lowest ${ok ? '' : 'invisible'}`} /> : null}
    </span>
  );
}
export const Price = ({ price }: { price: number | null }) => (price == null
  ? <span className="font-label-md text-label-md text-on-surface-variant text-right max-w-[76px]">Ask for the price</span>
  : <span className="text-[18px] leading-6 font-bold tabular-nums whitespace-nowrap">{money(price)}</span>);

/** `from` = which list it's in: a part's shops, its swaps, a search of every shop, or one shop's own page. */
export function Row({ row, pin, from, onPhotos }: { /** Only on the shop's own page: a tap on the photo. */ onPhotos?: (row: StockRow) => void; row: StockRow; pin: Pin | null; from: 'part' | 'swap' | 'find' | 'shop' }) {
  const call = from === 'shop' ? null : telLink(row.shop.phone);
  const place = whereLabel(row.shop, pin);
  const title = from === 'part' ? row.shop.name : row.name;
  const body = (
    <>
      {from === 'shop' ? null : <Pic photo={row.photo} icon={from === 'part' ? 'storefront' : partIcon(row.name)} className="w-11 h-11 rounded-lg" />}
      <span className="min-w-0 flex-1 block">
        <span className="block font-bold text-[15px] leading-5 line-clamp-2 [overflow-wrap:anywhere]">{title}</span>
        {from === 'part' ? null : <span className="block mt-0.5 font-body-sm text-body-sm text-on-surface-variant [overflow-wrap:anywhere]">{makerLine(row)}</span>}
        {from === 'part' ? <span className="block mt-0.5 font-body-sm text-body-sm text-on-surface-variant">{[place, changedLabel(row.shop.days)].filter(Boolean).join(' · ')}</span> : null}
        {from === 'swap' || from === 'find' ? <span className="mt-1 flex items-start gap-1 font-body-sm text-body-sm text-on-surface-variant"><Icon name="location_on" className="text-[14px] mt-px" /><span className="line-clamp-2 [overflow-wrap:anywhere]">{[row.shop.name, place, changedLabel(row.shop.days) === 'Call first' ? 'Call first' : ''].filter(Boolean).join(' · ')}</span></span> : null}
        <span className="mt-2 flex flex-wrap gap-1.5">
          <Chip>{conditionLabel(row)}</Chip>
          {typeLabel(row) ? <Chip>{typeLabel(row)}</Chip> : null}
          {from === 'find' ? <Chip tone={row.fits ? 'good' : undefined}>{row.fits ? 'Fits your car' : 'Ask the shop if it fits'}</Chip> : null}
        </span>
      </span>
    </>
  );
  // From a search or a part, the shop opens on that part. On the shop's own page, a part Roam knows opens its page.
  const to = from === 'shop' ? (row.partId ? `/parts/${row.partId}` : null) : `/places/${encodeURIComponent(row.shop.place)}?item=${row.id}&q=${encodeURIComponent(row.name.slice(0, 80))}`;
  return (
    <article data-live-row="stock" data-live-name={title} className={`${card} p-4 flex items-stretch gap-3`}>
      {from === 'shop' && row.photo ? <button type="button" aria-label={`Photos of ${row.name}`} className="self-start shrink-0 rounded-xl active:scale-95 transition-transform" onClick={() => onPhotos?.(row)}><Pic photo={row.photo} icon={partIcon(row.name)} className="w-14 h-14 rounded-xl" /></button> : null}
      {to ? <button type="button" className="min-w-0 flex-1 flex items-start gap-3 text-left" onClick={() => go(to)}>{body}</button> : <div className="min-w-0 flex-1 flex items-start gap-3">{body}</div>}
      <div className="shrink-0 flex flex-col items-end justify-between gap-2">
        <Price price={row.price} />
        {call ? <a href={call} aria-label={`Call ${row.shop.name}`} onClick={() => countShop(row.shop.place, 'call')} className="w-12 h-12 rounded-full bg-primary-container text-on-primary shadow-sm active:scale-95 transition-transform"><Icon name="call" fill className="text-[22px]" /></a> : null}
      </div>
    </article>
  );
}

/** Ten at a time: a common part can be in 200 shops. */
export function Rows({ rows, pin, from }: { rows: StockRow[]; pin: Pin | null; from: 'part' | 'swap' }) {
  const [shown, setShown] = useState(10);
  return (
    <div className="space-y-3">
      {rows.slice(0, shown).map((row) => <Row key={row.id} row={row} pin={pin} from={from} />)}
      {rows.length > shown ? <Second onClick={() => setShown((n) => n + 20)}>Show more</Second> : null}
    </div>
  );
}

export function useStockPages(path: string | null, first: { rows?: StockRow[]; next?: number | null } | null, ask: (path: string) => Promise<{ rows: StockRow[]; next: number | null }>) {
  const [extra, setExtra] = useState<{ of: unknown; rows: StockRow[]; next: number | null; busy: boolean }>({ of: null, rows: [], next: null, busy: false });
  const mine = extra.of === first && first != null;
  const next = mine ? extra.next : first?.next ?? null;
  const more = async () => {
    if (next == null || !path || (mine && extra.busy)) return;
    const had = mine ? extra.rows : [];
    setExtra({ of: first, rows: had, next, busy: true });
    try {
      const page = await ask(`${path}${path.includes('?') ? '&' : '?'}after=${next}`);
      const seen = new Set([...(first?.rows || []), ...had].map((row) => row.id));
      setExtra({ of: first, rows: [...had, ...page.rows.filter((row) => !seen.has(row.id))], next: page.next, busy: false });
    } catch (err) {
      setExtra({ of: first, rows: had, next, busy: false });
      const wait = err as Error & { status?: number };
      getPlugRuntime().toast(wait.status === 429 ? TOO_FAST : "Couldn't load more. Try again.");
    }
  };
  return { rows: [...(first?.rows || []), ...(mine ? extra.rows : [])], next, more, busy: mine && extra.busy };
}
