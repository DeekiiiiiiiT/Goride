import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { plugSend } from '../api';
import { COPY } from '../mineCopy';
import { errText, useMechanics } from './account';
import { changed } from './mine';
import { Btn, Field, Icon, Pill, Round, Say, Sheet, Tick, Tile, toast, useSheet } from './parts';
import { bookable } from './jobs';
import { PickBtn, smaller } from './photo';
import { fromKm, kmLabel, toKm } from './settings';
import { keep, read, useRoad } from './store';
import { CarScreen, useUnit } from './Vehicle';
import { carName, dayLabel, dayOf, dueChip, every, jobLook, JOBS, ours, serviceTitle, typed, type Due, type Mine, type Service } from './carBook';
import { shownSign } from './country';

export function PlanScreen() {
  const navigate = useNavigate(); const unit = useUnit();
  return (
    <CarScreen name="service-plan" title="Service plan" at="/garage/plan" foot={() => <Btn icon="add" onClick={() => navigate('/garage/service')}>Log service</Btn>}>{(mine) => (
      !mine.plan.length ? <Say look={{ icon: 'wrench', tint: 'slate' }} title="No service plan for this car yet" />
          : <><p className="rp-sub rp-planhead"><span>{carName(mine.vehicle)}{mine.vehicle.general ? <span className="rp-chip">General plan</span> : null}</span>{mine.vehicle.odometer != null ? <span className="rp-km here">{kmLabel(mine.vehicle.odometer, unit)}</span> : null}</p>
            {([['Due now', mine.plan.filter((d) => d.state !== 'ok')], ['Later', mine.plan.filter((d) => d.state === 'ok')]] as const).map(([title, rows]) => (rows.length ? <section key={title} aria-label={title}><h2 className="rp-group">{title}</h2><ul className="rp-card rp-list rp-paid">{rows.map((d) => { const c = dueChip(d, unit); return <li key={d.code}><button type="button" className="rp-row" data-live-row="" onClick={() => navigate(`/garage/plan/${d.code}`)}><Tile look={jobLook(d.code)} /><span className="mid"><span className="rp-name">{ours(d.name)}</span><span className="rp-sub">{every(d, unit)}</span></span><span className={`rp-chip ${c.kind}`}>{c.text}</span></button></li>; })}</ul></section> : null))}</>
    )}</CarScreen>
  );
}
export function PlanItemScreen() {
  const { code = '' } = useParams(); const navigate = useNavigate(); const unit = useUnit(); const title = (mine: Mine) => mine.plan.find((d) => d.code === code); const [name, setName] = useState('');
  return (
    <CarScreen name="service-item" title={name || 'Service'} back="/garage/plan" at={`/garage/plan/${code}`} foot={(mine) => (title(mine) ? <Btn icon="check" onClick={() => navigate(`/garage/service?jobs=${code}`)}>I've done it</Btn> : undefined)}>{(mine) => {
      const d = title(mine);
      if (!d) return <Say look={jobLook(code)} title="That isn't in your plan"><Btn kind="second" onClick={() => navigate('/garage/plan', { replace: true })}>Service plan</Btn></Say>;
      return <Item d={d} mine={mine} unit={unit} named={setName} />;
    }}</CarScreen>
  );
}
function Item({ d, mine, unit, named }: { d: Due; mine: Mine; unit: 'km' | 'mi'; named: (name: string) => void }) {
  const mechanics = useMechanics(); const navigate = useNavigate(); const c = dueChip(d, unit); useEffect(() => { named(ours(d.name)); }, [d.name, named]);
  const now = mine.vehicle.odometer; const share = d.km && d.leftKm != null ? Math.max(6, Math.min(94, ((d.km - d.leftKm) / (d.leftKm < 0 ? d.km - d.leftKm : d.km)) * 100)) : null;
  return <>
    <section className="rp-card rp-drive"><Tile look={jobLook(d.code)} size="s64" /><span className="mid"><span className={`rp-chip ${c.kind}`}>{c.text}</span><b className="rp-name" style={{ marginTop: 6 }}>{every(d, unit)}</b></span></section>
    <section className="rp-card" aria-label="When it's due">{share != null ? <div className={`rp-road ${d.state}`} aria-hidden="true"><u style={{ width: `${share}%` }} /><i style={{ left: `${share}%` }} /></div> : null}
      <div className="rp-two left"><span><small>Last done</small><b>{d.lastOn ? (d.lastKm != null ? kmLabel(d.lastKm, unit) : dayLabel(d.lastOn)) : 'Not logged yet'}</b>{d.lastOn && d.lastKm != null ? <small>{dayLabel(d.lastOn)}</small> : null}</span><span><small>Due</small><b>{d.dueKm != null ? kmLabel(d.dueKm, unit) : d.dueOn ? dayLabel(d.dueOn) : '–'}</b>{d.dueKm != null && d.dueOn ? <small>or {dayLabel(d.dueOn)}</small> : null}{d.dueKm != null && now != null ? <small>Now {kmLabel(now, unit)}</small> : null}</span></div></section>
    <div className="rp-stack" style={{ marginTop: 12 }}><Btn kind="second wide" icon="search" onClick={() => navigate(`/parts?near=1&q=${encodeURIComponent(d.name)}`)}>Find the part</Btn><Btn kind="second wide" icon="build" onClick={() => navigate(mechanics.at(bookable(d.code) ? d.code : undefined))}>{mechanics.on && bookable(d.code) ? 'Book this' : 'Find a mechanic'}</Btn></div>
  </>;
}

type Draft = { key: string; jobs: string[]; name: string; on: string; odometer: string; by: 'shop' | 'me' | null; shop: string; cost: string };
const KEY = `${COPY}service`;
const empty = (): Draft => ({ key: crypto.randomUUID(), jobs: [], name: '', on: dayOf(), odometer: '', by: null, shop: '', cost: '' });
export function LogServiceScreen() {
  const [params] = useSearchParams(); const id = params.get('id');
  return <CarScreen name="log-service" title={id ? 'Fix the service' : 'Log service'} back={id ? '/garage/spending' : '/garage'} at="/garage/service">{(mine) => { const was = id ? mine.services.find((s) => s.id === id) : null; return id && !was ? <Say icon="search" title="We couldn't find that" /> : <Form key={id || 'new'} mine={mine} was={was || null} first={(params.get('jobs') || '').split(',').filter(Boolean)} />; }}</CarScreen>;
}
function Form({ mine, was, first }: { mine: Mine; was: Service | null; first: string[] }) {
  const navigate = useNavigate(); const unit = useUnit(); const { pack } = useRoad(); const sheet = useSheet<'more'>(); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [photo, setPhoto] = useState<string | null>(null); const [opening, setOpening] = useState(false); const [seen, setSeen] = useState('');
  const now = mine.vehicle.odometer;
  const [d, setD] = useState<Draft>(() => {
    if (was) return { key: '', jobs: was.jobs, name: was.name || '', on: was.done_on, odometer: was.odometer == null ? '' : String(fromKm(was.odometer, unit)), by: was.done_by, shop: was.shop || '', cost: was.cost == null ? '' : String(was.cost) };
    const kept = { ...empty(), odometer: now == null ? '' : String(fromKm(now, unit)), ...read<Draft>(KEY) };
    return first.length ? { ...kept, jobs: [...new Set([...kept.jobs, ...first.flatMap((c) => (c === 'oil' ? ['oil', 'oil_filter'] : [c]))])] } : kept;
  });
  const change = (next: Partial<Draft>) => { setD((o) => { const n = { ...o, ...next }; if (!was) keep(KEY, n); return n; }); setError(''); };
  const on = (codes: string[]) => codes.every((c) => d.jobs.includes(c)); const flip = (codes: string[]) => change({ jobs: on(codes) ? d.jobs.filter((j) => !codes.includes(j)) : [...new Set([...d.jobs, ...codes])] });
  const main = JOBS.flatMap((j) => j.codes); const extra = d.jobs.filter((j) => !main.includes(j)); const others = [...mine.plan].filter((p) => !JOBS.some((j) => j.codes.length === 1 && j.codes[0] === p.code)).sort((a, b) => a.name.localeCompare(b.name));
  const alert = useRef<HTMLParagraphElement>(null); useEffect(() => { if (error) alert.current?.scrollIntoView({ block: 'nearest' }); }, [error]);
  const save = async () => {
    const km = typed(d.odometer), cost = typed(d.cost);
    if (!d.jobs.length) { setError('Choose what was done'); return; }
    if (d.jobs.includes('other') && !d.name.trim()) { setError('Say what was done'); sheet.show('more'); return; }
    if (!d.on || d.on > dayOf()) { setError('Check the date'); return; }
    if (d.odometer.trim() && (km == null || km < 0)) { setError('Check the odometer'); return; }
    if (d.cost.trim() && (cost == null || cost < 0)) { setError('Check the cost'); return; }
    setBusy(true); setError('');
    // The same day today keeps the exact reading, so a mile never rounds it below the last one.
    const metres = km == null ? null : now != null && km === fromKm(now, unit) ? now : was?.odometer != null && km === fromKm(was.odometer, unit) ? was.odometer : toKm(km, unit);
    const body = { vehicleId: mine.vehicle.id, key: d.key || undefined, jobs: d.jobs, name: d.jobs.includes('other') ? d.name.trim() : null, doneOn: d.on, today: dayOf(), odometer: metres, doneBy: d.by, shop: d.by === 'me' ? null : d.shop.trim() || null, cost, ...(photo ? { receipt: photo } : {}) };
    try {
      const got = await plugSend<{ receipt?: boolean }>(was ? `/services/${was.id}` : '/services', was ? 'PATCH' : 'POST', body);
      if (!was) keep(KEY, null); changed(); navigate(was ? `/garage/spending?month=${d.on.slice(0, 7)}` : '/garage', { replace: true }); toast(photo && !got.receipt ? "Saved, but the receipt wasn't kept" : 'Saved');
    } catch (err) { setError(errText(err)); setBusy(false); }
  };
  const seeReceipt = async () => { setOpening(true); try { const { url } = await plugSend<{ url: string }>(`/services/${was!.id}/receipt`, 'GET'); setSeen(url); } catch (err) { toast(errText(err)); } finally { setOpening(false); } };
  return <div className="rp-formed">
    <h2 className="rp-ask">What was done?</h2>
    <div className="rp-grid3" role="group" aria-label="What was done?">{JOBS.map((j) => <button key={j.id} type="button" aria-pressed={on(j.codes)} className="rp-pick" onClick={() => flip(j.codes)}><Tile look={jobLook(j.codes[0])} />{j.label}{on(j.codes) ? <Tick /> : null}</button>)}<button type="button" aria-pressed={extra.length > 0} className="rp-pick" onClick={() => sheet.show('more')}><Tile look={jobLook('other')} />{extra.length ? `${extra.length} more` : 'More'}{extra.length ? <Tick /> : null}</button></div>
    {extra.length ? <p className="rp-sub" style={{ margin: '10px 4px 0' }}>{serviceTitle({ jobs: extra, name: d.name }, mine.plan)}</p> : null}
    <div className="rp-grid2" style={{ marginTop: 20 }}><Field label="When" type="date" value={d.on} onChange={(on) => change({ on })} /><Field label="Odometer" hint={unit} mode="decimal" value={d.odometer} onChange={(odometer) => change({ odometer })} max={9} /></div>
    <h2 style={{ margin: '4px 0 12px' }}>Who did it?</h2><div className="rp-pills" role="group" aria-label="Who did it?" style={{ marginBottom: 16 }}>{([['shop', 'A shop'], ['me', 'I did']] as const).map(([id, label]) => <Pill key={id} on={d.by === id} onClick={() => change({ by: d.by === id ? null : id })}>{label}</Pill>)}</div>
    <div className={d.by === 'me' ? '' : 'rp-grid2'}>{d.by === 'me' ? null : <Field label="Shop" hint="Optional" value={d.shop} onChange={(shop) => change({ shop })} max={80} />}<Field label="Cost" hint="Optional" prefix={shownSign(pack?.money.sign)} mode="decimal" value={d.cost} onChange={(cost) => change({ cost })} max={12} /></div>
    <div className="rp-photo" style={{ height: photo ? 160 : 72 }}>{photo ? <img src={photo} alt="The receipt" /> : <span className="rp-inline"><Icon name="receipt_long" />{was?.receipt ? 'Change the receipt' : 'Add the receipt'}</span>}<input type="file" accept="image/*" aria-label={photo || was?.receipt ? 'Change the receipt' : 'Add the receipt'} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void smaller(file).then(setPhoto).catch(() => toast("Couldn't read that photo")); }} />{photo ? <Round icon="close" label="Remove the photo" kind="float" onClick={() => setPhoto(null)} /> : null}</div>
    {seen && !photo ? <div className="rp-photo" style={{ height: 'auto', marginTop: 12 }}><img src={seen} alt="Your receipt" style={{ height: 'auto' }} /></div> : was?.receipt && !photo ? <div style={{ marginTop: 12 }}><Btn kind="second wide" icon="receipt_long" busy={opening} onClick={() => { void seeReceipt(); }}>See the receipt</Btn></div> : null}
    <div className="rp-savebar">{error ? <p ref={alert} role="alert" className="rp-error"><Icon name="error" />{error}</p> : null}<Btn kind="wide" busy={busy} onClick={() => { void save(); }}>Save</Btn></div>
    {sheet.open ? <Sheet title="More" onClose={sheet.close} foot={<Btn onClick={sheet.close}>Done</Btn>}><div className="rp-list">{[...others.map((p) => [p.code, ours(p.name)]), ['other', 'Something else']].map(([code, label]) => <button key={code} type="button" role="checkbox" aria-checked={d.jobs.includes(code)} className="rp-row rp-checkrow" onClick={() => flip([code])}><Tile look={jobLook(code)} /><span className="mid"><span className="rp-name">{label}</span></span><i aria-hidden="true">{d.jobs.includes(code) ? <Icon name="check" /> : null}</i></button>)}</div>{d.jobs.includes('other') ? <div style={{ marginTop: 12 }}><Field label="What was it?" value={d.name} onChange={(name) => change({ name })} max={60} focus /></div> : null}</Sheet> : null}
  </div>;
}
