import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { groupAsks } from '../lib/asks';
import { usePhone } from '../lib/device';
import { count, date, isoDay } from '../lib/format';
import { useAsks } from '../lib/queries';
import { useBusiness } from '../lib/session';
import type { Ask } from '../lib/types';
import { Page } from '../shell/frame';
import { AskAnswer, AskMenu, LinkAdded } from '../sheets/asks';
import { Chips, cx, Notice, PartTile } from '../ui/kit';
import { LoadFailed, Loading, StateCard } from '../ui/states';

/** Everything this business asked Roam to list, and the answers (plan §16.18, K2). */
export function Asks() {
  const phone = usePhone(); const q = useAsks(); const [p, setP] = useSearchParams(); const all = q.data?.asks ?? []; const groups = groupAsks(all);
  const show = groups.find((g) => g.state === p.get('show')) ?? null; const rows = groups.flatMap((g) => (show && show !== g ? [] : g.asks));
  return (
    <Page title="Asked Roam" back={{ to: '/stock', label: 'Stock' }}>
      {!q.data ? q.isError ? <LoadFailed what="what you asked for" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={4} />
        : !all.length ? <StateCard icon="playlist_add" title="Nothing asked for" text="When a part isn't in Roam's list, ask for it from the part's page." />
          : phone ? groups.map((g) => <section key={g.state} aria-label={g.name} className="flex flex-col gap-2.5"><h2 className="flex items-center gap-2 !text-[13px] !font-medium text-ink">{g.name}<span className="num text-muted">{count(g.asks.length)}</span></h2><ul className="flex flex-col gap-2.5">{g.asks.map((a) => <PhoneRow key={a.itemId} a={a} />)}</ul></section>)
            : <><Chips label="Answer" value={show?.state ?? 'all'} onChange={(v) => setP(v && v !== 'all' ? { show: v } : {}, { replace: true })} options={[{ value: 'all', label: `All ${count(all.length)}` }, ...groups.map((g) => ({ value: g.state as string, label: `${g.name} ${count(g.asks.length)}` }))]} /><Table rows={rows} /></>}
    </Page>
  );
}
const Act = ({ a, onError }: { a: Ask; onError: (text: string | null) => void }) => (a.state === 'added' ? <LinkAdded a={a} onError={onError} /> : <AskMenu a={a} onError={onError} />);
function useWhere() { const { openShops, shopName } = useBusiness(); return (a: Ask) => (openShops.length > 1 ? shopName(a.shopId) : null); }
function PhoneRow({ a }: { a: Ask }) {
  const [error, setError] = useState<string | null>(null); const where = useWhere()(a);
  return (
    <li className={cx('card flex flex-col gap-3 p-3', a.state === 'added' && '!border-success')}>
      <div className="flex items-center gap-3">
        <Link to={`/stock/${a.itemId}`} className="flex min-h-12 min-w-0 flex-1 items-center gap-3"><PartTile name={a.name} /><span className="min-w-0 flex-1"><span className="block break-words font-medium">{a.name}</span><span className="num block break-words text-[13px] text-muted">{a.maker} · {a.partNumber}</span>{a.car || where ? <span className="block break-words text-[13px] text-muted">{[a.car, where].filter(Boolean).join(' · ')}</span> : null}{a.state === 'waiting' ? null : <span className="mt-1 block"><AskAnswer a={a} /></span>}</span></Link>
        <Act a={a} onError={setError} />
      </div>
      {error ? <Notice look="out">{error}</Notice> : null}
    </li>
  );
}
function Table({ rows }: { rows: Ask[] }) {
  const th = 'whitespace-nowrap px-3 py-3 text-left text-[12px] font-medium text-muted first:pl-5 last:pr-5';
  return (
    <div className="card overflow-hidden"><table className="w-full text-[14px]">
      <thead><tr className="border-b border-line"><th className={th}>Part</th><th className={th}>Maker and number</th><th className={cx(th, 'hidden min-[1100px]:table-cell')}>Car</th><th className={th}>Asked</th><th className={th}>Answer</th><th className={th}><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{rows.map((a) => <TableRow key={a.itemId} a={a} />)}</tbody>
    </table></div>
  );
}
function TableRow({ a }: { a: Ask }) {
  const [error, setError] = useState<string | null>(null); const where = useWhere()(a); const td = 'px-3 py-2.5 first:pl-5 last:pr-5';
  return (
    <tr className="border-b border-line last:border-0">
      <td className={td}><Link to={`/stock/${a.itemId}`} className="flex min-h-11 items-center gap-3 hover:text-primary"><PartTile name={a.name} /><span className="min-w-0"><span className="block font-medium [overflow-wrap:anywhere]">{a.name}</span>{where ? <span className="block text-[13px] text-muted">{where}</span> : null}</span></Link></td>
      <td className={cx(td, 'num text-muted [overflow-wrap:anywhere]')}>{a.maker} · {a.partNumber}</td><td className={cx(td, 'hidden [overflow-wrap:anywhere] min-[1100px]:table-cell')}>{a.car ?? '—'}</td><td className={cx(td, 'whitespace-nowrap text-muted')}>{date(isoDay(a.at))}</td>
      <td className={td}><AskAnswer a={a} />{error ? <p role="alert" className="mt-1 text-[13px] text-danger">{error}</p> : null}</td><td className={td}><span className="flex justify-end"><Act a={a} onError={setError} /></span></td>
    </tr>
  );
}
