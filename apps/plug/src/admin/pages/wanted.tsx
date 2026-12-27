import { Link, useNavigate } from 'react-router-dom';
import { usePhone } from '../lib/device';
import { count, date } from '../lib/format';
import { pages, useWanted, useWantedOne, type WantedOne, type WantedRow } from '../lib/queries';
import { useFilters } from '../lib/url';
import { Page } from '../frame';
import { Button, Icon, PartThing, partThing, Segments, Thing } from '../ui/kit';
import { Bar } from '../ui/board';
import { ListState, LoadFailed, Loading, ShowMore, State } from '../ui/states';

const DAYS = [{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }];
export const daysOf = (p: URLSearchParams) => DAYS.find((d) => d.value === p.get('days'))?.value ?? '30';
export const DaysPick = ({ value, onPick }: { value: string; onPick: (v: string | null) => void }) => <Segments label="How long" value={value} options={DAYS} onChange={(v) => onPick(v === '30' ? null : v)} className="w-full !bg-surface md:w-fit" />;
const numberLine = (w: { maker: string | null; number: string | null }) => [w.maker, w.number].filter(Boolean).join(' · ');

export function Wanted() {
  const [p, put] = useFilters(); const phone = usePhone(); const days = daysOf(p); const q = useWanted(days); const rows = pages(q.data, (x) => x.rows); const most = q.data?.pages[0].most ?? null;
  const to = (w: WantedRow) => `/wanted/one?key=${encodeURIComponent(w.key)}${days === '30' ? '' : `&days=${days}`}`; const pick = <DaysPick value={days} onPick={(v) => put({ days: v })} />;
  const number = (w: WantedRow) => (w.count === null ? <span className="text-[14px] font-semibold">Fewer than 5</span> : <span className="num text-[24px] font-extrabold">{count(w.count)}</span>); const part = (w: WantedRow) => (w.count !== null && most ? w.count / most : null);
  return (
    <Page title="Wanted" main actions={pick}>{phone ? pick : null}
      <ListState q={q} what="what people want" rows={rows.length} empty={<State thing="wanted" title={`Nothing in ${days} days`} text="Searches no shop could answer show here." />}>
        {phone ? <ul className="flex flex-col gap-3">{rows.map((w) => <li key={w.key} data-testid="wanted"><Link to={to(w)} className="card flex items-center gap-3 p-4"><PartThing name={w.name} /><span className="min-w-0 flex-1"><span className="flex items-center gap-3"><span className="min-w-0 flex-1"><span className="block break-words font-semibold leading-snug">{w.name}</span>{numberLine(w) ? <span className="block break-words text-[14px] text-muted">{numberLine(w)}</span> : null}{w.cars.length ? <span className="block text-[14px] text-muted">{w.cars.join(', ')}</span> : null}</span>{number(w)}</span><Bar className="mt-2" part={part(w)} /></span></Link></li>)}</ul>
          : <ul className="card px-6 py-2">{rows.map((w) => <li key={w.key} data-testid="wanted" className="border-t border-line first:border-0"><Link to={to(w)} className="grid min-h-[80px] grid-cols-[44px_minmax(0,1.3fr)_minmax(0,1fr)_104px_minmax(0,1fr)_24px] items-center gap-4 rounded-xl py-2 hover:text-primary"><PartThing name={w.name} /><span className="min-w-0"><span className="block font-semibold">{w.name}</span>{numberLine(w) ? <span className="block text-[14px] text-muted">{numberLine(w)}</span> : null}</span><Bar part={part(w)} /><span className="text-right">{number(w)}</span><span className="text-[14px] text-muted">{w.cars.join(', ')}</span><Icon name="chevron_right" className="text-muted" /></Link></li>)}</ul>}
        <ShowMore q={q} />
      </ListState>
    </Page>
  );
}

const short = (iso: string) => date(`${iso}T12:00:00-05:00`).replace(/ \d{4}$/, '');
/** A bar for each week, or each day. */
function Times({ d }: { d: WantedOne }) {
  const rows = d.times ?? []; const top = Math.max(1, ...rows.map((t) => t.count)); const every = Math.ceil(rows.length / 5);
  return <ol aria-label={d.step === 'day' ? 'Each day' : 'Each week'} className="mt-6 flex h-[220px] items-stretch gap-1.5 md:gap-3">{rows.map((t, i) => <li key={t.from} aria-label={`${d.step === 'day' ? '' : 'Week of '}${short(t.from)}: ${t.count}`} className="flex min-w-0 flex-1 flex-col items-center gap-1.5"><span aria-hidden="true" className="flex w-full flex-1 flex-col items-center justify-end gap-1.5"><span className="num whitespace-nowrap text-[14px] font-bold">{t.count || ''}</span><span className="grow-up w-full max-w-[72px] rounded-t-lg bg-primary" style={{ height: `${(t.count / top) * 82}%`, minHeight: 4 }} /></span><span aria-hidden="true" className="h-5 whitespace-nowrap text-[12px] text-muted">{(rows.length - 1 - i) % every === 0 ? short(t.from) : ''}</span></li>)}</ol>;
}
export function OneWanted() {
  const [p, put] = useFilters(); const nav = useNavigate(); const phone = usePhone(); const days = daysOf(p); const key = p.get('key') ?? ''; const q = useWantedOne(key, days); const d = q.data; const pick = <DaysPick value={days} onPick={(v) => put({ days: v })} />;
  return (
    <Page title={d?.name ?? 'Wanted'} back="/wanted" lead={d ? <Thing name={partThing(d.name)} size={52} /> : null} actions={pick} foot={d ? <Button look="primary" icon="search" onClick={() => nav(`/stock?q=${encodeURIComponent(d.number ?? d.name)}&all=1`)}>Find stock</Button> : null}>{phone ? pick : null}
      {q.isPending ? <Loading rows={4} /> : !d ? <LoadFailed what="this part" error={q.error} retry={() => void q.refetch()} /> : <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-2">
        <section aria-label="Asked for" className="card p-5 md:p-6"><h2>Asked for</h2>{numberLine(d) ? <p className="text-[14px] text-muted">{numberLine(d)}</p> : null}<p className="mt-2 flex items-baseline gap-2"><span className="num text-[40px] font-extrabold leading-none">{d.count === null ? 'Fewer than 5' : count(d.count)}</span><span className="text-[14px] text-muted">in {days} days</span></p>{d.times ? <Times d={d} /> : null}</section>
        <section aria-label="For these cars" className="card p-5 md:p-6"><h2>For these cars</h2>{d.cars.length || d.other ? <ul>{[...d.cars.map((c) => [c.car, c.count] as const), ...(d.other ? [[d.cars.length ? 'Other cars, or none picked' : 'Many cars, or none picked', d.other] as const] : [])].map(([car, n]) => <li key={car} className="flex min-h-[68px] items-center gap-3 border-t border-line first:border-0"><Thing name="car" /><span className="min-w-0 flex-1 font-semibold">{car}</span><span className="num text-[20px] font-extrabold">{count(n)}</span></li>)}</ul> : <p className="py-3 text-muted">A car shows once 5 searches ask for it.</p>}</section>
      </div>}
    </Page>
  );
}
