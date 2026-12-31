import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useRoad } from '../app/store';
import { countShop } from './count';
import { photoUrl, type ShopPhoto } from './photo';
import { conditionLabel, money, telLink, useAsk, type StockRow } from './stock';

const Icon = ({ name, className = '', fill }: { name: string; className?: string; fill?: boolean }) => <span aria-hidden="true" className={`material-symbols-outlined shrink-0 ${className}`} style={fill ? { fontVariationSettings: "'FILL' 1" } : undefined}>{name}</span>;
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
          <img key={turn} src={turn && !/^blob:|^data:|\?/.test(src) ? `${src}?again=${turn}` : src} alt={alt} draggable={false} onLoad={() => setState('ok')} onError={() => setState('bad')} className="absolute inset-0 h-full w-full object-contain select-none" style={{ transform: `translate(${look.x}px, ${look.y}px) scale(${look.s})` }} />
        </>
      )}
    </div>
  );
}

type Pages = { title: string; urls: string[]; /** Which one they tapped. */ first?: number; gone?: boolean; failed?: boolean; again?: () => void; /** What it's of, under the pictures. */ children?: ReactNode; onClose: () => void };
/** Photos over the whole screen, one after the other. */
export function PhotoPages({ title, urls, first = 0, gone, failed, again, children, onClose }: Pages) {
  const box = useRef<HTMLDialogElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(first);
  const [big, setBig] = useState(false);
  useEffect(() => { const el = box.current; if (el && !el.open) el.showModal(); return () => el?.close(); }, []);
  const some = urls.length > 0;
  useEffect(() => { const el = strip.current; if (el && first) el.scrollTo({ left: first * el.clientWidth, behavior: 'instant' }); }, [some]); // eslint-disable-line react-hooks/exhaustive-deps -- once, when they first show
  const show = (n: number) => {
    const el = strip.current;
    const to = Math.max(0, Math.min(urls.length - 1, n));
    setBig(false);
    setAt(to);
    el?.scrollTo({ left: to * el.clientWidth, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  };
  return (
    <dialog ref={box} aria-label={`Photos of ${title}`} onCancel={(event) => { event.preventDefault(); onClose(); }} onKeyDown={(event) => { if (event.key === 'ArrowRight') show(at + 1); if (event.key === 'ArrowLeft') show(at - 1); }}
      className="m-0 mx-auto p-0 border-0 h-dvh max-h-none w-full max-w-[430px] bg-[#0c1630] text-white backdrop:bg-black/60 open:flex flex-col overflow-hidden focus:outline-none">
      <header className="pt-safe shrink-0"><div className="min-h-16 px-4 flex items-center"><button type="button" autoFocus aria-label="Close" className={round} onClick={onClose}><Icon name="close" className="text-[24px]" /></button><p aria-live="polite" className="flex-1 pr-12 text-center font-label-lg text-label-lg tabular-nums">{urls.length ? `${at + 1} of ${urls.length}` : ''}</p></div></header>
      <div className="relative min-h-0 flex-1">
        {urls.length ? (
          <div ref={strip} data-testid="photo-strip" className={`h-full flex snap-x snap-mandatory overflow-y-hidden overscroll-contain [scrollbar-width:none] ${big ? 'overflow-x-hidden' : 'overflow-x-auto'}`} onScroll={(event) => { const el = event.currentTarget; const n = Math.round(el.scrollLeft / Math.max(1, el.clientWidth)); if (Math.abs(el.scrollLeft - n * el.clientWidth) < 2 && n !== at) setAt(n); }}>
            {urls.map((url, n) => <Picture key={url} src={url} alt={`${title}, photo ${n + 1} of ${urls.length}`} on={n === at} onBig={setBig} />)}
          </div>
        ) : gone ? <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-3"><Icon name="inventory_2" className="text-[32px]" /><p className="font-label-lg text-label-lg">These photos are gone</p></div>
          : failed ? <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-4"><Icon name="cloud_off" className="text-[32px]" /><p className="font-label-lg text-label-lg">Couldn't load</p><button type="button" className="!min-h-12 px-5 rounded-xl border border-white/50 font-label-lg text-label-lg flex items-center gap-2" onClick={again}><Icon name="refresh" className="text-[20px]" />Try again</button></div>
            : <span role="status" aria-label="Loading the photos" className="absolute inset-4 rounded-xl bg-white/10 animate-pulse" />}
        {urls.length > 1 ? <div className="hidden [@media(hover:hover)]:block"><button type="button" aria-label="Photo before" disabled={at === 0} className={`${round} absolute left-2 top-1/2 -translate-y-1/2 !bg-black/50`} onClick={() => show(at - 1)}><Icon name="chevron_right" className="text-[24px] rotate-180" /></button><button type="button" aria-label="Next photo" disabled={at >= urls.length - 1} className={`${round} absolute right-2 top-1/2 -translate-y-1/2 !bg-black/50`} onClick={() => show(at + 1)}><Icon name="chevron_right" className="text-[24px]" /></button></div> : null}
      </div>
      <div aria-hidden="true" className="h-10 shrink-0 flex items-center justify-center gap-3">{urls.length > 1 ? urls.map((url, n) => <span key={url} className={`rounded-full ${n === at ? 'w-2.5 h-2.5 bg-[#8ab0ff]' : 'w-2 h-2 bg-white/40'}`} />) : null}</div>
      {children}
    </dialog>
  );
}

/** A part's own photos, over the shop's page. */
export function PhotoView({ row, onClose }: { row: StockRow; onClose: () => void }) {
  const ask = useAsk<{ photos?: ShopPhoto[] }>(`/shops/${encodeURIComponent(row.shop.place)}/parts/${encodeURIComponent(row.id)}/photos`); const photos = ask.data?.photos || [];
  useRoad();
  const call = telLink(row.shop.phone);
  return (
    <PhotoPages title={row.name} urls={photos.map((p) => photoUrl(p.big))} gone={ask.status === 404 || Boolean(ask.data && !photos.length)} failed={Boolean(ask.error)} again={ask.again} onClose={onClose}>
      <footer className="rp-photo-foot shrink-0"><div className="pb-4 space-y-4">
        <div className="flex items-start gap-3"><div className="min-w-0 flex-1"><h2 className="line-clamp-3 [overflow-wrap:anywhere]" style={{ fontSize: 20 }}>{row.name}</h2><p className="rp-sub [overflow-wrap:anywhere]">{conditionLabel(row)} · {row.shop.name}</p></div>
          {row.price == null ? <span className="rp-sub shrink-0 max-w-[88px] text-right">Ask for the price</span> : <span className="rp-num shrink-0 whitespace-nowrap" style={{ fontSize: 20 }}>{money(row.price)}</span>}</div>
        {call ? <a href={call} aria-label={`Call ${row.shop.name}`} onClick={() => countShop(row.shop.place, 'call')} className="rp-btn wide"><Icon name="call" fill className="text-[20px]" />Call the shop</a> : null}
      </div></footer>
    </PhotoPages>
  );
}
