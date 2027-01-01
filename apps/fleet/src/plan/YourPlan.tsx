/** Settings, Your plan: what they have, what it comes to, what they can add, and Roam's answers (screen 1). */
import React, { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { btn, headingFont, StateError, StateLoading } from '../components/money/moneyLook';
import { Chip, SCard } from '../components/settings/settingsLook';
import { cn } from '../components/ui/utils';
import { api } from '../services/api';
import { jmd, longDay, many, NO_PRICE, shortName } from './planLook';
import { AskPlan, askedFor, Lid, Sym, Tile, wordsOf } from './AskPlan';
import { MINE_KEY, useMine } from './PlanContext';
import { askPlan, type AskWhat, type Mine, type MineRequest } from './planClient';

const h2 = 'mb-4 text-[20px] font-bold leading-7 text-[#0b1026] dark:text-slate-50';
const Asked = () => <Chip tone="amber" icon={<Sym name="schedule" className="!text-[16px]" />}>Asked</Chip>;
const COUNT: Record<string, (n: number) => string> = { company: () => '', car: (n) => many(n, 'car'), tracked_car: (n) => many(n, 'car'), card: (n) => many(n, 'card') };
const NUMBER = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

export function YourPlan() {
  const { data: mine, error, refetch } = useMine();
  const [ask, setAsk] = useState<{ ask: AskWhat; name: string } | null>(null);
  if (!mine) return error ? <StateError title={(error as Error).message} onRetry={() => void refetch()} /> : <StateLoading />;
  const main = mine.features.filter((f) => f.partOf === null);
  const have = main.filter((f) => f.state === 'on'), more = main.filter((f) => f.state !== 'on' && f.offered);
  const names = new Set(have.map((f) => f.name));
  const asking = (r: MineRequest): AskWhat => (r.kind === 'package' ? { kind: 'package', packageId: r.packageId ?? '' } : r.kind === 'feature' ? { kind: 'feature', feature: r.feature ?? '' } : { kind: 'reads' });
  const answers = mine.requests.filter((r) => r.state === 'declined' && !(r.feature && main.find((f) => f.key === r.feature)?.state === 'on'));
  const askFor = (f: { key: string; name: string }) => (askedFor(mine, f.key) ? <Asked /> : <button type="button" aria-label={`Ask for ${f.name}`} className={cn(btn.secondary, 'max-md:!h-12 max-md:!px-4 max-md:!text-[14px] md:w-full')} onClick={() => setAsk({ ask: { kind: 'feature', feature: f.key }, name: f.name })}>{mine.isOwner ? 'Ask for this' : 'Ask your owner'}</button>);
  return (
    <div className="space-y-8 pb-4" data-testid="your-plan">
      <div className={cn('grid items-start gap-6', mine.isOwner && 'lg:grid-cols-3')}>
        <section aria-label="Your package" className="overflow-hidden rounded-[24px] border border-[#eef0f6] bg-white shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
          <Lid name={mine.package.name} own />
          <ul className="grid grid-cols-3 gap-2.5 p-4 md:gap-4 md:p-6" aria-label="In your plan">
            {have.map((f) => {
              const going = mine.losing.find((l) => l.key === f.key);
              return (
                <li key={f.key} className="flex min-w-0 flex-col items-center gap-2 rounded-2xl bg-[#f5f6fe] px-1.5 py-3 text-center md:min-h-[76px] md:flex-row md:gap-3 md:p-4 md:text-left dark:bg-slate-800/60">
                  <Tile feature={f.key} />
                  <span className="min-w-0 space-y-1">
                    <span className="block text-[13px] font-semibold leading-[18px] text-[#0b1026] md:text-[15px] dark:text-slate-100">{shortName(f.key, f.name)}</span>
                    {f.why === 'extra' ? <Chip tone="indigo" icon={<></>}>Extra</Chip> : null}
                    {going ? <span className="block text-[13px] font-semibold text-[#b45309]">{`Until ${longDay(going.dueOn)}`}</span> : null}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
        {mine.isOwner ? <Bill mine={mine} onMore={() => setAsk({ ask: { kind: 'reads' }, name: 'More photo reading' })} /> : null}
      </div>

      {more.length ? (
        <section>
          <h2 className={h2} style={headingFont}>You can add</h2>
          <ul className="grid gap-3 md:grid-cols-2 md:gap-5 xl:grid-cols-3" aria-label="You can add">
            {more.map((f) => (
              <li key={f.key} className="flex items-center gap-3 rounded-[20px] border border-[#eef0f6] bg-white p-3.5 shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)] md:flex-col md:items-stretch md:gap-4 md:rounded-[24px] md:p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Tile feature={f.key} />
                  <div className="min-w-0">
                    <p className="text-[16px] font-bold leading-5 text-[#0b1026] dark:text-slate-50" style={headingFont}>{shortName(f.key, f.name)}</p>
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

      {mine.packages.map((p) => {
        const plus = p.features.filter((n) => !names.has(n));
        const less = have.filter((f) => f.why === 'package' && !p.features.includes(f.name));
        const keyOf = (n: string) => mine.features.find((f) => f.name === n)?.key ?? '';
        const waits = mine.requests.some((r) => r.packageId === p.id && r.state === 'asked');
        return (
          <section key={p.id} aria-label={p.name} className="overflow-hidden rounded-[24px] border border-[#eef0f6] bg-white shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] dark:border-slate-800 dark:bg-slate-900">
            <Lid name={p.name} />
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

      {mine.isOwner && mine.team.length ? <Team team={mine.team} /> : null}

      {answers.length ? (
        <section>
          <h2 className={h2} style={headingFont}>Answers</h2>
          <ul className="space-y-3" aria-label="Answers">
            {answers.map((r) => (
              <li key={r.id}>
                <SCard className="flex flex-col gap-3 !p-4 md:flex-row md:items-center md:gap-4 md:!p-5">
                  <div className="flex items-center gap-3"><Tile feature={r.feature ?? (r.kind === 'reads' ? 'reads' : 'base')} /><div className="flex flex-col items-start gap-1 md:flex-row md:items-center md:gap-3"><p className="text-[16px] font-bold text-[#0b1026] dark:text-slate-50">{r.what}</p><Chip tone="neutral">Not this time</Chip></div></div>
                  {r.answer ? <p className="min-w-0 flex-1 break-words text-[15px] text-[#475569] dark:text-slate-300">{r.answer}</p> : <span className="flex-1" />}
                  {r.kind === 'package' && !mine.packages.some((p) => p.id === r.packageId) ? null : <button type="button" className={btn.secondary} onClick={() => setAsk({ ask: asking(r), name: r.what })}>Ask again</button>}
                </SCard>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {ask ? <AskPlan ask={ask.ask} name={ask.name} onClose={() => setAsk(null)} /> : null}
    </div>
  );
}

/** What the plan comes to, from the cars counted on the 1st. Without a price there is no sum, never J$0. */
function Bill({ mine, onMore }: { mine: Mine; onMore: () => void }) {
  const t = mine.total;
  const { data: reads } = useQuery({ queryKey: ['ai-share'], queryFn: () => api.getAiShare(), staleTime: 5 * 60_000 });
  const asked = mine.requests.some((r) => r.kind === 'reads' && r.state === 'asked');
  const least = mine.minChargeMinor != null && mine.priceMinor != null && t != null && mine.minChargeMinor > mine.priceMinor * t.cars;
  const lines: [string, number | null][] = !t || t.packageMinor == null ? [] : [
    [least ? 'Smallest monthly charge' : `${many(t.cars, 'car')} × ${jmd(mine.priceMinor ?? 0)}`, t.packageMinor],
    ...t.extras.map((e): [string, number | null] => [e.chargedBy === 'company' || e.priceMinor == null ? shortName(e.key, e.name) : `${shortName(e.key, e.name)}, ${COUNT[e.chargedBy](e.count)} × ${jmd(e.priceMinor)}`, e.totalMinor]),
    ...(t.readsMinor ? [['More photo reading', t.readsMinor] as [string, number]] : []),
  ];
  return (
    <section aria-label="What it comes to" className="drop-shadow-[0_16px_20px_rgba(79,70,229,0.14)]">
      <div className="rounded-t-[24px] bg-white p-5 md:p-6 dark:bg-slate-900">
        {lines.length ? (
          <>
            <dl className="space-y-3 text-[15px] tabular-nums text-[#0b1026] dark:text-slate-100">
              {lines.map(([label, minor]) => <div key={label} className="flex justify-between gap-3"><dt className="min-w-0 text-[#475569] dark:text-slate-300">{label}</dt><dd className="shrink-0 font-semibold">{minor == null ? NO_PRICE : jmd(minor)}</dd></div>)}
            </dl>
            {t?.totalMinor != null ? <p className="mt-4 border-t border-[#e9ecf5] pt-4 text-[32px] font-extrabold leading-9 tabular-nums text-[#0b1026] dark:border-slate-800 dark:text-slate-50" style={headingFont}>{jmd(t.totalMinor)} <span className="whitespace-nowrap text-[15px] font-semibold text-[#475569] dark:text-slate-300">a month</span></p> : null}
          </>
        ) : <p className="text-[18px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>{t ? many(t.cars, 'car') : 'Your cars'}</p>}
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-[#e9ecf5] pt-4 dark:border-slate-800">
          <Sym name="photo_camera" className="text-[#4338ca]" />
          <p className="min-w-0 flex-1 text-[14px] leading-5 text-[#475569] dark:text-slate-300">Photo reading{reads ? <span className="block whitespace-nowrap font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">{`${reads.reads.toLocaleString('en-US')} of ${reads.limit.toLocaleString('en-US')}`}</span> : null}</p>
          {asked ? <Asked /> : <button type="button" className={cn(btn.secondary, '!px-4 !text-[14px]')} onClick={onMore}>Ask for more</button>}
        </div>
      </div>
      <div aria-hidden className="h-2.5 bg-white dark:bg-slate-900" style={{ WebkitMask: 'radial-gradient(circle at 50% 100%, #0000 6px, #000 6.5px) 50% 0 / 18px 100%', mask: 'radial-gradient(circle at 50% 100%, #0000 6px, #000 6.5px) 50% 0 / 18px 100%' }} />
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
