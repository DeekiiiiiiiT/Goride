import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { plugSend } from '../api';
import { removeJob, sentAs, type OfflineJob } from '../offline';
import { AddPaid } from './Cost';
import { errText } from './account';
import { money, shownSign, type Pack } from './country';
import { saveFile } from './Me';
import { changed } from './mine';
import { Btn, Face, Field, Icon, Pill, Round, Say, Sheet, toast, useSheet } from './parts';
import { fromKm, kmLabel, toKm } from './settings';
import { gradeName } from './spots';
import { useRoad } from './store';
import { CarScreen, useUnit, useWaitingFills } from './Vehicle';
import { abroad, COST, costKind, costName, dayLabel, dayOf, emptyMonth, historyFile, jobLook, months, monthLabel, monthShort, PAID, paidIn, rateLabel, serviceTitle, shiftMonth, typed, type Cost, type Fill, type Mine, type Paid, type Service } from './carBook';

/** Everything paid for the car, on one page. docs/plans/plug-simpler.md, change 3. */
const FUEL = { icon: 'fuel-pump', tint: 'red' } as const;
const KINDS: [Paid | 'all', string, string][] = [['all', 'All', 'Nothing paid'], ['fuel', 'Fuel', 'No fuel'], ['service', 'Service', 'No service'], ['part', 'Parts', 'No parts'], ['other', 'Other', 'Nothing else']];
type Entry = { id: string; kind: Paid; day: string; at: string; title: string; paid: number | null; /** Its own money sign, when it isn't this country's. */ money?: string | null; fill?: Fill; service?: Service; cost?: Cost; job?: OfflineJob };
type Body = { litres: number; amount: number; odometer: number; grade: string | null; filledAt: string; clientId: string; vehicleId: string };
/** In the money it was paid in. */
const paidFor = (paid: number, sign: string | null | undefined, pack: Pack | null) => money(paid, pack && sign ? { ...pack, money: { ...pack.money, sign } } : pack);

/** Fills still on this phone that the server doesn't have yet. */
export const stillHere = (jobs: OfflineJob[], mine: Mine) => jobs.filter((j) => (j.body as Body).vehicleId === mine.vehicle.id && !mine.fills.some((f) => f.odometer === (j.body as Body).odometer && Date.parse(f.created_at) === Date.parse((j.body as Body).filledAt)));
/** Theirs with the ones on this phone: they were paid too, so they're in every total. */
export const withWaiting = (mine: Mine, jobs: OfflineJob[]): Mine => ({ ...mine, fills: [...mine.fills, ...stillHere(jobs, mine).map((j) => { const b = j.body as Body; return { id: j.id, litres: b.litres, amount: b.amount, price_per_litre: b.amount / b.litres, grade: b.grade, odometer: b.odometer, station_id: null, station: null, created_at: b.filledAt }; })] });
/** The month a fill on this phone belongs to, so what needs fixing is on the page that opens. */
export const monthOfJob = (jobs: OfflineJob[]) => { const j = jobs.find((x) => x.refused) || jobs[0]; return j ? dayOf((j.body as Body).filledAt).slice(0, 7) : null; };

function entries(mine: Mine, jobs: OfflineJob[]): Entry[] {
  return [
    ...stillHere(jobs, mine).map((j): Entry => { const b = j.body as Body; return { id: j.id, kind: 'fuel', day: dayOf(b.filledAt), at: b.filledAt, title: 'Fuel', paid: b.amount, job: j }; }),
    ...mine.fills.map((f): Entry => ({ id: f.id, kind: 'fuel', day: dayOf(f.created_at), at: f.created_at, title: f.station || 'Fuel', paid: Number(f.amount), fill: f })),
    ...mine.services.map((s): Entry => ({ id: s.id, kind: 'service', day: s.done_on, at: `${s.done_on}T23:59:59${s.created_at}`, title: serviceTitle(s, mine.plan), paid: s.cost == null ? null : Number(s.cost), money: s.money, service: s })),
    ...(mine.costs || []).map((c): Entry => ({ id: c.id, kind: costKind(c), day: c.paid_on, at: `${c.paid_on}T23:59:59${c.created_at}`, title: costName(c), paid: Number(c.amount), money: c.money, cost: c })),
  ].sort((a, b) => b.day.localeCompare(a.day) || b.at.localeCompare(a.at));
}

export function SpendingScreen() {
  const unit = useUnit(); const { pack } = useRoad(); const sheet = useSheet<'entry' | 'add'>(); const [pick, setPick] = useState<Entry | null>(null); const waiting = useWaitingFills(); const [params, setParams] = useSearchParams();
  const now = dayOf().slice(0, 7), asked = params.get('month') || ''; const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked <= now ? asked : now; const only = KINDS.find(([id]) => id === params.get('show'))?.[0] || 'all';
  // In the address, so coming back from fixing something finds the same month.
  const put = (next: { month?: string; show?: string }) => setParams((was) => { const p = new URLSearchParams(was); for (const [k, v] of Object.entries(next)) p.set(k, v); return p; }, { replace: true });
  const sign = pack?.money.sign;
  return (
    <CarScreen name="spending" title="Spending" at="/garage/spending" foot={() => <Btn icon="add" onClick={() => sheet.show('add')}>Add</Btn>}
      right={(mine) => (mine.fills.length + mine.services.length + (mine.costs?.length || 0) ? <Round icon="download" kind="soft" label="Download my spending" onClick={() => { void saveFile(`roam-plug-spending-${dayOf()}.csv`, historyFile(mine, sign), 'text/csv'); }} /> : null)}>{(mine) => {
      const list = entries(mine, waiting), all = months(withWaiting(mine, waiting), sign), m = all.get(month) || emptyMonth(month), total = paidIn(m, only), first = list[list.length - 1]?.day.slice(0, 7) || now;
      const last = month > shiftMonth(now, -6) ? now : shiftMonth(month, 5), six = Array.from({ length: 6 }, (_, n) => all.get(shiftMonth(last, n - 5)) || emptyMonth(shiftMonth(last, n - 5))), most = Math.max(1, ...six.map((x) => paidIn(x, only)));
      const rows = list.filter((e) => e.day.slice(0, 7) === month && (only === 'all' || e.kind === only)); const [, , none] = KINDS.find(([id]) => id === only)!;
      return <>
        <div className="rp-monthpick"><Round icon="chevron_left" label="Month before" onClick={() => { if (month > first) put({ month: shiftMonth(month, -1) }); else toast('Nothing before this'); }} /><h2 aria-live="polite"><span>{monthLabel(month)}</span><b className="rp-huge" data-live-row="">{money(total, pack)}</b></h2><Round icon="chevron_right" label="Month after" onClick={() => { if (month < now) put({ month: shiftMonth(month, 1) }); else toast("That's this month"); }} /></div>
        <div className="rp-split" aria-hidden="true">{PAID.map((k) => (paidIn(m, only) && m[k] && (only === 'all' || only === k) ? <i key={k} className={k} style={{ flexGrow: m[k] }} /> : null))}</div>
        <div className="rp-bars" role="group" aria-label="6 months">{six.map((x) => <button key={x.month} type="button" aria-pressed={x.month === month} aria-label={`${monthLabel(x.month)}: ${money(paidIn(x, only), pack)}`} onClick={() => put({ month: x.month })}><span><i style={{ height: `${(paidIn(x, only) / most) * 100}%` }} /></span>{monthShort(x.month)}</button>)}</div>
        <div className="rp-side rp-paidpills" role="group" aria-label="Show">{KINDS.map(([id, label]) => <Pill key={id} on={only === id} onClick={() => put({ show: id })}>{id === 'all' ? null : <i aria-hidden="true" className={id} />}{label}</Pill>)}</div>
        {only === 'fuel' && m.litres ? <section className="rp-card rp-two" aria-label="Fuel used"><span><b>{m.rate ? rateLabel(m.rate, unit) : '–'}</b><small>{unit} per litre</small></span><span><b>{money(m.fuel / m.litres, pack, true)}</b><small>a litre</small></span><span><b>{m.litres.toFixed(1)}</b><small>litres</small></span></section> : null}
        {rows.length ? <ul className="rp-card rp-list rp-paid">{rows.map((e) => { const b = e.job?.body as Body | undefined, l = e.fill?.litres ?? b?.litres, where = e.service?.shop || e.cost?.place; return <li key={e.id}><button type="button" className="rp-row" data-live-row="" onClick={() => { setPick(e); sheet.show('entry'); }}><Face look={e.service ? jobLook(e.service.jobs[0]) : e.cost ? COST[e.cost.kind].look : FUEL} logo={e.fill?.logo} /><span className="mid"><span className="rp-name">{e.title}</span><span className="rp-sub">{[dayLabel(e.day).replace(/ \d{4}$/, ''), l ? `${Number(l).toFixed(1)} L` : null, where].filter(Boolean).join(' · ')}</span>{e.job ? <span className={`rp-chip ${e.job.refused ? 'bad' : 'wait'}`}>{e.job.refused ? 'Not saved' : 'Waiting for signal'}</span> : null}{abroad(e, sign) ? <span className="rp-chip">Not in the total</span> : null}</span>{e.paid == null ? null : <b className="rp-fare">{paidFor(e.paid, e.money, pack)}</b>}</button></li>; })}</ul>
          : <Say look={{ icon: 'receipt', tint: 'slate' }} title={`${none} in ${monthLabel(month).split(' ')[0]}`} />}
        {sheet.open === 'entry' && pick ? <EntrySheet e={pick} mine={mine} onClose={sheet.close} /> : sheet.open === 'add' ? <AddPaid onClose={sheet.close} /> : null}
      </>;
    }}</CarScreen>
  );
}
function EntrySheet({ e, mine, onClose }: { e: Entry; mine: Mine; onClose: () => void }) {
  const navigate = useNavigate(); const unit = useUnit(); const { pack } = useRoad(); const b = e.job?.body as Body | undefined; const f = e.fill || b; const s = e.service, c = e.cost;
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
  const drop = () => void run(e.job ? async () => { removeJob(e.job!.id); const gone = await sentAs(e.job!.id); if (gone) await plugSend(`/fuel-logs/${gone}`, 'DELETE'); } : () => plugSend(`/${s ? 'services' : c ? 'costs' : 'fuel-logs'}/${e.id}`, 'DELETE'), 'Deleted');
  const time = f ? new Date('created_at' in f ? f.created_at : f.filledAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : null;
  const facts: [string, string][] = f ? [['Paid', money(Number(f.amount), pack)], ['Litres', `${Number(f.litres).toFixed(1)} L${f.grade ? ` of ${gradeName(f.grade)}` : ''}`], ['Price', `${money(Number(f.amount) / Number(f.litres), pack, true)} a litre`], ['Odometer', kmLabel(Number(f.odometer), unit)]]
    : c ? [['Paid', paidFor(Number(c.amount), c.money, pack)], ...(c.place ? [['Where', c.place] as [string, string]] : []), ...(c.hold_ask_id ? [['From', 'Your hold'] as [string, string]] : [])]
    : [['Paid', s!.cost == null ? '–' : paidFor(Number(s!.cost), s!.money, pack)], ['Odometer', s!.odometer == null ? '–' : kmLabel(Number(s!.odometer), unit)], ['Who did it', s!.order_id ? `${s!.shop || 'A shop'}, from your order` : s!.shop || (s!.done_by === 'me' ? 'I did' : s!.done_by === 'shop' ? 'A shop' : '–')]];
  return (
    <Sheet title={mode === 'delete' ? 'Delete this?' : e.title} sub={[dayLabel(e.day), time].filter(Boolean).join(', ')} onClose={onClose}
      foot={mode === 'see' ? <><Btn kind="second" icon="edit" onClick={() => { if (s || c) navigate(`/garage/${s ? 'service' : 'cost'}?id=${e.id}`, { replace: true }); else setMode('fix'); }}>Fix it</Btn><Btn kind="danger" icon="delete" onClick={() => setMode('delete')}>Delete</Btn></> : mode === 'fix' ? <Btn busy={busy} onClick={save}>Save</Btn> : <><Btn kind="second" onClick={() => setMode('see')}>Keep it</Btn><Btn kind="danger" busy={busy} onClick={drop}>Delete</Btn></>}>
      {e.job?.refused && mode === 'see' ? <p className="rp-error" role="alert"><Icon name="error" />{e.job.refused}</p> : null}
      {mode === 'fix' ? <><div className="rp-grid2"><Field label="You paid" prefix={shownSign(pack?.money.sign)} mode="decimal" value={paid} onChange={setPaid} max={12} /><Field label="Litres" mode="decimal" value={litres} onChange={setLitres} max={8} /></div><Field label="Odometer" hint={unit} mode="decimal" value={km} onChange={setKm} max={9} /></> : mode === 'delete' ? <p>It goes from your spending. This can't be undone.</p> : <dl className="rp-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {error ? <p className="rp-error" role="alert" style={{ marginTop: 12 }}><Icon name="error" />{error}</p> : null}
    </Sheet>
  );
}
