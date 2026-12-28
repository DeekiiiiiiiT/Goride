/**
 * Bank & Cards — what a statement says about each driver payment (docs/plans/driver-transfer-results.md F1):
 * exact, short, extra, still to check, and what is not in the bank. Shown after an upload, and later from Statements.
 */
import React from 'react';
import type { DriverResult } from '../../../services/bankCardsService';
import { cn } from '../../ui/utils';
import { Initials } from '../../finance/ledgerPhone';
import { dayLabel } from '../simple/bfUi';
import { jd } from '../bfLook';
import { useDriverResults, useNotSeen } from './bankCardsData';
import { errText } from './bcParts';
import { BcChip, BcStep, LoadError, SkeletonRows, bc, btn, headingFont, rowBtn } from './bcLook';
import { GapChip } from './driverMoney';
import { StageChip } from './NotSeenPanel';

export type DriverResultsNav = { openLine: (id: string) => void; openNotSeen: () => void };

function ResultChip({ r }: { r: DriverResult }) {
  if (r.gap) return <GapChip gap={r.gap} />;
  if (r.state === 'sent_back') return <BcChip tone="rose">Sent back</BcChip>;
  return r.state === 'check' ? <BcChip tone="indigo">To confirm</BcChip> : <BcChip tone="emerald">Exact</BcChip>;
}

function Group({ title, children, testId }: { title: string; children: React.ReactNode; testId: string }) {
  return (
    <section data-testid={testId}>
      <h3 className={bc.section} style={headingFont}>{title}</h3>
      <ul className={cn(bc.card, bc.rows, 'mt-3 overflow-hidden')}>{children}</ul>
    </section>
  );
}

function Row({ name, sub, amount, chip, action }: { name: string; sub: string; amount: string; chip: React.ReactNode; action?: React.ReactNode }) {
  return (
    <li className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center" data-testid="bc-result-row">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <Initials name={name} size={40} />
        <div className="min-w-0 flex-1">
          <p className={cn('truncate text-[15px] font-semibold', bc.ink)}>{name}</p>
          <p className={cn(bc.small, bc.muted)}>{sub}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <strong className={cn('text-[15px] tabular-nums', bc.ink)}>{amount}</strong>
          {chip}
        </div>
      </div>
      {action}
    </li>
  );
}

export function DriverResultsBody({ uploadId, nav }: { uploadId: string; nav: DriverResultsNav }) {
  const q = useDriverResults(uploadId);
  const notSeen = useNotSeen();
  if (q.isLoading || notSeen.isLoading) return <SkeletonRows rows={3} label="Checking driver payments…" />;
  if (!q.data) return <LoadError message={errText(q.error, "Couldn't check driver payments.")} onRetry={() => void q.refetch()} />;
  const toCheck = q.data.filter((r) => r.state === 'check');
  // What needs a look first, then the exact ones.
  const done = q.data.filter((r) => r.state !== 'check').sort((a, b) => Number(a.state === 'exact') - Number(b.state === 'exact'));
  const missing = (notSeen.data?.items ?? []).filter((p) => p.kind !== 'payout');
  const row = (r: DriverResult, label: string, soft: boolean) => (
    <Row
      key={r.lineId}
      name={r.driverName}
      sub={`${dayLabel(r.postedOn)}${r.said != null && r.gap ? ` · said ${jd(r.said)}` : ''}`}
      amount={jd(r.amount)}
      chip={<ResultChip r={r} />}
      action={
        <button type="button" className={cn(soft ? rowBtn.soft : rowBtn.secondary, 'shrink-0')} aria-label={`${label}: ${r.driverName} ${jd(r.amount)}`} onClick={() => nav.openLine(r.lineId)}>
          {label}
        </button>
      }
    />
  );
  return (
    <div className="space-y-6" data-testid="bc-driver-results">
      {!q.data.length && !missing.length ? <p className={cn(bc.text, bc.body)}>No driver payments in this statement.</p> : null}
      {toCheck.length ? <Group title={`Check these (${toCheck.length})`} testId="bc-results-check">{toCheck.map((r) => row(r, 'Check', true))}</Group> : null}
      {done.length ? <Group title={`Matched (${done.length})`} testId="bc-results-done">{done.map((r) => row(r, 'Open', false))}</Group> : null}
      {notSeen.isError ? <LoadError message="Couldn't check what is missing from the bank." onRetry={() => void notSeen.refetch()} /> : null}
      {missing.length ? (
        <section data-testid="bc-results-missing">
          <h3 className={bc.section} style={headingFont}>Not in the bank ({notSeen.data!.fromDrivers})</h3>
          <ul className={cn(bc.card, bc.rows, 'mt-3 overflow-hidden')}>
            {missing.slice(0, 5).map((p) => (
              <Row
                key={p.id}
                name={p.driverName}
                sub={`${p.kind === 'notice' ? 'Says they sent it' : 'Logged'} ${dayLabel(p.paidOn)}`}
                amount={p.amount == null ? 'On the receipt' : jd(p.amount)}
                chip={<StageChip stage={p.stage} />}
              />
            ))}
          </ul>
          <button type="button" className={cn(btn.secondary, 'mt-3 w-full sm:w-auto')} onClick={nav.openNotSeen}>
            Find them or tell the driver
          </button>
        </section>
      ) : null}
    </div>
  );
}

/** The same list, opened later from Statements. */
export function DriverResultsDialog({ uploadId, title, nav, onClose }: { uploadId: string; title: string; nav: DriverResultsNav; onClose: () => void }) {
  // One window at a time: this one closes when it leads somewhere.
  const leave = { openLine: (id: string) => { onClose(); nav.openLine(id); }, openNotSeen: () => { onClose(); nav.openNotSeen(); } };
  return (
    <BcStep
      title="Driver payments"
      subtitle={title}
      titleId="bc-driver-results-title"
      onClose={onClose}
      size="lg"
      footer={<button type="button" className={btn.secondary} onClick={onClose}>Close</button>}
    >
      <DriverResultsBody uploadId={uploadId} nav={leave} />
    </BcStep>
  );
}
