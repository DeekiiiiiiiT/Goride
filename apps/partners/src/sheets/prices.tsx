import { useState } from 'react';
import { api } from '../lib/api';
import { count, date, isoDay, money, plural } from '../lib/format';
import { cleanAmount, isBlank, newPrice, whyText } from '../lib/prices';
import { pages, usePriceHistory } from '../lib/queries';
import { useBusiness, useSave } from '../lib/session';
import type { PastPrice } from '../lib/types';
import { usePriceList } from '../screens/prices';
import { Button, MoneyField, Notice, Row } from '../ui/kit';
import { Sheet, useToast } from '../ui/overlay';
import { LoadFailed, Loading, LoadMore } from '../ui/states';

type P = { onClose: () => void };
/** One part's new price, typed by hand. */
export function NewPriceSheet({ item, onClose }: P & { item: string }) {
  const { draft, rows, q } = usePriceList(); const x = rows.find((r) => r.p.id === item); const [v, setV] = useState<string | null>(null);
  if (!x) return <Sheet title="New price" icon="sell" onClose={onClose}>{q.isPending ? <Loading rows={1} /> : <p className="text-muted">This part isn't on the list any more.</p>}</Sheet>;
  const { p } = x; const typed = draft.d.typed[item]; const worked = newPrice(p, draft.rule); const start = typed ?? String(worked.to ?? p.price ?? ''); const text = v ?? start; const now = newPrice(p, draft.rule, text);
  const same = isBlank(text) || (typed === undefined && text === start);
  return (
    <Sheet title="New price" icon="sell" onClose={onClose} onSubmit={() => { if (isBlank(text)) draft.type(item, null); else if (!same) draft.type(item, text); onClose(); }}
      footer={<><Button icon="close" onClick={() => { draft.drop([item]); onClose(); }}>Take off the list</Button><Button look="primary" type="submit">Done</Button></>}>
      <p className="font-medium">{p.name}{p.brand ? <span className="block text-[13px] font-normal text-muted">{p.brand}</span> : null}</p>
      <dl><Row label="Cost"><span className="num">{money(p.cost)}</span></Row><Row label="Price now"><span className="num">{money(p.price)}</span></Row></dl>
      <MoneyField label="New price" value={text} onValue={(s) => setV(cleanAmount(s))} data-autofocus onFocus={(e) => e.target.select()} />
      {now.belowCost ? <Notice>Below cost {money(p.cost)}</Notice> : !same && now.to === null && now.why && now.why !== 'waiting' ? <p className="text-[13px] text-muted">{whyText[now.why]}</p> : null}
      {typed !== undefined || !same ? <Button icon="undo" onClick={() => { draft.type(item, null); setV(null); onClose(); }}>{worked.to !== null ? `Use ${money(worked.to)}` : `Keep ${money(p.price)}`}</Button> : null}
    </Sheet>
  );
}
export function UndoPricesSheet({ change, parts, onClose }: P & { change: string; parts: number }) {
  const { path, canSave } = useBusiness(); const toast = useToast();
  const save = useSave<void, { back: number; kept: number }>((_a, key) => api(path(`/prices/${change}/undo`), { method: 'POST', body: {}, key }), (r) => { onClose(); toast(r.kept ? `${count(r.back)} put back, ${count(r.kept)} changed since` : `${plural(r.back, 'price')} put back`); });
  return (
    <Sheet title={parts === 1 ? 'Put the old price back?' : `Put ${count(parts)} old prices back?`} icon="undo" onClose={onClose} onSubmit={() => void save.run()} footer={<><Button onClick={onClose}>Cancel</Button><Button look="primary" type="submit" busy={save.busy} disabled={!canSave}>Put back</Button></>}>
      <p className="text-muted">A price that was changed again since then stays as it is.</p>{save.error ? <Notice look="out">{save.error.message}</Notice> : null}
    </Sheet>
  );
}
const from = (p: PastPrice) => (p.source === 'edit' ? 'By hand' : p.source === 'upload' ? 'From a stock list' : `${p.source === 'undo' ? 'Put back' : 'Price change'}${p.others ? ` with ${plural(p.others, 'other')}` : ''}`);
export function PriceHistorySheet({ item, onClose }: P & { item: string }) {
  const q = usePriceHistory(item); const list = pages(q.data, (p) => p.prices); const name = (v: number | null) => (v === null ? 'No price' : money(v));
  return (
    <Sheet title="Price history" icon="history" onClose={onClose}>
      {q.isPending ? <Loading rows={3} /> : q.isError && !list.length ? <LoadFailed what="the prices" error={q.error} retry={() => void q.refetch()} /> : !list.length ? <p className="text-muted">No price changes yet</p>
        : <ul className="card overflow-hidden">{list.map((p) => <li key={p.id} className="border-b border-line px-4 py-3 last:border-0"><span className="num block font-bold">{name(p.old)} → {name(p.new)}</span><span className="block text-[13px] text-muted">{date(isoDay(p.at))} · {p.who} · {from(p)}</span></li>)}</ul>}
      <LoadMore more={!!q.hasNextPage} busy={q.isFetchingNextPage} onMore={() => void q.fetchNextPage()} />
    </Sheet>
  );
}
