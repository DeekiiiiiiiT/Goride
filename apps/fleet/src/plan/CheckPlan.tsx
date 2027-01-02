/** Check and start: what they gain and lose, the sum and the first bill, before anything changes (screen F3). Also stopping. */
import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { btn, headingFont, MoneyPopup, StateError, StateLoading } from '../components/money/moneyLook';
import { Choices, Note } from '../components/rentals/rentalLook';
import { useBusinessConfig } from '../components/auth/BusinessConfigContext';
import { useFeatureFlags } from '../components/auth/FeatureFlagContext';
import { clearEnterpriseModulesCache } from '../services/enterpriseModulesClient';
import { jmd, longDay, many, mustFinish, plainDay, SERVICE_NAME, shortName, today } from './planLook';
import { Can, Sym, Tile } from './AskPlan';
import { MINE_KEY, NOW_KEY } from './PlanContext';
import { SumLines, sumLines } from './PlanSum';
import { changePlan, PlanRefused, type Mine, type PaidBy, type PlanBill, type PlanChange, type PlanLine } from './planClient';

/** After any change: the plan, what works now, the services and the menus are all asked again. */
export function useAfterChange() {
  const qc = useQueryClient();
  const { refreshConfig } = useBusinessConfig();
  const { refresh } = useFeatureFlags();
  return async () => {
    clearEnterpriseModulesCache();
    refresh();
    await Promise.all([qc.invalidateQueries({ queryKey: MINE_KEY }), qc.invalidateQueries({ queryKey: NOW_KEY }), refreshConfig()]);
  };
}

export type Start = { kind: 'choose'; level: string; name: string; paidBy: PaidBy } | { kind: 'line'; line: PlanLine };
const box = 'rounded-2xl bg-[#f5f6fe] p-4 dark:bg-slate-800/60';
const small = 'mb-3 text-[14px] font-semibold text-[#0b1026] dark:text-slate-100';
/** A few dots around the tick: where, how big, which colour. */
const DOTS = ['-left-5 -top-3 h-2.5 w-2.5 bg-[#4f46e5]', 'right-1 -top-4 h-2 w-2 bg-[#0ea5e9]', '-right-6 top-3 h-2.5 w-2.5 bg-[#059669]', '-bottom-2 -left-6 h-2 w-2 bg-[#f59e0b]', '-bottom-3 right-3 h-2 w-2 bg-[#4f46e5]', '-left-8 top-6 h-1.5 w-1.5 bg-[#0ea5e9]', '-bottom-1 -right-5 h-1.5 w-1.5 bg-[#f59e0b]'];

const billWords = (b: PlanBill): string => (b.kind === 'add' ? `Added to your next bill, ${plainDay(b.on)}` : b.kind === 'year' ? `${plainDay(b.on)}, for a year` : b.kind === 'part' && b.to ? `${plainDay(b.on)}, until ${plainDay(b.to)}` : `${plainDay(b.on)}, for the month`);

/** One picture for each feature; its small parts are left out. */
function Features({ list, label }: { list: PlanChange['gains']; label: string }) {
  const main = (list ?? []).filter((f) => !f.partOf);
  return (
    <ul className="grid grid-cols-4 gap-x-1 gap-y-3 max-[389px]:grid-cols-3" aria-label={label}>
      {main.map((f) => <li key={f.key} className="flex flex-col items-center gap-2 text-center text-[13px] font-semibold leading-4 text-[#0b1026] dark:text-slate-100"><Tile feature={f.key} size={48} />{shortName(f.key, f.name)}</li>)}
    </ul>
  );
}
const any = (list: PlanChange['gains']) => (list ?? []).some((f) => !f.partOf);

export function CheckPlan({ mine, start, onClose, onDone }: { mine: Mine; start: Start; onClose: () => void; onDone: () => void }) {
  const after = useAfterChange();
  const line = start.kind === 'line' ? start.line : null;
  const leaving = line !== null && !!mine.lines?.includes(line); // it was coming off: this keeps it
  const [gct, setGct] = useState<'yes' | 'no' | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [done, setDone] = useState<PlanChange | null>(null);
  const key = useRef(crypto.randomUUID());
  const asksGct = line === 'rental' && !leaving, ready = !asksGct || gct === 'no';
  const action = start.kind === 'choose' ? 'choose' : 'line_add';
  const data = start.kind === 'choose' ? { level: start.level, paidBy: start.paidBy } : { line: start.line, ...(asksGct ? { gctRegistered: false } : {}) };
  const look = useQuery({
    queryKey: ['plan-check', mine.stamp, action, data],
    queryFn: () => changePlan(crypto.randomUUID(), action, { ...data, stamp: mine.stamp, preview: true }),
    enabled: ready && !done, retry: false, gcTime: 0, staleTime: Infinity, refetchOnWindowFocus: false,
  });
  // An old screen is refused: the plan is read again, and the check with it.
  const old = look.error instanceof PlanRefused && look.error.code === 'changed', again = useRef(false);
  const qc = useQueryClient();
  useEffect(() => {
    if (!old || again.current) return;
    again.current = true;
    void qc.invalidateQueries({ queryKey: MINE_KEY });
  }, [old, qc]);
  const r = look.data;
  const name = start.kind === 'choose' ? start.name : SERVICE_NAME[start.line];
  const year = r?.paidBy === 'year';
  const pays = r?.sumMinor == null ? null : `${jmd(r.sumMinor)} a ${year && start.kind === 'choose' ? 'year' : 'month'}`;
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      const out = await changePlan(key.current, action, { ...data, stamp: mine.stamp, ...(r?.sumMinor == null ? {} : { sumMinor: r.sumMinor }) });
      setDone(out);
      await after();
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof PlanRefused) {
        key.current = crypto.randomUUID(); // refused: nothing was done. With no answer at all the same key is sent again
        if (e.code === 'changed') await qc.invalidateQueries({ queryKey: MINE_KEY });
        else if (e.code === 'sum_changed') await look.refetch();
      }
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    const later = done.startsOn && done.startsOn > today() ? done.startsOn : null;
    const title = done.kept ? `${name} stays` : line ? `${name} is on` : later ? `${name} starts on ${plainDay(later)}` : `You’re on ${name}`;
    return (
      <MoneyPopup roomy open onOpenChange={onDone} title={title} footer={<button type="button" className={btn.primary} onClick={onDone}>Done</button>}>
        <div className="flex flex-col items-center gap-7 py-6 text-center" data-testid="plan-done">
          <span aria-hidden className="relative inline-flex h-[88px] w-[88px] items-center justify-center rounded-[20px] bg-[#d1fae5] text-[#059669]">{DOTS.map((d) => <span key={d} className={`absolute rounded-full ${d}`} />)}<Sym name="check_circle" className="!text-[44px]" /></span>
          {done.picked || later ? <p className="text-[15px] text-[#475569] dark:text-slate-300">Nothing changes until then.</p> : null}
        </div>
      </MoneyPopup>
    );
  }
  const first = mustFinish(r?.waitsFor ?? { openWeeks: 0, driversOwing: 0 });
  const title = line ? (leaving ? `Keep ${name}` : `Add ${name}`) : name;
  const say = r?.kept ? `Keep ${name}` : line ? `Add ${name}` : `Start ${name}, ${pays ?? ''}`;
  return (
    <MoneyPopup
      roomy
      open
      onOpenChange={(o) => (!o && !busy ? onClose() : undefined)}
      title={title}
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose} disabled={busy}>Not now</button>
          <button type="button" className={btn.primary} onClick={() => void go()} disabled={busy || !r || look.isFetching}>{busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}{busy ? 'Saving…' : r ? say : line ? title : `Start ${name}`}</button>
        </>
      }
    >
      <div className="space-y-5" data-testid="check-plan">
        {asksGct ? <Choices label="Registered for GCT?" value={gct} onChange={setGct} items={[{ id: 'yes', name: 'Yes' }, { id: 'no', name: 'No' }]} /> : null}
        {gct === 'yes' ? <Note role="alert" tone="amber">Bills with GCT aren't ready yet, so Rental can't be added for a company that charges it.</Note> : null}
        {!ready ? null : look.isPending || (look.isFetching && !r) ? <StateLoading /> : !r ? <StateError title={(look.error as Error).message} onRetry={() => { again.current = false; void look.refetch(); }} /> : r.kept && !r.sum ? (
          <p className="text-[16px] text-[#0b1026] dark:text-slate-100">{`${name} was coming off. It stays on, and nothing changes.`}</p>
        ) : (
          <>
            {any(r.gains) ? <section><p className={small}>You get</p><Features list={r.gains} label="You get" /></section> : null}
            {any(r.losses) ? (
              <section className="rounded-2xl border border-[#fdeeb5] bg-[#fffbeb] p-4 text-[#0b1026] md:p-5 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-50">
                <p className="mb-3.5 text-[16px] font-semibold">{r.goesOn ? `You lose, from ${longDay(r.goesOn)}` : 'You lose'}</p>
                <Features list={r.losses} label="You lose" />
                {first.length ? (
                  <div className="mt-4 space-y-2.5 border-t border-amber-200 pt-4 text-[15px] dark:border-amber-800">
                    <p className="font-semibold">Finish these first</p>
                    {first.map((w) => <p key={w.words} className="flex items-center gap-2"><Sym name={w.icon} className="!text-[20px] text-[#b45309] dark:text-amber-300" />{w.words}</p>)}
                    {r.staysMinor && r.staysFrom ? <p className="text-[14px] leading-5 text-[#475569] dark:text-amber-100">{`Still open on ${plainDay(r.staysFrom)}? You pay ${jmd(r.staysMinor)} more each month until they close.`}</p> : null}
                  </div>
                ) : r.staysMinor && r.staysFrom ? <p className="mt-3 text-[14px] leading-5 text-[#475569] dark:text-amber-100">{`If a week is still open on ${plainDay(r.staysFrom)}, you pay ${jmd(r.staysMinor)} more each month until it closes.`}</p> : null}
              </section>
            ) : null}
            <section className={box} aria-label="What it comes to">
              <SumLines lines={sumLines(r.sum)} />
              <p className="mt-3 flex flex-wrap items-baseline justify-between gap-x-3 border-t border-[#dfe3f2] pt-3 text-[#0b1026] dark:border-slate-700 dark:text-slate-50">
                <span className="text-[15px] font-semibold">{year ? 'Each month' : 'Total'}</span>
                <span className="text-[22px] font-extrabold tabular-nums" style={headingFont}>{`${jmd(r.monthMinor ?? 0)} a month`}</span>
              </p>
              {year && r.yearMinor != null && r.monthMinor ? <p className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 text-[#0b1026] dark:text-slate-50"><span className="text-[15px] font-semibold">Paid for a year</span><span className="text-[22px] font-extrabold tabular-nums" style={headingFont}>{`${jmd(r.yearMinor)} a year`}</span></p> : null}
              {year && r.sum && (r.sum.extras.length || r.sum.readsMinor) ? <p className="mt-2 text-[14px] text-[#475569] dark:text-slate-300">Extras stay monthly.</p> : null}
            </section>
            {r.bills?.length ? (
              <section>
                <p className={small}>{r.bills.length > 1 ? 'Your first bills' : r.bills[0].kind === 'add' ? 'This month' : 'Your first bill'}</p>
                <ul className="space-y-2" aria-label="First bills">
                  {r.bills.map((b) => <li key={b.kind + b.on} className="flex items-center justify-between gap-3 rounded-2xl border border-[#e9ecf5] px-4 py-3 text-[15px] tabular-nums text-[#0b1026] dark:border-slate-700 dark:text-slate-100"><span>{billWords(b)}{b.kind === 'add' && b.days ? <span className="block text-[14px] text-[#475569] dark:text-slate-300">{`${many(b.days, 'day')} left this month`}</span> : null}</span><b className="shrink-0">{jmd(b.minor)}</b></li>)}
                </ul>
              </section>
            ) : mine.standing?.is === 'trial' ? <p className="flex items-center gap-2 text-[15px] font-semibold text-[#047857] dark:text-emerald-300"><Sym name="check_circle" />Free until your free days end</p> : null}
          </>
        )}
        {error ? <p role="alert" className="rounded-2xl bg-[#fff1f2] px-4 py-3 text-[15px] text-[#be123c]">{error}</p> : null}
      </div>
    </MoneyPopup>
  );
}

/** Stop my plan, or take back a pick made in the free days. It says the last day first. */
export function StopPlan({ mine, onClose }: { mine: Mine; onClose: () => void }) {
  const after = useAfterChange();
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const key = useRef(crypto.randomUUID());
  const look = useQuery({ queryKey: ['plan-check', mine.stamp, 'stop'], queryFn: () => changePlan(crypto.randomUUID(), 'stop', { stamp: mine.stamp, preview: true }), retry: false, gcTime: 0, staleTime: Infinity });
  const pick = look.data?.unpicked;
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await changePlan(key.current, 'stop', { stamp: mine.stamp });
      await after();
      onClose();
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof PlanRefused) { key.current = crypto.randomUUID(); await after(); }
      setBusy(false);
    }
  };
  return (
    <MoneyPopup
      roomy
      open
      onOpenChange={(o) => (!o && !busy ? onClose() : undefined)}
      title={pick ? 'Take back your pick?' : 'Stop your plan?'}
      footer={<><button type="button" className={btn.secondary} onClick={onClose} disabled={busy}>Keep it</button><button type="button" className={btn.danger} onClick={() => void go()} disabled={busy || !look.data}>{busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}{pick ? 'Take it back' : 'Stop'}</button></>}
    >
      <div className="space-y-3" data-testid="stop-plan">
        {look.isPending ? <StateLoading /> : !look.data ? <StateError title={(look.error as Error).message} onRetry={() => void look.refetch()} /> : pick ? <p className="text-[16px] text-[#0b1026] dark:text-slate-100">Nothing starts until you choose again.</p> : (
          <>
            <p className="pb-2 text-[18px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>{`Last day: ${longDay(look.data.stopsOn!)}`}</p>
            <Can>After that you can still see and export everything</Can>
            <Can not>You can’t add or change anything</Can>
          </>
        )}
        {error ? <p role="alert" className="rounded-2xl bg-[#fff1f2] px-4 py-3 text-[15px] text-[#be123c]">{error}</p> : null}
      </div>
    </MoneyPopup>
  );
}
