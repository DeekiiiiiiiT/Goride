/** Choose a package: only their services, and what each comes to for their own vehicles (screen F2). */
import React, { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { btn, headingFont, StateError, StateLoading } from '../components/money/moneyLook';
import { Chip } from '../components/settings/settingsLook';
import { useIsMobile } from '../components/ui/use-mobile';
import { cn } from '../components/ui/utils';
import { hasStopped, jmd, many, plainDay, SERVICE_NAME, shortName, today } from './planLook';
import { Lid, Sym, Tile } from './AskPlan';
import { CheckPlan, type Start } from './CheckPlan';
import { ContactSales } from './ContactSales';
import { useMine } from './PlanContext';
import type { Mine, PaidBy, PlanLevel } from './planClient';

const card = 'flex flex-col overflow-hidden rounded-[24px] border bg-white shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:bg-slate-900';

/** On a plan of their own. A late bill alone doesn't end it: they can still move to another one. */
const onPlan = (m: Mine) => (m.standing?.is === 'ok' || (m.standing?.why === 'late' && !m.standing.also)) && !hasStopped(m.stopsOn);
/** What a card offers: theirs already, waiting to start, or a button. */
export function offerOf(mine: Mine, p: PlanLevel, paidBy: PaidBy): { chip: string } | { say: string } {
  const t = mine.trial, pays = onPlan(mine);
  if (t?.level) return t.level === p.level && t.paidBy === paidBy ? { chip: 'You picked this' } : { say: `Choose ${p.name}` };
  if (!pays || t) return { say: `Choose ${p.name}` };
  if (mine.next && mine.next.level !== mine.level) {
    if (mine.next.level === p.level) return { chip: `Starts ${plainDay(mine.next.priceOn)}` };
    if (mine.level === p.level) return { say: `Keep ${p.name}` };
  }
  if (mine.level !== p.level) return { say: `Choose ${p.name}` };
  const running = mine.paidBy === 'year' && !!mine.yearFrom && mine.yearFrom <= today();
  const now: PaidBy = running && !mine.yearAgain ? 'month' : mine.paidBy ?? 'month';
  if (mine.stopsOn) return { say: `Keep ${p.name}` };
  // In a paid year, "monthly" is what comes after it, so only "another year" is a change.
  if (now === paidBy) return { chip: 'Your package' };
  return { say: paidBy === 'year' ? (running ? 'Pay for another year' : 'Pay yearly') : 'Pay monthly' };
}

export function ChoosePlan({ onBack }: { onBack: () => void }) {
  const phone = useIsMobile();
  const { data: mine, error, refetch } = useMine();
  const [paid, setPaid] = useState<PaidBy | null>(null);
  const [start, setStart] = useState<Start | null>(null);
  const [calling, setCalling] = useState(false);
  // The page has no tabs above it, so its way back and its name are there whatever happens.
  const top = phone ? null : <><button type="button" className={btn.secondary} onClick={onBack}><ArrowLeft className="h-5 w-5" aria-hidden />Your plan</button><h1 className="text-[28px] font-extrabold leading-[44px] tracking-[-0.02em] text-[#0b1026] lg:text-[36px] dark:text-slate-50" style={headingFont}>Choose a package</h1></>;
  const row = 'flex flex-wrap items-center gap-x-4 gap-y-4 lg:gap-x-5';
  if (!mine || !mine.canChoose) {
    return (
      <div className="space-y-6 md:pt-4" data-testid="choose-plan">
        {top ? <div className={row}>{top}</div> : null}
        {mine ? <p className="text-[16px] text-[#475569] dark:text-slate-300">Roam looks after your package. Contact Roam to change it.</p> : error ? <StateError title={(error as Error).message} onRetry={() => void refetch()} /> : <StateLoading />}
      </div>
    );
  }
  const levels = mine.levels ?? [];
  const paidBy: PaidBy = paid ?? mine.trial?.paidBy ?? mine.paidBy ?? 'month';
  const free = 12 - Math.max(0, ...levels.map((p) => p.monthsPaid));
  const called = mine.requests.some((r) => r.kind === 'custom' && r.state === 'asked');
  const names = new Map(mine.features.map((f) => [f.key, f.name]));
  return (
    <div className="relative isolate space-y-6 pb-4 md:space-y-8 md:pt-4" data-testid="choose-plan">
      <div aria-hidden className="absolute inset-x-0 top-0 -z-10 h-80 max-md:hidden md:-inset-x-4 rounded-t-[32px] bg-[linear-gradient(to_bottom,transparent,#f7f8fc),linear-gradient(90deg,#e0e7ff,#e0f2fe_50%,#fce7f3)] dark:hidden" />
      <div className={row}>
        {top}
        <div role="group" aria-label="How you pay" className="flex w-full rounded-full bg-white p-1.5 shadow-[inset_0_0_0_1px_#e9ecf5] md:ml-auto md:w-auto dark:bg-slate-900 dark:shadow-[inset_0_0_0_1px_#1e293b]">
          {(['month', 'year'] as const).map((k) => (
            <button key={k} type="button" aria-pressed={paidBy === k} onClick={() => setPaid(k)} className={cn('flex min-h-[48px] flex-1 flex-wrap items-center justify-center gap-x-1.5 rounded-full px-4 text-[15px] font-semibold md:min-h-[44px] md:flex-none md:px-5', paidBy === k ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white' : 'text-[#0b1026] dark:text-slate-200')}>
              {k === 'month' ? 'Monthly' : free > 0 ? `Yearly, ${many(free, 'month')} free` : 'Yearly'}
            </button>
          ))}
        </div>
      </div>
      <ul className="grid items-stretch gap-5 lg:grid-cols-3 lg:gap-6" aria-label="Packages">
        {levels.map((p, i) => {
          const below = levels[i - 1], more = below && below.features.every((f) => p.features.includes(f));
          const list = more ? p.features.filter((f) => !below.features.includes(f)) : p.features;
          const offer = offerOf(mine, p, paidBy), best = p.level === 'standard', theirs = onPlan(mine) && !mine.trial && mine.level === p.level && !('chip' in offer);
          return (
            <li key={p.level} aria-label={p.name} className={cn(card, best ? 'relative border-2 border-[#4f46e5] max-md:mt-2 max-md:overflow-visible' : 'border-[#eef0f6] dark:border-slate-800')}>
              {best && phone ? <span className="absolute -top-3.5 right-4 z-10 rounded-full bg-[#4f46e5] px-3 py-1 text-[13px] font-bold text-white">Best value</span> : null}
              <Lid name={p.name} centre className={best ? 'rounded-t-[22px]' : undefined} />
              <div className="flex flex-1 flex-col gap-4 p-5 md:p-6">
                <div>
                  <p className="text-[32px] font-extrabold leading-9 tabular-nums text-[#0b1026] dark:text-slate-50" style={headingFont}>{`${jmd(paidBy === 'year' ? p.yearMinor : p.monthMinor)} a ${paidBy}`}</p>
                  {(best && !phone) || theirs ? <p className="mt-2 flex flex-wrap items-center gap-2">{best && !phone ? <span className="rounded-full bg-[#e0e7ff] px-3 py-1 text-[13px] font-bold text-[#4338ca] dark:bg-indigo-950 dark:text-indigo-200">Best value</span> : null}{theirs ? <Chip tone="emerald" icon={<Sym name="check" className="!text-[16px]" />}>Your package</Chip> : null}</p> : null}
                  <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 md:block">
                  <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{`For your ${many(mine.total?.cars ?? 0, 'car')}`}</p>
                  {p.prices.map((x) => <p key={x.serviceLine} className="text-[14px] leading-5 text-[#475569] dark:text-slate-300">{`${p.prices.length > 1 ? `${SERVICE_NAME[x.serviceLine]}, ` : ''}${jmd(x.priceMinor)} a car a month`}</p>)}
                  </div>
                </div>
                <p className="text-[15px] leading-6 text-[#475569] dark:text-slate-300">{p.words}</p>
                <div className="flex-1">
                  {more ? <p className="mb-3 text-[14px] font-semibold text-[#475569] dark:text-slate-300">{`Everything in ${below.name}, plus`}</p> : null}
                  <ul className="space-y-2.5 md:space-y-3" aria-label={`In ${p.name}`}>{list.map((f) => <li key={f} className="flex items-center gap-3 text-[15px] font-semibold text-[#0b1026] max-md:rounded-xl max-md:border max-md:border-[#eef0f6] max-md:bg-[#f7f8fc] max-md:p-2.5 dark:text-slate-100 dark:max-md:border-slate-800 dark:max-md:bg-slate-800/60"><Tile feature={f} size={phone ? 36 : 40} />{shortName(f, names.get(f) ?? f)}</li>)}</ul>
                </div>
                <div className="flex min-h-[48px] items-center justify-center">
                  {'chip' in offer ? <Chip tone="emerald" icon={<Sym name="check" className="!text-[16px]" />}>{offer.chip}</Chip> : <button type="button" className={cn(best ? btn.primary : btn.secondary, 'w-full')} onClick={() => setStart({ kind: 'choose', level: p.level, name: p.name, paidBy })}>{offer.say}</button>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <section aria-label="Custom" className={cn(card, 'border-[#eef0f6] dark:border-slate-800')}>
        <Lid name="Custom" centre />
        <div className="flex flex-col gap-4 p-5 md:flex-row md:items-center md:p-6">
          <p className="text-[15px] leading-6 text-[#475569] md:text-[17px] dark:text-slate-300">50 cars or more, more than one company, or something special</p>
          <div className="flex justify-center md:ml-auto">{called ? <Chip tone="amber" icon={<Sym name="schedule" className="!text-[16px]" />}>Asked</Chip> : <button type="button" className={cn(btn.secondary, 'max-md:w-full')} onClick={() => setCalling(true)}>Contact sales</button>}</div>
        </div>
      </section>
      {start ? <CheckPlan mine={mine} start={start} onClose={() => setStart(null)} onDone={() => { setStart(null); onBack(); }} /> : null}
      {calling ? <ContactSales mine={mine} onClose={() => setCalling(false)} /> : null}
    </div>
  );
}
