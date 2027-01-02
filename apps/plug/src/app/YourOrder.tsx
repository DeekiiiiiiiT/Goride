import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { plugSend } from '../api';
import { COPY } from '../mineCopy';
import { TOO_FAST, useAsk } from '../live/stock';
import { askFirst, errText, NO_SIGNAL } from './account';
import { carLine, carName, type Car } from './carBook';
import { farLabel, metresTo } from './country';
import { chosenHere } from './GarageServices';
import { lookOf, type Tint } from './kinds';
import { amount, areaOf, clockAt, dayAt, dayWord, flipJob, flipProblem, getPick, partsWords, pickIsFor, priceOf, problemOf, sentPick, serviceLook, setPick, SIZES, sizeName, sizeOf, sumLine, usePick, whenLine, type Garage, type OtherCar, type Size } from './jobs';
import { changed } from './mine';
import { sendPhotos } from './jobPhotos';
import { Btn, Failed, Field, Icon, Round, Say, Screen, Sheet, Tick, Tile, useSheet, Waiting } from './parts';
import { keep, read, usePackOf, useRoad } from './store';
import { useVehicle } from './Vehicle';

/** Putting an order together and sending it. Plan: docs/plans/plug-mechanics.md §9.1, M5 to M7. */
const MECHANIC = lookOf('mechanic_garage'), CAR = { icon: 'automobile', tint: 'red' } as const, CLOCK = { icon: 'mantelpiece-clock', tint: 'violet' } as const;
const PHONE = `${COPY}ask-phone`;
/** Their saved car, once it has a make and a model. */
function useOwnCar(): { car: Car | null; looking: boolean } {
  const got = useVehicle(); const v = got.data?.vehicle;
  return { car: v?.make && v.model ? v : null, looking: !got.data && !got.out && !got.failed };
}
const otherLine = (c: OtherCar) => [c.year, c.make, c.model].filter(Boolean).join(' ');

/** One stop on the line down the side. */
export const Stop = ({ look, name, sub, onChange, what }: { look: { icon: string; tint: Tint }; name: string; sub?: ReactNode; onChange?: () => void; what?: string }) => <li><Tile look={look} /><span className="mid"><b className="rp-name">{name}</b>{sub ? <span className="rp-sub">{sub}</span> : null}</span>{onChange ? <Btn kind="second small" label={`Change ${what}`} onClick={onChange}>Change</Btn> : null}</li>;

type Refused = Error & { status?: number; body?: { code?: string; id?: string; next?: string | null; prices?: Record<string, number | null>; fee?: number | null; services?: string[]; fieldErrors?: Record<string, string> } };
type Bad = { text: string; field?: string; go?: [string, string] };

export function OrderScreen() {
  const [params] = useSearchParams(); const place = params.get('shop') || ''; const navigate = useNavigate(); const { signedIn, cutOff, displayName, session } = useAuth(); const { fix } = useRoad(); const pick = usePick(); const own = useOwnCar(); const sheet = useSheet<'car' | 'when'>();
  const ask = useAsk<{ garage?: Garage }>(place ? `/shops/${encodeURIComponent(place)}/services` : null); const garage = ask.data?.garage; const pack = usePackOf(garage?.country);
  // The prices the server says they are, when they changed while this was open.
  const [now, setNow] = useState<{ size: Size; prices: Record<string, number | null>; fee: number | null } | null>(null); const [bad, setBad] = useState<Bad | null>(null); const [busy, setBusy] = useState(false); const [sent] = useState(() => new Map<string, string>());
  const me = session?.user?.id; useEffect(() => { if (me) pickIsFor(me); }, [me]);
  const back = `/places/${encodeURIComponent(place)}?tab=services`;
  const bar = { name: 'order', title: 'Your order', back };
  if (!place || ask.status === 404 || (ask.data && !garage)) return <Screen {...bar} back="/mechanics"><Say look={MECHANIC} title="This shop isn't taking orders now"><Btn onClick={() => navigate('/mechanics/shops', { replace: true })}>Other shops</Btn></Say></Screen>;
  if (ask.error) return <Screen {...bar}><Failed title={ask.status === 429 ? TOO_FAST : "Couldn't load the shop"} again={ask.again} /></Screen>;
  if (!garage || own.looking) return <Screen {...bar} ready={false}><Waiting rows={3} tall={150} label="Loading your order" /></Screen>;

  const other = pick.car; const car = other ? null : own.car; const size: Size = pick.size || sizeOf(car?.body) || 'car';
  const here = chosenHere(garage, pick.services, size); const priced = (service: string, was: number | null) => (now?.size === size && service in now.prices ? now.prices[service] : was);
  const jobs = here.jobs.map((o) => ({ o, price: priced(o.service, priceOf(o, size)) })); const left = garage.services.filter((o) => pick.services.includes(o.service) && !jobs.some((j) => j.o.service === o.service));
  const problem = garage.problems ? problemOf(pick.problem) : null; const fee = problem ? (now?.size === size ? now.fee : garage.fee) : null;
  const known = [...jobs.filter((j) => j.price != null).map((j) => j.price!), ...(fee ? [fee] : [])]; const looks = Boolean(problem) || jobs.some((j) => j.price == null);
  const sum = sumLine(known.length ? known.reduce((n, v) => n + v, 0) : null, looks, pack);
  /* One kept from yesterday can be over. */ const time = (pick.shop === place && pick.time && garage.first && Date.parse(pick.time) >= Date.parse(garage.first) ? pick.time : null) || garage.first; const name = pick.name ?? displayName ?? ''; const phone = pick.phone ?? read<string>(PHONE) ?? '';
  const put = (next: Parameters<typeof setPick>[0]) => { setPick(next); setBad(null); };
  if (!jobs.length && !problem) return <Screen {...bar}><Say look={MECHANIC} title="Nothing picked yet"><Btn onClick={() => navigate(back, { replace: true })}>See what they do</Btn></Say></Screen>;

  const send = async () => {
    const who = name.replace(/\s+/g, ' ').trim(), ring = phone.trim();
    if (!car && !other) { sheet.show('car'); return; }
    if (!time) { setBad({ text: 'They have no free time. Call them.' }); return; }
    if (who.length < 2) { setBad({ field: 'name', text: 'Type your name' }); return; }
    if (ring.replace(/\D/g, '').length < 7) { setBad({ field: 'phone', text: pack ? `Type a number like ${pack.phone.example}` : 'Type your phone number' }); return; }
    if (!signedIn && !cutOff) { setPick({ name: who, phone: ring }); askFirst({ title: `Sign in to send this to ${garage.name}`, icon: 'build', at: `/mechanics/order?shop=${encodeURIComponent(place)}` }, true); navigate('/signin'); return; }
    if (cutOff || !navigator.onLine) { setBad({ text: cutOff === 'server' ? "That didn't work. Try again" : NO_SIGNAL }); return; }
    setBusy(true); setBad(null); let photos: string[] = [];
    // Photos go first. The order is what needs an answer, so a photo this phone lost doesn't stop it.
    if (problem?.photos.length) try { const up = await sendPhotos(problem.photos); setPick({ problem: { ...getPick().problem!, photos: up.photos } }); photos = up.photos.map((p) => p.sent!); } catch (err) { setBusy(false); setBad({ text: (err as Refused).status ? errText(err) : navigator.onLine ? "Your photos didn't go. Try again" : NO_SIGNAL }); return; }
    const body = { place, size, services: jobs.map((j) => ({ service: j.o.service, price: j.price })), car: other ? { make: other.make, model: other.model, year: other.year ? Number(other.year) : null, plate: other.plate || null } : { vehicleId: car!.id }, at: time, name: who, phone: ring, problem: problem && { area: problem.area, words: problem.words, canDrive: problem.canDrive, photos }, fee: problem ? fee : null };
    // The same order sent again after a lost answer has the same key, so there's never a second one.
    const print = JSON.stringify(body); if (!sent.has(print)) sent.set(print, crypto.randomUUID());
    try {
      const { id } = await plugSend<{ id: string }>('/orders', 'POST', body, true, sent.get(print));
      setPick({ name: who, phone: ring, car: other, size }); sentPick(id); keep(PHONE, ring); changed(); navigate(`/me/orders/${id}`, { replace: true });
    } catch (err) {
      const e = err as Refused, b = e.body || {}; setBusy(false);
      if (e.status && e.status < 500) sent.delete(print);
      const field = b.fieldErrors?.name ? 'name' : b.fieldErrors?.phone ? 'phone' : undefined;
      if (b.code === 'price_changed') { setNow({ size, prices: b.prices || {}, fee: b.fee ?? null }); setBad({ text: 'The price just changed. Look at it again.' }); }
      else if (b.code === 'service_gone') { setPick({ services: getPick().services.filter((s) => !(b.services || []).includes(s)) }); ask.again(); setBad({ text: `They don't do ${(b.services || []).map((s) => garage.services.find((o) => o.service === s)?.name || 'that').join(' or ')} now.` }); }
      else if (b.code === 'time_gone') { setPick({ shop: place, time: b.next || null }); ask.again(); setBad({ text: b.next ? `That time was just taken. The next one is ${whenLine(b.next, garage.timeZone)}.` : 'That time was just taken, and nothing else is free. Call them.' }); }
      else if (b.code === 'already_open' && b.id) setBad({ text: 'You already have an order here for this car.', go: ['See it', `/me/orders/${b.id}`] });
      // Kept too long before sending: they go again as new ones.
      else if (b.code === 'photo_gone') { const p = getPick().problem; if (p) setPick({ problem: { ...p, photos: p.photos.map(({ id, thumb }) => ({ id, thumb, key: crypto.randomUUID() })) } }); setBad({ text: 'Your photos have to go again. Send it once more.' }); }
      else if (b.code === 'too_many_open') setBad({ text: e.message, go: ['Orders and holds', '/me/orders'] });
      else if (b.code === 'car_gone') { sheet.show('car'); setBad({ text: 'Pick the car again.' }); }
      else if (b.code === 'not_taking' || b.code === 'shop_busy') setBad({ text: e.message, go: ['Other shops', '/mechanics/shops'] });
      else if (field) setBad({ field, text: b.fieldErrors![field] });
      else setBad({ text: errText(err) });
    }
  };
  const says = (field?: string) => (bad && bad.field === field ? <p role="alert" className="rp-error"><Icon name="error" />{bad.text}</p> : null);
  const far = fix ? farLabel(metresTo(fix, garage), pack?.distanceUnit) : garage.address || garage.parish;
  const answer = garage.answerBy ? `They answer by ${dayAt(garage.answerBy, garage.timeZone) === dayAt(Date.now(), garage.timeZone) ? clockAt(garage.answerBy, garage.timeZone) : whenLine(garage.answerBy, garage.timeZone)}` : '';
  return (
    <>
      <Screen {...bar} foot={bad?.go ? <Btn onClick={() => navigate(bad.go![1])}>{bad.go[0]}</Btn> : <Btn busy={busy} onClick={() => { void send(); }}>{busy ? 'Sending…' : 'Send order'}</Btn>}>
        {says()}
        <ol className="rp-card rp-way" aria-label="Where, which car and when">
          <Stop look={MECHANIC} name={garage.name} sub={far} />
          <Stop look={SIZES.find((s) => s.id === size)!.look.icon === 'automobile' ? CAR : SIZES.find((s) => s.id === size)!.look} name={other ? otherLine(other) : car ? carName(car) : 'Which car?'} sub={other || (car && carName(car) === carLine(car)) || !car ? sizeName(size) : carLine(car)} onChange={() => sheet.show('car')} what="the car" />
          <Stop look={CLOCK} name={time ? whenLine(time, garage.timeZone) : 'No free time'} sub={answer} onChange={time ? () => sheet.show('when') : undefined} what="the time" />
        </ol>
        <section className="rp-card rp-ticket" aria-label="What you need">
          <ul>
            {problem ? <li data-live-row="job" data-live-name="problem"><Tile look={areaOf(problem.area).look} /><span className="mid"><b className="rp-name">{areaOf(problem.area).label}</b><span className="rp-sub">{problem.words}</span>{problem.photos.length ? <span className="rp-thumbs">{problem.photos.map((p) => <img key={p.id} src={p.thumb} alt="" />)}</span> : null}<Btn kind="second small" label="Change what's wrong" onClick={() => navigate(`/mechanics/problem?shop=${encodeURIComponent(place)}`)}>Change</Btn></span><b>{fee ? amount(fee, pack) : 'Free check'}</b><Round icon="close" kind="soft" label="Take off the problem" onClick={() => { flipProblem(); setBad(null); }} /></li> : null}
            {jobs.map(({ o, price }) => <li key={o.service} data-live-row="job" data-live-name={o.service}><Tile look={serviceLook(o.service)} /><span className="mid"><b className="rp-name">{o.name}</b>{price == null ? null : <span className="rp-sub">{partsWords(o)}</span>}</span><b className={price == null ? 'words' : ''}>{price == null ? 'After a look' : amount(price, pack)}</b><Round icon="close" kind="soft" label={`Take off ${o.name}`} onClick={() => { flipJob(o.service); setBad(null); }} /></li>)}
          </ul>
          {left.length ? <p className="rp-sub">{`Not for this size: ${left.map((o) => o.name).join(', ')}`}</p> : null}
          <div className="cut" aria-hidden="true" />
          <div className="total"><span>Total<span className="rp-chip"><Icon name="payments" />Pay at the shop</span></span><span><b className={known.length ? '' : 'words'}>{sum.big}</b>{sum.small ? <small>{sum.small}</small> : null}</span></div>
        </section>
        <div className="rp-grid2 rp-you"><div><Field label="Name" value={name} onChange={(v) => put({ name: v })} auto="name" max={60} bad={bad?.field === 'name'} />{says('name')}</div><div><Field label="Phone" type="tel" value={phone} onChange={(v) => put({ phone: v })} auto="tel" max={30} placeholder={pack?.phone.example} bad={bad?.field === 'phone'} />{says('phone')}</div></div>
      </Screen>
      {sheet.open === 'car' ? <CarSheet own={own.car} size={size} onClose={sheet.close} /> : null}
      {sheet.open === 'when' && time ? <WhenSheet place={place} timeZone={garage.timeZone} at={time} onClose={sheet.close} onPick={(at) => { put({ shop: place, time: at }); sheet.close(); }} /> : null}
    </>
  );
}

/** M6. Their own car, or any other: only the words go to the shop. */
export function CarSheet({ own, size, onClose }: { own: Car | null; size: Size; onClose: () => void }) {
  const was = getPick(); const [mine, setMine] = useState(Boolean(own) && !was.car); const [car, setCar] = useState<OtherCar>(was.car || { make: '', model: '', year: '', plate: '' }); const [big, setBig] = useState<Size | null>(was.car ? was.size : mine ? size : null); const [bad, setBad] = useState<{ field: string; text: string } | null>(null);
  const said = own ? sizeOf(own.body) : null; const put = (next: Partial<OtherCar>) => { setCar({ ...car, ...next }); setBad(null); };
  const use = () => {
    if (mine) { setPick({ car: null, size: said ? null : big }); onClose(); return; }
    const c = { make: car.make.trim(), model: car.model.trim(), year: car.year.trim(), plate: car.plate.trim().toUpperCase() };
    if (!c.make) { setBad({ field: 'make', text: 'Type the make' }); return; } if (!c.model) { setBad({ field: 'model', text: 'Type the model' }); return; }
    if (c.year && !(/^\d{4}$/.test(c.year) && Number(c.year) >= 1950 && Number(c.year) <= new Date().getFullYear() + 2)) { setBad({ field: 'year', text: 'Check the year' }); return; }
    if (c.plate && !/^[A-Z0-9 -]+$/.test(c.plate)) { setBad({ field: 'plate', text: 'Check the plate' }); return; }
    if (!big) { setBad({ field: 'size', text: 'Say how big it is' }); return; }
    setPick({ car: c, size: big }); onClose();
  };
  const sizes = <><h3 className="small">Size</h3><div className="rp-grid3" role="group" aria-label="How big is it?">{SIZES.map((s) => <button key={s.id} type="button" aria-pressed={big === s.id} className="rp-pick" onClick={() => { setBig(s.id); setBad(null); }}><Tile look={s.look} size="s56" />{s.label}{big === s.id ? <Tick /> : null}</button>)}</div>{bad?.field === 'size' ? <p role="alert" className="rp-error"><Icon name="error" />{bad.text}</p> : null}</>;
  return (
    <Sheet title="Which car?" onClose={onClose} foot={<Btn onClick={use}>Use this car</Btn>}>
      {own ? <div role="radiogroup" aria-label="Which car?" className="rp-stack">
        <button type="button" role="radio" aria-checked={mine} className="rp-card rp-choice" onClick={() => { setMine(true); setBig(said || size); setBad(null); }}><Tile look={CAR} /><span className="mid"><b className="rp-name">{carName(own)}</b>{carName(own) === carLine(own) ? null : <span className="rp-sub">{carLine(own)}</span>}</span><i aria-hidden="true" /></button>
        <button type="button" role="radio" aria-checked={!mine} className="rp-card rp-choice" onClick={() => { setMine(false); setBig(was.car ? was.size : null); setBad(null); }}><Tile look={{ icon: 'automobile', tint: 'blue' }} /><span className="mid"><b className="rp-name">Another car</b></span><i aria-hidden="true" /></button>
      </div> : null}
      {mine ? (said ? null : sizes) : <div style={{ marginTop: own ? 16 : 0 }}>
        <div className="rp-grid2"><Field label="Make" value={car.make} onChange={(v) => put({ make: v })} max={60} placeholder="Toyota" bad={bad?.field === 'make'} /><Field label="Model" value={car.model} onChange={(v) => put({ model: v })} max={60} placeholder="Axio" bad={bad?.field === 'model'} /></div>
        <div className="rp-grid2" style={{ marginTop: 12 }}><Field label="Year" hint="optional" type="tel" value={car.year} onChange={(v) => put({ year: v.replace(/\D/g, '') })} max={4} bad={bad?.field === 'year'} /><Field label="Plate" hint="optional" value={car.plate} onChange={(v) => put({ plate: v })} max={12} bad={bad?.field === 'plate'} /></div>
        {bad && bad.field !== 'size' ? <p role="alert" className="rp-error"><Icon name="error" />{bad.text}</p> : null}
        {sizes}
      </div>}
    </Sheet>
  );
}

type Times = { timeZone: string; answerBy: string; days: { day: string; open: boolean; free: boolean }[]; day: string; times: { at: string; free: boolean }[] };
/** M7. The shop's days and hours, by its own clock. */
export function WhenSheet({ place, timeZone, at, onPick, onClose, busy, title = 'When?', button, ahead = 0 }: { /** Minutes from now a time must be. */ ahead?: number; place: string; timeZone: string; at: string; onPick: (at: string) => void; onClose: () => void; busy?: boolean; title?: string; button?: (words: string) => string }) {
  const [day, setDay] = useState(dayAt(at, timeZone)); const [time, setTime] = useState<string | null>(at); const ask = useAsk<Times>(`/shops/${encodeURIComponent(place)}/times?day=${day}`); const seen = useRef<Times | null>(null); if (ask.data) seen.current = ask.data; const days = seen.current?.days; const all = ask.data?.day === day ? ask.data : null; const now = all && ahead ? { ...all, times: all.times.filter((t) => Date.parse(t.at) >= Date.now() + ahead * 60_000) } : all;
  // The first free one is picked when they change the day.
  const first = now?.times.find((t) => t.free)?.at || null; const mine = now?.times.find((t) => time && Date.parse(t.at) === Date.parse(time) && (t.free || Date.parse(t.at) === Date.parse(at)))?.at || first; const on = useRef<HTMLButtonElement>(null);
  useEffect(() => { on.current?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [Boolean(days)]); // eslint-disable-line react-hooks/exhaustive-deps -- only when the days first come
  const words = mine ? whenLine(mine, timeZone) : '';
  return (
    <Sheet title={title} onClose={onClose} foot={ask.error ? undefined : <Btn busy={busy || !mine} onClick={() => { if (mine) onPick(mine); }}>{!mine ? (now ? 'Pick another day' : 'Loading…') : button ? button(words) : words}</Btn>}>
      {days ? <div className="rp-days" role="group" aria-label="Day">{days.map((d) => { const [name, date] = dayWord(d.day, timeZone).split(' '); return <button key={d.day} ref={d.day === day ? on : undefined} type="button" aria-pressed={d.day === day} disabled={!d.free && d.day !== day} aria-label={`${dayWord(d.day, timeZone)}${d.open ? (d.free ? '' : ', full') : ', closed'}`} onClick={() => { setDay(d.day); setTime(null); }}><small>{name}</small><b>{date || Number(d.day.slice(8))}</b></button>; })}</div> : null}
      {ask.error ? <Failed title={ask.status === 404 ? "This shop isn't taking orders now" : ask.status === 429 ? TOO_FAST : "Couldn't load their times"} again={ask.again} /> : !now ? <Waiting rows={3} tall={52} label="Loading times" />
        : now.times.length ? <div className="rp-hours" role="group" aria-label="Time">{now.times.map((t) => <button key={t.at} type="button" aria-pressed={t.at === mine} disabled={!t.free && t.at !== mine} onClick={() => setTime(t.at)}>{clockAt(t.at, timeZone)}{t.free || t.at === mine ? null : <small>Full</small>}</button>)}</div>
          : <p className="rp-sub" style={{ padding: '12px 0' }}>{all?.times.length ? 'No times left that day' : 'Closed that day'}</p>}
    </Sheet>
  );
}
