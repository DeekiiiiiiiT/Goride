/** Every change to one company's plan (screens 14 to 20), opened from its Plan tab or from a request. */
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button, CompanyAvatar, cx, Icon } from '../revamp/ui';
import { useIsPhone } from '../revamp/phoneBar';
import { dayWords, hasStopped, jmd, longDay, many, mustFinish, packName, perVehicle, planName, SERVICE_ICON, SERVICE_NAME, shortName } from '../../plan/planLook';
import { mainOnly } from '../../plan/featureRules';
import { useChange, usePlans, waitsForWeeks, type Change, type CompanyAnswer, type CompanyFeatureRow, type CompanyPlan, type FeaturesAnswer, type LineLevel, type Named, type PackageRow, type PackagesAnswer, type Read, type ServiceLine, type WaitsFor } from './packagesApi';
import { BAD_MONEY, Bill, CHARGE, Choices, DateField, FeatureIcon, FeaturePills, Foot, fromMinor, IconBadge, Labelled, MiniLid, MoneyField, NumberField, Pop, Problem, SafeLine, SmallHead, StateChip, Switch, TextField, toCount, toMinor, useBusy, extraPrice } from './packagesUi';
import { useLook } from './FeaturesTab';

export type CompanyJob =
  | { kind: 'package'; packageId?: string }
  | { kind: 'line_add' | 'line_remove'; line: ServiceLine }
  | { kind: 'add'; feature?: string }
  | { kind: 'reads'; reads?: number }
  | { kind: 'more_time' }
  | { kind: 'feature' | 'off' | 'remove'; feature: string };
type Shared = { c: CompanyPlan; change: Change; onClose: () => void; onDone: () => void; to: (j: CompanyJob) => void };

export function CompanyDo({ token, org, job, company, packages, features, onClose, onDone }: { token: string; org: string; job: CompanyJob; company?: CompanyPlan; packages: Read<PackagesAnswer>; features: Read<FeaturesAnswer>; onClose: () => void; onDone: () => void }) {
  const own = usePlans<CompanyPlan>(token, company ? null : 'company', { organizationId: org });
  const change = useChange(token);
  const [now, setNow] = useState(job);
  const c = company ?? own.data;
  const say = own.error ?? packages.error ?? features.error;
  if (!c || !packages.data || !features.data) {
    return <Pop title="One moment" onClose={onClose} footer={<Foot main={<Button onClick={onClose}>Close</Button>} />}>{say ? <Problem say={say} /> : <div className="fa-shimmer h-40 rounded-[18px]" aria-busy="true" aria-label="Loading" />}</Pop>;
  }
  const s: Shared = { c, change, onClose, onDone, to: setNow };
  if (now.kind === 'package') return <ChangePackage {...s} list={packages.data.packages} start={now.packageId} />;
  if ('line' in now) return <ChangeLine {...s} kind={now.kind} line={now.line} />;
  if (now.kind === 'add') return <AddFeature key={now.feature} {...s} start={now.feature} />;
  if (now.kind === 'more_time') return <MoreTime {...s} />;
  if (now.kind === 'reads') return <MoreReads {...s} start={now.reads} />;
  const f = c.features.find((x) => x.key === now.feature);
  if (!f) return null;
  return now.kind === 'feature' ? <OneFeature {...s} f={f} /> : <LoseFeature {...s} f={f} kind={now.kind} />;
}

const mains = (c: CompanyPlan, list: Named[]) => { const keys = mainOnly(c.features.map((f) => ({ ...f })), list.map((l) => l.key)); return keys.length ? list.filter((l) => keys.includes(l.key)) : list; };
function WaitsBox({ waits, losses, due }: { waits: WaitsFor; losses: Named[]; due: string | null }) {
  const first = waitsForWeeks(losses) ? mustFinish(waits) : [];
  return (
    <>
      {first.length && due ? (
        <div>
          <SmallHead>Must finish first</SmallHead>
          <ul className="mt-2 space-y-2">{first.map((w) => <li key={w.words} className="flex min-h-[52px] items-center gap-3 rounded-[16px] bg-[#fffbeb] px-4 font-semibold text-[#92400e]"><Icon name={w.icon} className="text-[22px]" />{w.words}</li>)}</ul>
        </div>
      ) : null}
      <p className="fa-head text-[22px] font-bold text-[#0f172a]" data-testid="soonest">{due ? `Soonest: ${longDay(due)}` : 'Starts now'}</p>
    </>
  );
}
const Waiting = () => <div className="fa-shimmer h-40 rounded-[18px]" aria-busy="true" aria-label="Working it out" />;

/* ── Change package: pick, what changes, price ─────────────────────────────────── */

const LEVEL_NAME: Record<LineLevel, string> = { starter: 'Starter', standard: 'Standard', complete: 'Complete' };
type Choice = { id: string; name: string; staff: boolean; packs: PackageRow[]; send: { level: LineLevel } | { packageId: string } };
/** One level for every service they have, their own custom package, or the staff package. */
function choicesFor(c: CompanyPlan, list: PackageRow[]): Choice[] {
  const live = list.filter((p) => p.state === 'live' || (p.level === 'custom' && p.state === 'draft')), lines = c.serviceLines ?? [];
  const one = (p: PackageRow): Choice => ({ id: p.id, name: p.name, staff: p.level === 'staff', packs: [p], send: { packageId: p.id } });
  return [
    ...c.levels.map((level): Choice => { const packs = live.filter((p) => p.level === level && p.serviceLine !== null && lines.includes(p.serviceLine)); return { id: level, name: packs.length === 1 ? packName(packs[0]) : LEVEL_NAME[level], staff: false, packs, send: { level } }; }),
    ...live.filter((p) => p.level === 'custom' && p.forOrg === c.organizationId).map(one),
    ...live.filter((p) => p.level === 'staff').map(one),
  ];
}
const lineKey = (p: PackageRow) => p.serviceLine ?? 'all';
const priceOfPack = (p: PackageRow) => (p.charged === 'flat' && p.priceMinor !== null ? `${jmd(p.priceMinor)} a month` : perVehicle(p.priceMinor));
/** In the free days, or stopped, they are on it but it isn't picked: it can be. */
const isNowOn = (c: CompanyPlan, x: Choice) => !(c.trial || c.standing?.is === 'look_only' || hasStopped(c.stopsOn)) && x.packs.every((p) => c.lines.some((l) => l.packageId === p.id && l.current));

function ChangePackage({ c, change, list, start, onClose, onDone }: Shared & { list: PackageRow[]; start?: string }) {
  const phone = useIsPhone();
  const choices = choicesFor(c, list);
  const [pick, setPick] = useState(choices.find((x) => x.packs.some((p) => p.id === start))?.id ?? '');
  const [step, setStep] = useState(pick ? 2 : 1);
  const x = choices.find((y) => y.id === pick) ?? null;
  const [typed, setTyped] = useState<Record<string, { price: string; min: string }>>({});
  const [why, setWhy] = useState('');
  const [bad, setBad] = useState<Record<string, string>>({});
  const { busy, error, fieldError, run, clear } = useBusy();
  useEffect(() => { setTyped({}); setBad({}); }, [pick]);
  const of = (p: PackageRow) => typed[lineKey(p)] ?? { price: fromMinor(p.priceMinor), min: fromMinor(p.minChargeMinor) };
  const put = (p: PackageRow, v: Partial<{ price: string; min: string }>) => { setTyped({ ...typed, [lineKey(p)]: { ...of(p), ...v } }); setBad({}); };
  const own = (x?.packs ?? []).filter((p) => toMinor(of(p).price) !== p.priceMinor || toMinor(of(p).min) !== p.minChargeMinor);
  const wrong = own.some((p) => toMinor(of(p).price) === undefined || toMinor(of(p).min) === undefined);
  const prices = own.length ? { prices: Object.fromEntries(own.map((p) => [lineKey(p), { priceMinor: toMinor(of(p).price), minChargeMinor: toMinor(of(p).min) }])) } : {};
  // The sum is always the server's, for exactly the prices in the boxes. Typing waits for a pause.
  const asking = x && step > 1 && !wrong ? JSON.stringify({ ...x.send, ...prices }) : '';
  const [asked, setAsked] = useState('');
  useEffect(() => { const t = window.setTimeout(() => setAsked(asking), step > 2 ? 400 : 0); return () => window.clearTimeout(t); }, [asking, step]);
  const look = useLook<CompanyAnswer | null>(() => (asked ? change<CompanyAnswer>('company_package', { ...JSON.parse(asked), ...(asked.includes('"prices"') ? { why: 'Checking' } : {}), stamp: c.stamp, preview: true }, c.organizationId) : Promise.resolve(null)), asked);
  const fresh = asked === asking && !wrong && !!look.data;
  const [shown, setShown] = useState<CompanyAnswer | null>(null); // the last sum stays, dimmed, while the next one comes
  useEffect(() => { if (look.data) setShown(look.data); }, [look.data]);
  const name = x?.name ?? '';
  const save = () => {
    if (!x) return;
    const b: Record<string, string> = {};
    for (const p of x.packs) { if (toMinor(of(p).price) === undefined) b[`price${lineKey(p)}`] = BAD_MONEY; if (toMinor(of(p).min) === undefined) b[`min${lineKey(p)}`] = BAD_MONEY; }
    if (own.length && !why.trim()) b.why = 'Say why it’s different.';
    setBad(b);
    if (Object.keys(b).length) return;
    void run(async () => {
      const out = await change<CompanyAnswer>('company_package', { ...x.send, stamp: c.stamp, ...(own.length ? { ...prices, why: why.trim() } : {}) }, c.organizationId);
      toast.success(out.picked && out.startsOn ? `${name} is picked. It starts ${dayWords(out.startsOn)}` : out.dueOn ? `${c.name} moves to ${name} from ${dayWords(out.dueOn)}` : `${c.name} is on ${name}`);
      onDone();
    });
  };
  const top = x ? (
    <div className="flex flex-wrap items-center gap-3">
      <CompanyAvatar id={c.organizationId} name={c.name} size={48} />
      <MiniLid name={planName(c.package.name, c.lines)} staffOnly={c.package.staffOnly} custom={c.level === 'custom'} className="!min-h-[40px] !px-3.5 !text-[15px]" />
      <Icon name="arrow_forward" className="text-[22px]" />
      <MiniLid name={name} staffOnly={x.staff} custom={x.packs[0]?.level === 'custom'} className="!min-h-[40px] !px-3.5 !text-[15px]" />
    </div>
  ) : null;
  const go = (n: number) => { clear(); setStep(n); };
  const footer = step === 1 ? <Foot row={phone} other={phone ? null : <Button onClick={onClose}>Cancel</Button>} main={<Button kind="primary" disabled={!x} onClick={() => go(2)}>Next</Button>} />
    : step === 2 ? <Foot row other={<Button onClick={() => go(1)}>Back</Button>} main={<Button kind="primary" disabled={!look.data} onClick={() => go(3)}>Next</Button>} />
    : <Foot row other={<Button disabled={busy} onClick={() => go(2)}>Back</Button>} main={<Button kind="primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : `Put on ${name}`}</Button>} />;
  const lose = look.data ? mains(c, look.data.losses) : [], gain = look.data ? mains(c, look.data.gains) : [];
  return (
    <Pop title="Change package" phone="page" width={800} onClose={onClose} busy={busy} step={{ now: step, of: 3 }} footer={footer}>
      {step === 1 ? (
        <>
          {c.levels.length ? null : <p className="flex items-start gap-2.5 rounded-[14px] bg-[#fffbeb] px-4 py-3 text-[#92400e]"><Icon name="info" />{(c.serviceLines ?? []).includes('rush_delivery') ? 'Delivery has no packages yet, so a company that has it can’t pay for each service.' : 'Starter, Standard and Complete show here once they are live for every service this company has.'}</p>}
          <div role="radiogroup" aria-label="Package" className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {choices.map((y) => {
              const on = pick === y.id, here = isNowOn(c, y), n = new Set(y.packs.flatMap((p) => mainOnly(c.features, p.features))).size;
              return (
                <button key={y.id} type="button" role="radio" aria-checked={on} disabled={here} onClick={() => setPick(y.id)} className={cx('fa-card flex min-h-[110px] flex-col overflow-hidden text-left disabled:cursor-default', on && '!border-[#0d9488] ring-[3px] ring-[#0d9488]')}>
                  <MiniLid name={y.name} staffOnly={y.staff} custom={y.packs[0]?.level === 'custom'} big className="w-full !rounded-none" />
                  <span className="flex flex-1 flex-col gap-2 p-4">
                    {y.packs.map((p) => <span key={p.id} className="text-[15px] font-bold text-[#0f172a]">{y.packs.length > 1 && p.serviceLine ? <span className="block text-[13px] font-semibold text-[#475569]">{SERVICE_NAME[p.serviceLine]}</span> : null}{priceOfPack(p)}</span>)}
                    <span className="text-[14px] text-[#475569]">{many(n, 'feature')}</span>
                    <span className="flex flex-wrap gap-1.5">{here ? <StateChip is="package" word="Now" /> : y.staff ? <StateChip is="staff" /> : null}{on ? <StateChip is="on" word="Picked" /> : null}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </>
      ) : step === 2 ? (
        <>
          {top}
          {look.error ? <Problem say={look.error} /> : !look.data ? <Waiting /> : <LoseAndGain lose={lose} gain={gain} out={look.data} />}
        </>
      ) : x ? (
        <>
          {top}
          <div className="grid items-start gap-6 md:grid-cols-2">
            <div className="space-y-5">
              {x.packs.map((p) => (
                <fieldset key={p.id} className="space-y-4">
                  {x.packs.length > 1 && p.serviceLine ? <legend className="text-[16px] font-bold text-[#0f172a]">{SERVICE_NAME[p.serviceLine]}</legend> : null}
                  <MoneyField label={p.charged === 'flat' ? 'Price, a month' : 'Price for each vehicle, a month'} value={of(p).price} onChange={(v) => put(p, { price: v })} error={bad[`price${lineKey(p)}`] ?? fieldError('priceMinor')} note={`Package price ${p.priceMinor === null ? 'not set yet' : priceOfPack(p)}`} />
                  <MoneyField label="Smallest monthly bill" value={of(p).min} onChange={(v) => put(p, { min: v })} error={bad[`min${lineKey(p)}`] ?? fieldError('minChargeMinor')} />
                </fieldset>
              ))}
              {own.length ? <TextField label="Why a different price?" value={why} onChange={(v) => { setWhy(v); setBad({}); }} error={bad.why ?? fieldError('why')} /> : null}
            </div>
            {look.error ? <Problem say={look.error} /> : shown?.then ? <div className={cx(!fresh && 'opacity-50')} aria-busy={!fresh}><Bill total={shown.then} reads={c.extraReads} foot={<div className="mt-2">{shown.picked && shown.startsOn ? <StateChip is="waiting" word={`From ${dayWords(shown.startsOn)}`} /> : shown.dueOn ? <StateChip is="waiting" word={`From ${dayWords(shown.dueOn)}`} /> : <StateChip is="now" />}</div>} /></div> : <Waiting />}
          </div>
          <Problem say={error} />
        </>
      ) : null}
    </Pop>
  );
}
function LoseAndGain({ lose, gain, out }: { lose: Named[]; gain: Named[]; out: CompanyAnswer }) {
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        <div className={cx('space-y-3 rounded-[18px] p-4', lose.length ? 'bg-[#fff1f2]' : 'bg-[#f8fafc]')}><SmallHead>They lose</SmallHead>{lose.length ? <FeaturePills list={lose} /> : <p>Nothing</p>}</div>
        <div className={cx('space-y-3 rounded-[18px] p-4', gain.length ? 'bg-[#ecfdf5]' : 'bg-[#f8fafc]')}><SmallHead>They gain</SmallHead>{gain.length ? <FeaturePills list={gain} /> : <p>Nothing new</p>}</div>
      </div>
      <WaitsBox waits={out.waitsFor} losses={out.losses} due={out.dueOn} />
      {lose.length ? <SafeLine /> : null}
    </>
  );
}

/* ── More time to choose, after the free days ─────────────────────────────────── */

function MoreTime({ c, change, onClose, onDone }: Shared) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Jamaica' });
  const after = [today, c.trial?.until ?? today].sort()[1];
  const min = new Date(new Date(`${after}T12:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10);
  const [until, setUntil] = useState(''), [why, setWhy] = useState(''), [bad, setBad] = useState<{ until?: string; why?: string }>({});
  const { busy, error, fieldError, run } = useBusy();
  const save = () => {
    const b = { ...(until >= min ? {} : { until: `Pick a day after ${dayWords(after)}.` }), ...(why.trim() ? {} : { why: 'Say why.' }) };
    setBad(b);
    if (Object.keys(b).length) return;
    void run(async () => {
      await change('company_more_time', { until, why: why.trim(), stamp: c.stamp }, c.organizationId);
      toast.success(`${c.name} has until ${dayWords(until)}`);
      onDone();
    });
  };
  return (
    <Pop title="Give more time" lead={<IconBadge icon="more_time" tone="teal" />} onClose={onClose} busy={busy} footer={<Foot row other={<Button disabled={busy} onClick={onClose}>Cancel</Button>} main={<Button kind="primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Give more time'}</Button>} />}>
      <p>{`${c.name} can change things until the end of that day. Then it’s look only, until they choose a package.`}</p>
      <DateField label="Until" min={min} value={until} onChange={(v) => { setUntil(v); setBad({}); }} error={bad.until ?? fieldError('until')} />
      <TextField label="Why?" value={why} onChange={(v) => { setWhy(v); setBad({}); }} error={bad.why ?? fieldError('why')} />
      <Problem say={error} />
    </Pop>
  );
}

/* ── Add a service, or take one off ───────────────────────────────────────────── */

function ChangeLine({ c, change, kind, line, onClose, onDone }: Shared & { kind: 'line_add' | 'line_remove'; line: ServiceLine }) {
  const phone = useIsPhone();
  const adding = kind === 'line_add', action = adding ? 'company_line_add' : 'company_line_remove', service = SERVICE_NAME[line];
  const look = useLook<CompanyAnswer>(() => change<CompanyAnswer>(action, { line, stamp: c.stamp, preview: true }, c.organizationId));
  const { busy, error, run } = useBusy();
  const save = () => void run(async () => {
    const out = await change<CompanyAnswer>(action, { line, stamp: c.stamp }, c.organizationId);
    toast.success(out.dueOn ? `${service} ${adding ? 'is added' : 'comes off'} from ${dayWords(out.dueOn)}` : adding ? `${service} is added` : `${service} is off`);
    onDone();
  });
  const d = look.data;
  return (
    <Pop title={adding ? `Add ${service}?` : `Take off ${service}?`} phone="page" width={800} lead={<span className="flex items-center gap-2"><IconBadge icon={SERVICE_ICON[line]} tone={adding ? 'teal' : 'rose'} /><CompanyAvatar id={c.organizationId} name={c.name} size={48} /></span>} onClose={onClose} busy={busy}
      footer={<Foot row={phone} other={<Button disabled={busy} onClick={onClose}>{adding ? 'Cancel' : `Keep ${service}`}</Button>} main={<Button kind={adding ? 'primary' : 'dangerSolid'} disabled={busy || !d} onClick={save}>{busy ? 'Saving…' : adding ? `Add ${service}` : 'Take it off'}</Button>} />}>
      {look.error ? <Problem say={look.error} /> : !d ? <Waiting /> : (
        <div className="grid items-start gap-6 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <div className="space-y-5"><LoseAndGain lose={mains(c, d.losses)} gain={mains(c, d.gains)} out={d} /></div>
          {d.then ? <Bill title="What it will come to" total={d.then} reads={c.extraReads} /> : null}
        </div>
      )}
      <Problem say={error} />
    </Pop>
  );
}

/* ── Add a feature, as an extra or free ───────────────────────────────────────── */

const tomorrow = () => new Date(Date.now() + 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Jamaica' });
function AddFeature({ c, change, start, onClose, onDone, to }: Shared & { start?: string }) {
  const phone = useIsPhone();
  const losing = new Set(c.losing.map((l) => l.key));
  const list = c.features.filter((f) => f.partOf === null && (f.state !== 'on' || losing.has(f.key)) && f.key !== 'base');
  const [pick, setPick] = useState(start ?? '');
  const [how, setHow] = useState<'extra' | 'free'>('extra');
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [end, setEnd] = useState<'date' | 'none'>('date');
  const [until, setUntil] = useState('');
  const [why, setWhy] = useState('');
  const [bad, setBad] = useState<Record<string, string>>({});
  const { busy, error, fieldError, run } = useBusy();
  const f = c.features.find((x) => x.key === pick);
  const comes = (f?.needs ?? []).filter((k) => k !== pick && k !== 'base').map((k) => c.features.find((x) => x.key === k)).filter((x): x is CompanyFeatureRow => !!x);
  const all = f ? [f, ...comes] : [];
  const blocked = all.find((x) => x.takenAway);
  const priceOf = (x: CompanyFeatureRow) => prices[x.key] ?? fromMinor(x.listPriceMinor);
  const save = () => {
    if (!f) return;
    const b: Record<string, string> = {};
    if (how === 'extra') for (const x of all) if (toMinor(priceOf(x)) === undefined) b[x.key] = BAD_MONEY;
    if (how === 'free' && end === 'date' && !until) b.until = 'Pick the last day.';
    if (how === 'free' && !why.trim()) b.why = 'Say why it’s free.';
    setBad(b);
    if (Object.keys(b).length) return;
    void run(async () => {
      await change('company_add', { feature: f.key, stamp: c.stamp, how, ...(how === 'extra' ? { priceMinor: toMinor(priceOf(f)), prices: Object.fromEntries(comes.map((x) => [x.key, toMinor(priceOf(x))])) } : { endsOn: end === 'date' ? until : null, why: why.trim() }) }, c.organizationId);
      toast.success(all.length > 1 ? `${all.map((x) => x.name).join(' and ')} added` : `${f.name} added`);
      onDone();
    });
  };
  return (
    <Pop title="Add a feature" phone="page" width={680} lead={<CompanyAvatar id={c.organizationId} name={c.name} size={48} />} onClose={onClose} busy={busy}
      footer={<Foot other={phone ? null : <Button disabled={busy} onClick={onClose}>Cancel</Button>} main={<Button kind="primary" disabled={busy || !f || !!blocked} onClick={save}>{busy ? 'Adding…' : all.length === 2 ? 'Add both' : all.length > 2 ? `Add all ${all.length}` : 'Add'}</Button>} />}>
      <div className="grid grid-cols-3 gap-2.5 md:grid-cols-4" role="radiogroup" aria-label="Feature">
        {list.map((x) => {
          const on = x.key === pick;
          return (
            <button key={x.key} type="button" role="radio" aria-checked={on} disabled={x.takenAway} onClick={() => { setPick(x.key); setBad({}); }} className={cx('flex min-h-[104px] flex-col items-center justify-center gap-2 rounded-[16px] border-2 bg-white px-1.5 text-center text-[13px] font-semibold text-[#0f172a] disabled:opacity-50 md:text-[14px]', on ? 'border-[#0d9488] bg-[#f0fdfa]' : 'border-[#e2e8f0] hover:border-[#cbd5e1]')}>
              <FeatureIcon feature={x.key} size={40} />
              <span className="leading-[17px]">{shortName(x.key, x.name)}</span>
              {x.takenAway ? <span className="text-[12px] text-[#be123c]">Taken away</span> : null}
            </button>
          );
        })}
        <button type="button" onClick={() => to({ kind: 'reads' })} className="flex min-h-[104px] flex-col items-center justify-center gap-2 rounded-[16px] border-2 border-[#e2e8f0] bg-white px-1.5 text-center text-[13px] font-semibold text-[#0f172a] hover:border-[#cbd5e1] md:text-[14px]"><FeatureIcon feature="reads" size={40} />Photo reads</button>
      </div>
      {f ? (
        <>
          {comes.length ? <div className="space-y-2.5 rounded-[18px] bg-[#eef2ff] p-4"><p className="flex items-center gap-2 font-bold text-[#0f172a]"><Icon name="link" />Comes with it</p><FeaturePills list={comes} /></div> : null}
          {blocked ? <Problem say={`${blocked.name} is taken away from everyone. Bring it back in Features first.`} /> : null}
          {f.why === 'service' ? <p className="flex items-start gap-2.5 rounded-[14px] bg-[#fffbeb] px-4 py-3 text-[#92400e]"><Icon name="info" />This company isn’t set up for Rental yet. Add Rental to its services too.</p> : null}
          <Choices label="How" value={how} onChange={setHow} options={[{ id: 'extra', label: 'As an extra', icon: 'add_circle' }, { id: 'free', label: 'Give free', icon: 'redeem' }]} />
          {how === 'extra' ? (
            <div className="grid gap-4 md:grid-cols-2">{all.map((x) => <MoneyField key={x.key} label={`${x.name}${CHARGE[x.chargedBy].field}, a month`} value={priceOf(x)} onChange={(v) => { setPrices({ ...prices, [x.key]: v }); setBad({}); }} error={bad[x.key]} />)}</div>
          ) : (
            <div className="space-y-4">
              <Choices label="Free until" value={end} onChange={setEnd} options={[{ id: 'date', label: 'Until a day', icon: 'event' }, { id: 'none', label: 'No end date', icon: 'all_inclusive' }]} />
              {end === 'date' ? <Labelled label="Free until" error={bad.until ?? fieldError('endsOn')}>{(a) => <input {...a} type="date" min={tomorrow()} value={until} onChange={(e) => { setUntil(e.target.value); setBad({}); }} className="h-[52px] w-full rounded-[14px] border border-[#cbd5e1] bg-white px-4 text-[15px] text-[#0f172a] md:h-12" />}</Labelled> : null}
              <TextField label="Why?" value={why} onChange={(v) => { setWhy(v); setBad({}); }} error={bad.why ?? fieldError('why')} />
            </div>
          )}
        </>
      ) : null}
      <Problem say={error} />
    </Pop>
  );
}

/* ── More photo reading ──────────────────────────────────────────────────────── */

function MoreReads({ c, change, start, onClose, onDone }: Shared & { start?: number }) {
  const began = start ?? c.extraReads;
  const known = ['0', '500', '1000'];
  const [pick, setPick] = useState(known.includes(String(began)) ? String(began) : 'other');
  const [other, setOther] = useState(known.includes(String(began)) ? '' : String(began));
  const [price, setPrice] = useState(fromMinor(c.extraReadsPriceMinor));
  const [bad, setBad] = useState<Record<string, string>>({});
  const { busy, error, fieldError, run } = useBusy();
  const reads = pick === 'other' ? toCount(other) : Number(pick);
  const pack = Math.max(0, c.readsLimit - c.extraReads), limit = pack + (reads ?? 0);
  const save = () => {
    const b: Record<string, string> = {};
    if (reads === null) b.reads = 'Type how many.';
    if (reads && toMinor(price) === undefined) b.price = BAD_MONEY;
    setBad(b);
    if (Object.keys(b).length) return;
    void run(async () => { await change('company_reads', { reads, priceMinor: reads ? toMinor(price) : null, stamp: c.stamp }, c.organizationId); toast.success('Photo reads saved'); onDone(); });
  };
  const pct = (n: number) => `${limit ? Math.min(100, (n / limit) * 100) : 0}%`;
  return (
    <Pop title="More photo reading" lead={<FeatureIcon feature="reads" size={48} />} onClose={onClose} busy={busy} footer={<Foot other={<Button disabled={busy} onClick={onClose}>Cancel</Button>} main={<Button kind="primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button>} />}>
      <div>
        <p className="fa-nums mb-2 font-semibold text-[#0f172a]">{`${c.readsUsed.toLocaleString('en-US')} of ${limit.toLocaleString('en-US')} used this month`}</p>
        <div className="relative h-4 rounded-full bg-[#e2e8f0]" role="img" aria-label={`${c.readsUsed} of ${limit} used`}>
          <span className="fa-harbour absolute inset-y-0 left-0 rounded-full" style={{ width: pct(c.readsUsed) }} />
          {reads ? <span aria-hidden className="absolute -inset-y-1 w-[3px] rounded bg-[#0f172a]" style={{ left: pct(pack) }} /> : null}
        </div>
        {reads ? <p className="mt-2 text-[13px] text-[#64748b]">{`${pack.toLocaleString('en-US')} from the package`}</p> : null}
      </div>
      <div><p className="mb-2 text-[14px] font-semibold text-[#0f172a]">Extra reads a month</p><Choices label="Extra reads a month" columns={4} value={pick} onChange={(v) => { setPick(v); setBad({}); }} options={[{ id: '0', label: 'None' }, { id: '500', label: '500' }, { id: '1000', label: '1,000' }, { id: 'other', label: 'Other' }]} /></div>
      {pick === 'other' ? <NumberField label="How many more" value={other} onChange={(v) => { setOther(v); setBad({}); }} error={bad.reads ?? fieldError('reads')} /> : null}
      {reads !== 0 ? <MoneyField label="Price a month" value={price} onChange={(v) => { setPrice(v); setBad({}); }} error={bad.price ?? fieldError('priceMinor')} /> : null}
      <Problem say={error} />
    </Pop>
  );
}

/* ── One feature for this company ─────────────────────────────────────────────── */

function from(f: CompanyFeatureRow, c: CompanyPlan): { chip: React.ReactNode; words: string | null } {
  const by = f.by ? `${f.by}` : '';
  switch (f.why) {
    case 'always': return { chip: <StateChip is="package" word="Always in" />, words: null };
    case 'package': return { chip: <StateChip is="package" />, words: null };
    case 'extra': return { chip: <StateChip is="extra" />, words: extraPrice(f.priceMinor, f.chargedBy) };
    case 'free': return { chip: <StateChip is="free" word={f.endsOn ? `Free until ${dayWords(f.endsOn)}` : undefined} />, words: [f.reason, by].filter(Boolean).join(', ') || null };
    case 'turned_off': return { chip: <StateChip is="turned_off" />, words: [f.reason, by].filter(Boolean).join(', ') || null };
    case 'taken_away': return { chip: <StateChip is="taken" />, words: 'Taken away from every company.' };
    case 'service': return { chip: null, words: 'This company isn’t set up for Rental yet.' };
    case 'needs': { const missing = f.needs.filter((k) => k !== f.key).map((k) => c.features.find((x) => x.key === k)?.name).filter(Boolean); return { chip: null, words: missing.length ? `In their plan, but it needs ${missing.join(' and ')}.` : 'In their plan, but something it needs is off.' }; }
    default: return { chip: null, words: 'Not in their plan.' };
  }
}

function OneFeature({ c, f, change, onClose, onDone, to }: Shared & { f: CompanyFeatureRow }) {
  const parts = f.state === 'on' ? c.features.filter((x) => x.partOf === f.key) : [];
  const was = useMemo(() => Object.fromEntries(parts.map((x) => [x.key, x.state === 'on'])), [c.stamp]); // eslint-disable-line react-hooks/exhaustive-deps -- the parts only change with the company's stamp
  const [on, setOn] = useState<Record<string, boolean>>(was);
  const [why, setWhy] = useState('');
  const [bad, setBad] = useState<string | null>(null);
  const { busy, error, run } = useBusy();
  const moved = parts.filter((x) => on[x.key] !== was[x.key]);
  const needsWhy = moved.some((x) => !on[x.key] || x.kind !== 'off');
  const origin = from(f, c);
  const save = () => {
    if (needsWhy && !why.trim()) return setBad('Say why.');
    void run(async () => {
      let stamp = c.stamp;
      for (const x of moved) {
        const say = { feature: x.key, stamp, why: why.trim() };
        const out = on[x.key] ? (x.kind === 'off' ? await change<CompanyAnswer>('company_on', say, c.organizationId) : await change<CompanyAnswer>('company_add', { ...say, how: 'free' }, c.organizationId)) : await change<CompanyAnswer>('company_off', say, c.organizationId);
        stamp = out.stamp;
      }
      toast.success(`${f.name} is saved`);
      onDone();
    });
  };
  const turnOn = () => void run(async () => { await change('company_on', { feature: f.key, stamp: c.stamp }, c.organizationId); toast.success(`${f.name} is back on`); onDone(); });
  const extra = f.kind === 'extra' || f.kind === 'free';
  const danger = f.key === 'base' || f.state !== 'on' ? null : <Button change kind="danger" disabled={busy} onClick={() => to({ kind: extra ? 'remove' : 'off', feature: f.key })}>{extra ? 'Take off their plan' : `Turn off ${f.name}`}</Button>;
  const main = f.kind === 'off' ? <Button change kind="primary" disabled={busy} onClick={turnOn}>{busy ? 'One moment…' : 'Turn back on'}</Button>
    : f.state !== 'on' && !f.takenAway ? <Button change kind="primary" onClick={() => to({ kind: 'add', feature: f.key })}>Add it</Button>
    : parts.length ? <Button change kind="primary" disabled={busy || !moved.length} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button> : null;
  return (
    <Pop title={f.name} lead={<FeatureIcon feature={f.key} size={56} />} onClose={onClose} busy={busy} footer={<Foot left={danger} other={<Button disabled={busy} onClick={onClose}>{main ? 'Cancel' : 'Close'}</Button>} main={main} />}>
      <div className="flex flex-wrap gap-2">{<StateChip is={f.state} />}{origin.chip}{f.paused ? <StateChip is="paused" /> : null}</div>
      {origin.words ? <p>{origin.words}</p> : null}
      {parts.length ? (
        <div>
          <SmallHead>{`Inside ${f.name}`}</SmallHead>
          <div className="mt-1 divide-y divide-[#e2e8f0]">{parts.map((x) => <div key={x.key} className="flex items-center justify-between gap-3 py-1"><span className="font-semibold text-[#0f172a]">{x.name}{x.takenAway ? <span className="block text-[13px] text-[#be123c]">Taken away from everyone</span> : null}</span><PartSwitch x={x} on={on[x.key]} set={(v) => { setOn({ ...on, [x.key]: v }); setBad(null); }} /></div>)}</div>
        </div>
      ) : null}
      {needsWhy ? <TextField label="Why?" value={why} onChange={(v) => { setWhy(v); setBad(null); }} error={bad} /> : null}
      <Problem say={error} />
    </Pop>
  );
}
function PartSwitch({ x, on, set }: { x: CompanyFeatureRow; on: boolean; set: (v: boolean) => void }) {
  return <Switch label={x.name} on={on} disabled={x.takenAway} onChange={set} />;
}

/** Turn a feature off, or take an extra off their plan. What else goes, and when, is worked out first. */
function LoseFeature({ c, f, kind, change, onClose, onDone }: Shared & { f: CompanyFeatureRow; kind: 'off' | 'remove' }) {
  const action = kind === 'off' ? 'company_off' : 'company_remove';
  const look = useLook<CompanyAnswer>(() => change<CompanyAnswer>(action, { feature: f.key, stamp: c.stamp, why: 'Checking', preview: true }, c.organizationId));
  const [why, setWhy] = useState('');
  const [bad, setBad] = useState<string | null>(null);
  const { busy, error, run } = useBusy();
  const also = look.data ? mains(c, look.data.losses).filter((l) => l.key !== f.key && c.features.find((x) => x.key === l.key)?.partOf === null) : [];
  const stays = kind === 'remove' && look.data && !look.data.losses.length;
  const verb = kind === 'off' ? 'Turn off' : 'Take off';
  const save = () => (why.trim() ? void run(async () => {
    const out = await change<CompanyAnswer>(action, { feature: f.key, stamp: c.stamp, why: why.trim() }, c.organizationId);
    toast.success(out.dueOn ? `${f.name} goes from ${dayWords(out.dueOn)}` : `${f.name} is off`);
    onDone();
  }) : setBad('Say why.'));
  return (
    <Pop title={kind === 'off' ? `Turn off ${f.name}?` : `Take ${f.name} off their plan?`} lead={<span className="flex items-center gap-2"><IconBadge icon="block" tone="rose" /><CompanyAvatar id={c.organizationId} name={c.name} size={48} /></span>} onClose={onClose} busy={busy}
      footer={<Foot other={<Button disabled={busy} onClick={onClose}>{`Keep ${f.name}`}</Button>} main={<Button kind="dangerSolid" disabled={busy || !look.data} onClick={save}>{busy ? 'One moment…' : also.length === 0 ? verb : also.length === 1 ? `${verb} both` : `${verb} all ${also.length + 1}`}</Button>} />}>
      {look.error ? <Problem say={look.error} /> : !look.data ? <Waiting /> : (
        <>
          {also.length ? (
            <div className="space-y-2.5">
              <SmallHead>{also.length === 1 ? `${also[0].name} goes too` : 'These go too'}</SmallHead>
              <div className="flex flex-wrap items-center gap-2"><FeaturePills list={[{ key: f.key, name: f.name }]} /><Icon name="link" className="text-[#94a3b8]" /><FeaturePills list={also} /></div>
            </div>
          ) : null}
          {stays ? <p>{`Their package has ${f.name}, so it stays on.`}</p> : <WaitsBox waits={look.data.waitsFor} losses={look.data.losses} due={look.data.dueOn} />}
          {stays ? null : <SafeLine />}
        </>
      )}
      <TextField label="Why?" value={why} onChange={(v) => { setWhy(v); setBad(null); }} error={bad} />
      <Problem say={error} />
    </Pop>
  );
}
