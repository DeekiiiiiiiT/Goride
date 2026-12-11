/** Statements → Projections (Stitch Screens 7, 8 and 9). An estimate, worked out on the page from the server's averages. */
import { useMemo, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Car, Minus, Plus, TrendingUp, Wallet } from 'lucide-react';
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { buildProjection, dayLabel, type CarPurchase, type WhatIf } from '@roam/finance-core';
import { CardError, CardSkeleton, Chip, cx, jmd, r } from '../../reports/reportsUi';
import { Dialog, fieldClass } from '../../reports/Overlay';
import { useProjectionBase } from './statementsApi';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthName = (ym: string, year = true) => `${MONTHS[Number(ym.slice(5, 7)) - 1]}${year ? ` ${ym.slice(0, 4)}` : ''}`;

function signed(v: number, plus = false): string {
  if (v < -0.005) return `−${jmd(Math.abs(v))}`;
  return plus && v > 0.005 ? `+${jmd(v)}` : jmd(v);
}

function short(v: number): string {
  const a = Math.abs(v);
  const s = a >= 1_000_000 ? `${(a / 1_000_000).toFixed(1)}M` : a >= 1000 ? `${Math.round(a / 1000)}k` : String(Math.round(a));
  return `${v < 0 ? '−' : ''}J$${s}`;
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
    <div className={cx(r.card, 'p-4 sm:p-5 border-t-4')} style={{ borderTopColor: accent }}>
      <div className="flex items-start justify-between gap-2">
        <p className={cx(r.label, r.muted)}>{label}</p>
        <span className={cx('w-9 h-9 rounded-full inline-flex items-center justify-center', r.tone[tone])}>{icon}</span>
      </div>
      <p className={cx(r.cardNumber, 'mt-3', valueTone === 'green' && r.green, valueTone === 'red' && r.red)}>{value}</p>
      <p className={cx(r.small, r.muted, 'mt-1')}>{sub}</p>
    </div>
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
  return (
    <Dialog
      title="Add a car purchase"
      subtitle="Only for the projection. Nothing is saved to your books."
      onClose={onClose}
      width={560}
      testId="proj-purchase-dialog"
      footer={
        <>
          <button type="button" className={r.btn} onClick={onClose}>Cancel</button>
          <button
            type="button"
            className={r.btnPrimary}
            disabled={!ok}
            onClick={() => onSave({ label: label.trim(), price: p, buyMonth, payWith, deposit: payWith === 'cash' ? p : num(deposit), loanPaymentMonth: payWith === 'cash' ? 0 : num(payment), earnFrom })}
          >
            Add to projection
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="space-y-1.5 sm:col-span-2">
          <span className={r.label}>Which car</span>
          <input className={fieldClass} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Toyota Axio 2019" />
        </label>
        <label className="space-y-1.5">
          <span className={r.label}>Price</span>
          <input className={fieldClass} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="J$" />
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
                className={cx(r.card, 'p-4 text-left min-h-[44px]', payWith === k && 'border-[#4f46e5] ring-2 ring-[#4f46e5]/30')}
              >
                <p className={r.label}>{k === 'loan' ? 'Loan' : 'Cash'}</p>
                <p className={cx(r.small, r.muted)}>{k === 'loan' ? 'A deposit now, then a payment each month' : 'The whole price in one month'}</p>
              </button>
            ))}
          </div>
        </div>
        {payWith === 'loan' ? (
          <>
            <label className="space-y-1.5">
              <span className={r.label}>Deposit</span>
              <input className={fieldClass} inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value)} placeholder="J$" />
            </label>
            <label className="space-y-1.5">
              <span className={r.label}>Loan payment a month</span>
              <input className={fieldClass} inputMode="decimal" value={payment} onChange={(e) => setPayment(e.target.value)} placeholder="J$" />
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
    </Dialog>
  );
}

export function ProjectionsTab() {
  const q = useProjectionBase();
  const [cars, setCars] = useState<number | null>(null);
  const [trips, setTrips] = useState(0);
  const [purchase, setPurchase] = useState<CarPurchase | null>(null);
  const [dialog, setDialog] = useState(false);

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
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className={r.h2}>Cash Flow Projection</h2>
          <Chip tone="indigo">Estimate</Chip>
        </div>
        <p className={cx(r.body, r.muted)}>
          What your cash could look like month by month if the next year is like the last 12 weeks ({dayLabel(base.weeks.from)} – {dayLabel(base.weeks.to)}).
        </p>
      </div>

      {proj.belowZero ? (
        <div className="rounded-2xl border border-[#ffdad6] bg-[#fff5f4] px-4 py-3 dark:bg-[#3b1414] dark:border-[#7f1d1d]" data-testid="proj-below-zero">
          <p className={cx(r.body, r.red, 'flex items-center gap-2')}>
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong>Cash goes below zero</strong> in {monthName(proj.belowZero.from)}
              {proj.belowZero.to !== proj.belowZero.from ? ` to ${monthName(proj.belowZero.to)}` : ''}
              {proj.backAboveZero ? `, back above zero in ${monthName(proj.backAboveZero)}` : ''}. Lowest: {signed(proj.lowest.endCash)}.
            </span>
          </p>
        </div>
      ) : null}
      {!base.startCashKnown ? (
        <p className={cx(r.small, r.amber)}>No bank statement yet, so the projection starts from J$0. Upload one in Bank &amp; Cards.</p>
      ) : base.cashCoveredTo && base.cashCoveredTo < base.today ? (
        <p className={cx(r.small, r.muted)}>Cash today is your last bank statement balance ({dayLabel(base.cashCoveredTo)} {base.cashCoveredTo.slice(0, 4)}).</p>
      ) : null}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Card label="Cash today" value={signed(base.startCash)} sub={`${dayLabel(base.today)} ${base.today.slice(0, 4)}`} icon={<Wallet className="w-4 h-4" />} tone="grey" accent="#c7c4d8" />
        <Card label="Money in · 12 months" value={jmd(proj.totalIn)} sub={`About ${jmd(proj.totalIn / 12)} a month`} icon={<ArrowDown className="w-4 h-4" />} tone="green" accent="#006c4a" />
        <Card label="Money out · 12 months" value={jmd(proj.totalOut)} sub={loansNote.length ? 'Includes loan payments' : 'Driver pay, fuel, tolls and bills'} icon={<ArrowUp className="w-4 h-4" />} tone="grey" accent="#c7c4d8" />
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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className={cx(r.card, 'p-5 lg:col-span-2')}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className={r.h3}>Cash at the end of each month</h3>
            <div className={cx(r.xs, r.muted, 'flex items-center gap-3')}>
              <span className="inline-flex items-center gap-1"><span className="w-3 h-0.5 bg-[#4f46e5]" /> Ending cash</span>
              {plain ? <span className="inline-flex items-center gap-1"><span className="w-3 border-t border-dashed border-[#777587]" /> Without the purchase</span> : null}
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#006e4c]" /> Money in</span>
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#c7c4d8]" /> Money out</span>
            </div>
          </div>
          <div className="h-[260px] mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chart} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                <CartesianGrid stroke="#eaedff" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#777587' }} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={short} tick={{ fontSize: 11, fill: '#777587' }} axisLine={false} tickLine={false} width={64} />
                <Tooltip formatter={(v: number | string) => jmd(Number(v))} />
                <ReferenceLine y={0} stroke="#ba1a1a" strokeDasharray="4 4" />
                <Bar dataKey="moneyIn" name="Money in" fill="#006e4c" barSize={8} radius={[2, 2, 0, 0]} />
                <Bar dataKey="moneyOut" name="Money out" fill="#c7c4d8" barSize={8} radius={[2, 2, 0, 0]} />
                {plain ? <Line dataKey="without" name="Without the purchase" stroke="#777587" strokeDasharray="5 4" dot={false} /> : null}
                <Line dataKey="cash" name="Ending cash" stroke="#4f46e5" strokeWidth={2} dot={{ r: 3 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className={cx(r.card, 'p-5 space-y-5')} data-testid="proj-what-if">
          <h3 className={r.h3}>What if</h3>
          <div>
            <p className={r.label}>Cars working</p>
            <div className="mt-2 inline-flex items-center rounded-xl border border-[#c7c4d8] dark:border-[#2a2a35]">
              <button type="button" className="w-11 h-11 inline-flex items-center justify-center" aria-label="One car fewer" onClick={() => setCars(Math.max(0, (cars ?? carsNow) - 1))}>
                <Minus className="w-4 h-4" />
              </button>
              <span className={cx(r.label, 'w-10 text-center tabular-nums')} data-testid="proj-cars">{cars ?? carsNow}</span>
              <button type="button" className="w-11 h-11 inline-flex items-center justify-center" aria-label="One car more" onClick={() => setCars(Math.min(50, (cars ?? carsNow) + 1))}>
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
            <div className="rounded-xl border border-[#c3c0ff] bg-[#f2f3ff] p-3 dark:bg-[#1e1b4b] dark:border-[#3730a3]" data-testid="proj-purchase">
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
        </section>
      </div>

      <section className={cx(r.card, 'overflow-hidden')}>
        <h3 className={cx(r.h3, 'px-5 sm:px-6 py-4')}>Month by month</h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px]">
            <thead>
              <tr className="border-y border-[#c7c4d8] dark:border-[#2a2a35]">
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
                  <td className={cx(r.td, 'text-right last:pr-5 sm:last:pr-6 font-medium', m.endCash < 0 && cx(r.red, 'bg-[#fff5f4] dark:bg-[#3b1414]'))}>{signed(m.endCash)}</td>
                </tr>
              ))}
              <tr className="border-t border-[#c7c4d8] bg-[#f2f3ff] dark:bg-[#1f1f2a]">
                <td className={cx(r.td, 'first:pl-5 sm:first:pl-6 font-semibold')}>12 months</td>
                <td className={cx(r.td, 'text-right font-semibold')}>{jmd(proj.totalIn)}</td>
                <td className={cx(r.td, 'text-right font-semibold')}>{signed(-proj.totalOut)}</td>
                <td className={cx(r.td, 'text-right font-semibold', proj.totalIn - proj.totalOut >= 0 ? r.green : r.red)}>{signed(proj.totalIn - proj.totalOut, true)}</td>
                <td className={cx(r.td, 'text-right last:pr-5 sm:last:pr-6 font-semibold')}>{signed(proj.endCash)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className={cx(r.small, r.muted, 'px-5 sm:px-6 py-3 border-t border-[#c7c4d8]/60')}>
          Money out includes driver pay, fuel, tolls and running costs at the average of the last 12 weeks
          {loansNote.length ? `, and loan payments: ${loansNote.join('; ')}` : ''}. {base.bills?.length ? 'Insurance, registration, fitness and other bills from Business Finance land on the month they are due.' : 'Add your bills in Business Finance to see renewals on the month they are due.'}
        </p>
      </section>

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
