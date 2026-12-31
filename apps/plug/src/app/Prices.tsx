import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { plugSend } from '../api';
import { PhotoPages } from '../live/PhotoView';
import { errText, NO_SIGNAL } from './account';
import { amount, serviceLook } from './jobs';
import { lookOf } from './kinds';
import { NeedsAccount } from './Me';
import { changed, useMine } from './mine';
import { NoSignal, useFresh } from './Orders';
import { inIts, openList, PART, toPay, URGENT, type Order } from './orderWords';
import { Btn, Failed, Icon, Say, Screen, Tile, toast, useSheet, Waiting } from './parts';
import { usePackOf } from './store';

/** M9. The prices after a look: tick what you want done. Plan: docs/plans/plug-mechanics.md R29 to R35. */
export function PricesScreen() { const id = useParams().id || ''; return <Prices key={id} id={id} />; }
function Prices({ id }: { id: string }) {
  const navigate = useNavigate(); const { cutOff } = useAuth(); const mine = useMine<{ order: Order }>(`/orders/${encodeURIComponent(id)}`, 'order'); const o = mine.data?.order.id === id ? mine.data.order : undefined; useFresh(o && [o], mine.again);
  const pack = inIts(o || { money: '' }, usePackOf(o?.country)); const list = o && openList(o); const [ticks, setTicks] = useState<{ list: string; yes: string[] }>({ list: '', yes: [] }); const [busy, setBusy] = useState<'yes' | 'no' | ''>(''); const [keys] = useState(() => new Map<string, string>()); const sheet = useSheet<`p-${string}`>();
  const at = `/me/orders/${id}`; const bar = { name: 'prices', title: 'Tick what you want', back: at, ready: Boolean(o || mine.failed || mine.out) };
  // A new list starts with nothing ticked.
  const listId = list?.id || ''; useEffect(() => { setTicks((was) => (was.list === listId ? was : { list: listId, yes: [] })); }, [listId]);
  // The answer got there but its reply was lost: the order says how it went.
  const [tried, setTried] = useState(false); const gone = Boolean(o) && !list && tried && !busy; useEffect(() => { if (gone) navigate(at, { replace: true }); }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!o) return <Screen {...bar}>{mine.out ? <NeedsAccount at={`${at}/prices`} title="Sign in to see your prices" icon="receipt_long" /> : mine.failed || mine.data ? <Failed title="Couldn't load the prices" again={mine.again} /> : <Waiting rows={4} tall={110} label="Loading the prices" />}</Screen>;
  if (!list) return <Screen {...bar} title="Prices"><Say look={lookOf('mechanic_garage')} title="No prices to check now"><Btn onClick={() => navigate(at, { replace: true })}>See the order</Btn></Say></Screen>;

  const yes = ticks.list === list.id ? ticks.yes : []; const pay = toPay(o, yes); const flip = (job: string) => setTicks({ list: list.id, yes: yes.includes(job) ? yes.filter((x) => x !== job) : [...yes, job] });
  const agreed = o.jobs.filter((j) => !j.replaced); const seen = sheet.open ? list.jobs.find((j) => sheet.open === `p-${j.id}`) : null;
  const send = async (ids: string[]) => {
    if (cutOff || !navigator.onLine) { toast(NO_SIGNAL); return; }
    const body = { yes: [...ids].sort(), total: toPay(o, ids).total }, print = `${list.id}${JSON.stringify(body)}`; if (!keys.has(print)) keys.set(print, crypto.randomUUID());
    setBusy(ids.length ? 'yes' : 'no'); setTried(true);
    try { await plugSend(`/orders/${o.id}/prices/${list.id}`, 'POST', body, true, keys.get(print)); changed(); toast(ids.length ? 'Agreed. The shop knows' : 'The shop knows'); navigate(at, { replace: true }); } catch (err) {
      const e = err as Error & { status?: number; body?: { code?: string } }; if (e.status) keys.delete(print);
      toast(errText(err)); setBusy(''); changed();
      if (['answered', 'list_ended'].includes(e.body?.code || '')) navigate(at, { replace: true });
    }
  };
  return (
    <>
      <Screen {...bar} right={<NoSignal saved={mine.saved} />} col foot={<>
        <div className="rp-topay" aria-live="polite"><span>To pay{pay.feeOff ? <span className="rp-chip good">Checking fee off</span> : null}</span><b>{amount(pay.total, pack)}</b></div>
        <Btn busy={Boolean(busy)} onClick={() => { if (yes.length) void send(yes); else toast('Tick what you want done'); }}>{busy === 'yes' ? 'Sending…' : yes.length ? `Agree to ${amount(pay.total, pack)}` : 'Agree'}</Btn>
        <Btn kind="second" busy={Boolean(busy)} onClick={() => { void send([]); }}>{busy === 'no' ? 'Sending…' : 'No to all'}</Btn></>}>
        <div className="rp-stack" role="group" aria-label="Prices">
          {list.jobs.map((j) => {
            const on = yes.includes(j.id), was = j.replaces ? o.jobs.find((x) => x.id === j.replaces) : null, how = j.urgency ? URGENT[j.urgency] : null;
            return (
              <article key={j.id} className={`rp-card rp-price ${on ? 'on' : ''}`} data-live-row="price" data-live-name={j.words}>
                <button type="button" aria-pressed={on} aria-label={`${j.words}, ${amount(j.price, pack)}`} onClick={() => flip(j.id)}><Tile look={serviceLook(j.kind)} /><span className="mid"><span className="rp-name">{j.words}</span><span className="chips">{how ? <span className={`rp-chip ${how.kind}`}>{how.text}</span> : null}{j.condition ? <span className="rp-chip">{PART[j.condition]}</span> : null}</span>
                  <b>{amount(j.price, pack)}</b>{was ? <span className="rp-sub">{`Instead of ${amount(was.price, pack)} for ${was.words}`}</span> : null}{j.partsPrice != null ? <span className="rp-sub">{`Part ${amount(j.partsPrice, pack)}, work ${amount(j.workPrice, pack)}`}</span> : null}</span><span className="rp-box">{on ? <Icon name="check" /> : null}</span></button>
                {j.photos.length ? <button type="button" className="rp-thumbs" aria-label={`Photos of ${j.words}`} onClick={() => sheet.show(`p-${j.id}`)}>{j.photos.map((p) => <img key={p.id} src={p.small} alt="" loading="lazy" />)}</button> : null}
              </article>
            );
          })}
        </div>
        {agreed.length ? <details className="rp-card rp-already"><summary><span>Already agreed</span><b>{amount(agreed.reduce((n, j) => n + j.price, 0), pack)}</b><Icon name="expand_more" /></summary><ul>{agreed.map((j) => <li key={j.id}><span>{j.words}</span><b>{amount(j.price, pack)}</b></li>)}{o.fee ? <li><span>Checking fee</span><b>{pay.feeOff ? 'Off' : amount(o.fee, pack)}</b></li> : null}</ul></details>
          : o.fee && !pay.feeOff ? <p className="rp-sub" style={{ marginTop: 12 }}>{`${amount(o.fee, pack)} checking fee is in the total${o.feeOff ? '. It comes off if they fix it' : ''}`}</p> : null}
      </Screen>
      {seen ? <PhotoPages title={seen.words} urls={seen.photos.map((p) => p.big)} onClose={sheet.close} /> : null}
    </>
  );
}
