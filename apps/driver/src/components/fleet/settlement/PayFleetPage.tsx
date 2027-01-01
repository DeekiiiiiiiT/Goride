/**
 * Pay your fleet (D2) and I sent it (D3), docs/plans/driver-bank-payments.md §7.
 * The driver copies the account into their own bank app, then tells the fleet. Nothing here moves money
 * or changes what they owe: only the fleet can, once they see it in the bank.
 */
import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, CircleCheck, Clock3, Copy, Image as ImageIcon, Landmark, Loader2, WifiOff, X } from 'lucide-react';
import { cn } from '@roam/ui';
import { toast } from 'sonner';
import { Screen } from '../../frame/Screen';
import { CockpitSheet } from '../../cockpit/CockpitSheet';
import { CockpitEmpty, CockpitError, Skeleton } from '../../cockpit/CockpitState';
import { InfoTip } from '../../cockpit/InfoTip';
import { jmd } from '../../cockpit/money';
import { MIN_PAY, payableWeeks, pendingToPay, toSend, useDriverPay } from '../../../hooks/useDriverPay';
import { LogoTile } from '@roam/roam-shared/logos';
import { useBankLogo } from '../../../hooks/useBankLogo';
import { api } from '../../../services/api';
import { uploadPermanentFile } from '../../../services/uploadEvidence';
import type { DriverPayInfo } from '../../../types/driverPay';
import { dayOf, jamaicaDay, shortDay, shortWeek } from './payWords';

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied`);
  } catch {
    toast.error('Could not copy. Press and hold it to copy it.');
  }
}

function CopyButton({ text, what }: { text: string; what: string }) {
  return (
    <button type="button" onClick={() => void copy(text, what)} aria-label={`Copy ${what.toLowerCase()}`} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full ck-accent hover:bg-[var(--ck-raised)] active:bg-[var(--ck-raised)] focus-visible:outline-2 focus-visible:outline-[var(--ck-mint)]">
      <Copy className="h-5 w-5" aria-hidden />
    </button>
  );
}

function DetailRow({ label, value, testId, logo = null }: { label: string; value: string; testId?: string; logo?: string | null }) {
  return (
    <div className="flex items-center gap-1 border-b border-[var(--ck-glass-border)] py-1 last:border-b-0">
      <dt className="shrink-0 text-[14px] ck-muted">{label}</dt>
      <dd className="ck-num ml-2 min-w-0 flex-1 select-all text-right text-[16px] font-bold leading-snug ck-text [overflow-wrap:anywhere]" data-testid={testId}>{value}</dd>
      {logo ? <dd className="ml-2 shrink-0"><LogoTile src={logo} size={28} /></dd> : null}
      <dd className="shrink-0"><CopyButton text={value} what={label} /></dd>
    </div>
  );
}

export function PayFleetPage({ only, onBack, onSent }: { only?: string[]; onBack: () => void; onSent: () => void }) {
  const { query, info, offline, put, markSeen } = useDriverPay();
  const [asking, setAsking] = useState(false);
  // Always the account as it is now: an old number could send the money to the wrong place.
  const { refetch } = query;
  const [fresh, setFresh] = useState(false);
  const [failed, setFailed] = useState(false);
  const read = React.useCallback(async () => {
    setFailed(false);
    const r = await refetch();
    if (r.isError || !r.data) setFailed(true);
    else setFresh(true);
  }, [refetch]);
  useEffect(() => {
    if (offline) setFresh(false);
    else void read();
  }, [offline, read]);

  const shown = fresh && !offline ? info : null;
  const account = shown?.account ?? null;
  const bankLogo = useBankLogo(account?.bankName);
  const weeks = payableWeeks(shown, only);
  const { due: total, owed, kept } = toSend(shown, weeks);
  const covered = kept > 0 && total < MIN_PAY;
  const owes = total >= MIN_PAY;
  const pending = pendingToPay(shown, only);

  const newVersion = account?.isNew ? account.version : null;
  const seen = useRef(markSeen);
  seen.current = markSeen;
  useEffect(() => {
    if (newVersion != null) seen.current([], newVersion);
  }, [newVersion]);

  return (
    <Screen
      title="Pay your fleet"
      onBack={onBack}
      testId="pay-fleet"
      nav={false}
      footer={
        account && owes ? (
          <button type="button" onClick={() => setAsking(true)} className="ck-btn ck-btn-primary w-full">
            I sent it
          </button>
        ) : undefined
      }
    >
      {offline ? (
        <CockpitEmpty title="You need signal to see the account" icon={WifiOff} />
      ) : failed ? (
        <CockpitError title="Couldn't load the account" onRetry={() => void read()} retrying={query.isFetching} />
      ) : !shown ? (
        <div role="status" aria-label="Loading" className="flex flex-col gap-4">
          <Skeleton className="mx-auto h-12 w-56" />
          <Skeleton className="h-[294px] !rounded-3xl" />
          <Skeleton className="h-20 !rounded-3xl" />
        </div>
      ) : !account ? (
        <CockpitEmpty title="Your fleet hasn't added its account yet. Ask them to." icon={Landmark} />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="text-center">
            {owes ? (
              <p className="ck-num text-[clamp(34px,11vw,44px)] font-extrabold leading-tight ck-accent" data-testid="pay-total">{jmd(total)}</p>
            ) : (
              <p className="flex items-center justify-center gap-2 py-2 text-[18px] font-semibold ck-text">
                <CircleCheck className="h-6 w-6 ck-accent" aria-hidden /> Nothing to pay right now
              </p>
            )}
            {kept > 0 ? (
              <p className="mt-1 text-[14px] ck-muted" data-testid="kept-off">
                {covered ? (
                  <>Your fleet kept <span className="ck-num font-semibold ck-text">{jmd(kept)}</span> for you. It covers this.</>
                ) : (
                  <><span className="ck-num">{jmd(owed)}</span> less <span className="ck-num font-semibold ck-text">{jmd(kept)}</span> your fleet kept</>
                )}
              </p>
            ) : null}
            {owes || pending.length ? (
              <ul className="mt-2 flex flex-wrap justify-center gap-2" aria-label="Weeks">
                {(owes ? weeks : []).map((w) => (
                  <li key={w.week} className="ck-glass !rounded-full px-4 py-1.5 text-[14px] ck-muted">
                    {shortWeek(w.week)} {weeks.length + pending.length > 1 ? <span className="ck-num font-semibold ck-text">{jmd(w.owed)}</span> : null}
                  </li>
                ))}
                {pending.map((w) => (
                  <li key={w.week} className="ck-glass flex items-center gap-1.5 !rounded-full px-4 py-1.5 text-[14px] ck-muted" data-testid="week-pending">
                    {shortWeek(w.week)}
                    <span className="flex items-center gap-1 font-semibold ck-gold"><Clock3 className="h-3.5 w-3.5" aria-hidden /> Pending</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {account.changedAt ? (
            <p
              className="flex items-center gap-3 rounded-2xl border px-4 py-3 text-[15px] font-semibold ck-text"
              style={{ borderColor: 'color-mix(in srgb, var(--ck-gold) 50%, transparent)', background: 'color-mix(in srgb, var(--ck-gold) 12%, transparent)' }}
              data-testid="account-changed"
            >
              <AlertTriangle className="h-5 w-5 shrink-0 ck-gold" aria-hidden />
              Account changed {shortDay(dayOf(account.changedAt))}. Use this one.
            </p>
          ) : null}

          <section className="ck-glass py-1 pl-5 pr-2" aria-label="Your fleet's account" data-testid="pay-account">
            <dl>
              <DetailRow label="Name" value={account.accountName} />
              <DetailRow label="Bank" value={account.bankName} logo={bankLogo} />
              <DetailRow label="Branch" value={account.branch} />
              <DetailRow label="Account number" value={account.accountNumber} testId="pay-number" />
              <DetailRow label="Type" value={account.accountType === 'savings' ? 'Savings' : 'Chequing'} />
            </dl>
          </section>

          {shown.code ? (
            <section className="ck-glass flex items-center gap-2 py-3 pl-5 pr-2" aria-label="Reference">
              <div className="min-w-0 flex-1">
                <p className="text-[13px] ck-muted">Reference</p>
                <p className="ck-num select-all break-all text-[22px] font-bold leading-tight ck-text">{shown.code}</p>
              </div>
              <CopyButton text={shown.code} what="Reference" />
              <InfoTip label="About the reference" text="Type this as the reference or note in your bank app. It tells your fleet the money is from you." />
            </section>
          ) : null}
        </div>
      )}
      {asking && shown && owes ? (
        <SentSheet
          weeks={weeks}
          total={total}
          owed={owed}
          kept={kept}
          onClose={() => setAsking(false)}
          onChanged={() => void query.refetch()}
          onDone={(next) => {
            put(next);
            setAsking(false);
            toast.success('Sent. Your fleet will check their bank.');
            onSent();
          }}
        />
      ) : null}
    </Screen>
  );
}

const pick = (on: boolean) =>
  cn(
    'flex min-h-[52px] items-center justify-center gap-2 rounded-2xl border-[1.5px] px-3 text-[15px] font-semibold focus-visible:outline-2 focus-visible:outline-[var(--ck-mint)] disabled:opacity-60',
    on ? 'border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] ck-accent' : 'border-[var(--ck-raised-border)] ck-text',
  );

function SentSheet({
  weeks,
  total,
  owed,
  kept,
  onClose,
  onChanged,
  onDone,
}: {
  weeks: Array<{ week: string; owed: number }>;
  /** What to send: what they owe less the kept money. */
  total: number;
  owed: number;
  kept: number;
  onClose: () => void;
  onChanged: () => void;
  onDone: (info: DriverPayInfo) => void;
}) {
  const [day, setDay] = useState(() => jamaicaDay());
  const [picking, setPicking] = useState(false);
  const [different, setDifferent] = useState(false);
  const [photo, setPhoto] = useState<{ file: File; preview: string; url?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  // One message, however many times it is tapped or tried again.
  const clientKey = useRef(crypto.randomUUID());
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const today = jamaicaDay();
  const yesterday = jamaicaDay(1);
  const oldest = jamaicaDay(14);
  const dayOk = /^\d{4}-\d{2}-\d{2}$/.test(day) && day <= today && day >= oldest;

  const preview = photo?.preview;
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);
  const take = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProblem('');
    setPhoto({ file, preview: URL.createObjectURL(file) });
  };

  const send = async () => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    try {
      let url = photo?.url;
      if (photo && !url) {
        try {
          url = (await uploadPermanentFile(photo.file)).url;
        } catch {
          setProblem("The photo didn't upload. Try again.");
          return;
        }
        setPhoto({ ...photo, url });
      }
      const r = await api.tellFleetISentIt({ weeks: weeks.map((w) => w.week), seenTotal: owed, seenKept: kept, sentOn: day, different, receiptUrl: url, clientKey: clientKey.current });
      onDone(r.info);
    } catch (e) {
      const err = e as { code?: string; message?: string };
      if (err.code === 'AMOUNT_CHANGED' || err.code === 'ALREADY_TOLD' || err.code === 'WEEK_PENDING' || err.code === 'NOTHING_TO_PAY') onChanged();
      if (err.code === 'ALREADY_TOLD' || err.code === 'WEEK_PENDING' || err.code === 'NOTHING_TO_PAY') {
        // Told from another phone, or the fleet is checking it again: these weeks leave the page, so the words can't stay on this sheet.
        toast.info(err.message || 'You already told your fleet about this.');
        onClose();
        return;
      }
      setProblem(
        err.code === 'AMOUNT_CHANGED'
          ? 'What you owe changed. Check the new amount, then send.'
          : err.code
            ? err.message || "Couldn't send. Try again."
            : "Couldn't send. Check your signal and try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <CockpitSheet
      open
      onOpenChange={(o) => !o && onClose()}
      title="I sent it"
      tall
      dismissible={!busy}
      footer={
        <>
          {problem ? <p role="alert" className="text-center text-[15px] font-semibold text-[var(--ck-danger)]">{problem}</p> : null}
          <button type="button" onClick={() => void send()} disabled={busy || !dayOk || (different && !photo)} className="ck-btn ck-btn-primary w-full">
            {busy ? <><Loader2 className="h-5 w-5 motion-safe:animate-spin" aria-hidden /> Sending…</> : 'Tell my fleet'}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <fieldset disabled={busy}>
          <legend className="mb-2 text-[15px] ck-muted">Day sent</legend>
          <div className="grid grid-cols-3 gap-2">
            <button type="button" aria-pressed={!picking && day === today} onClick={() => { setPicking(false); setDay(today); }} className={pick(!picking && day === today)}>Today</button>
            <button type="button" aria-pressed={!picking && day === yesterday} onClick={() => { setPicking(false); setDay(yesterday); }} className={pick(!picking && day === yesterday)}>Yesterday</button>
            <button type="button" aria-pressed={picking} onClick={() => setPicking(true)} className={pick(picking)}>
              <span className="whitespace-nowrap">Pick a day</span>
            </button>
          </div>
          {picking ? (
            <div className="mt-2">
              <input
                type="date"
                aria-label="Day sent"
                value={day}
                min={oldest}
                max={today}
                onChange={(e) => setDay(e.target.value)}
                className="h-[52px] w-full rounded-2xl border-[1.5px] border-[var(--ck-raised-border)] bg-[var(--ck-raised)] px-4 text-[16px] ck-text [color-scheme:light] dark:[color-scheme:dark]"
              />
              {!dayOk ? <p role="alert" className="mt-1.5 text-[14px] text-[var(--ck-danger)]">Pick a day in the last 14 days.</p> : null}
            </div>
          ) : null}
        </fieldset>

        <fieldset disabled={busy}>
          <legend className="mb-2 text-[15px] ck-muted">Did you send {jmd(total)}?</legend>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" aria-pressed={!different} onClick={() => setDifferent(false)} className={cn(pick(!different), 'min-h-[60px]')}>
              Yes {!different ? <CircleCheck className="h-5 w-5" aria-hidden /> : null}
            </button>
            <button type="button" aria-pressed={different} onClick={() => setDifferent(true)} className={cn(pick(different), 'min-h-[60px]')}>A different amount</button>
          </div>
        </fieldset>

        <fieldset disabled={busy}>
          <legend className="mb-2 flex w-full items-center justify-between text-[15px] ck-muted">
            Bank receipt
            <span className={cn('rounded-full px-3 py-0.5 text-[13px] font-semibold', different ? 'ck-gold' : 'ck-muted')} style={{ background: different ? 'color-mix(in srgb, var(--ck-gold) 14%, transparent)' : 'var(--ck-raised)' }}>
              {different ? 'Required' : 'Optional'}
            </span>
          </legend>
          {photo ? (
            <div className="ck-glass flex items-center gap-3 p-3">
              <img src={photo.preview} alt="Your bank receipt" className="h-16 w-16 shrink-0 rounded-xl object-cover" />
              <p className="min-w-0 flex-1 text-[15px] font-semibold ck-text">Photo added</p>
              <button type="button" aria-label="Take the photo off" onClick={() => setPhoto(null)} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full ck-text hover:bg-[var(--ck-raised)]">
                <X className="h-5 w-5" aria-hidden />
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 rounded-2xl border-[1.5px] border-dashed border-[var(--ck-raised-border)] p-3">
              <button type="button" onClick={() => camera.current?.click()} className="ck-btn ck-btn-secondary !min-h-12 !px-2"><Camera className="h-5 w-5" aria-hidden /> Take photo</button>
              <button type="button" onClick={() => gallery.current?.click()} className="ck-btn ck-btn-secondary !min-h-12 !px-2"><ImageIcon className="h-5 w-5" aria-hidden /> Choose</button>
            </div>
          )}
          <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={take} data-testid="receipt-camera" />
          <input ref={gallery} type="file" accept="image/*" className="hidden" onChange={take} data-testid="receipt-file" />
        </fieldset>
      </div>
    </CockpitSheet>
  );
}
