import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError, messageOf, qs } from '../lib/api';
import { useActions } from '../lib/actions';
import { useOnline } from '../lib/device';
import { count, isoDay } from '../lib/format';
import { PhoneFull } from '../lib/phone';
import { useBusiness } from '../lib/session';
import type { Item, Move } from '../lib/types';
import { useMoveFilters } from '../screens/moves';
import { Button, Icon, Spinner } from '../ui/kit';
import { Menu, Sheet, useToast } from '../ui/overlay';

/** ⋯ on Stock and Moves, for owners and managers. */
export function DownloadMenu({ what }: { what: 'stock' | 'moves' }) {
  const { open } = useActions(); const online = useOnline();
  return <Menu items={[{ label: 'Download', icon: 'download', disabled: !online, onPick: () => open({ do: 'download', what }) }]} />;
}

type Page = { rows: unknown[]; next: Record<string, string | number> | null; upTo: number | null; total: number | null };
const pause = (ms: number, signal: AbortSignal) => new Promise<void>((done, stop) => { const id = setTimeout(done, ms); signal.addEventListener('abort', () => { clearTimeout(id); stop(signal.reason); }, { once: true }); });
/** Every page, or nothing. When the server says slow down, wait as long as it asks and carry on. */
async function allRows<T>(ask: (more: Record<string, string | number | null>) => Promise<Page>, signal: AbortSignal, tell: (got: number, of: number) => void): Promise<T[]> {
  const rows: T[] = []; let next: Page['next'] = null; let upTo: number | null = null; let total = 0;
  for (let waits = 0; ;) {
    let r: Page;
    try { r = await ask({ ...(next ?? {}), upTo }); } catch (e) {
      if (e instanceof ApiError && e.status === 429 && waits < 3) { waits++; await pause((Number(e.body.retryAfter) || 10) * 1000, signal); continue; }
      throw e;
    }
    signal.throwIfAborted(); waits = 0;
    rows.push(...(r.rows as T[])); upTo ??= r.upTo; total = r.total ?? total; tell(rows.length, Math.max(total, rows.length)); next = r.next;
    if (!next) return rows;
  }
}
const slug = (v: string) => v.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'shop';

export function DownloadSheet({ what, closing, onClose }: { what: 'stock' | 'moves'; closing?: boolean; onClose: () => void }) {
  const { path, shop, openShops, shopName } = useBusiness(); const toast = useToast(); const { f } = useMoveFilters(); const [p] = useSearchParams();
  const [at, setAt] = useState<{ got: number; of: number } | null>(null); const [error, setError] = useState<unknown>(null); const [none, setNone] = useState(false); const [turn, setTurn] = useState(0);
  // Closing the sheet, Back and leaving the page all stop it, and a stopped download saves nothing.
  useEffect(() => {
    const stop = new AbortController(); const { signal } = stop; setAt(null); setError(null); setNone(false);
    const all = (closing || p.get('shop') === 'all') && openShops.length > 1;
    const filters = what === 'stock' ? { shop: all ? null : shop?.id } : closing ? {} : { kinds: f.kind?.kinds.join(','), from: f.from, to: f.to, who: f.who, shop: f.shop, q: f.q.trim() };
    void (async () => {
      try {
        const rows = await allRows<unknown>((more) => api<Page>(path(`/download${qs({ what, ...filters, ...more })}`), { signal }), signal, (got, of) => setAt({ got, of }));
        if (!rows.length) { setNone(true); return; }
        const excel = await import('../lib/excel'); signal.throwIfAborted();
        const name = what === 'stock' ? `stock-${all ? 'all-shops' : slug(shop?.name ?? '')}-${isoDay()}.xlsx`
          : `moves-${closing ? 'all-dates' : f.from && f.to ? `${f.from}-to-${f.to}` : f.from ? `from-${f.from}` : f.to ? `to-${f.to}` : 'all-dates'}.xlsx`;
        const done = await excel.saveFile(name, what === 'stock' ? excel.stockFile(rows as Item[], all ? shopName : null) : excel.movesFile(rows as Move[], shopName));
        if (signal.aborted) return;
        if (done === 'saved') toast(`Saved ${name}`);
        onClose();
      } catch (e) { if (!signal.aborted) setError(e); }
    })();
    return () => stop.abort();
  }, [turn]); // eslint-disable-line react-hooks/exhaustive-deps
  const said = error instanceof PhoneFull ? error.message : error instanceof ApiError && error.status >= 400 && error.status < 500 ? messageOf(error) : null; const final = said !== null && !(error instanceof ApiError && error.status === 429);
  return (
    <Sheet title={what === 'stock' ? 'Download stock' : 'Download moves'} icon="download" onClose={onClose}
      footer={none || final ? <Button onClick={onClose}>Close</Button> : error ? <><Button onClick={onClose}>Close</Button><Button look="primary" icon="refresh" onClick={() => setTurn(turn + 1)}>Try again</Button></> : <Button onClick={onClose}>Cancel</Button>}>
      {none ? <p className="py-4 text-center font-medium">Nothing to download</p>
        : error ? <div role="alert" className="flex flex-col items-center gap-2 py-4 text-center"><Icon name="error" size={32} className="text-danger" /><p className="font-medium">{said ?? "We couldn't finish your file."}</p>{!said && error instanceof ApiError && error.noAnswer ? <p className="text-[13px] text-muted">Check your connection and try again.</p> : null}</div>
          : <div className="flex flex-col gap-3 py-4"><p role="status" className="flex items-center justify-center gap-2 font-medium"><Spinner />Getting your file…{at ? <span className="num">{count(at.got)} of {count(at.of)}</span> : null}</p>
            <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-line"><span className="block h-full rounded-full bg-primary transition-[width]" style={{ width: `${at ? (at.got / at.of) * 100 : 3}%` }} /></span></div>}
    </Sheet>
  );
}
