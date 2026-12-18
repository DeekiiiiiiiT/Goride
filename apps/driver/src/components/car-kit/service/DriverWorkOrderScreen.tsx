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
import { compressImage, OCR_COMPRESS_OPTS } from '../../../utils/compressImage';
import { useOffline } from '../../providers/OfflineProvider';
import { queuePaperPage } from './queuePaperPage';
import { actionErrorText, NeedsSignalNote, useNeedsSignal } from '../../offline/NeedsSignal';
import { jmd, serviceWorkOrdersApi, shortDay, shortWhen, type DriverWorkOrder } from '../../../services/serviceWorkOrdersApi';

const GREEN_BTN = 'flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#006948] text-[16px] font-semibold text-white disabled:opacity-50';
const PLAIN_BTN = 'flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[16px] font-semibold text-slate-900 dark:text-white disabled:opacity-50';
const CARD = 'rounded-2xl bg-white dark:bg-slate-900 p-4 shadow-sm';

const STEPS = ['At the shop', 'Prices sent', 'Approved', 'Done'];

function Steps({ step }: { step: number }) {
  return (
    <ol className="flex items-center gap-1" aria-label="Where the work order is">
      {STEPS.map((s, i) => (
        <li key={s} className="flex flex-1 flex-col items-center gap-1 text-center">
          <span className={`h-1.5 w-full rounded-full ${i <= step ? 'bg-[#006948] dark:bg-emerald-500' : 'bg-slate-200 dark:bg-slate-700'}`} />
          <span className={`text-[12px] ${i <= step ? 'font-semibold text-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400'}`}>{s}</span>
        </li>
      ))}
    </ol>
  );
}

function JobsCard({ w }: { w: DriverWorkOrder }) {
  return (
    <section className={CARD} data-testid="wo-jobs">
      <h2 className="text-[17px] font-semibold">Jobs for the mechanic</h2>
      <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
        {w.jobs.map((j) => (
          <li key={j.name} className="py-2.5">
            <p className="text-[16px] font-medium text-slate-900 dark:text-white">{j.name}</p>
          </li>
        ))}
      </ul>
      {w.inspection ? (
        <p className="mt-3 flex gap-2 rounded-xl bg-[#eaedff] dark:bg-slate-800 p-3 text-[15px] text-slate-800 dark:text-slate-100">
          <span className="material-symbols-outlined text-[20px]">search</span>
          Ask the mechanic to check the whole car and price anything he finds.
        </p>
      ) : null}
      {w.note ? <p className="mt-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-[15px] text-slate-800 dark:text-slate-100">“{w.note}”</p> : null}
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

  return (
    <div className="mx-auto w-full max-w-lg px-4 pb-8 pt-4 text-slate-900 dark:text-white" data-testid="driver-work-order">
      <div className="flex items-start gap-3">
        <button type="button" onClick={onBack} aria-label="Back" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full">
          <span className="material-symbols-outlined text-[24px]">arrow_back</span>
        </button>
        <h1 className="min-w-0 flex-1 pt-1 text-[28px] font-bold leading-tight">{title}</h1>
        {w.plate ? <span className="mt-2 rounded-md bg-[#eaedff] dark:bg-slate-800 px-2 py-1 font-mono text-[14px]">{w.plate}</span> : null}
      </div>
      <p className="mt-1 pl-14 text-[14px] text-slate-600 dark:text-slate-300">
        {[w.shopName, w.sentAt ? `Sent ${shortWhen(w.sentAt)}` : null].filter(Boolean).join(' · ')}
      </p>

      <div className="mt-4 flex flex-col gap-4">
        {w.step >= 0 ? <Steps step={w.step} /> : null}

        {/* ---------------- sent / at the shop */}
        {w.status === 'sent' || w.status === 'at_shop' ? (
          <>
            {w.newQuoteReason ? (
              <div className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-amber-950 dark:text-amber-100" role="alert">
                <p className="text-[16px] font-semibold">The fleet wants a new quote</p>
                <p className="mt-1 text-[15px]">{w.newQuoteReason}</p>
              </div>
            ) : null}
            <JobsCard w={w} />
            <p className="flex gap-2 rounded-2xl bg-[#eaedff] dark:bg-slate-800 p-4 text-[15px] text-slate-800 dark:text-slate-100">
              <span className="material-symbols-outlined text-[20px]">info</span>
              Show this to the mechanic. Ask for the prices first — no work starts until the fleet says OK.
            </p>
            {w.status === 'sent' ? (
              <>
              <button type="button" className={GREEN_BTN} disabled={busy || needsSignal} onClick={() => void act(() => serviceWorkOrdersApi.atShop(w.id))} data-testid="wo-at-shop">
                <span className="material-symbols-outlined text-[20px]">storefront</span>
                I'm at the shop
              </button>
              {needsSignal ? <NeedsSignalNote className="justify-center" /> : null}
              </>
            ) : (
              <button type="button" className={GREEN_BTN} onClick={() => onSendPaper('quote')} data-testid="wo-send-prices">
                <span className="material-symbols-outlined text-[20px]">photo_camera</span>
                {w.newQuoteReason ? 'Send the new prices' : 'Send the prices'}
              </button>
            )}
          </>
        ) : null}

        {/* ---------------- waiting for the fleet */}
        {w.status === 'quote_in' ? (
          <>
            <div className="flex flex-col items-center gap-2 py-4 text-center">
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#eaedff] dark:bg-slate-800">
                <span className="material-symbols-outlined text-[32px]">hourglass_top</span>
              </span>
              <p className="text-[17px] font-semibold">The fleet is checking the prices</p>
              <p className="text-[15px] text-slate-600 dark:text-slate-300">Don't let the mechanic start yet. You'll see what to do here.</p>
            </div>
            {w.quoteSent?.pages.length ? (
              <section className={CARD}>
                <p className="text-[14px] text-slate-600 dark:text-slate-300">Prices sent {shortWhen(w.quoteSent.at)}</p>
                <div className="mt-3 flex gap-2 overflow-x-auto">
                  {w.quoteSent.pages.map((p) => (
                    // A saved copy has no page photos (driver offline L4): the page shows as a plain tile.
                    p.url ? (
                      <img key={p.pageNo} src={p.url} alt={`Page ${p.pageNo}`} className="h-24 w-20 rounded-lg object-cover" />
                    ) : (
                      <span key={p.pageNo} className="flex h-24 w-20 items-center justify-center rounded-lg bg-slate-100 text-[13px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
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
              <h2 className="text-[17px] font-semibold text-[#006948] dark:text-emerald-400">Do these</h2>
              <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
                {w.doThese.map((l) => (
                  <li key={l.name} className="flex items-center justify-between gap-3 py-2.5 text-[16px]">
                    <span className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-[20px] text-[#006948] dark:text-emerald-400">check_circle</span>
                      {l.name}
                    </span>
                    <span className="font-mono text-[15px]">{jmd(l.amount)}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex justify-between border-t border-slate-100 dark:border-slate-800 pt-3 text-[17px] font-semibold">
                <span>Total</span>
                <span className="font-mono">{jmd(w.approvedTotal)}</span>
              </div>
            </section>
            {w.notThisTime.length ? (
              <section className={CARD}>
                <h2 className="text-[17px] font-semibold text-slate-700 dark:text-slate-200">Not this time</h2>
                <p className="mt-1 text-[14px] text-slate-600 dark:text-slate-300">Tell the mechanic not to do these.</p>
                <ul className="mt-2 space-y-1.5">
                  {w.notThisTime.map((n) => (
                    <li key={n} className="flex items-center gap-2 text-[16px] text-slate-700 dark:text-slate-200">
                      <span className="material-symbols-outlined text-[20px] text-slate-500 dark:text-slate-400">block</span>
                      {n}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {w.paySentence && !(w.payMethod === 'money_to_driver' && w.money && !w.money.receivedAt) ? (
              <p className="flex gap-2 rounded-2xl bg-[#e3f6ee] dark:bg-emerald-950/50 p-4 text-[16px] font-medium text-[#00452f] dark:text-emerald-300">
                <span className="material-symbols-outlined text-[22px]">payments</span>
                {w.paySentence}
              </p>
            ) : null}
            {moneyWaiting ? (
              <section className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-amber-950 dark:text-amber-100" data-testid="wo-money">
                {w.money?.sentAt ? (
                  <>
                    <p className="text-[16px] font-semibold">The fleet sent {jmd(w.money.amount)}</p>
                    <p className="mt-1 text-[15px]">Sent {shortDay(w.money.sentAt)}. Pay the shop once it's in your account.</p>
                    {notYet || w.money.notReceivedAt ? (
                      <p className="mt-2 text-[14px]">The fleet knows it hasn't arrived yet.</p>
                    ) : null}
                    <div className="mt-3 flex flex-col gap-2">
                      <button type="button" className={GREEN_BTN} disabled={busy || needsSignal} onClick={() => void act(() => serviceWorkOrdersApi.money(w.id, true))}>
                        Money received
                      </button>
                      {needsSignal ? <NeedsSignalNote className="justify-center" /> : null}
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
              <>
                <p className="text-center text-[15px] text-slate-600 dark:text-slate-300">When the work is done, send the final bill.</p>
                <button type="button" className={GREEN_BTN} onClick={() => onSendPaper('final')} data-testid="wo-send-final">
                  <span className="material-symbols-outlined text-[20px]">receipt_long</span>
                  Send the final bill
                </button>
              </>
            )}
          </>
        ) : null}

        {/* ---------------- final bill sent */}
        {w.status === 'final_in' ? (
          <>
            {w.finalSent?.needsPage ? (
              <section className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-amber-950 dark:text-amber-100" role="alert">
                <p className="text-[16px] font-semibold">The fleet needs another page</p>
                <p className="mt-1 text-[15px]">{w.finalSent.needsPage}</p>
                <button type="button" className={`${GREEN_BTN} mt-3`} disabled={busy || !w.finalSent.captureId} onClick={() => input.current?.click()}>
                  <span className="material-symbols-outlined text-[20px]">photo_camera</span>
                  Add a page
                </button>
              </section>
            ) : w.askingAbout.length ? (
              <section className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-amber-950 dark:text-amber-100" role="alert">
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
                <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#eaedff] dark:bg-slate-800">
                  <span className="material-symbols-outlined text-[32px]">fact_check</span>
                </span>
                <p className="text-[17px] font-semibold">The fleet is checking the bill</p>
                <p className="text-[15px] text-slate-600 dark:text-slate-300">Sent {shortWhen(w.finalSent?.at)}. Nothing else to do for now.</p>
              </div>
            )}
            {w.paySentence ? <p className="rounded-2xl bg-white dark:bg-slate-900 p-4 text-[15px] text-slate-700 dark:text-slate-200 shadow-sm">{w.paySentence}</p> : null}
          </>
        ) : null}

        {/* ---------------- done */}
        {w.status === 'done' ? (
          <>
            <div className="flex flex-col items-center gap-2 py-4 text-center">
              <span className="flex h-20 w-20 items-center justify-center rounded-full bg-[#006948] text-white shadow-md">
                <span className="material-symbols-outlined text-[40px]">check</span>
              </span>
              <p className="text-[20px] font-bold">All finished</p>
              <p className="text-[15px] text-slate-600 dark:text-slate-300">The fleet logged the service{w.doneAt ? ` on ${shortWhen(w.doneAt)}` : ''}.</p>
            </div>
            {w.owedToYou ? (
              <p className="flex gap-2 rounded-2xl bg-[#e3f6ee] dark:bg-emerald-950/50 p-4 text-[16px] font-medium text-[#00452f] dark:text-emerald-300">
                <span className="material-symbols-outlined text-[22px]">account_balance_wallet</span>
                {w.owedToYou.paid
                  ? `The fleet paid you back ${jmd(w.owedToYou.amount)}.`
                  : `The fleet pays you back ${jmd(w.owedToYou.amount)} ${w.owedToYou.dueKind === 'date' && w.owedToYou.dueDate ? `by ${shortDay(w.owedToYou.dueDate)}` : 'on your next settlement'}.`}
              </p>
            ) : null}
            {w.toReturn ? (
              <p className="flex gap-2 rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-[16px] text-amber-950 dark:text-amber-100">
                <span className="material-symbols-outlined text-[22px]">undo</span>
                The bill was less than the money sent. Give back {jmd(w.toReturn)} to the fleet.
              </p>
            ) : null}
            {w.takenFromSettlement ? (
              <p className="flex gap-2 rounded-2xl bg-slate-100 dark:bg-slate-800 p-4 text-[16px] text-slate-800 dark:text-slate-100">
                <span className="material-symbols-outlined text-[22px]">receipt_long</span>
                The {jmd(w.takenFromSettlement)} you had left over was taken off your settlement. Nothing to give back.
              </p>
            ) : null}
          </>
        ) : null}

        {/* ---------------- cancelled */}
        {w.status === 'cancelled' ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
            <p className="text-[16px] font-semibold">The fleet cancelled this work order</p>
            {w.cancelReason ? <p className="mt-1 text-[15px] text-slate-700 dark:text-slate-200">{w.cancelReason}</p> : null}
            <p className="mt-2 text-[14px] text-slate-600 dark:text-slate-300">Don't take the car to the shop for it.</p>
            {w.toReturn ? (
              <p className="mt-3 flex gap-2 rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-[16px] text-amber-950 dark:text-amber-100">
                <span className="material-symbols-outlined text-[22px]">undo</span>
                Give back the {jmd(w.toReturn)} the fleet sent you.
              </p>
            ) : null}
            {w.takenFromSettlement ? (
              <p className="mt-3 flex gap-2 rounded-2xl bg-slate-100 dark:bg-slate-800 p-4 text-[16px] text-slate-800 dark:text-slate-100">
                <span className="material-symbols-outlined text-[22px]">receipt_long</span>
                The {jmd(w.takenFromSettlement)} the fleet sent you was taken off your settlement. Nothing to give back.
              </p>
            ) : null}
          </div>
        ) : null}

        {err ? <p className="text-[14px] text-red-700 dark:text-red-300" role="alert">{err}</p> : null}
        <button type="button" onClick={onBack} className={PLAIN_BTN}>
          Back to My car kit
        </button>
      </div>
      <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void addPage(e.target.files?.[0])} />
    </div>
  );
}
