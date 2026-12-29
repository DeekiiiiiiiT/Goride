import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { plugSend } from '../api';
import { COPY } from '../mineCopy';
import { countShop } from '../live/count';
import { fromWords, isOpen, minutesLeft, REASON, SHORT, stateNow, TITLE, untilWords, type Asks, type Hold } from '../live/holds';
import type { Shop, StockRow } from '../live/stock';
import { askFirst, errText, NO_SIGNAL } from './account';
import { farLabel, metresTo, money, openLine, telLink, whatsappLink, type Pack } from './country';
import { lookOf } from './kinds';
import { dayMonth, NeedsAccount } from './Me';
import { changed, useMine } from './mine';
import { PartPic } from './PartRow';
import { PhoneAlerts } from './PhoneAlerts';
import { Btn, Failed, Field, Icon, LinkBtn, Pill, Round, Say, Screen, Sheet, Tile, toast, useSheet, Waiting } from './parts';
import { directions } from './Place';
import { keep, read, usePackOf, useRoad } from './store';
import { agoLabel } from './spots';

/** Ask a shop to hold a part (docs/plans/plug-store-stock.md §16.6, K1 to K3). */

/** What's typed in the sheet, kept in this tab while they sign in. */
type Draft = { place: string; row: StockRow; qty: number; day: 'today' | 'tomorrow'; name: string | null; phone: string; /** They went to sign in: the sheet opens again by itself. */ back?: boolean };
const DRAFT = 'plug-ask-draft'; const PHONE = `${COPY}ask-phone`;
export function askDraft(place: string): Draft | null { try { const d = JSON.parse(sessionStorage.getItem(DRAFT) || 'null') as Draft | null; return d?.place === place ? d : null; } catch { return null; } }
export function keepDraft(d: Draft | null) { try { if (d) sessionStorage.setItem(DRAFT, JSON.stringify(d)); else sessionStorage.removeItem(DRAFT); } catch { /* typed again if they sign in */ } }
export const newDraft = (place: string, row: StockRow): Draft => ({ place, row, qty: 1, day: 'today', name: null, phone: read<string>(PHONE) || '' });

type Refused = Error & { status?: number; body?: { code?: string; price?: number | null; id?: string; from?: string | null; fieldErrors?: Record<string, string> } };
type Bad = { text: string; field?: string; /** A button that helps. */ go?: [string, string]; /** Asking again can't work. */ over?: boolean };

export function AskSheet({ shop, asks, pack, onClose, onStale }: { shop: Shop; asks: Asks; pack: Pack | null; onClose: () => void; /** Something about the shop or the part changed: it's asked for again. */ onStale: () => void }) {
  const navigate = useNavigate(); const { signedIn, cutOff, displayName } = useAuth(); const [d, setD] = useState(() => askDraft(shop.place)); const [bad, setBad] = useState<Bad | null>(null); const [busy, setBusy] = useState(false);
  // The same ask sent again after a lost answer has the same key, so it's never asked twice.
  const [sent] = useState(() => new Map<string, string>());
  useEffect(() => {
    if (d?.back) { const { back: _done, ...rest } = d; setD(rest); keepDraft(rest); }
    // Closed without asking: nothing they typed stays, unless they're on the way to sign in.
    return () => { if (!askDraft(shop.place)?.back) keepDraft(null); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return null;
  const { row } = d; const name = d.name ?? displayName ?? ''; const day = asks.tomorrow ? d.day : 'today';
  const put = (next: Partial<Draft>) => { const n = { ...d, ...next }; setD(n); keepDraft(n); setBad(null); };
  const ask = async () => {
    const who = name.replace(/\s+/g, ' ').trim(); const phone = d.phone.trim();
    if (who.length < 2) { setBad({ field: 'name', text: 'Type your name' }); return; }
    if (phone.replace(/\D/g, '').length < 7) { setBad({ field: 'phone', text: pack ? `Type a number like ${pack.phone.example}` : 'Type your phone number' }); return; }
    if (!signedIn && !cutOff) { keepDraft({ ...d, name: who, back: true }); askFirst({ title: `Sign in to ask ${shop.name}`, icon: 'storefront', at: `/places/${encodeURIComponent(shop.place)}` }, true); navigate('/signin'); return; }
    if (cutOff || !navigator.onLine) { setBad({ text: cutOff === 'server' ? "That didn't work. Try again" : NO_SIGNAL }); return; }
    setBusy(true); setBad(null);
    const body = { place: shop.place, item: row.id, qty: d.qty, price: row.price, name: who, phone, day }; const print = JSON.stringify(body); if (!sent.has(print)) sent.set(print, crypto.randomUUID());
    try {
      const { id } = await plugSend<{ id: string }>('/holds', 'POST', body, true, sent.get(print));
      keep(PHONE, phone); keepDraft(null); changed(); navigate(`/me/holds/${id}`, { replace: true });
    } catch (err) {
      const e = err as Refused; const b = e.body || {}; setBusy(false);
      // The server answered, so the next try is a new ask.
      if (e.status && e.status < 500) sent.delete(print);
      const field = b.fieldErrors?.name ? 'name' : b.fieldErrors?.phone ? 'phone' : undefined;
      if (b.code === 'price_changed') { const price = b.price ?? null; const n = { ...d, row: { ...row, price } }; setD(n); keepDraft(n); setBad({ text: price == null ? 'The shop took its price off. You can still ask.' : `The price just changed to ${money(price, pack)}.` }); onStale(); }
      else if (b.code === 'already_asked' && b.id) setBad({ text: 'You already asked for this one.', go: ['See it', `/me/holds/${b.id}`], over: true });
      else if (b.code === 'too_many_open') setBad({ text: e.message, go: ['My holds', '/me/holds'], over: true });
      else if (b.code === 'not_now' && b.from) { setBad({ text: `They can answer from ${fromWords(b.from, pack?.timeZone || 'UTC', Date.now())}.`, over: true }); onStale(); }
      else if (b.code === 'closed_tomorrow') { put({ day: 'today' }); setBad({ text: 'The shop is closed tomorrow.' }); onStale(); }
      else if (field) setBad({ field, text: b.fieldErrors![field] });
      else { const over = ['gone', 'not_asking', 'not_now', 'shop_busy', 'too_many_today', 'off'].includes(b.code || ''); setBad({ text: over ? e.message : errText(err), over }); if (over) onStale(); }
    }
  };
  const problem = (field?: string) => (bad && bad.field === field ? <p role="alert" className="rp-error"><Icon name="error" />{bad.text}</p> : null);
  return (
    <Sheet title="Ask to hold" onClose={onClose} foot={bad?.go ? <Btn onClick={() => { keepDraft(null); navigate(bad.go![1], { replace: true }); }}>{bad.go[0]}</Btn> : bad?.over ? <Btn onClick={onClose}>OK</Btn> : <Btn icon="hourglass_top" busy={busy} onClick={() => { void ask(); }}>{busy ? 'Asking…' : 'Ask'}</Btn>}>
      {problem()}
      <article className="rp-card rp-holdcard" aria-label={row.name}>
        <div className="rp-drive"><span className="rp-pic s56" aria-hidden="true"><PartPic photo={row.photo} name={row.name} /></span><span className="mid"><span className="rp-name">{row.name}</span>{row.brand ? <span className="rp-sub">{row.brand}</span> : null}</span></div>
        <div className="cut" aria-hidden="true" />
        <div className="rp-drive"><Tile look={lookOf('parts_store')} size="s28" /><span className="mid rp-sub">{shop.name}</span><span className="sum"><b>{row.price == null ? 'Ask for the price' : money(row.price * d.qty, pack)}</b>{row.price != null && d.qty > 1 ? <small>{money(row.price, pack)} each</small> : null}</span></div>
      </article>
      {bad?.over ? null : <>
        <div className="rp-many-row"><span id="ask-qty">How many</span><span role="group" aria-labelledby="ask-qty"><Round icon="remove" kind="soft" label="One less" off={d.qty <= 1} onClick={() => put({ qty: Math.max(1, d.qty - 1) })} /><b aria-live="polite">{d.qty}</b><Round icon="add" kind="soft" label="One more" off={d.qty >= 10} onClick={() => put({ qty: Math.min(10, d.qty + 1) })} /></span></div>
        <div className="rp-when" role="group" aria-label="When you'll come"><Pill on={day === 'today'} onClick={() => put({ day: 'today' })}>Today</Pill>{asks.tomorrow ? <Pill on={day === 'tomorrow'} onClick={() => put({ day: 'tomorrow' })}>Tomorrow</Pill> : null}</div>
        <Field label="Name" value={name} onChange={(v) => put({ name: v })} auto="name" max={60} bad={bad?.field === 'name'} />{problem('name')}
        <Field label="Phone" type="tel" value={d.phone} onChange={(v) => put({ phone: v })} auto="tel" max={30} placeholder={pack?.phone.example} bad={bad?.field === 'phone'} />{problem('phone')}
        <p className="rp-line" style={{ padding: 0, alignItems: 'center', color: 'var(--app-muted)' }}><Icon name="visibility" /><span>The shop sees your name and number. It will tell you if it's held.</span></p>
      </>}
    </Sheet>
  );
}

/** Now, going forward by itself while the page is open. */
function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 10_000); return () => window.clearInterval(t); }, []);
  return now;
}
/** Everything they asked for. While something is open it asks again by itself, so the shop's answer just appears. */
function useHolds() {
  const mine = useMine<{ rows: Hold[] }>('/holds', 'holds'); const now = useNow(); const rows = mine.data?.rows; const { again } = mine; const old = mine.saved != null;
  const every = rows?.some((h) => h.state === 'waiting') ? 15_000 : rows?.some((h) => h.state === 'held') ? 60_000 : 0;
  const look = useCallback(() => { if (document.visibilityState === 'visible') again(); }, [again]);
  useEffect(() => { document.addEventListener('visibilitychange', look); window.addEventListener('offline', look); const t = every ? window.setInterval(look, every) : 0; return () => { document.removeEventListener('visibilitychange', look); window.removeEventListener('offline', look); window.clearInterval(t); }; }, [every, look]);
  return { ...mine, rows, now, old };
}
const NoSignal = ({ saved }: { saved: number | null }) => (saved ? <Round icon="cloud_off" label="No signal" onClick={() => toast(`No signal. Saved ${agoLabel(saved)}`)} /> : null);

/** One hold is one page: an alert opened over another hold loads afresh. */
export function HoldScreen() { const id = useParams().id || ''; return <OneHold key={id} id={id} />; }
function OneHold({ id }: { id: string }) {
  const navigate = useNavigate(); const { fix, driving } = useRoad(); const { cutOff } = useAuth(); const mine = useHolds(); const sheet = useSheet<'cancel'>(); const [busy, setBusy] = useState(false); const [key] = useState(() => crypto.randomUUID());
  const h = mine.rows?.find((x) => x.id === id); const pack = usePackOf(h?.shop.country);
  const bar = { name: 'hold', back: '/me/holds', ready: Boolean(mine.rows || mine.failed || mine.out) };
  if (!h) return <Screen {...bar} title="Your hold">{mine.out ? <NeedsAccount at={`/me/holds/${id}`} title="Sign in to see your hold" icon="receipt_long" /> : mine.failed || mine.old ? <Failed title="Couldn't load your hold" again={mine.again} /> : !mine.rows ? <Waiting rows={2} tall={180} label="Loading your hold" /> : <Say icon="search_off" title="We couldn't find that hold"><Btn kind="second" onClick={() => navigate('/me/holds', { replace: true })}>My holds</Btn></Say>}</Screen>;
  const { shop } = h; const state = stateNow(h, mine.now); const live = isOpen(state); const call = telLink(shop.phone, pack); const chat = whatsappLink(shop.whatsapp, pack); const open = openLine(shop.hours, shop.timeZone, mine.now);
  const others = state === 'no' || state === 'let_go' || state === 'shop_left' || state === 'no_answer';
  const small = state === 'waiting' ? (mine.old ? 'No signal to see their answer' : `${minutesLeft(h, mine.now)} min left to answer`) : state === 'held' ? `Until ${untilWords(h, mine.now)}` : state === 'no' && h.reason ? REASON[h.reason] : state === 'ran_out' ? 'Call to see if they still have it' : state === 'no_answer' ? 'Try calling them' : dayMonth(h.at);
  const cancel = async () => {
    if (cutOff || !navigator.onLine) { toast(NO_SIGNAL); return; }
    setBusy(true);
    try { await plugSend(`/holds/${h.id}/cancel`, 'POST', undefined, true, key); mine.set({ rows: mine.rows!.map((x) => (x.id === h.id ? { ...x, state: 'cancelled', until: null, answerBy: null } : x)) }); toast('Cancelled'); } catch (err) { toast(errText(err)); } finally { setBusy(false); sheet.close(); mine.again(); }
  };
  const elsewhere = () => navigate(h.partId ? `/parts/${h.partId}` : `/parts/find?q=${encodeURIComponent(h.part.slice(0, 80))}`);
  const callBtn = (kind: string) => (call ? <LinkBtn kind={kind} icon="call" href={call} onClick={() => countShop(shop.place, 'call')}>Call</LinkBtn> : null);
  const chatBtn = chat ? <LinkBtn kind="second" icon="chat" href={chat} onClick={() => countShop(shop.place, 'whatsapp')}>WhatsApp</LinkBtn> : null;
  const way = live ? <LinkBtn icon="directions" href={directions(shop, !driving)} onClick={() => countShop(shop.place, 'directions')}>Directions</LinkBtn> : null;
  const seeOthers = others ? <Btn kind={state === 'no_answer' && call ? 'second wide' : ''} icon="storefront" onClick={elsewhere}>Other shops that have it</Btn> : null;
  // One solid button: the way there, the call, or another shop.
  const callFirst = !live && call && (state === 'no_answer' || state === 'ran_out');
  const foot = way || (callFirst ? callBtn('') : others ? seeOthers : null);
  return (
    <>
      <Screen {...bar} title="Your hold" right={<NoSignal saved={mine.saved} />} foot={foot || undefined}>
        <article className={`rp-card rp-holdticket ${state === 'held' ? 'good' : state === 'waiting' ? 'wait' : ''}`} aria-label={h.part} data-live-row="hold" data-live-name={state}>
          <header role="status"><span className="mark"><Icon name={state === 'waiting' ? 'hourglass_top' : state === 'held' ? 'check' : SHORT[state][0]} /></span><h2>{TITLE[state]}</h2><p>{small}</p></header>
          <div className="cut" aria-hidden="true" />
          <div className="rp-drive"><span className="rp-pic s56" aria-hidden="true"><PartPic photo={h.photo} name={h.part} /></span><span className="mid"><span className="rp-name">{h.part}</span>{h.brand ? <span className="rp-sub">{h.brand}</span> : null}</span></div>
          <div className="rp-holdsum"><span><b>{h.qty}</b><small>{h.qty === 1 ? 'part' : 'parts'}</small></span><span><b>{h.price == null ? 'Ask for the price' : money(h.price * h.qty, pack)}</b>{h.price != null && h.qty > 1 ? <small>{money(h.price, pack)} each</small> : null}</span></div>
        </article>
        <button type="button" className="rp-card rp-holdshop" onClick={() => navigate(`/places/${encodeURIComponent(shop.place)}`)}>
          <Tile look={lookOf('parts_store')} /><span className="mid"><span className="rp-name">{shop.name}</span><span className="rp-sub">{[shop.address, shop.parish].filter(Boolean).join(', ')}</span>{open ? <span className="rp-sub"><span><b style={{ color: `var(--app-${open.open ? 'success' : 'danger'})` }}>{open.open ? 'Open' : 'Closed'}</b>, {open.more}</span></span> : null}</span>{fix ? <span className="far">{farLabel(metresTo(fix, shop), pack?.distanceUnit)}</span> : null}<Icon name="chevron_right" />
        </button>
        {(call && !callFirst) || chat ? <div className="rp-reach">{callFirst ? null : callBtn('second')}{chatBtn}</div> : null}
        {callFirst && others ? <div style={{ marginTop: 12 }}>{seeOthers}</div> : null}
        {state === 'waiting' ? <PhoneAlerts why="Alert me when they answer" style={{ marginTop: 12 }} /> : null}
        {live ? <div style={{ marginTop: 12 }}><Btn kind="danger wide" onClick={() => sheet.show('cancel')}>{state === 'held' ? 'Cancel the hold' : 'Cancel'}</Btn></div> : null}
      </Screen>
      {sheet.open === 'cancel' && live ? <Sheet title={state === 'held' ? 'Cancel the hold?' : 'Stop asking?'} sub={h.part} onClose={sheet.close} foot={<><Btn kind="second" onClick={sheet.close}>Keep it</Btn><Btn kind="danger" busy={busy} onClick={() => { void cancel(); }}>Cancel it</Btn></>}><p>{state === 'held' ? `${shop.name} can sell it to someone else.` : `${shop.name} won't be asked any more.`}</p></Sheet> : null}
    </>
  );
}

export function MyHoldsScreen() {
  const navigate = useNavigate(); const mine = useHolds(); const all = mine.rows?.map((h) => ({ h, state: stateNow(h, mine.now) }));
  const now = all?.filter((x) => isOpen(x.state)) || [], before = all?.filter((x) => !isOpen(x.state)) || []; const [shown, setShown] = useState(20);
  const open = (h: Hold) => navigate(`/me/holds/${h.id}`);
  return (
    <Screen name="holds" title="My holds" back="/me" ready={Boolean(all || mine.failed || mine.out)} right={<NoSignal saved={mine.saved} />}>
      {mine.out ? <NeedsAccount at="/me/holds" title="Sign in to see your holds" icon="receipt_long" /> : mine.failed ? <Failed title="Couldn't load your holds" again={mine.again} /> : !all ? <Waiting rows={4} tall={84} label="Loading your holds" />
        : !all.length ? <Say look={lookOf('parts_store')} title="Nothing asked for yet"><Btn icon="search" onClick={() => navigate('/parts/find')}>Find a part</Btn></Say> : <>
          {now.length ? <section aria-label="Open" className="rp-stack">{now.map(({ h, state }) => (
            <button key={h.id} type="button" className={`rp-card rp-holdrow ${state === 'held' ? 'good' : 'wait'}`} data-live-row="hold" data-live-name={state} onClick={() => open(h)}>
              <span className="rp-pic s56" aria-hidden="true"><PartPic photo={h.photo} name={h.part} /></span><span className="mid"><span className="rp-name">{h.qty > 1 ? `${h.qty} × ` : ''}{h.part}</span><span className="rp-sub">{h.shop.name}</span><span className={`rp-chip ${state === 'held' ? 'good' : 'wait'}`}><Icon name={state === 'held' ? 'check' : 'hourglass_top'} />{state === 'held' ? `Held until ${untilWords(h, mine.now)}` : mine.old ? 'Waiting' : `Waiting, ${minutesLeft(h, mine.now)} min left`}</span></span><Icon name="chevron_right" />
            </button>))}</section> : null}
          {before.length ? <section aria-label="Before"><h2 className="rp-group">Before</h2><div className="rp-card rp-list" style={{ padding: '4px 16px' }}>{before.slice(0, shown).map(({ h, state }) => { const [icon, words] = SHORT[state as keyof typeof SHORT]; return (
            <button key={h.id} type="button" className="rp-row" data-live-row="hold" data-live-name={state} onClick={() => open(h)}><span className="rp-pic s56" aria-hidden="true"><PartPic photo={h.photo} name={h.part} /></span><span className="mid"><span className="rp-name">{h.part}</span><span className="rp-sub">{h.shop.name}, {dayMonth(h.at)}</span><span className={`rp-chip ${state === 'picked_up' ? 'good' : ''}`}><Icon name={icon} />{words}</span></span><Icon name="chevron_right" /></button>); })}</div>
            {before.length > shown ? <div style={{ marginTop: 12 }}><Btn kind="second wide" onClick={() => setShown((n) => n + 20)}>Show more</Btn></div> : null}</section> : null}
          </>}
    </Screen>
  );
}
