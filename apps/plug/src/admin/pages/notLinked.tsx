import { useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api, qs } from '../lib/api';
import { useOnline, usePhone } from '../lib/device';
import { plural } from '../lib/format';
import { pages, useBusinesses, useNeeds } from '../lib/queries';
import { useMe, useSave } from '../lib/session';
import type { CatalogPart } from '../lib/types';
import { useFilters, useSheet } from '../lib/url';
import { more, Page } from '../frame';
import { Button, cx, Icon, Note, PartThing, Problem, Tag } from '../ui/kit';
import { Pick, Sheet, useToast } from '../ui/overlay';
import { partLine, PartPicker } from '../ui/partPicker';
import { SearchBox } from '../ui/searchBox';
import { ListState, LoadFailed, Loading, NoMatch, ShowMore, State } from '../ui/states';
import { OneBusiness } from './stock';

type Loose = { id: string; name: string; brand: string | null; partNumber: string | null; businessId: string; store: string };
type LoosePage = { items: Loose[]; next: { afterName: string; afterId: string } | null };
export function NotLinked() {
  const { canAct } = useMe(); const [p, put] = useFilters(); const phone = usePhone(); const { sheet, open, close } = useSheet(); const business = p.get('business'); const q = p.get('q') ?? ''; const total = useNeeds().data?.unlinked ?? 0; const names = pages(useBusinesses({ limit: 100 }).data, (x) => x.businesses);
  const list = useInfiniteQuery({ queryKey: ['admin', 'unlinked', business, q], initialPageParam: null as LoosePage['next'], queryFn: ({ signal, pageParam }) => api<LoosePage>(`/partners/admin/unlinked${qs({ q, business, ...(pageParam ?? {}) })}`, { signal }), getNextPageParam: (x) => x.next }); const rows = pages(list.data, (x) => x.items);
  const [item, setItem] = useState<Loose | null>(null); const link = (i: Loose) => <Button aria-label={`Link ${i.name}, ${i.store}`} onClick={() => { setItem(i); open('link'); }}>Link</Button>; const known = names.some((b) => b.id === business);
  return (
    <Page title="Not linked" back={phone ? '/more' : undefined} tag={total && !phone ? <Tag look="signal"><span className="num">{more(total)}</span></Tag> : null}>
      <div className="flex flex-wrap items-center gap-3"><SearchBox className="w-full md:w-[320px]" label="Part, brand or number" value={q} onValue={(v) => put({ q: v || null })} />{business && !known ? <OneBusiness id={business} onClear={() => put({ business: null })} /> : <Pick label="Business" any="Any business" value={business} options={names.map((b) => ({ value: b.id, label: b.name }))} onPick={(v) => put({ business: v })} />}</div>
      <ListState q={list} what="the parts" rows={rows.length} empty={q || business ? <NoMatch onClear={() => put({ q: null, business: null })} /> : <State thing="good" title="Every part is linked" />}>
        {phone ? <ul className="flex flex-col gap-3">{rows.map((i) => <li key={i.id} data-testid="loose" className="card flex items-center gap-3 p-4"><PartThing name={i.name} /><span className="min-w-0 flex-1"><span className="block break-words font-semibold leading-snug">{i.name}</span>{partLine(i) ? <span className="block break-words text-[14px] text-muted">{partLine(i)}</span> : null}<span className="block text-[14px] text-muted">{i.store}</span></span>{canAct ? link(i) : null}</li>)}</ul>
          : <div className="card overflow-x-auto"><table className="board"><thead><tr><th>Part</th><th>Brand</th><th>Number</th><th>Business</th>{canAct ? <th><span className="sr-only">Link</span></th> : null}</tr></thead><tbody>{rows.map((i) => <tr key={i.id} data-testid="loose"><td><span className="flex items-center gap-3 font-semibold"><PartThing name={i.name} />{i.name}</span></td><td>{i.brand ?? '—'}</td><td>{i.partNumber ?? '—'}</td><td>{i.store}</td>{canAct ? <td className="text-right">{link(i)}</td> : null}</tr>)}</tbody></table></div>}
        <ShowMore q={list} /></ListState>
      {sheet === 'link' && item && canAct ? <LinkPanel item={item} onClose={close} /> : null}
    </Page>
  );
}
/** Three stops: the store's part, the catalogue's part, and which other items are the same. */
function LinkPanel({ item, onClose }: { item: Loose; onClose: () => void }) {
  const [part, setPart] = useState<CatalogPart | null>(null); const [off, setOff] = useState<string[]>([]); const toast = useToast(); const online = useOnline();
  const match = useQuery({ queryKey: ['admin', 'match', item.businessId, part?.id], enabled: !!part, queryFn: ({ signal }) => api<{ items: { id: string; name: string; brand: string | null; partNumber: string | null; shop: string }[] }>(`/partners/admin/link${qs({ business: item.businessId, part: part!.id })}`, { signal }) });
  const items = part ? match.data?.items ?? [] : []; const ids = items.filter((i) => !off.includes(i.id)).map((i) => i.id);
  const save = useSave<void, { linked: number }>((_a, key) => api('/partners/admin/link', { method: 'POST', key, body: { businessId: item.businessId, partId: part!.id, itemIds: ids } }), (r) => { toast(`Linked ${plural(r.linked, 'item')}`); onClose(); });
  const stop = (n: number, done: boolean) => <span aria-hidden="true" className={cx('num absolute left-0 top-0 grid h-8 w-8 place-items-center rounded-full text-[15px] font-extrabold', done ? 'bg-signal text-deep' : 'border-[3px] border-signal bg-surface')}>{done && n < 3 ? <Icon name="check" size={20} /> : n}</span>;
  return (
    <Sheet side title="Link to a part" thing="link" onClose={onClose} onSubmit={() => { if (ids.length && online) void save.run(); }} footer={<><Button onClick={onClose}>Not now</Button><Button look="primary" type="submit" busy={save.busy} disabled={!ids.length || !online}>{ids.length ? `Link ${plural(ids.length, 'item')}` : 'Link'}</Button></>}>
      <ol className="relative flex flex-col gap-7 before:absolute before:bottom-4 before:left-[14px] before:top-4 before:w-1 before:rounded-full before:bg-signal before:content-['']">
        <li className="relative min-h-8 pl-12">{stop(1, true)}<p className="pt-0.5 text-[17px] font-bold">{item.name}</p><p className="text-[14px] text-muted">{[partLine(item), item.store].filter(Boolean).join(' · ')}</p></li>
        <li className="relative min-h-8 pl-12">{stop(2, !!part)}{part ? <div className="soft flex flex-wrap items-center gap-3 p-3"><PartThing name={part.name} /><span className="min-w-0 flex-1"><span className="block font-semibold">{part.name}{part.position ? `, ${part.position}` : ''}</span><span className="block text-[14px] text-muted">{partLine(part)}</span></span><Button onClick={() => { setPart(null); setOff([]); save.setError(null); }}>Change</Button></div> : <><p className="mb-3 pt-0.5 text-[17px] font-bold">Pick the part</p><PartPicker start={item.partNumber ?? item.name} onChoose={(x) => { setPart(x); setOff([]); }} /></>}</li>
        {part ? <li className="relative min-h-8 pl-12">{stop(3, !!ids.length)}<p className="mb-3 pt-0.5 text-[17px] font-bold">Link these?</p>{match.isPending ? <Loading rows={2} /> : match.isError ? <LoadFailed what="the matches" error={match.error} retry={() => void match.refetch()} /> : items.length ? <ul className="flex flex-col gap-2">{items.map((i) => <li key={i.id}><label className="soft flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2"><input type="checkbox" className="tick" checked={!off.includes(i.id)} onChange={() => setOff(off.includes(i.id) ? off.filter((x) => x !== i.id) : [...off, i.id])} /><span className="min-w-0 flex-1 break-words"><span className="font-semibold">{i.name}</span><span className="block text-[14px] text-muted">{[partLine(i), i.shop].filter(Boolean).join(' · ')}</span></span></label></li>)}</ul> : <Note>No items here have this maker and part number.</Note>}</li> : null}
      </ol>
      {save.error ? <Problem>{save.error.message}</Problem> : null}
    </Sheet>
  );
}
