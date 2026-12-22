/**
 * Service work order on the driver's phone (docs/service-work-orders-plan.md D2–D10; Stitch folder
 * stitch_roam_driver_work_orders). One screen that follows the work order:
 *   sent      → "Your work order": the jobs to show the mechanic + I'm at the shop
 *   at_shop   → Send the prices (the shop's quote)
 *   quote_in  → Waiting for the fleet (no prices shown until the fleet answers)
 *   approved  → Do these / Not this time + who pays; money received; Send the final bill
 *   final_in  → The fleet is checking the bill (or asks about a line / for another page)
 *   done      → All finished, with any pay-back
 *   cancelled → Cancelled, with the reason
 */
import { useRef, useState } from 'react';
import { Ban, Banknote, Camera, Check, CircleCheck, ClipboardCheck, Hourglass, Info, ReceiptText, Search, Store, Undo2, Wallet } from 'lucide-react';
import { VehicleChip } from '../../fleet/expenses/ExpenseStepParts';
import { Screen } from '../../frame/Screen';
import { compressImage, OCR_COMPRESS_OPTS } from '../../../utils/compressImage';
import { useOffline } from '../../providers/OfflineProvider';
import { queuePaperPage } from './queuePaperPage';
import { actionErrorText, NeedsSignalNote, useNeedsSignal } from '../../offline/NeedsSignal';
import { jmd, serviceWorkOrdersApi, shortDay, shortWhen, type DriverWorkOrder } from '../../../services/serviceWorkOrdersApi';

const GREEN_BTN = 'ck-btn ck-btn-primary w-full gap-2';
const PLAIN_BTN = 'ck-btn ck-btn-secondary w-full gap-2';
const CARD = 'ck-glass rounded-3xl p-4';

const STEPS = ['At the shop', 'Prices sent', 'Approved', 'Done'];

function Steps({ step }: { step: number }) {
  return (
    <ol className="flex items-center gap-1" aria-label="Where the work order is">
      {STEPS.map((s, i) => (
        <li key={s} className="flex flex-1 flex-col items-center gap-1 text-center">
          <span className={`h-2 w-full rounded-full ${i <= step ? 'bg-[var(--ck-mint)]' : 'bg-[var(--ck-track)]'}`} />
          <span className={`text-[13px] ${i === step ? 'font-semibold ck-accent' : i < step ? 'ck-text' : 'ck-muted'}`}>{s}</span>
        </li>
      ))}
    </ol>
  );
}

function JobsCard({ w }: { w: DriverWorkOrder }) {
  return (
    <section className={CARD} data-testid="wo-jobs">
      <h2 className="text-[17px] font-semibold">Jobs for the mechanic</h2>
      <ul className="mt-3 divide-y divide-[var(--ck-raised-border)]">
        {w.jobs.map((j) => (
          <li key={j.name} className="py-2.5">
            <p className="text-[16px] font-medium text-[var(--ck-text)]">{j.name}</p>
          </li>
        ))}
      </ul>
      {w.inspection ? (
        <p className="mt-3 flex gap-2 rounded-xl bg-[var(--ck-raised)] p-3 text-[15px] text-[var(--ck-text)]">
          <Search className="h-5 w-5 shrink-0" aria-hidden />
          Ask the mechanic to check the whole car and price anything he finds.
        </p>
      ) : null}
      {w.note ? <p className="mt-3 rounded-xl bg-[var(--ck-raised)] p-3 text-[15px] text-[var(--ck-text)]">“{w.note}”</p> : null}
    </section>
  );
}

export function DriverWorkOrderScreen({
  workOrder,
  onBack,
  onChanged,
  onSendPaper,
}: {
  workOrder: DriverWorkOrder;
  onBack: () => void;
  onChanged: (w: DriverWorkOrder | null) => void;
  /** Opens Scan service papers for this work order: the prices or the final bill. */
  onSendPaper: (role: 'quote' | 'final') => void;
}) {
  const w = workOrder;
  const { addToQueue, queue, isOnline } = useOffline();
  // G3-17: at the shop / money received / not in my account tell the fleet money moved: online only.
  const needsSignal = useNeedsSignal();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notYet, setNotYet] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const act = async (fn: () => Promise<DriverWorkOrder | null>) => {
    setBusy(true);
    setErr(null);
    try {
      onChanged(await fn());
    } catch (e) {
      setErr(actionErrorText(e, "That didn't save. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const addPage = async (raw: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!raw || !w.finalSent) return;
    const fs = w.finalSent;
    await act(async () => {
      const file = await compressImage(raw, OCR_COMPRESS_OPTS);
      await queuePaperPage(addToQueue, queue, { paperId: fs.paperId, captureId: fs.captureId ?? null, serverPages: fs.pageCount }, file);
      // With no signal the page waits on the phone; the work order shows what the server has.
      return isOnline ? await serviceWorkOrdersApi.mine().catch(() => w) : w;
    });
  };

  const title =
    w.status === 'sent'
      ? 'Your work order'
      : w.status === 'at_shop'
        ? 'At the shop'
        : w.status === 'quote_in'
          ? 'Waiting for the fleet'
          : w.status === 'approved'
            ? 'Approved'
            : w.status === 'final_in'
              ? 'Final bill sent'
              : w.status === 'done'
                ? 'Service done'
                : 'Work order cancelled';

  const moneyWaiting = w.status === 'approved' && w.money && !w.money.receivedAt;

  // The one thing to do now is the fixed button; Back is in the top bar.
  const mainAction =
    w.status === 'sent' ? (
      <button type="button" className={GREEN_BTN} disabled={busy || needsSignal} onClick={() => void act(() => serviceWorkOrdersApi.atShop(w.id))} data-testid="wo-at-shop">
        <Store className="h-5 w-5 shrink-0" aria-hidden />
        I'm at the shop
      </button>
    ) : w.status === 'at_shop' ? (
      <button type="button" className={GREEN_BTN} onClick={() => onSendPaper('quote')} data-testid="wo-send-prices">
        <Camera className="h-5 w-5 shrink-0" aria-hidden />
        {w.newQuoteReason ? 'Send the new prices' : 'Send the prices'}
      </button>
    ) : moneyWaiting ? (
      w.money?.sentAt ? (
        <button type="button" className={GREEN_BTN} disabled={busy || needsSignal} onClick={() => void act(() => serviceWorkOrdersApi.money(w.id, true))}>
          Money received
        </button>
      ) : null
    ) : w.status === 'approved' ? (
      <button type="button" className={GREEN_BTN} onClick={() => onSendPaper('final')} data-testid="wo-send-final">
        <ReceiptText className="h-5 w-5 shrink-0" aria-hidden />
        Send the final bill
      </button>
    ) : w.status === 'final_in' && w.finalSent?.needsPage ? (
      <button type="button" className={GREEN_BTN} disabled={busy || !w.finalSent.captureId} onClick={() => input.current?.click()}>
        <Camera className="h-5 w-5 shrink-0" aria-hidden />
        Add a page
      </button>
    ) : null;
  const actionNeedsSignal = needsSignal && (w.status === 'sent' || Boolean(moneyWaiting && w.money?.sentAt));
  const footer =
    mainAction || err ? (
      <>
        {err ? <p className="text-[14px] text-[var(--ck-danger)]" role="alert">{err}</p> : null}
        {actionNeedsSignal ? <NeedsSignalNote className="justify-center" /> : null}
        {mainAction}
      </>
    ) : null;

  return (
    <Screen title={title} onBack={onBack} nav={!mainAction} testId="driver-work-order" bodyClassName="gap-3 ck-text" footer={footer}>
      <div className="flex">
        <VehicleChip name={w.shopName ?? undefined} plate={w.plate ?? undefined} />
      </div>
      <>
        {w.step >= 0 ? <Steps step={w.step} /> : null}

        {/* ---------------- sent / at the shop */}
        {w.status === 'sent' || w.status === 'at_shop' ? (
          <>
            {w.newQuoteReason ? (
              <div className="rounded-2xl border border-[var(--ck-gold)] bg-transparent p-4 text-[var(--ck-gold)]" role="alert">
                <p className="text-[16px] font-semibold">The fleet wants a new quote</p>
                <p className="mt-1 text-[15px]">{w.newQuoteReason}</p>
              </div>
            ) : null}
            <JobsCard w={w} />
            <p className="flex gap-2 rounded-2xl bg-[var(--ck-raised)] p-4 text-[15px] text-[var(--ck-text)]">
              <Info className="h-5 w-5 shrink-0" aria-hidden />
              Show this to the mechanic. Ask for the prices first — no work starts until the fleet says OK.
            </p>
          </>
        ) : null}

        {/* ---------------- waiting for the fleet */}
        {w.status === 'quote_in' ? (
          <>
            <div className="flex flex-col items-center gap-2 py-4 text-center">
              <span className="flex h-16 w-16 items-center justify-center rounded-full border border-[var(--ck-gold)] ck-gold">
                <Hourglass className="h-8 w-8 shrink-0" aria-hidden />
              </span>
              <p className="text-[17px] font-semibold">The fleet is checking the prices</p>
              <p className="text-[15px] text-[var(--ck-muted)]">Don't let the mechanic start yet. You'll see what to do here.</p>
            </div>
            {w.quoteSent?.pages.length ? (
              <section className={CARD}>
                <p className="text-[14px] text-[var(--ck-muted)]">Prices sent {shortWhen(w.quoteSent.at)}</p>
                <div className="mt-3 flex gap-2 overflow-x-auto">
                  {w.quoteSent.pages.map((p) => (
                    // A saved copy has no page photos (driver offline L4): the page shows as a plain tile.
                    p.url ? (
                      <img key={p.pageNo} src={p.url} alt={`Page ${p.pageNo}`} className="h-24 w-20 rounded-lg object-cover" />
                    ) : (
                      <span key={p.pageNo} className="flex h-24 w-20 items-center justify-center rounded-lg bg-[var(--ck-raised)] text-[13px] text-[var(--ck-muted)]">
                        Page {p.pageNo}
                      </span>
                    )
                  ))}
                </div>
              </section>
            ) : null}
            <JobsCard w={w} />
          </>
        ) : null}

        {/* ---------------- approved */}
        {w.status === 'approved' ? (
          <>
            <section className={CARD} data-testid="wo-do-these">
              <h2 className="text-[17px] font-semibold text-[var(--ck-accent)]">Do these</h2>
              <ul className="mt-2 divide-y divide-[var(--ck-raised-border)]">
                {w.doThese.map((l) => (
                  <li key={l.name} className="flex items-center justify-between gap-3 py-2.5 text-[16px]">
                    <span className="flex items-center gap-2">
                      <CircleCheck className="h-5 w-5 shrink-0 text-[var(--ck-accent)]" aria-hidden />
                      {l.name}
                    </span>
                    <span className="ck-num text-[15px]">{jmd(l.amount)}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex justify-between border-t border-[var(--ck-raised-border)] pt-3 text-[17px] font-semibold">
                <span>Total</span>
                <span className="ck-num">{jmd(w.approvedTotal)}</span>
              </div>
            </section>
            {w.notThisTime.length ? (
              <section className={CARD}>
                <h2 className="text-[17px] font-semibold text-[var(--ck-text)]">Not this time</h2>
                <p className="mt-1 text-[14px] text-[var(--ck-muted)]">Tell the mechanic not to do these.</p>
                <ul className="mt-2 space-y-1.5">
                  {w.notThisTime.map((n) => (
                    <li key={n} className="flex items-center gap-2 text-[16px] text-[var(--ck-text)]">
                      <Ban className="h-5 w-5 shrink-0 text-[var(--ck-muted)]" aria-hidden />
                      {n}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {w.paySentence && !(w.payMethod === 'money_to_driver' && w.money && !w.money.receivedAt) ? (
              <p className="flex gap-2 rounded-2xl bg-[var(--ck-chip-active-bg)] p-4 text-[16px] font-medium text-[var(--ck-accent)]">
                <Banknote className="h-5 w-5 shrink-0" aria-hidden />
                {w.paySentence}
              </p>
            ) : null}
            {moneyWaiting ? (
              <section className="rounded-2xl border border-[var(--ck-gold)] bg-transparent p-4 text-[var(--ck-gold)]" data-testid="wo-money">
                {w.money?.sentAt ? (
                  <>
                    <p className="text-[16px] font-semibold">The fleet sent {jmd(w.money.amount)}</p>
                    <p className="mt-1 text-[15px]">Sent {shortDay(w.money.sentAt)}. Pay the shop once it's in your account.</p>
                    {notYet || w.money.notReceivedAt ? (
                      <p className="mt-2 text-[14px]">The fleet knows it hasn't arrived yet.</p>
                    ) : null}
                    <div className="mt-3 flex flex-col gap-2 empty:hidden">
                      {!(notYet || w.money.notReceivedAt) ? (
                        <button
                          type="button"
                          className={PLAIN_BTN}
                          disabled={busy || needsSignal}
                          onClick={() =>
                            void act(async () => {
                              const r = await serviceWorkOrdersApi.money(w.id, false);
                              setNotYet(true);
                              return r;
                            })
                          }
                        >
                          It's not in my account yet
                        </button>
                      ) : null}
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-[16px] font-semibold">Waiting for the fleet to send {jmd(w.money?.amount)}</p>
                    <p className="mt-1 text-[15px]">Don't pay the shop from your own pocket. You'll see here when it's sent.</p>
                  </>
                )}
              </section>
            ) : (
              <p className="text-center text-[15px] text-[var(--ck-muted)]">When the work is done, send the final bill.</p>
            )}
          </>
        ) : null}

        {/* ---------------- final bill sent */}
        {w.status === 'final_in' ? (
          <>
            {w.finalSent?.needsPage ? (
              <section className="rounded-2xl border border-[var(--ck-gold)] bg-transparent p-4 text-[var(--ck-gold)]" role="alert">
                <p className="text-[16px] font-semibold">The fleet needs another page</p>
                <p className="mt-1 text-[15px]">{w.finalSent.needsPage}</p>
              </section>
            ) : w.askingAbout.length ? (
              <section className="rounded-2xl border border-[var(--ck-gold)] bg-transparent p-4 text-[var(--ck-gold)]" role="alert">
                <p className="text-[16px] font-semibold">The fleet is asking about the bill</p>
                <p className="mt-1 text-[15px]">These weren't approved or cost more than agreed. Ask the shop, then call the fleet:</p>
                <ul className="mt-2 list-disc pl-5 text-[15px]">
                  {w.askingAbout.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </section>
            ) : (
              <div className="flex flex-col items-center gap-2 py-4 text-center">
                <span className="flex h-16 w-16 items-center justify-center rounded-full border border-[var(--ck-gold)] ck-gold">
                  <ClipboardCheck className="h-8 w-8 shrink-0" aria-hidden />
                </span>
                <p className="text-[17px] font-semibold">The fleet is checking the bill</p>
                <p className="text-[15px] text-[var(--ck-muted)]">Sent {shortWhen(w.finalSent?.at)}. Nothing else to do for now.</p>
              </div>
            )}
            {w.paySentence ? <p className="rounded-2xl bg-[var(--ck-glass)] p-4 text-[15px] text-[var(--ck-text)] shadow-sm">{w.paySentence}</p> : null}
          </>
        ) : null}

        {/* ---------------- done */}
        {w.status === 'done' ? (
          <>
            <div className="flex flex-col items-center gap-2 py-4 text-center">
              <span className="flex h-24 w-24 items-center justify-center rounded-full border-2 border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] ck-accent">
                <Check className="h-10 w-10 shrink-0" aria-hidden />
              </span>
              <p className="text-[20px] font-bold">All finished</p>
              <p className="text-[15px] text-[var(--ck-muted)]">The fleet logged the service{w.doneAt ? ` on ${shortWhen(w.doneAt)}` : ''}.</p>
            </div>
            {w.owedToYou ? (
              <p className="flex gap-2 rounded-2xl bg-[var(--ck-chip-active-bg)] p-4 text-[16px] font-medium text-[var(--ck-accent)]">
                <Wallet className="h-5 w-5 shrink-0" aria-hidden />
                {w.owedToYou.paid
                  ? `The fleet paid you back ${jmd(w.owedToYou.amount)}.`
                  : `The fleet pays you back ${jmd(w.owedToYou.amount)} ${w.owedToYou.dueKind === 'date' && w.owedToYou.dueDate ? `by ${shortDay(w.owedToYou.dueDate)}` : 'on your next settlement'}.`}
              </p>
            ) : null}
            {w.toReturn ? (
              <p className="flex gap-2 rounded-2xl border border-[var(--ck-gold)] bg-transparent p-4 text-[16px] text-[var(--ck-gold)]">
                <Undo2 className="h-5 w-5 shrink-0" aria-hidden />
                The bill was less than the money sent. Give back {jmd(w.toReturn)} to the fleet.
              </p>
            ) : null}
            {w.takenFromSettlement ? (
              <p className="flex gap-2 rounded-2xl bg-[var(--ck-raised)] p-4 text-[16px] text-[var(--ck-text)]">
                <ReceiptText className="h-5 w-5 shrink-0" aria-hidden />
                The {jmd(w.takenFromSettlement)} you had left over was taken off your settlement. Nothing to give back.
              </p>
            ) : null}
          </>
        ) : null}

        {/* ---------------- cancelled */}
        {w.status === 'cancelled' ? (
          <div className="ck-glass rounded-3xl p-5">
            <p className="flex items-center gap-2 text-[17px] font-semibold ck-gold">
              <Ban className="h-5 w-5 shrink-0" aria-hidden />
              Do not go to the shop.
            </p>
            <p className="mt-1 text-[15px] ck-muted">The fleet cancelled this work order.</p>
            {w.cancelReason ? (
              <div className="mt-4 border-t border-[var(--ck-raised-border)] pt-3">
                <p className="text-[14px] ck-muted">Reason</p>
                <p className="text-[16px] ck-text">{w.cancelReason}</p>
              </div>
            ) : null}
            {w.toReturn ? (
              <p className="mt-3 flex gap-2 rounded-2xl border border-[var(--ck-gold)] bg-transparent p-4 text-[16px] text-[var(--ck-gold)]">
                <Undo2 className="h-5 w-5 shrink-0" aria-hidden />
                Give back the {jmd(w.toReturn)} the fleet sent you.
              </p>
            ) : null}
            {w.takenFromSettlement ? (
              <p className="mt-3 flex gap-2 rounded-2xl bg-[var(--ck-raised)] p-4 text-[16px] text-[var(--ck-text)]">
                <ReceiptText className="h-5 w-5 shrink-0" aria-hidden />
                The {jmd(w.takenFromSettlement)} the fleet sent you was taken off your settlement. Nothing to give back.
              </p>
            ) : null}
          </div>
        ) : null}

      </>
      <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void addPage(e.target.files?.[0])} />
    </Screen>
  );
}
