import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { countShop } from './count';
import { photoUrl, type ShopPhoto } from './photo';
import { conditionLabel, money, telLink, useAsk, type StockRow } from './stock';
import { Icon } from './stockParts';

const round = 'w-12 h-12 rounded-full bg-white/10 text-white flex items-center justify-center active:scale-95 transition-transform disabled:opacity-30';
const MOST = 4;

/** Open photos are a step in the phone's history, so Back closes only them. */
export function usePhotoView() {
  const navigate = useNavigate();
  const at = useLocation();
  const row = (at.state as { photosOf?: StockRow } | null)?.photosOf || null;
  const leaving = useRef(false);
  useEffect(() => { leaving.current = false; }, [row]);
  return {
    row,
    open: (of: StockRow) => navigate({ pathname: at.pathname, search: at.search }, { state: { photosOf: of } }),
    // Two quick taps are one step back, not two.
    close: () => { if (leaving.current) return; leaving.current = true; navigate(-1); },
  };
}

/** One picture. Two fingers make it bigger, one finger then moves it. A double tap does the same. */
function Picture({ src, alt, on, onBig }: { src: string; alt: string; on: boolean; onBig: (big: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const view = useRef({ s: 1, x: 0, y: 0 });
  const [look, setLook] = useState(view.current);
  const [state, setState] = useState<'loading' | 'ok' | 'bad'>('loading');
  const [turn, setTurn] = useState(0);
  const tell = useRef(onBig);
  tell.current = onBig;
  const put = (s: number, x: number, y: number) => {
    const el = box.current;
    if (!el) return;
    const scale = Math.min(MOST, Math.max(1, s));
    const edge = (size: number) => (size * (scale - 1)) / 2;
    const hold = (value: number, size: number) => Math.min(edge(size), Math.max(-edge(size), value));
    view.current = { s: scale, x: hold(x, el.clientWidth), y: hold(y, el.clientHeight) };
    setLook(view.current);
    tell.current(scale > 1.01);
  };
  useEffect(() => { if (!on) { view.current = { s: 1, x: 0, y: 0 }; setLook(view.current); } }, [on]);
  /** The point under the fingers stays under them. */
  const zoomAt = (s: number, clientX: number, clientY: number, from = view.current) => {
    const r = box.current!.getBoundingClientRect();
    const px = clientX - r.left - r.width / 2, py = clientY - r.top - r.height / 2;
    const by = Math.min(MOST, Math.max(1, s)) / from.s;
    put(s, px - (px - from.x) * by, py - (py - from.y) * by);
  };
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    let from = { ...view.current }, start: { x: number; y: number; apart: number } | null = null, tapped = { at: 0, x: 0, y: 0 }, moved = false;
    const point = (t: TouchList) => (t.length > 1
      ? { x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2, apart: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) }
      : { x: t[0].clientX, y: t[0].clientY, apart: 0 });
    const begin = (event: TouchEvent) => { if (event.touches.length) { from = { ...view.current }; start = point(event.touches); if (event.touches.length > 1) moved = true; } };
    const move = (event: TouchEvent) => {
      if (!start) return;
      const now = point(event.touches);
      if (Math.hypot(now.x - start.x, now.y - start.y) > 8) moved = true;
      if (event.touches.length === 2 && start.apart) {
        event.preventDefault();
        zoomAt((from.s * now.apart) / start.apart, start.x, start.y, from);
      } else if (event.touches.length === 1 && view.current.s > 1) {
        event.preventDefault();
        put(view.current.s, from.x + now.x - start.x, from.y + now.y - start.y);
      }
    };
    const end = (event: TouchEvent) => {
      if (event.touches.length) { begin(event); return; }
      if (!moved && start) {
        const twice = Date.now() - tapped.at < 320 && Math.hypot(start.x - tapped.x, start.y - tapped.y) < 40;
        if (twice) { event.preventDefault(); zoomAt(view.current.s > 1 ? 1 : 2.5, start.x, start.y); }
        tapped = twice ? { at: 0, x: 0, y: 0 } : { at: Date.now(), x: start.x, y: start.y };
      }
      moved = false;
      start = null;
    };
    el.addEventListener('touchstart', begin, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end, { passive: false });
    el.addEventListener('touchcancel', end, { passive: false });
    return () => { el.removeEventListener('touchstart', begin); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end); };
  }, []);
  return (
    <div ref={box} data-photo-scale={look.s.toFixed(2)} className="relative h-full w-full shrink-0 snap-center snap-always overflow-hidden" style={{ touchAction: look.s > 1 ? 'none' : 'pan-x' }} onDoubleClick={(event) => zoomAt(view.current.s > 1 ? 1 : 2.5, event.clientX, event.clientY)}>
      {state === 'bad' ? (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-white"><Icon name="cloud_off" className="text-[32px]" /><p className="font-label-lg text-label-lg">Couldn't load</p><button type="button" className="!min-h-12 px-5 rounded-xl border border-white/50 font-label-lg text-label-lg flex items-center gap-2" onClick={() => { setState('loading'); setTurn(turn + 1); }}><Icon name="refresh" className="text-[20px]" />Try again</button></div>
      ) : (
        <>
          {state === 'loading' ? <span role="status" aria-label="Loading the photo" className="absolute inset-4 rounded-xl bg-white/10 animate-pulse" /> : null}
          <img key={turn} src={turn ? `${src}?again=${turn}` : src} alt={alt} draggable={false} onLoad={() => setState('ok')} onError={() => setState('bad')} className="absolute inset-0 h-full w-full object-contain select-none" style={{ transform: `translate(${look.x}px, ${look.y}px) scale(${look.s})` }} />
        </>
      )}
    </div>
  );
}

/** A part's own photos, over the shop's page. */
export function PhotoView({ row, onClose }: { row: StockRow; onClose: () => void }) {
  const ask = useAsk<{ photos?: ShopPhoto[] }>(`/shops/${encodeURIComponent(row.shop.place)}/parts/${encodeURIComponent(row.id)}/photos`);
  const box = useRef<HTMLDialogElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [big, setBig] = useState(false);
  const photos = ask.data?.photos || [];
  const call = telLink(row.shop.phone);
  useEffect(() => { const el = box.current; if (el && !el.open) el.showModal(); return () => el?.close(); }, []);
  const show = (n: number) => {
    const el = strip.current;
    const to = Math.max(0, Math.min(photos.length - 1, n));
    setBig(false);
    setAt(to);
    el?.scrollTo({ left: to * el.clientWidth, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  };
  const gone = ask.status === 404 || (ask.data && !photos.length);
  return (
    <dialog ref={box} aria-label={`Photos of ${row.name}`} onCancel={(event) => { event.preventDefault(); onClose(); }} onKeyDown={(event) => { if (event.key === 'ArrowRight') show(at + 1); if (event.key === 'ArrowLeft') show(at - 1); }}
      className="m-0 mx-auto p-0 border-0 h-dvh max-h-none w-full max-w-[430px] bg-[#1e1b16] text-white backdrop:bg-black/60 open:flex flex-col overflow-hidden focus:outline-none">
      <header className="pt-safe shrink-0"><div className="min-h-16 px-4 flex items-center"><button type="button" autoFocus aria-label="Close" className={round} onClick={onClose}><Icon name="close" className="text-[24px]" /></button><p aria-live="polite" className="flex-1 pr-12 text-center font-label-lg text-label-lg tabular-nums">{photos.length ? `${at + 1} of ${photos.length}` : ''}</p></div></header>
      <div className="relative min-h-0 flex-1">
        {photos.length ? (
          <div ref={strip} data-testid="photo-strip" className={`h-full flex snap-x snap-mandatory overflow-y-hidden overscroll-contain [scrollbar-width:none] ${big ? 'overflow-x-hidden' : 'overflow-x-auto'}`} onScroll={(event) => { const el = event.currentTarget; const n = Math.round(el.scrollLeft / Math.max(1, el.clientWidth)); if (Math.abs(el.scrollLeft - n * el.clientWidth) < 2 && n !== at) setAt(n); }}>
            {photos.map((photo, n) => <Picture key={photo.big} src={photoUrl(photo.big)} alt={`${row.name}, photo ${n + 1} of ${photos.length}`} on={n === at} onBig={setBig} />)}
          </div>
        ) : gone ? <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-3"><Icon name="inventory_2" className="text-[32px]" /><p className="font-label-lg text-label-lg">These photos are gone</p></div>
          : ask.error ? <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-4"><Icon name="cloud_off" className="text-[32px]" /><p className="font-label-lg text-label-lg">Couldn't load</p><button type="button" className="!min-h-12 px-5 rounded-xl border border-white/50 font-label-lg text-label-lg flex items-center gap-2" onClick={ask.again}><Icon name="refresh" className="text-[20px]" />Try again</button></div>
            : <span role="status" aria-label="Loading the photos" className="absolute inset-4 rounded-xl bg-white/10 animate-pulse" />}
        {photos.length > 1 ? <div className="hidden [@media(hover:hover)]:block"><button type="button" aria-label="Photo before" disabled={at === 0} className={`${round} absolute left-2 top-1/2 -translate-y-1/2 !bg-black/50`} onClick={() => show(at - 1)}><Icon name="chevron_right" className="text-[24px] rotate-180" /></button><button type="button" aria-label="Next photo" disabled={at >= photos.length - 1} className={`${round} absolute right-2 top-1/2 -translate-y-1/2 !bg-black/50`} onClick={() => show(at + 1)}><Icon name="chevron_right" className="text-[24px]" /></button></div> : null}
      </div>
      <div aria-hidden="true" className="h-10 shrink-0 flex items-center justify-center gap-3">{photos.length > 1 ? photos.map((photo, n) => <span key={photo.big} className={`rounded-full ${n === at ? 'w-2.5 h-2.5 bg-[#ff7a1a]' : 'w-2 h-2 bg-white/40'}`} />) : null}</div>
      <footer className="shrink-0 rounded-t-2xl bg-surface-container-lowest text-on-surface px-4 pt-4 pb-safe"><div className="pb-4 space-y-4">
        <div className="flex items-start gap-3"><div className="min-w-0 flex-1"><h2 className="font-headline-sm text-headline-sm line-clamp-3 [overflow-wrap:anywhere]">{row.name}</h2><p className="font-body-md text-body-md text-on-surface-variant [overflow-wrap:anywhere]">{conditionLabel(row)} · {row.shop.name}</p></div>
          {row.price == null ? <span className="shrink-0 pt-1 max-w-[88px] text-right font-label-md text-label-md text-on-surface-variant">Ask for the price</span> : <span className="shrink-0 text-[18px] leading-7 font-bold tabular-nums whitespace-nowrap">{money(row.price)}</span>}</div>
        {call ? <a href={call} aria-label={`Call ${row.shop.name}`} onClick={() => countShop(row.shop.place, 'call')} className="w-full !min-h-12 rounded-xl bg-primary-container text-on-primary font-label-lg text-label-lg flex items-center justify-center gap-2 px-4 shadow-sm active:scale-[0.98] transition-transform"><Icon name="call" fill className="text-[20px]" />Call</a> : null}
      </div></footer>
    </dialog>
  );
}
