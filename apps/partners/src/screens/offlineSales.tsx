import type { ReactNode } from 'react';
import { useActions } from '../lib/actions';
import { useOnline, usePhone } from '../lib/device';
import { count, money, when } from '../lib/format';
import { problemOf, saleName, soldAt } from '../lib/lateSales';
import { useWaiting } from '../lib/offline';
import { useLateSales } from '../lib/queries';
import { useBusiness } from '../lib/session';
import { tryAgain, type WaitingSale } from '../lib/waitingSales';
import type { LateSale } from '../lib/types';
import { Page } from '../shell/frame';
import { useRecordLate } from '../sheets/late';
import { Badge, Button, cx, Icon, Notice, PartTile } from '../ui/kit';
import { LoadFailed, Loading, StateCard } from '../ui/states';

/** Sales made without a connection: what needs a manager, then what's still on this device (plan §16.20, Q2). */
export function OfflineSales() {
  const phone = usePhone(); const online = useOnline(); const q = useLateSales(); const waiting = useWaiting(); const late = q.data?.sales ?? [];
  const failed = q.isError && !q.data; const List = phone ? PhoneList : Tables;
  return (
    <Page title="Offline sales" back={{ to: '/', label: 'Home' }}>
      {failed && waiting.length ? <Notice look="out" action={<Button icon="refresh" onClick={() => void q.refetch()}>Try again</Button>}>Couldn't load what needs attention.</Notice> : null}
      {late.length || waiting.length ? <List late={late} waiting={waiting} /> : failed ? <LoadFailed what="offline sales" error={q.error} retry={() => void q.refetch()} /> : !q.data && online ? <Loading rows={3} />
        : <StateCard icon="cloud_done" title="Nothing is waiting" />}
    </Page>
  );
}
type Lists = { late: LateSale[]; waiting: WaitingSale[] };
const SENDS = "These send by themselves when you're connected.";
const each = (s: WaitingSale) => (s.lines.length === 1 ? `${count(s.lines[0].qty)} × ${money(s.lines[0].price)}` : `${count(s.lines.reduce((n, l) => n + l.qty, 0))} in all`);
const at = (s: WaitingSale) => when(new Date(s.at).toISOString());
/** Why the server said no, and another go. Only for a reason that waiting won't fix. */
function Refused({ s }: { s: WaitingSale }) {
  const { me } = useBusiness(); const online = useOnline();
  return s.problem ? <Notice look="out" action={<Button icon="refresh" disabled={!online} onClick={() => tryAgain(me.id, s.key)}>Try again</Button>}>{s.problem}</Notice> : null;
}
function useWhere() { const { openShops, shopName } = useBusiness(); return (shop: string) => (openShops.length > 1 ? shopName(shop) : null); }

function PhoneList({ late, waiting }: Lists) {
  const { open } = useActions(); const where = useWhere();
  const head = (text: string, n: number, bad?: boolean) => <h2 className={cx('flex items-center gap-2 !text-[13px] !font-medium', bad ? 'text-danger' : 'text-ink')}>{bad ? <Icon name="warning" size={18} /> : null}{text}<span className="num">{count(n)}</span></h2>;
  return (
    <>
      {late.length ? <section aria-label="Needs attention" className="flex flex-col gap-2.5">{head('Needs attention', late.length, true)}<ul className="flex flex-col gap-2.5">{late.map((s) => { const p = problemOf(s); return (
        <li key={s.id}><button type="button" onClick={() => open({ do: 'late', id: s.id })} className="card flex w-full items-center gap-3 !border-danger-line p-3 text-left hover:!border-primary">
          <PartTile name={s.lines[0].name} /><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{saleName(s.lines)}</span><span className={cx('block text-[13px]', p.look === 'out' ? 'text-danger' : p.look === 'low' ? 'text-warning' : 'text-primary')}>{p.text}</span><span className="block text-[13px] text-muted [overflow-wrap:anywhere]">{[s.who, soldAt(s.at), where(s.shopId)].filter(Boolean).join(' · ')}</span></span>
          <span className="num shrink-0 font-semibold">{money(s.total)}</span><Icon name="chevron_right" className="text-muted" />
        </button></li>); })}</ul></section> : null}
      {waiting.length ? <section aria-label="To send" className="flex flex-col gap-2.5">{head('To send', waiting.length)}<ul className="flex flex-col gap-2.5">{waiting.map((s) => (
        <li key={s.key} className="card flex flex-col gap-3 p-3"><div className="flex items-center gap-3"><PartTile name={s.lines[0].name} /><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{saleName(s.lines)}</span><span className="block text-[13px] text-muted">{[each(s), at(s), where(s.shopId)].filter(Boolean).join(' · ')}</span></span><span className="num shrink-0 font-semibold">{money(s.total)}</span></div><Refused s={s} /></li>))}</ul>
        <p className="pt-2 text-center text-[13px] text-muted">{SENDS}</p></section> : null}
    </>
  );
}

const th = 'whitespace-nowrap px-3 pb-3 text-left text-[12px] font-medium text-muted first:pl-0 last:pr-0'; const td = 'px-3 py-3 first:pl-0 last:pr-0';
const Section = ({ title, badge, children }: { title: string; badge: ReactNode; children: ReactNode }) => <section aria-label={title} className="card flex flex-col gap-4 p-6"><h2 className="flex items-center gap-3">{title}{badge}</h2>{children}</section>;
function Tables({ late, waiting }: Lists) {
  const where = useWhere(); const { isManager } = useBusiness();
  return (
    <>
      {late.length ? <Section title="Needs attention" badge={<Badge look="out">{count(late.length)}</Badge>}><table className="w-full text-[14px]">
        <thead><tr className="border-b border-line"><th className={th}>Sale</th><th className={th}>Problem</th><th className={th}>Sold by</th><th className={cx(th, 'hidden min-[1100px]:table-cell')}>When</th><th className={cx(th, '!text-right')}>Total</th>{isManager ? <th className={th}><span className="sr-only">Actions</span></th> : null}</tr></thead>
        <tbody>{late.map((s) => <LateRow key={s.id} s={s} />)}</tbody></table></Section> : null}
      {waiting.length ? <Section title="To send" badge={<Badge>{count(waiting.length)}</Badge>}><table className="w-full text-[14px]">
        <thead><tr className="border-b border-line"><th className={th}>Sale</th><th className={th}>When</th><th className={cx(th, '!text-right')}>Total</th></tr></thead>
        <tbody>{waiting.map((s) => <tr key={s.key} className="border-b border-line last:border-0"><td className={td}><span className="flex items-center gap-3"><PartTile name={s.lines[0].name} /><span className="min-w-0"><span className="block font-medium [overflow-wrap:anywhere]">{saleName(s.lines)}</span><span className="block text-[13px] text-muted">{[each(s), where(s.shopId)].filter(Boolean).join(' · ')}</span></span></span>{s.problem ? <div className="mt-3"><Refused s={s} /></div> : null}</td><td className={cx(td, 'whitespace-nowrap text-muted')}>{at(s)}</td><td className={cx(td, 'num text-right font-semibold')}>{money(s.total)}</td></tr>)}</tbody></table>
        <p className="border-t border-line pt-4 text-[13px] text-muted">{SENDS}</p></Section> : null}
    </>
  );
}
function LateRow({ s }: { s: LateSale }) {
  const { open } = useActions(); const { isManager, canSave } = useBusiness(); const where = useWhere()(s.shopId); const p = problemOf(s); const save = useRecordLate(s.id); const name = saleName(s.lines);
  return (
    <tr className="border-b border-line last:border-0">
      <td className={td}><button type="button" onClick={() => open({ do: 'late', id: s.id })} className="flex min-h-11 items-center gap-3 text-left hover:text-primary"><PartTile name={s.lines[0].name} /><span className="min-w-0"><span className="block font-medium [overflow-wrap:anywhere]">{name}</span><span className="block text-[13px] text-muted [overflow-wrap:anywhere]">{where}<span className="min-[1100px]:hidden">{where ? ' · ' : ''}{soldAt(s.at)}</span></span></span></button></td>
      <td className={td}><Badge look={p.look}>{p.text}</Badge>{save.error ? <p role="alert" className="mt-1 text-[13px] text-danger">{save.error.message}</p> : null}</td>
      <td className={cx(td, '[overflow-wrap:anywhere]')}>{s.who}</td><td className={cx(td, 'hidden whitespace-nowrap text-muted min-[1100px]:table-cell')}>{soldAt(s.at)}</td><td className={cx(td, 'num whitespace-nowrap text-right font-semibold')}>{money(s.total)}</td>
      {isManager ? <td className={td}><span className="flex flex-col items-stretch justify-end gap-2 min-[1100px]:flex-row"><Button className="whitespace-nowrap !px-4" disabled={!canSave || save.busy} aria-label={`Not a sale: ${name}`} onClick={() => open({ do: 'late-remove', id: s.id })}>Not a sale</Button>{s.shopClosed ? null : <Button look="primary" className="whitespace-nowrap !px-4" busy={save.busy} disabled={!canSave} aria-label={`Record sale: ${name}`} onClick={() => void save.run()}>Record sale</Button>}</span></td> : null}
    </tr>
  );
}
