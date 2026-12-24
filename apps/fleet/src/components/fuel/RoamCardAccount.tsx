/**
 * Card Inventory › Roam gas cards: fuel money left, spent today, this week and this month,
 * each card's use, and a monthly statement. Only shown to companies holding Roam cards.
 * Numbers come from the server (fleet-fuel /fuel/card-account); nothing is added up here.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, RefreshCw } from 'lucide-react';
import { api } from '../../services/api';
import type { FleetCardAccount, FleetCardStat } from '../../types/fuelCardAccount';
import { Button } from '../ui/button';
import { BarIcon, PhoneActions, PhoneAlert, usePhoneFrame } from '../phone/PhoneFrame';
import { PhoneStats } from '../phone/PhoneStats';
import { SCard } from '../money/moneyLook';
import { NumberRows } from '../trips/analytics/phoneAnalytics';

export function jmd(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  const s = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n < 0 ? `−J$${s}` : `J$${s}`;
}

export function shortDate(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return ymd;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function monthName(ym: string): string {
  const d = new Date(`${ym}-01T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return ym;
  return d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** "today 6:02 AM", "yesterday 6:02 AM" or "Mon 21 Dec 6:02 AM" (Jamaica time). */
export function updatedText(iso: string): string {
  const at = new Date(iso);
  const zone = { timeZone: 'America/Jamaica' } as const;
  const day = (d: Date) => d.toLocaleDateString('en-CA', zone);
  const time = at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', ...zone });
  const word = day(at) === day(new Date()) ? 'today'
    : day(at) === day(new Date(Date.now() - 86_400_000)) ? 'yesterday'
      : at.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...zone }).replace(',', '');
  return `${word} ${time}`;
}

const EVERY: Record<string, string> = { DAILY: 'a day', WEEKLY: 'a week', MONTHLY: 'a month' };
/** What decides how much a card can still buy. */
export function leftWhy(left: NonNullable<FleetCardStat['left']>): string {
  if (left.heldBy === 'off') return 'Card is off';
  if (left.heldBy === 'account') return 'All that’s on the account';
  return left.limit ? `of ${jmd(left.limit)} ${EVERY[(left.every || '').toUpperCase()] ?? ''}`.trim() : '';
}

const fillsText = (n: number) => `${n} fill${n === 1 ? '' : 's'}`;

/** Card stats keyed by card code (letters and digits, upper case). */
export type CardStatsByCode = Record<string, FleetCardStat>;

export function cardCodeKey(code: string): string {
  return String(code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

function Box({ label, children, sub }: { label: string; children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <div className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{children}</div>
      {sub ? <p className="mt-1 text-xs text-slate-500">{sub}</p> : null}
    </div>
  );
}

export function RoamCardAccount({ children }: { children: (cardStats: CardStatsByCode | undefined) => React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [account, setAccount] = useState<FleetCardAccount | null>(null);
  const [openMonth, setOpenMonth] = useState<string | null>(null);
  const phone = usePhoneFrame() !== null;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setAccount(await api.getFuelCardAccount());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your fuel card account');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const cardStats = useMemo<CardStatsByCode | undefined>(() => {
    if (!account?.hasRoamCards) return undefined;
    const out: CardStatsByCode = {};
    for (const c of account.cards) out[cardCodeKey(c.cardCode)] = c;
    return out;
  }, [account]);

  // Self-serve companies (their own provider card) don't prepay Roam: no account boxes.
  const show = loading || error || account?.hasRoamCards;
  const tm = account?.thisMonth;
  const sent = (account?.onTheWay || []).reduce((s, t) => s + t.amount, 0);
  const lowNote = account?.hasRoamCards && account.low && account.balance >= 0 ? 'Fuel money is low: less than a week’s fuel left.' : null;

  if (phone) {
    return (
      <>
        {show ? (
          <PhoneActions>
            <BarIcon label="Refresh" icon={RefreshCw} disabled={loading} onClick={() => void load()} />
          </PhoneActions>
        ) : null}
        {error && !account ? (
          <PhoneAlert id="fuel-card-money" tone="danger" title="Couldn’t load your fuel money" body={error} actionLabel="Try again" onAction={() => void load()} />
        ) : null}
        {lowNote ? <PhoneAlert id="fuel-card-low" tone="warning" title={lowNote} body="Top up with Roam so the cards keep working." /> : null}
        {account?.hasRoamCards && tm ? (
          <PhoneStats
            label="Roam Fuels account"
            items={[
              account.balance < 0
                ? { label: 'You owe Roam', value: jmd(Math.abs(account.balance)), tone: 'bad' }
                : { label: 'Fuel money left', value: jmd(account.balance), tone: account.low ? 'warn' : 'good' },
              { label: 'Spent today', value: jmd(account.spent.today) },
              { label: 'This week', value: jmd(account.spent.week) },
              { label: 'This month', value: jmd(account.spent.month) },
            ]}
            moreTitle="Account and months"
            more={
              <>
                {account.updatedAt ? <p className="text-[14px] text-slate-600">Updated {updatedText(account.updatedAt)}</p> : null}
                <NumberRows
                  title={monthName(tm.month)}
                  rows={[
                    { label: 'Fills', value: String(tm.fills), note: `${tm.litres.toFixed(1)} L` },
                    { label: 'Card charges', value: jmd(tm.cardCharges), note: `${tm.cards} card${tm.cards === 1 ? '' : 's'} × ${jmd(account.cardPrice)}` },
                    { label: 'Last top-up', value: account.lastTopup ? jmd(account.lastTopup.amount) : '—', note: account.lastTopup ? shortDate(account.lastTopup.date) : 'None yet' },
                    ...(sent ? [{ label: 'On the way', value: jmd(sent), note: 'Added when it arrives' }] : []),
                  ]}
                />
                {account.statements.map((s) => {
                  const open = openMonth === s.month;
                  return (
                    <SCard key={s.month} className="px-4 py-1">
                      <button type="button" aria-expanded={open} onClick={() => setOpenMonth(open ? null : s.month)} className="flex min-h-14 w-full items-center gap-3 text-left">
                        <span className="min-w-0 flex-1">
                          <span className="block text-[15px] font-bold text-slate-900">{monthName(s.month)}</span>
                          <span className="block text-[13px] text-slate-600">{s.final ? 'Final' : 'So far'}</span>
                        </span>
                        <span className="text-right">
                          <span className={`block text-[15px] font-bold tabular-nums ${s.end < 0 ? 'text-rose-700' : 'text-slate-900'}`}>{jmd(s.end)}</span>
                          <span className="block text-[13px] text-slate-600">left at the end</span>
                        </span>
                        {open ? <ChevronDown className="h-5 w-5 text-slate-500" aria-hidden /> : <ChevronRight className="h-5 w-5 text-slate-500" aria-hidden />}
                      </button>
                      {open ? (
                        <dl className="divide-y divide-[#eef0f6] border-t border-[#eef0f6] pb-1 text-[14px]">
                          {[
                            ['Start', jmd(s.start)],
                            ['Top-ups', s.topups ? jmd(s.topups) : '—'],
                            ['Fuel used', jmd(s.fuel)],
                            ['Card charges', jmd(s.cardCharges)],
                            ...s.cards.map((c) => [`Card ${c.cardCode} · ${c.fills} fill${c.fills === 1 ? '' : 's'} · ${c.litres.toFixed(1)} L`, jmd(c.fuel)]),
                          ].map(([label, value]) => (
                            <div key={label} className="flex items-center justify-between gap-3 py-2.5">
                              <dt className="min-w-0 text-slate-600">{label}</dt>
                              <dd className="shrink-0 font-semibold tabular-nums text-slate-900">{value}</dd>
                            </div>
                          ))}
                        </dl>
                      ) : null}
                    </SCard>
                  );
                })}
              </>
            }
          />
        ) : null}
        {children(cardStats)}
      </>
    );
  }

  return (
    <div className="space-y-6">
      {show && (
        <section className="space-y-3" aria-label="Roam fuel card money">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Roam Fuels account</h2>
              {account?.updatedAt ? <p className="text-sm text-slate-500" data-testid="fuel-money-updated">Updated {updatedText(account.updatedAt)}</p> : null}
            </div>
            <Button variant="outline" className="min-h-11" onClick={() => void load()} disabled={loading}>
              {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              Refresh
            </Button>
          </div>
          {loading && !account ? (
            <p className="flex items-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading your fuel money…
            </p>
          ) : error && !account ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
              <span>Couldn’t load your fuel money: {error}</span>
              <Button variant="outline" className="min-h-11" onClick={() => void load()}>
                Try again
              </Button>
            </div>
          ) : account && tm ? (
            <>
            {lowNote ? (
              <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" data-testid="fuel-money-low">
                <b>{lowNote}</b> Top up with Roam so the cards keep working.
              </p>
            ) : null}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Box
                label="Fuel money left"
                sub={account.balance < 0 ? 'Top up with Roam to clear this.' : sent ? `${jmd(sent)} more on the way` : 'Prepaid money not used yet.'}
              >
                {account.balance < 0 ? (
                  <span className="text-rose-700">You owe Roam {jmd(Math.abs(account.balance))}</span>
                ) : (
                  <span className={account.low ? 'text-amber-700' : 'text-emerald-700'}>{jmd(account.balance)}</span>
                )}
              </Box>
              <Box label="Spent today" sub={fillsText(account.spent.todayFills)}>{jmd(account.spent.today)}</Box>
              <Box label="Spent this week" sub={fillsText(account.spent.weekFills)}>{jmd(account.spent.week)}</Box>
              <Box label="Spent this month" sub={`${fillsText(tm.fills)} · ${tm.litres.toFixed(1)} L`}>{jmd(tm.fuel)}</Box>
            </div>
            </>
          ) : null}
        </section>
      )}

      {children(cardStats)}

      {account?.hasRoamCards && account.statements.length > 0 && (
        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white" aria-label="Fuel card statements">
          <div className="border-b border-slate-100 bg-slate-50 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Statements</h2>
            <p className="text-sm text-slate-600">
              Last top-up: {account.lastTopup ? `${jmd(account.lastTopup.amount)} on ${shortDate(account.lastTopup.date)}` : 'none yet'}
              {account.cardPrice ? ` · Card charge: ${jmd(account.cardPrice)} a card each month` : ''}
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2">Month</th>
                  <th className="px-3 py-2 text-right">Start</th>
                  <th className="px-3 py-2 text-right">Top-ups</th>
                  <th className="px-3 py-2 text-right">Fuel used</th>
                  <th className="px-3 py-2 text-right">Card charges</th>
                  <th className="px-3 py-2 text-right">End</th>
                </tr>
              </thead>
              <tbody>
                {account.statements.map((s) => {
                  const open = openMonth === s.month;
                  return (
                    <React.Fragment key={s.month}>
                      <tr
                        className="cursor-pointer border-t border-slate-100 hover:bg-slate-50"
                        onClick={() => setOpenMonth(open ? null : s.month)}
                      >
                        <td className="px-3 py-3">
                          <span className="inline-flex min-h-11 items-center gap-1 font-medium">
                            {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                            {monthName(s.month)}
                          </span>
                          {!s.final && <span className="ml-5 block text-xs text-amber-700">So far</span>}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">{jmd(s.start)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{s.topups ? jmd(s.topups) : '—'}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{jmd(s.fuel)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{jmd(s.cardCharges)}</td>
                        <td className={`px-3 py-3 text-right font-semibold tabular-nums ${s.end < 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                          {jmd(s.end)}
                        </td>
                      </tr>
                      {open && (
                        <tr className="bg-slate-50">
                          <td colSpan={6} className="px-6 py-3">
                            {s.cards.length ? (
                              <table className="w-full text-xs">
                                <thead className="text-left text-slate-500">
                                  <tr>
                                    <th className="py-1">Card</th>
                                    <th className="py-1 text-right">Fills</th>
                                    <th className="py-1 text-right">Litres</th>
                                    <th className="py-1 text-right">Fuel</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {s.cards.map((c) => (
                                    <tr key={c.cardCode} className="border-t border-slate-200">
                                      <td className="py-2 font-mono">{c.cardCode}</td>
                                      <td className="py-2 text-right tabular-nums">{c.fills}</td>
                                      <td className="py-2 text-right tabular-nums">{c.litres.toFixed(2)}</td>
                                      <td className="py-2 text-right tabular-nums">{jmd(c.fuel)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            ) : (
                              <p className="text-xs text-slate-500">No card use this month.</p>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
