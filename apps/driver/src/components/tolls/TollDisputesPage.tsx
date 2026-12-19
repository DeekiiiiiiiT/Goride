import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, CircleAlert, Clock, Copy, ExternalLink, Info, Send, Signpost } from 'lucide-react';
import { openExternalUrl } from '../../utils/openExternalUrl';
import { actionErrorText, NeedsSignalNote, useNeedsSignal } from '../offline/NeedsSignal';
import { hasFigures, SavedCopyNote } from '../offline/SavedCopyNote';
import { ArcGauge } from '../cockpit/ArcGauge';
import { CockpitSheet } from '../cockpit/CockpitSheet';
import { CockpitEmpty, CockpitLoadingRows } from '../cockpit/CockpitState';
import { InfoTip } from '../cockpit/InfoTip';
import { Chip } from '../fleet/expenses/ExpenseListParts';
import { StepHeader } from '../fleet/expenses/ExpenseStepParts';
import {
  DRIVER_TOLL_DISPUTES_KEY,
  DRIVER_TOLL_DISPUTES_REFRESH,
  disputesAsOfNow,
  DriverDisputeError,
  consequence,
  dateJm,
  dayJm,
  daysLeftLine,
  fmtJmd,
  homeSummary,
  markDriverTollDisputeSent,
  placeLine,
  tripPill,
  uberHelpLine,
  whenJm,
  useDriverTollDisputes,
  type DriverTollDispute,
} from './driverTollDisputes';

// Section 08 (Stitch P2 tolls_to_dispute_recovery_read_out / dispute_this_toll_with_uber_recovery_console /
// did_you_send_it_in_uber_confirm_sheet / toll_dispute_sent_read_out): Cockpit look, same data and rules.
const CARD = 'ck-glass rounded-3xl';

function Plate({ plate }: { plate?: string | null }) {
  if (!plate) return null;
  return <span className="ck-plate w-fit shrink-0 self-start rounded-lg border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] px-2 py-0.5 text-[13px] ck-text">{plate}</span>;
}

function StateChip({ d }: { d: DriverTollDispute }) {
  if (d.windowEndedLocal) return <Chip tone="danger" icon={CircleAlert}>Window ended — connect to confirm</Chip>;
  if (d.windowClosed) return <Chip tone="danger" icon={CircleAlert}>Time is up</Chip>;
  if (d.state === 'sent') return <Chip tone="mint" icon={Send}>Sent</Chip>;
  if (d.daysLeft != null) {
    return (
      <Chip tone={d.red ? 'danger' : 'gold'} icon={Clock}>
        {d.daysLeft === 0 ? 'Last day' : d.daysLeft === 1 ? '1 day left' : `${d.daysLeft} days left`}
      </Chip>
    );
  }
  return <Chip tone="gold" icon={Clock}>Not sent yet</Chip>;
}

/** Roam Driver → "Tolls to dispute" (list → one toll). */
export function TollDisputesPage({ onBack }: { onBack: () => void }) {
  const query = useDriverTollDisputes();
  const [openId, setOpenId] = useState<string | null>(null);
  const list = disputesAsOfNow(query.data?.disputes ?? [], query.state === 'saved');
  const open = list.find((d) => d.id === openId) ?? null;

  if (open) return <OneToll d={open} onBack={() => setOpenId(null)} />;

  const sum = homeSummary(list);
  const toSend = list.filter((d) => d.state === 'to_send');
  const sent = list.filter((d) => d.state === 'sent');
  const total = sum.toSendMinor + sum.sentMinor;

  return (
    <div className="flex min-h-full flex-col gap-4 pb-6" data-testid="toll-disputes-page">
      <StepHeader title="Tolls to dispute" onBack={onBack} />
      <SavedCopyNote blocks={[query]} />
      {query.state === 'loading' ? (
        <div role="status" aria-label="Loading">
          <CockpitLoadingRows rows={3} />
        </div>
      ) : !hasFigures(query) ? null : toSend.length === 0 ? (
        <div data-testid="toll-disputes-empty">
          <CockpitEmpty title="No tolls to dispute" icon={Check} />
        </div>
      ) : (
        <>
          <section className={`${CARD} px-5 pb-5 pt-4`} aria-label="To recover">
            <ArcGauge
              value={total > 0 ? sum.sentMinor / total : 0}
              label="To recover"
              readout={fmtJmd(sum.toSendMinor)}
              ariaLabel={`To recover ${fmtJmd(sum.toSendMinor)}, ${sum.toSend} to send`}
              className="mx-auto w-full max-w-[260px]"
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ck-raised-border)] pt-4">
              <Chip tone="neutral" icon={Signpost}>{sum.toSend} to send</Chip>
              {sum.sent > 0 ? <Chip tone="mint" icon={Send}>{fmtJmd(sum.sentMinor)} sent</Chip> : null}
            </div>
          </section>
          <div className="flex items-center gap-1 px-1">
            <h2 className="text-[20px] font-semibold ck-text">Ready to send</h2>
            <InfoTip label="About the time limit" text={`Uber only accepts these within ${toSend[0]?.windowDays ?? 9} days of the trip.`} />
          </div>
          <ul className="flex flex-col gap-3">
            {toSend.map((d) => (
              <ListCard key={d.id} d={d} onOpen={() => setOpenId(d.id)} />
            ))}
          </ul>
        </>
      )}
      {sent.length > 0 ? (
        <section className="flex flex-col gap-3" data-testid="toll-disputes-sent">
          <h2 className="px-1 text-[20px] font-semibold ck-text">Sent and waiting on Uber</h2>
          <ul className="flex flex-col gap-3">
            {sent.map((d) => (
              <ListCard key={d.id} d={d} onOpen={() => setOpenId(d.id)} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function ListCard({ d, onOpen }: { d: DriverTollDispute; onOpen: () => void }) {
  const days = daysLeftLine(d);
  const isSent = d.state === 'sent';
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={`${CARD} flex min-h-20 w-full items-center gap-4 px-4 py-4 text-left`}
        style={d.red && d.state === 'to_send' ? { borderColor: 'var(--ck-danger-border)' } : undefined}
        data-testid={`toll-dispute-card-${d.id}`}
        aria-label={`${d.plazaName ?? 'Toll'} toll, ${placeLine(d)}, ${fmtJmd(d.leftMinor)} still owed${days ? `, ${days}` : ''}`}
      >
        {!isSent ? (
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-accent">
            <Signpost className="h-5 w-5" aria-hidden />
          </span>
        ) : null}
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="break-words text-[18px] font-semibold leading-snug ck-text">{d.plazaName || 'Toll'}</span>
          {!isSent ? (
            <>
              <Plate plate={d.plate} />
              <span className="text-[14px] ck-muted">
                {d.deadline && !d.windowClosed && !d.windowEndedLocal ? `By ${dayJm(d.deadline)}` : whenJm(d.occurredAt)}
              </span>
            </>
          ) : (
            <span className="text-[14px] ck-muted">{whenJm(d.occurredAt)}</span>
          )}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1.5">
          <span className="ck-num text-[18px] font-bold ck-text">{fmtJmd(d.leftMinor)}</span>
          {!isSent ? <span className="text-[13px] ck-muted">still owed</span> : null}
          <StateChip d={d} />
        </span>
      </button>
    </li>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-3 py-2">
      <span className={`text-[15px] ${strong ? 'ck-text' : 'ck-muted'}`}>{label}</span>
      <span className={`ck-num ${strong ? 'text-[24px] font-bold ck-accent' : 'text-[16px] ck-text'}`}>{value}</span>
    </div>
  );
}

function TollCard({ d, timeUp }: { d: DriverTollDispute; timeUp: boolean }) {
  const trip = tripPill(d);
  return (
    <section className={`${CARD} p-5`} aria-label="Toll">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="ck-head truncate text-[24px] font-bold ck-text">{d.plazaName || 'Toll'}</p>
          <p className="text-[14px] ck-muted">{whenJm(d.occurredAt)}</p>
        </div>
        <Plate plate={d.plate} />
      </div>
      <div className="mt-3 divide-y divide-[var(--ck-raised-border)] border-y border-[var(--ck-raised-border)]">
        <Row label="Toll" value={fmtJmd(d.tollMinor)} />
        <Row label="Uber paid back" value={fmtJmd(d.paidMinor)} />
        <Row label="Still owed" value={fmtJmd(d.leftMinor)} strong />
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        {timeUp ? <Chip tone="danger" icon={CircleAlert}>Time is up</Chip> : <StateChip d={d} />}
        {d.state === 'to_send' && !timeUp && d.deadline ? (
          <span className={`text-[14px] ${d.red ? 'text-[var(--ck-danger)]' : 'ck-muted'}`}>By {d.daysLeft === 0 ? 'today' : dayJm(d.deadline)}</span>
        ) : null}
      </div>
      {trip ? <p className="mt-3 text-[14px] ck-muted">{trip}</p> : null}
    </section>
  );
}

function OneToll({ d, onBack }: { d: DriverTollDispute; onBack: () => void }) {
  const queryClient = useQueryClient();
  const readAgain = async () => {
    await queryClient.invalidateQueries({ queryKey: DRIVER_TOLL_DISPUTES_KEY });
    window.dispatchEvent(new Event(DRIVER_TOLL_DISPUTES_REFRESH));
  };
  const [copied, setCopied] = useState(false);
  const [copiedOnce, setCopiedOnce] = useState(false);
  const [sheet, setSheet] = useState(false);
  // G3-12: copying, opening Uber and marking sent all need signal (the dispute is sent in Uber).
  const needsSignal = useNeedsSignal();
  const [saving, setSaving] = useState(false);
  const [closedNow, setClosedNow] = useState(false);
  const timeUp = d.windowClosed || closedNow;
  const c = consequence(d);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(d.text ?? '');
      setCopied(true);
      setCopiedOnce(true);
      toast('Message copied. Now open Uber and paste it.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Could not copy. Press and hold the message to copy it.');
    }
  };

  const markSent = async () => {
    setSaving(true);
    try {
      await markDriverTollDisputeSent(d);
      setSheet(false);
      await readAgain();
    } catch (err) {
      setSheet(false);
      if (err instanceof DriverDisputeError && err.code === 'window_closed') {
        setClosedNow(true);
      } else {
        toast.error(actionErrorText(err, 'That did not work. Please try again.'));
        await readAgain();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex min-h-full flex-col gap-4 pb-6" data-testid={`toll-dispute-page-${d.id}`}>
      <StepHeader title="Dispute this toll with Uber" onBack={onBack} />
      {d.state === 'sent' ? (
        <div className="flex flex-col items-center gap-3 py-2 text-center" data-testid="toll-dispute-sent-strip">
          <span className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] ck-accent">
            <Check className="h-8 w-8" aria-hidden />
          </span>
          <h2 className="ck-head text-[28px] font-bold ck-text">Sent</h2>
          <div className="flex items-center gap-1">
            <Chip tone="mint" icon={Send}>Waiting on Uber</Chip>
            <InfoTip label="About refunds" text="Nothing else to do. Refunds usually arrive in the next pay period or the one after." />
          </div>
        </div>
      ) : !timeUp && d.state === 'to_send' && d.daysLeft === 0 ? (
        <p className="rounded-2xl border border-[var(--ck-danger-border)] px-4 py-3 text-[15px] font-medium text-[var(--ck-danger)]" role="alert">
          Last day to send this one.
        </p>
      ) : null}

      <TollCard d={d} timeUp={timeUp} />

      {timeUp ? (
        <>
          <div className="rounded-3xl border border-[var(--ck-danger-border)] p-4 text-[15px]" data-testid="toll-dispute-time-up">
            <p className="font-semibold text-[var(--ck-danger)]">The {d.windowDays ?? 9} days to dispute this toll have passed.</p>
            <p className="mt-1 ck-text">
              {c.tone === 'fleet' ? 'The fleet pays it, not you.' : `${fmtJmd(d.leftMinor)} will be charged to you on your settlement.`}
            </p>
          </div>
          <button type="button" className="ck-btn ck-btn-secondary w-full" onClick={onBack}>
            Back to tolls
          </button>
        </>
      ) : d.state === 'sent' ? (
        <button type="button" className="ck-btn ck-btn-secondary mt-auto w-full" onClick={onBack}>
          Back to tolls
        </button>
      ) : (
        <>
          {needsSignal ? (
            <p className="flex justify-center" role="status">
              <NeedsSignalNote text="Needs signal — sending a dispute needs Uber and Roam online" />
            </p>
          ) : null}
          <Step n={1} title="Copy message">
            <p
              className="rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] p-4 text-[15px] leading-relaxed ck-text"
              data-testid="toll-dispute-text"
            >
              {d.text}
            </p>
            <button
              type="button"
              className="ck-btn ck-btn-secondary w-full gap-2"
              disabled={needsSignal}
              onClick={() => void copy()}
              data-testid="toll-dispute-copy"
            >
              {copied ? <Check className="h-4 w-4 ck-accent" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
              {copied ? 'Copied' : 'Copy message'}
            </button>
          </Step>
          <Step n={2} title="Open Uber and paste" tip={uberHelpLine(d)}>
            <button
              type="button"
              className="ck-btn ck-btn-primary w-full gap-2"
              disabled={needsSignal}
              onClick={() => void openExternalUrl('uberdriver://')}
              data-testid="toll-dispute-open-uber"
            >
              Open Uber app <ExternalLink className="h-4 w-4" aria-hidden />
            </button>
          </Step>
          <Step n={3} title="Mark as sent">
            <button
              type="button"
              className="ck-btn ck-btn-secondary w-full"
              disabled={needsSignal}
              onClick={() => setSheet(true)}
              data-testid="toll-dispute-mark-sent"
            >
              Mark as sent
            </button>
          </Step>
          <p
            className={`flex items-start gap-2 rounded-2xl border p-4 text-[14px] ${
              c.tone === 'fleet' ? 'border-[var(--ck-mint)] ck-text' : 'border-[var(--ck-raised-border)] ck-muted'
            }`}
            data-testid="toll-dispute-consequence"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {c.text}
          </p>
        </>
      )}

      <CockpitSheet
        open={sheet}
        onOpenChange={(o) => (!o ? setSheet(false) : undefined)}
        title="Did you send it in Uber?"
        dismissible={!saving}
        footer={
          <>
            <button type="button" className="ck-btn ck-btn-secondary w-full" disabled={saving} onClick={() => setSheet(false)}>
              Not yet
            </button>
            <button type="button" className="ck-btn ck-btn-primary w-full" disabled={saving} onClick={() => void markSent()} data-testid="toll-dispute-sheet-yes">
              {saving ? 'Saving…' : 'Yes, I sent it'}
            </button>
          </>
        }
      >
        <div className="space-y-4" data-testid="toll-dispute-sheet">
          <span className="flex h-14 w-14 items-center justify-center rounded-full border border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] ck-accent">
            <Send className="h-6 w-6" aria-hidden />
          </span>
          <div className="divide-y divide-[var(--ck-raised-border)] rounded-3xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] px-4">
            <div className="flex min-h-12 items-center justify-between gap-3 text-[15px] ck-text">
              <span className="min-w-0 truncate">{d.plazaName || 'Toll'} · {dateJm(d.occurredAt)}</span>
              <span className="ck-num font-semibold">{fmtJmd(d.leftMinor)}</span>
            </div>
            <div className="flex min-h-12 items-center justify-between gap-3 text-[15px] ck-text">
              <span>Message copied</span>
              {copiedOnce ? <Check className="h-5 w-5 ck-accent" aria-label="Done" /> : <span className="text-[14px] ck-muted">Not on this screen</span>}
            </div>
          </div>
          <p className="text-[14px] ck-muted">The fleet sees the refund when Uber pays it, usually in the next pay period or the one after.</p>
        </div>
      </CockpitSheet>
    </div>
  );
}

function Step({ n, title, tip, children }: { n: number; title: string; tip?: string; children: React.ReactNode }) {
  return (
    <section className={`${CARD} flex flex-col gap-4 p-5`}>
      <h2 className="flex items-center gap-3 text-[20px] font-semibold ck-text">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--ck-mint)] text-[16px] ck-accent">{n}</span>
        <span className="flex-1">{title}</span>
        {tip ? <InfoTip label="Where to paste it" text={tip} /> : null}
      </h2>
      {children}
    </section>
  );
}

/** Home: "N tolls to dispute with Uber". Hidden when there is nothing to send. */
export function TollDisputesHomeCard({ onOpen }: { onOpen: () => void }) {
  const query = useDriverTollDisputes();
  const sum = homeSummary(disputesAsOfNow(query.data?.disputes ?? [], query.state === 'saved'));
  if (!query.data?.enabled || sum.toSend === 0) return null;
  return (
    <div
      className="ck-glass mx-4 mb-2 mt-2 rounded-3xl p-4"
      style={{ borderColor: 'color-mix(in srgb, var(--ck-gold) 60%, transparent)' }}
      data-testid="toll-disputes-home-card"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="flex items-center gap-2 text-[17px] font-semibold ck-text">
          <Signpost className="h-5 w-5 shrink-0 ck-gold" aria-hidden />
          {sum.toSend} toll{sum.toSend === 1 ? '' : 's'} to dispute with Uber
        </p>
        {sum.urgentDays != null ? (
          <Chip tone="danger" icon={Clock}>
            {sum.urgentDays === 0 ? 'Last day' : `${sum.urgentDays} day${sum.urgentDays === 1 ? '' : 's'} left`}
          </Chip>
        ) : null}
      </div>
      <p className="mt-1 text-[15px] ck-muted">
        Uber still owes <span className="ck-num font-semibold ck-text">{fmtJmd(sum.toSendMinor)}</span>. About a minute each.
      </p>
      <button type="button" className="ck-btn ck-btn-primary mt-3 w-full" onClick={onOpen} data-testid="toll-disputes-home-start">
        Start
      </button>
    </div>
  );
}
