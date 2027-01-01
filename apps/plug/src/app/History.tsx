import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { plugSend } from '../api';
import { removeJob, sentAs, type OfflineJob } from '../offline';
import { errText } from './account';
import { money, shownSign, type Pack } from './country';
import { saveFile } from './Me';
import { changed } from './mine';
import { Btn, Field, Icon, Pill, Round, Say, Sheet, Tile, toast, useSheet } from './parts';
import { fromKm, kmLabel, toKm } from './settings';
import { gradeName } from './spots';
import { useRoad } from './store';
import { CarScreen, useUnit, useWaitingFills } from './Vehicle';
import { abroad, carName, dayLabel, dayOf, historyFile, jobLook, months, monthLabel, monthShort, rateLabel, serviceTitle, shiftMonth, typed, type Fill, type Mine, type Service } from './carBook';

const FUEL = { icon: 'fuel-pump', tint: 'red' } as const;
type Entry = { id: string; day: string; at: string; title: string; paid: number | null; fill?: Fill; service?: Service; job?: OfflineJob };
/** Paid in another country's money: with that sign. */
const paidFor = (s: Service, pack: Pack | null) => money(Number(s.cost), pack && s.money ? { ...pack, money: { ...pack.money, sign: s.money } } : pack);
type Body = { litres: number; amount: number; odometer: number; grade: string | null; filledAt: string; clientId: string; vehicleId: string };
export function HistoryScreen() {
  const unit = useUnit(); const { pack } = useRoad(); const [only, setOnly] = useState<'all' | 'fuel' | 'service'>('all'); const sheet = useSheet<'entry'>(); const [pick, setPick] = useState<Entry | null>(null);
  const waiting = useWaitingFills();
  return (
    <CarScreen name="history" title="History" at="/garage/history" right={(mine) => (mine.fills.length + mine.services.length ? <Round icon="download" kind="soft" label="Download my history" onClick={() => { void saveFile(`roam-plug-history-${dayOf()}.csv`, historyFile(mine, pack?.money.sign), 'text/csv'); }} /> : null)}>{(mine) => {
      const jobs = waiting.filter((j) => (j.body as Body).vehicleId === mine.vehicle.id && !mine.fills.some((f) => f.odometer === (j.body as Body).odometer && Date.parse(f.created_at) === Date.parse((j.body as Body).filledAt)));
      const all: Entry[] = [
        ...jobs.map((j): Entry => { const b = j.body as Body; return { id: j.id, day: dayOf(b.filledAt), at: b.filledAt, title: 'Fuel', paid: b.amount, job: j }; }),
        ...mine.fills.map((f): Entry => ({ id: f.id, day: dayOf(f.created_at), at: f.created_at, title: f.station || 'Fuel', paid: Number(f.amount), fill: f })),
        ...mine.services.map((s): Entry => ({ id: s.id, day: s.done_on, at: `${s.done_on}T23:59:59${s.created_at}`, title: serviceTitle(s, mine.plan), paid: s.cost == null ? null : Number(s.cost), service: s })),
      ].filter((e) => only === 'all' || (only === 'service') === Boolean(e.service)).sort((a, b) => b.day.localeCompare(a.day) || b.at.localeCompare(a.at));
      const by = new Map<string, Entry[]>(); for (const e of all) by.set(e.day.slice(0, 7), [...(by.get(e.day.slice(0, 7)) || []), e]);
      return <>
        <p className="rp-sub" style={{ margin: '0 0 12px' }}>{carName(mine.vehicle)}</p>
        <div className="rp-pills" role="group" aria-label="Show">{([['all', 'All'], ['fuel', 'Fuel'], ['service', 'Service']] as const).map(([id, label]) => <Pill key={id} on={only === id} onClick={() => setOnly(id)}>{label}</Pill>)}</div>
        {all.length ? [...by].map(([month, rows]) => <section key={month} aria-label={monthLabel(month)}><h2 className="rp-month"><span>{monthLabel(month)}</span><span>{money(rows.reduce((n, r) => n + (abroad(r.service, pack?.money.sign) ? 0 : r.paid || 0), 0), pack)}</span></h2><ol className="rp-plan slim">{rows.map((e) => { const b = e.job?.body as Body | undefined, km = e.fill?.odometer ?? e.service?.odometer ?? b?.odometer, l = e.fill?.litres ?? b?.litres; return <li key={e.id} className="ok"><i aria-hidden="true" /><button type="button" className="rp-card" data-live-row="" onClick={() => { setPick(e); sheet.show('entry'); }}><Tile look={e.service ? jobLook(e.service.jobs[0]) : FUEL} /><span className="mid"><span className="rp-name">{e.title}</span><span className="rp-sub">{[dayLabel(e.day).replace(/ \d{4}$/, ''), l ? `${Number(l).toFixed(1)} L` : null, km != null ? kmLabel(Number(km), unit) : null].filter(Boolean).join(' · ')}</span>{e.job ? <span className={`rp-chip ${e.job.refused ? 'bad' : 'wait'}`} style={{ marginTop: 6 }}>{e.job.refused ? 'Not saved' : 'Waiting for signal'}</span> : null}{e.service?.order_id ? <span className="rp-chip" style={{ marginTop: 6 }}>From your order</span> : null}</span>{e.paid == null ? null : <b className="rp-fare">{e.service ? paidFor(e.service, pack) : money(e.paid, pack)}</b>}</button></li>; })}</ol></section>)
          : <Say look={only === 'service' ? { icon: 'wrench', tint: 'slate' } : FUEL} title={only === 'service' ? 'No service yet' : only === 'fuel' ? 'No fuel yet' : 'Nothing here yet'} />}
        {sheet.open && pick ? <EntrySheet e={pick} mine={mine} onClose={sheet.close} /> : null}
      </>;
    }}</CarScreen>
  );
}
function EntrySheet({ e, mine, onClose }: { e: Entry; mine: Mine; onClose: () => void }) {
  const navigate = useNavigate(); const unit = useUnit(); const { pack } = useRoad(); const b = e.job?.body as Body | undefined; const f = e.fill || b; const s = e.service;
  const [mode, setMode] = useState<'see' | 'fix' | 'delete'>('see'); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [paid, setPaid] = useState(f ? String(f.amount) : ''); const [litres, setLitres] = useState(f ? String(f.litres) : ''); const [km, setKm] = useState(f ? String(fromKm(Number(f.odometer), unit)) : '');
  const run = async (what: () => Promise<unknown>, said: string) => { setBusy(true); setError(''); try { await what(); changed(); onClose(); toast(said); } catch (err) { setError(errText(err)); setBusy(false); } };
  const save = () => {
    const p = typed(paid), l = typed(litres), k = typed(km);
    if (!p || p < 0) return setError('Check what you paid'); if (!l || l < 0) return setError('Check the litres'); if (k == null) return setError('Check the odometer');
    const odometer = k === fromKm(Number(f!.odometer), unit) ? Number(f!.odometer) : toKm(k, unit);
    // One the server never took is sent as it is now. It may have gone by itself while this was open: then that one is put right.
    return void run(e.job ? async () => {
      const got = await plugSend<{ id: string; again?: boolean }>('/fuel-logs', 'POST', { ...b, amount: p, litres: l, odometer, confirmed: true });
      if (got.again) await plugSend(`/fuel-logs/${got.id}`, 'PATCH', { amount: p, litres: l, odometer });
      removeJob(e.job!.id);
    } : () => plugSend(`/fuel-logs/${e.fill!.id}`, 'PATCH', { amount: p, litres: l, odometer }), 'Saved');
  };
  const drop = () => void run(e.job ? async () => { removeJob(e.job!.id); const gone = await sentAs(e.job!.id); if (gone) await plugSend(`/fuel-logs/${gone}`, 'DELETE'); } : () => plugSend(`/${s ? 'services' : 'fuel-logs'}/${s?.id || e.fill!.id}`, 'DELETE'), 'Deleted');
  const time = f ? new Date('created_at' in f ? f.created_at : f.filledAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : null;
  const facts: [string, string][] = f ? [['Paid', money(Number(f.amount), pack)], ['Litres', `${Number(f.litres).toFixed(1)} L${f.grade ? ` of ${gradeName(f.grade)}` : ''}`], ['Price', `${money(Number(f.amount) / Number(f.litres), pack, true)} a litre`], ['Odometer', kmLabel(Number(f.odometer), unit)]]
    : [['Paid', s!.cost == null ? '–' : paidFor(s!, pack)], ['Odometer', s!.odometer == null ? '–' : kmLabel(Number(s!.odometer), unit)], ['Who did it', s!.order_id ? `${s!.shop || 'A shop'}, from your order` : s!.shop || (s!.done_by === 'me' ? 'I did' : s!.done_by === 'shop' ? 'A shop' : '–')]];
  return (
    <Sheet title={mode === 'delete' ? 'Delete this?' : e.title} sub={[dayLabel(e.day), time].filter(Boolean).join(', ')} onClose={onClose}
      foot={mode === 'see' ? <><Btn kind="second" icon="edit" onClick={() => { if (s) navigate(`/garage/service?id=${s.id}`, { replace: true }); else setMode('fix'); }}>Fix it</Btn><Btn kind="danger" icon="delete" onClick={() => setMode('delete')}>Delete</Btn></> : mode === 'fix' ? <Btn busy={busy} onClick={save}>Save</Btn> : <><Btn kind="second" onClick={() => setMode('see')}>Keep it</Btn><Btn kind="danger" busy={busy} onClick={drop}>Delete</Btn></>}>
      {e.job?.refused && mode === 'see' ? <p className="rp-error" role="alert"><Icon name="error" />{e.job.refused}</p> : null}
      {mode === 'fix' ? <><div className="rp-grid2"><Field label="You paid" prefix={shownSign(pack?.money.sign)} mode="decimal" value={paid} onChange={setPaid} max={12} /><Field label="Litres" mode="decimal" value={litres} onChange={setLitres} max={8} /></div><Field label="Odometer" hint={unit} mode="decimal" value={km} onChange={setKm} max={9} /></> : mode === 'delete' ? <p>It goes from your history and spending. This can't be undone.</p> : <dl className="rp-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {error ? <p className="rp-error" role="alert" style={{ marginTop: 12 }}><Icon name="error" />{error}</p> : null}
    </Sheet>
  );
}

export function SpendingScreen() {
  const unit = useUnit(); const { pack } = useRoad(); const now = dayOf().slice(0, 7); const [month, setMonth] = useState(now);
  return (
    <CarScreen name="spending" title="Spending" at="/garage/spending">{(mine) => {
      const all = months(mine, pack?.money.sign), none = { month, fuel: 0, service: 0, litres: 0, fills: 0, visits: 0, rate: null }, m = all.get(month) || none, total = m.fuel + m.service, first = [...all.keys()].sort()[0] || now;
      const six = Array.from({ length: 6 }, (_, n) => { const key = shiftMonth(month > shiftMonth(now, -5) ? now : shiftMonth(month, 5) < now ? shiftMonth(month, 5) : now, n - 5); return { ...none, ...all.get(key), month: key }; }), most = Math.max(1, ...six.map((x) => x.fuel + x.service));
      const rate = m.rate ?? null;
      return <>
        <div className="rp-monthpick"><Round icon="chevron_left" label="Month before" kind="float" onClick={() => { if (month > first) setMonth(shiftMonth(month, -1)); else toast('Nothing before this'); }} /><h2 aria-live="polite">{monthLabel(month)}</h2><Round icon="chevron_right" label="Month after" kind="float" onClick={() => { if (month < now) setMonth(shiftMonth(month, 1)); else toast("That's this month"); }} /></div>
        <p style={{ textAlign: 'center' }}><b className="rp-huge" data-live-row="">{money(total, pack)}</b></p>
        <div className="rp-split" aria-hidden="true">{total ? <><u style={{ flexGrow: m.fuel }} /><i style={{ flexGrow: m.service }} /></> : null}</div>
        <div className="rp-grid2" style={{ margin: '12px 0' }}><div className="rp-card rp-count" style={{ margin: 0 }}><Tile look={FUEL} /><span>Fuel</span><b>{money(m.fuel, pack)}</b><span className="rp-sub">{m.litres.toFixed(1)} L · {m.fills} {m.fills === 1 ? 'fill' : 'fills'}</span></div><div className="rp-card rp-count" style={{ margin: 0 }}><Tile look={{ icon: 'wrench', tint: 'orange' }} /><span>Service</span><b>{money(m.service, pack)}</b><span className="rp-sub">{m.visits} {m.visits === 1 ? 'visit' : 'visits'}</span></div></div>
        <section className="rp-card"><h2 className="rp-legend"><span>6 months</span><small className="f">Fuel</small><small className="s">Service</small></h2>
          <div className="rp-bars">{six.map((x) => <button key={x.month} type="button" aria-pressed={x.month === month} aria-label={`${monthLabel(x.month)}: ${money(x.fuel, pack)} fuel, ${money(x.service, pack)} service`} onClick={() => setMonth(x.month)}><span><i style={{ height: `${(x.service / most) * 100}%` }} /><u style={{ height: `${(x.fuel / most) * 100}%` }} /></span>{monthShort(x.month)}</button>)}</div></section>
        {rate || m.litres ? <section className="rp-card rp-two"><span><b>{rate ? rateLabel(rate, unit) : '–'}</b><small>{unit} per litre</small></span><span><b>{m.litres ? money(m.fuel / m.litres, pack, true) : '–'}</b><small>average a litre</small></span></section> : null}
      </>;
    }}</CarScreen>
  );
}
