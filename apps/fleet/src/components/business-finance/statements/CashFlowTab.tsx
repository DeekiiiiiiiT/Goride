/** Statements → Cash Flow (Stitch Screens 5 and 6). Money that actually went through the bank. */
import { AlertTriangle, ArrowRightLeft, Check, Landmark, TrendingUp, Wallet } from 'lucide-react';
import { dayLabel, rangeLabel, type CashFlowGroup } from '@roam/finance-core';
import { CardError, CardSkeleton, Chip, cx, jmd, r, StatTile } from './stLook';
import type { UseQueryResult } from '@tanstack/react-query';
import type { CashFlowReport } from './statementsApi';
import { useState } from 'react';
import { OffByPanel } from './OffByPanel';
import { NotOnPhone, PhoneAlert, PhoneHelp, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneStats } from '../../phone/PhoneStats';
import { PhoneRow, PhoneRowCard, PhoneRowGroup } from '../PhoneRow';

function signed(v: number | null, plus = false): string {
  if (v == null) return '—';
  if (v < -0.005) return `−${jmd(Math.abs(v))}`;
  return plus && v > 0.005 ? `+${jmd(v)}` : jmd(v);
}

const shortDay = (d: string) => dayLabel(d).split(' ').slice(0, 3).join(' ');

function Card({ label, value, sub, icon, tone, accent, green }: {
  label: string;
  value: string;
  sub: React.ReactNode;
  icon: React.ReactNode;
  tone: 'indigo' | 'grey' | 'green';
  accent: string;
  green?: boolean;
}) {
  return (
    <StatTile label={label} value={value} sub={sub} icon={icon} tone={tone} accent={accent} valueClass={green ? r.green : undefined} />
  );
}

function GroupRows({ g }: { g: CashFlowGroup }) {
  return (
    <>
      <h3 className={cx(r.h3, 'px-5 sm:px-6 pt-5 pb-2')}>{g.title}</h3>
      {g.lines.map((l) => (
        <div key={l.key} className="flex items-center justify-between gap-3 px-5 sm:px-6 py-3 border-t border-[#f0f2f8] dark:border-slate-800" data-testid={`cf-line-${l.label}`}>
          <p className={r.body}>
            {l.label}
            {l.note ? <span className={cx(r.small, r.muted, 'ml-2')}>{l.note}</span> : null}
            <span className={cx(r.small, r.faint, 'ml-2')}>{l.count === 1 ? '1 line' : `${l.count} lines`}</span>
          </p>
          <span className={cx(r.body, 'tabular-nums whitespace-nowrap', l.amount < -0.005 && r.red)}>{signed(l.amount)}</span>
        </div>
      ))}
      <div className="flex items-center justify-between gap-3 px-5 sm:px-6 py-3 border-t border-[#f0f2f8] bg-[#f5f6fe] dark:bg-slate-800/60">
        <span className={cx(r.body, 'font-semibold')}>{g.title}</span>
        <span className={cx(r.body, 'font-semibold tabular-nums', g.total < -0.005 && r.red)}>{signed(g.total)}</span>
      </div>
    </>
  );
}

export function CashFlowTab({ query, onNavigate }: { query: UseQueryResult<CashFlowReport>; onNavigate: (page: string) => void }) {
  const [why, setWhy] = useState(false);
  const onPhone = usePhoneFrame() !== null;
  if (query.isLoading) {
    return (
      <section className={cx(r.card, 'p-6')}>
        <CardSkeleton lines={8} />
      </section>
    );
  }
  if (query.isError || !query.data) {
    return (
      <section className={cx(r.card, 'p-6')}>
        <CardError title="Cash Flow" error={query.error} onRetry={() => void query.refetch()} />
      </section>
    );
  }
  const { cashFlow: cf, period } = query.data;
  const running = cf.groups.find((g) => g.key === 'running')?.total ?? 0;
  const other = cf.groups.filter((g) => g.key !== 'running').reduce((s, g) => s + g.total, 0);
  const endLabel = shortDay(period.to);
  const nothing = cf.coveredTo == null && !cf.groups.length;

  const bank = () => onNavigate('fleet-financials');

  if (onPhone && !nothing) {
    return (
      <section data-testid="statements-cf">
        <PhoneStats
          items={[
            { label: `Cash on ${shortDay(period.from)}`, value: signed(cf.openingCash) },
            { label: 'From running the cars', value: signed(running, true), tone: running > 0 ? 'good' : undefined },
            { label: 'Cars, loans, transfers', value: signed(other, true) },
            { label: `Cash on ${endLabel}`, value: signed(cf.closingCash) },
          ]}
        />
        <PhoneHelp>
          Only the bank lines you kept in Bank &amp; Cards count. Lines marked Not business are never used. Cash starts from the cash at bank you entered in Set up. Profit is not cash: see the Profit &amp; Loss for what you earned.
        </PhoneHelp>
        {cf.missing.length ? (
          <PhoneAlert
            id="cf-missing"
            tone="warning"
            title="Bank statement missing"
            body={`For ${cf.missing.map((m) => rangeLabel(m.from, m.to)).join(', ')}. Money in that time is not shown.`}
            actionLabel="Upload statement"
            onAction={bank}
          />
        ) : null}
        {(cf.untied || []).length ? (
          <PhoneAlert
            id="cf-untied"
            tone="warning"
            title="A bank statement doesn't add up"
            body={`${(cf.untied || []).map((u) => `${rangeLabel(u.periodFrom, u.periodTo)} is off by ${signed(u.off)}`).join(', ')}. A line may be missing or in twice.`}
            actionLabel="Open Bank & Cards"
            onAction={bank}
          />
        ) : null}
        {query.data.truncated ? <PhoneAlert id="cf-truncated" tone="warning" title="Too many bank lines to show them all" body="Pick a shorter period." /> : null}
        {cf.unsortedCount ? (
          <PhoneAlert
            id="cf-unsorted"
            tone="warning"
            title={cf.unsortedCount === 1 ? '1 bank line is not sorted yet' : `${cf.unsortedCount} bank lines are not sorted yet`}
            body="They are not counted. Keep them or mark them Not business."
            actionLabel="Open Bank & Cards"
            onAction={bank}
          />
        ) : null}
        <PhoneRowCard>
          {!cf.matchesBank ? (
            <div data-testid="cf-see-why">
              <PhoneRow
                bold
                title={(cf.untied || []).length ? "Statement doesn't add up" : cf.missing.length ? 'Bank statement missing' : 'Lines not sorted yet'}
                sub="See why"
                openLabel="See why"
                onOpen={() => setWhy(true)}
              />
            </div>
          ) : null}
          <PhoneRow bold title={`Cash on ${shortDay(period.from)}`} value={signed(cf.openingCash)} />
          {cf.groups.map((g) => (
            <div key={g.key} className="divide-y divide-[#f0f2f8]">
              <PhoneRowGroup>{g.title}</PhoneRowGroup>
              {g.lines.map((l) => (
                <PhoneRow
                  key={l.key}
                  testId={`cf-line-${l.label}`}
                  title={l.label}
                  sub={[l.note, l.count === 1 ? '1 line' : `${l.count} lines`].filter(Boolean).join(' · ')}
                  value={signed(l.amount)}
                  valueClass={l.amount < -0.005 ? r.red : undefined}
                />
              ))}
              <PhoneRow bold title={g.title} value={signed(g.total)} valueClass={g.total < -0.005 ? r.red : undefined} />
            </div>
          ))}
          <PhoneRow bold title="Change in cash" value={signed(cf.change, true)} valueClass={cf.change < -0.005 ? r.red : undefined} />
          <PhoneRow
            bold
            title={`Cash on ${endLabel}`}
            value={signed(cf.closingCash ?? cf.workedOutClosing)}
            under={cf.matchesBank ? <Chip tone="green"><Check className="w-3.5 h-3.5 inline -mt-0.5" /> Complete</Chip> : undefined}
          />
        </PhoneRowCard>
        {why ? <OffByPanel cf={cf} period={period} onNavigate={onNavigate} onClose={() => setWhy(false)} /> : null}
      </section>
    );
  }

  return (
    <section className="space-y-5" data-testid="statements-cf">
      <NotOnPhone><div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className={r.h2}>Cash Flow</h2>
          {cf.matchesBank ? (
            <Chip tone="green"><Check className="w-3.5 h-3.5 inline -mt-0.5" /> Complete</Chip>
          ) : cf.coveredTo == null ? (
            <Chip tone="amber">Not set up yet</Chip>
          ) : (cf.untied || []).length ? (
            <Chip tone="amber">Statement doesn't add up</Chip>
          ) : cf.missing.length ? (
            <Chip tone="amber">Bank statement missing</Chip>
          ) : (
            <Chip tone="amber">Lines not sorted yet</Chip>
          )}
          {!cf.matchesBank && !nothing ? (
            <button type="button" className={r.btn} onClick={() => setWhy(true)} data-testid="cf-see-why">See why</button>
          ) : null}
        </div>
        <p className={cx(r.body, r.muted)}>Cash Flow Statement · fleet money in and out, from the bank lines you kept</p>
      </div></NotOnPhone>

      {nothing ? (
        <section className={cx(r.card, 'p-8 text-center')} data-testid="cf-empty">
          <span className={cx('w-12 h-12 rounded-full inline-flex items-center justify-center', r.tone.indigo)}><Landmark className="w-6 h-6" /></span>
          <p className={cx(r.h3, 'mt-3')}>Not set up yet</p>
          <p className={cx(r.body, r.muted, 'mt-1')}>
            {onPhone ? `No bank statement for ${rangeLabel(period.from, period.to)}` : <>No bank statement for {rangeLabel(period.from, period.to)}. The Cash Flow is built from the bank lines you keep in Bank &amp; Cards.</>}
          </p>
          {onPhone ? <PhoneHelp>The Cash Flow is built from the bank lines you keep in Bank &amp; Cards.</PhoneHelp> : null}
          <button type="button" className={cx(r.btnPrimary, 'mt-4 min-h-[44px]')} onClick={() => onNavigate('fleet-financials')}>Upload a bank statement</button>
        </section>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <Card label={`Cash on ${shortDay(period.from)}`} value={signed(cf.openingCash)} sub="Your opening cash plus lines you kept" icon={<Wallet className="w-4 h-4" />} tone="grey" accent="#cbd5e1" />
            <Card label="From running the cars" value={signed(running, true)} sub="Payouts and cash in, less costs paid" icon={<TrendingUp className="w-4 h-4" />} tone="green" accent="#059669" green={running > 0} />
            <Card label="Cars, loans and transfers" value={signed(other, true)} sub="Cars bought, loan and tax payments, transfers" icon={<ArrowRightLeft className="w-4 h-4" />} tone="grey" accent="#cbd5e1" />
            <Card
              label={`Cash on ${endLabel}`}
              value={signed(cf.closingCash)}
              sub={cf.matchesBank ? <span className={r.green}>Every line sorted ✓</span> : 'Plus every line you kept'}
              icon={<Landmark className="w-4 h-4" />}
              tone="indigo"
              accent="#4f46e5"
            />
          </div>

          {cf.missing.length ? (
            <div className="rounded-2xl border border-[#fde68a] bg-[#fffbeb] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 dark:bg-amber-950/30 dark:border-amber-900" data-testid="cf-missing">
              <p className={cx(r.body, r.amber, 'flex items-center gap-2')}>
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span><strong>Bank statement missing</strong> for {cf.missing.map((m) => rangeLabel(m.from, m.to)).join(', ')}. Money in that time is not shown.</span>
              </p>
              <button type="button" className={r.btn} onClick={() => onNavigate('fleet-financials')}>Upload statement</button>
            </div>
          ) : null}
          {(cf.untied || []).length ? (
            <div className="rounded-2xl border border-[#fde68a] bg-[#fffbeb] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 dark:bg-amber-950/30 dark:border-amber-900" data-testid="cf-untied">
              <p className={cx(r.body, r.amber, 'flex items-center gap-2')}>
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  <strong>A bank statement doesn't add up:</strong>{' '}
                  {(cf.untied || []).map((u) => `${rangeLabel(u.periodFrom, u.periodTo)} is off by ${signed(u.off)}`).join(', ')}.
                  {' '}Its opening balance plus its lines should equal its closing balance. A line may be missing or in twice.
                </span>
              </p>
              <button type="button" className={r.btn} onClick={() => onNavigate('fleet-financials')}>Open Bank &amp; Cards</button>
            </div>
          ) : null}
          {query.data.truncated ? (
            <p className={cx(r.small, r.amber)}>This period has too many bank lines to show them all. Pick a shorter period.</p>
          ) : null}
          {cf.unsortedCount ? (
            <div className="rounded-2xl border border-[#fde68a] bg-[#fffbeb] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 dark:bg-amber-950/30 dark:border-amber-900">
              <p className={cx(r.body, r.amber)}>
                {cf.unsortedCount === 1 ? '1 bank line is' : `${cf.unsortedCount} bank lines are`} not sorted yet, so not counted. Keep them or mark them Not business in Bank &amp; Cards.
              </p>
              <button type="button" className={r.btn} onClick={() => onNavigate('fleet-financials')}>Open Bank &amp; Cards</button>
            </div>
          ) : null}

          <section className={cx(r.card, 'overflow-hidden')}>
            <div className="flex items-center justify-between px-5 sm:px-6 py-3 border-b border-[#e2e8f0] dark:border-slate-800">
              <span className={cx(r.small, r.muted, 'font-semibold')}>Line item</span>
              <span className={cx(r.label)}>{query.data.title.replace(' so far', '')}</span>
            </div>
            <div className="flex items-center justify-between gap-3 px-5 sm:px-6 py-3">
              <span className={cx(r.body, 'font-semibold')}>Cash on {shortDay(period.from)}</span>
              <span className={cx(r.body, 'font-semibold tabular-nums')}>{signed(cf.openingCash)}</span>
            </div>
            {cf.groups.map((g) => <GroupRows key={g.key} g={g} />)}
            <div className="flex items-center justify-between gap-3 px-5 sm:px-6 py-3 border-t border-[#f0f2f8]">
              <span className={cx(r.body, 'font-semibold')}>Change in cash</span>
              <span className={cx(r.body, 'font-semibold tabular-nums', cf.change < -0.005 && r.red)}>{signed(cf.change, true)}</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 sm:px-6 py-4 border-t-2 border-[#e2e8f0] dark:border-slate-800">
              <span className="text-[16px] leading-[24px] font-semibold flex items-center gap-2">
                Cash on {endLabel}
                {cf.matchesBank ? <Chip tone="green"><Check className="w-3.5 h-3.5 inline -mt-0.5" /> Complete</Chip> : null}
              </span>
              <span className="text-[16px] leading-[24px] font-semibold tabular-nums">{signed(cf.closingCash ?? cf.workedOutClosing)}</span>
            </div>
          </section>
          {why ? <OffByPanel cf={cf} period={period} onNavigate={onNavigate} onClose={() => setWhy(false)} /> : null}
          <p className={cx(r.small, r.muted)}>
            Only the bank lines you kept in Bank &amp; Cards count. Lines marked Not business are never used. Cash starts from the cash at bank you entered in Set up. Profit is not cash: see the Profit &amp; Loss for what you earned.
          </p>
        </>
      )}
    </section>
  );
}
