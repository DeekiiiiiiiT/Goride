import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { plugSend } from '../api';
import { countShop } from '../live/count';
import { PhotoPages } from '../live/PhotoView';
import { errText, NO_SIGNAL } from './account';
import { telLink, whatsappLink } from './country';
import { HoldCard, useHolds } from './Holds';
import { isOpen, stateNow } from '../live/holds';
import { lookOf } from './kinds';
import { amount, areaOf, partsWords, sentAs, serviceLook, setPick, sizeName, sumLine } from './jobs';
import { dayMonth, NeedsAccount, Row } from './Me';
import { changed, useMine } from './mine';
import { againOf, carWords, chipOf, inIts, mid, minutesLeft, NOT_DONE, PART, pastOf, pictureOf, signOf, STOPS, stopsDone, waits, when, type Order, type WrongReason } from './orderWords';
import { dayOf } from './carBook';
import { PhoneAlerts } from './PhoneAlerts';
import { Btn, Failed, Icon, LinkBtn, Round, Say, Screen, Sheet, Tick, Tile, toast, useSheet, Waiting } from './parts';
import { directions } from './Place';
import { agoLabel } from './spots';
import { usePackOf, useRoad } from './store';
import { WhenSheet } from './YourOrder';

/** Orders to a mechanic, after they're sent. Plan: docs/plans/plug-mechanics.md §9.1, M8, M10 and M11. */
const MECHANIC = lookOf('mechanic_garage');
/** Asks again by itself while something can change, so an answer just appears. Never while the page is behind another one. */
export function useFresh(rows: Order[] | undefined, again: () => void) {
  const [now, setNow] = useState(Date.now); const open = rows?.filter((o) => o.open); const every = !open?.length ? 0 : open.some(waits) ? 20_000 : 60_000;
  const look = useCallback(() => { if (document.visibilityState === 'visible') again(); }, [again]);
  useEffect(() => { document.addEventListener('visibilitychange', look); window.addEventListener('offline', look); const t = every ? window.setInterval(look, every) : 0; return () => { document.removeEventListener('visibilitychange', look); window.removeEventListener('offline', look); window.clearInterval(t); }; }, [every, look]);
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 10_000); return () => window.clearInterval(t); }, []);
  return now;
}
export const NoSignal = ({ saved }: { saved: number | null }) => (saved ? <Round icon="cloud_off" label="No signal" onClick={() => toast(`No signal. Saved ${agoLabel(saved)}`)} /> : null);
/** Accepted, At the shop, Working, Ready. */
export function Stops({ done, small }: { done: number; small?: boolean }) {
  return <ol className={`rp-line4 ${small ? 'small' : ''}`} aria-label={done ? (STOPS[done - 1] ? `${STOPS[done - 1]}, step ${done} of 4` : 'Finished') : 'Not started yet'}>{STOPS.map((words, n) => <li key={words} className={n + 1 < done ? 'done' : n + 1 === done ? 'now' : ''}><i aria-hidden="true">{n + 1 < done ? <Icon name="check" /> : null}</i>{small ? null : <span aria-hidden="true">{words}</span>}</li>)}</ol>;
}
/** How long the shop has left, going down. */
function Clock({ order, now }: { order: Order; now: number }) {
  const end = Date.parse(order.answerBy!), left = minutesLeft(order.answerBy!, now), all = Math.max(1, end - Date.parse(order.askedAt)), part = Math.min(1, Math.max(0, (end - now) / all));
  return <span className="rp-clock" role="img" aria-label={`${left} minutes left to answer`} style={{ ['--left' as string]: part }}><b>{left}</b><small>min</small></span>;
}

const WRONGS: { id: WrongReason; label: string; look: Parameters<typeof Tile>[0]['look'] }[] = [
  { id: 'charged_more', label: 'Charged more than agreed', look: { icon: 'money-bag', tint: 'green' } }, { id: 'not_done', label: 'Work not done', look: { icon: 'wrench', tint: 'slate' } }, { id: 'damaged', label: 'Car damaged', look: { icon: 'automobile', tint: 'red' } },
  { id: 'not_safe', label: 'Not safe', look: { icon: 'warning', tint: 'amber' } }, { id: 'rude', label: 'Rude or unfair', look: { icon: 'speech-balloon', tint: 'orange' } }, { id: 'other', label: 'Something else', look: { icon: 'toolbox', tint: 'violet' } },
];
/** Something's wrong: it goes to Roam, who may then see who they are. What they typed stays if it doesn't send. */
function WrongSheet({ onClose, send }: { onClose: () => void; send: (d: { reason: WrongReason; words: string | null }) => Promise<string | null> }) {
  const [what, setWhat] = useState<WrongReason | null>(null); const [words, setWords] = useState(''); const [bad, setBad] = useState<'what' | 'words' | ''>(''); const [failed, setFailed] = useState(''); const [busy, setBusy] = useState(false); const going = useRef(false);
  const go = async () => {
    if (going.current) return;
    if (!what || (what === 'other' && !words.trim())) { setBad(what ? 'words' : 'what'); return; }
    going.current = true; setBusy(true); setFailed(''); const no = await send({ reason: what, words: words.trim() || null }); if (no) { going.current = false; setFailed(no); setBusy(false); }
  };
  return <Sheet title="Something's wrong" onClose={onClose} foot={<Btn busy={busy} onClick={() => { void go(); }}>{busy ? 'Sending…' : 'Send to Roam'}</Btn>}>
    <div className="rp-grid2" role="group" aria-label="What went wrong">{WRONGS.map((w) => <button key={w.id} type="button" aria-pressed={what === w.id} className="rp-pick flat" onClick={() => { setWhat(w.id); setBad(''); }}><Tile look={w.look} />{w.label}{what === w.id ? <Tick /> : null}</button>)}</div>
    {bad === 'what' ? <p className="rp-error" role="alert"><Icon name="error" />Pick what went wrong</p> : null}
    <textarea className={`rp-words ${bad === 'words' ? 'bad' : ''}`} style={{ marginTop: 12 }} aria-label="What happened" aria-invalid={bad === 'words' || undefined} placeholder="What happened?" maxLength={500} rows={3} value={words} onChange={(e) => { setWords(e.target.value); if (bad === 'words') setBad(''); }} />
    {bad === 'words' ? <p className="rp-error" role="alert"><Icon name="error" />Say what went wrong</p> : null}
    <p className="rp-line" style={{ alignItems: 'center' }}><Icon name="visibility" /><span>Roam will see this order, your number and your photos.</span></p>
    {failed ? <p className="rp-error" role="alert"><Icon name="error" />{failed}</p> : null}
  </Sheet>;
}

/** One order is one page: an alert opened over another order loads afresh. */
export function OneOrderScreen() { const id = useParams().id || ''; return <OneOrder key={id} id={id} />; }
type Step = 'more' | 'wrong' | 'cancel' | 'time' | 'back' | 'past' | 'photos';
function OneOrder({ id }: { id: string }) {
  const navigate = useNavigate(); const { fix } = useRoad(); const { cutOff, flagOn } = useAuth(); const mine = useMine<{ order: Order }>(`/orders/${encodeURIComponent(id)}`, 'order'); const sheet = useSheet<Step>(); const [busy, setBusy] = useState('');
  // The copy on the phone is the last order that was open. Another one's isn't this one.
  const o = mine.data?.order.id === id ? mine.data.order : undefined; const now = useFresh(o && [o], mine.again); const pack = inIts(o || { money: '' }, usePackOf(o?.country)); const [keys] = useState(() => new Map<string, string>()); const going = useRef(false);
  const bar = { name: 'my-order', back: '/me/orders', ready: Boolean(o || mine.failed || mine.out) };
  if (!o) return <Screen {...bar} title="Your order">{mine.out ? <NeedsAccount at={`/me/orders/${id}`} title="Sign in to see your order" icon="receipt_long" /> : mine.failed || mine.data ? <Failed title="Couldn't load your order" again={mine.again} /> : <Waiting rows={3} tall={150} label="Loading your order" />}</Screen>;

  const { shop } = o; const sign = signOf(o, now); const stops = stopsDone(o); const call = telLink(shop.phone, pack), chat = whatsappLink(shop.whatsapp, pack), here = shop.lat != null && shop.lng != null ? { lat: shop.lat, lng: shop.lng } : null; const place = shop.place || '';
  const step = async (path: string, said: string, body?: unknown) => {
    if (going.current) return;
    if (cutOff || !navigator.onLine) { toast(NO_SIGNAL); return; }
    // The same tap again after a lost answer has the same key.
    const print = `${path}${JSON.stringify(body ?? null)}`; if (!keys.has(print)) keys.set(print, crypto.randomUUID());
    going.current = true; setBusy(path);
    try { await plugSend(`/orders/${o.id}/${path}`, 'POST', body, true, keys.get(print)); keys.delete(print); toast(said); } catch (err) { if ((err as { status?: number }).status) keys.delete(print); toast(errText(err)); } finally { going.current = false; setBusy(''); if (sheet.open) sheet.close(); changed(); }
  };
  const wrong = async (d: { reason: WrongReason; words: string | null }): Promise<string | null> => {
    if (cutOff || !navigator.onLine) return NO_SIGNAL;
    const print = `report${JSON.stringify(d)}`; if (!keys.has(print)) keys.set(print, crypto.randomUUID());
    try { await plugSend(`/orders/${o.id}/report`, 'POST', d, true, keys.get(print)); keys.delete(print); } catch (err) { if ((err as { status?: number }).status) keys.delete(print); changed(); return errText(err); }
    if (sheet.open) sheet.close(); toast('Sent to Roam'); changed(); return null;
  };
  const elsewhere = () => { const again = againOf(o, sentAs(o.id)); setPick(again); navigate(again.problem && !again.problem.words ? '/mechanics/problem' : '/mechanics/shops'); };
  const offered = o.offer?.by === 'shop' ? o.offer.at : null, clock = (at: string) => when(o, at, now);
  const lost = ['refused', 'no_answer', 'no_reply', 'shop_cancelled', 'shop_left'].includes(o.state) && flagOn('plug.mechanics');
  const there = ['at_shop', 'working', 'ready'].includes(o.state), canCancel = ['asked', 'offered', 'accepted'].includes(o.state), canMove = o.state === 'accepted' && !o.offer && shop.onPlug;
  const way = here ? directions(here, fix) : null; const pays = o.state === 'ready' || o.state === 'done'; const past = pastOf(o, now);
  const said = (path: string, words: string) => (busy === path ? 'Sending…' : words);
  const foot = offered ? <><Btn busy={busy === 'time'} onClick={() => { void step('time', 'New time agreed', { yes: true, offer: offered }); }}>{said('time', `Take ${mid(clock(offered))}`)}</Btn><Btn kind="second" busy={busy === 'time'} onClick={() => { void step('time', o.state === 'offered' ? 'Order ended' : 'Your time stays the same', { yes: false, offer: offered }); }}>{o.state === 'offered' ? 'No' : `Keep ${mid(clock(o.comeAt))}`}</Btn></>
    : o.pricesOpen ? <Btn icon="receipt_long" onClick={() => navigate(`/me/orders/${o.id}/prices`)}>Check the prices</Btn>
      : o.state === 'ready' ? <>{way ? <LinkBtn icon="directions" href={way} onClick={() => countShop(place, 'directions')}>Directions</LinkBtn> : null}<Btn kind={way ? 'second' : ''} onClick={() => sheet.show('back')}>I have my car back</Btn></>
        : there && o.asking ? <Btn onClick={() => sheet.show('back')}>I have my car back</Btn>
          : o.state === 'accepted' && way ? <LinkBtn icon="directions" href={way} onClick={() => countShop(place, 'directions')}>Directions</LinkBtn>
            : lost ? <Btn icon="storefront" onClick={elsewhere}>Try another shop</Btn>
              : o.state === 'done' && o.savedCar ? <Btn kind="second" onClick={() => navigate(`/garage/spending?month=${dayOf(o.endedAt || new Date()).slice(0, 7)}`)}>See it in Spending</Btn> : null;
  const canSay = Boolean(o.canReport) && !(o.report && !o.report.outcome); const more = canCancel || there || canSay || past.length > 0; const reach = Boolean(call || chat || (way && o.open && o.state !== 'accepted' && o.state !== 'ready'));
  const sum = sumLine(o.jobs.length || o.fee ? o.agreed : null, !there && (o.wants.length > 0 || Boolean(o.problem)), pack); const jobs = o.jobs.filter((j) => !j.replaced);
  return (
    <>
      <Screen {...bar} title={`Order ${o.code.slice(0, 3)} ${o.code.slice(3)}`} right={<><NoSignal saved={mine.saved} />{more ? <Round icon="more_vert" kind="soft" label="More" onClick={() => sheet.show('more')} /> : null}</>} foot={foot || undefined} col>
        <section className={`rp-orderhead ${sign.kind}`} aria-label="How it's going"><div role="status" className="rp-state" data-live-row="order" data-live-name={o.state}>{o.state === 'asked' && o.answerBy && minutesLeft(o.answerBy, now) <= 90 ? <Clock order={o} now={now} /> : <span className="mark"><Icon name={sign.icon} /></span>}<span className="mid"><h2>{sign.title}</h2>{sign.line ? <p>{sign.line}</p> : null}</span></div>{stops == null ? null : <Stops done={stops} />}</section>
        {o.asking && there ? <p className="rp-line" style={{ alignItems: 'center' }}><Icon name="help" /><span>Do you have your car back?</span></p> : null}
        {o.report ? <p className="rp-card rp-told" role="status" data-live-row="report" data-live-name={o.report.outcome ? 'closed' : 'open'}><Icon name={o.report.outcome ? 'check_circle' : 'support_agent'} /><span><b>{o.report.outcome ? 'Roam looked at it' : 'Roam is looking at it'}</b><span className="rp-sub">{WRONGS.find((w) => w.id === o.report!.reason)?.label}</span></span></p> : null}
        <section className="rp-card rp-ticket" aria-label={pays ? 'The bill' : 'What you need'}>
          <ul>
            {o.problem ? <li><Tile look={areaOf(o.problem.area).look} /><span className="mid"><b className="rp-name">{areaOf(o.problem.area).label}</b>{o.problem.words ? <span className="rp-sub">{o.problem.words}</span> : null}{o.photos?.length ? <button type="button" className="rp-thumbs" aria-label="Your photos" onClick={() => sheet.show('photos')}>{o.photos.map((p) => <img key={p.id} src={p.small} alt="" loading="lazy" />)}</button> : null}</span></li> : null}
            {o.fee != null ? <li className="slim"><span className="mid"><span>Checking fee</span>{o.feeTaken === false ? <span className="rp-chip good">Off</span> : null}</span><b>{amount(o.feeTaken === false ? 0 : o.fee, pack)}</b></li> : null}
            {o.wants.map((w) => <li key={w.kind}><Tile look={serviceLook(w.kind)} /><span className="mid"><b className="rp-name">{w.name}</b></span><b className="words">After a look</b></li>)}
            {jobs.map((j) => <li key={j.id} data-live-row="job" data-live-name={j.words}><Tile look={serviceLook(j.kind)} /><span className="mid"><b className={`rp-name ${j.done === 'no' ? 'off' : ''}`}>{j.words}</b>{j.done === 'no' ? <span className="rp-chip">{`Not done: ${NOT_DONE[j.why || ''] || 'something else'}`}</span> : j.parts ? <span className="rp-sub">{partsWords({ mode: 'set', parts: j.parts, note: j.note })}</span> : j.condition ? <span className="rp-sub">{PART[j.condition]}</span> : null}</span>{j.done === 'no' ? null : <b>{amount(j.billed ?? j.price, pack)}</b>}</li>)}
          </ul>
          <div className="cut" aria-hidden="true" />
          <div className="total"><span>{o.state === 'ready' ? 'To pay' : 'Total'}{o.open ? <span className="rp-chip"><Icon name="payments" />Pay at the shop</span> : o.paid === 'not_paid' ? <span className="rp-chip wait">Not paid</span> : null}</span><span><b className={o.bill == null && sum.big === 'Price after a look' ? 'words' : ''}>{o.bill == null ? sum.big : amount(o.bill, pack)}</b>{o.bill == null && sum.small ? <small>{sum.small}</small> : null}</span></div>
        </section>
        <section className="rp-card rp-atshop" aria-label="The shop and your car">
          {place && shop.onPlug ? <button type="button" className="rp-row" onClick={() => navigate(`/places/${encodeURIComponent(place)}`)}><Tile look={MECHANIC} /><span className="mid"><span className="rp-name">{shop.name}</span><span className="rp-sub">{[shop.address, shop.parish].filter(Boolean).join(', ')}</span></span><Icon name="chevron_right" /></button> : <div className="rp-row"><Tile look={MECHANIC} /><span className="mid"><span className="rp-name">{shop.name}</span><span className="rp-sub">{[shop.address, shop.parish].filter(Boolean).join(', ')}</span></span></div>}
          <div className="rp-row"><Tile look={{ icon: 'automobile', tint: 'red' }} /><span className="mid"><span className="rp-name">{carWords(o.car)}</span><span className="rp-sub">{[sizeName(o.car.size), o.plate].filter(Boolean).join(', ')}</span></span></div>
          {/* Said once: not again when it's what the top of the page says. */}
          {sign.line.toLowerCase().includes(clock(o.comeAt).toLowerCase()) ? null : <div className="rp-row"><Tile look={{ icon: 'mantelpiece-clock', tint: 'violet' }} /><span className="mid rp-name">{clock(o.comeAt)}</span></div>}
          {reach ? <div className="rp-reach">{call ? <LinkBtn kind="second" icon="call" href={call} onClick={() => countShop(place, 'call')}>Call</LinkBtn> : null}{chat ? <LinkBtn kind="second" icon="chat" href={chat} onClick={() => countShop(place, 'whatsapp')}>WhatsApp</LinkBtn> : null}{way && o.open && o.state !== 'accepted' && o.state !== 'ready' ? <LinkBtn kind={call && chat ? 'second only' : 'second'} icon="directions" label="Directions" href={way} onClick={() => countShop(place, 'directions')}>{call && chat ? null : 'Directions'}</LinkBtn> : null}</div> : null}
        </section>
        {o.state === 'asked' || o.state === 'offered' ? <PhoneAlerts why="Alert me when they answer" style={{ marginTop: 12 }} /> : null}
      </Screen>
      {sheet.open === 'more' ? <Sheet title={`Order ${o.code.slice(0, 3)} ${o.code.slice(3)}`} onClose={sheet.close}><div className="rp-list">
        {canMove ? <Row look={{ icon: 'mantelpiece-clock', tint: 'violet' }} label="Change the time" onClick={() => sheet.show('time')} /> : null}
        {there ? <Row look={{ icon: 'automobile', tint: 'green' }} label="I have my car back" onClick={() => sheet.show('back')} /> : null}
        {past.length ? <Row look={{ icon: 'receipt', tint: 'slate' }} label="What happened" onClick={() => sheet.show('past')} /> : null}
        {canSay ? <Row look={{ icon: 'warning', tint: 'amber' }} label="Something's wrong" onClick={() => sheet.show('wrong')} /> : null}
        {canCancel ? <Row look={{ icon: 'stop-sign', tint: 'red' }} label="Cancel order" onClick={() => sheet.show('cancel')} /> : null}
      </div></Sheet> : null}
      {sheet.open === 'wrong' && canSay ? <WrongSheet onClose={sheet.close} send={wrong} /> : null}
      {sheet.open === 'cancel' && canCancel ? <Sheet title="Cancel order?" onClose={sheet.close} col foot={<><Btn kind="danger" busy={busy === 'cancel'} onClick={() => { void step('cancel', 'Cancelled'); }}>{said('cancel', 'Cancel order')}</Btn><Btn kind="second" onClick={sheet.close}>Keep it</Btn></>}><div className="rp-card rp-drive"><Tile look={MECHANIC} /><span className="mid"><b className="rp-name">{shop.name}</b><span className="rp-sub">{clock(o.comeAt)}</span></span></div></Sheet> : null}
      {sheet.open === 'back' && there ? <Sheet title="Do you have your car back?" onClose={sheet.close} col foot={<><Btn busy={busy === 'have-car'} onClick={() => { void step('have-car', 'Order finished'); }}>{said('have-car', 'I have my car back')}</Btn><Btn kind="second" onClick={sheet.close}>Not yet</Btn></>}><p>{o.state === 'ready' ? 'This finishes the order.' : `This ends the order. ${shop.name} isn't finished yet.`}</p></Sheet> : null}
      {sheet.open === 'time' && canMove ? <WhenSheet title="Change the time" ahead={60} place={place} timeZone={o.timeZone} at={o.comeAt} busy={busy === 'time'} button={(words) => `Ask for ${mid(words)}`} onClose={sheet.close} onPick={(at) => { if (Date.parse(at) === Date.parse(o.comeAt)) { sheet.close(); return; } void step('time', 'Asked. Your old time stands until they answer', { at }); }} /> : null}
      {sheet.open === 'photos' && o.photos?.length ? <PhotoPages title={areaOf(o.problem?.area || 'other').label} urls={o.photos.map((p) => p.big)} onClose={sheet.close} /> : null}
      {sheet.open === 'past' ? <Sheet title="What happened" onClose={sheet.close}><ol className="rp-past">{past.map((e, n) => <li key={n}><b>{e.words}</b><span className="rp-sub">{e.at}</span></li>)}</ol></Sheet> : null}
    </>
  );
}

const OrderCard = ({ o, now, onClick }: { o: Order; now: number; onClick: () => void }) => { const chip = chipOf(o, now), stops = stopsDone(o); return (
  <button type="button" className={`rp-card rp-holdrow ${chip.kind === 'wait' ? 'wait' : 'good'}`} data-live-row="order" data-live-name={o.state} onClick={onClick}><Tile look={pictureOf(o)} size="s56" /><span className="mid"><span className="rp-name">{o.what}</span><span className="rp-sub">{o.shop.name}</span><span className={`rp-chip ${chip.kind}`}>{chip.text}</span>{stops == null ? null : <Stops done={stops} small />}</span><Icon name="chevron_right" /></button>); };
/** Everything they asked a shop for, mechanics and parts stores together: open ones first. */
export function OrdersAndHoldsScreen() {
  const navigate = useNavigate(); const { cutOff, flagOn } = useAuth(); const { pack } = useRoad(); const mine = useMine<{ rows: Order[]; more: boolean }>('/orders', 'orders'); const now = useFresh(mine.data?.rows, mine.again); const holds = useHolds(); const [older, setOlder] = useState<{ rows: Order[]; more: boolean } | null>(null); const [busy, setBusy] = useState(false); const [shown, setShown] = useState(20);
  const first = mine.data?.rows, orders = first && [...first, ...(older?.rows || []).filter((o) => !first.some((x) => x.id === o.id))], left = Boolean(older ? older.more : mine.data?.more);
  const openOrders = orders?.filter((o) => o.open) || [], ended = orders?.filter((o) => !o.open) || []; const openHolds = holds.rows?.filter((h) => isOpen(stateNow(h, holds.now))) || [];
  // While older orders are still to come, a hold from before them waits too, so nothing is put in above what they've read.
  const from = left && ended.length ? ended[ended.length - 1].askedAt : '';
  const before = [...ended.map((o) => ({ at: o.askedAt, o })), ...(holds.rows || []).filter((h) => !openHolds.includes(h) && Date.parse(h.at) >= (Date.parse(from) || 0)).map((h) => ({ at: h.at, h }))].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const more = async () => {
    if (before.length > shown) { setShown(shown + 20); return; }
    if (cutOff || !navigator.onLine) { toast(NO_SIGNAL); return; }
    setBusy(true);
    try { const next = await plugSend<{ rows: Order[]; more: boolean }>(`/orders?before=${encodeURIComponent(ended[ended.length - 1].askedAt)}`, 'GET'); setOlder({ rows: [...(older?.rows || []), ...next.rows], more: next.more }); setShown(shown + 20); } catch (err) { toast(errText(err)); } finally { setBusy(false); }
  };
  const go = (o: Order) => navigate(`/me/orders/${o.id}`), goHold = (id: string) => navigate(`/me/holds/${id}`);
  const ready = Boolean((orders || mine.failed) && (holds.rows || holds.failed)), any = openOrders.length + openHolds.length + before.length > 0, both = mine.failed && holds.failed;
  const again = mine.failed ? mine.again : holds.again;
  return (
    <Screen name="orders" title="Orders and holds" back="/me" ready={ready || mine.out} right={<NoSignal saved={mine.saved ?? holds.saved} />}>
      {mine.out ? <NeedsAccount at="/me/orders" title="Sign in to see your orders and holds" icon="receipt_long" /> : both ? <Failed title="Couldn't load your orders and holds" again={() => { mine.again(); holds.again(); }} /> : !ready ? <Waiting rows={4} tall={96} label="Loading your orders and holds" />
        : <>
          {mine.failed || holds.failed ? <Failed title={mine.failed ? "Couldn't load your orders" : "Couldn't load your holds"} again={again} /> : null}
          {openOrders.length + openHolds.length ? <section aria-label="Open" className="rp-stack">{openOrders.map((o) => <OrderCard key={o.id} o={o} now={now} onClick={() => go(o)} />)}{openHolds.map((h) => <HoldCard key={h.id} h={h} now={holds.now} old={holds.old} onClick={() => goHold(h.id)} />)}</section> : null}
          {before.length ? <section aria-label="Before"><h2 className="rp-group">Before</h2><div className="rp-card rp-list" style={{ padding: '4px 16px' }}>{before.slice(0, shown).map((x) => { if ('h' in x) return <HoldCard key={x.h.id} h={x.h} now={holds.now} old={holds.old} onClick={() => goHold(x.h.id)} />; const { o } = x, chip = chipOf(o, now); return <button key={o.id} type="button" className="rp-row" data-live-row="order" data-live-name={o.state} onClick={() => go(o)}><Tile look={pictureOf(o)} size="s56" /><span className="mid"><span className="rp-name">{o.what}</span><span className="rp-sub">{o.shop.name}, {dayMonth(o.askedAt)}</span><span className={`rp-chip ${chip.kind}`}>{chip.text}</span></span>{o.bill == null ? null : <b className="rp-fare">{amount(o.bill, inIts(o, pack))}</b>}<Icon name="chevron_right" /></button>; })}</div></section> : null}
          {before.length > shown || left ? <div style={{ marginTop: 12 }}><Btn kind="second wide" busy={busy} onClick={() => { void more(); }}>{busy ? 'Loading…' : 'Show more'}</Btn></div> : null}
          {any || mine.failed || holds.failed ? null : <Say look={{ icon: 'receipt', tint: 'blue' }} title="Nothing asked for yet">{flagOn('plug.mechanics') ? <Btn icon="build" onClick={() => navigate('/mechanics')}>Book a service</Btn> : null}{flagOn('plug.parts') ? <Btn kind={flagOn('plug.mechanics') ? 'second' : ''} icon="search" onClick={() => navigate('/parts/find')}>Find a part</Btn> : null}</Say>}
        </>}
    </Screen>
  );
}

export function OpenOrderCard() {
  const navigate = useNavigate(); const { signedIn, cutOff } = useAuth(); const mine = useMine<{ rows: Order[] }>(signedIn || cutOff ? '/orders' : null, 'orders'); const now = useFresh(mine.data?.rows, mine.again); /* Home must stand whatever comes back. */ const open = (mine.data?.rows ?? []).filter((o) => o.open);
  if (!open.length) return null;
  const o = open.find(waitsOnThem) || open[0];
  return <OrderCard o={o} now={now} onClick={() => navigate(open.length > 1 && !waitsOnThem(o) ? '/me/orders' : `/me/orders/${o.id}`)} />;
}
const waitsOnThem = (o: Order) => o.pricesOpen || o.offer?.by === 'shop' || o.state === 'ready';
