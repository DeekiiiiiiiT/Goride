/**
 * "I sent it" from drivers, on the fleet's side (docs/plans/driver-bank-payments.md F11 to F13):
 *  - CheckPayment (F12): look in the bank app, then Money received or Not received with a reason
 *  - NoticeHost (F11a): once at the top of the app; asks "Is this that money?" before any other payment is logged
 *  - NoticeList (F13): the group on Driver Settlements
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ReceiptText, Smartphone, UserCheck } from 'lucide-react';
import { usePermissions } from '../../../hooks/usePermissions';
import { invalidateSettlementQueries } from '../../../hooks/useSettlementCommands';
import { settlementKeys } from '../../../hooks/useSettlementQueue';
import { SettlementCommandApiError } from '../../../services/settlementCommandsApi';
import type { EarlierPayment } from '../../../services/bankCardsService';
import { amountDiffers, driverNoticesApi, noticeSplit, setNoticeAsker, type DriverNotice, type NoticeAnswer, type NoticeReply } from '../../../services/driverNotices';
import { cn } from '../../ui/utils';
import { useIsMobile } from '../../ui/use-mobile';
import { dayLabel } from '../../business-finance/simple/bfUi';
import { BcStep, InfoPanel, bc, rowBtn } from '../../business-finance/bank-cards/bcLook';
import { GapChip, KeptRow, choiceKey, weekWords } from '../../business-finance/bank-cards/driverMoney';
import { BusyLabel, DriverAvatar, FailStrip, SettlePopup, btn, headingFont, helpCls, inputCls, jd, labelCls } from './settlementsLook';

export const driverNoticesKey = [...settlementKeys.all, 'notices'] as const;

/** Waiting messages from drivers. Owners and managers only; nobody else is asked about them. */
export function useDriverNotices() {
  const { can } = usePermissions();
  const query = useQuery({
    queryKey: driverNoticesKey,
    queryFn: () => driverNoticesApi.list(),
    enabled: can('settlements.collect'),
    refetchInterval: 120_000,
    staleTime: 30_000,
    retry: 1,
  });
  return { ...query, items: query.data?.items ?? [] };
}

/** "J$2,450.75 on Mon 21 Dec" / "money on Mon 21 Dec" when the amount is only on the receipt. */
export const noticeWords = (n: Pick<DriverNotice, 'amount' | 'sentOn'>) => `${n.amount == null ? 'another amount' : jd(n.amount)} on ${dayLabel(n.sentOn)}`;

const typedAmount = (text: string): number => {
  const t = text.replace(/[,\s]/g, '').replace(/^J?\$/i, '');
  return /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : 0;
};
const REASONS = ["It's not in the bank yet", 'The amount is different', 'The receipt is hard to read'];

/* ───────────────────────────── F12: check payment ───────────────────────────── */

/** `came` = the amount the person already typed, when it is not what the driver said. */
function CheckPayment({ start, came, onClose, onAnswered }: { start: DriverNotice; came?: number; onClose: () => void; onAnswered: (received: boolean) => void }) {
  const qc = useQueryClient();
  const phone = useIsMobile();
  const [notice, setNotice] = useState(start);
  const [answer, setAnswer] = useState<NoticeAnswer | null>(null);
  const [step, setStep] = useState<'look' | 'reason'>('look');
  const other = came != null && start.amount != null && amountDiffers(start, came);
  const [text, setText] = useState(other ? came.toFixed(2) : '');
  /** The bank shows another amount than the driver said. */
  const [typing, setTyping] = useState(other || start.amount == null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [photo, setPhoto] = useState(false);
  const known = qc.getQueryData<{ into: { nickname: string; last4: string | null } | null }>(driverNoticesKey)?.into;
  const into = useQuery({ queryKey: driverNoticesKey, queryFn: () => driverNoticesApi.list(), staleTime: 30_000 }).data?.into ?? known;

  const amount = typing || notice.amount == null ? typedAmount(text) : notice.amount;
  const gap = notice.amount != null && amount > 0 ? Math.round((amount - notice.amount) * 100) / 100 : 0;
  const split = noticeSplit(notice, amount);
  const weeks = notice.weeks.map((w) => w.week);
  const owesNow = notice.owes.filter((w) => weeks.includes(w.week)).reduce((t, w) => t + w.owed, 0);
  const sentOwed = notice.weeks.reduce((t, w) => t + w.owed, 0);

  const refused = (e: unknown) => {
    const p = e instanceof SettlementCommandApiError ? (e.payload as { notice?: DriverNotice; answer?: NoticeAnswer | null }) : {};
    if (p.notice) setNotice(p.notice);
    if (p.answer) {
      setAnswer(p.answer);
      invalidateSettlementQueries(qc);
      return;
    }
    const code = e instanceof SettlementCommandApiError ? e.code : '';
    setProblem(code === 'STALE_RESIDUAL' || (p.notice && code === 'PERIOD_FROZEN') ? 'What they owe changed. Check it, then press again.' : e instanceof Error && e.message ? e.message : "Couldn't save. Try again.");
  };
  const run = async (save: () => Promise<unknown>, done: string, received: boolean) => {
    setBusy(true);
    setProblem('');
    try {
      await save();
      toast.success(done);
      invalidateSettlementQueries(qc);
      void qc.invalidateQueries({ queryKey: ['bank-cards'] });
      onAnswered(received);
    } catch (e) {
      refused(e);
    } finally {
      setBusy(false);
    }
  };

  const wide = phone ? 'w-full' : '';
  const footer = answer ? (
    <button type="button" className={cn(btn.secondary, wide)} onClick={onClose}>Close</button>
  ) : step === 'reason' ? (
    <>
      <button type="button" className={cn(btn.secondary, wide)} disabled={busy} onClick={() => setStep('look')}>Back</button>
      <button
        type="button"
        className={cn(btn.primary, wide)}
        disabled={busy || reason.trim().length < 3}
        onClick={() => void run(() => driverNoticesApi.notReceived(notice.id, reason.trim()), `${notice.driverName} was told`, false)}
      >
        <BusyLabel busy={busy}>Tell the driver</BusyLabel>
      </button>
    </>
  ) : (
    <>
      <button type="button" className={cn(btn.danger, wide, 'md:mr-auto')} disabled={busy} onClick={() => { setProblem(''); setStep('reason'); }}>Not received</button>
      <button
        type="button"
        className={cn(btn.primary, wide)}
        disabled={busy || !(amount > 0)}
        onClick={() => void run(() => driverNoticesApi.received(notice, amount), `${jd(amount)} received from ${notice.driverName}`, true)}
      >
        <BusyLabel busy={busy}>Money received</BusyLabel>
      </button>
    </>
  );

  const row = (label: string, value: React.ReactNode, testId?: string) => (
    <div className="flex items-start justify-between gap-4 py-3">
      <dt className={cn(bc.text, bc.muted)}>{label}</dt>
      <dd className={cn('text-right text-[15px] font-semibold tabular-nums', bc.ink)} data-testid={testId}>{value}</dd>
    </div>
  );

  const body = answer ? (
    <InfoPanel tone={answer.status === 'received' ? 'emerald' : 'amber'} icon={<UserCheck className="h-[18px] w-[18px]" />} testId="notice-answered">
      <p className="font-semibold">{answer.by || 'Someone'} already answered this: {answer.status === 'received' ? 'money received' : 'not received'}.</p>
      {answer.reason ? <p className="mt-1">“{answer.reason}”</p> : null}
    </InfoPanel>
  ) : step === 'reason' ? (
    <div>
      <p className={labelCls}>What should {notice.driverName} know?</p>
      <div className="flex flex-wrap gap-2">
        {REASONS.map((r) => (
          <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r)} className={cn(rowBtn.secondary, '!h-12 !px-4', reason === r && '!border-[#4f46e5] !bg-[#eef2ff] !text-[#4338ca] dark:!bg-indigo-950/60 dark:!text-indigo-200')}>
            {r}
          </button>
        ))}
      </div>
      <label htmlFor="notice-reason" className={cn(labelCls, 'mt-5')}>In your words</label>
      <input id="notice-reason" className={inputCls} value={reason} maxLength={200} disabled={busy} onChange={(e) => setReason(e.target.value)} />
      <p className={helpCls}>The driver sees this and can send it again.</p>
    </div>
  ) : (
    <div className="space-y-5">
      {notice.reversedBecause ? <InfoPanel tone="amber">This was marked received, then taken back: “{notice.reversedBecause}”</InfoPanel> : null}
      <div className={cn('grid gap-6', notice.receiptUrl && 'md:grid-cols-[1fr_220px]')}>
        <div>
          {typing || notice.amount == null ? (
            <div>
              <label htmlFor="notice-amount" className={labelCls}>{notice.amount == null ? 'Type the amount on the receipt' : 'How much came?'}</label>
              <div className="relative">
                <span aria-hidden className={cn('pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[17px]', bc.muted)}>J$</span>
                <input id="notice-amount" inputMode="decimal" autoComplete="off" placeholder="0.00" value={text} disabled={busy} onChange={(e) => setText(e.target.value)} className={cn(inputCls, '!pl-12 !text-[20px] font-bold tabular-nums')} />
              </div>
              {notice.amount != null ? (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <span className={cn('flex flex-wrap items-center gap-2', bc.small, bc.muted)}>
                    They said {jd(notice.amount)}
                    {gap ? <GapChip gap={gap} /> : null}
                  </span>
                  <button type="button" className={rowBtn.secondary} disabled={busy} onClick={() => setTyping(false)}>It was {jd(notice.amount)}</button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
            <p className={cn('text-[34px] font-extrabold leading-10 tracking-[-0.02em] tabular-nums', bc.ink)} style={headingFont} data-testid="notice-amount">{jd(notice.amount)}</p>
              <button type="button" className={rowBtn.secondary} disabled={busy} onClick={() => setTyping(true)}>A different amount came</button>
            </div>
          )}
          <dl className={cn('mt-4 divide-y divide-[#e3e7f5] dark:divide-slate-700', phone ? cn(bc.panel, 'px-4') : 'border-y border-[#e3e7f5] dark:border-slate-700')}>
            {row(weeks.length === 1 ? 'Week' : 'Weeks', weeks.map((w) => <span key={w} className="block whitespace-nowrap">{weekWords(w)}</span>))}
            {row(
              'Owes now',
              <>
                {jd(owesNow)}
                {Math.abs(owesNow - sentOwed) > 0.005 ? <span className={cn('block font-normal', bc.small, bc.muted)}>{jd(sentOwed)} when they sent it</span> : null}
              </>,
              'notice-owes',
            )}
            {notice.keptUsed ? row('Kept money used', jd(notice.keptUsed), 'notice-kept-used') : null}
            {notice.code ? row('Reference', notice.code) : null}
            {into ? row('Into', `${into.nickname}${into.last4 ? ` ••${into.last4}` : ''}`) : null}
          </dl>
        </div>
        {notice.receiptUrl ? (
          <div className={cn(bc.panel, 'flex items-center gap-3 p-4 md:flex-col md:justify-center')}>
            <ReceiptText className={cn('h-7 w-7 shrink-0', bc.body)} aria-hidden />
            <span className={cn('min-w-0 flex-1 text-[15px] font-semibold md:flex-none', bc.ink)}>Bank receipt</span>
            <button type="button" className={cn(rowBtn.secondary, '!px-4')} onClick={() => setPhoto(true)}>Open photo</button>
          </div>
        ) : null}
      </div>
      {amount > 0 && split.weeks.some((w) => !weeks.includes(w.week)) ? (
        <p className={cn(bc.text, bc.body)} data-testid="notice-also">
          {split.weeks.filter((w) => !weeks.includes(w.week)).map((w) => `${jd(w.amount)} goes on ${weekWords(w.week)}`).join(', ')}.
        </p>
      ) : null}
      {amount > 0 && split.kept > 0 ? <KeptRow amount={split.kept} /> : null}
      <div className="flex items-center gap-3 rounded-2xl bg-[#e0f2fe] px-4 py-3 text-[15px] font-medium text-[#0c4a6e] dark:bg-sky-950/50 dark:text-sky-100">
        <Smartphone className="h-5 w-5 shrink-0" aria-hidden /> Look in your bank app first.
      </div>
    </div>
  );

  const who = (
    <div className="mb-4 flex items-center gap-3 md:hidden">
      <DriverAvatar id={notice.driverId} name={notice.driverName} />
      <div className="min-w-0">
        <p className={cn('truncate text-[16px] font-semibold', bc.ink)}>{notice.driverName}</p>
        <p className={cn(bc.small, bc.muted)}>Says they sent it {dayLabel(notice.sentOn)}</p>
      </div>
    </div>
  );
  const content = (
    <div data-testid="check-payment">
      {problem ? <div role="alert" className="mb-5"><InfoPanel tone="rose">{problem}</InfoPanel></div> : null}
      {who}
      {body}
    </div>
  );
  return (
    <>
      {phone ? (
        <SettlePopup open onOpenChange={(o) => !o && !busy && !photo && onClose()} title={step === 'reason' && !answer ? 'Not received' : 'Check payment'} footer={footer}>
          {content}
        </SettlePopup>
      ) : (
        <BcStep
          title={
            <span className="flex items-center gap-3">
              <DriverAvatar id={notice.driverId} name={notice.driverName} />
              {step === 'reason' && !answer ? 'Not received' : 'Check payment'}
            </span>
          }
          subtitle={`${notice.driverName} says they sent this on ${dayLabel(notice.sentOn)}`}
          onClose={() => !photo && onClose()}
          locked={busy}
          size="lg"
          footer={footer}
        >
          {content}
        </BcStep>
      )}
      {photo && notice.receiptUrl ? <PhotoOver url={notice.receiptUrl} onClose={() => setPhoto(false)} /> : null}
    </>
  );
}

/** The photo above the window it was opened from: its own pop-up, so its button can be pressed. */
function PhotoOver({ url, onClose }: { url: string; onClose: () => void }) {
  return (
    <BcStep title="Bank receipt" onClose={onClose} size="lg">
      <ReceiptPhoto url={url} />
    </BcStep>
  );
}
function ReceiptPhoto({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 py-10">
        <p className={cn(bc.text, bc.ink)}>The photo didn't load.</p>
        <button type="button" className={btn.secondary} onClick={() => setFailed(false)}>Try again</button>
      </div>
    );
  }
  return <img src={url} alt="Bank receipt" onError={() => setFailed(true)} className="mx-auto max-h-[70dvh] rounded-2xl object-contain" />;
}

/* ───────────────────────────── F11a: is this that money? ───────────────────────────── */

const OPEN = 'roam:check-driver-payment';
/** Opens Check payment from anywhere (the week, the bell, Driver Settlements). */
export function openCheckPayment(notice: DriverNotice) {
  window.dispatchEvent(new CustomEvent(OPEN, { detail: notice }));
}

type Question = { earlier?: EarlierPayment[]; notices: DriverNotice[]; amount?: number; pick?: boolean; reply: (r: NoticeReply) => void };

export function NoticeHost() {
  const qc = useQueryClient();
  const [question, setQuestion] = useState<Question | null>(null);
  const [check, setCheck] = useState<DriverNotice | null>(null);
  const [busy, setBusy] = useState(false);
  const now = useRef<Question | null>(null);
  now.current = question;
  const answer = useCallback((r: NoticeReply) => {
    now.current?.reply(r);
    now.current = null;
    setQuestion(null);
    setCheck(null);
  }, []);

  useEffect(() => {
    setNoticeAsker(
      (notices, opts) =>
        new Promise((reply) => {
          now.current?.reply({ kind: 'cancel' });
          setQuestion({ notices, ...opts, reply });
        }),
    );
    const open = (e: Event) => setCheck((e as CustomEvent<DriverNotice>).detail);
    window.addEventListener(OPEN, open);
    return () => {
      setNoticeAsker(null);
      window.removeEventListener(OPEN, open);
      now.current?.reply({ kind: 'cancel' });
    };
  }, []);

  const thatMoney = async (n: DriverNotice) => {
    if (question?.pick) return answer({ kind: 'that', notice: n });
    // The person already typed this amount as received, so it is answered at once. Any other amount is looked at first.
    if (n.amount == null || question?.amount == null || Math.abs(n.amount - question.amount) > 0.005) return setCheck(n);
    setBusy(true);
    try {
      await driverNoticesApi.received(n, n.amount);
      toast.success(`${jd(n.amount)} received from ${n.driverName}`);
      invalidateSettlementQueries(qc);
      answer({ kind: 'handled' });
    } catch {
      // What they owe moved, or someone answered: Check payment shows it as it is now.
      setCheck(n);
    } finally {
      setBusy(false);
    }
  };

  const earlier = question?.earlier ?? [];
  const several = new Set(question?.notices.map((n) => n.driverId)).size > 1;
  return (
    <>
      {question ? (
        <SettlePopup
          open={!check}
          onOpenChange={(o) => {
            if (!o && !busy && !check) answer({ kind: 'cancel' });
          }}
          title={earlier.length ? `${earlier[0].driverName} has a payment not seen in the bank` : several ? 'These drivers say they already sent money' : `${question.notices[0].driverName} says they already sent money`}
          description="Is this that money?"
          footer={
            <button type="button" className={cn(btn.secondary, 'max-md:w-full')} disabled={busy} onClick={() => answer({ kind: 'other' })}>
              {question.notices.length + earlier.length > 1 ? 'None of these: other money' : 'This is other money'}
            </button>
          }
        >
          <ul className="space-y-3" data-testid="notice-ask">
            {earlier.map((p) => (
              <li key={choiceKey(p)} className={cn(bc.panel, 'space-y-3 p-4')}>
                <div>
                  <p className={cn('text-[22px] font-bold tabular-nums', bc.ink)} style={headingFont}>{jd(p.said)}</p>
                  <p className={cn('mb-2', bc.small, bc.muted)}>Logged {dayLabel(p.paidOn)}</p>
                  <GapChip gap={p.gap} />
                </div>
                <button type="button" className={cn(btn.primary, 'w-full')} disabled={busy} onClick={() => answer({ kind: 'earlier', payment: p })}>
                  Yes, same money
                </button>
              </li>
            ))}
            {question.notices.map((n) => (
              <li key={n.id} className={cn(bc.panel, 'space-y-3 p-4')}>
                <div>
                  {several ? <p className={cn('text-[15px] font-semibold', bc.ink)}>{n.driverName}</p> : null}
                  <p className={cn('text-[22px] font-bold tabular-nums', bc.ink)} style={headingFont}>{n.amount == null ? 'Another amount' : jd(n.amount)}</p>
                  <p className={cn(bc.small, bc.muted)}>Sent {dayLabel(n.sentOn)} · {n.weeks.map((w) => weekWords(w.week)).join(', ')}</p>
                </div>
                <button type="button" className={cn(btn.primary, 'w-full')} disabled={busy} onClick={() => void thatMoney(n)}>
                  <BusyLabel busy={busy}>This is that money</BusyLabel>
                </button>
              </li>
            ))}
          </ul>
        </SettlePopup>
      ) : null}
      {check ? (
        <CheckPayment
          key={check.id}
          start={check}
          came={question?.amount}
          onClose={() => setCheck(null)}
          onAnswered={(received) => {
            // "Not received" answers the driver, but the payment being logged is still to be decided.
            if (question && received) answer({ kind: 'handled' });
            else if (question) answer({ kind: 'cancel' });
            else setCheck(null);
          }}
        />
      ) : null}
    </>
  );
}

/* ───────────────────────────── F13: the group on Driver Settlements ───────────────────────────── */

export function NoticeList({ items, onOpen }: { items: DriverNotice[]; onOpen?: () => void }) {
  return (
    <ul className="divide-y divide-[#eef0f6] dark:divide-slate-800">
      {items.map((n) => (
        <li key={n.id} className="flex flex-col gap-3 py-3 md:flex-row md:items-center" data-testid="notice-row">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <DriverAvatar id={n.driverId} name={n.driverName} />
            <div className="min-w-0 flex-1">
              <p className={cn('truncate text-[15px] font-semibold', bc.ink)}>{n.driverName}</p>
              <p className={cn(bc.small, bc.muted)}>
                Sent {dayLabel(n.sentOn)} · {n.weeks.length === 1 ? weekWords(n.weeks[0].week) : `${n.weeks.length} weeks`}
              </p>
            </div>
            <strong className={cn('shrink-0 text-[16px] tabular-nums', bc.ink)}>{n.amount == null ? 'On the receipt' : jd(n.amount)}</strong>
          </div>
          <button
            type="button"
            className={cn(rowBtn.soft, 'md:shrink-0')}
            aria-label={`Check payment: ${n.driverName}`}
            onClick={() => {
              onOpen?.();
              openCheckPayment(n);
            }}
          >
            Check payment
          </button>
        </li>
      ))}
    </ul>
  );
}

export function NoticeCard({ items, failed, onRetry }: { items: DriverNotice[]; failed: boolean; onRetry: () => void }) {
  if (failed) return <FailStrip onRetry={onRetry}>Couldn't load what drivers say they sent.</FailStrip>;
  if (!items.length) return null;
  return (
    <section data-testid="driver-notices" className={cn(bc.card, 'px-5 py-4')}>
      <h2 className={bc.section} style={headingFont}>Drivers say they sent ({items.length})</h2>
      <NoticeList items={items} />
    </section>
  );
}
