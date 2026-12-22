import React, { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, CircleAlert, Clock, Copy, ExternalLink, Info, Send, Signpost } from 'lucide-react';
import { openExternalUrl } from '../../utils/openExternalUrl';
import { actionErrorText, NeedsSignalNote, useNeedsSignal } from '../offline/NeedsSignal';
import { hasFigures, SavedCopyNote } from '../offline/SavedCopyNote';
import { Screen, ScreenTabs, TabPanel, TotalCard } from '../frame/Screen';
import { CockpitSheet } from '../cockpit/CockpitSheet';
import { CockpitEmpty, CockpitLoadingRows } from '../cockpit/CockpitState';
import { InfoTip } from '../cockpit/InfoTip';
import { Chip } from '../fleet/expenses/ExpenseListParts';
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
  const [tab, setTab] = useState<'to_send' | 'sent'>('to_send');
  // Back from one toll returns to the same place in the list.
  const place = useRef(0);
  const list = disputesAsOfNow(query.data?.disputes ?? [], query.state === 'saved');
  const open = list.find((d) => d.id === openId) ?? null;

  if (open) return <OneToll key={open.id} d={open} onBack={() => setOpenId(null)} />;

  const sum = homeSummary(list);
  const toSend = list.filter((d) => d.state === 'to_send');
  const sent = list.filter((d) => d.state === 'sent');
  const known = hasFigures(query);
  const rows = tab === 'sent' ? sent : toSend;

  return (
    <Screen
      title="Tolls to dispute"
      onBack={onBack}
      testId="toll-disputes-page"
      place={place}
      fixed={
        known ? (
          <>
            <ScreenTabs
              label="Tolls to dispute"
              idBase="tolls"
              tabs={[
                { id: 'to_send', label: 'To send', count: toSend.length },
                { id: 'sent', label: 'Sent', count: sent.length },
              ]}
              value={tab}
              onChange={(t) => {
                place.current = 0;
                setTab(t);
              }}
            />
            {rows.length > 0 ? (
              <TotalCard
                label={tab === 'sent' ? 'Waiting on Uber' : 'To recover'}
                value={fmtJmd(tab === 'sent' ? sum.sentMinor : sum.toSendMinor)}
                right={
                  tab === 'to_send' ? (
                    <InfoTip label="About the time limit" text={`Uber only accepts these within ${toSend[0]?.windowDays ?? 9} days of the trip.`} />
                  ) : null
                }
              />
            ) : null}
          </>
        ) : null
      }
      scrollKey={tab}
    >
      <SavedCopyNote blocks={[query]} />
      {query.state === 'loading' ? (
        <div role="status" aria-label="Loading">
          <CockpitLoadingRows rows={3} />
        </div>
      ) : !known ? null : (
        <TabPanel idBase="tolls" tab={tab}>
          {rows.length === 0 ? (
            <div className="flex flex-1 flex-col" data-testid={tab === 'to_send' ? 'toll-disputes-empty' : undefined}>
              <CockpitEmpty title={tab === 'sent' ? 'Nothing sent yet' : 'No tolls to dispute'} icon={tab === 'sent' ? Send : Check} />
            </div>
          ) : (
            <ul className="flex flex-col gap-3" data-testid={tab === 'sent' ? 'toll-disputes-sent' : undefined}>
              {rows.map((d) => (
                <ListCard key={d.id} d={d} onOpen={() => setOpenId(d.id)} />
              ))}
            </ul>
          )}
        </TabPanel>
      )}
    </Screen>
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
    <div className="flex min-h-9 items-center justify-between gap-3 py-1">
      <span className={`text-[15px] ${strong ? 'ck-text' : 'ck-muted'}`}>{label}</span>
      <span className={`ck-num ${strong ? 'text-[20px] font-bold ck-accent' : 'text-[16px] ck-text'}`}>{value}</span>
    </div>
  );
}

function TollCard({ d, timeUp }: { d: DriverTollDispute; timeUp: boolean }) {
  const trip = tripPill(d);
  return (
    <section className={`${CARD} p-4`} aria-label="Toll">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="ck-head truncate text-[19px] font-bold ck-text">{d.plazaName || 'Toll'}</p>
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
  const [openedUber, setOpenedUber] = useState(false);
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

  // Copy → open Uber → mark as sent. The next one is the fixed button; the others stay in their step.
  const toSend = !timeUp && d.state !== 'sent';
  const next = !copiedOnce ? 1 : !openedUber ? 2 : 3;
  const stepButton = (n: 1 | 2 | 3) => {
    const look = `ck-btn w-full gap-2 ${n === next ? 'ck-btn-primary' : 'ck-btn-secondary !min-h-12'}`;
    if (n === 1)
      return (
        <button type="button" className={look} disabled={needsSignal} onClick={() => void copy()} data-testid="toll-dispute-copy">
          {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
          {copied ? 'Copied' : 'Copy message'}
        </button>
      );
    if (n === 2)
      return (
        <button
          type="button"
          className={look}
          disabled={needsSignal}
          onClick={() => {
            setOpenedUber(true);
            void openExternalUrl('uberdriver://');
          }}
          data-testid="toll-dispute-open-uber"
        >
          Open Uber app <ExternalLink className="h-4 w-4" aria-hidden />
        </button>
      );
    return (
      <button type="button" className={look} disabled={needsSignal} onClick={() => setSheet(true)} data-testid="toll-dispute-mark-sent">
        Mark as sent
      </button>
    );
  };

  return (
    <Screen
      title="Dispute this toll"
      onBack={onBack}
      nav={!toSend}
      testId={`toll-dispute-page-${d.id}`}
      bodyClassName="gap-3"
      footer={
        toSend ? (
          <>
            {needsSignal ? (
              <p className="flex justify-center" role="status">
                <NeedsSignalNote text="Needs signal to send a dispute" />
              </p>
            ) : null}
            {stepButton(next)}
          </>
        ) : null
      }
    >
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
        </>
      ) : d.state === 'sent' ? null : (
        <>
          <Step n={1} title="Copy message">
            <p
              className="rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] p-4 text-[15px] leading-relaxed ck-text"
              data-testid="toll-dispute-text"
            >
              {d.text}
            </p>
            {next === 1 ? null : stepButton(1)}
          </Step>
          <Step n={2} title="Open Uber and paste" tip={uberHelpLine(d)}>
            {next === 2 ? null : stepButton(2)}
          </Step>
          <Step n={3} title="Mark as sent">
            {next === 3 ? null : stepButton(3)}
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
    </Screen>
  );
}

function Step({ n, title, tip, children }: { n: number; title: string; tip?: string; children: React.ReactNode }) {
  return (
    <section className={`${CARD} flex flex-col gap-3 px-4 py-3`}>
      <h2 className="flex min-h-10 items-center gap-3 text-[17px] font-semibold ck-text">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--ck-mint)] text-[15px] ck-accent">{n}</span>
        <span className="flex-1">{title}</span>
        {tip ? <InfoTip label="Where to paste it" text={tip} /> : null}
      </h2>
      {children}
    </section>
  );
}
