import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { plural, time } from '../lib/format';
import { useNewOrders } from '../lib/queries';
import { useBusiness } from '../lib/session';
import { Button, Icon, RoundButton } from '../ui/kit';

/** P17: a new order slides over the top of whatever is open, as an ask to hold does. */
export function JobBar() {
  const q = useNewOrders(); const { business, openShops } = useBusiness(); const qc = useQueryClient(); const { pathname } = useLocation(); const nav = useNavigate(); const d = q.data;
  const seen = useRef<string | null | undefined>(undefined); const [show, setShow] = useState(false); const newest = d?.newest ?? null; const n = d?.new ?? 0; const here = pathname.startsWith('/jobs');
  useEffect(() => {
    if (!d) return;
    const first = seen.current === undefined; const fresh = !!newest && (first || !seen.current || newest > seen.current); if (newest || first) seen.current = newest;
    if (!fresh) return;
    // The lists on screen don't know about it yet.
    if (!first) { void qc.invalidateQueries({ queryKey: ['b', business.id, 'jobs'] }); void qc.invalidateQueries({ queryKey: ['b', business.id, 'home'] }); }
    // Home shows what was waiting when it opened.
    if (!(first && pathname === '/')) setShow(true);
  }, [newest, !!d]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (here || !n) setShow(false); }, [here, n]);
  if (!show || !n || here) return null;
  return (
    <div data-over className="ask-bar pointer-events-auto flex w-full max-w-[520px] items-center gap-3 rounded-card border border-warning bg-raised py-2 pl-4 pr-2 shadow-[var(--app-shadow-raised)]">
      <Icon name="build" className="text-warning" size={24} /><span className="min-w-0 flex-1 text-[14px]"><span className="block font-semibold">{n === 1 ? 'New order' : plural(n, 'new order')}</span>{d?.answerBy ? <span className="block truncate text-muted">Answer by {time(d.answerBy)}</span> : null}</span>
      <Button look="primary" className="shrink-0 !px-4" onClick={() => { setShow(false); nav(openShops.length > 1 ? '/jobs?shop=all' : '/jobs'); }}>See it</Button><RoundButton icon="close" label="Hide" onClick={() => setShow(false)} />
    </div>
  );
}
