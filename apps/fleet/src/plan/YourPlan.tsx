/** Settings, Your plan: what they have, what it comes to, what they can add, and Roam's answers (screen 1). */
import React, { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { btn, headingFont, StateError, StateLoading } from '../components/money/moneyLook';
import { Chip, SCard } from '../components/settings/settingsLook';
import { cn } from '../components/ui/utils';
import { api } from '../services/api';
import { BellContent, BellItem, BellMenu, BellTrigger } from '../components/layout/BellMenu';
import { useIsMobile } from '../components/ui/use-mobile';
import { hasStopped, jmd, longDay, many, plainDay, SERVICE_NAME, shortName } from './planLook';
import { AskPlan, askedFor, Lid, Sym, Tile, wordsOf } from './AskPlan';
import { ContactSales } from './ContactSales';
import { CheckPlan, StopPlan, useAfterChange } from './CheckPlan';
import { MINE_KEY, useMine } from './PlanContext';
import { SumLines, sumLines, TornEdge } from './PlanSum';
import { askPlan, changePlan, type AskWhat, type Mine, type MineRequest, type PlanLine } from './planClient';

const h2 = 'mb-4 text-[20px] font-bold leading-7 text-[#0b1026] dark:text-slate-50';
const Asked = () => <Chip tone="amber" icon={<Sym name="schedule" className="!text-[16px]" />}>Asked</Chip>;
const NUMBER = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

export function YourPlan({ onChoose, onBills }: { onChoose: () => void; onBills: () => void }) {
  const { data: mine, error, refetch } = useMine();
  const [ask, setAsk] = useState<{ ask: AskWhat; name: string } | null>(null);
  const [calling, setCalling] = useState(false);
  if (!mine) return error ? <StateError title={(error as Error).message} onRetry={() => void refetch()} /> : <StateLoading />;
  const main = mine.features.filter((f) => f.partOf === null);
  const have = main.filter((f) => f.state === 'on'), more = main.filter((f) => f.state !== 'on' && f.offered);
  const called = mine.requests.some((r) => r.kind === 'custom' && r.state === 'asked');
  const callUs = called ? <Asked /> : <button type="button" className={cn(btn.secondary, 'w-full')} onClick={() => setCalling(true)}>{mine.custom ? 'Contact Roam' : 'Contact sales'}</button>;
  const names = new Set(have.map((f) => f.name));
  const asking = (r: MineRequest): AskWhat => (r.kind === 'package' ? { kind: 'package', packageId: r.packageId ?? '' } : r.kind === 'feature' ? { kind: 'feature', feature: r.feature ?? '' } : { kind: 'reads' });
  const answers = mine.requests.filter((r) => r.state === 'declined' && !(r.feature && main.find((f) => f.key === r.feature)?.state === 'on'));
  const askFor = (f: { key: string; name: string }) => (askedFor(mine, f.key) ? <Asked /> : <button type="button" aria-label={`Ask for ${f.name}`} className={cn(btn.secondary, 'max-md:!h-12 max-md:!px-4 max-md:!text-[14px] md:w-full')} onClick={() => setAsk({ ask: { kind: 'feature', feature: f.key }, name: f.name })}>{mine.isOwner ? 'Ask for this' : 'Ask your owner'}</button>);
  return (
    <div className="space-y-8 pb-4" data-testid="your-plan">
      <div className={cn('grid items-start gap-6', mine.isOwner && 'lg:grid-cols-3')}>
        <section aria-label="Your package" className="overflow-hidden rounded-[24px] border border-[#eef0f6] bg-white shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
          <Lid name={mine.package.name} own custom={!!mine.custom} centre />
          <Where mine={mine} onChoose={onChoose} onBills={onBills} />
          <ul className="grid grid-cols-2 gap-2.5 p-4 md:m-6 md:grid-cols-3 md:gap-4 md:rounded-2xl md:bg-[#f5f6fe] md:p-5 dark:md:bg-slate-800/60" aria-label="In your plan">
            {have.map((f) => {
              const going = mine.losing.find((l) => l.key === f.key);
              return (
                <li key={f.key} className="flex min-w-0 items-center gap-2.5 rounded-2xl bg-[#f7f8fc] p-2.5 max-[389px]:gap-1.5 max-[389px]:p-2 md:gap-3.5 md:rounded-xl md:border md:border-[#e6e8f5] md:bg-white md:p-4 dark:bg-slate-800/60 dark:md:border-slate-700 dark:md:bg-slate-900">
                  <Tile feature={f.key} className="max-md:!h-10 max-md:!w-10 max-[389px]:!h-9 max-[389px]:!w-9" />
                  <span className="min-w-0 space-y-1">
                    <span className="block text-[14px] font-semibold leading-[18px] text-[#0b1026] max-[389px]:text-[13px] md:text-[15px] dark:text-slate-100">{shortName(f.key, f.name)}</span>
                    {f.why === 'extra' ? <Chip tone="indigo" icon={<></>}>Extra</Chip> : null}
                    {going ? <span className="block text-[13px] font-semibold text-[#b45309]">{`Until ${longDay(going.dueOn)}`}</span> : null}
                  </span>
                </li>
              );
            })}
          </ul>
          {mine.isOwner && mine.custom ? <div className="border-t border-[#e9ecf5] p-4 md:flex md:justify-end md:px-6 dark:border-slate-800"><div>{callUs}</div></div> : null}
        </section>
        {mine.isOwner ? <Bill mine={mine} onMore={() => setAsk({ ask: { kind: 'reads' }, name: 'More photo reading' })} onBills={onBills} /> : null}
      </div>

      {more.length ? (
        <section>
          <h2 className={h2} style={headingFont}>You can add</h2>
          <ul className="grid gap-3 md:grid-cols-2 md:gap-5 xl:grid-cols-3" aria-label="You can add">
            {more.map((f) => (
              <li key={f.key} className="flex items-center gap-3 rounded-[20px] border border-[#eef0f6] bg-white p-3.5 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] md:flex-col md:items-stretch md:gap-4 md:rounded-[24px] md:p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex min-w-0 flex-1 items-center gap-3 md:flex-col md:items-start md:gap-4">
                  <Tile feature={f.key} className="md:!h-[54px] md:!w-[54px]" />
                  <div className="min-w-0">
                    <p className="text-[16px] font-bold leading-5 text-[#0b1026] md:text-[19px] md:leading-6 dark:text-slate-50" style={headingFont}>{shortName(f.key, f.name)}</p>
                    <p className="mt-0.5 text-[14px] leading-5 text-[#475569] dark:text-slate-300">{wordsOf(f).say}</p>
                    {f.state === 'view' ? <p className="mt-1"><Chip tone="sky" icon={<Sym name="visibility" className="!text-[16px]" />}>View only</Chip></p> : null}
                  </div>
                </div>
                <div className="flex min-h-[48px] shrink-0 items-center">{askFor(f)}</div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {(mine.canChoose ? [] : mine.packages).map((p) => {
        const plus = p.features.filter((n) => !names.has(n));
        const less = have.filter((f) => f.why === 'package' && !p.features.includes(f.name));
        const keyOf = (n: string) => mine.features.find((f) => f.name === n)?.key ?? '';
        const waits = mine.requests.some((r) => r.packageId === p.id && r.state === 'asked');
        return (
          <section key={p.id} aria-label={p.name} className="overflow-hidden rounded-[24px] border border-[#eef0f6] bg-white shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:border-slate-800 dark:bg-slate-900">
            <Lid name={p.name} centre />
            <div className="flex flex-col gap-4 p-5 md:flex-row md:flex-wrap md:items-center">
              <p className="text-[15px] font-medium text-[#0b1026] dark:text-slate-100">
                {plus.length && !less.length ? `Everything in ${mine.package.name}, plus ${NUMBER[plus.length] ?? plus.length} more ${plus.length === 1 ? 'tool' : 'tools'}` : p.words}
              </p>
              <ul className="flex flex-wrap gap-2" aria-label={`In ${p.name}`}>{(plus.length && !less.length ? plus : p.features).map((n) => <li key={n}><span role="img" aria-label={n} title={n}><Tile feature={keyOf(n)} size={40} /></span></li>)}</ul>
              <div className="md:ml-auto">{waits ? <Asked /> : <button type="button" className={cn(btn.secondary, 'w-full')} onClick={() => setAsk({ ask: { kind: 'package', packageId: p.id }, name: p.name })}>{`Ask for ${p.name}`}</button>}</div>
            </div>
          </section>
        );
      })}

      {/* Shown once packages are: until then a company sees nothing new. */}
      {mine.isOwner && !mine.custom && !mine.canChoose && mine.packages.length ? (
        <section aria-label="Custom" className="overflow-hidden rounded-[24px] border border-[#eef0f6] bg-white shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:border-slate-800 dark:bg-slate-900">
          <Lid name="Custom" centre />
          <div className="flex flex-col gap-4 p-5 md:flex-row md:items-center">
            <Tile feature="custom" className="max-md:hidden md:!h-[54px] md:!w-[54px]" />
            <p className="text-[15px] font-medium text-[#0b1026] max-md:text-center md:text-[17px] dark:text-slate-100">50 cars or more, more than one company, or something special</p>
            <div className="md:ml-auto">{callUs}</div>
          </div>
        </section>
      ) : null}

      {mine.isOwner && mine.team.length ? <Team team={mine.team} /> : null}

      {answers.length ? (
        <section>
          <h2 className={h2} style={headingFont}>Answers</h2>
          <ul className="space-y-3" aria-label="Answers">
            {answers.map((r) => (
              <li key={r.id}>
                <SCard className="flex flex-col gap-3 !p-4 md:flex-row md:items-center md:gap-4 md:!p-5">
                  <div className="flex items-center gap-3"><Tile feature={r.feature ?? (r.kind === 'reads' || r.kind === 'custom' ? r.kind : 'base')} /><div className="flex flex-col items-start gap-1 md:flex-row md:items-center md:gap-3"><p className="text-[16px] font-bold text-[#0b1026] dark:text-slate-50">{r.what}</p><Chip tone="neutral">Not this time</Chip></div></div>
                  {r.answer ? <p className="min-w-0 flex-1 break-words text-[15px] text-[#475569] dark:text-slate-300">{r.answer}</p> : <span className="flex-1" />}
                  {r.kind === 'package' && !mine.packages.some((p) => p.id === r.packageId) ? null : <button type="button" className={btn.secondary} onClick={() => (r.kind === 'custom' ? setCalling(true) : setAsk({ ask: asking(r), name: r.what }))}>Ask again</button>}
                </SCard>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {calling ? <ContactSales mine={mine} onClose={() => setCalling(false)} /> : null}
      {ask ? <AskPlan ask={ask.ask} name={ask.name} onClose={() => setAsk(null)} /> : null}
    </div>
  );
}

/** Where they stand, in one line, and what they can do about it. Nothing on the staff package. */
function Where({ mine, onChoose, onBills }: { mine: Mine; onChoose: () => void; onBills: () => void }) {
  const phone = useIsMobile();
  const after = useAfterChange();
  const [adding, setAdding] = useState<PlanLine | null>(null), [stopping, setStopping] = useState(false), [busy, setBusy] = useState(false);
  const key = useRef(crypto.randomUUID());
  const t = mine.trial, is = mine.standing?.is, over = hasStopped(mine.stopsOn), pays = is === 'ok' && !t && !over, off = mine.next && mine.next.level === mine.level ? mine.lines?.find((l) => !mine.next!.lines.includes(l)) : undefined;
  const late = mine.standing?.why === 'late' && !!mine.bills;
  const picked = t?.level ? mine.levels?.find((l) => l.level === t.level)?.name ?? t.level : null;
  // The stop ends on its last day; after it the company is look only and this says so.
  const says: [string, string, 'sky' | 'emerald' | 'amber'] | null = is === 'look_only' ? ['visibility', late ? `Look only. ${mine.bills!.late > 1 ? `${mine.bills!.late} bills are late` : 'A bill is late'}` : mine.standing?.why === 'stopped' ? 'Look only. Your plan has stopped' : 'Look only. Your free days are over', 'amber']
    : over ? ['event_busy', 'Your plan has stopped', 'amber']
    : mine.stopsOn ? ['event_busy', `Stops on ${plainDay(mine.stopsOn)}`, 'amber']
    : picked && t?.startsOn ? ['event_available', `${picked} starts on ${plainDay(t.startsOn)}`, 'emerald']
    : t && t.daysLeft > 0 ? ['schedule', `${many(t.daysLeft, 'free day')} left, until ${plainDay(t.endsOn)}`, t.daysLeft > 7 ? 'sky' : 'amber']
    : t ? ['schedule', t.until ? `Your free days are over. Choose by ${plainDay(t.until)}` : 'Your free days are over', 'amber']
    : mine.next && mine.next.level !== mine.level ? ['event_available', `${mine.next.name} starts on ${plainDay(mine.next.priceOn)}`, 'emerald']
    : off ? ['event_busy', `${SERVICE_NAME[off]} comes off on ${plainDay(mine.next!.priceOn)}`, 'amber']
    : pays && mine.paidBy === 'year' && mine.yearTo ? ['event_available', `Yearly, until ${plainDay(mine.yearTo)}${mine.yearAgain ? ', then another year' : ''}`, 'emerald'] : null;
  const canStop = (pays && !mine.stopsOn && !!mine.canChoose) || (is === 'trial' && !!t?.level);
  const keep = async () => {
    setBusy(true);
    try {
      await changePlan(key.current, 'keep', { stamp: mine.stamp });
      toast.success('Your plan carries on');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      key.current = crypto.randomUUID();
      await after();
      setBusy(false);
    }
  };
  const see = late ? <button type="button" className={btn.primary} onClick={onBills}>{mine.bills!.late > 1 ? 'See the bills' : 'See the bill'}</button> : null;
  if (!says && !mine.canChoose) return null;
  return (
    <div className="flex flex-col gap-4 p-4 max-md:mx-4 max-md:border-b max-md:border-[#e9ecf5] max-md:px-0 max-md:py-5 md:flex-row md:flex-wrap md:items-center md:px-6 md:pb-0 md:pt-6 dark:border-slate-800" data-testid="plan-where">
      {says ? <p className="min-w-0 flex-1 max-md:text-center text-[15px] font-semibold text-[#0b1026] dark:text-slate-100"><span className={cn('inline-flex items-center gap-2', { sky: 'text-[#0369a1]', emerald: 'text-[#047857]', amber: 'text-[#92400e]' }[says[2]], 'dark:text-slate-100')}><Sym name={says[0]} />{says[1]}</span></p> : <span className="flex-1 max-md:hidden" />}
      {mine.canChoose ? (
        <div className="flex flex-wrap items-center gap-3 max-md:[&>button:first-child]:flex-1">
          {mine.stopsOn && !over && is !== 'look_only' ? <button type="button" disabled={busy} className={btn.primary} onClick={() => void keep()}>Keep my plan</button>
            : late ? <>{see}<button type="button" className={btn.secondary} onClick={onChoose}>{mine.standing?.also ? 'Choose a package' : 'Change package'}</button></>
            : <button type="button" className={btn.primary} onClick={onChoose}>{pays || t?.level ? 'Change package' : 'Choose a package'}</button>}
          {canStop ? (
            <BellMenu compact={phone}>
              <BellTrigger><button type="button" aria-label="More" className={cn(btn.secondary, '!w-12 !px-0 md:!w-11')}><Sym name="more_horiz" /></button></BellTrigger>
              <BellContent title="More" className="min-w-52"><BellItem className="min-h-11 text-[15px] font-semibold" onClick={() => setStopping(true)}>{t?.level ? 'Take back my pick' : 'Stop my plan'}</BellItem></BellContent>
            </BellMenu>
          ) : null}
          {is === 'look_only' || mine.stopsOn ? null : [...(off ? [off] : []), ...(mine.canAdd ?? [])].map((l) => <button key={l} type="button" className={cn(btn.secondary, 'max-md:w-full')} onClick={() => setAdding(l)}>{`${l === off ? 'Keep' : 'Add'} ${SERVICE_NAME[l]}`}</button>)}
        </div>
      ) : see}
      {adding ? <CheckPlan mine={mine} start={{ kind: 'line', line: adding }} onClose={() => setAdding(null)} onDone={() => setAdding(null)} /> : null}
      {stopping ? <StopPlan mine={mine} onClose={() => setStopping(false)} /> : null}
    </div>
  );
}

/** What the plan comes to, from the cars counted on the 1st. Without a price there is no sum, never J$0. */
function Bill({ mine, onMore, onBills }: { mine: Mine; onMore: () => void; onBills: () => void }) {
  const trial = mine.trial, t = trial?.total ?? mine.total, free = trial && mine.standing?.is !== 'look_only';
  const { data: reads } = useQuery({ queryKey: ['ai-share'], queryFn: () => api.getAiShare(), staleTime: 5 * 60_000 });
  const asked = mine.requests.some((r) => r.kind === 'reads' && r.state === 'asked');
  const lines = sumLines(t);
  const bills = mine.bills, next = bills?.next, owed = bills?.oldest;
  return (
    <section aria-label="What it comes to" className="drop-shadow-[0_16px_20px_rgba(79,70,229,0.14)]">
      <div className="rounded-t-[24px] bg-white p-5 md:p-6 dark:bg-slate-900">
        {lines.length ? (
          <>
            <SumLines lines={lines} />
            {t?.totalMinor != null ? <p className="mt-4 text-[32px] font-extrabold leading-9 md:border-t md:border-[#e9ecf5] md:pt-5 tabular-nums text-[#0b1026] dark:border-slate-800 dark:text-slate-50" style={headingFont}>{`${jmd(t.totalMinor)} a month`}</p> : null}
            {trial?.paidBy === 'year' && trial.yearMinor != null ? <p className="mt-2 text-[15px] font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">{`${jmd(trial.yearMinor)} for a year`}</p> : null}
            {free ? <p className="mt-4 flex items-center gap-2 text-[15px] font-semibold text-[#047857] dark:text-emerald-300"><Sym name="check_circle" />{trial.startsOn ? `Nothing to pay until ${plainDay(trial.startsOn)}` : 'Nothing to pay now'}</p> : null}
          </>
        ) : <p className="text-[18px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>{t ? many(t.cars, 'car') : 'Your cars'}</p>}
        {bills && (bills.any || next) ? (
          <div className="mt-4 space-y-3 border-t border-[#e9ecf5] pt-4 dark:border-slate-800">
            {owed ? <p className={cn('flex items-start gap-2 text-[15px] font-semibold', owed.state === 'late' ? 'text-[#be123c] dark:text-rose-300' : 'text-[#92400e] dark:text-amber-200')}><Sym name="receipt_long" />{`${jmd(bills.late ? bills.lateMinor : owed.needMinor)} ${bills.late ? 'to pay. ' : 'due '}${bills.late ? (bills.late > 1 ? `${bills.late} bills are late` : 'It is late') : plainDay(owed.dueOn)}`}</p> : null}
            {next ? <p className="text-[15px] tabular-nums text-[#475569] dark:text-slate-300">{`Next bill ${plainDay(next.on)}, ${jmd(next.minor)}`}</p> : null}
            <button type="button" className={cn(btn.secondary, 'w-full')} onClick={onBills}>Bills</button>
          </div>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-[#e9ecf5] pt-4 dark:border-slate-800">
          <Sym name="photo_camera" className="text-[#4338ca]" />
          <p className="min-w-0 flex-1 text-[14px] leading-5 text-[#475569] dark:text-slate-300">Photo reading{reads ? <span className="block whitespace-nowrap font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">{`${reads.reads.toLocaleString('en-US')} of ${reads.limit.toLocaleString('en-US')}`}</span> : null}</p>
          {asked ? <Asked /> : <button type="button" className={cn(btn.secondary, '!px-4 !text-[14px]')} onClick={onMore}>Ask for more</button>}
        </div>
      </div>
      <TornEdge />
    </section>
  );
}

function Team({ team }: { team: MineRequest[] }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const keys = useRef(new Map<string, string>());
  const act = async (r: MineRequest, action: 'team_forward' | 'team_dismiss') => {
    const k = `${r.id}${action}`;
    if (!keys.current.has(k)) keys.current.set(k, crypto.randomUUID());
    setBusy(r.id);
    try {
      await askPlan(keys.current.get(k)!, action, { requestId: r.id });
      toast.success(action === 'team_forward' ? 'We have your request' : 'Dismissed');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      await qc.invalidateQueries({ queryKey: MINE_KEY });
      setBusy(null);
    }
  };
  return (
    <section>
      <h2 className={h2} style={headingFont}>Your team asked for</h2>
      <ul className="space-y-3" aria-label="Your team asked for">
        {team.map((r) => (
          <li key={r.id}>
            <SCard className="flex flex-col gap-4 !p-4 md:flex-row md:items-center md:!p-5">
              <span aria-hidden className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#4f46e5] to-[#0ea5e9] text-[14px] font-bold text-white md:inline-flex">{r.by.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('')}</span>
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Tile feature={r.feature ?? (r.kind === 'reads' ? 'reads' : 'base')} />
                <div className="min-w-0"><p className="text-[16px] font-bold text-[#0b1026] dark:text-slate-50">{r.what}</p><p className="truncate text-[14px] text-[#475569] dark:text-slate-300">{r.by}</p>{r.note ? <p className="break-words text-[14px] text-[#475569] dark:text-slate-300">{r.note}</p> : null}</div>
              </div>
              <div className="grid grid-cols-2 gap-3 md:flex">
                <button type="button" disabled={busy !== null} className={btn.secondary} onClick={() => void act(r, 'team_forward')}>Ask Roam</button>
                <button type="button" disabled={busy !== null} className={btn.secondary} onClick={() => void act(r, 'team_dismiss')}>Dismiss</button>
              </div>
            </SCard>
          </li>
        ))}
      </ul>
    </section>
  );
}
