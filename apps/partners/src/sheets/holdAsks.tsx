import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useActions } from '../lib/actions';
import { api } from '../lib/api';
import { useNow } from '../lib/device';
import { count, money } from '../lib/format';
import { ANSWER_MINUTES, askText, comingWords, minutesLeft, niceNumber, priceMoved, REASONS, stillAsking, tooFew } from '../lib/holdAsks';
import { useHolds } from '../lib/queries';
import { orderLink, phoneNumber } from '../lib/reorder';
import { useBusiness, useSave } from '../lib/session';
import type { HoldAsk } from '../lib/types';
import { Badge, Button, cx, Icon, Notice, OptionCard, PartTile, Ring, Row } from '../ui/kit';
import { Sheet, useToast } from '../ui/overlay';
import { LoadFailed, Loading } from '../ui/states';

type P = { id: string; onClose: () => void };
const Ended = ({ onClose, answering }: { onClose: () => void; answering?: boolean }) => <Sheet title="Ask to hold" icon="hourglass_top" onClose={onClose} footer={answering ? undefined : <Button look="primary" onClick={onClose}>OK</Button>}>{answering ? <Loading rows={1} /> : <p>This one has been answered or has ended.</p>}</Sheet>;
/** The ask itself, or what to show while it isn't there. */
function useOne({ id, onClose }: P, busy: boolean) {
  const list = useHolds(true, true); const now = useNow(); const a = stillAsking(list.data?.asks, now).find((x) => x.id === id);
  const instead = a ? null : list.data ? <Ended onClose={onClose} answering={busy} /> : <Sheet title="Ask to hold" icon="hourglass_top" onClose={onClose}>{list.isError ? <LoadFailed what="this" error={list.error} retry={() => void list.refetch()} /> : <Loading rows={2} />}</Sheet>;
  return { a, now, instead };
}
/** Yes: a normal hold, to the end of the day they're coming. */
function useYes(a: HoldAsk | undefined, id: string, done?: () => void) {
  const { path } = useBusiness(); const toast = useToast();
  return useSave<{ price?: number | null }>((body, key) => api(path(`/asks/${id}/yes`), { method: 'POST', key, body }), () => { done?.(); if (a) toast(`${count(a.qty)} held for ${a.customer}`); });
}
const Left = ({ a, now, size }: { a: HoldAsk; now: number; size: number }) => <span role="img" aria-label={`${minutesLeft(a, now)} minutes left to answer`}><Ring value={minutesLeft(a, now)} share={minutesLeft(a, now) / ANSWER_MINUTES} colour="low" size={size} under="min" /></span>;

/** One card at the top of Holds. A tap opens it; Yes and No answer from here. */
export function AskCard({ a, now, where }: { a: HoldAsk; now: number; where: string | null }) {
  const { open } = useActions(); const { canSave } = useBusiness(); const toast = useToast(); const yes = useYes(a, a.id); const few = tooFew(a);
  useEffect(() => { if (yes.error) toast(yes.error.message, true); }, [yes.error]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <li className="card flex flex-col gap-3 !border-warning/60 p-4 shadow-[0_0_18px_color-mix(in_srgb,var(--app-warning)_12%,transparent)] md:p-5">
      <button type="button" aria-label={`Open ${a.name} for ${a.customer}`} onClick={() => open({ do: 'hold-ask', id: a.id })} className="-m-1 flex items-start gap-3 rounded-xl p-1 text-left hover:text-primary">
        <PartTile name={a.name} photo={a.photo} /><span className="min-w-0 flex-1"><span className="block break-words text-[17px] font-semibold leading-snug">{a.name}</span><span className="block break-words text-[15px]">{count(a.qty)} for {a.customer}</span><span className="block text-[13px] text-muted">{['Coming ' + comingWords(a), where].filter(Boolean).join(' · ')}</span>
          {few || priceMoved(a) ? <span className="mt-1.5 flex flex-wrap gap-1.5">{few ? <Badge look="out">{a.free ? `Only ${count(a.free)} free` : 'None free'}</Badge> : null}{priceMoved(a) ? <Badge look="low">Price changed</Badge> : null}</span> : null}</span>
        <Left a={a} now={now} size={56} />
      </button>
      <div className="flex gap-3 *:flex-1"><Button icon="close" disabled={!canSave || yes.busy} aria-label={`No to ${a.customer}`} onClick={() => open({ do: 'hold-no', id: a.id })}>No</Button>
        <Button look="primary" icon="check" busy={yes.busy} disabled={!canSave || few} aria-label={`Yes to ${a.customer}`} onClick={() => (priceMoved(a) ? open({ do: 'hold-ask', id: a.id }) : void yes.run({}))}>Yes</Button></div>
    </li>
  );
}

export function HoldAskSheet(p: P) {
  const { business, canSave, openShops, shopName } = useBusiness(); const { open } = useActions(); const [pick, setPick] = useState<'asked' | 'now' | null>(null); const [tried, setTried] = useState(false);
  const all = useHolds().data?.asks; const yes = useYes(all?.find((x) => x.id === p.id), p.id, p.onClose); const { a, now, instead } = useOne(p, yes.busy);
  if (!a) return instead;
  const to = phoneNumber(a.phone); const moved = priceMoved(a); const few = tooFew(a);
  const go = () => { setTried(true); if (!canSave || few || (moved && !pick)) return; void yes.run(moved ? { price: pick === 'now' ? a.priceNow : a.price } : {}); };
  return (
    <Sheet title={a.customer} icon="hourglass_top" onClose={p.onClose} onSubmit={go} footer={<><Button icon="close" disabled={!canSave || yes.busy} onClick={() => open({ do: 'hold-no', id: a.id })}>No</Button><Button look="primary" type="submit" icon="check" busy={yes.busy} disabled={!canSave || few}>Yes, hold {count(a.qty)}</Button></>}>
      <div className="card flex items-center gap-3 p-3"><Link to={`/stock/${a.itemId}`} replace className="flex min-h-12 min-w-0 flex-1 items-center gap-3 hover:text-primary"><PartTile name={a.name} photo={a.photo} /><span className="min-w-0 flex-1"><span className="block break-words font-semibold">{a.name}</span><span className="block text-[13px] text-muted">{[a.brand, openShops.length > 1 ? shopName(a.shopId) : null].filter(Boolean).join(' · ')}</span></span></Link><Left a={a} now={now} size={56} /></div>
      {few ? <Notice look="out">{a.free ? `Only ${count(a.free)} free to hold.` : 'None are free to hold.'}</Notice> : null}
      <dl><Row label="How many"><span className="num">{count(a.qty)}</span></Row><Row label="Free now"><span className={cx('num', few && 'text-danger')}>{count(a.free)}</span></Row>{moved ? null : <Row label="Price each"><span className="num">{money(a.price)}</span></Row>}<Row label="Coming"><span className="capitalize">{comingWords(a)}</span></Row><Row label="Phone"><span className="num">{niceNumber(a.phone)}</span></Row></dl>
      {moved ? <fieldset className="flex flex-col gap-2"><legend className="mb-2 text-[13px] font-medium text-muted">The price changed. Which one?</legend>
        <OptionCard group="price" on={pick === 'asked'} onPick={() => setPick('asked')} title={<span className="num">{money(a.price)}</span>} detail="When they asked" /><OptionCard group="price" on={pick === 'now'} onPick={() => setPick('now')} title={<span className="num">{money(a.priceNow)}</span>} detail="Now" />
        {tried && !pick ? <p role="alert" className="flex items-center gap-1.5 text-[13px] text-danger"><Icon name="error" size={16} />Pick a price.</p> : null}</fieldset> : null}
      {to ? <div className="flex gap-3 *:flex-1"><a href={`tel:+${to}`} className="btn btn-secondary"><Icon name="call" /><span>Call</span></a><a href={orderLink(askText(a, business.name), a.phone)} target="_blank" rel="noopener noreferrer" className="btn btn-secondary"><Icon name="chat" /><span>WhatsApp</span></a></div> : null}
      {yes.error ? <Notice look="out">{yes.error.message}</Notice> : null}
    </Sheet>
  );
}

/** Why not: one tap sends it. */
export function HoldNoSheet(p: P) {
  const { canSave, path } = useBusiness(); const toast = useToast(); const [why, setWhy] = useState('');
  const no = useSave<string>((reason, key) => api(path(`/asks/${p.id}/no`), { method: 'POST', key, body: { reason } }), () => { p.onClose(); toast('The customer was told'); });
  const { a, instead } = useOne(p, no.busy);
  if (!a) return instead;
  return (
    <Sheet title="Why not?" onClose={p.onClose}>
      <div className="flex items-center gap-3"><PartTile name={a.name} photo={a.photo} /><span className="min-w-0"><span className="block break-words font-semibold">{a.name}</span><span className="block break-words text-[14px] text-muted">{count(a.qty)} for {a.customer}</span></span></div>
      <div className="grid gap-3 pb-2 md:grid-cols-2">{REASONS.map(([reason, icon, label]) => (
        <button key={reason} type="button" disabled={!canSave || no.busy} aria-busy={(no.busy && why === reason) || undefined} onClick={() => { setWhy(reason); void no.run(reason); }} className="flex min-h-16 items-center gap-3 rounded-card border border-control bg-surface px-3 py-2.5 text-left text-[16px] font-medium hover:border-primary disabled:opacity-45 md:min-h-[120px] md:flex-col md:justify-center md:text-center">
          <span className="tile grid h-11 w-11 shrink-0 place-items-center text-primary"><Icon name={no.busy && why === reason ? 'progress_activity' : icon} size={22} className={no.busy && why === reason ? '[animation:spin_1s_linear_infinite]' : ''} /></span>{label}</button>))}</div>
      {!canSave ? <Notice icon="wifi_off">Connect to answer.</Notice> : null}{no.error ? <Notice look="out">{no.error.message}</Notice> : null}
    </Sheet>
  );
}
