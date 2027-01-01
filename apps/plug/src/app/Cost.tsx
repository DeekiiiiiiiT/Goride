import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { plugSend } from '../api';
import type { Hold } from '../live/holds';
import { errText } from './account';
import { shownSign } from './country';
import { changed, useMine } from './mine';
import { Btn, Failed, Field, Icon, Say, Sheet, Tick, Tile, toast, Waiting } from './parts';
import { usePackOf, useRoad } from './store';
import { CarScreen } from './Vehicle';
import { COST, costName, dayOf, typed, type Cost, type Mine } from './carBook';

/** The + on Vehicle and Spending. One choice, then the page for it. */
export function AddPaid({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  return <Sheet title="What did you pay for?" onClose={onClose}><div className="rp-squares">{([['Fuel', '', 'fuel-pump', 'red', '/fuel'], ['Service', '', 'wrench', 'orange', '/garage/service'], ['A part', '', 'nut-and-bolt', 'violet', '/garage/cost?kind=part'], ['Something else', 'Wash, parking, tolls', 'receipt', 'cyan', '/garage/cost']] as const).map(([label, sub, icon, tint, to]) => (
    <button key={label} type="button" className="rp-card" onClick={() => navigate(to, { replace: true })}><span className="top"><Tile look={{ icon, tint }} /></span><span><b>{label}</b>{sub ? <small>{sub}</small> : null}</span></button>))}</div></Sheet>;
}

type Draft = { kind: Cost['kind'] | null; name: string; place: string; on: string; amount: string };
const OTHERS = ['wash', 'parking', 'toll', 'other'] as const;
/** A part, a wash, parking, a toll or something else. Also where one is put right, and where a part picked up from a shop is added. */
export function CostScreen() {
  const [params] = useSearchParams(); const navigate = useNavigate(); const { pack } = useRoad(); const id = params.get('id'), holdId = params.get('hold'), part = Boolean(holdId) || params.get('kind') === 'part';
  const holds = useMine<{ rows: Hold[] }>(holdId ? '/holds' : null, 'holds'); const hold = holdId ? holds.data?.rows.find((h) => h.id === holdId && h.state === 'picked_up') : undefined; const shopPack = usePackOf(hold?.shop.country);
  const [edit, setEdit] = useState<Partial<Draft>>({}); const [busy, setBusy] = useState(false); const [bad, setBad] = useState<{ field: string; text: string } | null>(null); const [key] = useState(() => crypto.randomUUID());
  const wasOf = (mine: Mine) => (id ? mine.costs?.find((c) => c.id === id) : undefined);
  const draft = (mine: Mine): Draft => { const was = wasOf(mine); return { ...(was ? { kind: was.kind, name: was.name || '', place: was.place || '', on: was.paid_on, amount: String(was.amount) }
    : hold ? { kind: 'part', name: `${hold.qty > 1 ? `${hold.qty} × ` : ''}${hold.part}`.slice(0, 80), place: hold.shop.name.slice(0, 80), on: hold.day < dayOf() ? hold.day : dayOf(), amount: hold.price == null ? '' : String(hold.price * hold.qty) }
      : { kind: part ? 'part' : null, name: '', place: '', on: dayOf(), amount: '' }) as Draft, ...edit }; };
  const change = (next: Partial<Draft>) => { setEdit((e) => ({ ...e, ...next })); setBad(null); };
  const save = async (mine: Mine) => {
    const d = draft(mine), was = wasOf(mine), amount = typed(d.amount), named = d.kind === 'part' || d.kind === 'other';
    if (!d.kind) { setBad({ field: 'kind', text: 'Choose what it was' }); return; }
    if (named && !d.name.trim()) { setBad({ field: 'name', text: d.kind === 'part' ? 'Type the name of the part' : 'Say what it was' }); return; }
    if (!amount || amount < 0) { setBad({ field: 'amount', text: 'Check what you paid' }); return; }
    if (!d.on || d.on > dayOf()) { setBad({ field: 'on', text: 'Check the date' }); return; }
    setBusy(true); setBad(null);
    try {
      const body = { kind: d.kind, name: named ? d.name.trim() : null, place: d.place.trim() || null, paidOn: d.on, today: dayOf(), amount };
      const got = was ? null : await plugSend<{ id: string; again?: boolean }>('/costs', 'POST', { ...body, vehicleId: mine.vehicle.id, key, holdId: hold?.id });
      // It was there already, maybe with what they typed the first time: this is what they want now.
      if (was || got?.again) await plugSend(`/costs/${was?.id || got!.id}`, 'PATCH', body);
      changed(); navigate(`/garage/spending?month=${d.on.slice(0, 7)}`, { replace: true }); toast('Saved');
    } catch (err) { setBad({ field: '', text: errText(err) }); setBusy(false); }
  };
  const said = (field: string) => (bad?.field === field ? <p role="alert" className="rp-error"><Icon name="error" />{bad.text}</p> : null);
  const gone = (mine: Mine) => Boolean((id && !wasOf(mine)) || (holdId && !hold && (holds.data || holds.failed)));
  // Not before the hold is here: saved without it, it could be added a second time.
  const noHold = Boolean(holdId && !hold && (holds.failed || holds.saved != null));
  const coming = Boolean(holdId && !hold && !holds.data && !holds.failed);
  return (
    <CarScreen name="cost" title={id ? 'Fix it' : part ? 'Add a part' : 'Add something else'} back="/garage/spending" at={`/garage/cost${part ? '?kind=part' : ''}`} foot={(mine) => (coming || noHold || gone(mine) ? undefined : <Btn busy={busy} onClick={() => { void save(mine); }}>Save</Btn>)}>{(mine) => {
      if (coming) return <Waiting label="Loading your hold" tall={84} />;
      if (noHold) return <Failed title="Couldn't load your hold" again={holds.again} />;
      if (gone(mine)) return <Say icon="search" title="We couldn't find that" />;
      const d = draft(mine), was = wasOf(mine), sign = was?.money || (hold ? shopPack?.money.sign : pack?.money.sign);
      return <div className="rp-formed">
        {d.kind === 'part' ? null : <><h2 className="rp-ask">What was it?</h2><div className="rp-grid2" role="group" aria-label="What was it?" style={{ marginBottom: 16 }}>{OTHERS.map((k) => <button key={k} type="button" aria-pressed={d.kind === k} className="rp-pick" onClick={() => change({ kind: k })}><Tile look={COST[k].look} />{costName({ kind: k, name: null })}{d.kind === k ? <Tick /> : null}</button>)}</div>{said('kind')}</>}
        {d.kind === 'part' || d.kind === 'other' ? <><Field label={d.kind === 'part' ? 'Part' : 'Name'} placeholder={d.kind === 'part' ? 'Front brake pads' : undefined} value={d.name} onChange={(name) => change({ name })} max={80} bad={bad?.field === 'name'} />{said('name')}</> : null}
        <div className="rp-grid2"><Field label="You paid" prefix={shownSign(sign)} mode="decimal" value={d.amount} onChange={(amount) => change({ amount })} max={12} bad={bad?.field === 'amount'} /><Field label="When" type="date" value={d.on} onChange={(on) => change({ on })} bad={bad?.field === 'on'} /></div>{said('amount')}{said('on')}
        <Field label={d.kind === 'part' ? 'Shop' : 'Where'} hint="Optional" value={d.place} onChange={(place) => change({ place })} max={80} />
        {said('')}
      </div>;
    }}</CarScreen>
  );
}
