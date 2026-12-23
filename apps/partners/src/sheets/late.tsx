import { useState } from 'react';
import { api } from '../lib/api';
import { useActions } from '../lib/actions';
import { count, money } from '../lib/format';
import { problemOf, recordDoes, saleName, soldAt } from '../lib/lateSales';
import { useLateSales } from '../lib/queries';
import { useBusiness, useSave } from '../lib/session';
import type { LateSale } from '../lib/types';
import { Badge, Button, cx, Icon, Notice, PartTile, TextField } from '../ui/kit';
import { Sheet, useToast } from '../ui/overlay';
import { subline } from '../ui/search';
import { LoadFailed, Loading } from '../ui/states';

type P = { id: string; onClose: () => void };
/** One tap: what's missing is added first, then the sale goes in at the time it was made. */
export function useRecordLate(id: string, done?: () => void) {
  const { path } = useBusiness(); const toast = useToast();
  return useSave<void>((_a, key) => api(path(`/late-sales/${id}/record`), { method: 'POST', key, body: {} }), () => { done?.(); toast('Sale recorded'); });
}
function useLate(id: string) { const q = useLateSales(); return { q, s: q.data?.sales.find((x) => x.id === id) }; }
function Missing({ q, title, onClose }: { q: ReturnType<typeof useLateSales>; title: string; onClose: () => void }) {
  return <Sheet title={title} icon="warning" danger onClose={onClose} footer={q.data ? <Button onClick={onClose}>Close</Button> : undefined}>{q.data ? <p>Someone already sorted this out.</p> : q.isError ? <LoadFailed what="this sale" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={2} />}</Sheet>;
}
/** An offline sale that didn't fit when it arrived (plan §16.20, Q3). */
export function LateSheet({ id, onClose }: P) {
  const { q, s } = useLate(id); const { isManager, canSave, shopName } = useBusiness(); const { open } = useActions(); const save = useRecordLate(id, onClose);
  if (!s) return <Missing q={q} title="Needs attention" onClose={onClose} />;
  return (
    <Sheet title="Needs attention" icon="warning" danger onClose={onClose} footer={isManager
      ? <><Button disabled={!canSave || save.busy} onClick={() => open({ do: 'late-remove', id })}>Not a sale</Button>{s.shopClosed ? null : <Button look="primary" icon="shopping_cart" busy={save.busy} disabled={!canSave} onClick={() => void save.run()}>Record sale</Button>}</>
      : <Button onClick={onClose}>Close</Button>}>
      <p className="text-[14px] text-muted">{[`Sold by ${s.who}`, soldAt(s.at), shopName(s.shopId)].join(' · ')}</p>
      <ul className="flex flex-col gap-3">{s.lines.map((l) => <li key={l.itemId} className="card flex flex-col gap-3 p-3">
        <div className="flex items-center gap-3"><PartTile name={l.name} /><span className="min-w-0 flex-1"><span className="block font-semibold [overflow-wrap:anywhere]">{l.name}</span><span className="block text-[13px] text-muted [overflow-wrap:anywhere]">{subline(l)}</span></span><span className="num shrink-0 font-semibold">{money(Math.round(l.price * 100) * l.qty / 100)}</span></div>
        {l.archived ? <span><Badge look="out">Archived</Badge></span> : null}
        <dl className={cx('grid gap-3', l.held ? 'grid-cols-3' : 'grid-cols-2')}><Box label="Sold" n={l.qty} /><Box label="In stock" n={l.onHand} bad={l.onHand < l.qty} />{l.held ? <Box label="Held" n={l.held} /> : null}</dl>
      </li>)}</ul>
      {s.note ? <p className="flex items-start gap-2 text-[14px] text-muted [overflow-wrap:anywhere]"><Icon name="description" />{s.note}</p> : null}
      <div className="flex items-center justify-between"><span className="text-muted">Total</span><span className="num text-[20px] font-bold">{money(s.total)}</span></div>
      {save.error ? <Notice look="out">{save.error.message}</Notice> : <Notice look="cyan">{isManager || s.shopClosed ? recordDoes(s) : 'An owner or manager can record it.'}</Notice>}
    </Sheet>
  );
}
const Box = ({ label, n, bad }: { label: string; n: number; bad?: boolean }) => <div className="rounded-xl border border-line bg-raised px-3 py-2.5"><dt className="text-[12px] text-muted">{label}</dt><dd className={cx('num text-[20px] font-bold', bad && 'text-danger')}>{count(n)}</dd></div>;

export function NotASaleSheet({ id, onClose }: P) {
  const { q, s } = useLate(id); const { canSave, path } = useBusiness(); const toast = useToast(); const [reason, setReason] = useState(''); const [tried, setTried] = useState(false);
  const save = useSave<void>((_a, key) => api(path(`/late-sales/${id}/remove`), { method: 'POST', key, body: { reason: reason.trim() } }), () => { onClose(); toast('Taken off the list'); });
  if (!s) return <Missing q={q} title="Not a sale?" onClose={onClose} />;
  return (
    <Sheet title="Not a sale?" icon="warning" danger onClose={onClose} onSubmit={() => { setTried(true); if (canSave && reason.trim()) void save.run(); }} footer={<><Button onClick={onClose}>Cancel</Button><Button look="danger" type="submit" busy={save.busy} disabled={!canSave}>Not a sale</Button></>}>
      <SaleLine s={s} />
      <p className="text-[14px] text-muted">It leaves the list and the counts stay as they are.</p>
      <TextField data-autofocus label="Why" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} error={tried && !reason.trim() ? 'Say why.' : null} />
      {save.error ? <Notice look="out">{save.error.message}</Notice> : null}
    </Sheet>
  );
}
const SaleLine = ({ s }: { s: LateSale }) => { const p = problemOf(s); return <div className="card flex items-center gap-3 p-3"><PartTile name={s.lines[0].name} /><span className="min-w-0 flex-1"><span className="block font-semibold [overflow-wrap:anywhere]">{saleName(s.lines)}</span><span className="block text-[13px] text-muted">{s.who} · {soldAt(s.at)}</span><span className="mt-1 block"><Badge look={p.look}>{p.text}</Badge></span></span><span className="num shrink-0 font-semibold">{money(s.total)}</span></div>; };
