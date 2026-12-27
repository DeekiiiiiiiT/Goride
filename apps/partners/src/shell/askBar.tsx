import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useNow } from '../lib/device';
import { count, plural } from '../lib/format';
import { stillAsking } from '../lib/holdAsks';
import { useHolds } from '../lib/queries';
import { useBusiness } from '../lib/session';
import { Button, Icon, RoundButton } from '../ui/kit';

/** An ask that comes in slides over the top of whatever is open. Nothing under it moves, and a sale or a count stays as it is. */
export function AskBar() {
  const list = useHolds(true, false, true); const now = useNow(); const { pathname, search } = useLocation(); const nav = useNavigate(); const { shop } = useBusiness();
  const seen = useRef<Set<string> | null>(null); const [fresh, setFresh] = useState<string[]>([]);
  const asks = stillAsking(list.data?.asks, now); const ids = asks.map((a) => a.id).join();
  // Holds shows the shop that's picked, or all of them. Home shows what was waiting there when it opened.
  const everyShop = pathname === '/holds' && new URLSearchParams(search).get('shop') === 'all'; const mine = shop?.id;
  useEffect(() => {
    if (!list.data) return;
    const onPage = (id: string) => everyShop || asks.find((a) => a.id === id)?.shopId === mine;
    const first = seen.current === null; const known = (seen.current ??= new Set()); const news = asks.filter((a) => !known.has(a.id)).map((a) => a.id); news.forEach((id) => known.add(id));
    const holds = pathname === '/holds';
    setFresh((f) => { const next = [...f, ...(first && pathname === '/' ? news.filter((id) => !onPage(id)) : news)].filter((id) => !(holds && onPage(id))); return next.length === f.length && !news.length ? f : next; });
  }, [ids, pathname, everyShop, mine, !!list.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const show = asks.filter((a) => fresh.includes(a.id)); const one = show.length === 1 ? show[0] : null;
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-[max(8px,var(--safe-t))] z-[85] flex justify-center px-3">
      {show.length ? <div data-over className="ask-bar pointer-events-auto flex w-full max-w-[520px] items-center gap-3 rounded-card border border-warning bg-raised py-2 pl-4 pr-2 shadow-[var(--app-shadow-raised)]">
        <Icon name="hourglass_top" className="text-warning" size={24} /><span className="min-w-0 flex-1 text-[14px]"><span className="block font-semibold">{one ? 'Asking to hold' : `${plural(show.length, 'customer')} asking to hold`}</span>{one ? <span className="block truncate text-muted">{count(one.qty)} × {one.name}</span> : null}</span>
        <Button look="primary" className="shrink-0 !px-4" onClick={() => { setFresh([]); nav(show.some((a) => a.shopId !== shop?.id) ? '/holds?shop=all' : '/holds'); }}>See it</Button><RoundButton icon="close" label="Hide" onClick={() => setFresh([])} />
      </div> : null}
    </div>
  );
}
