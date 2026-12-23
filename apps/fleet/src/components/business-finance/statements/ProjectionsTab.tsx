/** Statements → Projections (Stitch Screens 7, 8 and 9). An estimate, worked out on the page from the server's averages. */
import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Car, Minus, Plus, TrendingUp, Wallet } from 'lucide-react';
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { buildProjection, dayLabel, type CarPurchase, type WhatIf } from '@roam/finance-core';
import { CardError, CardSkeleton, Chip, cx, jmd, r, StatTile } from './stLook';
import { useIsCompact, useIsMobile } from '../../ui/use-mobile';
import { Dialog, fieldClass, Sheet } from './stLook';
import { useProjectionBase } from './statementsApi';
import { NotOnPhone, PhoneAlert, PhoneHelp, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneStats } from '../../phone/PhoneStats';
import { usePhoneSections } from '../../phone/PhoneSections';
import { PhoneRowCard, PhoneRowGroup } from '../PhoneRow';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthName = (ym: string, year = true) => `${MONTHS[Number(ym.slice(5, 7)) - 1]}${year ? ` ${ym.slice(0, 4)}` : ''}`;

function signed(v: number, plus = false): string {
  if (v < -0.005) return `−${jmd(Math.abs(v))}`;
  return plus && v > 0.005 ? `+${jmd(v)}` : jmd(v);
}

function short(v: number): string {
  const a = Math.abs(v);
  const s = a >= 1_000_000 ? `${(a / 1_000_000).toFixed(1)}M` : a >= 1000 ? `${Math.round(a / 1000)}k` : String(Math.round(a));
  return (v < 0 ? '−' : '') + 'J$' + s;
}

function Card({ label, value, sub, icon, tone, accent, valueTone }: {
  label: string;
  value: string;
  sub: React.ReactNode;
  icon: React.ReactNode;
  tone: 'indigo' | 'grey' | 'green' | 'red';
  accent: string;
  valueTone?: 'green' | 'red';
}) {
  return (
    <StatTile label={label} value={value} sub={sub} icon={icon} tone={tone} accent={accent} valueClass={valueTone === 'green' ? r.green : valueTone === 'red' ? r.red : undefined} />
  );
}

function PurchaseDialog({ startMonth, initial, onClose, onSave }: {
  startMonth: string;
  initial: CarPurchase | null;
  onClose: () => void;
  onSave: (p: CarPurchase) => void;
}) {
  const months = Array.from({ length: 12 }, (_, i) => {
    const y = Number(startMonth.slice(0, 4));
    const m = Number(startMonth.slice(5, 7)) - 1 + i;
    return `${y + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`;
  });
  const [label, setLabel] = useState(initial?.label ?? 'New car');
  const [price, setPrice] = useState(initial ? String(initial.price) : '');
  const [buyMonth, setBuyMonth] = useState(initial?.buyMonth ?? months[2]);
  const [payWith, setPayWith] = useState<'loan' | 'cash'>(initial?.payWith ?? 'loan');
  const [deposit, setDeposit] = useState(initial ? String(initial.deposit) : '');
  const [payment, setPayment] = useState(initial ? String(initial.loanPaymentMonth) : '');
  const [earnFrom, setEarnFrom] = useState(initial?.earnFrom ?? months[3]);
  const num = (s: string) => Number(s.replace(/[^0-9.]/g, '')) || 0;
  const p = num(price);
  const ok = p > 0 && label.trim() && earnFrom >= buyMonth && (payWith === 'cash' || (num(deposit) <= p && num(payment) > 0));
  const phone = useIsMobile();
  const footer = (
        <>
          <button type="button" className={cx(r.btn, phone && 'flex-1')} onClick={onClose}>Cancel</button>
          <button
            type="button"
            className={cx(r.btnPrimary, phone && "flex-1")}
            disabled={!ok}
            onClick={() => onSave({ label: label.trim(), price: p, buyMonth, payWith, deposit: payWith === 'cash' ? p : num(deposit), loanPaymentMonth: payWith === 'cash' ? 0 : num(payment), earnFrom })}
          >
            Add to projection
          </button>
        </>
  );
  const body = (
    <div data-testid={phone ? "proj-purchase-dialog" : undefined}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="space-y-1.5 sm:col-span-2">
          <span className={r.label}>Which car</span>
          <input className={fieldClass} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Toyota Axio 2019" />
        </label>
        <label className="space-y-1.5">
          <span className={r.label}>Price</span>
          <span className="relative block"><span aria-hidden className={cx("pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[15px]", r.muted)}>J$</span><input className={cx(fieldClass, "!pl-11")} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="0.00" /></span>
        </label>
        <label className="space-y-1.5">
          <span className={r.label}>Month you buy it</span>
          <select
            className={fieldClass}
            value={buyMonth}
            onChange={(e) => {
              const b = e.target.value;
              setBuyMonth(b);
              if (earnFrom < b) setEarnFrom(months[Math.min(months.indexOf(b) + 1, months.length - 1)]);
            }}
          >
            {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
          </select>
        </label>
        <div className="space-y-1.5 sm:col-span-2">
          <span className={r.label}>Paid with</span>
          <div className="grid grid-cols-2 gap-3">
            {(['loan', 'cash'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setPayWith(k)}
                aria-pressed={payWith === k}
                className={cx('rounded-2xl border-[1.5px] border-[#e2e8f0] bg-white text-left min-h-[52px] dark:border-slate-700 dark:bg-slate-900', phone ? 'flex items-center justify-center px-4 py-2 text-center' : 'p-4', payWith === k && '!border-[#4f46e5] !bg-[#f5f6fe] dark:!bg-indigo-950/40')}
              >
                <p className={r.label}>{k === 'loan' ? 'Loan' : 'Cash'}</p>
                {phone ? null : <p className={cx(r.small, r.muted)}>{k === 'loan' ? 'A deposit now, then a payment each month' : 'The whole price in one month'}</p>}
              </button>
            ))}
          </div>
        </div>
        {payWith === 'loan' ? (
          <>
            <label className="space-y-1.5">
              <span className={r.label}>Deposit</span>
              <span className="relative block"><span aria-hidden className={cx("pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[15px]", r.muted)}>J$</span><input className={cx(fieldClass, "!pl-11")} inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value)} placeholder="0.00" /></span>
            </label>
            <label className="space-y-1.5">
              <span className={r.label}>Loan payment a month</span>
              <span className="relative block"><span aria-hidden className={cx("pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[15px]", r.muted)}>J$</span><input className={cx(fieldClass, "!pl-11")} inputMode="decimal" value={payment} onChange={(e) => setPayment(e.target.value)} placeholder="0.00" /></span>
            </label>
          </>
        ) : null}
        <label className="space-y-1.5 sm:col-span-2">
          <span className={r.label}>Starts earning</span>
          <select className={fieldClass} value={earnFrom} onChange={(e) => setEarnFrom(e.target.value)}>
            {months.filter((m) => m >= buyMonth).map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
          </select>
          <span className={cx(r.small, r.muted, 'block')}>From then it earns and costs what an average car does now.</span>
        </label>
      </div>
      {payWith === 'loan' && num(deposit) > p ? <p className={cx(r.small, r.red, 'mt-3')}>The deposit cannot be more than the price.</p> : null}
    </div>
  );
  const title = "Add a car purchase";
  const subtitle = "Only for the projection. Nothing is saved to your books.";
  if (phone) {
    return (
      <Sheet title={title} subtitle={subtitle} onClose={onClose} footer={footer}>
        {body}
      </Sheet>
    );
  }
  return (
    <Dialog title={title} subtitle={subtitle} onClose={onClose} width={560} testId="proj-purchase-dialog" footer={footer}>
      {body}
    </Dialog>
  );
}

export function ProjectionsTab() {
  const q = useProjectionBase();
  const [cars, setCars] = useState<number | null>(null);
  const [trips, setTrips] = useState(0);
  const [purchase, setPurchase] = useState<CarPurchase | null>(null);
  const [dialog, setDialog] = useState(false);
  const phone = useIsCompact();
  const onPhone = usePhoneFrame() !== null;
  const parts = usePhoneSections('Projection parts', [
    { id: 'months', label: 'Months' },
    { id: 'chart', label: 'Chart' },
    { id: 'what-if', label: 'What if' },
  ]);

  const base = q.data;
  const carsNow = base?.carsNow ?? 0;
  const whatIf: WhatIf = { cars: cars ?? carsNow, tripsPercent: trips, purchase };
  const proj = useMemo(() => (base ? buildProjection(base, whatIf) : null), [base, whatIf.cars, trips, purchase]); // eslint-disable-line react-hooks/exhaustive-deps
  const plain = useMemo(() => (base && purchase ? buildProjection(base, { ...whatIf, purchase: null }) : null), [base, whatIf.cars, trips, purchase]); // eslint-disable-line react-hooks/exhaustive-deps

  if (q.isLoading) {
    return (
      <section className={cx(r.card, 'p-6')}>
        <CardSkeleton lines={8} />
      </section>
    );
  }
  if (q.isError || !base || !proj) {
    return (
      <section className={cx(r.card, 'p-6')}>
        <CardError title="Projections" error={q.error} onRetry={() => void q.refetch()} />
      </section>
    );
  }

  const last = proj.months[proj.months.length - 1];
  const changed = cars != null || trips !== 0 || purchase != null;
  const chart = proj.months.map((m, i) => ({
    label: monthName(m.month, false),
    cash: m.endCash,
    without: plain ? plain.months[i].endCash : undefined,
    moneyIn: m.moneyIn,
    moneyOut: m.moneyOut,
  }));
  const loansNote = [
    ...base.loans.map((l) => `${l.lender} ${jmd(l.monthlyPayment)} a month`),
    ...(purchase && purchase.payWith === 'loan' ? [`the planned loan for ${purchase.label} ${jmd(purchase.loanPaymentMonth)} a month`] : []),
  ];

  return (
    <section className="space-y-5" data-testid="statements-projections">
      {parts.strip}
      <PhoneHelp><div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className={r.h2}>Cash Flow Projection</h2>
          <Chip tone="indigo">Estimate</Chip>
        </div>
        <p className={cx(r.body, r.muted)}>
          What your cash could look like month by month if the next year is like the last 12 weeks ({dayLabel(base.weeks.from)} – {dayLabel(base.weeks.to)}).
        </p>
      </div></PhoneHelp>

      {proj.belowZero ? (
        <PhoneAlert
          id="proj-below-zero"
          tone="danger"
          title={`Cash goes below zero in ${monthName(proj.belowZero.from)}${proj.belowZero.to !== proj.belowZero.from ? ` to ${monthName(proj.belowZero.to)}` : ''}`}
          body={`${proj.backAboveZero ? `Back above zero in ${monthName(proj.backAboveZero)}. ` : ''}Lowest: ${signed(proj.lowest.endCash)}.`}
        >
        <div className="rounded-2xl bg-[#fff1f2] px-4 py-3 dark:bg-rose-950/40" data-testid="proj-below-zero">
          <p className={cx(r.body, r.red, 'flex items-center gap-2')}>
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong>Cash goes below zero</strong> in {monthName(proj.belowZero.from)}
              {proj.belowZero.to !== proj.belowZero.from ? ` to ${monthName(proj.belowZero.to)}` : ''}
              {proj.backAboveZero ? `, back above zero in ${monthName(proj.backAboveZero)}` : ''}. Lowest: {signed(proj.lowest.endCash)}.
            </span>
          </p>
        </div>
        </PhoneAlert>
      ) : null}
      {!base.startCashKnown ? (
        <PhoneAlert id="proj-no-cash" tone="warning" title="The projection starts from J$0" body="No bank statement yet. Upload one in Bank & Cards.">
          <p className={cx(r.small, r.amber)}>No bank statement yet, so the projection starts from J$0. Upload one in Bank &amp; Cards.</p>
        </PhoneAlert>
      ) : base.cashCoveredTo && base.cashCoveredTo < base.today ? (
        <PhoneHelp><p className={cx(r.small, r.muted)}>Cash today is your last bank statement balance ({dayLabel(base.cashCoveredTo)} {base.cashCoveredTo.slice(0, 4)}).</p></PhoneHelp>
      ) : null}

      <PhoneStats
        items={[
          { label: 'Cash today', value: signed(base.startCash) },
          { label: `Cash in ${monthName(last.month)}`, value: signed(proj.endCash), tone: proj.endCash < 0 ? 'bad' : 'good' },
        ]}
      >
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Card label="Cash today" value={signed(base.startCash)} sub={`${dayLabel(base.today)} ${base.today.slice(0, 4)}`} icon={<Wallet className="w-4 h-4" />} tone="grey" accent="#cbd5e1" />
        <Card label="Money in · 12 months" value={jmd(proj.totalIn)} sub={`About ${jmd(proj.totalIn / 12)} a month`} icon={<ArrowDown className="w-4 h-4" />} tone="green" accent="#059669" />
        <Card label="Money out · 12 months" value={jmd(proj.totalOut)} sub={loansNote.length ? 'Includes loan payments' : 'Driver pay, fuel, tolls and bills'} icon={<ArrowUp className="w-4 h-4" />} tone="grey" accent="#cbd5e1" />
        <Card
          label={`Cash in ${monthName(last.month)}`}
          value={signed(proj.endCash)}
          sub={`Lowest month: ${monthName(proj.lowest.month)} · ${signed(proj.lowest.endCash)}`}
          icon={<TrendingUp className="w-4 h-4" />}
          tone={proj.endCash < 0 ? 'red' : 'indigo'}
          accent="#4f46e5"
          valueTone={proj.endCash < 0 ? 'red' : 'green'}
        />
      </div>
      </PhoneStats>

      <div className={cx('grid grid-cols-1 lg:grid-cols-3 gap-4', parts.show('months') && onPhone && 'hidden')}>
        {parts.show('chart') ? <section className={cx(r.card, 'p-5 lg:col-span-2')}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className={r.h3}>Cash at the end of each month</h3>
            <div className={cx(r.xs, r.muted, 'flex flex-wrap items-center gap-3')}>
              <span className="inline-flex items-center gap-1"><span className="w-3 h-0.5 bg-[#4f46e5]" /> Ending cash</span>
              {plain ? <span className="inline-flex items-center gap-1"><span className="w-3 border-t border-dashed border-[#94a3b8]" /> Without the purchase</span> : null}
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#059669]" /> Money in</span>
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#cbd5e1]" /> Money out</span>
            </div>
          </div>
          <div className="h-[260px] mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chart} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                <CartesianGrid stroke="#eef0f6" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={short} tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} width={64} />
                <Tooltip formatter={(v) => jmd(Number(v))} />
                <ReferenceLine y={0} stroke="#e11d48" strokeDasharray="4 4" />
                <Bar dataKey="moneyIn" name="Money in" fill="#059669" barSize={8} radius={[2, 2, 0, 0]} />
                <Bar dataKey="moneyOut" name="Money out" fill="#cbd5e1" barSize={8} radius={[2, 2, 0, 0]} />
                {plain ? <Line dataKey="without" name="Without the purchase" stroke="#94a3b8" strokeDasharray="5 4" dot={false} /> : null}
                <Line dataKey="cash" name="Ending cash" stroke="#4f46e5" strokeWidth={2} dot={{ r: 3 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section> : null}

        {parts.show('what-if') ? <section className={cx(r.card, 'p-5 space-y-5')} data-testid="proj-what-if">
          <NotOnPhone><h3 className={r.h3}>What if</h3></NotOnPhone>
          <div>
            <p className={r.label}>Cars working</p>
            <div className="mt-2 inline-flex items-center gap-3">
              <button type="button" className={cx(r.btn, '!w-[52px] !px-0')} aria-label="One car fewer" onClick={() => setCars(Math.max(0, (cars ?? carsNow) - 1))}>
                <Minus className="w-4 h-4" />
              </button>
              <span className={cx(r.label, 'w-10 text-center tabular-nums')} data-testid="proj-cars">{cars ?? carsNow}</span>
              <button type="button" className={cx(r.btn, '!w-[52px] !px-0')} aria-label="One car more" onClick={() => setCars(Math.min(50, (cars ?? carsNow) + 1))}>
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between">
              <p className={r.label}>Trips compared with now</p>
              <span className={cx(r.label, r.indigo)}>{trips > 0 ? '+' : ''}{trips}%</span>
            </div>
            <input type="range" min={-20} max={20} step={5} value={trips} onChange={(e) => setTrips(Number(e.target.value))} className="w-full mt-2 accent-[#4f46e5] min-h-[44px]" aria-label="Trips compared with now" />
            <div className={cx(r.xs, r.muted, 'flex justify-between')}><span>−20%</span><span>0%</span><span>+20%</span></div>
          </div>
          {purchase ? (
            <div className="rounded-2xl bg-[#f5f6fe] p-4 dark:bg-slate-800/60" data-testid="proj-purchase">
              <p className={cx(r.label, 'flex items-center gap-2')}><Car className="w-4 h-4" /> {purchase.label}</p>
              <p className={cx(r.small, r.muted)}>
                {jmd(purchase.price)} in {monthName(purchase.buyMonth)} · {purchase.payWith === 'cash' ? 'cash' : `deposit ${jmd(purchase.deposit)}, ${jmd(purchase.loanPaymentMonth)} a month`} · earns from {monthName(purchase.earnFrom)}
              </p>
              <div className="flex gap-2 mt-2">
                <button type="button" className={r.btn} onClick={() => setDialog(true)}>Change</button>
                <button type="button" className={r.btn} onClick={() => setPurchase(null)}>Take out</button>
              </div>
            </div>
          ) : (
            <button type="button" className={cx(r.btn, 'w-full')} onClick={() => setDialog(true)}>Add a car purchase</button>
          )}
          <button type="button" className={cx(r.btn, 'w-full')} disabled={!changed} onClick={() => { setCars(null); setTrips(0); setPurchase(null); }}>Reset</button>
        </section> : null}
      </div>

      {onPhone ? (
        <>
          <PhoneHelp>
            Money out includes driver pay, fuel, tolls and running costs at the average of the last 12 weeks
            {loansNote.length ? `, and loan payments: ${loansNote.join('; ')}` : ''}. {base.bills?.length ? 'Insurance, registration, fitness and other bills from Business Finance land on the month they are due.' : 'Add your bills in Business Finance to see renewals on the month they are due.'}
          </PhoneHelp>
          {parts.show('months') ? (
            <PhoneRowCard data-testid="proj-month-cards">
              {[
                { key: 'total', title: 'All 12 months', notes: [] as string[], moneyIn: proj.totalIn, moneyOut: proj.totalOut, change: proj.totalIn - proj.totalOut, endCash: null },
                ...proj.months.map((m) => ({ key: m.month, title: monthName(m.month), notes: m.notes, moneyIn: m.moneyIn, moneyOut: m.moneyOut, change: m.change, endCash: m.endCash })),
              ].map((m) => (
                <React.Fragment key={m.key}>
                <div className={cx('px-4 py-2.5', (m.endCash ?? 0) < 0 && 'bg-[#fff1f2]')} data-testid={m.endCash == null ? undefined : `proj-month-${m.key}`}>
                  <p className="flex items-baseline justify-between gap-2 text-[15px] font-bold text-[#0b1026]">
                    <span className="mr-auto">{m.title}</span>
                    <span className={cx('tabular-nums', m.endCash != null && 'text-[13px] font-semibold', m.change >= 0 ? r.green : r.red)}>{signed(m.change, true)}</span>
                    {m.endCash == null ? null : <span className={cx('tabular-nums', m.endCash < 0 && r.red)}>{signed(m.endCash)}</span>}
                  </p>
                  <p className="mt-0.5 flex flex-wrap justify-between gap-x-3 text-[13px] leading-[18px] tabular-nums text-[#64748b]">
                    <span>In {jmd(m.moneyIn)}</span>
                    <span>Out {jmd(m.moneyOut)}</span>
                  </p>
                  {m.notes.map((n, i) => <p key={`${i}-${n}`} className={cx(r.small, r.amber)}>{n}</p>)}
                </div>
                {m.endCash == null ? <PhoneRowGroup right={<span>Change · Cash at the end</span>}>Month</PhoneRowGroup> : null}
                </React.Fragment>
              ))}
            </PhoneRowCard>
          ) : null}
        </>
      ) : (
      <section className={cx(r.card, 'overflow-hidden')}>
        <h3 className={cx(r.h3, 'px-5 sm:px-6 py-4')}>Month by month</h3>
        {phone ? (
          <ul className="space-y-3 px-5 pb-5" data-testid="proj-month-cards">
            {[
              ...proj.months.map((m) => ({ key: m.month, title: monthName(m.month), notes: m.notes, moneyIn: m.moneyIn, moneyOut: m.moneyOut, change: m.change, endCash: m.endCash, total: false })),
              { key: 'total', title: '12 months', notes: [] as string[], moneyIn: proj.totalIn, moneyOut: proj.totalOut, change: proj.totalIn - proj.totalOut, endCash: proj.endCash, total: true },
            ].map((m) => (
              <li
                key={m.key}
                className={cx('rounded-2xl border p-4', m.total ? 'border-[#e2e8f0] bg-[#f5f6fe] dark:border-slate-700 dark:bg-slate-800/60' : 'border-[#eef0f6] dark:border-slate-800', !m.total && m.endCash < 0 && 'bg-[#fff1f2] dark:bg-rose-950/40')}
                data-testid={m.total ? undefined : `proj-month-${m.key}`}
              >
                <p className={cx(r.label)}>{m.title}</p>
                {m.notes.map((n, i) => <p key={`${i}-${n}`} className={cx(r.small, r.amber)}>{n}</p>)}
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2">
                  <div><dt className={cx(r.small, r.muted)}>Money in</dt><dd className={cx(r.label, 'tabular-nums')}>{jmd(m.moneyIn)}</dd></div>
                  <div><dt className={cx(r.small, r.muted)}>Money out</dt><dd className={cx(r.label, 'tabular-nums')}>{signed(-m.moneyOut)}</dd></div>
                  <div><dt className={cx(r.small, r.muted)}>Change</dt><dd className={cx(r.label, 'tabular-nums', m.change >= 0 ? r.green : r.red)}>{signed(m.change, true)}</dd></div>
                  <div><dt className={cx(r.small, r.muted)}>Cash at the end</dt><dd className={cx(r.label, 'tabular-nums', m.endCash < 0 && r.red)}>{signed(m.endCash)}</dd></div>
                </dl>
              </li>
            ))}
          </ul>
        ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px]">
            <thead>
              <tr className="border-y border-[#e2e8f0] dark:border-slate-800">
                <th className={cx(r.th, 'first:pl-5 sm:first:pl-6')}>Month</th>
                <th className={cx(r.th, 'text-right')}>Money in</th>
                <th className={cx(r.th, 'text-right')}>Money out</th>
                <th className={cx(r.th, 'text-right')}>Change</th>
                <th className={cx(r.th, 'text-right last:pr-5 sm:last:pr-6')}>Cash at the end</th>
              </tr>
            </thead>
            <tbody>
              {proj.months.map((m) => (
                <tr key={m.month} className={r.row} data-testid={`proj-month-${m.month}`}>
                  <td className={cx(r.td, 'first:pl-5 sm:first:pl-6')}>
                    <span className="block">{monthName(m.month)}</span>
                    {m.notes.map((n, i) => <span key={`${i}-${n}`} className={cx(r.small, r.amber, 'block')}>{n}</span>)}
                  </td>
                  <td className={cx(r.td, 'text-right')}>{jmd(m.moneyIn)}</td>
                  <td className={cx(r.td, 'text-right')}>{signed(-m.moneyOut)}</td>
                  <td className={cx(r.td, 'text-right', m.change >= 0 ? r.green : r.red)}>{signed(m.change, true)}</td>
                  <td className={cx(r.td, 'text-right last:pr-5 sm:last:pr-6 font-medium', m.endCash < 0 && cx(r.red, 'bg-[#fff1f2] dark:bg-rose-950/40'))}>{signed(m.endCash)}</td>
                </tr>
              ))}
              <tr className="border-t border-[#e2e8f0] bg-[#f5f6fe] dark:bg-slate-800/60">
                <td className={cx(r.td, 'first:pl-5 sm:first:pl-6 font-semibold')}>12 months</td>
                <td className={cx(r.td, 'text-right font-semibold')}>{jmd(proj.totalIn)}</td>
                <td className={cx(r.td, 'text-right font-semibold')}>{signed(-proj.totalOut)}</td>
                <td className={cx(r.td, 'text-right font-semibold', proj.totalIn - proj.totalOut >= 0 ? r.green : r.red)}>{signed(proj.totalIn - proj.totalOut, true)}</td>
                <td className={cx(r.td, 'text-right last:pr-5 sm:last:pr-6 font-semibold')}>{signed(proj.endCash)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        )}
        <p className={cx(r.small, r.muted, 'px-5 sm:px-6 py-3 border-t border-[#f0f2f8]')}>
          Money out includes driver pay, fuel, tolls and running costs at the average of the last 12 weeks
          {loansNote.length ? `, and loan payments: ${loansNote.join('; ')}` : ''}. {base.bills?.length ? 'Insurance, registration, fitness and other bills from Business Finance land on the month they are due.' : 'Add your bills in Business Finance to see renewals on the month they are due.'}
        </p>
      </section>
      )}

      {dialog ? (
        <PurchaseDialog
          startMonth={base.startMonth}
          initial={purchase}
          onClose={() => setDialog(false)}
          onSave={(p) => {
            setPurchase(p);
            setDialog(false);
          }}
        />
      ) : null}
    </section>
  );
}
