/** One company's Plan tab (screens 12 and 13). */
import React, { useState } from 'react';
import { toast } from 'sonner';
import { Button, cx, EmptyState, ErrorState, Icon, LoadingRows, useViewOnly, ViewOnlyProvider } from '../revamp/ui';
import { useIsPhone } from '../revamp/phoneBar';
import { dayWords, hasStopped, jmd, many, NO_PRICE, packName, perVehicle, planName, SERVICE_ICON, SERVICE_NAME, shortName, weekWords } from '../../plan/planLook';
import { isLineLevel, PlanError, useChange, usePlans, type CompanyLine, type CompanyFeatureRow, type CompanyPlan, type FeaturesAnswer, type PackagesAnswer, type ServiceLine, type WaitingChange } from './packagesApi';
import { Bill, ConfirmPop, FeatureIcon, Foot, IconBadge, MiniLid, PhoneFoot, Pop, SmallHead, StateChip, Toolbox } from './packagesUi';
import { CompanyDo, type CompanyJob } from './CompanyDo';
import { CompanyBills } from './BillsTab';
import { AskedToCall, customFor, customWords } from './CustomPackage';
import type { Go } from './PackagesPage';

export function CompanyPlanTab({ token, orgId, go, showName, onBack }: { token: string; orgId: string; go: Go; showName?: boolean; onBack?: () => void }) {
  const phone = useIsPhone();
  const mayNot = useViewOnly();
  const read = usePlans<CompanyPlan>(token, 'company', { organizationId: orgId });
  const packages = usePlans<PackagesAnswer>(token, 'packages'), features = usePlans<FeaturesAnswer>(token, 'features');
  const [job, setJob] = useState<CompanyJob | null>(null);
  const [cancel, setCancel] = useState<WaitingChange | null>(null);
  const [past, setPast] = useState(false);
  const change = useChange(token);
  const c = read.data;
  if (!c) return read.error ? /couldn't find/i.test(read.error) ? <EmptyState icon="home_repair_service" title="Packages aren’t for this company" /> : <ErrorState title={read.error} onRetry={read.reload} /> : <LoadingRows rows={6} />;
  const viewOnly = mayNot || !c.canChange;
  const main = c.features.filter((f) => f.partOf === null);
  const going = new Map(c.losing.map((l) => [l.key, l.due_on]));
  const inBox = main.filter((f) => f.state === 'on' && f.kind !== 'extra' && f.kind !== 'free');
  const extras = main.filter((f) => f.state === 'on' && (f.kind === 'extra' || f.kind === 'free'));
  const rest = main.filter((f) => f.state !== 'on');
  const open = (f: CompanyFeatureRow) => setJob({ kind: 'feature', feature: f.key });
  const move = c.changes.find((x) => x.kind === 'package');
  const name = planName(c.package.name, c.lines);
  const byLine = isLineLevel(c.level);
  const sales = c.requests.find((r) => r.kind === 'custom'), others = c.requests.filter((r) => r.kind !== 'custom');
  const makeCustom = <Button change icon="star" className="w-full md:w-auto" disabled={!packages.data} onClick={() => go(customFor(packages.data?.packages, orgId, sales?.id))}>{customWords(packages.data?.packages, orgId)}</Button>;
  const saved = () => { setJob(null); setCancel(null); read.reload(); packages.reload(); };

  const tile = (f: CompanyFeatureRow) => {
    const due = going.get(f.key);
    return (
      <button key={f.key} type="button" onClick={() => open(f)} className="flex min-h-[64px] w-full flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[16px] border border-[#e2e8f0] bg-white p-2.5 text-left transition-shadow hover:shadow-md">
        <FeatureIcon feature={f.key} size={40} />
        <span className={cx('flex-1 text-[15px] font-bold leading-5 text-[#0f172a]', due ? 'min-w-[104px]' : 'min-w-0')}>{shortName(f.key, f.name)}</span>
        {due ? <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#b45309]"><Icon name="schedule" className="text-[20px]" />{dayWords(due)}</span> : f.paused ? <StateChip is="paused" /> : f.kind === 'extra' ? <StateChip is="extra" /> : f.kind === 'free' ? <StateChip is="free" /> : <><Icon name="check_circle" fill className="shrink-0 text-[20px] text-[#059669] max-md:!hidden" /><span className="sr-only">On</span></>}
        {due && f.kind === 'free' ? <StateChip is="free" /> : null}
      </button>
    );
  };
  const readsTile = c.extraReads > 0 ? (
    <button type="button" disabled={viewOnly} onClick={() => setJob({ kind: 'reads' })} className="flex min-h-[64px] w-full items-center gap-3 rounded-[16px] border border-[#e2e8f0] bg-white p-2.5 text-left hover:shadow-md">
      <FeatureIcon feature="reads" size={40} /><span className="text-[15px] font-bold leading-5 text-[#0f172a]">{`${c.extraReads.toLocaleString('en-US')} more photo reads`}</span>
    </button>
  ) : null;
  const note = (f: CompanyFeatureRow) => (f.state === 'view' ? <StateChip is="view" /> : f.why === 'turned_off' ? <StateChip is="turned_off" /> : f.why === 'taken_away' ? <StateChip is="taken" /> : null);

  const box = (
    <Toolbox name={name} staffOnly={c.package.staffOnly} custom={c.level === 'custom'} chip={<StateChip is={c.package.staffOnly ? 'staff' : 'package'} word={c.package.staffOnly ? undefined : 'Their package'} />}>
      <div className="p-4 md:p-5">
        <div className="grid grid-cols-1 gap-2.5 min-[380px]:grid-cols-2 lg:grid-cols-3">{inBox.map(tile)}</div>
        {extras.length || readsTile ? <div className="mt-5 rounded-[18px] bg-[#f8fafc] p-3.5"><SmallHead>Extras</SmallHead><div className="mt-2.5 grid grid-cols-1 gap-2.5 md:grid-cols-2">{extras.map(tile)}{readsTile}</div></div> : null}
      </div>
    </Toolbox>
  );
  const without = rest.length ? (
    <section>
      <SmallHead>Not in their plan</SmallHead>
      <div className="mt-2.5 grid grid-cols-2 gap-2.5 lg:grid-cols-3">
        {rest.map((f) => <button key={f.key} type="button" onClick={() => open(f)} className="flex min-h-[60px] flex-wrap items-center gap-2.5 rounded-[14px] border-[1.5px] border-dashed border-[#cbd5e1] bg-white/70 px-2.5 py-2 text-left text-[14px] font-semibold text-[#334155] hover:border-[#0d9488] hover:bg-white"><FeatureIcon feature={f.key} size={32} /><span className="min-w-0 flex-1 leading-[18px]">{shortName(f.key, f.name)}</span>{note(f)}</button>)}
      </div>
    </section>
  ) : null;
  const bill = (
    <div className="space-y-2">
      <Bill total={c.total} reads={c.extraReads}
        foot={<>
          {move ? <p className="fa-nums mt-1 text-[15px] font-semibold text-[#475569]">{`Then ${move.thenMinor === null ? NO_PRICE.toLowerCase() : jmd(move.thenMinor)}`}</p> : null}
          {c.lines.filter((l) => l.nextPriceOn).map((l) => <p key={l.packageId} className="mt-1 text-[14px] font-semibold text-[#475569]">{`${c.lines.length > 1 && l.serviceLine ? `${SERVICE_NAME[l.serviceLine]}: ` : ''}${priceOf(l, l.nextPriceMinor)} from ${dayWords(l.nextPriceOn!)}`}</p>)}
          {c.bills?.next ? <p className="fa-nums mt-1 text-[14px] font-semibold text-[#475569]">{`Next bill ${dayWords(c.bills.next.on)}, ${jmd(c.bills.next.minor)}`}</p> : null}
          {c.total.unpriced ? <p className="mt-1 text-[14px] font-semibold text-[#b45309]">{`${many(c.total.unpriced, 'extra has', 'extras have')} no price yet`}</p> : null}
          {c.lines.find((l) => l.priceWhy) ? <p className="mt-1 text-[14px] text-[#475569]">{`Own price: ${c.lines.find((l) => l.priceWhy)?.priceWhy}`}</p> : null}
        </>} />
    </div>
  );
  const money = c.bills?.any || (c.bills?.next && c.level !== 'staff') ? <CompanyBills token={token} org={orgId} company={c.name} stamp={c.stamp} go={go} onChanged={read.reload} /> : null;
  const missing = (['rideshare', 'rental'] as const).find((l) => !c.lines.some((x) => x.serviceLine === l));
  const services = byLine ? (
    <section className="fa-card space-y-3 p-4 md:p-5" aria-label="Services">
      <SmallHead>Services</SmallHead>
      {c.lines.map((l) => (
        <div key={l.packageId} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[16px] border border-[#e2e8f0] bg-white p-3">
          <span aria-hidden className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-[#ccfbf1] text-[#0f766e]"><Icon name={SERVICE_ICON[l.serviceLine!]} className="text-[24px]" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-bold text-[#0f172a]">{packName(l)}</p>
            <p className="fa-nums text-[14px] text-[#475569]">{`${many(c.total.lines.find((t) => t.serviceLine === l.serviceLine)?.vehicles ?? 0, 'vehicle')}, ${priceOf(l, l.priceMinor)}`}</p>
          </div>
          {c.lines.length > 1 && !move ? <Button change onClick={() => setJob({ kind: 'line_remove', line: l.serviceLine! })} aria-label={`Take off ${SERVICE_NAME[l.serviceLine!]}`}>Take off</Button> : null}
        </div>
      ))}
      {missing && !move ? <Button change icon="add" className="w-full" onClick={() => setJob({ kind: 'line_add', line: missing })}>{`Add ${SERVICE_NAME[missing]}`}</Button> : null}
      {c.total.vehicles >= 50 ? <p className="flex items-start gap-2.5 rounded-[14px] bg-[#eef2ff] px-4 py-3 font-semibold text-[#3730a3]"><Icon name="workspace_premium" />50 or more vehicles: offer Custom</p> : null}
      {c.total.vehicles >= 50 && !sales ? makeCustom : null}
    </section>
  ) : null;
  const names = { feature: (k: unknown) => c.features.find((f) => f.key === k)?.name ?? 'a feature', pack: (id: unknown) => { const p = packages.data?.packages.find((x) => x.id === id); return p ? packName(p) : 'another package'; } };
  const history = (
    <ul className="divide-y divide-[#e2e8f0]">
      {c.history.map((h, i) => <li key={`${h.at}${i}`} className="flex items-baseline justify-between gap-4 py-3"><span className="min-w-0 text-[15px] text-[#0f172a]"><span className="break-words">{said(h, names)}</span>{h.why ? <span className="block break-words text-[14px] text-[#64748b]">{h.why}</span> : null}</span><span className="shrink-0 text-[13px] text-[#64748b]">{dayWords(h.at)}</span></li>)}
      {c.history.some((h) => h.action === 'company_package') ? null : <li className="flex items-baseline justify-between gap-4 py-3 text-[15px] text-[#0f172a]"><span>{`Started on ${name}`}</span><span className="shrink-0 text-[13px] text-[#64748b]">{dayWords(c.startsAt)}</span></li>}
    </ul>
  );
  const big = (icon: string, label: string, onClick: () => void) => <button type="button" onClick={onClick} className="fa-card flex min-h-[60px] w-full items-center gap-3 px-4 text-left text-[16px] font-bold text-[#0f172a]"><Icon name={icon} className="text-[22px] text-[#0f766e]" />{label}<Icon name="chevron_right" className="ml-auto" /></button>;

  return (
    <ViewOnlyProvider value={viewOnly}>
      {showName && !phone ? <div className="mb-6 flex items-center gap-4"><Button icon="arrow_back" onClick={onBack}>Packages</Button><h1 className="fa-head text-[28px] font-extrabold text-[#0f172a]">{c.name}</h1></div> : null}
      <div className={cx('space-y-5', read.loading && 'opacity-70')} aria-busy={read.loading}>
        <Standing c={c} onMore={() => setJob({ kind: 'more_time' })} />
        {c.changes.map((x) => <WaitingCard key={x.id} x={x} c={c} onCancel={() => setCancel(x)} />)}
        {c.oldWeeks.length ? (
          <section className="fa-card flex flex-wrap items-center gap-4 border-l-4 !border-l-[#0ea5e9] p-4">
            <span aria-hidden className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] bg-[#e0f2fe] text-[#0369a1]"><Icon name="account_balance_wallet" className="text-[24px]" /></span>
            <div className="min-w-0 flex-1 basis-[180px]"><p className="font-bold text-[#0f172a]">{`${many(new Set(c.oldWeeks.map((w) => w.week)).size, 'old week')} still to be paid`}</p>{c.oldWeeks.slice(0, 5).map((w) => <p key={`${w.week}${w.driver}`} className="text-[14px] text-[#475569]">{`${weekWords(w.week)}: ${w.driver} is owed ${jmd(Math.round(Math.abs(w.amount) * 100))}`}</p>)}</div>
            <StateChip is="view" word="Pay and Close stay open" />
          </section>
        ) : null}
        {sales ? (
          <section className="fa-card flex flex-col gap-4 p-4 md:p-5" aria-label="Contact sales">
            <div className="flex flex-wrap items-center gap-3"><FeatureIcon feature="custom" size={44} /><p className="text-[16px] font-bold text-[#0f172a]">Contact sales</p>{sales.talkedAt ? <StateChip is="added" word={`Talked to, ${dayWords(sales.talkedAt)}`} /> : null}</div>
            <AskedToCall r={sales} />
            <div>{makeCustom}</div>
          </section>
        ) : null}
        {others.length ? <p className="flex items-center gap-2.5 rounded-[16px] bg-[#eef2ff] px-4 py-3 text-[15px] font-semibold text-[#3730a3]"><Icon name="inbox" />{`They asked for ${others.map((r) => r.what).join(', ')}`}</p> : null}
        {phone ? (
          <>
            {services}{box}{bill}{money}{without}
            {viewOnly ? null : big('add_circle', 'Add a feature', () => setJob({ kind: 'add' }))}
            {big('history', 'What changed', () => setPast(true))}
            {viewOnly ? null : <PhoneFoot><Button kind="primary" onClick={() => setJob({ kind: 'package' })}>Change package</Button></PhoneFoot>}
          </>
        ) : (
          <>
            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(270px,1fr)]">
              <div className="space-y-5">{services}{box}{without}{money}</div>
              <div className="space-y-4">{bill}<div className="flex flex-col gap-3"><Button change kind="primary" onClick={() => setJob({ kind: 'package' })}>Change package</Button><Button change onClick={() => setJob({ kind: 'add' })}>Add a feature</Button></div></div>
            </div>
            <section className="fa-card p-6"><h2 className="text-[18px] font-bold text-[#0f172a]">What changed</h2>{history}</section>
          </>
        )}
      </div>
      {past ? <Pop title="What changed" phone="page" onClose={() => setPast(false)} footer={<Foot main={<Button onClick={() => setPast(false)}>Close</Button>} />}>{history}</Pop> : null}
      {job && !read.loading ? <CompanyDo key={`${job.kind}${c.stamp}`} token={token} org={orgId} company={c} job={job} packages={packages} features={features} onClose={() => setJob(null)} onDone={saved} /> : null}
      {cancel && !read.loading ? (
        <ConfirmPop title="Cancel this change?" lead={<IconBadge icon="undo" tone="amber" />} yes="Cancel the change" no="Leave it" onClose={() => setCancel(null)} body={<p>{cancel.kind === 'package' ? `${c.name} stays as it is now.` : `${c.name} keeps ${cancel.featureName}.`}</p>}
          onYes={async () => {
            try { await change('company_cancel', { changeId: cancel.id, stamp: c.stamp }, orgId); } catch (e) { if (e instanceof PlanError && e.code === 'changed') { toast.error(e.message); setCancel(null); read.reload(); return; } throw e; }
            toast.success('The change is cancelled');
            saved();
          }} />
      ) : null}
    </ViewOnlyProvider>
  );
}

/** Free days, look only, a yearly plan or a stop, in one line. Nothing for a plain monthly plan. */
function Standing({ c, onMore }: { c: CompanyPlan; onMore: () => void }) {
  const t = c.trial, is = c.standing?.is, over = !!t && t.daysLeft === 0 && !t.level;
  const level = (l: string) => l.replace(/^./, (x) => x.toUpperCase());
  const [icon, title, tone]: [string, string, string] | [null, '', ''] = is === 'look_only' ? ['visibility', c.standing?.why === 'late' ? `Look only: ${c.bills && c.bills.late > 1 ? `${c.bills.late} bills are late` : 'a bill is late'}${c.standing.also === 'stopped' ? ', and they stopped their plan' : c.standing.also === 'pick' ? ', and no package chosen' : ''}` : c.standing?.why === 'stopped' ? 'Look only: they stopped their plan' : 'Look only: no package chosen', '#f59e0b']
    : c.bills?.late && c.bills.lateUntil ? ['receipt_long', `${c.bills.late > 1 ? `${c.bills.late} bills are` : 'A bill is'} late. Look only after ${dayWords(c.bills.lateUntil)}`, '#e11d48']
    : t?.level && t.startsOn ? ['event_available', `${level(t.level)} starts ${dayWords(t.startsOn)}`, '#10b981']
    : t && !over ? ['schedule', `${many(t.daysLeft, 'free day')} left, until ${dayWords(t.endsOn)}`, '#0ea5e9']
    : t ? ['schedule', `${t.free ? 'Free days are over' : 'No free days: this login had them before'}. Look only after ${dayWords(t.until)}`, '#f59e0b']
    : c.stopsOn ? ['event_busy', `${hasStopped(c.stopsOn) ? 'Stopped' : 'Stops'} on ${dayWords(c.stopsOn)}`, '#f59e0b']
    : c.paidBy === 'year' && c.yearTo ? ['event_available', `Yearly, until ${dayWords(c.yearTo)}${c.yearAgain ? ', then another year' : ''}`, '#10b981'] : [null, '', ''];
  if (!icon) return null;
  const more = c.moreTime.find((m) => !m.bill);
  return (
    <section className="fa-card flex flex-wrap items-center gap-x-4 gap-y-3 border-l-4 p-4" style={{ borderLeftColor: tone }} aria-label="Where they stand">
      <Icon name={icon} className="text-[26px]" />
      <div className="min-w-0 flex-1"><p className="text-[16px] font-bold text-[#0f172a]">{title}</p>{t?.level ? <p className="text-[14px] text-[#475569]">{`Picked by ${t.pickedBy}${t.paidBy === 'year' ? ', yearly' : ''}`}</p> : null}{t && more ? <p className="break-words text-[14px] text-[#475569]">{`More time until ${dayWords(more.until)}, by ${more.by}: ${more.why}`}</p> : null}</div>
      {over ? <Button change icon="more_time" className="w-full md:w-auto" onClick={onMore}>Give more time</Button> : null}
    </section>
  );
}

const priceOf = (l: CompanyLine, minor: number | null) => (l.charged === 'flat' && minor !== null ? `${jmd(minor)} a month` : perVehicle(minor));

function WaitingCard({ x, c, onCancel }: { x: WaitingChange; c: CompanyPlan; onCancel: () => void }) {
  const weeks = x.needsWeeks ? c.waitsFor.open : [], owing = x.needsWeeks ? c.waitsFor.driversOwing : 0;
  const when = x.stuck ?? (weeks.length ? `Waiting for ${many(weeks.length, 'week')} to close` : owing ? `Waiting for ${many(owing, 'driver')} to pay what they owe` : `On ${dayWords(x.dueOn)}`);
  if (x.kind === 'package') {
    const now = planName(c.package.name, c.lines), next = planName(x.package ?? '', (x.lines ?? []).map((serviceLine) => ({ serviceLine })));
    const comes = (x.lines ?? []).filter((l) => !c.lines.some((y) => y.serviceLine === l)), goes = x.level === c.level ? c.lines.map((l) => l.serviceLine).filter((l): l is ServiceLine => l !== null && !(x.lines ?? []).includes(l)) : [];
    return (
      <section className="fa-card space-y-3.5 border-l-4 !border-l-[#f59e0b] p-4 md:p-5" aria-label="Change waiting">
        <div className="flex flex-wrap items-center gap-3">
          <MiniLid big name={now} staffOnly={c.package.staffOnly} custom={c.level === 'custom'} className="md:min-w-[150px]" />
          {next === now || goes.length ? null : <><span aria-hidden className="pk-dots h-2 w-10" /><Icon name="arrow_forward" className="-ml-2 text-[22px] text-[#64748b]" /><MiniLid big name={next} staffOnly={!!x.packageStaffOnly} custom={x.level === 'custom'} className="md:min-w-[150px]" /></>}
          <Button change className="w-full md:ml-auto md:w-auto" onClick={onCancel}>Cancel this change</Button>
        </div>
        <p className="flex items-center gap-2 text-[17px] font-bold text-[#0f172a]"><Icon name="schedule" className="text-[#b45309]" />{when}</p>
        {goes.length || (comes.length && x.level === c.level) ? <p className="font-semibold text-[#0f172a]">{[...goes.map((l) => `${SERVICE_NAME[l]} comes off`), ...(x.level === c.level ? comes.map((l) => `${SERVICE_NAME[l]} is added`) : [])].join(', ')}</p> : null}
        {weeks.length ? <ul className="flex flex-wrap gap-2">{weeks.slice(0, 8).map((w) => <li key={w} className="flex min-h-[48px] items-center gap-3 rounded-[14px] border border-[#e2e8f0] px-3.5 font-semibold text-[#0f172a]">{weekWords(w)}<StateChip is="waiting" word="Open" /></li>)}</ul> : null}
        {x.losses.length ? <p className="text-[14px]">{`They lose ${x.losses.filter((l) => c.features.find((f) => f.key === l.key)?.partOf === null).map((l) => l.name).join(', ') || x.losses.map((l) => l.name).join(', ')}`}</p> : null}
        <p className="text-[14px] text-[#475569]">{c.priceStartsOn ? `New price from ${dayWords(c.priceStartsOn)}` : 'Old price stays until then'}</p>
      </section>
    );
  }
  const words = x.kind === 'free_ends' ? `Free ${x.featureName} ends ${dayWords(c.features.find((f) => f.key === x.feature)?.endsOn ?? x.dueOn)}` : x.kind === 'take_away' ? `${x.featureName} is taken away from everyone` : x.kind === 'remove' ? `${x.featureName} comes off their plan` : `${x.featureName} turns off`;
  return (
    <section className="fa-card flex flex-wrap items-center gap-3 border-l-4 !border-l-[#f59e0b] p-4" aria-label="Change waiting">
      <FeatureIcon feature={c.features.find((f) => f.key === x.feature)?.partOf ?? x.feature ?? ''} size={44} />
      <div className="min-w-0 flex-1"><p className="font-bold text-[#0f172a]">{words}</p>{x.kind === 'free_ends' && !weeks.length ? null : <p className="text-[14px] text-[#475569]">{when}</p>}</div>
      {x.kind === 'take_away' ? null : <Button change className="w-full md:w-auto" aria-label={`Cancel: ${words}`} onClick={onCancel}>Cancel</Button>}
    </section>
  );
}

function said(h: CompanyPlan['history'][number], n: { feature: (k: unknown) => string; pack: (id: unknown) => string }): string {
  const d = h.data;
  switch (h.action) {
    case 'company_package': return `${h.by} picked ${d.packageId ? n.pack(d.packageId) : String(d.level ?? '').replace(/^./, (x) => x.toUpperCase())}`;
    case 'company_line_add': return `${h.by} added ${SERVICE_NAME[String(d.line)] ?? 'a service'}`;
    case 'company_line_remove': return `${h.by} took off ${SERVICE_NAME[String(d.line)] ?? 'a service'}`;
    case 'company_add': return d.how === 'free' ? `${h.by} gave ${n.feature(d.feature)} free` : `${h.by} added ${n.feature(d.feature)}`;
    case 'company_off': return `${h.by} turned off ${n.feature(d.feature)}`;
    case 'company_on': return `${h.by} turned ${n.feature(d.feature)} back on`;
    case 'company_remove': return `${h.by} took off ${n.feature(d.feature)}`;
    case 'company_reads': return Number(d.reads) ? `${h.by} set ${Number(d.reads).toLocaleString('en-US')} more photo reads` : `${h.by} took off the extra photo reads`;
    case 'company_cancel': return `${h.by} cancelled a waiting change`;
    case 'company_more_time': return `${h.by} gave them until ${dayWords(String(d.until))}${d.billId ? ' for a bill' : ''}`;
    case 'bill_cancel': return `${h.by} cancelled a bill`;
    case 'bill_again': return `${h.by} made a cancelled bill again`;
    case 'back_to_monthly': return `${h.by} put them back to monthly`;
    case 'payment_add': return `${h.by} recorded ${jmd(Number(d.amountMinor))}, ${String(d.reference ?? '')}`;
    case 'payment_cancel': return `${h.by} cancelled a payment`;
    case 'happened': return d.kind === 'free_days' ? (Number(d.days) ? `Their ${many(Number(d.days), 'free day')} started` : 'They have to choose: free days already used') : d.level ? `Started on ${String(d.level).replace(/^./, (x) => x.toUpperCase())}` : 'A waiting change happened';
    case 'choose': return `${h.by} chose ${String(d.level ?? '').replace(/^./, (x) => x.toUpperCase())}${d.paidBy === 'year' ? ', yearly' : ''}`;
    case 'line_add': return `${h.by} added ${SERVICE_NAME[String(d.line)] ?? 'a service'}`;
    case 'line_remove': return `${h.by} took off ${SERVICE_NAME[String(d.line)] ?? 'a service'}`;
    case 'stop': return `${h.by} stopped the plan`;
    case 'keep': return `${h.by} kept the plan`;
    case 'request_no': return `${h.by} said no to a request`;
    case 'request_talked': return `${h.by} talked to them`;
    case 'custom_save': return `${h.by} saved their custom package ${String(d.name ?? '')}`.trim();
    default: return `${h.by} changed the plan`;
  }
}
