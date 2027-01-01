import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useActions } from '../lib/actions';
import { usePhone } from '../lib/device';
import { money } from '../lib/format';
import { agreedJobs, carName, CONDITION, draftsOf, ifAll, MOST_PRICES, openList, priceBody, urgent, type Job, type PriceDraft } from '../lib/jobs';
import { useJob } from '../lib/queries';
import { fee, serviceIcon } from '../lib/services';
import { useBusiness, useSave } from '../lib/session';
import { Thumb, usePriceDraft } from '../sheets/jobPrices';
import { Page } from '../shell/frame';
import { Badge, Button, Icon, IconTile, Notice, RoundButton } from '../ui/kit';
import { Menu, useToast } from '../ui/overlay';
import { LoadFailed, Loading, StateCard } from '../ui/states';

/** P10: the prices after a look, for the customer to tick. */
export function JobPrices() { const { id = '' } = useParams(); return <Prices key={id} id={id} />; }
function Prices({ id }: { id: string }) {
  const q = useJob(id); const o = q.data?.order; const back = { to: `/jobs/${id}`, label: 'Job' };
  if (!o) return <Page title="Prices" back={back}>{q.isError ? <LoadFailed what="this job" error={q.error} retry={() => void q.refetch()} /> : <Loading rows={4} />}</Page>;
  return <ThePrices o={o} back={back} />;
}
type Shown = { key: string; kind: string; words: string; price: number; split: string | null; part: string | null; urgency: PriceDraft['urgency']; instead: string | null; thumbs: string[] };
function ThePrices({ o, back }: { o: Job; back: { to: string; label: string } }) {
  const phone = usePhone(); const { path, canSave } = useBusiness(); const { open } = useActions(); const nav = useNavigate(); const toast = useToast(); const [list, setList, clear] = usePriceDraft(o.id); const sent = openList(o); const here = o.state === 'at_shop' || o.state === 'working'; const [bad, setBad] = useState('');
  const send = useSave<{ jobs: ReturnType<typeof priceBody>[] }, unknown>((body, key) => api(path(`/orders/${o.id}/prices`), { method: 'POST', key, body }), () => { clear(); toast('Sent. The customer was told'); });
  const undo = useSave<string>((l, key) => api(path(`/orders/${o.id}/prices/${l}`), { method: 'DELETE', key }), () => { if (sent) setList(draftsOf(sent)); toast('Taken back. Change them and send again'); });
  useEffect(() => {
    const e = send.error; if (!e) return; setBad(e.message);
    // Kept too long before sending: that job's photos are picked again.
    if (e.code === 'photo_gone') { const n = Number(e.body.job); setList((all) => all.map((d, i) => (!n || i === n - 1 ? { ...d, photos: [] } : d))); }
  }, [send.error]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (undo.error) toast(undo.error.message, true); }, [undo.error]); // eslint-disable-line react-hooks/exhaustive-deps
  // Agreed to something else since: "instead of" a job that's gone is only extra work now.
  const agreed = agreedJobs(o); const ids = agreed.map((j) => j.id).join(); useEffect(() => { if (list.some((d) => d.instead && !ids.includes(d.instead))) setList((all) => all.map((d) => (d.instead && !ids.includes(d.instead) ? { ...d, instead: null } : d))); }, [ids, list]); // eslint-disable-line react-hooks/exhaustive-deps
  const was = (id: string | null) => { const j = id && o.jobs.find((x) => x.id === id); return j ? `Instead of ${j.words}` : null; }; const partOf = (c: string | null) => { const x = CONDITION.find((y) => y.value === c); return x ? (c === 'bring' ? x.label : `${x.label} part`) : null; };
  const rows: Shown[] = sent ? sent.jobs.map((j) => ({ key: j.id, kind: j.kind, words: j.words, price: j.price, split: j.partsPrice === null ? null : `Part ${fee(j.partsPrice)}, work ${fee(j.workPrice)}`, part: partOf(j.condition), urgency: j.urgency ?? 'soon', instead: j.replaces, thumbs: j.photos.map((p) => p.small) }))
    : list.map((d) => ({ key: d.key, kind: d.kind, words: d.words, price: Number(d.price), split: d.part ? `Part ${fee(Number(d.part))}, work ${fee(Number(d.work))}` : null, part: partOf(d.condition), urgency: d.urgency, instead: d.instead, thumbs: d.photos.map((p) => p.thumb) }));
  const sum = ifAll(o, rows); const title = 'Prices'; const sub = [carName(o.car), o.plate].filter(Boolean).join(', ');
  if (!here && !sent) return <Page title={title} sub={sub} back={back}><StateCard icon="sell" title="This job has moved on"><Button look="primary" onClick={() => nav(back.to, { replace: true })}>See the job</Button></StateCard></Page>;
  const change = (key: string) => open({ do: 'job-price', id: o.id, job: key }); const remove = (key: string) => { setList((all) => all.filter((d) => d.key !== key)); setBad(''); }; const add = () => { setBad(''); open({ do: 'job-price', id: o.id }); };
  const act = sent ? <Button icon="undo" className="w-full" busy={undo.busy} disabled={!canSave} onClick={() => void undo.run(sent.id)}>Take back</Button> : <Button look="primary" icon="send" className="w-full" busy={send.busy} disabled={!canSave || !list.length} onClick={() => { setBad(''); void send.run({ jobs: list.map(priceBody) }); }}>Send to customer</Button>;
  const small = (r: Shown) => { const w = [was(r.instead), r.part, r.split].filter(Boolean).join('. '); return w ? <span className="block break-words text-[13px] text-muted">{w}</span> : null; };
  const pics = (r: Shown) => r.thumbs.length ? (sent ? <button type="button" aria-label={`Photos of ${r.words}`} onClick={() => open({ do: 'job-photos', id: o.id, job: r.key })} className="flex min-h-12 items-center gap-2">{r.thumbs.map((t) => <Thumb key={t} src={t} className="!h-12 !w-12" />)}</button> : <span className="flex gap-2" role="img" aria-label={`${r.thumbs.length} photo${r.thumbs.length > 1 ? 's' : ''}`}>{r.thumbs.map((t) => <Thumb key={t} src={t} className="!h-12 !w-12" />)}</span>) : null;
  const chip = (r: Shown) => { const u = urgent(r.urgency); return <Badge look={u.look}>{u.label}</Badge>; }; const room = !sent && list.length < MOST_PRICES;
  const top = <>{sent ? <Notice icon="hourglass_top">Waiting for their OK</Notice> : null}{bad ? <Notice look="out">{bad}</Notice> : null}</>;
  const fold = agreed.length || o.fee ? <details className="card group"><summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-2 [&::-webkit-details-marker]:hidden"><Icon name="check_circle" className="text-success" /><span className="min-w-0 flex-1 font-medium">Agreed</span><span className="num font-semibold">{money(sum.agreed + (o.fee ?? 0))}</span><Icon name="expand_more" className="group-open:rotate-180" /></summary><ul className="border-t border-line px-4">{agreed.map((j) => <li key={j.id} className="flex min-h-12 items-center justify-between gap-3 border-b border-line py-2 last:border-0"><span className="min-w-0 break-words">{j.words}</span><span className="num">{fee(j.price)}</span></li>)}{o.fee ? <li className="flex min-h-12 items-center justify-between gap-3 py-2"><span>Checking fee</span><span className="num">{fee(o.fee)}</span></li> : null}</ul></details> : null;
  const dashed = room ? <button type="button" disabled={!canSave} onClick={add} className="flex min-h-[72px] w-full items-center justify-center gap-2 rounded-card border-2 border-dashed border-control text-[17px] font-semibold hover:border-primary disabled:opacity-45"><Icon name="add" className="text-primary" />Add a job</button> : null;
  if (phone) return (
    <Page title={title} sub={sub} back={back} bottom={<div className="flex flex-col gap-2 pb-1"><div className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="flex flex-wrap items-center gap-2 text-muted">If they take it all{sum.feeOff ? <Badge look="ok">Checking fee off</Badge> : null}</span><span data-total className="num text-[26px] font-bold leading-tight">{money(sum.total)}</span></div>{act}</div>}>
      {top}{fold}
      {rows.length ? <ul aria-label="Prices" className="flex flex-col gap-3">{rows.map((r) => <li key={r.key} data-price={r.words} className="card flex flex-col gap-2 p-3"><div className="flex items-start gap-3"><IconTile name={serviceIcon(r.kind)} /><span className="flex min-w-0 flex-1 flex-col items-start gap-1.5"><span className="break-words font-semibold leading-snug">{r.words}</span>{chip(r)}<span className="num text-[18px] font-bold">{fee(r.price)}</span>{small(r)}</span>{sent ? null : <Menu label={`${r.words}: change or remove`} items={[{ label: 'Change', icon: 'edit', onPick: () => change(r.key) }, { label: 'Remove', icon: 'delete', danger: true, onPick: () => remove(r.key) }]} />}</div>{r.thumbs.length ? <div className="pl-14">{pics(r)}</div> : null}</li>)}</ul> : null}
      {dashed}<div aria-hidden="true" className="h-6" />
    </Page>
  );
  return (
    <Page title={title} sub={sub} back={back}>
      {top}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-6">
        <div className="flex flex-col gap-4">
          {rows.length ? <div className="card overflow-x-auto px-4 py-2"><table className="w-full text-left"><thead><tr className="text-[13px] text-muted"><th className="py-2 pr-3 font-medium">Job</th><th className="whitespace-nowrap py-2 pr-3 font-medium">How urgent</th><th className="whitespace-nowrap py-2 pr-3 font-medium">Photos</th><th className="py-2 pr-3 text-right font-medium">Price</th>{sent ? null : <th><span className="sr-only">Change</span></th>}</tr></thead>
            <tbody>{rows.map((r) => <tr key={r.key} data-price={r.words} className="border-t border-line"><td className="py-3 pr-3"><span className="flex items-center gap-3"><IconTile name={serviceIcon(r.kind)} className="max-lg:hidden" /><span className="min-w-0"><span className="block break-words font-medium">{r.words}</span>{small(r)}</span></span></td><td className="py-3 pr-3 whitespace-nowrap">{chip(r)}</td><td className="py-3 pr-3">{pics(r) ?? <span className="whitespace-nowrap text-muted">None</span>}</td><td className="num whitespace-nowrap py-3 pr-3 text-right font-semibold">{fee(r.price)}</td>{sent ? null : <td className="py-3"><span className="flex justify-end gap-2"><RoundButton icon="edit" label={`Change ${r.words}`} onClick={() => change(r.key)} /><RoundButton icon="delete" label={`Remove ${r.words}`} onClick={() => remove(r.key)} /></span></td>}</tr>)}</tbody></table></div> : null}
          {dashed}
        </div>
        <section aria-label="What they'll see" className="card card-hero flex flex-col gap-3 p-4 md:p-6"><h2 className="!text-[18px]">What they'll see</h2>
          {agreed.length ? <><span className="text-[13px] text-muted">Agreed already</span><ul className="flex flex-col gap-2">{agreed.map((j) => <li key={j.id} className="flex justify-between gap-3"><span className="min-w-0 break-words">{j.words}</span><span className="num">{fee(j.price)}</span></li>)}</ul></> : null}
          {o.fee ? <div className="flex flex-wrap items-center justify-between gap-2"><span className="flex flex-wrap items-center gap-2">Checking fee{sum.feeOff ? <Badge look="ok">Off</Badge> : null}</span><span className="num">{sum.feeOff ? fee(0) : fee(o.fee)}</span></div> : null}
          <div className="flex justify-between gap-3"><span>New prices</span><span className="num">{money(sum.next)}</span></div>
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-line pt-3"><span>If they take it all</span><span data-total className="num text-[28px] font-bold leading-tight">{money(sum.total)}</span></div>{act}</section>
      </div>
    </Page>
  );
}
